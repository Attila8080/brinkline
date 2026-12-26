// Accounts: records that add up, unpack and repair, unique gamer tags, results from real rooms, packs, tidy-up
// and the size of one account on disk. Run: npm run accounttest
import './env';
import WebSocket from 'ws';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROTOCOL } from '../src/net';
import { startRelay } from '../server/node-relay';
import { Room } from '../server/room';
import { Hub, initSchema, randomLetters, KEY_LEN, Sql } from '../server/friends';
import { Accounts, MatchOver, Seat, EMPTY_DAYS, TAG_DAYS } from '../server/account';
import { emptyRec, pack, unpack, addResult, addAi, amend, replay, sumWL, xpOf, R, Result, REC_MAPS, REC_MODES, REC_SIDES, tagNorm, tagOk, readMissions, GRADES } from '../src/record';
import { MAPS } from '../src/map';
import { WIN_KEYS, SIDE_KEYS } from '../src/data';
import { CAMPAIGNS } from '../src/campaigns';
import { grade } from '../src/report';

let fails = 0;
const ok = (c: unknown, what: string) => { console.log((c ? '  ok   ' : '  FAIL ') + what); if (!c) fails++; };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const rnd = (n: number) => Math.floor(Math.random() * n);
const res = (i: number, sides = 2): Result => ({ id: 1 + rnd(2 ** 30 - 1), at: 500000 + i * 40, r: rnd(2) as R, left: false, side: rnd(sides), foes: 1 << rnd(sides), mode: rnd(5), size: 1 + rnd(6), map: rnd(20), secs: 300 + rnd(1800), grade: rnd(101), apm: rnd(120), place: 1 + rnd(4), kills: rnd(150), lost: rnd(150), masts: rnd(9), caps: rnd(3), powers: rnd(15), streak: 0, best: 0, others: [{ p: rnd(2 ** 28), foe: true }], x: [1000 + rnd(200), 1000, 120, -7] });
const same = (a: unknown, b: unknown) => pack(a as any) === pack(b as any);

console.log('record');
{
  ok(MAPS.every(m => REC_MAPS.includes(m.id)) && WIN_KEYS.every(k => REC_MODES.includes(k)) && SIDE_KEYS.every(k => REC_SIDES.includes(k)), 'every map, mode and side has a place in the lists');
  ok(Array.from({ length: 101 }, (_, i) => grade(i)).every(g => GRADES.includes(g)), 'every grade has a place in the list');
  ok(CAMPAIGNS.flatMap(c => c.missions).every(m => readMissions(m.id + ':4')[m.id] === GRADES[4]), 'every mission id can be kept');
  const r = emptyRec(), all: Result[] = []; for (let i = 0; i < 400; i++) { const e = res(i, 7); all.push(e); addResult(r, e); }
  for (let i = 0; i < 50; i++) addAi(r, i + 1, rnd(7), i % 2 === 0, 600);
  const line = pack(r), back = unpack(line)!;
  ok(back && pack(back) === line && back.last.length === 5, `packs and unpacks the same (${line.length} letters after 450 matches with all 7 sides)`);
  ok(sumWL(back.played)[0] === all.filter(e => e.r === R.win).length && sumWL(back.played).join() === sumWL(back.vs).join() && sumWL(back.mode).join() === sumWL(back.size).join(), 'the totals agree with each other and with the matches');
  ok(xpOf(back) === 400 * 100 + sumWL(back.played)[0] * 50, 'experience follows from the totals');
  let caught = 0; for (let i = 0; i < line.length; i++) { const c = line[i] === 'A' ? 'B' : 'A'; if (!unpack(line.slice(0, i) + c + line.slice(i + 1))) caught++; }
  ok(caught === line.length, 'the checksum catches any one letter changed');
  ok(!unpack(line.slice(0, -9)) && !unpack('') && !unpack(null), 'and a line cut short');
  ok(!addResult(back, all[399]) && same(back, r), 'the same match is never counted twice');
  // cancel and correct
  const a = emptyRec(), b = emptyRec(), es = Array.from({ length: 9 }, (_, i) => res(i));
  for (const e of es) addResult(a, e); amend(a, es[6].id, R.none);
  for (const e of es) addResult(b, e.id === es[6].id ? { ...e, r: R.none } : e);
  ok(same(a, b), 'cancelling one of the last five leaves exactly what was there without it, streaks too');
  amend(a, es[6].id, es[6].r); const c = emptyRec(); for (const e of es) addResult(c, e);
  ok(same(a, c), 'and it can be put back');
  ok(!amend(a, es[0].id, R.win), 'older results can not be changed');
  const old = emptyRec(); for (const e of es.slice(0, 5)) addResult(old, e);
  ok(replay(old, c.last) === 4 && same(old, c), 'last night\'s copy + the last five = today, exactly');
}

