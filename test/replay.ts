// Match recordings: who is recorded, that a playback is exact, matches against the computer, deleting, the off switch,
// the findings, and what the console sees. Bots play real matches through the relay. Run: npm run replaytest
import './env';
import WebSocket from 'ws';
import { startRelay } from '../server/node-relay';
import { KEY_LEN, randomLetters } from '../server/friends';
import { KEEP_MS, OFF_MS, UNTIL } from '../server/records';
import { Tape, squeeze, unsqueeze, validRecording } from '../src/recording';
import { Replay, soloRecording } from '../src/replay';
import { findFacts } from '../src/find';
import { factReport, validFacts, Facts } from '../src/facts';
import { RecUi, BUILD } from '../src/rec-ui';
import { RelayClient, emptyLobby, seatPeer, buildMatch, applyPreset } from '../src/net';
import { OnlineMatch } from '../src/match';
import { Game, soloSetup } from '../src/game';
import { AI } from '../src/ai';
import { STATS_VER } from '../src/stats';

let fails = 0;
const ok = (c: unknown, what: string) => { console.log((c ? '  ok   ' : '  FAIL ') + what); if (!c) fails++; };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const PORT = 8794, URL0 = `ws://127.0.0.1:${PORT}`; let shift = 0;
const relay = await startRelay(PORT, { now: () => Date.now() + shift, msgRate: 1e6 }), recs = relay.recs;
const rows = (q: string, ...a: any[]) => recs.sql(q, ...a);

/** a signed-in player, as the game's own client talks to the hub */
class P { ws: WebSocket; got: any[] = []; me: any; connected = true;
  constructor(public name: string, public key = randomLetters(KEY_LEN)) { this.ws = new WebSocket(URL0 + '/friends'); this.ws.on('message', d => { const m = JSON.parse(String(d)); this.got.push(m); if (m.k === 'me') this.me = m; this.on?.(m); }); this.ws.on('open', () => this.send({ k: 'hello', key: this.key, name })); }
  on: ((m: any) => void) | null = null;
  send(m: any) { this.ws.send(JSON.stringify(m)); return true; }
  async wait(k: string, ms = 3000) { const t = Date.now(); while (Date.now() - t < ms) { const i = this.got.findIndex(m => m.k === k); if (i >= 0) return this.got.splice(i, 1)[0]; await sleep(5); } return null; }
  async ticket() { this.send({ k: 'ticket' }); return (await this.wait('ticket')).t as string; }
  async say(yes: boolean) { this.got = this.got.filter(m => m.k !== 'rec'); this.send({ k: 'rec', yes }); return this.wait('rec'); }
  get pid() { return relay.hub.sql('SELECT id FROM players WHERE code = ?', this.me.code)[0].id as string; }
}
interface Opt { ais?: any[]; mode?: any; sides?: string[]; builds?: string[]; quitAt?: number; stopAt?: number }
/** bots play a match in a real room. null in ps: a guest. Returns what their screens showed, and whether they were told it is recorded */
async function play(ps: (P | null)[], o: Opt = {}) {
  const bots: any[] = [];
  for (const [i, p] of ps.entries()) {
    const c = new RelayClient(URL0), b: any = { c, q: [] }; bots.push(b); const t = p ? await p.ticket() : undefined;
    await new Promise<void>((res, rej) => { c.onEvent = (e: any) => { if (b.m) b.m.handle(e); else b.q.push(e); if (e.k === 'welcome') res(); if (e.k === 'error') rej(e.msg); }; c.open({ create: !i, code: i ? bots[0].c.code : '', name: 'P' + i, t, build: o.builds?.[i] ?? BUILD }); });
  }
  await sleep(60);
  const l = emptyLobby({ id: bots[0].c.you, name: 'P0' }); l.slots = [{ s: 'human', peer: bots[0].c.you, name: 'P0' }, { s: 'open' }, { s: 'open' }, { s: 'open' }] as any;
  for (const b of bots.slice(1)) seatPeer(l, { id: b.c.you, name: 'x' });
  for (const a of o.ais || []) l.slots[l.slots.findIndex(s => s.s === 'open')] = { s: 'ai', level: a } as any;
  applyPreset(l, o.mode || 'ffa'); const cfg: any = buildMatch(l, 0, 5); cfg.players.forEach((p: any, i: number) => { p.side = (o.sides || ['us', 'china'])[i % (o.sides || ['us', 'china']).length]; });
  bots[0].c.send({ k: 'start', cfg }); await sleep(100);
  let told = false;
  for (const b of bots) { const i = b.q.findIndex((e: any) => e.k === 'msg' && e.d.k === 'start'), e = b.q[i]; told = e.d.rec === true; b.m = new OnlineMatch(b.c, e.d.cfg, () => [0, 'mouse']); b.ai = new AI(b.m.game.me, 'hard', 99 + b.m.game.me); for (const x of b.q.slice(i + 1)) b.m.handle(x); }
  await Promise.all(bots.map(async (b, bi) => {
    const g: Game = b.m.game; let bt = -1;
    while (!g.over && g.world.tick < (o.stopAt || 1e9)) {
      if (o.quitAt && bi === ps.length - 1 && g.world.tick >= o.quitAt) { b.c.close(); return; }
      for (let k = 0; k < 6 && !g.over; k++) { if (g.pl.alive && bt !== g.world.tick) { bt = g.world.tick; for (const c of b.ai.update(g.world)) g.issue(c); } if (!g.tick()) break; }
      await sleep(0);
    }
  }));
  await sleep(150); const g: Game = bots[0].m.game; for (const b of bots) b.c.close(); await sleep(250);
  return { told, tick: g.world.tick, hash: g.world.hash(), win: g.world.winTeam };
}
const latest = async () => { const r = rows('SELECT id, d FROM rec ORDER BY rowid DESC LIMIT 1')[0]; return r ? { id: r.id as string, rec: await unsqueeze(r.d) } : null; };
const count = () => rows('SELECT COUNT(*) AS n FROM rec')[0].n as number;
const run = (rec: any) => { const r = new Replay(rec); while (r.step()); return r; };

