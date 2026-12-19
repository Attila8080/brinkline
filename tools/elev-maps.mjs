// Brinkline Elevated map pack: 9 iso-only maps with high ground. Builds map defs with a height raster
// on the 50px grid (level 0 low, 1 high, 2 summit), vehicle ramps and infantry scrambles, checks that
// bases, sites, masts and obstacles sit on flat ground, that every player can reach everything, and
// how fair the routes are. Writes src/maps-elev.ts (baked integer data, so every screen gets the same grid).
// Run: node tools/elev-maps.mjs [preview.json]
import fs from 'fs';
const CELL = 50, OUT = process.argv[2];
const R = v => Math.round(v);
const deg = d => d * Math.PI / 180;

// feature types (all in world px):
//  {t:'disc',x,y,r,lvl} {t:'rect',x,y,w,h,lvl} {t:'ring',x,y,r0,r1,lvl,gaps:[[a0,a1]...]} (angles deg)
//  ramp: {x,y,dx,dy,len,wid,lo}  centre, unit dir going UP, length, width, low level; inf:true = infantry scramble
//  obstacles: {x,y,r,kind} blobs (rock/trees/water); points: starts, sites, towers {value}, crates
function xf(f, T) { // apply a point transform + its linear part to a feature
  const o = { ...f }; const p = T.p({ x: f.x, y: f.y }); o.x = R(p.x); o.y = R(p.y);
  if ('dx' in f) { const d = T.v({ x: f.dx, y: f.dy }); o.dx = d.x; o.dy = d.y; }
  if (f.t === 'rect') { const c = T.p({ x: f.x + f.w / 2, y: f.y + f.h / 2 }); const s = T.v({ x: f.w, y: f.h }); o.w = Math.abs(R(s.x)); o.h = Math.abs(R(s.y)); o.x = R(c.x - o.w / 2); o.y = R(c.y - o.h / 2); }
  if (f.gaps) o.gaps = f.gaps.map(([a, b]) => [a + T.rot, b + T.rot]);
  return o;
}
function sym(kind, W, H) { // list of transforms for the symmetry
  const id = { p: q => q, v: q => q, rot: 0 };
  if (kind === 'pm') return [id, { p: q => ({ x: W - q.x, y: H - q.y }), v: q => ({ x: -q.x, y: -q.y }), rot: 180 }];
  if (kind === 'quad') return [id, { p: q => ({ x: W - q.x, y: q.y }), v: q => ({ x: -q.x, y: q.y }), rot: 0, mx: 1 }, { p: q => ({ x: q.x, y: H - q.y }), v: q => ({ x: q.x, y: -q.y }), rot: 0, my: 1 }, { p: q => ({ x: W - q.x, y: H - q.y }), v: q => ({ x: -q.x, y: -q.y }), rot: 180 }];
  const n = kind === 'r3' ? 3 : 4, c = { x: W / 2, y: H / 2 };
  return [...Array(n).keys()].map(k => { const a = k * 2 * Math.PI / n, C = Math.cos(a), S = Math.sin(a);
    const v = q => ({ x: q.x * C - q.y * S, y: q.x * S + q.y * C });
    return { p: q => { const r = v({ x: q.x - c.x, y: q.y - c.y }); return { x: c.x + r.x, y: c.y + r.y }; }, v, rot: k * 360 / n }; });
}
function build(meta, W, H, symKind, s, extra = {}) {
  const T = sym(symKind, W, H);
  const all = (arr = []) => arr.flatMap(f => T.map(t => xf(f, t)));
  const uniq = a => { const seen = new Set(); return a.filter(p => { const k = `${p.x},${p.y}`; if (seen.has(k)) return false; seen.add(k); return true; }); };
  // a ring's gaps turn with the transform; mirrored transforms flip angles (only used with rotation symmetry)
  const m = { ...meta, w: W, h: H, sym: symKind, ...extra,
    starts: T.map(t => xf(s.start, t)), sites: uniq(all(s.sites)), towers: uniq([...all(s.towers), ...(s.centre ? [{ x: W / 2, y: H / 2, value: 2, ...s.centre }] : [])]),
    crateSpots: uniq(all(s.crates)), blobs: uniq(all(s.blobs)),
    terrain: [...(s.base || []), ...uniqF(all(s.terrain)), ...(s.top || [])], ramps: uniqF(all(s.ramps)) };
  return m;
}
function uniqF(a) { const seen = new Set(); return a.filter(f => { const k = JSON.stringify(f); if (seen.has(k)) return false; seen.add(k); return true; }); }

