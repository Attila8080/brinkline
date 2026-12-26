// The mission kit: what a solo mission is made of (types, helpers, ready-made stages) and the runner that plays one.
// Each mission is data: a setup that edits a normal solo match, a list of stages (one objective at a time, C&C style), a lose
// rule and its briefing. The missions themselves: missions.ts (Training) and campaign-*.ts (the paid packs).
// The runner checks the current stage twice a second inside Game.tick, so it pauses with the game.
// Solo only: missions edit the world directly, which online lockstep could never allow.
// Saved progress: brinkline.training { done: { <mission id>: best grade } }. Mission ids are permanent:
// never rename or reuse one, or saved progress points at the wrong mission.
import type { Game, Setup } from './game';
import { mergeMissions, writeMissions } from './record';
import type { Ent, SimEvent, World } from './sim';
import type { Biome } from './map';
import { PowerKind, UNITS, raceKind, RULES, TICK_HZ, Side, powersFor, powerOf, WeatherSetting } from './data';
import { AiLevel } from './ai';
import { sayLine } from './voice';
import { unlockPowers, usualPowers } from './unlocks';

export type Diff = 'easy' | 'normal' | 'hard';
export const DIFFS: Diff[] = ['easy', 'normal', 'hard'];
export const DIFF_NAMES: Record<Diff, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
export const MORE: Record<Diff, number> = { easy: 0.7, normal: 1, hard: 1.4 }; // enemy numbers

export type Tip = { pad: string; keys: string; touch: string };
export interface Voice { file: string; text: string; at: number } // file '' = words only, nothing recorded yet
export interface Stage {
  goal: string; // shown in the objective panel
  done: (r: MissionRun) => boolean;
  status?: (r: MissionRun) => string; // e.g. "2 of 3"
  at?: (r: MissionRun) => { x: number; y: number } | null; // pinged on the map while this stage is current
  start?: (r: MissionRun) => void;
  bases?: number[]; // whose Command bases this stage is about: they can't fall before it starts
  tick?: (r: MissionRun) => void; // twice a second while the stage is current
  tip?: Tip | string; // shown once when the stage starts
}
export interface Seat { name: string; side: Side; ai?: (d: Diff) => AiLevel | undefined; team: number }
export interface MissionDef {
  id: string; num: number; title: string; teaches: string;
  map: string; mapName: string; minutes: number;
  side?: Side; // who you play as (default US)
  you?: string; // your name on the score screen (default Kestrel)
  from?: string; // who gives the briefing (default Major Ines Varga, Camp Kestrel)
  anySide?: boolean; // the player picks the side (the finale)
  look?: Biome; // the map's ground is drawn as this terrain instead of its own (draw only)
  brief: string[]; // the briefing, a few short paragraphs
  goals: string[]; // the objectives as the briefing lists them
  debrief: string;
  powers: PowerKind[]; // the radial in this mission (six at most)
  newPowers: PowerKind[]; // opened by this mission; you start with enough stars to use each once
  maxTier: number;
  enemy: { name: string; side: Side; ai?: (d: Diff) => AiLevel | undefined };
  event?: (r: MissionRun, e: SimEvent) => void; // every event of every tick: kills, crates, captures
  voices?: Voice[]; // recorded lines, each played once at its time (seconds)
  winVoice?: Voice; // played when the mission is won (its `at` is not used)
  others?: Seat[] | ((you: Side) => Seat[]); // more seats: allies (team 0) or more enemies (team 1)
  weather?: WeatherSetting; // default off
  night?: boolean; // the whole mission at night
  timeLimit?: (d: Diff) => number; // seconds; lost when it runs out
  stars?: number; // stars at the start (default: enough to try each new power once)
  script?: (r: MissionRun) => void; // runs every half second: waves, enemy orders
  setup: (r: MissionRun) => void;
  stages: Stage[];
  lost: (r: MissionRun) => string; // a reason when the mission is lost, else ''
}

