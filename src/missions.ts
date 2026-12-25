// Training: the solo story's first campaign (US, Camp Kestrel). Each mission is data: a setup that edits a
// normal solo match, a list of stages (one objective at a time, C&C style), a lose rule and its briefing.
// The runner below checks the current stage twice a second inside Game.tick, so it pauses with the game.
// Solo only: missions edit the world directly, which online lockstep could never allow.
// Saved progress: brinkline.training { done: { <mission id>: best grade } }. Mission ids are permanent:
// never rename or reuse one, or saved progress points at the wrong mission.
import type { Game, Setup } from './game';
import type { Ent, World } from './sim';
import { PowerKind, UNITS, TICK_HZ, Side, powersFor, powerOf } from './data';
import { AiLevel } from './ai';
import { sayLine } from './voice';
import { unlockPowers } from './unlocks';

export type Diff = 'easy' | 'normal' | 'hard';
export const DIFFS: Diff[] = ['easy', 'normal', 'hard'];
export const DIFF_NAMES: Record<Diff, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const MORE: Record<Diff, number> = { easy: 0.7, normal: 1, hard: 1.4 }; // enemy numbers

type Tip = { pad: string; keys: string; touch: string };
interface Stage {
  goal: string; // shown in the objective panel
  done: (r: MissionRun) => boolean;
  status?: (r: MissionRun) => string; // e.g. "2 of 3"
  at?: (r: MissionRun) => { x: number; y: number } | null; // pinged on the map while this stage is current
  start?: (r: MissionRun) => void;
  tip?: Tip | string; // shown once when the stage starts
}
export interface MissionDef {
  id: string; num: number; title: string; teaches: string;
  map: string; mapName: string; minutes: number;
  brief: string[]; // Major Varga's briefing, a few short paragraphs
  goals: string[]; // the objectives as the briefing lists them
  debrief: string;
  powers: PowerKind[]; // the radial in this mission (six at most)
  newPowers: PowerKind[]; // opened by this mission; you start with enough stars to use each once
  maxTier: number;
  enemy: { name: string; side: Side; ai?: (d: Diff) => AiLevel | undefined };
  voice?: { file: string; text: string; at: number }; // a recorded line, played at this many seconds
  setup: (r: MissionRun) => void;
  stages: Stage[];
  lost: (r: MissionRun) => string; // a reason when the mission is lost, else ''
}

// ---------- helpers ----------
const units = (w: World, owner: number, kinds?: string[]) => [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === owner && e.hp > 0 && !e.broken && (!kinds || kinds.includes(e.kind)));
const blds = (w: World, owner: number, kind: string, built = true) => [...w.ents.values()].filter(e => e.type === 'bld' && e.owner === owner && e.kind === kind && e.hp > 0 && (!built || e.built));
const towersOf = (w: World, owner: number) => [...w.ents.values()].filter(e => e.type === 'tower' && e.owner === owner);
const near = (e: { x: number; y: number }, x: number, y: number, r: number) => (e.x - x) ** 2 + (e.y - y) ** 2 <= r * r;
function removeHq(w: World, pid: number) {
  const hq = w.get(w.players[pid].hq); if (hq) w.ents.delete(hq.id);
  w.players[pid].hq = 0;
}
function clearUnits(w: World, pid: number) { for (const e of units(w, pid)) { w.ents.delete(e.id); w.players[pid].pop -= UNITS[e.kind].pop; } }
function spawn(w: World, kind: string, owner: number, x: number, y: number, n = 1) {
  const out: Ent[] = [];
  for (let i = 0; i < n; i++) { const a = i * 2.4, rr = i ? 28 + 10 * i : 0; out.push(w.spawnUnit(kind, owner, x + Math.cos(a) * rr, y + Math.sin(a) * rr)); w.players[owner].pop += UNITS[kind].pop; }
  return out;
}
const count = (base: number, d: Diff) => Math.max(1, Math.round(base * MORE[d]));
const fmt = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;