// ---------- raster ----------
function raster(m) {
  const cols = Math.ceil(m.w / CELL), rows = Math.ceil(m.h / CELL), N = cols * rows;
  const lvl = new Float32Array(N), kind = new Uint8Array(N); // kind: 0 open, 1 rock, 2 trees(blocked for veh+inf), 3 water, 4 outside arena, 5 ramp, 6 scramble
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL, i = cy * cols + cx;
    if (m.arena && Math.hypot(x - m.arena.cx, y - m.arena.cy) > m.arena.r) { kind[i] = 4; continue; }
    for (const f of m.terrain) {
      let hit = false;
      if (f.t === 'disc') hit = Math.hypot(x - f.x, y - f.y) <= f.r;
      else if (f.t === 'rect') hit = x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h;
      else if (f.t === 'ring') { const d = Math.hypot(x - f.x, y - f.y); if (d >= f.r0 && d <= f.r1) { let a = Math.atan2(y - f.y, x - f.x) * 180 / Math.PI; hit = !(f.gaps || []).some(([a0, a1]) => { const n = v => ((v % 360) + 360) % 360; const A = n(a - a0), B = n(a1 - a0); return A <= B; }); } }
      if (hit) lvl[i] = f.lvl;
    }
    for (const b of m.blobs) if (Math.hypot(x - b.x, y - b.y) <= b.r) kind[i] = b.kind === 'rock' ? 1 : b.kind === 'trees' ? 2 : 3;
  }
  for (const r of m.ramps) { // a ramp: cells in its box get a level that climbs from lo to lo+1 along its direction
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const x = (cx + 0.5) * CELL - r.x, y = (cy + 0.5) * CELL - r.y, i = cy * cols + cx;
      const a = x * r.dx + y * r.dy, b = -x * r.dy + y * r.dx;
      if (Math.abs(a) <= r.len / 2 && Math.abs(b) <= r.wid / 2 && kind[i] !== 4) { lvl[i] = r.lo + Math.min(1, Math.max(0, a / r.len + 0.5)); kind[i] = r.inf ? 6 : 5; }
    }
  }
  return { cols, rows, lvl: Array.from(lvl, v => Math.round(v * 100) / 100), kind: Array.from(kind) };
}
// movement: neighbours may differ by at most 0.5 level when one is a ramp/scramble, else must be equal
function passable(G, i, j, inf) {
  const ki = G.kind[i], kj = G.kind[j];
  for (const k of [ki, kj]) { if (k === 1 || k === 2 || k === 3 || k === 4) return false; if (k === 6 && !inf) return false; }
  const d = Math.abs(G.lvl[i] - G.lvl[j]);
  if (ki >= 5 || kj >= 5) return d <= 0.36;
  return d < 0.01;
}
function bfs(G, sx, sy, inf) {
  const { cols, rows } = G, N = cols * rows, dist = new Float64Array(N).fill(Infinity);
  const s = Math.floor(sy / CELL) * cols + Math.floor(sx / CELL); dist[s] = 0;
  // Dijkstra-lite with 8-neighbours (diagonal only if both sides open), binary heap
  const h = [[0, s]]; const push = (d, i) => { h.push([d, i]); let k = h.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (h[p][0] <= h[k][0]) break; [h[p], h[k]] = [h[k], h[p]]; k = p; } };
  const pop = () => { const t = h[0], l = h.pop(); if (h.length) { h[0] = l; let k = 0; for (;;) { let a = 2 * k + 1, b = a + 1, m = k; if (a < h.length && h[a][0] < h[m][0]) m = a; if (b < h.length && h[b][0] < h[m][0]) m = b; if (m === k) break; [h[m], h[k]] = [h[k], h[m]]; k = m; } } return t; };
  while (h.length) { const [d, i] = pop(); if (d > dist[i]) continue; const x = i % cols, y = (i / cols) | 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { if (!ox && !oy) continue; const nx = x + ox, ny = y + oy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue; const j = ny * cols + nx;
      if (!passable(G, i, j, inf)) continue; if (ox && oy && (!passable(G, i, y * cols + nx, inf) || !passable(G, i, ny * cols + x, inf))) continue;
      const nd = d + (ox && oy ? 1.414 : 1); if (nd < dist[j]) { dist[j] = nd; push(nd, j); } } }
  return dist;
}
const at = (G, p) => Math.floor(p.y / CELL) * G.cols + Math.floor(p.x / CELL);
function nearestOpen(G, d, p) { let best = Infinity; const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL); for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) { const x = cx + ox, y = cy + oy; if (x < 0 || y < 0 || x >= G.cols || y >= G.rows) continue; best = Math.min(best, d[y * G.cols + x]); } return best; }

