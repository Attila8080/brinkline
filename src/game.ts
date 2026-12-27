// Client side of the game: the lockstep command session, camera, selection, radial menus,
// and the one Action layer that touch, mouse+keyboard and controller all feed into.

import { SAYS, SayKey, SayMsg, Heard, SayLimit, SAY_SHOW_MS, TEAM_SAYS, ALL_SAYS, FFA_SAYS, DUEL_SAYS, validSay } from './say';
import { resetWeatherFx } from './weather';
import { World, Command, Ent, SimEvent } from './sim';
import { mapFor, Biome } from './map';
import { Session } from './lockstep';
import { Assets } from './assets';
import { PCOL, SUPER, SUPERS, SUPER_FX, bldName, UNITS, BLDS, TIERS, RULES, SLOT_BUILDS, TICK_HZ, TEAM_NAMES, SALVAGE, sec, PowerKind, powerOf, RANKS, FACTORY_NAMES, FIELD, CAPTURE, LASER, GENERATOR, BLD_LEVELS, BLD_UP, CARRIER, WIN_MODES, WinKey, winOf, TeamsKey, TEAM_PRESETS, setPlayerColors, COLOR_NAMES, SNIPER, WeatherSetting, weatherOf, Side, SIDES, trainsOf, TRAP, DIG, BOMB, ANDROID, DERRICK, ALIEN_KEYS, raceKind, setPlayerSides, isAlien, forRaces, UnitDef, baseOf } from './data';
import { AI, AiLevel, AI_PROFILES } from './ai';
import { sfx } from './assets';
import { preloadSfx, thump, powerSfx, superSfx } from './sfx';
import { say, sayGroup, clickedUnit, unitHurt, hush, preloadVoices } from './voice';
import { onEvents, resetVfx } from './vfx';
import { combatPing } from './music';
const phoneScreen = () => { try { return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600; } catch { return false; } };

// Camera projection. 'iso' = 2:1 isometric (default since Dec 2026), 'top' = straight down: the map is turned 45 degrees and
// tilted, so world (x, y) -> screen ((x - y) * K, (x + y) * K * TILT). Height lifts things straight up the screen.
// Toggle with ?view=iso in the URL or the V key. The sim never sees any of this: it is camera + drawing only.
// The choice is remembered on the device (Camera button in the start and pause menus); ?view=iso / ?view=top in the URL override it.
const VKEY = 'brinkline.view';
function savedView() {
  if (typeof location !== 'undefined') { const m = /[?&]view=(iso|top)/.exec(location.search); if (m) return m[1] === 'iso'; }
  try { return localStorage.getItem(VKEY) !== 'top'; } catch { return true; } // isometric unless the player picked top-down
}
// Rotation. Quarter turns (default): the right stick, Z/C or a two-finger twist turns the camera 90 degrees at a time,
// as a quick cross-fade (render.ts), so buildings and units are only ever drawn at an exact rendered angle: no snapping.
// Free turning: any angle (the 3D art then steps between its 32 rendered angles). Locked north: no turning.
// The setting is kept per device.
export type TurnMode = 'quarter' | 'free' | 'off';
const RKEY = 'brinkline.turn';
function savedTurn(): TurnMode { try { const v = localStorage.getItem(RKEY); return v === 'free' || v === 'off' ? v : 'quarter'; } catch { return 'quarter'; } }
const VIEW_CUT = { until: 0 };
const QUARTER = Math.PI / 2, QPUSH = 0.28; // how far a push has to "turn" before it swings a quarter
export const VIEW = { isoLock: false, isoWas: false, iso: savedView(), tilt: 0.5, rot: 0, turn: savedTurn(), rotOn: savedTurn() !== 'off', goNorth: false, rotGoal: 0, rotPush: 0, turning: false, cutReq: false };
export function setTurn(m: TurnMode) {
  VIEW.turn = m; VIEW.rotOn = m !== 'off'; VIEW.rotPush = 0; VIEW.goNorth = false;
  if (m === 'off') VIEW.rot = 0;
  if (m === 'quarter') VIEW.rot = Math.round(VIEW.rot / QUARTER) * QUARTER;
  VIEW.rotGoal = VIEW.rot;
  try { localStorage.setItem(RKEY, m); } catch { /* private mode */ }
}
export function setRotOn(on: boolean) { setTurn(on ? 'free' : 'off'); }
// a turn request (radians) from the stick, keys or a twist
export function turnView(d: number) {
  if (VIEW.turn === 'off') return;
  VIEW.goNorth = false;
  if (VIEW.turn === 'free') { VIEW.rot += d; return; }
  if (performance.now() < VIEW_CUT.until) return; // one quarter per push: wait for the fade to finish
  VIEW.rotPush += d;
  if (Math.abs(VIEW.rotPush) >= QPUSH) { // jump straight to the next side; render.ts cross-fades from the old picture
    const n = ((Math.round(VIEW.rot / QUARTER) + Math.sign(VIEW.rotPush)) % 4 + 4) % 4;
    VIEW.rot = VIEW.rotGoal = n * QUARTER; VIEW.rotPush = 0; VIEW.cutReq = true; VIEW_CUT.until = performance.now() + 380;
  }
}
// called once per frame: swings the camera to its goal (quarter turns) or eases it back to north
export function tickView(dt: number) {
  const before = VIEW.rot;
  if (VIEW.goNorth) {
    VIEW.rot = Math.atan2(Math.sin(VIEW.rot), Math.cos(VIEW.rot));
    VIEW.rot -= VIEW.rot * Math.min(1, dt * 9);
    if (Math.abs(VIEW.rot) < 0.002) { VIEW.rot = 0; VIEW.goNorth = false; }
    VIEW.rotGoal = VIEW.rot; VIEW.rotPush = 0;
  } else if (VIEW.turn === 'quarter') {
    VIEW.rotPush *= Math.max(0, 1 - dt * 3); // a small nudge that stops short fades away
    const da = VIEW.rotGoal - VIEW.rot;
    if (Math.abs(da) < 0.003) { // landed: keep the numbers small
      const n = Math.round(VIEW.rotGoal / QUARTER) % 4; VIEW.rot = VIEW.rotGoal = n * QUARTER;
    } else VIEW.rot += da * Math.min(1, dt * 8);
  }
  VIEW.turning = VIEW.rot !== before;
}
// how tall things stand in the iso view (screen px before zoom); used for drawing and for picking roofs
export const BLD_H: Record<string, number> = { hq: 48, outpost: 31, barracks: 36, garage: 31, pad: 17, airpad: 7, turret: 20, bunker: 15, trench: 8, gen: 24, super: 50 };
export const BIG_HULL = new Set(['warden', 'tortoise', 'hauler', 'paragon', ...ALIEN_KEYS.map(r => raceKind(r, 'strider'))]); // the ground super units stand taller
export function liftOf(e: Ent) {
  if (!VIEW.iso) return 0;
  if (e.type === 'bld') { const H = BLD_H[e.kind] ?? 20; return e.built ? H : 3 + H * 0.85 * Math.min(1, e.prog / (BLDS[e.kind].time * TICK_HZ)); }
  if (e.type === 'unit') { const c = UNITS[e.kind].cls; return e.kind === 'carrier' ? 80 : c === 'air' ? 56 : c === 'inf' ? 6 : BIG_HULL.has(e.kind) ? 17 : e.kind === 'scout' ? 10 : 13; }
  if (e.type === 'tower' || e.type === 'derrick') return 30;
  return 0;
}
// Elevated maps are iso only: for the match the view is iso and the toggle is locked; lockIso(false) puts the player's own view back
export function lockIso(on: boolean) {
  if (on === VIEW.isoLock) return;
  if (on) { VIEW.isoWas = VIEW.iso; VIEW.iso = true; } else VIEW.iso = VIEW.isoWas;
  VIEW.isoLock = on;
}
// screen px (before zoom) one level of high ground stands up in the iso view
export const HL = 46;
export function setIso(on: boolean) { if (VIEW.isoLock) return; VIEW.iso = on; try { localStorage.setItem(VKEY, on ? 'iso' : 'top'); } catch { /* private mode */ } }
export const ISO_K = Math.SQRT1_2;
export function proj(x: number, y: number) {
  if (VIEW.rot) { const c = Math.cos(VIEW.rot), s = Math.sin(VIEW.rot); const rx = x * c - y * s; y = x * s + y * c; x = rx; }
  return VIEW.iso ? { x: (x - y) * ISO_K, y: (x + y) * ISO_K * VIEW.tilt } : { x, y };
}
export function unproj(x: number, y: number) {
  if (VIEW.iso) { const a = x / ISO_K, b = y / (ISO_K * VIEW.tilt); x = (a + b) / 2; y = (b - a) / 2; }
  if (VIEW.rot) { const c = Math.cos(VIEW.rot), s = Math.sin(VIEW.rot); const rx = x * c + y * s; y = -x * s + y * c; x = rx; }
  return { x, y };
}

// The lockstep command session lives in lockstep.ts (no DOM, so tests share it).
export { Session };

// Who plays: names, which seats are AI, teams, and which seat is this browser.
export interface Setup {
  loadout?: PowerKind[]; // the powers I bring, where the match decides it (a mission); otherwise my own choice
  players: { name: string; ai?: AiLevel; human?: boolean }[];
  teams: number[];
  me: number;
  seed: number;
  mode: string; // 'ffa', '2v2', ... (labels only: who is allied comes from teams)
  win?: WinKey; // how the match is won (default Total destruction)
  supers?: boolean; // may superweapons be built (default yes)
  weather?: WeatherSetting; // random spells (default), off, or one kind all match
  sides?: Side[]; // who each player fights as (default US)
  colors?: number[]; // colour (0-3) each player picked; the same colour = the same team. Default: one colour each
  look?: Biome; // solo missions: draw the map's ground as this terrain (never changes the rules)
  label: string; // shown in the report: 'easy', 'online FFA', ...
  map?: string; // map id from MAPS (or 'random'); anything that does not fit the player count falls back to that count's first map
  speed?: number; // game speed: sim ticks per real second = TICK_HZ * speed (sim unchanged, so lockstep-safe)
  sandbox?: boolean;
}
export function soloSetup(level: AiLevel, seed: number, speed = 1, players = 2, map?: string, opt: { teams?: TeamsKey; color?: number; win?: WinKey; weather?: WeatherSetting; supers?: boolean; side?: Side; aiSides?: Side[] } = {}): Setup {
  const n = level === 'passive' ? 2 : Math.max(2, Math.min(4, players));
  const preset = opt.teams && TEAM_PRESETS[opt.teams] && TEAM_PRESETS[opt.teams].n.includes(n) ? opt.teams : 'ffa';
  // seat colours from the preset, with seat 0's colour swapped for the one you picked
  const mine = ((opt.color ?? 0) % 4 + 4) % 4;
  const others = [0, 1, 2, 3].filter(c => c !== mine);
  const colors = TEAM_PRESETS[preset].seats.slice(0, n).map(c => (c === 0 ? mine : others[c - 1]));
  const ps: Setup['players'] = [{ name: COLOR_NAMES[mine], human: true }];
  for (let i = 1; i < n; i++) ps.push({ name: `${COLOR_NAMES[colors[i]]}${colors.filter(c => c === colors[i]).length > 1 ? ' ' + (colors.slice(0, i + 1).filter(c => c === colors[i]).length) : ''} AI`, ai: level });
  if (colors.filter(c => c === mine).length > 1) ps[0].name = COLOR_NAMES[mine] + ' 1';
  const sides = ps.map((_, i) => (i ? opt.aiSides?.[i - 1] : opt.side) || 'us');
  return { speed, map, sides, players: ps, teams: colors.slice(), colors, me: 0, seed, mode: preset, win: winOf(opt.win), weather: weatherOf(opt.weather), supers: opt.supers !== false, label: level + (preset !== 'ffa' ? ' ' + preset : ''), sandbox: level === 'passive' };
}
// map start order: allies stand side by side. Players are listed team by team and given the map's starts in that order
// (the map's 2v2 order puts starts 1-2 on one side and 3-4 on the other).
export function teamStarts(teams: number[]) {
  const ids = teams.map((t, i) => ({ t, i }));
  const first = (t: number) => teams.indexOf(t);
  ids.sort((a, b) => first(a.t) - first(b.t) || a.i - b.i);
  const order = new Array(teams.length).fill(0);
  ids.forEach((x, k) => { order[x.i] = k; });
  const sizes = [...new Set(teams)].map(t => teams.filter(x => x === t).length);
  return { order, mode: (sizes.length === 2 && sizes[0] === 2 && sizes[1] === 2 ? '2v2' : 'ffa') as 'ffa' | '2v2' };
}

// ---------- Actions: the shared vocabulary of every input device ----------
export type Action =
  | { a: 'pick'; x: number; y: number; add?: boolean; clearOnEmpty?: boolean }
  | { a: 'pickType'; x: number; y: number }
  | { a: 'box'; x0: number; y0: number; x1: number; y1: number; add?: boolean }
  | { a: 'paint'; x: number; y: number; r: number }
  | { a: 'command'; x: number; y: number }
  | { a: 'tap'; x: number; y: number } // touch: pick or command depending on what is under the finger
  | { a: 'selectScreen' } | { a: 'selectAll' } | { a: 'cycleType' } | { a: 'ability' } | { a: 'cancel' } | { a: 'stop' }
  | { a: 'home' } | { a: 'alert' } | { a: 'cycleBase' } | { a: 'cycleArmy' }
  | { a: 'radialPick'; index: number } | { a: 'radialDir'; dx: number; dy: number } | { a: 'radialStep'; d: number } | { a: 'radialConfirm' } | { a: 'radialBack' }
  | { a: 'pan'; dx: number; dy: number } | { a: 'zoom'; f: number; sx?: number; sy?: number } | { a: 'zoomReset' } | { a: 'rotate'; d: number } | { a: 'north' }
  | { a: 'powers' } | { a: 'messages' } | { a: 'pause' } | { a: 'overview' } | { a: 'sell' } | { a: 'turnAim'; d: number };

export interface RItem { label: string; sub?: string; info?: string; enabled: () => boolean; reason?: () => string; run: () => void; badge?: () => string; progress?: () => number;
  does?: string; red?: boolean } // powers wheel: what it does in a few words; the superweapon stands out in red
export interface Radial { title: string; items: RItem[]; wx: number; wy: number; hi: number; parent: Radial | null; says?: boolean; wide?: boolean } // wide: bigger options with a line on what each one does

// Messages in the top middle. alert: something of yours is in danger (red, stays longest, never pushed out by the rest).
// info: news. note: an answer to what you just pressed (quiet, one at a time: the next replaces it).
export type ToastKind = 'alert' | 'info' | 'note';
export interface Toast { text: string; kind: ToastKind; t: number; n: number; life: number }
export const TOASTS_MAX = 2;

export type InputMode = 'touch' | 'mouse' | 'gamepad';

export interface Fx { t: 'shot' | 'boom' | 'ring' | 'text'; x: number; y: number; x2: number; y2: number; life: number; max: number; color: string; cls?: string; text?: string }

