// Visual-only effects: particles, craters, turret aim, recoil, hit flash, track marks and the
// pre-painted battlefield. Nothing here feeds back into the simulation, so Math.random and real
// time are fine (lockstep only covers sim.ts). Each client may draw a slightly different puff of
// smoke; every client still runs the identical game.

import { MapDef, BarrierLook } from './map';
import { SimEvent, World, Ent } from './sim';
import { UNITS, BLDS, CARRIER, RACES, glowOf, forRaces, baseOf, isAlien } from './data';
import { skinOf } from './models';
import { waterOf } from './scenery';
import { barrierLook, paintChasmsFlat, paintPeaksFlat } from './barriers';
import { terrainReady, terrainKey, terrainPattern } from './terrain';
import { blast, hit, muzzle, flame, puff, boomLights, resetBoom } from './boomfx';

// ---------- palette (from Attila's Leonardo mood image: warm sand, olive / slate armour) ----------
export const PAL = {
  sand: '#b8915c', sandLight: '#cfab74', sandDark: '#9a7547', sandShadow: '#6e5234',
  rock: '#8a6a45', rockTop: '#a8845a', rockDark: '#5a4229',
  hull: '#8f9384', hullLight: '#b0b3a3', hullDark: '#5f6358', metal: '#3c3f3b', line: '#1d1e1b',
  tread: '#2a2b27', glass: '#20303a', concrete: '#a39b88', concreteDark: '#7b7465',
  shadow: 'rgba(40,24,8,0.38)',
};
export const LIGHT = { x: 6, y: 7 }; // shadow offset per unit of height (sun high, top-left)

// ---------- per-entity visual state ----------
export interface Vis { tur: number; aimT: number; recoil: number; flash: number; hpShown: number; lastHp: number; track: number; lx: number; ly: number; dustT: number; seen: number; still: number; warp: number; fell?: number; rise?: number; step?: number; face?: number; hive?: Hive }
const vis = new Map<number, Vis>();
let frameNo = 0;
export function visOf(e: Ent): Vis {
  let v = vis.get(e.id);
  if (!v) { v = { tur: Math.atan2(e.fy || 0, e.fx || 1), aimT: 0, recoil: 0, flash: 0, hpShown: e.hp, lastHp: e.hp, track: 0, lx: e.x, ly: e.y, dustT: 0, seen: frameNo, still: 9, warp: 0 }; vis.set(e.id, v); }
  v.seen = frameNo;
  return v;
}

