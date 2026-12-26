// What a match says about the game's balance: worked out while a recording is played back, then added up.
// Nothing in here says who played. The shape is shared by the game (which works it out) and the server (which adds it up).

export const FIRSTS = 5;          // how many first buildings and units are noted for a side
export const EVERY_MIN = 2;       // minutes between two looks at the armies
export interface SeatFacts { side: string; team: number; ai: string; won: boolean; left: boolean; first: string[]; army: Record<string, number>[]; masts: number } // army: what stood at 2, 4, 6... minutes. masts: share of the time it held them, percent
/** a command base that fell. by: the most attackers of each kind near it in the last minute. guns: turrets standing near it, beside its own gun. lost: attackers that died there */
export interface Fall { min: number; seat: number; side: string; from: string; how: 'destroyed' | 'captured'; guns: number; gun: number; by: Record<string, number>; cost: number; lost: number; defenders: number }
export interface Facts { v: 1; ver: number; mins: number; map: string; size: number; seats: SeatFacts[]; falls: Fall[]; lead: number; winTeam: number } // lead: the team ahead on masts at 5 minutes, -1 = none. ver: the balance version of the game that played it back, which is the one it was made on

const kind = (k: unknown) => typeof k === 'string' && /^[a-z0-9_]{1,24}$/.test(k), num = (n: unknown, max = 1e6) => typeof n === 'number' && n >= 0 && n <= max;
const counts = (o: any) => !!o && typeof o === 'object' && Object.keys(o).length <= 60 && Object.entries(o).every(([k, n]) => kind(k) && num(n));
export function validFacts(f: any): f is Facts {
  return f?.v === 1 && Number.isInteger(f.ver) && f.ver > 0 && num(f.mins, 600) && typeof f.map === 'string' && f.map.length <= 40 && num(f.size, 4) && Number.isInteger(f.lead) && Number.isInteger(f.winTeam)
    && Array.isArray(f.seats) && f.seats.length >= 2 && f.seats.length <= 4 && f.seats.every((s: any) => kind(s?.side) && num(s.team, 3) && typeof s.ai === 'string' && s.ai.length <= 12 && typeof s.won === 'boolean' && typeof s.left === 'boolean' && num(s.masts, 100) && Array.isArray(s.first) && s.first.length <= FIRSTS && s.first.every(kind) && Array.isArray(s.army) && s.army.length <= 300 && s.army.every(counts))
    && Array.isArray(f.falls) && f.falls.length <= 4 && f.falls.every((x: any) => num(x?.min, 600) && num(x.seat, 3) && kind(x.side) && kind(x.from) && (x.how === 'destroyed' || x.how === 'captured') && num(x.guns, 99) && num(x.gun, 9) && counts(x.by) && num(x.cost) && num(x.lost) && num(x.defenders));
}

export interface FactReport {
  n: number; mins: number;                                                    // finished matches, and how long the middle one took
  first: { side: string; what: string; n: number; won: number }[];           // opening: the first three things, per side
  army: { min: number; n: number; mix: [string, number][] }[];               // what share of the army each unit is, over time
  falls: { min: number; from: string; side: string; how: string; by: [string, number][]; guns: number; gun: number; cost: number; lost: number; defenders: number }[]; // newest first
  attackers: { kind: string; n: number; avg: number; least: number }[];      // units that brought bases down: in how many attacks, how many usually, and the fewest
  guns: { guns: number; n: number; units: number; cost: number }[];          // by the number of turrets at the base: how much it took
  masts: { n: number; won: number };                                          // how often the side ahead on masts at 5 minutes went on to win
}
const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
const avg = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0), one = (n: number) => Math.round(n * 10) / 10;
/** people's sides only: what the computer builds is known already. A base brought down by anyone counts */
export function factReport(all: Facts[]): FactReport {
  const done = all.filter(f => f.winTeam >= 0), first = new Map<string, { side: string; what: string; n: number; w: number }>(), army = new Map<number, { n: number; mix: Map<string, number> }>();
  for (const f of all) for (const s of f.seats) {
    if (s.ai || s.left) continue;
    if (s.first.length && f.winTeam >= 0) { const what = s.first.slice(0, 3).join(', '), k = s.side + what, x = first.get(k) || { side: s.side, what, n: 0, w: 0 }; x.n++; if (s.won) x.w++; first.set(k, x); }
    s.army.forEach((a, i) => { const min = (i + 1) * EVERY_MIN, sum = Object.values(a).reduce((p, q) => p + q, 0); if (!sum) return; const x = army.get(min) || { n: 0, mix: new Map() }; x.n++; for (const [k, n] of Object.entries(a)) x.mix.set(k, (x.mix.get(k) || 0) + n / sum); army.set(min, x); });
  }
  const falls = all.flatMap(f => f.falls), att = new Map<string, number[]>(), guns = new Map<number, Fall[]>();
  for (const x of falls) { for (const [k, n] of Object.entries(x.by)) att.set(k, [...(att.get(k) || []), n]); if (x.how === 'destroyed') guns.set(x.guns, [...(guns.get(x.guns) || []), x]); }
  const units = (x: Fall) => Object.values(x.by).reduce((a, b) => a + b, 0), led = done.filter(f => f.lead >= 0), mins = done.map(f => f.mins).sort((a, b) => a - b);
  return {
    n: done.length, mins: mins[mins.length >> 1] || 0,
    first: [...first.values()].sort((a, b) => b.n - a.n).slice(0, 20).map(x => ({ side: x.side, what: x.what, n: x.n, won: Math.round(100 * x.w / x.n) })),
    army: [...army].sort((a, b) => a[0] - b[0]).slice(0, 15).map(([min, x]) => ({ min, n: x.n, mix: top(x.mix, 5).map(([k, v]) => [k, Math.round(100 * v / x.n)]) })),
    falls: falls.slice(-30).reverse().map(x => ({ min: x.min, from: x.from, side: x.side, how: x.how, by: Object.entries(x.by).sort((a, b) => b[1] - a[1]), guns: x.guns, gun: x.gun, cost: x.cost, lost: x.lost, defenders: x.defenders })),
    attackers: [...att].map(([k, l]) => ({ kind: k, n: l.length, avg: one(avg(l)), least: Math.min(...l) })).sort((a, b) => b.n - a.n).slice(0, 15),
    guns: [...guns].sort((a, b) => a[0] - b[0]).map(([g, l]) => ({ guns: g, n: l.length, units: one(avg(l.map(units))), cost: Math.round(avg(l.map(x => x.cost))) })),
    masts: { n: led.length, won: Math.round(100 * led.filter(f => f.lead === f.winTeam).length / (led.length || 1)) },
  };
}