export class Game {
  world: World; session: Session; ais: AI[] = []; me = 0; setup: Setup;
  eliminated = false;
  netLost = false;
  cam = { x: 0, y: 0, zoom: 0.7 };
  view = { w: 800, h: 600 };
  sel = new Set<number>();
  selBld = 0; // selected building / site id
  cycleSet: number[] = []; cycleIdx = -1;
  radial: Radial | null = null;
  targetMode: null | { label: string; run: (x: number, y: number) => void; power?: PowerKind; super?: { x: number; y: number }[]; bunker?: number } = null; // super: the rods aimed so far // bunker: the APC that will build it
  aimDir = 0; // direction of a power that falls in a line or a row (index into DIR8, world space)
  mode: InputMode = 'touch';
  fx: Fx[] = [];
  toasts: Toast[] = [];
  lastAlert: { x: number; y: number } | null = null;
  // quick messages (online, say.ts): how they are sent (null = not online), the ones on screen, who I muted for this match
  sendSay: ((m: SayMsg) => void) | null = null;
  heard: Heard[] = []; private heardN = 0;
  muted = new Set<number>();
  private sayLimit = new SayLimit();
  lastAttackToast = -1e9;
  baseCycle = 0; armyCycle = 0;
  prevPos = new Map<number, { x: number; y: number }>();
  lastHp = new Map<number, number>(); // voices: which of my units just got hit
  paused = false; over = false;
  replay = false; // a recording is being watched (replay.ts): nobody gives orders here, and everything is in sight unless seeAs is on
  recording = false; // this match is being recorded: everyone in it said yes (rec-ui.ts)
  seeAs = false;  // watch with the sight of the player whose view it is
  onOut: () => void = () => {};  // my base fell and the match goes on
  onOver: () => void = () => {}; // the match was decided (online: report the result for 4-way rankings)
  overviewPrev: { x: number; y: number; zoom: number } | null = null;
  level: string;
  onChange: () => void = () => {};
  selections = 0; // selection actions, part of APM
  deviceUse: Record<InputMode, number> = { touch: 0, mouse: 0, gamepad: 0 };
  mainDevice(): InputMode { return (Object.entries(this.deviceUse).sort((a, b) => b[1] - a[1])[0][0]) as InputMode; }

  win: WinKey = 'destroy';
  // Training: the mission runner (missions.ts), the powers on its radial (tier locks off) and the highest tier allowed
  mission: { tick(): void } | null = null;
  missionPowers: PowerKind[] | null = null;
  missionMaxTier = 3;
  get speed() { return this.setup.speed || 1; }
  get hz() { return TICK_HZ * this.speed; } // ticks per real second

  constructor(setup: Setup) {
    this.setup = setup;
    this.level = setup.label;
    this.me = setup.me;
    const n = setup.players.length;
    const ts = teamStarts(setup.teams);
    const map = mapFor(n, ts.mode, setup.map);
    if (setup.look) map.biome = setup.look; // (mapFor hands out a fresh copy)
    const starts = map.starts.slice(); map.starts = ts.order.map(k => starts[k]);
    this.world = new World(map, n, setup.seed, setup.players.map(p => p.name), setup.teams, setup.sides);
    setPlayerColors(setup.colors && setup.colors.length === n ? setup.colors : setup.teams.map((t, i) => (setup.teams.every((x, j) => x === j) ? i : t)));
    this.win = winOf(setup.win);
    this.world.setWin(this.win, Math.round(WIN_MODES[this.win].min * 60 * TICK_HZ * this.speed)); // real minutes at the chosen game speed
    this.world.supers = setup.supers !== false;
    this.world.setWeather(weatherOf(setup.weather), Math.round(60 * TICK_HZ * this.speed)); // spells last real minutes
    this.world.setDayNight(Math.round(60 * TICK_HZ * this.speed)); // the day runs in real minutes too
    this.session = new Session(this.world);
    resetVfx(); resetWeatherFx();
    setup.players.forEach((p, i) => {
      if (!p.ai) return;
      this.ais.push(new AI(i, p.ai, aiSeed(setup.seed, i)));
      this.world.incomeMul[i] = AI_PROFILES[p.ai].income; // easier levels earn less (part of the setup, so every client agrees)
    });
    if (setup.sandbox) {
      this.world.sandbox = true;
      this.world.players[this.me].supply = 5000; this.world.players[this.me].power = 2000;
    }
    const hq = this.world.get(this.world.players[this.me].hq)!;
    // start looking a little toward the middle of the map, whichever side the base is on
    const mm = this.world.map, dx = mm.w / 2 - hq.x, dy = mm.h / 2 - hq.y, d = Math.hypot(dx, dy) || 1;
    this.cam.x = hq.x + (dx / d) * 300; this.cam.y = hq.y + (dy / d) * 300;
    setPlayerSides(this.world.players.map(p => p.side)); for (const p of this.world.players) if (isAlien(p.side)) Assets.loadLook(p.side);
    preloadVoices(Object.values(SIDES[this.pl.side].trains).flat()); preloadSfx(); // only my own units speak
  }

  get pl() { return this.world.players[this.me]; }
  get online() { return !!this.session.online; }
  issue(c: Command) {
    if (this.replay) return;
    if (c.t === 'tier' && this.pl.tier >= this.missionMaxTier) { this.toast(`Tier ${this.pl.tier + 1} is not open in this mission`); sfx('ui_error'); return; }
    this.session.submit(this.me, c);
  }
  nameOf(pid: number) { return this.world.players[pid]?.name || 'Player ' + (pid + 1); }

  // a player left an online match: their orders so far still count, then an AI plays their side
  playerLeft(pid: number) {
    if (this.session.dropAt.has(pid) || pid === this.me) return;
    this.session.drop(pid);
    if (this.world.players[pid].alive && !this.over) this.toast(`${this.nameOf(pid)} left. An AI takes over.`);
  }

  // ----- simulation tick (called at TICK_HZ); returns false when it had to wait for other players -----
  tick(): boolean {
    if (this.over || (this.paused && !this.online)) return false;
    const s = this.session;
    s.pump();
    if (!s.ready()) return false;
    for (const [pid, at] of s.dropAt) {
      if (this.world.tick >= at && !this.ais.some(a => a.me === pid)) { this.ais.push(new AI(pid, 'normal', aiSeed(this.setup.seed, pid))); this.ais.sort((a, b) => a.me - b.me); }
    }
    for (const ai of this.ais) for (const c of ai.update(this.world)) s.submit(ai.me, c);
    this.prevPos.clear();
    for (const e of this.world.ents.values()) if (e.type === 'unit') this.prevPos.set(e.id, { x: e.x, y: e.y });
    const ev = s.step();
    s.pump(); // send the next frame straight away so nobody waits on us
    this.handleEvents(ev);
    this.mission?.tick();
    if (this.world.tick % 3 === 0) this.checkHurt();
    for (const id of [...this.sel]) { const u = this.world.get(id); if (!u || u.broken || (u.type === 'unit' && u.owner !== this.me)) this.sel.delete(id); } // gone, in pieces, or taken over by a Cipher
    if (this.pendingOutpost && this.world.tick % 5 === 0) this.checkPendingOutpost();
    if (this.selBld && !this.world.get(this.selBld)) { this.selBld = 0; this.radial = null; }
    if (!this.pl.alive && !this.eliminated && this.world.winTeam < 0) { this.eliminated = true; this.sel.clear(); this.selBld = 0; this.radial = null; sfx('lose'); this.onOut(); }
    if (this.world.winTeam >= 0 && !this.over) { this.over = true; sfx(this.world.teamWon(this.me) ? 'win' : 'lose'); this.onOver(); }
    if (this.world.tick % 4 === 0) this.onChange();
    return true;
  }

  // voices: one of my units on screen lost health since the last check (selected ones speak first)
  checkHurt() {
    let who: Ent | null = null;
    for (const e of this.world.ents.values()) {
      if (e.type !== 'unit' || e.owner !== this.me) continue;
      const was = this.lastHp.get(e.id); this.lastHp.set(e.id, e.hp);
      if (was !== undefined && e.hp < was && this.onScreen(e.x, e.y) && (!who || (this.sel.has(e.id) && !this.sel.has(who.id)))) who = e;
    }
    if (this.lastHp.size > 400) for (const id of [...this.lastHp.keys()]) if (!this.world.get(id)) this.lastHp.delete(id);
    if (who) unitHurt(who.kind);
  }

  handleEvents(ev: SimEvent[]) {
    const col = (o: number) => (o >= 0 ? ['#7fb6ff', '#ffa07f', '#8fe6b0', '#f2dc7a'][o] || '#fff' : '#ddd');
    // fog: what happens inside the dust is not shown or heard (own things always are)
    ev = ev.filter(e => {
      if (e.t === 'shot') return this.seesPoint(e.x, e.y) || this.seesPoint(e.x2!, e.y2!);
      if (e.t === 'boom' || e.t === 'death' || e.t === 'heal' || e.t === 'ability' || e.t === 'crate' || e.t === 'sold' || e.t === 'dome' || e.t === 'shieldDown' || e.t === 'blink' || e.t === 'sweep' || e.t === 'jam' || e.t === 'drain' || e.t === 'broken' || e.t === 'rebuilt' || e.t === 'override' || (e.t === 'trap' && e.kind === 'sprung')) return e.owner === this.me || this.seesPoint(e.x, e.y);
      return true;
    });
    onEvents(this.world, ev, col); // visual effects only (vfx.ts never touches the simulation)
    for (const e of ev) {
      switch (e.t) {
        case 'shot':
          if (e.owner === this.me || (this.onScreen(e.x2!, e.y2!) && this.ownNear(e.x2!, e.y2!))) combatPing();
          { const ear = this.earOf(e.x, e.y); if (ear > 0) sfx('shot_' + (e.cls === 'bld' ? 'bld' : e.kind), 0.4 * ear, this.panOf(e.x, e.y)); }
          // heavy rounds land with a crack of their own, just after the shot
          if (HEAVY[e.kind!]) {
            const ear = this.earOf(e.x2!, e.y2!), fly = Math.min(0.16, Math.hypot(e.x2! - e.x, e.y2! - e.y) / 2200) + (HEAVY[e.kind!] === 'lob' ? 0.45 : 0);
            if (ear > 0) { sfx('boom', (HEAVY[e.kind!] === 'light' ? 0.2 : 0.35) * ear, this.panOf(e.x2!, e.y2!), 1.35, fly); if (HEAVY[e.kind!] !== 'light') thump(0.35 * ear, this.panOf(e.x2!, e.y2!), fly); }
          }
          break;
        case 'boom': { const ear = this.earOf(e.x, e.y); if (ear > 0) { sfx('boom', 0.6 * ear, this.panOf(e.x, e.y)); thump(Math.min(1, (e.x2 || 40) / 60) * ear, this.panOf(e.x, e.y)); } break; }
        case 'death': {
          const ear = this.earOf(e.x, e.y), pan = this.panOf(e.x, e.y);
          if (ear <= 0) break;
          sfx('death_' + e.cls, (e.cls === 'inf' ? 0.35 : 0.7) * ear, pan);
          // vehicles, aircraft and buildings: a deeper blast and a thump under the death sound
          if (e.cls === 'veh' || e.cls === 'air') { sfx('boom', 0.5 * ear, pan, UNITS[e.kind!]?.unique ? 0.7 : 0.85); thump((UNITS[e.kind!]?.unique ? 1 : 0.6) * ear, pan); }
          if (e.cls === 'bld') { sfx('boom', 0.4 * ear, pan, 1.1, 0.25); sfx('boom', 0.7 * ear, pan, 0.7, 0.85); thump(ear, pan, 0.85); }
          break;
        }
        case 'ready': if (e.owner === this.me) { sfx('ready_' + e.kind); say(e.kind!, 'select'); this.lastAlert = { x: e.x, y: e.y }; } break;
        case 'built': if (e.owner === this.me) { this.toast(`${this.bldName(e.kind!, e.owner)} ready${e.kind === 'super' ? `: ${SUPERS[this.pl.side].name} is charging` : ''}`); sfx('built_' + e.kind); } break;
        case 'tier': if (e.owner === this.me) { this.toast(`Tier ${this.pl.tier}: ${tierUnlocks(this.pl.tier, this.pl.side).join(', ')}`); sfx('tier_up'); } break;
        case 'rank': if (e.owner === this.me && this.onScreen(e.x, e.y)) this.fx.push({ t: 'text', x: e.x, y: e.y - 18, x2: 0, y2: 0, life: 40, max: 40, color: '#ffe066', text: e.kind === 'General' ? '★ General' : e.kind! }); break;
        case 'upgraded': if (e.owner === this.me) { this.toast(e.kind === 'tower' ? (e.cls === 'gen' ? `Mast generator Level ${e.prev}` : `Mast laser Level ${e.prev}`) : `${BLDS[e.kind!].name} Level ${e.prev}`); sfx('tier_up'); } break;
        case 'research': if (e.owner === this.me) { this.toast(e.kind === 'camo' ? `${SNIPER.camo.name} done: snipers that keep still are hidden` : `${SALVAGE.name} done: finished buildings now sell for 100%`); sfx('tier_up'); } break;
        case 'sold': if (e.owner === this.me && !e.prev) { this.toast(`${this.bldName(e.kind!, e.owner)} sold`, 'note'); sfx('ui_radial'); } break; // (prev: a power's turret or wall whose time is up)
        case 'crate': {
          const text = e.kind === 'power' ? `+${e.x2}⚡` : e.kind === 'vehicle' ? `${UNITS[e.cls!].name.replace(' (super unit)', '')}!` : `+${e.x2 ?? RULES.crateValue}`;
          const color = e.kind === 'power' ? '#ff6b5a' : e.kind === 'vehicle' ? '#7fc4ff' : '#ffe066';
          this.fx.push({ t: 'text', x: e.x, y: e.y, x2: 0, y2: 0, life: 36, max: 36, color, text });
          if (e.owner === this.me) { sfx('crate'); if (e.kind === 'vehicle') this.toast(`Vehicle crate: a ${UNITS[e.cls!].name} joins you`); else if (e.kind === 'power') { if (!this.onScreen(e.x, e.y)) this.toast(`+${e.x2} power`, 'note'); } else if (e.kind === 'scrap') this.toast(e.x2 ? `Scrap harvest: +${e.x2} supply` : 'No wrecks in that circle'); }
          break;
        }
        case 'load': if (e.owner === this.me) sfx('ui_command', 0.6); break;
        case 'garrison': if (e.owner === this.me) sfx('ui_command', 0.6); break;
        case 'bunker': if (e.owner === this.me) {
          const kind = SIDE_FIELD[this.pl.side];
          if (e.kind === 'placed') { sfx('ui_command', 0.8); }
          else { this.toast(`No ${FIELD_WORD[kind]}: ${this.bunkerWhy(e.kind || '', kind).toLowerCase()}`, 'note'); sfx('ui_error'); }
        } break;
        case 'unload': if (e.owner === this.me) { sfx('ui_command', 0.6); if (this.onScreen(e.x, e.y)) this.fx.push({ t: 'ring', x: e.x, y: e.y, x2: 34, y2: 0, life: 14, max: 14, color: '#9fffb0' }); } break;
        case 'captured':
          if (e.owner === this.me) { this.toast(`${this.bldName(e.kind!, e.owner)} captured`); sfx('tower_captured'); }
          else if (e.prev === this.me) { this.toast(`Enemy captured your ${this.bldName(e.kind!, this.me)}`, 'alert'); sfx('under_attack'); hush(3); this.lastAlert = { x: e.x, y: e.y }; }
          else if (this.world.isAlly(this.me, e.owner) && e.kind === 'hq') this.toast(`${this.nameOf(e.owner)} captured an enemy Command base`);
          break;
        case 'breach': {
          const secs = Math.round(CAPTURE.hqWindow / TICK_HZ);
          if (e.prev === this.me) { this.toast(`Command base breached! Stop the next capture team (${secs}s)`, 'alert'); sfx('under_attack'); hush(3); this.lastAlert = { x: e.x, y: e.y }; }
          else if (this.world.isAlly(this.me, e.owner)) this.toast(`Breached! Get a second capture team in (${secs}s)`);
          break;
        }
        case 'breachEnd':
          if (e.prev === this.me) this.toast('Your Command base held');
          else if (this.world.isAlly(this.me, e.owner)) this.toast('Breach timed out');
          break;
        case 'power': {
          const d = powerOf(this.world.players[e.owner].side, e.kind as PowerKind), ear = this.earOf(e.x, e.y);
          if (e.owner !== this.me && ear > 0 && (d.hostile || this.seesPoint(e.x, e.y))) powerSfx(e.kind!, !!d.hostile, 0.6 * ear, this.panOf(e.x, e.y));
          if (e.owner === this.me) { powerSfx(e.kind!, !!d.hostile); } // you just aimed it: the sound and the ring on the ground say the rest
          else if (this.world.isAlly(this.me, e.owner)) { if (this.onScreen(e.x, e.y)) this.toast(`${this.nameOf(e.owner)}: ${d.name}`, 'note'); }
          else if (d.hostile) {
            // everyone sees the warning; shout if it is coming down on my stuff
            if (this.ownNear(e.x, e.y, (d.line ? d.line.len / 2 : d.r) + 40)) { this.toast(`Enemy ${d.name.toLowerCase()}! Move out`, 'alert'); sfx('under_attack'); hush(3); this.lastAlert = { x: e.x, y: e.y }; }
          }
          break;
        }
        case 'strike': { // something landed: a flash of its colour over the circle
          if (!e.kind || !this.onScreen(e.x, e.y) || !this.seesPoint(e.x, e.y)) break;
          const c = STRIKE_COL[e.kind]; if (c) this.fx.push({ t: 'ring', x: e.x, y: e.y, x2: e.x2 || 40, y2: 0, life: 22, max: 22, color: c });
          if (e.kind === 'emp' || e.kind === 'stasis') sfx('drift_jam', 0.7 * this.earOf(e.x, e.y)); else if (e.kind === 'quake') { sfx('boom', this.earOf(e.x, e.y), 0, 0.55); thump(1); }
          break;
        }
        case 'super': this.superEvent(e); break;
        case 'trap':
          if (e.kind === 'sprung') {
            if (e.owner === this.me) this.mark(e.x, e.y, 'Your trap went off', '#ffb46b');
            else if (this.world.isEnemy(this.me, e.owner) && this.ownNear(e.x, e.y, TRAP.r)) { this.toast('A trap! Scouts, turrets and Engineers find them', 'alert'); this.lastAlert = { x: e.x, y: e.y }; }
          } else if (e.kind === 'defused') { if (e.owner === this.me) this.mark(e.x, e.y, 'Trap cleared', '#9fffb0'); else if (e.prev === this.me) this.toast('They found one of your traps'); }
          else if (e.owner === this.me) {
            if (e.kind === 'close') { this.toast('Too close to another trap', 'note'); sfx('ui_error'); break; }
            this.fx.push({ t: 'text', x: e.x, y: e.y - 16, x2: 0, y2: 0, life: 34, max: 34, color: '#ffb46b', text: e.kind === 'mast' ? 'Mast trapped' : e.kind === 'crate' ? 'Crate rigged' : 'Trap set' });
            if (this.onScreen(e.x, e.y)) sfx('ui_command', 0.6);
          }
          break;
        case 'fuse': // a dead Hauler: everyone near it gets the warning, its own side too
          if (this.ownNear(e.x, e.y, e.x2)) { this.toast('Hauler about to blow! Get clear', 'alert'); sfx('under_attack'); hush(3); this.lastAlert = { x: e.x, y: e.y }; }
          break;
        case 'heal': this.fx.push({ t: 'ring', x: e.x, y: e.y, x2: 40, y2: 0, life: 14, max: 14, color: '#7dffb0' }); break;
        case 'shieldDown': case 'blink': case 'sweep': case 'jam': {
          const ear = this.earOf(e.x, e.y); if (ear > 0) sfx('drift_' + e.t.toLowerCase(), (e.t === 'shieldDown' && !UNITS[e.kind!]?.dome && !BLDS[e.kind!] ? 0.25 : 0.6) * ear, this.panOf(e.x, e.y));
          if (e.t === 'jam' && this.onScreen(e.x, e.y)) this.fx.push({ t: 'text', x: e.x, y: e.y - 18, x2: 0, y2: 0, life: 36, max: 36, color: '#5ff0dc', text: 'Jammed' });
          break;
        }
        case 'broken': case 'rebuilt': { const ear = this.earOf(e.x, e.y); if (ear > 0) sfx('android_' + e.t, 0.5 * ear, this.panOf(e.x, e.y)); break; }
        case 'override': {
          const ear = this.earOf(e.x, e.y); if (ear > 0 && e.kind !== 'back') sfx('android_override', 0.6 * ear, this.panOf(e.x, e.y));
          if (e.kind === 'back') { if (e.owner === this.me) this.toast('Your vehicle is back'); break; }
          const s = Math.round(ANDROID.overrideT / TICK_HZ), name = nameOfUnit(e.kind!);
          if (e.owner === this.me) this.toast(`Enemy ${name} is yours for ${s}s`);
          else if (e.prev === this.me) { this.toast(`Enemy took over your ${name} for ${s}s`, 'alert'); this.lastAlert = { x: e.x, y: e.y }; }
          break;
        }
        case 'ability': this.fx.push({ t: 'ring', x: e.x, y: e.y, x2: 30, y2: 0, life: 12, max: 12, color: '#ffffff' }); sfx('ability_' + e.kind); break;
        case 'tower':
          if (e.kind === 'derrick') { // derricks: switched on for a one-off cost
            if (e.prev === -2) { if (e.owner === this.me) this.toast(`Derrick needs ${DERRICK.cost} supply to switch on`); }
            else if (e.owner === this.me) { this.mark(e.x, e.y, 'Derrick on', '#9fffb0'); sfx('tower_captured'); }
            else if (e.prev === this.me) { this.toast('Derrick lost', 'alert'); sfx('tower_lost'); this.lastAlert = { x: e.x, y: e.y }; }
            break;
          }
          if (e.owner === this.me) { this.mark(e.x, e.y, 'Mast captured', '#9fffb0'); sfx('tower_captured'); }
          else if (e.prev === this.me) { this.toast('Signal mast lost', 'alert'); sfx('tower_lost'); this.lastAlert = { x: e.x, y: e.y }; } // (masts that change hands between other players: the minimap and the mast count show it)
          break;
        case 'attacked':
          if (e.owner === this.me) {
            combatPing();
            this.lastAlert = { x: e.x, y: e.y };
            if (this.world.tick - this.lastAttackToast > sec(12)) { this.lastAttackToast = this.world.tick; if (!this.onScreen(e.x, e.y)) this.toast('Base under attack', 'alert'); sfx('under_attack'); hush(3); }
          }
          break;
      }
    }
  }

