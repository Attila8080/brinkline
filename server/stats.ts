// Match statistics: running totals for game development, in a store of their own, apart from the accounts.
// It is only ever handed numbers to add (src/stats.ts). It is never told who played, so nothing in it can say.
// One line of text per table and balance version, about 9 KB a version when every number is in use.

import type { Sql } from './friends';
import type { MatchOver } from './account';
import { R, REC_MAPS, REC_MODES, REC_SIDES, REC_SIZES } from '../src/record';
import { PARTS, PART_KEYS, Part, Delta, Table, packTable, unpackTable, addTo, bandOf, expOf, listDeltas, ST_BANDS, ST_DEVICES, ST_DIFFS, ST_EXP, ST_LEVELS, ST_MISSIONS, ST_POWERS, ST_STEPS, ST_UNITS, STATS_VER } from '../src/stats';

const DAY = 864e5;
/** below this many, the console shows a figure as too few to go by */
export const ENOUGH = 100;

export type StatRow = { ver: number; part: string; since: number; d: string };

export class Stats {
  constructor(public sql: Sql, public now = () => Date.now()) {
    sql('CREATE TABLE IF NOT EXISTS stat(ver INTEGER NOT NULL, part TEXT NOT NULL, since INTEGER NOT NULL, d TEXT NOT NULL, PRIMARY KEY(ver, part)) WITHOUT ROWID'); // since: the day the table began
  }
  add(ver: number, ds: Delta[]) {
    const by = new Map<Part, Delta[]>(); for (const d of ds) if (PART_KEYS.includes(d[0])) by.set(d[0], [...(by.get(d[0]) || []), d]);
    for (const [part, l] of by) {
      const row = this.sql('SELECT since, d FROM stat WHERE ver = ? AND part = ?', ver, part)[0];
      const t = (row && unpackTable(part, row.d)) || new Map(); // a damaged table starts again: the nightly copy still has the old one
      for (const [, k, n] of l) addTo(t, k, n);
      this.sql('INSERT OR REPLACE INTO stat(ver, part, since, d) VALUES (?, ?, ?, ?)', ver, part, row?.since ?? Math.floor(this.now() / DAY), packTable(part, t));
    }
  }
  dump(): StatRow[] { return this.sql('SELECT ver, part, since, d FROM stat ORDER BY ver, part').map(r => ({ ...r })) as StatRow[]; }
  /** from a backup: only tables that are missing here, so newer totals are never replaced */
  load(rows: unknown) { if (Array.isArray(rows)) for (const r of rows) if (PART_KEYS.includes(r?.part) && Number.isInteger(r.ver) && Number.isInteger(r.since) && unpackTable(r.part, r.d)) this.sql('INSERT OR IGNORE INTO stat(ver, part, since, d) VALUES (?, ?, ?, ?)', r.ver, r.part, r.since, r.d); }
  view(ver?: unknown) {
    const vers = this.sql('SELECT DISTINCT ver FROM stat ORDER BY ver DESC').map(r => r.ver as number), v = vers.includes(ver as number) ? ver as number : vers[0] ?? STATS_VER;
    const rows = this.sql('SELECT part, since, d FROM stat WHERE ver = ?', v), t = Object.fromEntries(PART_KEYS.map(p => [p, unpackTable(p, rows.find(r => r.part === p)?.d) || new Map()])) as Record<Part, Table>;
    return { ver: v, vers, since: rows.length ? Math.min(...rows.map(r => r.since)) * DAY : null, ...report(t) };
  }
}

