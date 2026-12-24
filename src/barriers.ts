// The big natural barriers: deep crevasses (desert) and jagged snow-covered mountains (rocky maps).
// Drawing only. They stand in for some of the map's rock obstacles, which keep the exact cells they always blocked.
import { MapDef } from './map';
import { proj } from './game';
import { terrainPattern } from './terrain';
import { Shape, obstacles, biomeOf, inPoly, seeded, rockOutline } from './vfx';
import { Pt, Sun, Space, Box, Pic, Face, face, drawFace, picture, sheetBox, lookOf, pathOf, box, rotKey, inset } from './scenery';
type Ctx = CanvasRenderingContext2D;

const dims = (s: Shape) => s.rect ? { x: s.rect.x + s.rect.w / 2, y: s.rect.y + s.rect.h / 2, w: s.rect.w, h: s.rect.h } : { x: s.circ!.x, y: s.circ!.y, w: s.circ!.r * 2, h: s.circ!.r * 2 };
let looksMap: MapDef | null = null, looks = new Map<string, 'chasm' | 'peak'>();
const keyOf = (s: Shape) => { const d = dims(s); return `${d.x},${d.y}`; };
/** how a rock obstacle is drawn. Obstacles that mirror each other look the same, so no player gets an odd one out. */
export function barrierLook(m: MapDef, s: Shape): 'rock' | 'chasm' | 'peak' {
  if (looksMap !== m) {
    looksMap = m; looks = new Map(); const look = m.biome === 'rocky' ? 'peak' : (m.biome || 'desert') === 'desert' ? 'chasm' : null;
    const groups: { d: number; l: Shape[] }[] = [];
    if (look) for (const q of obstacles(m, 'rock')) { if ((q.rect || q.circ)!.look) continue; const p = dims(q); if (p.w * p.h < 130 * 130 && !q.rect) continue; const d = Math.hypot(p.x - m.w / 2, p.y - m.h / 2), g = groups.find(o => Math.abs(o.d - d) < 9); if (g) g.l.push(q); else groups.push({ d, l: [q] }); }
    groups.sort((a, b) => a.d - b.d).forEach((g, i) => { if (i % 2 === 0) for (const q of g.l) looks.set(keyOf(q), look!); });
  }
  return (s.rect || s.circ)!.look || looks.get(keyOf(s)) || 'rock';
}
const rngOf = (s: Shape) => { const d = dims(s); return seeded(Math.round(d.x * 17 + d.y * 5 + d.w)); };

