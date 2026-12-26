// Match statistics: the lists, packing, what a match adds, who is left out, limits, and the console's view.
// Run: npm run statstest
import './env';
import WebSocket from 'ws';
import { DatabaseSync } from 'node:sqlite';
import { startRelay } from '../server/node-relay';
import { Stats } from '../server/stats';
import { KEY_LEN, randomLetters, Sql } from '../server/friends';
import { PROTOCOL } from '../server/room';
import { UNITS, POWER_KEYS, SIDE_KEYS, POWERS, HIDDEN, powersFor } from '../src/data';
import { CAMPAIGNS } from '../src/campaigns';
import { MAPS } from '../src/map';
import { DIFFS } from '../src/mission-kit';
import { PARTS, PART_KEYS, STATS_VER, ST_BANDS, ST_DIFFS, ST_LEVELS, ST_MISSIONS, ST_POWERS, ST_UNITS, Table, addTo, bandOf, cleanList, expOf, listDeltas, noteDeltas, packTable, powerList, unitList, unpackTable } from '../src/stats';
import { newStats } from '../src/sim';

let fails = 0;
const ok = (c: unknown, what: string) => { console.log((c ? '  ok   ' : '  FAIL ') + what); if (!c) fails++; };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

console.log('lists and packing');
{
  const miss = (a: string[], b: string[]) => a.filter(x => !b.includes(x)).join();
  ok(!miss(Object.keys(UNITS).filter(k => !(k in HIDDEN)), ST_UNITS), 'every unit has a place');
  ok(!miss([...new Set([...POWER_KEYS, ...SIDE_KEYS.flatMap(s => powersFor(s))])], ST_POWERS), 'every power has a place');
  ok(!miss(CAMPAIGNS.flatMap(c => c.missions.map(m => m.id)), ST_MISSIONS) && !miss([...DIFFS], ST_DIFFS), 'every mission and difficulty has a place');
  const t: Table = new Map(); for (let i = 0; i < 300; i++) addTo(t, (i * 37) % 200, [1, i % 2, i * 1000]);
  const line = packTable('side', t), back = unpackTable('side', line)!;
  ok(back && packTable('side', back) === line && back.size === t.size, `a table packs and unpacks the same (${line.length} letters for ${t.size} rows)`);
  let caught = 0; for (let i = 0; i < line.length; i++) if (!unpackTable('side', line.slice(0, i) + (line[i] === 'A' ? 'B' : 'A') + line.slice(i + 1))) caught++;
  ok(caught === line.length, 'one letter changed is noticed');
  const narrow = packTable('match', new Map([[5, [7]]])); ok(unpackTable('unit', narrow)?.get(5)?.join() === '7,0,0,0', 'a table from before a column was added still reads');
  ok(bandOf(299) === 0 && bandOf(300) === 1 && bandOf(9999) === ST_BANDS.length && expOf(4) === 0 && expOf(5) === 1 && expOf(20) === 2, 'length and experience bands');
  ok(cleanList([0, 3, 1, 5, 2, 0], 3, 74).length === 6 && !cleanList([0, 3, 1, 0, 2, 0], 3, 74).length && !cleanList([99, 3, 1], 3, 74).length && !cleanList([0, 3], 3, 74).length && !cleanList([0, 1.5, 0], 3, 74).length && !cleanList('x', 3, 74).length, 'malformed lists are dropped');
  const full: Record<string, number> = {}; for (const u of ST_UNITS.slice(0, 14)) full[u] = 60;
  const pw: Record<string, number> = {}; for (const p of ST_POWERS.slice(0, 6)) pw[p] = 20;
  ok(JSON.stringify({ k: 'gs', id: 1e9, n: [{ t: 'a', v: 1, r: 'w', level: 3, side: 6, many: 1, secs: 21600, u: unitList(full, full), p: powerList(pw) }] }).length < 400, 'a whole match is under 400 letters');
}

