// Visual-only effects: particles, craters, turret aim, recoil, hit flash, track marks and the
// pre-painted battlefield. Nothing here feeds back into the simulation, so Math.random and real
// time are fine (lockstep only covers sim.ts). Each client may draw a slightly different puff of
// smoke; every client still runs the identical game.

import { MapDef } from './map';
import { SimEvent, World, Ent } from './sim';
import { UNITS } from './data';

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
export interface Vis { tur: number; aimT: number; recoil: number; flash: number; hpShown: number; lastHp: number; track: number; lx: number; ly: number; dustT: number; seen: number; }
const vis = new Map<number, Vis>();
let frameNo = 0;
export function visOf(e: Ent): Vis {
  let v = vis.get(e.id);
  if (!v) { v = { tur: Math.atan2(e.fy || 0, e.fx || 1), aimT: 0, recoil: 0, flash: 0, hpShown: e.hp, lastHp: e.hp, track: 0, lx: e.x, ly: e.y, dustT: 0, seen: frameNo }; vis.set(e.id, v); }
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
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// ---------- battlefield (painted once per map, craters and tracks stamped on later) ----------
export const GROUND_SCALE = 0.5;
let ground: { map: MapDef; cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;

export function groundFor(map: MapDef) {
  if (ground && ground.map === map) return ground;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(map.w * GROUND_SCALE); cv.height = Math.ceil(map.h * GROUND_SCALE);
  const c = cv.getContext('2d')!;
  c.scale(GROUND_SCALE, GROUND_SCALE);
  paintGround(c, map);
  ground = { map, cv, ctx: c };
  return ground;
}

function seeded(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function paintGround(c: CanvasRenderingContext2D, m: MapDef) {
  const R = seeded(m.w * 7 + m.h);
  c.fillStyle = PAL.sand; c.fillRect(0, 0, m.w, m.h);
  // big soft dunes: light and dark blotches
  for (let i = 0; i < 160; i++) {
    const x = R() * m.w, y = R() * m.h, r = 80 + R() * 260, light = R() < 0.5;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, light ? 'rgba(222,190,138,0.30)' : 'rgba(130,95,55,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // wind ripples
  c.strokeStyle = 'rgba(110,80,45,0.10)'; c.lineWidth = 3;
  for (let i = 0; i < 900; i++) {
    const x = R() * m.w, y = R() * m.h, l = 20 + R() * 40;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y - 4, x + l, y + 1); c.stroke();
  }
  // grit and pebbles
  for (let i = 0; i < 5000; i++) {
    const x = R() * m.w, y = R() * m.h, s = 2 + R() * 4;
    c.fillStyle = R() < 0.5 ? 'rgba(90,65,38,0.35)' : 'rgba(235,205,150,0.35)';
    c.fillRect(x, y, s, s);
  }
  // old tyre tracks, slightly curved
  for (let i = 0; i < 24; i++) {
    let x = R() * m.w, y = R() * m.h, a = R() * Math.PI * 2;
    const n = 12 + Math.floor(R() * 20);
    c.lineWidth = 7; c.strokeStyle = 'rgba(95,68,38,0.18)';
    for (const off of [-14, 14]) {
      let px = x, py = y, pa = a; c.beginPath(); c.moveTo(px - Math.sin(pa) * off, py + Math.cos(pa) * off);
      const RR = seeded(i * 99 + 1);
      for (let k = 0; k < n; k++) { pa += (RR() - 0.5) * 0.25; px += Math.cos(pa) * 30; py += Math.sin(pa) * 30; c.lineTo(px - Math.sin(pa) * off, py + Math.cos(pa) * off); }
      c.stroke();
    }
  }
  // old craters
  for (let i = 0; i < 10; i++) crater(c, R() * m.w, R() * m.h, 14 + R() * 18, R);
  // map decoration: dry riverbeds where the old code drew dark lines
  c.lineCap = 'round';
  const bed = (pts: number[][]) => {
    for (const [w, col] of [[44, 'rgba(120,88,52,0.35)'], [26, 'rgba(95,68,40,0.35)'], [8, 'rgba(70,50,30,0.30)']] as [number, string][]) {
      c.lineWidth = w; c.strokeStyle = col; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
    }
  };
  if (m.name === 'Fault Line') {
    bed([[m.w / 2 - 300, 0], [m.w / 2 - 190, m.h / 4 - 120], [m.w / 2 - 80, m.h / 2 - 300]]);
    bed([[m.w / 2 + 80, m.h / 2 + 300], [m.w / 2 + 190, m.h * 0.75 + 120], [m.w / 2 + 300, m.h]]);
  } else {
    bed([[m.w / 2, 420], [m.w / 2 + 30, m.h / 4], [m.w / 2, m.h / 2 - 160]]);
    bed([[m.w / 2, m.h / 2 + 160], [m.w / 2 - 30, m.h * 0.75], [m.w / 2, m.h - 420]]);
    bed([[420, m.h / 2], [m.w / 4, m.h / 2 + 30], [m.w / 2 - 160, m.h / 2]]);
    bed([[m.w / 2 + 160, m.h / 2], [m.w * 0.75, m.h / 2 - 30], [m.w - 420, m.h / 2]]);
  }
  // rock plateaus: long shadow, cliff face, lit top
  for (const r of m.rocks) {
    const sh = 16;
    c.fillStyle = 'rgba(60,38,15,0.40)'; roundRect(c, r.x + sh, r.y + sh, r.w, r.h, 18); c.fill();
    c.fillStyle = PAL.rockDark; roundRect(c, r.x, r.y + 6, r.w, r.h, 16); c.fill();
    c.fillStyle = PAL.rock; roundRect(c, r.x, r.y, r.w, r.h - 6, 16); c.fill();
    const g = c.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
    g.addColorStop(0, PAL.rockTop); g.addColorStop(1, PAL.rock);
    c.fillStyle = g; roundRect(c, r.x + 8, r.y + 6, r.w - 16, r.h - 20, 12); c.fill();
    const RR = seeded(r.x * 31 + r.y);
    c.strokeStyle = 'rgba(70,50,30,0.5)'; c.lineWidth = 2;
    for (let k = 0; k < (r.w * r.h) / 2500; k++) { const x = r.x + 12 + RR() * (r.w - 24), y = r.y + 10 + RR() * (r.h - 30); c.beginPath(); c.moveTo(x, y); c.lineTo(x + 8 + RR() * 14, y + (RR() - 0.5) * 10); c.stroke(); }
    c.strokeStyle = PAL.rockDark; c.lineWidth = 3; roundRect(c, r.x, r.y, r.w, r.h, 16); c.stroke();
  }
}

function crater(c: CanvasRenderingContext2D, x: number, y: number, r: number, R: () => number = Math.random) {
  let g = c.createRadialGradient(x, y, r * 0.8, x, y, r * 1.35);
  g.addColorStop(0, 'rgba(228,198,145,0.6)'); g.addColorStop(1, 'rgba(228,198,145,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 1.35, 0, Math.PI * 2); c.fill(); // thrown-out sand rim
  // bowl: shaded on the sun side (top-left wall is in shadow), lit on the far wall
  c.fillStyle = 'rgba(120,86,50,0.75)'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  g = c.createLinearGradient(x - r, y - r, x + r, y + r);
  g.addColorStop(0, 'rgba(60,40,20,0.65)'); g.addColorStop(0.55, 'rgba(95,66,38,0.2)'); g.addColorStop(1, 'rgba(215,180,125,0.55)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 0.88, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(80,55,30,0.5)';
  for (let i = 0; i < 6; i++) { const a = R() * Math.PI * 2, d = r * (1.1 + R() * 0.6); c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 3, 3); }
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
function stamp(fn: (c: CanvasRenderingContext2D) => void) { if (ground && stamps < 4000) { stamps++; fn(ground.ctx); } }

// ---------- sim events -> effects ----------
function shooterAt(w: World, e: SimEvent): Ent | undefined {
  for (const u of w.ents.values()) if (u.owner === e.owner && u.x === e.x && u.y === e.y && (u.type === 'unit' || u.type === 'bld')) return u;
  return undefined;
}

export function onEvents(w: World, evs: SimEvent[], teamCol: (o: number) => string) {
  if (typeof document === 'undefined') return; // headless tests: no screen, no effects
  if (!ground || ground.map !== w.map) groundFor(w.map);
  for (const e of evs) {
    if (e.t === 'shot') {
      const src = shooterAt(w, e);
      const dx = e.x2! - e.x, dy = e.y2! - e.y, ang = Math.atan2(dy, dx), d = Math.sqrt(dx * dx + dy * dy) || 1;
      let mx = e.x, my = e.y, len = 14;
      if (src) {
        const v = visOf(src); v.tur = ang; v.aimT = 2.5; v.recoil = 1;
        len = src.radius * 1.25;
      }
      mx += Math.cos(ang) * len; my += Math.sin(ang) * len;
      const heavy = e.kind === 'tank' || e.kind === 'warden' || e.kind === 'artillery' || e.cls === 'bld';
      if (e.cls === 'grenade' || e.kind === 'artillery') {
        add({ k: 'shell', x: mx, y: my, x2: e.x2!, y2: e.y2!, life: e.kind === 'artillery' ? 0.55 : 0.4, size: e.kind === 'artillery' ? 4 : 3, h: Math.min(140, d * 0.35) });
      } else {
        add({ k: 'tracer', x: mx, y: my, x2: e.x2!, y2: e.y2!, life: Math.min(0.16, d / 2200), size: heavy ? 3 : e.kind === 'rocket' || e.kind === 'gunship' ? 2.5 : 1.6, col: e.kind === 'rocket' || e.kind === 'gunship' ? '#ffd9a0' : '#fff2c0', t: 0 });
        if (e.kind === 'rocket' || e.kind === 'gunship') for (let i = 0; i < 5; i++) { const k = i / 5; add({ k: 'smoke', x: mx + dx * k * 0.6, y: my + dy * k * 0.6, life: 0.6 + k * 0.3, size: 3, grow: 10, col: '200,190,170' }); }
        // impact
        const ix = e.x2! + rnd(-6, 6), iy = e.y2! + rnd(-6, 6);
        for (let i = 0; i < (heavy ? 6 : 2); i++) add({ k: 'spark', x: ix, y: iy, vx: rnd(-120, 120), vy: rnd(-120, 120), life: rnd(0.12, 0.3), size: 1.5, col: '#ffd27a', t: -Math.min(0.16, d / 2200) });
        if (heavy) { add({ k: 'fire', x: ix, y: iy, life: 0.3, size: 6, grow: 30, t: -Math.min(0.16, d / 2200) }); add({ k: 'dust', x: ix, y: iy, life: 0.9, size: 8, grow: 26, col: '190,155,105', t: -0.1 }); }
      }
      add({ k: 'flash', x: mx, y: my, life: heavy ? 0.09 : 0.06, size: heavy ? 16 : 9, rot: ang });
      if (heavy) add({ k: 'smoke', x: mx, y: my, vx: Math.cos(ang) * 20, vy: Math.sin(ang) * 20, life: 0.9, size: 5, grow: 18, col: '215,205,185' });
      const target = nearestEnt(w, e.x2!, e.y2!);
      if (target) visOf(target).flash = 1;
    } else if (e.t === 'boom') {
      explode(e.x, e.y, (e.x2 || 40) * 0.6, true);
    } else if (e.t === 'death') {
      const big = e.cls === 'bld' ? 2.2 : e.cls === 'inf' ? 0.45 : 1;
      explode(e.x, e.y, 26 * big, e.cls !== 'inf');
      if (e.cls === 'bld') for (let i = 0; i < 14; i++) add({ k: 'smoke', x: e.x + rnd(-30, 30), y: e.y + rnd(-30, 30), vx: rnd(-6, 6), vy: rnd(-14, -4), life: rnd(2.5, 4.5), size: rnd(12, 20), grow: 30, col: '55,50,45', t: -rnd(0, 0.8) });
      if (e.cls === 'air') stamp(c => scorch(c, e.x + 10, e.y + 22, 30));
    } else if (e.t === 'heal') {
      add({ k: 'ring', x: e.x, y: e.y, life: 0.5, size: 10, grow: 60, col: '#7dffb0' });
      for (let i = 0; i < 6; i++) add({ k: 'spark', x: e.x + rnd(-12, 12), y: e.y + rnd(-12, 12), vy: -40, life: 0.6, size: 2, col: '#9dffc0' });
    } else if (e.t === 'ability') {
      add({ k: 'ring', x: e.x, y: e.y, life: 0.45, size: 14, grow: 70, col: '#ffffff' });
    } else if (e.t === 'tower') {
      add({ k: 'ring', x: e.x, y: e.y, life: 0.9, size: 20, grow: 140, col: e.owner >= 0 ? teamCol(e.owner) : '#dddddd' });
    } else if (e.t === 'crate') {
      add({ k: 'ring', x: e.x, y: e.y, life: 0.5, size: 8, grow: 50, col: '#ffe066' });
      for (let i = 0; i < 8; i++) add({ k: 'spark', x: e.x, y: e.y, vx: rnd(-90, 90), vy: rnd(-90, 90), life: 0.4, size: 2, col: '#ffe066' });
    } else if (e.t === 'built') {
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; add({ k: 'dust', x: e.x + Math.cos(a) * 30, y: e.y + Math.sin(a) * 30, vx: Math.cos(a) * 30, vy: Math.sin(a) * 30, life: 1, size: 10, grow: 20, col: '200,170,120' }); }
    }
  }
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
  add({ k: 'glow', x, y, life: 0.35, size: r * 2.2 });
  add({ k: 'fire', x, y, life: 0.45, size: r * 0.5, grow: r * 2.2 });
  for (let i = 0; i < Math.min(14, 4 + r / 4); i++) {
    const a = Math.random() * Math.PI * 2, s = rnd(0.3, 1) * r * 3;
    add({ k: 'fire', x: x + Math.cos(a) * r * 0.3, y: y + Math.sin(a) * r * 0.3, vx: Math.cos(a) * s * 0.4, vy: Math.sin(a) * s * 0.4, life: rnd(0.25, 0.5), size: r * 0.25, grow: r * 0.8 });
    add({ k: 'smoke', x: x + Math.cos(a) * r * 0.4, y: y + Math.sin(a) * r * 0.4, vx: Math.cos(a) * s * 0.15, vy: Math.sin(a) * s * 0.15 - 8, life: rnd(1.2, 2.4), size: r * 0.3, grow: r * 0.9, col: '60,55,50', t: -0.15 });
  }
  for (let i = 0; i < Math.min(12, 3 + r / 5); i++) { const a = Math.random() * Math.PI * 2, s = rnd(80, 220); add({ k: 'debris', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.4, 0.8), size: rnd(2, 4), rot: a }); }
  add({ k: 'ring', x, y, life: 0.3, size: r * 0.5, grow: r * 4, col: 'rgba(255,240,210,1)' });
  if (crate) stamp(c => { crater(c, x, y, Math.min(46, r * 0.6)); scorch(c, x, y, r * 1.1); });
}

// ---------- per-frame: movement dust, tread marks, damaged-building smoke ----------
export function tickUnits(w: World, dt: number, frame: number, hidden?: (e: Ent) => boolean) {
  frameNo = frame;
  for (const e of w.ents.values()) {
    if (e.type !== 'unit' && e.type !== 'bld') continue;
    const v = visOf(e);
    v.recoil = Math.max(0, v.recoil - dt * 5); v.flash = Math.max(0, v.flash - dt * 8);
    if (e.hp < v.lastHp) v.flash = 1;
    v.lastHp = e.hp;
    v.hpShown += (e.hp - v.hpShown) * Math.min(1, dt * 3);
    if (e.hp > v.hpShown) v.hpShown = e.hp;
    if (v.aimT > 0) v.aimT -= dt;
    if (e.type === 'unit') {
      const d = UNITS[e.kind];
      const dx = e.x - v.lx, dy = e.y - v.ly, moved = Math.sqrt(dx * dx + dy * dy);
      v.lx = e.x; v.ly = e.y;
      if (moved > 0 && moved < 60 && !(hidden && hidden(e))) { // no dust or tracks from units in the fog
        v.track += moved;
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
      add({ k: 'smoke', x: e.x + rnd(-e.radius, e.radius) * 0.6, y: e.y + rnd(-e.radius, e.radius) * 0.6, vx: rnd(-4, 4), vy: rnd(-16, -6), life: rnd(1.5, 2.6), size: 6, grow: 26, col: '50,46,42' });
      if (e.hp < e.maxHp * 0.25) add({ k: 'fire', x: e.x + rnd(-e.radius, e.radius) * 0.5, y: e.y + rnd(-e.radius, e.radius) * 0.5, life: 0.4, size: 4, grow: 10 });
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

export function drawParticles(c: CanvasRenderingContext2D, dt: number, layer: 'ground' | 'air') {
  if (layer === 'ground') {
    for (const p of parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - dt * 2.5; p.vy *= 1 - dt * 2.5; }
    parts = parts.filter(p => p.t < p.life);
  }
  for (const p of parts) {
    if (p.t < 0) continue;
    const k = p.t / p.life; // 0..1
    const isAir = p.k !== 'dust' && p.k !== 'ring';
    if ((layer === 'air') !== isAir) continue;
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
        c.globalAlpha = 0.95; c.strokeStyle = p.col; c.lineWidth = p.size; c.lineCap = 'round';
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
        if (k > 0.35) { c.globalAlpha = (1 - k) * 0.5; c.fillStyle = '#3a2a1e'; c.beginPath(); c.arc(p.x, p.y, s * 0.45, 0, Math.PI * 2); c.fill(); }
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

export function resetVfx() { parts = []; vis.clear(); stamps = 0; ground = null; }