console.log('asking');
const A = new P('Ann'), B = new P('Bob'), C = new P('Cat'); for (const p of [A, B, C]) await p.wait('me');  await sleep(100);
{ const s = await A.wait('rec'); ok(s.on === true && s.yes === null && s.n === 0, 'a player is told that matches are recorded and that they have not answered'); }
ok((await A.say(true)).yes === true && (await C.say(true)).yes === true, 'yes is kept');
{ const r = await play([A, B], { stopAt: 3000 }); ok(!r.told && count() === 0, 'not recorded: one of the two has not answered'); }
await B.say(false);
{ const r = await play([A, B], { stopAt: 3000 }); ok(!r.told && count() === 0, 'not recorded: one said no'); }
await B.say(true);
{ const r = await play([A, null], { stopAt: 3000 }); ok(!r.told && count() === 0, 'not recorded: a guest is in the match'); }
{ const r = await play([A, B], { stopAt: 3000, builds: [BUILD, 'fedcba4321'] }); ok(!r.told && count() === 0, 'not recorded: two versions of the game'); }
{ const r = await play([A, B], { stopAt: 600 }); ok(r.told && count() === 0, 'told, but a match under two minutes is not kept'); }

console.log('online matches');
{
  const r = await play([A, B]), k = (await latest())!, p = run(k.rec), text = JSON.stringify(k.rec);
  ok(r.told && count() === 1, `recorded when both said yes (${text.length} letters, ${rows('SELECT LENGTH(d) AS n FROM rec')[0].n} squeezed)`);
  ok(p.good > 20 && p.bad < 0 && p.game.world.tick === r.tick && p.game.world.hash() === r.hash && p.game.world.winTeam === r.win, `plays back exactly: ${p.good} checks, the same end at tick ${r.tick}`);
  ok(!/Ann|Bob|P0|P1/.test(text) && !text.includes(A.pid) && !text.includes(A.me.code), 'no names, codes or accounts in it');
  ok(rows('SELECT seat FROM who WHERE rec = ? AND pid = ?', k.id, A.pid)[0]?.seat === 0 && rows('SELECT seat FROM who WHERE rec = ? AND pid = ?', k.id, B.pid)[0]?.seat === 1, 'the server knows who sat where, beside it');
  const wrong = structuredClone(k.rec); wrong.frames.splice(20, 1); const w = run(wrong); ok(w.bad > 0, 'one order missing is noticed');
  ok(await findFacts(new Replay(wrong)) === null, 'and says nothing about balance');
}
{
  const r = await play([A, B, C], { ais: ['easy'], quitAt: 3000, stopAt: 9000 }), k = (await latest())!, p = run(k.rec);
  ok(r.told && count() === 2 && k.rec.last[3] === -1 && k.rec.last[2] < 3200, 'three people and the computer, one walks out, the rest stop before the end');
  ok(p.good > 20 && p.bad < 0, `plays back exactly: ${p.good} checks`);
}
{
  const t = new Tape({ delay: 5, players: [{ pid: 0, peer: 1 }, { pid: 1, peer: 2 }] }, BUILD, 1, new Map([[1, 'a'], [2, 'b']]));
  t.frame(1, { t: 5, c: [] }); t.frame(1, { t: 7, c: [] }); ok(t.broken && t.done() === null, 'a gap in the orders gives the recording up');
}

