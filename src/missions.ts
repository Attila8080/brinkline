// Training: the solo story's first campaign (US, Camp Kestrel). Each mission is data: a setup that edits a
// normal solo match, a list of stages (one objective at a time, C&C style), a lose rule and its briefing.
// The runner below checks the current stage twice a second inside Game.tick, so it pauses with the game.
// Solo only: missions edit the world directly, which online lockstep could never allow.
// Saved progress: brinkline.training { done: { <mission id>: best grade } }. Mission ids are permanent:
// never rename or reuse one, or saved progress points at the wrong mission.
import type { Game, Setup } from './game';
import type { Ent, World } from './sim';
import { PowerKind, UNITS, TICK_HZ, Side, powersFor, powerOf, WeatherSetting } from './data';
import { AiLevel } from './ai';
import { sayLine } from './voice';
import { sfx } from './assets';
import { unlockPowers } from './unlocks';

export type Diff = 'easy' | 'normal' | 'hard';
export const DIFFS: Diff[] = ['easy', 'normal', 'hard'];
export const DIFF_NAMES: Record<Diff, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const MORE: Record<Diff, number> = { easy: 0.7, normal: 1, hard: 1.4 }; // enemy numbers

type Tip = { pad: string; keys: string; touch: string };
interface Voice { file: string; text: string; at: number }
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
  voices?: Voice[]; // recorded lines, each played once at its time (seconds)
  winVoice?: Voice; // played when the mission is won (its `at` is not used)
  others?: { name: string; side: Side; ai?: (d: Diff) => AiLevel | undefined; team: number }[]; // more seats: allies (team 0) or more enemies (team 1)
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
  for (let i = 0; i < n; i++) { const a = i * 2.4, rr = i ? 28 + 10 * i : 0, p = w.grid.nearestOpen(x + Math.cos(a) * rr, y + Math.sin(a) * rr, UNITS[kind].cls === 'air' ? false : UNITS[kind].cls === 'inf'); out.push(w.spawnUnit(kind, owner, p.x, p.y)); w.players[owner].pop += UNITS[kind].pop; }
  return out;
}
// buildings of a prebuilt base, in the Command base's own slots (as if built there)
function slotBld(w: World, owner: number, kind: string, slot: number) {
  const hq = w.get(w.players[owner].hq)!, p = w.slotPos(hq, slot);
  const b = w.spawnBld(kind, owner, p.x, p.y, hq.id, slot, true); hq.slots[slot] = b.id; return b;
}
// a building out on its own (enemy camps), on open ground
function freeBld(w: World, owner: number, kind: string, x: number, y: number) { const p = w.grid.nearestOpen(x, y); return w.spawnBld(kind, owner, p.x, p.y, 0, -1, true); }
// move a player's Command base somewhere else (its old one goes)
const order = (w: World, owner: number, us: Ent[], x: number, y: number) => { const ids = us.filter(u => u.hp > 0).map(u => u.id); if (ids.length) w.apply({ player: owner, c: { t: 'amove', ids, x, y } } as any); };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = <T extends { x: number; y: number }>(p: { x: number; y: number }, list: T[]) => list.reduce<T | null>((b, e) => (!b || dist(p, e) < dist(p, b) ? e : b), null);
const SHELL: Record<Diff, number> = { easy: 18, normal: 28, hard: 38 }; // Mission 4: damage of one shell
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
    voices: [{ file: 'training/radio_line_1.m4a', text: 'Kestrel Control to new commander. Your squads are on the ford. Make it tidy.', at: 2 }],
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
  {
    id: 'us-t04', num: 4, title: 'Dust Watch', teaches: 'Fog of war, Scouts, Recon flare and Spy drone',
    map: 'fault-line', mapName: 'Fault Line', minutes: 12, weather: 'storm',
    brief: [
      'Storm\'s in, Commander, and somebody is using it. Shells have been landing on the camp all morning from guns we can\'t see.',
      'Command thinks it\'s Ashen Drumfire guns, old artillery trucks the raiders patched together. Three of them, dug in somewhere out in the dust around you. They only need to see your buildings. You need to see them.',
      'Send your Scouts out, light the ground up with a Recon flare, and try the new Spy drone. Find the guns and kill them before the camp falls apart.',
    ],
    goals: ['Find and destroy the hidden Drumfire guns before time runs out', 'Keep your Command base standing'],
    debrief: 'Good hunting. Remember that feeling of being watched. Ashen work that way.',
    powers: ['flare', 'drop', 'airstrike', 'repair', 'sentry', 'spy'], newPowers: ['spy'], maxTier: 2,
    enemy: { name: 'Ashen gunners', side: 'ashen' },
    timeLimit: d => (d === 'easy' ? 15 : d === 'normal' ? 12 : 10) * 60,
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 1); clearUnits(w, 1);
      ['barracks', 'garage', 'pad', 'pad'].forEach((k, i) => slotBld(w, 0, k, i));
      spawn(w, 'scout', 0, 520, 800); spawn(w, 'scout', 0, 520, 960); spawn(w, 'rifle', 0, 480, 880, 2); spawn(w, 'rocket', 0, 440, 940);
      w.players[0].supply = 600; w.players[0].power = 150;
      const spots = [[960, 880], [700, 350], [700, 1450], [900, 1200]].slice(0, d === 'hard' ? 4 : 3);
      spots.forEach(([x, y], i) => {
        const [gun] = spawn(w, 'drumfire', 1, x, y); r.mark('gun' + i, gun);
        spawn(w, 'raider', 1, x + 50, y - 40, d === 'easy' ? 1 : 2);
        if (d === 'hard') spawn(w, 'tube', 1, x - 50, y - 40);
      });
      r.camAt(420, 880);
    },
    script: r => { // the guns sit far out in the dust and lob a shell at the nearest building every 6 s (out of sight of the base)
      const w = r.w, mine = [...w.ents.values()].filter(e => e.type === 'bld' && e.owner === 0 && e.hp > 0);
      units(w, 1, ['drumfire']).forEach((g, i) => {
        if ((w.tick + i * 2 * r.hz) % (6 * r.hz) >= r.every || g.stunT > 0) return;
        const t = nearest(g, mine); if (!t || dist(g, t) > 900) return;
        t.hp -= SHELL[r.diff]; t.hitT = w.tick;
        r.g.fx.push({ t: 'ring', x: t.x + (i - 1) * 20, y: t.y, x2: 46, y2: 0, life: 16, max: 16, color: '#ff9b4a' });
        if (r.g.onScreen(t.x, t.y)) sfx('boom', 0.8, 0, 0.6);
      });
      if (r.secs >= 8 && r.secs - 8 < r.every / r.hz) r.g.toast('Shells are landing on the camp from somewhere out in the dust');
    },
    stages: [
      { goal: 'Destroy the hidden Drumfire guns', status: r => `${units(r.w, 1, ['drumfire']).length} left`, done: r => units(r.w, 1, ['drumfire']).length === 0,
        tip: { pad: 'Guns hide in the dust. Send a Scout out, or LT for a Recon flare or the new Spy drone.', keys: 'Guns hide in the dust. Send a Scout out, or T for a Recon flare or the new Spy drone.', touch: 'Guns hide in the dust. Send a Scout out, or ★ Powers for a Recon flare or the new Spy drone.' } },
    ],
    lost: r => (!r.w.players[0].alive ? 'Your Command base was destroyed' : ''),
  },
  {
    id: 'us-t05', num: 5, title: 'Hold the Ford', teaches: 'Turrets, bunkers, Field repair and defence',
    map: 'hollow-ford', mapName: 'Hollow Ford', minutes: 10,
    brief: [
      'Last drill of your basic course. The drill crew will come across the river in waves, each one bigger than the last. Your job is to still be here when the whistle blows.',
      'Build Gun turrets at your Command base, and use your APC to put up a wooden bunker by the crossing: soldiers inside it shoot further and take far more punishment.',
      'Paradrop, EMP strike and Barrage are yours to try today. Field repair keeps your line standing. Don\'t let them reach the Command base.',
    ],
    goals: ['Survive the drill crew\'s waves until the drill ends', 'Keep your Command base standing'],
    debrief: 'That\'s the course done. Get some sleep, Commander. The Brinkline is quiet tonight.',
    powers: ['repair', 'sentry', 'paradrop', 'emp', 'barrage', 'airstrike'], newPowers: [], maxTier: 2, stars: 22,
    enemy: { name: 'Drill crew', side: 'us' },
    winVoice: { file: 'training/radio_line_2.m4a', text: 'Drill complete. Stand down, all units. Nice work, Commander.', at: 0 },
    setup: r => {
      const w = r.w;
      removeHq(w, 1); clearUnits(w, 1);
      ['barracks', 'garage', 'pad', 'pad', 'turret'].forEach((k, i) => slotBld(w, 0, k, i));
      spawn(w, 'apc', 0, 620, 1150); spawn(w, 'rifle', 0, 640, 1230, 2); spawn(w, 'rocket', 0, 560, 1200);
      w.players[0].supply = 900; w.players[0].power = 200;
      r.camAt(700, 1150);
    },
    script: r => { // a wave at 0:40, then every 90 s, bigger each time, from the far bank to your base
      const t = r.secs, d = r.diff, step = r.every / r.hz;
      const n = t < 40 ? -1 : Math.floor((t - 40) / 90);
      if (n < 0 || t - 40 - n * 90 >= step || t > r.def.timeLimit!(d) - 30) return;
      const k = MORE[d], hq = r.w.get(r.w.players[0].hq); if (!hq) return;
      const from = n % 2 ? [2300, 500] : [2250, 1350];
      r.wave(1, [['rifle', Math.round((3 + n) * k)], ['rocket', Math.round((n + 1) / 2 * k)], ['tank', n >= 2 ? Math.round((n - 1) * k) : 0], ['artillery', n >= 4 ? 1 : 0], ['scout', n === 1 ? 1 : 0]], from[0], from[1], hq.x, hq.y);
      r.g.toast(`Wave ${n + 1} is crossing the river`);
    },
    timeLimit: d => (d === 'easy' ? 8 : 10) * 60, // here the clock is the drill: survive it
    stages: [
      { goal: 'Hold out until the drill ends', done: r => r.secs >= r.def.timeLimit!(r.diff) - 1,
        tip: 'Select the APC and use its ability to build a bunker, then put soldiers in it. Gun turrets come from your Command base.' },
    ],
    lost: r => (!r.w.players[0].alive ? 'Your Command base was destroyed' : ''),
  },
  {
    id: 'us-t06', num: 6, title: 'Kestrel Burns', teaches: 'APCs, escorting and getting out alive',
    map: 'millrace', mapName: 'Millrace', minutes: 14,
    brief: [
      'This is not a drill. Ashen raiders hit Camp Kestrel before dawn. The camp is burning and we are pulling out.',
      'My three engineers are cut off at the outpost to the north-east. You have an APC, a Tank and what\'s left of a rifle platoon. Get the APC to the outpost, load all three engineers, and bring them to the evacuation point in the south-west.',
      'Lose the APC and we lose them. Dust screen hides your column; Airlift can pull a hurt unit out. Move fast.',
    ],
    goals: ['Reach the engineers at the north-east outpost', 'Load all 3 Engineers into the APC', 'Bring the APC to the evacuation point'],
    debrief: 'You brought them home. Kestrel is gone, but its people aren\'t. Now we hit back.',
    powers: ['flare', 'repair', 'sentry', 'screen', 'airlift', 'airstrike'], newPowers: ['screen', 'airlift'], maxTier: 2,
    enemy: { name: 'Ashwell', side: 'ashen' },
    voices: [
      { file: 'training/radio_line_3.m4a', text: 'Contact east! These aren\'t drill rounds. Repeat, these are not drill rounds!', at: 1 },
      { file: 'training/ashwell_line_4.m4a', text: 'Morning, Kestrel. Your masts are on our land. We\'ve come to collect.', at: 9 },
    ],
    winVoice: { file: 'training/ashwell_line_6.m4a', text: 'You got your engineers out. Cute. It won\'t happen twice.', at: 0 },
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 0); removeHq(w, 1); clearUnits(w, 0); clearUnits(w, 1);
      const [apc] = spawn(w, 'apc', 0, 560, 1200); r.mark('apc', apc);
      spawn(w, 'tank', 0, 640, 1140); spawn(w, 'rifle', 0, 640, 1260, 2); spawn(w, 'rocket', 0, 500, 1280);
      const op = freeBld(w, 0, 'outpost', 2650, 300); r.mark('outpost', op);
      spawn(w, 'engineer', 0, op.x + 60, op.y + 40, 3);
      // the raiders between you and the outpost, and a ring round it
      spawn(w, 'raider', 1, 1500, 800, count(2, d)); spawn(w, 'tube', 1, 1600, 900, count(1, d));
      spawn(w, 'raider', 1, 2200, 750, count(2, d)); spawn(w, 'rattler', 1, 2300, 600, d === 'easy' ? 0 : 1);
      if (d === 'hard') spawn(w, 'flak', 1, 2150, 900);
      w.players[0].pop = 0; for (const u of units(w, 0)) w.players[0].pop += UNITS[u.kind].pop;
      r.camAt(620, 1200);
    },
    script: r => { // once the engineers are aboard, raiders chase the APC every 35 s
      if (r.stage < 2) return;
      const apc = r.marked('apc'); if (!apc) return;
      if ((r.w.tick - r.stageAt) % (35 * r.hz) >= r.every) return;
      const k = MORE[r.diff], from = [[3300, 1200], [1900, 2300], [3300, 500]][Math.floor(r.secs / 35) % 3];
      r.wave(1, [['raider', Math.round(2 * k)], ['coyote', 1], ['rattler', r.diff === 'hard' ? 1 : 0]], from[0], from[1], apc.x, apc.y);
    },
    stages: [
      { goal: 'Get the APC to the north-east outpost', at: r => r.marked('outpost'), done: r => { const a = r.marked('apc'), o = r.marked('outpost'); return !!a && !!o && dist(a, o) < 230; },
        tip: { pad: 'Keep the Tank and rifles in front of the APC. X on a spot moves the selected units there.', keys: 'Keep the Tank and rifles in front of the APC. Right-click a spot to move there.', touch: 'Keep the Tank and rifles in front of the APC. Tap a spot to move there.' } },
      { goal: 'Load all 3 Engineers into the APC', status: r => `${r.marked('apc')?.cargo.filter(c => c.kind === 'engineer').length || 0} of 3`, done: r => (r.marked('apc')?.cargo.filter(c => c.kind === 'engineer').length || 0) >= 3,
        tip: { pad: 'Select the Engineers, then press X on the APC to climb in.', keys: 'Select the Engineers, then right-click the APC to climb in.', touch: 'Select the Engineers, then tap the APC to climb in.' } },
      { goal: 'Bring the APC to the evacuation point', at: () => ({ x: 350, y: 2150 }), start: () => { sayLine('training/ashwell_line_5.m4a', 'Run if you like. The Dust remembers every road.'); },
        done: r => { const a = r.marked('apc'); return !!a && dist(a, { x: 350, y: 2150 }) < 220; },
        tip: 'Raiders will chase you now. Dust screen hides the column for 10 seconds.' },
    ],
    lost: r => {
      if (!r.marked('apc')) return 'The APC was destroyed';
      const aboard = r.marked('apc')!.cargo.filter(c => c.kind === 'engineer').length;
      return aboard + units(r.w, 0, ['engineer']).length < 3 ? 'An engineer was lost' : '';
    },
  },
  {
    id: 'us-t07', num: 7, title: 'Breach', teaches: 'Engineer captures, the two-engineer rule, Snipers',
    map: 'granite-pass', mapName: 'Granite Pass', minutes: 15,
    brief: [
      'Ashwell has a forward base up in the canyon, and from there the Ashen can reach every mast on this side of the river. We are not going to blow it up. We are going to take it.',
      'A Command base needs two Engineers: the first breaks in, the second must follow within a minute or the breach fails. Snipers pick off the infantry that would shoot your engineers on the way in.',
      'Hold your fire on the base itself. I want it standing, with our flag on it.',
    ],
    goals: ['Train 2 Engineers', 'Capture the Ashen Command base (do not destroy it)'],
    debrief: 'Their own base, flying our flag. Ashwell will be furious. Good.',
    powers: ['flare', 'drop', 'repair', 'sentry', 'spy', 'emp'], newPowers: [], maxTier: 2, stars: 18,
    enemy: { name: 'Ashwell', side: 'ashen', ai: d => (d === 'easy' ? 'passive' : d === 'normal' ? 'recruit' : 'easy') },
    voices: [{ file: 'training/ashwell_line_7.m4a', text: 'You want my canyon? Come and take it, cadet.', at: 3 }],
    winVoice: { file: 'training/ashwell_line_8.m4a', text: 'Fine. Keep the rocks. I\'ll keep the masts.', at: 0 },
    setup: r => {
      const w = r.w, d = r.diff;
      ['barracks', 'garage', 'pad', 'pad'].forEach((k, i) => slotBld(w, 0, k, i));
      spawn(w, 'sniper', 0, 620, 1700); spawn(w, 'rifle', 0, 660, 1780, 2); spawn(w, 'apc', 0, 600, 1880);
      w.players[0].supply = 900; w.players[0].power = 150;
      const hq = w.get(w.players[1].hq)!; r.mark('hq', hq);
      hq.maxHp *= 2.5; hq.hp = hq.maxHp; // hard to knock down by accident
      ['barracks', 'pad', 'turret'].forEach((k, i) => slotBld(w, 1, k, i));
      if (d !== 'easy') slotBld(w, 1, 'turret', 3);
      spawn(w, 'raider', 1, hq.x - 300, hq.y + 200, count(3, d)); spawn(w, 'tube', 1, hq.x - 220, hq.y + 300, count(2, d));
      spawn(w, 'raider', 1, 1900, 1300, count(2, d));
      r.camAt(600, 1780);
    },
    stages: [
      { goal: 'Train 2 Engineers', status: r => `${Math.min(2, units(r.w, 0, ['engineer']).length)} of 2`, done: r => units(r.w, 0, ['engineer']).length >= 2,
        tip: 'Engineers come from the Barracks. Snipers there too: they outrange Ashen infantry.' },
      { goal: 'Capture the Ashen Command base', at: r => r.marked('hq'), status: r => { const h = r.marked('hq'); return h && h.breachBy === 0 && r.w.tick < h.breachEnd ? `breached: second engineer in ${Math.ceil((h.breachEnd - r.w.tick) / TICK_HZ)}s` : ''; },
        done: r => r.marked('hq')?.owner === 0,
        tip: { pad: 'Select an Engineer and press X on the enemy Command base. Send the second within a minute.', keys: 'Select an Engineer and right-click the enemy Command base. Send the second within a minute.', touch: 'Select an Engineer and tap the enemy Command base. Send the second within a minute.' } },
    ],
    lost: r => (!r.w.players[0].alive ? 'Your Command base was destroyed' : !r.marked('hq') ? 'The Ashen Command base was destroyed, not captured' : ''),
  },
  {
    id: 'us-t08', num: 8, title: 'Iron Weather', teaches: 'Night, storms, ranks, Promote and Air cover',
    map: 'ground-zero', mapName: 'Ground Zero', minutes: 15, weather: 'storm', night: true,
    brief: [
      'The Ashen power every mast around Ground Zero from one Power generator in their camp on the far side. Knock it out and their whole line goes dark.',
      'There\'s no base for you tonight: just the column you\'ve got. Four Tanks, two Artillery, two Gunships, a few rifles and a Scout. Night and the storm cut how far everyone sees and shoots, theirs included.',
      'Promote turns good units into veterans. Air cover keeps their Crows off your Gunships. Make every unit count.',
    ],
    goals: ['Destroy the Ashen Power generator', 'Keep at least one unit alive'],
    debrief: 'Lights out across Ground Zero. The Ashen will be fighting blind for days.',
    powers: ['flare', 'airstrike', 'repair', 'emp', 'promote', 'aircover'], newPowers: ['promote', 'aircover'], maxTier: 3,
    enemy: { name: 'Ashwell', side: 'ashen' },
    voices: [{ file: 'training/ashwell_line_9.m4a', text: 'Storm\'s coming, Accord. Out here, the night is ours.', at: 3 }],
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 0); clearUnits(w, 0); clearUnits(w, 1);
      spawn(w, 'tank', 0, 650, 600, 4); spawn(w, 'artillery', 0, 500, 650, 2); spawn(w, 'gunship', 0, 560, 480, 2);
      spawn(w, 'rifle', 0, 700, 700, 2); spawn(w, 'scout', 0, 760, 560);
      const hq = w.get(w.players[1].hq)!;
      const gen = freeBld(w, 1, 'gen', 3450, 2100); r.mark('gen', gen);
      for (const [x, y] of [[3050, 1750], [3150, 2150], [3500, 1700], [2950, 2000]].slice(0, d === 'easy' ? 2 : d === 'normal' ? 3 : 4)) freeBld(w, 1, 'turret', x, y);
      spawn(w, 'flak', 1, 3100, 1800, count(2, d)); spawn(w, 'rattler', 1, 2900, 1800, count(2, d));
      spawn(w, 'raider', 1, hq.x - 150, hq.y + 150, count(3, d)); spawn(w, 'tube', 1, hq.x + 120, hq.y - 160, count(2, d));
      spawn(w, 'crow', 1, 3350, 1950, count(2, d));
      spawn(w, 'raider', 1, 2000, 1300, count(2, d)); spawn(w, 'drumfire', 1, 2300, 1500, d === 'easy' ? 0 : 1);
      w.players[0].pop = 0; for (const u of units(w, 0)) w.players[0].pop += UNITS[u.kind].pop;
      r.camAt(650, 600);
    },
    script: r => { // two raids come looking for your column at 3:00 and 6:00
      const t = r.secs, step = r.every / r.hz;
      for (const at of [180, 360]) if (t >= at && t - at < step) {
        const me = units(r.w, 0); if (!me.length) return; const c = me[0];
        r.wave(1, [['rattler', Math.round(2 * MORE[r.diff])], ['raider', Math.round(2 * MORE[r.diff])], ['crow', r.diff === 'easy' ? 0 : 1]], 3000, 700, c.x, c.y);
        r.g.toast('Ashen raiders are coming for your column');
      }
    },
    stages: [
      { goal: 'Destroy the Ashen Power generator', at: r => r.marked('gen'), done: r => !r.marked('gen'),
        tip: 'Promote is new: aim it at your best three units to rank them up. Air cover sends fighters after their Crows.' },
    ],
    lost: r => (units(r.w, 0).length === 0 ? 'Your whole column was lost' : ''),
  },
  {
    id: 'us-t09', num: 9, title: 'Brinkline', teaches: 'A full battle with an ally: everything, Tier 3 included',
    map: 'four-fields', mapName: 'Four Fields', minutes: 25,
    brief: [
      'This is it. Ashwell has pulled every warband on the Brinkline into Four Fields. Colonel Lin Hao\'s Chinese brigade holds the south-west corner and will fight beside us.',
      'Build a full base, Tier 3 included: Wardens, Gunships, the Carrier if you can pay for it. Ashwell\'s Command base is in the north-east. Bring it down and the Ashen fall apart.',
      'One more thing, Commander. Ashwell was my student once, the best I ever had. Don\'t let that make you careful.',
    ],
    goals: ['Destroy Ashwell\'s Command base', 'Keep your Command base standing'],
    debrief: 'It\'s over. I trained Ashwell for six years and I still didn\'t see this coming. You did. Welcome to the Brinkline, Commander.',
    powers: ['airstrike', 'paradrop', 'barrage', 'tankdrop', 'gunship', 'cruise'], newPowers: ['tankdrop', 'gunship', 'cruise'], maxTier: 3,
    enemy: { name: 'Ashwell', side: 'ashen', ai: d => (d === 'easy' ? 'easy' : d === 'normal' ? 'normal' : 'hard') },
    others: [
      { name: 'Colonel Lin', side: 'china', ai: () => 'normal', team: 0 },
      { name: 'Ashen warband', side: 'ashen', ai: d => (d === 'easy' ? 'recruit' : d === 'normal' ? 'easy' : 'normal'), team: 1 },
    ],
    voices: [
      { file: 'training/ashwell_line_10.m4a', text: 'Varga taught you well. She taught me first.', at: 4 },
      { file: 'training/ashwell_line_11.m4a', text: 'Every mast on the Brinkline answers to me. Come and switch them off.', at: 300 },
    ],
    winVoice: { file: 'training/ashwell_line_12.m4a', text: 'This isn\'t over. The Brinkline doesn\'t belong to anyone.', at: 0 },
    setup: r => { r.mark('hq', r.w.get(r.w.players[1].hq)!); r.w.players[0].supply += 300; },
    stages: [
      { goal: 'Destroy Ashwell\'s Command base', at: r => (r.secs > 600 ? r.marked('hq') : null), done: r => !r.w.players[1].alive,
        tip: 'Tank drop, Gunship run and Cruise missile are new. Stars come from fighting and holding masts.' },
    ],
    lost: r => (!r.w.players[0].alive ? 'Your Command base was destroyed' : ''),
  },
];
// later missions, shown in the menu as coming soon (ids reserved)
export const COMING: { id: string; num: number; title: string; teaches: string }[] = []; // missions planned but not built yet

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
  const seats = [{ name: 'Kestrel', side: 'us' as Side, team: 0 }, { name: def.enemy.name, side: def.enemy.side, ai: def.enemy.ai?.(diff), team: 1 }, ...(def.others || []).map(o => ({ ...o, ai: o.ai?.(diff) }))];
  const teams = seats.map(p => p.team);
  return { players: seats.map((p, i) => (i ? { name: p.name, ai: p.ai } : { name: p.name, human: true })), teams, colors: teams.slice(), me: 0, seed, mode: seats.length > 2 ? '2v2' : 'ffa', win: 'destroy', weather: def.weather || 'off', supers: false,
    sides: seats.map(p => p.side), label: `Training ${def.num} · ${DIFF_NAMES[diff]}`, map: def.map, speed: 1, loadout: builtPowers(def.powers) };
}