// ---------- helpers ----------
export const units = (w: World, owner: number, kinds?: string[]) => [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === owner && e.hp > 0 && !e.broken && (!kinds || kinds.includes(e.kind)));
export const blds = (w: World, owner: number, kind: string, built = true) => [...w.ents.values()].filter(e => e.type === 'bld' && e.owner === owner && e.kind === kind && e.hp > 0 && (!built || e.built));
export const towersOf = (w: World, owner: number) => [...w.ents.values()].filter(e => e.type === 'tower' && e.owner === owner);
export const near = (e: { x: number; y: number }, x: number, y: number, r: number) => (e.x - x) ** 2 + (e.y - y) ** 2 <= r * r;
export function removeHq(w: World, pid: number) {
  const hq = w.get(w.players[pid].hq); if (hq) w.ents.delete(hq.id);
  w.players[pid].hq = 0;
}
export function clearUnits(w: World, pid: number) { for (const e of units(w, pid)) { w.ents.delete(e.id); w.players[pid].pop -= UNITS[e.kind].pop; } }
export function spawn(w: World, kind: string, owner: number, x: number, y: number, n = 1) {
  const out: Ent[] = [];
  for (let i = 0; i < n; i++) { const a = i * 2.4, rr = i ? 28 + 10 * i : 0, p = w.grid.nearestOpen(x + Math.cos(a) * rr, y + Math.sin(a) * rr, UNITS[kind].cls === 'air' ? false : UNITS[kind].cls === 'inf'); out.push(w.spawnUnit(kind, owner, p.x, p.y)); w.players[owner].pop += UNITS[kind].pop; }
  return out;
}
// buildings of a prebuilt base, in the Command base's own slots (as if built there)
export function slotBld(w: World, owner: number, kind: string, slot: number) {
  const hq = w.get(w.players[owner].hq)!, p = w.slotPos(hq, slot);
  const b = w.spawnBld(kind, owner, p.x, p.y, hq.id, slot, true); hq.slots[slot] = b.id; return b;
}
// a building out on its own (enemy camps), on open ground
export function freeBld(w: World, owner: number, kind: string, x: number, y: number) { const p = w.grid.nearestOpen(x, y); return w.spawnBld(kind, owner, p.x, p.y, 0, -1, true); }
// attack-move
export const order = (w: World, owner: number, us: Ent[], x: number, y: number) => { const ids = us.filter(u => u.hp > 0).map(u => u.id); if (ids.length) w.apply({ player: owner, c: { t: 'amove', ids, x, y } } as any); };
export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
export const nearest = <T extends { x: number; y: number }>(p: { x: number; y: number }, list: T[]) => list.reduce<T | null>((b, e) => (!b || dist(p, e) < dist(p, b) ? e : b), null);
export const count = (base: number, d: Diff) => Math.max(1, Math.round(base * MORE[d]));
export const fmt = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;

