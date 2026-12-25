// Scenery with real shape for the 3D view: textured rock faces, rock outcrops, the plateaus and ramps of the
// Elevated maps, trees and small ground clutter. Draw-only. The shapes hug the cells that really block movement,
// but with natural outlines. Everything static is worked out once per camera angle and kept.

import { VIEW, HL, proj, unproj } from './game';
import { Grid, CELL, LEVEL, MapDef } from './map';
import { terrainPattern, terrainKey } from './terrain';
import { rockOutline, treeOutline, treeCrowns, obstacles, biomeOf, inPoly, seeded, Shape } from './vfx';
import { barrierLook, peaksOf, peakBase, paintPeaks, Peaks } from './barriers';
import { propsOf } from './models';
import { Prop } from './models-data';

export type Pt = { x: number; y: number };
export interface Sun { x: number; y: number }
type Ctx = CanvasRenderingContext2D;
// how the current frame maps things: flat = ground plane lifted l px; iso = "sheet" space (proj of world, minus height)
export interface Space { flat: (l: number) => void; iso: () => void; on: (x0: number, y0: number, x1: number, y1: number) => boolean; k: number } // on = is any of this box on screen; k = canvas px per px of height

const sheet = (x: number, y: number, l: number): Pt => { const p = proj(x, y); return { x: p.x, y: p.y - l }; };
export const rotKey = () => Math.round(VIEW.rot * 1000);
/** unit vector on the ground pointing at the camera */
function toCam(): Pt { const d = unproj(0, 1), n = Math.hypot(d.x, d.y); return { x: d.x / n, y: d.y / n }; }

// ---------- ready-made pictures: rocks and high ground barely change, so they are painted once and then just copied ----------
export interface Pic { cv: HTMLCanvasElement; c: Ctx; x: number; y: number; w: number; h: number; k: number; rot: number; look: string; t: number }
export type Box = { x: number; y: number; w: number; h: number }; // in sheet space
let budget = 0, turned = -1;
/** once a frame: at most one picture is refreshed per frame, and none while the camera is turning (then things are drawn directly) */
export function sceneryTick() { budget = 1; const r = rotKey(); still = r === turned; turned = r; }
let still = false;
const MAXPX = 6e6;
/** shows the picture of a thing that fills `all`, repainting it when the zoom, light or camera angle changed. False = draw it directly instead. */
export function picture(c: Ctx, S: Space, old: Pic | null, all: Box, view: Box, look: string, paint: (c: Ctx, S: Space) => void): Pic | null {
  const rot = rotKey(), inside = (p: Pic) => { const x0 = Math.max(all.x, view.x), y0 = Math.max(all.y, view.y), x1 = Math.min(all.x + all.w, view.x + view.w), y1 = Math.min(all.y + all.h, view.y + view.h); return x0 >= x1 || y0 >= y1 || (x0 >= p.x - 1 && y0 >= p.y - 1 && x1 <= p.x + p.w + 1 && y1 <= p.y + p.h + 1); };
  const ok = old && old.rot === rot && inside(old) && S.k / old.k < 2 && old.k / S.k < 2; // good enough to show, perhaps a touch soft
  if (!ok && !still) return null;
  if (!ok || ((old!.look !== look || Math.abs(S.k / old!.k - 1) > 0.02) && budget > 0)) {
    let b = all; const k = S.k;
    if (all.w * all.h * k * k > MAXPX) { const mx = view.w * 0.22, my = view.h * 0.22, x = Math.max(all.x, view.x - mx), y = Math.max(all.y, view.y - my); b = { x, y, w: Math.min(all.x + all.w, view.x + view.w + mx) - x, h: Math.min(all.y + all.h, view.y + view.h + my) - y }; }
    const W = Math.max(1, Math.ceil(b.w * k)), H = Math.max(1, Math.ceil(b.h * k)), cv = old?.cv || document.createElement('canvas');
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const q = cv.getContext('2d')!; q.setTransform(1, 0, 0, 1, 0, 0); q.globalAlpha = 1; q.clearRect(0, 0, W, H);
    const X = proj(1, 0), Y = proj(0, 1), iso = () => q.setTransform(k, 0, 0, k, -b.x * k, -b.y * k);
    paint(q, { k, iso, flat: l => { iso(); q.transform(X.x, X.y, Y.x, Y.y, 0, -l); }, on: () => true });
    budget--; old = { cv, c: q, x: b.x, y: b.y, w: W / k, h: H / k, k, rot, look, t: performance.now() };
  }
  S.iso(); c.drawImage(old!.cv, old!.x, old!.y, old!.w, old!.h);
  return old;
}
export const lookOf = (sun: Sun, biome: string) => `${Math.round(sun.x * 16)},${Math.round(sun.y * 16)},${terrainKey(biome)}`;
/** the smallest sheet-space box round some ground points, with room above for height */
export function sheetBox(pts: Pt[], up: number, pad: number): Box { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { const q = proj(p.x, p.y); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); } return { x: x0 - pad, y: y0 - up - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + up + pad * 2 }; }

/** smooth random hills between -0.5 and 0.5, one per whole step */
function valueNoise(seed: number) {
  const R = seeded(seed), T = Float32Array.from({ length: 4096 }, () => R());
  return (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), w = fy * fy * (3 - 2 * fy), n = (a: number, b: number) => T[((b & 63) << 6) | (a & 63)]; return (n(i, j) * (1 - u) + n(i + 1, j) * u) * (1 - w) + (n(i, j + 1) * (1 - u) + n(i + 1, j + 1) * u) * w - 0.5; };
}

