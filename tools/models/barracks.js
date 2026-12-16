import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline Barracks, from Leonardo barracks sheet 4: sand-concrete block, flat magenta roof with an overhanging rim,
// dark roof vents, doors with steps, sandbags; low magenta wall band from sheet 2. ~12 x 8.5 m. +X = front.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.85, metalness: o.m ?? 0.05, flatShading: true });
const SAND = M(0xbda67e), SAND_D = M(0x9c8866), PAD = M(0xa8946e), DECK = M(0x464b48, { r: 0.8, m: 0.2 }), METAL = M(0x5a5f5c, { r: 0.6, m: 0.3 }),
  DARK = M(0x2a2d2e), STEEL = M(0x2f3235, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6 }), BAG = M(0xa89470, { r: 1 }), CRATE = M(0x6e7150), GLASS = M(0x24323a, { r: 0.15, m: 0.6 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  const W = 4.2, D = 6.0, H = 3.4; // half width (x), half depth (z), wall height
  const pad = box(2 * W + 3.5, 0.2, 2 * D + 3, PAD); pad.position.set(0.6, 0.1, 0); tank.add(pad);
  // walls (slight batter) + magenta band near the base
  tank.add(hull3([[W, 0.2, D], [W, 0.2, -D], [-W, 0.2, D], [-W, 0.2, -D], [W - 0.2, H, D - 0.2], [W - 0.2, H, -D + 0.2], [-W + 0.2, H, D - 0.2], [-W + 0.2, H, -D + 0.2]], SAND));
  tank.add(hull3([[W + 0.06, 0.2, D + 0.06], [W + 0.06, 0.2, -D - 0.06], [-W - 0.06, 0.2, D + 0.06], [-W - 0.06, 0.2, -D - 0.06], [W + 0.03, 0.75, D + 0.03], [W + 0.03, 0.75, -D - 0.03], [-W - 0.03, 0.75, D + 0.03], [-W - 0.03, 0.75, -D - 0.03]], MAG));
  // flat magenta roof slab with overhang and a dark lip
  const lip = box(2 * W + 0.9, 0.35, 2 * D + 0.9, DARK); lip.position.y = H + 0.1; tank.add(lip);
  const roof = box(2 * W + 0.8, 0.3, 2 * D + 0.8, MAG); roof.position.y = H + 0.35; tank.add(roof);
  // roof vents / solar boxes
  for (const [x, z] of [[1.6, -3.4], [-1.6, -3.4], [1.6, 0.2], [-1.4, 3.6]]) { const v = box(2.0, 0.35, 1.5, DARK); v.position.set(x, H + 0.68, z); tank.add(v);
    for (let k = 0; k < 4; k++) { const s = box(1.9, 0.04, 0.06, METAL); s.position.set(x, H + 0.87, z - 0.55 + k * 0.37); tank.add(s); } }
  // antenna mast on the back corner
  const an = cyl(0.05, 0.05, 2.6, 4, STEEL); an.position.set(-W + 0.4, H + 1.8, -D + 0.4); tank.add(an);
  for (const y of [0.9, 1.5]) { const cb = box(0.05, 0.05, 0.9, STEEL); cb.position.set(-W + 0.4, H + y, -D + 0.4); tank.add(cb); }
  // front: two wide doors with steps, windows; side door
  for (const z of [-2.8, 2.8]) {
    const fr = box(0.3, 2.5, 2.4, SAND_D); fr.position.set(W + 0.05, 1.45, z); tank.add(fr);
    const dr = box(0.1, 2.1, 1.9, METAL); dr.position.set(W + 0.22, 1.25, z); tank.add(dr);
    const seam = box(0.04, 2.1, 0.05, DARK); seam.position.set(W + 0.28, 1.25, z); tank.add(seam);
    for (let k = 0; k < 3; k++) { const st = box(0.45, 0.16, 2.2, SAND_D); st.position.set(W + 0.45 + k * 0.42, 0.62 - k * 0.15, z); tank.add(st); }
  }
  const win = box(0.06, 0.6, 1.6, GLASS); win.position.set(W - 0.1, 2.5, 0); tank.add(win);
  for (const x of [-2, 1.4]) { const w2 = box(1.4, 0.55, 0.06, GLASS); w2.position.set(x, 2.5, D - 0.15); tank.add(w2); const w3 = w2.clone(); w3.position.z = -D + 0.15; tank.add(w3); }
  const sd = box(1.6, 2.1, 0.1, METAL); sd.position.set(-1.0, 1.25, D - 0.12 + 0.2); tank.add(sd);
  // sandbags, weapon rack, crates
  for (const [x, z, r] of [[W + 2.2, 0, 0], [-W - 0.7, 2, 0], [0, D + 0.9, 1]])
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const b = box(0.7, 0.33, 0.42, BAG); b.position.set(x + (r ? (i - 1.5) * 0.72 + j * 0.36 : 0), 0.37 + j * 0.32, z + (r ? 0 : (i - 1.5) * 0.72 + j * 0.36)); b.rotation.y = r ? 0 : Math.PI / 2; tank.add(b); }
  const rack = box(0.3, 1.2, 1.6, DECK); rack.position.set(W + 0.35, 0.8, -0.9); tank.add(rack);
  for (let k = 0; k < 5; k++) { const g = box(0.05, 1.0, 0.06, STEEL); g.position.set(W + 0.55, 0.9, -1.5 + k * 0.3); g.rotation.z = 0.15; tank.add(g); }
  for (const [x, z, s] of [[W + 1.6, -4.6, 0.8], [W + 1.4, -5.4, 0.6], [-W - 0.6, -4.5, 0.7]]) { const c = box(s, s * 0.8, s, CRATE); c.position.set(x, 0.2 + s * 0.4, z); c.rotation.y = 0.3; tank.add(c); }
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