// ---------- more helpers (the campaigns) ----------
export type Pt = { x: number; y: number };
/** an AI level per difficulty */
export const lv = (e: AiLevel, n: AiLevel, h: AiLevel) => (d: Diff) => (d === 'easy' ? e : d === 'normal' ? n : h);
/** a wave due now? Its number (0, 1, ...), else -1. t: the clock in seconds, first: when the first one comes */
export function due(r: MissionRun, every: number, first = every, t = r.secs) {
  if (t < first) return -1;
  const n = Math.floor((t - first) / every); return t - first - n * every < r.every / r.hz ? n : -1;
}
export const hqOf = (w: World, pid: number) => w.get(w.players[pid].hq);
/** a finished Command base at (x, y) for a player who has none, with these buildings round it */
export function giveBase(r: MissionRun, pid: number, x: number, y: number, kinds: string[] = []) {
  const w = r.w, hq = w.spawnBld('hq', pid, x, y, 0, -1, true), pl = w.players[pid]; pl.hq = hq.id;
  hq.rallyX = x + (w.map.w / 2 > x ? 240 : -240); hq.rallyY = y;
  kinds.forEach((k, i) => slotBld(w, pid, k, i)); return hq;
}
export const addBlds = (w: World, pid: number, kinds: string[]) => { const hq = hqOf(w, pid)!; for (const k of kinds) { const s = hq.slots.indexOf(0); if (s >= 0) slotBld(w, pid, k, s); } };
export const mastAt = (w: World, p: Pt) => nearest(p, [...w.ents.values()].filter(e => e.type === 'tower'))!;
export const greatMast = (w: World) => [...w.ents.values()].filter(e => e.type === 'tower').reduce((a, b) => (b.value > a.value ? b : a));
export function giveMast(t: Ent, owner: number, laser = 0) { t.owner = t.capOwner = owner; t.capProg = RULES.captureTicks; t.laser = laser; }
/** a computer player leaves these units to the mission (guards stay put, attackers keep going) */
export function posted(r: MissionRun, us: Ent[]) { for (const u of us) r.g.ais.find(a => a.me === u.owner)?.posted.add(u.id); return us; }
export type Mix = [string, number][];
/** a side's ordinary troops for raids and garrisons: n = how far into the mission (0 to 6), k = the difficulty's share */
export function troops(side: Side, n: number, k: number): Mix {
  const t = (a: number, b: number) => Math.round((a + n * b) * k), late = (from: number, b: number) => (n >= from ? Math.round((n - from + 1) * b * k) : 0), race = (s: 'elders' | 'shards' | 'veil', u: string) => raceKind(s, u);
  switch (side) {
    case 'us': return [['rifle', t(1.6, 0.5)], ['rocket', t(0.6, 0.4)], ['tank', late(3, 0.65)]];
    case 'china': return [['guard', t(1.2, 0.4)], ['lance', t(0.4, 0.3)], ['mantis', late(2, 0.5)]];
    case 'ashen': return [['raider', t(2, 0.5)], ['tube', t(1, 0.3)], ['rattler', late(3, 0.5)]];
    case 'android': return [['picket', t(1.4, 0.4)], ['riveter', t(0.4, 0.3)], ['anvil', late(3, 0.4)]];
    default: return [[race(side, 'hound'), 1], [race(side, 'trooper'), t(0.8, 0.3)], [race(side, 'piercer'), t(0.3, 0.25)], [race(side, 'drifter'), late(3, 0.3)]];
  }
}
/** gun posts between an enemy base and the rest of the map, and a tougher Command base behind them (marked fort<pid>-...) */
export function fortress(r: MissionRun, pid: number, level = 2) {
  const w = r.w, h = hqOf(w, pid); if (!h) return; const n = r.diff === 'easy' ? 2 : 3, k = MORE[r.diff], face = Math.atan2(w.map.h / 2 - h.y, w.map.w / 2 - h.x), guns = r.diff === 'easy' ? 1 : 2;
  for (let i = 0; i < n; i++) {
    const a = face + (i - (n - 1) / 2) * 0.8, p = w.grid.nearestOpen(Math.max(150, Math.min(w.map.w - 150, h.x + Math.cos(a) * 640)), Math.max(150, Math.min(w.map.h - 150, h.y + Math.sin(a) * 640)));
    post(r, pid, `fort${pid}-${i}`, p, ['turret', 'turret'].slice(0, guns), troops(w.players[pid].side, level * 0.7, k * 0.8));
  }
  h.maxHp *= 2.2; h.hp = h.maxHp;
}
/** men and buildings of an enemy post round a point; the buildings are marked name0, name1, ... */
export function post(r: MissionRun, owner: number, name: string, at: Pt, bs: string[], us: [string, number][]) {
  at = r.w.grid.nearestOpen(at.x, at.y);
  bs.forEach((k, i) => { const a = i * 2.1; r.mark(name + i, freeBld(r.w, owner, k, at.x + (i ? Math.cos(a) * 135 : 0), at.y + (i ? Math.sin(a) * 135 : 0))); });
  const out: Ent[] = []; us.forEach(([k, n], i) => { if (n > 0) out.push(...spawn(r.w, k, owner, at.x + Math.cos(i * 1.7 + 0.8) * 190, at.y + Math.sin(i * 1.7 + 0.8) * 190, n)); }); return posted(r, out);
}
/** a crate worth v supply */
export function crate(w: World, x: number, y: number, v = RULES.crateValue) { const p = w.grid.nearestOpen(x, y); const c = w.newEnt('crate', 'crate', -1, p.x, p.y, 1, 10); c.value = v; return c; }
export function recount(w: World) { // everybody who counts: in the field or in pieces, riding along, and still being trained
  for (const p of w.players) p.pop = 0;
  for (const e of w.ents.values()) { const p = w.players[e.owner]; if (!p || e.decoy) continue; if (e.type === 'unit' && e.hp > 0) p.pop += UNITS[e.kind].pop; for (const c of e.cargo || []) p.pop += UNITS[c.kind].pop; if (e.type === 'bld') for (const k of e.queue) p.pop += UNITS[k].pop; }
}
/** does this player have anybody left (androids in pieces count: they get up again) */
export const anyLeft = (w: World, pid = 0) => [...w.ents.values()].some(e => e.type === 'unit' && e.owner === pid && e.hp > 0);
export const baseLost = (r: MissionRun) => (!r.w.players[0].alive ? 'Your Command base was destroyed' : '');
/** lost with the base, or, before there is one, with the last unit */
export const allLost = (r: MissionRun) => (!r.w.players[0].alive ? 'Your Command base was destroyed' : !hqOf(r.w, 0) && !anyLeft(r.w) ? 'Nobody is left' : '');
/** held by me or an ally */
export const held = (r: MissionRun, t: Ent) => t.owner >= 0 && r.w.isAlly(0, t.owner);
export const myMasts = (r: MissionRun) => [...r.w.ents.values()].filter(e => e.type === 'tower' && held(r, e)).length;
/** somebody changes sides (solo only). Their computer player plays on at this level */
export function turnOn(r: MissionRun, pid: number, team: number, level?: AiLevel) {
  r.w.teams[pid] = team; const ai = r.g.ais.find(a => a.me === pid); if (ai && level) { ai.level = level; ai.attackAt = 8; r.w.incomeMul[pid] = 1; }
}
/** my own fighting units, not those riding along */
export const army = (r: MissionRun) => units(r.w, 0);