console.log('against the computer');
const ui = new RecUi(A as any, `http://127.0.0.1:${PORT}`); A.on = m => ui.handle(m);
{
  ui.known = ui.on = true; ui.yes = true;
  const solo = (stop: number) => { const g = new Game(soloSetup('normal', 777, 1, 2, undefined, { side: 'us', aiSides: ['china'] } as any)), b = new AI(0, 'hard', 5); ui.begin(g); while (!g.over && g.world.tick < stop) { for (const c of b.update(g.world)) g.issue(c); g.tick(); } return g; };
  const g = solo(1e9), n = count(); ok(g.recording, 'the Recording mark is on');
  await ui.finish(g); await ui.finish(g); const k = (await latest())!, p = run(k.rec);
  ok(count() === n + 1 && k.rec.online === false && rows('SELECT online FROM rec WHERE id = ?', k.id)[0].online === 0, 'sent once by the browser, and kept apart from online matches');
  ok(p.good > 20 && p.bad < 0 && p.game.world.tick === g.world.tick && p.game.world.hash() === g.world.hash(), `plays back exactly: ${p.good} checks`);
  await ui.finish(solo(500)); ok(count() === n + 1, 'a match under two minutes is not sent');
  const post = async (body: string, t?: string) => (await fetch(`http://127.0.0.1:${PORT}/rec?t=${t ?? await A.ticket()}`, { method: 'POST', body })).status, good = soloRecording(g, BUILD, STATS_VER)!;
  ok(await post(await squeeze(good), 'f'.repeat(32)) === 404, 'refused without a ticket');
  ok(await post('nonsense') === 404 && await post(await squeeze({ ...good, cfg: { ...good.cfg, players: [good.cfg.players[0]] } })) === 404 && await post(await squeeze({ ...good, frames: [[1, 7, []]] })) === 404, 'nonsense is refused');
  ok(await post(await squeeze({ ...good, junk: 'x'.repeat(9_000_000) })) === 404, 'something small that unpacks to something huge is refused');
  const odd = structuredClone(good) as any; odd.cfg.players[0].name = 'My Name'; await post(await squeeze(odd)); ok(!JSON.stringify((await latest())!.rec).includes('My Name'), 'a name sent in is taken out');
  rows('DELETE FROM rec WHERE id = ?', (await latest())!.id); rows('DELETE FROM who WHERE rec NOT IN (SELECT id FROM rec)');
}

console.log('findings');
{
  const con = (op: string, a: any = {}) => relay.admin.run(op, a), rd = await con('recRead'), get = async (q: string) => { const r = await fetch(`http://127.0.0.1:${PORT}/rec?${q}`); return r.ok ? r.json() : null; };
  ok(rd.ok && rd.build === BUILD && (await con('recs')).recs.unread === 3, 'three to read');
  const all: Facts[] = [];
  for (;;) { const r = await get(`r=${rd.token}&b=${BUILD}`); if (!r.id) break; const f = await findFacts(new Replay(await unsqueeze(r.d))); if (f) all.push(f); await fetch(`http://127.0.0.1:${PORT}/rec?r=${rd.token}&id=${r.id}`, { method: 'POST', body: JSON.stringify(f) }); }
  const v = (await con('recs')).recs; ok(all.length === 3 && all.every(validFacts) && v.unread === 0 && v.bad === 0, 'all three read');
  const over = all.filter(f => f.winTeam >= 0), fell = all.flatMap(f => f.falls);
  ok(over.length === 2 && fell.length >= 2 && fell.every(f => Object.keys(f.by).length > 0 && f.cost > 0 && f.from !== 'unknown'), `who brought each base down: ${fell.map(f => `${f.side} by ${f.from} at ${f.min} min with ${JSON.stringify(f.by)}, ${f.guns} turrets`).join('; ')}`);
  ok(all.every(f => f.seats.every(s => s.first.length > 0 && s.army.length > 0)), `first builds: ${all[0].seats.map(s => s.first.join(' ')).join(' / ')}`);
  ok(v.reports[0].n === 1 && v.reports[1].n === 1 && v.reports[0].first.length > 0 && v.reports[0].falls.length > 0, 'online and against the computer are added up apart');
  ok(!/Ann|Bob/.test(JSON.stringify(v)) && !JSON.stringify(v).includes(A.pid), 'the console sees no names');
  { // a balance change: the lists start again with the new version, whatever the relay thought when it was recorded
    const id = rows('SELECT id FROM rec LIMIT 1')[0].id; rows('UPDATE rec SET read = 0 WHERE id = ?', id);
    await fetch(`http://127.0.0.1:${PORT}/rec?r=${rd.token}&id=${id}`, { method: 'POST', body: JSON.stringify({ ...all[0], ver: STATS_VER + 1 }) }); const w = (await con('recs')).recs;
    ok(w.reports[0].n + w.reports[1].n === 1, 'after a balance change only matches on the new balance are added up'); rows('DELETE FROM fact WHERE ver = ?', STATS_VER + 1);
  }
  ok(await get(`w=${rd.token}`) === null && (await fetch(`http://127.0.0.1:${PORT}/rec?r=${rd.token}&id=x`, { method: 'POST', body: '{}' })).status === 404, 'a reading link opens nothing else');
  const id = (await con('recList')).rows[0].id, w = await con('recWatch', { id }); ok(validRecording(await unsqueeze((await get('w=' + w.token)).d)) && await get('w=' + 'a'.repeat(32)) === null, 'a watching link opens that recording');
  shift += 3601e3; ok(await get('w=' + w.token) === null, 'and stops working after an hour'); shift = 0;
  ok(factReport([]).n === 0, 'nothing yet is fine');
  ok(!JSON.stringify((await con('dump')).dump).includes(id) && !('rec' in (await con('dump')).dump.tables && JSON.stringify((await con('dump')).dump.tables.rec).includes('frames')), 'no recording in the backup');
}

