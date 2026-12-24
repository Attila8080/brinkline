// Draws the pre-rendered 3D models (units and buildings) from their sprite sheets.
// Iso view: picks the frame of the 32 rendered directions that matches the heading as seen by the
// (possibly turned) camera and draws it upright on screen. Top-down view: one frame turned in place.
// Turrets are a separate sheet laid over the hull at the turret pivot, so guns aim on their own.
// Magenta in the art is repainted in the owner's colour, one frame at a time, the first time it is needed.

import { VIEW } from './game';
import { Assets } from './assets';
import { PCOL, PCLAN, UNITS, Side } from './data';
import { MODELS, PROPS, Prop } from './models-data';
import { hasLive, fetchLive, liveCell, prepare, Want } from './live3d';

export { MODELS, PROPS };
const N = 32, STEP = (Math.PI * 2) / N;
const NEUTRAL: [number, number, number] = [185, 185, 173];
const ELEV_COS = Math.cos(Math.PI / 6); // render camera looks down 30 degrees (VIEW.tilt 0.5)

// the model a unit is drawn with: its owner's clan's own one, once that is loaded
export function skinOf(key: string, owner: number) {
  const c = PCLAN[owner]; if (!c || c === 'veil' || !UNITS[key]?.clan) return key;
  const k = c + '_' + key; return MODELS[k] && Assets.getSprite(k) && Assets.getSprite(k + '_top') ? k : key;
}
export function hasModel(key: string) { const m = MODELS[key]; return !!m && !!Assets.getSprite(key); }

// ---------- buildings per side ----------
// The Ashen, the Drift and the Recast have buildings of their own, <look>_<building>; the US and China share the plain ones. The Drift's
// look is their player's clan.
const lookOf = (side: Side | undefined, owner: number) => (side === 'ashen' ? 'ash' : side === 'android' ? 'an' : side === 'drift' ? PCLAN[owner] || 'veil' : '');
const fetched = new Set<string>();
// the model for a building put up by player `maker`. ready: false while its sheets are on their way
export function bldModel(kind: string, side: Side | undefined, maker: number): { key: string; ready: boolean } {
  const look = lookOf(side, maker), key = look + '_' + kind; if (!look || !MODELS[key]) return { key: kind, ready: true };
  if (!fetched.has(look)) { fetched.add(look); Assets.loadClan(look); fetchLive(look); }
  const img = Assets.sprites[key]; if (!img || (img.complete && !img.naturalWidth)) return { key: kind, ready: true }; // not there: the plain one
  return { key, ready: img.complete };
}

function hexRgb(h: string): [number, number, number] {
  const v = h.replace('#', ''); const f = v.length === 3 ? v.split('').map(c => c + c).join('') : v;
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
}