console.log('notes');
ok(!noteDeltas({ t: 'a', v: 1, r: 'w', level: 2, side: 0, many: 0, secs: 20 }, 0).length, 'a win in 20 seconds is not believed');
ok(noteDeltas({ t: 'a', v: 1, r: 'w', level: 2, side: 0, many: 0, secs: 600, u: [0, 5, 2], p: [1, 2] }, 0).map(d => d[0]).join() === 'ai,unitAi,powerAi', 'a win against the computer');
ok([null, 5, {}, { t: 'a', r: 'w' }, { t: 'm', v: 1, r: 'q', m: 0, d: 0, secs: 5 }, { t: 'm', v: 1, r: 's', m: 99, d: 0 }, { t: 's', s: 9 }, { t: 'a', r: ['w'], level: 2, side: 0, many: 0, secs: 600 }].every(n => !noteDeltas(n, 0).length), 'nonsense adds nothing');

const PORT = 8797, URL0 = `ws://127.0.0.1:${PORT}`; let shift = 0;
const relay = await startRelay(PORT, { now: () => Date.now() + shift }), sql = relay.hub.sql;
class P { ws: WebSocket; got: any[] = []; me: any;
  constructor(public name: string) { this.ws = new WebSocket(URL0 + '/friends'); this.ws.on('message', d => { const m = JSON.parse(String(d)); this.got.push(m); if (m.k === 'me') this.me = m; }); this.ws.on('open', () => this.send({ k: 'hello', key: randomLetters(KEY_LEN), name, st: 'menu' })); }
  send(m: any) { this.ws.send(JSON.stringify(m)); }
  async wait(k: string, ms = 2000) { const t = Date.now(); while (Date.now() - t < ms) { const i = this.got.findIndex(m => m.k === k); if (i >= 0) return this.got.splice(i, 1)[0]; await sleep(10); } return null; }
}
const A = new P('Ann'), B = new P('Bob'); await A.wait('me'); await B.wait('me');
type Seat = { ws: WebSocket; you: number; code: string };
const join = async (p: P, q: string): Promise<Seat> => { p.send({ k: 'ticket' }); const t = (await p.wait('ticket')).t; return new Promise(r => { const ws = new WebSocket(`${URL0}/ws?v=${PROTOCOL}&name=x&t=${t}&${q}`); ws.on('message', d => { const m = JSON.parse(String(d)); if (m.k === 'welcome') r({ ws, you: m.you, code: m.code }); }); }); };
const view = () => relay.stats.view() as any;
/** Ann against Bob; o.qa, o.qb: extra words on the join line; o.xa, o.xb: units and powers their games report; o.na: Ann's game says leave me out */
async function play(o: { qa?: string; qb?: string; xa?: any; xb?: any; na?: number; bot?: boolean } = {}) {
  const a = await join(A, 'create=1' + (o.qa || '')), b = await join(B, 'code=' + a.code + (o.qb || '')); await sleep(60);
  const players: any[] = [{ pid: 0, name: 'a', peer: a.you, team: 0, side: 'us' }, { pid: 1, name: 'b', peer: b.you, team: 1, side: 'china' }]; if (o.bot) players.push({ pid: 2, name: 'c', ai: 'normal', team: 2, side: 'us' });
  a.ws.send(JSON.stringify({ k: 'start', cfg: { delay: 5, mode: 'ffa', map: 'random', win: 'destroy', players } })); await sleep(60);
  const s = players.map((_, i) => [30 - i, 12, 4, 1, 6, 9000 - i, i ? 24000 : 0, 0]), res = (x: any, n: any, m: number[]) => JSON.stringify({ k: 'res', w: [a.you], p: 'fault-line', s, m, x, n });
  a.ws.send(res(o.xa, o.na, [71, 48, 2])); b.ws.send(res(o.xb, 0, [60, 40, 1])); await sleep(150); a.ws.close(); b.ws.close(); await sleep(50);
}
const X = [[[0, 5, 2, 1, 3, 3], [1, 2]], [[2, 9, 9], [0, 4]]], X3 = [...X, [[0, 1, 1], []]];