console.log('taking it back');
{
  const mine = await ui.mine() as any[]; ok(mine.length === 3 && mine.every(m => m.recording.v === 1 && m.youAreSeat === 1), 'Your data holds the recordings I am in');
  const ex = (await relay.admin.run('exportOne', { pid: B.pid })).data; ok(ex.recordings.length === 2 && ex.recordingAnswer === true, 'so does the copy the admin makes');
  await C.say(false); ok(count() === 2 && !rows('SELECT * FROM who WHERE pid = ?', C.pid).length, 'No deletes the recordings that player is in');
  const pid = B.pid; relay.admin.softDelete(pid); await sleep(50); ok(count() === 1 && !rows('SELECT * FROM say WHERE pid = ?', pid).length, 'closing the account does too, at once');
}

console.log('the off switch');
{
  const con = (op: string, a: any = {}) => relay.admin.run(op, a), put = async () => { const k = await squeeze((await latest())!.rec); return recs.solo(A.pid, k); };
  const before = relay.stats.dump().length; await con('recOff');
  ok(!(await put()) && (await con('recs')).recs.recording === false && count() === 1, 'off: nothing new is saved, the old ones are still there');
  relay.hub.acc.onStats([['ai', 0, [1, 1, 0, 0, 0]]] as any); ok(relay.stats.dump().length === before, 'off: the totals stop as well');
  A.got = []; const again = new P('Ann', A.key); await again.wait('me'); ok((await again.wait('rec')).on === false, 'off: nobody new is asked');
  shift = OFF_MS - 6e4; await con('due'); ok(count() === 1, 'kept until the 30 days are over'); shift = OFF_MS + 6e4; ok((await con('due')).recs === 1 && count() === 0, 'then deleted'); shift = 0;
  await con('recOn'); ok((await con('recs')).recs.recording, 'on again');
  const g = new Game(soloSetup('easy', 5, 1, 2, undefined, {} as any)); g.session.marks = []; while (g.world.tick < 2600) g.tick(); const d = await squeeze(soloRecording(g, BUILD, STATS_VER)); // a stand-in to delete
  await recs.solo(A.pid, d); await recs.solo(A.pid, d); shift = KEEP_MS - 6e4; await con('due'); ok(count() === 2, 'kept for 90 days'); shift = KEEP_MS + 6e4; await con('due'); ok(count() === 0, 'then deleted'); shift = 0;
  await recs.solo(A.pid, d); ok((await con('recWipe')).note === 'Deleted 1 match recording' && count() === 0 && (await con('recs')).recs.reports[0].n === 1, 'delete now: the recordings go, the findings stay');
  shift = UNTIL - Date.now() + 1000; ok(!recs.recording() && !(await recs.solo(A.pid, d)) && recs.on(), 'recording stops by itself after 31 March 2027, the totals go on'); await con('recExtend'); ok(recs.recording(), 'unless it is extended'); shift = 0;
}
relay.close(); console.log(fails ? `${fails} FAILED` : 'recordings work'); process.exit(fails ? 1 : 0);