  // is one of my units or buildings at this point? (music: is the fight near me)
  ownNear(x: number, y: number, r = 30) {
    for (const e of this.world.ents.values()) if (e.owner === this.me && (e.type === 'unit' || e.type === 'bld')) { const dx = e.x - x, dy = e.y - y; if (dx * dx + dy * dy < (e.radius + r) * (e.radius + r)) return true; }
    return false;
  }

  toast(text: string, kind: ToastKind = 'info') {
    const now = performance.now(), same = this.toasts.find(t => t.text === text && now - t.t < t.life);
    if (same) { same.t = now; if (kind !== 'note') same.n++; return; } // "Barracks ready x2", not two lines
    if (kind === 'note') this.toasts = this.toasts.filter(t => t.kind !== 'note');
    this.toasts.push({ text, kind, t: now, n: 1, life: Math.min(6500, (kind === 'alert' ? 3200 : kind === 'info' ? 2400 : 1700) + Math.max(0, text.length - 24) * 32) }); // long lines stay long enough to read
    while (this.toasts.length > TOASTS_MAX) { const i = this.toasts.findIndex(t => t.kind !== 'alert'); this.toasts.splice(i < 0 ? 0 : i, 1); }
  }
  // a short word on the map itself; when the place is off screen, a message instead
  mark(x: number, y: number, text: string, color: string) {
    if (this.onScreen(x, y)) this.fx.push({ t: 'text', x, y: y - 18, x2: 0, y2: 0, life: 44, max: 44, color, text }); else this.toast(text);
  }

  // ----- quick messages (online only) -----
  // the other people still in the match (AI seats don't read)
  sayPeople() { const s = this.session; return s.online ? s.online.humans.filter(p => p !== this.me && !s.dropAt.has(p)) : []; }
  canSay() { return !!this.sendSay && !this.netLost && this.sayPeople().length > 0; }
  // the wheel: with a teammate online it opens on the team lines, and one option leads on to the lines for everyone
  saysRadial(): Radial {
    const people = this.sayPeople(), mates = people.filter(p => this.world.isAlly(this.me, p));
    const at = { x: Math.max(0, Math.min(this.world.map.w, this.cam.x)), y: Math.max(0, Math.min(this.world.map.h, this.cam.y)) }; // the place marked: where I was looking when the wheel opened
    const wheel = (title: string, keys: SayKey[], all: boolean, parent: Radial | null): Radial => ({ title, wx: this.cam.x, wy: this.cam.y, hi: 0, parent, says: true,
      items: keys.map(k => ({ label: SAYS[k].label, sub: SAYS[k].place ? 'marks map' : '', info: SAYS[k].place ? 'also marks where you are looking' : all ? 'everyone sees it' : 'only your team sees it',
        enabled: () => true, run: () => { this.radial = null; this.say(k, all, at); } })) });
    const sides = new Set(this.world.players.filter(p => p.alive).map(p => this.world.teams[p.id])).size;
    const everyone = (parent: Radial | null) => { const r = wheel('To everyone', [...ALL_SAYS, ...(sides > 2 ? FFA_SAYS : DUEL_SAYS)], true, parent); r.items.push(this.muteItem(r)); return r; };
    if (!mates.length) return everyone(null);
    const r = wheel('To your team', TEAM_SAYS, false, null);
    r.items.push(mates.length === people.length ? this.muteItem(r) : { label: 'To everyone', sub: 'more', info: 'Messages the other side can read too', enabled: () => true, run: () => { this.radial = everyone(r); } });
    return r;
  }
  private muteItem(parent: Radial): RItem {
    return { label: 'Mute', sub: this.muted.size ? `${this.muted.size} muted` : 'a player', info: 'Stop seeing messages from a player, until this match ends', enabled: () => true, run: () => {
      const r: Radial = { title: 'Mute a player', wx: parent.wx, wy: parent.wy, hi: 0, parent, says: true, items: [] };
      for (const p of this.sayPeople()) {
        const it: RItem = { label: this.nameOf(p), info: 'Press to mute or hear this player. They are not told.', enabled: () => true,
          run: () => { if (this.muted.has(p)) this.muted.delete(p); else { this.muted.add(p); this.heard = this.heard.filter(h => h.pid !== p); } it.sub = this.muted.has(p) ? 'muted' : 'heard'; } };
        it.sub = this.muted.has(p) ? 'muted' : 'heard'; r.items.push(it);
      }
      r.items.push({ label: 'Back', enabled: () => true, run: () => { this.radial = parent; } });
      this.radial = r;
    } };
  }
  say(key: SayKey, all: boolean, at: { x: number; y: number }) {
    if (!this.canSay()) return;
    if (!this.sayLimit.take(performance.now())) { this.toast('Wait a moment before the next message', 'note'); sfx('ui_error'); return; }
    const m: SayMsg = { k: 'say', m: key, all };
    if (!all && SAYS[key].place) { m.x = Math.round(at.x); m.y = Math.round(at.y); }
    this.sendSay!(m); this.showSay(this.me, m);
  }
  hearSay(pid: number, d: unknown) {
    if (!validSay(d) || pid === this.me || this.muted.has(pid) || this.over) return;
    const place = !d.all && !!SAYS[d.m].place && d.x !== undefined && this.world.isAlly(this.me, pid);
    const m: SayMsg = { k: 'say', m: d.m, all: d.all };
    if (place) { m.x = Math.max(0, Math.min(this.world.map.w, d.x!)); m.y = Math.max(0, Math.min(this.world.map.h, d.y!)); this.lastAlert = { x: m.x, y: m.y }; } // the Alert button / D-pad down goes there
    this.showSay(pid, m); sfx(place ? 'ui_command' : 'ui_radial');
  }
  private showSay(pid: number, m: SayMsg) {
    this.heard.push({ pid, key: m.m, all: m.all, x: m.x, y: m.y, t: performance.now(), n: ++this.heardN });
    if (this.heard.length > 4) this.heard.shift();
    if (m.x !== undefined) this.fx.push({ t: 'ring', x: m.x, y: m.y!, x2: 70, y2: 0, life: 40, max: 40, color: PCOL[pid] });
  }
  // messages still on screen
  heardNow() { const now = performance.now(); this.heard = this.heard.filter(h => now - h.t < SAY_SHOW_MS); return this.heard; }

  // ----- camera helpers -----
  // high ground lifts what stands on it (iso view): w2s adds the lift, s2w finds the ground point that is on screen there
  hLift(x: number, y: number) { return VIEW.iso && this.world.grid.hgt ? this.world.grid.liftAt(x, y) * HL / 16 : 0; }
  w2s(x: number, y: number) { const p = proj(x - this.cam.x, y - this.cam.y); return { x: p.x * this.cam.zoom + this.view.w / 2, y: (p.y - this.hLift(x, y)) * this.cam.zoom + this.view.h / 2 }; }
  s2w(x: number, y: number) {
    const flat = (lift: number) => { const p = unproj((x - this.view.w / 2) / this.cam.zoom, (y - this.view.h / 2) / this.cam.zoom + lift); return { x: p.x + this.cam.x, y: p.y + this.cam.y }; };
    let w = flat(0);
    if (VIEW.iso && this.world.grid.hgt) for (let i = 0; i < 4; i++) w = flat(this.hLift(w.x, w.y)); // settle on the top that is drawn there
    return w;
  }
  panOf(x: number, y: number) { const s = this.w2s(x, y); return Math.max(-1, Math.min(1, (s.x / Math.max(1, this.view.w)) * 2 - 1)); }
  /** how loud something at (x, y) is: full on screen, fading out within about half a screen beyond the edge */
  earOf(x: number, y: number) {
    const s = this.w2s(x, y), W = this.view.w, H = this.view.h, m = Math.max(W, H) * 0.5;
    const ox = Math.max(0, -s.x, s.x - W), oy = Math.max(0, -s.y, s.y - H), d = Math.hypot(ox, oy);
    return d <= 0 ? 1 : Math.max(0, 1 - d / m) * 0.6;
  }
  onScreen(x: number, y: number) { const s = this.w2s(x, y); return s.x > -50 && s.y > -50 && s.x < this.view.w + 50 && s.y < this.view.h + 50; }
  // zoom-out stops at about half the map: this is a battlefield, not a strategy map (the minimap shows the rest)
  minZoom() { const m = this.world.map; const pw = VIEW.iso ? (m.w + m.h) * ISO_K : m.w, ph = VIEW.iso ? (m.w + m.h) * ISO_K * VIEW.tilt : m.h; return Math.max(this.view.w / (pw * 0.55), this.view.h / (ph * 0.7)); }
  clampCam() {
    // the camera centre may reach every point of the map, so a centre-screen cursor (controller) can touch everything
    const m = this.world.map; this.cam.zoom = Math.max(this.minZoom(), Math.min(2, this.cam.zoom));
    this.cam.x = Math.max(0, Math.min(m.w, this.cam.x));
    this.cam.y = Math.max(0, Math.min(m.h, this.cam.y));
  }
  lookAt(x: number, y: number) { this.cam.x = x; this.cam.y = y; this.clampCam(); }