// ---------- a match between people ----------
/** what the hub knows about a player and the totals need: rating before the match, matches counted before it */
export interface Known { rating: number; matches: number }
/** the totals one finished match adds. Players who switched counting off are left out */
export function matchDeltas(m: MatchOver, known: Map<number, Known>): Delta[] {
  const out: Delta[] = [], idx = (l: string[], v: string) => l.indexOf(v), seats = m.seats.filter(s => !s.skip && s.r !== R.none);
  if (!m.versus || !seats.length) return out;
  const size = Math.max(0, idx(REC_SIZES, m.size)), mode = idx(REC_MODES, m.mode), map = idx(REC_MAPS, m.map);
  if (mode >= 0) out.push(['match', size * 100 + mode * 10 + bandOf(m.secs), [1]]);
  // the chance the ratings gave each team, a player we know nothing about counting as average
  const teams = new Map<number, number[]>(); for (const s of m.seats) teams.set(s.team, [...(teams.get(s.team) || []), (!s.skip && known.get(s.seat)?.rating) || 1000]);
  const power = new Map([...teams].map(([t, l]) => [t, 10 ** (l.reduce((a, b) => a + b, 0) / l.length / 400)])), all = [...power.values()].reduce((a, b) => a + b, 0);
  for (const s of seats) {
    const won = s.r === R.win ? 1 : 0, side = idx(REC_SIDES, s.side);
    out.push(...listDeltas(s.units, s.used, !!won, m.bots));
    if (m.bots) continue;
    const ex = expOf(known.get(s.seat)?.matches || 0);
    if (side >= 0) for (const f of s.foes) { const foe = idx(REC_SIDES, f); if (foe >= 0) out.push(['side', side * 7 + foe + ex * 49, [1, won, Math.round((power.get(s.team)! / all) * 1000)]]); }
    if (map > 0) out.push(['map', map * 4 + s.seat, [1, won]]);
    if (s.dev > 0) out.push(['dev', s.dev - 1, [1, won]]);
  }
  return out;
}

// ---------- what the console shows ----------
const pc = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
/** how far a share of n matches can be off, in points */
const off = (n: number) => 100 / Math.sqrt(Math.max(1, n));
const title = (s: string) => (s[0].toUpperCase() + s.slice(1)).replace(/[-_]/g, ' ');