// ---------- crevasses ----------
interface Chasm { lip: Pt[]; path: Path2D; cracks: Path2D; bb: ReturnType<typeof box>; ledges: Pt[][]; pic: Pic | null; rot: number; all: Box; faces: Face[][] }
const DEPTH = [0, 8, 17, 28, 42, 60, 90, 140];
let chasmMap: MapDef | null = null, chasms: Chasm[] = [];
export function chasmsOf(m: MapDef): Chasm[] {
  if (chasmMap === m) return chasms;
  chasmMap = m;
  chasms = obstacles(m, 'rock').filter(s => barrierLook(m, s) === 'chasm').map(s => {
    const p = dims(s), R = rngOf(s), round = !!s.circ, a = round ? Math.atan2(p.y - m.h / 2, p.x - m.w / 2) + Math.PI / 2 : p.h > p.w ? Math.PI / 2 : 0;
    const len = round ? p.w * 1.16 : Math.max(p.w, p.h) * 1.12, wid = round ? p.w * 0.74 : Math.min(p.w, p.h) * 1.02, ca = Math.cos(a), sa = Math.sin(a);
    // a crooked spine with ragged sides that pinch together at both ends
    const n = Math.max(7, Math.round(len / 17)), up: Pt[] = [], dn: Pt[] = [], spine: Pt[] = []; let off = 0, w1 = 0, w2 = 0;
    const at = (u: number, v: number): Pt => ({ x: p.x + u * ca - v * sa, y: p.y + u * sa + v * ca });
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = (t - 0.5) * len, env = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.42);
      off = off * 0.55 + (R() - 0.5) * wid * 0.2; w1 = w1 * 0.4 + (R() - 0.5) * wid * 0.17; w2 = w2 * 0.4 + (R() - 0.5) * wid * 0.17;
      const j = (R() - 0.5) * 7; spine.push(at(u, off));
      up.push(at(u + j, off - (wid / 2 + w1) * env - 1)); dn.push(at(u - j, off + (wid / 2 + w2) * env + 1));
    }
    const lip = [...up, ...dn.reverse()], N = lip.length, mid = (i: number) => spine[i <= n ? i : N - 1 - i];
    const ledges = DEPTH.map((_, k) => lip.map((q, i) => { const c = mid(i), f = Math.min(0.62, k * 0.035 + (k > 1 ? 0.05 : 0) + (k > 3 ? 0.05 : 0)); return { x: q.x + (c.x - q.x) * f, y: q.y + (c.y - q.y) * f }; }));
    const cracks = new Path2D(); // hairline cracks running out from the lip and beyond both ends
    const crack = (q: Pt, ang: number, L: number) => { cracks.moveTo(q.x, q.y); let x = q.x, y = q.y; for (let k = 0; k < 5; k++) { ang += (R() - 0.5) * 1.1; x += Math.cos(ang) * L / 5; y += Math.sin(ang) * L / 5; cracks.lineTo(x, y); } };
    for (let i = 1; i < N; i += 2 + Math.floor(R() * 4)) { const c = mid(i); crack(lip[i], Math.atan2(lip[i].y - c.y, lip[i].x - c.x), 14 + R() * 26); }
    crack(lip[0], a + Math.PI, 60); crack(lip[n], a, 60);
    return { lip, path: pathOf(lip), cracks, bb: box(lip), ledges, pic: null, rot: 1e9, all: { x: 0, y: 0, w: 1, h: 1 }, faces: [] };
  });
  return chasms;
}
export function drawChasms(c: Ctx, m: MapDef, S: Space, sun: Sun, view: Box) {
  const biome = m.biome || 'desert', pat = terrainPattern(c, biome, 'cliff');
  for (const h of chasmsOf(m)) {
    if (!S.on(h.bb.x0 - 60, h.bb.y0 - 60, h.bb.x1 + 60, h.bb.y1 + 60)) continue;
    if (h.rot !== rotKey()) {
      h.rot = rotKey(); h.all = sheetBox(h.lip, 0, 62); h.faces = [];
      const N = h.lip.length; let area = 0; h.lip.forEach((p, i) => { const q = h.lip[(i + 1) % N]; area += p.x * q.y - q.x * p.y; }); const sg = area > 0 ? 1 : -1;
      for (let k = 0; k + 1 < DEPTH.length; k++) { const T = h.ledges[k], B = h.ledges[k + 1], l: Face[] = []; let u = k * 90;
        for (let i = 0; i < N; i++) { const j = (i + 1) % N, a = B[i], b = B[j], dx = b.x - a.x, dy = b.y - a.y, D = Math.hypot(dx, dy); if (D < 0.5) continue;
          const f = face(a, b, (-dy / D) * sg, (dx / D) * sg, -DEPTH[k + 1], -DEPTH[k + 1], -DEPTH[k], -DEPTH[k], u, T[i], T[j]); if (f) l.push(f); u += D; }
        h.faces.push(l.sort((a, b) => a.d - b.d)); }
    }
    const paint = (q: Ctx, s: Space) => paintChasm(q, h, s, sun, pat, biomeOf(m).cliffLit), p = picture(c, S, h.pic, h.all, view, lookOf(sun, biome), paint);
    if (p) h.pic = p; else paint(c, S);
  }
}
function paintChasm(c: Ctx, h: Chasm, S: Space, sun: Sun, pat: CanvasPattern | null, flat: string) {
  S.flat(0); c.lineJoin = 'round'; c.lineCap = 'round';
  for (const [w, a] of [[34, 0.05], [22, 0.07], [11, 0.1]]) { c.strokeStyle = `rgba(52,30,12,${a})`; c.lineWidth = w; c.stroke(h.path); } // the ground sinks toward the edge
  c.strokeStyle = 'rgba(40,22,10,0.55)'; c.lineWidth = 1.8; c.stroke(h.cracks);
  c.save(); c.clip(h.path); c.fillStyle = '#0b0705'; c.fill(h.path);
  for (let k = h.faces.length - 1; k >= 0; k--) { // deepest first; each step down is darker
    S.iso(); const dark = [0.03, 0.3, 0.58, 0.8, 0.93, 0.98, 1][k];
    for (const f of h.faces[k]) { drawFace(c, f, pat, sun, flat); c.fillStyle = `rgba(12,7,4,${dark.toFixed(2)})`; c.fill(f.path); }
  }
  // the sunny side's edge throws its shadow down into the gap
  S.flat(0); c.strokeStyle = 'rgba(8,4,2,0.4)'; c.lineWidth = 12; c.save(); c.translate(sun.x * 5, sun.y * 5); c.stroke(h.path); c.restore();
  c.restore();
  c.strokeStyle = 'rgba(38,20,8,0.7)'; c.lineWidth = 3.4; c.stroke(h.path);
  c.save(); c.translate(-sun.x * 2.2, -sun.y * 2.2); c.strokeStyle = 'rgba(255,232,190,0.55)'; c.lineWidth = 1.6; c.stroke(h.path); c.restore();
  c.lineCap = 'butt';
}
/** seen from straight above (the top-down view, painted into the ground) */
export function paintChasmsFlat(c: Ctx, m: MapDef) {
  for (const h of chasmsOf(m)) {
    c.save(); c.lineJoin = 'round'; c.strokeStyle = 'rgba(52,30,12,0.16)'; c.lineWidth = 22; c.stroke(h.path); c.strokeStyle = 'rgba(40,22,10,0.55)'; c.lineWidth = 2; c.stroke(h.cracks);
    const pat = terrainPattern(c, m.biome || 'desert', 'cliff'); if (pat) pat.setTransform(new DOMMatrix([0.35, 0, 0, 0.35, 0, 0]));
    c.fillStyle = pat || biomeOf(m).cliffLit; c.fill(h.path); c.clip(h.path);
    h.ledges.forEach((l, k) => { if (k) { c.fillStyle = `rgba(12,7,4,${(0.18 + k * 0.05).toFixed(2)})`; c.fill(pathOf(l)); } });
    c.strokeStyle = 'rgba(8,4,2,0.5)'; c.lineWidth = 16; c.translate(5, 3); c.stroke(h.path); c.restore();
    c.strokeStyle = 'rgba(255,232,190,0.5)'; c.lineWidth = 2; c.stroke(h.path);
  }
}

