// Admin console: both locks, sessions, passkey checks tied to one order, every admin order, backups and restores.
// Uses the real accounts hub and real signatures. Run: npm run admintest
import { DatabaseSync } from 'node:sqlite';
import { Hub, HubConn, Att, initSchema, Sql, randomLetters, KEY_LEN } from '../server/friends';
import { AdminHub, DAY } from '../server/admin-hub';
import { AdminCore, initAdmin, IDLE_MS } from '../server/admin/core';
import { verifyAccess } from '../server/admin/access';
import { b64u } from '../server/passkey';
import { MatchOver, Seat } from '../server/account';
import { R, sumWL, pack } from '../src/record';

let fails = 0; const ok = (c: unknown, w: string) => { console.log((c ? '  ok   ' : '  FAIL ') + w); if (!c) fails++; };
const enc = (s: string) => new TextEncoder().encode(s);
const sha = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));
const open = (): Sql => { const db = new DatabaseSync(':memory:'); return (q, ...a) => (/^\s*select|returning/i.test(q) ? db.prepare(q).all(...a) as any[] : (db.prepare(q).run(...a), [])); };
let clock = Date.parse('2026-12-26T12:00:00Z'); const now = () => clock;

// ---------- lock 1: Cloudflare Access ----------
console.log('Cloudflare Access');
{
  const mk = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>;
  const good = await mk(), evil = await mk(), pub = { ...(await crypto.subtle.exportKey('jwk', good.publicKey)), kid: 'k1' };
  const cfg = { team: 'myteam', aud: 'AUD1', email: 'Boss@example.com' };
  const base = { iss: 'https://myteam.cloudflareaccess.com', aud: ['AUD1'], email: 'boss@example.com', exp: clock / 1000 + 600 };
  const jwt = async (body: any, k = good, head: any = { alg: 'RS256', kid: 'k1' }) => { const t = b64u.enc(enc(JSON.stringify(head))) + '.' + b64u.enc(enc(JSON.stringify(body))); return t + '.' + b64u.enc(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k.privateKey, enc(t)))); };
  const pass = (t: string | null) => verifyAccess(t, cfg, async () => [pub], clock).then(() => true, () => false);
  ok(await pass(await jwt(base)), 'the admin email gets through');
  ok(!await pass(null), 'nothing without a note from Access');
  ok(!await pass(await jwt({ ...base, email: 'other@example.com' })), 'another email is refused');
  ok(!await pass(await jwt({ ...base, email: undefined })), 'no email is refused');
  ok(!await pass(await jwt({ ...base, aud: ['OTHER'] })), 'a note for another application is refused');
  ok(!await pass(await jwt({ ...base, iss: 'https://evil.cloudflareaccess.com' })), 'another team is refused');
  ok(!await pass(await jwt({ ...base, exp: clock / 1000 - 1 })), 'an old note is refused');
  ok(!await pass(await jwt(base, evil)), 'a forged signature is refused');
  ok(!await pass(await jwt(base, good, { alg: 'none', kid: 'k1' })), 'an unsigned note is refused');
}

// ---------- the accounts ----------
const sql = open(); initSchema(sql);
const conns = new Map<object, HubConn>();
const hub = new Hub(sql, () => [...conns.values()], now); hub.fwAdmin = '';
const adm = new AdminHub(hub);
class P {
  got: any[] = []; att: Att | null = null; shut = false; c: HubConn;
  constructor(public key = randomLetters(KEY_LEN)) { const raw = {}; this.c = { raw, send: s => { this.got.push(JSON.parse(s)); }, close: () => { this.shut = true; conns.delete(raw); }, att: () => this.att, setAtt: a => { this.att = a; } }; conns.set(raw, this.c); }
  send(m: any) { return hub.message(this.c, JSON.stringify(m)); }
  async hello(name: string, o = {}) { await this.send({ k: 'hello', key: this.key, name, ...o }); return this; }
  last(k: string) { return [...this.got].reverse().find(m => m.k === k); }
  get pid() { return this.att!.pid; } get code() { return this.last('me')?.code as string; }
}
const boss = await new P().hello('Attila'); hub.fwAdmin = boss.code; await boss.send({ k: 'fwclaim', slot: 'attila' });
const ann = await new P().hello('Ann'), bob = await new P().hello('Bob');
await ann.send({ k: 'add', code: bob.code }); await bob.send({ k: 'accept', code: ann.code });