// frame cache: sheet + owner colour + frame cell -> canvas with team colour painted in
const cache = new Map<string, HTMLCanvasElement | null>();
let cached = 0;
function frame(sheet: string, owner: number, col: number, row: number, px: number, char = false): CanvasImageSource | null {
  const img = Assets.getSprite(sheet); if (!img) return null;
  if (Assets.sprites[sheet + '_team'] && !Assets.getSprite(sheet + '_team')) return null; // mask still loading
  const colr = owner >= 0 && PCOL[owner] ? PCOL[owner] : 'n';
  const k = (char ? '!' : '') + sheet + '|' + colr + '|' + col + '|' + row;
  let c = cache.get(k);
  if (c === undefined) {
    if (cached > 6000) { cache.clear(); cached = 0; } // safety valve; frames are re-made on demand
    c = document.createElement('canvas'); c.width = px; c.height = px;
    const x = c.getContext('2d')!; x.drawImage(img, col * px, row * px, px, px, 0, 0, px, px);
    const mask = Assets.getSprite(sheet + '_team');
    if (mask) { // team areas are grey in the art; the mask, filled with the player colour, is multiplied over them
      const t = document.createElement('canvas'); t.width = px; t.height = px; const tx = t.getContext('2d')!;
      tx.drawImage(mask, col * px, row * px, px, px, 0, 0, px, px);
      tx.globalCompositeOperation = 'source-in'; const [r, g, b] = colr === 'n' ? NEUTRAL : hexRgb(colr); tx.fillStyle = `rgb(${r},${g},${b})`; tx.fillRect(0, 0, px, px);
      x.globalCompositeOperation = 'multiply'; x.drawImage(t, 0, 0); x.globalCompositeOperation = 'source-over';
    } else try { paintTeam(x, px, colr === 'n' ? NEUTRAL : hexRgb(colr)); } catch { /* file:// pages can't read pixels: plain art still works */ }
    if (char) { x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(20,16,13,0.8)'; x.fillRect(0, 0, px, px); x.globalCompositeOperation = 'source-over'; } // burnt out
    cache.set(k, c); cached++;
  }
  return c;
}
// magenta -> team colour, keeping the light and dark of the original paint (same rule as assets.ts)
function paintTeam(x: CanvasRenderingContext2D, px: number, [tr, tg, tb]: [number, number, number]) {
  const im = x.getImageData(0, 0, px, px), d = im.data; let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx < 40) continue;
    const sat = (mx - mn) / mx;
    if (g === mn && sat > 0.35 && Math.abs(r - b) < mx * 0.35) {
      const m = Math.min(1, (sat - 0.35) / 0.25) * (mx / 255), k = Math.min(1, m * 1.6), v = Math.max(r, b) / 255;
      d[i] = r * (1 - k) + tr * v * k; d[i + 1] = g * (1 - k) + tg * v * k; d[i + 2] = b * (1 - k) + tb * v * k; n++;
    }
  }
  if (n) x.putImageData(im, 0, 0);
}

const dirOf = (a: number) => ((Math.round(a / STEP) % N) + N) % N;

export interface ModelDraw { ang: number; tur?: number; lift?: number; pose?: number; flash?: number; scale?: number;
  char?: boolean; // burnt-out wreck: the same art, charred
  seed?: number; // sets the rhythm of the glints (Shards), so two units never flash together
  walk?: number; // step of a walking machine's walk (only models with a _walk sheet); leave out when it stands still
  rise?: number } // 0..1: only the lower part has been built so far

// While the camera swings, the two nearest rendered angles are blended so the art turns smoothly instead of stepping.
function blend(a: number) {
  const f = a / STEP, d = ((Math.floor(f) % N) + N) % N, k = f - Math.floor(f);
  return VIEW.turning && k > 0.06 && k < 0.94 ? { d, d1: (d + 1) % N, k } : { d: dirOf(a), d1: -1, k: 0 };
}

// The Shards glitter like cut diamonds: small stars flash at the brightest facets, on their own rhythm and quicker as the thing turns.
let stars: HTMLCanvasElement[] | null = null; // drawn on first use
const makeStars = () => ['190,225,255', '225,205,255', '255,236,200'].map(rgb => { // white fire with a cold, violet or golden edge
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; x.translate(32, 32);
  const h = x.createRadialGradient(0, 0, 0, 0, 0, 20); h.addColorStop(0, `rgba(${rgb},0.9)`); h.addColorStop(0.3, `rgba(${rgb},0.35)`); h.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = h; x.fillRect(-32, -32, 64, 64); x.fillStyle = '#fff'; x.beginPath();
  for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, r = i % 2 ? 3 : 31; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  x.fill(); return c;
});
const G = 40, spots = new Map<string, [number, number][]>(); // brightest facets of a frame, 0..1 across it
let scratch: CanvasRenderingContext2D | null = null;
function spotsOf(sheet: string, col: number, row: number, px: number) {
  const k = sheet + '|' + col + '|' + row; let s = spots.get(k); if (s) return s;
  const img = Assets.getSprite(sheet); if (!img) return [];
  s = []; spots.set(k, s);
  if (!scratch) { const c = document.createElement('canvas'); c.width = c.height = G; scratch = c.getContext('2d', { willReadFrequently: true })!; }
  scratch.clearRect(0, 0, G, G); scratch.drawImage(img, col * px, row * px, px, px, 0, 0, G, G);
  let d: Uint8ClampedArray; try { d = scratch.getImageData(0, 0, G, G).data; } catch { scratch = null; return s; } // file:// pages can't read pixels: no glints
  const lit: [number, number][] = []; // brightness, cell
  for (let i = 0; i < G * G; i++) if (d[i * 4 + 3] > 150) lit.push([d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2], i]);
  lit.sort((a, b) => b[0] - a[0]);
  for (const [, i] of lit) {
    const x = ((i % G) + 0.5) / G, y = (Math.floor(i / G) + 0.5) / G;
    if (s.every(([a, b]) => Math.hypot(a - x, b - y) > 0.1)) { s.push([x, y]); if (s.length === 6) break; }
  }
  return s;
}
// call right after drawing cell col,row of a sheet W wide with its corner at x,y; n = how many facets, size = of a full flash
export function glint(ctx: CanvasRenderingContext2D, sheet: string, col: number, row: number, px: number, x: number, y: number, W: number, seed: number, turn: number, n: number, size: number) {
  const S = (stars ||= makeStars()), t = performance.now() / 1000, a = ctx.globalAlpha, op = ctx.globalCompositeOperation;
  spotsOf(sheet, col, row, px).slice(0, n).forEach(([sx, sy], i) => {
    const f = (t * (0.32 + 0.07 * i) + seed * 0.377 + i * 0.29 + turn * 0.9) % 1, k = ((f + 1) % 1) / 0.2; if (k >= 1) return; // lit a fifth of the time
    const b = Math.sin(k * Math.PI), z = size * (0.45 + 0.55 * b);
    ctx.globalAlpha = a * b; ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(S[(i + Math.floor(seed)) % S.length], x + sx * W - z / 2, y + sy * W - z / 2, z, z);
  });
  ctx.globalAlpha = a; ctx.globalCompositeOperation = op;
}
const glitters = (key: string, owner: number, o: ModelDraw) => owner >= 0 && !o.char && key.startsWith('shards_');