  // entity under a world point; tolerance is in screen pixels so it stays finger-sized when zoomed out
  entityAt(x: number, y: number, tolPx = 22): Ent | null {
    const tol = tolPx / this.cam.zoom;
    let best: Ent | null = null, bs = 1e18;
    for (const e of this.world.ents.values()) {
      if ((e.type === 'unit' || e.type === 'crate') && !this.seesEnt(e)) continue; // in the dust
      if (e.type === 'unit' && e.gar) continue; // inside a bunker: you pick the bunker
      if (e.type === 'bld' && !this.seesEnt(e) && !this.world.exploredBy(this.me, e.x, e.y)) continue;
      const r = e.radius + tol;
      let d = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      // iso: a tall thing also covers the screen above its footprint (walls and roof), which unprojects to a
      // point further back on the ground. Test the whole segment from footprint to roof.
      const H = liftOf(e);
      if (H) {
        const o = unproj(0, -H); // the ground point that sits under the roof centre on screen (depends on camera turn)
        const t = Math.max(0, Math.min(1, ((x - e.x) * o.x + (y - e.y) * o.y) / (o.x * o.x + o.y * o.y))); // 0 = footprint, 1 = roof
        const rx = e.x + o.x * t, ry = e.y + o.y * t; d = (rx - x) * (rx - x) + (ry - y) * (ry - y);
      }
      if (d > r * r) continue;
      // own units win ties, then anything closer
      const score = d - (e.type === 'unit' ? 1e5 : 0);
      if (score < bs) { bs = score; best = e; }
    }
    return best;
  }
  emptySlotAt(x: number, y: number, tolPx = 22) {
    const tol = 24 + tolPx / this.cam.zoom;
    for (const b of this.world.ents.values()) {
      if (b.type !== 'bld' || b.owner !== this.me || !b.slots.length || !b.built) continue;
      for (let i = 0; i < b.slots.length; i++) {
        if (b.slots[i]) continue;
        const p = this.world.slotPos(b, i);
        if ((p.x - x) ** 2 + (p.y - y) ** 2 < tol * tol) return { base: b, slot: i };
      }
    }
    return null;
  }

  ownUnits() { return [...this.world.ents.values()].filter(e => e.type === 'unit' && e.owner === this.me && !e.gar && !e.broken); } // units in a bunker are run from the bunker
  setSel(ids: number[], add = false, speak = true) {
    if (!add) this.sel.clear();
    for (const i of ids) this.sel.add(i);
    this.selBld = 0; this.radial = null; this.cycleSet = []; this.cycleIdx = -1;
    if (ids.length) { sfx('ui_select'); if (speak) sayGroup(this.kindsOf(ids), 'select'); }
  }
  kindsOf(ids: Iterable<number>) { const out: string[] = []; for (const i of ids) { const u = this.world.get(i); if (u && u.type === 'unit') out.push(u.kind); } return out; }

  // ----- the action dispatcher -----
  act(ac: Action) {
    if (this.over && ac.a !== 'pause') return;
    if (ac.a !== 'pan' && ac.a !== 'zoom' && ac.a !== 'rotate' && ac.a !== 'north' && ac.a !== 'radialDir' && ac.a !== 'paint') this.deviceUse[this.mode]++;
    if (['pickType', 'box', 'selectScreen', 'selectAll', 'cycleType'].includes(ac.a)) this.selections++;
    if (this.targetMode && (ac.a === 'pick' || ac.a === 'command' || ac.a === 'tap')) {
      const tm = this.targetMode; this.targetMode = null; tm.run(ac.x, ac.y); this.onChange(); return;
    }
    if (this.aimTurns() && (ac.a === 'selectAll' || ac.a === 'selectScreen')) ac = { a: 'turnAim', d: ac.a === 'selectAll' ? -1 : 1 };
    switch (ac.a) {
      case 'turnAim': this.aimDir = (this.aimDir + ac.d + 8) % 8; break;
      case 'tap': {
        if (this.radial) { this.closeRadial(); return; }
        const e = this.entityAt(ac.x, ac.y, 26);
        if (e && this.apcTap(e)) break;
        if (e && ((e.owner === this.me && (e.type === 'unit' || e.type === 'bld' || e.type === 'tower')) || e.type === 'site')) { this.act({ a: 'pick', x: ac.x, y: ac.y }); return; }
        if (this.sel.size) { this.act({ a: 'command', x: ac.x, y: ac.y }); return; }
        if (this.emptySlotAt(ac.x, ac.y)) { this.act({ a: 'pick', x: ac.x, y: ac.y }); return; }
        this.selBld = 0;
        if (e) this.inspect(e);
        break;
      }
      case 'pick': {
        if (this.radial) this.closeRadial();
        const e = this.entityAt(ac.x, ac.y, this.mode === 'gamepad' ? 34 : 22);
        if (e && !ac.add && this.hasMenu(e) && this.sel.size === 1 && this.sel.has(e.id)) { this.openApcRadial(e); break; }
        if (e && e.type === 'unit' && e.owner === this.me) {
          this.selections++;
          if (ac.add && this.sel.has(e.id)) { this.sel.delete(e.id); } else this.setSel([e.id], ac.add, !clickedUnit(e.id, e.kind));
        } else if (e && e.type === 'bld' && e.owner === this.me) {
          this.selections++; this.sel.clear(); this.selBld = e.id; this.openRadialFor(e);
        } else if (e && (e.type === 'site' || (e.type === 'tower' && e.owner === this.me))) {
          this.sel.clear(); this.selBld = e.id; this.openRadialFor(e);
        } else {
          const slot = this.emptySlotAt(ac.x, ac.y);
          if (slot) { this.sel.clear(); this.selBld = slot.base.id; this.radial = this.buildRadial(slot.base, slot.slot, null); sfx('ui_radial'); }
          else if (ac.clearOnEmpty) { this.sel.clear(); this.selBld = 0; }
          else if (e) this.inspect(e);
        }
        break;
      }
      case 'pickType': {
        const e = this.entityAt(ac.x, ac.y);
        if (!e || e.type !== 'unit' || e.owner !== this.me) return;
        this.setSel(this.ownUnits().filter(u => u.kind === e.kind && this.onScreen(u.x, u.y)).map(u => u.id));
        break;
      }
      case 'box': {
        // the box was dragged on screen: test on screen, so it works the same in the top-down and iso views
        const a = this.w2s(ac.x0, ac.y0), b = this.w2s(ac.x1, ac.y1), z = this.cam.zoom;
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
        const ids = this.ownUnits().filter(u => { const p = this.w2s(u.x, u.y), r = u.radius * z, py = p.y - liftOf(u) * z; return p.x + r >= x0 && p.x - r <= x1 && py + r >= y0 && py - r <= y1; }).map(u => u.id);
        if (ids.length || !ac.add) this.setSel(ids, ac.add);
        break;
      }
      case 'paint': {
        const ids = this.ownUnits().filter(u => (u.x - ac.x) ** 2 + (u.y - ac.y) ** 2 < (ac.r + u.radius) ** 2 && !this.sel.has(u.id)).map(u => u.id);
        if (ids.length) { this.selections++; this.deviceUse[this.mode]++; for (const i of ids) this.sel.add(i); this.selBld = 0; this.radial = null; sfx('ui_select'); sayGroup(this.kindsOf(ids), 'select'); }
        break;
      }
      case 'command': {
        if (this.radial) { this.closeRadial(); return; }
        const ids = [...this.sel];
        const e = this.entityAt(ac.x, ac.y, this.mode === 'gamepad' ? 30 : 18);
        if (ids.length) {
          if (e && this.apcTap(e)) break;
          if (e && this.fooledBy(e)) { this.inspect(e); break; }
          if (e && (e.type === 'unit' || e.type === 'bld') && this.world.isEnemy(this.me, e.owner)) {
            this.issue({ t: 'attack', ids, target: e.id });
            sayGroup(this.kindsOf(ids), 'attack');
            this.fx.push({ t: 'ring', x: e.x, y: e.y, x2: e.radius + 14, y2: 0, life: 14, max: 14, color: '#ff5a4a' });
          } else {
            this.issue({ t: 'move', ids, x: ac.x, y: ac.y });
            sayGroup(this.kindsOf(ids), 'move');
            this.fx.push({ t: 'ring', x: ac.x, y: ac.y, x2: 22, y2: 0, life: 14, max: 14, color: '#9fffb0' });
          }
          sfx('ui_command');
        } else if (this.selBld) {
          const b = this.world.get(this.selBld);
          if (b && b.type === 'bld' && (b.kind === 'hq' || b.kind === 'outpost')) this.setRally(b, ac.x, ac.y);
        }
        break;
      }
      case 'selectScreen': {
        const us = this.ownUnits().filter(u => this.onScreen(u.x, u.y));
        this.setSel(us.map(u => u.id));
        if (!us.length) this.toast('No units on screen', 'note');
        break;
      }
      case 'selectAll': this.setSel(this.ownUnits().map(u => u.id)); break;
      case 'cycleType': {
        if (!this.cycleSet.length) this.cycleSet = [...this.sel];
        const units = this.cycleSet.map(i => this.world.get(i)).filter((e): e is Ent => !!e);
        const kinds = [...new Set(units.map(u => u.kind))];
        if (kinds.length < 2) return;
        this.cycleIdx = (this.cycleIdx + 1) % (kinds.length + 1);
        this.sel = new Set(this.cycleIdx === kinds.length ? units.map(u => u.id) : units.filter(u => u.kind === kinds[this.cycleIdx]).map(u => u.id));
        break;
      }
      case 'ability': {
        const ids = [...this.sel].filter(i => { const u = this.world.get(i); return u && u.abilCd <= 0; });
        if (ids.length) this.issue({ t: 'ability', ids }); else if (this.sel.size) { this.toast('Ability recharging', 'note'); sfx('ui_error'); }
        else { this.toast(this.mode === 'touch' ? 'Ability: select units first. Powers have their own ★ button' : this.mode === 'gamepad' ? 'Y is for the units you select. Powers are on LT' : 'F is for the units you select. Powers are on T', 'note'); sfx('ui_error'); }
        break;
      }
      case 'stop': if (this.sel.size) this.issue({ t: 'stop', ids: [...this.sel] }); break;
      case 'cancel':
        if (this.targetMode) { this.targetMode = null; break; }
        if (this.steering()) { this.windFree = true; this.toast('The wind keeps its course', 'note'); break; }
        if (this.radial) { this.radialBack(); break; }
        this.sel.clear(); this.selBld = 0; this.cycleSet = [];
        break;
      case 'home': {
        const hq = this.world.get(this.pl.hq);
        if (hq) { this.lookAt(hq.x, hq.y); this.sel.clear(); this.selBld = hq.id; this.radial = null; }
        break;
      }
      case 'alert': if (this.lastAlert) this.lookAt(this.lastAlert.x, this.lastAlert.y); else this.toast('No alerts yet', 'note'); break;
      case 'cycleBase': {
        const bases = [...this.world.ents.values()].filter(e => e.type === 'bld' && e.owner === this.me && (e.kind === 'hq' || e.kind === 'outpost'));
        if (!bases.length) return;
        const b = bases[this.baseCycle++ % bases.length];
        this.lookAt(b.x, b.y); this.sel.clear(); this.selBld = b.id; this.openRadialFor(b);
        break;
      }
      case 'cycleArmy': {
        // jump between clusters of your units (simple grid clustering)
        const us = this.sel.size ? [...this.sel].map(i => this.world.get(i)!).filter(Boolean) : this.ownUnits();
        if (!us.length) return;
        const cells = new Map<string, Ent[]>();
        for (const u of us) { const k = Math.floor(u.x / 500) + ',' + Math.floor(u.y / 500); (cells.get(k) || cells.set(k, []).get(k)!).push(u); }
        const groups = [...cells.values()].sort((a, b) => b.length - a.length);
        const g = groups[this.armyCycle++ % groups.length];
        this.lookAt(g.reduce((s, u) => s + u.x, 0) / g.length, g.reduce((s, u) => s + u.y, 0) / g.length);
        break;
      }
      case 'radialPick': if (this.radial && this.radial.items[ac.index]) { this.radial.hi = ac.index; this.radialConfirm(); } break;
      case 'radialDir': {
        if (!this.radial) return;
        const n = this.radial.items.length;
        if (Math.hypot(ac.dx, ac.dy) < 0.5) return;
        let ang = Math.atan2(ac.dx, -ac.dy); if (ang < 0) ang += Math.PI * 2; // 0 = up, clockwise
        // the chosen option holds on a little (up to 5 degrees) past its edge, so a stick resting between two of them does not flicker
        const at = ang / (Math.PI * 2 / n), off = Math.abs(((at - this.radial.hi + n * 1.5) % n) - n / 2);
        if (off > 0.5 + Math.min(0.12, 5 * n / 360)) this.radial.hi = Math.round(at) % n;
        break;
      }
      case 'radialStep': if (this.radial) { const n = this.radial.items.length; this.radial.hi = (this.radial.hi + ac.d + n) % n; } break;
      case 'radialConfirm': this.radialConfirm(); break;
      case 'radialBack': this.radialBack(); break;
      case 'sell': this.sellSelected(); break;
      case 'pan': { const d = unproj(ac.dx, ac.dy); this.cam.x += d.x; this.cam.y += d.y; this.clampCam(); break; }
      case 'zoom': {
        const before = ac.sx !== undefined ? this.s2w(ac.sx, ac.sy!) : null;
        this.cam.zoom *= ac.f; this.clampCam();
        if (before) { const after = this.s2w(ac.sx!, ac.sy!); this.cam.x += before.x - after.x; this.cam.y += before.y - after.y; this.clampCam(); }
        break;
      }
      case 'zoomReset': this.cam.zoom = this.defaultZoom(); this.clampCam(); break;
      case 'rotate': turnView(ac.d); break; // turns round the screen centre (the controller cursor)
      case 'north': if (VIEW.rotOn) VIEW.goNorth = true; break;
      case 'overview':
        if (this.overviewPrev) { Object.assign(this.cam, this.overviewPrev); this.overviewPrev = null; }
        else { this.overviewPrev = { ...this.cam }; this.cam.zoom = this.minZoom(); this.cam.x = this.world.map.w / 2; this.cam.y = this.world.map.h / 2; }
        this.clampCam();
        break;
      case 'powers':
        if (this.targetMode) this.targetMode = null;
        if (this.radial && this.radial.title === POWERS_TITLE) { this.closeRadial(); break; }
        if (!this.pl.alive) break;
        this.sel.clear(); this.selBld = 0; this.radial = this.powersRadial(); sfx('ui_radial');
        break;
      case 'messages':
        if (this.targetMode) this.targetMode = null;
        if (this.radial?.says) { this.closeRadial(); break; }
        if (!this.canSay()) { this.toast('Quick messages are for online matches', 'note'); break; }
        this.selBld = 0; this.radial = this.saysRadial(); sfx('ui_radial');
        break;
      case 'pause': this.paused = !this.paused; break;
    }
    this.onChange();
  }

  surrender() { this.issue({ t: 'surrender' }); this.paused = false; }

  // ----- transports (APC, Ox, Tortoise): order infantry onto one, click it again to let them out -----
  isMyApc(e: Ent) { return e.type === 'unit' && !!UNITS[e.kind].seats && e.owner === this.me; }
  // units with a menu of their own when tapped again: transports, and whoever builds bunkers or trenches
  hasMenu(e: Ent) { return e.type === 'unit' && e.owner === this.me && !!(UNITS[e.kind].seats || UNITS[e.kind].field); }
  emptyWhy(kind: string) { const n = nameOfUnit(kind); return `${n} is empty: select infantry, then tap or right-click the ${n} to load`; }
  // a tap / right-click / X on one of my transports: load the selected infantry, or open its menu if it is the one selected.
  // Returns false when it is not a transport thing (the caller does its usual pick or command).
  apcTap(e: Ent): boolean {
    if (this.isMyBunker(e) && this.sel.size) return this.bunkerTap(e);
    if (this.hasMenu(e) && this.sel.has(e.id) && (this.isMyApc(e) || this.sel.size === 1)) { this.openApcRadial(e); return true; }
    if (!this.isMyApc(e) || !this.sel.size) return false;
    const sel = [...this.sel].map(i => this.world.get(i)).filter((u): u is Ent => !!u);
    const inf = sel.filter(u => UNITS[u.kind].cls === 'inf');
    if (!inf.length) return false;
    const name = nameOfUnit(e.kind), seats = UNITS[e.kind].seats!, free = seats - e.cargo.length;
    if (free <= 0) { this.toast(`${name} full`, 'note'); sfx('ui_error'); return true; }
    const go = inf.sort((a, b) => ((a.x - e.x) ** 2 + (a.y - e.y) ** 2) - ((b.x - e.x) ** 2 + (b.y - e.y) ** 2)).slice(0, free);
    this.issue({ t: 'load', ids: go.map(u => u.id), apc: e.id });
    const rest = sel.filter(u => !go.includes(u));
    if (rest.length) this.issue({ t: 'move', ids: rest.map(u => u.id), x: e.x, y: e.y });
    this.fx.push({ t: 'ring', x: e.x, y: e.y, x2: e.radius + 14, y2: 0, life: 14, max: 14, color: '#9fffb0' });
    if (inf.length > free) this.toast(`Room for ${free} only`, 'note');
    sfx('ui_command'); say(e.kind, 'load');
    return true;
  }
  unloadApc(e: Ent) {
    if (!e.cargo.length) { this.toast(this.emptyWhy(e.kind), 'note'); sfx('ui_error'); return; }
    this.issue({ t: 'unload', ids: [e.id] }); sfx('ui_command'); say(e.kind, 'unload');
  }