// ---------- lock 2 ----------
const O = 'https://brinkline-admin.example.workers.dev';
const asql = open(); initAdmin(asql);
const cfg = { setupKey: 'a long setup key' };
const core = new AdminCore(asql, async (op, args) => JSON.parse(JSON.stringify(await adm.run(op, JSON.parse(JSON.stringify(args))))), cfg, now);
class Key { // a pretend phone with one passkey
  id = b64u.enc(crypto.getRandomValues(new Uint8Array(16))); uv = true; pair!: CryptoKeyPair;
  async make() { this.pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair; return this; }
  async ad(at: Uint8Array<ArrayBufferLike> = new Uint8Array()) { const a = new Uint8Array(37 + at.length); a.set(await sha(enc(new URL(O).hostname))); a[32] = (this.uv ? 5 : 1) | (at.length ? 0x40 : 0); a.set(at, 37); return a; }
  async create(chal: string, origin = O) {
    const j = await crypto.subtle.exportKey('jwk', this.pair.publicKey), id = b64u.dec(this.id);
    const cose = [0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32, ...b64u.dec(j.x!), 0x22, 0x58, 32, ...b64u.dec(j.y!)];
    const ad = await this.ad(new Uint8Array([...new Uint8Array(16), 0, id.length, ...id, ...cose]));
    const obj = [0xa1, 0x68, ...enc('authData'), 0x58, ad.length, ...ad];
    return { id: this.id, clientDataJSON: b64u.enc(enc(JSON.stringify({ type: 'webauthn.create', challenge: chal, origin }))), attestationObject: b64u.enc(new Uint8Array(obj)) };
  }
  async get(chal: string, origin = O) {
    const cd = enc(JSON.stringify({ type: 'webauthn.get', challenge: chal, origin })), ad = await this.ad();
    const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.pair.privateKey, new Uint8Array([...ad, ...await sha(cd)])));
    const int = (x: Uint8Array) => { let i = 0; while (i < 31 && !x[i]) i++; let v = [...x.slice(i)]; if (v[0] & 0x80) v = [0, ...v]; return [2, v.length, ...v]; };
    const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
    return { id: this.id, clientDataJSON: b64u.enc(cd), authenticatorData: b64u.enc(ad), signature: b64u.enc(new Uint8Array([0x30, body.length, ...body])) };
  }
}
class Page {
  jar = '';
  async post(path: string, body: any, o: { origin?: string; type?: string; method?: string } = {}) {
    const r = await core.handle(new Request(O + '/api/' + path, { method: o.method || 'POST', headers: { Origin: o.origin ?? O, 'Content-Type': o.type || 'application/json', Cookie: this.jar }, body: o.method === 'GET' ? undefined : JSON.stringify(body) }));
    const c = r.headers.get('set-cookie'); if (c) this.jar = c.split(';')[0];
    return { status: r.status, cookie: c, ...(await r.json() as any) };
  }
  async login(k: Key) { const c = await this.post('chal', { for: 'login' }); return this.post('login', { cred: await k.get(c.chal) }); }
  look(op: string, args = {}) { return this.post('do', { op, args }); }
  async change(op: string, args: any, k: Key) { const c = await this.post('chal', { for: 'order', op, args }); return this.post('do', { op, args, cred: await k.get(c.chal) }); }
}
const phone = await new Key().make(), other = await new Key().make(), pg = new Page();

