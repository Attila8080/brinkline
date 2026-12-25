// Map layouts and grid pathfinding.
// Core pack: nine maps, three each for 2, 3 and 4 players, one of each in the desert, grassland and rocky biomes.
// Elevated pack (maps-elev.ts): nine with high ground. Frontier pack (maps-large.ts): twelve Large maps, also in the wasteland.
// "Fault Line": 1v1, point-mirrored so both starts are equal.
// "Crossroads": 4 players, mirrored on both axes so all four corners are equal.
// The other seven are baked in maps-data.ts (2p point-mirrored, 3p turned in thirds on a round arena, 4p mirrored or pinwheel).
import { PACK } from './maps-data';
import { ELEV_PACK } from './maps-elev';
import { LARGE_PACK } from './maps-large';

export const CELL = 50;

export type Biome = 'desert' | 'grassland' | 'rocky' | 'wasteland'
  | 'salvage' | 'foundry' | 'living' | 'crystal' | 'deepdust'; // the looks of the paid campaigns: laid over a map by a mission, no map has one of its own
export type MapSize = 'std' | 'large';
export type MapPack = 'core' | 'elevated' | 'frontier'; // for grouping maps into packs later
export type ObstacleKind = 'rock' | 'trees' | 'water';
export type BarrierLook = 'rock' | 'chasm' | 'peak'; // how a rock obstacle is drawn (barriers.ts); left out = chosen there
export interface MapDef {
  id?: string; name: string; w: number; h: number;
  biome?: Biome; players?: number;
  starts: { x: number; y: number }[];
  sites: { x: number; y: number }[]; // expansion sites
  towers: { x: number; y: number; value: number }[];
  crateSpots: { x: number; y: number }[];
  rocks: { x: number; y: number; w: number; h: number; kind?: ObstacleKind; look?: BarrierLook }[]; // rectangles in px; blocked for ground units, air flies over
  blobs?: { x: number; y: number; r: number; kind?: ObstacleKind; look?: BarrierLook }[]; // round obstacles
  arena?: { cx: number; cy: number; r: number; kind: string }; // round playable area; outside it is blocked
  size?: MapSize; pack?: MapPack; // left out = Standard size, Core or Elevated pack
  derricks?: { x: number; y: number }[]; // Large maps: neutral derricks to take over
  elev?: string; // Elevated maps only: height grid, one char per cell (maps-elev.ts); these maps are played in iso view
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
  // the fault itself: two crevasses down each side of the middle (sized so both sides fill the same number of grid cells)
  for (const r of [{ x: 1105, y: 0, w: 70, h: 150 }, { x: 1255, y: 320, w: 70, h: 170 }]) for (const p of [r, { ...r, x: base.w - r.x - r.w, y: base.h - r.y - r.h }]) m.rocks.push({ ...p, look: 'chasm' });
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
  // crevasses on the four approaches to the centre
  for (const r of [{ x: w / 2 - 50, y: 550, w: 100, h: 200 }, { x: w / 2 - 50, y: h - 750, w: 100, h: 200 }, { x: 900, y: h / 2 - 50, w: 200, h: 100 }, { x: w - 1100, y: h / 2 - 50, w: 200, h: 100 }]) m.rocks.push({ ...r, look: 'chasm' });
  return m;
}

