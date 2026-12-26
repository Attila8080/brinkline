// Season points, skill rating, high score tables and clans, on the real friends hub with an in-memory database.
// Run: npm run scorestest
import { DatabaseSync } from 'node:sqlite';
import { Hub, HubConn, initSchema, randomLetters, KEY_LEN, Sql } from '../server/friends';
import { AdminHub } from '../server/admin-hub';
import { MatchOver, Seat } from '../server/account';
import { rude } from '../server/words';
import { R } from '../src/record';
import { score, seasonOf, seasonEnd, seasonName, rankOf, readBest, writeBest, addBest, dropBest, sum, Person, ClanMsg, TableView, Role } from '../src/season';

let fails = 0;
const ok = (c: unknown, what: string) => { console.log((c ? '  ok   ' : '  FAIL ') + what); if (!c) fails++; };
const rnd = (n: number) => Math.floor(Math.random() * n), DAY = 864e5;

console.log('the sums');
{
  ok(seasonOf(Date.UTC(2026, 11, 31, 23, 59)) + 1 === seasonOf(Date.UTC(2027, 0, 1)) && seasonName(seasonOf(Date.UTC(2027, 2, 31))) === 'January to March 2027' && seasonEnd(seasonOf(Date.UTC(2026, 11, 5))) === Date.UTC(2027, 0, 1), 'seasons are calendar quarters, changing at midnight UTC');
  const p = (pid: string, o: Partial<Person> = {}): Person => ({ pid, team: +pid, won: false, place: +pid + 1, left: false, rating: 1000, n: 20, ...o });
  const f = score(['0', '1', '2', '3'].map(i => p(i)));
  ok(['0', '1', '2', '3'].map(i => f.get(i)!.pts).join() === '120,87,53,20' && f.get('0')!.delta === 16 && f.get('3')!.delta === -16, 'four players of rating 1000: 120, 87, 53 and 20 points');
  const u = score([p('0', { rating: 900 }), p('1', { rating: 1300 })]); ok(u.get('0')!.pts === 150 && u.get('0')!.delta === 29, 'beating someone rated 1300: 150 points');
  ok(score([p('0'), p('1', { rating: 300 })]).get('0')!.pts === 70 && score([p('0'), p('1', { rating: 2500 })]).get('0')!.pts === 170, 'never less than half or more than one and a half times');
  const t = score([p('0', { team: 0, won: true }), p('1', { team: 0, won: true, left: true }), p('2', { team: 1 }), p('3', { team: 1 })]);
  ok([0, 1, 2, 3].map(i => t.get(String(i))!.pts).join() === '120,0,20,20', 'teams: winners the full 100, someone who left gets nothing');
  ok(score([p('0', { n: 3 }), p('1')]).get('0')!.delta === 32, 'the first ten matches move the rating twice as fast');
  ok([899, 900, 1000, 1100, 1225].map(rankOf).join() === 'Recruit,Sergeant,Major,Colonel,General', 'ranks');
  let good = true;
  for (let k = 0; k < 300; k++) { const l = Array.from({ length: rnd(25) }, () => rnd(171)), b: number[] = [], undo: [number, number][] = []; for (const v of l) undo.push([v, addBest(b, v)]); const want = l.filter(v => v).sort((a, c) => c - a).slice(0, 20); if (b.join() !== want.join() || readBest(writeBest(b)).join() !== b.join()) good = false; const n = Math.min(4, l.length); for (let i = 0; i < n; i++) { const [v, o] = undo.pop()!; dropBest(b, v, o); } if (n && l.length <= 24 && b.join() !== l.slice(0, -n).filter(v => v).sort((a, c) => c - a).slice(0, 20).join()) good = false; }
  ok(good, 'the best 20 is always the best 20, and matches come out again exactly');
}
console.log('word filter');
ok(['Sh1t Lords', 'f.u.c.k', 'F U C K', 'N4zis', 'ASS', 'the ass', 'KKK'].every(rude), 'swearing and slurs, also spelled with digits or spaces');
ok(['Iron Wolves', 'Dust Lords', 'Classic', 'Assault Team', 'Cocktail', 'Scunthorpe', 'Titans', 'Grass', 'IW', 'USA', 'SWAT', 'Crisis'].every(s => !rude(s)), 'ordinary names are left alone');

