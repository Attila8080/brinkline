// Draws the pre-rendered 3D models (units and buildings) from their sprite sheets.
// Iso view: picks the frame of the 32 rendered directions that matches the heading as seen by the
// (possibly turned) camera and draws it upright on screen. Top-down view: one frame turned in place.
// Turrets are a separate sheet laid over the hull at the turret pivot, so guns aim on their own.
// Magenta in the art is repainted in the owner's colour, one frame at a time, the first time it is needed.

import { VIEW } from './game';
import { Assets } from './assets';
import { PCOL } from './data';
import { MODELS } from './models-data';

export { MODELS };
const N = 32, STEP = (Math.PI * 2) / N;
const NEUTRAL: [number, number, number] = [185, 185, 173];
const ELEV_COS = Math.cos(Math.PI / 6); // render camera looks down 30 degrees (VIEW.tilt 0.5)

export function hasModel(key: string) { const m = MODELS[key]; return !!m && !!Assets.getSprite(key); }

function hexRgb(h: string): [number, number, number] {
  const v = h.replace('#', ''); const f = v.length === 3 ? v.split('').map(c => c + c).join('') : v;
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
}

// frame cache: sheet + owner colour + frame cell -> canvas with team colour painted in
const cache = new Map<string, HTMLCanvasElement | null>();
let cached = 0;
function frame(sheet: string, owner: number, col: number, row: number, px: number): CanvasImageSource | null {
  const img = Assets.getSprite(sheet); if (!img) return null;
  if (Assets.sprites[sheet + '_team'] && !Assets.getSprite(sheet + '_team')) return null; // mask still loading
  const colr = owner >= 0 && PCOL[owner] ? PCOL[owner] : 'n';
  const k = sheet + '|' + colr + '|' + col + '|' + row;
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

export interface ModelDraw { ang: number; tur?: number; lift?: number; pose?: number; flash?: number }

// While the camera swings, the two nearest rendered angles are blended so the art turns smoothly instead of stepping.
function blend(a: number) {
  const f = a / STEP, d = ((Math.floor(f) % N) + N) % N, k = f - Math.floor(f);
  return VIEW.turning && k > 0.06 && k < 0.94 ? { d, d1: (d + 1) % N, k } : { d: dirOf(a), d1: -1, k: 0 };
}

// Iso: ctx transform is replaced (screen-upright at the projected point). Caller restores with ground().
export function drawModelIso(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, o: ModelDraw, at: (x: number, y: number, lift: number) => void) {
  const m = MODELS[key]; if (!m) return false;
  const pick = (sheet: string, d: number) => m.inf && sheet === key ? frame(sheet, owner, o.pose ?? 6, d, m.px) : frame(sheet, owner, d % 8, d >> 3, m.px);
  const hb = blend(o.ang + VIEW.rot);
  const hull = pick(key, hb.d);
  if (!hull) return false;
  const W = m.span * m.S, up = ELEV_COS * m.S; // frame centre is 1 m above the ground point
  at(x, y, o.lift || 0);
  blit(ctx, hull, x - W / 2, y - up - W / 2, W, o.flash);
  if (hb.d1 >= 0) { const h2 = pick(key, hb.d1); if (h2) { const a = ctx.globalAlpha; ctx.globalAlpha = a * hb.k; blit(ctx, h2, x - W / 2, y - up - W / 2, W, o.flash); ctx.globalAlpha = a; } }
  if (m.tur && o.tur !== undefined) {
    const tb = blend(o.tur + VIEW.rot), top = pick(key + '_turret', tb.d);
    if (top) {
      const c = Math.cos(o.ang), s = Math.sin(o.ang), px = m.pivot[0] * m.S, pz = m.pivot[1] * m.S;
      const wx = x + px * c - pz * s, wy = y + px * s + pz * c;
      at(wx, wy, o.lift || 0);
      blit(ctx, top, wx - W / 2, wy - up - W / 2, W, o.flash);
      if (tb.d1 >= 0) { const t2 = pick(key + '_turret', tb.d1); if (t2) { const a = ctx.globalAlpha; ctx.globalAlpha = a * tb.k; blit(ctx, t2, wx - W / 2, wy - up - W / 2, W, o.flash); ctx.globalAlpha = a; } }
    }
  }
  return true;
}

// Top-down: ctx is in world space (ground transform). One frame, turned to the heading.
export function drawModelTop(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, o: ModelDraw) {
  const m = MODELS[key]; if (!m) return false;
  const hull = m.inf ? frame(key + '_top', owner, o.pose ?? 6, 0, m.px) : frame(key + '_top', owner, 0, 0, m.px);
  if (!hull) return false;
  const W = m.span * m.S;
  ctx.save(); ctx.translate(x, y); ctx.rotate(o.ang);
  blit(ctx, hull, -W / 2, -W / 2, W, o.flash);
  if (m.tur && o.tur !== undefined) {
    const top = frame(key + '_top_turret', owner, 0, 0, m.px);
    if (top) { ctx.translate(m.pivot[0] * m.S, m.pivot[1] * m.S); ctx.rotate(o.tur - o.ang); blit(ctx, top, -W / 2, -W / 2, W, o.flash); }
  }
  ctx.restore();
  return true;
}

// A fallen soldier: the standing frame toppled sideways about its feet (k = 0 standing .. 1 down), fading with `a`.
export function drawFallenIso(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, ang: number, k: number, side: number, a: number, at: (x: number, y: number, lift: number) => void) {
  const m = MODELS[key]; if (!m || !m.inf) return;
  const img = frame(key, owner, 6, dirOf(ang + VIEW.rot), m.px); if (!img) return;
  const W = m.span * m.S, up = ELEV_COS * m.S, ea = k * k; // falls slowly first, then fast
  at(x, y, 0);
  const g = ctx.globalAlpha; ctx.save(); ctx.globalAlpha = g * a;
  ctx.translate(x, y); ctx.rotate(side * ea * 1.45); ctx.scale(1, 1 - ea * 0.15);
  ctx.drawImage(img, -W / 2, -up - W / 2, W, W);
  ctx.restore(); ctx.globalAlpha = g;
}
export function drawFallenTop(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, ang: number, k: number, side: number, a: number) {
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