// Three sets: Flat (the first 9, either view), Elevated (9 with high ground, iso view only) and Large (the 12 Frontier maps)
export type MapSet = 'flat' | 'elev' | 'large';
export interface MapInfo { id: string; name: string; biome: Biome; players: number; elev: boolean; size: MapSize; pack: MapPack }
export const MAPS: MapInfo[] = [
  { id: 'fault-line', name: 'Fault Line', biome: 'desert', players: 2, elev: false, size: 'std', pack: 'core' },
  { id: 'crossroads', name: 'Crossroads', biome: 'desert', players: 4, elev: false, size: 'std', pack: 'core' },
  ...PACK.map(m => ({ id: m.id!, name: m.name, biome: m.biome!, players: m.players!, elev: false, size: 'std' as MapSize, pack: 'core' as MapPack })),
  ...ELEV_PACK.map(m => ({ id: m.id!, name: m.name, biome: m.biome!, players: m.players!, elev: true, size: 'std' as MapSize, pack: 'elevated' as MapPack })),
  ...LARGE_PACK.map(m => ({ id: m.id!, name: m.name, biome: m.biome!, players: m.players!, elev: false, size: 'large' as MapSize, pack: 'frontier' as MapPack })),
];
// maps for a player count; set = one set only, leave it out for both
export const setOf = (m: MapInfo): MapSet => (m.elev ? 'elev' : m.size === 'large' ? 'large' : 'flat');
export const mapsFor = (players: number, set?: MapSet) => MAPS.filter(m => m.players === Math.max(2, Math.min(4, players)) && (!set || setOf(m) === set));
// map choices besides a map id: 'random' = any map of every set (Quick Match), 'random-flat' / 'random-elev' / 'random-large' = one set
export const RANDOM_OF: Record<string, MapSet | undefined> = { random: undefined, 'random-flat': 'flat', 'random-elev': 'elev', 'random-large': 'large' };
export const isRandom = (id: unknown) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(RANDOM_OF, id);
export const setOfChoice = (id: unknown): MapSet => { const m = MAPS.find(x => x.id === id); return m ? setOf(m) : id === 'random-elev' ? 'elev' : id === 'random-large' ? 'large' : 'flat'; };
export const isElevated = (id: unknown) => MAPS.some(m => m.id === id && m.elev);
// a map id that fits this player count; a random choice rolls a seeded pick; anything unknown falls back to the first flat map
export function pickMap(id: unknown, players: number, seed = 0): string {
  if (typeof id === 'string' && mapsFor(players).some(m => m.id === id)) return id;
  if (isRandom(id)) { const list = mapsFor(players, RANDOM_OF[id as string]); return list[Math.abs(seed) % list.length].id; }
  return mapsFor(players, 'flat')[0].id;
}

export function mapFor(players: number, mode: 'ffa' | '2v2', id?: string): MapDef {
  const want = pickMap(id, players);
  if (want === 'fault-line') return makeMap();
  if (want === 'crossroads') return makeCrossMap(startOrder(mode));
  const src = PACK.find(m => m.id === want) || ELEV_PACK.find(m => m.id === want) || LARGE_PACK.find(m => m.id === want)!;
  const m: MapDef = JSON.parse(JSON.stringify(src));
  if (m.starts.length === 4) {
    // Four Fields, Tableland and Terrace Fields use the Crossroads corner order; The Quarry and The Spires are pinwheels listed round the ring (left, top, right, bottom)
    const order = m.id === 'the-quarry' || m.id === 'the-spires' || m.pack === 'frontier' ? (mode === '2v2' ? [0, 1, 2, 3] : [0, 2, 1, 3]) : startOrder(mode);
    m.starts = order.map(i => src.starts[i]);
  }
  return m;
}

