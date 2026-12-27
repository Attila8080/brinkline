// Game data: every number that tuning will touch lives here.
// The simulation runs at a fixed TICK_HZ. All sim maths uses only + - * / sqrt floor,
// which IEEE-754 makes identical in every browser, so lockstep multiplayer stays in sync.

export const TICK_HZ = 20;

// Game speed: how many sim ticks run per real second (TICK_HZ * speed). The sim itself never
// changes, so every speed stays deterministic for lockstep. The host picks it online.
export const SPEEDS = { slow: 0.75, normal: 1, fast: 1.25 } as const;
export type SpeedKey = keyof typeof SPEEDS;
export const SPEED_NAMES: Record<SpeedKey, string> = { slow: 'Slow (0.75×)', normal: 'Normal', fast: 'Fast (1.25×)' };
export const sec = (s: number) => Math.round(s * TICK_HZ);

export type Cls = 'inf' | 'veh' | 'air';
export type AbilityKind = 'speed' | 'grenade' | 'rate' | 'armor' | 'heal' | 'dmg' | 'unload' | 'aimed' | 'trap' | 'detonate'
  | 'shield' | 'recharge' | 'overload' | 'blink' | 'brace' | 'sweep' // the aliens (DRIFT below)
  | 'rebuild' | 'override' | 'lock' | 'boost'; // the Recast (ANDROID below)

export interface UnitDef {
  race?: Alien; // alien unit: whose it is. base: the unit it is a version of (see RACES)
  base?: string;
  key: string; name: string; short: string; cls: Cls; tier: number;
  hp: number; dmg: number; range: number; minRange?: number; cd: number; // cd in ticks
  speed: number; // px per second
  s: number; p: number; pop: number; time: number; // cost supply, power; build seconds
  strong: Cls[]; weak: Cls[]; noAir?: boolean;
  hits?: Cls[]; // if set, it can only shoot units of these classes (never buildings)
  aoe?: number; vsBld?: number;
  heal?: number; capMul: number; radius: number;
  men?: number; // squad size: soldiers fall one by one as the squad loses health, and healing never brings one back
  seats?: number; // carries this many infantry squads (APC, Ox, Tortoise)
  fireOut?: boolean; // passengers shoot from inside (Tortoise)
  captures?: boolean; // gets into enemy buildings and takes them (Engineer, Sappers)
  field?: 'bunker' | 'trench'; // what it can build out on the map (FIELD below)
  sight?: number; // px, instead of the default for its class (SIGHT)
  spots?: number; // px at which it finds hidden things, instead of HIDDEN.near
  crowd?: number; // extra damage multiplier against squads of CROWD.men or more
  once?: boolean; // used up by its one attack (Rattler); shot down early it still goes off, weaker (BOMB.early)
  disguised?: boolean; // enemies see one of their own squads (Saboteurs, DISGUISE below)
  digs?: boolean; // hidden underground while it moves (Mole, DIG below)
  bonus?: Record<string, number>; // extra damage multiplier against these unit kinds
  resist?: Record<string, number>; // damage taken from these unit kinds is multiplied by this
  from: 'barracks' | 'garage' | 'airpad'; unique?: boolean;
  shield?: number; // second health bar that takes damage first and comes back by itself (SHIELD below)
  dome?: number; // px: projects its shield over its own side's units this close (Aegis, DOME below)
  hover?: boolean; // floats over water and crevasses
  android?: boolean; // repairs itself, squads included; on the ground it also comes back from its pieces (ANDROID below)
  relay?: number; // px: broken units of its side this close come back sooner (Relay)
  slows?: boolean; // vehicles it hits drive slower for a while (Kite)
  missiles?: number; // shots per salvo, each at a target of its own while there are enough (Quiver)
  ability: { kind: AbilityKind; name: string; cd: number; dur: number; mul?: number }; // mul: what an 'aimed' shot is multiplied by, instead of SNIPER.aimedMul
}

// Basic infantry carries rifles, and rifles hardly scratch a building: a base takes rockets, vehicles, aircraft or Engineers.
export const RIFLE_VS_BLD = 0.1;