// ---------- ready-made stages ----------
type More = Partial<Stage>;
const plural = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);
export const stBuild = (kind: string, n: number, name: string, more: More = {}): Stage => ({ goal: n > 1 ? `Build ${n} ${name}s` : `Build a ${name}`, status: r => (n > 1 ? `${Math.min(n, blds(r.w, 0, kind).length)} of ${n}` : ''), done: r => blds(r.w, 0, kind).length >= n, ...more });
export const stTrain = (kinds: string[], n: number, goal: string, more: More = {}): Stage => { const have = (r: MissionRun) => units(r.w, 0, kinds).length + units(r.w, 0).reduce((a, u) => a + u.cargo.filter(c => kinds.includes(c.kind)).length, 0); return { goal, status: r => `${Math.min(n, have(r))} of ${n}`, done: r => have(r) >= n, ...more, start: r => { const pl = r.w.players[0]; pl.popCap = Math.max(pl.popCap, Math.min(90, Math.ceil(pl.pop) + 6 + n * 4)); more.start?.(r); } }; }; // a full army still finds room for them
/** somebody of mine (or the marked unit) gets there */
export const stReach = (goal: string, p: Pt, more: More & { who?: string; r?: number; n?: number } = {}): Stage => ({ goal, at: () => p, done: r => { const R = more.r ?? 170; if (more.who) { const u = r.marked(more.who); return !!u && dist(u, p) < R; } return units(r.w, 0).filter(u => dist(u, p) < R).length >= (more.n ?? 1); }, ...more });
/** a clock that only runs while ok(r) holds; it waits, and never starts over */
export const stHold = (goal: string, secs: number, ok: (r: MissionRun) => boolean, bad: string, more: More = {}): Stage => ({ goal, status: r => (ok(r) ? `${fmt(Math.max(0, secs - r.holdT / r.hz))} to go` : bad), done: r => { if (ok(r)) r.holdT += r.every; return r.holdT >= secs * r.hz; }, ...more });
export const stLast = (goal: string, secs: number, more: More = {}): Stage => stHold(goal, secs, () => true, '', more);
export const stMasts = (n: number, goal = `Capture ${plural(n, 'signal mast')}`, more: More = {}): Stage => ({ goal, status: r => `${Math.min(n, myMasts(r))} of ${n}`, done: r => myMasts(r) >= n, at: r => nearest(hqOf(r.w, 0) || units(r.w, 0)[0] || { x: 0, y: 0 }, [...r.w.ents.values()].filter(e => e.type === 'tower' && !held(r, e))), ...more });
export const stHoldMasts = (n: number, secs: number, more: More = {}): Stage => stHold(`Hold ${n} signal masts`, secs, r => myMasts(r) >= n, `Get back to ${n} masts: the clock is waiting`, { at: r => (myMasts(r) >= n ? null : nearest(hqOf(r.w, 0) || { x: 0, y: 0 }, [...r.w.ents.values()].filter(e => e.type === 'tower' && !held(r, e)))), ...more });
/** every marked thing whose name starts with one of these is gone */
export const stDestroy = (goal: string, names: string[], more: More = {}): Stage => ({ goal, status: r => `${r.left(names).length} left`, at: r => nearest(units(r.w, 0)[0] || hqOf(r.w, 0) || { x: 0, y: 0 }, r.left(names)), done: r => r.left(names).length === 0, ...more });
/** one of these players' Command bases falls (all: every one of them) */
export const stBase = (goal: string, pids: number[], more: More & { all?: boolean } = {}): Stage => ({ goal, bases: pids, at: r => nearest(hqOf(r.w, 0) || units(r.w, 0)[0] || { x: 0, y: 0 }, pids.map(p => hqOf(r.w, p)).filter((e): e is Ent => !!e)), status: r => (pids.length > 1 && more.all ? `${pids.filter(p => r.w.players[p].alive).length} standing` : ''), done: r => (more.all ? pids.every(p => !r.w.players[p].alive) : pids.some(p => !r.w.players[p].alive)), ...more });
/** an enemy base that is ready for you (see fortress): first its gun posts, then the Command base, while its reserves come out. Any of these players', or all */
export const stSiege = (goal: string, pids: number[], more: More & { all?: boolean; who?: string } = {}): Stage[] => {
  const forts = (r: MissionRun, p: number) => (r.w.players[p].alive && hqOf(r.w, p) ? r.left([`fort${p}-`]) : []), here = (r: MissionRun) => hqOf(r.w, 0) || units(r.w, 0)[0] || { x: 0, y: 0 };
  const next = (r: MissionRun) => pids.filter(p => forts(r, p).length).sort((a, b) => forts(r, a).length - forts(r, b).length || a - b)[0];
  const reserves = (r: MissionRun) => { const n = due(r, 48, 14, r.inStage); if (n < 0 || n > 5) return; for (const p of pids) { const h = hqOf(r.w, p), t = h && nearest(h, units(r.w, 0)); if (h && t && dist(h, t) < 1100) { r.wave(p, troops(r.w.players[p].side, 1.5 + n * 0.4, MORE[r.diff] * 0.9), h.x + (h.x > r.w.map.w / 2 ? 150 : -150), h.y + (n % 2 ? 260 : -260), t.x, t.y); r.g.toast('Their reserves are coming out'); } } };
  return [
    { goal: `Break the gun posts in front of ${more.who || 'the base'}`, status: r => { const p = next(r); return p === undefined ? '' : `${forts(r, p).length} guns left`; }, at: r => { const p = next(r); return p === undefined ? null : nearest(here(r), forts(r, p)); }, done: r => (more.all ? pids.every(p => !forts(r, p).length) : pids.some(p => !forts(r, p).length)), ...(more.start ? { start: more.start } : {}), ...(more.tip ? { tip: more.tip } : {}) },
    stBase(goal, pids, { all: more.all, tick: reserves }),
  ];
};
/** enemy posts turn up at these places and have to go: `what` stands there, with guns and guards of that player's side */
export const stPosts = (goal: string, key: string, pid: number, pts: Pt[], lvl: number, more: More & { what?: string[] } = {}): Stage => stDestroy(goal, [key], {
  ...more, start: r => {
    pts.forEach((p, i) => { post(r, pid, key + i, p, [...(more.what || []), 'turret', ...(r.diff === 'easy' ? [] : ['turret'])], troops(r.w.players[pid].side, lvl, MORE[r.diff])); });
    recount(r.w); more.start?.(r);
  },
});
/** waves come for your base (or, without one, your army; or `to`) until the clock runs out */
export const stStand = (goal: string, secs: number, pids: number[], lvl: number, more: More & { to?: (r: MissionRun) => Pt | null; every?: number; news?: string } = {}): Stage => stLast(goal, secs, {
  ...more, tick: r => {
    const every = more.every ?? 55, n = due(r, every, 15, r.inStage); if (n < 0 || r.inStage > secs - 25) return;
    const to = more.to?.(r) || hqOf(r.w, 0) || units(r.w, 0)[0], pid = pids[n % pids.length], h = hqOf(r.w, pid), { w: W, h: H } = r.w.map; if (!to) return;
    // out of their base; without one, in from the far edges of the map
    const from = h && r.w.players[pid].alive ? { x: h.x + (W / 2 > h.x ? 280 : -280), y: h.y } : { x: to.x < W / 2 ? W - 500 : 500, y: H * [0.3, 0.75, 0.5][n % 3] };
    r.wave(pid, troops(r.w.players[pid].side, lvl + n * 0.45, MORE[r.diff] * 0.85), from.x, from.y, to.x, to.y); r.g.toast(more.news || 'Another attack is on its way');
  },
});
/** so many enemies destroyed since the stage began */
export const stHunt = (goal: string, n: number, more: More = {}): Stage => ({ goal, ...more, start: r => { r.vars.hunt0 = r.w.players[0].stats.kills; more.start?.(r); }, status: r => `${Math.min(n, r.w.players[0].stats.kills - r.n('hunt0'))} of ${n}`, done: r => r.w.players[0].stats.kills - r.n('hunt0') >= n });
/** a counter of the mission's own reaches n */
export const stCount = (goal: string, key: string, n: number, more: More = {}): Stage => ({ goal, status: r => `${Math.min(n, Math.floor(r.n(key)))} of ${n}`, done: r => r.n(key) >= n, ...more });

