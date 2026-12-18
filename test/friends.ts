// Friends hub + relay tests: friend codes, requests, presence, invites, limits, tickets, restore, forget,
// and the stall-griefing guard. Run: npm run friendstest
import WebSocket from 'ws';
import { startRelay } from '../server/node-relay';
import { Room, STALL_MS } from '../server/room';
import { randomLetters, KEY_LEN } from '../server/friends';

const PORT = 8799, URL0 = `ws://127.0.0.1:${PORT}`;
let fails = 0;
const ok = (c: unknown, what: string) => { console.log((c ? '  ok   ' : '  FAIL ') + what); if (!c) fails++; };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

class P {
  ws: WebSocket; got: any[] = []; me: any = null; list: any[] = [];
  constructor(public key: string, public name: string, restore = false) {
    this.ws = new WebSocket(URL0 + '/friends');
    this.ws.on('message', d => { const s = String(d); if (s === 'pong') return; const m = JSON.parse(s); this.got.push(m); if (m.k === 'me') this.me = m; if (m.k === 'list') this.list = m.friends; });
    this.ws.on('open', () => this.send({ k: 'hello', key, name, st: 'menu', restore }));
  }
  send(m: any) { this.ws.send(JSON.stringify(m)); }
  async wait(pred: (m: any) => boolean, ms = 1500) { const t = Date.now(); while (Date.now() - t < ms) { const m = this.got.find(pred); if (m) { this.got.splice(this.got.indexOf(m), 1); return m; } await sleep(10); } return null; }
  rel(code: string) { return this.list.find(e => e.code === code); }
  get code(): string { return this.me?.code; }
}

const relay = await startRelay(PORT);
const key = () => randomLetters(KEY_LEN);
const ka = key(), kb = key();
const A = new P(ka, 'Attila'), B = new P(kb, 'Bea'), C = new P(key(), 'Stranger');
await A.wait(m => m.k === 'me'); await B.wait(m => m.k === 'me'); await C.wait(m => m.k === 'me');
console.log('identity');
ok(/^[ACDEFGHJKMNPQRTUVWXY]{6}$/.test(A.code), `A got a 6-letter friend code (${A.code})`);
ok(A.code !== B.code, 'codes differ');

console.log('requests');
A.send({ k: 'add', code: B.code.slice(0, 3) + '-' + B.code.slice(3).toLowerCase() });
ok(await B.wait(m => m.k === 'req' && m.from === A.code && m.name === 'Attila'), 'B is told about the request (dash + lower case accepted)');
await sleep(50);
ok(A.rel(B.code)?.rel === 'out' && B.rel(A.code)?.rel === 'in', 'A sees "sent", B sees "wants to be friends"');
ok(A.rel(B.code)?.st === undefined, 'no online status before the request is accepted');
B.send({ k: 'accept', code: A.code });
await sleep(80);
ok(A.rel(B.code)?.rel === 'f' && B.rel(A.code)?.rel === 'f', 'accepted: friends both ways');
ok(A.rel(B.code)?.st === 'menu', 'A sees B online (menu)');
A.send({ k: 'add', code: B.code });
ok((await A.wait(m => m.k === 'err'))?.msg.includes('already'), 'adding again: already friends');
A.send({ k: 'add', code: A.code });
ok((await A.wait(m => m.k === 'err'))?.msg.includes('own code'), 'cannot add yourself');

console.log('presence');
A.send({ k: 'st', st: 'lobby', open: true });
const st = await B.wait(m => m.k === 'st' && m.code === A.code);
ok(st?.st === 'lobby' && st.open === true, 'B sees A in an open lobby');
ok(!(await C.wait(m => m.k === 'st', 200)), 'a stranger hears nothing');

