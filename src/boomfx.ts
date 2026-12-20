// Battle effects with real height: fireballs that roll upwards, smoke that climbs and drifts, sparks and
// burning debris thrown up and falling back, bright muzzle blasts, and camera shake. Drawn in screen space
// through the renderer's projection (like vfx.ts drawHigh), so in the 3D view an explosion stands up off
// the ground instead of lying flat on it. Visual only: Math.random and real time are fine here.
// Cost: every particle is one drawImage of a small pre-painted sprite; a hard cap keeps big fights cheap
// on Xbox, and the Lite setting halves the counts.

export type Proj = (x: number, y: number, lift: number) => { x: number; y: number };

// ---------- settings (Settings > Visual) ----------
const KEY = 'brinkline.battlefx';
type Shake = 'full' | 'light' | 'off';
type Quality = 'full' | 'lite';
export const BFX: { shake: Shake; quality: Quality } = (() => {
  const d = { shake: 'full' as Shake, quality: 'full' as Quality };
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); if (['full', 'light', 'off'].includes(s.shake)) d.shake = s.shake; if (['full', 'lite'].includes(s.quality)) d.quality = s.quality; } catch { /* private mode */ }
  return d;
})();
export function saveBfx() { try { localStorage.setItem(KEY, JSON.stringify(BFX)); } catch { /* private mode */ } }
const lite = () => BFX.quality === 'lite';
const n = (full: number) => Math.max(1, Math.round(lite() ? full * 0.5 : full));