// ---------- saved progress ----------
const KEY = 'brinkline.training';
export interface Progress { done: Record<string, string> } // mission id -> best grade
export function loadProgress(): Progress {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return { done: v && typeof v.done === 'object' && v.done ? v.done : {} }; } catch { return { done: {} }; }
}
export function saveWin(id: string, grade: string) { mergeProgress({ [id]: grade || '✓' }); }
/** add missions won (here or on another device), keeping the best grade of each; false when nothing changed */
export function mergeProgress(won: Record<string, string>): boolean {
  const p = loadProgress(), done = mergeMissions(p.done, won);
  if (writeMissions(done) === writeMissions(p.done)) return false;
  try { localStorage.setItem(KEY, JSON.stringify({ done })); } catch { /* private mode */ }
  return true;
}
/** powers that exist in this build (newer ones in the plan may not be built yet) */
export const builtPowers = (ks: PowerKind[], side: Side = 'us') => ks.filter(k => powersFor(side).includes(k));
export const sideOfMission = (def: MissionDef): Side => def.side || 'us';

/** the match a mission is played on: you (blue) against one enemy seat, normal speed, no random weather */
/** (as: the side the player picked, where the mission lets them) */
export function missionSetup(def: MissionDef, diff: Diff, seed: number, as?: Side): Setup {
  const side = as || sideOfMission(def);
  const seats = [{ name: def.you || 'Kestrel', side, team: 0 }, { name: def.enemy.name, side: def.enemy.side, ai: def.enemy.ai?.(diff), team: 1 }, ...(typeof def.others === 'function' ? def.others(side) : def.others || []).map(o => ({ ...o, ai: o.ai?.(diff) }))];
  const teams = seats.map(p => p.team);
  return { players: seats.map((p, i) => (i ? { name: p.name, ai: p.ai } : { name: p.name, human: true })), teams, colors: teams.slice(), me: 0, seed, mode: seats.length > 2 ? '2v2' : 'ffa', win: 'destroy', weather: def.weather || 'off', supers: false,
    sides: seats.map(p => p.side), look: def.look, label: `${def.side || def.anySide ? def.title : 'Training ' + def.num} · ${DIFF_NAMES[diff]}`, map: def.map, speed: 1, loadout: def.anySide ? usualPowers(side) : builtPowers(def.powers, side) };
}