console.log('matches between people');
await play({ xa: X, xb: X });
{
  const v = view(), us = v.sides.find((r: any) => r.side === 'us'), cn = v.sides.find((r: any) => r.side === 'china');
  ok(us.n === 1 && us.won === 100 && us.fair === 50 && cn.won === 0 && us.foe === 'china', 'both sides counted, and even ratings expect 50%');
  ok(v.units.length === 3 && v.units.find((u: any) => u.unit === 'scout').built === 5 && v.powers.find((p: any) => p.power === 'drop').uses === 2, 'units and powers');
  ok(v.maps.map((m: any) => `${m.map} ${m.seat} ${m.won}`).join() === 'fault-line 1 100,fault-line 2 0', 'the map, by starting place');
  ok(v.devices.map((d: any) => d.dev).sort().join() === 'mouse,touch' && v.kinds[0].size === '1v1' && v.lengths[0].n === 1, 'device, kind and length');
}
relay.hub.sql("INSERT OR REPLACE INTO score(pid, rating, n, season, w, l, best, pts, best15, best30, streak, disputes, side) SELECT id, 1200, 9, 0, 5, 4, '', 0, 0, 0, 0, 0, 0 FROM players WHERE code = ?", A.me.code);
await play({ xa: X, xb: X });
ok(view().sides.find((r: any) => r.side === 'us').fair === 63, 'a player rated 200 higher is expected to win 76%, so 63% over the two');
await play({ xa: X, xb: undefined }); ok(view().units.find((u: any) => u.unit === 'scout').n === 3, 'an older game without unit counts does not spoil the match');
{ const n = view().sides.reduce((a: number, r: any) => a + r.n, 0); await play({ xa: [[[0, 5]], 7], xb: 'x' }); const v = view(); ok(v.sides.reduce((a: number, r: any) => a + r.n, 0) === n + 2 && v.units.find((u: any) => u.unit === 'scout').n === 3, 'malformed unit counts are ignored, the match counts'); }

console.log('switched off');
{
  const side = (s: string) => view().sides.find((r: any) => r.side === s).n, before = [side('us'), side('china')];
  await play({ qa: '&ns=1', xa: X, xb: X }); ok(side('us') === before[0] && side('china') === before[1] + 1, 'the player who switched it off is left out, the other counts');
  await play({ na: 1, xa: X, xb: X }); ok(side('us') === before[0] && side('china') === before[1] + 2, 'also when it was switched off during the match');
  const all = JSON.stringify(relay.stats.dump()); await play({ qa: '&ns=1', qb: '&ns=1', xa: X, xb: X }); ok(JSON.stringify(relay.stats.dump()) === all, 'both off: nothing at all is added');
  const rec = sql('SELECT d FROM rec').length; ok(rec === 2 && A.got.some(m => m.k === 'ac'), 'their own accounts still count their matches');
  const n = side('us'); await play({ bot: true, xa: X3, xb: X3 }); ok(side('us') === n && view().unitsAi.length === 3, 'a match with a computer player goes on the other list');
}

console.log('computer matches, missions, first steps');
{
  const note = (n: any[], id = 1) => { A.send({ k: 'gs', id, n }); return A.wait('gsok'); };
  ok((await note([{ t: 'a', v: STATS_VER, r: 's', level: 2, side: 0, many: 0 }, { t: 'a', v: STATS_VER, r: 'l', level: 2, side: 0, many: 0, secs: 500, u: [0, 4, 4], p: [] }], 77))?.id === 77, 'the server says it has them');
  await note([{ t: 'm', v: STATS_VER, r: 's', m: 2, d: 1 }, { t: 'm', v: STATS_VER, r: 'q', m: 2, d: 1, at: 0, secs: 90 }, { t: 'm', v: STATS_VER, r: 's', m: 2, d: 1 }, { t: 's', v: STATS_VER, s: 0 }]);
  const v = view(), l = v.levels[0], m = v.missions[0];
  ok(l.level === 'normal' && l.n === 1 && l.done === 1 && l.won === 0 && l.exp === 'regular', 'a computer level, by how used to the game the player is');
  ok(m.id === 'us-t03' && m.n === 2 && m.quit === 50 && m.shut === 50 && m.early === 1, 'a mission given up, and one closed');
  ok(v.steps[0].n === 1, 'a first step');
  await note([{ t: 's', v: STATS_VER + 1, s: 0 }, { t: 's', v: STATS_VER - 1, s: 0 }]); ok(view().steps[0].n === 1, 'another balance version is not mixed in');
  for (let i = 0; i < 30; i++) await note(Array(5).fill({ t: 's', v: STATS_VER, s: 1 }), i + 1);
  ok(view().steps[1].n > 40 && view().steps[1].n <= 80, `one player can add only so much a day (${view().steps[1].n} of 150)`);
}

