// Deterministic, command-driven simulation. Nothing in here reads input, time or Math.random.
// Every browser that applies the same commands on the same ticks reaches the same state,
// which is what lockstep multiplayer needs. hash() gives a checksum to detect desyncs.

import { HEIGHT, UNITS, BLDS, RULES, TIERS, SALVAGE, TICK_HZ, sec, Cls, UnitDef, SIGHT, CP, POWERS, PowerKind, STRIKE, DIR8, RANKS, FACTORY, FACTORY_LEVELS, APC, BUNKER, FIELD, Side, SIDES, trainsOf, CAPTURE, CRATES, CARRIER, BLD_LEVELS, BLD_UP, LASER, GENERATOR, WIN_MODES, WinKey, SCORE, CTF, SNIPER, WEATHER, WEATHER_RULES, WeatherKind, WeatherSetting, DAYNIGHT, bldCost, HIDDEN, TRAP, DISGUISE, DIG, CROWD, BOMB, ANDROID, SHIELD, BLD_SHIELD, bldStats, DOME, DRIFT, DERRICK, SIDE_POWER, powerOf, powersFor, LOADOUT, LOADOUT_UNTIL, loadoutOf, PowerDef, isAlien, raceKind, RACE_SKILL, SUPER, SUPERS, SUPER_FX } from './data';
import { MapDef, Grid, Gait } from './map';

export type Command =
  | { t: 'move'; ids: number[]; x: number; y: number }
  | { t: 'amove'; ids: number[]; x: number; y: number }
  | { t: 'attack'; ids: number[]; target: number }
  | { t: 'stop'; ids: number[] }
  | { t: 'ability'; ids: number[] }
  | { t: 'build'; base: number; slot: number; kind: string }
  | { t: 'train'; bld: number; kind: string }
  | { t: 'cancel'; bld: number }
  | { t: 'tier'; base: number }
  | { t: 'outpost'; site: number }
  | { t: 'rally'; base: number; x: number; y: number }
  | { t: 'sell'; bld: number }
  | { t: 'research'; base: number; kind: 'salvage' | 'camo' } // salvage: base = your Command base; camo: base = one of your Barracks
  | { t: 'upgrade'; bld: number; gen?: boolean } // gen: a mast's generator instead of its laser
  | { t: 'power'; kind: PowerKind; x: number; y: number; dir: number }
  | { t: 'super'; pts: { x: number; y: number }[]; dir: number } // fire the superweapon: one point, or one for every rod
  | { t: 'steer'; x: number; y: number } // where the Hunting Wind goes
  | { t: 'loadout'; kinds: PowerKind[] } // the powers this player brings (only at the start of a match)
  | { t: 'load'; ids: number[]; apc: number } // infantry climb into one of your APCs
  | { t: 'unload'; ids: number[] } // APCs let their passengers out; bunkers in ids let their occupants out
  | { t: 'bunker'; apc: number; x: number; y: number } // an APC drives to x, y and builds a wooden bunker there
  | { t: 'surrender' };

export interface Cmd { tick: number; player: number; c: Command }

export type EntType = 'unit' | 'bld' | 'tower' | 'crate' | 'site' | 'derrick';

export interface Ent {
  id: number; type: EntType; kind: string; owner: number;
  x: number; y: number; hp: number; maxHp: number; radius: number;
  // units
  order: { t: 'idle' | 'move' | 'amove' | 'attack' | 'load' | 'build'; x: number; y: number; target: number }; // load: target = APC or bunker; build: APC builds a bunker at x, y
  path: { x: number; y: number }[]; repath: number; anchorX: number; anchorY: number;
  cd: number; kills: number; vet: number; abilCd: number; buffT: number; fx: number; fy: number; // facing
  rallyT: number; // ticks left of China's Rally cry (faster, harder hitting)
  // what other commander powers are doing to it, all in ticks left:
  maskT: number; // False colours: looks like the viewer's own
  fadeT: number; // Fade: cannot be seen from afar
  overT: number; // Overcharge: its shield may stand above full
  mirrorT: number; // Mirror skin: sends damage back
  clockT: number; // Overclock: fires faster, and pays for it at the end
  bloodT: number; // Blood call: drains more
  dashT: number; // Pounce: runs faster
  howlT: number; // Howl: hits weaker
  quakeT: number; // Quake: half speed
  dimT: number; // Dust storm: sees and shoots half as far
  offT: number; // mast: Blackout, no power and no laser
  dieT: number; // stands only this long (Sentry, Bone wall, Mirage); 0 = for good
  decoy: boolean; // a Mirage copy: draws fire, does nothing
  cargo: Ent[]; // APC passengers (off the map while inside)
  gar: number; // infantry: id of the bunker or trench it is inside (0 = none); its seat is in `slot`
  garHp: number; garArm: number; garSight: number; // what that shelter gives it: HP, armour and sight multipliers (FIELD)
  stunT: number; // ticks left stunned (engineers thrown out of a Command base): no moving, no orders, extra damage taken
  dcd: number; // carrier: ticks until its drones fire again
  laser: number; // mast: laser level (0 = none, 1-3); wrecked when the mast is neutralised
  gen: number; upGen: number; // mast: generator upgrades bought (0-2; Level = gen + 1), 1 while the upgrade in progress is the generator
  men: number; // squads: soldiers still standing (UNITS[kind].men at full strength); the squad's health can't heal past men / full
  stillT: number; revealT: number; lx: number; ly: number; // sniper, Mole: ticks it has kept still. Sniper, Saboteurs: ticks it stays given away
  moveT: number; // Mole: ticks it has been on the move (DIG)
  spot: number; // hidden things: which enemy teams have found it (one bit each), see updateSpots
  rig: number; // supply crate: player who rigged it (-1 = an honest crate)
  spent: boolean; // Rattler: already gone off
  sh: number; shT: number; // shield left (an Aegis: its dome's), and the tick it was last worn down (SHIELD, DOME)
  maker: number; // buildings: the player who put it up. It keeps that side's look, health and shield when somebody takes it
  shMax: number; // buildings: full strength of the shield (0: none). It stays with the building when somebody takes it
  broken: number; // an android in pieces: ticks until it stands up again (0 = whole)
  slowT: number; // a vehicle grabbed by a Kite: ticks left
  jackT: number; jackOf: number; // a vehicle taken over by a Cipher: ticks left, and the player it really belongs to
  // buildings
  base: number; slot: number; slots: number[]; built: boolean; prog: number;
  paid: number; // supply a Power generator cost its builder: what a sale or a cancelled build is worked out from (0 = the usual price)
  queue: string[]; prodT: number; rallyX: number; rallyY: number;
  lvl: number; upProg: number; // factory level (1-3) and ticks into an upgrade (0 = none)
  // towers / sites
  capOwner: number; capProg: number; value: number; taken: number; // taken: site: the outpost on it; superweapon: 1 once this owner has fired it
  lastBy: number; // owner of the last thing that damaged it
  hitT: number; // tick it was last damaged
  sellT: number; // ticks left while being sold (0 = not selling)
  chg: number; // superweapon: ticks of charging left (0 = ready)
  breachBy: number; breachEnd: number; breachEng: number; // Command base: player whose engineer breached it, tick the breach times out, that engineer
}

export interface Player {
  id: number; name: string; side: Side;
  supply: number; power: number; tier: number; tierProg: number;
  pop: number; popCap: number; alive: boolean; outAt: number; towers: number; hq: number;
  derricks: number; // derricks held (counted once a second, for the training speed bonus)
  pts: number; // capture the flag: possession points earned by holding bases
  salvage: boolean; salvageProg: number; // Salvage Protocols research
  camo: boolean; camoProg: number; // sniper Camouflage research
  cp: number; // commander points (★)
  pready: Record<string, number>; // tick each power is ready again
  loadout: PowerKind[]; // the powers it brought into the match
  bountyT: number; // tick its Bounty runs out
  stats: PlayerStats;
}

export interface PlayerStats {
  kills: number; lost: number; crates: number; towersTaken: number; supplyEarned: number;
  cmds: number; // commands issued (all devices count the same)
  dmg: number; dmgCounter: number; // unit damage dealt, and the part dealt with the counter bonus
  valueKilled: number; valueLost: number; // supply + power cost of what was destroyed / lost
  bankSum: number; samples: number; // unspent supply, sampled once a second
  mastShare: number; // sum over seconds of (mast value held / total mast value)
  prodIdle: number; prodTotal: number; // production-building seconds idle / existing
  powers: number; cpEarned: number; // commander powers used, ★ earned
  captures: number; // enemy buildings taken with engineers
  made: Record<string, number>; gone: Record<string, number>; pw: Record<string, number>; // units built, units lost and powers used, by kind (match statistics)
}
export const newStats = (): PlayerStats => ({ kills: 0, lost: 0, crates: 0, towersTaken: 0, supplyEarned: 0, cmds: 0, dmg: 0, dmgCounter: 0, valueKilled: 0, valueLost: 0, bankSum: 0, samples: 0, mastShare: 0, prodIdle: 0, prodTotal: 0, powers: 0, cpEarned: 0, captures: 0, made: {}, gone: {}, pw: {} });

export interface SimEvent {
  t: 'shot' | 'boom' | 'death' | 'ready' | 'built' | 'tower' | 'attacked' | 'crate' | 'tier' | 'win' | 'heal' | 'ability' | 'sold' | 'research' | 'power' | 'strike' | 'rank' | 'upgraded'
    | 'load' | 'unload' | 'captured' | 'breach' | 'breachEnd' | 'bunker' | 'garrison'
    | 'dome' | 'shieldDown' | 'blink' | 'sweep' | 'jam' | 'drain' // the aliens. drain: life runs from the victim (x, y) to the Elder (x2, y2, id); dome: a shot soaked up (x, y where it hits, x2, y2 the Aegis); blink, sweep: from x, y to x2, y2
    | 'broken' | 'rebuilt' | 'override' // the Recast: a unit falls to pieces, stands up again; a vehicle is taken over (prev: its owner) or given back (kind 'back')
    | 'super' // cls: start (building), ready, aim (on its way), hit (lands; x2: radius), rod, built (a Picket squad out of the swarm). kind: the side whose weapon it is
    | 'trap' | 'fuse'; // trap, kind: set, mast, crate (rigged), close (no room: too near another), sprung, defused
  owner: number; x: number; y: number; x2?: number; y2?: number; kind?: string; prev?: number; cls?: string; id?: number;
}

// Unit vectors for slot rings (no trig in the sim).
// around a Command base, turned an eighth so that nothing stands straight in front of it, where its units come out
const RING_HQ = [[0.9239, 0.3827], [0.3827, 0.9239], [-0.3827, 0.9239], [-0.9239, 0.3827], [-0.9239, -0.3827], [-0.3827, -0.9239], [0.3827, -0.9239], [0.9239, -0.3827]];
const RING6 = [[1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]];
const RING3 = [[0, -1], [0.866, 0.5], [-0.866, 0.5]];
const RING8 = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];
// firing slots inside a bunker or trench, as a share of its radius
const FIELD_SEATS: Record<string, number[][]> = { bunker: [[0, -0.42], [0.42, 0.3], [-0.42, 0.3]], trench: [[-0.5, 0], [0.5, 0]] };

