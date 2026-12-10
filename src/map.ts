// Map layouts and grid pathfinding.
// Nine maps: three each for 2, 3 and 4 players, one of each in the desert, grassland and rocky biomes.
// "Fault Line": 1v1, point-mirrored so both starts are equal.
// "Crossroads": 4 players, mirrored on both axes so all four corners are equal.
// The other seven are baked in maps-data.ts (2p point-mirrored, 3p turned in thirds on a round arena, 4p mirrored or pinwheel).
import { PACK } from './maps-data';

export const CELL = 50;

export type Biome = 'desert' | 'grassland' | 'rocky';
export type ObstacleKind = 'rock' | 'trees' | 'water';
export interface MapDef {
  id?: string; name: string; w: number; h: number;
  biome?: Biome; players?: number;
  starts: { x: number; y: number }[];
  sites: { x: number; y: number }[]; // expansion sites
  towers: { x: number; y: number; value: number }[];
  crateSpots: { x: number; y: number }[];
  rocks: { x: number; y: number; w: number; h: number; kind?: ObstacleKind }[]; // rectangles in px; blocked for ground units, air flies over
  blobs?: { x: number; y: number; r: number; kind?: ObstacleKind }[]; // round obstacles
  arena?: { cx: number; cy: number; r: number; kind: string }; // round playable area; outside it is blocked
}

function mirror(m: { w: number; h: number }, p: { x: number; y: number }) { return { x: m.w - p.x, y: m.h - p.y }; }

export function makeMap(): MapDef {
  const w = 3600, h = 2200;
  const base = { w, h };
  const half = {
    starts: [{ x: 380, y: 1100 }],
    sites: [{ x: 650, y: 1850 }],
    towers: [{ x: 1150, y: 520, value: 1 }, { x: 1250, y: 1720, value: 1 }],
    crateSpots: [{ x: 900, y: 1100 }, { x: 1500, y: 300 }, { x: 1600, y: 1400 }, { x: 600, y: 300 }, { x: 1700, y: 2000 }],
    rocks: [
      { x: 750, y: 650, w: 150, h: 300 }, { x: 750, y: 1350, w: 200, h: 150 },
      { x: 1450, y: 800, w: 300, h: 100 }, { x: 1550, y: 1550, w: 100, h: 300 },
      { x: 1050, y: 0, w: 100, h: 250 }, { x: 2000, y: 1100, w: 100, h: 150 },
    ],
  };
  // the layout above is drawn at full size; K shrinks it (0.8 = about 35% less area) so fights happen sooner
  const K = 0.8;
  const sc = <T extends Record<string, number>>(o: T): T => { const r: any = { ...o }; for (const k of ['x', 'y', 'w', 'h']) if (k in r) r[k] = Math.round(r[k] * K); return r; };
  half.starts = half.starts.map(sc); half.sites = half.sites.map(sc); half.towers = half.towers.map(sc); half.crateSpots = half.crateSpots.map(sc); half.rocks = half.rocks.map(sc);
  Object.assign(base, sc(base));
  const m: MapDef = { id: 'fault-line', biome: 'desert', players: 2, name: 'Fault Line', w: base.w, h: base.h, starts: [], sites: [], towers: [], crateSpots: [], rocks: [] };
  m.starts = [half.starts[0], mirror(base, half.starts[0])];
  m.sites = [half.sites[0], mirror(base, half.sites[0])];
  for (const t of half.towers) { m.towers.push(t, { ...mirror(base, t), value: t.value }); }
  m.towers.push({ x: base.w / 2, y: base.h / 2, value: 2 }); // centre tower is worth double
  for (const c of half.crateSpots) m.crateSpots.push(c, mirror(base, c));
  for (const r of half.rocks) { m.rocks.push(r, { x: base.w - r.x - r.w, y: base.h - r.y - r.h, w: r.w, h: r.h }); }
  return m;
}

// Four corners. Every player has the same neighbours: one close (same side), one far (across), one diagonal.
// Masts: one near each base (4), one on the middle of each edge (4, shared by two neighbours), the centre (counts double).
// Start order: FFA puts players 1 and 2 on opposite corners; 2v2 puts teammates on the same side (left v right).
export const CORNER = { TL: 0, TR: 1, BL: 2, BR: 3 } as const;
export function startOrder(mode: 'ffa' | '2v2') { return mode === '2v2' ? [CORNER.TL, CORNER.BL, CORNER.TR, CORNER.BR] : [CORNER.TL, CORNER.BR, CORNER.TR, CORNER.BL]; }