// ---------- the 9 maps ----------
const maps = [];
const ramp = (x, y, ang, len, wid, lo = 0, inf = false) => ({ x, y, dx: R(Math.cos(deg(ang)) * 1000) / 1000, dy: R(Math.sin(deg(ang)) * 1000) / 1000, len, wid, lo, ...(inf ? { inf: true } : {}) });
const pol = (S, a, r, extra = {}) => ({ x: R(S / 2 + Math.cos(deg(a)) * r), y: R(S / 2 + Math.sin(deg(a)) * r), ...extra });
const polR = (S, a, r, rampAng, len, wid, lo, inf) => { const p = pol(S, a, r); return ramp(p.x, p.y, rampAng, len, wid, lo, inf); };

// a ramp that sits on a disc's edge facing a target point (or an angle), climbing inward
const edgeT = (cx, cy, r, tx, ty, len, wid, lo = 0, inf = false) => { const a = Math.atan2(ty - cy, tx - cx); return ramp(R(cx + Math.cos(a) * r), R(cy + Math.sin(a) * r), a * 180 / Math.PI + 180, len, wid, lo, inf); };
const edgeA = (cx, cy, r, ang, len, wid, lo = 0, inf = false) => edgeT(cx, cy, r, cx + Math.cos(deg(ang)) * 100, cy + Math.sin(deg(ang)) * 100, len, wid, lo, inf);

// 1. Desert 2p: Mesa Divide
{ const W = 3000, H = 1900;
  maps.push(build({ id: 'mesa-divide', name: 'Mesa Divide', biome: 'desert', players: 2,
    blurb: 'A great mesa splits the map with a summit and the double mast on top. Each base sits on its own shelf with one wide ramp and an infantry scramble. The mesa has one ramp facing each player, so whoever holds it covers both lowland roads.' }, W, H, 'pm', {
    start: { x: 380, y: 1520 },
    terrain: [{ t: 'rect', x: 0, y: 1150, w: 800, h: 750, lvl: 1 }, { t: 'rect', x: 1150, y: 600, w: 700, h: 700, lvl: 1 }, { t: 'disc', x: 1150, y: 950, r: 300, lvl: 1 }, { t: 'disc', x: 650, y: 380, r: 170, lvl: 1 }],
    top: [{ t: 'disc', x: 1500, y: 950, r: 140, lvl: 2 }],
    ramps: [ramp(800, 1600, 180, 240, 200), ramp(250, 1150, 90, 160, 60, 0, true), ramp(1650, 1300, -90, 240, 200), edgeA(1500, 950, 140, 90, 140, 120, 1), edgeA(650, 380, 170, 90, 160, 130)],
    sites: [{ x: 300, y: 650 }], towers: [{ x: 650, y: 360, value: 1 }, { x: 1250, y: 1700, value: 1 }], centre: {},
    crates: [{ x: 1000, y: 300 }, { x: 150, y: 950 }, { x: 950, y: 1150 }, { x: 1350, y: 150 }],
    blobs: [{ x: 900, y: 500, r: 60, kind: 'rock' }, { x: 380, y: 300, r: 70, kind: 'rock' }, { x: 1050, y: 1600, r: 55, kind: 'rock' }],
  })); }
// 2. Desert 3p: Three Buttes
{ const S = 2800, b = pol(S, 30, 700), p1 = pol(S, 90, 960), p3 = pol(S, -30, 960);
  maps.push(build({ id: 'three-buttes', name: 'Three Buttes', biome: 'desert', players: 3,
    blurb: 'Bases sit low. Between each pair of neighbours stands a butte with a mast on top and a ramp facing each of them, plus an infantry scramble from the basin. The double mast lies in the open basin, overlooked by all three buttes: take a butte first, then the centre.' }, S, S, 'r3', {
    start: p1,
    terrain: [{ ...b, t: 'disc', r: 270, lvl: 1 }],
    ramps: [edgeT(b.x, b.y, 270, p1.x, p1.y, 220, 170), edgeT(b.x, b.y, 270, p3.x, p3.y, 220, 170), edgeT(b.x, b.y, 270, S / 2, S / 2, 160, 60, 0, true)],
    sites: [pol(S, 130, 1080)], towers: [{ ...b, value: 1 }, pol(S, 150, 1180, { value: 1 })], centre: {},
    crates: [pol(S, 90, 520), pol(S, 60, 1180), pol(S, 120, 700)],
    blobs: [pol(S, 90, 300, { r: 70, kind: 'rock' }), pol(S, 75, 1200, { r: 70, kind: 'rock' }), pol(S, 112, 1000, { r: 60, kind: 'rock' })],
  }, { arena: { cx: S / 2, cy: S / 2, r: 1350, kind: 'dunes' } })); }