// ---------- rock faces ----------
export interface Face { tone?: number; path: Path2D; m: DOMMatrix; nx: number; ny: number; d: number }
const TEXK = 400 / 1024; // world px per texel
// one upright face from a to b: b0/b1 = height of the foot at each end, t0/t1 = of the top; at/bt = top corners when the wall leans back
export function face(a: Pt, b: Pt, nx: number, ny: number, b0: number, b1: number, t0: number, t1: number, u: number, at = a, bt = b): Face | null {
  if (proj(nx, ny).y <= 0.02) return null; // turned away from the camera
  const A = sheet(a.x, a.y, b0), B = sheet(b.x, b.y, b1), C = sheet(bt.x, bt.y, t1), D = sheet(at.x, at.y, t0);
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (B.x - A.x) / L, uy = (B.y - A.y) / L, s = Math.sign(B.x - A.x) * 0.45;
  const path = new Path2D(); path.moveTo(A.x - s, A.y); path.lineTo(B.x + s, B.y); path.lineTo(C.x + s, C.y); path.lineTo(D.x - s, D.y); path.closePath();
  return { path, m: new DOMMatrix([ux * TEXK, uy * TEXK, 0, TEXK, A.x - ux * u, A.y - uy * u - 100]), nx, ny, d: (A.y + B.y) / 2 };
}
export function drawFace(c: Ctx, f: Face, pat: CanvasPattern | null, sun: Sun, flat: string) {
  if (pat) { pat.setTransform(f.m); c.fillStyle = pat; } else c.fillStyle = flat;
  c.fill(f.path);
  const lum = -(f.nx * sun.x + f.ny * sun.y) / (Math.hypot(sun.x, sun.y) || 1); // 1 = square on to the sun
  c.fillStyle = lum > 0 ? `rgba(255,232,190,${(0.2 * lum).toFixed(3)})` : `rgba(24,18,22,${(-0.44 * lum).toFixed(3)})`;
  c.fill(f.path);
}
// walls round a closed outline (clockwise or not: normals are pointed away from the centre side given by `ccw`)
function wallsOf(o: Pt[], top: Pt[], h0: number, h1: number, skip?: (i: number) => boolean): Face[] {
  let area = 0; for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; area += a.x * b.y - b.x * a.y; }
  const sg = area > 0 ? 1 : -1, out: Face[] = []; let u = 0;
  for (let i = 0; i < o.length; i++) {
    const j = (i + 1) % o.length, a = o[i], b = o[j], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy); if (L < 0.01) continue;
    if (!skip || !skip(i)) { const f = face(a, b, (dy / L) * sg, (-dx / L) * sg, h0, h0, h1, h1, u, top[i], top[j]); if (f) out.push(f); }
    u += L;
  }
  return out.sort((a, b) => a.d - b.d);
}
export const pathOf = (o: Pt[]) => { const p = new Path2D(); o.forEach((q, i) => (i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y))); p.closePath(); return p; };
const smooth = (o: Pt[], n: number) => { for (let k = 0; k < n; k++) o = o.map((p, i) => { const a = o[(i + o.length - 1) % o.length], b = o[(i + 1) % o.length]; return { x: (a.x + p.x * 2 + b.x) / 4, y: (a.y + p.y * 2 + b.y) / 4 }; }); return o; };
export const inset = (o: Pt[], d: number, R?: () => number, paired = true) => { // pull an outline in by about d px, square to its own edge
  const n = o.length, A = o.reduce((s, p, i) => { const q = o[(i + 1) % n]; return s + p.x * q.y - q.x * p.y; }, 0) > 0 ? 1 : -1;
  const a = R ? R() * 6 : 0, f = R ? 2 + Math.floor(R() * 2) : 0; // a slow wobble, so shelves are uneven but never jagged
  const q = o.map((p, i) => { const u = o[(i + n - 2) % n], v = o[(i + 2) % n], dx = v.x - u.x, dy = v.y - u.y, L = Math.hypot(dx, dy) || 1, t = (i / n) * Math.PI * 2, k = d * A * (R ? 1 + 0.25 * Math.sin(t * f + a) + 0.12 * Math.sin(t * (f + 4) + a * 2) : 1) / L; return { x: p.x - dy * k, y: p.y + dx * k }; });
  // corners tighter than the inset would fold over themselves: drop what came too close to the old edge
  const ok = q.map(p => { for (let k = 0; k < n; k++) { const a = o[k], b = o[(k + 1) % n], vx = b.x - a.x, vy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1))); if (Math.hypot(p.x - a.x - vx * t, p.y - a.y - vy * t) < d * (R ? 0.6 : 0.85)) return false; } return true; });
  if (ok.filter(Boolean).length < 6) return q;
  if (!paired) return q.filter((_, i) => ok[i]);
  return q.map((p, i) => { for (let k = 0; k < n; k++) { if (ok[(i + k) % n]) return q[(i + k) % n]; if (ok[(i + n - k) % n]) return q[(i + n - k) % n]; } return p; }); // still one point for every base point: the walls join them
};
export const box = (o: Pt[]) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of o) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } return { x0, y0, x1, y1 }; };
const topPat = (c: Ctx, biome: string) => terrainPattern(c, biome, 'rocktop') || terrainPattern(c, 'rocky', 'rocktop');

// ---------- rock outcrops: one or two leaning tiers ----------
export interface Rock { peak: Peaks | null; pic: Pic | null; picRot: number; all: Box | null; base: Pt[]; H: number; bb: ReturnType<typeof box>; tiers: { o: Pt[]; top: Pt[]; h0: number; h1: number; path: Path2D }[]; foot: Path2D; rot: number; faces: Face[][]; mid: Pt }
let rockMap: MapDef | null = null, rocks: Rock[] = [];
export function rocksOf(m: MapDef): Rock[] {
  if (rockMap === m) return rocks;
  rockMap = m;
  rocks = obstacles(m, 'rock').filter(s => barrierLook(m, s) !== 'chasm').map(s => {
    const base = rockOutline(s), bb = box(base);
    if (barrierLook(m, s) === 'peak') { const peak = peaksOf(s), base = peakBase(s), bb = box(base); return { base, H: peak.H, bb, peak, tiers: [], foot: pathOf(base), rot: 1e9, pic: null, picRot: 1e9, all: null, faces: [], mid: { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 } }; }
    const R = seeded(Math.round(bb.x0 * 13 + bb.y0 * 7)), size = Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0);
    const foot = smooth(base, 2), h1 = 22 + R() * 8, t1 = inset(foot, Math.min(9, size * 0.1), R), tiers = [{ o: foot, top: t1, h0: 0, h1, path: pathOf(t1) }];
    if (size > 70) { // an upper shelf, off to one side
      const k = size * (0.1 + R() * 0.04), ox = (R() - 0.5) * k * 0.5, oy = (R() - 0.5) * k * 0.5, o2 = inset(smooth(t1, 4), k, R, false).map(p => ({ x: p.x + ox, y: p.y + oy })), t2 = inset(o2, 6, R);
      tiers.push({ o: o2, top: t2, h0: h1, h1: h1 + 9 + R() * 6, path: pathOf(t2) });
    }
    if (tiers[1] && tiers[1].top.length < 8) tiers.pop();
    return { base, peak: null, H: tiers[tiers.length - 1].h1, bb, tiers, foot: pathOf(base), rot: 1e9, pic: null, picRot: 1e9, all: null, faces: [], mid: { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 } };
  });
  return rocks;
}
export function drawRock(c: Ctx, r: Rock, m: MapDef, S: Space, sun: Sun, view: Box) {
  const biome = m.biome || 'desert', pat = terrainPattern(c, biome, 'cliff'), top = topPat(c, biome);
  if (r.picRot !== rotKey()) { r.picRot = rotKey(); r.all = sheetBox(r.base, r.H, 14); }
  const p = picture(c, S, r.pic, r.all!, view, lookOf(sun, biome), (q, s) => paintRock(q, r, m, s, sun, pat, top));
  if (p) r.pic = p; else paintRock(c, r, m, S, sun, pat, top, true);
}
function paintRock(c: Ctx, r: Rock, m: MapDef, S: Space, sun: Sun, pat: CanvasPattern | null, top: CanvasPattern | null, live = false) {
  if (r.peak) return paintPeaks(c, r.peak, r.foot, S, sun, top, live);
  const biome = m.biome || 'desert', B = biomeOf(m), k = rotKey();
  if (r.rot !== k) { r.rot = k; r.faces = r.tiers.map(t => wallsOf(t.o, t.top, t.h0, t.h1)); }
  S.flat(0); // the rock sits in the ground: a soft dark foot
  c.lineJoin = 'round'; c.strokeStyle = 'rgba(30,20,10,0.10)'; for (const w of [18, 9]) { c.lineWidth = w; c.stroke(r.foot); }
  r.tiers.forEach((t, i) => {
    if (i) { const p = r.tiers[i - 1], h = t.h1 - t.h0; S.flat(t.h0); c.save(); c.clip(p.path); c.fillStyle = 'rgba(30,18,8,0.34)'; for (const f of [1.1, 0.35]) { c.save(); c.translate(sun.x * h * f, sun.y * h * f); c.fill(pathOf(t.o)); c.restore(); } c.restore(); } // the upper shelf's shadow on the lower one
    S.iso(); for (const f of r.faces[i]) drawFace(c, f, pat, sun, B.cliffLit);
    S.flat(t.h1); c.fillStyle = B.rockTop; c.fill(t.path); if (top) { c.fillStyle = top; c.fill(t.path); }
    if (biome === 'grassland') { c.fillStyle = 'rgba(96,104,52,0.22)'; c.fill(t.path); }
    c.fillStyle = biome === 'desert' ? (i ? 'rgba(255,226,178,0.42)' : 'rgba(255,220,170,0.26)') : i ? 'rgba(255,238,205,0.16)' : 'rgba(255,238,205,0.04)'; c.fill(t.path);
    c.strokeStyle = 'rgba(255,240,212,0.38)'; c.lineWidth = 1.6; c.stroke(t.path); // the lip catches the light
  });
}
/** is the ground point hidden behind this rock (looking from the camera)? */
export function behindRock(r: Rock, x: number, y: number) {
  const reach = r.H * 2 + 4, b = r.bb; if (x < b.x0 - reach || x > b.x1 + reach || y < b.y0 - reach || y > b.y1 + reach) return false;
  const d = toCam(); for (let t = 6; t <= reach; t += 9) if (inPoly(r.base, x + d.x * t, y + d.y * t)) return true;
  return false;
}