console.log('setup and signing in');
{
  let st = await pg.post('state', {}); ok(st.setup && !st.keys && !st.in, 'fresh console: only setup is open');
  ok((await pg.look('accounts')).status === 401, 'no accounts without a session');
  let c = await pg.post('chal', { for: 'setup' });
  ok((await pg.post('setup', { key: 'wrong', cred: await phone.create(c.chal) })).status === 403, 'a wrong setup key is refused');
  phone.uv = false; c = await pg.post('chal', { for: 'setup' });
  ok(!(await pg.post('setup', { key: cfg.setupKey, cred: await phone.create(c.chal) })).ok, 'a passkey without Face ID, fingerprint or PIN is refused'); phone.uv = true;
  c = await pg.post('chal', { for: 'setup' });
  const r = await pg.post('setup', { key: cfg.setupKey, label: 'My iPhone', cred: await phone.create(c.chal) });
  ok(r.ok && /Secure; HttpOnly; SameSite=Strict/.test(r.cookie), 'the right key makes the first passkey and signs in with a locked-down cookie');
  c = await pg.post('chal', { for: 'setup' });
  ok((await new Page().post('setup', { key: cfg.setupKey, cred: await other.create(c.chal) })).status === 403, 'the setup key works only once');
  await pg.post('lock', {}); ok((await pg.look('accounts')).status === 401, 'Lock ends the session');
  ok((await pg.login(other)).status === 403, 'an unknown passkey cannot sign in');
  const c2 = await pg.post('chal', { for: 'login' });
  ok((await pg.post('login', { cred: await phone.get(c2.chal, 'https://evil.example') })).status === 403, 'a passkey answer from another website is refused');
  const c3 = await pg.post('chal', { for: 'login' }), cred = await phone.get(c3.chal);
  ok((await pg.post('login', { cred })).ok, 'the admin passkey signs in');
  ok((await new Page().post('login', { cred })).status === 403, 'the same answer cannot be used twice');
  ok((await pg.post('do', { op: 'accounts' }, { origin: 'https://attila8080.github.io' })).status === 403, 'the game page cannot call the console');
  ok((await pg.post('do', { op: 'accounts' }, { type: 'text/plain' })).status === 403, 'a plain form from another site is refused');
  clock += IDLE_MS + 1000; ok((await pg.look('accounts')).status === 401, 'locks itself after 15 quiet minutes');
  await pg.login(phone);
  for (let i = 0; i < 12; i++) { clock += 11 * 60e3; await pg.look('log'); }
  ok((await pg.look('accounts')).status === 401, 'locks after two hours even when busy');
  await pg.login(phone);
}

console.log('one check, one order');
{
  const c = await pg.post('chal', { for: 'order', op: 'suspend', args: { pid: ann.pid } }), cred = await phone.get(c.chal);
  ok((await pg.post('do', { op: 'remove', args: { pid: ann.pid }, cred })).status === 403, 'a check made for Suspend cannot delete');
  const c2 = await pg.post('chal', { for: 'order', op: 'suspend', args: { pid: ann.pid } });
  ok((await pg.post('do', { op: 'suspend', args: { pid: bob.pid }, cred: await phone.get(c2.chal) })).status === 403, 'a check made for one player cannot be used on another');
  ok((await pg.post('do', { op: 'suspend', args: { pid: ann.pid } })).status === 403, 'no change without a check');
  const c3 = await pg.post('chal', { for: 'order', op: 'suspend', args: { pid: ann.pid } }); clock += 3 * 60e3;
  ok((await pg.post('do', { op: 'suspend', args: { pid: ann.pid }, cred: await phone.get(c3.chal) })).status === 403, 'a check runs out after two minutes');
  ok(hub.state(ann.pid) === '' && hub.state(bob.pid) === '', 'and nobody was touched');
  ok(!(await pg.look('dump')).ok && !(await pg.look('due')).ok, 'internal orders cannot be asked for from the page');
  ok(!(await pg.look('constructor')).ok && !(await adm.run('toString', {})).ok, 'made-up orders are refused');
}

console.log('accounts');
const annPid = ann.pid, bobPid = bob.pid, bossPid = boss.pid;
{
  const l = await pg.look('accounts'); ok(l.rows.length === 3 && l.counts.all === 3 && l.counts.risk === 3, 'lists every account, and who has no way back in');
  ok((await pg.look('accounts', { q: ann.code.slice(0, 3) + '-' + ann.code.slice(3).toLowerCase() })).rows[0]?.id === annPid, 'finds by friend code');
  ok((await pg.look('accounts', { q: '%' })).rows.length === 0 && (await pg.look('accounts', { q: "' OR 1=1 --" })).rows.length === 0, 'odd searches find nothing');
  const a = (await pg.look('account', { pid: annPid })).account; ok(a.friends[0] === 'Bob' && a.main && !JSON.stringify(a).includes(sql('SELECT khash FROM players WHERE id = ?', annPid)[0].khash), 'shows friends and sign-ins, never a key');
  ok(!(await pg.change('remove', { pid: bossPid }, phone)).ok && !(await pg.change('signOutAll', { pid: bossPid }, phone)).ok, "the admin's own account cannot be locked out");
  const s = await pg.change('suspend', { pid: annPid }, phone); ok(s.ok && ann.shut, 'suspending signs the player out at once');
  const again = await new P(ann.key).hello('Ann'); ok(again.shut && again.last('err')?.closed && !again.last('me'), 'a suspended player cannot come back in');
  ok(!(await pg.change('recover', { pid: annPid }, phone)).ok, 'no recovery code for a closed account');
  await pg.change('unsuspend', { pid: annPid }, phone); ok((await new P(ann.key).hello('Ann')).last('me')?.code === ann.code, 'lifting it lets them back in');
}