// 3. Desert 4p: Tableland
{ const W = 3400, H = 2400;
  maps.push(build({ id: 'tableland', name: 'Tableland', biome: 'desert', players: 4,
    blurb: 'A cross-shaped table rises in the middle with a summit and the double mast on top. Each player has two ramps up to the table near home and the summit has four. The edge masts sit on small lookouts with a ramp from each neighbour.' }, W, H, 'quad', {
    start: { x: 380, y: 380 },
    base: [{ t: 'rect', x: 1300, y: 700, w: 800, h: 1000, lvl: 1 }, { t: 'rect', x: 1000, y: 950, w: 1400, h: 500, lvl: 1 }],
    terrain: [{ t: 'disc', x: 1700, y: 250, r: 170, lvl: 1 }, { t: 'disc', x: 250, y: 1200, r: 170, lvl: 1 }],
    top: [{ t: 'disc', x: 1700, y: 1200, r: 230, lvl: 2 }],
    ramps: [ramp(1450, 700, 90, 220, 180), ramp(1000, 1100, 0, 220, 180), edgeA(1700, 1200, 230, 225, 150, 120, 1), ramp(1530, 250, 0, 160, 130), ramp(250, 1030, 90, 160, 130)],
    sites: [{ x: 380, y: 850 }], towers: [{ x: 850, y: 600, value: 1 }, { x: 1700, y: 250, value: 1 }, { x: 250, y: 1200, value: 1 }], centre: {},
    crates: [{ x: 750, y: 150 }, { x: 150, y: 650 }, { x: 1150, y: 450 }, { x: 750, y: 1000 }],
    blobs: [{ x: 650, y: 800, r: 70, kind: 'rock' }, { x: 1150, y: 200, r: 60, kind: 'rock' }],
  })); }
// 4. Grassland 2p: Highmoor
{ const W = 3000, H = 1900;
  maps.push(build({ id: 'highmoor', name: 'Highmoor', biome: 'grassland', players: 2,
    blurb: 'A wooded ridge runs across the map, cut in the middle by a river ford with the double mast. Each ridge half has a wide ramp on its owner\'s side and only an infantry scramble from the enemy side, so the ford is a killing ground for whoever holds the ridges.' }, W, H, 'pm', {
    start: { x: 400, y: 1500 },
    terrain: [{ t: 'rect', x: 500, y: 700, w: 850, h: 300, lvl: 1 }, { t: 'disc', x: 500, y: 850, r: 150, lvl: 1 }],
    ramps: [ramp(900, 1000, -90, 220, 220), ramp(1100, 700, 90, 160, 60, 0, true)],
    sites: [{ x: 350, y: 400 }], towers: [{ x: 650, y: 850, value: 1 }, { x: 1250, y: 1650, value: 1 }], centre: {},
    crates: [{ x: 1000, y: 250 }, { x: 150, y: 1100 }, { x: 800, y: 1450 }, { x: 1350, y: 450 }],
    blobs: [{ x: 1500, y: 600, r: 90, kind: 'water' }, { x: 1500, y: 430, r: 90, kind: 'water' }, { x: 1500, y: 260, r: 90, kind: 'water' }, { x: 1500, y: 90, r: 100, kind: 'water' },
      { x: 1000, y: 1250, r: 60, kind: 'trees' }, { x: 1250, y: 560, r: 55, kind: 'trees' }, { x: 250, y: 1000, r: 80, kind: 'trees' }, { x: 900, y: 1700, r: 70, kind: 'trees' }],
  })); }