export const UNITS: Record<string, UnitDef> = {
  scout: { key: 'scout', name: 'Scout', short: 'SCT', cls: 'veh', tier: 1, hp: 165, dmg: 7, range: 140, cd: sec(0.6), speed: 132,
    s: 85, p: 0, pop: 1, time: 8, strong: ['inf'], weak: ['air', 'veh'], capMul: 1.5, radius: 15, from: 'garage', spots: 150,
    ability: { kind: 'speed', name: 'Burst', cd: 15, dur: 3 } },
  apc: { key: 'apc', name: 'APC', short: 'APC', cls: 'veh', tier: 1, hp: 430, dmg: 6, range: 150, cd: sec(0.5), speed: 106,
    s: 125, p: 0, pop: 2, time: 11, strong: ['inf'], weak: ['veh', 'air'], capMul: 1, radius: 21, from: 'garage', seats: 3, field: 'bunker',
    ability: { kind: 'unload', name: 'Unload', cd: 0, dur: 0 } },
  rifle: { key: 'rifle', name: 'Rifle squad', short: 'RFL', cls: 'inf', tier: 1, hp: 235, dmg: 13, range: 150, cd: sec(0.7), speed: 67,
    s: 75, p: 0, pop: 2, time: 9, strong: ['air'], weak: ['veh'], vsBld: RIFLE_VS_BLD, capMul: 1, radius: 12, from: 'barracks', men: 3,
    ability: { kind: 'grenade', name: 'Grenade', cd: 18, dur: 0 } },
  rocket: { key: 'rocket', name: 'Rocket squad', short: 'RKT', cls: 'inf', tier: 1, hp: 195, dmg: 26, range: 175, cd: sec(1.4), speed: 61,
    s: 85, p: 0, pop: 2, time: 10, strong: ['veh'], weak: ['inf', 'air'], capMul: 1, radius: 12, from: 'barracks', men: 3,
    ability: { kind: 'rate', name: 'Lock-on', cd: 18, dur: 4 } },
  tank: { key: 'tank', name: 'Tank', short: 'TNK', cls: 'veh', tier: 2, hp: 590, dmg: 32, range: 185, cd: sec(1.3), speed: 67,
    s: 210, p: 40, pop: 4, time: 17, strong: ['inf'], weak: ['air'], capMul: 1, radius: 22, from: 'garage',
    ability: { kind: 'armor', name: 'Harden', cd: 20, dur: 4 } },
  gunship: { key: 'gunship', name: 'Gunship', short: 'GUN', cls: 'air', tier: 2, hp: 480, dmg: 19, range: 165, cd: sec(0.8), speed: 115,
    s: 165, p: 25, pop: 3, time: 16, strong: ['veh'], weak: ['inf'], capMul: 0, radius: 21, from: 'airpad',
    ability: { kind: 'speed', name: 'Afterburner', cd: 15, dur: 3 } },
  engineer: { key: 'engineer', name: 'Engineer', short: 'ENG', cls: 'inf', tier: 2, hp: 155, dmg: 0, range: 0, cd: sec(1), speed: 69,
    s: 110, p: 20, pop: 1, time: 9, strong: [], weak: ['inf', 'veh', 'air'], heal: 14, capMul: 2.5, radius: 10, from: 'barracks', captures: true,
    ability: { kind: 'heal', name: 'Patch', cd: 12, dur: 0 } },
  // Long-range marksman: shoots infantry only (no effect on vehicles, aircraft or buildings). Aimed shot = next shot x3.
  // With the Camouflage research (SNIPER below) a sniper that keeps still is hidden in the dust.
  sniper: { key: 'sniper', name: 'Sniper', short: 'SNP', cls: 'inf', tier: 2, hp: 130, dmg: 90, range: 290, cd: sec(2.5), speed: 60,
    s: 110, p: 20, pop: 2, time: 14, strong: ['inf'], weak: ['veh', 'air'], hits: ['inf'], capMul: 1, radius: 11, from: 'barracks',
    bonus: { engineer: 1.5 }, ability: { kind: 'aimed', name: 'Aimed shot', cd: 25, dur: 6 } },
  artillery: { key: 'artillery', name: 'Artillery', short: 'ART', cls: 'veh', tier: 3, hp: 300, dmg: 60, range: 390, minRange: 110, cd: sec(3), speed: 51,
    s: 300, p: 110, pop: 4, time: 22, strong: [], weak: ['inf', 'veh', 'air'], noAir: true, aoe: 55, vsBld: 2, capMul: 1, radius: 22, from: 'garage',
    ability: { kind: 'rate', name: 'Barrage', cd: 25, dur: 4 } },
  warden: { key: 'warden', name: 'Warden (super unit)', short: 'WDN', cls: 'veh', tier: 3, hp: 3120, dmg: 70, range: 220, cd: sec(1.5), speed: 43,
    s: 900, p: 380, pop: 12, time: 52, strong: ['inf', 'veh', 'air'], weak: [], vsBld: 1.5, capMul: 2, radius: 36, from: 'garage', unique: true,
    ability: { kind: 'dmg', name: 'Overdrive', cd: 30, dur: 6 } },
  // Air super unit: a flying carrier. Very slow, very tough, heavy missiles on a long reload, a drone screen that shoots
  // anything close and slowly repairs it (CARRIER below). One per player. Built to beat the Warden.
  carrier: { key: 'carrier', name: 'Carrier (air super unit)', short: 'CAR', cls: 'air', tier: 3, hp: 4600, dmg: 150, range: 320, cd: sec(8), speed: 28,
    s: 1100, p: 450, pop: 12, time: 62, strong: ['veh'], weak: [], aoe: 40, vsBld: 1.5, capMul: 0, radius: 48, from: 'airpad', unique: true,
    bonus: { warden: 2, tortoise: 1.5 }, resist: { warden: 0.6 },
    ability: { kind: 'rate', name: 'Missile salvo', cd: 40, dur: 10 } },

  // ---------- China: numbers of personnel (SIDES below) ----------
  // Bigger squads and more of them, each soldier and tank weaker than the US one. No sniper, gunship or air super unit.
  // A sniper drops one soldier a shot, so big squads take less from it (resist).
  runner: { key: 'runner', name: 'Runners', short: 'RUN', cls: 'inf', tier: 1, hp: 190, dmg: 9.5, range: 120, cd: sec(0.6), speed: 92,
    s: 60, p: 0, pop: 1, time: 6, strong: [], weak: ['veh'], vsBld: RIFLE_VS_BLD, capMul: 1.5, radius: 12, from: 'barracks', men: 4, sight: 390, spots: 150,
    resist: { sniper: 0.75 }, ability: { kind: 'speed', name: 'Sprint', cd: 15, dur: 3 } },
  guard: { key: 'guard', name: 'Guard squad', short: 'GRD', cls: 'inf', tier: 1, hp: 350, dmg: 14, range: 140, cd: sec(0.7), speed: 65,
    s: 100, p: 0, pop: 2, time: 10, strong: ['air'], weak: ['veh'], vsBld: RIFLE_VS_BLD, capMul: 1, radius: 13, from: 'barracks', men: 6,
    resist: { sniper: 0.75 }, ability: { kind: 'rate', name: 'Volley fire', cd: 20, dur: 4 } },
  // one heavy missile on a tripod: outranges tanks, reloads slowly. Made for armour, so half damage to buildings: six teams alone took a base
  lance: { key: 'lance', name: 'Lance team', short: 'LNC', cls: 'inf', tier: 1, hp: 185, dmg: 60, range: 230, cd: sec(3.2), speed: 62,
    s: 100, p: 0, pop: 2, time: 12, strong: ['veh'], weak: ['inf'], noAir: true, vsBld: 0.5, capMul: 1, radius: 11, from: 'barracks', men: 3,
    resist: { sniper: 0.75 }, ability: { kind: 'rate', name: 'Fast reload', cd: 22, dur: 5 } },
  mortar: { key: 'mortar', name: 'Mortar team', short: 'MRT', cls: 'inf', tier: 2, hp: 130, dmg: 32, range: 260, minRange: 90, cd: sec(3), speed: 60,
    s: 120, p: 20, pop: 2, time: 14, strong: ['inf'], weak: ['veh'], noAir: true, aoe: 36, vsBld: 1.5, capMul: 1, radius: 12, from: 'barracks', men: 3,
    resist: { sniper: 0.75 }, ability: { kind: 'rate', name: 'Rapid fire', cd: 22, dur: 5 } },
  sapper: { key: 'sapper', name: 'Sappers', short: 'SAP', cls: 'inf', tier: 2, hp: 170, dmg: 0, range: 0, cd: sec(1), speed: 66,
    s: 110, p: 20, pop: 1, time: 9, strong: [], weak: ['inf', 'veh', 'air'], heal: 10, capMul: 2.5, radius: 11, from: 'barracks', men: 2, captures: true, field: 'trench',
    resist: { sniper: 0.75 }, ability: { kind: 'heal', name: 'Patch', cd: 12, dur: 0 } },
  ox: { key: 'ox', name: 'Ox truck', short: 'OX', cls: 'veh', tier: 1, hp: 500, dmg: 3, range: 120, cd: sec(0.6), speed: 92,
    s: 130, p: 0, pop: 2, time: 11, strong: [], weak: ['veh', 'air'], capMul: 1, radius: 22, from: 'garage', seats: 5,
    ability: { kind: 'unload', name: 'Unload', cd: 0, dur: 0 } },
  mantis: { key: 'mantis', name: 'Mantis light tank', short: 'MNT', cls: 'veh', tier: 2, hp: 370, dmg: 22, range: 170, cd: sec(1.2), speed: 78,
    s: 125, p: 20, pop: 3, time: 10, strong: ['inf'], weak: ['air'], capMul: 1, radius: 18, from: 'garage',
    ability: { kind: 'speed', name: 'Dash', cd: 18, dur: 3 } },
  // missile vehicle for aircraft only; the answer to the US Carrier
  porcupine: { key: 'porcupine', name: 'Porcupine', short: 'PRC', cls: 'veh', tier: 2, hp: 340, dmg: 21, range: 230, cd: sec(0.8), speed: 72,
    s: 150, p: 30, pop: 3, time: 14, strong: ['air'], weak: [], hits: ['air'], capMul: 1, radius: 19, from: 'garage',
    bonus: { carrier: 1.5 }, ability: { kind: 'rate', name: 'Ripple fire', cd: 22, dur: 4 } },
  hornet: { key: 'hornet', name: 'Hornet swarm', short: 'HRN', cls: 'air', tier: 2, hp: 370, dmg: 14, range: 120, cd: sec(0.8), speed: 125,
    s: 100, p: 15, pop: 2, time: 9, strong: ['veh'], weak: ['inf'], capMul: 0, radius: 18, from: 'airpad', men: 6,
    ability: { kind: 'speed', name: 'Swarm', cd: 15, dur: 3 } },
  comet: { key: 'comet', name: 'Comet truck', short: 'CMT', cls: 'veh', tier: 3, hp: 280, dmg: 56, range: 330, minRange: 120, cd: sec(6.5), speed: 60,
    s: 280, p: 90, pop: 4, time: 20, strong: [], weak: ['veh', 'air'], noAir: true, aoe: 65, vsBld: 1.5, capMul: 1, radius: 22, from: 'garage',
    ability: { kind: 'rate', name: 'Double salvo', cd: 30, dur: 7 } },
  // super unit: a slow fortress. Three squads ride inside and shoot out of it. Cannot hit aircraft.
  tortoise: { key: 'tortoise', name: 'Tortoise (super unit)', short: 'TRT', cls: 'veh', tier: 3, hp: 4000, dmg: 85, range: 200, cd: sec(2.2), speed: 34,
    s: 900, p: 380, pop: 12, time: 52, strong: ['inf', 'veh'], weak: [], noAir: true, aoe: 35, vsBld: 1.5, capMul: 2, radius: 40, from: 'garage', unique: true,
    seats: 3, fireOut: true, ability: { kind: 'armor', name: 'Shell up', cd: 35, dur: 6 } },

  // ---------- The Ashen: subterfuge and explosives (SIDES below) ----------
  // The cheapest troops, and the ones that die fastest. No tank, no sniper. Their blasts hit crowded squads harder (crowd).
  raider: { key: 'raider', name: 'Raiders', short: 'RAI', cls: 'inf', tier: 1, hp: 168, dmg: 8.8, range: 145, cd: sec(0.7), speed: 70,
    s: 55, p: 0, pop: 1.3, time: 7, strong: ['air'], weak: ['veh'], vsBld: RIFLE_VS_BLD, capMul: 1, radius: 12, from: 'barracks', men: 4,
    ability: { kind: 'speed', name: 'Rush', cd: 18, dur: 3 } },
  tube: { key: 'tube', name: 'Tube team', short: 'TUB', cls: 'inf', tier: 1, hp: 158, dmg: 34, range: 178, cd: sec(2), speed: 64,
    s: 75, p: 0, pop: 1.3, time: 8, strong: ['veh'], weak: ['inf', 'air'], capMul: 1, radius: 11, from: 'barracks', men: 2,
    bonus: { mantis: 1.15 }, ability: { kind: 'rate', name: 'Quick load', cd: 20, dur: 4 } },
  coyote: { key: 'coyote', name: 'Coyote', short: 'COY', cls: 'veh', tier: 1, hp: 164, dmg: 8.6, range: 150, cd: sec(0.6), speed: 128,
    s: 95, p: 0, pop: 1.5, time: 9, strong: ['inf'], weak: ['air', 'veh'], capMul: 1.5, radius: 16, from: 'garage',
    ability: { kind: 'speed', name: 'Burst', cd: 15, dur: 3 } },
  mole: { key: 'mole', name: 'Mole', short: 'MOL', cls: 'veh', tier: 1, hp: 360, dmg: 4, range: 120, cd: sec(0.6), speed: 88,
    s: 110, p: 0, pop: 2, time: 11, strong: [], weak: ['veh', 'air'], capMul: 1, radius: 20, from: 'garage', seats: 3, digs: true,
    ability: { kind: 'unload', name: 'Surface', cd: 0, dur: 0 } },
  rigger: { key: 'rigger', name: 'Riggers', short: 'RIG', cls: 'inf', tier: 2, hp: 120, dmg: 5, range: 130, cd: sec(0.7), speed: 68,
    s: 80, p: 15, pop: 1, time: 9, strong: [], weak: ['veh'], capMul: 1, radius: 11, from: 'barracks', men: 2,
    ability: { kind: 'trap', name: 'Set trap', cd: 15, dur: 0 } },
  saboteur: { key: 'saboteur', name: 'Saboteurs', short: 'SAB', cls: 'inf', tier: 2, hp: 120, dmg: 0, range: 0, cd: sec(1), speed: 76,
    s: 90, p: 20, pop: 1, time: 9, strong: [], weak: ['inf', 'veh', 'air'], capMul: 2.5, radius: 10, from: 'barracks', men: 3, captures: true, disguised: true,
    ability: { kind: 'speed', name: 'Slip away', cd: 20, dur: 3 } },
  // remote-control bomb car: nobody inside, drives into its target and is used up
  rattler: { key: 'rattler', name: 'Rattler', short: 'RTL', cls: 'veh', tier: 2, hp: 210, dmg: 155, range: 16, cd: sec(5), speed: 118,
    s: 90, p: 15, pop: 1.2, time: 10, strong: ['inf'], weak: ['veh'], noAir: true, aoe: 80, vsBld: 1.6, crowd: 1.3, capMul: 0, radius: 16, from: 'garage', once: true,
    ability: { kind: 'detonate', name: 'Detonate', cd: 0, dur: 0 } },
  flak: { key: 'flak', name: 'Flak wagon', short: 'FLK', cls: 'veh', tier: 2, hp: 310, dmg: 13, range: 205, cd: sec(0.5), speed: 84,
    s: 130, p: 20, pop: 3, time: 13, strong: ['air'], weak: ['veh'], capMul: 1, radius: 19, from: 'garage',
    bonus: { carrier: 1.5 }, ability: { kind: 'rate', name: 'Full burst', cd: 22, dur: 4 } },
  crow: { key: 'crow', name: 'Crow', short: 'CRW', cls: 'air', tier: 2, hp: 225, dmg: 40, range: 45, cd: sec(3.5), speed: 122,
    s: 115, p: 25, pop: 2, time: 12, strong: ['veh'], weak: ['inf'], noAir: true, aoe: 40, vsBld: 1.3, crowd: 1.3, capMul: 0, radius: 18, from: 'airpad',
    ability: { kind: 'speed', name: 'Full throttle', cd: 15, dur: 3 } },
  drumfire: { key: 'drumfire', name: 'Drumfire', short: 'DRM', cls: 'veh', tier: 3, hp: 260, dmg: 62, range: 300, minRange: 100, cd: sec(5.5), speed: 58,
    s: 230, p: 75, pop: 4, time: 18, strong: ['inf'], weak: ['veh', 'air'], noAir: true, aoe: 70, vsBld: 2, crowd: 1.3, capMul: 1, radius: 22, from: 'garage',
    ability: { kind: 'rate', name: 'Rolling drums', cd: 28, dur: 6 } },
  // super unit: cheaper and weaker than a Warden, and it blows up a few seconds after it is destroyed (BOMB.hauler)
  hauler: { key: 'hauler', name: 'Hauler (super unit)', short: 'HAU', cls: 'veh', tier: 3, hp: 2700, dmg: 58, range: 200, cd: sec(1.3), speed: 46,
    s: 650, p: 280, pop: 10, time: 42, strong: ['inf', 'veh'], weak: ['air'], vsBld: 1.5, capMul: 2, radius: 38, from: 'garage', unique: true,
    ability: { kind: 'dmg', name: 'All guns', cd: 30, dur: 6 } },

  // ---------- The three alien races: few troops with shields (SIDES below) ----------
  // These are the shared starting numbers; RACES turns each entry into one unit per race.
  // Almost everything carries a shield that comes back when it is left alone. Dear, small squads; vehicles hover.
  hound: { key: 'hound', name: 'Hounds', short: 'HND', cls: 'inf', tier: 1, hp: 305, dmg: 23, range: 26, cd: sec(0.6), speed: 112,
    s: 75, p: 0, pop: 2, time: 7, strong: ['inf'], weak: ['veh'], hits: ['inf'], noAir: true, capMul: 0, radius: 12, from: 'barracks', men: 3, sight: 390, spots: 220,
    ability: { kind: 'speed', name: 'Pounce', cd: 15, dur: 3 } },
  trooper: { key: 'trooper', name: 'Shield troopers', short: 'STR', cls: 'inf', tier: 1, hp: 150, shield: 100, dmg: 15, range: 160, cd: sec(0.7), speed: 64,
    s: 120, p: 0, pop: 3, time: 11, strong: ['air'], weak: [], vsBld: RIFLE_VS_BLD, capMul: 1, radius: 12, from: 'barracks', men: 2,
    ability: { kind: 'shield', name: 'Surge', cd: 30, dur: 0 } },
  piercer: { key: 'piercer', name: 'Piercers', short: 'PIR', cls: 'inf', tier: 1, hp: 145, shield: 90, dmg: 36, range: 190, cd: sec(1.6), speed: 60,
    s: 130, p: 0, pop: 3, time: 13, strong: ['veh'], weak: ['inf'], capMul: 1, radius: 12, from: 'barracks', men: 2,
    ability: { kind: 'overload', name: 'Overload', cd: 25, dur: 8 } },
  binder: { key: 'binder', name: 'Binder', short: 'BND', cls: 'inf', tier: 2, hp: 110, shield: 90, dmg: 0, range: 0, cd: sec(1), speed: 70,
    s: 130, p: 25, pop: 1, time: 11, strong: [], weak: ['inf', 'veh', 'air'], heal: 14, capMul: 2.5, radius: 10, from: 'barracks', captures: true,
    ability: { kind: 'recharge', name: 'Recharge', cd: 12, dur: 0 } },
  skiff: { key: 'skiff', name: 'Skiff', short: 'SKF', cls: 'veh', tier: 1, hp: 120, shield: 60, dmg: 7, range: 145, cd: sec(0.6), speed: 122, hover: true,
    s: 105, p: 0, pop: 1, time: 9, strong: ['inf'], weak: ['veh', 'air'], capMul: 1.5, radius: 16, from: 'garage', seats: 1, sight: 390,
    ability: { kind: 'unload', name: 'Unload', cd: 0, dur: 0 } },
  drifter: { key: 'drifter', name: 'Drifter hover tank', short: 'DRF', cls: 'veh', tier: 2, hp: 400, shield: 240, dmg: 41, range: 190, cd: sec(1.4), speed: 72, hover: true,
    s: 260, p: 60, pop: 5, time: 19, strong: ['inf'], weak: ['air'], capMul: 1, radius: 22, from: 'garage',
    ability: { kind: 'blink', name: 'Blink', cd: 20, dur: 0 } },
  // no gun: its dome soaks up shots fired from outside at its own side's units inside (its own shield is the dome)
  aegis: { key: 'aegis', name: 'Aegis', short: 'AEG', cls: 'veh', tier: 2, hp: 300, shield: 600, dome: 130, dmg: 0, range: 0, cd: sec(1), speed: 64, hover: true,
    s: 170, p: 55, pop: 2, time: 17, strong: [], weak: [], capMul: 0, radius: 20, from: 'garage',
    ability: { kind: 'brace', name: 'Brace', cd: 30, dur: 6 } },
  manta: { key: 'manta', name: 'Manta', short: 'MNA', cls: 'air', tier: 2, hp: 250, shield: 130, dmg: 16.5, range: 165, cd: sec(0.8), speed: 112,
    s: 220, p: 60, pop: 4, time: 19, strong: ['veh'], weak: ['inf'], capMul: 0, radius: 22, from: 'airpad',
    ability: { kind: 'speed', name: 'Dive', cd: 15, dur: 3 } },
  needle: { key: 'needle', name: 'Needle', short: 'NDL', cls: 'veh', tier: 3, hp: 260, shield: 120, dmg: 175, range: 350, minRange: 90, cd: sec(6), speed: 52, hover: true,
    s: 300, p: 120, pop: 5, time: 23, strong: ['veh'], weak: ['inf'], noAir: true, vsBld: 1.4, capMul: 1, radius: 22, from: 'garage',
    bonus: { warden: 1.6, tortoise: 1.6 }, ability: { kind: 'aimed', name: 'Full charge', cd: 25, dur: 8, mul: 2 } },
  // super unit: walks on tall legs (it does not hover). No flying super unit on this side.
  strider: { key: 'strider', name: 'Strider (super unit)', short: 'STD', cls: 'veh', tier: 3, hp: 1900, shield: 1100, dmg: 72, range: 225, cd: sec(1.7), speed: 46,
    s: 920, p: 400, pop: 12, time: 54, strong: ['inf', 'veh'], weak: ['air'], aoe: 26, vsBld: 1.5, capMul: 2, radius: 38, from: 'garage', unique: true,
    ability: { kind: 'sweep', name: 'Sweep', cd: 25, dur: 0 } },

  // ---------- The Recast: androids that repair themselves and come back from their pieces (SIDES, ANDROID below) ----------
  // A little less health than the US units they match, which pays for that. Slow walkers. No flying super unit.
  picket: { key: 'picket', android: true, name: 'Pickets', short: 'PKT', cls: 'inf', tier: 1, hp: 186, dmg: 13, range: 155, cd: sec(0.7), speed: 60,
    s: 90, p: 0, pop: 2, time: 10, strong: ['air'], weak: ['veh'], vsBld: RIFLE_VS_BLD, capMul: 1, radius: 12, from: 'barracks', men: 3,
    ability: { kind: 'rate', name: 'Rapid fire', cd: 20, dur: 4 } },
  riveter: { key: 'riveter', android: true, name: 'Riveters', short: 'RVT', cls: 'inf', tier: 1, hp: 155, dmg: 40, range: 195, cd: sec(2), speed: 56,
    s: 105, p: 0, pop: 2, time: 12, strong: ['veh'], weak: ['inf', 'air'], capMul: 1, radius: 12, from: 'barracks', men: 2,
    ability: { kind: 'rate', name: 'Overcharge', cd: 20, dur: 4 } },
  mender: { key: 'mender', android: true, name: 'Mender', short: 'MDR', cls: 'inf', tier: 2, hp: 140, dmg: 0, range: 0, cd: sec(1), speed: 64,
    s: 130, p: 20, pop: 1, time: 10, strong: [], weak: ['inf', 'veh', 'air'], heal: 12, capMul: 1, radius: 10, from: 'barracks',
    ability: { kind: 'rebuild', name: 'Rebuild', cd: 18, dur: 0 } },
  cipher: { key: 'cipher', android: true, name: 'Cipher', short: 'CPH', cls: 'inf', tier: 2, hp: 135, dmg: 0, range: 0, cd: sec(1), speed: 68,
    s: 110, p: 25, pop: 1, time: 10, strong: [], weak: ['inf', 'veh', 'air'], capMul: 2.5, radius: 10, from: 'barracks', captures: true,
    ability: { kind: 'override', name: 'Override', cd: 40, dur: 0 } },
  // the fastest scout: one big wheel
  roller: { key: 'roller', android: true, name: 'Roller', short: 'RLR', cls: 'veh', tier: 1, hp: 131, dmg: 7, range: 140, cd: sec(0.6), speed: 138,
    s: 85, p: 0, pop: 1, time: 8, strong: ['inf'], weak: ['air', 'veh'], capMul: 1.5, radius: 15, from: 'garage', spots: 150, sight: 390,
    ability: { kind: 'speed', name: 'Burst', cd: 15, dur: 3 } },
  // walks on four legs; squads inside repair faster (ANDROID.inside)
  mule: { key: 'mule', android: true, name: 'Mule', short: 'MUL', cls: 'veh', tier: 1, hp: 390, dmg: 5, range: 145, cd: sec(0.5), speed: 90,
    s: 125, p: 0, pop: 2, time: 11, strong: ['inf'], weak: ['veh', 'air'], capMul: 1, radius: 21, from: 'garage', seats: 2,
    ability: { kind: 'unload', name: 'Unload', cd: 0, dur: 0 } },
  anvil: { key: 'anvil', android: true, name: 'Anvil', short: 'ANV', cls: 'veh', tier: 2, hp: 435, dmg: 34, range: 185, cd: sec(1.4), speed: 60,
    s: 215, p: 45, pop: 4, time: 18, strong: ['inf'], weak: ['air'], capMul: 1, radius: 22, from: 'garage',
    ability: { kind: 'lock', name: 'Lock down', cd: 20, dur: 5 } },
  relay: { key: 'relay', android: true, name: 'Relay', short: 'RLY', cls: 'veh', tier: 2, hp: 250, relay: 170, dmg: 0, range: 0, cd: sec(1), speed: 60,
    s: 160, p: 40, pop: 2, time: 15, strong: [], weak: [], capMul: 0, radius: 19, from: 'garage',
    ability: { kind: 'boost', name: 'Boost', cd: 30, dur: 8 } },
  kite: { key: 'kite', android: true, name: 'Kite', short: 'KIT', cls: 'air', tier: 2, hp: 320, dmg: 19, range: 130, cd: sec(0.8), speed: 118, slows: true,
    s: 150, p: 35, pop: 3, time: 15, strong: ['veh'], weak: ['inf'], capMul: 0, radius: 20, from: 'airpad',
    ability: { kind: 'speed', name: 'Burst', cd: 15, dur: 3 } },
  quiver: { key: 'quiver', android: true, name: 'Quiver', short: 'QVR', cls: 'veh', tier: 3, hp: 243, dmg: 24, range: 320, minRange: 100, cd: sec(5), speed: 54, missiles: 4,
    s: 290, p: 100, pop: 4, time: 21, strong: ['inf'], weak: ['veh'], aoe: 38, capMul: 1, radius: 22, from: 'garage',
    ability: { kind: 'rate', name: 'Double salvo', cd: 25, dur: 5 } },
  // super unit: an android as tall as a building. Like the Kite it repairs itself but does not come back.
  paragon: { key: 'paragon', android: true, name: 'Paragon (super unit)', short: 'PGN', cls: 'veh', tier: 3, hp: 2610, dmg: 72, range: 215, cd: sec(1.5), speed: 44,
    s: 920, p: 390, pop: 12, time: 53, strong: ['inf', 'veh', 'air'], weak: [], vsBld: 1.5, capMul: 2, radius: 36, from: 'garage', unique: true,
    ability: { kind: 'dmg', name: 'Full power', cd: 30, dur: 6 } },
};