function report(t: Record<Part, Table>) {
  const list = <T>(p: Part, f: (k: number, v: number[]) => T) => [...t[p]].map(([k, v]) => f(k, v));
  const sum = <T extends Record<string, any>>(rows: T[], by: (r: T) => string, nums: (keyof T)[]) => { const m = new Map<string, T>(); for (const r of rows) { const k = by(r), o = m.get(k); if (o) for (const n of nums) (o as any)[n] += r[n]; else m.set(k, { ...r }); } return [...m.values()]; };
  const sideRows = sum(list('side', (k, [n, won, exp]) => ({ side: REC_SIDES[Math.floor((k % 49) / 7)], foe: REC_SIDES[k % 7], n, won, exp })), r => r.side + r.foe, ['n', 'won', 'exp']);
  const sides = sideRows.map(r => ({ side: r.side, foe: r.foe, n: r.n, won: pc(r.won, r.n), fair: Math.round(r.exp / r.n / 10) })).sort((a, b) => b.n - a.n);
  const mrows = list('match', (k, [n]) => ({ size: REC_SIZES[Math.floor(k / 100)], mode: REC_MODES[Math.floor((k % 100) / 10)], band: k % 10, n }));
  const lengths = Array.from({ length: ST_BANDS.length + 1 }, (_, i) => ({ what: i === 0 ? `Under ${ST_BANDS[0]} min` : i === ST_BANDS.length ? `Over ${ST_BANDS[i - 1]} min` : `${ST_BANDS[i - 1]} to ${ST_BANDS[i]} min`, n: mrows.filter(r => r.band === i).reduce((a, r) => a + r.n, 0) }));
  const kinds = sum(mrows, r => r.size + r.mode, ['n']).map(({ size, mode, n }) => ({ size, mode, n })).sort((a, b) => b.n - a.n);
  const maps = list('map', (k, [n, won]) => ({ map: REC_MAPS[Math.floor(k / 4)], seat: k % 4 + 1, n, won: pc(won, n) })).sort((a, b) => a.map.localeCompare(b.map) || a.seat - b.seat);
  const units = (p: Part) => list(p, (k, [n, won, built, lost]) => ({ unit: ST_UNITS[k], n, won: pc(won, n), built: Math.round((built / n) * 10) / 10, lost: Math.round((lost / n) * 10) / 10 })).sort((a, b) => b.n - a.n);
  const powers = (p: Part) => list(p, (k, [n, won, uses]) => ({ power: ST_POWERS[k], n, won: pc(won, n), uses: Math.round((uses / n) * 10) / 10 })).sort((a, b) => b.n - a.n);
  // a start with no end: the game was closed
  const shut = (started: number, ...ends: number[]) => Math.max(0, started - ends.reduce((a, b) => a + b, 0));
  const ai = list('ai', (k, [n, won, lost, quit]) => ({ level: ST_LEVELS[Math.floor((k % 28) / 7)], side: REC_SIDES[k % 7], exp: ST_EXP[Math.floor((k % 84) / 28)], many: k >= 84, n, won, lost, quit, shut: shut(n, won, lost, quit) }));
  const levels = sum(ai, r => r.level + r.exp + r.many, ['n', 'won', 'lost', 'quit', 'shut']).map(r => ({ level: r.level, exp: r.exp, many: r.many, n: r.n, done: r.won + r.lost, won: pc(r.won, r.won + r.lost), quit: pc(r.quit + r.shut, r.n) }))
    .sort((a, b) => ST_LEVELS.indexOf(a.level) - ST_LEVELS.indexOf(b.level) || +a.many - +b.many || ST_EXP.indexOf(a.exp) - ST_EXP.indexOf(b.exp));
  const missions = list('mission', (k, [n, won, lost, early, middle, late]) => ({ id: ST_MISSIONS[Math.floor(k / 3)], diff: ST_DIFFS[k % 3], n, won: pc(won, n), lost: pc(lost, n), quit: pc(early + middle + late, n), early, middle, late, shut: pc(shut(n, won, lost, early, middle, late), n) }))
    .sort((a, b) => ST_MISSIONS.indexOf(a.id) - ST_MISSIONS.indexOf(b.id) || ST_DIFFS.indexOf(a.diff) - ST_DIFFS.indexOf(b.diff));
  const steps = ST_STEPS.map((what, i) => ({ what: title(what), n: t.step.get(i)?.[0] || 0 }));
  const devices = list('dev', (k, [n, won]) => ({ dev: ST_DEVICES[k], n, won: pc(won, n) })).sort((a, b) => b.n - a.n);

  // worth a look: the largest gaps that are bigger than chance would explain. w: how far past the line it is
  const look: { w: number; k: string; [x: string]: unknown }[] = [];
  for (const r of sides) if (r.n >= ENOUGH && r.side !== r.foe && r.won - r.fair > off(r.n)) look.push({ w: (r.won - r.fair) / off(r.n), k: 'side', ...r });
  for (const r of levels) if (r.done >= ENOUGH && r.exp !== 'new' && !r.many) { if (r.won + off(r.done) < 35) look.push({ w: (35 - r.won) / off(r.done), k: 'hard', ...r }); if (r.level !== 'recruit' && r.won - off(r.done) > 85) look.push({ w: (r.won - 85) / off(r.done), k: 'easy', ...r }); }
  for (const r of missions) if (r.n >= ENOUGH) { const gone = r.quit + r.shut; if (gone - off(r.n) > 25) look.push({ w: (gone - 25) / off(r.n), k: 'mission', ...r, gone, when: r.early >= r.middle + r.late ? 'early' : r.late > r.early + r.middle ? 'late' : '' }); }
  for (const r of units('unit')) if (r.n >= ENOUGH && Math.abs(r.won - 50) > off(r.n) + 5) look.push({ w: Math.abs(r.won - 50) / off(r.n) / 2, k: 'unit', ...r });
  for (const r of maps) { const seats = maps.filter(x => x.map === r.map), fair = 100 / Math.max(2, seats.length); if (r.n >= ENOUGH && r.won - fair > off(r.n)) look.push({ w: (r.won - fair) / off(r.n) / 1.5, k: 'map', ...r }); }
  look.sort((a, b) => b.w - a.w);
  return { enough: ENOUGH, look: look.slice(0, 5), sides, kinds, lengths, maps, units: units('unit'), powers: powers('power'), unitsAi: units('unitAi'), powersAi: powers('powerAi'), levels, missions, steps, devices };
}
export { PARTS };