  // ----- field buildings: an APC builds wooden bunkers, Sappers dig trenches, infantry go in -----
  isMyBunker(e: Ent) { return e.type === 'bld' && !!FIELD[e.kind] && e.owner === this.me; }
  // a tap / right-click / X on my bunker with infantry selected: they go in (as many as there are free slots)
  bunkerTap(b: Ent): boolean {
    const sel = [...this.sel].map(i => this.world.get(i)).filter((u): u is Ent => !!u);
    const inf = sel.filter(u => UNITS[u.kind].cls === 'inf');
    if (!inf.length) return false;
    const word = FIELD_WORD[b.kind], seats = FIELD[b.kind].seats;
    if (!b.built) { this.toast(`The ${word} is still being built`, 'note'); sfx('ui_error'); return true; }
    const free = seats - this.world.occupants(b).length;
    if (free <= 0) { this.toast(`${cap(word)} full`, 'note'); sfx('ui_error'); return true; }
    const go = inf.sort((a, c) => ((a.x - b.x) ** 2 + (a.y - b.y) ** 2) - ((c.x - b.x) ** 2 + (c.y - b.y) ** 2)).slice(0, free);
    this.issue({ t: 'load', ids: go.map(u => u.id), apc: b.id });
    const rest = sel.filter(u => !go.includes(u));
    if (rest.length) this.issue({ t: 'move', ids: rest.map(u => u.id), x: b.x, y: b.y });
    for (const u of go) this.sel.delete(u.id); // once inside they are run from the bunker
    this.fx.push({ t: 'ring', x: b.x, y: b.y, x2: b.radius + 14, y2: 0, life: 14, max: 14, color: '#9fffb0' });
    if (inf.length > free) this.toast(`Room for ${free} only`, 'note');
    sfx('ui_command'); sayGroup(go.map(u => u.kind), 'move');
    return true;
  }
  // bunkers (or trenches) my units are on their way to build, counted toward the limit
  bunkersPending(kind = 'bunker') { let n = 0; for (const e of this.world.ents.values()) if (e.type === 'unit' && e.owner === this.me && UNITS[e.kind].field === kind && e.order.t === 'build') n++; return n; }
  bunkerWhy(code: string, kind = 'bunker') {
    const F = FIELD[kind], w = FIELD_WORD[kind];
    return code === 'limit' ? (F.perPlayer ? `You can have ${F.max} ${w}${w.endsWith('h') ? 'es' : 's'} at once` : `Only ${F.max} ${w}${w.endsWith('h') ? 'es' : 's'} can stand on the map at once`)
      : code === 'money' ? `Need ${BLDS[kind].s} supply` : code === 'ground' ? `A ${w} needs open, flat ground`
      : code === 'crowded' ? 'Too close to a building, mast or base slot' : code === 'edge' ? 'Too close to the map edge' : `Cannot build a ${w} there`;
  }
  bunkerBlockNow(kind = 'bunker') {
    const n = this.world.bunkerCount(this.me, kind) + this.bunkersPending(kind);
    if (n >= FIELD[kind].max) return this.bunkerWhy('limit', kind);
    if (this.pl.supply < BLDS[kind].s) return this.bunkerWhy('money', kind);
    return '';
  }
  openApcRadial(apc: Ent) {
    sfx('ui_radial');
    const d = UNITS[apc.kind], name = nameOfUnit(apc.kind), kind = d.field, items: RItem[] = [];
    if (d.seats) {
      const it: RItem = { label: 'Unload', info: `Lets the infantry aboard out behind it${d.ability.kind === 'unload' ? ' (Y does this too)' : ''}. ${apc.cargo.length}/${d.seats} aboard.`,
        enabled: () => !!this.world.get(apc.id) && apc.cargo.length > 0, reason: () => this.emptyWhy(apc.kind),
        run: () => { this.radial = null; this.unloadApc(apc); } };
      liveSub(it, () => `${apc.cargo.length}/${d.seats} aboard`); items.push(it);
    }
    if (kind) {
      const F = FIELD[kind], it: RItem = { label: kind === 'trench' ? 'Dig trench' : 'Build bunker', info: `${kind === 'trench' ? 'They walk there and dig a trench' : 'Drives there and builds a wooden bunker'} (${BLDS[kind].time}s) anywhere on open ground. ${fieldPerks(kind)}.`,
        enabled: () => !!this.world.get(apc.id) && !this.bunkerBlockNow(kind), reason: () => this.bunkerBlockNow(kind),
        badge: () => `${this.world.bunkerCount(this.me, kind) + this.bunkersPending(kind)}/${F.max}`,
        run: () => { this.radial = null; this.targetMode = { label: `Place ${FIELD_WORD[kind]}`, bunker: apc.id, run: (x, y) => this.placeBunker(apc, x, y) }; } };
      liveSub(it, () => this.costText(BLDS[kind].s, BLDS[kind].p)); items.push(it);
    }
    this.radial = { title: name, wx: apc.x, wy: apc.y, hi: 0, parent: null, items };
  }
  placeBunker(apc: Ent, x: number, y: number) {
    const name = nameOfUnit(apc.kind), kind = UNITS[apc.kind].field!, word = FIELD_WORD[kind];
    if (!this.world.get(apc.id)) { this.toast(`${name}: gone`, 'note'); sfx('ui_error'); return; }
    const why = this.world.bunkerBlock(this.me, x, y, this.bunkersPending(kind) - (apc.order.t === 'build' ? 1 : 0), kind);
    if (why) { // say why and keep aiming
      this.toast(this.bunkerWhy(why, kind), 'note'); sfx('ui_error');
      if (why !== 'limit' && why !== 'money') this.targetMode = { label: `Place ${word}`, bunker: apc.id, run: (a, b) => this.placeBunker(apc, a, b) };
      return;
    }
    this.issue({ t: 'bunker', apc: apc.id, x, y });
    this.fx.push({ t: 'ring', x, y, x2: BLDS[kind].radius + 8, y2: 0, life: 18, max: 18, color: '#ffe066' });
    sfx('ui_command'); say(apc.kind, 'move');
  }
  bunkerRadial(b: Ent): Radial {
    const word = FIELD_WORD[b.kind], name = BLDS[b.kind].name;
    const r: Radial = { title: name, wx: b.x, wy: b.y, hi: 0, parent: null, items: [] };
    const empty: RItem = { label: `Empty ${word}`, info: 'Everyone inside climbs out. Ordering them anywhere does it too.',
      enabled: () => !!this.world.get(b.id) && this.world.occupants(b).length > 0, reason: () => `Nobody inside: select infantry, then tap or right-click the ${word} (X on a controller)`,
      run: () => { this.issue({ t: 'unload', ids: [b.id] }); this.radial = null; this.selBld = 0; sfx('ui_command'); } };
    liveSub(empty, () => `${this.world.occupants(b).length}/${FIELD[b.kind].seats} inside`);
    const pick: RItem = { label: 'Select inside', info: 'Selects the infantry inside, to send them somewhere (they climb out) or use their ability.',
      enabled: () => !!this.world.get(b.id) && this.world.occupants(b).length > 0, reason: () => 'Nobody inside',
      run: () => { const ids = this.world.occupants(b).map(u => u.id); this.setSel(ids); } };
    r.items.push(empty, pick, { label: 'Info', sub: 'garrison', info: bldInfo(b.kind), enabled: () => true, run: () => { this.toast(`${name}: ${bldInfo(b.kind)}`); } });
    return r; // no Sell: a bunker stays until it is destroyed
  }

  defaultZoom() { return Math.max(this.minZoom(), Math.min(1.5, Math.min(this.view.w, this.view.h * 1.6) / (phoneScreen() ? 560 : 690))); } // ~15% closer than before (playtest: units too small); phones ~23% closer again (MC, 24 Dec)

  // enemy Saboteurs that look like one of my own squads from here
  fooledBy(e: Ent) { return this.pl.alive && this.world.winner < 0 && this.world.disguisedTo(e, this.me); }

  inspect(e: Ent) {
    const tell = (t: string) => this.toast(t, 'note');
    if (this.fooledBy(e)) { tell(`${UNITS[startInf(this.pl.side)].name}: not answering orders`); return; }
    if (e.type === 'derrick') tell(e.owner === this.me ? `Your derrick: +${+(DERRICK.income * RULES.supplyMul).toFixed(2)} supply/s, units train ${Math.round(DERRICK.build * 100)}% faster (up to ${DERRICK.buildMax})` : `Derrick: stand a unit next to it, then pay ${DERRICK.cost} supply to switch it on. Pays +${+(DERRICK.income * RULES.supplyMul).toFixed(2)} supply per second and trains your units ${Math.round(DERRICK.build * 100)}% faster`);
    else if (e.type === 'tower') tell(`Signal mast: +${+(RULES.towerPower * e.value).toFixed(2)} power, +${+(RULES.towerSupply * e.value * RULES.supplyMul).toFixed(2)} supply/s. Stand a unit next to it to capture.`);
    else if (e.type === 'crate' && e.rig >= 0 && (this.world.isAlly(e.rig, this.me) || this.world.foundBy(e, this.me))) tell(this.world.isAlly(e.rig, this.me) ? 'Rigged crate: it blows up under the enemy who takes it' : 'Rigged crate! Send Engineers to defuse it, or keep away');
    else if (e.type === 'crate') tell(e.kind === 'power' ? 'Power crate: drive a unit over it for 25, 50 or 75 power'
      : e.kind === 'vehicle' ? 'Vehicle crate: drive a unit over it for a free random vehicle'
      : `Supply crate: drive a unit over it for +${e.value || RULES.crateValue}`);
    else if (e.type === 'unit') { const d = UNITS[e.kind]; tell(`${this.whose(e.owner)} ${d.name}: strong vs ${clsNames(d.strong)}, weak vs ${clsNames(d.weak)}`); }
    else if (e.type === 'bld') tell(`${this.whose(e.owner)} ${this.bldName(e.kind, e.owner)}`);
  }

  whose(o: number) { return this.world.isAlly(this.me, o) ? `${this.nameOf(o)}'s` : this.world.players.length > 2 ? `${this.nameOf(o)}'s` : 'Enemy'; }