export interface BldDef {
  key: string; name: string; short: string; hp: number; s: number; p: number; time: number; radius: number; tier: number;
  same?: boolean; // costs and stands the same whichever side builds it (a shield counts towards its health)
  trains?: string[]; income?: number; pincome?: number; max?: number; more?: number; gun?: { dmg: number; range: number; cd: number };
}

export const BLDS: Record<string, BldDef> = {
  hq: { key: 'hq', name: 'Command base', short: 'HQ', hp: 5000, s: 0, p: 0, time: 0, radius: 64, tier: 1, income: 3.4, gun: { dmg: 24, range: 230, cd: sec(0.8) } },
  outpost: { key: 'outpost', name: 'Outpost', short: 'OUT', hp: 1400, s: 350, p: 0, time: 38, radius: 50, tier: 1, income: 0.85, gun: { dmg: 8, range: 190, cd: sec(1) } },
  pad: { key: 'pad', name: 'Supply pad', short: 'SUP', hp: 500, s: 100, p: 0, time: 15, radius: 28, tier: 1, income: 3.4 },
  barracks: { key: 'barracks', name: 'Barracks', short: 'BRK', hp: 700, s: 150, p: 0, time: 19, radius: 31, tier: 1, trains: ['rifle', 'rocket', 'sniper', 'engineer'] },
  garage: { key: 'garage', name: 'Garage', short: 'GAR', hp: 800, s: 200, p: 0, time: 22, radius: 36, tier: 1, trains: ['scout', 'apc', 'tank', 'artillery', 'warden'] },
  airpad: { key: 'airpad', name: 'Airfield', short: 'AIR', hp: 700, s: 200, p: 25, time: 22, radius: 31, tier: 2, trains: ['gunship', 'carrier'] },
  turret: { key: 'turret', name: 'Turret', short: 'TUR', hp: 900, s: 120, p: 0, time: 15, radius: 25, tier: 1, gun: { dmg: 30, range: 230, cd: sec(0.8) } },
  // Power generator: makes the power of two level-1 masts (2 x RULES.towerPower) without holding any, so a side can tech
  // up and rush without taking masts first. No supply, no upgrades. As many as you like, each `more` supply dearer than the last. Not a mast: no laser, no score bonus.
  gen: { key: 'gen', name: 'Power generator', short: 'PWR', hp: 800, s: 350, p: 0, time: 40, radius: 29, tier: 1, pincome: 2 * 0.85, more: 100 },
  // the superweapon (SUPERS): one per player, and what it fires depends on the side that holds it
  super: { key: 'super', name: 'Superweapon', short: 'SPR', hp: 1500, s: 800, p: 150, time: 60, radius: 34, tier: 3, max: 1, same: true },
  // built in the field by an APC (BUNKER below), never in a base slot
  bunker: { key: 'bunker', name: 'Wooden bunker', short: 'BNK', hp: 650, s: 100, p: 0, time: 12, radius: 28, tier: 1 },
  // dug in the field by Sappers (TRENCH below)
  trench: { key: 'trench', name: 'Trench', short: 'TRN', hp: 450, s: 60, p: 0, time: 10, radius: 28, tier: 1 },
  // one piece of the Elders' Bone wall (a commander power): it only stands in the way
  bonewall: { key: 'bonewall', name: 'Bone wall', short: 'WAL', hp: 350, s: 0, p: 0, time: 0, radius: 27, tier: 1 },
};