// ---------- woods: single trees, each standing on its own spot ----------
export interface Tree { x: number; y: number; p: Prop; k: number; flip: boolean }
let treeMap: MapDef | null = null, trees: Tree[] = [], floors: { path: Path2D; bb: ReturnType<typeof box> }[] = [];
export function treesOf(m: MapDef): Tree[] {
  if (treeMap === m) return trees;
  treeMap = m; trees = []; floors = [];
  const biome = m.biome || 'desert', waste = biome === 'wasteland' || LOOKS.has(biome), pine = propsOf(waste ? 'dead' : 'pine'), oak = propsOf(waste ? 'dead' : 'oak'); // wasteland woods are dead trees
  for (const s of obstacles(m, 'trees')) {
    const o = treeOutline(s), bb = box(o), R = seeded(Math.round(bb.x0 * 5 + bb.y0 * 11 + 3)), pines = biome === 'desert' ? 0 : 0.35 + R() * 0.4;
    floors.push({ path: pathOf(o), bb });
    for (const t of treeCrowns(s)) { const set = R() < pines ? pine : oak; trees.push({ x: t.x, y: t.y, p: set[(R() * set.length) | 0], k: Math.min(1.25, 0.62 + t.r / 38) * (0.9 + R() * 0.25), flip: R() < 0.5 }); }
  }
  return trees;
}
export function drawWoodFloor(c: Ctx, m: MapDef, S: Space, shadow: string, sun: Sun) { // leaf litter and the wood's own shade
  treesOf(m); S.flat(0);
  for (const f of floors) if (S.on(f.bb.x0, f.bb.y0, f.bb.x1, f.bb.y1)) { c.lineJoin = 'round'; c.fillStyle = 'rgba(38,40,18,0.5)'; c.fill(f.path); c.strokeStyle = 'rgba(38,40,18,0.18)'; for (const w of [22, 11]) { c.lineWidth = w; c.stroke(f.path); } }
  c.fillStyle = shadow; const one = new Path2D(); // one path for all, so overlapping shadows never darken twice
  for (const t of trees) { const r = t.p.r * t.p.S * t.k * 0.8, h = t.p.h * t.p.S * t.k * 0.6; if (S.on(t.x, t.y, t.x, t.y)) { const x = t.x + sun.x * h, y = t.y + sun.y * h; one.moveTo(x + r, y); one.arc(x, y, r, 0, Math.PI * 2); } }
  c.fill(one);
}

// ---------- ground clutter: tufts, bushes, stones (nothing that looks like it could block a tank) ----------
interface Bit { x: number; y: number; p: Prop; k: number; flip: boolean }
let bitMap: MapDef | null = null, bits: Bit[] = [];
const LOOKS = new Set(['salvage', 'foundry', 'living', 'crystal', 'deepdust']); // campaign terrains: their woods are dead trees too
const CLUTTER: Record<string, [string, number][]> = {
  desert: [['dry', 0.42], ['bush', 0.24], ['rockA', 0.26], ['cactus', 0.08]],
  grassland: [['bush', 0.46], ['dry', 0.34], ['greyA', 0.2]],
  rocky: [['greyA', 0.42], ['greyB', 0.12], ['dry', 0.38], ['dead', 0.08]],
  wasteland: [['greyA', 0.36], ['greyB', 0.18], ['dry', 0.28], ['dead', 0.18]],
  salvage: [['rockA', 0.4], ['rockB', 0.12], ['dry', 0.34], ['dead', 0.14]],
  foundry: [['greyA', 0.62], ['greyB', 0.38]],
  living: [['dry', 0.4], ['dead', 0.24], ['bush', 0.2], ['rockA', 0.16]],
  crystal: [['greyA', 0.6], ['greyB', 0.34], ['dead', 0.06]],
  deepdust: [['dry', 0.44], ['rockA', 0.36], ['dead', 0.2]],
};
export function clutterOf(m: MapDef, G: Grid): Bit[] {
  if (bitMap === m) return bits;
  bitMap = m; bits = []; const R = seeded(m.w * 3 + m.h * 5 + 9), mix = CLUTTER[m.biome || 'desert'] || CLUTTER.desert;
  const near = (l: Pt[], x: number, y: number, r: number) => l.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < r * r);
  const n = Math.round((m.w * m.h) / 30000);
  for (let i = 0; i < n; i++) {
    let x = R() * m.w, y = R() * m.h; const cluster = R() < 0.4 ? 3 : 1;
    for (let j = 0; j < cluster; j++) {
      const a = R() * 6.28; if (j) { x += Math.cos(a) * 26; y += Math.sin(a) * 26; }
      let q = R(), kind = mix[0][0]; for (const [k, w] of mix) { kind = k; if ((q -= w) <= 0) break; }
      const set = propsOf(kind), p = set[(R() * set.length) | 0], flip = R() < 0.5, k = (kind.startsWith('rock') || kind.startsWith('grey') ? 0.45 : 0.75) + R() * 0.35;
      if (!p || G.isBlockedAt(x, y) || x < 20 || y < 20 || x > m.w - 20 || y > m.h - 20) continue;
      if (near(m.starts, x, y, 215) || near(m.sites, x, y, 150) || near(m.towers, x, y, 45) || near(m.crateSpots, x, y, 30)) continue;
      if (G.hgt && (G.hgt[G.cellOf(x, y)] & 15)) continue; // ramps stay clear
      bits.push({ x, y, p, k, flip });
    }
  }
  if (G.hgt) { // fallen stones along the foot of every cliff, a few on its lip, and a rock slide where only soldiers can climb
    buildLand(G); const kinds = (m.biome || 'desert') === 'desert' ? ['rockA', 'rockB'] : ['greyA', 'greyB'], drop = (x: number, y: number, k: number) => { const set = propsOf(kinds[R() < 0.7 ? 0 : 1]), p = set[(R() * set.length) | 0]; if (p && !near(m.towers, x, y, 45) && !near(m.sites, x, y, 90)) bits.push({ x, y, p, k, flip: R() < 0.5 }); };
    for (const b of bands) for (const l of b.loops) l.pts.forEach((p, i) => { if (l.open[i] || l.out[i] < 3) return; const f = l.n[i];
      if (R() < 0.2) { const d = l.out[i] * 1.35 + R() * 12; drop(p.x + f.x * d, p.y + f.y * d, 0.3 + R() * R() * 0.65); }
      if (R() < 0.08) { const d = -8 - R() * 14; drop(p.x + f.x * d, p.y + f.y * d, 0.35 + R() * R() * 0.6); }
      if (l.open[(i + 1) % l.pts.length] || l.open[(i + l.pts.length - 1) % l.pts.length]) for (let k = 0; k < 9; k++) drop(p.x + f.x * (k * 4 - 6) + (R() - 0.5) * 34, p.y + f.y * (k * 4 - 6) + (R() - 0.5) * 34, 0.55 + R() * 0.85); /* a heap of boulders where a wall ends at a ramp */ });
    for (const b of bands) for (const q of b.quads) if (q.scr && R() < 0.3) { const p = bend(G, q.x + R() * q.w, q.y + R() * q.w); drop(p.x, p.y, 0.35 + R() * 0.55); }
  }
  if (waterOf(m)) for (const q of shoreBits) { const set = propsOf(R() < 0.62 ? 'bush' : R() < 0.6 ? 'dry' : m.biome === 'grassland' ? 'greyA' : 'rockA'), p = set[(R() * set.length) | 0]; if (p && !near(m.towers, q.x, q.y, 45)) bits.push({ ...q, p, k: 0.4 + R() * 0.4, flip: R() < 0.5 }); }
  return bits;
}