console.log('invites');
A.send({ k: 'inv', to: B.code, room: 'QWERT', info: '2v2 · <b>Top score</b>' });
const inv = await B.wait(m => m.k === 'inv');
ok(inv?.room === 'QWERT' && inv.from === A.code && inv.exp > Date.now(), 'B gets the invite with the room code and an expiry');
ok(inv && !inv.info.includes('<'), `invite text is cleaned (${inv?.info})`);
ok(await A.wait(m => m.k === 'sent'), 'A is told it was sent');
A.send({ k: 'inv', to: B.code, room: 'QWERT' });
ok((await A.wait(m => m.k === 'err'))?.msg.includes('moment ago'), 'second invite within 30 s is refused');
C.send({ k: 'inv', to: A.code, room: 'QWERT' });
ok((await C.wait(m => m.k === 'err'))?.msg.includes('only invite friends'), 'a stranger cannot invite');
ok(!(await A.wait(m => m.k === 'inv', 200)), 'and A gets nothing');
B.send({ k: 'ask', to: A.code });
ok(await A.wait(m => m.k === 'ask' && m.from === B.code), 'B asks to join A: A is asked');
A.send({ k: 'no', to: B.code, what: 'ask' });
ok(await B.wait(m => m.k === 'no' && m.what === 'ask'), 'A says no: B is told');
B.send({ k: 'ask', to: A.code }); await A.wait(m => m.k === 'ask');
ok((await B.wait(m => m.k === 'err'))?.msg.includes('moment ago'), 'asking again within 30 s is refused');
await sleep(10);
A.send({ k: 'inv', to: B.code, room: 'QWERT' });
ok(!(await A.wait(m => m.k === 'err', 300)), 'letting in a friend who asked works right after an invite');

console.log('blocking');
C.send({ k: 'add', code: A.code });
ok(await A.wait(m => m.k === 'req'), 'C sends A a request');
A.send({ k: 'block', code: C.code });
await sleep(80);
ok(A.rel(C.code)?.rel === 'x' && !C.rel(A.code), 'A blocked C: C no longer sees A at all');
C.send({ k: 'add', code: A.code });
ok(!(await A.wait(m => m.k === 'req', 250)), 'a blocked player\'s new request does not reach A');
A.send({ k: 'remove', code: C.code });
await sleep(60);
ok(!A.rel(C.code), 'remove = unblock');

console.log('limits');
const D = new P(key(), 'Spammer'); await D.wait(m => m.k === 'me');
for (let i = 0; i < 10; i++) D.send({ k: 'add', code: 'AAAAAA' });
await sleep(100); D.got = [];
D.send({ k: 'add', code: 'AAAAAA' });
ok((await D.wait(m => m.k === 'err'))?.msg.includes('Too many'), '11th friend request in an hour is refused');
const E = new P(key(), 'Flood'); await E.wait(m => m.k === 'me');
for (let i = 0; i < 40; i++) E.send({ k: 'st', st: 'menu' });
ok(await E.wait(m => m.k === 'bye'), 'message flood: disconnected');
const F = new WebSocket(URL0 + '/friends'); await new Promise(r => F.on('open', r));
F.send(JSON.stringify({ k: 'hello', key: 'short', name: 'x' }));
ok(await new Promise(r => F.on('close', () => r(true))), 'bad key: disconnected');

console.log('verified tick in rooms');
A.send({ k: 'ticket' });
const t = (await A.wait(m => m.k === 'ticket'))?.t;
const welcome = await new Promise<any>(r => { const ws = new WebSocket(`${URL0}/ws?v=2&create=1&name=Impostor&t=${t}`); ws.on('message', d => { const m = JSON.parse(String(d)); if (m.k === 'welcome') { r(m); ws.close(); } }); });
ok(welcome.peers[0].fc === A.code, 'room knows A\'s friend code from the ticket');
ok(welcome.peers[0].name === 'Attila', 'and uses the account name, not the name in the address');
const again = await new Promise<any>(r => { const ws = new WebSocket(`${URL0}/ws?v=2&create=1&name=Fake&t=${t}`); ws.on('message', d => { const m = JSON.parse(String(d)); if (m.k === 'welcome') { r(m); ws.close(); } }); });
ok(!again.peers[0].fc, 'a used ticket proves nothing');