// ---------- the alien races ----------
export type Alien = 'elders' | 'shards' | 'veil';
// What each race makes of the shared alien numbers (hp, shield, speed, price: times the entry in UNITS), its army limit, and the
// light of its shields and guns (rgb, hex, deep). A race may also replace single numbers of one unit (own).
export const RACES: Record<Alien, { hp: number; shield: number; speed: number; price: number; popCap: number; own?: Record<string, Partial<UnitDef>>; rgb: string; hex: string; deep: string }> = {
  elders: { hp: 1.28, shield: 0.85, speed: 0.9, price: 1.1, popCap: 45, rgb: '205,140,255', hex: '#cd8cff', deep: '#8a3fd6' },
  shards: { hp: 0.79, shield: 1.4, speed: 1, price: 1, popCap: 50, rgb: '190,225,255', hex: '#bee1ff', deep: '#5f94d0' },
  veil: { hp: 0.9, shield: 0.85, speed: 1.1, price: 0.9, popCap: 60, rgb: '95,240,220', hex: '#5ff0dc', deep: '#1fa898' },
};
export const ALIEN_KEYS = Object.keys(RACES) as Alien[];
export const isAlien = (s: unknown): s is Alien => ALIEN_KEYS.includes(s as Alien);
const ALIEN_UNITS = ['hound', 'trooper', 'piercer', 'binder', 'skiff', 'drifter', 'aegis', 'manta', 'needle', 'strider'];
// the Veil's units keep the plain key, the others are <race>_<unit>, the same names as their art
export const raceKind = (race: Alien, base: string) => (race === 'veil' ? base : race + '_' + base);
export const baseOf = (kind: string) => UNITS[kind]?.base || kind;
for (const base of ALIEN_UNITS) {
  const d = UNITS[base], five = (n: number) => Math.round(n / 5) * 5; // health, shields and prices in steps of 5
  for (const race of ALIEN_KEYS) {
    const R = RACES[race], key = raceKind(race, base);
    UNITS[key] = { ...d, key, base, race, hp: five(d.hp * R.hp), shield: d.shield && five(d.shield * R.shield), speed: Math.round(d.speed * R.speed), s: five(d.s * R.price), ...R.own?.[base] };
  }
}
export const UNIT_KEYS = Object.keys(UNITS);
// a table keyed by unit, with every alien entry repeated for each race
export function forRaces<T>(t: Record<string, T>): Record<string, T> {
  const out = { ...t }; for (const b of ALIEN_UNITS) if (b in t) for (const r of ALIEN_KEYS) out[raceKind(r, b)] = t[b]; return out;
}

// ---------- Sides ----------
// Who a player fights as. Buildings, masts, crates and tech are the same for everyone; the units and the commander powers (POWER_SETS) are not.
// A factory trains the units of the side that holds it, so a captured one works for its new owner's side.
export type Side = 'us' | 'china' | 'ashen' | 'android' | Alien;
export interface SideDef {
  name: string; short: string; info: string;
  skill?: { name: string; info: string }; // what this side is good at from the start 
  trains: Record<string, string[]>; // factory kind -> units
  start: [string, number, number][]; // units at the start: kind, px toward the middle of the map, px down
  crate: string[]; // what a vehicle crate can give
  popCap?: number; // instead of RULES.popCap
  rankBonus?: number; // instead of RANKS.bonus
  bldCost?: number; // what buildings cost it in supply, as a share of BLDS
  bldHp?: number; // health of the buildings it puts up, as a share of BLDS (the Command base it starts with is not affected, unless it has a shield)
  bldShield?: number; // its buildings, Command base included, carry a shield worth this share of their BLDS health (BLD_SHIELD)
}
function alien(race: Alien, name: string, short: string, info: string, skill: SideDef['skill']): SideDef {
  const k = (...bases: string[]) => bases.map(b => raceKind(race, b));
  return { name, short, info, skill, trains: { barracks: k('hound', 'trooper', 'piercer', 'binder'), garage: k('skiff', 'drifter', 'aegis', 'needle', 'strider'), airpad: k('manta') },
    start: [[raceKind(race, 'trooper'), 230, -30], [raceKind(race, 'hound'), 230, 30], [raceKind(race, 'skiff'), 265, 0]], crate: k('skiff', 'drifter', 'aegis', 'needle'),
    popCap: RACES[race].popCap, bldHp: 0.7, bldShield: 0.4 };
}
export const SIDES: Record<Side, SideDef> = {
  us: { name: 'United States', short: 'US', info: 'balanced, strong veterans',
    skill: { name: 'Veterans', info: 'Every rank a unit earns makes it 20% better. For China it is 10%.' },
    trains: { barracks: BLDS.barracks.trains!, garage: BLDS.garage.trains!, airpad: BLDS.airpad.trains! },
    start: [['rifle', 230, -30], ['rifle', 230, 30], ['scout', 265, 0]], crate: ['scout', 'apc', 'tank', 'artillery'] },
  china: { name: 'China', short: 'China', info: 'more troops, bigger squads',
    skill: { name: 'Strength in numbers', info: 'Bigger squads, and an army limit of 70.' },
    trains: { barracks: ['runner', 'guard', 'lance', 'mortar', 'sapper'], garage: ['ox', 'mantis', 'porcupine', 'comet', 'tortoise'], airpad: ['hornet'] },
    start: [['guard', 230, 0], ['runner', 235, -36], ['runner', 235, 36]], crate: ['ox', 'mantis', 'porcupine', 'comet'],
    popCap: 70, rankBonus: 0.1 },
  ashen: { name: 'The Ashen', short: 'Ashen', info: 'cheap, hidden, explosive',
    skill: { name: 'Hidden and explosive', info: 'Traps, disguises and tunnels, blasts that hit big squads harder, and buildings that cost 20% less.' },
    trains: { barracks: ['raider', 'tube', 'rigger', 'saboteur'], garage: ['coyote', 'mole', 'rattler', 'flak', 'drumfire', 'hauler'], airpad: ['crow'] },
    start: [['raider', 230, -30], ['raider', 230, 30], ['coyote', 265, 0]], crate: ['coyote', 'rattler', 'flak', 'drumfire'],
    bldCost: 0.8, bldHp: 0.8 },
  android: { name: 'The Recast', short: 'Recast', info: 'androids that come back from their pieces',
    skill: { name: 'Self-repair', info: 'Repairs itself slowly. Broken units pull back together unless you finish them off.' },
    trains: { barracks: ['picket', 'riveter', 'mender', 'cipher'], garage: ['roller', 'mule', 'anvil', 'relay', 'quiver', 'paragon'], airpad: ['kite'] },
    start: [['picket', 230, -30], ['picket', 230, 30], ['roller', 265, 0]], crate: ['roller', 'mule', 'anvil', 'quiver'] },
  elders: alien('elders', 'The Elders', 'Elders', 'aliens: slow, tough, drain life',
    { name: 'Life drain', info: 'Units heal by 8% of the damage they do to the health of soldiers and dogs. Vehicles, aircraft and buildings give nothing.' }),
  shards: alien('shards', 'The Shards', 'Shards', 'aliens: strong, fast shields',
    { name: 'Fast shields', info: 'Shields start to come back after 3 seconds and are full 5 seconds later. The other aliens need 18.5 seconds in all.' }),
  veil: alien('veil', 'The Veil', 'Veil', 'aliens: fast, light raiders',
    { name: 'Speed', info: 'Quick, cheap units and an army limit of 60, but thinner health and shields.' }),
};
// a building's full health and shield when this side puts it up
export function bldStats(kind: string, side: Side) {
  const d = BLDS[kind], S = SIDES[side];
  if (d.same) { const shield = Math.round(d.hp * (S.bldShield ?? 0) / ((S.bldHp ?? 1) + (S.bldShield ?? 0))); return { hp: S.bldShield ? d.hp - shield : d.hp, shield }; }
  return { hp: d.s > 0 || S.bldShield ? Math.round(d.hp * (S.bldHp ?? 1)) : d.hp, shield: Math.round(d.hp * (S.bldShield ?? 0)) };
}
export const SIDE_KEYS = Object.keys(SIDES) as Side[];
export const sideOf = (k: unknown): Side => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(SIDES, k) ? k as Side : 'us');
// Elders, drain: share of the damage done to the health of organic units that heals the attacker. shards: like SHIELD and DOME, but sooner and faster.
export const RACE_SKILL = { drain: 0.08, shards: { delay: sec(3), rate: 0.2, domeDelay: sec(4) } };
// the Command base trains its side's scout, so scouting needs no Garage
export const SCOUTS: Record<Side, string> = { us: 'scout', china: 'runner', ashen: 'coyote', android: 'roller', elders: 'elders_skiff', shards: 'shards_skiff', veil: 'skiff' };
export const trainsOf = (kind: string, side: Side): string[] | undefined => (kind === 'hq' ? [SCOUTS[side]] : SIDES[side].trains[kind]);
// what a building costs this side; have: how many it has already (Power generators get dearer)
export const bldCost = (kind: string, side: Side, have = 0) => ({ s: Math.round((BLDS[kind].s + (BLDS[kind].more ?? 0) * have) * (BLDS[kind].same ? 1 : SIDES[side].bldCost ?? 1)), p: BLDS[kind].p });
export const SLOT_BUILDS = ['pad', 'barracks', 'garage', 'airpad', 'turret', 'gen', 'super'];

// Derricks (Large maps, MC feedback 24 Dec): neutral bases to take over. Captured like a mast, then switched on for a
// one-off cost; each one held pays supply and speeds up training at all its owner's factories (up to buildMax derricks).
export const DERRICK = { cost: 150, income: 1.2, build: 0.05, buildMax: 3 }; // supply, supply/s (before supplyMul), +5% training speed each

export const TIERS = [
  null,
  null,
  { s: 200, p: 150, time: 60 }, // to tier 2 (MC, 24 Dec: teching was too easy on supply alone; power now matters, so masts do)
  { s: 300, p: 300, time: 75 }, // to tier 3
];

export const RULES = {
  startSupply: 400,
  startPower: 0,
  popCap: 60,
  upkeepAbove: 40, upkeepMul: 0.9,
  underdogMul: 1.2,
  towerPower: 0.85, towerSupply: 0.425, // per second
  supplyMul: 0.9, // all supply income (bases, pads, masts) x this; 0.9 = the 10% trim of 2026-12-16 (crates not affected)
  towerRadius: 70, captureTicks: sec(14),
  crateValue: 100, crateEvery: sec(35), crateMax: 5, crateRadius: 28,
  counterMul: 1.5, counteredMul: 0.67,
  vetKills: [2, 5, 9], // kills to reach Sergeant, Major, General (see RANKS)
  inputDelay: 2, // ticks between a command being issued and executed (lockstep buffer)
  hqSlots: 8, outpostSlots: 3, // 8 since the 26 Dec playtest: with 6 a base was full for most of a match and hardly anybody reached Tier 3
  outpostRange: 400, // a unit this close to an expansion site lets you build the outpost
  // selling: unfinished = full refund (cancel); finished = sellRefund, or 100% with Salvage Protocols
  sellRefund: 0.75, sellTime: sec(3), sellHitLock: sec(5),
};

// ---------- APC ----------
// Carries infantry only. Infantry ordered onto it walk up and climb in; clicking it again (or Unload) lets them out behind it.
// Passengers are off the map while inside: they cannot shoot, be shot, see, capture or pick up crates.
export const APC = {
  seats: UNITS.apc.seats!, // the Ox and Tortoise have their own (UnitDef.seats)
  boardRange: 16, // px gap between APC and infantry at which they climb in
  ejectDmg: 0.3, // share of max HP passengers lose when the APC is destroyed (they bail out alive)
};

