// Painted terrain textures (Leonardo, Phoenix 1.0), per biome. Files live in terrain/<biome>-<layer>.jpg:
//   ground   the main surface, repeated across the whole map and drawn every frame, so it stays sharp at any zoom
//   patch    a second surface blended in as large soft patches to hide the repeat
//   rocktop  the flat tops of rock plateaus
//   cliff    the upright rock faces (1024 x 256: 400 world px along the wall, 100 up it; bottom edge = foot of the wall)
// A biome with no ground file keeps the code-drawn look. Textures are draw-only: the match never depends on them.

declare const __TERRAIN__: string[];
const FILES: string[] = typeof __TERRAIN__ !== 'undefined' ? __TERRAIN__ : [];
export type Layer = 'ground' | 'patch' | 'rocktop' | 'cliff';
// world px covered by one repeat of each layer (sized so ripples, cracks and stones sit at unit scale)
export const TILE: Record<Layer, number> = { ground: 700, patch: 400, rocktop: 340, cliff: 400 };
// per-biome overrides (grass blades read best smaller than sand ripples)
const TILE_BIOME: Record<string, Partial<Record<Layer, number>>> = { grassland: { ground: 600 } };
export const tileOf = (biome: string, layer: Layer) => TILE_BIOME[biome]?.[layer] ?? TILE[layer];

const imgs = new Map<string, HTMLImageElement>();
let onLoad: () => void = () => {};
export function onTerrainLoad(fn: () => void) { onLoad = fn; }
function img(biome: string, layer: Layer): HTMLImageElement | null {
  const f = `${biome}-${layer}.jpg`;
  if (!FILES.includes(f)) return null;
  let i = imgs.get(f);
  if (!i) { i = new Image(); i.onload = () => onLoad(); i.src = 'terrain/' + f; imgs.set(f, i); }
  return i.complete && i.naturalWidth ? i : null;
}
export function hasTerrain(biome: string) { return FILES.includes(`${biome}-ground.jpg`); }
// true once the main ground texture has loaded (the others may follow; the ground layer is repainted when they do)
export function terrainReady(biome: string) { return !!img(biome, 'ground'); }
export function terrainKey(biome: string) { return (['ground', 'patch', 'rocktop', 'cliff'] as Layer[]).map(l => (img(biome, l) ? 1 : 0)).join(''); }

const pats = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();
// a repeating pattern for one layer, scaled so one repeat covers TILE[layer] world px (in the context's current space)
export function terrainPattern(c: CanvasRenderingContext2D, biome: string, layer: Layer): CanvasPattern | null {
  const i = img(biome, layer); if (!i) return null;
  let m = pats.get(c); if (!m) { m = new Map(); pats.set(c, m); }
  const k = biome + layer;
  let p = m.get(k);
  if (!p) {
    p = c.createPattern(i, 'repeat')!;
    const s = tileOf(biome, layer) / i.naturalWidth;
    try { p.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0])); } catch { /* very old browsers: unscaled */ }
    m.set(k, p);
  }
  return p;
}