export class Rng {
  constructor(public s: number) {}
  next() { // mulberry32, integer ops only
    let t = (this.s = (this.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number) { return Math.floor(this.next() * n); }
}

// A commander power on the map: pending (warning shown) until `start`, active until `end`.
export interface Zone { id: number; kind: PowerKind; owner: number; x: number; y: number; r: number; dx: number; dy: number; start: number; end: number; n: number }

// A superweapon on its way (until `start`) or at work (until `end`). x, y: where it is now; tx, ty: where the wind is steered;
// ox, oy: the building it came from; n: rods or rockets landed, squads built; v: supply eaten; hq: what each Command base has lost to it
export interface Shot { id: number; side: Side; owner: number; pts: { x: number; y: number }[]; x: number; y: number; r: number; dx: number; dy: number; tx: number; ty: number; ox: number; oy: number; start: number; end: number; n: number; v: number; hq: [number, number][] }

// A Rigger's trap. mast: id of the mast it sits on (0 = lies on the ground). spot: enemy teams that have found it.
export interface Trap { id: number; owner: number; x: number; y: number; mast: number; spot: number; arm: number } // arm: tick it is live from
// what is left of a vehicle or aircraft: Scrap harvest and Rigged wrecks use it. v: its price
export interface Wreck { x: number; y: number; v: number; until: number }
// a destroyed Hauler about to blow up
export interface Fuse { owner: number; x: number; y: number; at: number }

// how far a thing sees (world px)
export function sightOf(e: Ent): number {
  if (e.type === 'unit') {
    const c = UNITS[e.kind].cls;
    const r = UNITS[e.kind].sight ? UNITS[e.kind].sight! : e.kind === 'scout' ? SIGHT.scout : e.kind === 'sniper' ? SIGHT.sniper : c === 'air' ? SIGHT.air : c === 'inf' ? SIGHT.inf : SIGHT.veh;
    return e.gar ? r * e.garSight : r; // in a bunker: +50% line of sight
  }
  if (e.type === 'bld') return !e.built ? SIGHT.building : e.kind === 'hq' ? SIGHT.hq : e.kind === 'outpost' ? SIGHT.outpost : e.kind === 'turret' ? SIGHT.turret : FIELD[e.kind] ? SIGHT.bunker : SIGHT.bld;
  if (e.type === 'tower' || e.type === 'derrick') return e.owner >= 0 ? SIGHT.mast : 0;
  return 0;
}

// how a ground unit gets about (Grid)
export const gaitOf = (d: UnitDef): Gait => (d.hover ? 'hover' : d.cls === 'inf');
const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

export interface Spell { kind: WeatherKind; start: number; end: number }

export class World {
  tick = 0;
  ents = new Map<number, Ent>();
  nextId = 1;
  players: Player[] = [];
  grid: Grid;
  rng: Rng;
  events: SimEvent[] = [];
  winner = -1; // a player on the winning team (see winTeam)
  winTeam = -1;
  winReason = '';
  teams: number[] = []; // team (= colour) per player; allies never shoot each other and win together
  surrendered = '';
  winMode: WinKey = 'destroy';
  timeLimit = 0; // tick the match ends at in timed modes (0 = no limit)
  crateTimer = 0; powerCrateT = 0; vehicleCrateT = 0;
  sandbox = false;
  dayStart = DAYNIGHT.start; // where in the day a match begins (a night mission moves it)
  freePowerTier = false; // Training missions hand out powers before their tier
  incomeMul: number[] = []; // per player; AI difficulty handicap (1 = full income)
  zones: Zone[] = []; // commander powers on the map
  zoneId = 1;
  supers = true; // match setting: may superweapons be built
  shots: Shot[] = [];
  traps: Trap[] = []; // oldest first
  trapId = 1;
  wrecks: Wreck[] = [];
  glass: Zone[] = []; // Glass domes standing, refreshed every tick
  fuses: Fuse[] = [];
  domes: Ent[] = []; // Aegis units on the map, refreshed every tick
  relays: Ent[] = []; // Relays on the map, refreshed every tick
  sneaky = false; // is anyone playing a side with hidden units? (skips the checks otherwise)
  // fog of war, per team: what is seen now and what has ever been seen (SIGHT.cell grid). Derived from positions,
  // so it is the same on every client; used to aim powers and by the AI. The haze on screen draws from it too.
  sCols = 0; sRows = 0;
  vis: Uint8Array[] = []; seen: Uint8Array[] = [];
  // weather: spells back to back (tick ranges), drawn from the match seed; wx = the multipliers in force this tick
  seed: number;
  weather: Spell[] = [];
  wxIdx = 0; wxFade = 1; wxWarn = 0;
  wx = { veh: 1, inf: 1, air: 1, sight: 1, range: 1 };
  // day and night: cycle length in ticks (0 = always day) and how deep into the night it is this tick (0..1)
  dayLen = 0; night = 0;

  constructor(public map: MapDef, numPlayers: number, seed: number, names: string[], teams?: number[], sides?: Side[]) {
    this.grid = new Grid(map);
    this.seed = seed;
    this.rng = new Rng(seed);
    this.incomeMul = Array.from({ length: numPlayers }, () => 1);
    this.teams = teams && teams.length === numPlayers ? teams.slice() : Array.from({ length: numPlayers }, (_, i) => i);
    for (let i = 0; i < numPlayers; i++) {
      this.players.push({ id: i, name: names[i] || 'P' + (i + 1), side: sides?.[i] || 'us', supply: RULES.startSupply, power: RULES.startPower, tier: 1, tierProg: 0,
        pop: 0, popCap: SIDES[sides?.[i] || 'us'].popCap ?? RULES.popCap, alive: true, outAt: 0, towers: 0, derricks: 0, pts: 0, hq: 0, salvage: false, salvageProg: 0, camo: false, camoProg: 0, cp: CP.start, pready: {}, loadout: LOADOUT[sides?.[i] || 'us'].slice(), bountyT: 0,
        stats: newStats() });
      if (this.players[i].side === 'ashen') this.sneaky = true;
      const s = map.starts[i];
      const hq = this.spawnBld('hq', i, s.x, s.y, 0, -1, true);
      this.players[i].hq = hq.id;
      const toCentre = map.w / 2 - s.x > 0 ? 1 : -1; // starts sit left or right of centre on every map
      hq.rallyX = s.x + toCentre * 240; hq.rallyY = s.y; // clear of the building ring (slots at 196, none straight ahead)
      // starting army (US: two rifle squads and a scout)
      for (const [kind, dx, dy] of SIDES[this.players[i].side].start) { this.spawnUnit(kind, i, s.x + toCentre * dx, s.y + dy); this.players[i].pop += UNITS[kind].pop; }
    }
    for (const t of map.towers) { const e = this.newEnt('tower', 'tower', -1, t.x, t.y, 1, 30); e.value = t.value; }
    for (const d of map.derricks || []) this.newEnt('derrick', 'derrick', -1, d.x, d.y, 1, 30);
    for (const s of map.sites) this.newEnt('site', 'site', -1, s.x, s.y, 1, 36);
    for (let i = 0; i < 3; i++) this.spawnCrate();
    this.sCols = Math.ceil(map.w / SIGHT.cell); this.sRows = Math.ceil(map.h / SIGHT.cell);
    for (let t = 0; t < Math.max(numPlayers, ...this.teams.map(x => x + 1)); t++) { this.vis.push(new Uint8Array(this.sCols * this.sRows)); this.seen.push(new Uint8Array(this.sCols * this.sRows)); }
    this.updateSight();
  }

  newEnt(type: EntType, kind: string, owner: number, x: number, y: number, hp: number, radius: number): Ent {
    const e: Ent = { id: this.nextId++, type, kind, owner, x, y, hp, maxHp: hp, radius,
      order: { t: 'idle', x, y, target: 0 }, path: [], repath: 0, anchorX: x, anchorY: y,
      cd: 0, kills: 0, vet: 0, abilCd: 0, buffT: 0, rallyT: 0, fx: 1, fy: 0, cargo: [], gar: 0, garHp: 1, garArm: 1, garSight: 1, stunT: 0, dcd: 0, laser: 0, gen: 0, upGen: 0, men: 1, stillT: 0, revealT: 0, lx: x, ly: y, moveT: 0, spot: 0, rig: -1, spent: false, sh: 0, shT: -99999, maker: owner, shMax: 0, broken: 0, slowT: 0, jackT: 0, jackOf: -1,
      maskT: 0, fadeT: 0, overT: 0, mirrorT: 0, clockT: 0, bloodT: 0, dashT: 0, howlT: 0, quakeT: 0, dimT: 0, offT: 0, dieT: 0, decoy: false,
      base: 0, slot: -1, slots: [], built: true, prog: 0, paid: 0, queue: [], prodT: 0, rallyX: x, rallyY: y, lvl: 1, upProg: 0,
      capOwner: -1, capProg: 0, value: 1, taken: 0, lastBy: -1, hitT: -99999, sellT: 0, chg: 0, breachBy: -1, breachEnd: 0, breachEng: 0 };
    this.ents.set(e.id, e);
    return e;
  }

  spawnUnit(kind: string, owner: number, x: number, y: number) {
    const d = UNITS[kind];
    const p = d.cls === 'air' ? { x, y } : this.grid.nearestOpen(x, y);
    const e = this.newEnt('unit', kind, owner, p.x, p.y, d.hp, d.radius);
    e.men = d.men || 1; e.sh = d.shield || 0;
    e.fx = this.map.w / 2 > x ? 1 : -1;
    return e;
  }

  spawnBld(kind: string, owner: number, x: number, y: number, base: number, slot: number, built: boolean) {
    const d = BLDS[kind];
    const { hp, shield } = bldStats(kind, this.players[owner].side);
    const e = this.newEnt('bld', kind, owner, x, y, hp, d.radius);
    e.base = base; e.slot = slot; e.built = built; e.prog = built ? d.time * TICK_HZ : 0;
    e.shMax = shield; if (built) e.sh = shield; // comes up once the building is finished
    if (!built) e.hp = Math.max(1, Math.floor(hp * 0.1));
    if (kind === 'hq' || kind === 'outpost') e.slots = new Array(kind === 'hq' ? RULES.hqSlots : RULES.outpostSlots).fill(0);
    return e;
  }

  spawnCrate(kind: 'crate' | 'power' | 'vehicle' = 'crate') {
    const spots = this.map.crateSpots;
    for (let tries = 0; tries < 6; tries++) {
      const s = spots[this.rng.int(spots.length)];
      let free = true;
      for (const e of this.ents.values()) if (e.type === 'crate' && dist2(e, s) < 100 * 100) { free = false; break; }
      if (free) { const c = this.newEnt('crate', kind, -1, s.x + this.rng.int(60) - 30, s.y + this.rng.int(60) - 30, 1, kind === 'vehicle' ? 16 : 10); c.value = kind === 'crate' ? RULES.crateValue : 0; return; }
    }
  }

  slotPos(base: Ent, i: number) {
    const ring = base.kind === 'hq' ? RING_HQ : RING3;
    const r = base.kind === 'hq' ? 196 : 112; // ring sized so units and tanks still pass between the buildings
    const fy = base.y > this.map.h / 2 ? -1 : 1; // mirror the ring on the lower half so every corner gets the same layout
    return { x: base.x + ring[i][0] * r, y: base.y + ring[i][1] * r * fy };
  }

  get(id: number) { return this.ents.get(id); }
  isEnemy(a: number, b: number) { return a >= 0 && b >= 0 && a !== b && this.teams[a] !== this.teams[b]; }
  isAlly(a: number, b: number) { return a >= 0 && b >= 0 && this.teams[a] === this.teams[b]; }

  // ---------- command application ----------
  apply(cmd: Cmd) {
    const pl = this.players[cmd.player];
    if (!pl || !pl.alive) return;
    const c = cmd.c;
    if (c.t !== 'steer') pl.stats.cmds++;
    const own = (ids: number[]) => ids.map(i => this.get(i)).filter((e): e is Ent => !!e && e.type === 'unit' && e.owner === cmd.player && e.stunT <= 0 && !e.broken);
    switch (c.t) {
      case 'move': case 'amove': {
        const us = own(c.ids);
        for (const u of us) if (u.gar) this.leaveBunker(u, false); // ordered away: climb out first
        const spots = this.formation(us, c.x, c.y);
        us.forEach((u, i) => {
          u.order = { t: c.t, x: spots[i].x, y: spots[i].y, target: 0 };
          u.path = UNITS[u.kind].cls === 'air' ? [spots[i]] : this.grid.findPath(u.x, u.y, spots[i].x, spots[i].y, gaitOf(UNITS[u.kind]));
        });
        break;
      }
      case 'attack': {
        const t = this.get(c.target);
        if (!t || !this.isEnemy(cmd.player, t.owner) || (t.type !== 'unit' && t.type !== 'bld') || this.concealed(t, cmd.player)) return;
        for (const u of own(c.ids)) {
          if (u.gar) { // in a bunker: shoot it from there if it is in range, else climb out and go
            const d = UNITS[u.kind];
            const bk = this.get(u.gar);
            if (bk && this.canHit(d, t) && Math.sqrt(dist2(bk, t)) - t.radius <= d.range + bk.radius) { u.order = { t: 'attack', x: t.x, y: t.y, target: t.id }; continue; }
            this.leaveBunker(u, false);
          }
          if (this.canHit(UNITS[u.kind], t)) { u.order = { t: 'attack', x: t.x, y: t.y, target: t.id }; u.path = []; u.repath = 0; }
          else { u.order = { t: 'amove', x: t.x, y: t.y, target: 0 }; u.path = UNITS[u.kind].cls === 'air' ? [{ x: t.x, y: t.y }] : this.grid.findPath(u.x, u.y, t.x, t.y, gaitOf(UNITS[u.kind])); } // e.g. a sniper sent at a tank: go there, shoot infantry
        }
        break;
      }
      case 'stop':
        for (const u of own(c.ids)) { u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.path = []; u.anchorX = u.x; u.anchorY = u.y; }
        break;
      case 'ability':
        for (const u of own(c.ids)) if (!u.decoy) this.useAbility(u);
        break;
      case 'build': {
        const base = this.get(c.base);
        const d = BLDS[c.kind], cost = d && this.costOf(c.kind, cmd.player);
        if (!base || base.owner !== cmd.player || !base.built || !d || c.kind === 'hq' || c.kind === 'outpost' || FIELD[c.kind]) return;
        if (c.slot < 0 || c.slot >= base.slots.length || base.slots[c.slot]) return;
        if (d.tier > pl.tier || pl.supply < cost.s || pl.power < cost.p) return;
        if (c.kind === 'super' && !this.supers) return;
        if (d.max && this.countBlds(cmd.player, c.kind) >= d.max) return;
        pl.supply -= cost.s; pl.power -= cost.p;
        const p = this.slotPos(base, c.slot);
        const b = this.spawnBld(c.kind, cmd.player, p.x, p.y, base.id, c.slot, false);
        base.slots[c.slot] = b.id; if (d.more) b.paid = cost.s;
        if (c.kind === 'super') this.events.push({ t: 'super', owner: cmd.player, x: b.x, y: b.y, kind: pl.side, cls: 'start' });
        break;
      }
      case 'train': {
        const b = this.get(c.bld); const d = UNITS[c.kind];
        if (!b || b.owner !== cmd.player || !b.built || !d || !trainsOf(b.kind, pl.side)?.includes(c.kind)) return;
        if (d.tier > pl.tier || pl.supply < d.s || pl.power < d.p || b.queue.length >= 5) return;
        if (pl.pop + d.pop > pl.popCap) return;
        if (d.unique && this.countUnits(cmd.player, c.kind, true) > 0) return;
        pl.supply -= d.s; pl.power -= d.p; pl.pop += d.pop;
        b.queue.push(c.kind);
        break;
      }
      case 'cancel': {
        const b = this.get(c.bld);
        if (!b || b.owner !== cmd.player || FIELD[b.kind]) return; // bunkers cannot be cancelled or sold
        if (!b.built) { const d = this.worthOf(b); pl.supply += d.s; pl.power += d.p; this.removeEnt(b, false); return; }
        const k = b.queue.pop();
        if (k) { const d = UNITS[k]; pl.supply += d.s; pl.power += d.p; pl.pop -= d.pop; if (!b.queue.length) b.prodT = 0; }
        break;
      }
      case 'tier': {
        const base = this.get(c.base);
        if (!base || base.id !== pl.hq || pl.tierProg > 0 || pl.tier >= 3) return;
        const t = TIERS[pl.tier + 1]!;
        if (pl.supply < t.s || pl.power < t.p) return;
        pl.supply -= t.s; pl.power -= t.p; pl.tierProg = 1;
        break;
      }
      case 'outpost': {
        const s = this.get(c.site);
        const d = this.costOf('outpost', cmd.player);
        if (!s || s.type !== 'site' || s.taken) return;
        if (pl.supply < d.s) return;
        let near = false;
        for (const e of this.ents.values()) if (e.type === 'unit' && e.owner === cmd.player && dist2(e, s) < RULES.outpostRange * RULES.outpostRange) { near = true; break; }
        if (!near) return;
        pl.supply -= d.s;
        const b = this.spawnBld('outpost', cmd.player, s.x, s.y, 0, -1, false);
        b.rallyX = s.x + (this.map.w / 2 > s.x ? 130 : -130); b.rallyY = s.y;
        s.taken = b.id;
        break;
      }
      case 'surrender': {
        // works for 1v1, FFA and teams: your command base falls, the rest of the match goes on
        const hq = this.get(pl.hq);
        if (hq) { hq.hp = 0; hq.lastBy = -1; }
        this.surrendered = pl.name;
        break;
      }
      case 'sell': {
        const b = this.get(c.bld);
        if (!b || b.type !== 'bld' || b.owner !== cmd.player || b.kind === 'hq' || FIELD[b.kind] || b.sellT > 0 || b.dieT > 0) return; // bunkers and trenches stay until destroyed; what a power put down is not worth anything
        if (!b.built) { const d = this.worthOf(b); pl.supply += d.s; pl.power += d.p; this.removeEnt(b, false); return; } // unfinished: full refund
        if (this.tick - b.hitT < RULES.sellHitLock) return;
        if (b.slots.some(s => s)) return; // an outpost must be empty first
        b.sellT = RULES.sellTime;
        break;
      }
      case 'research': {
        const base = this.get(c.base);
        if (c.kind === 'camo') {
          const R = SNIPER.camo;
          if (!base || base.type !== 'bld' || base.kind !== 'barracks' || base.owner !== cmd.player || !base.built || pl.camo || pl.camoProg > 0 || !trainsOf('barracks', pl.side)!.includes('sniper')) return;
          if (pl.tier < R.tier || pl.supply < R.s || pl.power < R.p) return;
          pl.supply -= R.s; pl.power -= R.p; pl.camoProg = 1;
          return;
        }
        if (!base || base.id !== pl.hq || c.kind !== 'salvage' || pl.salvage || pl.salvageProg > 0) return;
        if (pl.tier < SALVAGE.tier || pl.supply < SALVAGE.s || pl.power < SALVAGE.p) return;
        pl.supply -= SALVAGE.s; pl.power -= SALVAGE.p; pl.salvageProg = 1;
        break;
      }
      case 'upgrade': {
        const b = this.get(c.bld);
        if (!b || (b.type !== 'bld' && b.type !== 'tower') || b.owner !== cmd.player || !b.built || b.sellT > 0 || b.upProg > 0 || b.dieT > 0) return;
        const gen = b.type === 'tower' && c.gen === true;
        const nx = gen ? this.nextGen(b) : this.nextLevel(b);
        if (!nx || pl.tier < nx.tier || pl.supply < nx.s || pl.power < nx.p) return;
        pl.supply -= nx.s; pl.power -= nx.p; b.upProg = 1; b.upGen = gen ? 1 : 0;
        break;
      }
      case 'loadout':
        if (this.tick <= LOADOUT_UNTIL && pl.stats.powers === 0) pl.loadout = loadoutOf(pl.side, c.kinds);
        break;
      case 'power': {
        const d = POWERS[c.kind] && powerOf(pl.side, c.kind);
        if (!d || !powersFor(pl.side).includes(c.kind) || !pl.loadout.includes(c.kind) || !this.canAim(cmd.player, c.kind, c.x, c.y)) return;
        if ((pl.tier < d.tier && !this.freePowerTier) || pl.cp < d.cost || (pl.pready[c.kind] || 0) > this.tick) return;
        pl.cp -= d.cost; pl.pready[c.kind] = this.tick + sec(d.cd); pl.stats.powers++; pl.stats.pw[c.kind] = (pl.stats.pw[c.kind] || 0) + 1;
        const dir = DIR8[((c.dir | 0) % 8 + 8) % 8];
        this.zones.push({ id: this.zoneId++, kind: c.kind, owner: cmd.player, x: c.x, y: c.y, r: d.r, dx: dir[0], dy: dir[1],
          start: this.tick + sec(d.delay), end: this.tick + sec(d.delay) + sec(d.dur), n: 0 });
        this.events.push({ t: 'power', owner: cmd.player, x: c.x, y: c.y, kind: c.kind });
        if (c.kind === 'flare' || c.kind === 'spy') this.updateSight();
        break;
      }
      case 'super': {
        const b = this.superOf(cmd.player), d = SUPERS[pl.side];
        if (!b || !b.built || b.chg > 0 || b.sellT > 0 || c.pts.length !== (d.aim === 'rods' ? SUPER_FX.rods : 1) || !c.pts.every(p => this.canStrike(cmd.player, p.x, p.y))) return;
        const p = c.pts[0], dir = DIR8[((c.dir | 0) % 8 + 8) % 8];
        b.chg = SUPER.again; b.taken = 1;
        this.shots.push({ id: this.zoneId++, side: pl.side, owner: cmd.player, pts: c.pts.map(q => ({ x: q.x, y: q.y })), x: p.x, y: p.y, r: d.r, dx: dir[0], dy: dir[1], tx: p.x, ty: p.y, ox: b.x, oy: b.y,
          start: this.tick + SUPER.delay, end: this.tick + SUPER.delay + sec(d.dur), n: 0, v: 0, hq: [] });
        this.events.push({ t: 'super', owner: cmd.player, x: p.x, y: p.y, x2: d.r, kind: pl.side, cls: 'aim' });
        break;
      }
      case 'steer':
        for (const s of this.shots) if (s.owner === cmd.player && s.side === 'veil') { s.tx = Math.max(0, Math.min(this.map.w, c.x)); s.ty = Math.max(0, Math.min(this.map.h, c.y)); }
        break;
      case 'load': { // into an APC, or into a finished bunker
        const apc = this.get(c.apc);
        if (!apc || apc.owner !== cmd.player) return;
        const isApc = apc.type === 'unit' && !!UNITS[apc.kind].seats, isBunker = apc.type === 'bld' && !!FIELD[apc.kind] && apc.built;
        if (!isApc && !isBunker) return;
        for (const u of own(c.ids)) if (UNITS[u.kind].cls === 'inf' && u.gar !== apc.id && !u.decoy) {
          if (u.gar) this.leaveBunker(u, false);
          u.order = { t: 'load', x: apc.x, y: apc.y, target: apc.id }; u.path = []; u.repath = 0;
        }
        break;
      }
      case 'unload':
        for (const u of own(c.ids)) if (UNITS[u.kind].seats) this.unload(u);
        for (const id of c.ids) { const b = this.get(id); if (b && b.type === 'bld' && FIELD[b.kind] && b.owner === cmd.player) this.emptyBunker(b); }
        break;
      case 'bunker': {
        const apc = this.get(c.apc);
        if (!apc || apc.type !== 'unit' || !UNITS[apc.kind].field || apc.owner !== cmd.player || apc.stunT > 0) return;
        if (!(c.x >= 0 && c.y >= 0 && c.x <= this.map.w && c.y <= this.map.h)) return;
        if (apc.gar) this.leaveBunker(apc, false); // Sappers sheltering in a trench climb out first
        apc.order = { t: 'build', x: c.x, y: c.y, target: 0 };
        apc.path = this.grid.findPath(apc.x, apc.y, c.x, c.y, UNITS[apc.kind].cls === 'inf'); apc.repath = 0;
        break;
      }
      case 'rally': {
        const base = this.get(c.base);
        if (!base || base.owner !== cmd.player) return;
        base.rallyX = c.x; base.rallyY = c.y;
        break;
      }
    }
  }

  // what a building costs this player (the Ashen build cheaper)
  costOf(kind: string, pid: number) { return bldCost(kind, this.players[pid].side, BLDS[kind].more ? this.countBlds(pid, kind) : 0); }
  // what was paid for a building that stands
  worthOf(b: Ent) { const c = bldCost(b.kind, this.players[b.owner].side); return b.paid ? { s: b.paid, p: c.p } : c; }

  formation(us: Ent[], x: number, y: number) {
    const n = us.length; const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
    const sp = 34;
    const out: { x: number; y: number }[] = [];
    // sort so the order is deterministic, then place in a square around the point
    for (let i = 0; i < n; i++) {
      const cx = (i % cols) - (cols - 1) / 2, cy = Math.floor(i / cols) - (Math.ceil(n / cols) - 1) / 2;
      const p = { x: x + cx * sp, y: y + cy * sp };
      const air = UNITS[us[i].kind].cls === 'air';
      out.push(air ? p : this.grid.nearestOpen(p.x, p.y, UNITS[us[i].kind].hover ? 'hover' : false));
    }
    return out;
  }

  countUnits(owner: number, kind: string, includeQueued: boolean) {
    let n = 0;
    for (const e of this.ents.values()) {
      if (e.owner !== owner || e.decoy) continue;
      if (e.type === 'unit' && e.kind === kind) n++;
      if (includeQueued && e.type === 'bld') n += e.queue.filter(k => k === kind).length;
    }
    return n;
  }

  // squads: one soldier falls each time health drops past another 1/men of the full; the dead stay dead
  squadLoss(e: Ent) {
    const full = e.type === 'unit' ? UNITS[e.kind].men || 1 : 1;
    while (e.men > 1 && e.hp <= e.maxHp * (e.men - 1) / full) e.men--;
  }
  // most health a thing can be healed to: a squad that lost soldiers only heals up to the share the survivors carry
  hpCap(e: Ent) {
    if (e.type === 'unit' && UNITS[e.kind].android) return e.maxHp; // androids put their fallen back together
    const full = e.type === 'unit' ? UNITS[e.kind].men || 1 : 1;
    return e.men < full ? e.maxHp * e.men / full : e.maxHp;
  }

  // how much each rank adds for this player's side
  rankBonus(owner: number) { const pl = this.players[owner]; return (pl && SIDES[pl.side].rankBonus) ?? RANKS.bonus; }
  // ranks: Private 0, Sergeant 1, Major 2, General 3 (bonuses in RANKS, applied in damageFrom, hurt and stepToward)
  setRank(u: Ent, rank: number) {
    const r = Math.min(3, rank);
    if (r <= u.vet) return;
    u.vet = r; u.kills = Math.max(u.kills, RULES.vetKills[r - 1]);
    this.events.push({ t: 'rank', owner: u.owner, x: u.x, y: u.y, kind: RANKS.names[r] });
  }
  // ticks a factory needs to train one unit (Level 2+ trains faster)
  trainTicks(b: Ent, kind: string) {
    const t = sec(UNITS[kind].time), d = Math.min(DERRICK.buildMax, b.owner >= 0 ? this.players[b.owner].derricks : 0);
    const f = d ? 1 / (1 + DERRICK.build * d) : 1; // each derrick held trains 5% faster
    return Math.floor(t * (b.lvl >= 2 && b.kind !== 'hq' ? FACTORY.trainMul : 1) * f);
  }
  // the next upgrade step of a factory, supply pad, turret, Command base gun or mast laser (undefined = top level or none)
  nextLevel(b: Ent) {
    if (b.type === 'tower') return b.owner >= 0 ? LASER.levels[b.laser] : undefined;
    const l = FACTORY_LEVELS[b.kind] || BLD_LEVELS[b.kind]; return l ? l[b.lvl - 1] : undefined;
  }
  // the next generator step of a mast (undefined = Level 3 or not held)
  nextGen(t: Ent) { return t.type === 'tower' && t.owner >= 0 ? GENERATOR.levels[t.gen] : undefined; }
  // the upgrade in progress on b (laser or generator for a mast)
  upInProgress(b: Ent) { return b.type === 'tower' && b.upGen ? this.nextGen(b) : this.nextLevel(b); }
  // power a mast makes per second for its owner: generator level, less what its laser draws
  // buildings of this kind the player owns, finished or still going up
  countBlds(pid: number, kind: string) { let n = 0; for (const e of this.ents.values()) if (e.type === 'bld' && e.owner === pid && e.kind === kind) n++; return n; }
  mastPower(t: Ent) { return t.offT > 0 ? 0 : Math.max(0, RULES.towerPower * GENERATOR.mul[t.gen] - (t.laser ? LASER.levels[t.laser - 1].drain : 0)) * t.value; }
  // a building's gun with its upgrade applied
  gunOf(b: Ent) {
    const g = BLDS[b.kind].gun; if (!g) return undefined;
    if (b.lvl >= 2 && BLD_LEVELS[b.kind]) return { dmg: g.dmg * BLD_UP.gunDmg, range: g.range + BLD_UP.gunRange, cd: g.cd };
    return g;
  }

  useAbility(u: Ent) {
    const d = UNITS[u.kind];
    if (u.abilCd > 0) return;
    const a = d.ability;
    if (a.kind === 'unload') { this.unload(u); u.moveT = 0; return; }
    if (a.kind === 'trap') { this.setTrap(u, false); return; }
    if (this.driftAbility(u, d)) { u.abilCd = sec(a.cd); this.events.push({ t: 'ability', owner: u.owner, x: u.x, y: u.y, kind: u.kind }); return; }
    if (this.androidAbility(u, d)) { u.abilCd = sec(a.cd); this.events.push({ t: 'ability', owner: u.owner, x: u.x, y: u.y, kind: u.kind }); return; }
    if (a.kind === 'rebuild' || a.kind === 'override') return;
    if (a.kind === 'recharge' || a.kind === 'blink' || a.kind === 'sweep' || a.kind === 'shield') return; // nothing to use it on: not wasted
    if (a.kind === 'detonate') { this.splash(u, u.x, u.y, d.aoe!, d.dmg, false); u.spent = true; u.hp = 0; return; }
    if (a.kind === 'aimed') { // only with an enemy it can hit in range, so the cooldown is not wasted
      if (!this.acquire(u.x, u.y, u.owner, d.range, d)) return;
      u.buffT = sec(a.dur);
      u.abilCd = sec(a.cd);
      this.events.push({ t: 'ability', owner: u.owner, x: u.x, y: u.y, kind: u.kind });
      return;
    }
    if (a.kind === 'grenade') {
      let best: Ent | null = null, bd = 220 * 220;
      for (const e of this.ents.values()) if ((e.type === 'unit' || e.type === 'bld') && this.isEnemy(u.owner, e.owner) && !(e.type === 'unit' && UNITS[e.kind].cls === 'air')) {
        const dd = dist2(u, e); if (dd < bd) { bd = dd; best = e; }
      }
      if (!best) return;
      this.events.push({ t: 'shot', owner: u.owner, x: u.x, y: u.y, x2: best.x, y2: best.y, cls: 'grenade', kind: u.kind });
      this.splash(u, best.x, best.y, 60, 65, false);
    } else if (a.kind === 'heal') {
      let best: Ent | null = null, bd = 180 * 180;
      for (const e of this.ents.values()) if ((e.type === 'unit' || e.type === 'bld') && e.owner === u.owner && e.hp < this.hpCap(e) && e.built) {
        const dd = dist2(u, e); if (dd < bd) { bd = dd; best = e; }
      }
      if (!best) return;
      best.hp = Math.min(this.hpCap(best), best.hp + 160);
      this.events.push({ t: 'heal', owner: u.owner, x: best.x, y: best.y });
    } else {
      u.buffT = sec(a.dur);
    }
    u.abilCd = sec(a.cd);
    this.events.push({ t: 'ability', owner: u.owner, x: u.x, y: u.y, kind: u.kind });
  }

  // the aliens' special moves that act at once; false = not one of them, or nothing to use it on
  driftAbility(u: Ent, d: UnitDef): boolean {
    const full = (e: Ent) => UNITS[e.kind].shield || 0;
    switch (d.ability.kind) {
      case 'shield': if (u.sh >= full(u)) return false; u.sh = full(u); return true;
      case 'recharge': { // the ally in reach with the most shield missing; with none, patch up the nearest hurt one
        let best: Ent | null = null, most = 0;
        for (const e of this.ents.values()) if (e.type === 'unit' && e.owner === u.owner && e !== u && dist2(u, e) <= DRIFT.recharge * DRIFT.recharge && full(e) - e.sh > most) { most = full(e) - e.sh; best = e; }
        if (best) best.sh = full(best);
        else {
          let bd = DRIFT.recharge * DRIFT.recharge;
          for (const e of this.ents.values()) if ((e.type === 'unit' || e.type === 'bld') && e.owner === u.owner && e.built && e.hp < this.hpCap(e) && dist2(u, e) < bd) { bd = dist2(u, e); best = e; }
          if (!best) return false;
          best.hp = Math.min(this.hpCap(best), best.hp + 160);
        }
        this.events.push({ t: 'heal', owner: u.owner, x: best.x, y: best.y });
        return true;
      }
      case 'blink': { // jumps the way it is going (or facing), as far as there is ground to land on
        const wp = u.order.t !== 'idle' && u.path.length ? u.path[0] : null, dx = wp ? wp.x - u.x : u.fx, dy = wp ? wp.y - u.y : u.fy, l = Math.sqrt(dx * dx + dy * dy);
        if (l < 0.001) return false;
        for (let r = wp ? Math.min(DRIFT.blink, Math.max(l, 60)) : DRIFT.blink; r >= 60; r -= 15) {
          const x = u.x + dx / l * r, y = u.y + dy / l * r;
          if (this.grid.isBlockedAt(x, y, 'hover') || this.grid.levelAt(x, y) !== this.grid.levelAt(u.x, u.y)) continue;
          if ([...this.ents.values()].some(e => e.type === 'bld' && dist2(e, { x, y }) < (e.radius + u.radius) * (e.radius + u.radius))) continue;
          this.events.push({ t: 'blink', owner: u.owner, x: u.x, y: u.y, x2: x, y2: y });
          u.x = x; u.y = y; u.repath = 0;
          if (u.order.t === 'move' || u.order.t === 'amove') u.path = this.grid.findPath(x, y, u.order.x, u.order.y, 'hover'); else { u.path = []; if (u.order.t === 'idle') { u.anchorX = x; u.anchorY = y; } }
          return true;
        }
        return false;
      }
      case 'sweep': { // the beam runs along the ground from its feet through the nearest enemy: everything on the strip is hit
        const t = this.acquire(u.x, u.y, u.owner, d.range, d); if (!t) return false;
        const W = DRIFT.sweep, l = Math.sqrt(dist2(u, t)) || 1, dx = (t.x - u.x) / l, dy = (t.y - u.y) / l;
        u.fx = dx; u.fy = dy;
        this.events.push({ t: 'sweep', owner: u.owner, x: u.x, y: u.y, x2: u.x + dx * W.len, y2: u.y + dy * W.len });
        for (const e of this.ents.values()) {
          if ((e.type !== 'unit' && e.type !== 'bld') || !this.isEnemy(u.owner, e.owner) || e.hp <= 0) continue;
          const rx = e.x - u.x, ry = e.y - u.y, along = rx * dx + ry * dy, off = rx * dy - ry * dx, h = W.half + e.radius;
          if (along > 0 && along <= W.len + e.radius && off <= h && off >= -h) this.hurt(e, this.damageFrom(u, e) * W.mul, u, u.owner, true);
        }
        return true;
      }
    }
    return false;
  }
  // ---------- the Recast ----------
  // does this unit fall to pieces at zero health (and stand up again) instead of dying?
  comesBack(e: Ent) { const d = UNITS[e.kind]; return e.type === 'unit' && !!d.android && d.cls !== 'air' && !d.unique && !e.broken && !e.spent; }
  fallApart(u: Ent) {
    u.broken = UNITS[u.kind].cls === 'inf' ? ANDROID.inf : ANDROID.veh;
    u.hp = u.maxHp * ANDROID.pieces; u.buffT = 0; u.stunT = 0; u.slowT = 0;
    u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.path = []; u.anchorX = u.x; u.anchorY = u.y;
    this.events.push({ t: 'broken', owner: u.owner, x: u.x, y: u.y, kind: u.kind, id: u.id });
  }
  standUp(u: Ent) { // the whole squad is back on its feet, badly damaged
    u.broken = 0; u.hp = u.maxHp * ANDROID.back; u.men = UNITS[u.kind].men || 1; u.cd = UNITS[u.kind].cd;
    this.events.push({ t: 'rebuilt', owner: u.owner, x: u.x, y: u.y, kind: u.kind, id: u.id });
  }
  // how far a Relay reaches right now
  relayR(e: Ent) { return UNITS[e.kind].relay! * (e.buffT > 0 ? ANDROID.boost : 1); }
  brokenStep(u: Ent) {
    if (u.cargo.length) { const ps = u.cargo; u.cargo = []; this.dropOff(u, ps); for (const p of ps) { p.hp = Math.max(1, p.hp - p.maxHp * APC.ejectDmg); this.squadLoss(p); } } // passengers are thrown out hurt
    let n = 1;
    for (const r of this.relays) if (r.hp > 0 && !r.broken && this.isAlly(r.owner, u.owner) && dist2(r, u) <= this.relayR(r) * this.relayR(r)) { n = ANDROID.relay; break; }
    u.broken = Math.max(0, u.broken - n);
    if (!u.broken) this.standUp(u);
  }
  // health and fallen squad members come back, `rate` of full health a second
  selfRepair(u: Ent, rate: number) {
    if (u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * rate / TICK_HZ);
    const full = UNITS[u.kind].men || 1;
    if (u.men < full) u.men = Math.max(u.men, Math.min(full, Math.ceil(full * u.hp / u.maxHp)));
  }
  // the special moves that act at once; false = not one of them, or nothing to use it on
  androidAbility(u: Ent, d: UnitDef): boolean {
    let best: Ent | null = null;
    if (d.ability.kind === 'rebuild') { // the broken unit in reach that is worth the most
      let most = 0;
      for (const e of this.ents.values()) if (e.type === 'unit' && e.broken && e.owner === u.owner && e.hp > 0 && dist2(u, e) <= ANDROID.rebuild * ANDROID.rebuild && UNITS[e.kind].s > most) { most = UNITS[e.kind].s; best = e; }
      if (!best) return false;
      this.standUp(best);
      this.events.push({ t: 'heal', owner: u.owner, x: best.x, y: best.y });
      return true;
    }
    if (d.ability.kind === 'override') { // the nearest enemy vehicle it can see; never a super unit
      let bd = 1e18;
      for (const e of this.ents.values()) {
        if (!this.canTake(e, u.owner)) continue;
        const r = ANDROID.override + e.radius, d2 = dist2(u, e);
        if (d2 > r * r || d2 >= bd || !this.canSee(u.owner, e) || (this.hiding() && this.screened(e, u.owner, u.x, u.y))) continue;
        bd = d2; best = e;
      }
      if (!best) return false;
      this.takeOver(best, u.owner, u.x, u.y);
      return true;
    }
    return false;
  }
  canTake(e: Ent, by: number) { return e.type === 'unit' && !e.decoy && this.isEnemy(by, e.owner) && e.hp > 0 && !e.broken && !e.jackT && UNITS[e.kind].cls === 'veh' && !UNITS[e.kind].unique; }
  // a vehicle changes hands for a while; x, y: where the signal comes from
  takeOver(e: Ent, to: number, x: number, y: number) {
    const prev = e.owner;
    e.jackOf = prev; e.jackT = ANDROID.overrideT; this.handOver(e, to);
    this.events.push({ t: 'override', owner: to, prev, x: e.x, y: e.y, x2: x, y2: y, id: e.id, kind: e.kind });
  }
  handOver(e: Ent, to: number) { e.owner = to; e.order = { t: 'idle', x: e.x, y: e.y, target: 0 }; e.path = []; e.anchorX = e.x; e.anchorY = e.y; }
  // the Cipher's hold on a vehicle ends
  giveBack(e: Ent) {
    const from = e.owner; e.jackT = 0; this.handOver(e, e.jackOf); e.jackOf = -1;
    if (!this.players[e.owner].alive) e.hp = 0;
    this.events.push({ t: 'override', owner: e.owner, prev: from, x: e.x, y: e.y, id: e.id, kind: 'back' });
  }

  // shields: come back once left alone. Collects the domes for this tick.
  shieldStep(units: Ent[]) {
    this.domes = []; this.relays = []; this.glass = this.zones.filter(z => z.kind === 'dome' && this.tick >= z.start && z.n < SIDE_POWER.dome);
    for (const u of units) {
      const d = UNITS[u.kind]; if (u.decoy) continue; if (d.relay) this.relays.push(u); if (!d.shield || u.hp <= 0) continue;
      const R = d.dome ? DOME : SHIELD, S = this.players[u.owner].side === 'shards' ? RACE_SKILL.shards : null;
      const delay = !S ? R.delay : d.dome ? S.domeDelay : S.delay, rate = S ? S.rate : R.rate;
      if (u.sh < d.shield && this.tick - u.shT > delay) u.sh = Math.min(d.shield, u.sh + d.shield * rate / TICK_HZ);
      if (u.overT > 0 && --u.overT === 0) u.sh = Math.min(u.sh, d.shield);
      if (d.dome) this.domes.push(u);
    }
  }
  // alive in the sense that an Elder can drain it: soldiers and dogs, whatever shelter they are in, never androids
  organic(t: Ent) { return t.type === 'unit' && UNITS[t.kind].cls === 'inf' && !UNITS[t.kind].android; }
  // the Elders' native skill: dmg is what got through to t's health
  drain(by: Ent, t: Ent, dmg: number) {
    if (by.type !== 'unit' || by.hp <= 0 || this.players[by.owner].side !== 'elders' || !this.organic(t)) return;
    const got = Math.min(this.hpCap(by) - by.hp, Math.min(dmg, t.hp) * RACE_SKILL.drain * (by.bloodT > 0 ? SIDE_POWER.blood : 1));
    if (got <= 0) return;
    by.hp += got;
    this.events.push({ t: 'drain', owner: by.owner, x: t.x, y: t.y, x2: by.x, y2: by.y, id: by.id, kind: by.kind });
  }
  // the same for a building: no dome, and explosions get no discount
  soakBld(b: Ent, dmg: number): number {
    b.shT = this.tick; if (b.sh <= 0) return dmg;
    const a = Math.min(b.sh, dmg); b.sh -= a;
    if (b.sh <= 0.001) { b.sh = 0; this.events.push({ t: 'shieldDown', owner: b.owner, x: b.x, y: b.y, id: b.id, kind: b.kind }); }
    return dmg - a;
  }
  // what is left of a hit on unit t after the dome over it and its own shield
  soak(t: Ent, dmg: number, by: Ent | null, blast: boolean): number {
    const d = UNITS[t.kind], k = blast ? SHIELD.blast : 1;
    for (const z of this.glass) { // a Glass dome over it takes the hit first, unless the shooter stands inside too
      if (z.n >= SIDE_POWER.dome || !this.isAlly(z.owner, t.owner) || dist2(z, t) > z.r * z.r || (by && dist2(z, by) <= z.r * z.r)) continue;
      const a = Math.min(SIDE_POWER.dome - z.n, dmg); z.n += a; dmg -= a;
      this.events.push({ t: 'dome', owner: z.owner, x: t.x, y: t.y, x2: z.x, y2: z.y, id: 0, kind: 'glass' });
      if (dmg <= 0) return 0;
    }
    if (!d.dome) for (const g of this.domes) { // two domes: the older one takes it
      const r = UNITS[g.kind].dome!;
      if (g.hp <= 0 || g.sh <= 0 || !this.isAlly(g.owner, t.owner) || dist2(g, t) > r * r || (by && dist2(g, by) <= r * r)) continue;
      const m = g.buffT > 0 ? DOME.brace : 1, a = Math.min(g.sh / m, dmg);
      g.sh = Math.max(0, g.sh - a * m); g.shT = this.tick; dmg -= a;
      this.events.push({ t: g.sh > 0 ? 'dome' : 'shieldDown', owner: g.owner, x: t.x, y: t.y, x2: g.x, y2: g.y, id: g.id, kind: g.kind });
      if (dmg <= 0) return 0;
    }
    if (d.shield && !d.dome) {
      t.shT = this.tick;
      if (t.sh > 0) {
        const a = Math.min(t.sh / k, dmg); t.sh = Math.max(0, t.sh - a * k); dmg -= a;
        if (t.sh <= 0.001) { t.sh = 0; this.events.push({ t: 'shieldDown', owner: t.owner, x: t.x, y: t.y, id: t.id, kind: t.kind }); }
      }
    }
    return dmg;
  }

  // ---------- combat helpers ----------
  canHit(attacker: UnitDef | null, t: Ent) {
    if (attacker && attacker.hits) return t.type === 'unit' && attacker.hits.includes(UNITS[t.kind].cls);
    if (t.type === 'unit' && UNITS[t.kind].cls === 'air') return !attacker || !attacker.noAir;
    return true;
  }

  damageFrom(u: Ent, t: Ent) {
    const d = UNITS[u.kind];
    let dmg = d.dmg * (1 + u.vet * this.rankBonus(u.owner));
    if (d.men && u.men < d.men) dmg = dmg * u.men / d.men; // fewer soldiers, fewer guns
    if (u.buffT > 0 && d.ability.kind === 'dmg') dmg *= 1.5;
    if (u.rallyT > 0) dmg *= SIDE_POWER.rallyDmg;
    if (u.howlT > 0) dmg *= SIDE_POWER.howl;
    if (u.buffT > 0 && d.ability.kind === 'aimed') dmg *= d.ability.mul ?? SNIPER.aimedMul;
    if (t.type === 'unit') {
      const tc: Cls = UNITS[t.kind].cls;
      if (d.bonus && d.bonus[t.kind]) dmg *= d.bonus[t.kind];
      if (d.crowd && this.crowded(t)) dmg *= d.crowd;
      const rs = UNITS[t.kind].resist; if (rs && rs[u.kind]) dmg *= rs[u.kind];
      if (d.strong.includes(tc)) dmg *= RULES.counterMul;
      if (d.weak.includes(tc)) dmg *= RULES.counteredMul;
      if (t.buffT > 0 && (UNITS[t.kind].ability.kind === 'armor' || UNITS[t.kind].ability.kind === 'lock')) dmg *= 0.5;
    } else if (d.vsBld) dmg *= d.vsBld;
    if (this.higher(u, t)) dmg *= HEIGHT.dmg;
    return dmg;
  }
  // high ground: the level (0 low, 1 high, 2 summit) a unit or building stands on; air units are always -1 (no edge either way)
  levelOf(e: Ent) { return e.type === 'unit' && UNITS[e.kind].cls === 'air' ? -1 : this.grid.levelAt(e.x, e.y); }
  // a shooter on higher ground than its target: +15% damage and range
  higher(a: Ent, t: Ent) { if (!this.grid.hgt) return false; const la = this.levelOf(a), lt = this.levelOf(t); return la > 0 && lt >= 0 && la > lt; }
  hiRange(a: Ent, t: Ent) { return this.higher(a, t) ? HEIGHT.range : 1; }
  upHigh(e: Ent) { return !!this.grid.hgt && this.levelOf(e) > 0; }

  hurt(t: Ent, dmg: number, by: Ent | null, byOwner = by ? by.owner : -1, blast = false) {
    if (t.type === 'unit' && t.vet > 0) dmg = dmg / (1 + t.vet * this.rankBonus(t.owner)); // rank armour
    if (t.stunT > 0 && t.type === 'unit' && UNITS[t.kind].captures) dmg *= CAPTURE.stunDmgMul; // stunned: vulnerable
    if (t.gar) dmg /= t.garArm; // in a bunker: +100% armour
    if (t.hp <= 0) return;
    if (t.broken && blast) dmg *= ANDROID.blast;
    const hit = dmg;
    if (t.type === 'unit' && (UNITS[t.kind].shield || this.domes.length || this.glass.length)) dmg = this.soak(t, dmg, by, blast);
    else if (t.shMax) dmg = this.soakBld(t, dmg);
    const dealt = Math.min(hit, t.hp + (hit - dmg)); // damage soaked up by a shield counts as dealt
    if (by) this.drain(by, t, dmg);
    if (t.mirrorT > 0 && by && by.type === 'unit' && by.hp > 0) this.hurt(by, dealt * SIDE_POWER.mirror, null, t.owner); // (nobody fires that shot, so it never bounces twice)
    t.hp -= dmg;
    if (t.hp <= 0 && this.comesBack(t)) this.fallApart(t); // not dead yet
    else if (!t.broken) this.squadLoss(t);
    t.hitT = this.tick;
    if (t.type === 'unit' && UNITS[t.kind].disguised) t.revealT = DISGUISE.back; // the disguise is blown
    if (byOwner >= 0) t.lastBy = byOwner;
    if (by && by.type === 'unit' && byOwner >= 0) {
      const st = this.players[byOwner].stats; st.dmg += dealt;
      if (t.type === 'unit' && UNITS[by.kind].strong.includes(UNITS[t.kind].cls)) st.dmgCounter += dealt;
    }
    if (t.type === 'bld') this.events.push({ t: 'attacked', owner: t.owner, x: t.x, y: t.y });
    if (t.hp <= 0 && !t.decoy && by && by.type === 'unit') {
      by.kills++;
      const v = RULES.vetKills.filter(k => by.kills >= k).length;
      if (v > by.vet) this.setRank(by, v);
    }
    if (t.hp <= 0 && !t.decoy && by && by.owner >= 0 && t.type === 'unit') this.players[by.owner].stats.kills++;
  }

  splash(src: Ent, x: number, y: number, r: number, dmg: number, airToo: boolean) {
    this.events.push({ t: 'boom', owner: src.owner, x, y, x2: r });
    this.clearTraps(src.owner, x, y, r);
    for (const e of this.ents.values()) {
      if ((e.type !== 'unit' && e.type !== 'bld') || !this.isEnemy(src.owner, e.owner)) continue;
      if (!airToo && e.type === 'unit' && UNITS[e.kind].cls === 'air') continue;
      const rr = r + e.radius;
      if (dist2(e, { x, y }) <= rr * rr) {
        let d = dmg;
        if (src.type === 'unit') { d = this.damageFrom(src, e) * (dmg / UNITS[src.kind].dmg); }
        this.hurt(e, d, src, src.owner, true);
      }
    }
  }

  acquire(x: number, y: number, owner: number, range: number, def: UnitDef | null): Ent | null {
    let best: Ent | null = null, bd = range * range, bestPri = 9;
    for (const e of this.ents.values()) {
      if ((e.type !== 'unit' && e.type !== 'bld') || !this.isEnemy(owner, e.owner) || e.hp <= 0) continue;
      if (!this.canHit(def, e)) continue;
      if (this.hiding() && this.screened(e, owner, x, y)) continue;
      const r = range + e.radius;
      const dd = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      if (dd > r * r) continue;
      const pri = e.broken ? 0.5 : e.type === 'unit' ? (def && def.bonus && def.bonus[e.kind] && def.hits ? -1 : 0) : 1; // prefer units over buildings (a sniper: engineers first), and whole units over pieces
      if (pri < bestPri || (pri === bestPri && dd < bd)) { bestPri = pri; bd = dd; best = e; }
    }
    return best;
  }

  // up to n enemies in u's range besides `not`: whole units first, nearest first
  targets(u: Ent, d: UnitDef, n: number, not: Ent) {
    const out: { e: Ent; k: number }[] = [];
    for (const e of this.ents.values()) {
      if ((e.type !== 'unit' && e.type !== 'bld') || e === not || e.hp <= 0 || !this.isEnemy(u.owner, e.owner) || !this.canHit(d, e)) continue;
      const dd = Math.sqrt(dist2(u, e)) - e.radius;
      if (dd > d.range * this.hiRange(u, e) || (d.minRange && dd < d.minRange) || (this.hiding() && this.screened(e, u.owner, u.x, u.y))) continue;
      out.push({ e, k: dd + (e.type === 'bld' ? 2000 : e.broken ? 1000 : 0) });
    }
    return out.sort((a, b) => a.k - b.k || a.e.id - b.e.id).slice(0, n).map(x => x.e);
  }

  fire(u: Ent, t: Ent) {
    const d = UNITS[u.kind];
    let cd = d.cd;
    if (u.buffT > 0 && d.ability.kind === 'rate') cd = Math.max(1, Math.floor(cd / 2));
    if (u.clockT > 0) cd = Math.max(1, Math.floor(cd / SIDE_POWER.overRate));
    u.cd = cd; u.maskT = 0; // a shot gives False colours away
    const aimed = u.buffT > 0 && d.ability.kind === 'aimed';
    this.events.push({ t: 'shot', owner: u.owner, x: u.x, y: u.y, x2: t.x, y2: t.y, cls: aimed ? 'aimed' : d.cls, kind: u.kind });
    if (u.decoy) return; // nothing but light and noise
    const land = (t: Ent) => {
      if (d.aoe && !(t.type === 'unit' && UNITS[t.kind].cls === 'air')) this.splash(u, t.x, t.y, d.aoe, d.dmg, false);
      else this.hurt(t, this.damageFrom(u, t), u);
    };
    land(t);
    if (d.missiles) { // the rest of the salvo: the nearest other targets in range, then round again
      const more = this.targets(u, d, d.missiles - 1, t);
      for (let i = 1; i < d.missiles; i++) {
        const o = i <= more.length ? more[i - 1] : t;
        this.events.push({ t: 'shot', owner: u.owner, x: u.x, y: u.y, x2: o.x, y2: o.y, cls: d.cls, kind: u.kind, prev: i });
        land(o);
      }
    }
    if (d.slows && t.type === 'unit' && UNITS[t.kind].cls === 'veh') t.slowT = ANDROID.slowT;
    if (u.buffT > 0 && d.ability.kind === 'overload' && t.type === 'unit' && UNITS[t.kind].cls === 'veh') { // the charged hit stops a vehicle dead
      u.buffT = 0;
      if (t.hp > 0 && !t.broken) { t.stunT = Math.max(t.stunT, UNITS[t.kind].unique ? DRIFT.overloadBig : DRIFT.overload); this.events.push({ t: 'jam', owner: t.owner, x: t.x, y: t.y, id: t.id, x2: t.stunT }); }
    }
    if (d.once) { u.spent = true; u.hp = 0; u.lastBy = -1; } // used up
    if (d.ability.kind === 'aimed') { if (aimed) u.buffT = 0; u.revealT = SNIPER.revealTime; } // a shot gives a sniper away
  }

  stepToward(u: Ent, tx: number, ty: number, speed: number) {
    if (u.vet > 0 && u.type === 'unit') speed = speed * (1 + u.vet * this.rankBonus(u.owner)); // rank speed
    const dx = tx - u.x, dy = ty - u.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 0.001) return true;
    u.fx = dx / d; u.fy = dy / d;
    const nx = d <= speed ? tx : u.x + (dx / d) * speed, ny = d <= speed ? ty : u.y + (dy / d) * speed;
    if (this.grid.hgt && u.type === 'unit' && UNITS[u.kind].cls !== 'air') { // high ground: never walk up or off a cliff, slide along it
      const inf = gaitOf(UNITS[u.kind]);
      if (!this.grid.canMove(u.x, u.y, nx, ny, inf)) {
        if (this.grid.canMove(u.x, u.y, nx, u.y, inf)) u.x = nx; else if (this.grid.canMove(u.x, u.y, u.x, ny, inf)) u.y = ny;
        return d <= speed;
      }
    }
    u.x = nx; u.y = ny;
    return d <= speed;
  }

  followPath(u: Ent, speed: number) {
    while (u.path.length) {
      const wp = u.path[0];
      if (this.stepToward(u, wp.x, wp.y, speed)) { u.path.shift(); if (!u.path.length) return true; return false; }
      return false;
    }
    return true;
  }

  chase(u: Ent, t: Ent, speed: number, air: boolean) {
    const inf = gaitOf(UNITS[u.kind]);
    if (air || this.grid.lineClear(u.x, u.y, t.x, t.y, inf)) { u.path = []; this.stepToward(u, t.x, t.y, speed); return; }
    if (u.repath <= 0 || !u.path.length) { u.path = this.grid.findPath(u.x, u.y, t.x, t.y, inf); u.repath = 20; }
    u.repath--;
    this.followPath(u, speed);
  }

  removeEnt(e: Ent, died: boolean) {
    this.ents.delete(e.id);
    if (e.decoy) { this.events.push({ t: 'blink', owner: e.owner, x: e.x, y: e.y, x2: e.x, y2: e.y }); return; } // it was never there
    if (died && (e.type === 'unit' || e.type === 'bld') && e.owner >= 0) {
      const d = e.type === 'unit' ? UNITS[e.kind] : BLDS[e.kind];
      const v = e.kind === 'hq' ? 1000 : d.s + d.p;
      for (const s of this.shots) if (s.side === 'android' && this.tick >= s.start && this.isEnemy(s.owner, e.owner) && dist2(e, s) <= (s.r + e.radius) * (s.r + e.radius)) s.v += d.s; // the swarm builds with it
      const whose = e.jackT > 0 ? e.jackOf : e.owner; // a vehicle under a Cipher's control is still its real owner's loss
      this.players[whose].stats.valueLost += v;
      if (e.lastBy >= 0 && e.lastBy !== whose) { this.players[e.lastBy].stats.valueKilled += v; this.addCp(e.lastBy, Math.min(v, 1000) * CP.perValue);
        const by = this.players[e.lastBy]; if (this.tick < by.bountyT && by.alive) { const pay = Math.floor(Math.min(v, 1000) * SIDE_POWER.bounty); by.supply += pay; by.stats.supplyEarned += pay; this.events.push({ t: 'crate', owner: e.lastBy, x: e.x, y: e.y, x2: pay, kind: 'bounty' }); } }
      if (e.type === 'unit' && UNITS[e.kind].cls !== 'inf') this.wrecks.push({ x: e.x, y: e.y, v, until: this.tick + SIDE_POWER.wreck });
    }
    if (e.type === 'unit' && e.cargo.length) { // an APC goes: passengers bail out hurt, or go with it if their side is out
      const ps = e.cargo; e.cargo = [];
      if (died && this.players[e.owner]?.alive) { this.dropOff(e, ps); for (const p of ps) { p.hp = Math.max(1, p.hp - p.maxHp * APC.ejectDmg); this.squadLoss(p); } }
      else for (const p of ps) this.removeEnt(p, died);
    }
    if (e.type === 'unit') {
      const pl = this.players[e.jackT > 0 ? e.jackOf : e.owner]; if (pl) { pl.pop -= UNITS[e.kind].pop; if (died) { pl.stats.lost++; if (pl.alive) pl.stats.gone[e.kind] = (pl.stats.gone[e.kind] || 0) + 1; } }
      if (died) this.events.push({ t: 'death', owner: e.owner, x: e.x, y: e.y, kind: e.kind, cls: UNITS[e.kind].cls, id: e.id });
      if (died && pl?.alive) { // the Ashen's vehicles go out with a bang
        const d = UNITS[e.kind];
        if (d.once && !e.spent) { e.spent = true; this.splash(e, e.x, e.y, d.aoe!, d.dmg * BOMB.early, false); }
        if (e.kind === 'hauler') { this.fuses.push({ owner: e.owner, x: e.x, y: e.y, at: this.tick + BOMB.hauler.fuse }); this.events.push({ t: 'fuse', owner: e.owner, x: e.x, y: e.y, x2: BOMB.hauler.r }); }
      }
    }
    if (e.type === 'bld' && FIELD[e.kind]) for (const u of this.occupants(e)) this.leaveBunker(u, died); // thrown out (hurt if it was destroyed)
    if (e.type === 'bld') {
      const pl = this.players[e.owner];
      for (const k of e.queue) if (pl) pl.pop -= UNITS[k].pop; // queued units refunded in pop only
      if (died) this.events.push({ t: 'death', owner: e.owner, x: e.x, y: e.y, kind: e.kind, cls: 'bld' });
      const base = this.get(e.base);
      if (base && base.slots[e.slot] === e.id) base.slots[e.slot] = 0;
      for (const sid of e.slots) { const s = this.get(sid); if (s) { s.hp = 0; } }
      for (const s of this.ents.values()) if (s.type === 'site' && s.taken === e.id) s.taken = 0;
      if (e.kind === 'hq' && pl && pl.hq === e.id) this.eliminate(e.owner); // a captured enemy base is just a base
    }
  }

  // a player's own Command base is gone (destroyed or captured): everything else of theirs goes too
  eliminate(pid: number) {
    const pl = this.players[pid]; if (!pl || !pl.alive) return;
    pl.alive = false; pl.outAt = this.tick;
    for (const o of this.ents.values()) if (o.jackT > 0 && (o.owner === pid || o.jackOf === pid)) this.giveBack(o);
    for (const o of this.ents.values()) if (o.owner === pid && (o.type === 'unit' || o.type === 'bld')) o.hp = 0;
    for (const t of this.ents.values()) if (t.type === 'tower' && t.owner === pid) { t.owner = -1; t.capProg = 0; this.wreckLaser(t); }
    for (const t of this.ents.values()) if (t.type === 'derrick' && t.owner === pid) { t.owner = -1; t.capProg = 0; }
  }

  // ---------- APC ----------
  // put units back on the map behind the APC
  dropOff(apc: Ent, ps: Ent[]) {
    const bx = apc.x - apc.fx * (apc.radius + 24), by = apc.y - apc.fy * (apc.radius + 24);
    const spots = this.formation(ps, bx, by);
    ps.forEach((u, i) => {
      u.x = spots[i].x; u.y = spots[i].y; u.fx = apc.fx; u.fy = apc.fy;
      u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.path = []; u.anchorX = u.x; u.anchorY = u.y;
      this.ents.set(u.id, u);
    });
  }
  unload(apc: Ent) {
    if (!apc.cargo.length) return;
    if (UNITS[apc.kind].hover) { const p = this.grid.nearestOpen(apc.x, apc.y); if (dist2(p, apc) > 100 * 100) return; } // out over water: nowhere to step off
    const ps = apc.cargo; apc.cargo = [];
    this.dropOff(apc, ps);
    this.events.push({ t: 'unload', owner: apc.owner, x: apc.x, y: apc.y, x2: ps.length });
  }

  // squads riding in a Tortoise shoot out of it (their own range, damage and kills)
  rideStep(u: Ent) {
    for (const p of u.cargo) {
      if (p.cd > 0) { p.cd--; continue; }
      const d = UNITS[p.kind]; if (d.dmg <= 0) continue;
      p.x = u.x; p.y = u.y;
      let range = (d.range >= WEATHER_RULES.longRange ? d.range * this.wx.range : d.range) + u.radius * 0.5;
      if (this.night > 0) range *= 1 - (1 - DAYNIGHT.range) * this.night;
      const t = this.acquire(u.x, u.y, u.owner, range, d);
      if (t && !(d.minRange && Math.sqrt(dist2(u, t)) - t.radius < d.minRange)) this.fire(p, t);
    }
  }

  // ---------- wooden bunkers and trenches ----------
  occupants(b: Ent) { const out: Ent[] = []; for (const e of this.ents.values()) if (e.type === 'unit' && e.gar === b.id) out.push(e); return out; }
  bunkerCount(pid: number, kind = 'bunker') { let n = 0; for (const e of this.ents.values()) if (e.type === 'bld' && e.kind === kind && (!FIELD[kind].perPlayer || e.owner === pid)) n++; return n; }
  // firing slot i of a bunker (world px)
  seatPos(b: Ent, i: number) { const S = FIELD_SEATS[b.kind], s = S[i % S.length]; return { x: b.x + s[0] * b.radius, y: b.y + s[1] * b.radius }; }
  // why player pid cannot put a bunker at x, y right now ('' = it can): edge, ground, crowded, limit, money
  bunkerBlock(pid: number, x: number, y: number, pending = 0, kind = 'bunker'): string {
    const d = BLDS[kind], cost = this.costOf(kind, pid), r = d.radius, pad = FIELD[kind].clear;
    if (!(x >= r + pad && y >= r + pad && x <= this.map.w - r - pad && y <= this.map.h - r - pad)) return 'edge';
    const h0 = this.grid.heightAt(x, y);
    for (let i = 0; i <= 8; i++) {
      const k = i ? r + pad : 0, a = i ? RING8[i - 1] : [0, 0];
      if (this.grid.isBlockedAt(x + a[0] * k, y + a[1] * k)) return 'ground';
      if (this.grid.hgt && (this.grid.heightAt(x + a[0] * k, y + a[1] * k) !== h0 || h0 % 16)) return 'ground'; // flat ground only: not on a ramp or over a cliff edge
    }
    for (const e of this.ents.values()) {
      if (e.type !== 'bld' && e.type !== 'tower' && e.type !== 'site') continue;
      const rr = r + e.radius + pad + (e.type === 'site' ? 20 : 0);
      if (dist2(e, { x, y }) < rr * rr) return 'crowded';
      if (e.type === 'bld' && e.slots.length) for (let i = 0; i < e.slots.length; i++) { // keep base slots free for their buildings
        if (e.slots[i]) continue;
        const p = this.slotPos(e, i), rs = r + 22 + pad;
        if (dist2(p, { x, y }) < rs * rs) return 'crowded';
      }
    }
    if (this.bunkerCount(pid, kind) + pending >= FIELD[kind].max) return 'limit';
    if (this.players[pid].supply < cost.s) return 'money';
    return '';
  }
  // the APC got there: build it if it still can
  buildBunker(apc: Ent, x: number, y: number) {
    const kind = UNITS[apc.kind].field; if (!kind) return;
    const why = this.bunkerBlock(apc.owner, x, y, 0, kind);
    if (why) { this.events.push({ t: 'bunker', owner: apc.owner, x, y, kind: why }); return; }
    const pl = this.players[apc.owner]; const cost = this.costOf(kind, apc.owner); pl.supply -= cost.s; pl.power -= cost.p;
    this.spawnBld(kind, apc.owner, x, y, 0, -1, false);
    this.events.push({ t: 'bunker', owner: apc.owner, x, y, kind: 'placed' });
  }
  enterBunker(u: Ent, b: Ent) {
    const used = this.occupants(b).map(o => o.slot);
    let seat = 0; while (used.includes(seat)) seat++;
    const p = this.seatPos(b, seat);
    u.gar = b.id; u.slot = seat; u.x = p.x; u.y = p.y; u.lx = p.x; u.ly = p.y; u.path = [];
    u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.anchorX = u.x; u.anchorY = u.y;
    const F = FIELD[b.kind]; u.garHp = F.hpMul; u.garArm = F.armourMul; u.garSight = F.sightMul;
    u.maxHp *= F.hpMul; u.hp *= F.hpMul; // bunker: +100% HP inside, same share of it
    this.events.push({ t: 'garrison', owner: u.owner, x: b.x, y: b.y, x2: this.occupants(b).length });
  }
  leaveBunker(u: Ent, hurt: boolean) {
    const b = this.get(u.gar);
    const cx = b ? b.x : u.x, cy = b ? b.y : u.y, br = b ? b.radius : 20;
    let dx = u.x - cx, dy = u.y - cy; const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 0.5) { dx = 0; dy = 1; } else { dx /= d; dy /= d; }
    const out = this.grid.nearestOpen(cx + dx * (br + u.radius + 8), cy + dy * (br + u.radius + 8));
    u.gar = 0; u.slot = -1; u.x = out.x; u.y = out.y; u.lx = u.x; u.ly = u.y;
    u.maxHp /= u.garHp; u.hp /= u.garHp; u.garHp = u.garArm = u.garSight = 1;
    if (hurt && u.hp > 0) { u.hp = Math.max(1, u.hp - u.maxHp * (b ? FIELD[b.kind] : BUNKER).ejectDmg); this.squadLoss(u); }
    u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.path = []; u.anchorX = u.x; u.anchorY = u.y;
  }
  emptyBunker(b: Ent) {
    const us = this.occupants(b); if (!us.length) return;
    for (const u of us) this.leaveBunker(u, false);
    this.events.push({ t: 'unload', owner: b.owner, x: b.x, y: b.y, x2: us.length });
  }
  // a unit inside a bunker: stays at its slot and shoots what it can reach
  bunkerStep(u: Ent, d: UnitDef, range: number) {
    const b = this.get(u.gar);
    if (!b) { this.leaveBunker(u, false); return; } // (a destroyed bunker throws them out in removeEnt)
    if (d.dmg <= 0 || b.hp <= 0) return;
    // every slot fires out over the walls: range counts from the bunker's centre plus its radius, so all of them join in
    if (this.upHigh(b)) range *= HEIGHT.range; // a bunker on high ground looks out over the low ground
    range += b.radius;
    let tgt: Ent | null = null;
    if (u.order.t === 'attack') {
      const t = this.get(u.order.target);
      if (t && t.hp > 0 && this.isEnemy(u.owner, t.owner) && !this.concealed(t, u.owner) && Math.sqrt(dist2(b, t)) - t.radius <= range) tgt = t;
      else if (!t || t.hp <= 0) u.order = { t: 'idle', x: u.x, y: u.y, target: 0 };
    }
    if (!tgt) tgt = this.acquire(b.x, b.y, u.owner, range, d);
    if (!tgt) return;
    const dd = Math.sqrt(dist2(b, tgt)) - tgt.radius;
    if (dd > range || (d.minRange && dd < d.minRange)) return;
    u.fx = (tgt.x - u.x) / (dd + tgt.radius || 1); u.fy = (tgt.y - u.y) / (dd + tgt.radius || 1);
    if (u.cd <= 0) this.fire(u, tgt);
  }