// 5. Grassland 3p: Three Hills
{ const S = 2800, h = pol(S, 90, 960);
  maps.push(build({ id: 'three-hills', name: 'Three Hills', biome: 'grassland', players: 3,
    blurb: 'Each base sits on its own hill with two ramps and an infantry scramble, so home is easy to hold but slow to leave. Meadows and woods fill the lowland, where a small knoll with three ramps holds the double mast. Expansions and side masts are down in the meadows.' }, S, S, 'r3', {
    start: h,
    terrain: [{ ...h, t: 'disc', r: 360, lvl: 1 }, { t: 'disc', x: S / 2, y: S / 2, r: 220, lvl: 1 }],
    ramps: [edgeA(h.x, h.y, 360, -135, 220, 170), edgeA(h.x, h.y, 360, -45, 220, 170), edgeA(h.x, h.y, 360, -90, 160, 60, 0, true), edgeA(S / 2, S / 2, 220, 90, 160, 150)],
    sites: [pol(S, 140, 1000)], towers: [pol(S, 30, 1050, { value: 1 }), pol(S, 150, 650, { value: 1 })], centre: {},
    crates: [pol(S, 60, 650), pol(S, 115, 480), pol(S, 30, 1250)],
    blobs: [pol(S, 55, 450, { r: 90, kind: 'trees' }), pol(S, 30, 780, { r: 80, kind: 'trees' }), pol(S, 140, 1230, { r: 70, kind: 'trees' }), pol(S, 0, 420, { r: 60, kind: 'water' })],
  }, { arena: { cx: S / 2, cy: S / 2, r: 1350, kind: 'hedges' } })); }
// 6. Grassland 4p: Terrace Fields
{ const W = 3400, H = 2400;
  maps.push(build({ id: 'terrace-fields', name: 'Terrace Fields', biome: 'grassland', players: 4,
    blurb: 'Farm terraces step up from the four corner bases to a summit hill in the centre. The big terrace has two ramps per player and four inner masts; the summit\'s four ramps are the most fought-over ground on the map. Edge masts stay down in the fields.' }, W, H, 'quad', {
    start: { x: 380, y: 380 },
    base: [{ t: 'rect', x: 900, y: 650, w: 1600, h: 1100, lvl: 1 }],
    top: [{ t: 'disc', x: 1700, y: 1200, r: 300, lvl: 2 }],
    ramps: [ramp(1150, 650, 90, 220, 200), ramp(900, 950, 0, 220, 200), edgeA(1700, 1200, 300, 225, 150, 140, 1)],
    sites: [{ x: 380, y: 1000 }], towers: [{ x: 1700, y: 250, value: 1 }, { x: 1250, y: 900, value: 1 }, { x: 250, y: 1200, value: 1 }], centre: {},
    crates: [{ x: 800, y: 150 }, { x: 150, y: 700 }, { x: 1400, y: 450 }, { x: 650, y: 1150 }],
    blobs: [{ x: 700, y: 650, r: 80, kind: 'trees' }, { x: 1300, y: 250, r: 70, kind: 'trees' }, { x: 1600, y: 500, r: 60, kind: 'water' }],
  })); }
// 7. Rocky 2p: Overwatch
{ const W = 3000, H = 1900;
  maps.push(build({ id: 'overwatch', name: 'Overwatch', biome: 'rocky', players: 2,
    blurb: 'A canyon floor winds between high shelves, with the double mast on a knoll in the middle. Each player\'s base shelf overlooks the canyon; a far shelf in each corner can be reached by vehicles from one side and by an infantry scramble from the canyon. Snipers and turrets on the shelves rule the floor.' }, W, H, 'pm', {
    start: { x: 400, y: 1600 },
    terrain: [{ t: 'rect', x: 0, y: 1250, w: 1100, h: 650, lvl: 1 }, { t: 'rect', x: 1100, y: 1400, w: 700, h: 500, lvl: 1 }, { t: 'rect', x: 0, y: 0, w: 700, h: 450, lvl: 1 }],
    top: [{ t: 'disc', x: 1500, y: 950, r: 130, lvl: 1 }],
    ramps: [ramp(500, 1250, 90, 220, 200), ramp(1450, 1400, 90, 220, 200), ramp(350, 450, -90, 200, 180), ramp(700, 250, 180, 160, 60, 0, true), edgeA(1500, 950, 130, 90, 140, 130)],
    sites: [{ x: 250, y: 800 }], towers: [{ x: 1550, y: 1680, value: 1 }, { x: 900, y: 850, value: 1 }], centre: {},
    crates: [{ x: 1000, y: 150 }, { x: 120, y: 650 }, { x: 1150, y: 1100 }, { x: 600, y: 1780 }],
    blobs: [{ x: 1100, y: 650, r: 70, kind: 'rock' }, { x: 500, y: 800, r: 60, kind: 'rock' }, { x: 1250, y: 750, r: 60, kind: 'rock' }],
  })); }
