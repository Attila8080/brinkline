// Match statistics for game development: which numbers are counted, and how a set of totals is packed.
// Totals only. Nothing in here says who played, and no match is kept: each one is added to the totals and forgotten.
// Shared by the game, the relay and the admin console's view.

import { In, Out, checksum } from './record';

/** the balance version. Raise it when units, prices, powers or the computer player change, so old and new numbers never mix */
export const STATS_VER = 1;

// These lists: only ever add at the end (a number's place in the list is what is stored).
export const ST_UNITS = 'scout apc rifle rocket tank gunship engineer sniper artillery warden carrier runner guard lance mortar sapper ox mantis porcupine hornet comet tortoise raider tube coyote mole rigger saboteur rattler flak crow drumfire hauler hound trooper piercer binder skiff drifter aegis manta needle strider picket riveter mender cipher roller mule anvil relay kite quiver paragon elders_hound shards_hound elders_trooper shards_trooper elders_piercer shards_piercer elders_binder shards_binder elders_skiff shards_skiff elders_drifter shards_drifter elders_aegis shards_aegis elders_manta shards_manta elders_needle shards_needle elders_strider shards_strider'.split(' ');
export const ST_POWERS = 'flare drop airstrike repair sentry spy paradrop screen airlift emp barrage promote aircover tankdrop gunship cruise rally trench wave carpet ambush minefield mask rockets bounty wrecks reboot scrap assemble takeover overclock blood wall howl quake warp surge overcharge dome stasis mirror fade blackout storm pounce mirage'.split(' ');
export const ST_MISSIONS = 'us-t01 us-t02 us-t03 us-t04 us-t05 us-t06 us-t07 us-t08 us-t09 as-01 as-02 as-03 as-04 as-05 as-06 an-01 an-02 an-03 an-04 an-05 an-06 vl-01 vl-02 vl-03 vl-04 vl-05 vl-06 sd-01 sd-02 sd-03 sd-04 sd-05 sd-06 el-01 el-02 el-03 el-04 el-05 el-06 fn-01'.split(' ');
export const ST_LEVELS = ['recruit', 'easy', 'normal', 'hard'];
export const ST_DIFFS = ['easy', 'normal', 'hard'];
export const ST_DEVICES = ['touch', 'mouse', 'gamepad'];
export const ST_BANDS = [5, 10, 15, 20, 30, 45, 60]; // match length in minutes: under 5, 5 to 10 ... over 60
export const ST_STEPS = ['opened the game', 'started a match', 'finished a match', 'won a match', 'came back another day'];
/** how used to the game a player is, from the matches their account already counts: new, regular, experienced */
export const ST_EXP = ['new', 'regular', 'experienced'];
export const expOf = (matches: number) => (matches < 5 ? 0 : matches < 20 ? 1 : 2);
export const bandOf = (secs: number) => { const i = ST_BANDS.findIndex(m => secs < m * 60); return i < 0 ? ST_BANDS.length : i; };

// Each part is a table: a whole number as the key, and always the same columns. New parts and new columns go at the end.
export const PARTS = {
  side: ['played', 'won', 'expected'],        // people only. side * 7 + side faced + experience * 49. expected: wins the ratings predicted, in thousandths
  match: ['n'],                               // size * 100 + win rule * 10 + length band
  map: ['played', 'won'],                     // people only. map * 4 + starting place
  unit: ['used', 'won', 'built', 'lost'],     // people only, once per player who built it
  power: ['used', 'won', 'uses'],             // people only
  unitAi: ['used', 'won', 'built', 'lost'],   // the same with a computer player in the match
  powerAi: ['used', 'won', 'uses'],
  ai: ['started', 'won', 'lost', 'quit'],     // against the computer: level * 7 + side + experience * 28 + (more than one enemy) * 84
  mission: ['started', 'won', 'lost', 'early', 'middle', 'late'], // mission * 3 + difficulty; quit early, midway or late
  step: ['n'],                                // first steps of new players
  dev: ['played', 'won'],                     // people only, by what they played on
} as const;
export type Part = keyof typeof PARTS;
export const PART_KEYS = Object.keys(PARTS) as Part[];
export type Delta = [part: Part, key: number, nums: number[]];
export type Table = Map<number, number[]>;