console.log('nothing about who');
{
  const text = JSON.stringify(relay.stats.dump()), cols = relay.stats.sql("SELECT sql AS s FROM sqlite_master WHERE name = 'stat'")[0].s as string;
  ok(!text.includes(A.me.code) && !text.includes('Ann') && !/pid|code|name|player/i.test(cols), 'no name, code or account in the store');
  ok(relay.stats.sql('SELECT COUNT(*) AS n FROM stat')[0].n <= PART_KEYS.length, 'one line a table, however many matches');
}

console.log('the console\'s view, backups');
{
  const mk = () => { const d = new DatabaseSync(':memory:'); const q: Sql = (s, ...a) => (/^\s*select/i.test(s) ? d.prepare(s).all(...a) as any : (d.prepare(s).run(...a), [])); return new Stats(q); };
  const st = mk(); for (let i = 0; i < 400; i++) st.add(1, [['side', 1, [1, i % 10 < 7 ? 1 : 0, 500]], ['side', 7, [1, i % 10 < 7 ? 0 : 1, 500]], ['unit', 0, [1, i % 5 < 4 ? 1 : 0, 3, 1]], ['mission', 7, [1, i % 2, 0, i % 2 ? 0 : 1, 0, 0]]]); st.add(1, [['unit', 1, [1, 1, 1, 0]]]);
  const v = st.view() as any; ok(v.look.map((r: any) => r.k).sort().join() === 'mission,side,unit' && v.look.length === 3, 'big gaps are pointed out, a unit seen once is not');
  ok(v.look.find((r: any) => r.k === 'side').side === 'us', 'and the side that wins too much is named');
  const other = mk(); other.load(st.dump()); ok(JSON.stringify(other.dump()) === JSON.stringify(st.dump()), 'a backup brings an empty store back');
  other.add(1, [['side', 1, [1, 1, 500]]]); const now = JSON.stringify(other.dump()); other.load(st.dump()); other.load([{ ver: 1, part: 'side', since: 1, d: 'junk' }, null, 5]); ok(JSON.stringify(other.dump()) === now, 'and never overwrites newer totals');
  st.add(2, [['step', 0, [1]]]); ok(st.view().ver === 2 && (st.view(1) as any).sides.length === 2 && st.view().vers.join() === '2,1', 'balance versions are kept apart');
  // every number in use: how big does it get?
  const big = mk(), ds: any[] = []; for (let i = 0; i < 147; i++) ds.push(['side', i, [900, 450, 450000]]); for (let i = 0; i < 74; i++) ds.push(['unit', i, [900, 450, 9000, 8000]], ['unitAi', i, [900, 450, 9000, 8000]]); for (let i = 0; i < 46; i++) ds.push(['power', i, [900, 450, 2000]], ['powerAi', i, [900, 450, 2000]]); for (let i = 4; i < 124; i++) ds.push(['map', i, [900, 450]]); for (let i = 0; i < 168; i++) ds.push(['ai', i, [900, 400, 300, 100]]); for (let i = 0; i < 120; i++) ds.push(['mission', i, [900, 400, 300, 20, 20, 20]]);
  big.add(1, ds); const bytes = big.dump().reduce((a, r) => a + r.d.length, 0); ok(bytes < 12000, `every number in use: ${bytes} bytes`);
}
ok(Object.keys(newStats().made).length === 0 && listDeltas([0, 0, 1], [], true, false).length === 0 && PARTS.side.length === 3 && ST_LEVELS.length === 4 && MAPS.length > 0 && !!POWERS, 'a unit only lost, never built, is not counted');
await relay.close?.();
console.log(fails ? `${fails} FAILED` : 'all statistics tests passed'); process.exit(fails ? 1 : 0);