// Iso: ctx transform is replaced (screen-upright at the projected point). Caller restores with ground().
export function drawModelIso(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, o: ModelDraw, at: (x: number, y: number, lift: number) => void) {
  key = skinOf(key, owner);
  const m = MODELS[key]; if (!m) return false;
  const pick = (sheet: string, d: number) => m.inf && sheet === key ? frame(sheet, owner, o.pose ?? 6, d, m.px) : frame(sheet, owner, d % 8, d >> 3, sheet === key ? m.px : m.tur!.px, o.char);
  if (hasLive(key) && drawLive(ctx, key, owner, x, y, o, at)) {
    const S = m.S * (o.scale || 1), W = m.span * S, d = dirOf(o.ang + VIEW.rot);
    if (glitters(key, owner, o) && o.rise === undefined) { at(x, y, o.lift || 0); glint(ctx, key, d % 8, d >> 3, m.px, x - W / 2, y - ELEV_COS * S * m.cy - W / 2, W, o.seed || 0, o.ang + VIEW.rot, 6, 17); }
    return true;
  }
  const hb = blend(o.ang + VIEW.rot);
  const body = (d: number) => (m.walk && o.walk !== undefined && !o.char && frame(key + '_walk', owner, Math.floor(o.walk) % m.walk, d, m.px)) || pick(key, d);
  const hull = body(hb.d);
  if (!hull) return false;
  const S = m.S * (o.scale || 1), W = m.span * S, up = ELEV_COS * S * m.cy; // the frame centre is cy metres above the ground point
  if (o.rise !== undefined && o.rise < 1) { // under construction: rising from the ground up
    const k = 0.3 + 0.7 * o.rise, sy = Math.round(m.px * (1 - k)), sh = m.px - sy;
    at(x, y, o.lift || 0); ctx.drawImage(hull, 0, sy, m.px, sh, x - W / 2, y - up - W / 2 + (W * sy) / m.px, W, (W * sh) / m.px);
    return true;
  }
  at(x, y, o.lift || 0);
  blit(ctx, hull, x - W / 2, y - up - W / 2, W, o.flash);
  if (hb.d1 >= 0) { const h2 = body(hb.d1); if (h2) { const a = ctx.globalAlpha; ctx.globalAlpha = a * hb.k; blit(ctx, h2, x - W / 2, y - up - W / 2, W, o.flash); ctx.globalAlpha = a; } }
  if (glitters(key, owner, o)) m.inf ? glint(ctx, key, o.pose ?? 6, hb.d, m.px, x - W / 2, y - up - W / 2, W, o.seed || 0, o.ang, 2, 9) : glint(ctx, key, hb.d % 8, hb.d >> 3, m.px, x - W / 2, y - up - W / 2, W, o.seed || 0, o.ang, 6, 17);
  if (m.tur && o.tur !== undefined) {
    const tb = blend(o.tur + VIEW.rot), top = pick(key + '_turret', tb.d);
    if (top) {
      const c = Math.cos(o.ang), s = Math.sin(o.ang), px = m.pivot[0] * S, pz = m.pivot[1] * S, T = m.tur, TW = T.span * S, tup = ELEV_COS * S * T.cy;
      const wx = x + px * c - pz * s, wy = y + px * s + pz * c;
      at(wx, wy, o.lift || 0);
      blit(ctx, top, wx - TW / 2, wy - tup - TW / 2, TW, o.flash);
      if (tb.d1 >= 0) { const t2 = pick(key + '_turret', tb.d1); if (t2) { const a = ctx.globalAlpha; ctx.globalAlpha = a * tb.k; blit(ctx, t2, wx - TW / 2, wy - tup - TW / 2, TW, o.flash); ctx.globalAlpha = a; } }
    }
  }
  return true;
}