// ---------- Wooden bunkers ----------
// An APC builds one anywhere it can drive to (it drives there first). Infantry inside stay on the map at their firing
// slots and keep shooting, but cannot move: they see sightMul further, take damage / armourMul and have hpMul HP.
// Order them anywhere (or use Empty bunker) and they climb out. If the bunker is destroyed they are thrown out hurt.
export const BUNKER = {
  seats: 3,
  max: 3, // bunkers standing (or being built) at once
  perPlayer: true, // true: max per player; false: max on the whole map
  sightMul: 1.5, // +50% line of sight
  armourMul: 2, // +100% armour: damage taken is halved
  hpMul: 2, // +100% HP while inside (back to normal, same share, on leaving)
  buildReach: 46, // px from the spot at which the APC starts building
  clear: 10, // px of free ground it needs round its footprint (away from buildings, masts, sites, rocks)
  ejectDmg: 0.2, // share of (normal) max HP occupants lose when the bunker is destroyed
};

// China's Sappers dig these: cheaper than a bunker, more of them, two squads each and less cover. Same rules otherwise.
export const TRENCH: typeof BUNKER = { seats: 2, max: 5, perPlayer: true, sightMul: 1.2, armourMul: 1.5, hpMul: 1.5, buildReach: 40, clear: 8, ejectDmg: 0.1 };
export const FIELD: Record<string, typeof BUNKER> = { bunker: BUNKER, trench: TRENCH };

// ---------- Hidden things and explosives (the Ashen) ----------
// Traps, rigged crates, Saboteurs in disguise and a moving Mole are found by any enemy unit or building within `near` px,
// by Scouts, Runners (UnitDef.spots) and gun buildings within `gun` px, and by a Recon flare anywhere in its circle.
export const HIDDEN = { near: 60, gun: 150, every: 4 }; // every: ticks between checks
// A Rigger sets one with its ability, and by itself where it stands idle away from its Command base. An enemy ground unit
// within `trigger` px sets it off. Set beside a mast its side holds, it waits for an enemy to take the mast instead.
// On a supply crate it waits for an enemy to pick the crate up. Engineers, Sappers and Saboteurs defuse any they find.
export const TRAP = { max: 6, dmg: 110, r: 60, trigger: 34, apart: 60, rigReach: 90, homeClear: 330 };
export const DISGUISE = { back: sec(8), capture: 100 }; // a blown disguise returns after `back`; it drops this close (px) to a building it is taking
export const DIG = { down: 10, up: 5 }; // ticks of moving before a Mole is under, ticks of standing still before it is up
export const CROWD = { men: 4 }; // squads this big take UnitDef.crowd times the damage (traps and the Hauler's blast: BOMB.crowd)
export const BOMB = { early: 0.4, hauler: { dmg: 330, r: 150, fuse: sec(4) }, crowd: 1.3 };

// ---------- Shields (the alien races) ----------
// Damage comes off the shield first and the rest carries on to health. Left alone for `delay`, it comes back at `rate` of
// its full strength a second. Explosions (area damage) wear a shield down at `blast` strength.
export const SHIELD = { delay: sec(6), rate: 0.08, blast: 0.5 };
// Buildings: slower to come back, and explosions wear them down at full strength, so artillery still breaks a base.
export const BLD_SHIELD = { delay: sec(10), rate: 0.04 };
// The Aegis: shots from outside the dome at its side's units inside come off the dome's shield. brace: share of that it takes while braced.
export const DOME = { delay: sec(8), rate: 0.08, brace: 0.4 };
export const DRIFT = {
  recharge: 180, // px a Binder reaches with Recharge
  overload: sec(3), overloadBig: sec(1), // how long an Overload hit stops a vehicle, and a super unit
  blink: 170, // px a Drifter jumps
  sweep: { len: 300, half: 34, mul: 2 }, // the Strider's Sweep: length and half width of the strip (px), and its damage as a multiple of one shot
};

// ---------- Self-repair and coming back (the Recast) ----------
// Left alone for `delay`, an android repairs `rate` of its full health a second, and squads get their fallen back that way.
// At zero health a ground unit (not the super unit) falls to pieces instead of dying: the pieces have `pieces` of its health and
// stand up again after `inf` or `veh` ticks with `back` of it, any number of times, unless someone finishes them off.
export const ANDROID = {
  delay: sec(8), rate: 0.01, inside: 0.04, // inside: repair a second riding in a Mule, with no delay
  pieces: 0.25, inf: sec(12), veh: sec(18), back: 0.33, blast: 1.5, // blast: explosions hurt pieces this much more
  relay: 2, boost: 1.6, // a Relay makes the time run this much faster near it; Boost widens its circle
  rebuild: 180, // px a Mender reaches with Rebuild
  override: 200, overrideT: sec(8), // px a Cipher reaches, and how long it holds the vehicle
  slow: 0.6, slowT: sec(2), // speed of a vehicle a Kite has hit, and for how long
};

// ---------- Engineer captures ----------
// An engineer that reaches an enemy building takes it over and is used up. A Command base needs two engineers:
// the first one breaches it and is thrown out stunned; a second one within hqWindow takes it, or the breach times out.
export const CAPTURE = {
  reach: 14, // px gap at which an engineer gets in
  hqWindow: sec(60), // after the first engineer, the second must arrive within this (ticks)
  stun: sec(15), // engineers thrown out of a Command base cannot move or act for this long (ticks)
  stunDmgMul: 1.5, // stunned units take this much more damage (vulnerable)
};

// ---------- Crates ----------
// Supply crates: RULES.crateEvery / crateMax / crateValue. Power crates (red, lightning) drop at half that rate and give
// one of `values` power at random. Vehicle crates (big, blue) drop at a tenth of the rate and give a random vehicle.
export const CRATES = {
  power: { every: RULES.crateEvery * 2, max: 3, values: [25, 50, 75] },
  vehicle: { every: RULES.crateEvery * 10, max: 1, kinds: ['scout', 'apc', 'tank', 'artillery'] },
};

// ---------- Unit ranks ----------
// Private (no badge) -> Sergeant (one chevron) -> Major (two chevrons) -> General (star).
// Earned by kills (RULES.vetKills), by training at a Level 3 factory (Sergeant), or by the Promote power (+1 rank).
// Each rank adds `bonus` to damage and speed, and armour: damage taken / (1 + bonus * rank). Picked with the balance sim (0.1 / 0.15 / 0.2 tried).
export const RANKS = {
  names: ['Private', 'Sergeant', 'Major', 'General'],
  bonus: 0.2,
  heal: [0, 0, 0.005, 0.015], // share of max HP healed per second (Major slow, General fast)
};

// ---------- Factory levels (Barracks, Garage, Airfield) ----------
// Bought per building; lost if it is destroyed or sold. Production keeps going while it upgrades.
// Level 2: trains faster and the building is tougher. Level 3: units leave as Sergeants.
export interface FactoryLevel { s: number; p: number; time: number; tier: number }
export const FACTORY_LEVELS: Record<string, FactoryLevel[]> = { // [to level 2, to level 3]
  barracks: [{ s: 125, p: 30, time: 30, tier: 2 }, { s: 200, p: 90, time: 40, tier: 2 }],
  garage: [{ s: 150, p: 40, time: 30, tier: 2 }, { s: 250, p: 110, time: 40, tier: 2 }],
  airpad: [{ s: 150, p: 40, time: 30, tier: 2 }, { s: 250, p: 110, time: 40, tier: 2 }],
};
export const FACTORY = {
  trainMul: 0.8, // level 2+: training takes 80% of the time (25% faster)
  hpMul: 1.25, // level 2+: building HP
  vetRank: 1, // level 3: rank units leave with (Sergeant)
};
export const FACTORY_NAMES = ['', 'Standard', 'Level 2: faster training', 'Level 3: trains Sergeants'];

// ---------- Carrier drones ----------
// Small drones fly round the carrier: they shoot the nearest enemy (ground or air) within range and slowly repair it.
export const CARRIER = {
  drones: 4, droneRange: 170, droneDmg: 4, droneCd: sec(0.5), // each drone does droneDmg every droneCd
  heal: 0.003, // share of max HP repaired per second
};

// ---------- Defence and supply upgrades (one step, to Level 2) ----------
// Supply pad: more income. Turret and Command base gun: harder hitting, longer reach (turret also gets tougher).
export const BLD_LEVELS: Record<string, FactoryLevel[]> = { // [to level 2]
  pad: [{ s: 150, p: 30, time: 25, tier: 2 }],
  turret: [{ s: 140, p: 40, time: 22, tier: 2 }],
  hq: [{ s: 220, p: 70, time: 30, tier: 2 }],
};
export const BLD_UP = { padIncome: 1.5, gunDmg: 1.6, gunRange: 40, turretHp: 1.35 };

// ---------- Mast lasers ----------
// A mast you hold can get a laser: Level 1 is weak, Level 2 reasonable, Level 3 (max) strong. It hits infantry, vehicles
// and air, hardest against infantry, weakest against air. The laser runs on the mast's own power: each level drains
// `drain` power per second (x the mast's value) from what the mast makes. Wrecked when an enemy neutralises the mast.
export interface LaserLevel { s: number; p: number; time: number; tier: number; dmg: number; range: number; cd: number; drain: number }
export const LASER: { levels: LaserLevel[]; vs: Record<Cls, number> } = {
  levels: [
    { s: 120, p: 40, time: 18, tier: 1, dmg: 6, range: 190, cd: sec(1), drain: 0.15 }, // Level 1
    { s: 180, p: 80, time: 24, tier: 2, dmg: 16, range: 230, cd: sec(0.8), drain: 0.3 }, // Level 2
    { s: 220, p: 100, time: 30, tier: 3, dmg: 30, range: 260, cd: sec(0.7), drain: 0.45 }, // Level 3
  ],
  vs: { inf: 1.5, veh: 1, air: 0.5 },
};

// ---------- Mast generators ----------
// Each mast makes RULES.towerPower x value power per second; its generator can be upgraded twice (to Level 3) for more.
// Upgraded one step at a time, sharing the mast's upgrade slot with the laser. Lost (back to Level 1) when the mast is neutralised.
export const GENERATOR: { levels: FactoryLevel[]; mul: number[] } = {
  levels: [ // [to level 2, to level 3]
    { s: 120, p: 20, time: 20, tier: 1 },
    { s: 200, p: 50, time: 28, tier: 2 },
  ],
  mul: [1, 1.5, 2], // power made at Level 1 / 2 / 3
};

// ---------- How a match is won ----------
// Losing your own Command base always knocks you out; the last side standing wins at once in every mode.
// Timed modes end at the time limit: Top score = highest score, Capture the flag = most possession points.
export type WinKind = 'destroy' | 'score' | 'ctf';
export type WinKey = 'destroy' | 'score15' | 'score30' | 'ctf15' | 'ctf30';
export const WIN_MODES: Record<WinKey, { kind: WinKind; min: number; name: string; info: string }> = {
  destroy: { kind: 'destroy', min: 0, name: 'Total destruction', info: 'last side standing' },
  score15: { kind: 'score', min: 15, name: 'Top score · 15 min', info: 'highest score wins' },
  score30: { kind: 'score', min: 30, name: 'Top score · 30 min', info: 'highest score wins' },
  ctf15: { kind: 'ctf', min: 15, name: 'Capture the flag · 15 min', info: 'bases earn points' },
  ctf30: { kind: 'ctf', min: 30, name: 'Capture the flag · 30 min', info: 'bases earn points' },
};
export const WIN_KEYS = Object.keys(WIN_MODES) as WinKey[];
export const winOf = (k: unknown): WinKey => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(WIN_MODES, k) ? k as WinKey : 'destroy');
// Score = value of enemy things destroyed or captured + value of your army and buildings standing + a bonus per mast held
export const SCORE = { mast: 150 };
// Capture the flag: every base you hold (Command base, outposts, captured bases) earns points each second
export const CTF = { perBase: 1 };

// Command base research. Salvage Protocols: finished buildings sell for 100%.
export const SALVAGE = { name: 'Salvage Protocols', s: 150, p: 60, time: 32, tier: 2 };