// ---------- the runner ----------
export class MissionRun {
  stage = 0; ended = false; won = false; reason = '';
  holdT = 0; // a stage's own timer (ticks)
  stageAt = 0; // tick the current stage began
  readonly every = Math.round(TICK_HZ / 2); // checks per tick count: every half second
  private marks = new Map<string, number>();
  private pingT = 0; private spoken = new Set<Voice>(); private tipShown = -1;
  constructor(public def: MissionDef, public diff: Diff, public g: Game) {}
  get w() { return this.g.world; }
  get hz() { return this.g.hz; }
  get secs() { return this.w.tick / this.hz; } // mission time
  /** the time limit's clock for the objective panel ('' when there is none) */
  clock() { const t = this.def.timeLimit?.(this.diff); return t && !this.ended ? `${fmt(Math.max(0, t - this.secs))} left` : ''; }
  /** enemy units arrive at (fx, fy) and attack-move to (tx, ty) */
  wave(owner: number, kinds: [string, number][], fx: number, fy: number, tx: number, ty: number) {
    const us: Ent[] = []; for (const [k, n] of kinds) if (n > 0) us.push(...spawn(this.w, k, owner, fx, fy, n));
    order(this.w, owner, us, tx, ty); return us;
  }
  mark(name: string, e: Ent) { this.marks.set(name, e.id); }
  marked(name: string) { const e = this.w.get(this.marks.get(name) || 0); return e && e.hp > 0 ? e : null; }
  camAt(x: number, y: number) { this.g.cam.x = x; this.g.cam.y = y; this.g.clampCam(); }