// ---------- the missions ----------
export const TRAINING: MissionDef[] = [
  {
    id: 'us-t01', num: 1, title: 'First Orders', teaches: 'Select, move, attack, abilities and commander powers',
    map: 'hollow-ford', mapName: 'Hollow Ford', minutes: 8,
    brief: [
      'Welcome to Camp Kestrel, Commander. I\'m Major Ines Varga, and for the next few weeks you belong to me.',
      'Today is simple. You have three Rifle squads and a Scout on the west bank of Hollow Ford. A drill crew playing the enemy holds the far bank. They fire paint, but they keep score, so don\'t embarrass me.',
      'Get your people to the ford, cross it, and clear the far bank. If it gets hot, you have three commander powers. Use them.',
    ],
    goals: ['Move your squads to the ford', 'Destroy every drill squad on the far bank'],
    debrief: 'Tidy enough. Next time you get a base of your own, and the bill for running it.',
    powers: ['flare', 'drop', 'airstrike'], newPowers: ['flare', 'drop', 'airstrike'], maxTier: 1,
    enemy: { name: 'Drill crew', side: 'us' },
    voice: { file: 'training/radio_line_1.m4a', text: 'Kestrel Control to new commander. Your squads are on the ford. Make it tidy.', at: 2 },
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 0); removeHq(w, 1); clearUnits(w, 0); clearUnits(w, 1);
      spawn(w, 'rifle', 0, 470, 1180); spawn(w, 'rifle', 0, 430, 1260); spawn(w, 'rifle', 0, 520, 1280); spawn(w, 'scout', 0, 560, 1180);
      spawn(w, 'rifle', 1, 1620, 860, count(2, d));
      spawn(w, 'rifle', 1, 1950, 560, count(2, d));
      spawn(w, 'rifle', 1, 1700, 1360, 1);
      if (d === 'hard') spawn(w, 'rocket', 1, 2050, 420, 1);
      r.camAt(560, 1160);
    },
    stages: [
      { goal: 'Move your squads to the ford', at: () => ({ x: 1150, y: 850 }), done: r => units(r.w, 0).some(u => near(u, 1150, 850, 240)),
        tip: { pad: 'Hold A over your squads to select them, then press X on the ford to move.', keys: 'Drag a box round your squads, then right-click the ford to move.', touch: 'Tap Screen to select your squads, then tap the ford to move.' } },
      { goal: 'Clear the far bank', status: r => `${units(r.w, 1).length} drill squads left`, done: r => units(r.w, 1).length === 0,
        tip: { pad: 'X on an enemy attacks it. Y uses a unit ability. LT opens commander powers.', keys: 'Right-click an enemy to attack. F uses an ability. T opens commander powers.', touch: 'Tap an enemy to attack. Ability uses a unit ability. ★ Powers opens commander powers.' } },
    ],
    lost: r => (units(r.w, 0).length === 0 ? 'All your squads are out of the drill' : ''),
  },
  {
    id: 'us-t02', num: 2, title: 'Pads and Barracks', teaches: 'Building a base, supply, crates and training troops',
    map: 'hollow-ford', mapName: 'Hollow Ford', minutes: 12,
    brief: [
      'Armies run on supply, Commander. Your Command base earns a little. Supply pads earn more. Crates on the map are free money for whoever gets there first.',
      'Build two Supply pads and a Barracks around your base, then train four squads. The drill crew has set up an outpost across the river. When you\'re ready, take it down.',
      'Tier 1 only today. No shortcuts.',
    ],
    goals: ['Build 2 Supply pads', 'Build a Barracks', 'Train 4 Rifle or Rocket squads', 'Destroy the drill outpost'],
    debrief: 'An army and the economy to pay for it. Next we go after the thing everyone out here really fights over: the masts.',
    powers: ['flare', 'drop', 'airstrike', 'repair'], newPowers: ['repair'], maxTier: 1,
    enemy: { name: 'Drill crew', side: 'us' },
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 1); clearUnits(w, 1);
      for (const u of units(w, 0, ['rifle'])) { w.ents.delete(u.id); w.players[0].pop -= UNITS.rifle.pop; } // keep the Scout
      w.players[0].supply = 300; w.players[0].power = 0;
      const op = w.spawnBld('outpost', 1, 2050, 700, 0, -1, true); r.mark('outpost', op);
      spawn(w, 'rifle', 1, 1900, 760, count(2, d));
      spawn(w, 'rocket', 1, 2120, 820, count(1, d));
      if (d === 'hard') w.spawnBld('turret', 1, 1960, 600, 0, -1, true);
    },
    stages: [
      { goal: 'Build 2 Supply pads', status: r => `${Math.min(2, blds(r.w, 0, 'pad').length)} of 2`, done: r => blds(r.w, 0, 'pad').length >= 2,
        tip: { pad: 'Select your Command base with A on it, then pick Supply pad from the wheel.', keys: 'Click your Command base, then pick Supply pad from the wheel.', touch: 'Tap your Command base, then pick Supply pad from the wheel.' } },
      { goal: 'Build a Barracks', done: r => blds(r.w, 0, 'barracks').length >= 1 },
      { goal: 'Train 4 Rifle or Rocket squads', status: r => `${Math.min(4, units(r.w, 0, ['rifle', 'rocket']).length)} of 4`, done: r => units(r.w, 0, ['rifle', 'rocket']).length >= 4,
        tip: 'Select the Barracks to train squads. Grab crates with any unit for free supply.' },
      { goal: 'Destroy the drill outpost', at: r => r.marked('outpost'), status: r => `${units(r.w, 1).length} guards left`, done: r => !r.marked('outpost'),
        tip: 'Field repair is new: aim it over hurt units to patch them up.' },
    ],
    lost: r => (!r.w.players[0].alive ? 'Your Command base was destroyed' : ''),
  },
  {
    id: 'us-t03', num: 3, title: 'Signal Fire', teaches: 'Signal masts, power, the Garage and Tier 2',
    map: 'switchback', mapName: 'Switchback', minutes: 15,
    brief: [
      'Out on the Brinkline, nothing works without the signal masts. They carry power and radio through the Dust, and power is what pays for anything heavier than a rifle.',
      'Build a Garage so you can field vehicles. Then take three masts and hold all three for two minutes. The drill crew runs a base on the far side and will defend the masts near it.',
      'Tier 2 is open today. Tech up at your Command base when you can afford it.',
    ],
    goals: ['Build a Garage', 'Capture 3 signal masts', 'Hold 3 masts for 2 minutes'],
    debrief: 'Masts held, power flowing. Tomorrow the Dust comes in, and you won\'t see a thing.',
    powers: ['flare', 'drop', 'airstrike', 'repair', 'sentry'], newPowers: ['sentry'], maxTier: 2,
    enemy: { name: 'Drill crew', side: 'us', ai: d => (d === 'hard' ? 'recruit' : 'passive') },
    setup: r => {
      if (r.diff === 'easy') r.w.incomeMul[1] = 0.7;
    },
    stages: [
      { goal: 'Build a Garage', done: r => blds(r.w, 0, 'garage').length >= 1 },
      { goal: 'Capture 3 signal masts', status: r => `${Math.min(3, towersOf(r.w, 0).length)} of 3`, done: r => towersOf(r.w, 0).length >= 3,
        at: r => { const t = [...r.w.ents.values()].filter(e => e.type === 'tower' && e.owner !== 0); const hq = r.w.get(r.w.players[0].hq); if (!hq || !t.length) return null; t.sort((a, b) => (a.x - hq.x) ** 2 + (a.y - hq.y) ** 2 - ((b.x - hq.x) ** 2 + (b.y - hq.y) ** 2)); return t[0]; },
        tip: 'Move any unit next to a mast and keep it there to capture it.' },
      { goal: 'Hold 3 masts', start: r => { r.holdT = 0; }, status: r => (towersOf(r.w, 0).length >= 3 ? `${fmt(Math.max(0, 120 - r.holdT / r.hz))} to go` : 'Take back a third mast!'),
        done: r => { if (towersOf(r.w, 0).length >= 3) r.holdT += r.every; else r.holdT = 0; return r.holdT >= 120 * r.hz; },
        tip: 'Sentry drop is new: aim it by a mast and a gun turret holds the spot for 60 seconds.' },
    ],
    lost: r => (!r.w.players[0].alive ? 'Your Command base was destroyed' : ''),
  },
];
// later missions, shown in the menu as coming soon (ids reserved)
export const COMING: { id: string; num: number; title: string; teaches: string }[] = [
  { id: 'us-t04', num: 4, title: 'Dust Watch', teaches: 'Fog of war, Scouts and spotting' },
  { id: 'us-t05', num: 5, title: 'Hold the Ford', teaches: 'Turrets, bunkers and defence' },
  { id: 'us-t06', num: 6, title: 'Kestrel Burns', teaches: 'APCs and escorts' },
  { id: 'us-t07', num: 7, title: 'Breach', teaches: 'Engineers and captures' },
  { id: 'us-t08', num: 8, title: 'Iron Weather', teaches: 'Night, storms and a fixed army' },
  { id: 'us-t09', num: 9, title: 'Brinkline', teaches: 'Everything, Tier 3 included' },
];