console.log('gamer tags');
ok(['Attila', 'x y_z-1', 'abc'].every(tagOk) && ['ab', 'a'.repeat(17), 'Älva', ' lead', 'two  spaces', '---', 'x<b>y'].every(t => !tagOk(t)), 'the rule');
ok(tagNorm('Dust Lord') === tagNorm('dust-1ord') && tagNorm('B0SS5') === tagNorm('bosss'), 'look-alikes count as the same');

const PORT = 8798, URL0 = `ws://127.0.0.1:${PORT}`; let shift = 0; const DAY = 864e5;
const relay = await startRelay(PORT, { now: () => Date.now() + shift }), acc = relay.hub.acc, sql = relay.hub.sql;
class P { ws: WebSocket; got: any[] = []; me: any; id = '';
  constructor(public key: string, public name: string) {
    this.ws = new WebSocket(URL0 + '/friends'); this.ws.on('message', d => { const m = JSON.parse(String(d)); this.got.push(m); if (m.k === 'me') { this.me = m; this.id = sql('SELECT id FROM players WHERE code = ?', m.code)[0]?.id; } });
    this.ws.on('open', () => this.send({ k: 'hello', key, name, st: 'menu' }));
  }
  send(m: any) { this.ws.send(JSON.stringify(m)); }
  async wait(f: (m: any) => boolean, ms = 1500) { const t = Date.now(); while (Date.now() - t < ms) { const m = this.got.find(f); if (m) { this.got.splice(this.got.indexOf(m), 1); return m; } await sleep(10); } return null; }
  async ask(m: any, k: string) { this.got = this.got.filter(x => x.k !== k); this.send(m); return this.wait(x => x.k === k); }
}
const ka = randomLetters(KEY_LEN), kb = randomLetters(KEY_LEN);
const A = new P(ka, 'Dust Lord'), first = await A.wait(m => m.k === 'me'); const B = new P(kb, 'DUST-LORD'); await B.wait(m => m.k === 'me'); const C = new P(randomLetters(KEY_LEN), 'Superdufus'); await C.wait(m => m.k === 'me');
ok(first.name === 'Dust Lord', 'a new account gets the name it asks for');
ok(B.me.name !== 'DUST-LORD' && /^DUST-LORD \d+$/.test(B.me.name), `a second player with it gets a number (${B.me.name})`);
ok(C.me.name !== 'Superdufus', 'the four original names can not be taken');
ok((await B.ask({ k: 'name', name: 'Dust L0rd' }, 'err'))?.msg.includes('taken'), 'a look-alike is refused');
ok(await B.ask({ k: 'name', name: 'Iron Bea' }, 'tagok') && B.me.name === 'Iron Bea', 'the first change is free');
ok((await B.ask({ k: 'name', name: 'Iron Bee' }, 'err'))?.msg.includes('30 days'), 'then once every 30 days');
ok(await B.ask({ k: 'name', name: 'IRON Bea' }, 'tagok'), 'changing only capitals is always fine');
shift = (TAG_DAYS + 1) * DAY; await B.ask({ k: 'name', name: 'Bea Two' }, 'tagok');
ok((await C.ask({ k: 'name', name: 'Iron Bea' }, 'err'))?.msg.includes('given up'), 'a tag given up is held for 30 days');
shift += (TAG_DAYS + 1) * DAY; ok(await C.ask({ k: 'name', name: 'Iron Bea' }, 'tagok'), 'then anyone may have it');
acc.blockTag('Bad Word'); shift += 40 * DAY; ok((await C.ask({ k: 'name', name: 'bad-w0rd' }, 'err'))?.msg.includes('not allowed'), 'a tag blocked by the admin stays blocked');
ok(acc.giveName(C.id, 'Commander 500') === 'Commander 500' && await C.ask({ k: 'name', name: 'Cee' }, 'tagok'), 'after a reset by the admin the player may choose again at once');
B.ws.close(); await sleep(40); const B2 = new P(kb, 'Some old name'); ok((await B2.wait(m => m.k === 'me'))?.name === 'Bea Two', 'signing in keeps the account\'s name, whatever this browser had');