// ---------- mountains ----------
export interface Peaks { tri: { a: number; b: number; c: number }[]; v: { x: number; y: number; z: number }[]; shade: { o: Pt[]; h: number }[]; H: number; snow: number }
/** a mountain's foot spreads a little past the ground it blocks: low slopes that a passing tank may brush */
export const peakBase = (s: Shape) => inset(rockOutline(s), s.circ ? -20 : -14);
export function peaksOf(s: Shape): Peaks {
  const base = peakBase(s), q = dims(s), G2 = s.circ ? 36 : 22, p = { ...q, w: q.w + G2, h: q.h + G2 }, R = rngOf(s), size = Math.min(p.w, p.h), long = Math.max(p.w, p.h), H = (66 + size * 0.68) * (0.84 + R() * 0.34), across = p.h > p.w;
  // a row of summits along the longer side, the tallest near the middle, with lower shoulders between and in front
  const tops: { x: number; y: number; z: number; r: number; f: number }[] = [], n = Math.max(1, Math.round(long / (size * 0.72)));
  const add = (u: number, v: number, z: number, r: number) => tops.push({ x: p.x + (across ? v : u), y: p.y + (across ? u : v), z, r, f: R() * 6.28 });
  for (let i = 0; i < n; i++) { const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * 2; add(t * (long / 2 - size * 0.42) + (R() - 0.5) * size * 0.16, (R() - 0.5) * size * 0.2, H * (1 - 0.22 * Math.abs(t)) * (0.78 + R() * 0.24), size * (0.62 + R() * 0.12)); }
  for (let i = 0; i < n + 3; i++) { const g = R() * 6.28, q = size * (0.2 + R() * 0.12); add((R() - 0.5) * (long - size) + Math.cos(g) * q, Math.sin(g) * q, H * (0.4 + R() * 0.36), size * (0.36 + R() * 0.14)); }
  tops[0].z = Math.max(tops[0].z, H * 0.86);
  const height = (x: number, y: number) => { let z = 0; for (const t of tops) { const dx = x - t.x, dy = y - t.y, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx); // ribs and gullies run down from each summit
    z = Math.max(z, t.z * (1 - Math.pow(d / (t.r * (1 + 0.27 * Math.sin(a * 5 + t.f) + 0.15 * Math.sin(a * 8 + t.f * 3))), 0.8))); } return z; };
  const G = Math.max(8, Math.min(11, size / 11)), bb = box(base), W = Math.ceil((bb.x1 - bb.x0) / G) + 1, Hh = Math.ceil((bb.y1 - bb.y0) / G) + 1, v: Peaks['v'] = [], inn: boolean[] = [];
  const edge = (x: number, y: number) => { let best = 1e9, bx = x, by = y; for (let i = 0; i < base.length; i++) { const a = base[i], b = base[(i + 1) % base.length], ex = b.x - a.x, ey = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey || 1))), qx = a.x + ex * t, qy = a.y + ey * t, d = Math.hypot(x - qx, y - qy); if (d < best) { best = d; bx = qx; by = qy; } } return { d: best, x: bx, y: by }; };
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    let x = bb.x0 + i * G + (R() - 0.5) * G * 0.55, y = bb.y0 + j * G + (R() - 0.5) * G * 0.55; const q = edge(x, y), ok = inPoly(base, x, y);
    if (!ok) { x = q.x; y = q.y; }
    inn.push(ok); v.push({ x, y, z: ok ? Math.max(2 + R() * 4, height(x, y) * Math.min(1, 0.35 + q.d / (size * 0.3)) + (R() - 0.5) * 7) : 0 });
  }
  for (const t of tops) { let k = -1, bd = G * G * 1.5; v.forEach((q, i) => { const d = (q.x - t.x) ** 2 + (q.y - t.y) ** 2; if (inn[i] && d < bd) { bd = d; k = i; } }); if (k >= 0) v[k] = { x: t.x, y: t.y, z: t.z }; } // sharp summits
  const tri: Peaks['tri'] = [], put = (a: number, b: number, c: number) => { if (inn[a] || inn[b] || inn[c]) tri.push({ a, b, c }); };
  for (let j = 0; j + 1 < Hh; j++) for (let i = 0; i + 1 < W; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; if ((i + j) % 2) { put(a, b, d); put(a, d, c); } else { put(a, b, c); put(b, d, c); } }
  const shade = tops.slice(0, n).map(t => ({ o: [0, 1, 2, 3, 4, 5].map(k => ({ x: t.x + Math.cos(k * 1.047) * size * 0.4, y: t.y + Math.sin(k * 1.047) * size * 0.4 })), h: t.z }));
  return { tri, v, shade, H, snow: H * 0.5 };
}
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
export function paintPeaks(c: Ctx, P: Peaks, foot: Path2D, S: Space, sun: Sun, pat: CanvasPattern | null, live = false) { // live = the camera is turning: no fine rock grain, to stay quick
  if (live) pat = null;
  S.flat(0); c.lineJoin = 'round'; c.strokeStyle = 'rgba(52,50,48,0.16)'; for (const w of [52, 38, 26, 14]) { c.lineWidth = w; c.stroke(foot); }
  S.iso(); const q = P.v.map(v => { const s = proj(v.x, v.y); return { x: s.x, y: s.y - v.z, g: s.y }; }), l = Math.hypot(sun.x, sun.y) || 1, sx = -sun.x / l * 0.78, sy = -sun.y / l * 0.78, sz = 0.62;
  const list = P.tri.map(t => ({ t, d: q[t.a].g + q[t.b].g + q[t.c].g })).sort((a, b) => a.d - b.d);
  if (pat) pat.setTransform(new DOMMatrix([0.4, 0, 0, 0.4, 0, 0]));
  for (const { t } of list) {
    const A = q[t.a], B = q[t.b], C = q[t.c]; if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) <= 0) continue; // faces away
    const a = P.v[t.a], b = P.v[t.b], d = P.v[t.c], ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = d.x - a.x, vy = d.y - a.y, vz = d.z - a.z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const n = (Math.hypot(nx, ny, nz) || 1) * (nz < 0 ? -1 : 1); nx /= n; ny /= n; nz /= n;
    const lit = Math.max(0, Math.min(1, 0.22 + 0.86 * (nx * sx + ny * sy + nz * sz))), z = (a.z + b.z + d.z) / 3, snow = z + nz * 26 - 13 + ((t.a * 37) % 11) - 5 > P.snow;
    const col = snow ? mix([112, 130, 160], [250, 252, 255], Math.min(1, lit * 1.15)) : mix([34, 35, 41], [172, 163, 151], lit);
    c.fillStyle = c.strokeStyle = `rgb(${col.map(Math.round).join(',')})`; c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.lineTo(C.x, C.y); c.closePath(); c.fill(); c.stroke();
    if (pat && !snow) { c.globalAlpha = 0.2; c.fillStyle = pat; c.fill(); c.globalAlpha = 1; }
  }
}
/** the top-down view: the same mountain lit from the side, straight from above */
export function paintPeaksFlat(c: Ctx, s: Shape) {
  const P = peaksOf(s), o = peakBase(s); c.save(); c.fillStyle = 'rgba(16,14,14,0.34)'; c.save(); c.translate(16, 14); c.fill(pathOf(o)); c.restore();
  for (const t of P.tri) {
    const a = P.v[t.a], b = P.v[t.b], d = P.v[t.c], ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = d.x - a.x, vy = d.y - a.y, vz = d.z - a.z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const n = (Math.hypot(nx, ny, nz) || 1) * (nz < 0 ? -1 : 1); nx /= n; ny /= n; nz /= n;
    const lit = Math.max(0, Math.min(1, 0.22 + 0.86 * (-nx * 0.6 - ny * 0.5 + nz * 0.62))), z = (a.z + b.z + d.z) / 3, snow = z + nz * 26 - 13 + ((t.a * 37) % 11) - 5 > P.snow;
    const col = snow ? mix([112, 130, 160], [250, 252, 255], Math.min(1, lit * 1.15)) : mix([34, 35, 41], [172, 163, 151], lit);
    c.fillStyle = c.strokeStyle = `rgb(${col.map(Math.round).join(',')})`; c.lineWidth = 1; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(d.x, d.y); c.closePath(); c.fill(); c.stroke();
  }
  c.restore();
}