// ---------- the runner ----------
export class MissionRun {
  stage = 0; ended = false; won = false; reason = '';
  vars: Record<string, number> = {}; // a mission's own counters
  holdT = 0; // a stage's own timer (ticks)
  stageAt = 0; // tick the current stage began
  readonly every = Math.round(TICK_HZ / 2); // checks per tick count: every half second
  private marks = new Map<string, number>();
  private pingT = 0; private spoken = new Set<Voice>(); private tipShown = -1;
  constructor(public def: MissionDef, public diff: Diff, public g: Game) {}
  get w() { return this.g.world; }
  get side(): Side { return this.g.pl.side; }
  get inStage() { return (this.w.tick - this.stageAt) / this.hz; } // seconds since this stage began
  n(k: string, add = 0) { return this.vars[k] = (this.vars[k] || 0) + add; }
  get hz() { return this.g.hz; }
  get secs() { return this.w.tick / this.hz; } // mission time
  /** the time limit's clock for the objective panel ('' when there is none) */
  clock() { const t = this.def.timeLimit?.(this.diff); return t && !this.ended ? `${fmt(Math.max(0, t - this.secs))} left` : ''; }
  /** enemy units arrive at (fx, fy) and attack-move to (tx, ty) */
  wave(owner: number, kinds: [string, number][], fx: number, fy: number, tx: number, ty: number) {
    const us: Ent[] = []; for (const [k, n] of kinds) if (n > 0) us.push(...spawn(this.w, k, owner, fx, fy, n));
    order(this.w, owner, us, tx, ty); return posted(this, us);
  }
  mark(name: string, e: Ent) { this.marks.set(name, e.id); }
  marked(name: string) { const e = this.w.get(this.marks.get(name) || 0); return e && e.hp > 0 ? e : null; }
  /** marked things still standing whose name starts with one of these, and that are not mine */
  left(names: string[]) { const out: Ent[] = []; for (const [k, id] of this.marks) if (names.some(n => k.startsWith(n))) { const e = this.w.get(id); if (e && e.hp > 0 && this.w.isEnemy(0, e.owner)) out.push(e); } return out; }
  /** words over the radio, no recording */
  say(text: string) { sayLine('', text); }
  camAt(x: number, y: number) { this.g.cam.x = x; this.g.cam.y = y; this.g.clampCam(); }