// ---------- Sniper ----------
// Aimed shot: the next shot within the ability's duration does aimedMul damage.
// Camouflage: researched once per player at any Barracks. A sniper that has not moved for stillTime is hidden
// from enemies further away than seeIn; each shot gives it away for revealTime. A Recon flare shows it.
export const SNIPER = {
  aimedMul: 3,
  camo: { name: 'Camouflage', s: 120, p: 30, time: 35, tier: 2 },
  stillTime: sec(3), seeIn: 150, revealTime: sec(2),
};

export const TEAM_COLORS = ['#3b8cff', '#ff6a3d', '#3ccf7a', '#e8c440'];
export const TEAM_DARK = ['#173a6b', '#6b2a17', '#174d2e', '#5c4c10'];
export const COLOR_NAMES = ['Blue', 'Orange', 'Green', 'Yellow'];
export const TEAM_NAMES = ['Cobalt Accord', 'Freeholders', 'Green', 'Yellow'];
// Allegiance: every player picks one of the four colours; the same colour = the same team.
// Allies on one colour get a lighter or darker shade so they can be told apart.
const SHADES: [string, string][][] = [ // [trim, dark] per colour: base, lighter, darker, lightest
  [['#3b8cff', '#173a6b'], ['#8cc0ff', '#2a5390'], ['#1f5fc4', '#0e2549'], ['#b9d8ff', '#3a6aa8']],
  [['#ff6a3d', '#6b2a17'], ['#ffa585', '#8f4127'], ['#c9431c', '#4a1a0b'], ['#ffc8b3', '#a85a3e']],
  [['#3ccf7a', '#174d2e'], ['#8cebb2', '#2b7048'], ['#1f9452', '#0d3320'], ['#c0f5d4', '#3f8a5e']],
  [['#e8c440', '#5c4c10'], ['#f6e08f', '#7d6a1f'], ['#b8961c', '#3d3208'], ['#fbefc2', '#968033']],
];
// colour of each player in the current match (trim and dark trim); set by setPlayerColors when a match starts
export const PCOL: string[] = TEAM_COLORS.slice();
export const PDARK: string[] = TEAM_DARK.slice();
// side of each player in the current match, for drawing; set when a match starts
export const PSIDE: Side[] = [];
export function setPlayerSides(c: Side[]) { PSIDE.length = 0; PSIDE.push(...c); }
export const glowOf = (owner: number) => { const s = PSIDE[owner]; return RACES[isAlien(s) ? s : 'veil']; };
export function setPlayerColors(colors: number[]) {
  const seen = [0, 0, 0, 0];
  PCOL.length = 0; PDARK.length = 0;
  for (const c0 of colors) { const c = ((c0 | 0) % 4 + 4) % 4; const sh = SHADES[c][Math.min(3, seen[c]++)]; PCOL.push(sh[0]); PDARK.push(sh[1]); }
}
// team presets: for n players, the colour index of each seat
export type TeamsKey = 'ffa' | '2v2' | '1v2' | '2v1' | '1v3' | '3v1';
export const TEAM_PRESETS: Record<TeamsKey, { n: number[]; name: string; seats: number[] }> = {
  ffa: { n: [2, 3, 4], name: 'Free for all', seats: [0, 1, 2, 3] },
  '2v2': { n: [4], name: '2 v 2', seats: [0, 0, 1, 1] },
  '1v2': { n: [3], name: '1 v 2', seats: [0, 1, 1] },
  '2v1': { n: [3], name: '2 v 1', seats: [0, 0, 1] },
  '1v3': { n: [4], name: '1 v 3', seats: [0, 1, 1, 1] },
  '3v1': { n: [4], name: '3 v 1', seats: [0, 0, 0, 1] },
};
// "2 v 2", "1 v 1 v 1", ... from each seat's colour
export function teamsLabel(colors: number[]) {
  const n = [0, 0, 0, 0]; for (const c of colors) n[c]++;
  const sizes = n.filter(x => x > 0);
  if (sizes.length < 2) return 'everyone on one side';
  if (sizes.every(x => x === 1)) return 'Free for all';
  return sizes.join(' v ');
}

// ---------- Fog of war: how far things see (world px). Shared by the sim (aiming powers, AI) and the haze. ----------
// ---------- Weather ----------
// A match starts clear, then spells of weather come and go. The schedule is drawn from the match seed (its own
// random stream), so every client gets the same storm on the same tick. Multipliers below act in the simulation:
// movement per unit class, sight for everyone, and range for long-range units. Spell lengths are in real minutes.
export type WeatherKind = 'clear' | 'sun' | 'rain' | 'storm';
export interface WeatherDef { name: string; min: number; max: number; veh: number; inf: number; air: number; sight: number; range: number; info: string }
export const WEATHER: Record<WeatherKind, WeatherDef> = {
  clear: { name: 'Clear', min: 3, max: 6, veh: 1, inf: 1, air: 1, sight: 1, range: 1, info: 'no effect' },
  sun: { name: 'Bright sun', min: 4, max: 7, veh: 1, inf: 1, air: 1, sight: 1.1, range: 1, info: 'sight +10%' },
  rain: { name: 'Rain', min: 4, max: 7, veh: 0.9, inf: 0.95, air: 1, sight: 0.9, range: 1, info: 'vehicles -10%, infantry -5%, sight -10%' },
  storm: { name: 'Storm', min: 3, max: 5, veh: 0.75, inf: 0.85, air: 0.9, sight: 0.8, range: 0.85, info: 'vehicles -25%, infantry -15%, air -10%, sight -20%, long range -15%' },
};
// day and night: one cycle every `cycle` real minutes, sun up for `dayFrac` of it, the match starts just after sunrise.
// At night (ramping in over `ramp` of the night after sunset, out again before dawn) units see and shoot less far.
// Buildings are floodlit and keep their full sight and gun range.
export const DAYNIGHT = { cycle: 14, dayFrac: 0.62, start: 0.06, ramp: 0.12, sight: 0.75, range: 0.85 };
export const WEATHER_RULES = {
  fade: 30, // seconds a change takes to blend in (speed ramps with it)
  warn: 30, // seconds of forecast on screen before a change starts
  longRange: 280, // units with at least this range lose range in a storm (artillery, carrier, sniper)
  afterSpellClear: 0.5, // chance a clear spell follows a weather spell (else straight into another kind)
  weights: { // how often each kind is picked, per biome
    desert: { sun: 3, rain: 1, storm: 2 },
    grassland: { sun: 1, rain: 3, storm: 2 },
    rocky: { sun: 2, rain: 2, storm: 2 },
  } as Record<string, Record<'sun' | 'rain' | 'storm', number>>,
};
// match setting (start menu / lobby host): random spells, always clear, or one kind all match long (practice)
export type WeatherSetting = 'random' | 'off' | 'sun' | 'rain' | 'storm';
export const WEATHER_SETTINGS: Record<WeatherSetting, { name: string; info: string }> = {
  random: { name: 'Random', info: 'changes every few minutes' },
  off: { name: 'Off', info: 'always clear' },
  sun: { name: 'Bright sun', info: 'all match' },
  rain: { name: 'Rain', info: 'all match' },
  storm: { name: 'Storm', info: 'all match' },
};
export const WEATHER_KEYS = Object.keys(WEATHER_SETTINGS) as WeatherSetting[];
export const weatherOf = (k: unknown): WeatherSetting => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(WEATHER_SETTINGS, k) ? k as WeatherSetting : 'random');

export const SIGHT = {
  cell: 50, // sight grid cell (same as the path grid)
  every: 10, // ticks between sight updates (0.5 s)
  scout: 430, air: 380, inf: 300, veh: 320, sniper: 340,
  hq: 420, outpost: 360, turret: 300, bunker: 260, bld: 240, building: 160, mast: 200,
};

// High ground (Elevated maps): standing higher than the target = +15% damage and range; on high ground = +15% sight.
// One step or two makes no difference; air units neither give nor get it.
export const HEIGHT = { dmg: 1.15, range: 1.15, sight: 1.15 };

// ---------- Commander powers ----------
// Command points (★): earned in battle, spent on powers from one menu (LT / T / ★ button).
export const CP = {
  perValue: 1 / 80, // ★ per supply+power worth of enemy destroyed (rifle ~1★, tank ~3★)
  mast: 2, // ★ for capturing a signal mast
  trickle: 1 / 30, // ★ per second, so a defender still earns
  max: 30, // bank cap
  start: 0,
};
export type PowerKind = 'flare' | 'drop' | 'airstrike' | 'repair' | 'sentry' | 'spy' | 'paradrop' | 'screen' | 'airlift' | 'emp' | 'barrage' | 'promote' | 'aircover' | 'tankdrop' | 'gunship' | 'cruise'
  | 'rally' | 'trench' | 'wave' | 'carpet' // China
  | 'ambush' | 'minefield' | 'mask' | 'rockets' | 'bounty' | 'wrecks' // Ashen
  | 'reboot' | 'scrap' | 'assemble' | 'takeover' | 'overclock' // Recast
  | 'blood' | 'wall' | 'howl' | 'quake' | 'warp' // Elders (Warp-in: every alien race)
  | 'surge' | 'overcharge' | 'dome' | 'stasis' | 'mirror' // Shards
  | 'fade' | 'blackout' | 'storm' | 'pounce' | 'mirage'; // Veil