// ---------- water: one smooth shoreline round every pond and river piece, with moving ripples ----------
interface Water { cv: HTMLCanvasElement; x: number; y: number; w: number; h: number; body: Path2D; shore: Path2D[] }
let shoreBits: Pt[] = []; // spots along the bank for reeds and stones
let waterMap: MapDef | null = null, water: Water | null = null, glints: HTMLCanvasElement | null = null;
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** the still picture of all the water (painted into the ground layer) and its shoreline as paths */
export function waterOf(m: MapDef): Water | null {
  if (waterMap === m) return water;
  waterMap = m; water = null; const ss = obstacles(m, 'water'); if (!ss.length) return null;
  // ponds are blobs; pieces in a row become one stream that wanders and swells; small gaps between pieces become shallow fords
  const P = ss.map(s => s.rect ? { x: s.rect.x + s.rect.w / 2, y: s.rect.y + s.rect.h / 2, hw: s.rect.w / 2, hh: s.rect.h / 2 } : { x: s.circ!.x, y: s.circ!.y, hw: s.circ!.r, hh: s.circ!.r });
  type Link = { ax: number; ay: number; bx: number; by: number; r: number }; const links: Link[] = [], fords: Link[] = [];
  for (let i = 0; i < P.length; i++) for (let j = 0; j < i; j++) {
    const a = P[i], b = P[j], gx = Math.abs(a.x - b.x) - a.hw - b.hw, gy = Math.abs(a.y - b.y) - a.hh - b.hh, round = !ss[i].rect && !ss[j].rect, gap = round ? Math.hypot(a.x - b.x, a.y - b.y) - a.hw - b.hw : Math.max(gx, gy), rr = Math.min(a.hw, a.hh, b.hw, b.hh);
    const l = { ax: a.x, ay: a.y, bx: b.x, by: b.y, r: rr * 0.8 };
    if (gap <= 2 && (round || Math.min(gx, gy) < -40)) links.push(l);
    else if (gap > 2 && gap < 170 && (round || Math.min(gx, gy) < -60) && !m.towers.some(t => Math.abs(t.x - (a.x + b.x) / 2) < 110 && Math.abs(t.y - (a.y + b.y) / 2) < 110)) fords.push({ ...l, r: rr * 0.5 });
  }
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of P) { x0 = Math.min(x0, p.x - p.hw); y0 = Math.min(y0, p.y - p.hh); x1 = Math.max(x1, p.x + p.hw); y1 = Math.max(y1, p.y + p.hh); }
  x0 -= 60; y0 -= 60; x1 += 60; y1 += 60;
  const noise = valueNoise(Math.round(m.w * 11 + m.h * 7 + P[0].x));
  const cap = (l: Link, x: number, y: number) => { const dx = l.bx - l.ax, dy = l.by - l.ay, t = Math.max(0, Math.min(1, ((x - l.ax) * dx + (y - l.ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - l.ax - dx * t, y - l.ay - dy * t) - l.r; };
  const inChain = P.map((_, i) => links.some(l => (l.ax === P[i].x && l.ay === P[i].y) || (l.bx === P[i].x && l.by === P[i].y)));
  // signed distance to the shore (minus = in the water); the whole picture is bent by slow noise, so no edge stays straight
  const field = (X: number, Y: number) => {
    const x = X + noise(X / 105, Y / 105) * 62 + noise(X / 38 + 9, Y / 38) * 17, y = Y + noise(X / 105 + 31, Y / 105 + 17) * 62 + noise(X / 38, Y / 38 + 23) * 17, swell = noise(X / 150 + 50, Y / 150) * 34 + noise(X / 17, Y / 17 + 40) * 5;
    let d = 1e9, f = 1e9; const join = (e: number) => { const k = Math.max(0, 1 - Math.abs(d - e) / 40); d = Math.min(d, e) - k * k * 10; };
    for (let i = 0; i < P.length; i++) { const p = P[i], px = Math.abs(x - p.x), py = Math.abs(y - p.y); if (px > p.hw + 90 || py > p.hh + 90) continue;
      const r = Math.min(p.hw, p.hh) * 0.92, qx = px - p.hw + r, qy = py - p.hh + r; join(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r + (inChain[i] && !ss[i].rect ? r * 0.17 : -3)); }
    for (const l of links) { const e = cap(l, x, y); if (e < 90) join(e); }
    for (const l of fords) f = Math.min(f, cap(l, x, y));
    return [d + swell, f + swell * 0.5];
  };
  const Q = 3, W = Math.ceil((x1 - x0) / Q), H = Math.ceil((y1 - y0) / Q), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!, im = c.createImageData(W, H), px = im.data, B = biomeOf(m), deep = rgb(B.waterDeep), mid = rgb(B.water), bank = rgb(B.bank);
  const shallow = mid.map((v, i) => v * 0.45 + [150, 172, 150][i] * 0.55), D = new Float32Array(W * H), pebble = [150, 140, 116];
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [d, f] = field(x0 + x * Q, y0 + y * Q); D[y * W + x] = d; if (d > 26 && f > 14) continue;
    let col: number[], a = 1;
    if (d > -4 && f < 14 && f < d) { // a ford: ankle-deep water over pebbles
      const st = noise((x0 + x * Q) / 6, (y0 + y * Q) / 6), wet = Math.max(0, Math.min(1, -f / 16)); col = mix(mix(bank, pebble, 0.5).map(v => v * (0.86 + st * 0.55)), shallow, wet * 0.72); a = Math.max(0, Math.min(1, (14 - f) / 16)) * 0.88;
    } else if (d > 0) { col = mix(bank.map(v => v * 0.62), bank, Math.min(1, d / 14)); a = d < 5 ? 0.95 : Math.max(0, 1 - (d - 5) / 21) * 0.85; } // wet earth drying outward
    else if (d > -9) col = mix(bank.map(v => v * 0.7), shallow, Math.min(1, -d / 9));
    else if (d > -34) col = mix(shallow, mid, (-d - 9) / 25);
    else col = mix(mid, deep, Math.min(1, (-d - 34) / 45));
    const o = (y * W + x) * 4; px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2]; px[o + 3] = a * 255;
  }
  c.putImageData(im, 0, 0);
  // contour lines of the shore at a few depths: little waves run along them
  const G = 4, line = (lv: number) => { const p = new Path2D(), at = (x: number, y: number) => D[y * W + x] - lv;
    for (let y = 0; y + G < H; y += G) for (let x = 0; x + G < W; x += G) {
      const v = [at(x, y), at(x + G, y), at(x + G, y + G), at(x, y + G)], cr: number[][] = [], C = [[0, 0], [G, 0], [G, G], [0, G]];
      for (let i = 0; i < 4; i++) { const a = v[i], b = v[(i + 1) % 4]; if ((a < 0) !== (b < 0)) { const t = a / (a - b), A = C[i], E = C[(i + 1) % 4]; cr.push([x0 + (x + A[0] + (E[0] - A[0]) * t) * Q, y0 + (y + A[1] + (E[1] - A[1]) * t) * Q]); } }
      if (cr.length >= 2) { p.moveTo(cr[0][0], cr[0][1]); p.lineTo(cr[1][0], cr[1][1]); }
    } return p; };
  // the open water as thin strips (ripples and pads are kept inside it)
  const body = new Path2D(); for (let y = 0; y < H; y += 5) for (let x = 0; x < W; x++) if (D[y * W + x] < -10) { const a = x; while (x < W && D[y * W + x] < -10) x++; body.rect(x0 + a * Q, y0 + (y - 2) * Q, (x - a) * Q, Q * 5); }
  const LR = seeded(W * 31 + H), lily = (m.biome === 'grassland'); // floating leaves in the quiet edges, and reeds and stones along the bank
  shoreBits = []; for (let i = 0; i < W * H / 260; i++) { const x = Math.floor(LR() * W), y = Math.floor(LR() * H), d = D[y * W + x], big = noise(x / 14, y / 14 + 70) > 0.06;
    if (d > 3 && d < 15 && LR() < 0.8) shoreBits.push({ x: x0 + x * Q, y: y0 + y * Q });
    else if (lily && big && d < -9 && d > -30) for (let k = 0; k < 5; k++) { const u = x + (LR() - 0.5) * 11, w = y + (LR() - 0.5) * 11, r = 0.9 + LR() * 1.2; if ((D[Math.round(w) * W + Math.round(u)] || 0) > -8) continue; c.fillStyle = 'rgba(20,34,20,0.35)'; c.beginPath(); c.arc(u + 0.5, w + 0.6, r, 0, 7); c.fill(); const g = LR() * 5; c.fillStyle = LR() < 0.5 ? '#5f7f3c' : '#4c6c36'; c.beginPath(); c.moveTo(u, w); c.arc(u, w, r, g, g + 5.6); c.fill(); if (LR() < 0.12) { c.fillStyle = '#efe4ec'; c.beginPath(); c.arc(u, w, 0.55, 0, 7); c.fill(); } } }
  water = { cv, x: x0, y: y0, w: W * Q, h: H * Q, body, shore: [-3, -9, -15].map(line) };
  return water;
}
function glintTile() { // pale ripple lines, tileable
  if (glints) return glints;
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N; const c = cv.getContext('2d')!, R = seeded(77); c.lineCap = 'round';
  for (let i = 0; i < 90; i++) { const x = R() * N, y = R() * N, l = 8 + R() * 22, h = 1.5 + R() * 3; c.strokeStyle = `rgba(235,246,240,${0.12 + R() * 0.3})`; c.lineWidth = 0.8 + R() * 1.4;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { c.beginPath(); c.moveTo(x + ox - l / 2, y + oy); c.quadraticCurveTo(x + ox, y + oy - h, x + ox + l / 2, y + oy); c.stroke(); } }
  return glints = cv;
}
const wpat = new WeakMap<Ctx, CanvasPattern>();
/** the moving part: ripples sliding across and wavelets coming in to the shore. Ground transform. */
export function drawWater(c: Ctx, m: MapDef, time: number, light: number, x0: number, y0: number, x1: number, y1: number) { // x0..y1 = the part of the map on screen
  const w = waterOf(m); if (!w || w.x > x1 || w.y > y1 || w.x + w.w < x0 || w.y + w.h < y0) return;
  let p = wpat.get(c); if (!p) wpat.set(c, p = c.createPattern(glintTile(), 'repeat')!);
  c.fillStyle = p;
  for (const [k, vx, vy, a] of [[0.7, 4.4, 2.6, 0.8]]) { p.setTransform(new DOMMatrix([k, 0, 0, k, time * vx, time * vy + Math.sin(time * 0.7 + k * 9) * 2])); c.globalAlpha = a * light; c.fill(w.body); }
  c.strokeStyle = '#eef6ee'; c.lineCap = 'round'; const n = w.shore.length;
  w.shore.forEach((s, i) => { const f = (time * 0.32 + i / n) % 1; c.globalAlpha = (i ? 0.34 * Math.sin(f * Math.PI) ** 2 : 0.3) * light; c.lineWidth = i ? 1.6 : 2; c.stroke(s); });
  c.globalAlpha = 1; c.lineCap = 'butt';
}

