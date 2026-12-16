// Building surface materials, made in code at start-up (no image files): concrete, corrugated metal and armour plate.
// Each is a small grey detail texture centred on mid grey, laid over the building's own colours with the
// 'overlay' blend, so team colours and the existing palette stay as they are and only gain surface detail.
// Draw-only: nothing here touches the simulation.

export type Mat = 'concrete' | 'metal' | 'armour';

const SIZE: Record<Mat, number> = { concrete: 128, metal: 64, armour: 128 };
// world px per texel: concrete and armour panels about 32 world px, corrugation ribs about 5 px apart
export const MAT_SCALE: Record<Mat, number> = { concrete: 0.5, metal: 0.45, armour: 0.5 };

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function make(kind: Mat): HTMLCanvasElement {
  const n = SIZE[kind], cv = document.createElement('canvas'); cv.width = cv.height = n;
  const c = cv.getContext('2d')!, R = rng(kind.length * 977 + 13);
  c.fillStyle = '#808080'; c.fillRect(0, 0, n, n);
  // draw a shape at x,y and its wrapped copies so the tile repeats without seams
  const wrap = (f: (x: number, y: number) => void, x: number, y: number) => { for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) f(x + ox, y + oy); };
  const speck = (count: number, a: number, rmax: number) => {
    for (let i = 0; i < count; i++) {
      const x = R() * n, y = R() * n, r = 0.4 + R() * rmax, v = R() < 0.5 ? 0 : 255;
      c.fillStyle = `rgba(${v},${v},${v},${a * (0.4 + R() * 0.6)})`;
      wrap((X, Y) => { c.beginPath(); c.arc(X, Y, r, 0, Math.PI * 2); c.fill(); }, x, y);
    }
  };
  const stain = (count: number, a: number, rmin: number, rmax: number) => {
    for (let i = 0; i < count; i++) {
      const x = R() * n, y = R() * n, r = rmin + R() * (rmax - rmin), dark = R() < 0.7;
      wrap((X, Y) => {
        const g = c.createRadialGradient(X, Y, 0, X, Y, r);
        g.addColorStop(0, dark ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.7})`); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.fillRect(X - r, Y - r, r * 2, r * 2);
      }, x, y);
    }
  };
  if (kind === 'concrete') {
    stain(10, 0.16, 10, 34);
    speck(900, 0.22, 0.9);
    // cast-slab joints: a light and a dark line, one slab per tile
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, 0, n, 1.5); c.fillRect(0, 0, 1.5, n);
    c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(0, 2, n, 1); c.fillRect(2, 0, 1, n);
    for (let i = 0; i < 6; i++) { // hairline cracks
      let x = R() * n, y = R() * n; c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 0.7; c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 14; y += (R() - 0.5) * 14; c.lineTo(x, y); } c.stroke();
    }
  } else if (kind === 'metal') {
    // corrugation: ribs every 8 texels, lit on one side, shaded on the other
    for (let x = 0; x < n; x++) {
      const t = Math.sin((x / 8) * Math.PI * 2), v = 128 + t * 46;
      c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(x, 0, 1, n);
    }
    stain(6, 0.2, 6, 20); // weathering and rust runs
    for (let i = 0; i < 8; i++) { const x = R() * n, y = R() * n, h = 8 + R() * 24; c.fillStyle = 'rgba(0,0,0,0.14)'; wrap((X, Y) => c.fillRect(X, Y, 1.5, h), x, y); }
    c.fillStyle = 'rgba(0,0,0,0.4)'; c.fillRect(0, 0, n, 1.2); // sheet overlap
    speck(200, 0.12, 0.6);
  } else {
    // armour plate: two by two panels, bevelled seams, rivets along the seams, scuffs
    for (const [px, py] of [[0, 0], [64, 0], [0, 64], [64, 64]]) { const v = 118 + R() * 22; c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(px, py, 64, 64); }
    for (const p of [0, 64]) {
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(p, 0, 1.5, n); c.fillRect(0, p, n, 1.5);
      c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(p + 2, 0, 1, n); c.fillRect(0, p + 2, n, 1);
    }
    for (const p of [0, 64]) for (let k = 8; k < n; k += 16) for (const [x, y] of [[p + 6, k], [k, p + 6]]) {
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.arc(x + 0.6, y + 0.6, 1.6, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.45)'; c.beginPath(); c.arc(x, y, 1.2, 0, Math.PI * 2); c.fill();
    }
    for (let i = 0; i < 14; i++) { // scratches
      const x = R() * n, y = R() * n, a = R() * Math.PI, l = 4 + R() * 12;
      c.strokeStyle = `rgba(255,255,255,${0.12 + R() * 0.15})`; c.lineWidth = 0.6;
      wrap((X, Y) => { c.beginPath(); c.moveTo(X, Y); c.lineTo(X + Math.cos(a) * l, Y + Math.sin(a) * l); c.stroke(); }, x, y);
    }
    stain(5, 0.12, 8, 26);
    speck(300, 0.1, 0.6);
  }
  return cv;
}

const tiles = new Map<Mat, HTMLCanvasElement>();
const pats = new WeakMap<CanvasRenderingContext2D, Map<Mat, CanvasPattern>>();
export function matPattern(ctx: CanvasRenderingContext2D, kind: Mat): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  let m = pats.get(ctx); if (!m) { m = new Map(); pats.set(ctx, m); }
  let p = m.get(kind);
  if (!p) {
    let t = tiles.get(kind); if (!t) { t = make(kind); tiles.set(kind, t); }
    p = ctx.createPattern(t, 'repeat')!; m.set(kind, p);
  }
  return p;
}