  // ----- commander powers -----
  power(k: PowerKind) { return powerOf(this.pl.side, k); } // my side's version of it
  aimTurns() { if (this.targetMode?.super) return SUPERS[this.pl.side].aim === 'lane'; const k = this.targetMode?.power; return !!k && !!(this.power(k).line || this.power(k).turns); }
  powerReady(k: PowerKind) { const d = this.power(k), pl = this.pl; return pl.alive && (pl.tier >= d.tier || !!this.missionPowers) && pl.cp >= d.cost && (pl.pready[k] || 0) <= this.world.tick; }
  powerReason(k: PowerKind) {
    const d = this.power(k), pl = this.pl;
    if (pl.tier < d.tier && !this.missionPowers) return `Needs Tier ${d.tier}: tech up at your Command base`;
    const wait = (pl.pready[k] || 0) - this.world.tick;
    if (wait > 0) return `Cooling down: ${Math.ceil(wait / TICK_HZ)}s`;
    if (pl.cp < d.cost) return `Need ${Math.ceil(d.cost - pl.cp)} more ★ (destroy enemies, take masts)`;
    return '';
  }
  // the same in a few words, on the wheel: its price when it can be used
  powerState(k: PowerKind) {
    const d = this.power(k), pl = this.pl, wait = (pl.pready[k] || 0) - this.world.tick;
    if (pl.tier < d.tier && !this.missionPowers) return `Needs Tier ${d.tier}`;
    return wait > 0 ? `Ready in ${Math.ceil(wait / TICK_HZ)}s` : pl.cp < d.cost ? `Need ${Math.ceil(d.cost - pl.cp)} more ★` : `${d.cost}★`;
  }
  // ----- the superweapon -----
  mySuper() { return this.world.superOf(this.me); }
  superBlock(): string {
    const b = this.mySuper(), t = (n: number) => { const s = Math.ceil(n / this.hz); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    if (!b) return `Build your ${SUPERS[this.pl.side].bld} first (Tier 3)`;
    if (!b.built) return `${SUPERS[this.pl.side].bld} still being built`;
    if (b.sellT > 0) return 'Being sold';
    if (this.world.starved(b)) return `No power: the countdown stands still at ${t(b.chg)}. Take a mast`;
    return b.chg > 0 ? `Charging: ${t(b.chg)}` : '';
  }
  superItem(): RItem {
    const d = SUPERS[this.pl.side];
    const it: RItem = { label: d.name, info: `${d.info}. Everybody sees the target ${SUPER.delay / TICK_HZ} seconds before it lands`, enabled: () => !this.superBlock(), reason: () => this.superBlock(),
      progress: () => { const b = this.mySuper(); return b && b.built && b.chg > 0 ? 1 - b.chg / (b.taken ? SUPER.again : SUPER.first) : 0; },
      run: () => { this.radial = null; this.selBld = 0; this.aimDir = this.screenRightDir(); this.aimSuper([]); } };
    liveSub(it, () => { const b = this.mySuper(); return !b ? 'not built' : !b.built ? 'building' : this.world.starved(b) ? 'no power' : b.chg > 0 ? this.superBlock().replace('Charging: ', '') : 'fire'; });
    return it;
  }
  // on the powers wheel it is there from the start, and says what is missing
  superPower(): RItem {
    const it = this.superItem(); it.does = 'Superweapon'; it.red = true;
    liveSub(it, () => { const b = this.mySuper(); return !b ? `Build ${SUPERS[this.pl.side].bld}` : !b.built ? 'Being built' : b.sellT > 0 ? 'Being sold' : this.world.starved(b) ? 'No power' : b.chg > 0 ? this.superBlock().replace('Charging:', 'Ready in') : 'Ready to fire'; });
    return it;
  }
  aimSuper(pts: { x: number; y: number }[]) {
    const d = SUPERS[this.pl.side], n = d.aim === 'rods' ? SUPER_FX.rods : 1;
    this.targetMode = { label: n > 1 ? `${d.name}, rod ${pts.length + 1} of ${n}` : d.name, super: pts, run: (x, y) => {
      const why = this.superBlock(); if (why) { this.toast(why, 'note'); sfx('ui_error'); return; }
      if (!this.world.canStrike(this.me, x, y)) { this.toast('You can only aim where your side has seen', 'note'); sfx('ui_error'); this.aimSuper(pts); return; }
      const all = [...pts, { x, y }];
      this.fx.push({ t: 'ring', x, y, x2: 60, y2: 0, life: 18, max: 18, color: '#ffe066' }); sfx('ui_command', 0.8);
      if (all.length < n) this.aimSuper(all); else this.issue({ t: 'super', pts: all, dir: this.aimDir });
    } };
  }
  // the strip under the top bar: my own one that is ready fires, everything else is looked at
  superChip(id: string) {
    const n = +id.slice(1), b = id[0] === 'b' ? this.world.get(n) : undefined, s = id[0] === 's' ? this.world.shots.find(q => q.id === n) : undefined;
    if (b && b.owner === this.me && !this.superBlock()) { this.radial = null; this.selBld = 0; this.aimDir = this.screenRightDir(); this.aimSuper([]); return; }
    const at = b || s; if (!at) return;
    this.lookAt(at.x, at.y); if (b) this.toast(b.owner === this.me ? this.superBlock() : `${this.whose(b.owner)} ${bldName('super', this.world.players[b.owner].side)}. Destroy it, capture it, or take their masts so it runs out of power`);
  }
  // the Hunting Wind while it listens to me (Cancel lets go of it)
  windFree = false; steerAt = 0; steerTo = { x: -1, y: -1 };
  steering() {
    const t = this.world.tick, s = this.world.shots.find(q => q.side === 'veil' && q.owner === this.me && t >= q.start && t < q.end);
    if (!s) { this.windFree = false; return null; }
    return this.windFree || !this.pl.alive || this.over ? null : s;
  }
  steer(p: { x: number; y: number }) { // four orders a second at most: the wind turns slower than that
    const t = this.world.tick; if (t < this.steerAt + 5 && t >= this.steerAt || Math.hypot(p.x - this.steerTo.x, p.y - this.steerTo.y) < 12) return;
    this.steerAt = t; this.steerTo = p; this.issue({ t: 'steer', x: Math.round(p.x), y: Math.round(p.y) });
  }
  bldName(kind: string, owner: number) { return bldName(kind, this.world.players[owner]?.side || 'us'); }
  superEvent(e: SimEvent) {
    const side = e.kind as Side, d = SUPERS[side], mine = e.owner === this.me, ally = !mine && this.world.isAlly(this.me, e.owner), ear = this.earOf(e.x, e.y), pan = this.panOf(e.x, e.y);
    const who = mine ? 'Your' : ally ? `${this.nameOf(e.owner)}'s` : this.world.players.length > 2 ? `${this.nameOf(e.owner)}'s` : 'The enemy';
    const near = () => this.ownNear(e.x, e.y, d.aim === 'lane' ? SUPER_FX.lane.len / 2 : (e.x2 || 0) + 60) || this.world.shots.some(s => s.owner === e.owner && s.pts.some(p => this.ownNear(p.x, p.y, d.r + 40)));
    const bare = d.name.replace(/^The /, ''); // after "Your" or "Enemy"
    switch (e.cls) {
      case 'start': if (!mine) { this.toast(`${who} ${d.bld} is going up`, ally ? 'info' : 'alert'); if (!ally) { sfx('under_attack', 0.7); this.lastAlert = { x: e.x, y: e.y }; } } break;
      case 'ready': if (!ally) this.toast(mine ? `${d.name} is ready to fire` : `${who} ${bare} is ready`, mine ? 'info' : 'alert'); superSfx('ready', side, mine || ally ? 0.8 : 1); if (!mine && !ally) this.lastAlert = { x: e.x, y: e.y }; break;
      case 'aim':
        superSfx('aim', side); hush(3);
        if (!mine && !ally) { this.toast(near() ? `${d.name} is coming down on you! ${d.tip}` : `Enemy ${bare} incoming`, 'alert'); this.lastAlert = { x: e.x, y: e.y }; }
        break;
      case 'hit': case 'rod':
        if (ear > 0) superSfx(e.cls, side, ear, pan);
        if (mine && side === 'veil') { this.steerTo = { x: -1, y: -1 }; this.steerAt = 0; if (this.mode === 'gamepad') this.lookAt(e.x, e.y); } // the middle of the screen steers it: start there
        if (near()) combatPing();
        break;
      case 'built': if (ear > 0) sfx('android_rebuilt', 0.6 * ear, pan); if (mine && this.onScreen(e.x, e.y)) this.fx.push({ t: 'text', x: e.x, y: e.y - 18, x2: 0, y2: 0, life: 40, max: 40, color: '#ff8a7a', text: '+1 Picket' }); break;
    }
  }
  powersRadial(): Radial {
    const r: Radial = { title: POWERS_TITLE, wx: this.cam.x, wy: this.cam.y, hi: 0, parent: null, items: [], wide: true };
    for (const k of this.pl.loadout) {
      const d = this.power(k);
      const it: RItem = { label: d.name, does: d.does, info: d.info, enabled: () => this.powerReady(k), reason: () => this.powerReason(k),
        progress: () => { const w = (this.pl.pready[k] || 0) - this.world.tick; return w > 0 ? 1 - w / (d.cd * TICK_HZ) : -1; },
        run: () => {
          this.radial = null;
          if (!d.r) { this.castPower(k, Math.max(0, Math.min(this.world.map.w, this.cam.x)), Math.max(0, Math.min(this.world.map.h, this.cam.y))); return; } // nothing to aim
          this.aimDir = this.screenRightDir();
          this.targetMode = { label: d.name, power: k, run: (x, y) => this.castPower(k, x, y) };
        } };
      liveSub(it, () => this.powerState(k)); r.items.push(it);
    }
    if (this.world.supers || this.mySuper()) r.items.push(this.superPower());
    return r;
  }
  // the DIR8 direction closest to "left to right on screen", so the airstrike line starts level with the camera
  screenRightDir() { const a = this.s2w(0, 0), b = this.s2w(100, 0); const ang = Math.atan2(b.y - a.y, b.x - a.x); return ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8; }
  castPower(k: PowerKind, x: number, y: number) {
    if (!this.powerReady(k)) { this.toast(this.powerReason(k) || 'Not ready', 'note'); sfx('ui_error'); return; }
    if (!this.world.canAim(this.me, k, x, y)) { this.toast('You can only aim where your side has seen', 'note'); sfx('ui_error'); this.targetMode = { label: this.power(k).name, power: k, run: (a, b) => this.castPower(k, a, b) }; return; }
    this.issue({ t: 'power', kind: k, x, y, dir: this.aimDir });
    this.fx.push({ t: 'ring', x, y, x2: Math.min(80, this.power(k).r), y2: 0, life: 18, max: 18, color: '#ffe066' });
  }
  // can I see this point right now? (knocked out or match over: everything)
  seesPoint(x: number, y: number) { return this.seesAll() || !this.pl.alive || this.world.winner >= 0 || this.world.visibleTo(this.me, x, y); }
  seesAll() { return this.replay && !this.seeAs; }
  seesEnt(e: Ent) { return this.seesAll() || !this.pl.alive || this.world.winner >= 0 || this.world.canSee(this.me, e); }

  setRally(b: Ent, x: number, y: number) {
    this.issue({ t: 'rally', base: b.id, x, y });
    this.fx.push({ t: 'ring', x, y, x2: 26, y2: 0, life: 18, max: 18, color: '#ffe066' });
  }

  // ----- radial menus -----
  closeRadial() { this.radial = null; this.onChange(); }
  radialBack() { this.radial = this.radial?.parent || null; if (!this.radial) this.selBld = 0; }
  radialConfirm() {
    const r = this.radial; if (!r) return;
    const it = r.items[r.hi]; if (!it) return;
    if (!it.enabled()) { this.toast(it.reason ? it.reason() : 'Not available', 'note'); sfx('ui_error'); return; }
    sfx('ui_radial');
    it.run();
    this.onChange();
  }

  openRadialFor(e: Ent) {
    sfx('ui_radial');
    if (e.type === 'site') { this.radial = this.siteRadial(e); return; }
    if (e.type === 'tower') { this.radial = this.towerRadial(e); return; }
    if (e.kind === 'hq' || e.kind === 'outpost') { this.radial = this.baseRadial(e); return; }
    if (this.isMyBunker(e) && e.built) { this.radial = this.bunkerRadial(e); return; }
    if (!e.built && FIELD[e.kind]) { this.radial = { title: BLDS[e.kind].name + ' (building)', wx: e.x, wy: e.y, hi: 0, parent: null, items: [{ label: 'Info', sub: 'garrison', info: bldInfo(e.kind), enabled: () => true, run: () => { this.toast(`${BLDS[e.kind].name}: ${bldInfo(e.kind)}`); } }] }; return; }
    if (!e.built) { this.radial = { title: this.bldName(e.kind, e.owner) + ' (building)', wx: e.x, wy: e.y, hi: 0, parent: null, items: [this.cancelItem(e, 'Cancel build', '100% back')] }; return; }
    if (e.owner !== this.me) { this.radial = null; return; }
    if (BLDS[e.kind].trains) { this.radial = this.trainRadial(e.kind, e, null, e.x, e.y); this.radial.items.push(this.upgradeItem(e), this.sellItem(e, this.radial)); return; }
    const r: Radial = { title: this.bldName(e.kind, e.owner), wx: e.x, wy: e.y, hi: 0, parent: null, items: [] };
    if (e.kind === 'super') r.items.push(this.superItem());
    else r.items.push({ label: 'Info', sub: BLDS[e.kind].income ? `+${+((BLDS[e.kind].income || 0) * (e.lvl >= 2 ? BLD_UP.padIncome : 1) * RULES.supplyMul).toFixed(2)} supply/s` : 'defence', info: bldInfo(e.kind), enabled: () => true, run: () => { this.toast(`${BLDS[e.kind].name}: ${bldInfo(e.kind)}`); } });
    if (BLD_LEVELS[e.kind]) r.items.push(this.upgradeItem(e));
    r.items.push(this.sellItem(e, r));
    this.radial = r;
  }

  // ----- factory levels -----
  upgradeBlock(b: Ent): string {
    if (!this.world.get(b.id)) return 'Gone';
    if (b.upProg > 0) return 'Already upgrading';
    if (b.sellT > 0) return 'Being sold';
    const nx = this.world.nextLevel(b);
    if (!nx) return b.type === 'tower' ? `Laser at Level ${LASER.levels.length} (max)` : BLDS[b.kind].trains ? 'Top level reached: this factory trains Sergeants' : 'Level 2 (max) reached';
    if (!this.afford(nx.s, nx.p) || this.pl.tier < nx.tier) return this.shortReason(nx.s, nx.p, nx.tier);
    return '';
  }
  upgradeItem(b: Ent): RItem {
    const it: RItem = {
      label: 'Upgrade', info: '',
      enabled: () => !this.upgradeBlock(b), reason: () => this.upgradeBlock(b),
      badge: () => { const nx = this.world.nextLevel(b), lv = b.type === 'tower' ? b.laser : b.lvl; return b.upProg > 0 && nx && !b.upGen ? `${Math.floor(100 * b.upProg / sec(nx.time))}%` : !nx ? 'L' + lv : this.pl.tier < nx.tier ? '🔒' : `L${lv + 1}`; },
      progress: () => { const nx = this.world.nextLevel(b); return b.upProg > 0 && nx && !b.upGen ? b.upProg / sec(nx.time) : 0; },
      run: () => { this.issue({ t: 'upgrade', bld: b.id }); },
    };
    if (b.type === 'tower' || !BLDS[b.kind].trains) {
      liveSub(it, () => { const nx = this.world.nextLevel(b); return !nx ? 'max' : this.pl.tier < nx.tier ? `🔒 T${nx.tier}` : this.costText(nx.s, nx.p); });
      Object.defineProperty(it, 'info', { get: () => b.type === 'tower' ? laserInfo(b.laser) : b.lvl >= 2 ? `Level 2 (max): ${upInfo(b.kind)}` : `Level 2: ${upInfo(b.kind)}` });
      if (b.type === 'tower') it.label = b.laser ? 'Laser' : 'Add laser';
      return it;
    }
    liveSub(it, () => { const nx = this.world.nextLevel(b); return !nx ? 'max' : this.pl.tier < nx.tier ? `🔒 T${nx.tier}` : this.costText(nx.s, nx.p); });
    Object.defineProperty(it, 'info', { get: () => b.lvl >= 3 ? `Level 3: units leave as ${RANKS.names[1]}s` : b.lvl === 2
      ? `Level 3: every unit trained here leaves as a ${RANKS.names[1]} (one chevron)` : 'Level 2: trains 25% faster and the building is tougher. Level 3 trains Sergeants.' });
    return it;
  }

  // ----- selling -----
  sellRate() { return this.pl.salvage ? 1 : RULES.sellRefund; }
  sellValue(b: Ent) { const d = this.world.worthOf(b); const r = b.built ? this.sellRate() : 1; return { s: Math.floor(d.s * r), p: Math.floor(d.p * r) }; }
  sellBlock(b: Ent): string {
    if (!this.world.get(b.id)) return 'Gone';
    if (b.kind === 'hq') return 'The Command base cannot be sold';
    if (FIELD[b.kind]) return `${BLDS[b.kind].name}: cannot be sold. When one is destroyed you can build a new one`;
    if (b.sellT > 0) return 'Already being sold';
    if (b.built && this.world.tick - b.hitT < RULES.sellHitLock) return 'Under fire: wait 5 seconds after the last hit';
    if (b.kind === 'outpost' && b.slots.some(x => x)) return 'Sell the buildings on this outpost first';
    return '';
  }
  sellItem(b: Ent, parent: Radial): RItem {
    const it: RItem = {
      label: 'Sell', info: `Dismantle for a refund (3 s). Finished buildings return ${Math.round(this.sellRate() * 100)}%${this.pl.salvage ? '' : `, 100% with ${SALVAGE.name}`}.`,
      enabled: () => !this.sellBlock(b), reason: () => this.sellBlock(b),
      progress: () => b.sellT > 0 ? 1 - b.sellT / RULES.sellTime : 0,
      run: () => { this.radial = this.confirmSell(b, parent); },
    };
    liveSub(it, () => b.sellT > 0 ? 'selling…' : '+' + this.costText(this.sellValue(b).s, this.sellValue(b).p));
    return it;
  }
  confirmSell(b: Ent, parent: Radial | null): Radial {
    const v = this.sellValue(b);
    return { title: `Sell ${this.bldName(b.kind, b.owner)}?`, wx: b.x, wy: b.y, hi: 0, parent, items: [
      { label: 'Confirm sell', sub: '+' + this.costText(v.s, v.p), info: 'Dismantles in 3 seconds', enabled: () => !this.sellBlock(b), reason: () => this.sellBlock(b),
        run: () => { this.sellNow(b); } },
      { label: 'Keep it', sub: 'back', enabled: () => true, run: () => { this.radial = parent; } },
    ] };
  }
  sellNow(b: Ent) {
    const why = this.sellBlock(b);
    if (why) { this.toast(why, 'note'); sfx('ui_error'); return false; }
    this.issue(b.built ? { t: 'sell', bld: b.id } : { t: 'cancel', bld: b.id });
    this.radial = null; this.selBld = 0;
    return true;
  }
  // Delete key: sell the selected building (asks once through the confirm radial)
  sellSelected() {
    const b = this.selBld ? this.world.get(this.selBld) : undefined;
    if (!b || b.type !== 'bld' || b.owner !== this.me) { this.toast('Select one of your buildings to sell', 'note'); return; }
    if (this.radial && this.radial.title.startsWith('Sell ')) { this.sellNow(b); return; }
    const why = this.sellBlock(b);
    if (why) { this.toast(why, 'note'); sfx('ui_error'); return; }
    this.radial = this.confirmSell(b, null);
    sfx('ui_radial');
  }

  cancelItem(b: Ent, label: string, sub = 'refund'): RItem {
    return { label, sub, enabled: () => !!this.world.get(b.id), run: () => { this.issue({ t: 'cancel', bld: b.id }); this.closeRadial(); this.selBld = 0; } };
  }

  costText(s: number, p: number) { return p ? `${s} · ${p}⚡` : `${s}`; }
  afford(s: number, p: number) { return this.pl.supply >= s && this.pl.power >= p; }
  shortReason(s: number, p: number, tier = 1) {
    if (tier > this.pl.tier) return `Needs Tier ${tier}: tech up at your Command base`;
    if (this.pl.supply < s) return `Need ${Math.ceil(s - this.pl.supply)} more supply`;
    if (this.pl.power < p) return `Need ${Math.ceil(p - this.pl.power)} more power (hold signal masts)`;
    return 'Not available';
  }

  myBlds(kind: string) { return [...this.world.ents.values()].filter(e => e.type === 'bld' && e.owner === this.me && e.kind === kind && e.built); }

  // your signal mast: fit or upgrade its laser, upgrade its generator
  genBlock(t: Ent): string {
    if (!this.world.get(t.id)) return 'Gone';
    if (t.upProg > 0) return 'Already upgrading';
    const nx = this.world.nextGen(t);
    if (!nx) return `Generator at Level ${GENERATOR.levels.length + 1} (max)`;
    if (!this.afford(nx.s, nx.p) || this.pl.tier < nx.tier) return this.shortReason(nx.s, nx.p, nx.tier);
    return '';
  }
  towerRadial(t: Ent): Radial {
    const r: Radial = { title: 'Signal mast', wx: t.x, wy: t.y, hi: 0, parent: null, items: [] };
    r.items.push(this.upgradeItem(t));
    const gen: RItem = {
      label: 'Generator', info: '',
      enabled: () => !this.genBlock(t), reason: () => this.genBlock(t),
      badge: () => { const nx = this.world.nextGen(t); return t.upProg > 0 && t.upGen && nx ? `${Math.floor(100 * t.upProg / sec(nx.time))}%` : !nx ? 'L' + (t.gen + 1) : this.pl.tier < nx.tier ? '🔒' : `L${t.gen + 2}`; },
      progress: () => { const nx = this.world.nextGen(t); return t.upProg > 0 && t.upGen && nx ? t.upProg / sec(nx.time) : 0; },
      run: () => { this.issue({ t: 'upgrade', bld: t.id, gen: true }); },
    };
    liveSub(gen, () => { const nx = this.world.nextGen(t); return !nx ? 'max' : this.pl.tier < nx.tier ? `🔒 T${nx.tier}` : this.costText(nx.s, nx.p); });
    Object.defineProperty(gen, 'info', { get: () => genInfo(t.gen, t.value) });
    r.items.push(gen);
    const net = () => +this.world.mastPower(t).toFixed(2);
    r.items.push({ label: 'Info', sub: `+${net()}⚡/s`, info: '', enabled: () => true, run: () => { this.toast(laserInfo(t.laser)); } });
    const info = r.items[r.items.length - 1];
    liveSub(info, () => `+${net()}⚡/s`);
    Object.defineProperty(info, 'info', { get: () => `Signal mast: +${net()} power (generator Level ${t.gen + 1}${t.laser ? `, laser draws ${LASER.levels[t.laser - 1].drain * t.value}` : ''}) and +${+(RULES.towerSupply * t.value * RULES.supplyMul).toFixed(2)} supply per second. Laser and generator are wrecked if an enemy takes the mast.` });
    return r;
  }

  baseRadial(base: Ent): Radial {
    const r: Radial = { title: BLDS[base.kind].name, wx: base.x, wy: base.y, hi: 0, parent: null, items: [] };
    const free = () => base.slots.indexOf(0);
    r.items.push({ label: 'Build', sub: `${base.slots.filter(s => !s).length} free slot(s)`, info: 'Pick a structure for the next free slot', enabled: () => free() >= 0,
      reason: () => 'No free slots on this base', run: () => { this.radial = this.buildRadial(base, free(), r); } });
    const groups: [string, string][] = [['Infantry', 'barracks'], ['Vehicles', 'garage'], ['Air', 'airpad']];
    for (const [label, kind] of groups) {
      r.items.push({ label, sub: BLDS[kind].name, info: `Train from your ${BLDS[kind].name}`, enabled: () => this.myBlds(kind).length > 0,
        reason: () => `Build ${/^[AEIOU]/.test(BLDS[kind].name) ? "an" : "a"} ${BLDS[kind].name} first`, badge: () => { const q = this.myBlds(kind).reduce((s, b) => s + b.queue.length, 0); return q ? String(q) : ''; },
        run: () => { this.radial = this.trainRadial(kind, null, r, base.x, base.y); } });
    }
    if (base.kind === 'hq' && base.id === this.pl.hq) {
      const sc = this.trainRadial('hq', base, r, base.x, base.y).items[0]; sc.info = `Trained here, no factory needed. ${sc.info}`; r.items.push(sc);
      r.items.push({ label: 'Tech up', sub: '', info: '',
        enabled: () => { const p = this.pl; if (p.tier >= 3 || p.tierProg > 0) return false; const t = TIERS[p.tier + 1]!; return this.afford(t.s, t.p); },
        reason: () => { const p = this.pl; if (p.tier >= 3) return 'Max tier reached'; if (p.tierProg) return 'Already researching'; const t = TIERS[p.tier + 1]!; return this.shortReason(t.s, t.p); },
        badge: () => this.pl.tier >= 3 ? 'T3' : this.pl.tierProg ? `${Math.floor(100 * this.pl.tierProg / sec(TIERS[this.pl.tier + 1]!.time))}%` : `T${this.pl.tier + 1}`,
        progress: () => this.pl.tierProg ? this.pl.tierProg / sec(TIERS[this.pl.tier + 1]!.time) : 0,
        run: () => { this.issue({ t: 'tier', base: base.id }); } });
      // live sub-label
      Object.defineProperty(r.items[r.items.length - 1], 'sub', { get: () => { const p = this.pl; if (p.tier >= 3) return 'Max'; const t = TIERS[p.tier + 1]!; return `T${p.tier + 1}: ${this.costText(t.s, t.p)}`; } });
      Object.defineProperty(r.items[r.items.length - 1], 'info', { get: () => this.pl.tier >= 3 ? 'Everything unlocked' : `Unlocks ${tierUnlocks(this.pl.tier + 1, this.pl.side).join(', ')}` });
      const sv: RItem = { label: 'Salvage', info: `${SALVAGE.name}: finished buildings sell for 100% instead of 75%`,
        enabled: () => !this.pl.salvage && !this.pl.salvageProg && this.pl.tier >= SALVAGE.tier && this.afford(SALVAGE.s, SALVAGE.p),
        reason: () => this.pl.salvage ? 'Already researched' : this.pl.salvageProg ? 'Already researching' : this.shortReason(SALVAGE.s, SALVAGE.p, SALVAGE.tier),
        badge: () => this.pl.salvage ? '✓' : this.pl.salvageProg ? `${Math.floor(100 * this.pl.salvageProg / sec(SALVAGE.time))}%` : this.pl.tier < SALVAGE.tier ? '🔒' : '',
        progress: () => this.pl.salvageProg ? this.pl.salvageProg / sec(SALVAGE.time) : 0,
        run: () => { this.issue({ t: 'research', base: base.id, kind: 'salvage' }); } };
      liveSub(sv, () => this.pl.salvage ? 'done' : this.pl.tier < SALVAGE.tier ? `🔒 T${SALVAGE.tier}` : this.costText(SALVAGE.s, SALVAGE.p));
      r.items.push(sv);
      r.items.push({ label: 'Expand', sub: `outpost ${this.world.costOf('outpost', this.me).s}`, info: 'Jump to the nearest free expansion site', enabled: () => !!this.nearestSite(base),
        reason: () => 'No free expansion sites left', run: () => { const s = this.nearestSite(base)!; this.lookAt(s.x, s.y); this.selBld = s.id; this.radial = this.siteRadial(s); } });
      const gun = this.upgradeItem(base); gun.label = 'Base gun'; r.items.push(gun);
    } else if (base.kind !== 'hq') r.items.push(this.sellItem(base, r));
    r.items.push({ label: 'Rally', sub: 'set point', info: 'Where new units gather. Tap or press X on the map.', enabled: () => true,
      run: () => { this.radial = null; this.targetMode = { label: 'Choose rally point', run: (x, y) => this.setRally(base, x, y) }; } });
    return r;
  }

  // a one-per-player building (BLDS[k].max) that this player already has, finished or going up
  atMax(k: string) { const m = BLDS[k].max; return !!m && this.world.countBlds(this.me, k) >= m; }

  buildRadial(base: Ent, slot: number, parent: Radial | null): Radial {
    const builds = SLOT_BUILDS.filter(k => k !== 'super' || this.world.supers);
    const items: RItem[] = builds.map(k => {
      const d = BLDS[k], c = this.world.costOf(k, this.me);
      return {
        label: this.bldName(k, this.me), sub: this.costText(c.s, c.p), info: bldInfo(k, this.pl.side),
        badge: () => d.tier > this.pl.tier ? '🔒' : '',
        enabled: () => d.tier <= this.pl.tier && this.afford(c.s, c.p) && !base.slots[slot] && !this.atMax(k),
        reason: () => (base.slots[slot] ? 'Slot taken' : this.atMax(k) ? `Only ${d.max} each` : this.shortReason(c.s, c.p, d.tier)),
        run: () => { this.issue({ t: 'build', base: base.id, slot, kind: k }); this.radial = null; this.selBld = 0; },
      };
    });
    items.forEach((it, i) => { const k = builds[i], d = BLDS[k], c = this.world.costOf(k, this.me); liveSub(it, () => d.tier > this.pl.tier ? `🔒 T${d.tier}` : this.atMax(k) ? 'built' : this.costText(c.s, c.p)); });
    return { title: `Build (slot ${slot + 1})`, items, wx: this.world.slotPos(base, slot).x, wy: this.world.slotPos(base, slot).y, hi: 0, parent };
  }

  trainRadial(kind: string, only: Ent | null, parent: Radial | null, wx: number, wy: number): Radial {
    const pickBld = () => {
      const list = only ? [only] : this.myBlds(kind);
      return list.filter(b => this.world.get(b.id)).sort((a, b) => a.queue.length - b.queue.length || a.id - b.id)[0];
    };
    const trains = trainsOf(kind, this.pl.side) || [];
    const items: RItem[] = trains.map(k => {
      const d = UNITS[k];
      return {
        label: d.name.replace(' (super unit)', ''), sub: this.costText(d.s, d.p), info: unitInfo(k),
        enabled: () => d.tier <= this.pl.tier && this.afford(d.s, d.p) && this.pl.pop + d.pop <= this.pl.popCap && !!pickBld() && pickBld()!.queue.length < 5 && !(d.unique && this.world.countUnits(this.me, k, true) > 0),
        reason: () => {
          if (d.tier > this.pl.tier) return `Needs Tier ${d.tier}: tech up at your Command base`;
          if (d.unique && this.world.countUnits(this.me, k, true) > 0) return 'Only one at a time';
          if (this.pl.pop + d.pop > this.pl.popCap) return 'Population cap reached';
          if (pickBld() && pickBld()!.queue.length >= 5) return 'Queue full';
          return this.shortReason(d.s, d.p);
        },
        badge: () => { if (d.tier > this.pl.tier) return '🔒'; const n = (only ? [only] : this.myBlds(kind)).reduce((s, b) => s + b.queue.filter(q => q === k).length, 0); return n ? '×' + n : ''; },
        progress: () => { const b = (only ? [only] : this.myBlds(kind)).find(b => b.queue[0] === k); return b ? b.prodT / this.world.trainTicks(b, k) : 0; },
        run: () => { const b = pickBld(); if (b) this.issue({ t: 'train', bld: b.id, kind: k }); },
      };
    });
    trains.forEach((k, i) => { const d = UNITS[k]; liveSub(items[i], () => d.tier > this.pl.tier ? `🔒 T${d.tier}` : this.costText(d.s, d.p)); });
    if (trains.includes('sniper')) items.push(this.camoItem(only));
    if (only) items.push(this.cancelItem(only, 'Cancel last'));
    else items.push({ label: 'Cancel last', sub: 'refund', enabled: () => this.myBlds(kind).some(b => b.queue.length > 0),
      run: () => { const b = this.myBlds(kind).filter(b => b.queue.length).sort((a, b) => b.queue.length - a.queue.length)[0]; if (b) this.issue({ t: 'cancel', bld: b.id }); } });
    return { title: `Train: ${BLDS[kind].name}`, items, wx, wy, hi: 0, parent };
  }

  // sniper Camouflage research: once per player, at any of your Barracks
  camoItem(only: Ent | null): RItem {
    const R = SNIPER.camo, pl = () => this.pl;
    const at = () => (only ? [only] : this.myBlds('barracks')).find(b => this.world.get(b.id));
    const it: RItem = { label: R.name, info: `Snipers that keep still for ${SNIPER.stillTime / TICK_HZ}s are hidden unless an enemy is within ${SNIPER.seeIn}. Each shot gives them away for ${SNIPER.revealTime / TICK_HZ}s. Recon flares show them`,
      enabled: () => !pl().camo && !pl().camoProg && pl().tier >= R.tier && this.afford(R.s, R.p) && !!at(),
      reason: () => pl().camo ? 'Already researched' : pl().camoProg ? 'Already researching' : this.shortReason(R.s, R.p, R.tier),
      badge: () => pl().camo ? '✓' : pl().camoProg ? `${Math.floor(100 * pl().camoProg / sec(R.time))}%` : pl().tier < R.tier ? '🔒' : '',
      progress: () => pl().camoProg ? pl().camoProg / sec(R.time) : 0,
      run: () => { const b = at(); if (b) { this.issue({ t: 'research', base: b.id, kind: 'camo' }); } } };
    liveSub(it, () => pl().camo ? 'done' : pl().tier < R.tier ? `🔒 T${R.tier}` : this.costText(R.s, R.p));
    return it;
  }

  nearestSite(from: Ent) {
    let best: Ent | undefined, bd = 1e18;
    for (const e of this.world.ents.values()) if (e.type === 'site' && !e.taken) { const d = (e.x - from.x) ** 2 + (e.y - from.y) ** 2; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  siteRadial(site: Ent): Radial {
    const d = BLDS.outpost, cost = this.world.costOf('outpost', this.me).s;
    const R = RULES.outpostRange;
    const near = () => this.ownUnits().some(u => (u.x - site.x) ** 2 + (u.y - site.y) ** 2 < R * R);
    const ground = () => this.ownUnits();
    return { title: 'Expansion site', wx: site.x, wy: site.y, hi: 0, parent: null, items: [
      { label: 'Build outpost', sub: this.costText(cost, 0), info: `Adds ${RULES.outpostSlots} build slots and +${+((d.income || 0) * RULES.supplyMul).toFixed(2)} supply/s. Your nearest unit goes there if none is close.`,
        enabled: () => !site.taken && this.afford(cost, 0) && (near() || ground().length > 0),
        reason: () => site.taken ? 'Already built on' : !ground().length ? 'You need a unit to send there' : this.shortReason(cost, 0),
        run: () => {
          this.radial = null; this.selBld = 0;
          if (near()) { this.issue({ t: 'outpost', site: site.id }); return; }
          const u = ground().sort((a, b) => ((a.x - site.x) ** 2 + (a.y - site.y) ** 2) - ((b.x - site.x) ** 2 + (b.y - site.y) ** 2))[0];
          this.issue({ t: 'move', ids: [u.id], x: site.x + (u.x < site.x ? -70 : 70), y: site.y });
          this.pendingOutpost = { site: site.id, unit: u.id };
          this.toast(`${UNITS[u.kind].name.replace(' (super unit)', '')} on the way to build`, 'note');
        } },
    ] };
  }
  // an outpost order waiting for its unit to arrive (client side; the build itself is a normal command)
  pendingOutpost: { site: number; unit: number } | null = null;
  checkPendingOutpost() {
    const po = this.pendingOutpost; if (!po) return;
    const site = this.world.get(po.site), u = this.world.get(po.unit);
    if (!site || site.taken || !u) { this.pendingOutpost = null; if (site && !site.taken) this.toast('Outpost order lost its unit'); return; }
    const R = RULES.outpostRange - 40;
    if ((u.x - site.x) ** 2 + (u.y - site.y) ** 2 < R * R) {
      this.pendingOutpost = null;
      const cost = this.world.costOf('outpost', this.me).s;
      if (!this.afford(cost, 0)) { this.toast(this.shortReason(cost, 0) + ' for the outpost'); return; }
      this.issue({ t: 'outpost', site: site.id });
    }
  }

  // interpolated draw position
  drawPos(e: Ent, alpha: number) {
    const p = this.prevPos.get(e.id);
    if (!p) return { x: e.x, y: e.y };
    return { x: p.x + (e.x - p.x) * alpha, y: p.y + (e.y - p.y) * alpha };
  }

  selectionSummary() {
    if (this.selBld) {
      const b = this.world.get(this.selBld);
      if (!b) return '';
      if (b.type === 'site') return 'Expansion site';
      if (b.type === 'tower') return `Signal mast · ${b.laser ? 'laser Level ' + b.laser : 'no laser'} · generator Level ${b.gen + 1} · +${+this.world.mastPower(b).toFixed(2)}⚡/s${b.upProg ? (b.upGen ? ' · generator upgrading…' : ' · fitting laser…') : ''}`;
      return `${this.bldName(b.kind, b.owner)}  ${Math.ceil(b.hp)}/${Math.round(b.maxHp)}${b.shMax && b.built ? `  · shield ${Math.ceil(b.sh)}/${Math.round(b.shMax)}` : ''}${b.queue.length ? `  · queue ${b.queue.length}` : ''}${FIELD[b.kind] && b.built ? `  · ${this.world.occupants(b).length}/${FIELD[b.kind].seats} inside` : ''}${BLDS[b.kind].pincome && b.built ? `  · +${+BLDS[b.kind].pincome!.toFixed(2)}⚡/s` : ''}`;
    }
    if (!this.sel.size) return '';
    const counts: Record<string, number> = {};
    for (const id of this.sel) { const u = this.world.get(id); if (u) counts[u.kind] = (counts[u.kind] || 0) + 1; }
    let carried = 0; for (const id of this.sel) { const u = this.world.get(id); if (u) carried += u.cargo.length; }
    return Object.entries(counts).map(([k, n]) => `${n} ${UNITS[k].name.replace(' (super unit)', '')}`).join(' · ') + (Object.keys(counts).some(k => UNITS[k].seats) ? `  · ${carried} aboard` : '');
  }
}

export const POWERS_TITLE = 'Commander powers';
export const clsNames = (c: string[]) => c.length ? c.map(x => ({ inf: 'infantry', veh: 'vehicles', air: 'air' } as any)[x]).join(', ') : 'nothing';
const nameOfUnit = (k: string) => UNITS[k].name.replace(' (super unit)', '');
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const FIELD_WORD: Record<string, string> = { bunker: 'bunker', trench: 'trench' };
const SIDE_FIELD: Record<Side, string> = { us: 'bunker', china: 'trench', ashen: 'bunker', android: 'bunker', elders: 'bunker', shards: 'bunker', veil: 'bunker' }; // (the Ashen, the Recast and the aliens build neither)
// what infantry inside a bunker or trench get
function fieldPerks(k: string) {
  const F = FIELD[k], pct = (m: number) => `+${Math.round((m - 1) * 100)}%`;
  return `${F.seats} infantry inside keep shooting with ${pct(F.sightMul)} sight, ${F.armourMul === F.hpMul ? `${pct(F.armourMul)} armour and HP` : `${pct(F.armourMul)} armour, ${pct(F.hpMul)} HP`}. Max ${F.max}${F.perPlayer ? ' each' : ' on the map'}`;
}
// how a unit's rounds land: light = a crack, heavy = a crack and a thump, lob = the same after a slow flight
const STRIKE_COL: Record<string, string> = { emp: '#8fd0ff', stasis: '#5ff0dc', howl: '#b07cff', quake: '#c79a5a', blackout: '#967cff', drop: '#ffe066' };
const HEAVY: Record<string, 'light' | 'heavy' | 'lob'> = forRaces({ tank: 'light', mantis: 'light', lance: 'light', warden: 'heavy', tortoise: 'heavy', artillery: 'lob', mortar: 'lob', comet: 'lob', tube: 'light', hauler: 'heavy', drumfire: 'lob', drifter: 'light', needle: 'heavy', strider: 'heavy', riveter: 'light', anvil: 'light', quiver: 'lob', paragon: 'heavy' });
const ROLE: Record<string, (d: UnitDef) => string> = {
  runner: () => 'Fast and cheap, sees further than other infantry. Grabs masts and crates, weak in a straight fight with vehicles. Hardly hurts buildings',
  guard: () => 'Six rifles in one squad. Holds the line and shoots down aircraft. Snipers and scouts are its problem. Hardly hurts buildings',
  lance: () => 'One heavy missile that outranges tanks, with a slow reload. Put it behind the Guards. Half damage to buildings, cannot hit air',
  mortar: () => 'Lobs shells over the front line into infantry and buildings. Useless up close and against air',
  sapper: () => `Digs trenches (tap it again, or A on a controller), heals, captures masts fast and takes enemy buildings (used up). A Command base takes two within 60s`,
  ox: () => `Carries ${UNITS.ox.seats} infantry, more than any other transport, with hardly a gun: with infantry selected, tap or right-click it (X on a controller). Y unloads`,
  mantis: () => 'Light, quick and cheap tank. Beats infantry and scouts; two are worth more than one heavy tank. Watch for gunships',
  porcupine: () => 'Shoots aircraft only, from far away. The answer to gunships and the Carrier',
  comet: () => 'Rocket truck: a slow, wide salvo at very long range, great against groups and buildings. Helpless up close and against air',
  tortoise: () => `Super unit, one at a time. A slow fortress: ${UNITS.tortoise.seats} infantry ride inside and shoot out of it. Cannot hit air by itself`,
  hornet: () => 'Six small attack drones. Fast, cheap and good against vehicles; rifles shoot them down',
  raider: () => 'Four fighters, the cheapest squad there is. Good in numbers and against aircraft, weak against vehicles. Hardly hurts buildings',
  tube: () => 'Two men and a rocket tube, for tanks and other vehicles. Cannot hit air, and infantry is its problem',
  coyote: () => 'Pickup with a gun: the fastest thing the Ashen have. Grabs masts and crates, hunts infantry, runs from tanks',
  mole: () => `Carries ${UNITS.mole.seats} infantry and digs in once it has been moving for ${DIG.down / TICK_HZ} seconds: underground it cannot shoot, and enemies cannot see it unless something of theirs is close. With infantry selected, tap or right-click it (X on a controller). Y surfaces and unloads`,
  rigger: () => `Sets traps (Y): under its feet, on a mast you hold, or in a supply crate close by. Enemies do not see them until they are very close. Up to ${TRAP.max} at once. Left alone away from your base it sets them by itself`,
  saboteur: () => `Enemies see one of their own squads until a gun, a Scout or a Runner gets close, or a shot hits it. Send it at an enemy building to capture it (used up); a Command base takes two within 60s. Takes masts fast. No weapons`,
  rattler: () => 'Remote-controlled car full of explosives, nobody inside. Drives into its target and is used up, or press Y to set it off. Great against crowds and buildings. Destroyed early, it still goes off with less force',
  flak: () => 'Fast guns against aircraft, with some use against infantry. The answer to gunships, Hornets and the Carrier',
  crow: () => 'Small gyrocopter that drops bombs on vehicles, crowds and buildings. Cannot hit aircraft; rifles bring it down',
  drumfire: () => 'Home-made launcher: a rolling salvo at long range, great against crowds and buildings. Helpless up close and against air',
  hauler: () => `Super unit, one at a time. A rig with welded armour. When it is destroyed it blows up ${BOMB.hauler.fuse / TICK_HZ} seconds later and hurts everything round it, yours too`,
  hound: () => 'Three attack dogs. Fast, and deadly to infantry; they cannot bite vehicles, aircraft or buildings. They sniff out traps, hidden units and disguises. Cannot take masts',
  trooper: () => 'Two troopers with a shield that comes back when they are left alone. Good against infantry and aircraft; pull them out of a fight to recover. Hardly hurts buildings',
  piercer: () => 'Two heavy guns against vehicles, with shields. Slow to fire, and infantry is their problem',
  binder: () => 'Heals nearby units and buildings and takes masts fast. Send it at an enemy building to capture it (used up). A Command base takes two within 60s. No weapons',
  skiff: () => `Fast hover scout that carries ${UNITS.skiff.seats} infantry and crosses water and crevasses. Grabs masts and crates, runs from tanks`,
  drifter: () => 'Hover tank with a strong shield. Crosses water and crevasses. Watch for aircraft',
  aegis: d => `No gun. Its dome soaks up shots at your units inside until ${d.shield} damage gets it down; explosions hurt it less. Keep it behind the front line`,
  manta: () => 'Flier that hunts vehicles, with a shield. Rifles and anti-air guns bring it down',
  needle: () => 'One huge beam every few seconds, far away. Breaks tanks and super units. Helpless up close and against air',
  strider: () => 'Super unit, one at a time. A walking machine with the strongest shield there is. Watch for aircraft',
  picket: () => 'Three androids, the core of the army. Good against aircraft, weak against vehicles. Left alone, they rebuild lost members. Hardly hurts buildings',
  riveter: () => 'Two androids with rail guns for vehicles. Slow to fire, and infantry is their problem',
  mender: () => 'Speeds up repair for units and buildings near it. Rebuild puts one broken unit back together at once. No weapons',
  cipher: () => `Takes masts fast. Send it at an enemy building to capture it (used up); a Command base takes two within 60s. Override takes over the nearest enemy vehicle for ${ANDROID.overrideT / TICK_HZ} seconds, never a super unit. No weapons`,
  roller: () => 'One big wheel, the fastest scout there is. Finds traps and hidden units, grabs masts and crates, runs from tanks',
  mule: () => `Walks ${UNITS.mule.seats} infantry squads to the fight, and they repair faster inside. With infantry selected, tap or right-click it (X on a controller). Y unloads`,
  anvil: () => 'Main tank with two rail guns. Lock down anchors it: it cannot move, and takes half damage. Watch for aircraft',
  relay: () => 'No gun. Broken units inside its circle come back in half the time; Boost widens the circle. Keep it behind the front line',
  kite: () => 'Flier that hunts vehicles and slows down the ones it hits. Rifles bring it down. It does not come back when destroyed',
  quiver: () => `Long-range launcher: ${UNITS.quiver.missiles} missiles, each at a target of its own. Best against crowds. Helpless up close and against vehicles`,
  paragon: () => 'Super unit, one at a time: an android as tall as a building. Hits everything, aircraft too. It repairs itself but does not come back when destroyed',
};
export function unitInfo(k: string) {
  const d = UNITS[k];
  const role = k === 'engineer' ? 'Heals nearby units and buildings, captures masts fast. Send at an enemy building to capture it (used up). A Command base takes two within 60s' : ROLE[baseOf(k)] ? ROLE[baseOf(k)](d)
    : k === 'apc' ? `Carries ${d.seats} infantry: with infantry selected, tap or right-click it (X on a controller). Y unloads. Tap it again (A on a controller) for Unload or Build bunker` : k === 'artillery' ? 'Long-range splash, great vs buildings, cannot hit air' : k === 'warden' ? 'Super unit, one at a time' : k === 'sniper' ? `Picks off infantry from long range, engineers first. Cannot hurt vehicles, air or buildings. ${SNIPER.camo.name} (Barracks research) hides it while it keeps still` : k === 'carrier' ? `Air super unit, one at a time. Very slow and very tough: heavy missiles on a long reload, ${CARRIER.drones} drones shoot anything close and slowly repair it. Hunts the Warden` : `Strong vs ${clsNames(d.strong)} · weak vs ${clsNames(d.weak)}${d.vsBld && d.vsBld < 1 ? '. Hardly hurts buildings' : ''}`;
  return `${role}. Y: ${d.ability.name}. Tier ${d.tier}, pop ${d.pop}.`;
}
const clockOf = (t: number) => `${Math.floor(t / TICK_HZ / 60)}:${String(Math.floor(t / TICK_HZ) % 60).padStart(2, '0')}`;
export function bldInfo(k: string, side: Side = 'us') {
  const d = BLDS[k];
  if (d.income) return `+${+(d.income * RULES.supplyMul).toFixed(2)} supply per second`;
  if (d.pincome) return `+${+d.pincome.toFixed(2)}⚡/s power, as much as ${Math.round(d.pincome / RULES.towerPower)} masts, without holding any. No supply. Build as many as you like, each costs ${d.more} more than the last`;
  if (d.trains) return `Trains ${trainsOf(k, side)!.map(t => UNITS[t].name.replace(' (super unit)', '')).join(', ')}${d.tier > 1 ? `. Needs tier ${d.tier}` : ''}`;
  if (k === 'super') return `${SUPERS[side].name}: ${SUPERS[side].info.toLowerCase()}. Charges ${clockOf(SUPER.first)}, then ${clockOf(SUPER.again)} between shots, on ${SUPER.drain}⚡/s. Everybody sees it. Only 1 each`;
  if (d.gun) return 'Defensive gun, hits ground and air';
  if (FIELD[k]) return `${k === 'trench' ? 'Dug by Sappers' : 'Built by an APC'}. ${fieldPerks(k)}; cannot be sold, build a new one when one is destroyed`;
  return '';
}
export { TICK_HZ };
// what a supply pad, turret or Command base gets at Level 2
export function upInfo(k: string) {
  if (k === 'pad') return `+${Math.round((BLD_UP.padIncome - 1) * 100)}% supply income`;
  if (k === 'turret') return `gun hits ${Math.round((BLD_UP.gunDmg - 1) * 100)}% harder, reaches further, tougher`;
  if (k === 'hq') return `base gun hits ${Math.round((BLD_UP.gunDmg - 1) * 100)}% harder and reaches further`;
  return '';
}
const LASER_WORD = ['weak', 'reasonable', 'strong'];
export function laserInfo(lv: number) {
  const max = LASER.levels.length;
  if (lv >= max) return `Laser Level ${max} (max, ${LASER_WORD[max - 1]}): hits infantry hardest, vehicles normally, air weakly. Draws ${LASER.levels[max - 1].drain}⚡/s from the mast`;
  const L = LASER.levels[lv];
  return `${lv ? `Laser Level ${lv} (${LASER_WORD[lv - 1]}). ` : ''}Level ${lv + 1} (${LASER_WORD[lv]}): ${L.dmg} damage every ${L.cd / TICK_HZ}s, reach ${L.range}, draws ${L.drain}⚡/s from the mast. Best vs infantry, weakest vs air. Lost if the mast is taken`;
}
export function genInfo(lv: number, value = 1) {
  const max = GENERATOR.levels.length;
  const now = RULES.towerPower * GENERATOR.mul[lv] * value;
  if (lv >= max) return `Generator Level ${max + 1} (max): makes ${+now.toFixed(2)}⚡/s. Lost if the mast is taken`;
  return `Generator Level ${lv + 1}: makes ${+now.toFixed(2)}⚡/s. Level ${lv + 2}: ${+(RULES.towerPower * GENERATOR.mul[lv + 1] * value).toFixed(2)}⚡/s. Lost if the mast is taken`;
}
// what a tier unlocks, by name (Tech up info and the unlock toast)
export function tierUnlocks(t: number, side: Side = 'us') {
  return [...Object.values(SIDES[side].trains).flat().map(k => UNITS[k]).filter(d => d.tier === t).map(d => d.name.replace(' (super unit)', '')), ...SLOT_BUILDS.filter(k => BLDS[k].tier === t).map(k => bldName(k, side))];
}
// a radial sub-label that is re-read every frame (it changes with tier, money, selling)
export function liveSub(it: RItem, f: () => string) { Object.defineProperty(it, 'sub', { get: f, configurable: true }); }
// the plain squad each side starts with: what a disguise looks like
export const startInf = (side: Side) => SIDES[side].start.map(s => s[0]).find(k => UNITS[k].cls === 'inf' && UNITS[k].dmg > 0 && (UNITS[k].men || 1) > 1 && !UNITS[k].hits) || 'rifle';
export const aiSeed = (seed: number, pid: number) => (seed ^ (0x5eed + pid * 7919)) >>> 0;