console.log('matches from a real room');
const ticket = async (p: P) => (await p.ask({ k: 'ticket' }, 'ticket')).t;
const open = (q: string) => new Promise<{ ws: WebSocket; you: number; code: string }>(r => { const ws = new WebSocket(`${URL0}/ws?v=${PROTOCOL}&${q}`); ws.on('message', d => { const m = JSON.parse(String(d)); if (m.k === 'welcome') r({ ws, you: m.you, code: m.code }); }); });
const play = async (mapless = false) => {
  const a = await open(`create=1&name=a&t=${await ticket(A)}`), b = await open(`code=${a.code}&name=b&t=${await ticket(B2)}`); await sleep(40);
  a.ws.send(JSON.stringify({ k: 'start', cfg: { delay: 5, mode: 'ffa', map: 'random', win: 'destroy', players: [{ pid: 0, name: 'a', peer: a.you, team: 0, side: 'us' }, { pid: 1, name: 'b', peer: b.you, team: 1, side: 'china' }] } })); await sleep(60);
  const s = [[30, 12, 4, 1, 6, 9000, 0, 0], [12, 30, 2, 0, 3, 1500, 24000, 0]];
  return { a, b, say: (w: { ws: WebSocket }, win: number, m = [71, 48]) => w.ws.send(JSON.stringify({ k: 'res', w: [win], p: 'fault-line', s: mapless ? undefined : s, m })) };
};
{
  A.got = []; const m = await play(); m.say(m.a, m.a.you); m.say(m.b, m.a.you, [52, 30]);
  const v = await A.wait(x => x.k === 'ac'), r = unpack(v?.rec)!; await sleep(50);
  ok(r && r.played.get(0)?.join() === '1,0' && r.vs.get(1)?.join() === '1,0', 'the winner gets a win as US against China');
  ok(r?.last[0].grade === 71 && r.last[0].apm === 48 && REC_MAPS[r.last[0].map] === 'fault-line' && r.kills === 30 && r.streak === 1, 'with map, grade, orders a minute and units destroyed');
  const l = acc.rec(B2.id)!; ok(l.played.get(1)?.join() === '0,1' && l.vs.get(8)?.join() === '0,1' && l.last[0].place === 2, 'the loser a loss as China against US');
  m.a.ws.close(); m.b.ws.close();
  const d = await play(); d.say(d.a, d.a.you); d.say(d.b, d.b.you); await sleep(80);
  ok(acc.rec(A.id)!.last.length === 2 && acc.rec(A.id)!.last[1].r === R.none && sumWL(acc.rec(A.id)!.played).join() === '1,0', 'when the two games disagree it counts for nobody');
  d.a.ws.close(); d.b.ws.close();
  const lone = acc.rec(A.id)!.last[0].id; ok(acc.amend(A.id, lone, R.loss).length === 2 && sumWL(acc.rec(A.id)!.played).join() === '0,1' && sumWL(acc.rec(B2.id)!.played).join() === '1,0', 'a corrected result changes both players');
  acc.amend(B2.id, lone, R.loss); ok(sumWL(acc.rec(A.id)!.played).join() === '1,0', 'and back, from the other side');
}

