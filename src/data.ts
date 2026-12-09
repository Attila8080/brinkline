// Game data: every number that tuning will touch lives here.
// The simulation runs at a fixed TICK_HZ. All sim maths uses only + - * / sqrt floor,
// which IEEE-754 makes identical in every browser, so lockstep multiplayer stays in sync.

export const TICK_HZ = 20;
export const sec = (s: number) => Math.round(s * TICK_HZ);

export type Cls = 'inf' | 'veh' | 'air';
export type AbilityKind = 'speed' | 'grenade' | 'rate' | 'armor' | 'heal' | 'dmg';

export interface UnitDef {
  key: string; name: string; short: string; cls: Cls; tier: number;
  hp: number; dmg: number; range: number; minRange?: number; cd: number; // cd in ticks
  speed: number; // px per second
  s: number; p: number; pop: number; time: number; // cost supply, power; build seconds
  strong: Cls[]; weak: Cls[]; noAir?: boolean; aoe?: number; vsBld?: number;
  heal?: number; capMul: number; radius: number;
  from: 'barracks' | 'garage' | 'airpad'; unique?: boolean;
  ability: { kind: AbilityKind; name: string; cd: number; dur: number };
}

export const UNITS: Record<string, UnitDef> = {
  scout: { key: 'scout', name: 'Scout', short: 'SCT', cls: 'veh', tier: 1, hp: 130, dmg: 7, range: 140, cd: sec(0.6), speed: 165,
    s: 60, p: 0, pop: 1, time: 6, strong: ['inf'], weak: ['air'], capMul: 1.5, radius: 11, from: 'garage',
    ability: { kind: 'speed', name: 'Burst', cd: 15, dur: 3 } },
  rifle: { key: 'rifle', name: 'Rifle squad', short: 'RFL', cls: 'inf', tier: 1, hp: 170, dmg: 9, range: 150, cd: sec(0.7), speed: 72,
    s: 75, p: 0, pop: 2, time: 7, strong: ['air'], weak: ['veh'], capMul: 1, radius: 12, from: 'barracks',
    ability: { kind: 'grenade', name: 'Grenade', cd: 18, dur: 0 } },
  rocket: { key: 'rocket', name: 'Rocket squad', short: 'RKT', cls: 'inf', tier: 1, hp: 150, dmg: 20, range: 175, cd: sec(1.4), speed: 66,
    s: 95, p: 0, pop: 2, time: 8, strong: ['veh'], weak: ['inf'], capMul: 1, radius: 12, from: 'barracks',
    ability: { kind: 'rate', name: 'Lock-on', cd: 18, dur: 4 } },
  tank: { key: 'tank', name: 'Tank', short: 'TNK', cls: 'veh', tier: 2, hp: 440, dmg: 32, range: 185, cd: sec(1.3), speed: 72,
    s: 210, p: 40, pop: 4, time: 13, strong: ['inf'], weak: ['air'], capMul: 1, radius: 16, from: 'garage',
    ability: { kind: 'armor', name: 'Harden', cd: 20, dur: 4 } },
  gunship: { key: 'gunship', name: 'Gunship', short: 'GUN', cls: 'air', tier: 2, hp: 270, dmg: 19, range: 165, cd: sec(0.8), speed: 125,
    s: 190, p: 60, pop: 3, time: 12, strong: ['veh'], weak: ['inf'], capMul: 0, radius: 15, from: 'airpad',
    ability: { kind: 'speed', name: 'Afterburner', cd: 15, dur: 3 } },
  engineer: { key: 'engineer', name: 'Engineer', short: 'ENG', cls: 'inf', tier: 2, hp: 120, dmg: 0, range: 0, cd: sec(1), speed: 75,
    s: 110, p: 20, pop: 1, time: 7, strong: [], weak: ['inf', 'veh', 'air'], heal: 14, capMul: 2.5, radius: 10, from: 'barracks',
    ability: { kind: 'heal', name: 'Patch', cd: 12, dur: 0 } },
  artillery: { key: 'artillery', name: 'Artillery', short: 'ART', cls: 'veh', tier: 3, hp: 230, dmg: 60, range: 390, minRange: 110, cd: sec(3), speed: 55,
    s: 300, p: 110, pop: 4, time: 17, strong: [], weak: ['inf', 'veh', 'air'], noAir: true, aoe: 55, vsBld: 2, capMul: 1, radius: 16, from: 'garage',
    ability: { kind: 'rate', name: 'Barrage', cd: 25, dur: 4 } },
  warden: { key: 'warden', name: 'Warden (super unit)', short: 'WDN', cls: 'veh', tier: 3, hp: 2400, dmg: 70, range: 220, cd: sec(1.5), speed: 46,
    s: 900, p: 380, pop: 12, time: 40, strong: ['inf', 'veh', 'air'], weak: [], vsBld: 1.5, capMul: 2, radius: 26, from: 'garage', unique: true,
    ability: { kind: 'dmg', name: 'Overdrive', cd: 30, dur: 6 } },
};
export const UNIT_KEYS = Object.keys(UNITS);