  /** edit the fresh match into the mission (called once, right after the Game is made) */
  begin() {
    const w = this.w, pl = w.players[this.g.me];
    w.sandbox = true; // the normal win check is off: the mission decides
    w.freePowerTier = true;
    if (this.def.night) { w.dayStart = 0.85; w.dayLen = 1e9; w.night = w.nightAt(w.tick); } // deep night that does not end
    this.def.setup(this);
    pl.cp = this.def.stars ?? Math.min(30, builtPowers(this.def.newPowers, pl.side).reduce((a, k) => a + powerOf(pl.side, k).cost, 0)); // enough stars to try each new power once
    this.g.missionPowers = pl.loadout = this.def.anySide ? usualPowers(pl.side) : builtPowers(this.def.powers, pl.side); // the radial in this mission; their tier locks don't apply
    this.g.missionMaxTier = this.def.maxTier;
    this.enterStage();
  }
  private enterStage() {
    const s = this.def.stages[this.stage]; if (!s) return;
    this.holdT = 0; this.stageAt = this.w.tick;
    s.start?.(this);
  }
  tip(): string {
    const s = this.def.stages[this.stage]; if (!s?.tip) return '';
    if (typeof s.tip === 'string') return s.tip;
    return this.g.mode === 'gamepad' ? s.tip.pad : this.g.mode === 'mouse' ? s.tip.keys : s.tip.touch;
  }
  /** called every sim tick from Game.tick */
  tick() {
    if (this.ended) return;
    const w = this.w;
    if (this.def.event) for (const e of w.events) this.def.event(this, e);
    for (const v of this.def.voices || []) if (!this.spoken.has(v) && w.tick >= v.at * this.hz) { this.spoken.add(v); sayLine(v.file, v.text); }
    if (this.tipShown !== this.stage && w.tick >= this.hz * 4) { this.tipShown = this.stage; const t = this.tip(); if (t) this.g.toast(t); }
    if (w.tick % this.every) return;
    const s = this.def.stages[this.stage];
    if (s?.at && --this.pingT <= 0) { const p = s.at(this); if (p) this.g.fx.push({ t: 'ring', x: p.x, y: p.y, x2: 110, y2: 0, life: 30, max: 30, color: '#ffe066' }); this.pingT = 4; }
    this.def.script?.(this); s?.tick?.(this); this.guardBases();
    if (w.tick % (10 * TICK_HZ) < this.every) for (const a of this.g.ais) for (const id of a.posted) if (!w.get(id)) a.posted.delete(id);
    const lim = this.def.timeLimit?.(this.diff);
    const why = this.def.lost(this) || (lim && this.secs >= lim ? 'Out of time' : '');
    if (why) { this.end(false, why); return; }
    if (s && s.done(this)) {
      this.g.toast(`Done: ${s.goal}`);
      this.stage++;
      if (this.stage >= this.def.stages.length) { this.end(true, 'All objectives complete'); return; }
      this.enterStage();
    }
  }
  /** a Command base that a later stage is about holds at 40% until its turn comes, whoever is shooting at it */
  private guardBases() {
    const now = new Set(this.def.stages[this.stage]?.bases);
    for (const s of this.def.stages.slice(this.stage + 1)) for (const p of s.bases || []) {
      const h = now.has(p) ? null : hqOf(this.w, p); if (!h || !this.w.isEnemy(0, p)) continue;
      h.breachBy = -1; // no taking it with Engineers either
      if (h.hp >= h.maxHp * 0.4) continue;
      h.hp = h.maxHp * 0.4; if (!this.n('warned')) { this.vars.warned = 1; this.g.toast('That base is dug in too deep for now. Finish the objective first'); }
    }
  }
  private end(won: boolean, reason: string) {
    this.ended = true; this.won = won; this.reason = reason;
    const w = this.w, me = this.g.me, foe = w.players.find(p => !w.isAlly(me, p.id))!.id;
    w.winTeam = w.teams[won ? me : foe]; w.winner = won ? me : foe; w.winReason = reason;
    if (won) unlockPowers(this.side, builtPowers(this.def.newPowers, this.side));
    if (won && this.def.winVoice) sayLine(this.def.winVoice.file, this.def.winVoice.text);
  }
  /** lines for the objective panel: finished stages, then the current one with its status */
  lines(): { text: string; done: boolean; status?: string }[] {
    return this.def.stages.slice(0, this.stage + 1).map((s, i) => ({ text: s.goal, done: i < this.stage || (this.ended && this.won), status: i === this.stage && !this.ended ? s.status?.(this) : undefined }));
  }
}

/** the briefing's list of new powers, by name */
export const powerNames = (ks: PowerKind[], side: Side = 'us') => builtPowers(ks, side).map(k => powerOf(side, k).name);