console.log('recovery');
{
  await pg.change('signOutAll', { pid: annPid }, phone);
  const lost = await new P(ann.key).hello('Ann', { restore: true }); ok(!lost.last('me'), 'signed out everywhere: the old key and backup code are dead');
  const r = await pg.change('recover', { pid: annPid }, phone); ok(/^[A-Z]{4}-[A-Z]{4}$/.test(r.code), `an 8-letter code (${r.code})`);
  ok(!JSON.stringify(sql('SELECT * FROM recover')).includes(r.code.replace('-', '')), 'only a hash of it is stored');
  ok(!JSON.stringify(asql('SELECT * FROM log')).includes(r.code), 'and it is not in the log');
  const back = await new P().hello('x', { link: r.code }); ok(back.last('me')?.code === ann.code && back.last('me')?.name === 'Ann', 'the code signs a new device in to the account');
  ok(!(await new P().hello('y', { link: r.code })).last('me'), 'it works once');
  const r2 = await pg.change('recover', { pid: annPid }, phone); clock += 31 * 60e3; ok(!(await new P().hello('z', { link: r2.code })).last('me'), 'and only for 30 minutes');
  await pg.login(phone); const r3 = await pg.change('recover', { pid: annPid }, phone), r4 = await pg.change('recover', { pid: annPid }, phone);
  ok(!(await new P().hello('z', { link: r3.code })).last('me') && !!(await new P().hello('z', { link: r4.code })).last('me'), 'a new code cancels the one before');
}