console.log('leaving early');
{
  const cfg = (n: number, teams: number[], ai: number[] = []) => ({ win: 'destroy', map: 'crossroads', players: teams.map((t, i) => ({ pid: i, team: t, side: 'us', ...(ai.includes(i) ? { ai: 'hard' } : { peer: i + 1 }) })) });
  const room = (teams: number[], mins: number, ai: number[] = []) => {
    const r = new Room('ABCDE'), out: any[] = []; r.onResult = x => out.push(x);
    teams.forEach((_, i) => { if (ai.includes(i)) return; const id = r.join({ send() {}, close() {} }, 'p' + i, !i, 'CDEFG' + 'KMNP'[i]); r.starters.set(id, r.peers.get(id)!.fc); });
    r.nextId = 9; r.locked = true; r.cfg = cfg(teams.length, teams, ai); r.startedAt = Date.now() - mins * 60000; r.matchId = 5;
    return { r, out, of: (i: number) => out[0]?.over?.seats.find((s: any) => s.fc.endsWith('KMNP'[i])) };
  };
  const row = (left: number, outAt = 0, score = 1) => [1, 1, 1, 0, 0, score, outAt, left];
  let t = room([0, 1], 10); t.r.leave(2); t.r.leave(1);
  ok(t.of(0)?.r === R.win && t.of(1)?.r === R.loss && t.of(1).left && !t.of(0).left && !t.out[0].players.length, 'one walks out of a 1v1 after 10 minutes: a loss, and a win for the other, not rated in 4-way');
  t = room([0, 1], 10); t.r.leave(2); t.r.result(1, [2], { s: [row(0, 500), row(1)] });
  ok(t.of(0)?.r === R.win && t.of(1)?.r === R.loss, 'also when the other then loses to the computer that took over');
  t = room([0, 1], 2); t.r.leave(2); t.r.leave(1); ok(!t.out.length, 'inside the first 3 minutes nothing counts');
  t = room([0, 0, 1, 1], 10); t.r.leave(2); for (const i of [1, 3, 4]) t.r.result(i, [1, 2], { s: [row(0), row(1), row(0, 900), row(0, 900)] });
  ok(t.of(0)?.r === R.win && t.of(1)?.r === R.loss && t.of(1).place === 4 && t.of(2)?.r === R.loss, 'leaving a team that wins is still a loss');
  t = room([0, 1, 2], 20); t.r.leave(2); for (const i of [1, 3]) t.r.result(i, [3], { s: [row(0, 9000), row(0, 4000), row(0)] });
  ok(t.of(1)?.r === R.loss && !t.of(1).left && [0, 1, 2].map(i => t.of(i).place).join() === '2,3,1', 'knocked out first, then gone: not leaving early. Places 1, 2, 3');
  t = room([0, 1], 10, [1]); t.r.result(1, [1], { s: [row(0), row(0, 900)] }); ok(t.out[0]?.over && !t.out[0].over.versus, 'one person against the computer is kept apart');
  t = room([0, 1, 2], 10, [2]); t.r.leave(2); t.r.leave(1); ok(!t.out.length, 'the last person leaving while the computer still plays has not won');
}

console.log('computer matches, missions, packs');
{
  const n = () => sumWL(acc.rec(A.id)!.ai).join();
  await A.ask({ k: 'ai', id: 77, side: 'us', won: true, secs: 700 }, 'aiok'); ok(n() === '1,0', 'counted apart');
  await A.ask({ k: 'ai', id: 77, side: 'us', won: true, secs: 700 }, 'aiok'); ok(n() === '1,0', 'sent twice, counted once');
  ok((await A.ask({ k: 'ai', id: 'x', side: 'us' }, 'aiok')) && n() === '1,0', 'nonsense is thrown away');
  ok((await A.ask({ k: 'prog', d: 'us-t01:4,us-t02:7' }, 'prog')).d === 'us-t01:4,us-t02:7' && (await A.ask({ k: 'prog', d: 'us-t01:9,us-t03:1,<b>:2' }, 'prog')).d === 'us-t01:4,us-t02:7,us-t03:1', 'missions won on two devices are joined, the best grade stays');
  acc.grant(A.id, 'ashen', 'gift'); ok(acc.packs(A.id).map(g => g.item).join() === 'ashen', 'a pack given'); acc.revoke(A.id, 'ashen'); ok(!acc.packs(A.id).length, 'and taken back'); acc.grant(A.id, 'ashen', 'bought', 'ord-1');
}