  // ---------- engineer captures ----------
  // an engineer has reached enemy building b
  capture(eng: Ent, b: Ent) {
    const p = eng.owner;
    if (b.kind === 'hq') {
      // thrown out and stunned either way; the second engineer of the side within the window takes the base
      const dx = eng.x - b.x, dy = eng.y - b.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const out = this.grid.nearestOpen(b.x + (dx / d) * (b.radius + eng.radius + 26), b.y + (dy / d) * (b.radius + eng.radius + 26));
      eng.x = out.x; eng.y = out.y; eng.path = []; eng.order = { t: 'idle', x: eng.x, y: eng.y, target: 0 }; eng.anchorX = eng.x; eng.anchorY = eng.y;
      eng.stunT = CAPTURE.stun;
      if (b.breachBy >= 0 && this.isAlly(b.breachBy, p) && this.tick < b.breachEnd && b.breachEng !== eng.id) { this.takeBld(b, p); return; }
      b.breachBy = p; b.breachEnd = this.tick + CAPTURE.hqWindow; b.breachEng = eng.id;
      this.events.push({ t: 'breach', owner: p, prev: b.owner, x: b.x, y: b.y });
      return;
    }
    this.takeBld(b, p);
    this.removeEnt(eng, false); // used up
  }
  takeBld(b: Ent, p: number, child = false) {
    if (b.kind === 'super') { // one each: a second one is blown up, a first one starts charging again for its new owner
      if (this.superOf(p)) { b.hp = 0; b.lastBy = p; return; }
      if (b.built) b.chg = SUPER.first;
      b.taken = 0;
    }
    const prev = b.owner, pp = this.players[prev];
    if (pp) {
      for (const k of b.queue) { pp.supply += UNITS[k].s; pp.power += UNITS[k].p; pp.pop -= UNITS[k].pop; } // their queue: refunded to them
      if (b.upProg > 0) { const nx = this.nextLevel(b); if (nx) { pp.supply += nx.s; pp.power += nx.p; } }
    }
    b.queue = []; b.prodT = 0; b.upProg = 0; b.sellT = 0; b.breachBy = -1;
    b.owner = p; b.lastBy = -1;
    if (b.slots.length) { const r = b.kind === 'hq' ? 240 : 130; b.rallyX = b.x + (this.map.w / 2 > b.x ? r : -r); b.rallyY = b.y; }
    for (const sid of b.slots) { const s = this.get(sid); if (s && s.owner === prev) this.takeBld(s, p, true); } // a base comes with what is built on it
    if (child) return;
    const v = b.kind === 'hq' ? 1000 : BLDS[b.kind].s + BLDS[b.kind].p;
    const st = this.players[p].stats; st.captures++; st.valueKilled += v; if (pp) pp.stats.valueLost += v;
    this.addCp(p, Math.min(v, 1000) * CP.perValue);
    this.events.push({ t: 'captured', owner: p, prev, x: b.x, y: b.y, kind: b.kind });
    if (b.kind === 'hq' && pp && pp.hq === b.id) this.eliminate(prev); // their main base is taken: they are out
  }