console.log('results, packs and names');
{
  const seat = (fc: string, side: string, team: number, r: R, foes: string[]): Seat => ({ fc, side, team, foes, r, left: false, place: r === R.win ? 1 : 2, score: 100, kills: 9, lost: 5, masts: 1, caps: 0, powers: 2, grade: 60, apm: 40, seat: 0, skip: false, dev: 0, units: [], used: [] });
  const annCode = hub.player(annPid)!.code, bobCode = hub.player(bobPid)!.code; let mid = 100;
  const play = (win: string, size = '1v1', extra: Seat[] = []): MatchOver => { clock += 60e3; const m = { id: ++mid, secs: 900, mode: 'destroy', size, map: 'fault-line', versus: true, bots: false, seats: [seat(annCode, 'us', 0, win === annCode ? R.win : R.loss, ['china']), seat(bobCode, 'china', 1, win === bobCode ? R.win : R.loss, ['us']), ...extra] }; hub.acc.finish(m); return m; };
  const wl = (pid: string) => sumWL(hub.acc.rec(pid)!.played).join();
  await pg.login(phone);
  ok((await pg.look('account', { pid: annPid })).account.rec === null && (await pg.look('accounts', { f: 'never' })).rows.length === 3, 'nobody has played yet');
  const m1 = play(annCode), m2 = play(bobCode); const a = (await pg.look('account', { pid: annPid })).account;
  ok(a.rec.w === 1 && a.rec.l === 1 && a.rec.played[0].side === 'us' && a.rec.last[0].id === m2.id && a.rec.last[0].others[0].name === 'Bob' && a.rec.last[0].map === 'fault-line', 'shows wins and losses by side and the last five, newest first');
  ok((await pg.look('accounts')).counts.never === 1, 'counts who never played');
  const c = await pg.change('amend', { pid: annPid, id: m1.id, to: 'cancelled' }, phone); ok(c.ok && wl(annPid) === '0,1' && wl(bobPid) === '1,0', 'cancelling a match takes it from both players: ' + c.note);
  await pg.change('amend', { pid: annPid, id: m1.id, to: 'lost' }, phone); ok(wl(annPid) === '0,2' && wl(bobPid) === '2,0', 'a corrected match swaps the win and the loss');
  ok(!(await pg.change('amend', { pid: annPid, id: m1.id, to: 'lost' }, phone)).ok && !(await pg.change('amend', { pid: annPid, id: 5, to: 'won' }, phone)).ok && !(await pg.change('amend', { pid: annPid, id: m1.id, to: 'x' }, phone)).ok, 'the same result again, an unknown match and a made-up result are refused');
  ok((await pg.look('amend', { pid: annPid, id: m1.id, to: 'won' })).status === 403 && wl(annPid) === '0,2', 'no correction without a passkey check');
  const m3 = play(annCode, 'ffa3'); ok(!(await pg.change('amend', { pid: annPid, id: m3.id, to: 'lost' }, phone)).ok, 'in a free-for-all a loss cannot be set, only who won');

  const g = await pg.change('grant', { pid: annPid, item: 'ashen' }, phone); ok(g.ok && hub.acc.packs(annPid)[0].item === 'ashen' && (await pg.look('accounts', { f: 'paid' })).rows.some((r: any) => r.id === annPid), 'gives a paid side: ' + g.note);
  ok(!(await pg.change('grant', { pid: annPid, item: 'ashen' }, phone)).ok && !(await pg.change('grant', { pid: annPid, item: 'gold' }, phone)).ok, 'not twice, and nothing made up');
  hub.acc.grant(bobPid, 'recast', 'bought', 'order-1'); await pg.change('revoke', { pid: bobPid, item: 'recast' }, phone); ok(!hub.acc.packs(bobPid).length, 'takes one back');
  await pg.change('grant', { pid: bobPid, item: 'recast' }, phone); ok(hub.acc.packs(bobPid)[0]?.src === 'bought' && sql('SELECT ref FROM grants WHERE pid = ?', bobPid)[0].ref === 'order-1', 'giving it back still says it was bought, with the order number');
  ok(!(await pg.change('revoke', { pid: bossPid, item: 'ashen' }, phone)).ok, 'the original players keep everything');

  await pg.change('resetName', { pid: bobPid, ban: true }, phone); ok(hub.acc.taken('B0b', annPid).includes('not allowed') && (await pg.look('names')).rows.includes('bob'), 'a banned name cannot be picked again, look-alikes too');
  await pg.change('unban', { name: 'bob' }, phone); ok(!hub.acc.taken('Bob', bobPid) && !(await pg.look('names')).rows.length, 'and can be allowed again'); hub.acc.giveName(bobPid, 'Bob');

  // a roll back keeps corrections and adds what came after the copy
  await pg.look('backupNow'); const id = (await pg.look('backups')).rows[0].id, m4 = play(annCode);
  await pg.change('amend', { pid: annPid, id: m2.id, to: 'cancelled' }, phone); const today = pack(hub.acc.rec(annPid)!);
  const rb = await pg.change('rollback', { pid: annPid, id }, phone); ok(pack(hub.acc.rec(annPid)!) === today && hub.acc.rec(annPid)!.last.some(e => e.id === m4.id), 'a roll back adds the match since, and keeps a match cancelled since cancelled: ' + rb.note);

  // damage: the nightly run mends it from the newest good copy
  sql("UPDATE rec SET d = substr(d, 1, 20) || 'x' || substr(d, 22) WHERE pid = ?", annPid); ok(hub.acc.damaged().join() === annPid && (await pg.look('account', { pid: annPid })).account.rec.damaged, 'a damaged record is noticed');
  await pg.look('backupNow'); const m5 = play(annCode); await core.nightly(); // the newest copy holds the damage: it must use the one before
  const rec = hub.acc.rec(annPid)!; ok(!hub.acc.damaged().length && rec.last.some(e => e.id === m5.id) && rec.last.some(e => e.id === m1.id) && !(await pg.look('account', { pid: annPid })).account.rec.damaged, 'and mended at night from the newest good copy, plus the match since');
  ok((await pg.look('log')).rows.some((l: any) => l.who === 'Nightly' && l.what.startsWith('Repaired the damaged record of Ann')), 'which the log says');
  const idle = await new P().hello('Idler'), idlePid = idle.pid; conns.clear(); clock += 31 * DAY; await core.nightly();
  ok(!hub.player(idlePid) && !!hub.player(annPid) && !!hub.player(bobPid), 'an account never used goes after 30 days; the others stay');
  await pg.login(phone); ok((await pg.look('log')).rows.some((l: any) => /Erased 1 account never used.*Idler/.test(l.what)), 'which the log says too');
}

