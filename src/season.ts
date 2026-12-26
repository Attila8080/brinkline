// Season points, skill rating and calendar seasons: the sums only, shared by the server and the screens.
// The rules and why they are what they are: the clans and high scores plan (tested on simulated players).

// ---------- seasons ----------
// A season is a calendar quarter, the same for everyone, changing at midnight UTC. Kept as year * 4 + quarter (0 to 3).
export const seasonOf = (ms: number) => { const d = new Date(ms); return d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3); };
export const seasonName = (s: number) => `${['January to March', 'April to June', 'July to September', 'October to December'][s % 4]} ${Math.floor(s / 4)}`;
export const seasonEnd = (s: number) => Date.UTC(Math.floor(s / 4), (s % 4) * 3 + 3, 1); // the first moment of the next one

// ---------- skill rating ----------
export const START = 1000, K = 32, K_NEW = 64, NEW_MATCHES = 10; // the first ten matches move it twice as fast
export const SHOWN_AFTER = 5;                                    // hidden until this many matches
export const RANKS: [from: number, name: string][] = [[1225, 'General'], [1100, 'Colonel'], [1000, 'Major'], [900, 'Sergeant'], [-1e9, 'Recruit']];
export const rankOf = (rating: number) => RANKS.find(r => rating >= r[0])![1];
const expect = (mine: number, theirs: number) => 1 / (1 + 10 ** ((theirs - mine) / 400));

// ---------- one match ----------
export const FINISH = 20, PLACING = 100, BEST = 20; // best 20 matches of a season count
export interface Person { pid: string; team: number; won: boolean; place: number; left: boolean; rating: number; n: number }
export interface Earned { pts: number; delta: number }
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
/** points (0 to 170) and rating change for everyone, from the ratings before the match. place: 1 = first */
export function score(people: Person[]): Map<string, Earned> {
  const out = new Map<string, Earned>(), teams = new Set(people.map(p => p.team)), ffa = teams.size === people.length;
  if (teams.size < 2) return out;
  for (const p of people) {
    const foes = people.filter(q => q.team !== p.team);
    // free for all: the share of opponents placed below. Teams: all or nothing
    const got = p.left ? 0 : ffa ? foes.filter(q => q.place > p.place).length / foes.length : p.won ? 1 : 0;
    const should = ffa ? mean(foes.map(q => expect(p.rating, q.rating))) : expect(mean(people.filter(q => q.team === p.team).map(q => q.rating)), mean(foes.map(q => q.rating)));
    const worth = Math.max(0.5, Math.min(1.5, mean(foes.map(q => q.rating)) / 1000));
    out.set(p.pid, { pts: p.left ? 0 : Math.round(FINISH + PLACING * got * worth), delta: Math.round((p.n < NEW_MATCHES ? K_NEW : K) * (got - should)) });
  }
  return out;
}

// ---------- the best 20 ----------
// Kept as one letter per match, highest first: the points and nothing else about it.
export const readBest = (s: unknown): number[] => (typeof s === 'string' ? [...s].map(c => c.charCodeAt(0) - 40) : []);
export const writeBest = (l: number[]) => String.fromCharCode(...l.map(v => v + 40));
export const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
/** adds one match; returns the points that fell out of the list (0 = none), so it can be taken out again exactly */
export function addBest(l: number[], v: number): number {
  if (v <= 0) return 0;
  l.push(v); l.sort((a, b) => b - a);
  return l.length > BEST ? l.pop()! : 0;
}
/** undo addBest, newest match first */
export function dropBest(l: number[], v: number, out: number) {
  if (v <= 0) return;
  if (out) { l.push(out); l.sort((a, b) => b - a); }
  const i = l.indexOf(v); if (i >= 0) l.splice(i, 1);
}

// ---------- clans ----------
export const CLAN_MAX = 12, SQUAD_MAX = 4, CLAN_BEST = 4, WAIT_DAYS = 7, LEAD_AWAY = 30;
export const enum Role { left = -1, member = 0, officer = 1, leader = 2 }
export const ROLE_NAMES: Record<number, string> = { 0: 'Member', 1: 'Officer', 2: 'Leader' };
export const clanTagOk = (s: string) => /^[A-Z0-9]{2,4}$/.test(s);
export const clanNameOk = (s: string) => /^[A-Za-z0-9 _-]{3,20}$/.test(s) && s === s.trim() && !/ {2}/.test(s) && /[A-Za-z0-9].*[A-Za-z0-9].*[A-Za-z0-9]/.test(s);

// ---------- what the server sends ----------
export interface TableRow { place: number; name: string; tag?: string; clan?: string; side?: string; w?: number; l?: number; rating?: number; v: number; me?: boolean; id?: number; size?: number }
export type TableKind = 'season' | 'skill' | 'clans' | 'records';
export interface TableView { k: 'hs'; t: TableKind; who: string; f: string; season: number; rows: TableRow[]; mine: TableRow | null; past?: number[] }
export interface ClanMember { code: string; name: string; tag: string; role: number; pts: number; counts: number; on: string; me?: boolean }
export interface ClanView { id: number; name: string; tag: string; badge: string; open: boolean; role: number; pts: number; place: number; big: boolean; w: number; l: number; members: ClanMember[]; asks: { code: string; name: string }[]; gone: number }
export interface ClanMsg { k: 'cl'; clan: ClanView | null; invites: { id: number; name: string; tag: string; n: number }[]; asked: { id: number; name: string; tag: string }[]; open: { id: number; name: string; tag: string; n: number; pts: number }[] }
/** what the account page shows about scores */
export interface MyScore { season: number; pts: number; place: number; rating: number; n: number; w: number; l: number; medals: { season: number; place: number }[]; clan: { name: string; tag: string } | null }