console.log('sign in on another device');
A.send({ k: 'linkcode' });
const lc = await A.wait(m => m.k === 'linkcode');
ok(lc && /^[ACDEFGHJKMNPQRTUVWXY]{6}$/.test(lc.code), `A gets a 6-letter sign-in code (${lc?.code})`);
const L = new WebSocket(URL0 + '/friends'); const lgot: any[] = []; L.on('message', d => { const x = String(d); if (x !== 'pong') lgot.push(JSON.parse(x)); });
const kl = key(); await new Promise(r => L.on('open', r));
L.send(JSON.stringify({ k: 'hello', key: kl, name: 'Somebody', st: 'menu', link: lc.code }));
await sleep(150);
ok(lgot.some(m => m.k === 'linked') && lgot.find(m => m.k === 'me')?.code === A.code && lgot.find(m => m.k === 'me')?.name === 'Attila', 'the new device is signed in as A, with A\'s name');
ok(lgot.find(m => m.k === 'list')?.friends.some((e: any) => e.code === B.code && e.rel === 'f'), 'and has A\'s friends');
L.close(); await sleep(50);
const L2 = new P(kl, 'Somebody'); 
ok((await L2.wait(m => m.k === 'me'))?.code === A.code, 'that device stays signed in next time (its own key)');
const L3 = new WebSocket(URL0 + '/friends'); const l3: any[] = []; L3.on('message', d => { const x = String(d); if (x !== 'pong') l3.push(JSON.parse(x)); });
await new Promise(r => L3.on('open', r));
L3.send(JSON.stringify({ k: 'hello', key: key(), name: 'Thief', st: 'menu', link: lc.code }));
await sleep(150);
ok(l3.some(m => m.k === 'err' && m.link) && !l3.some(m => m.k === 'me'), 'a sign-in code works only once');
const nk = key();
A.send({ k: 'signout', key: nk });
ok((await A.wait(m => m.k === 'rekeyed'))?.signout, 'sign out other devices: confirmed');
ok(await L2.wait(m => m.k === 'signedout'), 'the other device is told it was signed out');
const L4 = new P(kl, 'Somebody'); await L4.wait(m => m.k === 'me');
ok(L4.code && L4.code !== A.code, 'its old key no longer opens A\'s account');
L4.ws.close();
const A3 = new P(ka, 'x', true);
ok((await A3.wait(m => m.k === 'err'))?.restore, 'the old backup code stopped working too');
const A4 = new P(nk, 'x', true);
ok((await A4.wait(m => m.k === 'me'))?.code === A.code, 'the new backup code works');
A4.ws.close();


console.log('sign in with a phone (QR)');
const XB = new P(key(), 'Xbox player'); await XB.wait(m => m.k === 'me');
XB.send({ k: 'pair', dev: 'Xbox' });
const pr = await XB.wait(m => m.k === 'pair');
ok(pr && /^[ACDEFGHJKMNPQRTUVWXY]{6}$/.test(pr.code), `the Xbox gets a code for its QR (${pr?.code})`);
A4.got = [];
const A5 = new P(nk, 'x', true); await A5.wait(m => m.k === 'me');
A5.send({ k: 'pairinfo', code: pr.code });
const info = await A5.wait(m => m.k === 'pairinfo');
ok(info?.dev === 'Xbox' && !info.same, 'the phone that scanned it sees "Xbox"');
A5.send({ k: 'approve', code: pr.code });
const paired = await XB.wait(m => m.k === 'paired');
ok(paired?.link && typeof paired.name === 'string' && await A5.wait(m => m.k === 'approved'), 'approve: the Xbox gets a sign-in code for that account');
const XB2 = new WebSocket(URL0 + '/friends'); const xg: any[] = []; XB2.on('message', d => { const x = String(d); if (x !== 'pong') xg.push(JSON.parse(x)); });
await new Promise(r => XB2.on('open', r)); XB2.send(JSON.stringify({ k: 'hello', key: key(), name: 'Xbox player', st: 'menu', link: paired.link }));
await sleep(150);
ok(xg.find(m => m.k === 'me')?.code === A.code, 'and is signed in as that account');
A5.send({ k: 'approve', code: pr.code });
ok((await A5.wait(m => m.k === 'err'))?.msg.includes('run out'), 'the same QR code cannot be approved twice');
A5.send({ k: 'approve', code: 'QQQQQQ' });
ok(await A5.wait(m => m.k === 'err'), 'an unknown QR code is refused');
XB.ws.close(); XB2.close(); A5.ws.close();