  // ---------- main step ----------
  step(cmds: Cmd[]) {
    this.events = [];
    for (const c of cmds) this.apply(c);
    if (this.winner >= 0) { this.tick++; return; }
    if (this.weather.length) this.updateWeather();
    if (this.dayLen) this.night = this.nightAt(this.tick);

    let units: Ent[] = []; const blds: Ent[] = [], towers: Ent[] = [], crates: Ent[] = [], derricks: Ent[] = [];
    for (const e of this.ents.values()) {
      if (e.type === 'unit') units.push(e); else if (e.type === 'bld') blds.push(e);
      else if (e.type === 'tower') towers.push(e); else if (e.type === 'crate') crates.push(e); else if (e.type === 'derrick') derricks.push(e);
    }

    if (units.length) this.shieldStep(units);
    // economy, once per second
    if (this.tick % TICK_HZ === 0) this.economy(towers);

    // tier research
    for (const pl of this.players) {
      if (pl.tierProg > 0) {
        pl.tierProg++;
        if (pl.tierProg >= sec(TIERS[pl.tier + 1]!.time)) { pl.tier++; pl.tierProg = 0; const hq = this.get(pl.hq); this.events.push({ t: 'tier', owner: pl.id, x: hq?.x || 0, y: hq?.y || 0 }); }
      }
      if (pl.salvageProg > 0) {
        pl.salvageProg++;
        if (pl.salvageProg >= sec(SALVAGE.time)) { pl.salvage = true; pl.salvageProg = 0; const hq = this.get(pl.hq); this.events.push({ t: 'research', owner: pl.id, x: hq?.x || 0, y: hq?.y || 0, kind: 'salvage' }); }
      }
      if (pl.camoProg > 0) { // kept even if the Barracks that started it is lost
        pl.camoProg++;
        if (pl.camoProg >= sec(SNIPER.camo.time)) { pl.camo = true; pl.camoProg = 0; const hq = this.get(pl.hq); this.events.push({ t: 'research', owner: pl.id, x: hq?.x || 0, y: hq?.y || 0, kind: 'camo' }); }
      }
    }

    // buildings: construction, production, guns
    for (const b of blds) {
      const d = BLDS[b.kind];
      if (b.dieT > 0 && --b.dieT === 0) { this.events.push({ t: 'sold', owner: b.owner, x: b.x, y: b.y, kind: b.kind, prev: 1 }); this.removeEnt(b, false); continue; } // its time is up
      if (b.dimT > 0) b.dimT--;
      if (b.breachBy >= 0 && (this.tick >= b.breachEnd || !this.players[b.breachBy].alive)) {
        this.events.push({ t: 'breachEnd', owner: b.breachBy, prev: b.owner, x: b.x, y: b.y }); b.breachBy = -1;
      }
      if (b.sellT > 0) { // being taken apart: no production, no gun; refund at the end
        b.sellT--;
        if (b.sellT === 0) {
          const pl = this.players[b.owner];
          const rate = pl.salvage ? 1 : RULES.sellRefund;
          const cost = this.worthOf(b);
          pl.supply += Math.floor(cost.s * rate); pl.power += Math.floor(cost.p * rate);
          for (const k of b.queue) { pl.supply += UNITS[k].s; pl.power += UNITS[k].p; } // queued units: full refund (pop is returned by removeEnt)
          if (b.upProg > 0) { const nx = this.nextLevel(b)!; pl.supply += nx.s; pl.power += nx.p; } // unfinished upgrade: full refund
          this.events.push({ t: 'sold', owner: b.owner, x: b.x, y: b.y, kind: b.kind });
          this.removeEnt(b, false);
        }
        continue;
      }
      if (!b.built) {
        b.prog++;
        b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * 0.9) / sec(d.time));
        if (b.prog >= sec(d.time)) { b.built = true; b.sh = b.shMax; if (b.kind === 'super') b.chg = SUPER.first; this.events.push({ t: 'built', owner: b.owner, x: b.x, y: b.y, kind: b.kind }); }
        continue;
      }
      if (b.sh < b.shMax && this.tick - b.shT > BLD_SHIELD.delay) b.sh = Math.min(b.shMax, b.sh + b.shMax * BLD_SHIELD.rate / TICK_HZ);
      if (b.chg > 0) { // the superweapon charges on power, and waits when there is none
        const pl = this.players[b.owner], need = SUPER.drain / TICK_HZ;
        if (pl.power >= need) { pl.power -= need; if (--b.chg === 0) this.events.push({ t: 'super', owner: b.owner, x: b.x, y: b.y, kind: pl.side, cls: 'ready' }); }
      }
      if (b.upProg > 0) { // factory upgrade (production keeps going)
        b.upProg++;
        if (b.upProg >= sec(this.nextLevel(b)!.time)) {
          b.lvl++; b.upProg = 0;
          if (b.lvl === 2 && (FACTORY_LEVELS[b.kind] || b.kind === 'turret')) { const r = b.hp / b.maxHp, m = b.kind === 'turret' ? BLD_UP.turretHp : FACTORY.hpMul; b.maxHp *= m; b.hp = b.maxHp * r; b.shMax *= m; b.sh *= m; }
          this.events.push({ t: 'upgraded', owner: b.owner, x: b.x, y: b.y, kind: b.kind, prev: b.lvl });
        }
      }
      if (b.queue.length) {
        b.prodT++;
        const ud = UNITS[b.queue[0]];
        if (b.prodT >= this.trainTicks(b, b.queue[0])) {
          const kind = b.queue.shift()!, made = this.players[b.owner].stats.made; b.prodT = 0; made[kind] = (made[kind] || 0) + 1;
          const base = this.get(b.base) || b;
          const u = this.spawnUnit(kind, b.owner, b.x + (base.rallyX > b.x ? b.radius + 8 : -b.radius - 8), b.y + 10);
          if (b.lvl >= 3) { u.vet = FACTORY.vetRank; u.kills = RULES.vetKills[FACTORY.vetRank - 1]; }
                    const spot = this.formation([u], base.rallyX, base.rallyY)[0];
          u.order = { t: 'move', x: spot.x, y: spot.y, target: 0 };
          u.path = ud.cls === 'air' ? [spot] : this.grid.findPath(u.x, u.y, spot.x, spot.y, gaitOf(ud));
          this.events.push({ t: 'ready', owner: b.owner, x: u.x, y: u.y, kind, id: u.id });
        }
      }
      const gun0 = this.gunOf(b), gun = gun0 && b.dimT > 0 ? { ...gun0, range: gun0.range * SIDE_POWER.storm } : gun0;
      if (gun) {
        if (b.cd > 0) b.cd--;
        else {
          let t = this.acquire(b.x, b.y, b.owner, gun.range * (this.upHigh(b) ? HEIGHT.range : 1), null);
          if (t && !this.higher(b, t) && Math.sqrt(dist2(b, t)) - t.radius > gun.range) t = this.acquire(b.x, b.y, b.owner, gun.range, null); // the longer reach is only over lower ground
          if (t) {
            b.cd = gun.cd;
            this.events.push({ t: 'shot', owner: b.owner, x: b.x, y: b.y, x2: t.x, y2: t.y, cls: 'bld', kind: b.kind });
            this.hurt(t, gun.dmg * (this.higher(b, t) ? HEIGHT.dmg : 1), null, b.owner);
          }
        }
      }
    }

    // units
    for (const u of units) {
      if (u.hp <= 0) continue;
      const d = UNITS[u.kind];
      const air = d.cls === 'air';
      if (u.cd > 0) u.cd--;
      if (u.abilCd > 0) u.abilCd--;
      if (u.buffT > 0) u.buffT--;
      if (u.rallyT > 0) u.rallyT--;
      if (u.maskT > 0) u.maskT--;
      if (u.fadeT > 0) u.fadeT--;
      if (u.mirrorT > 0) u.mirrorT--;
      if (u.bloodT > 0) u.bloodT--;
      if (u.dashT > 0) u.dashT--;
      if (u.howlT > 0) u.howlT--;
      if (u.quakeT > 0) u.quakeT--;
      if (u.dimT > 0) u.dimT--;
      if (u.clockT > 0 && --u.clockT === 0 && !u.broken) { u.hp = Math.max(1, u.hp - u.maxHp * SIDE_POWER.overCost); this.squadLoss(u); }
      if (u.dieT > 0 && --u.dieT === 0) { this.removeEnt(u, false); continue; }
      if (u.revealT > 0) u.revealT--;
      if (u.jackT > 0 && --u.jackT <= 0) this.giveBack(u);
      if (u.broken) { this.brokenStep(u); continue; }
      if (d.android && this.tick - u.hitT > ANDROID.delay) this.selfRepair(u, ANDROID.rate);
      if (d.android && d.seats) for (const p of u.cargo) if (UNITS[p.kind].android) this.selfRepair(p, ANDROID.inside);
      if (u.stunT > 0) { u.stunT--; continue; } // thrown out of a base: dazed
      let speed = d.speed / TICK_HZ * this.wx[d.cls];
      let range = d.range >= WEATHER_RULES.longRange ? d.range * this.wx.range : d.range; // storms cut long range
      if (this.night > 0) range *= 1 - (1 - DAYNIGHT.range) * this.night; // and night cuts every unit's range
      if (u.buffT > 0 && d.ability.kind === 'speed') speed *= 2;
      if (u.buffT > 0 && d.ability.kind === 'lock') speed = 0;
      if (u.slowT > 0) { u.slowT--; speed *= ANDROID.slow; }
      if (u.rallyT > 0) speed *= SIDE_POWER.rallySpeed;
      if (u.dashT > 0) speed *= SIDE_POWER.pounce;
      if (u.quakeT > 0) speed *= SIDE_POWER.quake;
      if (u.dimT > 0) range *= SIDE_POWER.storm;

      if (d.heal && !u.decoy && this.tick % 10 === 0) {
        for (const o of units) if (o.owner === u.owner && o !== u && !o.broken && o.hp < this.hpCap(o) && dist2(o, u) < 130 * 130) o.hp = Math.min(this.hpCap(o), o.hp + d.heal / 2);
        for (const o of blds) if (o.owner === u.owner && o.built && o.hp < o.maxHp && dist2(o, u) < 150 * 150) o.hp = Math.min(o.maxHp, o.hp + d.heal / 2);
      }

      if (u.kind === 'carrier' && !u.decoy) this.drones(u);
      if (d.fireOut && u.cargo.length) this.rideStep(u);
      if (u.gar) { this.bunkerStep(u, d, range); continue; }

      const o = u.order;
      if (o.t === 'build') { // APC on its way to build a bunker
        const rr = FIELD[d.field!].buildReach;
        const there = dist2(u, o) <= rr * rr;
        if (there || this.followPath(u, speed)) {
          if (there || dist2(u, o) <= (rr * 2) * (rr * 2)) this.buildBunker(u, o.x, o.y);
          else this.events.push({ t: 'bunker', owner: u.owner, x: o.x, y: o.y, kind: 'ground' }); // could not get close enough
          u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.anchorX = u.x; u.anchorY = u.y; u.path = [];
        }
        continue;
      }
      if (o.t === 'load') { // walk up to the APC (or bunker) and climb in
        const apc = this.get(o.target);
        const bunker = !!apc && apc.type === 'bld';
        const full = !apc || (bunker ? !apc.built || apc.sellT > 0 || this.occupants(apc).length >= FIELD[apc.kind].seats : apc.cargo.length >= (UNITS[apc.kind].seats || 0));
        if (!apc || apc.owner !== u.owner || apc.hp <= 0 || full) { u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.anchorX = u.x; u.anchorY = u.y; u.path = []; continue; }
        const rr = apc.radius + u.radius + APC.boardRange;
        if (bunker && dist2(u, apc) <= rr * rr) { this.enterBunker(u, apc); continue; }
        if (dist2(u, apc) <= rr * rr) {
          this.ents.delete(u.id); u.path = []; u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.buffT = 0;
          apc.cargo.push(u);
          this.events.push({ t: 'load', owner: u.owner, x: apc.x, y: apc.y, x2: apc.cargo.length });
        } else this.chase(u, apc, speed, false);
        continue;
      }
      let tgt: Ent | null = null;
      if (o.t === 'attack') {
        const t = this.get(o.target);
        if (t && t.hp > 0 && this.isEnemy(u.owner, t.owner) && !this.concealed(t, u.owner)) tgt = t;
        else { u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.anchorX = u.x; u.anchorY = u.y; u.path = []; }
      }
      if (tgt && d.captures && !u.decoy && tgt.type === 'bld') { // engineer sent at an enemy building: get in and take it
        const rr = tgt.radius + u.radius + CAPTURE.reach;
        if (!tgt.built || FIELD[tgt.kind] || tgt.kind === 'bonewall') { u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.anchorX = u.x; u.anchorY = u.y; u.path = []; }
        else if (dist2(u, tgt) <= rr * rr) this.capture(u, tgt);
        else this.chase(u, tgt, speed, false);
        if (d.disguised && dist2(u, tgt) <= (tgt.radius + DISGUISE.capture) * (tgt.radius + DISGUISE.capture)) u.revealT = DISGUISE.back;
        continue;
      }
      if (!tgt && d.dmg > 0 && (u.order.t === 'idle' || u.order.t === 'amove')) tgt = this.acquire(u.x, u.y, u.owner, (range + 70) * (this.upHigh(u) ? HEIGHT.range : 1), d);

      if (tgt && d.dmg > 0) {
        const dd = Math.sqrt(dist2(u, tgt)) - tgt.radius;
        const inRange = dd <= range * this.hiRange(u, tgt) && (!d.minRange || dd >= d.minRange);
        if (inRange) {
          u.fx = (tgt.x - u.x) / (dd + tgt.radius || 1); u.fy = (tgt.y - u.y) / (dd + tgt.radius || 1);
          if (u.cd <= 0 && !this.underground(u)) this.fire(u, tgt);
        } else if (d.minRange && dd < d.minRange) {
          // artillery backs away
          this.stepToward(u, u.x - (tgt.x - u.x), u.y - (tgt.y - u.y), speed);
        } else if (u.order.t === 'attack' || u.order.t === 'amove') {
          this.chase(u, tgt, speed, air);
        } else {
          // idle: chase only within a leash of where it was told to stand
          if (dist2(u, { x: u.anchorX, y: u.anchorY }) < 220 * 220) this.chase(u, tgt, speed, air);
          else { u.path = this.grid.findPath(u.x, u.y, u.anchorX, u.anchorY, gaitOf(d)); u.order = { t: 'move', x: u.anchorX, y: u.anchorY, target: 0 }; }
        }
      } else if (u.order.t === 'move' || u.order.t === 'amove') {
        if (this.followPath(u, speed)) { u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.anchorX = u.x; u.anchorY = u.y; }
      } else if (u.order.t === 'idle' && dist2(u, { x: u.anchorX, y: u.anchorY }) > 40 * 40 && !u.path.length) {
        u.path = air ? [{ x: u.anchorX, y: u.anchorY }] : this.grid.findPath(u.x, u.y, u.anchorX, u.anchorY, gaitOf(d));
        u.order = { t: 'move', x: u.anchorX, y: u.anchorY, target: 0 };
      }
    }

    units = units.filter(u => this.ents.has(u.id)); // not the ones that climbed into an APC or were used up
    this.separate(units.filter(u => !u.gar && !u.broken), blds); // units in bunkers stay put at their slots; pieces are walked over
    for (const u of units) if (u.kind === 'sniper' || UNITS[u.kind].digs) { // camouflage needs it to keep still (a small nudge from a crowd is fine)
      if ((u.x - u.lx) * (u.x - u.lx) + (u.y - u.ly) * (u.y - u.ly) <= 1) u.stillT++; else u.stillT = 0;
      if (u.stillT >= DIG.up) u.moveT = 0; else u.moveT++;
      u.lx = u.x; u.ly = u.y;
    }

    // crates
    for (const c of crates) {
      for (const u of units) {
        if (UNITS[u.kind].cls === 'air' || u.hp <= 0 || u.gar || u.broken || u.decoy) continue;
        const r = RULES.crateRadius + u.radius;
        if (dist2(u, c) <= r * r) {
          if (c.rig >= 0 && this.isEnemy(c.rig, u.owner) && !UNITS[u.kind].captures) { // a rigged crate (Engineers defuse it and take what is inside)
            this.ents.delete(c.id); this.trapBlast(c.rig, c.x, c.y, TRAP.r); break;
          }
          const pl = this.players[u.owner]; pl.stats.crates++;
          if (c.kind === 'power') { // red crate: 25, 50 or 75 power
            const v = CRATES.power.values[this.rng.int(CRATES.power.values.length)];
            pl.power += v;
            this.events.push({ t: 'crate', owner: u.owner, x: c.x, y: c.y, x2: v, kind: 'power' });
          } else if (c.kind === 'vehicle') { // big blue crate: a random vehicle rolls out
            const k = SIDES[pl.side].crate[this.rng.int(SIDES[pl.side].crate.length)];
            const nu = this.spawnUnit(k, u.owner, c.x, c.y); pl.pop += UNITS[k].pop;
            nu.order = { t: 'idle', x: nu.x, y: nu.y, target: 0 }; nu.anchorX = nu.x; nu.anchorY = nu.y;
            this.events.push({ t: 'crate', owner: u.owner, x: c.x, y: c.y, kind: 'vehicle', cls: k });
          } else {
            pl.supply += c.value; pl.stats.supplyEarned += c.value;
            this.events.push({ t: 'crate', owner: u.owner, x: c.x, y: c.y, x2: c.value });
          }
          this.ents.delete(c.id); break;
        }
      }
    }
    this.crateTimer++;
    if (this.crateTimer >= RULES.crateEvery) { this.crateTimer = 0; if (crates.filter(c => c.kind === 'crate' && c.rig < 0).length < RULES.crateMax) this.spawnCrate(); }
    this.powerCrateT++;
    if (this.powerCrateT >= CRATES.power.every) { this.powerCrateT = 0; if (crates.filter(c => c.kind === 'power').length < CRATES.power.max) this.spawnCrate('power'); }
    this.vehicleCrateT++;
    if (this.vehicleCrateT >= CRATES.vehicle.every) { this.vehicleCrateT = 0; if (crates.filter(c => c.kind === 'vehicle').length < CRATES.vehicle.max) this.spawnCrate('vehicle'); }

    // commander powers
    if (this.zones.length) this.powerStep();
    if (this.shots.length) this.superStep(units);
    if (this.wrecks.length && this.tick % TICK_HZ === 0) this.wrecks = this.wrecks.filter(w => this.tick < w.until);

    if (this.sneaky) this.sneakStep(units);

    // towers
    for (const t of towers) this.towerStep(t, units);
    for (const d of derricks) this.captureStep(d, units);

    // deaths
    for (const e of [...this.ents.values()]) if ((e.type === 'unit' || e.type === 'bld') && e.hp <= 0) this.removeEnt(e, true);

    this.checkWin(towers);
    this.tick++;
    if (this.tick % SIGHT.every === 0) this.updateSight();
  }

  // per-second income for a player, with upkeep and underdog rules applied
  rates(pid: number) {
    const pl = this.players[pid];
    const held = this.players.map(() => 0);
    let s = 0, p = 0;
    for (const e of this.ents.values()) {
      if (e.type === 'tower' && e.owner >= 0) held[e.owner]++;
      if (e.owner !== pid) continue;
      if (e.type === 'bld' && e.built) s += (BLDS[e.kind].income || 0) * (e.kind === 'pad' && e.lvl >= 2 ? BLD_UP.padIncome : 1);
      if (e.type === 'bld' && e.built) p += BLDS[e.kind].pincome || 0;
      if (e.type === 'tower') { p += this.mastPower(e); s += RULES.towerSupply * e.value; }
      if (e.type === 'derrick') s += DERRICK.income;
    }
    const alive = this.players.filter(q => q.alive);
    const minHeld = Math.min(...alive.map(q => held[q.id]));
    const maxHeld = Math.max(...alive.map(q => held[q.id]));
    let upkeep = false, underdog = false;
    if (pl.pop > RULES.upkeepAbove) { s *= RULES.upkeepMul; upkeep = true; }
    if (held[pid] === minHeld && minHeld < maxHeld) { s *= RULES.underdogMul; underdog = true; }
    s *= RULES.supplyMul;
    const sw = this.superOf(pid), drain = sw && sw.built && sw.chg > 0 && !sw.sellT ? SUPER.drain : 0; // taken tick by tick, in the buildings loop
    return { s, p, drain, towers: held[pid], upkeep, underdog };
  }

  economy(towers: Ent[]) {
    const totalMast = towers.reduce((a, t) => a + t.value, 0) || 1;
    for (const e of this.ents.values()) { // rank healing: Major slow, General fast
      if (e.type !== 'unit' || e.vet < 2 || e.broken || e.hp <= 0 || e.hp >= this.hpCap(e)) continue;
      e.hp = Math.min(this.hpCap(e), e.hp + e.maxHp * RANKS.heal[e.vet]);
    }
    for (const e of this.ents.values()) {
      if (e.type === 'unit' && e.kind === 'carrier' && e.hp > 0 && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * CARRIER.heal); // drones patch it up
      // capture the flag: every base held earns its owner points
      if (e.type === 'bld' && e.built && (e.kind === 'hq' || e.kind === 'outpost') && e.owner >= 0 && this.players[e.owner].alive) this.players[e.owner].pts += CTF.perBase;
    }
    for (const pl of this.players) {
      if (!pl.alive) continue;
      const st = pl.stats;
      st.bankSum += pl.supply; st.samples++;
      st.mastShare += towers.filter(t => t.owner === pl.id).reduce((a, t) => a + t.value, 0) / totalMast;
      for (const e of this.ents.values()) if (e.type === 'bld' && e.owner === pl.id && e.built && e.kind !== 'hq' && trainsOf(e.kind, pl.side)) { st.prodTotal++; if (!e.queue.length) st.prodIdle++; }
      const r = this.rates(pl.id);
      pl.towers = r.towers;
      pl.derricks = 0; for (const e of this.ents.values()) if (e.type === 'derrick' && e.owner === pl.id) pl.derricks++;
      const m = this.incomeMul[pl.id] ?? 1;
      pl.supply += r.s * m; pl.power += r.p * m; pl.stats.supplyEarned += r.s * m;
      this.addCp(pl.id, CP.trickle);
    }
  }

  towerStep(t: Ent, units: Ent[]) {
    if (t.offT > 0) t.offT--;
    if (t.owner >= 0 && t.upProg > 0) { // laser being fitted
      t.upProg++;
      const nx = this.upInProgress(t);
      if (nx && t.upProg >= sec(nx.time)) {
        if (t.upGen) t.gen++; else t.laser++;
        t.upProg = 0;
        this.events.push({ t: 'upgraded', owner: t.owner, x: t.x, y: t.y, kind: 'tower', prev: t.upGen ? t.gen + 1 : t.laser, cls: t.upGen ? 'gen' : 'laser' });
        t.upGen = 0;
      }
    }
    if (t.owner >= 0 && t.laser > 0 && !t.offT) this.laserStep(t);
    this.captureStep(t, units);
  }

  // taking a mast or a derrick: stand next to it; enemies first knock it back to neutral
  captureStep(t: Ent, units: Ent[]) {
    const r = RULES.towerRadius, mast = t.type === 'tower';
    const present: number[] = this.players.map(() => 0);
    for (const u of units) {
      const d = UNITS[u.kind];
      if (d.capMul <= 0 || u.hp <= 0 || u.stunT > 0 || u.broken || u.decoy) continue;
      if ((d.disguised || u.maskT > 0) && !this.isAlly(t.owner, u.owner) && dist2(u, t) <= r * r) u.revealT = DISGUISE.back; // taking a mast gives it away
      if (dist2(u, t) <= (r + u.radius) * (r + u.radius)) present[u.owner] = Math.max(present[u.owner], d.capMul);
    }
    const who = present.map((v, i) => (v > 0 ? i : -1)).filter(i => i >= 0);
    if (!who.length) return;
    if (who.some(i => this.teams[i] !== this.teams[who[0]])) return; // contested by enemies: nothing moves
    // allies standing together: the one with the best capture rate (lowest id on a tie) does the work
    let p = who[0]; for (const i of who) if (present[i] > present[p]) p = i;
    const rate = present[p];
    if (t.owner >= 0 && this.isAlly(t.owner, p)) { t.capOwner = t.owner; t.capProg = RULES.captureTicks; return; }
    if (t.owner >= 0) {
      // neutralise enemy tower first
      t.capProg -= rate;
      if (t.capProg <= 0) { const prev = t.owner; t.owner = -1; t.capOwner = -1; t.capProg = 0; if (mast) { this.wreckLaser(t); this.mastTrap(t, p); } this.events.push({ t: 'tower', owner: -1, prev, x: t.x, y: t.y, kind: t.type }); }
      return;
    }
    if (t.capOwner !== p) { t.capOwner = p; t.capProg = 0; }
    t.capProg += rate;
    if (t.capProg >= RULES.captureTicks) {
      if (!mast) { // a derrick is switched on for a one-off cost; until its taker can pay, the capture waits at full
        const pl = this.players[p];
        if (pl.supply < DERRICK.cost) { t.capProg = RULES.captureTicks; if (this.tick % sec(5) === 0) this.events.push({ t: 'tower', owner: p, prev: -2, x: t.x, y: t.y, kind: 'derrick' }); return; }
        pl.supply -= DERRICK.cost;
      }
      t.owner = p; t.capProg = RULES.captureTicks;
      if (mast) { this.players[p].stats.towersTaken++; this.addCp(p, CP.mast); }
      this.events.push({ t: 'tower', owner: p, prev: -1, x: t.x, y: t.y, kind: t.type });
    }
  }

  separate(units: Ent[], blds: Ent[]) {
    for (let i = 0; i < units.length; i++) {
      const a = units[i]; if (a.hp <= 0) continue;
      const aAir = UNITS[a.kind].cls === 'air';
      for (let j = i + 1; j < units.length; j++) {
        const b = units[j]; if (b.hp <= 0) continue;
        if (aAir !== (UNITS[b.kind].cls === 'air')) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.radius + b.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.01;
        const push = (rr - d) / 2 * 0.5;
        const nx = d2 ? dx / d : 1, ny = d2 ? dy / d : 0;
        this.nudge(a, -nx * push, -ny * push, aAir); this.nudge(b, nx * push, ny * push, aAir);
      }
      if (!aAir) for (const b of blds) {
        if (b.kind === 'bonewall' && this.isAlly(a.owner, b.owner)) continue; // it lets its own side through
        const dx = a.x - b.x, dy = a.y - b.y, rr = a.radius + b.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.01;
        this.nudge(a, (dx / d) * (rr - d), (dy / d) * (rr - d), false);
      }
    }
  }

  nudge(u: Ent, dx: number, dy: number, air: boolean) {
    const nx = u.x + dx, ny = u.y + dy;
    if (air) { u.x = Math.max(0, Math.min(this.map.w, nx)); u.y = Math.max(0, Math.min(this.map.h, ny)); return; }
    const inf = u.type === 'unit' && gaitOf(UNITS[u.kind]);
    if (this.grid.canMove(u.x, u.y, nx, u.y, inf)) u.x = nx;
    if (this.grid.canMove(u.x, u.y, u.x, ny, inf)) u.y = ny;
  }

  // team-based: a team is out when all its players' own Command bases are gone; the last team standing wins at once.
  // Timed modes (Top score, Capture the flag) end at timeLimit: the living team with the most wins.
  checkWin(_towers: Ent[]) {
    if (this.sandbox) return;
    const alive = this.players.filter(p => p.alive);
    const aliveTeams = [...new Set(alive.map(p => this.teams[p.id]))];
    if (aliveTeams.length === 1 && this.players.length > 1) {
      this.winTeam = aliveTeams[0];
      this.winReason = this.surrendered && new Set(this.teams).size === 2 ? `${this.surrendered} surrendered` : 'All enemy command bases destroyed or captured';
    }
    if (aliveTeams.length === 0 && this.players.length > 1) { this.winTeam = this.teams[0]; this.winReason = 'Draw'; } // cannot normally happen
    if (this.winTeam < 0 && this.timeLimit > 0 && this.tick >= this.timeLimit) {
      const m = WIN_MODES[this.winMode];
      const val = (team: number) => (m.kind === 'ctf' ? this.teamPts(team) : this.teamScore(team));
      const ranked = aliveTeams.slice().sort((a, b) => val(b) - val(a) || a - b);
      this.winTeam = ranked[0];
      const top = Math.floor(val(ranked[0])), next = ranked.length > 1 ? Math.floor(val(ranked[1])) : 0;
      this.winReason = `${m.kind === 'ctf' ? 'Most possession points' : 'Highest score'} after ${m.min} minutes (${top} to ${next})`;
    }
    if (this.winTeam >= 0) {
      const w = this.players.find(p => this.teams[p.id] === this.winTeam && p.alive) || this.players.find(p => this.teams[p.id] === this.winTeam)!;
      this.winner = w.id;
      const hq = this.get(w.hq); this.events.push({ t: 'win', owner: this.winner, x: hq?.x || 0, y: hq?.y || 0 });
    }
  }
  // Weather schedule for the match. tpm = ticks per real minute (game speed included), so spells last real minutes.
  // Uses its own random stream from the seed, so the rest of the match plays out the same with weather on or off.
  setWeather(set: WeatherSetting, tpm: number) {
    this.weather = []; this.wxIdx = 0; this.wx = { veh: 1, inf: 1, air: 1, sight: 1, range: 1 };
    this.wxFade = Math.max(1, Math.round(WEATHER_RULES.fade / 60 * tpm)); this.wxWarn = Math.round(WEATHER_RULES.warn / 60 * tpm);
    if (set === 'off') return;
    if (set !== 'random') { this.weather.push({ kind: set, start: 0, end: Number.MAX_SAFE_INTEGER }); this.updateWeather(); return; }
    const R = new Rng((this.seed ^ 0x5eed7a1) >>> 0);
    const W = WEATHER_RULES.weights[this.map.biome || 'desert'] || WEATHER_RULES.weights.desert;
    const len = (k: WeatherKind) => Math.round((WEATHER[k].min + R.next() * (WEATHER[k].max - WEATHER[k].min)) * tpm);
    let t = 0, prev: WeatherKind = 'clear';
    while (t < tpm * 360 && this.weather.length < 400) { // six hours of spells
      let k: WeatherKind = 'clear';
      if (this.weather.length && (prev === 'clear' || R.next() >= WEATHER_RULES.afterSpellClear)) {
        const opts = (['sun', 'rain', 'storm'] as const).filter(x => x !== prev);
        let tot = 0; for (const x of opts) tot += W[x];
        let pick = R.next() * tot; k = opts[opts.length - 1];
        for (const x of opts) { pick -= W[x]; if (pick < 0) { k = x; break; } }
      }
      const n = len(k);
      this.weather.push({ kind: k, start: t, end: t + n });
      t += n; prev = k;
    }
    this.updateWeather();
  }
  // tpm = ticks per real minute; 0 turns the cycle off (always day)
  setDayNight(tpm: number) { this.dayLen = Math.max(0, Math.round(DAYNIGHT.cycle * tpm)); this.night = this.dayLen ? this.nightAt(this.tick) : 0; }
  // 0 = sunrise, DAYNIGHT.dayFrac = sunset (only + - * / floor, so every browser agrees)
  dayPhase(tick = this.tick) { if (!this.dayLen) return 0.31; const q = tick / this.dayLen + this.dayStart; return q - Math.floor(q); }
  nightAt(tick: number) {
    const p = this.dayPhase(tick), D = DAYNIGHT.dayFrac; if (p < D) return 0;
    const s = (p - D) / (1 - D); return Math.min(1, s / DAYNIGHT.ramp, (1 - s) / DAYNIGHT.ramp);
  }
  updateWeather() {
    const W = this.weather;
    while (this.wxIdx < W.length - 1 && this.tick >= W[this.wxIdx].end) this.wxIdx++;
    const cur = W[this.wxIdx], prev = this.wxIdx > 0 ? W[this.wxIdx - 1] : cur;
    const k = Math.min(1, (this.tick - cur.start) / this.wxFade);
    const a = WEATHER[prev.kind], b = WEATHER[cur.kind];
    this.wx.veh = a.veh + (b.veh - a.veh) * k; this.wx.inf = a.inf + (b.inf - a.inf) * k; this.wx.air = a.air + (b.air - a.air) * k;
    this.wx.sight = a.sight + (b.sight - a.sight) * k; this.wx.range = a.range + (b.range - a.range) * k;
  }
  // for the screen: the spell now, the one before it, how far the change has blended (0..1) and the next change
  weatherNow(tick = this.tick) {
    const W = this.weather; if (!W.length) return null;
    let i = this.wxIdx; while (i < W.length - 1 && tick >= W[i].end) i++;
    const cur = W[i], prev = i > 0 ? W[i - 1] : cur, next = i < W.length - 1 ? W[i + 1] : null;
    return { cur: cur.kind, prev: prev.kind, k: Math.min(1, Math.max(0, (tick - cur.start) / this.wxFade)), next: next ? next.kind : null, nextIn: next ? next.start - tick : Infinity, warn: this.wxWarn };
  }
  setWin(key: WinKey, ticks: number) { this.winMode = key; this.timeLimit = WIN_MODES[key].min > 0 ? ticks : 0; }
  // a player's score: what they destroyed or captured + what they have standing + a bonus per mast held
  score(pid: number) {
    let v = this.players[pid].stats.valueKilled;
    for (const e of this.ents.values()) {
      if (e.owner !== pid || e.decoy) continue;
      if (e.type === 'unit') { v += UNITS[e.kind].s + UNITS[e.kind].p; for (const c of e.cargo) v += UNITS[c.kind].s + UNITS[c.kind].p; }
      else if (e.type === 'bld' && e.built && e.kind !== 'hq') v += BLDS[e.kind].s + BLDS[e.kind].p;
      else if (e.type === 'tower') v += SCORE.mast * e.value;
    }
    return v;
  }
  teamScore(team: number) { let v = 0; for (const p of this.players) if (this.teams[p.id] === team) v += this.score(p.id); return v; }
  teamPts(team: number) { let v = 0; for (const p of this.players) if (this.teams[p.id] === team) v += p.pts; return v; }

  teamWon(pid: number) { return this.winTeam >= 0 && this.teams[pid] === this.winTeam; }

  // ---------- carrier drones and mast lasers ----------
  drones(u: Ent) {
    if (u.dcd > 0) { u.dcd--; return; }
    let best: Ent | null = null, bd = 1e18;
    for (const e of this.ents.values()) {
      if (e.type !== 'unit' || !this.isEnemy(u.owner, e.owner) || e.hp <= 0) continue;
      const rr = CARRIER.droneRange + e.radius, d2 = dist2(u, e);
      if (d2 <= rr * rr && d2 < bd && !(this.hiding() && this.screened(e, u.owner, u.x, u.y))) { bd = d2; best = e; }
    }
    if (!best) return;
    u.dcd = CARRIER.droneCd;
    this.events.push({ t: 'shot', owner: u.owner, x: u.x, y: u.y, x2: best.x, y2: best.y, cls: 'drone', kind: 'drone' });
    this.hurt(best, CARRIER.droneDmg * CARRIER.drones, u);
  }
  laserStep(t: Ent) {
    if (t.cd > 0) { t.cd--; return; }
    const L = LASER.levels[t.laser - 1];
    const tg = this.acquire(t.x, t.y, t.owner, L.range, null);
    if (!tg) return;
    t.cd = L.cd;
    this.events.push({ t: 'shot', owner: t.owner, x: t.x, y: t.y, x2: tg.x, y2: tg.y, cls: 'laser', kind: 'laser', prev: t.laser });
    this.hurt(tg, L.dmg * (tg.type === 'unit' ? LASER.vs[UNITS[tg.kind].cls] : 1) * (this.higher(t, tg) ? HEIGHT.dmg : 1), null, t.owner);
  }
  wreckLaser(t: Ent) {
    if (t.laser > 0 || t.gen > 0 || t.upProg > 0) this.events.push({ t: 'boom', owner: -1, x: t.x, y: t.y, x2: 30 });
    t.laser = 0; t.gen = 0; t.upProg = 0; t.upGen = 0; t.cd = 0;
  }

  // ---------- hidden units, traps and explosives ----------
  crowded(t: Ent) { return t.type === 'unit' && (UNITS[t.kind].men || 1) >= CROWD.men; }
  underground(e: Ent) { return e.type === 'unit' && !!UNITS[e.kind].digs && e.moveT >= DIG.down; }
  foundBy(o: { spot: number }, pid: number) { return ((o.spot >> this.teams[pid]) & 1) === 1; }
  // are these Saboteurs taken for one of pid's own squads right now?
  disguisedTo(e: Ent, pid: number) { return e.type === 'unit' && (!!UNITS[e.kind].disguised || e.maskT > 0) && e.revealT <= 0 && !this.isAlly(e.owner, pid); }
  // can pid's side not aim at e because it is underground or in disguise?
  concealed(e: Ent, pid: number) {
    if (!this.sneaky || e.type !== 'unit' || this.isAlly(e.owner, pid)) return false;
    return this.disguisedTo(e, pid) || (this.underground(e) && !this.foundBy(e, pid));
  }
  // which enemy teams have found the hidden thing of `owner` at x, y (one bit per team)
  spotters(owner: number, x: number, y: number, size: number) {
    let bits = 0;
    const p = { x, y };
    for (const z of this.zones) if ((z.kind === 'flare' || z.kind === 'spy') && this.tick < z.end && this.isEnemy(z.owner, owner) && dist2(z, p) <= z.r * z.r) bits |= 1 << this.teams[z.owner];
    for (const o of this.ents.values()) {
      if ((o.type !== 'unit' && o.type !== 'bld') || o.hp <= 0 || !this.isEnemy(o.owner, owner)) continue;
      const b = 1 << this.teams[o.owner]; if (bits & b) continue;
      const see = (o.type === 'unit' ? UNITS[o.kind].spots ?? HIDDEN.near : (o.built && BLDS[o.kind].gun ? HIDDEN.gun : HIDDEN.near) + o.radius) + size;
      if (dist2(o, p) <= see * see) bits |= b;
    }
    return bits;
  }
  sneakStep(units: Ent[]) {
    if (this.tick % HIDDEN.every === 0) {
      for (const e of this.ents.values()) {
        if (e.type === 'crate') { if (e.rig >= 0) e.spot = this.spotters(e.rig, e.x, e.y, 0); continue; }
        if (e.type !== 'unit') continue;
        const d = UNITS[e.kind];
        if ((d.disguised || e.maskT > 0) && !e.gar) { if (this.spotters(e.owner, e.x, e.y, 0)) e.revealT = DISGUISE.back; } else if (d.digs) e.spot = this.spotters(e.owner, e.x, e.y, e.radius);
      }
      for (const t of this.traps) t.spot = this.spotters(t.owner, t.x, t.y, 0);
    }
    if (this.traps.length) this.trapStep(units);
    if (this.tick % TICK_HZ === 0) for (const u of units) { // idle Riggers out in the field set traps by themselves
      if (UNITS[u.kind].ability.kind !== 'trap' || u.order.t !== 'idle' || u.abilCd > 0 || u.gar || u.hp <= 0 || u.stunT > 0) continue;
      const hq = this.get(this.players[u.owner].hq);
      if (hq && dist2(u, hq) < TRAP.homeClear * TRAP.homeClear) continue;
      if (this.trapCount(u.owner) < TRAP.max) this.setTrap(u, true);
    }
    for (const f of this.fuses) if (this.tick >= f.at) { // a Hauler goes up: everyone near it is hurt, its own side too
      const B = BOMB.hauler;
      this.events.push({ t: 'boom', owner: f.owner, x: f.x, y: f.y, x2: B.r });
      for (const e of this.ents.values()) {
        if ((e.type !== 'unit' && e.type !== 'bld') || e.hp <= 0 || (e.type === 'unit' && UNITS[e.kind].cls === 'air')) continue;
        const rr = B.r + e.radius;
        if (dist2(e, f) <= rr * rr) this.hurt(e, B.dmg * (this.crowded(e) ? BOMB.crowd : 1), null, this.isEnemy(f.owner, e.owner) ? f.owner : -1, true);
      }
    }
    if (this.fuses.length) this.fuses = this.fuses.filter(f => this.tick < f.at);
  }
  // traps a player has out: on the ground, on masts and in crates
  trapCount(pid: number) { let n = 0; for (const t of this.traps) if (t.owner === pid) n++; for (const e of this.ents.values()) if (e.type === 'crate' && e.rig === pid) n++; return n; }
  // a Rigger sets a trap where it stands: in a supply crate in reach, on a mast its side holds, else on the ground
  setTrap(u: Ent, auto: boolean) {
    const say = (kind: string, x = u.x, y = u.y) => this.events.push({ t: 'trap', owner: u.owner, x, y, kind });
    let crate: Ent | null = null, bd = TRAP.rigReach * TRAP.rigReach, mast: Ent | null = null;
    for (const e of this.ents.values()) {
      if (!auto && e.type === 'crate' && (e.kind === 'crate' || e.kind === 'drop') && e.rig < 0) { const d2 = dist2(e, u); if (d2 <= bd) { bd = d2; crate = e; } }
      if (e.type === 'tower' && this.isAlly(e.owner, u.owner) && dist2(e, u) <= RULES.towerRadius * RULES.towerRadius) mast = e;
    }
    if (mast && this.traps.some(t => t.mast === mast!.id)) mast = null;
    if (!crate && !mast && this.traps.some(t => !t.mast && this.isAlly(t.owner, u.owner) && dist2(t, u) < TRAP.apart * TRAP.apart)) { if (!auto) say('close'); return; }
    if (this.trapCount(u.owner) >= TRAP.max) { // one too many: the oldest is given up
      const i = this.traps.findIndex(t => t.owner === u.owner);
      if (i >= 0) this.traps.splice(i, 1);
      else for (const e of this.ents.values()) if (e.type === 'crate' && e.rig === u.owner) { e.rig = -1; break; }
    }
    if (crate) { crate.rig = u.owner; crate.spot = 0; say('crate', crate.x, crate.y); }
    else {
      const x = mast ? mast.x : u.x, y = mast ? mast.y : u.y;
      this.traps.push({ id: this.trapId++, owner: u.owner, x, y, mast: mast ? mast.id : 0, spot: 0, arm: this.tick });
      say(mast ? 'mast' : 'set', x, y);
    }
    u.abilCd = sec(UNITS[u.kind].ability.cd);
  }
  trapStep(units: Ent[]) {
    this.traps = this.traps.filter(t => {
      if (!this.players[t.owner].alive) return false;
      const live = this.tick >= t.arm;
      const mast = t.mast ? this.get(t.mast) : undefined;
      let hit = false;
      for (const u of units) {
        if (u.hp <= 0 || u.gar || u.broken || !this.isEnemy(t.owner, u.owner) || UNITS[u.kind].cls === 'air') continue;
        const d2 = dist2(u, t);
        if (UNITS[u.kind].captures && d2 <= HIDDEN.near * HIDDEN.near) { this.events.push({ t: 'trap', owner: u.owner, prev: t.owner, x: t.x, y: t.y, kind: 'defused' }); return false; }
        if (live && !mast && d2 < TRAP.trigger * TRAP.trigger) hit = true;
      }
      if (hit) this.trapBlast(t.owner, t.x, t.y, TRAP.r);
      return !hit;
    });
  }
  // player p has just broken the hold on mast m: a trap on it goes off under everyone round it
  mastTrap(m: Ent, p: number) {
    const i = this.traps.findIndex(t => t.mast === m.id); if (i < 0) return;
    const t = this.traps[i]; this.traps.splice(i, 1);
    if (this.isEnemy(t.owner, p)) this.trapBlast(t.owner, m.x, m.y, RULES.towerRadius);
  }
  trapBlast(owner: number, x: number, y: number, r: number) {
    this.events.push({ t: 'boom', owner, x, y, x2: r });
    this.events.push({ t: 'trap', owner, x, y, kind: 'sprung' });
    for (const e of this.ents.values()) {
      if (e.type !== 'unit' || !this.isEnemy(owner, e.owner) || e.hp <= 0 || UNITS[e.kind].cls === 'air') continue;
      const rr = r + e.radius;
      if (dist2(e, { x, y }) <= rr * rr) this.hurt(e, TRAP.dmg * (this.crowded(e) ? BOMB.crowd : 1), null, owner, true);
    }
  }
  // an explosion of `owner` clears enemy traps lying under it
  clearTraps(owner: number, x: number, y: number, r: number) {
    if (!this.traps.length) return;
    this.traps = this.traps.filter(t => {
      if (t.mast || !this.isEnemy(owner, t.owner) || dist2(t, { x, y }) > r * r) return true;
      this.events.push({ t: 'trap', owner, prev: t.owner, x: t.x, y: t.y, kind: 'defused' });
      return false;
    });
  }

  // ---------- commander powers ----------
  addCp(pid: number, v: number) {
    const pl = this.players[pid]; if (!pl || !pl.alive) return;
    const before = pl.cp; pl.cp = Math.min(CP.max, pl.cp + v); pl.stats.cpEarned += pl.cp - before;
  }

  // may this player aim this power here? Inside the map, and somewhere their team has seen (the flare goes anywhere)
  canAim(pid: number, kind: PowerKind, x: number, y: number) {
    if (!(x >= 0 && y >= 0 && x <= this.map.w && y <= this.map.h)) return false;
    if (POWERS[kind].aimAnywhere) return true;
    return this.exploredBy(pid, x, y);
  }
  cellOf(x: number, y: number) { const cx = Math.floor(x / SIGHT.cell), cy = Math.floor(y / SIGHT.cell); return cx < 0 || cy < 0 || cx >= this.sCols || cy >= this.sRows ? -1 : cy * this.sCols + cx; }
  visibleTo(pid: number, x: number, y: number) { const i = this.cellOf(x, y); return i >= 0 && this.vis[this.teams[pid]][i] === 1; }
  exploredBy(pid: number, x: number, y: number) { const i = this.cellOf(x, y); return i >= 0 && this.seen[this.teams[pid]][i] === 1; }
  // is anything able to hide right now? (a dust screen down, or someone has sniper Camouflage) - skips the checks otherwise
  hiding() { if (this.zones.length || this.shots.length || this.sneaky) return true; for (const p of this.players) if (p.camo) return true; return false; }
  // is sniper e camouflaged right now (before flares)? The owner sees it drawn faded.
  camoActive(e: Ent) { return e.kind === 'sniper' && e.owner >= 0 && this.players[e.owner].camo && e.stillT >= SNIPER.stillTime && e.revealT <= 0; }
  // is sniper e in camouflage against viewer pid? (researched, kept still, not just fired, not lit by pid's team's flare)
  camoHidden(e: Ent, pid: number) {
    if (e.type !== 'unit' || !this.camoActive(e)) return false;
    for (const z of this.zones) if ((z.kind === 'flare' || z.kind === 'spy') && this.tick < z.end && this.isAlly(z.owner, pid) && dist2(e, z) <= z.r * z.r) return false;
    return true;
  }
  // is enemy unit e hidden from viewer `pid` (standing at vx, vy) by its own side's dust screen or sniper camouflage?
  screened(e: Ent, pid: number, vx: number, vy: number) {
    if (e.type !== 'unit') return false;
    if (this.concealed(e, pid)) return true;
    if (this.camoHidden(e, pid)) {
      const see = SNIPER.seeIn + e.radius;
      return (e.x - vx) * (e.x - vx) + (e.y - vy) * (e.y - vy) > see * see;
    }
    const see = STRIKE.screenSeeIn + e.radius;
    if ((e.x - vx) * (e.x - vx) + (e.y - vy) * (e.y - vy) <= see * see) return false;
    if (e.fadeT > 0) return true;
    for (const s of this.shots) if (s.side === 'veil' && this.tick >= s.start && this.isAlly(s.owner, e.owner) && dist2(e, s) <= s.r * s.r) return true; // inside the Hunting Wind
    for (const z of this.zones) {
      if ((z.kind !== 'screen' && z.kind !== 'ambush') || this.tick < z.start || !this.isAlly(z.owner, e.owner)) continue;
      if ((e.x - z.x) * (e.x - z.x) + (e.y - z.y) * (e.y - z.y) <= z.r * z.r) return true;
    }
    return false;
  }
  // can player pid see thing e right now? (own and allied things always; enemies in sight and not in a dust screen
  // unless one of pid's team is right next to them)
  canSee(pid: number, e: Ent) {
    if (e.owner >= 0 && this.isAlly(pid, e.owner)) return true;
    const r = e.radius * 0.7;
    const inSight = this.visibleTo(pid, e.x, e.y) || this.visibleTo(pid, e.x + r, e.y) || this.visibleTo(pid, e.x - r, e.y) || this.visibleTo(pid, e.x, e.y + r) || this.visibleTo(pid, e.x, e.y - r);
    if (!inSight) return false;
    if (e.type === 'unit' && this.underground(e) && this.concealed(e, pid)) return false;
    if (e.type === 'unit' && this.hiding() && !this.disguisedTo(e, pid) && this.screened(e, pid, -1e9, -1e9)) {
      const see = (this.camoHidden(e, pid) ? SNIPER.seeIn : STRIKE.screenSeeIn) + e.radius;
      for (const o of this.ents.values()) if ((o.type === 'unit' || o.type === 'bld') && o.owner >= 0 && this.isAlly(pid, o.owner) && dist2(o, e) <= see * see) return true;
      return false;
    }
    return true;
  }

  updateSight() {
    const C = this.sCols, R = this.sRows, cell = SIGHT.cell;
    for (const v of this.vis) v.fill(0);
    const stamp = (team: number, x: number, y: number, r: number) => {
      const vis = this.vis[team], seen = this.seen[team];
      const c0 = Math.max(0, Math.floor((x - r) / cell)), c1 = Math.min(C - 1, Math.floor((x + r) / cell));
      const r0 = Math.max(0, Math.floor((y - r) / cell)), r1 = Math.min(R - 1, Math.floor((y + r) / cell));
      const rr = r * r;
      for (let cy = r0; cy <= r1; cy++) {
        const dy = (cy + 0.5) * cell - y;
        for (let cx = c0; cx <= c1; cx++) { const dx = (cx + 0.5) * cell - x; if (dx * dx + dy * dy <= rr) { const i = cy * C + cx; vis[i] = 1; seen[i] = 1; } }
      }
    };
    for (const e of this.ents.values()) {
      if (e.owner < 0) continue;
      const r = sightOf(e) * this.wx.sight * (e.type === 'unit' && this.night > 0 ? 1 - (1 - DAYNIGHT.sight) * this.night : 1) * (this.upHigh(e) ? HEIGHT.sight : 1) * (e.dimT > 0 ? SIDE_POWER.storm : 1); if (r && !e.decoy) stamp(this.teams[e.owner], e.x, e.y, r);
    }
    for (const e of this.ents.values()) if (e.kind === 'super') for (let t = 0; t < this.vis.length; t++) stamp(t, e.x, e.y, SUPER.seen); // everybody knows where these stand
    for (const z of this.zones) if ((z.kind === 'flare' || z.kind === 'spy') && this.tick < z.end) stamp(this.teams[z.owner], z.x, z.y, z.r);
  }

  // d: the power it belongs to (some do less to vehicles or buildings)
  powerSplash(owner: number, x: number, y: number, r: number, dmg: number, d?: PowerDef, quiet = false) {
    if (!quiet) { this.events.push({ t: 'boom', owner, x, y, x2: r }); this.events.push({ t: 'strike', owner, x, y, x2: r }); }
    this.clearTraps(owner, x, y, r);
    for (const e of this.ents.values()) {
      if ((e.type !== 'unit' && e.type !== 'bld') || !this.isEnemy(owner, e.owner) || e.hp <= 0) continue;
      const c = e.type === 'unit' ? UNITS[e.kind].cls : 'bld'; if (c === 'air') continue;
      const rr = r + e.radius;
      if (dist2(e, { x, y }) <= rr * rr) this.hurt(e, dmg * ((c === 'veh' ? d?.vsVeh : c === 'bld' ? d?.vsBld : 1) ?? 1), null, owner, true);
    }
  }
  // units in a power's circle: its own side's (mine) or the enemy's, whole and alive, nearest the middle first
  inZone(z: Zone, mine: boolean): Ent[] {
    const out: Ent[] = [];
    for (const e of this.ents.values()) {
      if (e.type !== 'unit' || e.hp <= 0 || (mine ? e.owner !== z.owner || e.decoy : !this.isEnemy(z.owner, e.owner))) continue;
      const rr = z.r + e.radius; if (dist2(e, z) <= rr * rr) out.push(e);
    }
    return out.sort((a, b) => dist2(a, z) - dist2(b, z) || a.id - b.id);
  }
  // free, flat ground for a building of radius r, as near to x, y as there is (null: none near)
  openGround(x: number, y: number, r: number): { x: number; y: number } | null {
    const free = (px: number, py: number) => {
      if (px < r || py < r || px > this.map.w - r || py > this.map.h - r || this.grid.isBlockedAt(px, py)) return false;
      for (const a of RING8) if (this.grid.isBlockedAt(px + a[0] * r, py + a[1] * r)) return false;
      for (const e of this.ents.values()) if (e.type === 'bld' || e.type === 'tower' || e.type === 'site' || e.type === 'derrick') { const rr = r + e.radius + 4; if (dist2(e, { x: px, y: py }) < rr * rr) return false; }
      return true;
    };
    for (const k of [0, 30, 60, 90, 120]) for (const a of k ? RING8 : [[0, 0]]) if (free(x + a[0] * k, y + a[1] * k)) return { x: x + a[0] * k, y: y + a[1] * k };
    return null;
  }
  // a finished building put down by a power; life: ticks it stands (0 = for good)
  putDown(kind: string, owner: number, x: number, y: number, life: number) {
    const b = this.spawnBld(kind, owner, x, y, 0, -1, true); b.dieT = life;
    this.events.push({ t: 'strike', owner, x, y, x2: 30, kind: 'drop' });
    return b;
  }

  powerStep() {
    const t = this.tick, P = SIDE_POWER;
    const done = (z: Zone, d: PowerDef) => (d.line ? z.n >= d.line.bombs : d.shells ? z.n >= d.shells : z.n > 0);
    for (const z of this.zones) {
      if (t < z.start) continue;
      const pl = this.players[z.owner], d = powerOf(pl.side, z.kind), age = t - z.start;
      if (d.line) { // bombs walk along the strip, one every 3 ticks
        if (age % 3 === 0 && !done(z, d)) {
          const k = (z.n / (d.line.bombs - 1) - 0.5) * d.line.len;
          this.powerSplash(z.owner, z.x + z.dx * k, z.y + z.dy * k, z.r, d.dmg!, d); z.n++;
        }
        continue;
      }
      if (d.shells) { // shells, rockets, spores or crystals all over the circle
        if (age % Math.max(1, Math.floor((z.end - z.start) / d.shells)) === 0 && !done(z, d)) {
          let px = 0, py = 0;
          for (let k = 0; k < 8; k++) { px = (this.rng.next() * 2 - 1) * z.r; py = (this.rng.next() * 2 - 1) * z.r; if (px * px + py * py <= z.r * z.r) break; }
          this.powerSplash(z.owner, z.x + px, z.y + py, d.shellR!, d.dmg!, d); z.n++;
        }
        continue;
      }
      // these work for as long as they last
      switch (z.kind) {
        case 'rally': case 'blood':
          if (age % 10 === 0) for (const e of this.inZone(z, true)) { if (z.kind === 'rally') e.rallyT = Math.max(e.rallyT, 12); else e.bloodT = Math.max(e.bloodT, 12); }
          continue;
        case 'storm': // enemies, their guns and turrets included
          if (age % 10 === 0) for (const e of this.ents.values()) {
            if ((e.type !== 'unit' && e.type !== 'bld') || !this.isEnemy(z.owner, e.owner)) continue;
            const rr = z.r + e.radius; if (dist2(e, z) <= rr * rr) e.dimT = Math.max(e.dimT, 12);
          }
          continue;
        case 'repair':
          if (age % 10 === 0 && t < z.end) {
            const share = d.share! / Math.max(1, (z.end - z.start) / 10);
            for (const e of this.ents.values()) {
              if ((e.type !== 'unit' && e.type !== 'bld') || e.decoy || e.owner !== z.owner || e.hp <= 0 || e.broken || !e.built || e.hp >= this.hpCap(e)) continue;
              if (d.only && (e.type !== 'unit' || (d.only === 'inf' && UNITS[e.kind].cls !== 'inf'))) continue;
              const rr = z.r + e.radius;
              if (dist2(e, z) <= rr * rr) { e.hp = Math.min(this.hpCap(e), e.hp + e.maxHp * share); if (z.n++ % 4 === 0) this.events.push({ t: 'heal', owner: z.owner, x: e.x, y: e.y }); }
            }
          }
          continue;
        case 'aircover': case 'gunship': { // the aircraft themselves cannot be hit: they are gone before anybody turns a gun on them
          const air = z.kind === 'aircover';
          if (age % (air ? P.airEvery : P.gunEvery) || t >= z.end) continue;
          const tg = this.inZone(z, false).filter(e => (UNITS[e.kind].cls === 'air') === air && !e.broken && this.canSee(z.owner, e));
          if (!tg.length) continue;
          const e = tg[z.n++ % tg.length], a = RING8[Math.floor(age / 10 + (air && z.n % 2 ? 4 : 0)) % 8]; // each in turn
          this.events.push({ t: 'shot', owner: z.owner, x: z.x + a[0] * z.r * 0.6, y: z.y + a[1] * z.r * 0.6, x2: e.x, y2: e.y, cls: 'air', kind: 'gunship' });
          if (air) this.hurt(e, d.dmg!, null, z.owner); else this.powerSplash(z.owner, e.x, e.y, d.shellR!, d.dmg!, d, true);
          continue;
        }
      }
      // everything else happens once
      if (z.n) continue;
      z.n = z.kind === 'dome' ? 0.001 : 1; // (a dome counts what it has soaked up)
      const say = (kind: string = z.kind, x2 = z.r) => this.events.push({ t: 'strike', owner: z.owner, x: z.x, y: z.y, x2, kind });
      const T = z.end - z.start;
      if (d.units) { // reinforcements, as many as there is room for
        const list = d.units.map(k => (isAlien(pl.side) ? raceKind(pl.side, k) : k));
        list.forEach((k, i) => {
          if (!UNITS[k] || pl.pop + UNITS[k].pop > pl.popCap) return;
          const a = RING8[Math.floor(i * 8 / list.length)], u = this.spawnUnit(k, z.owner, z.x + a[0] * 34, z.y + a[1] * 34); pl.pop += UNITS[k].pop; u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.anchorX = u.x; u.anchorY = u.y;
        });
        say('drop', 40);
        continue;
      }
      switch (z.kind) {
        case 'drop': {
          const c = this.newEnt('crate', 'drop', -1, z.x, z.y, 1, 14); c.value = d.value!; if (d.rigged) c.rig = z.owner;
          say('drop', 30); break;
        }
        case 'sentry': { const p = this.openGround(z.x, z.y, BLDS.turret.radius); if (p) this.putDown('turret', z.owner, p.x, p.y, P.sentry).lvl = 2; break; }
        case 'trench': for (const k of [-1, 1]) { const p = this.openGround(z.x - z.dy * k * P.trenchGap, z.y + z.dx * k * P.trenchGap, BLDS.trench.radius); if (p) this.putDown('trench', z.owner, p.x, p.y, 0); } break;
        case 'wall':
          for (let i = 0; i < P.wall.n; i++) {
            const k = (i - (P.wall.n - 1) / 2) * P.wall.gap, x = z.x - z.dy * k, y = z.y + z.dx * k;
            if (x < 0 || y < 0 || x > this.map.w || y > this.map.h || this.grid.isBlockedAt(x, y)) continue;
            if ([...this.ents.values()].some(e => (e.type === 'bld' || e.type === 'tower' || e.type === 'site' || e.type === 'derrick') && e.kind !== 'bonewall' && dist2(e, { x, y }) < (e.radius + 20) * (e.radius + 20))) continue;
            this.putDown('bonewall', z.owner, x, y, P.wall.life);
          }
          break;
        case 'airlift': {
          const hq = this.get(pl.hq); if (!hq) break;
          const us = this.inZone(z, true).filter(e => !e.gar && !e.broken).slice(0, d.max), to = this.formation(us, hq.rallyX, hq.rallyY);
          us.forEach((u, i) => {
            this.events.push({ t: 'blink', owner: u.owner, x: u.x, y: u.y, x2: to[i].x, y2: to[i].y });
            u.x = to[i].x; u.y = to[i].y; u.order = { t: 'idle', x: u.x, y: u.y, target: 0 }; u.path = []; u.anchorX = u.x; u.anchorY = u.y;
          });
          break;
        }
        case 'emp': case 'stasis': // shut enemy machines down / freeze enemy ground units
          for (const e of this.inZone(z, false)) { const c = UNITS[e.kind].cls; if (!e.broken && (z.kind === 'emp' ? c !== 'inf' : c !== 'air')) e.stunT = Math.max(e.stunT, sec(z.kind === 'emp' ? P.empStun : P.stasisStun)); }
          say(); break;
        case 'cruise': this.powerSplash(z.owner, z.x, z.y, z.r, d.dmg!, d); break;
        case 'surge':
          for (const e of this.inZone(z, true)) { e.sh = Math.max(e.sh, UNITS[e.kind].shield || 0); e.hp = Math.min(this.hpCap(e), e.hp + e.maxHp * d.share!); this.events.push({ t: 'heal', owner: z.owner, x: e.x, y: e.y }); }
          break;
        case 'overcharge': for (const e of this.inZone(z, true)) if (UNITS[e.kind].shield) { e.sh = UNITS[e.kind].shield! * P.overcharge; e.overT = T; this.events.push({ t: 'heal', owner: z.owner, x: e.x, y: e.y }); } break;
        case 'reboot':
          for (const e of this.inZone(z, true)) {
            if (e.broken) this.standUp(e); else if (e.hp < this.hpCap(e)) e.hp = Math.min(this.hpCap(e), e.hp + e.maxHp * d.share!); else continue;
            this.events.push({ t: 'heal', owner: z.owner, x: e.x, y: e.y });
          }
          break;
        case 'takeover': { // the vehicles worth most that it can see
          const price = (e: Ent) => UNITS[e.kind].s + UNITS[e.kind].p;
          const got = this.inZone(z, false).filter(e => this.canTake(e, z.owner) && this.canSee(z.owner, e)).sort((a, b) => price(b) - price(a) || dist2(a, z) - dist2(b, z) || a.id - b.id);
          for (const e of got.slice(0, d.max)) this.takeOver(e, z.owner, z.x, z.y);
          break;
        }
        case 'minefield':
          for (let i = 0; i < P.mines; i++) {
            const a = i ? RING8[i * 2 - 1] : [0, 0], r = z.r * 0.65;
            this.traps.push({ id: this.trapId++, owner: z.owner, x: z.x + a[0] * r, y: z.y + a[1] * r, mast: 0, spot: 0, arm: t + P.mineArm });
          }
          break;
        case 'promote': for (const e of this.inZone(z, true).filter(e => e.vet < 3).slice(0, d.max)) this.setRank(e, e.vet + 1); break;
        case 'mask': for (const e of this.inZone(z, true)) { e.maskT = T; e.revealT = 0; } break;
        case 'fade': for (const e of this.inZone(z, true)) e.fadeT = T; break;
        case 'pounce': for (const e of this.inZone(z, true)) e.dashT = T; break;
        case 'mirror': for (const e of this.inZone(z, true)) e.mirrorT = T; break;
        case 'overclock': for (const e of this.inZone(z, true)) if (!e.broken) e.clockT = T; break;
        case 'howl': for (const e of this.inZone(z, false)) e.howlT = P.howlT; say(); break;
        case 'quake':
          for (const e of this.inZone(z, false)) if (UNITS[e.kind].cls !== 'air') e.quakeT = P.quakeT;
          for (const e of [...this.ents.values()]) if (e.type === 'bld' && this.isEnemy(z.owner, e.owner) && e.hp > 0) { const rr = z.r + e.radius; if (dist2(e, z) <= rr * rr) this.hurt(e, d.dmg!, null, z.owner, true); }
          say(); break;
        case 'blackout':
          for (const e of this.ents.values()) if (e.type === 'tower' && this.isEnemy(z.owner, e.owner)) { const rr = z.r + e.radius; if (dist2(e, z) <= rr * rr) e.offT = T; }
          say(); break;
        case 'bounty': pl.bountyT = z.end; break;
        case 'scrap': case 'wrecks': {
          const here = this.wrecks.filter(w => t < w.until && dist2(w, z) <= z.r * z.r).sort((a, b) => dist2(a, z) - dist2(b, z)).slice(0, d.max ?? 99);
          if (z.kind === 'scrap') {
            const v = Math.min(P.scrapMax, Math.floor(here.reduce((n, w) => n + w.v, 0) * d.share!)); pl.supply += v; pl.stats.supplyEarned += v;
            this.events.push({ t: 'crate', owner: z.owner, x: z.x, y: z.y, x2: v, kind: 'scrap' });
            for (const w of here) this.events.push({ t: 'heal', owner: z.owner, x: w.x, y: w.y });
          } else for (const w of here) this.powerSplash(z.owner, w.x, w.y, d.shellR!, d.dmg!, d);
          this.wrecks = this.wrecks.filter(w => !here.includes(w));
          break;
        }
        case 'mirage':
          for (const e of this.inZone(z, true).filter(e => !e.gar && !e.broken && UNITS[e.kind].dmg > 0).slice(0, d.max)) {
            const c = this.spawnUnit(e.kind, z.owner, e.x + 30, e.y + 30); c.decoy = true; c.dieT = P.mirageT;
            c.hp = e.hp; c.sh = e.sh; c.men = e.men; c.vet = e.vet; c.fx = e.fx; c.fy = e.fy; c.order = { ...e.order }; c.path = e.path.map(p => ({ ...p })); c.anchorX = c.x; c.anchorY = c.y;
          }
          break;
      }
    }
    this.zones = this.zones.filter(z => {
      if (z.kind === 'dome' && z.n >= P.dome) return false; // worn through
      const d = powerOf(this.players[z.owner].side, z.kind);
      return t < z.end || (t >= z.start ? !!(d.line || d.shells) && !done(z, d) : true);
    });
  }

  // ---------- superweapons ----------
  superOf(pid: number) { for (const e of this.ents.values()) if (e.type === 'bld' && e.kind === 'super' && e.owner === pid && e.hp > 0) return e; return undefined; }
  // is it charging but out of power?
  starved(b: Ent) { return b.chg > 0 && this.players[b.owner].power < SUPER.drain / TICK_HZ; }
  // it may land anywhere its team has seen
  canStrike(pid: number, x: number, y: number) { return x >= 0 && y >= 0 && x <= this.map.w && y <= this.map.h && this.exploredBy(pid, x, y); }
  // hurt one thing with it; a Command base stops losing health at its share, and always keeps some
  superHit(s: Shot, e: Ent, dmg: number, blast: boolean) {
    if (e.type === 'bld') dmg *= SUPERS[s.side].vsBld;
    if (e.kind === 'hq') {
      let h = s.hq.find(q => q[0] === e.id); if (!h) { h = [e.id, 0]; s.hq.push(h); }
      dmg = Math.min(dmg, (e.maxHp + e.shMax) * SUPER.hqMax - h[1], e.hp + e.sh - 1);
      if (dmg <= 0) return 0;
      h[1] += dmg;
    }
    const before = e.hp;
    this.hurt(e, dmg, null, s.owner, blast);
    return Math.max(0, before - Math.max(0, e.hp));
  }
  // enemies of it within r of x, y (aircraft only if it reaches them)
  superIn(s: Shot, x: number, y: number, r: number): Ent[] {
    const out: Ent[] = [], air = SUPERS[s.side].air;
    for (const e of this.ents.values()) {
      if ((e.type !== 'unit' && e.type !== 'bld') || e.hp <= 0 || !this.isEnemy(s.owner, e.owner) || (!air && e.type === 'unit' && UNITS[e.kind].cls === 'air')) continue;
      const rr = r + e.radius; if (dist2(e, { x, y }) <= rr * rr) out.push(e);
    }
    return out;
  }
  // where and when the n-th rod or rocket comes down (null: there is none)
  rodAt(s: Shot, n: number): { x: number; y: number; at: number } | null {
    const L = SUPER_FX.lane;
    if (s.side === 'us') return n < s.pts.length ? { x: s.pts[n].x, y: s.pts[n].y, at: s.start + n * SUPER_FX.rodGap } : null;
    if (s.side !== 'china' || n >= L.rows * L.per) return null;
    const row = Math.floor(n / L.per), i = n % L.per, along = ((row + 0.5) / L.rows - 0.5) * L.len + (i % 2 ? L.stagger : -L.stagger), side = (i - (L.per - 1) / 2) * L.gap;
    return { x: s.pts[0].x + s.dx * along - s.dy * side, y: s.pts[0].y + s.dy * along + s.dx * side, at: s.start + n * Math.floor(TICK_HZ / L.per) };
  }
  superStep(units: Ent[]) {
    const t = this.tick, F = SUPER_FX, PULSE = 5; // what lasts does its damage four times a second
    for (const s of this.shots) {
      if (t < s.start) continue;
      const d = SUPERS[s.side], age = t - s.start, say = (cls: string, x: number, y: number, r: number) => this.events.push({ t: 'super', owner: s.owner, x, y, x2: r, kind: s.side, cls });
      const bang = (x: number, y: number, r: number) => { this.clearTraps(s.owner, x, y, r); for (const e of this.superIn(s, x, y, r)) this.superHit(s, e, d.dmg, true); };
      if (age === 0 && d.aim !== 'rods' && d.aim !== 'lane') say('hit', s.x, s.y, s.r);
      switch (s.side) {
        case 'us':
          { const p = this.rodAt(s, s.n); if (p && t >= p.at) { s.n++; say('rod', p.x, p.y, s.r); bang(p.x, p.y, s.r); } }
          break;
        case 'china': {
          const p = this.rodAt(s, s.n); if (!p || t < p.at) break;
          s.n++; say('rod', p.x, p.y, F.lane.r); bang(p.x, p.y, F.lane.r);
          break;
        }
        case 'ashen':
          if (age === 0) bang(s.x, s.y, s.r);
          else if (age % TICK_HZ === 0) for (const e of this.superIn(s, s.x, s.y, s.r)) if (this.organic(e)) this.superHit(s, e, F.fumes, false);
          break;
        case 'android': {
          if (age % PULSE === 0) for (const e of this.superIn(s, s.x, s.y, s.r)) this.superHit(s, e, d.dmg * PULSE / TICK_HZ, false);
          const pl = this.players[s.owner];
          while (pl.alive && s.n < F.remake.max && s.v >= F.remake.per && pl.pop + UNITS.picket.pop <= pl.popCap) {
            s.v -= F.remake.per;
            const a = RING6[s.n % 6], u = this.spawnUnit('picket', s.owner, s.x + a[0] * 60, s.y + a[1] * 60); s.n++; pl.pop += UNITS.picket.pop;
            say('built', u.x, u.y, 20);
          }
          break;
        }
        case 'elders': {
          for (const u of units) { // dragged in, whatever they are trying to do
            if (u.hp <= 0 || u.gar || !this.isEnemy(s.owner, u.owner) || UNITS[u.kind].cls === 'air') continue;
            const g = Math.sqrt(dist2(u, s)); if (g > s.r || g < 6) continue;
            const k = Math.min(g, F.maw.pull / TICK_HZ) / g; this.nudge(u, (s.x - u.x) * k, (s.y - u.y) * k, false);
          }
          if (age % PULSE) break;
          let ate = 0; for (const e of this.superIn(s, s.x, s.y, F.maw.eat)) ate += this.superHit(s, e, d.dmg * PULSE / TICK_HZ, false);
          const hurt = units.filter(u => u.owner === s.owner && u.hp > 0 && !u.decoy && u.hp < this.hpCap(u));
          for (const u of hurt) { u.hp = Math.min(this.hpCap(u), u.hp + ate * F.maw.heal / hurt.length); if (ate > 0 && age % TICK_HZ === 0) this.events.push({ t: 'heal', owner: u.owner, x: u.x, y: u.y }); }
          break;
        }
        case 'shards': {
          if (age) break;
          const hit = this.superIn(s, s.x, s.y, s.r), us = hit.filter(e => e.type === 'unit');
          const near = us.map(u => { let n = 0; for (const o of units) if (o !== u && o.hp > 0 && this.isEnemy(s.owner, o.owner) && dist2(o, u) <= F.note.near * F.note.near) n++; return n; });
          for (const e of hit) if (e.sh > 0) { e.sh = 0; e.shT = t; this.events.push({ t: 'shieldDown', owner: e.owner, x: e.x, y: e.y, id: e.id, kind: e.kind }); }
          for (const e of hit) if (e.type === 'bld') this.superHit(s, e, d.dmg, false);
          us.forEach((u, i) => this.superHit(s, u, Math.min(F.note.max, d.dmg + F.note.per * near[i]), false));
          break;
        }
        case 'veil': {
          const dx = s.tx - s.x, dy = s.ty - s.y, g = Math.sqrt(dx * dx + dy * dy), v = F.wind / TICK_HZ;
          if (g > v) { s.x += dx / g * v; s.y += dy / g * v; } else { s.x = s.tx; s.y = s.ty; }
          if (age % PULSE === 0) for (const e of this.superIn(s, s.x, s.y, s.r)) this.superHit(s, e, d.dmg * PULSE / TICK_HZ, false);
          break;
        }
      }
    }
    this.shots = this.shots.filter(s => t < s.end || (s.side === 'us' && s.n < s.pts.length) || (s.side === 'china' && s.n < F.lane.rows * F.lane.per));
  }

  // checksum for desync detection in lockstep
  hash() {
    let h = 2166136261 >>> 0;
    const mix = (v: number) => { h ^= Math.floor(v * 16) | 0; h = Math.imul(h, 16777619) >>> 0; };
    mix(this.tick);
    for (const e of this.ents.values()) {
      mix(e.id); mix(e.owner); mix(e.x); mix(e.y); mix(e.hp); mix(e.sellT); mix(e.vet); mix(e.lvl); mix(e.upProg); mix(e.stunT); mix(e.breachEnd); mix(e.laser); mix(e.gen); mix(e.upGen); mix(e.dcd); mix(e.stillT); mix(e.revealT); mix(e.gar); mix(e.men); mix(e.moveT); mix(e.rig); mix(e.sh); mix(e.rallyT); mix(e.broken); mix(e.slowT); mix(e.jackT); if (e.chg) mix(e.chg);
      if (e.type !== 'crate') for (const v of [e.maskT, e.fadeT, e.overT, e.mirrorT, e.clockT, e.bloodT, e.dashT, e.howlT, e.quakeT, e.dimT, e.offT, e.dieT]) if (v) mix(v);
      for (const p of e.cargo) { mix(p.id); mix(p.hp); mix(p.sh); mix(p.men); }
    }
    for (const p of this.players) { mix(p.supply); mix(p.power); mix(p.cp); mix(p.pts); mix(p.bountyT); mix(p.loadout.length); }
    for (const z of this.zones) { mix(z.id); mix(z.x); mix(z.y); mix(z.n); }
    for (const s of this.shots) { mix(s.id); mix(s.x); mix(s.y); mix(s.n); mix(s.v); }
    for (const t of this.traps) { mix(t.id); mix(t.x); mix(t.y); }
    for (const w of this.wrecks) { mix(w.x); mix(w.y); }
    for (const f of this.fuses) { mix(f.x); mix(f.y); mix(f.at); }
    return h >>> 0;
  }
}
