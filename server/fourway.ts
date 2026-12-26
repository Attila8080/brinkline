// "4-way": the hidden ranked area for the four original players. It sits on top of the friends hub:
// each of the four profiles belongs to one Brinkline account once the admin approves the claim.
// Matches where every human is a 4-way member (two or more of them) are rated (Elo) and kept.
// Nothing here is reachable for anyone else: non-members only ever see which profiles are taken.

import type { Sql } from './friends';
import { FOUR_TAGS } from '../src/tagcode';

export interface Slot { id: string; name: string }
export const SLOTS: Slot[] = [
  { id: 'wasp', name: 'Shaolin Wasp' },
  { id: 'phoenix', name: 'Phoenix Flame' },
  { id: 'attila', name: 'Attila8080' },
  { id: 'dufus', name: 'Superdufus' },
];
export const ADMIN_SLOT = 'attila';
export const START_RATING = 1000;
const K = 32;

export function initFourway(sql: Sql) {
  sql('CREATE TABLE IF NOT EXISTS fw(slot TEXT PRIMARY KEY, pid TEXT UNIQUE, rating REAL NOT NULL, w INTEGER NOT NULL, l INTEGER NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS fwreq(slot TEXT NOT NULL, pid TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(slot, pid))');
  sql('CREATE TABLE IF NOT EXISTS fwmatch(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, info TEXT NOT NULL)');
  for (const s of SLOTS) sql('INSERT OR IGNORE INTO fw(slot, pid, rating, w, l) VALUES (?, NULL, ?, 0, 0)', s.id, START_RATING);
}

export const slotName = (id: string) => SLOTS.find(s => s.id === id)?.name || id;
export function slotOf(sql: Sql, pid: string): string | null { return (sql('SELECT slot FROM fw WHERE pid = ?', pid)[0]?.slot as string) || null; }
export function pidOf(sql: Sql, slot: string): string | null { return (sql('SELECT pid FROM fw WHERE slot = ?', slot)[0]?.pid as string) || null; }

// One rated match. players: every human's account id; winners: the ones on the winning side.
// Each winner gains from each loser (split so a 3-way win is worth about the same as a 1v1 win).
export function rate(sql: Sql, now: number, players: string[], winners: string[]): { slot: string; delta: number }[] | null {
  const slots = players.map(p => slotOf(sql, p));
  if (players.length < 2 || slots.some(s => !s) || new Set(players).size !== players.length) return null;
  const win = new Set(winners.filter(w => players.includes(w)));
  if (!win.size || win.size === players.length) return null;
  const row = (s: string) => sql('SELECT rating, w, l FROM fw WHERE slot = ?', s)[0] as { rating: number; w: number; l: number };
  const before = new Map(slots.map(s => [s!, row(s!).rating]));
  const delta = new Map(slots.map(s => [s!, 0]));
  const ws = slots.filter((_, i) => win.has(players[i])) as string[], ls = slots.filter((_, i) => !win.has(players[i])) as string[];
  for (const a of ws) for (const b of ls) {
    const e = 1 / (1 + 10 ** ((before.get(b)! - before.get(a)!) / 400));
    const d = (K * (1 - e)) / Math.max(ws.length, ls.length);
    delta.set(a, delta.get(a)! + d); delta.set(b, delta.get(b)! - d);
  }
  for (const s of ws) sql('UPDATE fw SET rating = rating + ?, w = w + 1 WHERE slot = ?', delta.get(s)!, s);
  for (const s of ls) sql('UPDATE fw SET rating = rating + ?, l = l + 1 WHERE slot = ?', delta.get(s)!, s);
  const out = (slots as string[]).map(s => ({ slot: s, delta: Math.round(delta.get(s)!) }));
  sql('INSERT INTO fwmatch(at, info) VALUES (?, ?)', now, JSON.stringify({ w: ws, l: ls, d: out }));
  sql('DELETE FROM fwmatch WHERE id NOT IN (SELECT id FROM fwmatch ORDER BY id DESC LIMIT 50)');
  return out;
}

// What one account sees of 4-way. Members get the board, recent matches and (admin) claims to approve.
export function view(sql: Sql, pid: string, isAdmin: boolean, canAdmin: boolean, nameOf: (pid: string) => { name: string; code: string } | null, tagOf: (pid: string) => string) {
  const mine = slotOf(sql, pid);
  const rows = sql('SELECT slot, pid, rating, w, l FROM fw') as { slot: string; pid: string | null; rating: number; w: number; l: number }[];
  const slots = SLOTS.map(s => {
    const r = rows.find(x => x.slot === s.id)!;
    const base = { id: s.id, name: s.name, tag: (r.pid && tagOf(r.pid)) || FOUR_TAGS[s.id], taken: !!r.pid, me: r.pid === pid, asked: !!sql('SELECT 1 FROM fwreq WHERE slot = ? AND pid = ?', s.id, pid).length };
    return mine ? { ...base, rating: Math.round(r.rating), w: r.w, l: r.l } : base;
  });
  const out: any = { k: 'fw', member: mine, admin: isAdmin, canAdmin, slots };
  if (mine) out.recent = sql('SELECT at, info FROM fwmatch ORDER BY id DESC LIMIT 10').map((m: any) => ({ at: m.at, ...JSON.parse(m.info) }));
  if (isAdmin) out.reqs = sql('SELECT slot, pid, at FROM fwreq ORDER BY at').map((r: any) => ({ slot: r.slot, at: r.at, ...(nameOf(r.pid) || { name: '?', code: '' }) })).filter((r: any) => r.code);
  return out;
}
