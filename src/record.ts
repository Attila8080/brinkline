// A player's record: running totals and their last five online results, packed into one short line of text.
// The server keeps one line per player and nothing else about matches; the account page unpacks the same line.
//
// Every one of the last five holds all it added to the totals, so it can be taken out again exactly (a cancelled
// match), or added on top of an older copy (recovery: last night's backup + the results since).
// The line ends in a checksum over everything before it.

export const REC_SIDES = ['us', 'china', 'ashen', 'android', 'elders', 'shards', 'veil']; // these lists: only ever add at the end
export const REC_MODES = ['destroy', 'score15', 'score30', 'ctf15', 'ctf30'];
export const REC_SIZES = ['other', '1v1', 'ffa3', 'ffa4', '2v2', '1v2', '1v3'];
export const REC_MAPS = ['', 'fault-line', 'crossroads', 'hollow-ford', 'switchback', 'three-wells', 'riverfork', 'shattered-crown', 'four-fields', 'the-quarry', 'mesa-divide', 'three-buttes', 'tableland', 'highmoor', 'three-hills', 'terrace-fields', 'overwatch', 'crater-rim', 'the-spires', 'long-dust', 'millrace', 'granite-pass', 'ground-zero', 'salt-pans', 'three-brooks', 'broken-teeth', 'fallout-wells', 'oasis-cross', 'patchwork', 'high-cross', 'dead-city'];
export const LAST = 5, EPOCH = Date.UTC(2026, 0, 1);
export const XP_MATCH = 100, XP_WIN = 50;

export type WL = [won: number, lost: number];
export const enum R { loss = 0, win = 1, none = 2 } // none: disputed or cancelled, counts for nothing

export interface Result {
  id: number;            // 30 random bits, the same for everyone in the match
  at: number;            // when it ended, in minutes since EPOCH
  r: R; left: boolean;   // left: walked out early (always a loss)
  side: number; foes: number;       // side played; sides faced, one bit each
  mode: number; size: number; map: number;
  secs: number; grade: number; apm: number; place: number; // grade 0-100; 0 grade and apm = that player's game never reported
  kills: number; lost: number; masts: number; caps: number; powers: number;
  streak: number; best: number;     // the streak and best streak before this match
  others: { p: number; foe: boolean }[]; // the other signed-in people: first 7 hex digits of their account id
  x: number[];           // whatever season scoring wants to remember about this match (small numbers, may be negative)
}
export interface Totals {
  played: Map<number, WL>;                 // by side played
  vs: Map<number, WL>;                     // by side played * 8 + side faced
  size: Map<number, WL>; mode: Map<number, WL>;
  ai: Map<number, WL>;                     // against the computer only, by side played (reported by the browser)
  secs: number; kills: number; lost: number; masts: number; caps: number; powers: number;
  graded: number; grade: number; apm: number; // sums over the matches with a report: divide by graded for the average
  streak: number; best: number; aiId: number; // aiId: the last computer match counted, so a repeat is not counted twice
}
export interface Rec extends Totals { last: Result[] } // oldest first

export const emptyRec = (): Rec => ({ played: new Map(), vs: new Map(), size: new Map(), mode: new Map(), ai: new Map(), secs: 0, kills: 0, lost: 0, masts: 0, caps: 0, powers: 0, graded: 0, grade: 0, apm: 0, streak: 0, best: 0, aiId: 0, last: [] });
export const sumWL = (m: Map<number, WL>): WL => { let w = 0, l = 0; for (const v of m.values()) { w += v[0]; l += v[1]; } return [w, l]; };
export const xpOf = (t: Totals) => { const [w, l] = sumWL(t.played); return (w + l) * XP_MATCH + w * XP_WIN; };
export const minutesNow = (ms: number) => Math.max(0, Math.floor((ms - EPOCH) / 60000));
export const idPrefix = (pid: string) => parseInt(pid.slice(0, 7), 16) || 0;