// ---------- particles ----------
type PK = 'flash' | 'tracer' | 'shell' | 'fire' | 'smoke' | 'dust' | 'spark' | 'debris' | 'ring' | 'glow';
interface P { k: PK; x: number; y: number; vx: number; vy: number; t: number; life: number; size: number; grow: number; rot: number; col: string; x2: number; y2: number; h: number }
let parts: P[] = [];
const MAX_PARTS = 700;
function add(p: Partial<P> & { k: PK; x: number; y: number; life: number }) {
  if (parts.length >= MAX_PARTS) parts.shift();
  parts.push({ vx: 0, vy: 0, t: 0, size: 4, grow: 0, rot: 0, col: '#fff', x2: 0, y2: 0, h: 0, ...p });
}
// how each unit's fire looks: big shells, rockets with a smoke trail, or rounds lobbed high
const HEAVY = new Set(Object.keys(forRaces(Object.fromEntries(['tank', 'warden', 'artillery', 'carrier', 'mantis', 'tortoise', 'comet', 'hauler', 'drumfire', 'drifter', 'needle', 'strider', 'anvil', 'paragon'].map(k => [k, 1])))));
const ROCKETS = new Set(['rocket', 'gunship', 'lance', 'porcupine', 'hornet', 'tube']);
const LOBBED: Record<string, { life: number; size: number; n?: number }> = { artillery: { life: 0.55, size: 4 }, mortar: { life: 0.55, size: 3 }, comet: { life: 0.7, size: 3, n: 6 }, drumfire: { life: 0.7, size: 4, n: 5 } };
// the aliens shoot light: bolts from the small ones, one long beam from the big ones (size)
const BOLTS: Record<string, number> = forRaces({ trooper: 1, skiff: 1, manta: 1.3, piercer: 1.7, drifter: 2.2 });
const BEAMS: Record<string, number> = forRaces({ needle: 1.6, strider: 2 });
// the Recast: short red bolts, and rails that draw one straight red line
for (const [k, s] of [['picket', 1], ['roller', 1], ['mule', 1], ['kite', 1.3]] as const) BOLTS[k] = s;
for (const [k, s] of [['riveter', 0.4], ['anvil', 0.8], ['paragon', 2]] as const) BEAMS[k] = s;
export const ANDROID_RED = '#ff5a48';
const DOME_R = UNITS.aegis.dome!;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// ---------- wrecks and blood (on screen only; fade out, never stamped for good) ----------
// Destroyed vehicles leave a charred hull that burns for a while then smokes; downed aircraft crash in a
// fireball and leave burning debris. Fallen soldiers leave a small blood mark that fades (Blood setting).
const BKEY = 'brinkline.blood';
export const GORE = { blood: (() => { try { return localStorage.getItem(BKEY) !== 'off'; } catch { return true; } })() };
export function setBlood(on: boolean) { GORE.blood = on; try { localStorage.setItem(BKEY, on ? 'on' : 'off'); } catch { /* private mode */ } if (!on) bloods = []; }
interface Wreck { kind: string; x: number; y: number; ang: number; r: number; air: boolean; t: number; life: number; fire: number; nf: number; ns: number; bits: { dx: number; dy: number; a: number; s: number }[] }
interface Blood { x: number; y: number; t: number; life: number; r: number; dots: { dx: number; dy: number; s: number }[] }
let wrecks: Wreck[] = [], bloods: Blood[] = [];
function addWreck(kind: string, x: number, y: number, air: boolean, ang = rnd(0, Math.PI * 2)) {
  const unit = UNITS[kind], big = !!unit?.unique;
  const r = Math.max(10, (unit?.radius || 16) * 1.4);
  const n = air ? (big ? 9 : 5) : 0;
  const bits = Array.from({ length: n }, () => ({ dx: rnd(-1.4, 1.4) * r, dy: rnd(-1.4, 1.4) * r, a: rnd(0, Math.PI), s: rnd(0.25, 0.5) * r }));
  wrecks.push({ kind, x, y, ang, r, air, t: 0, life: big ? 30 : 20, fire: big ? 16 : rnd(8, 12), nf: 0, ns: 0, bits });
  if (wrecks.length > 40) wrecks.shift();
  if (air) { // crash: a second, bigger fireball on the ground and debris thrown out
    explodeAt(x, y, r * (big ? 2.2 : 1.6), -0.25);
    for (let i = 0; i < 10; i++) { const a = rnd(0, Math.PI * 2), sp = rnd(60, 160); add({ k: 'debris', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(0.5, 0.9), size: rnd(1.5, 3), t: -0.25 }); }
  }
}
function addBlood(x: number, y: number) {
  if (!GORE.blood) return;
  const dots = Array.from({ length: 5 }, () => ({ dx: rnd(-7, 7), dy: rnd(-5, 5), s: rnd(1.2, 2.6) }));
  bloods.push({ x: x + rnd(-3, 3), y: y + rnd(-3, 3), t: 0, life: 22, r: rnd(3.5, 5.5), dots });
  if (bloods.length > 90) bloods.shift();
  for (let i = 0; i < 5; i++) add({ k: 'spark', x, y: y - 4, vx: rnd(-35, 35), vy: rnd(-45, 5), life: rnd(0.2, 0.35), size: 1.6, col: '#8a1410' });
}
/** ground layer: charred hulls, debris and blood marks; also keeps the wreck fires and smoke going */
export function drawWrecks(c: CanvasRenderingContext2D, dt: number, place?: (x: number, y: number) => void, hulk?: (c: CanvasRenderingContext2D, kind: string, x: number, y: number, ang: number) => boolean) {
  for (const b of bloods) b.t += dt;
  bloods = bloods.filter(b => b.t < b.life);
  for (const b of bloods) {
    if (place) place(b.x, b.y);
    const a = Math.min(1, b.t * 6) * Math.min(1, (b.life - b.t) / 6);
    c.globalAlpha = 0.75 * a; c.fillStyle = '#5e0d0a';
    c.beginPath(); c.ellipse(b.x, b.y, b.r * Math.min(1, 0.4 + b.t * 2), b.r * 0.7 * Math.min(1, 0.4 + b.t * 2), 0.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#7a1510'; for (const d of b.dots) { c.beginPath(); c.arc(b.x + d.dx, b.y + d.dy, d.s, 0, Math.PI * 2); c.fill(); }
  }
  for (const w of wrecks) {
    w.t += dt;
    const burning = w.t < w.fire, smoking = w.t < w.fire + 6;
    w.nf -= dt; w.ns -= dt;
    if (burning && w.nf <= 0) { w.nf = 0.07; const src = w.air && w.bits.length ? w.bits[(Math.random() * w.bits.length) | 0] : { dx: rnd(-0.5, 0.5) * w.r, dy: rnd(-0.4, 0.4) * w.r };
      flame(w.x + src.dx, w.y + src.dy, w.r * 0.55); }
    if (smoking && w.ns <= 0) { w.ns = burning ? 0.16 : 0.32;
      puff(w.x + rnd(-4, 4), w.y + rnd(-3, 3), w.r * 0.4, burning ? 'dark' : 'grey', burning ? 34 : 22, burning ? 2.8 : 2.2, burning ? 8 : 4); }
  }
  wrecks = wrecks.filter(w => w.t < w.life);
  for (const w of wrecks) {
    if (place) place(w.x, w.y);
    const a = Math.min(1, (w.life - w.t) / 4);
    c.globalAlpha = 0.7 * a;
    { const R = w.r * 1.7, g = c.createRadialGradient(w.x, w.y, w.r * 0.3, w.x, w.y, R); g.addColorStop(0, 'rgba(20,16,12,1)'); g.addColorStop(0.5, 'rgba(24,19,14,0.7)'); g.addColorStop(1, 'rgba(26,20,14,0)'); c.fillStyle = g; c.beginPath(); c.arc(w.x, w.y, R, 0, Math.PI * 2); c.fill(); } // scorch
    c.globalAlpha = 0.9 * a;
    if (w.air) { c.fillStyle = '#26221e'; for (const b of w.bits) { c.save(); c.translate(w.x + b.dx, w.y + b.dy); c.rotate(b.a); c.fillRect(-b.s, -b.s * 0.4, b.s * 2, b.s * 0.8); c.restore(); } }
    else if ((c.globalAlpha = a, hulk && hulk(c, w.kind, w.x, w.y, w.ang))) { /* the vehicle's own model, burnt black */ }
    else {
      c.globalAlpha = 0.9 * a; c.save(); c.translate(w.x, w.y); c.rotate(w.ang);
      c.fillStyle = '#2a2622'; c.fillRect(-w.r * 0.95, -w.r * 0.6, w.r * 1.9, w.r * 1.2); // hull
      c.fillStyle = '#1b1815'; c.fillRect(-w.r * 0.95, -w.r * 0.72, w.r * 1.9, w.r * 0.2); c.fillRect(-w.r * 0.95, w.r * 0.52, w.r * 1.9, w.r * 0.2); // tracks
      c.fillStyle = '#35302a'; c.beginPath(); c.arc(-w.r * 0.1, 0, w.r * 0.42, 0, Math.PI * 2); c.fill(); // turret
      if (w.t < w.fire) { c.globalAlpha = 0.6 * a * (0.7 + 0.3 * Math.sin(w.t * 13)); c.fillStyle = '#ff7a2a'; c.beginPath(); c.arc(-w.r * 0.1, 0, w.r * 0.22, 0, Math.PI * 2); c.fill(); }
      c.restore();
    }
  }
  c.globalAlpha = 1;
}

// ---------- battlefield (painted once per map, craters and tracks stamped on later) ----------
export const GROUND_SCALE = 0.5;
let ground: { map: MapDef; cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: string; textured: boolean } | null = null;

// The battlefield layer. With painted terrain for the biome it is a transparent overlay (patches, tracks, craters,
// rocks) over the ground texture, which render.ts draws every frame at full resolution. Repainted once when
// textures finish loading.
export function groundFor(map: MapDef) {
  const biome = map.biome || 'desert', tex = terrainKey(biome);
  if (ground && ground.map === map && ground.tex === tex) return ground;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(map.w * GROUND_SCALE); cv.height = Math.ceil(map.h * GROUND_SCALE);
  const c = cv.getContext('2d')!;
  c.scale(GROUND_SCALE, GROUND_SCALE);
  const textured = terrainReady(biome);
  paintGround(c, map, textured);
  ground = { map, cv, ctx: c, tex, textured };
  return ground;
}

export function seeded(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// per-biome ground colours (grassland and rocky from Attila's Leonardo mood images, 10 Dec)
export interface BiomePal {
  base: string; light: string; dark: string; gritDark: string; gritLight: string; track: string;
  rock: string; rockTop: string; rockDark: string; rockShadow: string; crack: string; cliffLit: string; cliffDark: string;
  water: string; waterDeep: string; bank: string; canopy: string; canopyLight: string; canopyDark: string;
  edge: string; edgeLight: string; mini: string; miniRock: string;
}
export const BIOMES: Record<string, BiomePal> = {
  desert: { base: PAL.sand, light: 'rgba(222,190,138,0.30)', dark: 'rgba(130,95,55,0.22)', gritDark: 'rgba(90,65,38,0.35)', gritLight: 'rgba(235,205,150,0.35)', track: 'rgba(95,68,38,0.18)',
    rock: PAL.rock, rockTop: PAL.rockTop, rockDark: PAL.rockDark, rockShadow: 'rgba(60,38,15,0.40)', crack: 'rgba(70,50,30,0.5)', cliffLit: '#8c6c47', cliffDark: '#6a4f32',
    water: '#4f7f86', waterDeep: '#3d666d', bank: '#9a7547', canopy: '#5f6b3a', canopyLight: '#76824a', canopyDark: '#45502a',
    edge: '#a47d4c', edgeLight: '#c9a56c', mini: '#7a6040', miniRock: '#4a3622' },
  grassland: { base: '#90954d', light: 'rgba(177,172,96,0.40)', dark: 'rgba(103,102,45,0.38)', gritDark: 'rgba(70,68,34,0.35)', gritLight: 'rgba(196,190,125,0.30)', track: 'rgba(117,99,74,0.30)',
    rock: '#7c7868', rockTop: '#9a9686', rockDark: '#4f4c40', rockShadow: 'rgba(25,32,15,0.40)', crack: 'rgba(50,48,38,0.5)', cliffLit: '#8a8574', cliffDark: '#5d5a4c',
    water: '#6f817c', waterDeep: '#56685f', bank: '#75634a', canopy: '#2f3a29', canopyLight: '#46553a', canopyDark: '#222b1e',
    edge: '#2b3228', edgeLight: '#3d4a33', mini: '#6c7038', miniRock: '#2f3a29' },
  rocky: { base: '#82776a', light: 'rgba(154,143,128,0.40)', dark: 'rgba(90,89,84,0.24)', gritDark: 'rgba(50,48,44,0.40)', gritLight: 'rgba(200,186,167,0.35)', track: 'rgba(60,55,48,0.22)',
    rock: '#8a857c', rockTop: '#a39d92', rockDark: '#4a4f52', rockShadow: 'rgba(18,22,26,0.45)', crack: 'rgba(55,58,60,0.55)', cliffLit: '#6e7172', cliffDark: '#4a4f52',
    water: '#3f4c52', waterDeep: '#2f3a3f', bank: '#5a5954', canopy: '#59473a', canopyLight: '#6f5a48', canopyDark: '#40332a',
    edge: '#3b444a', edgeLight: '#5d6266', mini: '#625a50', miniRock: '#33393d' },
  // nuclear wasteland (2026-12-24): ash and scorch, rust, dead wood; poison pools are amber so they never read as a team colour
  wasteland: { base: '#77706a', light: 'rgba(148,139,128,0.38)', dark: 'rgba(64,59,55,0.34)', gritDark: 'rgba(40,36,33,0.42)', gritLight: 'rgba(170,160,146,0.30)', track: 'rgba(48,42,38,0.26)',
    rock: '#6b6259', rockTop: '#857a6e', rockDark: '#3f3934', rockShadow: 'rgba(15,12,10,0.48)', crack: 'rgba(30,26,24,0.6)', cliffLit: '#6e655c', cliffDark: '#433c36',
    water: '#7d6d33', waterDeep: '#5e5226', bank: '#4b4136', canopy: '#3a332e', canopyLight: '#4e453d', canopyDark: '#2a2420',
    edge: '#3a3430', edgeLight: '#5a5048', mini: '#5f5853', miniRock: '#35302c' },
  // the paid campaigns (tools/procpacks.py): Salvage yards, the Foundry, Living ground, Crystal fields, Deep dust
  salvage: { base: '#7a6754', light: 'rgba(150,130,107,0.36)', dark: 'rgba(84,72,62,0.3)', gritDark: 'rgba(58,44,36,0.4)', gritLight: 'rgba(150,130,107,0.32)', track: 'rgba(84,72,62,0.26)',
    rock: '#7c5c44', rockTop: '#94705a', rockDark: '#3a2c24', rockShadow: 'rgba(16,13,12,0.46)', crack: 'rgba(58,44,36,0.6)', cliffLit: '#7a563c', cliffDark: '#46342a',
    water: '#4a4a3c', waterDeep: '#33342b', bank: '#4c3d30', canopy: '#3b3029', canopyLight: '#5e4a3a', canopyDark: '#3a2d24',
    edge: '#3a2d24', edgeLight: '#5e4a3a', mini: '#62523f', miniRock: '#38291f' },
  foundry: { base: '#62646a', light: 'rgba(132,134,140,0.36)', dark: 'rgba(62,64,70,0.3)', gritDark: 'rgba(42,40,44,0.4)', gritLight: 'rgba(132,134,140,0.32)', track: 'rgba(62,64,70,0.26)',
    rock: '#6e6c6e', rockTop: '#868484', rockDark: '#2a282c', rockShadow: 'rgba(16,13,12,0.46)', crack: 'rgba(42,40,44,0.6)', cliffLit: '#5e5c60', cliffDark: '#343236',
    water: '#6a4630', waterDeep: '#472e20', bank: '#38383c', canopy: '#33312f', canopyLight: '#484a50', canopyDark: '#26272b',
    edge: '#26272b', edgeLight: '#484a50', mini: '#4e5056', miniRock: '#28292d' },
  living: { base: '#745c60', light: 'rgba(148,120,124,0.36)', dark: 'rgba(76,64,68,0.3)', gritDark: 'rgba(74,52,64,0.4)', gritLight: 'rgba(148,120,124,0.32)', track: 'rgba(76,64,68,0.26)',
    rock: '#8c7a70', rockTop: '#a89688', rockDark: '#4a3440', rockShadow: 'rgba(16,13,12,0.46)', crack: 'rgba(74,52,64,0.6)', cliffLit: '#7e6866', cliffDark: '#4c3642',
    water: '#6a5a34', waterDeep: '#4c4024', bank: '#54424a', canopy: '#4a3a3e', canopyLight: '#64504e', canopyDark: '#382a30',
    edge: '#382a30', edgeLight: '#64504e', mini: '#5e4a4e', miniRock: '#3a2a32' },
  crystal: { base: '#7e8690', light: 'rgba(164,176,188,0.36)', dark: 'rgba(88,96,110,0.3)', gritDark: 'rgba(70,82,104,0.4)', gritLight: 'rgba(164,176,188,0.32)', track: 'rgba(88,96,110,0.26)',
    rock: '#8ea0b8', rockTop: '#b4c4d6', rockDark: '#465268', rockShadow: 'rgba(16,13,12,0.46)', crack: 'rgba(70,82,104,0.6)', cliffLit: '#8498b0', cliffDark: '#4c5a74',
    water: '#4c7290', waterDeep: '#365468', bank: '#626c7a', canopy: '#565c66', canopyLight: '#76869a', canopyDark: '#3a4250',
    edge: '#3a4250', edgeLight: '#76869a', mini: '#666e78', miniRock: '#465064' },
  deepdust: { base: '#8e8470', light: 'rgba(170,158,132,0.36)', dark: 'rgba(102,96,79,0.3)', gritDark: 'rgba(82,78,68,0.4)', gritLight: 'rgba(170,158,132,0.32)', track: 'rgba(102,96,79,0.26)',
    rock: '#8a806c', rockTop: '#a29680', rockDark: '#524e44', rockShadow: 'rgba(16,13,12,0.46)', crack: 'rgba(82,78,68,0.6)', cliffLit: '#80745f', cliffDark: '#4e4a40',
    water: '#6c7468', waterDeep: '#525a50', bank: '#6a6252', canopy: '#544c40', canopyLight: '#7c725e', canopyDark: '#48433a',
    edge: '#48433a', edgeLight: '#7c725e', mini: '#746b58', miniRock: '#4a453a' },
};
export const biomeOf = (m: MapDef) => BIOMES[m.biome || 'desert'] || BIOMES.desert;

function paintGround(c: CanvasRenderingContext2D, m: MapDef, textured: boolean) {
  const R = seeded(m.w * 7 + m.h), B = biomeOf(m), biome = m.biome || 'desert';
  if (textured) paintTexturedBase(c, m, biome, R);
  else paintDrawnBase(c, m, B, biome, R);
  paintMarks(c, m, B, R);
}
// painted terrain: the variation texture in big soft patches, plus a few gentle light and shade drifts
function paintTexturedBase(c: CanvasRenderingContext2D, m: MapDef, biome: string, R: () => number) {
  const pp = terrainPattern(c, biome, 'patch');
  if (pp) {
    const mk = document.createElement('canvas'); mk.width = c.canvas.width; mk.height = c.canvas.height;
    const x = mk.getContext('2d')!; x.scale(GROUND_SCALE, GROUND_SCALE);
    const n = Math.round((m.w * m.h) / 1400000) + 3;
    for (let i = 0; i < n; i++) { // each patch = a cluster of soft blobs, so edges look ragged, not round
      const cx = R() * m.w, cy = R() * m.h, size = 150 + R() * 200;
      for (let k = 0; k < 6; k++) {
        const bx = cx + (R() - 0.5) * size * 1.6, by = cy + (R() - 0.5) * size * 1.6, r = size * (0.5 + R() * 0.6);
        const g = x.createRadialGradient(bx, by, 0, bx, by, r);
        g.addColorStop(0, 'rgba(0,0,0,0.42)'); g.addColorStop(0.55, 'rgba(0,0,0,0.26)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(bx - r, by - r, r * 2, r * 2);
      }
    }
    x.globalCompositeOperation = 'source-in'; x.fillStyle = terrainPattern(x, biome, 'patch')!; x.fillRect(0, 0, m.w, m.h);
    c.drawImage(mk, 0, 0, m.w, m.h);
  }
  for (let i = 0; i < 50; i++) {
    const x = R() * m.w, y = R() * m.h, r = 200 + R() * 400, light = R() < 0.5;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, light ? 'rgba(255,236,200,0.10)' : 'rgba(70,45,20,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
function paintDrawnBase(c: CanvasRenderingContext2D, m: MapDef, B: BiomePal, biome: string, R: () => number) {
  c.fillStyle = B.base; c.fillRect(0, 0, m.w, m.h);
  // big soft patches: dunes, sunlit fields, gravel beds
  for (let i = 0; i < 160; i++) {
    const x = R() * m.w, y = R() * m.h, r = 80 + R() * 260, light = R() < 0.5;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, light ? B.light : B.dark); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  if (biome === 'desert') {
    // wind ripples
    c.strokeStyle = 'rgba(110,80,45,0.10)'; c.lineWidth = 3;
    for (let i = 0; i < 900; i++) {
      const x = R() * m.w, y = R() * m.h, l = 20 + R() * 40;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y - 4, x + l, y + 1); c.stroke();
    }
  } else if (biome === 'grassland') {
    // grass tufts: short strokes leaning with the wind
    c.lineWidth = 2;
    for (let i = 0; i < 2600; i++) {
      const x = R() * m.w, y = R() * m.h, l = 6 + R() * 8;
      c.strokeStyle = R() < 0.5 ? 'rgba(60,66,28,0.35)' : 'rgba(190,186,110,0.30)';
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + l * 0.4, y - l); c.stroke();
    }
    // wildflower specks
    for (let i = 0; i < 260; i++) { c.fillStyle = R() < 0.5 ? 'rgba(235,228,190,0.55)' : 'rgba(200,170,90,0.5)'; c.fillRect(R() * m.w, R() * m.h, 3, 3); }
  } else if (biome === 'wasteland') {
    // scorch marks, old craters and cracks in the ash
    for (let i = 0; i < 70; i++) {
      const x = R() * m.w, y = R() * m.h, r = 40 + R() * 90, g = c.createRadialGradient(x, y, r * 0.2, x, y, r);
      g.addColorStop(0, 'rgba(28,24,22,0.45)'); g.addColorStop(0.7, 'rgba(50,44,40,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 40; i++) { const x = R() * m.w, y = R() * m.h, r = 18 + R() * 30; c.strokeStyle = 'rgba(150,140,126,0.35)'; c.lineWidth = 4; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke(); c.fillStyle = 'rgba(30,26,24,0.35)'; c.beginPath(); c.arc(x + 2, y + 2, r * 0.75, 0, Math.PI * 2); c.fill(); }
    c.strokeStyle = 'rgba(30,26,24,0.4)'; c.lineWidth = 2;
    for (let i = 0; i < 500; i++) { let x = R() * m.w, y = R() * m.h; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 40; y += (R() - 0.5) * 40; c.lineTo(x, y); } c.stroke(); }
  } else {
    // flat slabs and tawny grass in the cracks
    for (let i = 0; i < 140; i++) {
      const x = R() * m.w, y = R() * m.h, w = 30 + R() * 70, h = 20 + R() * 40;
      c.fillStyle = R() < 0.5 ? 'rgba(160,150,135,0.30)' : 'rgba(80,78,72,0.25)';
      c.save(); c.translate(x, y); c.rotate(R() * Math.PI); roundRect(c, -w / 2, -h / 2, w, h, 6); c.fill(); c.restore();
    }
    c.lineWidth = 2;
    for (let i = 0; i < 900; i++) {
      const x = R() * m.w, y = R() * m.h, l = 5 + R() * 7;
      c.strokeStyle = 'rgba(146,130,107,0.45)'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + l * 0.3, y - l); c.stroke();
    }
  }
  // grit and pebbles
  for (let i = 0; i < 5000; i++) {
    const x = R() * m.w, y = R() * m.h, s = 2 + R() * 4;
    c.fillStyle = R() < 0.5 ? B.gritDark : B.gritLight;
    c.fillRect(x, y, s, s);
  }
}
// tracks, old craters, riverbeds, obstacles and the arena edge: on every ground, drawn or painted
function paintMarks(c: CanvasRenderingContext2D, m: MapDef, B: BiomePal, R: () => number) {
  // old tyre tracks, slightly curved
  for (let i = 0; i < 24; i++) {
    let x = R() * m.w, y = R() * m.h, a = R() * Math.PI * 2;
    const n = 12 + Math.floor(R() * 20);
    c.lineWidth = 7; c.strokeStyle = B.track;
    for (const off of [-14, 14]) {
      let px = x, py = y, pa = a; c.beginPath(); c.moveTo(px - Math.sin(pa) * off, py + Math.cos(pa) * off);
      const RR = seeded(i * 99 + 1);
      for (let k = 0; k < n; k++) { pa += (RR() - 0.5) * 0.25; px += Math.cos(pa) * 30; py += Math.sin(pa) * 30; c.lineTo(px - Math.sin(pa) * off, py + Math.cos(pa) * off); }
      c.stroke();
    }
  }
  // old craters
  for (let i = 0; i < 10; i++) crater(c, R() * m.w, R() * m.h, 14 + R() * 18, R);
  paintObstacles(c, m, B);
  if (m.arena) paintArenaEdge(c, m, B);
}

export type Shape = { rect?: { x: number; y: number; w: number; h: number; look?: BarrierLook }; circ?: { x: number; y: number; r: number; look?: BarrierLook } };
// every obstacle as a shape, grouped by kind
export function obstacles(m: MapDef, kind: string): Shape[] {
  const out: Shape[] = [];
  for (const r of m.rocks) if ((r.kind || 'rock') === kind) out.push({ rect: r });
  for (const b of m.blobs || []) if ((b.kind || 'rock') === kind) out.push({ circ: b });
  return out;
}
function shapePath(c: CanvasRenderingContext2D, s: Shape, grow = 0, dx = 0, dy = 0, rad = 16) {
  c.beginPath();
  if (s.rect) {
    const w = Math.max(2, s.rect.w + grow * 2), h = Math.max(2, s.rect.h + grow * 2);
    roundRect(c, s.rect.x + (s.rect.w - w) / 2 + dx, s.rect.y + (s.rect.h - h) / 2 + dy, w, h, Math.max(0, Math.min(rad + grow, w / 2, h / 2)));
  } else if (s.circ) c.arc(s.circ.x + dx, s.circ.y + dy, Math.max(1, s.circ.r + grow), 0, Math.PI * 2);
}
// Rock plateaus drawn with a natural, irregular outline instead of a plain box or circle: per-corner rounding,
// a wobbling edge and the odd bulge, all seeded from the shape so every client and every redraw match.
// Stays within about 14 px of the real (blocked) shape, so what you see is still what blocks units.
const outlines = new Map<string, { x: number; y: number }[]>();
export const rockOutline = (s: Shape) => outlineOf(s, '');
// forests use the same kind of outline, seeded differently so a wood and a rock of the same size never match
export const treeOutline = (s: Shape) => outlineOf(s, 't');
function outlineOf(s: Shape, salt: string): { x: number; y: number }[] {
  const key = salt + (s.rect ? `r${s.rect.x},${s.rect.y},${s.rect.w},${s.rect.h}` : `c${s.circ!.x},${s.circ!.y},${s.circ!.r}`);
  const hit = outlines.get(key); if (hit) return hit;
  const R = seeded(key.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7));
  let base: { x: number; y: number }[] = [];
  if (s.rect) {
    const { x, y, w, h } = s.rect, mr = Math.min(w, h) / 2;
    const rad = [0, 1, 2, 3].map(() => mr * (0.25 + R() * 0.6));
    const cs = [[x + w, y, -Math.PI / 2], [x + w, y + h, 0], [x, y + h, Math.PI / 2], [x, y, Math.PI]] as const;
    cs.forEach(([cx, cy, a0], i) => { // corner arcs, clockwise from the top-right
      const r = rad[i], ox = cx + (i === 0 || i === 1 ? -r : r), oy = cy + (i === 0 || i === 3 ? r : -r);
      for (let k = 0; k <= 5; k++) { const a = a0 + (k / 5) * (Math.PI / 2); base.push({ x: ox + Math.cos(a) * r, y: oy + Math.sin(a) * r }); }
    });
  } else {
    const c = s.circ!;
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; base.push({ x: c.x + Math.cos(a) * c.r, y: c.y + Math.sin(a) * c.r }); }
  }
  // resample every ~18 px so the wobble is even along long sides
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < base.length; i++) {
    const a = base[i], b = base[(i + 1) % base.length], d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(d / 18));
    for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  const N = pts.length, ph = [R() * 6.28, R() * 6.28, R() * 6.28], f = [2 + Math.floor(R() * 3), 5 + Math.floor(R() * 4), 11 + Math.floor(R() * 6)];
  const bump = Math.floor(R() * N), bumpW = 3 + R() * 4;
  let cx = 0, cy = 0; for (const p of pts) { cx += p.x; cy += p.y; } cx /= N; cy /= N;
  const out = pts.map((p, i) => {
    const t = (i / N) * Math.PI * 2;
    let off = Math.sin(t * f[0] + ph[0]) * 7 + Math.sin(t * f[1] + ph[1]) * 4 + Math.sin(t * f[2] + ph[2]) * 2 - 3;
    const db = Math.min(Math.abs(i - bump), N - Math.abs(i - bump)); if (db < bumpW) off += Math.cos((db / bumpW) * Math.PI / 2) * 9; // one spur
    off = Math.max(-14, Math.min(10, off));
    const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / d) * off, y: p.y + (dy / d) * off };
  });
  outlines.set(key, out);
  return out;
}
// tree crowns for a wood: a ring of crowns just inside the outline (gives the scalloped edge) and more filling the middle
const crownCache = new Map<string, { x: number; y: number; r: number; l: number }[]>();
export function treeCrowns(s: Shape): { x: number; y: number; r: number; l: number }[] {
  const o = treeOutline(s), key = `${o[0].x},${o[0].y},${o.length}`;
  const hit = crownCache.get(key); if (hit) return hit;
  const R = seeded(Math.round(o[0].x * 13 + o[0].y * 7 + o.length));
  let cx = 0, cy = 0; for (const q of o) { cx += q.x; cy += q.y; } cx /= o.length; cy /= o.length;
  const out: { x: number; y: number; r: number; l: number }[] = [];
  let acc = 0;
  for (let i = 0; i < o.length; i++) { // edge ring, about one crown per 20 px of edge
    const a = o[i], b = o[(i + 1) % o.length]; acc += Math.hypot(b.x - a.x, b.y - a.y);
    if (acc < 16 + R() * 10) continue; acc = 0;
    const r = 11 + R() * 9, dx = cx - a.x, dy = cy - a.y, d = Math.hypot(dx, dy) || 1, k = Math.min(r * 0.75, d * 0.5);
    out.push({ x: a.x + (dx / d) * k, y: a.y + (dy / d) * k, r, l: R() });
  }
  const xs = o.map(q => q.x), ys = o.map(q => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const n = Math.round(((x1 - x0) * (y1 - y0)) / 650);
  for (let k = 0, tries = 0; k < n && tries < n * 4; tries++) {
    const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0);
    if (!inPoly(o, x, y, 10)) continue;
    out.push({ x, y, r: 13 + R() * 12, l: R() }); k++;
  }
  out.sort((a, b) => a.y - b.y); // back to front, so lower crowns overlap the ones behind
  crownCache.set(key, out);
  return out;
}
export function inPoly(p: { x: number; y: number }[], x: number, y: number, margin = 0): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  if (!inside || !margin) return inside;
  for (const q of p) if ((q.x - x) ** 2 + (q.y - y) ** 2 < margin * margin) return false;
  return true;
}
function polyPath(c: CanvasRenderingContext2D, p: { x: number; y: number }[], dx = 0, dy = 0, k = 1) {
  let cx = 0, cy = 0; for (const q of p) { cx += q.x; cy += q.y; } cx /= p.length; cy /= p.length;
  c.beginPath(); p.forEach((q, i) => { const x = cx + (q.x - cx) * k + dx, y = cy + (q.y - cy) * k + dy; i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath();
}
function paintObstacles(c: CanvasRenderingContext2D, m: MapDef, B: BiomePal) {
  const wt = waterOf(m); if (wt) { c.imageSmoothingEnabled = true; c.drawImage(wt.cv, wt.x, wt.y, wt.w, wt.h); } // the moving ripples are drawn live (scenery.ts)
  // rock plateaus: long shadow, cliff face, lit top, on a natural outline, with fallen boulders at the foot
  paintChasmsFlat(c, m);
  for (const s of obstacles(m, 'rock')) {
    const look = barrierLook(m, s); if (look === 'chasm') continue; if (look === 'peak') { paintPeaksFlat(c, s); continue; }
    const o = rockOutline(s);
    const bb = s.rect || { x: s.circ!.x - s.circ!.r, y: s.circ!.y - s.circ!.r, w: s.circ!.r * 2, h: s.circ!.r * 2 };
    const sz = Math.min(bb.w, bb.h), shrink = Math.max(0.7, 1 - 16 / sz);
    c.fillStyle = B.rockShadow; polyPath(c, o, 16, 16); c.fill();
    c.fillStyle = B.rockDark; polyPath(c, o, 0, 6); c.fill();
    c.fillStyle = B.rock; polyPath(c, o, 0, -3); c.fill();
    const g = c.createLinearGradient(bb.x, bb.y, bb.x + bb.w, bb.y + bb.h);
    g.addColorStop(0, B.rockTop); g.addColorStop(1, B.rock);
    const top = terrainPattern(c, m.biome || 'desert', 'rocktop');
    if (top) { // painted rock top, lit a little more toward the sun
      c.fillStyle = top; polyPath(c, o, 0, -4, shrink); c.fill();
      const sh = c.createLinearGradient(bb.x, bb.y, bb.x + bb.w, bb.y + bb.h);
      sh.addColorStop(0, 'rgba(255,240,210,0.12)'); sh.addColorStop(1, 'rgba(60,35,15,0.18)');
      c.fillStyle = sh; polyPath(c, o, 0, -4, shrink); c.fill();
    } else { c.fillStyle = g; polyPath(c, o, 0, -4, shrink); c.fill(); }
    const RR = seeded(bb.x * 31 + bb.y);
    c.strokeStyle = B.crack; c.lineWidth = 2;
    for (let k = 0; !top && k < (bb.w * bb.h) / 2500; k++) { // painted tops have their own cracks
      const x = bb.x + 12 + RR() * (bb.w - 24), y = bb.y + 10 + RR() * (bb.h - 30);
      if (s.circ && (x - s.circ.x) ** 2 + (y - s.circ.y) ** 2 > (s.circ.r - 14) ** 2) continue;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 8 + RR() * 14, y + (RR() - 0.5) * 10); c.stroke();
    }
    c.strokeStyle = B.rockDark; c.lineWidth = 3; polyPath(c, o); c.stroke();
    // a few fallen boulders hugging the foot of the cliff (small, so they never look like a path blocker)
    const nb = 2 + Math.floor(RR() * 4);
    for (let k = 0; k < nb; k++) {
      const p = o[Math.floor(RR() * o.length)], cxm = bb.x + bb.w / 2, cym = bb.y + bb.h / 2, d = Math.hypot(p.x - cxm, p.y - cym) || 1;
      const r = 5 + RR() * 8, x = p.x + ((p.x - cxm) / d) * (r + 2), y = p.y + ((p.y - cym) / d) * (r + 2);
      c.fillStyle = B.rockShadow; c.beginPath(); c.ellipse(x + 4, y + 4, r, r * 0.8, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = B.rock; c.beginPath(); c.ellipse(x, y, r, r * 0.8, RR() * 3, 0, Math.PI * 2); c.fill();
      c.fillStyle = B.rockTop; c.beginPath(); c.ellipse(x - r * 0.25, y - r * 0.25, r * 0.55, r * 0.45, 0, 0, Math.PI * 2); c.fill();
    }
  }
  // woods: a natural outline edged with overlapping tree crowns, each with its own shadow and sunlit side
  const trees = obstacles(m, 'trees');
  for (const s of trees) {
    const o = treeOutline(s);
    c.fillStyle = B.rockShadow; polyPath(c, o, 12, 12, 0.92); c.fill();
    for (const t of treeCrowns(s)) { c.beginPath(); c.arc(t.x + 12, t.y + 12, t.r, 0, Math.PI * 2); c.fill(); }
  }
  for (const s of trees) {
    c.fillStyle = B.canopyDark; polyPath(c, treeOutline(s), 0, 0, 0.94); c.fill();
    for (const t of treeCrowns(s)) {
      c.fillStyle = B.canopyDark; c.beginPath(); c.arc(t.x + 2, t.y + 2, t.r + 1.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = B.canopy; c.beginPath(); c.arc(t.x, t.y, t.r, 0, Math.PI * 2); c.fill();
      c.fillStyle = B.canopyLight; c.globalAlpha = 0.6 + t.l * 0.4;
      c.beginPath(); c.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * (0.42 + t.l * 0.2), 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1;
    }
  }
}
// outside a round arena: dunes, forest or cliffs, with a cliff rim at the edge
function paintArenaEdge(c: CanvasRenderingContext2D, m: MapDef, B: BiomePal) {
  const a = m.arena!, R = seeded(a.r * 13);
  c.save();
  c.beginPath(); c.rect(0, 0, m.w, m.h); c.arc(a.cx, a.cy, a.r, 0, Math.PI * 2, true); c.clip('evenodd');
  c.fillStyle = B.edge; c.fillRect(0, 0, m.w, m.h);
  for (let i = 0; i < 900; i++) {
    const ang = R() * Math.PI * 2, d = a.r + 30 + R() * a.r * 0.6, x = a.cx + Math.cos(ang) * d, y = a.cy + Math.sin(ang) * d;
    if (a.kind === 'forest') { const r = 18 + R() * 16; c.fillStyle = R() < 0.5 ? B.canopyLight : B.canopy; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
    else if (a.kind === 'dunes') { c.strokeStyle = R() < 0.5 ? B.edgeLight : 'rgba(90,60,30,0.4)'; c.lineWidth = 6; c.beginPath(); c.moveTo(x - 30, y); c.quadraticCurveTo(x, y - 14, x + 30, y); c.stroke(); }
    else { c.fillStyle = R() < 0.5 ? B.edgeLight : 'rgba(20,22,24,0.45)'; c.fillRect(x, y, 16 + R() * 30, 10 + R() * 20); }
  }
  c.restore();
  // the rim: shadow inside the lit side, a dark wall line and a light lip
  c.lineWidth = 26; c.strokeStyle = 'rgba(0,0,0,0.28)'; c.beginPath(); c.arc(a.cx + 8, a.cy + 8, a.r + 6, 0, Math.PI * 2); c.stroke();
  c.lineWidth = 10; c.strokeStyle = B.rockDark; c.beginPath(); c.arc(a.cx, a.cy, a.r + 8, 0, Math.PI * 2); c.stroke();
  c.lineWidth = 4; c.strokeStyle = B.edgeLight; c.beginPath(); c.arc(a.cx, a.cy, a.r + 14, 0, Math.PI * 2); c.stroke();
}

// an old shell hole: thrown-up rim, a bowl lit from one side, dark earth in the bottom
function crater(c: CanvasRenderingContext2D, x: number, y: number, r: number, R: () => number = Math.random) {
  const ph = R() * 6, ring = (k: number, dx = 0, dy = 0) => { c.beginPath(); for (let i = 0; i <= 22; i++) { const a = (i / 22) * Math.PI * 2, q = r * k * (1 + 0.07 * Math.sin(a * 3 + ph) + 0.05 * Math.sin(a * 5 + ph * 2)); c.lineTo(x + dx + Math.cos(a) * q, y + dy + Math.sin(a) * q); } c.closePath(); };
  let g = c.createRadialGradient(x, y, r * 0.8, x, y, r * 1.9);
  g.addColorStop(0, 'rgba(60,42,24,0.26)'); g.addColorStop(1, 'rgba(60,42,24,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 1.9, 0, Math.PI * 2); c.fill(); // scattered earth
  for (let i = 0; i < 9; i++) { const a = R() * 6.28, l = r * (1.5 + R() * 0.8); c.strokeStyle = 'rgba(60,42,24,0.16)'; c.lineWidth = 2 + R() * 3; c.beginPath(); c.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
  g = c.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, 'rgba(255,236,200,0.34)'); g.addColorStop(0.5, 'rgba(120,90,58,0.2)'); g.addColorStop(1, 'rgba(38,24,12,0.42)');
  c.fillStyle = g; ring(1.14); c.fill(); // rim: bright toward the sun, dark behind
  g = c.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, 'rgba(28,18,10,0.66)'); g.addColorStop(0.55, 'rgba(48,32,18,0.42)'); g.addColorStop(1, 'rgba(255,230,190,0.16)');
  c.fillStyle = g; ring(0.88); c.fill(); // bowl: the near wall in shade, the far wall lit
  c.fillStyle = 'rgba(26,17,10,0.34)'; ring(0.46, r * 0.04, r * 0.04); c.fill();
}
function scorch(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, 'rgba(25,18,12,0.55)'); g.addColorStop(0.6, 'rgba(40,28,18,0.30)'); g.addColorStop(1, 'rgba(40,28,18,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
}
export function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
let stamps = 0;
/** how many marks the battle has left on the ground so far */
export const groundMarks = () => stamps;
function stamp(fn: (c: CanvasRenderingContext2D) => void) { if (ground && stamps < 4000) { stamps++; fn(ground.ctx); } }

// ---------- sim events -> effects ----------
function shooterAt(w: World, e: SimEvent): Ent | undefined {
  for (const u of w.ents.values()) if (u.owner === e.owner && u.x === e.x && u.y === e.y && (u.type === 'unit' || u.type === 'bld')) return u;
  return undefined;
}

// units killed lately (not those that boarded an APC or were used up): render.ts lets their last soldiers fall
export const killedIds = new Set<number>();
export function onEvents(w: World, evs: SimEvent[], teamCol: (o: number) => string) {
  if (typeof document === 'undefined') return; // headless tests: no screen, no effects
  if (!ground || ground.map !== w.map) groundFor(w.map);
  for (const e of evs) {
    const { rgb: GLOW, hex: TINT } = w.players[e.owner]?.side === 'android' ? { rgb: '255,90,72', hex: ANDROID_RED } : glowOf(e.owner); // the aliens' light in their race's colour, the androids' red
    if (e.t === 'shot') {
      const src = shooterAt(w, e);
      const dx = e.x2! - e.x, dy = e.y2! - e.y, ang = Math.atan2(dy, dx), d = Math.sqrt(dx * dx + dy * dy) || 1;
      let mx = e.x, my = e.y, len = 14;
      if (src) {
        if (src.type === 'bld' || src.kind === e.kind) { const v = visOf(src); v.tur = ang; v.aimT = 2.5; v.recoil = 1; } // not when a passenger shoots out of it
        len = src.radius * 1.25;
      }
      mx += Math.cos(ang) * len; my += Math.sin(ang) * len;
      if (e.kind === 'rattler') continue; // it drives in and blows itself up: the blast says it all
      if (e.kind === 'crow') { // bombs tipped out over the side, one after the other
        for (let i = 0; i < 3; i++) addHigh({ k: 'missile', x: e.x + rnd(-6, 6), y: e.y + rnd(-6, 6), l0: 50, x2: e.x2! + rnd(-16, 16), y2: e.y2! + rnd(-16, 16), l1: 2, life: 0.3, size: 0.6, boom: i ? 12 : 18, t: -i * 0.09 });
        continue;
      }
      if (baseOf(e.kind!) === 'hound') { // a bite: no gun, no muzzle
        for (let i = 0; i < 4; i++) add({ k: 'dust', x: e.x2! + rnd(-5, 5), y: e.y2! + rnd(-5, 5), vx: rnd(-30, 30), vy: rnd(-30, 30), life: 0.4, size: 2, grow: 8, col: '200,168,120' });
        const tgt = nearestEnt(w, e.x2!, e.y2!); if (tgt) visOf(tgt).flash = 1;
        continue;
      }
      if (BOLTS[e.kind!] || BEAMS[e.kind!]) {
        const tgt = nearestEnt(w, e.x2!, e.y2!), l1 = tgt ? liftGuess(tgt) : 6, l0 = src ? liftGuess(src) + (baseOf(e.kind!) === 'strider' || e.kind === 'paragon' ? 26 : 4) : 10, sz = BOLTS[e.kind!] || BEAMS[e.kind!], full = e.cls === 'aimed' ? 1.6 : 1;
        if (BEAMS[e.kind!]) addHigh({ k: 'beam', x: mx, y: my, l0, x2: e.x2!, y2: e.y2!, l1, life: 0.35 * full, size: sz * full, col: TINT });
        else for (let i = 0; i < (UNITS[e.kind!].men || (sz > 2 ? 1 : 2)); i++) addHigh({ k: 'bolt', x: mx + rnd(-5, 5), y: my + rnd(-5, 5), l0, x2: e.x2! + rnd(-5, 5), y2: e.y2! + rnd(-5, 5), l1, life: Math.min(0.2, 0.08 + d / 2600), size: sz, t: -i * 0.07, col: TINT });
        for (let i = 0; i < 3 + sz * 3; i++) add({ k: 'spark', x: e.x2!, y: e.y2!, vx: rnd(-120, 120), vy: rnd(-120, 120), life: rnd(0.12, 0.3), size: 1.5, col: i % 2 ? '#f2fcff' : TINT, t: -0.08 });
        if (sz >= 1.6) { add({ k: 'ring', x: e.x2!, y: e.y2!, life: 0.35, size: 4, grow: 14 + sz * 10, col: `rgba(${GLOW},0.8)`, t: -0.08 }); if (BEAMS[e.kind!]) { hit(e.x2!, e.y2!, 14, 0.08, l1 * 0.6); stamp(c => scorch(c, e.x2!, e.y2!, 10)); } }
        add({ k: 'flash', x: mx, y: my, life: 0.07, size: 7 + sz * 4, rot: ang });
        if (tgt) visOf(tgt).flash = 1;
        continue;
      }
      const heavy = HEAVY.has(e.kind!) || e.cls === 'bld', rk = ROCKETS.has(e.kind!), lob = LOBBED[e.kind!];
      if (e.cls === 'laser') { // mast laser: a thick pulsing beam from the mast head, a burning spot where it lands
        const lv = e.prev || 1, tw = towerAt(w, e.x, e.y), tgt = nearestEnt(w, e.x2!, e.y2!);
        addHigh({ k: 'beam', x: e.x, y: e.y, l0: (tw && tw.value > 1 ? 1.3 : 1) * 52 + 4, x2: e.x2!, y2: e.y2!, l1: tgt ? liftGuess(tgt) : 6, life: 0.3 + lv * 0.05, size: lv });
        for (let i = 0; i < 3 + lv * 3; i++) add({ k: 'spark', x: e.x2!, y: e.y2!, vx: rnd(-130, 130), vy: rnd(-130, 130), life: rnd(0.15, 0.35), size: 1.5 + lv * 0.3, col: i % 2 ? '#ffd0a0' : '#ff6a4a' });
        add({ k: 'smoke', x: e.x2!, y: e.y2!, vy: -12, life: 0.9, size: 3, grow: 8 + lv * 3, col: '70,60,55', t: -0.1 });
        if (lv >= 2) stamp(c => scorch(c, e.x2! + rnd(-4, 4), e.y2! + rnd(-4, 4), 6 + lv * 2));
        if (tgt) visOf(tgt).flash = 1;
        continue;
      }
      if (e.kind === 'carrier' && src) { // two heavy missiles from the cells along the leading edges, up and over onto the target
        const tgt = nearestEnt(w, e.x2!, e.y2!), l1 = tgt ? liftGuess(tgt) : 6, fx = Math.cos(ang), fy = Math.sin(ang);
        for (const sd of [-1, 1]) {
          const ox = e.x + fx * src.radius * 0.4 - fy * src.radius * 0.6 * sd, oy = e.y + fy * src.radius * 0.4 + fx * src.radius * 0.6 * sd;
          addHigh({ k: 'missile', x: ox, y: oy, l0: 70, x2: e.x2! + rnd(-10, 10), y2: e.y2! + rnd(-10, 10), l1, life: 0.75 + d / 1400 + (sd > 0 ? 0.12 : 0), arc: 70 + d * 0.18, side: sd * (25 + rnd(0, 20)), size: 1.4, boom: 34, t: sd > 0 ? -0.12 : 0 });
          add({ k: 'smoke', x: ox, y: oy, vx: rnd(-20, 20), vy: rnd(-20, 20), life: 1.4, size: 8, grow: 26, col: '215,210,200' });
        }
        v0(src).recoil = 1;
        continue;
      }
      if (e.kind === 'quiver') { // four missiles, up and over, each to a target of its own
        const tgt = nearestEnt(w, e.x2!, e.y2!), i = e.prev || 0, sd = i % 2 ? 1 : -1;
        addHigh({ k: 'missile', x: e.x + rnd(-6, 6), y: e.y + rnd(-6, 6), l0: 22, x2: e.x2! + rnd(-5, 5), y2: e.y2! + rnd(-5, 5), l1: tgt ? liftGuess(tgt) : 4, life: 0.55 + d / 1500, arc: 60 + d * 0.2, side: sd * (10 + i * 9), size: 0.9, boom: 20, t: -i * 0.08 });
        add({ k: 'smoke', x: e.x, y: e.y, vx: rnd(-20, 20), vy: rnd(-20, 20), life: 1.1, size: 6, grow: 20, col: '215,210,200', t: -i * 0.08 });
        continue;
      }
      if (e.kind === 'warden' && src) { // the main gun, plus a pair of rockets from the side pods
        const tgt = nearestEnt(w, e.x2!, e.y2!), l1 = tgt ? liftGuess(tgt) : 6, fx = Math.cos(ang), fy = Math.sin(ang);
        add({ k: 'tracer', x: mx, y: my, x2: e.x2!, y2: e.y2!, life: Math.min(0.14, d / 2600), size: 4.5, col: '#fff0c0', t: 0 });
        add({ k: 'flash', x: mx, y: my, life: 0.14, size: 30, rot: ang });
        for (let i = 0; i < 4; i++) add({ k: 'smoke', x: mx, y: my, vx: fx * rnd(20, 60) + rnd(-15, 15), vy: fy * rnd(20, 60) + rnd(-15, 15), life: 1.2, size: 6, grow: 22, col: '215,205,185' });
        addHigh({ k: 'shock', x: e.x2!, y: e.y2!, l0: 0, x2: e.x2!, y2: e.y2!, l1: 0, life: 0.3, size: 70, t: -Math.min(0.14, d / 2600) });
        explodeAt(e.x2!, e.y2!, 17, -Math.min(0.14, d / 2600));
        for (const sd of [-1, 1]) {
          const ox = e.x - fy * src.radius * 0.7 * sd, oy = e.y + fx * src.radius * 0.7 * sd;
          addHigh({ k: 'missile', x: ox, y: oy, l0: 16, x2: e.x2! + rnd(-14, 14), y2: e.y2! + rnd(-14, 14), l1, life: 0.4 + d / 1800 + (sd > 0 ? 0.08 : 0), arc: 22 + d * 0.08, side: sd * 14, size: 0.9, boom: 14, t: sd > 0 ? -0.08 : 0 });
        }
        if (tgt) visOf(tgt).flash = 1;
        continue;
      }
      if (e.kind === 'sniper') { // a long thin tracer; Aimed shot: a glint at the muzzle and a bright heavy round
        const big = e.cls === 'aimed';
        add({ k: 'tracer', x: mx, y: my, x2: e.x2!, y2: e.y2!, life: big ? 0.3 : 0.18, size: big ? 3.2 : 1.4, col: big ? '#ffffff' : '#fff6d8', t: 0 });
        if (big) add({ k: 'flash', x: mx, y: my, life: 0.18, size: 26, rot: ang });
        for (let i = 0; i < (big ? 6 : 2); i++) add({ k: 'spark', x: e.x2!, y: e.y2!, vx: rnd(-110, 110), vy: rnd(-110, 110), life: rnd(0.1, 0.25), size: 1.4, col: '#ffe9b0' });
        add({ k: 'flash', x: mx, y: my, life: 0.06, size: 9, rot: ang });
        continue;
      }
      if (e.cls === 'drone') { // the hive: drones leave the deck for the target and shoot from where they are
        const car = src || carrierAt(w, e.owner, e.x, e.y), tgt = nearestEnt(w, e.x2!, e.y2!), l1 = tgt ? liftGuess(tgt) : 6;
        if (car) {
          const h = hiveOf(visOf(car)); h.since = 0; h.tx = e.x2!; h.ty = e.y2!; h.tl = l1; h.shots++;
          for (let k = 0; k < h.d.length; k++) {
            const q = h.d[k]; if (h.mix < 0.35) { if (k > 1) continue; } // still launching: the first two shoot from the deck
            addHigh({ k: 'bolt', x: q.x, y: q.y, l0: q.l, x2: e.x2! + rnd(-6, 6), y2: e.y2! + rnd(-6, 6), l1, life: 0.12, size: 1, t: -k * 0.06 });
          }
        }
        for (let i = 0; i < 3; i++) add({ k: 'spark', x: e.x2!, y: e.y2!, vx: rnd(-100, 100), vy: rnd(-100, 100), life: rnd(0.1, 0.25), size: 1.4, col: '#bfe8ff' });
        if (tgt) visOf(tgt).flash = 1;
        continue;
      }
      if (e.cls === 'grenade' || lob) {
        const L = lob || { life: 0.4, size: 3 }, n = L.n || 1; // a rocket truck sends a ripple of them, spread round the target
        for (let i = 0; i < n; i++) {
          add({ k: 'shell', x: mx, y: my, x2: e.x2! + (i ? rnd(-45, 45) : 0), y2: e.y2! + (i ? rnd(-45, 45) : 0), life: L.life, size: L.size, h: Math.min(140, d * 0.35), t: -i * 0.07 });
          if (n > 1) add({ k: 'smoke', x: mx + rnd(-6, 6), y: my + rnd(-6, 6), life: 1, size: 5, grow: 16, col: '210,205,190', t: -i * 0.07 });
        }
      } else {
        add({ k: 'tracer', x: mx, y: my, x2: e.x2!, y2: e.y2!, life: Math.min(0.16, d / 2200), size: heavy ? 3 : rk ? 2.5 : 1.6, col: rk || e.kind === 'carrier' ? '#ffd9a0' : '#fff2c0', t: 0 });
        if (rk || e.kind === 'carrier') for (let i = 0; i < 5; i++) { const k = i / 5; add({ k: 'smoke', x: mx + dx * k * 0.6, y: my + dy * k * 0.6, life: 0.6 + k * 0.3, size: 3, grow: 10, col: '200,190,170' }); }
        // impact: heavy rounds burst in a small fireball with a dirt spray; small arms kick up sparks and dust
        const ix = e.x2! + rnd(-6, 6), iy = e.y2! + rnd(-6, 6), fly = Math.min(0.16, d / 2200), tg = nearestEnt(w, e.x2!, e.y2!), tl = tg ? liftGuess(tg) * 0.6 : 0;
        if (heavy || rk) { hit(ix, iy, heavy ? 12 : 8, fly, tl); add({ k: 'ring', x: ix, y: iy, life: 0.35, size: 4, grow: heavy ? 34 : 22, col: 'rgba(215,190,150,0.8)', t: -fly }); }
        else {
          for (let i = 0; i < 3; i++) add({ k: 'spark', x: ix, y: iy, vx: rnd(-120, 120), vy: rnd(-120, 120), life: rnd(0.12, 0.3), size: 1.5, col: '#ffd27a', t: -fly });
          if (!tg || tg.type !== 'unit' || UNITS[tg.kind].cls === 'inf') add({ k: 'dust', x: ix, y: iy, life: 0.6, size: 2, grow: 9, col: '200,168,120', t: -fly });
        }
      }
      if (src) muzzle(mx, my, liftGuess(src) * 0.75, ang, heavy ? (e.kind === 'artillery' || e.kind === 'tortoise' || e.kind === 'hauler' ? 30 : 24) : rk || lob ? 15 : 9, heavy);
      add({ k: 'flash', x: mx, y: my, life: heavy ? 0.09 : 0.06, size: heavy ? 16 : 9, rot: ang }); // still drives the night light
      const target = nearestEnt(w, e.x2!, e.y2!);
      if (target) visOf(target).flash = 1;
    } else if (e.t === 'boom') {
      explode(e.x, e.y, (e.x2 || 40) * 0.6, true);
    } else if (e.t === 'super') { // the landing of a superweapon (render.ts drawShot draws the warning and what lasts)
      const r = e.x2 || 40;
      if (e.cls === 'rod' && e.kind === 'china') explode(e.x, e.y, 34, true);
      else if (e.cls === 'rod') { // a metal rod from orbit: a white flash, a tall column, a wide ring of dust
        blast(e.x, e.y, 62, { column: true, shake: 0.9 }); groundBlast(e.x, e.y, 62, 0); add({ k: 'ring', x: e.x, y: e.y, life: 0.6, size: 20, grow: r * 2, col: 'rgba(255,255,255,0.9)' });
        stamp(c => { crater(c, e.x, e.y, 46); scorch(c, e.x, e.y, 80); });
      } else if (e.cls === 'hit' && e.kind === 'ashen') {
        for (let i = 0; i < 9; i++) { const a = i * 2.4, d = Math.sqrt(i / 9) * r * 0.8; blast(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, rnd(26, 40), { delay: i * 0.05, column: i % 3 === 0, shake: i ? 0.1 : 0.9 }); }
        for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; add({ k: 'dust', x: e.x + Math.cos(a) * r * 0.7, y: e.y + Math.sin(a) * r * 0.7, vx: Math.cos(a) * 130, vy: Math.sin(a) * 130, life: 1.8, size: 26, grow: 60, col: '170,140,95' }); }
        stamp(c => { scorch(c, e.x, e.y, r); crater(c, e.x, e.y, r * 0.5); });
      } else if (e.cls === 'hit' && e.kind === 'shards') {
        // the note rings on for a second and a half: wave after wave, each with its burst of splinters
        for (let i = 0; i < 7; i++) add({ k: 'ring', x: e.x, y: e.y, life: 1, size: 10, grow: r * 1.1, col: i % 2 ? 'rgba(255,255,255,0.95)' : 'rgba(190,225,255,0.95)', t: -i * 0.14 });
        for (let i = 0; i < 260; i++) { const a = rnd(0, Math.PI * 2), d = Math.sqrt(Math.random()) * r, v = i % 2 ? rnd(8, 40) : rnd(80, 260); add({ k: 'spark', x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: i % 2 ? rnd(0.8, 2.2) : rnd(0.3, 0.9), size: rnd(2, 4.5), col: i % 3 ? '#ffffff' : '#a9d4ff', t: -(i % 5) * 0.24 }); }
        blast(e.x, e.y, 16, { shake: 0.8, chunks: false });
      } else if (e.cls === 'hit') blast(e.x, e.y, 18, { shake: 0.6, chunks: false });
      else if (e.cls === 'built') for (let i = 0; i < 14; i++) add({ k: 'spark', x: e.x, y: e.y, vx: rnd(-90, 90), vy: rnd(-90, 90), life: rnd(0.3, 0.6), size: 2, col: i % 2 ? '#ffffff' : ANDROID_RED });
    } else if (e.t === 'death') {
      if (e.id !== undefined && e.cls === 'inf') { killedIds.add(e.id); if (killedIds.size > 200) killedIds.clear(); }
      if (e.cls === 'inf') { // a soldier: a puff of dust, no fireball
        for (let i = 0; i < 3; i++) add({ k: 'dust', x: e.x + rnd(-5, 5), y: e.y + rnd(-5, 5), vx: rnd(-20, 20), vy: rnd(-20, 20), life: rnd(0.6, 1), size: 3, grow: 12, col: '200,168,120' });
      } else if (e.cls === 'bld') { // a building goes up in a chain: three or four blasts across it, then the big one and a dust wave
        for (let i = 0; i < 4; i++) { const a = rnd(0, Math.PI * 2), dd = rnd(10, 36); blast(e.x + Math.cos(a) * dd, e.y + Math.sin(a) * dd, rnd(18, 26), { l: rnd(8, 20), delay: i * 0.22, chunks: i % 2 === 0, shake: 0.2 }); }
        explodeAt(e.x, e.y, 60, -0.85);
        for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; add({ k: 'dust', x: e.x + Math.cos(a) * 40, y: e.y + Math.sin(a) * 40, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, life: 1.6, size: 16, grow: 40, col: '196,165,118', t: -0.9 }); }
        for (let i = 0; i < 8; i++) puff(e.x + rnd(-30, 30), e.y + rnd(-30, 30), rnd(14, 22), 'dark', rnd(20, 36), rnd(3.5, 5));
      } else if (e.cls === 'air') blast(e.x, e.y, 24, { l: e.kind === 'carrier' ? 80 : 56, chunks: true }); // blown up in the air; the wreck crashes below
      else explode(e.x, e.y, UNITS[e.kind!]?.unique ? 44 : 28, true);
      if (e.cls === 'air') stamp(c => scorch(c, e.x + 10, e.y + 22, 30));
      if ((e.cls === 'veh' || e.cls === 'air') && e.kind) addWreck(skinOf(e.kind), e.x, e.y + (e.cls === 'air' ? 22 : 0), e.cls === 'air', e.id !== undefined ? vis.get(e.id)?.face : undefined);
      if (UNITS[e.kind!]?.android) { for (let i = 0; i < 8; i++) add({ k: 'spark', x: e.x, y: e.y, vx: rnd(-90, 90), vy: rnd(-90, 40), life: rnd(0.2, 0.5), size: 2, col: i % 2 ? '#ffffff' : ANDROID_RED }); } // nothing in there bleeds
      else if (e.cls === 'inf') addBlood(e.x, e.y);
    } else if (e.t === 'broken') { // an android falls to pieces
      const u = e.id !== undefined ? w.get(e.id) : undefined, big = UNITS[e.kind!].cls !== 'inf'; if (u) visOf(u).fell = 0;
      if (big) blast(e.x, e.y, 12, {});
      for (let i = 0; i < (big ? 14 : 8); i++) add({ k: 'spark', x: e.x, y: e.y, vx: rnd(-110, 110), vy: rnd(-110, 60), life: rnd(0.2, 0.5), size: 2, col: i % 2 ? '#ffffff' : ANDROID_RED });
      for (let i = 0; i < 4; i++) add({ k: 'dust', x: e.x + rnd(-8, 8), y: e.y + rnd(-8, 8), vx: rnd(-30, 30), vy: rnd(-30, 30), life: rnd(0.6, 1), size: 4, grow: 14, col: '200,168,120', t: -0.2 });
    } else if (e.t === 'rebuilt') { // on its feet again
      const u = e.id !== undefined ? w.get(e.id) : undefined; if (u) { const v = visOf(u); if ((v.step ?? 0) < 5) v.rise = 0; v.flash = 1; }
      add({ k: 'ring', x: e.x, y: e.y, life: 0.45, size: 10, grow: 44, col: ANDROID_RED });
    } else if (e.t === 'override') {
      if (e.kind !== 'back') addHigh({ k: 'beam', x: e.x2!, y: e.y2!, l0: 10, x2: e.x, y2: e.y, l1: 12, life: 0.7, size: 0.8, col: ANDROID_RED });
      add({ k: 'ring', x: e.x, y: e.y, life: 0.6, size: 12, grow: 56, col: e.kind === 'back' ? '#ffffff' : ANDROID_RED });
      for (let i = 0; i < 12; i++) add({ k: 'spark', x: e.x + rnd(-14, 14), y: e.y + rnd(-14, 14), vx: rnd(-50, 50), vy: rnd(-70, 20), life: rnd(0.3, 0.7), size: 2, col: i % 2 ? '#ffffff' : ANDROID_RED, t: -rnd(0, 0.4) });
    } else if (e.t === 'heal') {
      add({ k: 'ring', x: e.x, y: e.y, life: 0.5, size: 10, grow: 60, col: '#7dffb0' });
      for (let i = 0; i < 6; i++) add({ k: 'spark', x: e.x + rnd(-12, 12), y: e.y + rnd(-12, 12), vy: -40, life: 0.6, size: 2, col: '#9dffc0' });
    } else if (e.t === 'ability') {
      add({ k: 'ring', x: e.x, y: e.y, life: 0.45, size: 14, grow: 70, col: '#ffffff' });
    } else if (e.t === 'dome') { // a shot soaked up by an Aegis: a ripple where it would have hit, and the dome flares
      add({ k: 'ring', x: e.x, y: e.y, life: 0.3, size: 6, grow: 26, col: `rgba(${GLOW},0.8)` });
      const g = e.id !== undefined ? w.get(e.id) : undefined; if (g) visOf(g).flash = 1;
    } else if (e.t === 'shieldDown') { // the shield is gone: it breaks up in splinters
      const big = !!UNITS[e.kind!]?.dome, cx = big ? e.x2 ?? e.x : e.x, cy = big ? e.y2 ?? e.y : e.y, home = BLDS[e.kind!], R = big ? DOME_R : home ? home.radius * 1.2 : 16;
      add({ k: 'ring', x: cx, y: cy, life: 0.4, size: R * 0.8, grow: R * 0.6, col: TINT });
      for (let i = 0; i < (big ? 36 : home ? 22 : 9); i++) { const a = rnd(0, Math.PI * 2), sp = rnd(30, 110); add({ k: 'spark', x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(0.3, 0.6), size: 2.2, col: i % 2 ? '#f2fcff' : TINT }); }
    } else if (e.t === 'ready') { // the aliens' new troops come in on a column of light (render.ts warpLight)
      if (isAlien(w.players[e.owner]?.side) && e.id !== undefined) { const u = w.get(e.id); if (u) visOf(u).warp = 1; }
    } else if (e.t === 'blink') { // gone here, there a moment later, with a streak between
      for (const [bx, by, t] of [[e.x, e.y, 0], [e.x2!, e.y2!, -0.08]]) { add({ k: 'ring', x: bx, y: by, life: 0.45, size: 8, grow: 44, col: TINT, t }); for (let i = 0; i < 10; i++) add({ k: 'spark', x: bx, y: by, vx: rnd(-90, 90), vy: rnd(-90, 90), life: rnd(0.25, 0.5), size: 2, col: '#f2fcff', t }); }
      addHigh({ k: 'bolt', x: e.x, y: e.y, l0: 10, x2: e.x2!, y2: e.y2!, l1: 10, life: 0.25, size: 5, col: TINT });
    } else if (e.t === 'sweep') { // the Strider's beam walks out along the ground
      for (let i = 0; i < 9; i++) {
        const k = (i + 1) / 9, x = e.x + (e.x2! - e.x) * k, y = e.y + (e.y2! - e.y) * k;
        addHigh({ k: 'beam', x: e.x, y: e.y, l0: 44, x2: x, y2: y, l1: 2, life: 0.16, size: 2.4, col: TINT, t: -i * 0.06 });
        hit(x + rnd(-10, 10), y + rnd(-10, 10), 16, i * 0.06, 0); add({ k: 'smoke', x, y, vy: -12, life: 1.2, size: 5, grow: 18, col: '70,65,60', t: -i * 0.06 });
        stamp(c => scorch(c, x + rnd(-8, 8), y + rnd(-8, 8), 18));
      }
    } else if (e.t === 'drain') { // pinker than their own shots: life runs in threads from the victim to the Elder that hurt it
      const by = w.get(e.id!), l1 = by ? liftGuess(by) : 8;
      for (let i = 0; i < 3; i++) addHigh({ k: 'bolt', x: e.x + rnd(-7, 7), y: e.y + rnd(-7, 7), l0: 8, x2: e.x2! + rnd(-4, 4), y2: e.y2! + rnd(-4, 4), l1, life: 0.4, size: 1.1, col: '#ff7ad9', t: -0.1 - i * 0.09 });
      for (let i = 0; i < 4; i++) add({ k: 'spark', x: e.x2! + rnd(-8, 8), y: e.y2! + rnd(-8, 8), vy: -30, life: 0.5, size: 2, col: '#ff7ad9', t: -0.45 });
    } else if (e.t === 'jam') { // an Overload hit: the vehicle's electrics are out
      add({ k: 'ring', x: e.x, y: e.y, life: 0.5, size: 10, grow: 40, col: TINT });
      for (let i = 0; i < 14; i++) add({ k: 'spark', x: e.x + rnd(-14, 14), y: e.y + rnd(-14, 14), vx: rnd(-50, 50), vy: rnd(-70, 20), life: rnd(0.3, 0.9), size: 2, col: i % 2 ? '#ffffff' : TINT, t: -rnd(0, 0.5) });
    } else if (e.t === 'trap') {
      if (e.kind === 'defused') { add({ k: 'ring', x: e.x, y: e.y, life: 0.6, size: 8, grow: 46, col: '#9dffc0' }); for (let i = 0; i < 6; i++) add({ k: 'spark', x: e.x, y: e.y, vx: rnd(-70, 70), vy: rnd(-70, 70), life: 0.4, size: 2, col: '#ffe066' }); }
      else if (e.kind === 'sprung') for (let i = 0; i < 14; i++) add({ k: 'dust', x: e.x, y: e.y, vx: rnd(-120, 120), vy: rnd(-120, 120), life: rnd(0.8, 1.4), size: 6, grow: 26, col: '180,150,108' });
    } else if (e.t === 'tower' && e.prev !== -2) {
      add({ k: 'ring', x: e.x, y: e.y, life: 0.9, size: 20, grow: 140, col: e.owner >= 0 ? teamCol(e.owner) : '#dddddd' });
    } else if (e.t === 'crate') {
      add({ k: 'ring', x: e.x, y: e.y, life: 0.5, size: 8, grow: 50, col: '#ffe066' });
      for (let i = 0; i < 8; i++) add({ k: 'spark', x: e.x, y: e.y, vx: rnd(-90, 90), vy: rnd(-90, 90), life: 0.4, size: 2, col: '#ffe066' });
    } else if (e.t === 'built') {
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; add({ k: 'dust', x: e.x + Math.cos(a) * 30, y: e.y + Math.sin(a) * 30, vx: Math.cos(a) * 30, vy: Math.sin(a) * 30, life: 1, size: 10, grow: 20, col: '200,170,120' }); }
    }
  }
}

const v0 = (e: Ent) => visOf(e);
function towerAt(w: World, x: number, y: number) { for (const t of w.ents.values()) if (t.type === 'tower' && t.x === x && t.y === y) return t; return undefined; }
function carrierAt(w: World, owner: number, x: number, y: number) {
  let best: Ent | undefined, bd = 1e12;
  for (const u of w.ents.values()) if (u.type === 'unit' && u.kind === 'carrier' && u.owner === owner) { const d = (u.x - x) ** 2 + (u.y - y) ** 2; if (d < bd) { bd = d; best = u; } }
  return best;
}
// rough height of a thing above the ground in the 3D view (same numbers as liftOf in game.ts)
function liftGuess(e: Ent) {
  if (e.type === 'unit') { const c = UNITS[e.kind].cls; return e.kind === 'carrier' ? 80 : c === 'air' ? 56 : c === 'inf' ? 6 : 13; }
  if (e.type === 'bld') return 20;
  return 6;
}
// an explosion that starts after a delay (dt < 0), e.g. when a shell lands
function explodeAt(x: number, y: number, r: number, t: number) {
  blast(x, y, r, { delay: -t, column: r >= 30 });
  groundBlast(x, y, r, t);
  stamp(c => { crater(c, x, y, Math.min(30, r * 0.7)); scorch(c, x, y, r); });
}

function nearestEnt(w: World, x: number, y: number): Ent | undefined {
  let best: Ent | undefined, bd = 30 * 30;
  for (const e of w.ents.values()) {
    if (e.type !== 'unit' && e.type !== 'bld') continue;
    const dx = e.x - x, dy = e.y - y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

export function explode(x: number, y: number, r: number, crate: boolean) {
  blast(x, y, r, { column: r >= 30 });
  groundBlast(x, y, r, 0);
  if (crate) stamp(c => { crater(c, x, y, Math.min(46, r * 0.6)); scorch(c, x, y, r * 1.1); });
}
// on the ground under a blast: a fast pale shock ring and a skirt of dust rolling outwards
function groundBlast(x: number, y: number, r: number, t: number) {
  add({ k: 'ring', x, y, life: 0.32, size: r * 0.4, grow: r * 3.6, col: 'rgba(255,236,200,0.95)', t });
  const m = Math.min(12, 5 + r / 5);
  for (let i = 0; i < m; i++) { const a = (i / m) * Math.PI * 2 + rnd(-0.2, 0.2), sp = rnd(1.6, 2.6) * r; add({ k: 'dust', x: x + Math.cos(a) * r * 0.3, y: y + Math.sin(a) * r * 0.3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(0.9, 1.4), size: r * 0.25, grow: r * 0.7, col: '196,165,118', t }); }
}

// a soldier hitting the sand: a small puff of dust
export function fallDust(x: number, y: number) {
  for (let i = 0; i < 4; i++) add({ k: 'dust', x: x + rnd(-5, 5), y: y + rnd(-5, 5), vx: rnd(-10, 10), vy: rnd(-10, 10), life: rnd(0.6, 1), size: 3, grow: 10, col: '205,170,118' });
}

// ---------- per-frame: movement dust, tread marks, damaged-building smoke ----------
export function tickUnits(w: World, dt: number, frame: number, hidden?: (e: Ent) => boolean) {
  frameNo = frame;
  for (const e of w.ents.values()) {
    if (e.type !== 'unit' && e.type !== 'bld') continue;
    const v = visOf(e);
    v.recoil = Math.max(0, v.recoil - dt * 5); v.flash = Math.max(0, v.flash - dt * 8); v.warp = Math.max(0, v.warp - dt); // about a second of light
    if (e.hp < v.lastHp) v.flash = 1;
    v.lastHp = e.hp;
    v.hpShown += (e.hp - v.hpShown) * Math.min(1, dt * 3);
    if (e.hp > v.hpShown) v.hpShown = e.hp;
    if (v.aimT > 0) v.aimT -= dt;
    if (e.type === 'unit') {
      const d = UNITS[e.kind];
      const dx = e.x - v.lx, dy = e.y - v.ly, moved = Math.sqrt(dx * dx + dy * dy);
      v.lx = e.x; v.ly = e.y; v.face = Math.atan2(e.fy, e.fx);
      v.still = moved > 0.05 ? 0 : v.still + dt; // infantry walk frames
      if (moved > 0 && moved < 60 && !(hidden && hidden(e))) { // no dust or tracks from units in the fog
        v.track += moved;
        if (w.players[e.owner]?.side === 'veil' && Math.floor(v.track / 16) !== Math.floor((v.track - moved) / 16)) // the Veil are quick: a thread of light hangs behind them
{
          const r = e.radius, o = rnd(-0.7, 0.7) * r, x = e.x - e.fy * o, y = e.y + e.fx * o, l = d.cls === 'air' ? liftGuess(e) : rnd(3, 12);
          addHigh({ k: 'bolt', x: x - e.fx * (r + 34), y: y - e.fy * (r + 34), l0: l, x2: x - e.fx * r * 0.6, y2: y - e.fy * r * 0.6, l1: l, life: 0.45, size: 0.9, col: RACES.veil.hex });
        }
        if (d.cls === 'veh') {
          v.dustT -= moved;
          if (v.dustT <= 0) {
            v.dustT = 14;
            const a = Math.atan2(e.fy, e.fx);
            add({ k: 'dust', x: e.x - Math.cos(a) * e.radius + rnd(-4, 4), y: e.y - Math.sin(a) * e.radius + rnd(-4, 4), vx: rnd(-6, 6), vy: rnd(-6, 6), life: rnd(0.8, 1.4), size: e.radius * 0.4, grow: e.radius * 1.3, col: '205,170,118' });
            // tread or tyre marks pressed into the sand
            const px = -Math.sin(a), py = Math.cos(a), off = e.radius * 0.62;
            stamp(c => { c.fillStyle = 'rgba(95,68,38,0.10)'; for (const s of [-1, 1]) { c.save(); c.translate(e.x + px * off * s, e.y + py * off * s); c.rotate(a); c.fillRect(-7, -3, 14, 6); c.restore(); } });
          }
        }
      }
      if (v.aimT <= 0) { // turret drifts back to the direction of travel
        const want = Math.atan2(e.fy, e.fx); let da = want - v.tur;
        while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        v.tur += da * Math.min(1, dt * 4);
      }
    } else if (e.built && e.hp < e.maxHp * 0.5 && Math.random() < dt * (e.hp < e.maxHp * 0.25 ? 9 : 4)) {
      if (!(hidden && hidden(e))) {
        puff(e.x + rnd(-e.radius, e.radius) * 0.5, e.y + rnd(-e.radius, e.radius) * 0.5, 9, 'dark', 30, 2.6, 18);
        if (e.hp < e.maxHp * 0.25) flame(e.x + rnd(-e.radius, e.radius) * 0.45, e.y + rnd(-e.radius, e.radius) * 0.45, 9);
      }
    }
  }
  if (frame % 120 === 0) for (const [id, v] of vis) if (frame - v.seen > 120 && !w.ents.has(id)) vis.delete(id);
}

// ---------- particles: update + draw ----------
let glowSprite: HTMLCanvasElement | null = null;
function glow() {
  if (glowSprite) return glowSprite;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.25, 'rgba(255,190,90,0.8)'); g.addColorStop(0.6, 'rgba(255,110,30,0.25)'); g.addColorStop(1, 'rgba(255,80,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); glowSprite = c; return c;
}
export function glowImg() { return glow(); }

// place: on Elevated maps, sets the drawing up for the ground height under each particle
export function drawParticles(c: CanvasRenderingContext2D, dt: number, layer: 'ground' | 'air', place?: (x: number, y: number) => void) {
  if (layer === 'ground') {
    for (const p of parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - dt * 2.5; p.vy *= 1 - dt * 2.5; }
    parts = parts.filter(p => p.t < p.life);
  }
  for (const p of parts) {
    if (p.t < 0) continue;
    const k = p.t / p.life; // 0..1
    const isAir = p.k !== 'dust' && p.k !== 'ring';
    if ((layer === 'air') !== isAir) continue;
    if (place) place(p.x, p.y);
    switch (p.k) {
      case 'dust': {
        const s = p.size + p.grow * k; c.globalAlpha = 0.35 * (1 - k);
        c.fillStyle = `rgb(${p.col})`; c.beginPath(); c.arc(p.x, p.y, s, 0, Math.PI * 2); c.fill(); break;
      }
      case 'smoke': {
        const s = p.size + p.grow * Math.sqrt(k); c.globalAlpha = 0.55 * (1 - k) * Math.min(1, k * 6 + 0.3);
        c.fillStyle = `rgb(${p.col})`; c.beginPath(); c.arc(p.x, p.y, s, 0, Math.PI * 2); c.fill(); break;
      }
      case 'ring': {
        c.globalAlpha = 1 - k; c.strokeStyle = p.col; c.lineWidth = 3 * (1 - k) + 1;
        c.beginPath(); c.arc(p.x, p.y, p.size + p.grow * k, 0, Math.PI * 2); c.stroke(); break;
      }
      case 'tracer': {
        const kk = Math.min(1, k * 1.15), hx = p.x + (p.x2 - p.x) * kk, hy = p.y + (p.y2 - p.y) * kk;
        const tl = 0.35, tx = p.x + (p.x2 - p.x) * Math.max(0, kk - tl), ty = p.y + (p.y2 - p.y) * Math.max(0, kk - tl);
        c.lineCap = 'round'; c.globalCompositeOperation = 'lighter'; // soft hot glow around a bright core
        c.globalAlpha = 0.28; c.strokeStyle = '#ffb050'; c.lineWidth = p.size * 3.2; c.beginPath(); c.moveTo(tx, ty); c.lineTo(hx, hy); c.stroke();
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 0.95; c.strokeStyle = p.col; c.lineWidth = p.size;
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(hx, hy); c.stroke(); c.lineCap = 'butt'; break;
      }
      case 'shell': {
        const x = p.x + (p.x2 - p.x) * k, y = p.y + (p.y2 - p.y) * k - Math.sin(k * Math.PI) * p.h;
        const sy = p.y + (p.y2 - p.y) * k;
        c.globalAlpha = 0.3; c.fillStyle = '#000'; c.beginPath(); c.arc(x + Math.sin(k * Math.PI) * p.h * 0.3, sy, p.size, 0, Math.PI * 2); c.fill();
        c.globalAlpha = 1; c.fillStyle = '#2b2b2b'; c.beginPath(); c.arc(x, y, p.size, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#ffcc66'; c.beginPath(); c.arc(x, y, p.size * 0.5, 0, Math.PI * 2); c.fill();
        break;
      }
      case 'flash': {
        c.globalAlpha = 1 - k; c.globalCompositeOperation = 'lighter';
        const s = p.size * (1 - k * 0.4); c.drawImage(glow(), p.x - s, p.y - s, s * 2, s * 2);
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = '#fff6d0';
        c.beginPath(); c.moveTo(0, -s * 0.25); c.lineTo(s * 1.1, 0); c.lineTo(0, s * 0.25); c.closePath(); c.fill(); c.restore();
        c.globalCompositeOperation = 'source-over'; break;
      }
      case 'glow': {
        c.globalAlpha = 1 - k; c.globalCompositeOperation = 'lighter';
        const s = p.size * (0.7 + k * 0.5); c.drawImage(glow(), p.x - s, p.y - s, s * 2, s * 2);
        c.globalCompositeOperation = 'source-over'; break;
      }
      case 'fire': {
        const s = (p.size + p.grow * k) * 1.6;
        c.globalAlpha = (1 - k) * 0.95; c.globalCompositeOperation = 'lighter';
        c.drawImage(glow(), p.x - s, p.y - s, s * 2, s * 2);
        c.globalCompositeOperation = 'source-over';
        break;
      }
      case 'spark': {
        c.globalAlpha = 1 - k; c.fillStyle = p.col; c.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); break;
      }
      case 'debris': {
        c.globalAlpha = 1 - k * k; c.fillStyle = '#2e2c28';
        c.save(); c.translate(p.x, p.y - Math.sin(k * Math.PI) * 20); c.rotate(p.rot + k * 8); c.fillRect(-p.size, -p.size / 2, p.size * 2, p.size); c.restore(); break;
      }
    }
  }
  c.globalAlpha = 1;
}

export function resetVfx() { resetBoom(); killedIds.clear(); parts = []; high = []; vis.clear(); stamps = 0; ground = null; wrecks = []; bloods = []; }

// night lighting: flashes and fires light up the ground around them (render.ts adds these to its light map)
export function lightParticles(cb: (x: number, y: number, r: number, a: number, hot: boolean) => void) {
  boomLights(cb);
  for (const p of parts) {
    if (p.t < 0) continue;
    const k = p.t / p.life;
    if (p.k === 'flash') cb(p.x, p.y, p.size * 9, 1 - k, true);
    else if (p.k === 'fire') cb(p.x, p.y, (p.size + p.grow * k) * 4, (1 - k) * 0.9, false);
    else if (p.k === 'glow') cb(p.x, p.y, p.size * 3, (1 - k) * 0.7, false);
    else if (p.k === 'tracer') cb((p.x + p.x2) / 2, (p.y + p.y2) / 2, 40, 0.25 * (1 - k), true);
  }
}
// at night, muzzle flashes and fires are drawn once more on top of the darkened scene so they burn bright
export function drawFlashes(c: CanvasRenderingContext2D, a: number) {
  c.globalCompositeOperation = 'lighter';
  for (const p of parts) {
    if (p.t < 0) continue;
    const k = p.t / p.life;
    if (p.k === 'flash') {
      const s = p.size * (1.8 - k * 0.6); c.globalAlpha = a * (1 - k); c.drawImage(glow(), p.x - s, p.y - s, s * 2, s * 2);
      c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = '#fff6d0';
      c.beginPath(); c.moveTo(0, -s * 0.22); c.lineTo(s * 1.2, 0); c.lineTo(0, s * 0.22); c.closePath(); c.fill(); c.restore();
    } else if (p.k === 'fire') {
      const s = (p.size + p.grow * k) * 1.6; c.globalAlpha = a * (1 - k) * 0.8; c.drawImage(glow(), p.x - s, p.y - s, s * 2, s * 2);
    } else if (p.k === 'tracer') {
      const kk = Math.min(1, k * 1.15), hx = p.x + (p.x2 - p.x) * kk, hy = p.y + (p.y2 - p.y) * kk;
      const tx = p.x + (p.x2 - p.x) * Math.max(0, kk - 0.35), ty = p.y + (p.y2 - p.y) * Math.max(0, kk - 0.35);
      c.globalAlpha = a * 0.9; c.strokeStyle = p.col; c.lineWidth = p.size; c.lineCap = 'round';
      c.beginPath(); c.moveTo(tx, ty); c.lineTo(hx, hy); c.stroke(); c.lineCap = 'butt';
    } else if (p.k === 'spark') { c.globalAlpha = a * (1 - k); c.fillStyle = p.col; c.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
  }
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
}

// ---------- effects with real height: missiles, laser beams, drone bolts, shock rings ----------
// Stored in world coordinates plus a height ("lift", screen px in the 3D view), and drawn in screen space
// through the renderer's projection, so they climb and dive properly in the 3D view and turn with the camera.
export type Scr = (x: number, y: number, lift: number) => { x: number; y: number };
type HK = 'missile' | 'beam' | 'bolt' | 'shock' | 'weld' | 'plus';
interface HP { k: HK; x: number; y: number; l0: number; x2: number; y2: number; l1: number; t: number; life: number; size: number; arc: number; side: number; boom: number; done: boolean; trail: { x: number; y: number; l: number; a: number }[]; vx: number; vy: number; vl: number; col: string }
let high: HP[] = [];
function addHigh(p: Partial<HP> & { k: HK; x: number; y: number; l0: number; life: number }) {
  if (high.length > 260) high.shift();
  high.push({ x2: p.x, y2: p.y, l1: p.l0, t: 0, size: 1, arc: 0, side: 0, boom: 0, done: false, trail: [], vx: 0, vy: 0, vl: 0, col: '#fff', ...p });
}
const ease = (k: number) => k * k * (3 - 2 * k);
// where a missile is at k (0..1): rises off the launcher, swings out to one side, then dives onto the target
function mPos(p: HP, k: number) {
  const dx = p.x2 - p.x, dy = p.y2 - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / d, ny = dx / d;
  const kk = ease(k) * 0.35 + k * 0.65, sw = Math.sin(k * Math.PI) * p.side;
  return { x: p.x + dx * kk + nx * sw, y: p.y + dy * kk + ny * sw, l: p.l0 + (p.l1 - p.l0) * k * k + Math.sin(Math.min(1, k * 1.25) * Math.PI) * p.arc };
}
export function drawHigh(c: CanvasRenderingContext2D, dt: number, P: Scr, z: number) {
  const G = glow();
  for (const p of high) {
    p.t += dt;
    if (p.t < 0) continue;
    if (p.k === 'missile') {
      for (const q of p.trail) q.a += dt;
      if (!p.done) {
        const k = Math.min(1, p.t / p.life), m = mPos(p, k);
        p.trail.push({ x: m.x, y: m.y, l: m.l, a: 0 });
        if (k >= 1) { // impact: a big fireball, a shock ring, a crater
          p.done = true;
          explode(p.x2, p.y2, p.boom, true);
          addHigh({ k: 'shock', x: p.x2, y: p.y2, l0: 0, life: 0.45, size: p.boom * 4 });
          if (p.l1 > 20) for (let i = 0; i < 8; i++) add({ k: 'spark', x: p.x2, y: p.y2, vx: rnd(-160, 160), vy: rnd(-160, 160), life: rnd(0.2, 0.5), size: 2, col: '#ffcf7a' });
        }
      }
      p.trail = p.trail.filter(q => q.a < 0.9);
    }
    if (p.k === 'weld' || p.k === 'plus') { p.x += p.vx * dt; p.y += p.vy * dt; p.l0 += p.vl * dt; }
  }
  high = high.filter(p => p.k === 'missile' ? !(p.done && !p.trail.length) : p.t < p.life);
  c.lineCap = 'round';
  for (const p of high) {
    if (p.t < 0) continue;
    const k = Math.min(1, p.t / p.life);
    switch (p.k) {
      case 'missile': {
        // smoke trail: wide pale puffs that fade, a hot thin core near the missile
        for (let i = 1; i < p.trail.length; i++) {
          const a = p.trail[i - 1], b = p.trail[i], A = P(a.x, a.y, a.l), B = P(b.x, b.y, b.l), f = 1 - b.a / 0.9;
          c.globalAlpha = 0.45 * f; c.strokeStyle = '#d8d2c4'; c.lineWidth = (3 + (1 - f) * 9) * p.size * z;
          c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke();
        }
        if (!p.done) {
          const m = mPos(p, k), m2 = mPos(p, Math.max(0, k - 0.04)), H = P(m.x, m.y, m.l), T = P(m2.x, m2.y, m2.l);
          const g = P(m.x, m.y, 0); // shadow on the ground
          c.globalAlpha = 0.25; c.fillStyle = '#000'; c.beginPath(); c.ellipse(g.x, g.y, 4 * p.size * z, 2 * p.size * z, 0, 0, Math.PI * 2); c.fill();
          c.globalAlpha = 1; c.strokeStyle = '#3a3c38'; c.lineWidth = 3.2 * p.size * z; c.beginPath(); c.moveTo(T.x, T.y); c.lineTo(H.x, H.y); c.stroke();
          c.globalCompositeOperation = 'lighter';
          const s = (10 + Math.random() * 5) * p.size * z; c.drawImage(G, T.x - s, T.y - s, s * 2, s * 2);
          c.fillStyle = '#fff6d8'; c.beginPath(); c.arc(T.x, T.y, 1.8 * p.size * z, 0, Math.PI * 2); c.fill();
          c.globalCompositeOperation = 'source-over';
        }
        break;
      }
      case 'beam': {
        const A = P(p.x, p.y, p.l0), B = P(p.x2, p.y2, p.l1), lv = p.size, lit = p.col !== '#fff', halo = haloFor(p.col); // lit: the aliens', in their race's colour
        const on = (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88) * (0.8 + 0.2 * Math.sin(p.t * 90));
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = 0.35 * on; c.strokeStyle = lit ? deepOf(p.col) : '#ff2a1a'; c.lineWidth = (8 + lv * 5) * z; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke();
        c.globalAlpha = 0.85 * on; c.strokeStyle = lit ? p.col : '#ff4a30'; c.lineWidth = (3 + lv * 1.6) * z; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke();
        c.globalAlpha = on; c.strokeStyle = '#fff2e8'; c.lineWidth = (1.2 + lv * 0.6) * z; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke();
        // charge glow at the emitter, burning spot at the target
        let s = (14 + lv * 6) * z * (0.8 + on * 0.4); c.globalAlpha = on; c.drawImage(halo, A.x - s, A.y - s, s * 2, s * 2);
        s = (16 + lv * 7) * z; c.drawImage(halo, B.x - s, B.y - s, s * 2, s * 2); c.drawImage(G, B.x - s * 0.5, B.y - s * 0.5, s, s);
        c.globalCompositeOperation = 'source-over';
        break;
      }
      case 'bolt': { // drone shot: a short pale-blue streak
        const kk = Math.min(1, k * 1.3), A = P(p.x, p.y, p.l0), B = P(p.x2, p.y2, p.l1);
        const hx = A.x + (B.x - A.x) * kk, hy = A.y + (B.y - A.y) * kk, tx = A.x + (B.x - A.x) * Math.max(0, kk - 0.4), ty = A.y + (B.y - A.y) * Math.max(0, kk - 0.4);
        c.globalCompositeOperation = p.col === '#fff' ? 'lighter' : 'source-over'; c.globalAlpha = 0.9 * (1 - k * 0.5); c.strokeStyle = p.col === '#fff' ? '#9fdcff' : p.col; c.lineWidth = 2.2 * p.size * z;
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(hx, hy); c.stroke();
        if (p.col !== '#fff') { c.strokeStyle = '#effffc'; c.lineWidth = 0.7 * p.size * z; c.stroke(); } // hot core
        c.globalCompositeOperation = 'source-over';
        break;
      }
      case 'shock': { // flat ring racing out over the ground
        const C = P(p.x, p.y, 0), E = P(p.x + p.size * ease(k), p.y, 0), F = P(p.x, p.y + p.size * ease(k), 0);
        const rx = Math.hypot(E.x - C.x, E.y - C.y), ry = Math.hypot(F.x - C.x, F.y - C.y);
        c.globalAlpha = 0.7 * (1 - k); c.strokeStyle = '#fff0d0'; c.lineWidth = (5 * (1 - k) + 1) * z;
        c.beginPath(); c.ellipse(C.x, C.y, Math.max(rx, ry), Math.min(rx, ry), 0, 0, Math.PI * 2); c.stroke();
        break;
      }
      case 'weld': { // repair sparks from a drone working on the carrier's hull
        const A = P(p.x, p.y, p.l0);
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1 - k; c.fillStyle = p.col; c.fillRect(A.x - 1.2 * z, A.y - 1.2 * z, 2.4 * z, 2.4 * z); c.globalCompositeOperation = 'source-over';
        break;
      }
      case 'plus': { // a green + floating up off a repaired hull
        const A = P(p.x, p.y, p.l0), s = 6 * z;
        c.globalAlpha = (1 - k) * 0.95; c.strokeStyle = '#1d5a34'; c.lineWidth = 4.5 * z;
        c.beginPath(); c.moveTo(A.x - s, A.y); c.lineTo(A.x + s, A.y); c.moveTo(A.x, A.y - s); c.lineTo(A.x, A.y + s); c.stroke();
        c.strokeStyle = '#7dffb0'; c.lineWidth = 2.6 * z;
        c.beginPath(); c.moveTo(A.x - s, A.y); c.lineTo(A.x + s, A.y); c.moveTo(A.x, A.y - s); c.lineTo(A.x, A.y + s); c.stroke();
        break;
      }
    }
  }
  c.globalAlpha = 1; c.lineCap = 'butt';
}
// at night the hot parts are drawn once more on top of the darkness
export function drawHighLights(c: CanvasRenderingContext2D, P: Scr, z: number, a: number) {
  const G = glow(); c.globalCompositeOperation = 'lighter';
  for (const p of high) {
    if (p.t < 0) continue;
    const k = Math.min(1, p.t / p.life);
    if (p.k === 'missile' && !p.done) { const m = mPos(p, k), H = P(m.x, m.y, m.l), s = 22 * p.size * z; c.globalAlpha = a; c.drawImage(G, H.x - s, H.y - s, s * 2, s * 2); }
    else if (p.k === 'beam') {
      const A = P(p.x, p.y, p.l0), B = P(p.x2, p.y2, p.l1), on = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
      c.globalAlpha = a * on; c.strokeStyle = p.col !== '#fff' ? p.col : '#ff5a40'; c.lineWidth = (3 + p.size * 1.6) * z; c.lineCap = 'round'; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke(); c.lineCap = 'butt';
      const s = (30 + p.size * 10) * z; c.drawImage(haloFor(p.col), B.x - s, B.y - s, s * 2, s * 2);
    }
  }
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
}
// soft glow sprites for beams: a hot middle fading out through the beam's colour
const halos: Record<string, HTMLCanvasElement> = {};
function haloOf(key: string, stops: string[]) {
  if (halos[key]) return halos[key];
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  [0, 0.2, 0.55, 1].forEach((at, i) => g.addColorStop(at, stops[i]));
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return (halos[key] = c);
}
const redGlow = () => haloOf('red', ['rgba(255,235,225,1)', 'rgba(255,80,50,0.85)', 'rgba(255,30,20,0.3)', 'rgba(255,0,0,0)']);
const raceBy = (col: string) => Object.values(RACES).find(c => c.hex === col) || RACES.veil;
const deepOf = (col: string) => (col === ANDROID_RED ? '#c01408' : raceBy(col).deep);
const haloFor = (col: string) => { if (col === '#fff' || col === ANDROID_RED) return redGlow(); const g = raceBy(col).rgb; return haloOf(col, ['rgba(245,255,255,1)', `rgba(${g},0.85)`, `rgba(${g},0.25)`, `rgba(${g},0)`]); };

// ---------- the Carrier's drone hive ----------
// Drones circle the carrier. When it is in a fight they peel off the deck one after another, swarm the target and
// shoot from there; when the fight stops they come home. While the carrier is damaged two of them hover over the hull,
// welding, with green + marks rising off it (the sim heals it CARRIER.heal per second).
export interface Drone { x: number; y: number; l: number; px: number; py: number; mode: 'orbit' | 'attack' | 'fix' }
export interface Hive { since: number; tx: number; ty: number; tl: number; mix: number; fix: number; shots: number; d: Drone[]; plusT: number }
function hiveOf(v: Vis): Hive {
  if (!v.hive) v.hive = { since: 99, tx: 0, ty: 0, tl: 0, mix: 0, fix: 0, shots: 0, plusT: 0, d: Array.from({ length: CARRIER.drones }, () => ({ x: 0, y: 0, l: 0, px: 0, py: 0, mode: 'orbit' as const })) };
  return v.hive;
}
export function hiveStep(u: Ent, x: number, y: number, lift: number, dt: number, time: number): Hive {
  const v = visOf(u), h = hiveOf(v), r = u.radius, n = h.d.length;
  h.since += dt;
  const fighting = h.since < 1.3 && (h.tx - x) ** 2 + (h.ty - y) ** 2 < (CARRIER.droneRange + 120) ** 2;
  h.mix = Math.max(0, Math.min(1, h.mix + (fighting ? dt * 1.6 : -dt * 0.9)));
  const hurt = u.hp > 0 && u.hp < u.maxHp;
  h.fix = Math.max(0, Math.min(1, h.fix + (hurt && h.mix < 0.5 ? dt * 1.2 : -dt * 2)));
  const fa = Math.atan2(u.fy, u.fx), c = Math.cos(fa), s = Math.sin(fa);
  for (let k = 0; k < n; k++) {
    const q = h.d[k]; q.px = q.x; q.py = q.y;
    // home: circling close round the hull
    const a = time * 1.6 + (k * Math.PI * 2) / n + u.id, R = r * 1.45 + Math.sin(time * 3 + k) * 3;
    let ox = x + Math.cos(a) * R, oy = y + Math.sin(a) * R * 0.9, ol = lift + 6 + Math.sin(time * 2.3 + k) * 3;
    // repair: drones 0 and 1 hover over welding spots on the hull
    if (k < 2 && h.fix > 0) {
      const sx = (k ? -0.35 : 0.3) * r, sy = (k ? 0.45 : -0.4) * r, wx = x + sx * c - sy * s, wy = y + sx * s + sy * c, wl = lift + 9 + Math.sin(time * 9 + k) * 1.2;
      const f = ease(h.fix); ox += (wx - ox) * f; oy += (wy - oy) * f; ol += (wl - ol) * f;
    }
    // attack: each drone leaves a moment after the one before (they launch one by one off the deck)
    const m = Math.max(0, Math.min(1, h.mix * 1.8 - k * 0.22)), em = ease(m);
    const b = time * 2.6 + (k * Math.PI * 2) / n, R2 = 22 + (k % 2) * 8;
    const ax = h.tx + Math.cos(b) * R2, ay = h.ty + Math.sin(b) * R2, al = h.tl + 26 + Math.sin(time * 4 + k) * 4;
    q.x = ox + (ax - ox) * em; q.y = oy + (ay - oy) * em; q.l = ol + (al - ol) * em + Math.sin(m * Math.PI) * 26; // swoop up on the way out
    q.mode = m > 0.5 ? 'attack' : k < 2 && h.fix > 0.5 ? 'fix' : 'orbit';
    if (q.mode === 'fix' && Math.random() < dt * 14) for (let i = 0; i < 2; i++) addHigh({ k: 'weld', x: q.x, y: q.y, l0: q.l - 6, vx: rnd(-50, 50), vy: rnd(-50, 50), vl: rnd(-30, 10), life: rnd(0.15, 0.35), col: Math.random() < 0.5 ? '#bff6ff' : '#ffffff' });
  }
  if (h.fix > 0.5) { h.plusT -= dt; if (h.plusT <= 0) { h.plusT = 0.35; addHigh({ k: 'plus', x: x + rnd(-r * 0.6, r * 0.6), y: y + rnd(-r * 0.5, r * 0.5), l0: lift + 12, vl: 30, life: 1.2 }); } }
  return h;
}