console.log('scores and clans');
{
  const cs = hub.scores.clans, as = async (pid: string, m: any) => cs.message({ raw: {}, send: () => {}, close: () => {}, att: () => null, setAtt: () => {} } as any, hub.player(pid)! as any, m);
  await pg.login(phone); const a = (await pg.look('account', { pid: annPid })).account; ok(a.score?.n > 0, `shows season points ${a.score?.pts} and rating ${a.score?.rating}`);
  const r = await pg.change('correct', { pid: annPid, pts: 321 }, phone), b = (await pg.look('account', { pid: annPid })).account.score; ok(r.ok && b.pts === 321 && b.rating === a.score.rating, 'season points corrected, rating left alone: ' + r.note);
  await pg.change('correct', { pid: annPid, rating: 1111 }, phone); ok(hub.scores.row(annPid).rating === 1111 && hub.scores.row(annPid).pts === 321, 'and the other way round');
  ok(!(await pg.change('correct', { pid: annPid, pts: -5 }, phone)).ok && !(await pg.change('correct', { pid: annPid, rating: '1200' }, phone)).ok && !(await pg.change('correct', { pid: annPid }, phone)).ok, 'odd numbers are refused');
  const inTable = () => hub.scores.table(bobPid, { t: 'season' }).rows.some(x => x.name === 'Ann');
  await pg.change('hide', { pid: annPid, on: true }, phone); const hid = !inTable(); await pg.change('hide', { pid: annPid, on: false }, phone); ok(hid && inTable(), 'hides a player from the tables and puts them back');
  hub.acc.onDispute([annPid]); ok((await pg.look('accounts', { f: 'disputed' })).rows.map((x: any) => x.id).join() === annPid, 'finds players with disputed matches');

  await as(annPid, { do: 'new', name: 'Rude Lot', tag: 'RUDE' }); const id = cs.of(annPid)!.clan; await as(bobPid, { do: 'ask', id }); await as(annPid, { do: 'let', code: hub.player(bobPid)!.code });
  await as(bossPid, { do: 'report', id }); const l = await pg.look('clans', { f: 'reported' }); ok(l.reported === 1 && l.rows[0].id === id && (await pg.look('accounts')).counts.reported === 1, 'lists clans with a reported name');
  ok((await pg.look('clans', { q: 'rude' })).rows.length === 1 && !(await pg.look('clans', { q: "%' OR 1=1" })).rows.length, 'finds a clan');
  ok((await pg.look('clanClose', { id })).status === 403 && cs.get(id), 'nothing changes without a passkey check');
  await pg.change('clanOk', { id }, phone); ok(!cs.get(id)!.reports, 'keeping a name clears its reports');
  const n = await pg.change('clanName', { id }, phone); ok(/^Clan \d{4}$/.test(cs.get(id)!.name) && !(await pg.look('clans', { q: 'rude' })).rows.length, 'resets a name: ' + n.note);
  const mem = (await pg.look('clan', { id })).clan.members; ok(mem.length === 2 && mem[0].name === 'Ann' && mem[0].role === 2, 'shows the members, leader first');
  await pg.change('clanLead', { id, pid: bobPid }, phone); ok(cs.of(bobPid)!.role === 2 && cs.of(annPid)!.role === 1, 'changes the leader');
  await pg.change('clanOut', { id, pid: bobPid }, phone); ok(!cs.of(bobPid) && cs.of(annPid)!.role === 2, 'removes the leader, and someone else leads');
  ok(!(await pg.change('clanOut', { id, pid: bobPid }, phone)).ok && !(await pg.change('clanName', { id: 'x' }, phone)).ok, 'someone who left, or a made-up clan, is refused');
  await pg.change('clanClose', { id }, phone); ok(!cs.get(id) && !cs.of(annPid), 'closes a clan');
}