export interface PowerDef {
  key: PowerKind; name: string; tier: number; cost: number; cd: number; // cost in ★, cooldown in seconds
  r: number; // radius of the area (line powers: half-width of the strip; 0: not aimed at all)
  delay: number; // seconds of visible warning before it lands
  dur: number; // seconds it lasts
  aimAnywhere?: boolean; // may be aimed into the dust
  line?: { len: number; bombs: number }; // falls along a line the player can turn
  turns?: boolean; // a row put down across the direction the player picks
  hostile?: boolean; // lands on the enemy after a warning everybody sees
  dmg?: number; // damage of one bomb, shell, rocket or shot
  shells?: number; shellR?: number; // how many fall over the area, and how wide each one is
  vsVeh?: number; // damage to vehicles, as a share
  vsBld?: number; // damage to buildings, as a share
  units?: string[]; // reinforcements (an alien race calls its own kind)
  share?: number; // health given back, of full health
  only?: 'inf' | 'unit'; // healing: only soldiers, only units (no buildings)
  max?: number; // how many units it takes at most
  value?: number; // supply in a drop
  rigged?: boolean; // the drop blows up under an enemy
  does: string; // what it does in two to four words, for the wheel (18 letters at most)
  info: string;
}
// Every power there is, with the numbers of the first side that has it. A side can have its own version: see POWER_SETS.
// What a power should be worth: about 12 to 15 supply of extra army per star (npm run balance-powers).
export const POWERS: Record<PowerKind, PowerDef> = {
  // United States: the balanced side calls in help from above
  flare: { key: 'flare', name: 'Recon flare', tier: 1, cost: 3, cd: 45, r: 420, delay: 0, dur: 20, aimAnywhere: true, does: 'Shows a wide area', info: 'Lights up a wide circle through the dust for 20s' },
  drop: { key: 'drop', name: 'Supply drop', tier: 1, cost: 7, cd: 60, r: 40, delay: 2, dur: 0, value: 200, does: '+200 supply', info: 'A pallet worth 200 supply lands where you aim. Anyone can grab it' },
  airstrike: { key: 'airstrike', name: 'Airstrike', tier: 2, cost: 10, cd: 90, r: 60, delay: 3, dur: 0, hostile: true, line: { len: 420, bombs: 5 }, dmg: 120, does: 'Bombs a line', info: 'Two jets bomb a line after a 3s warning everyone can see' },
  repair: { key: 'repair', name: 'Field repair', tier: 1, cost: 6, cd: 90, r: 200, delay: 0, dur: 6, share: 0.25, does: 'Repairs 25%', info: 'Repairs your units and buildings in the circle by 25% over 6s' },
  sentry: { key: 'sentry', name: 'Sentry drop', tier: 2, cost: 9, cd: 90, r: 40, delay: 2, dur: 0, does: 'Turret for 60s', info: 'A Level 2 gun turret lands where you aim and stands for 60s' },
  spy: { key: 'spy', name: 'Spy drone', tier: 1, cost: 5, cd: 60, r: 260, delay: 0, dur: 45, aimAnywhere: true, does: 'Shows hidden units', info: 'A drone circles for 45s and shows everything under it, hidden units and mines too' },
  paradrop: { key: 'paradrop', name: 'Paradrop', tier: 2, cost: 12, cd: 120, r: 60, delay: 3, dur: 0, units: ['rifle', 'rocket'], does: '2 squads land', info: 'A Rifle squad and a Rocket squad parachute in where you aim (needs free population)' },
  screen: { key: 'screen', name: 'Dust screen', tier: 2, cost: 10, cd: 75, r: 190, delay: 0, dur: 10, does: 'Hides your units', info: 'Thick dust hides your units in the circle from enemy eyes for 10s' },
  airlift: { key: 'airlift', name: 'Airlift', tier: 2, cost: 8, cd: 90, r: 160, delay: 2, dur: 0, max: 3, does: 'Sends 3 units home', info: 'Flies the three units nearest the middle back to your Command base' },
  emp: { key: 'emp', name: 'EMP strike', tier: 2, cost: 10, cd: 90, r: 200, delay: 2, dur: 0, hostile: true, does: 'Stops vehicles', info: 'Enemy vehicles and aircraft in the circle shut down for 8s' },
  barrage: { key: 'barrage', name: 'Barrage', tier: 3, cost: 16, cd: 120, r: 220, delay: 3, dur: 6, hostile: true, shells: 12, shellR: 55, dmg: 90, does: 'Shells a wide area', info: 'Twelve shells fall across a wide circle over 6s' },
  promote: { key: 'promote', name: 'Promote', tier: 2, cost: 10, cd: 90, r: 200, delay: 0, dur: 0, max: 3, does: '3 units rank up', info: 'The three units nearest the middle go up one rank (up to General)' },
  aircover: { key: 'aircover', name: 'Air cover', tier: 2, cost: 8, cd: 90, r: 280, delay: 1, dur: 12, dmg: 30, does: 'Shoots down air', info: 'Two fighters circle for 12s and shoot down enemy aircraft' },
  tankdrop: { key: 'tankdrop', name: 'Tank drop', tier: 3, cost: 16, cd: 150, r: 60, delay: 3, dur: 0, units: ['tank'], does: 'A Tank lands', info: 'A Tank lands where you aim (needs free population)' },
  gunship: { key: 'gunship', name: 'Gunship run', tier: 3, cost: 18, cd: 150, r: 220, delay: 3, dur: 10, hostile: true, shellR: 30, dmg: 11, does: 'Hunts ground units', info: 'A heavy aircraft circles for 10s and fires at every enemy unit on the ground it can see' },
  cruise: { key: 'cruise', name: 'Cruise missile', tier: 3, cost: 18, cd: 150, r: 140, delay: 5, dur: 0, hostile: true, dmg: 170, vsBld: 3, does: 'One huge blast', info: 'One huge blast after a 5s warning. Wrecks buildings too' },
  // China: numbers
  rally: { key: 'rally', name: 'Rally cry', tier: 2, cost: 8, cd: 75, r: 240, delay: 0, dur: 12, does: 'Speed and damage', info: 'Your units in the circle move 25% faster and hit 20% harder for 12s' },
  trench: { key: 'trench', name: 'Trench line', tier: 2, cost: 8, cd: 90, r: 90, delay: 1, dur: 0, turns: true, does: 'Two trenches', info: 'Two finished trenches appear side by side where you aim' },
  wave: { key: 'wave', name: 'Human wave', tier: 2, cost: 12, cd: 120, r: 60, delay: 2, dur: 0, units: ['runner', 'runner', 'runner'], does: '3 squads join you', info: 'Three Runner squads join the fight where you aim (needs free population)' },
  carpet: { key: 'carpet', name: 'Carpet bombing', tier: 3, cost: 16, cd: 120, r: 70, delay: 3, dur: 0, hostile: true, line: { len: 760, bombs: 9 }, dmg: 100, does: 'Bombs a long line', info: 'Bombers lay nine bombs along a long line after a 3s warning' },
  // Ashen: hide, trap, blow up, get paid
  ambush: { key: 'ambush', name: 'Ambush', tier: 1, cost: 5, cd: 60, r: 240, delay: 0, dur: 25, does: 'Hides your units', info: 'Hides your units in the circle from enemy eyes for 25s, until they are right on top of the enemy' },
  minefield: { key: 'minefield', name: 'Minefield', tier: 2, cost: 7, cd: 75, r: 160, delay: 0, dur: 0, does: 'Five hidden mines', info: 'Plants five hidden mines across the circle. They take 4s to arm' },
  mask: { key: 'mask', name: 'False colours', tier: 2, cost: 7, cd: 90, r: 180, delay: 0, dur: 15, does: 'Look like enemies', info: 'Your units in the circle look like the enemy\'s own for 15s, or until they fire' },
  rockets: { key: 'rockets', name: 'Rocket rain', tier: 2, cost: 9, cd: 100, r: 260, delay: 2, dur: 5, hostile: true, shells: 18, shellR: 45, dmg: 55, does: 'Rockets rain down', info: 'Eighteen home-made rockets fall across a wide circle over 5s' },
  bounty: { key: 'bounty', name: 'Bounty', tier: 2, cost: 6, cd: 120, r: 0, delay: 0, dur: 30, aimAnywhere: true, does: 'Kills pay supply', info: 'For 30s, every enemy you destroy pays you 30% of its price' },
  wrecks: { key: 'wrecks', name: 'Rigged wrecks', tier: 3, cost: 12, cd: 120, r: 260, delay: 2, dur: 0, hostile: true, shellR: 80, dmg: 70, max: 5, does: 'Wrecks explode', info: 'Up to five wrecks in the circle explode after a 2s warning' },
  // Recast: they come back, strip the field, and take machines over
  reboot: { key: 'reboot', name: 'Mass rebuild', tier: 2, cost: 7, cd: 90, r: 220, delay: 0, dur: 0, share: 0.25, does: 'Broken units stand', info: 'Your broken units in the circle stand up at once, and the others repair 25%' },
  scrap: { key: 'scrap', name: 'Scrap harvest', tier: 1, cost: 5, cd: 90, r: 260, delay: 0, dur: 0, share: 0.25, does: 'Wrecks to supply', info: 'Every wreck in the circle turns into supply for you: a quarter of its price' },
  assemble: { key: 'assemble', name: 'Assembly drop', tier: 2, cost: 14, cd: 120, r: 60, delay: 3, dur: 0, units: ['picket', 'riveter'], does: '2 squads appear', info: 'A squad of Pickets and a squad of Riveters put themselves together where you aim (needs free population)' },
  takeover: { key: 'takeover', name: 'Mass override', tier: 3, cost: 20, cd: 120, r: 160, delay: 2, dur: 0, hostile: true, max: 1, does: 'Steals a vehicle', info: 'Takes over the biggest enemy vehicle in the circle for 8s, but never a super unit' },
  overclock: { key: 'overclock', name: 'Overclock', tier: 2, cost: 10, cd: 90, r: 220, delay: 0, dur: 10, does: 'Fire 30% faster', info: 'Your units in the circle fire 30% faster for 10s, then lose 10% health' },
  // Elders: slow, heavy, and they feed on the living
  blood: { key: 'blood', name: 'Blood call', tier: 2, cost: 6, cd: 90, r: 240, delay: 0, dur: 12, does: 'More life drain', info: 'Life drain is six times stronger for your units in the circle for 12s' },
  wall: { key: 'wall', name: 'Bone wall', tier: 2, cost: 5, cd: 75, r: 150, delay: 1, dur: 0, turns: true, does: 'Blocks the way 20s', info: 'A wall of bone stops enemies on the ground for 20s, or until they shoot it down. Your own units walk through' },
  howl: { key: 'howl', name: 'Howl', tier: 2, cost: 9, cd: 90, r: 220, delay: 0, dur: 0, does: 'Enemies hit softer', info: 'Enemy units in the circle do 25% less damage for 6s' },
  quake: { key: 'quake', name: 'Quake', tier: 3, cost: 10, cd: 120, r: 220, delay: 2, dur: 0, hostile: true, dmg: 250, does: 'Slows ground units', info: 'Enemy ground units in the circle move at half speed for 8s, and buildings crack' },
  warp: { key: 'warp', name: 'Warp-in', tier: 2, cost: 13, cd: 120, r: 60, delay: 2, dur: 0, units: ['trooper', 'piercer'], does: '2 squads arrive', info: 'A Shield trooper squad and a Piercer squad arrive where you aim (needs free population)' },
  // Shards: a wall of light that keeps coming back
  surge: { key: 'surge', name: 'Shield surge', tier: 1, cost: 8, cd: 75, r: 240, delay: 0, dur: 0, share: 0.2, does: 'Fills shields', info: 'Fills the shields of your units in the circle and repairs 20% health' },
  overcharge: { key: 'overcharge', name: 'Overcharge', tier: 2, cost: 10, cd: 90, r: 200, delay: 0, dur: 15, does: 'Bigger shields', info: 'Shields in the circle go up to one and a half times full for 15s' },
  dome: { key: 'dome', name: 'Glass dome', tier: 2, cost: 10, cd: 120, r: 180, delay: 0, dur: 12, does: 'Soaks up damage', info: 'A dome covers your units in the circle for 12s and soaks up 400 damage from outside' },
  stasis: { key: 'stasis', name: 'Stasis field', tier: 3, cost: 14, cd: 120, r: 200, delay: 1, dur: 3, hostile: true, does: 'Freezes enemies', info: 'Freezes every enemy ground unit in the circle for 3s' },
  mirror: { key: 'mirror', name: 'Mirror skin', tier: 3, cost: 12, cd: 120, r: 200, delay: 0, dur: 8, does: 'Sends damage back', info: 'Your units in the circle send back 40% of the damage they take for 8s' },
  // Veil: raiders you see too late
  fade: { key: 'fade', name: 'Fade', tier: 1, cost: 5, cd: 75, r: 220, delay: 0, dur: 10, does: 'Your units vanish', info: 'Your units in the circle vanish for 10s, even while they move, unless an enemy is right next to them' },
  blackout: { key: 'blackout', name: 'Blackout', tier: 2, cost: 8, cd: 90, r: 220, delay: 0, dur: 20, does: 'Turns masts off', info: 'Enemy masts in the circle give no power and fire no laser for 20s' },
  storm: { key: 'storm', name: 'Dust storm', tier: 2, cost: 10, cd: 100, r: 300, delay: 0, dur: 10, does: 'Enemies see less', info: 'Enemies in the circle see and shoot half as far for 10s' },
  pounce: { key: 'pounce', name: 'Pounce', tier: 2, cost: 5, cd: 75, r: 240, delay: 0, dur: 8, does: 'Move 40% faster', info: 'Your units in the circle move 40% faster for 8s' },
  mirage: { key: 'mirage', name: 'Mirage', tier: 3, cost: 10, cd: 120, r: 180, delay: 0, dur: 0, max: 3, does: '3 false copies', info: 'Makes false copies of your three nearest units for 15s. They draw fire but do no harm' },
};
// The powers of each side in the order they open up (three from the start), with the numbers and words that are its own.
type Own = [PowerKind, Partial<Omit<PowerDef, 'key'>>?];
const POWER_SETS: Record<Side, Own[]> = {
  us: [['flare'], ['drop'], ['airstrike'], ['repair'], ['sentry'], ['spy'], ['paradrop'], ['screen'], ['airlift'], ['emp'], ['barrage'], ['promote'], ['aircover'], ['tankdrop'], ['gunship'], ['cruise']],
  china: [['flare', { name: 'Signal rocket' }], ['drop', { name: 'Supply lorry', info: '200 supply arrives where you aim. Anyone can grab it' }],
    ['airstrike', { name: 'Gun line', does: 'Shells a line', info: 'Field guns shell a line after a 3s warning everyone can see' }],
    ['repair', { name: 'Field hospital', does: 'Heals soldiers 35%', share: 0.35, only: 'inf', info: 'Your soldiers in the circle get 35% health back over 6s. Does nothing for vehicles' }],
    ['rally'], ['trench'], ['wave'], ['screen', { name: 'Smoke screen', cost: 8, r: 220, info: 'Smoke hides your units in the circle from enemy eyes for 10s' }], ['carpet'],
    ['tankdrop', { name: 'Tank column', does: '2 light tanks', cost: 18, units: ['mantis', 'mantis'], info: 'Two Mantis light tanks roll in where you aim (needs free population)' }]],
  ashen: [['flare', { name: 'Lookouts', info: 'Hidden lookouts show a wide circle for 20s' }], ['drop', { name: 'Smuggled crate', does: 'Rigged +200 supply', rigged: true, info: '200 supply lands where you aim. If an enemy grabs it, it blows up' }], ['ambush'],
    ['minefield'], ['mask'], ['paradrop', { name: 'Raiding tunnel', does: '3 squads climb out', cost: 10, units: ['raider', 'raider', 'tube'], info: 'Two Raider squads and a Tube team climb out where you aim (needs free population)' }],
    ['repair', { name: 'Patch-up', cost: 5 }], ['rockets'], ['bounty'], ['wrecks']],
  android: [['flare', { name: 'Scan pulse', info: 'Shows a wide circle through the dust for 20s' }], ['drop', { name: 'Parts drop', info: '200 supply lands where you aim. Anyone can grab it' }], ['reboot', { tier: 1 }],
    ['emp', { name: 'Shutdown pulse' }], ['scrap'], ['assemble'], ['sentry', { name: 'Sentry frame', info: 'A Level 2 gun turret builds itself where you aim and stands for 60s' }],
    ['airstrike', { name: 'Laser strike', does: 'Burns a line', info: 'A beam from orbit burns along a line after a 3s warning everyone can see' }], ['takeover'], ['overclock']],
  elders: [['flare', { name: 'Far sight', info: 'Shows a wide circle through the dust for 20s' }], ['drop', { name: 'Harvest pod', info: '200 supply lands where you aim. Anyone can grab it' }],
    ['repair', { name: 'Life bloom', does: 'Heals units 30%', share: 0.3, only: 'unit', info: 'Your units in the circle get 30% health back over 6s. Does nothing for buildings' }],
    ['blood'], ['wall'], ['howl'], ['quake'],
    ['barrage', { name: 'Spore rain', does: 'Hurts soldiers', tier: 2, cost: 11, cd: 100, vsVeh: 0.35, vsBld: 0.35, info: 'Spores fall on a circle and hurt soldiers over 6s. Weak against vehicles and buildings' }],
    ['warp', { name: 'Call the herd', cost: 17 }], ['cruise', { name: 'Falling stone' }]],
  shards: [['flare', { name: 'Glint', info: 'Shows a wide circle through the dust for 20s' }], ['drop', { name: 'Crystal seed', info: '200 supply grows where you aim. Anyone can grab it' }], ['surge'],
    ['overcharge'], ['warp', { name: 'Resonance gate', cost: 16, units: ['trooper', 'trooper'], info: 'Two Shield trooper squads arrive where you aim (needs free population)' }], ['dome'],
    ['airstrike', { name: 'Prism beam', does: 'Cuts along a line', info: 'A beam cuts along a line after a 3s warning everyone can see' }], ['stasis'],
    ['barrage', { name: 'Crystal rain', does: 'Hits a wide area', info: 'Twelve crystals fall across a wide circle over 6s' }], ['mirror']],
  veil: [['flare', { name: 'Hunter\'s eye', info: 'Shows a wide circle through the dust for 20s' }], ['drop', { name: 'Stolen cache', info: '200 supply lands where you aim. Anyone can grab it' }], ['fade'],
    ['warp'], ['blackout'], ['storm'], ['pounce'], ['airstrike', { name: 'Manta swarm', does: 'Mantas hit a line', info: 'Small mantas dive along a line after a 3s warning everyone can see' }],
    ['airlift', { name: 'Escape gate', info: 'Pulls the three units nearest the middle back to your Command base' }], ['mirage']],
};
// a side's own version of a power; its numbers sit on top of the entry in POWERS
const OWN = {} as Record<Side, Partial<Record<PowerKind, PowerDef>>>;
for (const s of Object.keys(POWER_SETS) as Side[]) { OWN[s] = {}; for (const [k, own] of POWER_SETS[s]) OWN[s][k] = Object.assign(Object.create(POWERS[k]), own); }
export const powerOf = (side: Side, k: PowerKind): PowerDef => OWN[side][k] || POWERS[k];
// all powers of a side, in the order they open up
export const powersFor = (side: Side) => POWER_SETS[side].map(o => o[0]);
// ---------- Loadout: the powers a player takes into a match ----------
export const LOADOUT_MAX = 6; // they have to fit on one radial
export const LOADOUT_UNTIL = sec(30); // the choice reaches the match as an order; none after this, or after the first power
// what a player brings who did not choose, and what the computer brings
export const LOADOUT: Record<Side, PowerKind[]> = {
  us: ['flare', 'drop', 'airstrike', 'repair', 'paradrop', 'barrage'],
  china: ['drop', 'airstrike', 'repair', 'rally', 'wave', 'carpet'],
  ashen: ['drop', 'ambush', 'minefield', 'paradrop', 'repair', 'rockets'],
  android: ['drop', 'reboot', 'emp', 'assemble', 'airstrike', 'takeover'],
  elders: ['drop', 'repair', 'blood', 'howl', 'warp', 'cruise'],
  shards: ['drop', 'surge', 'warp', 'dome', 'airstrike', 'barrage'],
  veil: ['drop', 'warp', 'storm', 'pounce', 'airstrike', 'mirage'],
};
// a clean choice: only powers this side has, each once, six at most, in the side's own order
export function loadoutOf(side: Side, want: unknown): PowerKind[] {
  const l = Array.isArray(want) ? powersFor(side).filter(k => want.includes(k)).slice(0, LOADOUT_MAX) : [];
  return l.length ? l : LOADOUT[side].slice();
}
// numbers that belong to one power
// Launch: half of each side's powers are open from the start, the rest open in the solo missions (src/unlocks.ts). The computer always
// picks from these, whatever the players own, because it has to choose the same on every screen of an online match.
export const LAUNCH_POWERS: Record<Side, PowerKind[]> = {
  us: ['flare', 'drop', 'airstrike', 'repair', 'sentry', 'paradrop', 'emp', 'barrage'],
  china: ['drop', 'airstrike', 'repair', 'rally', 'wave'],
  ashen: ['drop', 'ambush', 'minefield', 'paradrop', 'rockets'],
  android: ['drop', 'reboot', 'emp', 'assemble', 'airstrike'],
  elders: ['drop', 'repair', 'howl', 'warp', 'cruise'],
  shards: ['drop', 'surge', 'warp', 'dome', 'airstrike'],
  veil: ['drop', 'warp', 'storm', 'pounce', 'airstrike'],
};
export const SIDE_POWER = {
  empStun: 8, stasisStun: 3, // seconds
  rallySpeed: 1.25, rallyDmg: 1.2,
  mines: 5, mineArm: sec(4),
  sentry: sec(60), // ticks a dropped turret stands
  airEvery: 8, gunEvery: 4, // ticks between shots of the fighters and of the gunship
  trenchGap: 34, // px from the middle to each trench
  bounty: 0.3, scrapMax: 300, // scrap: most supply one harvest gives
  wreck: sec(30), // ticks a wreck lies there
  overRate: 1.3, overCost: 0.1, // Overclock: rate of fire, and the share of full health it costs at the end
  blood: 6,
  wall: { n: 5, gap: 48, life: sec(20) },
  howl: 0.75, howlT: sec(6),
  quake: 0.5, quakeT: sec(8),
  overcharge: 1.5, dome: 400, mirror: 0.4,
  storm: 0.5, pounce: 1.4,
  mirageT: sec(15),
};
export const POWER_KEYS = Object.keys(POWERS) as PowerKind[];
export const STRIKE = {
  screenSeeIn: 120, // enemies closer than this still see (and shoot) units hidden by dust, Ambush or Fade
};
// 8 directions for the airstrike line (no trig in the sim)
export const DIR8 = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];