console.log('damage and recovery');
{
  const over = (id: number): MatchOver => ({ id, secs: 900, mode: 'destroy', size: '1v1', map: 'fault-line', versus: true, bots: false, seats: [A, B2].map((p, i): Seat => ({ fc: p.me.code, side: 'us', team: i, foes: ['us'], r: i ? R.loss : R.win, left: false, place: i + 1, score: 5, kills: 3, lost: 2, masts: 1, caps: 0, powers: 1, grade: 60, apm: 40, seat: 0, skip: false, dev: 0, units: [], used: [] })) });
  const copy = relay.admin.dump().tables as any; acc.finish(over(101)); acc.finish(over(102)); const want = sql('SELECT d FROM rec WHERE pid = ?', A.id)[0].d;
  sql('UPDATE rec SET d = ? WHERE pid = ?', want.replace(/.$/, want.endsWith('A') ? 'B' : 'A'), A.id);
  ok(acc.damaged().join() === A.id, 'the nightly check finds the damaged record'); acc.finish(over(103));
  ok(acc.damaged().join() === A.id && acc.rec(A.id)!.last.length === 1, 'a match played meanwhile is kept'); const n = acc.repair(A.id, copy);
  ok(n === 1 && !acc.damaged().length && sumWL(acc.rec(A.id)!.played)[0] === 2, 'repaired from the copy, with that match added');
  acc.finish(over(104)); const now = sql('SELECT d FROM rec WHERE pid = ?', B2.id)[0].d; acc.repair(B2.id, copy);
  ok(sql('SELECT d FROM rec WHERE pid = ?', B2.id)[0].d === now, 'an undamaged player rolled back keeps the matches since');
  let told: any = null; acc.onMatch = m => { told = m; return new Map([[A.id, [1, -2, 3]]]); };
  acc.finish(over(105)); acc.finish(over(105)); ok(told.players.length === 2 && acc.rec(A.id)!.last.at(-1)!.x.join() === '1,-2,3', 'season scoring is told, and its numbers are kept'); acc.onMatch = () => {};
}

console.log('tidy-up');
{
  C.ws.close(); await sleep(50); acc.sweep(); const D = new P(randomLetters(KEY_LEN), 'Dee'); await D.wait(m => m.k === 'me'); D.ws.close(); await sleep(50);
  const n0 = sql('SELECT COUNT(*) AS n FROM players')[0].n; ok(!acc.sweep().length, 'nothing is erased early'); shift += (EMPTY_DAYS + 2) * DAY;
  const gone = acc.sweep(); ok(gone.length === 1 && gone[0].startsWith('Dee') && sql('SELECT COUNT(*) AS n FROM players')[0].n === n0 - 1, `only the unused account is erased after ${EMPTY_DAYS} days (${gone})`);
  B2.ws.close(); A.send({ k: 'forget' }); ok(await A.wait(m => m.k === 'forgotten') && relay.hub.state(A.id) === 'deleted' && acc.rec(A.id), 'forget me: closed at once, kept 30 days');
  relay.admin.purge(A.id); ok(['rec', 'prog', 'grants'].every(t => !sql(`SELECT 1 FROM ${t} WHERE pid = ?`, A.id).length), 'then erased from every table');
}
relay.close();