// 8. Rocky 3p: Crater Rim
{ const S = 2800;
  maps.push(build({ id: 'crater-rim', name: 'Crater Rim', biome: 'rocky', players: 3,
    blurb: 'An old crater: a high rim ring circles a low bowl with the double mast at the bottom. Each base faces a gap in the rim. Between bases a wide ramp climbs the outside of the rim to a mast; two infantry scrambles drop into the bowl. The rim overlooks the bowl and the gaps.' }, S, S, 'r3', {
    start: pol(S, 90, 1080),
    base: [{ t: 'ring', x: S / 2, y: S / 2, r0: 430, r1: 760, lvl: 1, gaps: [[80, 100], [200, 220], [320, 340]] }],
    ramps: [polR(S, 30, 760, 210, 220, 180), polR(S, 14, 430, 14, 150, 60, 0, true), polR(S, 46, 430, 46, 150, 60, 0, true)],
    sites: [pol(S, 140, 1080)], towers: [pol(S, 30, 600, { value: 1 }), pol(S, 150, 1180, { value: 1 })], centre: {},
    crates: [pol(S, 90, 260), pol(S, 60, 1150), pol(S, 115, 900)],
    blobs: [pol(S, 62, 1200, { r: 70, kind: 'rock' }), pol(S, 118, 1000, { r: 60, kind: 'rock' }), pol(S, 90, 190, { r: 55, kind: 'rock' })],
  }, { arena: { cx: S / 2, cy: S / 2, r: 1350, kind: 'cliffs' } })); }
// 9. Rocky 4p: The Spires
{ const S = 3200, c = { x: 760, y: 760 }, pA = { x: 400, y: 1600 }, pB = { x: 1600, y: 400 };
  maps.push(build({ id: 'the-spires', name: 'The Spires', biome: 'rocky', players: 4,
    blurb: 'Pinwheel square. Between each pair of neighbours rises a stepped spire: a shelf with a ramp from each neighbour, then a summit with a mast. Bases and the double mast in the middle are low. Climb a spire and you overlook two front doors and the roads to the centre.' }, S, S, 'r4', {
    start: pA,
    terrain: [{ ...c, t: 'disc', r: 340, lvl: 1 }, { ...c, t: 'disc', r: 150, lvl: 2 }],
    ramps: [edgeT(c.x, c.y, 340, pA.x, pA.y, 200, 180), edgeT(c.x, c.y, 340, pB.x, pB.y, 200, 180), edgeA(c.x, c.y, 150, 45, 130, 110, 1), edgeA(c.x, c.y, 340, 225, 150, 60, 0, true)],
    sites: [{ x: 250, y: 2150 }], towers: [{ ...c, value: 1 }, { x: 1600, y: 1000, value: 1 }], centre: {},
    crates: [{ x: 1250, y: 1250 }, { x: 220, y: 1150 }, { x: 1150, y: 220 }, { x: 950, y: 1900 }],
    blobs: [{ x: 1300, y: 650, r: 70, kind: 'rock' }, { x: 650, y: 1300, r: 65, kind: 'rock' }],
  })); }