// ---------- live 3D (live3d.ts): the same picture as the sheets, but at the exact angle ----------
const tintOf = (owner: number) => (owner >= 0 && PCOL[owner] ? hexRgb(PCOL[owner]) : NEUTRAL);
let livePx = 1; // device px per game px, set once a frame
function wants(key: string, owner: number, o: ModelDraw): [Want, Want | null] {
  const m = MODELS[key], S = m.S * (o.scale || 1) * livePx, base = { tint: tintOf(owner), char: !!o.char, rimA: key === 'mast' ? 0.12 : 0.4 };
  return [{ ...base, key, ang: o.ang + VIEW.rot, span: m.span, cy: m.cy, px: m.span * S, rim: 1 / m.px },
    m.tur && o.tur !== undefined ? { ...base, key: key + '_turret', ang: o.tur + VIEW.rot, span: m.tur.span, cy: m.tur.cy, px: m.tur.span * S, rim: 1 / m.tur.px } : null];
}
// once a frame, before drawing: everything standing in view
export function prepareLive(scale: number, list: { key: string; owner: number; o: ModelDraw }[]) {
  livePx = scale; prepare(list.filter(q => hasLive(q.key)).flatMap(q => wants(q.key, q.owner, q.o)).filter((w): w is Want => !!w));
}
function drawLive(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, o: ModelDraw, at: (x: number, y: number, lift: number) => void) {
  const m = MODELS[key], [w, wt] = wants(key, owner, o), hull = liveCell(w), top = wt && liveCell(wt); if (!hull || (wt && !top)) return false;
  const S = m.S * (o.scale || 1), W = m.span * S, up = ELEV_COS * S * m.cy;
  at(x, y, o.lift || 0);
  if (o.rise !== undefined && o.rise < 1) { // under construction: rising from the ground up
    const k = 0.3 + 0.7 * o.rise, sh = hull.px * k; ctx.drawImage(hull.cv, 0, hull.px - sh, hull.px, sh, x - W / 2, y - up - W / 2 + W * (1 - k), W, W * k); return true;
  }
  blit(ctx, hull.cv, x - W / 2, y - up - W / 2, W, o.flash);
  if (top) {
    const c = Math.cos(o.ang), s = Math.sin(o.ang), px = m.pivot[0] * S, pz = m.pivot[1] * S, T = m.tur!, TW = T.span * S, wx = x + px * c - pz * s, wy = y + px * s + pz * c;
    at(wx, wy, o.lift || 0); blit(ctx, top.cv, wx - TW / 2, wy - ELEV_COS * S * T.cy - TW / 2, TW, o.flash);
  }
  return true;
}

