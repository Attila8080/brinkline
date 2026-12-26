// Fog of war, drawn as a light sandstorm haze. Render-only: every client still simulates the whole
// world (that is what lockstep needs), and each browser only *draws* what its own team can see.
// Nothing here feeds back into sim.ts, so Math.random and real time are fine.
//
// Three states per 50px cell: never seen (thick dust), seen before (thin dust, last-known buildings),
// seen now (clear). The haze is a small alpha mask, smoothed and blended with two slow drifting dust
// layers, then drawn once over the world on the ground plane, so it works in top-down, isometric and
// rotated views with the same code. Cost: one small canvas update + one full-screen image draw.

import { World, Ent } from './sim';
import { SIGHT } from './data';

export const CELL = SIGHT.cell;

// Dust motion can be switched off in the menus (kept per device). The fog itself is part of the game rules.
const MKEY = 'brinkline.dustmotion';
function savedMotion() { try { return localStorage.getItem(MKEY) !== 'off'; } catch { return true; } }
export interface FogSettings { on: boolean; motion: boolean }
export const FOG: FogSettings = { on: true, motion: savedMotion() };
export function setDustMotion(on: boolean) { FOG.motion = on; try { localStorage.setItem(MKEY, on ? 'on' : 'off'); } catch { /* private mode */ } }

// haze look. Unseen = denser; seen-before = a thin veil. Visible = clear.
const ALPHA_UNSEEN = 0.80, ALPHA_SEEN = 0.46;
// pale dust, lighter than the ground so it reads as air, not as darkness: sand haze, grassland mist, rocky grey dust
const HAZES: Record<string, number[]> = { desert: [201, 176, 138], grassland: [192, 196, 168], rocky: [184, 180, 172], wasteland: [172, 166, 156] };

export class Vision {
  cols: number; rows: number;
  target: Float32Array; // smoothed target alpha per cell
  alpha: Float32Array; // displayed alpha (eases toward target, so reveals fade in instead of popping)
  lastTick = -999;
  allSeen = false;
  all = false; // watching a recording from above: nothing is hidden
  ghosts = new Map<number, Ent>(); // enemy buildings as last seen
  mask: HTMLCanvasElement; mctx: CanvasRenderingContext2D; img: ImageData;
  comp: HTMLCanvasElement; cctx: CanvasRenderingContext2D;
  dustA: CanvasPattern | null = null; dustB: CanvasPattern | null = null;
  t = 0;

  haze: number[];
  constructor(public world: World, public me: number) {
    this.haze = HAZES[world.map.biome || 'desert'] || HAZES.desert;
    this.cols = world.sCols; this.rows = world.sRows;
    const n = this.cols * this.rows;
    this.target = new Float32Array(n).fill(ALPHA_UNSEEN); this.alpha = new Float32Array(n).fill(ALPHA_UNSEEN);
    // mask has a 1-cell border so the haze carries on past the map edge
    this.mask = document.createElement('canvas'); this.mask.width = this.cols + 2; this.mask.height = this.rows + 2;
    this.mctx = this.mask.getContext('2d')!; this.img = this.mctx.createImageData(this.cols + 2, this.rows + 2);
    // composite at 4 px per cell: plenty for soft haze, tiny to update
    this.comp = document.createElement('canvas'); this.comp.width = (this.cols + 2) * 4; this.comp.height = (this.rows + 2) * 4;
    this.cctx = this.comp.getContext('2d')!;
  }

  get team() { return this.world.teams[this.me]; }
  visibleAt(x: number, y: number) { return this.allSeen || this.world.visibleTo(this.me, x, y); }
  exploredAt(x: number, y: number) { return this.allSeen || this.world.exploredBy(this.me, x, y); }
  canSee(e: Ent) { return this.allSeen || this.world.canSee(this.me, e); }

  // what to draw for a building: itself when seen (or own/allied), else the last-known copy, else nothing
  bldView(e: Ent): Ent | null {
    if (this.allSeen || this.world.canSee(this.me, e)) { if (e.owner >= 0 && !this.world.isAlly(this.me, e.owner)) this.ghosts.set(e.id, { ...e, queue: [], slots: e.slots.slice() }); return e; }
    return this.ghosts.get(e.id) || null;
  }
  // last-known buildings that are gone for real but not seen gone yet
  staleGhosts(): Ent[] {
    const out: Ent[] = [];
    for (const [id, g] of this.ghosts) {
      if (this.world.get(id)) continue;
      if (this.allSeen || this.world.visibleTo(this.me, g.x, g.y)) this.ghosts.delete(id); else out.push(g);
    }
    return out;
  }