export function makeCrossMap(order: number[] = startOrder('ffa')): MapDef {
  // sizes and rocks are multiples of the 50px grid cell and the centre sits on a cell edge,
  // so the pathfinding grid is exactly mirror-symmetric too
  const w = 3400, h = 2200;
  type P = { x: number; y: number };
  // all four images of a top-left-quadrant point, in corner order TL, TR, BL, BR
  const four = (p: P) => [p, { x: w - p.x, y: p.y }, { x: p.x, y: h - p.y }, { x: w - p.x, y: h - p.y }];
  const fourRect = (r: { x: number; y: number; w: number; h: number }) => [
    r, { ...r, x: w - r.x - r.w }, { ...r, y: h - r.y - r.h }, { ...r, x: w - r.x - r.w, y: h - r.y - r.h }];
  const start = { x: 350, y: 350 };
  const m: MapDef = { id: 'crossroads', biome: 'desert', players: 4, name: 'Crossroads', w, h, starts: [], sites: [], towers: [], crateSpots: [], rocks: [] };
  const corners = four(start);
  m.starts = order.map(i => corners[i]);
  m.sites = four({ x: 350, y: 875 });
  for (const t of four({ x: 900, y: 550 })) m.towers.push({ ...t, value: 1 });
  m.towers.push({ x: w / 2, y: 250, value: 1 }, { x: w / 2, y: h - 250, value: 1 }, { x: 250, y: h / 2, value: 1 }, { x: w - 250, y: h / 2, value: 1 });
  m.towers.push({ x: w / 2, y: h / 2, value: 2 });
  for (const c of [{ x: 725, y: 125 }, { x: 1250, y: 825 }, { x: 125, y: 625 }, { x: 1450, y: 575 }]) m.crateSpots.push(...four(c));
  for (const r of [{ x: 650, y: 400, w: 100, h: 200 }, { x: 1150, y: 300, w: 200, h: 100 }, { x: 600, y: 950, w: 200, h: 100 }, { x: 1200, y: 950, w: 100, h: 150 }]) m.rocks.push(...fourRect(r));
  return m;
}

export interface MapInfo { id: string; name: string; biome: Biome; players: number }
export const MAPS: MapInfo[] = [
  { id: 'fault-line', name: 'Fault Line', biome: 'desert', players: 2 },
  { id: 'crossroads', name: 'Crossroads', biome: 'desert', players: 4 },
  ...PACK.map(m => ({ id: m.id!, name: m.name, biome: m.biome!, players: m.players! })),
];
export const mapsFor = (players: number) => MAPS.filter(m => m.players === Math.max(2, Math.min(4, players)));
// a map id that fits this player count; anything unknown (or 'random') falls back to a seeded pick / the first map
export function pickMap(id: unknown, players: number, seed = 0): string {
  const list = mapsFor(players);
  if (typeof id === 'string' && list.some(m => m.id === id)) return id;
  if (id === 'random') return list[Math.abs(seed) % list.length].id;
  return list[0].id;
}

export function mapFor(players: number, mode: 'ffa' | '2v2', id?: string): MapDef {
  const want = pickMap(id, players);
  if (want === 'fault-line') return makeMap();
  if (want === 'crossroads') return makeCrossMap(startOrder(mode));
  const src = PACK.find(m => m.id === want)!;
  const m: MapDef = JSON.parse(JSON.stringify(src));
  if (m.starts.length === 4) {
    // Four Fields uses the Crossroads corner order; The Quarry is a pinwheel listed round the ring (left, top, right, bottom)
    const order = m.id === 'the-quarry' ? (mode === '2v2' ? [0, 1, 2, 3] : [0, 2, 1, 3]) : startOrder(mode);
    m.starts = order.map(i => src.starts[i]);
  }
  return m;
}