// ---------- the land beyond the map's edge: the same ground, falling away into haze ----------
export function drawBeyond(c: Ctx, m: MapDef, pat: CanvasPattern | null, vx0: number, vy0: number, vx1: number, vy1: number) {
  if (vx0 >= 0 && vy0 >= 0 && vx1 <= m.w && vy1 <= m.h) return;
  const D = 620, B = biomeOf(m); c.fillStyle = pat || B.base;
  for (const [x, y, w, h] of [[-D, -D, D, m.h + D * 2], [m.w, -D, D, m.h + D * 2], [0, -D, m.w, D], [0, m.h, m.w, D]]) if (x < vx1 && x + w > vx0 && y < vy1 && y + h > vy0) c.fillRect(x, y, w, h);
  const [r, g, b] = rgb(VOID[m.biome || 'desert'] || VOID.desert), col = (a: number) => `rgba(${r},${g},${b},${a})`;
  for (const [x, y, w, h, gx0, gy0, gx1, gy1] of [[-D, -D, D, m.h + D * 2, 0, 0, -D, 0], [m.w, -D, D, m.h + D * 2, m.w, 0, m.w + D, 0], [0, -D, m.w, D, 0, 0, 0, -D], [0, m.h, m.w, D, 0, m.h, 0, m.h + D]]) {
    const gr = c.createLinearGradient(gx0, gy0, gx1, gy1); gr.addColorStop(0, col(0.42)); gr.addColorStop(0.35, col(0.68)); gr.addColorStop(0.8, col(0.97)); gr.addColorStop(1, col(1)); c.fillStyle = gr; c.fillRect(x, y, w, h);
  }
  // corners: the side strips fade sideways only, so fade their far ends too
  for (const [y, y1] of [[0, -D], [m.h, m.h + D]]) for (const x of [-D, m.w]) { const gr = c.createLinearGradient(0, y, 0, y1); gr.addColorStop(0, col(0)); gr.addColorStop(0.8, col(0.95)); gr.addColorStop(1, col(1)); c.fillStyle = gr; c.fillRect(x, Math.min(y, y1), D, D); }
}
export const VOID: Record<string, string> = { desert: '#3f3222', grassland: '#262d1c', rocky: '#2a2b2c', wasteland: '#231f1c', salvage: '#2c211a', foundry: '#1c1d20', living: '#2a2024', crystal: '#262c36', deepdust: '#2f2c25' };