// Top-down: ctx is in world space (ground transform). One frame, turned to the heading.
export function drawModelTop(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, o: ModelDraw) {
  key = skinOf(key, owner);
  const m = MODELS[key]; if (!m) return false;
  const hull = m.inf ? frame(key + '_top', owner, o.pose ?? 6, 0, m.px) : (m.walk && o.walk !== undefined && !o.char && frame(key + '_top_walk', owner, Math.floor(o.walk) % m.walk, 0, m.px)) || frame(key + '_top', owner, 0, 0, m.px, o.char);
  if (!hull) return false;
  const S = m.S * (o.scale || 1), W = m.span * S;
  ctx.save(); ctx.translate(x, y); ctx.rotate(o.ang);
  blit(ctx, hull, -W / 2, -W / 2, W, o.flash);
  if (glitters(key, owner, o)) glint(ctx, key + '_top', m.inf ? o.pose ?? 6 : 0, 0, m.px, -W / 2, -W / 2, W, o.seed || 0, o.ang, m.inf ? 2 : 6, m.inf ? 9 : 17);
  if (m.tur && o.tur !== undefined) {
    const top = frame(key + '_top_turret', owner, 0, 0, m.tur.px, o.char), TW = m.tur.span * S;
    if (top) { ctx.translate(m.pivot[0] * S, m.pivot[1] * S); ctx.rotate(o.tur - o.ang); blit(ctx, top, -TW / 2, -TW / 2, TW, o.flash); }
  }
  ctx.restore();
  return true;
}

// A fallen soldier: the standing frame toppled sideways about its feet (k = 0 standing .. 1 down), fading with `a`.
export function drawFallenIso(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, ang: number, k: number, side: number, a: number, at: (x: number, y: number, lift: number) => void) {
  key = skinOf(key, owner);
  const m = MODELS[key]; if (!m || !m.inf) return;
  const img = frame(key, owner, 6, dirOf(ang + VIEW.rot), m.px); if (!img) return;
  const W = m.span * m.S, up = ELEV_COS * m.S * m.cy, ea = k * k; // falls slowly first, then fast
  at(x, y, 0);
  const g = ctx.globalAlpha; ctx.save(); ctx.globalAlpha = g * a;
  ctx.translate(x, y); ctx.rotate(side * ea * 1.45); ctx.scale(1, 1 - ea * 0.15);
  ctx.drawImage(img, -W / 2, -up - W / 2, W, W);
  ctx.restore(); ctx.globalAlpha = g;
}
export function drawFallenTop(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, ang: number, k: number, side: number, a: number) {
  key = skinOf(key, owner);
  const m = MODELS[key]; if (!m || !m.inf) return;
  const img = frame(key + '_top', owner, 6, 0, m.px); if (!img) return;
  const W = m.span * m.S, g = ctx.globalAlpha;
  ctx.save(); ctx.globalAlpha = g * a; ctx.translate(x, y); ctx.rotate(ang);
  ctx.translate(0, side * k * 0.6 * m.S); ctx.scale(1 - 0.15 * k, 1 + 0.5 * k); // lying flat: longer across the way he fell
  ctx.drawImage(img, -W / 2, -W / 2, W, W);
  ctx.restore(); ctx.globalAlpha = g;
}

function blit(ctx: CanvasRenderingContext2D, img: CanvasImageSource, x: number, y: number, W: number, flash?: number) {
  ctx.drawImage(img, x, y, W, W);
  if (flash && flash > 0.05) { // hit flash: the same frame added on top, brightening it
    const a = ctx.globalAlpha, op = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a * flash * 0.4; ctx.drawImage(img, x, y, W, W);
    ctx.globalCompositeOperation = op; ctx.globalAlpha = a;
  }
}

// infantry pose column: walk0-5 while moving, fire right after a shot, aim while engaged, else idle
export function infPose(moving: boolean, track: number, recoil: number, aimT: number) {
  if (moving) return Math.floor(track / 5) % 6;
  if (recoil > 0.35) return 8;
  if (aimT > 0) return 7;
  return 6;
}