// ---------- saved progress ----------
const KEY = 'brinkline.training';
export interface Progress { done: Record<string, string> } // mission id -> best grade
export function loadProgress(): Progress {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return { done: v && typeof v.done === 'object' && v.done ? v.done : {} }; } catch { return { done: {} }; }
}
const GRADE_ORDER = ['S+', 'S', 'S-', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F'];
const better = (a: string, b?: string) => !b || (GRADE_ORDER.indexOf(a) >= 0 && (GRADE_ORDER.indexOf(b) < 0 || GRADE_ORDER.indexOf(a) < GRADE_ORDER.indexOf(b)));
export function saveWin(id: string, grade: string) {
  const p = loadProgress();
  if (better(grade, p.done[id])) p.done[id] = grade;
  else if (!p.done[id]) p.done[id] = grade || '✓';
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}
/** a mission is open once the one before it is won (the first is always open) */
export function isOpen(def: MissionDef, p = loadProgress()) { const i = TRAINING.indexOf(def); return i <= 0 || !!p.done[TRAINING[i - 1].id]; }
export const missionById = (id: string) => TRAINING.find(m => m.id === id);
export const nextMission = (def: MissionDef) => TRAINING[TRAINING.indexOf(def) + 1] || null;
/** powers that exist in this build (newer ones in the plan may not be built yet) */
export const builtPowers = (ks: PowerKind[]) => ks.filter(k => powersFor('us').includes(k)); // the US powers that exist

/** the match a mission is played on: you (blue) against one enemy seat, normal speed, no random weather */
export function missionSetup(def: MissionDef, diff: Diff, seed: number): Setup {
  const ai = def.enemy.ai?.(diff);
  return { players: [{ name: 'Kestrel', human: true }, { name: def.enemy.name, ai }], teams: [0, 1], colors: [0, 1], me: 0, seed, mode: 'ffa', win: 'destroy', weather: 'off', supers: false,
    sides: ['us', def.enemy.side], label: `Training ${def.num} · ${DIFF_NAMES[diff]}`, map: def.map, speed: 1, loadout: builtPowers(def.powers) };
}

// ---------- the runner ----------
export class MissionRun {
  stage = 0; ended = false; won = false; reason = '';
  holdT = 0; // a stage's own timer (ticks)
  readonly every = Math.round(TICK_HZ / 2); // checks per tick count: every half second
  private marks = new Map<string, number>();
  private pingT = 0; private spoke = false; private tipShown = -1;
  constructor(public def: MissionDef, public diff: Diff, public g: Game) {}
  get w() { return this.g.world; }
  get hz() { return this.g.hz; }
  mark(name: string, e: Ent) { this.marks.set(name, e.id); }
  marked(name: string) { const e = this.w.get(this.marks.get(name) || 0); return e && e.hp > 0 ? e : null; }
  camAt(x: number, y: number) { this.g.cam.x = x; this.g.cam.y = y; this.g.clampCam(); }

  /** edit the fresh match into the mission (called once, right after the Game is made) */
  begin() {
    const w = this.w, pl = w.players[this.g.me];
    w.sandbox = true; // the normal win check is off: the mission decides
    w.freePowerTier = true;
    this.def.setup(this);
    pl.cp = Math.min(30, builtPowers(this.def.newPowers).reduce((a, k) => a + powerOf('us', k).cost, 0)); // enough stars to try each new power once
    this.g.missionPowers = pl.loadout = builtPowers(this.def.powers); // the radial in this mission; their tier locks don't apply
    this.g.missionMaxTier = this.def.maxTier;
    this.enterStage();
  }
  private enterStage() {
    const s = this.def.stages[this.stage]; if (!s) return;
    s.start?.(this);
    this.holdT = 0;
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
    if (!this.spoke && this.def.voice && w.tick >= this.def.voice.at * this.hz) { this.spoke = true; sayLine(this.def.voice.file, this.def.voice.text); }
    if (this.tipShown !== this.stage && w.tick >= this.hz * 4) { this.tipShown = this.stage; const t = this.tip(); if (t) this.g.toast(t); }
    if (w.tick % this.every) return;
    const s = this.def.stages[this.stage];
    if (s?.at && --this.pingT <= 0) { const p = s.at(this); if (p) this.g.fx.push({ t: 'ring', x: p.x, y: p.y, x2: 110, y2: 0, life: 30, max: 30, color: '#ffe066' }); this.pingT = 4; }
    const why = this.def.lost(this);
    if (why) { this.end(false, why); return; }
    if (s && s.done(this)) {
      this.g.toast(`Done: ${s.goal}`);
      this.stage++;
      if (this.stage >= this.def.stages.length) { this.end(true, 'All objectives complete'); return; }
      this.enterStage();
    }
  }
  private end(won: boolean, reason: string) {
    this.ended = true; this.won = won; this.reason = reason;
    const w = this.w, me = this.g.me, foe = w.players.find(p => p.id !== me)!.id;
    w.winTeam = w.teams[won ? me : foe]; w.winner = won ? me : foe; w.winReason = reason;
    if (won) unlockPowers('us', builtPowers(this.def.newPowers));
  }
  /** lines for the objective panel: finished stages, then the current one with its status */
  lines(): { text: string; done: boolean; status?: string }[] {
    return this.def.stages.slice(0, this.stage + 1).map((s, i) => ({ text: s.goal, done: i < this.stage || (this.ended && this.won), status: i === this.stage && !this.ended ? s.status?.(this) : undefined }));
  }
}

/** the briefing's list of new powers, by name */
export const powerNames = (ks: PowerKind[]) => builtPowers(ks).map(k => powerOf('us', k).name);