// ---------- superweapons ----------
// One per side (BLDS.super). It charges on power, everybody sees where it stands and when it is ready, and the place it is
// aimed at is marked for `delay` seconds first. It never hurts its own team, and never takes more than hqMax of a Command base.
export const SUPER = {
  first: sec(150), again: sec(240), // ticks of charging before the first shot, and between shots
  drain: 0.85, // power a second while it charges; with none the countdown stands still
  delay: sec(10),
  hqMax: 0.25,
  seen: 70, // px round the building that every team can see
};
export interface SuperDef {
  name: string; bld: string; // the weapon and the building that fires it
  info: string; tip: string; // what it does; how to get away from it
  aim: 'rods' | 'lane' | 'circle' | 'steer';
  r: number; // radius (lane: half its width)
  dur: number; // seconds it lasts once it lands
  dmg: number; // rods, rockets: each; circles that last: a second
  vsBld: number; // damage to buildings, as a share of dmg
  air: boolean; // are aircraft hit too
}
export const SUPERS: Record<Side, SuperDef> = {
  us: { name: 'Thunderhead', bld: 'Uplink dish', aim: 'rods', r: 100, dur: 1.2, dmg: 600, vsBld: 1, air: false,
    info: 'Three metal rods fall from orbit, each on a target you pick', tip: 'The circles are small: walk out of them' },
  china: { name: 'Marching Fire', bld: 'Rocket field', aim: 'lane', r: 130, dur: 8, dmg: 200, vsBld: 1, air: false,
    info: 'Forty rockets roll forward along a wide lane, for your army to follow', tip: 'Step sideways out of the lane' },
  ashen: { name: 'Undermine', bld: 'Tunnel works', aim: 'circle', r: 200, dur: 30, dmg: 650, vsBld: 1, air: false,
    info: 'The ground falls in under everything that stands on it, and poison hangs over the hole for 30 seconds', tip: 'Aircraft are safe. A crack runs towards the target first' },
  android: { name: 'The Remaking', bld: 'Swarm foundry', aim: 'circle', r: 200, dur: 8, dmg: 42, vsBld: 1, air: true,
    info: 'A swarm eats what it lands on and builds Picket squads out of it', tip: 'Leave at once: if nothing dies inside, it builds nothing' },
  elders: { name: 'The Maw', bld: 'Feeding pit', aim: 'circle', r: 280, dur: 8, dmg: 100, vsBld: 1, air: false,
    info: 'A pit drags ground units in, eats them and heals your army', tip: 'Fast units and aircraft get away. Slow, heavy ones do not' },
  shards: { name: 'The Last Note', bld: 'Choir spire', aim: 'circle', r: 180, dur: 0.05, dmg: 115, vsBld: 3.9, air: true,
    info: 'Breaks every enemy shield in the circle, then shatters whatever stands close together', tip: 'Spread out: a unit on its own takes the least' },
  veil: { name: 'The Hunting Wind', bld: 'Wind caller', aim: 'steer', r: 115, dur: 12, dmg: 34, vsBld: 2.5, air: true,
    info: 'A tornado you steer for 12 seconds. Your own units are hidden inside it', tip: 'Split up: it can only follow one group' },
};
// the numbers only one of them needs
export const SUPER_FX = {
  rods: 3, rodGap: 12, // ticks between the rods
  lane: { len: 1200, rows: 8, per: 5, r: 55, gap: 37.5, stagger: 43 }, // rows of rockets, one row a second
  fumes: 8, // damage a second to soldiers over the hole
  remake: { per: 150, max: 6 }, // supply of enemies destroyed inside that makes one Picket squad
  maw: { eat: 110, pull: 55, heal: 0.5 }, // it eats within this radius, pulls this many px a second, and heals this share of what it ate
  note: { near: 80, per: 32, max: 500 }, // extra damage for every other enemy unit this close
  wind: 85, // px a second
};
export const bldName = (kind: string, side: Side) => (kind === 'super' ? SUPERS[side].bld : BLDS[kind].name);