console.log('restore, new code, forget');
const A2 = new P(nk, 'ignored', true);
ok((await A2.wait(m => m.k === 'me'))?.code === A.code, 'backup code restores the same friend code on another device');
await sleep(50);
ok(A2.rel(B.code)?.rel === 'f', 'with the friends list');
const X = new P(key(), 'x', true);
ok((await X.wait(m => m.k === 'err'))?.restore, 'an unknown backup code is refused (no new player made)');
const old = A.code;
A.send({ k: 'newcode' });
const me2 = await A.wait(m => m.k === 'me' && m.code !== old);
await sleep(80);
ok(me2 && B.rel(me2.code)?.rel === 'f' && !B.rel(old), 'new code: B still has A, under the new code');
A2.ws.close(); await sleep(60);
B.ws.close();
const off = await A.wait(m => m.k === 'st' && m.st === 'off');
ok(off, 'B closed the game: A sees B offline');
const B2 = new P(kb, 'Bea'); await B2.wait(m => m.k === 'me');
B2.send({ k: 'forget' });
ok(await B2.wait(m => m.k === 'forgotten'), 'forget me: confirmed');
await sleep(80);
ok(!A.rel(B2.code ?? '') && A.list.length === 0, 'and B is gone from A\'s list');
const B3 = new P(kb, 'Bea', true);
ok((await B3.wait(m => m.k === 'err'))?.restore, 'the old backup code no longer works');

console.log('stall guard (room)');
const sock = () => ({ out: [] as string[], closed: false, send(s: string) { this.out.push(s); }, close() { this.closed = true; } });
const r = new Room('ABCDE'); const s1 = sock(), s2 = sock(), s3 = sock();
const h = r.join(s1, 'host', true), g1 = r.join(s2, 'p2', false), g2 = r.join(s3, 'p3', false);
r.locked = true;
const t0 = Date.now();
r.peers.get(h)!.heard = t0; r.peers.get(g1)!.heard = t0; r.peers.get(g2)!.heard = t0 - STALL_MS - 1000;
r.stalled(t0);
ok(s3.closed && !s1.closed && !s2.closed, 'a silent player is removed while the others play');
const r2 = new Room('ABCDF'); const q1 = sock(), q2 = sock();
const h2 = r2.join(q1, 'host', true), x2 = r2.join(q2, 'p2', false);
r2.locked = true;
r2.peers.get(h2)!.heard = t0 - STALL_MS * 2; r2.peers.get(x2)!.heard = t0 - STALL_MS * 2;
r2.stalled(t0);
ok(!q1.closed && !q2.closed, 'everyone quiet (match over): nobody is removed');
const r3 = new Room('ABCDG'); const w1 = sock(), w2 = sock();
r3.join(w1, 'host', true); const y3 = r3.join(w2, 'p2', false);
r3.peers.get(y3)!.heard = t0 - STALL_MS * 2;
r3.stalled(t0);
ok(!w2.closed, 'lobby (not started): nobody is removed');

for (const p of [A, C, D, E]) p.ws.close();
relay.close();
console.log(fails ? `${fails} FAILED` : 'all friends tests passed');
process.exit(fails ? 1 : 0);