// ---------- adding and taking out ----------
function bump(m: Map<number, WL>, k: number, r: R, by: number) {
  const v = m.get(k) || [0, 0];
  v[r === R.win ? 0 : 1] += by;
  if (v[0] || v[1]) m.set(k, v); else m.delete(k);
}
function count(t: Totals, e: Result, by: 1 | -1) {
  if (e.r === R.none) return;
  bump(t.played, e.side, e.r, by); bump(t.size, e.size, e.r, by); bump(t.mode, e.mode, e.r, by);
  for (let f = 0; f < REC_SIDES.length; f++) if (e.foes & (1 << f)) bump(t.vs, e.side * 8 + f, e.r, by);
  t.secs += by * e.secs; t.kills += by * e.kills; t.lost += by * e.lost; t.masts += by * e.masts; t.caps += by * e.caps; t.powers += by * e.powers;
  if (e.grade || e.apm) { t.graded += by; t.grade += by * e.grade; t.apm += by * e.apm; }
}
/** walk the streaks again from one of the last five to the newest */
function restreak(rec: Rec, from: number) {
  let s = rec.last[from].streak, b = rec.last[from].best;
  for (const e of rec.last.slice(from)) {
    e.streak = s; e.best = b;
    if (e.r === R.win) s++; else if (e.r === R.loss) s = 0;
    b = Math.max(b, s);
  }
  rec.streak = s; rec.best = b;
}
/** add a finished match; false when it is already in the last five */
export function addResult(rec: Rec, e: Result): boolean {
  if (rec.last.some(x => x.id === e.id)) return false;
  const mine: Result = { ...e, streak: rec.streak, best: rec.best };
  rec.last.push(mine); count(rec, mine, 1); restreak(rec, rec.last.length - 1);
  if (rec.last.length > LAST) rec.last.shift();
  return true;
}
/** correct one of the last five: another result, or R.none to cancel it. false when it is no longer there */
export function amend(rec: Rec, id: number, r: R): boolean {
  const i = rec.last.findIndex(x => x.id === id); if (i < 0) return false;
  const e = rec.last[i];
  count(rec, e, -1); e.r = r; if (r !== R.loss) e.left = false; count(rec, e, 1); restreak(rec, i);
  return true;
}
export function addAi(rec: Rec, id: number, side: number, won: boolean, secs: number): boolean {
  if (rec.aiId === id) return false;
  rec.aiId = id; bump(rec.ai, side, won ? R.win : R.loss, 1); rec.secs += secs; return true;
}
/** an older copy brought up to date with the newer results still in the last five; returns how many were added */
export function replay(old: Rec, newer: Result[]): number {
  let n = 0; const from = old.last.at(-1)?.at ?? 0;
  for (const e of newer) {
    const was = old.last.find(x => x.id === e.id);
    if (was) { if (was.r !== e.r) amend(old, e.id, e.r); } // corrected or cancelled since the copy
    else if (e.at >= from && addResult(old, e)) n++;
  }
  return n;
}

// ---------- packing ----------
// Numbers are written five bits at a time as plain letters, so small numbers take one letter and the line is safe inside JSON.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const AT = new Map([...ABC].map((c, i) => [c, i]));
export class Out { s = '1'; // the first letter is the format's version
  n(v: number) { v = Math.max(0, Math.floor(v) || 0); do { const d = v % 32; v = Math.floor(v / 32); this.s += ABC[v ? d + 32 : d]; } while (v); }
  z(v: number) { v = Math.trunc(v) || 0; this.n(v < 0 ? -v * 2 - 1 : v * 2); }
  wl(m: Map<number, WL>) { this.n(m.size); for (const [k, v] of [...m].sort((a, b) => a[0] - b[0])) { this.n(k); this.n(v[0]); this.n(v[1]); } }
}
export class In { i = 1; constructor(public s: string) {}
  n() { let v = 0, m = 1; for (;;) { const d = AT.get(this.s[this.i++]); if (d === undefined || m > 2 ** 50) throw new Error('bad record'); v += (d & 31) * m; m *= 32; if (d < 32) return v; } }
  z() { const v = this.n(); return v % 2 ? -(v + 1) / 2 : v / 2; }
  wl() { const m = new Map<number, WL>(); for (let n = this.n(); n > 0; n--) { const k = this.n(); m.set(k, [this.n(), this.n()]); } return m; }
}
export function checksum(s: string) { // FNV-1a, 30 bits as five letters
  let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h >>>= 0; let o = ''; for (let i = 0; i < 5; i++) { o += ABC[h & 63]; h >>>= 6; } return o;
}
const SUMS = ['secs', 'kills', 'lost', 'masts', 'caps', 'powers', 'graded', 'grade', 'apm', 'streak', 'best', 'aiId'] as const;
const PARTS = ['id', 'at', 'foes', 'map', 'secs', 'grade', 'apm', 'place', 'kills', 'lost', 'masts', 'caps', 'powers', 'streak', 'best'] as const;