// High ground (Elevated maps): every cell has a height in 16ths of a level (0 low, 16 high, 32 summit).
// Two neighbouring cells connect when they are level, or when one is on a ramp (a height between levels)
// and they differ by at most RAMP_STEP: so cliffs are walls and ramps are the way up. Scrambles are ramps for infantry only.
export const LEVEL = 16, RAMP_STEP = 6;
// how something gets about: false = drives, true = on foot (may climb scrambles), 'hover' = floats over water and crevasses
export type Gait = boolean | 'hover';
export class Grid {
  cols: number; rows: number; blocked: Uint8Array;
  blockedInf: Uint8Array; // infantry: the same, but scrambles are open
  blockedHover: Uint8Array; // hovering vehicles: the same, but water and crevasses are open
  hgt: Uint8Array | null = null; // height per cell, Elevated maps only
  constructor(public map: MapDef) {
    this.cols = Math.ceil(map.w / CELL); this.rows = Math.ceil(map.h / CELL);
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.blockedInf = this.blocked;
    const soft = this.blocked.slice(); // cells blocked by something a hovering vehicle crosses
    const floats = (o: { kind?: ObstacleKind; look?: BarrierLook }) => o.kind === 'water' || o.look === 'chasm';
    const mark = (i: number, o: { kind?: ObstacleKind; look?: BarrierLook }) => { soft[i] = floats(o) && (!this.blocked[i] || soft[i]) ? 1 : 0; this.blocked[i] = 1; };
    for (const r of map.rocks) {
      for (let cy = Math.floor(r.y / CELL); cy < Math.ceil((r.y + r.h) / CELL); cy++)
        for (let cx = Math.floor(r.x / CELL); cx < Math.ceil((r.x + r.w) / CELL); cx++)
          if (cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows) mark(cy * this.cols + cx, r);
    }
    // round obstacles and the round arena edge: a cell is blocked when its centre is inside (integer maths only)
    const a = map.arena;
    for (let cy = 0; cy < this.rows; cy++) for (let cx = 0; cx < this.cols; cx++) {
      const px = cx * CELL + CELL / 2, py = cy * CELL + CELL / 2;
      if (a && (px - a.cx) * (px - a.cx) + (py - a.cy) * (py - a.cy) > a.r * a.r) { this.blocked[cy * this.cols + cx] = 1; soft[cy * this.cols + cx] = 0; continue; }
      for (const b of map.blobs || []) if ((px - b.x) * (px - b.x) + (py - b.y) * (py - b.y) <= b.r * b.r) mark(cy * this.cols + cx, b);
    }
    if (map.elev && map.elev.length === this.cols * this.rows) {
      const h = this.hgt = new Uint8Array(this.cols * this.rows);
      this.blockedInf = this.blocked.slice();
      for (let i = 0; i < h.length; i++) { let c = map.elev.charCodeAt(i) - 48; if (c >= 40) { c -= 40; this.blocked[i] = 1; } h[i] = c; }
    }
    this.blockedHover = this.blocked;
    if (soft.includes(1)) this.blockedHover = this.blocked.map((b, i) => (soft[i] ? 0 : b));
  }
  // height (16ths of a level) under a point, and the level (0, 1, 2) a unit or building there stands on
  heightAt(x: number, y: number) { return this.hgt ? this.hgt[this.cellOf(x, y)] : 0; }
  levelAt(x: number, y: number) { return this.hgt ? (this.hgt[this.cellOf(x, y)] + LEVEL / 2) >> 4 : 0; }
  // smooth height (16ths) under a point, for drawing: blends across ramp cells, stays sharp at cliff edges
  liftAt(x: number, y: number) {
    const h = this.hgt; if (!h) return 0;
    const c = this.cellOf(x, y), hc = h[c];
    const fx = x / CELL - 0.5, fy = y / CELL - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const v = (cx: number, cy: number) => {
      if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return hc;
      const i = cy * this.cols + cx, hi = h[i];
      return hi === hc || (((hi & 15) !== 0 || (hc & 15) !== 0) && Math.abs(hi - hc) <= RAMP_STEP) ? hi : hc;
    };
    const a = v(x0, y0) * (1 - tx) + v(x0 + 1, y0) * tx, b = v(x0, y0 + 1) * (1 - tx) + v(x0 + 1, y0 + 1) * tx;
    return a * (1 - ty) + b * ty;
  }
  // can a ground unit step from cell a to the neighbouring cell b (heights only; blocked cells are checked apart)
  edgeOK(a: number, b: number) {
    const h = this.hgt; if (!h || a === b) return true;
    const ha = h[a], hb = h[b]; if (ha === hb) return true;
    return ((ha & 15) !== 0 || (hb & 15) !== 0) && Math.abs(ha - hb) <= RAMP_STEP;
  }
  blk(inf: Gait) { return inf === 'hover' ? this.blockedHover : inf ? this.blockedInf : this.blocked; }
  // a small move from (x0, y0) to (x1, y1): not into rock or water, and not up or down a cliff
  canMove(x0: number, y0: number, x1: number, y1: number, inf: Gait = false) {
    if (x1 < 0 || y1 < 0 || x1 >= this.map.w || y1 >= this.map.h) return false;
    const b = this.cellOf(x1, y1); if (this.blk(inf)[b]) return false;
    if (!this.hgt) return true;
    const a = this.cellOf(x0, y0); if (a === b) return true;
    const ax = a % this.cols, ay = (a / this.cols) | 0, bx = b % this.cols, by = (b / this.cols) | 0;
    if (Math.abs(ax - bx) > 1 || Math.abs(ay - by) > 1) return this.lineClear(x0, y0, x1, y1, inf);
    if (ax !== bx && ay !== by) { // diagonal: through one of the two side cells
      const s1 = ay * this.cols + bx, s2 = by * this.cols + ax, k = this.blk(inf);
      return (!k[s1] && this.edgeOK(a, s1) && this.edgeOK(s1, b)) || (!k[s2] && this.edgeOK(a, s2) && this.edgeOK(s2, b));
    }
    return this.edgeOK(a, b);
  }
  cellOf(x: number, y: number) {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / CELL)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / CELL)));
    return cy * this.cols + cx;
  }
  isBlockedAt(x: number, y: number, inf: Gait = false) {
    if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return true;
    return this.blk(inf)[this.cellOf(x, y)] === 1;
  }
  // nearest open cell centre to a point (BFS ring search)
  nearestOpen(x: number, y: number, inf: Gait = false) {
    if (!this.isBlockedAt(x, y, inf)) return { x, y };
    const c0 = this.cellOf(x, y), cx0 = c0 % this.cols, cy0 = Math.floor(c0 / this.cols);
    for (let r = 1; r < 20; r++) {
      let best = -1, bd = 1e18;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const cx = cx0 + dx, cy = cy0 + dy;
        if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) continue;
        const i = cy * this.cols + cx;
        if (this.blk(inf)[i]) continue;
        const px = cx * CELL + CELL / 2, py = cy * CELL + CELL / 2;
        const d = (px - x) * (px - x) + (py - y) * (py - y);
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) return { x: (best % this.cols) * CELL + CELL / 2, y: Math.floor(best / this.cols) * CELL + CELL / 2 };
    }
    return { x, y };
  }
  lineClear(x0: number, y0: number, x1: number, y1: number, inf: Gait = false) {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.ceil(len / (CELL / 3));
    let prev = this.hgt ? this.cellOf(x0, y0) : -1;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, x = x0 + dx * t, y = y0 + dy * t;
      if (this.isBlockedAt(x, y, inf)) return false;
      if (this.hgt) { // straight lines may not cross a cliff edge either
        const c = this.cellOf(x, y);
        if (c !== prev) {
          const px = prev % this.cols, py = (prev / this.cols) | 0, cx = c % this.cols, cy = (c / this.cols) | 0;
          if (px !== cx && py !== cy) { const s1 = py * this.cols + cx, s2 = cy * this.cols + px, k = this.blk(inf);
            if (!((!k[s1] && this.edgeOK(prev, s1) && this.edgeOK(s1, c)) || (!k[s2] && this.edgeOK(prev, s2) && this.edgeOK(s2, c)))) return false; }
          else if (!this.edgeOK(prev, c)) return false;
          prev = c;
        }
      }
    }
    return true;
  }
  // A* with 8 directions, integer costs, deterministic tie-breaking by cell index.
  // inf: infantry, who may also climb scrambles. With no way there (a cliff top with no ramp in reach),
  // the path ends at the reachable cell closest to the goal instead of walking into the cliff.
  findPath(sx: number, sy: number, tx: number, ty: number, inf: Gait = false): { x: number; y: number }[] {
    const goal = this.nearestOpen(tx, ty, inf);
    if (this.lineClear(sx, sy, goal.x, goal.y, inf)) return [goal];
    const K = this.blk(inf), H = !!this.hgt;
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
    let found = false, iter = 0, best = start, bestH = h(start);
    while (heap.length && iter++ < (H ? 12000 : 6000)) {
      const cur = pop();
      if (closed[cur]) continue; closed[cur] = 1;
      if (cur === end) { found = true; break; }
      if (H) { const hc = h(cur); if (hc < bestH || (hc === bestH && cur < best)) { bestH = hc; best = cur; } }
      const cx = cur % this.cols, cy = Math.floor(cur / this.cols);
      for (const [dx, dy, cost] of dirs) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) continue;
        const ni = ny * this.cols + nx;
        if (K[ni] || closed[ni]) continue;
        if (dx && dy && (K[cy * this.cols + nx] || K[ny * this.cols + cx])) continue; // no corner cutting
        if (H && (!this.edgeOK(cur, ni) || (dx && dy && !(this.edgeOK(cur, cy * this.cols + nx) && this.edgeOK(cy * this.cols + nx, ni) && this.edgeOK(cur, ny * this.cols + cx) && this.edgeOK(ny * this.cols + cx, ni))))) continue; // cliffs
        const ng = g[cur] + cost;
        if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; push(ni, ng + h(ni)); }
      }
    }
    if (!found && !H) return [goal];
    const last = found ? end : best;
    if (last === start) return H ? [] : [goal];
    const cells: number[] = []; for (let c = last; c !== -1 && c !== start; c = came[c]) cells.push(c);
    cells.reverse();
    const pts = cells.map(c => ({ x: (c % this.cols) * CELL + CELL / 2, y: Math.floor(c / this.cols) * CELL + CELL / 2 }));
    if (found) pts[pts.length - 1] = goal;
    // string-pull smoothing
    const out: { x: number; y: number }[] = []; let ax = sx, ay = sy, i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !this.lineClear(ax, ay, pts[j].x, pts[j].y, inf)) j--;
      out.push(pts[j]); ax = pts[j].x; ay = pts[j].y; i = j + 1;
    }
    return out;
  }
}