  /** edit the fresh match into the mission (called once, right after the Game is made) */
  begin() {
    const w = this.w, pl = w.players[this.g.me];
    w.sandbox = true; // the normal win check is off: the mission decides
    w.freePowerTier = true;
    if (this.def.night) { w.dayStart = 0.85; w.dayLen = 1e9; w.night = w.nightAt(w.tick); } // deep night that does not end
    this.def.setup(this);
    pl.cp = this.def.stars ?? Math.min(30, builtPowers(this.def.newPowers).reduce((a, k) => a + powerOf('us', k).cost, 0)); // enough stars to try each new power once
    this.g.missionPowers = pl.loadout = builtPowers(this.def.powers); // the radial in this mission; their tier locks don't apply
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
    for (const v of this.def.voices || []) if (!this.spoken.has(v) && w.tick >= v.at * this.hz) { this.spoken.add(v); sayLine(v.file, v.text); }
    if (this.tipShown !== this.stage && w.tick >= this.hz * 4) { this.tipShown = this.stage; const t = this.tip(); if (t) this.g.toast(t); }
    if (w.tick % this.every) return;
    const s = this.def.stages[this.stage];
    if (s?.at && --this.pingT <= 0) { const p = s.at(this); if (p) this.g.fx.push({ t: 'ring', x: p.x, y: p.y, x2: 110, y2: 0, life: 30, max: 30, color: '#ffe066' }); this.pingT = 4; }
    this.def.script?.(this);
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
  private end(won: boolean, reason: string) {
    this.ended = true; this.won = won; this.reason = reason;
    const w = this.w, me = this.g.me, foe = w.players.find(p => !w.isAlly(me, p.id))!.id;
    w.winTeam = w.teams[won ? me : foe]; w.winner = won ? me : foe; w.winReason = reason;
    if (won) unlockPowers('us', builtPowers(this.def.newPowers));
    if (won && this.def.winVoice) sayLine(this.def.winVoice.file, this.def.winVoice.text);
  }
  /** lines for the objective panel: finished stages, then the current one with its status */
  lines(): { text: string; done: boolean; status?: string }[] {
    return this.def.stages.slice(0, this.stage + 1).map((s, i) => ({ text: s.goal, done: i < this.stage || (this.ended && this.won), status: i === this.stage && !this.ended ? s.status?.(this) : undefined }));
  }
}

/** the briefing's list of new powers, by name */
export const powerNames = (ks: PowerKind[]) => builtPowers(ks).map(k => powerOf('us', k).name);