export function pack(r: Rec): string {
  const o = new Out();
  o.wl(r.played); o.wl(r.vs); o.wl(r.size); o.wl(r.mode); o.wl(r.ai);
  for (const k of SUMS) o.n(r[k]);
  o.n(r.last.length);
  for (const e of r.last) {
    o.n(e.r + (e.left ? 4 : 0)); o.n(e.side); o.n(e.mode); o.n(e.size);
    for (const k of PARTS) o.n(e[k]);
    o.n(e.others.length); for (const p of e.others) o.n(p.p * 2 + (p.foe ? 1 : 0));
    o.n(e.x.length); for (const v of e.x) o.z(v);
  }
  return o.s + checksum(o.s);
}
/** null when the line is damaged */
export function unpack(line: unknown): Rec | null {
  if (typeof line !== 'string' || line[0] !== '1') return null;
  const body = line.slice(0, -5); if (checksum(body) !== line.slice(-5)) return null;
  try {
    const i = new In(body), r = emptyRec();
    r.played = i.wl(); r.vs = i.wl(); r.size = i.wl(); r.mode = i.wl(); r.ai = i.wl();
    for (const k of SUMS) r[k] = i.n();
    for (let n = i.n(); n > 0; n--) {
      const f = i.n(), e = { r: f & 3, left: !!(f & 4), side: i.n(), mode: i.n(), size: i.n(), others: [], x: [] } as unknown as Result;
      for (const k of PARTS) e[k] = i.n();
      for (let m = i.n(); m > 0; m--) { const v = i.n(); e.others.push({ p: Math.floor(v / 2), foe: v % 2 === 1 }); }
      for (let m = i.n(); m > 0; m--) e.x.push(i.z());
      r.last.push(e);
    }
    return i.i === body.length ? r : null;
  } catch { return null; }
}

// ---------- gamer tags ----------
// 3 to 16 letters, numbers, spaces, - and _. Two tags are the same when they only differ in capitals, spaces, dashes or look-alikes.
export const TAG_RULE = '3 to 16 letters, numbers, spaces, - or _';
export const tagOk = (s: string) => /^[A-Za-z0-9 _-]{3,16}$/.test(s) && s === s.trim() && !/ {2}/.test(s) && tagNorm(s).length >= 3;
export const tagNorm = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/0/g, 'o').replace(/[1i]/g, 'l').replace(/5/g, 's');

// ---------- campaign progress ----------
// "us-t01A+,as-01B": the best grade of each mission won. Powers are not kept: the missions won say which are open.
export const GRADES = ['S+', 'S', 'S−', 'A+', 'A', 'A−', 'B+', 'B', 'B−', 'C+', 'C', 'C−', 'D+', 'D', 'D−', 'E+', 'E', '✓'];
export function readMissions(s: unknown): Record<string, string> {
  const o: Record<string, string> = {};
  if (typeof s === 'string') for (const p of s.split(',').slice(0, 120)) { const m = /^([a-z]{2}-t?\d{2}):(\d{1,2})$/.exec(p); if (m && GRADES[+m[2]]) o[m[1]] = GRADES[+m[2]]; }
  return o;
}
export const writeMissions = (d: Record<string, string>) => Object.keys(d).sort().filter(k => /^[a-z]{2}-t?\d{2}$/.test(k)).map(k => `${k}:${Math.max(0, GRADES.indexOf(d[k]) < 0 ? GRADES.length - 1 : GRADES.indexOf(d[k]))}`).join(',');
export function mergeMissions(a: Record<string, string>, b: Record<string, string>) {
  const o = { ...a }; for (const k of Object.keys(b)) if (!o[k] || GRADES.indexOf(b[k]) < GRADES.indexOf(o[k])) o[k] = b[k]; return o;
}