// ---------- a hub ----------
let now = Date.UTC(2027, 1, 10, 12);
const db = new DatabaseSync(':memory:'), sql: Sql = (q, ...a) => (/^\s*select/i.test(q) ? db.prepare(q).all(...a) : (db.prepare(q).run(...a), [])) as any[];
initSchema(sql);
const conns: HubConn[] = [], hub = new Hub(sql, () => conns, () => now), S = hub.scores, admin = new AdminHub(hub);
class P { got: any[] = []; id = ''; code = ''; a: any = null; c: HubConn; raw = {};
  constructor(public name: string) { this.c = { raw: this.raw, send: (s: string) => { this.got.push(JSON.parse(s)); }, close() {}, att: () => this.a, setAtt: (a: any) => { this.a = a; } } as any; }
  async in() { conns.push(this.c); await hub.message(this.c, JSON.stringify({ k: 'hello', key: randomLetters(KEY_LEN), name: this.name, st: 'menu' })); const m = this.got.find(x => x.k === 'me'); this.code = m.code; this.id = sql('SELECT id FROM players WHERE code = ?', m.code)[0].id; return this; }
  async ask(m: any, k?: string) { this.got = []; hub.buckets.delete(this.raw); await hub.message(this.c, JSON.stringify(m)); return k ? this.got.filter(x => x.k === k).at(-1) ?? null : null; }
  cl = async (m: any = {}) => (await this.ask({ k: 'cl', ...m }, 'cl')) as ClanMsg | null;
  err = async (m: any) => (await this.ask({ k: 'cl', ...m }, 'err'))?.msg as string | undefined;
  hs = async (m: any = {}) => (await this.ask({ k: 'hs', ...m }, 'hs')) as TableView;
}
const mk = (n: string) => new P(n).in();
let mid = 1;
/** a match: people in finishing order (free for all), or teams with the winners first */
const play = (order: (P | P[])[], o: { side?: string; mode?: string; scores?: number[]; left?: P[]; none?: boolean; secs?: number } = {}) => {
  const teams = order.map(x => (Array.isArray(x) ? x : [x])), all = teams.flat(), id = mid++;
  const seats: Seat[] = all.map((p, i) => { const team = teams.findIndex(t => t.includes(p)), left = !!o.left?.includes(p); return { fc: p.code, side: o.side || 'us', team, foes: ['us'], r: o.none ? R.none : team === 0 && !left ? R.win : R.loss, left, place: left ? all.length : i + 1, score: o.scores?.[i] || 0, kills: 0, lost: 0, masts: 0, caps: 0, powers: 0, grade: 50, apm: 10, seat: 0, skip: false, dev: 0, units: [], used: [] }; });
  const size = teams.every(t => t.length === 1) ? ({ 2: '1v1', 3: 'ffa3', 4: 'ffa4' } as any)[all.length] : teams.map(t => t.length).sort().join('v');
  const m: MatchOver = { id, secs: o.secs ?? 900, mode: o.mode || 'destroy', size, map: 'fault-line', versus: true, bots: false, seats }; now += 60000; hub.result({ players: [], winners: [], over: m }); return id;
};
const pts = (p: P) => S.row(p.id).pts, rating = (p: P) => S.row(p.id).rating;
const [A, B, C, D, E, F] = await Promise.all(['Ann', 'Ben', 'Cat', 'Dan', 'Eve', 'Fay'].map(mk));