// ---------- sprites (painted once) ----------
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
function canvas(s: number) { const c = document.createElement('canvas'); c.width = c.height = s; return c; }
let FIRE: HTMLCanvasElement[] = [], SMOKE: Record<string, HTMLCanvasElement[]> = {}, GLOW: HTMLCanvasElement | null = null, STAR: HTMLCanvasElement[] = [];
function seeded(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function fireSprite(seed: number) {
  const S = 96, c = canvas(S), x = c.getContext('2d')!, R = seeded(seed);
  // lumpy ball: overlapping hot lobes, darker red edges, a white-hot heart
  for (let i = 0; i < 9; i++) {
    const a = R() * Math.PI * 2, d = R() * 20, cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d, r = 16 + R() * 16;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,214,110,0.95)'); g.addColorStop(0.5, 'rgba(250,128,30,0.85)'); g.addColorStop(0.85, 'rgba(170,48,10,0.55)'); g.addColorStop(1, 'rgba(120,30,5,0)');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  }
  x.globalCompositeOperation = 'lighter';
  const g = x.createRadialGradient(S / 2, S / 2 - 4, 0, S / 2, S / 2, 26);
  g.addColorStop(0, 'rgba(255,255,235,0.95)'); g.addColorStop(0.5, 'rgba(255,220,140,0.5)'); g.addColorStop(1, 'rgba(255,160,60,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  return c;
}
function smokeSprite(seed: number, rgb: [number, number, number]) {
  const S = 64, c = canvas(S), x = c.getContext('2d')!, R = seeded(seed), [r0, g0, b0] = rgb;
  for (let i = 0; i < 7; i++) {
    const a = R() * Math.PI * 2, d = R() * 12, cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d, r = 12 + R() * 12;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${r0},${g0},${b0},0.75)`); g.addColorStop(0.7, `rgba(${r0},${g0},${b0},0.45)`); g.addColorStop(1, `rgba(${r0},${g0},${b0},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  }
  // light from the upper left, shade lower right: the puff reads as a round, solid billow
  x.globalCompositeOperation = 'source-atop';
  const l = x.createLinearGradient(8, 8, S - 8, S - 8);
  l.addColorStop(0, 'rgba(255,248,235,0.32)'); l.addColorStop(0.5, 'rgba(255,255,255,0)'); l.addColorStop(1, 'rgba(0,0,0,0.35)');
  x.fillStyle = l; x.fillRect(0, 0, S, S);
  return c;
}
function starSprite(seed: number) {
  // muzzle blast: a hot core with 4-6 sharp prongs
  const S = 64, c = canvas(S), x = c.getContext('2d')!, R = seeded(seed), m = S / 2;
  const g = x.createRadialGradient(m, m, 0, m, m, m);
  g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.2, 'rgba(255,230,150,0.9)'); g.addColorStop(0.5, 'rgba(255,150,40,0.35)'); g.addColorStop(1, 'rgba(255,100,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.fillStyle = 'rgba(255,245,200,0.95)';
  const k = 4 + ((R() * 3) | 0);
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2 + R() * 0.5, L = m * (0.55 + R() * 0.45), w = 0.16 + R() * 0.1;
    x.beginPath(); x.moveTo(m + Math.cos(a - w) * 6, m + Math.sin(a - w) * 6); x.lineTo(m + Math.cos(a) * L, m + Math.sin(a) * L); x.lineTo(m + Math.cos(a + w) * 6, m + Math.sin(a + w) * 6); x.closePath(); x.fill();
  }
  return c;
}
function sprites() {
  if (GLOW) return;
  FIRE = [1, 2, 3, 4].map(fireSprite);
  SMOKE = {
    dark: [11, 12, 13].map(s => smokeSprite(s, [52, 46, 42])),
    grey: [21, 22, 23].map(s => smokeSprite(s, [120, 114, 106])),
    pale: [31, 32, 33].map(s => smokeSprite(s, [214, 206, 192])),
    dust: [41, 42, 43].map(s => smokeSprite(s, [196, 162, 112])),
  };
  STAR = [51, 52, 53].map(starSprite);
  GLOW = canvas(64); const x = GLOW.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,244,210,1)'); g.addColorStop(0.3, 'rgba(255,190,90,0.7)'); g.addColorStop(0.65, 'rgba(255,110,30,0.2)'); g.addColorStop(1, 'rgba(255,80,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
}

// ---------- particles ----------
type K = 'fire' | 'smoke' | 'spark' | 'chunk' | 'flash' | 'star' | 'flame';
interface B { k: K; x: number; y: number; l: number; vx: number; vy: number; vl: number; g: number; drag: number; t: number; life: number; s0: number; s1: number; rot: number; vr: number; v: number; a: number; tint: string; trail: number; px: number; py: number; pl: number; bounced: boolean }
let parts: B[] = [];
const CAP = 520;
function add(p: Partial<B> & { k: K; x: number; y: number; life: number }) {
  const cap = lite() ? CAP / 2 : CAP;
  if (parts.length >= cap) { if (p.k === 'spark' || p.k === 'smoke' || p.k === 'chunk') return; parts.shift(); }
  const b: B = { l: 0, vx: 0, vy: 0, vl: 0, g: 0, drag: 0, t: 0, s0: 4, s1: 4, rot: Math.random() * Math.PI * 2, vr: 0, v: (Math.random() * 3) | 0, a: 1, tint: 'dark', trail: 0, px: 0, py: 0, pl: 0, bounced: false, ...p };
  b.px = b.x; b.py = b.y; b.pl = b.l;
  parts.push(b);
}

// ---------- camera shake ----------
let trauma = 0, shakeT = 0, camX = 0, camY = 0, camR = 900;
/** where the camera looks this frame (world) and roughly how far the screen reaches, for shake fall-off */
export function shakeCam(x: number, y: number, reach: number) { camX = x; camY = y; camR = Math.max(300, reach); }
/** a jolt from (x, y): strength 0..1 at the centre of the screen, less the further away it is */
export function shakeAt(x: number, y: number, amount: number) {
  if (BFX.shake === 'off') return;
  const d = Math.hypot(x - camX, y - camY), f = Math.max(0, 1 - d / (camR * 1.3));
  trauma = Math.min(1, trauma + amount * f);
}
/** screen offset in CSS px for this frame */
export function shakeOffset(dt: number): { x: number; y: number } {
  shakeT += dt; trauma = Math.max(0, trauma - dt * 1.8);
  if (BFX.shake === 'off' || trauma <= 0.001) return { x: 0, y: 0 };
  const max = BFX.shake === 'light' ? 4 : 11, s = trauma * trauma * max, t = shakeT * 38;
  return { x: s * (Math.sin(t) * 0.6 + Math.sin(t * 2.3 + 1.7) * 0.4), y: s * (Math.sin(t * 1.3 + 0.6) * 0.6 + Math.sin(t * 2.9 + 4.1) * 0.4) };
}

// ---------- recipes ----------
/** a full explosion: r = blast radius in world px (~10 shell, 26 vehicle, 57 building); l = height (air kills) */
export function blast(x: number, y: number, r: number, o: { l?: number; delay?: number; chunks?: boolean; column?: boolean; shake?: number } = {}) {
  if (typeof document === 'undefined') return;
  sprites();
  const l0 = o.l || 0, t = -(o.delay || 0), big = r >= 40, q = r / 26;
  add({ k: 'flash', x, y, l: l0 + r * 0.3, life: 0.16 + q * 0.04, s0: r * 3.4, s1: r * 2.2, t });
  // fireballs: start tight and white-hot, swell and roll upwards as they cool
  for (let i = 0, m = n(Math.min(13, 4 + r / 4)); i < m; i++) {
    const a = Math.random() * Math.PI * 2, d = rnd(0, r * 0.45);
    add({ k: 'fire', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, l: l0 + rnd(0, r * 0.35), vx: Math.cos(a) * rnd(10, 40) * q, vy: Math.sin(a) * rnd(10, 40) * q, vl: rnd(25, 75) * Math.sqrt(q), drag: 2.5,
      life: rnd(0.45, 0.8) * (0.85 + q * 0.25), s0: r * rnd(0.3, 0.5), s1: r * rnd(0.9, 1.35), t: t - i * 0.015 });
  }
  // dark smoke boiling up out of the fire, then drifting with the wind
  for (let i = 0, m = n(Math.min(10, 3 + r / 5)); i < m; i++) {
    const a = Math.random() * Math.PI * 2, d = rnd(0, r * 0.5);
    add({ k: 'smoke', tint: i % 3 === 2 ? 'grey' : 'dark', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, l: l0 + rnd(r * 0.1, r * 0.5), vx: rnd(-8, 8) + 7, vy: rnd(-6, 6), vl: rnd(14, 34) * Math.sqrt(q), drag: 0.6,
      life: rnd(1.4, 2.4) * (0.8 + q * 0.25), s0: r * 0.4, s1: r * rnd(1.1, 1.6), a: 0.85, t: t - rnd(0.08, 0.3) });
  }
  if (o.column || big) for (let i = 0; i < n(4); i++) // a tall column that keeps rising
    add({ k: 'smoke', tint: 'dark', x: x + rnd(-6, 6), y: y + rnd(-6, 6), l: l0 + r * 0.6, vx: 9, vl: rnd(45, 70), drag: 0.35, life: rnd(2.8, 3.8), s0: r * 0.5, s1: r * 2.1, a: 0.7, t: t - 0.25 - i * 0.18 });
  // sparks and embers thrown up in an arc
  for (let i = 0, m = n(Math.min(28, 8 + r / 2)); i < m; i++) {
    const a = Math.random() * Math.PI * 2, s = rnd(80, 260) * (0.7 + q * 0.4);
    add({ k: 'spark', x, y, l: l0 + 4, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vl: rnd(60, 240) * (0.7 + q * 0.3), g: 420, drag: 1.2, life: rnd(0.35, 0.9), s0: rnd(1.2, 2.2), t });
  }
  // chunks of hull or wall flung out; some burn and trail smoke as they fly
  if (o.chunks !== false) for (let i = 0, m = n(Math.min(10, 2 + r / 6)); i < m; i++) {
    const a = Math.random() * Math.PI * 2, s = rnd(50, 170) * (0.7 + q * 0.4);
    add({ k: 'chunk', x, y, l: l0 + 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vl: rnd(110, 260) * (0.7 + q * 0.3), g: 520, life: rnd(0.9, 1.5), s0: rnd(1.8, 3.6) * (0.8 + q * 0.2), vr: rnd(-14, 14), trail: Math.random() < 0.55 ? 1 : 0, t });
  }
  const sh = o.shake ?? Math.min(0.9, 0.08 + q * 0.22);
  if (sh > 0) { if (t < 0) setTimeout(() => shakeAt(x, y, sh), -t * 1000); else shakeAt(x, y, sh); }
}

/** a shell or rocket landing: a small fireball, a dirt spray, a few sparks */
export function hit(x: number, y: number, r: number, delay = 0, l = 0) {
  if (typeof document === 'undefined') return;
  sprites();
  const t = -delay;
  add({ k: 'flash', x, y, l: l + 3, life: 0.1, s0: r * 3, s1: r * 2, t });
  for (let i = 0; i < n(3); i++) add({ k: 'fire', x: x + rnd(-3, 3), y: y + rnd(-3, 3), l: l + rnd(0, 4), vl: rnd(20, 50), drag: 3, life: rnd(0.28, 0.42), s0: r * 0.35, s1: r * rnd(0.9, 1.2), t: t - i * 0.02 });
  for (let i = 0; i < n(3); i++) add({ k: 'smoke', tint: i % 2 ? 'dust' : 'dark', x: x + rnd(-4, 4), y: y + rnd(-4, 4), l: l + rnd(2, 8), vx: rnd(-10, 10) + 5, vy: rnd(-8, 8), vl: rnd(10, 28), drag: 0.8, life: rnd(0.9, 1.5), s0: r * 0.5, s1: r * rnd(1.3, 1.8), a: 0.7, t: t - 0.06 });
  for (let i = 0; i < n(7); i++) { const a = Math.random() * Math.PI * 2, s = rnd(60, 180); add({ k: 'spark', x, y, l: l + 2, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vl: rnd(50, 170), g: 420, drag: 1.4, life: rnd(0.25, 0.55), s0: 1.4, t }); }
  if (l < 8) for (let i = 0; i < n(3); i++) { const a = Math.random() * Math.PI * 2, s = rnd(30, 90); add({ k: 'chunk', tint: 'dirt', x, y, l: 2, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vl: rnd(80, 170), g: 520, life: rnd(0.5, 0.8), s0: rnd(1.4, 2.4), vr: rnd(-10, 10), t }); }
  if (r >= 8) shakeAt(x, y, 0.05 + r * 0.004);
}

/** muzzle blast at the gun: a bright star, a puff of gun smoke for heavy guns */
export function muzzle(x: number, y: number, l: number, ang: number, size: number, heavy: boolean) {
  if (typeof document === 'undefined') return;
  sprites();
  add({ k: 'star', x, y, l, life: heavy ? 0.1 : 0.06, s0: size, s1: size * 0.7, rot: ang });
  if (heavy) {
    const fx = Math.cos(ang), fy = Math.sin(ang);
    for (let i = 0; i < n(3); i++) add({ k: 'smoke', tint: 'pale', x, y, l, vx: fx * rnd(30, 80) + rnd(-12, 12), vy: fy * rnd(30, 80) + rnd(-12, 12), vl: rnd(6, 18), drag: 2.2, life: rnd(0.8, 1.3), s0: size * 0.25, s1: size * rnd(0.6, 0.9), a: 0.55 });
    shakeAt(x, y, size > 24 ? 0.12 : 0.04);
  }
}

/** a tongue of flame licking up from a wreck (call every few frames while it burns) */
export function flame(x: number, y: number, size: number) {
  if (typeof document === 'undefined') return;
  sprites();
  add({ k: 'flame', x: x + rnd(-2, 2), y: y + rnd(-2, 2), l: rnd(0, 3), vl: rnd(28, 46), vx: 4, drag: 0.8, life: rnd(0.4, 0.65), s0: size * 0.8, s1: size * 0.25 });
}
/** a puff of smoke going up (wreck columns, burning buildings) */
export function puff(x: number, y: number, size: number, tint: 'dark' | 'grey' | 'pale' | 'dust', rise = 26, life = 2.4, l = 4) {
  if (typeof document === 'undefined') return;
  sprites();
  add({ k: 'smoke', tint, x: x + rnd(-3, 3), y: y + rnd(-3, 3), l, vx: rnd(-3, 3) + 8, vy: rnd(-3, 3), vl: rise * rnd(0.8, 1.2), drag: 0.4, life: life * rnd(0.85, 1.15), s0: size * 0.5, s1: size * 2, a: 0.65 });
}

// ---------- update + draw ----------
const DIRT = '#5a4630', HULL = '#2b2824';
export function drawBoom(c: CanvasRenderingContext2D, dt: number, P: Proj, z: number) {
  if (!parts.length) return;
  sprites();
  for (const p of parts) {
    p.t += dt;
    if (p.t < 0) continue;
    p.px = p.x; p.py = p.y; p.pl = p.l;
    const f = Math.max(0, 1 - p.drag * dt);
    p.vx *= f; p.vy *= f; p.vl = p.vl * f - p.g * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.l += p.vl * dt;
    if (p.l < 0 && p.g) { // hits the ground: chunks bounce once and lose most of their speed, sparks die
      p.l = 0;
      if (p.k === 'chunk' && !p.bounced) { p.bounced = true; p.vl = -p.vl * 0.3; p.vx *= 0.4; p.vy *= 0.4; p.vr *= 0.4; }
      else if (p.k === 'spark') p.t = p.life;
      else { p.vl = 0; p.vx *= 0.5; p.vy *= 0.5; p.vr = 0; }
    }
    p.rot += p.vr * dt;
    if (p.trail && p.l > 2 && Math.random() < dt * 20) add({ k: 'smoke', tint: 'dark', x: p.x, y: p.y, l: p.l, vl: 8, drag: 0.5, life: rnd(0.6, 1), s0: 2.5, s1: 9, a: 0.6 });
  }
  parts = parts.filter(p => p.t < p.life);
  // smoke first (under the fire), then fire and flashes added on, then sparks and chunks on top
  for (const p of parts) {
    if (p.t < 0 || p.k !== 'smoke') continue;
    const k = p.t / p.life, S = P(p.x, p.y, p.l), s = (p.s0 + (p.s1 - p.s0) * Math.sqrt(k)) * z;
    c.globalAlpha = p.a * Math.min(1, k * 8) * (1 - k) * (1 - k * 0.3);
    const sp = (SMOKE[p.tint] || SMOKE.dark)[p.v % 3];
    c.drawImage(sp, S.x - s, S.y - s, s * 2, s * 2);
  }
  for (const p of parts) {
    if (p.t < 0) continue;
    const k = p.t / p.life;
    if (p.k === 'fire' || p.k === 'flame') {
      const S = P(p.x, p.y, p.l), s = (p.s0 + (p.s1 - p.s0) * (p.k === 'fire' ? 1 - (1 - k) * (1 - k) : k)) * z;
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = Math.max(0, 1 - k * k) * (p.k === 'flame' ? 0.85 : 1);
      c.save(); c.translate(S.x, S.y);
      if (p.k === 'flame') c.drawImage(FIRE[p.v % FIRE.length], -s * 0.6, -s * 1.5, s * 1.2, s * 2.2); // a tall tongue, not a ball
      else { c.rotate(p.rot); c.drawImage(FIRE[p.v % FIRE.length], -s, -s, s * 2, s * 2); }
      c.restore();

    } else if (p.k === 'flash') {
      const S = P(p.x, p.y, p.l), s = (p.s0 + (p.s1 - p.s0) * k) * z;
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = (1 - k) * (1 - k);
      c.drawImage(GLOW!, S.x - s, S.y - s, s * 2, s * 2);
      c.drawImage(GLOW!, S.x - s * 0.45, S.y - s * 0.45, s * 0.9, s * 0.9);
    } else if (p.k === 'star') {
      const S = P(p.x, p.y, p.l), s = (p.s0 + (p.s1 - p.s0) * k) * z;
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1 - k * 0.6;
      c.save(); c.translate(S.x, S.y); c.rotate(p.rot); c.drawImage(STAR[p.v % 3], -s, -s, s * 2, s * 2); c.restore();
    }
  }
  c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
  for (const p of parts) {
    if (p.t < 0 || p.k !== 'spark') continue;
    // a short streak along the motion (the same length whatever the frame rate)
    const k = p.t / p.life, T = 0.022, A = P(p.x - p.vx * T, p.y - p.vy * T, Math.max(0, p.l - p.vl * T)), Bp = P(p.x, p.y, p.l);
    c.globalAlpha = 1 - k; c.strokeStyle = k < 0.35 ? '#ffe9a8' : '#ff9a3a'; c.lineWidth = p.s0 * 0.8 * z;
    c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(Bp.x, Bp.y); c.stroke();
  }
  c.globalCompositeOperation = 'source-over'; c.lineCap = 'butt';
  for (const p of parts) {
    if (p.t < 0 || p.k !== 'chunk') continue;
    const k = p.t / p.life, S = P(p.x, p.y, p.l), s = p.s0 * z;
    c.globalAlpha = Math.min(1, (1 - k) * 3); c.fillStyle = p.tint === 'dirt' ? DIRT : HULL;
    c.save(); c.translate(S.x, S.y); c.rotate(p.rot); c.fillRect(-s, -s * 0.6, s * 2, s * 1.2);
    if (p.trail && p.l > 1) { c.globalCompositeOperation = 'lighter'; c.globalAlpha *= 0.8; c.drawImage(GLOW!, -s * 2.2, -s * 2.2, s * 4.4, s * 4.4); c.globalCompositeOperation = 'source-over'; }
    c.restore();
  }
  c.globalAlpha = 1;
}

/** night: fire and flashes drawn once more over the darkened scene so they burn bright */
export function drawBoomNight(c: CanvasRenderingContext2D, P: Proj, z: number, a: number) {
  if (!GLOW || a < 0.02) return;
  c.globalCompositeOperation = 'lighter';
  for (const p of parts) {
    if (p.t < 0) continue;
    const k = p.t / p.life;
    if (p.k === 'fire' || p.k === 'flame' || p.k === 'flash' || p.k === 'star') {
      const S = P(p.x, p.y, p.l), s = (p.s0 + (p.s1 - p.s0) * k) * z * (p.k === 'flash' ? 1 : 1.2);
      c.globalAlpha = a * (1 - k) * 0.8; c.drawImage(p.k === 'star' ? STAR[p.v % 3] : GLOW, S.x - s, S.y - s, s * 2, s * 2);
    }
  }
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
}
/** night: light the ground under fires and flashes (world x, y, radius, strength) */
export function boomLights(cb: (x: number, y: number, r: number, a: number, hot: boolean) => void) {
  for (const p of parts) {
    if (p.t < 0) continue;
    const k = p.t / p.life;
    if (p.k === 'flash') cb(p.x, p.y, p.s0 * 2.5, 1 - k, true);
    else if (p.k === 'fire' && p.v === 0) cb(p.x, p.y, p.s1 * 3, (1 - k) * 0.8, false);
    else if (p.k === 'flame' && p.v === 0) cb(p.x, p.y, p.s0 * 6, (1 - k) * 0.6, false);
  }
}
export function resetBoom() { parts = []; trauma = 0; }
export const boomCount = () => parts.length;