console.log('older databases');
{
  const db = new DatabaseSync(':memory:'), s: Sql = (q, ...a) => (/^\s*select/i.test(q) ? db.prepare(q).all(...a) : (db.prepare(q).run(...a), [])) as any[];
  s('CREATE TABLE players(id TEXT PRIMARY KEY, khash TEXT UNIQUE NOT NULL, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL)'); s('CREATE TABLE devices(khash TEXT PRIMARY KEY, pid TEXT NOT NULL)'); s("INSERT INTO devices VALUES ('k1', 'p0')");
  s('CREATE TABLE links(a TEXT NOT NULL, b TEXT NOT NULL, s TEXT NOT NULL, PRIMARY KEY(a, b))'); s('CREATE INDEX links_b ON links(b)'); s("INSERT INTO links VALUES ('p0', 'p1', 'f'), ('p1', 'p0', 'f')");
  ['Max', 'max', 'Jo', 'Commander 47'].forEach((n, i) => s('INSERT INTO players VALUES (?, ?, ?, ?, ?)', 'p' + i, 'h' + i, 'c' + i, n, 100 + i));
  initSchema(s); new Hub(s, () => []); initSchema(s); new Hub(s, () => []);
  const names = s('SELECT name FROM players ORDER BY id').map(r => r.name); ok(names[0] === 'Max' && names[1] !== 'max' && tagOk(names[2]) && names[3] === 'Commander 47', `the oldest keeps the name (${names.join(', ')})`);
  ok(s('SELECT * FROM links').length === 2 && s('SELECT * FROM devices')[0].pid === 'p0' && s("SELECT 1 FROM sqlite_master WHERE name = 'links_b'").length === 1, 'friends and devices survive the smaller tables');
  ok(!s('SELECT 1 FROM players WHERE seen IS NULL OR norm IS NULL').length, 'their 30 days start at the update');
}

console.log('size on disk');
{
  const N = 5000, f = (what: string) => { const p = join(mkdtempSync(join(tmpdir(), 'bl-')), what), db = new DatabaseSync(p); const s: Sql = (q, ...a) => (/^\s*select/i.test(q) ? db.prepare(q).all(...a) : (db.prepare(q).run(...a), [])) as any[]; initSchema(s); const zero = 0; db.exec('BEGIN'); return { s, end: () => { db.exec('COMMIT'); db.exec('VACUUM'); return Math.round((statSync(p).size - zero) / N); } }; };
  const id = () => { let h = ''; for (let i = 0; i < 24; i++) h += '0123456789abcdef'[rnd(16)]; return h; }, hash = () => id() + id() + id().slice(0, 16);
  const player = (s: Sql, i: number) => { const p = id(); s('INSERT INTO players(id, khash, code, name, norm, created, seen, named) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', p, hash(), 'R' + String(i).padStart(5, '0'), 'Commander ' + i, 'commander' + i, 20800, 20900, 20850); return p; };
  const e = f('empty'); for (let i = 0; i < N; i++) player(e.s, i); const empty = e.end();
  const line = (n: number) => { const r = emptyRec(); for (let i = 0; i < n; i++) addResult(r, res(i)); for (let i = 0; i < n; i++) addAi(r, i + 1, rnd(2), true, 900); return pack(r); };
  const g = f('rec'); for (let i = 0; i < N; i++) { const p = player(g.s, i); g.s('INSERT INTO rec(pid, d) VALUES (?, ?)', p, line(10 + (i % 90))); } const played = g.end();
  const h = f('full'); for (let i = 0; i < N; i++) { const p = player(h.s, i); h.s('INSERT INTO rec(pid, d) VALUES (?, ?)', p, line(10 + (i % 90))); h.s('INSERT INTO tags(pid, tag) VALUES (?, ?)', p, 'ABCDEFGHIJK'); h.s('INSERT INTO prog(pid, d) VALUES (?, ?)', p, 'us-t01:4,us-t02:4,us-t03:4,us-t04:4,us-t05:4'); h.s('INSERT INTO grants(pid, item, src, at, ref) VALUES (?, ?, ?, ?, ?)', p, 'ashen', 'bought', 20900, 'ord-123456789012'); h.s('INSERT INTO passkeys(cid, pid, jwk, alg, created) VALUES (?, ?, ?, ?, ?)', id(), p, 'x'.repeat(180), -7, 20800); for (let k = 0; k < 3; k++) h.s('INSERT INTO links(a, b, s) VALUES (?, ?, ?)', p, id(), 'f'); h.s('INSERT INTO devices(khash, pid, dev) VALUES (?, ?, ?)', hash(), p, 'Xbox'); } const full = h.end();
  console.log(`       unused account ${empty} bytes, with matches ${played} (record ${played - empty}), with passkey, pack, 3 friends, missions, second device ${full}`);
  ok(played - empty < 600 && full < 2500, 'one account stays small');
}
console.log(fails ? `${fails} FAILED` : 'all account tests passed');
process.exit(fails ? 1 : 0);