export interface BldDef {
  key: string; name: string; short: string; hp: number; s: number; p: number; time: number; radius: number; tier: number;
  trains?: string[]; income?: number; gun?: { dmg: number; range: number; cd: number };
}

export const BLDS: Record<string, BldDef> = {
  hq: { key: 'hq', name: 'Command base', short: 'HQ', hp: 5000, s: 0, p: 0, time: 0, radius: 46, tier: 1, income: 4, gun: { dmg: 16, range: 230, cd: sec(0.8) } },
  outpost: { key: 'outpost', name: 'Outpost', short: 'OUT', hp: 1400, s: 350, p: 0, time: 30, radius: 36, tier: 1, income: 1, gun: { dmg: 8, range: 190, cd: sec(1) } },
  pad: { key: 'pad', name: 'Supply pad', short: 'SUP', hp: 500, s: 100, p: 0, time: 12, radius: 20, tier: 1, income: 4 },
  barracks: { key: 'barracks', name: 'Barracks', short: 'BRK', hp: 700, s: 150, p: 0, time: 15, radius: 22, tier: 1, trains: ['rifle', 'rocket', 'engineer'] },
  garage: { key: 'garage', name: 'Garage', short: 'GAR', hp: 800, s: 200, p: 0, time: 18, radius: 22, tier: 1, trains: ['scout', 'tank', 'artillery', 'warden'] },
  airpad: { key: 'airpad', name: 'Airfield', short: 'AIR', hp: 700, s: 200, p: 50, time: 18, radius: 22, tier: 2, trains: ['gunship'] },
  turret: { key: 'turret', name: 'Turret', short: 'TUR', hp: 600, s: 120, p: 0, time: 12, radius: 18, tier: 1, gun: { dmg: 15, range: 230, cd: sec(0.8) } },
};
export const SLOT_BUILDS = ['pad', 'barracks', 'garage', 'airpad', 'turret'];

export const TIERS = [
  null,
  null,
  { s: 250, p: 80, time: 30 }, // to tier 2
  { s: 450, p: 200, time: 45 }, // to tier 3
];

export const RULES = {
  startSupply: 400,
  startPower: 0,
  popCap: 60,
  upkeepAbove: 40, upkeepMul: 0.9,
  underdogMul: 1.2,
  towerPower: 1.0, towerSupply: 0.5, // per second
  towerRadius: 70, captureTicks: sec(10),
  crateValue: 100, crateEvery: sec(25), crateMax: 5, crateRadius: 28,
  counterMul: 1.5, counteredMul: 0.67,
  vetKills: [2, 5, 9], vetBonus: 0.1,
  scoreWinShare: 0.6, scoreWinTicks: sec(180),
  inputDelay: 2, // ticks between a command being issued and executed (lockstep buffer)
  hqSlots: 6, outpostSlots: 3,
  outpostRange: 400, // a unit this close to an expansion site lets you build the outpost
  // selling: unfinished = full refund (cancel); finished = sellRefund, or 100% with Salvage Protocols
  sellRefund: 0.75, sellTime: sec(3), sellHitLock: sec(5),
};

// Command base research. Salvage Protocols: finished buildings sell for 100%.
export const SALVAGE = { name: 'Salvage Protocols', s: 150, p: 60, time: 25, tier: 2 };

export const TEAM_COLORS = ['#3b8cff', '#ff6a3d', '#3ccf7a', '#e8c440'];
export const TEAM_NAMES = ['Cobalt Accord', 'Freeholders', 'Green', 'Yellow'];