// ---------- Elevated maps: plateaus with natural cliffs, and smooth ramps ----------
interface Quad { x: number; y: number; w: number; path: Path2D; a: number; b: number; c: number; d: number; worn: number; scr: boolean }
interface Loop { pts: Pt[]; open: boolean[]; n: Pt[]; out: number[]; mid: number[] } // n = outward direction, out = how far the scree reaches at the foot, mid = height of the ledge (0..1)
// // open: no wall on the piece from i to i + 1 (a ramp joins there)
interface Band { top: Path2D; loops: Loop[]; rim: Path2D; quads: Quad[]; sides: { a: Pt; b: Pt; nx: number; ny: number; b0: number; b1: number; t0: number; t1: number }[];
  rot: number; walls: Face[]; back: (Quad | Face)[]; front: (Quad | Face)[]; pic: Pic | null; all: Box }
const WORN: Record<string, string> = { desert: 'rgba(104,64,28,0.24)', grassland: 'rgba(190,158,98,0.4)', rocky: 'rgba(214,192,150,0.36)', wasteland: 'rgba(170,158,140,0.34)', salvage: 'rgba(170,140,104,0.34)', foundry: 'rgba(160,160,164,0.3)', living: 'rgba(176,150,130,0.34)', crystal: 'rgba(214,228,240,0.34)', deepdust: 'rgba(190,176,146,0.36)' };
let LG: Grid | null = null, bands: Band[] = [], landNoise = valueNoise(1);
// the map's cells are square; everything drawn of the high ground goes through this same slow bend, so edges wander but still meet
function bend(G: Grid, x: number, y: number): Pt {
  const f = (v: number, max: number, d: number) => (v <= 0 || v >= max ? v : Math.max(1, Math.min(max - 1, v + d))), a = landNoise(x / 170, y / 170), b = landNoise(x / 170 + 33, y / 170 + 21), c = landNoise(x / 58 + 11, y / 58), e = landNoise(x / 58, y / 58 + 47);
  return { x: f(x, G.cols * CELL, a * 58 + c * 30), y: f(y, G.rows * CELL, b * 58 + e * 30) };
}
function loopsOf(G: Grid, L: number): Loop[] {
  const H = G.hgt!, C = G.cols, Rw = G.rows, inn = (x: number, y: number) => x >= 0 && y >= 0 && x < C && y < Rw && H[y * C + x] >= L * LEVEL;
  // boundary edges with the high side on the left, keyed by their start corner
  type E = { x0: number; y0: number; x1: number; y1: number; fixed: boolean; open: boolean; used: boolean };
  const from = new Map<number, E[]>(), key = (x: number, y: number) => y * (C + 1) + x, all: E[] = [];
  for (let y = 0; y < Rw; y++) for (let x = 0; x < C; x++) if (inn(x, y)) for (const [dx, dy, x0, y0, x1, y1] of [[0, -1, 1, 0, 0, 0], [-1, 0, 0, 0, 0, 1], [0, 1, 0, 1, 1, 1], [1, 0, 1, 1, 1, 0]]) {
    const nx = x + dx, ny = y + dy; if (inn(nx, ny)) continue;
    const out = nx < 0 || ny < 0 || nx >= C || ny >= Rw, ramp = !out && (H[ny * C + nx] & 15) !== 0;
    const e: E = { x0: x + x0, y0: y + y0, x1: x + x1, y1: y + y1, fixed: out || ramp, open: ramp && G.edgeOK(y * C + x, ny * C + nx), used: false };
    all.push(e); const k = key(e.x0, e.y0); let l = from.get(k); if (!l) from.set(k, l = []); l.push(e);
  }
  const loops: Loop[] = [];
  for (const s of all) {
    if (s.used) continue;
    const es: E[] = []; let e = s;
    while (!e.used) { e.used = true; es.push(e); const nx = (from.get(key(e.x1, e.y1)) || []).filter(q => !q.used); if (!nx.length) break;
      const dx = e.x1 - e.x0, dy = e.y1 - e.y0; nx.sort((a, b) => (dx * (b.y1 - b.y0) - dy * (b.x1 - b.x0)) - (dx * (a.y1 - a.y0) - dy * (a.x1 - a.x0))); e = nx[nx.length - 1]; }
    // four points per cell side, softened into a natural line; points that meet a ramp or the map edge stay on the cell line before the bend
    let pts: Pt[] = []; const pin: boolean[] = [], open: boolean[] = [];
    es.forEach((q, i) => { const pr = es[(i + es.length - 1) % es.length]; for (let k = 0; k < 4; k++) { pts.push({ x: (q.x0 + (q.x1 - q.x0) * k / 4) * CELL, y: (q.y0 + (q.y1 - q.y0) * k / 4) * CELL }); pin.push(q.fixed || (!k && pr.fixed)); open.push(q.open); } });
    const n = pts.length;
    for (let k = 0; k < 22; k++) pts = pts.map((p, i) => { if (pin[i]) return p; const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]; return { x: a.x * 0.25 + p.x * 0.5 + b.x * 0.25, y: a.y * 0.25 + p.y * 0.5 + b.y * 0.25 }; });
    pts = pts.map((p, i) => { const q = bend(G, p.x, p.y); return pin[i] ? q : { x: q.x + landNoise(p.x / 17, p.y / 17) * 9, y: q.y + landNoise(p.x / 17 + 5, p.y / 17 + 9) * 9 }; });
    const nr = pts.map((_, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, D = Math.hypot(dx, dy) || 1; return { x: -dy / D, y: dx / D }; });
    const near = (i: number) => { for (let k = 0; k < 5; k++) if (pin[(i + k) % n] || pin[(i + n - k) % n]) return k / 5; return 1; };
    const out = pts.map((p, i) => near(i) * Math.max(4, 15 + landNoise(p.x / 46, p.y / 46 + 80) * 30)), mid = pts.map(p => 0.42 + landNoise(p.x / 64 + 70, p.y / 64) * 0.5);
    loops.push({ pts, open, n: nr, out, mid });
  }
  return loops;
}
function buildLand(G: Grid) {
  if (LG === G) return; LG = G; bands = []; landNoise = valueNoise(G.cols * 131 + G.rows * 17 + G.map.name.length);
  const H = G.hgt!, C = G.cols, Rw = G.rows; let hi = 0; for (const h of H) hi = Math.max(hi, h);
  for (let L = 1; L <= Math.ceil(hi / LEVEL); L++) {
    const loops = loopsOf(G, L), top = new Path2D(), rim = new Path2D();
    for (const l of loops) { l.pts.forEach((p, i) => (i ? top.lineTo(p.x, p.y) : top.moveTo(p.x, p.y))); top.closePath();
      l.pts.forEach((p, i) => { if (l.open[i]) return; const q = l.pts[(i + 1) % l.pts.length]; rim.moveTo(p.x, p.y); rim.lineTo(q.x, q.y); }); }
    bands.push({ top, rim, loops, quads: [], sides: [], rot: 1e9, walls: [], back: [], front: [], pic: null, all: { x: 0, y: 0, w: 0, h: 0 } });
  }
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= C || y >= Rw ? -1 : H[y * C + x]), h2 = CELL / 4, e = 0.01;
  for (let y = 0; y < Rw; y++) for (let x = 0; x < C; x++) {
    const i = y * C + x, h = H[i], ramp = (h & 15) !== 0; let near = ramp, band = Math.ceil(h / LEVEL);
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const n = at(x + ox, y + oy); if (n >= 0 && (n & 15) && Math.abs(n - h) <= 6) { near = true; band = Math.max(band, Math.ceil(n / LEVEL)); } }
    if (!near || !band) continue;
    const B = bands[band - 1], scr = ramp && G.blocked[i] === 1 && G.blockedInf[i] === 0;
    for (let k = 0; k < 16; k++) { // the slope, in small tiles: tilted planes through the exact heights units stand at, their corners bent like the cliffs
      const X = x * CELL + (k & 3) * h2, Y = y * CELL + (k >> 2) * h2, z = (a: number, b: number) => G.liftAt(X + (a ? h2 - e : e), Y + (b ? h2 - e : e)) * (HL / LEVEL);
      const z00 = z(0, 0), z10 = z(1, 0), z01 = z(0, 1), z11 = z(1, 1), gx = (z10 - z00 + z11 - z01) / 2 / h2, gy = (z01 - z00 + z11 - z10) / 2 / h2;
      if (!ramp && Math.abs(gx) + Math.abs(gy) < 0.004) continue;
      const C4 = [bend(G, X, Y), bend(G, X + h2, Y), bend(G, X + h2, Y + h2), bend(G, X, Y + h2)], mx = (C4[0].x + C4[2].x) / 2, my = (C4[0].y + C4[2].y) / 2;
      const o = C4.map(p => { const dx = p.x - mx, dy = p.y - my, D = Math.hypot(dx, dy) || 1; return { x: p.x + dx / D * 0.7, y: p.y + dy / D * 0.7 }; }); // a hair larger, so no seams show
      const mid = (z00 + z10 + z01 + z11) / 4; B.quads.push({ x: X, y: Y, w: h2, path: pathOf(o), a: mid - gx * mx - gy * my, b: gx, c: gy, d: 0, worn: 0, scr });
    }
    if (!ramp) continue;
    for (const [dx, dy, x0, y0, x1, y1] of [[0, -1, 1, 0, 0, 0], [-1, 0, 0, 0, 0, 1], [0, 1, 0, 1, 1, 1], [1, 0, 1, 1, 1, 0]]) { // open flanks of the ramp
      const n = at(x + dx, y + dy); if (n >= 0 && (n >= h || G.edgeOK(i, (y + dy) * C + x + dx))) continue;
      const P = (a: number, b: number, inside: boolean) => { const s = inside ? -e : e; return G.liftAt((x + a) * CELL + (dx ? dx * s : a ? -e : e), (y + b) * CELL + (dy ? dy * s : b ? -e : e)) * (HL / LEVEL); };
      const low = Math.max(0, n) * (HL / LEVEL); B.sides.push({ a: bend(G, (x + x0) * CELL, (y + y0) * CELL), b: bend(G, (x + x1) * CELL, (y + y1) * CELL), nx: dx, ny: dy, b0: low, b1: low, t0: P(x0, y0, true), t1: P(x1, y1, true) });
    }
  }
  // the worn track up a ramp is strongest in the middle of the slope and fades out toward its sides
  for (const B of bands) { const m = new Map<number, number>(), id = (q: Quad, a: number, b: number) => (Math.round(q.y / h2) + b) * 9999 + Math.round(q.x / h2) + a;
    for (const q of B.quads) m.set(id(q, 0, 0), Math.max(0, Math.min(1, (Math.hypot(q.b, q.c) - 0.02) / 0.06)));
    for (const q of B.quads) { let t = 0, n = 0; for (let b = -5; b <= 5; b++) for (let a = -5; a <= 5; a++) if (a * a + b * b < 28) { n++; t += m.get(id(q, a, b)) || 0; } q.worn = Math.min(1, Math.max(0, t / n - 0.46 + landNoise(q.x / 40, q.y / 40) * 0.25) * 2.2); } }
}
/** level (1, 2) of the high ground that hides this ground point from the camera, or 0 */
export function hiddenBy(G: Grid, x: number, y: number) {
  const z = G.liftAt(x, y), d = toCam(); let best = 0;
  for (let t = 14; t <= 2 * HL * 2; t += 13) {
    const X = x + d.x * t, Y = y + d.y * t; if (X < 0 || Y < 0 || X >= G.map.w || Y >= G.map.h) break;
    const h = G.hgt![G.cellOf(X, Y)]; if ((h - z) * (HL / LEVEL) > t * 0.5 + 4 && h - z > 6) best = Math.max(best, Math.ceil(h / LEVEL));
  }
  return best;
}
/** draws all high ground, lowest band first. between(L) runs just before band L: things hidden behind it go there. */
export function drawLand(c: Ctx, G: Grid, m: MapDef, S: Space, sun: Sun, shadow: string, over: CanvasPattern | null, view: Box, marks: number, between: (L: number) => void) {
  buildLand(G);
  const biome = m.biome || 'desert', B = biomeOf(m), pat = terrainPattern(c, biome, 'ground') || B.base, k = rotKey();
  const main = c, live = S, cliffP = terrainPattern(c, biome, 'cliff'), rock = topPat(c, biome), sl = Math.hypot(sun.x, sun.y) || 1;
  const isFace = (f: Quad | Face): f is Face => 'nx' in f;
  bands.forEach((b, bi) => {
    const L = bi + 1, z = L * HL, z0 = bi * HL;
    if (b.rot !== k) {
      b.rot = k; b.walls = []; b.back = []; b.front = [];
      for (const l of b.loops) { // the high side is on the left of every piece, so outward is to the right of travel
        let u = 0; const n = l.pts.length;
        for (let i = 0; i < n; i++) { const p = l.pts[i], q = l.pts[(i + 1) % n], dx = q.x - p.x, dy = q.y - p.y, D = Math.hypot(dx, dy) || 1;
          if (!l.open[i]) { // scree at the foot, a ledge part-way up, then the sheer wall
            const j = (i + 1) % n, off = (k: number, m: number): Pt => ({ x: l.pts[k].x + l.n[k].x * l.out[k] * m, y: l.pts[k].y + l.n[k].y * l.out[k] * m }), h = (k: number, f: number) => z0 + HL * l.mid[k] * f, nx = -dy / D, ny = dx / D;
            const put = (a: Pt, bb: Pt, b0: number, b1: number, t0: number, t1: number, at: Pt, bt: Pt, tone: number) => { const f = face(a, bb, nx, ny, b0, b1, t0, t1, u + tone * 60, at, bt); if (f) { f.tone = tone; f.d = proj((p.x + q.x) / 2, (p.y + q.y) / 2).y + (tone === 2 ? 0 : 0.5 + tone); b.walls.push(f); } };
            put(p, q, h(i, 0.8), h(j, 0.8), z, z, p, q, 2);
            put(off(i, 0.62), off(j, 0.62), h(i, 0.35), h(j, 0.35), h(i, 1), h(j, 1), off(i, 0.3), off(j, 0.3), 0);
            put(off(i, 0.3), off(j, 0.3), h(i, 1), h(j, 1), h(i, 1) + 1, h(j, 1) + 1, p, q, 3);
            put(off(i, 1.35), off(j, 1.35), z0, z0, h(i, 0.42), h(j, 0.42), off(i, 0.6), off(j, 0.6), 1); }
          u += D; }
      }
      b.walls.sort((p, q) => p.d - q.d);
      const d = toCam(), hid = (x: number, y: number) => { for (const t of [30, 60, 90]) { const X = x + d.x * t, Y = y + d.y * t; if (X > 0 && Y > 0 && X < m.w && Y < m.h && G.hgt![G.cellOf(X, Y)] >= L * LEVEL) return true; } return false; };
      for (const q of b.quads) { const x = q.x + q.w / 2, y = q.y + q.w / 2; q.d = proj(x, y).y; (hid(x, y) ? b.back : b.front).push(q); }
      for (const s of b.sides) { const x = (s.a.x + s.b.x) / 2, y = (s.a.y + s.b.y) / 2, f = face(s.a, s.b, s.nx, s.ny, s.b0, s.b1, s.t0, s.t1, s.a.x + s.a.y); if (f) { f.d += 1; (hid(x + s.nx * 10, y + s.ny * 10) ? b.back : b.front).push(f); } }
      const by = (p: Quad | Face, q: Quad | Face) => p.d - q.d; b.back.sort(by); b.front.sort(by);
      const pts = b.loops.flatMap(l => l.pts); for (const q of b.quads) pts.push({ x: q.x, y: q.y }, { x: q.x + q.w, y: q.y + q.w }, { x: q.x + q.w, y: q.y }, { x: q.x, y: q.y + q.w }); for (const l of b.loops) for (const p of l.pts) pts.push({ x: p.x + 90, y: p.y + 90 }, { x: p.x - 90, y: p.y - 90 }); // room for long shadows
      b.all = sheetBox(pts, z, 16);
    }
    between(L);
    const paint = (c: Ctx, S: Space) => {
    // the cliff's shadow on the ground below (only pieces facing away from the sun throw one)
    S.flat(z0); c.fillStyle = shadow; const sh = new Path2D(), sx = sun.x * HL * 1.15, sy = sun.y * HL * 1.15;
    for (const l of b.loops) l.pts.forEach((p, i) => { if (l.open[i]) return; const q = l.pts[(i + 1) % l.pts.length]; if ((p.y - q.y) * sx + (q.x - p.x) * sy <= 0 || !S.on(Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y))) return;
      sh.moveTo(p.x, p.y); sh.lineTo(p.x + sx, p.y + sy); sh.lineTo(q.x + sx, q.y + sy); sh.lineTo(q.x, q.y); sh.closePath(); });
    c.fill(sh);
    c.lineJoin = 'round'; c.strokeStyle = 'rgba(30,20,10,0.09)'; for (const w of [26, 12]) { c.lineWidth = w; c.stroke(b.rim); } // soft dark foot
    const slope = (list: (Quad | Face)[]) => {
      S.flat(0); const t = c.getTransform();
      for (const q of list) {
        if (isFace(q)) { S.iso(); drawFace(c, q, cliffP, sun, B.cliffLit); continue; }
        if (!S.on(q.x, q.y, q.x + q.w, q.y + q.w)) continue;
        const s = S.k; c.setTransform(t.a, t.b - q.b * s, t.c, t.d - q.c * s, t.e, t.f - q.a * s);
        const lum = (q.b * sun.x + q.c * sun.y) / sl * (0.35 + 0.65 * q.worn); // + = the slope climbs away from the sun side, so it lies in shade
        const fill = (f: string | CanvasPattern) => { c.fillStyle = f; c.fill(q.path); };
        fill(pat); if (over) fill(over);
        if (q.scr && rock) { c.globalAlpha = biome === 'grassland' ? 0.4 : 0.6; fill(rock); c.globalAlpha = 1; }
        const hz = (q.a + q.b * (q.x + q.w / 2) + q.c * (q.y + q.w / 2)) / HL; if (hz > 0.05) fill(`rgba(255,246,222,${(0.07 * hz).toFixed(3)})`);
        if (q.worn > 0.02) { c.globalAlpha = q.worn; fill(WORN[biome] || WORN.desert); c.globalAlpha = 1; } // a worn way up, so ramps are easy to spot
        if (Math.abs(lum) > 0.02) fill(lum < 0 ? `rgba(255,240,205,${Math.min(0.12, -lum * 0.3).toFixed(3)})` : `rgba(40,26,14,${Math.min(0.2, lum * 0.45).toFixed(3)})`);
      }
    };
    slope(b.back);
    S.flat(z); c.fillStyle = pat; c.fill(b.top, 'evenodd'); if (over) { c.fillStyle = over; c.fill(b.top, 'evenodd'); }
    if (rock && biome !== 'grassland') { c.save(); c.clip(b.top, 'evenodd'); c.strokeStyle = rock; for (const w of [70, 48, 28, 14]) { c.globalAlpha = 0.13; c.lineWidth = w; c.stroke(b.rim); } c.restore(); } // bare rock along the edges
    c.fillStyle = `rgba(255,246,222,${0.07 * L})`; c.fill(b.top, 'evenodd');
    c.strokeStyle = 'rgba(30,20,10,0.3)'; c.lineWidth = 6; c.stroke(b.rim); c.strokeStyle = 'rgba(255,240,212,0.62)'; c.lineWidth = 2.4; c.stroke(b.rim); // a clear edge, also where the drop faces away
    S.iso(); for (const f of b.walls) { drawFace(c, f, cliffP, sun, B.cliffLit); if (f.tone === 1) { c.globalAlpha = 0.5; c.fillStyle = B.base; c.fill(f.path); c.globalAlpha = 1; } else if (f.tone === 3) { c.fillStyle = 'rgba(255,240,212,0.1)'; c.fill(f.path); } }
    slope(b.front);
    };
    // new craters and tracks reach the high ground's picture every few seconds
    const mk = b.pic && b.pic.t > performance.now() - 4000 ? b.pic.look.split('|')[1] : String(marks);
    const p = picture(main, live, b.pic, b.all, view, lookOf(sun, biome) + '|' + mk, paint);
    if (p) b.pic = p; else paint(main, live);
  });
}