console.log('matches');
{
  A.got = []; play([A, B, C, D], { mode: 'score15', scores: [9000, 4000, 3000, 100] });
  ok([A, B, C, D].map(pts).join() === '120,87,53,20' && A.got.find(m => m.k === 'scres')?.pts === 120, 'points for all four, and each is told theirs');
  ok(rating(A) === 1032 && S.row(A.id).best15 === 9000 && S.row(A.id).streak === 1 && S.row(A.id).w === 1, 'rating, record, winning run and wins');
  const t = await B.hs(); ok(t.rows.map(r => r.name).join() === 'Ann,Ben,Cat,Dan' && t.mine?.place === 2 && t.rows[0].rating === undefined && !JSON.stringify(t).includes(A.id), 'the season table, own place marked, skill hidden before five matches, no account ids sent');
  const r0 = [A, B].map(p => sql('SELECT * FROM score WHERE pid = ?', p.id)[0]).map(x => JSON.stringify(x));
  const id = play([B, A], { mode: 'score15', scores: [12000, 9500] }); play([A, B]); play([A, C]);
  ok(S.row(B.id).best15 === 12000 && S.row(A.id).best15 === 9500, 'records go up');
  const a1 = pts(A), last = hub.acc.rec(A.id)!.last; const gone = last.find(e => e.id === id)!.x[2]; hub.acc.amend(A.id, id, R.none);
  ok(pts(A) === a1 - gone && S.row(A.id).best15 === 9000 && S.row(B.id).best15 === 4000 && S.row(A.id).n === 3 && S.row(A.id).l === 0 && S.row(A.id).streak === 3, 'cancelling a match takes its points, record and loss back, for both');
  hub.acc.amend(A.id, id, R.loss); ok(pts(A) === a1 && S.row(A.id).best15 === 9500 && S.row(B.id).best15 === 12000, 'and putting it back restores them');
  hub.acc.amend(A.id, id, R.win); ok(S.row(A.id).w === 4 && S.row(B.id).l === 3 && S.row(A.id).streak === 4 && pts(A) > a1, 'a corrected result swaps win and loss');
  hub.acc.amend(A.id, id, R.loss); ok(pts(A) === a1, 'and back again'); void r0;
  play([A, B], { secs: 170 }); ok(pts(A) === a1 && S.row(A.id).n === 4, 'a match under three minutes gives nothing');
  play([A, B], { none: true }); ok(S.disputes(A.id) === 1 && S.disputes(B.id) === 1 && S.row(A.id).n === 4, 'a disputed match is only counted as disputed');
}
console.log('many matches, some cancelled, against a full recount');
{
  const ps = await Promise.all(Array.from({ length: 6 }, (_, i) => mk('Rnd' + i))), log = new Map<string, Map<number, number>>(ps.map(p => [p.id, new Map()])); let good = true, rt = true;
  const dl = new Map<string, Map<number, number>>(ps.map(p => [p.id, new Map()]));
  const note = () => { for (const p of ps) for (const e of hub.acc.rec(p.id)?.last || []) { log.get(p.id)!.set(e.id, e.r === R.none ? 0 : e.x[2]); dl.get(p.id)!.set(e.id, e.r === R.none ? 0 : e.x[4]); } };
  for (let i = 0; i < 160; i++) {
    now += 3 * 3600e3; const o = [...ps].sort(() => Math.random() - .5).slice(0, 2 + rnd(3)); play(o, { left: rnd(6) ? [] : [o.at(-1)!] }); note();
    if (!rnd(3)) { const p = ps[rnd(6)], l = hub.acc.rec(p.id)?.last || []; if (l.length) { hub.acc.amend(p.id, l[rnd(l.length)].id, [R.none, R.win, R.loss][rnd(3)]); note(); } }
    for (const p of ps) { const v = [...log.get(p.id)!.values()].filter(x => x).sort((a, b) => b - a).slice(0, 20); if (sum(v) !== pts(p) || writeBest(v) !== S.row(p.id).best) good = false; if (1000 + sum([...dl.get(p.id)!.values()]) !== rating(p)) rt = false; }
  }
  ok(good, 'season points always equal the best 20 of what is left'); ok(rt, 'and the rating is the sum of the changes that stand');
  now = Date.UTC(2027, 1, 20, 12);
}
console.log('same opponents all day');
{
  const [x, y, z] = await Promise.all(['Xan', 'Yul', 'Zed'].map(mk)); for (let i = 0; i < 5; i++) play([x, y]);
  const before = pts(x); x.got = []; play([x, y]); const m = x.got.find(q => q.k === 'scres'); ok(m.half && m.pts === pts(x) - before && m.pts < 80, `the sixth in a row counts half (${m.pts})`);
  x.got = []; play([x, z]); ok(!x.got.find(q => q.k === 'scres').half, 'someone else counts in full');
  now += DAY; for (let i = 0; i < 1; i++) { x.got = []; play([x, y]); } ok(!x.got.find(q => q.k === 'scres').half, 'and so does the next day');
}
console.log('tables');
{
  hub.befriend(A.id, B.id); play([C, D], { side: 'china' }); play([C, D], { side: 'china' }); play([C, D], { side: 'china' });
  ok((await A.hs({ who: 'friends' })).rows.map(r => r.name).sort().join() === 'Ann,Ben', 'friends only');
  const c = await A.hs({ f: 'china' }); ok(c.rows.length === 2 && c.rows.every(r => r.side === 'china') && !c.mine && c.f === 'china', 'by the side they play most');
  const s = await C.hs({ t: 'skill' }); ok(s.rows.length > 2 && s.rows.every((r, i) => !i || r.v <= s.rows[i - 1].v), 'the skill table is in order');
  ok((await A.hs({ t: 'records', f: 'best15' })).rows[0].v === 12000 && (await A.hs({ t: 'records', f: 'streak' })).rows.length > 0, 'records');
  ok((await A.hs({ t: 'x', who: 9, f: "'; DROP", season: 'x' })).t === 'season', 'nonsense falls back to the season table');
  S.hide(B.id, true); ok(!(await A.hs({ who: 'friends' })).rows.some(r => r.name === 'Ben'), 'a player hidden by the admin'); S.hide(B.id, false);
  S.correct(E.id, 1300, 2000); ok(pts(E) === 2000 && rating(E) === 1300 && readBest(S.row(E.id).best).length <= 20, 'numbers set by the admin'); play([E, F]); ok(pts(E) > 2000, 'and play goes on from there');
}
console.log('clans');
let clan = 0;
{
  ok((await A.err({ do: 'new', name: 'Sh1t Lords', tag: 'SL' }))?.includes('not allowed') && (await A.err({ do: 'new', name: 'ok name', tag: 'TOOLONG' }))?.includes('2 to 4'), 'bad names are refused');
  const v = await A.cl({ do: 'new', name: 'Iron Wolves', tag: 'iw' }); clan = v!.clan!.id; ok(v?.clan?.tag === 'IW' && v.clan.role === Role.leader && v.clan.members.length === 1 && v.clan.members[0].counts === 0, 'made, with its leader');
  ok((await C.err({ do: 'new', name: '1ron W0lves', tag: 'XX' }))?.includes('that name') && (await C.err({ do: 'new', name: 'Other', tag: 'IW' }))?.includes('that tag'), 'names and tags are unique, look-alikes too');
  ok((await A.err({ do: 'inv', code: C.code }))?.includes('friends'), 'only friends can be invited');
  await A.cl({ do: 'inv', code: B.code }); ok(B.got.length >= 0 && (await B.cl())!.invites[0].name === 'Iron Wolves', 'an invite arrives');
  ok((await B.cl({ do: 'yes', id: clan }))!.clan!.members.length === 2, 'and is accepted'); ok((await A.hs()).rows.find(r => r.name === 'Ben')?.clan === 'IW', 'the tag shows in the tables');
  const open = await C.cl(); ok(open!.open[0].id === clan && open!.open[0].n === 2, 'open clans are listed'); await C.cl({ do: 'ask', id: clan });
  ok((await A.cl())!.clan!.asks[0].code === C.code && !(await B.cl())!.clan!.asks.length, 'a request is seen by the leader, not by members');
  await B.cl({ do: 'let', code: C.code }); ok(!S.clans.of(C.id), 'members can not let people in'); await A.cl({ do: 'let', code: C.code }); ok(S.clans.of(C.id), 'the leader can');
  await A.cl({ do: 'open', on: false }); ok((await D.err({ do: 'ask', id: clan }))?.includes('not taking') && !(await D.cl())!.open.length, 'a closed clan is not listed'); await D.cl({ do: 'ask', tag: 'IW' }); ok((await A.cl())!.clan!.asks.length === 1, 'but its shared link works'); await A.cl({ do: 'refuse', code: D.code }); ok(!(await D.cl())!.asked.length, 'refused');
}
console.log('clan points');
{
  const cp = () => S.clans.get(clan)!, before = pts(A); let a = pts(A); play([A, B]); ok(cp().pts === 0 && pts(A) >= before, 'a match inside the clan gives the clan nothing');
  a = pts(A); play([A, D]); const got = pts(A) - a; ok(cp().pts > 0 && cp().pts >= got, 'against someone outside it does'); const c1 = cp().pts;
  const id = play([A, B, D, E]), x = hub.acc.rec(A.id)!.last.at(-1)!.x; ok(x[8] === Math.round(x[2] * 2 / 3), 'against a mix, the share of opponents from outside');
  hub.acc.amend(A.id, id, R.none); ok(cp().pts === c1, 'cancelled: taken back for the clan too');
  // two against two, each pair from one clan
  await E.cl({ do: 'new', name: 'Dust Lords', tag: 'DL' }); const dl = S.clans.of(E.id)!.clan; hub.befriend(E.id, F.id); await E.cl({ do: 'inv', code: F.code }); await F.cl({ do: 'yes', id: dl });
  const b = play([[A, B], [E, F]]); ok(cp().w === 1 && cp().l === 0 && S.clans.get(dl)!.l === 1, 'a clan battle won and lost');
  hub.acc.amend(B.id, b, R.none); ok(cp().w === 0 && S.clans.get(dl)!.l === 0, 'cancelled'); hub.acc.amend(B.id, b, R.loss); ok(cp().l === 1 && S.clans.get(dl)!.w === 1, 'and corrected the other way');
  const t = await A.hs({ t: 'clans', f: 'small' }); ok(t.rows.length === 2 && t.mine?.name === 'Iron Wolves', 'the clan table');
  // a clan founded long ago: newcomers wait a week
  sql('UPDATE clan SET created = created - 60 WHERE id = ?', clan); const G = await mk('Gus'); await G.cl({ do: 'ask', tag: 'IW' }); await A.cl({ do: 'let', code: G.code });
  const c2 = cp().pts; play([G, D]); ok(pts(G) > 0 && cp().pts === c2 && (await G.cl())!.clan!.members.find(m => m.me)!.counts === 7, 'a new member counts for the clan after 7 days'); now += 7 * DAY; play([G, D]); ok(cp().pts > c2, 'then does');
  const c3 = cp().pts; await G.cl({ do: 'leave' }); ok(cp().pts === c3 && (await A.cl())!.clan!.gone > 0 && !S.clans.of(G.id), 'points stay when someone leaves');
}
console.log('running a clan');
{
  await A.cl({ do: 'role', code: B.code, up: true }); ok(S.clans.of(B.id)!.role === Role.officer, 'an officer');
  await C.cl({ do: 'out', code: B.code }); ok(S.clans.of(B.id), 'members can remove nobody'); await B.cl({ do: 'out', code: A.code }); ok(S.clans.of(A.id), 'officers not the leader'); await B.cl({ do: 'out', code: C.code }); ok(!S.clans.of(C.id), 'but a member');
  now += 31 * DAY; await B.ask({ k: 'st', st: 'menu' }); sql('UPDATE players SET seen = ? WHERE id = ?', Math.floor(now / DAY), B.id); await B.cl();
  ok(S.clans.of(B.id)!.role === Role.leader && S.clans.of(A.id)!.role === Role.member, 'a leader away for 30 days: the officer takes over');
  sql('UPDATE players SET seen = ?', Math.floor(now / DAY)); await B.cl({ do: 'lead', code: A.code }); ok(S.clans.of(A.id)!.role === Role.leader && S.clans.of(B.id)!.role === Role.officer, 'handed back');
  const att = A.a; admin.softDelete(A.id); await B.cl(); ok(S.clans.of(B.id)!.role === Role.leader, 'a leader whose account is closed'); sql('DELETE FROM acct WHERE pid = ?', A.id); A.a = att; ok(S.clans.of(A.id)!.role === Role.member, 'comes back as a member');
  await D.cl({ do: 'report', id: clan }); await D.cl({ do: 'report', id: clan }); ok(S.clans.get(clan)!.reports === 1, 'reported once per player a week');
  const many = await Promise.all(Array.from({ length: 11 }, (_, i) => mk('Mem' + i))); for (const m of many) { await m.cl({ do: 'ask', tag: 'IW' }); await B.cl({ do: 'let', code: m.code }); }
  ok((await B.cl())!.clan!.members.length === 12 && (await many[10].err({ do: 'ask', tag: 'IW' }))?.includes('full'), 'twelve at most'); ok(S.clans.get(clan)!.peak === 12, 'and it now plays in the table for larger clans');
}
console.log('a new season');
{
  const s0 = seasonOf(now), top = (await A.hs()).rows; now = seasonEnd(s0) - 1000; hub.scores.roll(); play([A, D]); play([A, D]); const old = await A.hs(); // now in the next one: play moves the clock a minute
  ok(seasonOf(now) === s0 + 1 && old.season === s0 + 1 && old.rows.length === 2 && old.past?.[0] === s0, 'points start again, the match counts in the season it ends in'); void top;
  const last = await A.hs({ season: s0 }), lc = await B.hs({ t: 'clans', f: 'big', season: s0 }); ok(last.season === s0 && last.t === 'season' && Array.isArray(last.rows) && Array.isArray(lc.rows), 'the last season can still be looked at');
  play([A, E]); const a = pts(A); const y = hub.acc.rec(A.id)!.last[0].id; hub.acc.amend(A.id, y, R.none); ok(pts(A) <= a, 'and results from it no longer touch this one');
  const F1 = seasonOf(Date.UTC(2027, 1, 1)); const q1 = await B.hs({ season: F1 }); ok(q1.season === F1 && q1.rows.length > 5, `final standings kept (${q1.rows.length} players)`);
  ok(rating(E) !== 1000, 'skill carries over'); const m = S.mine(q1.rows.length ? sql('SELECT id FROM players WHERE name = ?', q1.rows[0].name)[0].id : A.id); ok(m.medals.some(x => x.season === F1 && x.place === 1), 'the winner keeps a medal');
}
console.log('erasing, copies and size');
{
  const v = unpackScore(await A.ask({ k: 'ac' }, 'ac')); ok(v.clan?.tag === 'IW' && v.rating > 0 && v.pts === pts(A), 'the account page gets rating, points and clan');
  play([A, D]); const c0 = S.clans.get(clan)!.pts; ok(c0 > 0, 'points for the clan'); const copy = admin.dump(); admin.purge(A.id); S.clans.count(clan);
  ok(!sql('SELECT 1 FROM score WHERE pid = ?', A.id).length && S.clans.get(clan)!.pts === c0 && (await B.cl())!.clan!.members.length === 11 && !JSON.stringify(sql('SELECT * FROM clanpts')).includes(A.id), 'an erased player is gone, their points for the clan stay');
  ok((await B.hs({ season: seasonOf(Date.UTC(2027, 1, 1)) })).rows.every(r => r.name !== 'Ann'), 'and their name is gone from old standings');
  admin.restoreAll(copy); conns.length = 0; ok(!hub.player(A.id) && S.clans.get(clan)!.name === 'Iron Wolves' && S.clans.members(clan).length === 11, 'a restored copy brings the clans back, not the erased player');
  const empty = structuredClone(copy); for (const t of ['score', 'clanpts', 'clan', 'clanreq', 'season']) empty.tables[t] = []; admin.restoreAll(empty); hub.scores.roll(); ok(S.row(B.id).rating === 1000 && S.table(B.id, {}).rows.length === 0, 'an empty table does no harm');
}
function unpackScore(m: any) { return m.score as import('../src/season').MyScore; }
console.log(fails ? `${fails} FAILED` : 'all score and clan tests passed');
process.exit(fails ? 1 : 0);