console.log('backups, delete and erase');
{
  await pg.look('backupNow'); const id = (await pg.look('backups')).rows[0].id;
  await pg.change('remove', { pid: bobPid }, phone);
  ok(hub.byCode(bob.code) === null && !hub.list(annPid).length, 'a deleted player disappears from friends lists');
  await pg.change('bringBack', { pid: bobPid }, phone); ok(hub.list(annPid)[0]?.name === 'Bob', 'and comes back with their friends');
  const nm = await pg.change('resetName', { pid: annPid }, phone); ok(/^Commander \d+$/.test(hub.player(annPid)!.name), 'name reset: ' + nm.note);
  hub.dropLink(annPid, bobPid); hub.dropLink(bobPid, annPid);
  await pg.change('rollback', { pid: annPid, id }, phone); ok(hub.player(annPid)!.name === 'Ann' && hub.link(annPid, bobPid) === 'f' && hub.link(bobPid, annPid) === 'f', 'rolling one player back restores their name and friends');
  sql("INSERT INTO clanpts VALUES (1, ?, 'A', 40, 8107, 1, 1, 0)", bobPid); hub.scores.correct(bobPid, 1100, 40);
  await pg.look('backupNow'); const id2 = (await pg.look('backups')).rows[0].id;
  await pg.change('remove', { pid: bobPid }, phone); await core.nightly(); ok(hub.player(bobPid), 'still there the same night');
  clock += 30 * DAY + 1000; const before = await pg.login(phone); ok(before.ok, 'a month later');
  // the backup is too old to keep by now, so hold a copy of it the way a downloaded file would
  const kept = (await pg.change('download', { id: id2 }, phone)).dump; await core.nightly();
  ok(!hub.player(bobPid) && !sql('SELECT * FROM score WHERE pid = ?', bobPid).length && !JSON.stringify(sql('SELECT * FROM links')).includes(bobPid), 'erased for good after 30 days, from every table');
  ok(sql('SELECT SUM(pts) AS n FROM clanpts')[0].n === 40 && !JSON.stringify(sql('SELECT * FROM clanpts')).includes(bobPid), "the clan keeps the points, without the player's id");
  ok(!(await pg.look('backups')).rows.some((b: any) => b.id === id), 'old copies are gone after 30 days');
  await pg.change('import', { text: JSON.stringify(kept) }, phone); const id3 = (await pg.look('backups')).rows[0].id;
  hub.sql('UPDATE players SET name = ? WHERE id = ?', 'Broken', annPid);
  const rr = await pg.change('restoreAll', { id: id3 }, phone); ok(rr.ok && hub.player(annPid)!.name === 'Ann', 'restoring everyone brings the data back');
  ok(!hub.player(bobPid) && !sql('SELECT * FROM score WHERE pid = ?', bobPid).length && sql('SELECT SUM(pts) AS n FROM clanpts')[0].n === 40 && !JSON.stringify(sql('SELECT * FROM clanpts')).includes(bobPid), 'but not a player who was erased');
  ok((await pg.look('backups')).rows[0].why === 'Before restoring everyone', 'the state just before is kept, to undo it');
  for (let i = 0; i < 40; i++) { clock += DAY; await core.nightly(); }
  const n = (await pg.login(phone), await pg.look('backups')).rows.filter((b: any) => b.why === 'Nightly').length; ok(n >= 10 && n <= 13, `40 nights leave ${n} copies: a week of daily ones, then weekly`);
}

console.log('passkeys and log');
{
  ok(!(await pg.change('dropKey', { id: phone.id }, phone)).ok, 'the only passkey cannot be removed');
  const mk = async () => { const c = await pg.post('chal', { for: 'order', op: 'saveKey', args: {} }); return pg.post('do', { op: 'saveKey', key: { label: 'Spare', cred: await other.create(c.chal) } }); };
  ok((await mk()).status === 403, 'no new passkey without checking the old one'); await pg.change('addKey', {}, phone); ok((await mk()).ok, 'a spare can be added after the check');
  ok((await new Page().login(other)).ok, 'the spare signs in');
  cfg.setupKey = 'a second setup key!'; const p2 = new Page(), third = await new Key().make(); const c = await p2.post('chal', { for: 'setup' });
  ok((await p2.post('setup', { key: cfg.setupKey, cred: await third.create(c.chal) })).ok, 'lost passkeys: a changed setup key makes one more');
  const l = (await pg.look('log')).rows; ok(l.some((x: any) => x.who === 'My iPhone' && x.what.startsWith('Suspended Ann')) || (await pg.look('log', { before: l.at(-1).id })).rows.some((x: any) => x.what.startsWith('Suspended Ann')), 'the log says who did what');
  ok(asql("SELECT * FROM log WHERE who = '!'").length >= 3, 'refused tries are logged');
  for (let i = 0; i < 6; i++) { const c = await p2.post('chal', { for: 'setup' }); cfg.setupKey = 'third setup key ' + 1; const r = await p2.post('setup', { key: 'guess', cred: await third.create(c.chal) }); if (i === 5) ok(r.status === 429, 'five wrong setup keys an hour, then no more'); }
}
console.log(fails ? `${fails} FAILED` : 'all admin console tests passed');
process.exit(fails ? 1 : 0);