// ---------- androids in pieces ----------
// step 0 = lying on the ground, BREAK_STEPS - 1 = whole again (the <key>_broken sheet: 8 directions, one column per step)
export const BREAK_STEPS = 8;
export function drawBroken(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, ang: number, step: number, o: { flash?: number; char?: boolean }, at: (x: number, y: number, lift: number) => void) {
  const m = MODELS[key], b = m?.brk; if (!b) return false;
  const i = Math.max(0, Math.min(BREAK_STEPS - 1, Math.floor(step))), W = b.span * m.S;
  if (VIEW.iso) {
    const d = ((Math.round((ang + VIEW.rot) / (Math.PI / 4)) % 8) + 8) % 8, img = frame(key + '_broken', owner, i, d, b.px, o.char); if (!img) return false;
    at(x, y, 0); blit(ctx, img, x - W / 2, y - ELEV_COS * m.S * b.cy - W / 2, W, o.flash); return true;
  }
  const img = frame(key + '_top_broken', owner, i, 0, b.px, o.char); if (!img) return false;
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); blit(ctx, img, -W / 2, -W / 2, W, o.flash); ctx.restore(); return true;
}

// ---------- ground shadows from the models' real shape ----------
// Every model ships the points of its few biggest solids (models-data.ts). Each solid is thrown along the sun and
// outlined; the outlines of one object make one path, so overlapping parts never darken twice.
// sx, sy = shadow offset in world px per px of height. The path is in world px around the object's centre.
type Pt = [number, number];
const shades = new Map<string, Path2D>();
let shadeSun = '';
function shadeHull(ps: Pt[]): Pt[] {
  ps.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (q: Pt[]) => { const o: Pt[] = []; for (const p of q) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (p[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (p[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
  const lo = half(ps), up = half(ps.slice().reverse()); return lo.concat(up);
}
export function modelShadow(key: string, ang: number, sx: number, sy: number, tur?: number, scale = 1): Path2D | null {
  const m = MODELS[key]; if (!m) return null;
  sx = Math.round(sx * 25) / 25; sy = Math.round(sy * 25) / 25; // the sun creeps: a new shadow every few seconds is plenty
  const sun = sx + ',' + sy; if (sun !== shadeSun || shades.size > 1500) { shadeSun = sun; shades.clear(); }
  const d = dirOf(ang), t = m.tur && tur !== undefined ? dirOf(tur) : -1, k = key + d + '|' + t + '|' + scale;
  let p = shades.get(k); if (p) return p;
  p = new Path2D(); const S = m.S * scale, L = S * ELEV_COS * (m.inf || key === 'mast' ? 1 : 2.1); // low, wide things get a longer shadow than life, or it would hide under their own skirts
  const put = (solids: number[][], a: number, ox: number, oy: number) => {
    const c = Math.cos(a), s = Math.sin(a);
    for (const q of solids) {
      const pts: Pt[] = []; for (let i = 0; i < q.length; i += 3) pts.push([ox + (q[i] * c - q[i + 2] * s) * S + sx * q[i + 1] * L, oy + (q[i] * s + q[i + 2] * c) * S + sy * q[i + 1] * L]);
      const h = shadeHull(pts); h.forEach(([x, y], i) => (i ? p!.lineTo(x, y) : p!.moveTo(x, y))); p!.closePath();
    }
  };
  const a = d * STEP, c = Math.cos(a), s = Math.sin(a);
  put(m.sh, a, 0, 0);
  if (t >= 0) put(m.tsh, t * STEP, (m.pivot[0] * c - m.pivot[1] * s) * S, (m.pivot[0] * s + m.pivot[1] * c) * S);
  shades.set(k, p); return p;
}

// ---------- scenery (trees, bushes, boulders): one frame each from art/props.webp ----------
export const propsOf = (...kinds: string[]) => PROPS.filter(p => kinds.includes(p.k));
export function drawProp(ctx: CanvasRenderingContext2D, p: Prop, x: number, y: number, k: number, iso: boolean, flip = false) {
  const img = Assets.getSprite('props'); if (!img) return false;
  const [sx, sy] = iso ? p.iso : p.top, W = p.span * p.S * k, up = iso ? ELEV_COS * p.S * p.cy * k : 0;
  if (flip) { ctx.save(); ctx.translate(x, 0); ctx.scale(-1, 1); ctx.drawImage(img, sx, sy, p.px, p.px, -W / 2, y - up - W / 2, W, W); ctx.restore(); }
  else ctx.drawImage(img, sx, sy, p.px, p.px, x - W / 2, y - up - W / 2, W, W);
  return true;
}