// ---------- checks ----------
const report = [];
for (const m of maps) {
  m.blobs = m.blobs.filter(b => b.r > 0);
  const G = raster(m); m.grid = G;
  const lv = p => G.lvl[at(G, p)];
  for (const t of m.towers) t.lvl = lv(t);
  m.startLvl = m.starts.map(lv);
  const rows = m.starts.map((s, i) => {
    const dv = bfs(G, s.x, s.y, false), di = bfs(G, s.x, s.y, true);
    const toStarts = m.starts.map(o => nearestOpen(G, dv, o) * CELL);
    const toTowers = m.towers.map(t => nearestOpen(G, dv, t) * CELL);
    const nearest = [...toTowers].sort((a, b) => a - b);
    const infOnly = m.towers.filter(t => !isFinite(nearestOpen(G, dv, t)) && isFinite(nearestOpen(G, di, t))).length;
    return { p: i + 1, lvl: lv(s), enemies: toStarts.filter((_, j) => j !== i).map(R).sort((a, b) => a - b), mastsNearest3: nearest.slice(0, 3).map(R), unreachable: toTowers.filter(d => !isFinite(d)).length, infOnly, centre: R(nearestOpen(G, dv, m.towers.find(t => t.value === 2))*CELL) };
  });
  const high = G.lvl.filter((v, i) => G.kind[i] !== 4 && v >= 1).length / G.kind.filter(k => k !== 4).length;
  report.push({ id: m.id, highPct: R(high * 100), rows });
}
// flat, open ground under every base, site, mast and obstacle
const bad = [];
for (const m of maps) {
  const G = m.grid;
  const flat = (p, r, what) => { const l0 = G.lvl[at(G, p)]; if (l0 % 1) bad.push(`${m.id}: ${what} at ${p.x},${p.y} on a ramp`);
    for (let cy = Math.floor((p.y - r) / CELL); cy <= Math.floor((p.y + r) / CELL); cy++) for (let cx = Math.floor((p.x - r) / CELL); cx <= Math.floor((p.x + r) / CELL); cx++) {
      if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) continue; const x = (cx + 0.5) * CELL - p.x, y = (cy + 0.5) * CELL - p.y; if (x * x + y * y > r * r) continue;
      const i = cy * G.cols + cx; if (G.lvl[i] !== l0 || G.kind[i] >= 5) { bad.push(`${m.id}: ${what} at ${p.x},${p.y} not flat (cell ${cx},${cy})`); return; } } };
  m.starts.forEach(p => flat(p, 210, 'base'));
  m.sites.forEach(p => flat(p, 150, 'site'));
  m.towers.forEach(p => flat(p, 60, 'mast'));
  m.blobs.forEach(b => { flat(b, b.r + 25, b.kind); if (G.lvl[at(G, b)] !== 0) bad.push(`${m.id}: ${b.kind} at ${b.x},${b.y} on high ground (obstacles stay on the low ground)`); });
}
console.log(JSON.stringify(report.map(r => ({ id: r.id, highPct: r.highPct, rows: r.rows.map(x => `P${x.p} L${x.lvl} enemies ${x.enemies} masts ${x.mastsNearest3} centre ${x.centre}`) })), null, 1));
if (bad.length) { console.log('PROBLEMS:\n' + bad.join('\n')); process.exitCode = 1; }
// baked TS: one char per cell, 48 + height in 16ths (0..32), +40 on infantry-only scrambles
const enc = G => G.lvl.map((l, i) => String.fromCharCode(48 + Math.round(l * 16) + (G.kind[i] === 6 ? 40 : 0))).join('');
const ts = maps.map(m => { const o = { id: m.id, name: m.name, biome: m.biome, players: m.players, w: m.w, h: m.h, elev: enc(m.grid), starts: m.starts.map(p => ({ x: p.x, y: p.y })),
  sites: m.sites.map(p => ({ x: p.x, y: p.y })), towers: m.towers.map(t => ({ x: t.x, y: t.y, value: t.value })), crateSpots: m.crateSpots.map(p => ({ x: p.x, y: p.y })), rocks: [],
  blobs: m.blobs.map(b => ({ x: b.x, y: b.y, r: b.r, kind: b.kind })), ...(m.arena ? { arena: m.arena } : {}) }; return '  ' + JSON.stringify(o); });
fs.writeFileSync(new URL('../src/maps-elev.ts', import.meta.url), `// GENERATED by tools/elev-maps.mjs: do not edit by hand.
// The Elevated pack: 9 iso-only maps with high ground (3 per player count x desert, grassland, rocky).
// elev = the height grid, one char per 50px cell row by row: code 48 + height in 16ths of a level (0 low, 16 high, 32 summit;
// in-between = a ramp), +40 = an infantry-only scramble.
import type { MapDef } from './map';
export const ELEV_PACK: MapDef[] = [
${ts.join(',\n')},
];
`);
if (process.env.DBG) { const m = maps[+process.env.DBG], G = m.grid, d = bfs(G, m.starts[0].x, m.starts[0].y, false); let s = ""; for (let y = 0; y < G.rows; y++) { for (let x = 0; x < G.cols; x++) s += isFinite(d[y * G.cols + x]) ? "." : "X"; s += "\n"; } console.error(s); }
if (OUT) fs.writeFileSync(OUT, JSON.stringify(maps));