  // read the world's sight grid for my team (it changes every SIGHT.every ticks)
  update() {
    const w = this.world;
    if (w.tick === this.lastTick) return;
    this.lastTick = w.tick;
    const pl = w.players[this.me];
    this.allSeen = this.all || !FOG.on || !pl || !pl.alive || w.winner >= 0; // knocked out or match over: see everything
    const now = w.vis[this.team], seen = w.seen[this.team];
    // target alpha, then a small blur so the edge of sight is a soft drift, not a staircase
    const C = this.cols, R = this.rows, raw = new Float32Array(C * R);
    for (let i = 0; i < raw.length; i++) raw[i] = now[i] ? 0 : seen[i] ? ALPHA_SEEN : ALPHA_UNSEEN;
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
      let s = 0, n = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const xx = x + ox, yy = y + oy; if (xx < 0 || yy < 0 || xx >= C || yy >= R) continue;
        const k = ox || oy ? 1 : 2; s += raw[yy * C + xx] * k; n += k;
      }
      // never haze a cell you can see much (blur only spreads haze outward, into the dust side)
      this.target[y * C + x] = now[y * C + x] ? Math.min(s / n, 0.08) : Math.max(s / n, raw[y * C + x] * 0.7);
    }
  }

  // draw the haze over the world. ctx must be in world coordinates on the ground plane.
  draw(ctx: CanvasRenderingContext2D, dt: number) {
    if (this.allSeen) return;
    // rebuild the small haze image about 15 times a second (it moves slowly), then just draw it every frame
    this.acc += dt;
    if (this.acc >= 1 / 15 || !this.built) { this.rebuild(this.acc); this.acc = 0; this.built = true; }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.comp, -CELL, -CELL, (this.cols + 2) * CELL, (this.rows + 2) * CELL);
  }
  acc = 0; built = false;

  rebuild(dt: number) {
    const k = Math.min(1, dt * 3.5); // ~0.3s fade when ground is revealed or lost
    const C = this.cols, R = this.rows, W = C + 2, d = this.img.data;
    for (let i = 0; i < this.alpha.length; i++) this.alpha[i] += (this.target[i] - this.alpha[i]) * k;
    for (let y = 0; y < R + 2; y++) for (let x = 0; x < W; x++) {
      const cx = Math.min(C - 1, Math.max(0, x - 1)), cy = Math.min(R - 1, Math.max(0, y - 1));
      const a = x < 1 || y < 1 || x > C || y > R ? 0 : this.alpha[cy * C + cx], o = (y * W + x) * 4;
      const HAZE = this.haze; d[o] = HAZE[0]; d[o + 1] = HAZE[1]; d[o + 2] = HAZE[2]; d[o + 3] = Math.round(a * 255); // clear one cell outside the map, so the haze melts away there
    }
    this.mctx.putImageData(this.img, 0, 0);

    // composite: smooth mask, then two drifting dust layers. Slow (a few px a second), low contrast, no flicker.
    if (FOG.motion) this.t += dt;
    const c = this.cctx, cw = this.comp.width, ch = this.comp.height;
    if (!this.dustA) { this.dustA = c.createPattern(dustTexture(1, 0.6), 'repeat'); this.dustB = c.createPattern(dustTexture(2, 0.4), 'repeat'); }
    c.globalCompositeOperation = 'copy'; c.imageSmoothingEnabled = true;
    c.drawImage(this.mask, 0, 0, cw, ch);
    // thicker and thinner banks of dust: take some haze away in drifting patches
    c.globalCompositeOperation = 'destination-out';
    c.save(); c.translate((this.t * 1.6) % 256, (this.t * 0.7) % 256); c.fillStyle = this.dustA!; c.fillRect(-256, -256, cw + 512, ch + 512); c.restore();
    // light and shade inside the dust (only where there is haze: source-atop keeps clear ground clear)
    c.globalCompositeOperation = 'source-atop';
    c.save(); c.translate((-this.t * 1.1) % 256, (this.t * 1.3) % 256); c.fillStyle = this.dustB!; c.fillRect(-256, -256, cw + 512, ch + 512); c.restore();
    c.globalCompositeOperation = 'source-over';
  }

  // minimap: same states, flat colours
  drawMini(ctx: CanvasRenderingContext2D, s: number) {
    if (this.allSeen) return;
    const now = this.world.vis[this.team], seen = this.world.seen[this.team];
    for (let y = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++) {
      const i = y * this.cols + x; if (now[i]) continue;
      const H = this.haze; ctx.fillStyle = seen[i] ? `rgba(${H[0]},${H[1]},${H[2]},0.45)` : `rgba(${H[0] - 51},${H[1] - 48},${H[2] - 42},0.85)`;
      ctx.fillRect(x * CELL * s, y * CELL * s, CELL * s + 0.6, CELL * s + 0.6);
    }
  }
}

// tileable soft noise (a few octaves of smoothed value noise), pale dust tones, made once
function dustTexture(seed: number, strength: number) {
  const N = 256, cv = document.createElement('canvas'); cv.width = N; cv.height = N;
  const c = cv.getContext('2d')!, img = c.createImageData(N, N);
  let s = seed * 9301 + 49297; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const octave = (g: number) => { const v = new Float32Array(g * g); for (let i = 0; i < v.length; i++) v[i] = rnd(); return v; };
  const layers = [[4, 0.55], [8, 0.28], [16, 0.17]].map(([g, w]) => ({ g, w, v: octave(g) }));
  const sm = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let val = 0;
    for (const L of layers) {
      const fx = (x / N) * L.g, fy = (y / N) * L.g, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
      const at = (a: number, b: number) => L.v[((b % L.g) * L.g) + (a % L.g)];
      const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx, bot = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      val += (top * (1 - ty) + bot * ty) * L.w;
    }
    const o = (y * N + x) * 4;
    if (seed === 1) { // alpha-only layer: how much haze to thin out
      const a = Math.max(0, val - 0.45) * 2 * strength; d4(img.data, o, 255, 255, 255, a);
    } else { // tone layer: lighter and darker dust
      const lt = val > 0.5; const a = Math.abs(val - 0.5) * 2 * strength;
      d4(img.data, o, lt ? 236 : 176, lt ? 220 : 150, lt ? 186 : 114, a); // soft light/mid tones only: dark tones read as dirt
    }
  }
  c.putImageData(img, 0, 0);
  return cv;
}
function d4(d: Uint8ClampedArray, o: number, r: number, g: number, b: number, a: number) { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = Math.round(Math.min(1, a) * 255); }