export class Grid {
  cols: number; rows: number; blocked: Uint8Array;
  constructor(public map: MapDef) {
    this.cols = Math.ceil(map.w / CELL); this.rows = Math.ceil(map.h / CELL);
    this.blocked = new Uint8Array(this.cols * this.rows);
    for (const r of map.rocks) {
      for (let cy = Math.floor(r.y / CELL); cy < Math.ceil((r.y + r.h) / CELL); cy++)
        for (let cx = Math.floor(r.x / CELL); cx < Math.ceil((r.x + r.w) / CELL); cx++)
          if (cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows) this.blocked[cy * this.cols + cx] = 1;
    }
    // round obstacles and the round arena edge: a cell is blocked when its centre is inside (integer maths only)
    const a = map.arena;
    for (let cy = 0; cy < this.rows; cy++) for (let cx = 0; cx < this.cols; cx++) {
      const px = cx * CELL + CELL / 2, py = cy * CELL + CELL / 2;
      if (a && (px - a.cx) * (px - a.cx) + (py - a.cy) * (py - a.cy) > a.r * a.r) { this.blocked[cy * this.cols + cx] = 1; continue; }
      for (const b of map.blobs || []) if ((px - b.x) * (px - b.x) + (py - b.y) * (py - b.y) <= b.r * b.r) { this.blocked[cy * this.cols + cx] = 1; break; }
    }
  }
  cellOf(x: number, y: number) {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / CELL)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / CELL)));
    return cy * this.cols + cx;
  }
  isBlockedAt(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return true;
    return this.blocked[this.cellOf(x, y)] === 1;
  }
  // nearest open cell centre to a point (BFS ring search)
  nearestOpen(x: number, y: number) {
    if (!this.isBlockedAt(x, y)) return { x, y };
    const c0 = this.cellOf(x, y), cx0 = c0 % this.cols, cy0 = Math.floor(c0 / this.cols);
    for (let r = 1; r < 20; r++) {
      let best = -1, bd = 1e18;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const cx = cx0 + dx, cy = cy0 + dy;
        if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) continue;
        const i = cy * this.cols + cx;
        if (this.blocked[i]) continue;
        const px = cx * CELL + CELL / 2, py = cy * CELL + CELL / 2;
        const d = (px - x) * (px - x) + (py - y) * (py - y);
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) return { x: (best % this.cols) * CELL + CELL / 2, y: Math.floor(best / this.cols) * CELL + CELL / 2 };
    }
    return { x, y };
  }
  lineClear(x0: number, y0: number, x1: number, y1: number) {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.ceil(len / (CELL / 3));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.isBlockedAt(x0 + dx * t, y0 + dy * t)) return false;
    }
    return true;
  }
  // A* with 8 directions, integer costs, deterministic tie-breaking by cell index.
  findPath(sx: number, sy: number, tx: number, ty: number): { x: number; y: number }[] {
    const goal = this.nearestOpen(tx, ty);
    if (this.lineClear(sx, sy, goal.x, goal.y)) return [goal];
    const start = this.cellOf(sx, sy), end = this.cellOf(goal.x, goal.y);
    const n = this.cols * this.rows;
    const g = new Int32Array(n).fill(0x3fffffff);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap: number[] = []; const hf: number[] = [];
    const ecx = end % this.cols, ecy = Math.floor(end / this.cols);
    const h = (i: number) => { const dx = Math.abs(i % this.cols - ecx), dy = Math.abs(Math.floor(i / this.cols) - ecy); return 10 * (dx + dy) - 6 * Math.min(dx, dy); };
    const push = (i: number, f: number) => {
      heap.push(i); hf.push(f); let k = heap.length - 1;
      while (k > 0) { const p = (k - 1) >> 1; if (hf[p] < hf[k] || (hf[p] === hf[k] && heap[p] < heap[k])) break; [heap[p], heap[k]] = [heap[k], heap[p]]; [hf[p], hf[k]] = [hf[k], hf[p]]; k = p; }
    };
    const pop = () => {
      const top = heap[0]; const li = heap.pop()!, lf = hf.pop()!;
      if (heap.length) { heap[0] = li; hf[0] = lf; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k;
        if (l < heap.length && (hf[l] < hf[m] || (hf[l] === hf[m] && heap[l] < heap[m]))) m = l;
        if (r < heap.length && (hf[r] < hf[m] || (hf[r] === hf[m] && heap[r] < heap[m]))) m = r;
        if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; [hf[m], hf[k]] = [hf[k], hf[m]]; k = m; } }
      return top;
    };
    g[start] = 0; push(start, h(start));
    const dirs = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14]];
    let found = false, iter = 0;
    while (heap.length && iter++ < 6000) {
      const cur = pop();
      if (closed[cur]) continue; closed[cur] = 1;
      if (cur === end) { found = true; break; }
      const cx = cur % this.cols, cy = Math.floor(cur / this.cols);
      for (const [dx, dy, cost] of dirs) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) continue;
        const ni = ny * this.cols + nx;
        if (this.blocked[ni] || closed[ni]) continue;
        if (dx && dy && (this.blocked[cy * this.cols + nx] || this.blocked[ny * this.cols + cx])) continue; // no corner cutting
        const ng = g[cur] + cost;
        if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; push(ni, ng + h(ni)); }
      }
    }
    if (!found) return [goal];
    const cells: number[] = []; for (let c = end; c !== -1 && c !== start; c = came[c]) cells.push(c);
    cells.reverse();
    const pts = cells.map(c => ({ x: (c % this.cols) * CELL + CELL / 2, y: Math.floor(c / this.cols) * CELL + CELL / 2 }));
    pts[pts.length - 1] = goal;
    // string-pull smoothing
    const out: { x: number; y: number }[] = []; let ax = sx, ay = sy, i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !this.lineClear(ax, ay, pts[j].x, pts[j].y)) j--;
      out.push(pts[j]); ax = pts[j].x; ay = pts[j].y; i = j + 1;
    }
    return out;
  }
}