export function packTable(part: Part, t: Table): string {
  const o = new Out(), w = PARTS[part].length; let was = 0;
  o.n(w); o.n(t.size);
  for (const [k, v] of [...t].sort((a, b) => a[0] - b[0])) { o.n(k - was); was = k; for (let i = 0; i < w; i++) o.n(v[i] || 0); }
  return o.s + checksum(o.s);
}
/** null when the line is damaged. A line from before a column was added reads as 0 there */
export function unpackTable(part: Part, line: unknown): Table | null {
  if (typeof line !== 'string' || line[0] !== '1' || line.length < 8) return null;
  const body = line.slice(0, -5); if (checksum(body) !== line.slice(-5)) return null;
  try {
    const i = new In(body), t: Table = new Map(), w = i.n(); let k = 0;
    for (let n = i.n(); n > 0; n--) { k += i.n(); const v = Array.from({ length: w }, () => i.n()); while (v.length < PARTS[part].length) v.push(0); t.set(k, v); }
    return i.i === body.length ? t : null;
  } catch { return null; }
}
export function addTo(t: Table, key: number, nums: number[]) {
  const v = t.get(key) || nums.map(() => 0);
  nums.forEach((n, i) => { v[i] = (v[i] || 0) + n; }); t.set(key, v);
}

// ---------- what a game sends ----------
/** units as [kind, built, lost, ...] and powers as [kind, uses, ...], by their place in the lists above */
export const unitList = (made: Record<string, number>, gone: Record<string, number>) => Object.keys(made).filter(k => ST_UNITS.includes(k)).sort().flatMap(k => [ST_UNITS.indexOf(k), made[k], Math.min(gone[k] || 0, 9999)]);
export const powerList = (used: Record<string, number>) => Object.keys(used).filter(k => ST_POWERS.includes(k)).sort().flatMap(k => [ST_POWERS.indexOf(k), used[k]]);
const whole = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
/** a list as above that makes sense, or an empty one */
export function cleanList(v: unknown, step: 2 | 3, kinds: number): number[] {
  if (!Array.isArray(v) || v.length % step || v.length > 40 * step) return [];
  const seen = new Set<number>();
  for (let i = 0; i < v.length; i += step) { if (!whole(v[i], kinds - 1) || seen.has(v[i])) return []; seen.add(v[i]); for (let j = 1; j < step; j++) if (!whole(v[i + j], 9999)) return []; }
  return v;
}
export function listDeltas(units: number[], powers: number[], won: boolean, ai: boolean): Delta[] {
  const out: Delta[] = [], w = won ? 1 : 0;
  for (let i = 0; i < units.length; i += 3) if (units[i + 1] > 0) out.push([ai ? 'unitAi' : 'unit', units[i], [1, w, units[i + 1], units[i + 2]]]);
  for (let i = 0; i < powers.length; i += 2) if (powers[i + 1] > 0) out.push([ai ? 'powerAi' : 'power', powers[i], [1, w, powers[i + 1]]]);
  return out;
}

/** a note from one browser about a match against the computer, a mission or a first step */
export type Note =
  | { t: 'a'; v: number; r: 's' | 'w' | 'l' | 'q'; level: number; side: number; many: 0 | 1; secs?: number; u?: number[]; p?: number[] }
  | { t: 'm'; v: number; r: 's' | 'w' | 'l' | 'q'; m: number; d: number; at?: 0 | 1 | 2; secs?: number }
  | { t: 's'; v: number; s: number };
/** the totals a note adds, or none when it can't be true. exp: how used to the game the account is */
export function noteDeltas(n: any, exp: number): Delta[] {
  if (!n || typeof n !== 'object') return [];
  if (n.t === 's') return whole(n.s, ST_STEPS.length - 1) ? [['step', n.s, [1]]] : [];
  const r = 'swlq'.indexOf(typeof n.r === 'string' && n.r.length === 1 ? n.r : '?'); if (r < 0) return [];
  if (r > 0 && !whole(n.secs, 6 * 3600)) return [];
  if (r === 1 && n.secs < 45) return []; // nobody wins that fast
  if (n.t === 'a') {
    if (!whole(n.level, ST_LEVELS.length - 1) || !whole(n.side, 6) || (n.many !== 0 && n.many !== 1)) return [];
    const row = [0, 0, 0, 0]; row[r] = 1;
    return [['ai', n.level * 7 + n.side + exp * 28 + n.many * 84, row], ...(r === 1 || r === 2 ? listDeltas(cleanList(n.u, 3, ST_UNITS.length), cleanList(n.p, 2, ST_POWERS.length), r === 1, true) : [])];
  }
  if (n.t === 'm') {
    if (!whole(n.m, ST_MISSIONS.length - 1) || !whole(n.d, ST_DIFFS.length - 1) || (r === 3 && !whole(n.at, 2))) return [];
    const row = [0, 0, 0, 0, 0, 0]; row[r === 3 ? 3 + n.at : r] = 1; return [['mission', n.m * 3 + n.d, row]];
  }
  return [];
}
