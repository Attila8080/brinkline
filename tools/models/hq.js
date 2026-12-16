import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline HQ (Command base), from Leonardo HQ sheet 2: low sand-concrete bunker with sloped walls and a magenta wall band,
// dark metal roof deck with a magenta rim, stepped central tower with radar dish, roof gun, blast doors with ramps,
// sandbags and crates. Footprint ~20 m. +X = front. The roof gun is the aiming part.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.85, metalness: o.m ?? 0.05, flatShading: true });
const SAND = M(0xb9a27a), SAND_D = M(0x9c8866), PAD = M(0xa8946e), DECK = M(0x464b48, { r: 0.8, m: 0.2 }), METAL = M(0x5a5f5c, { r: 0.6, m: 0.3 }),
  DARK = M(0x2a2d2e), STEEL = M(0x2f3235, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6 }), BAG = M(0xa89470, { r: 1 }), CRATE = M(0x6e7150), GLASS = M(0x24323a, { r: 0.15, m: 0.6 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const sq = (h, y) => [[h, y, h], [h, y, -h], [-h, y, h], [-h, y, -h]];
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  // ground pad (octagon) under everything
  const pad = cyl(14, 14.4, 0.2, 8, PAD); pad.rotation.y = Math.PI / 8; pad.position.y = 0.1; tank.add(pad);
  // main bunker: sloped walls
  const wall = (y) => 10 - (y / 3.2) * 1.8;
  tank.add(hull3([...sq(10, 0.2), ...sq(8.2, 3.2)], SAND));
  // magenta band on the sloped walls
  tank.add(hull3([...sq(wall(1.2) + 0.1, 1.2), ...sq(wall(2.5) + 0.1, 2.5)], MAG));
  // dark metal roof deck + magenta rim
  tank.add(hull3([...sq(8.3, 3.15), ...sq(8.1, 3.45)], DECK));
  for (const [x, z, w, d] of [[7.6, 0, 0.6, 16.2], [-7.6, 0, 0.6, 16.2], [0, 7.6, 16.2, 0.6], [0, -7.6, 16.2, 0.6]]) { const r = box(w, 0.12, d, MAG); r.position.set(x, 3.5, z); tank.add(r); }
  // blast doors with ramps on front (+X) and side (+Z) walls, two per side
  for (const [ax, sgn] of [['x', 1], ['z', 1], ['x', -1]]) for (const off of [-4, 4]) {
    const g = new THREE.Group(); tank.add(g); if (ax === 'z') g.rotation.y = -Math.PI / 2; if (sgn < 0) g.rotation.y = Math.PI;
    const fr = box(1.4, 2.4, 3.2, SAND_D); fr.position.set(9.2, 1.4, off); g.add(fr);
    const dr = box(0.2, 1.9, 2.4, METAL); dr.position.set(9.95, 1.15, off); g.add(dr);
    for (let k = 0; k < 4; k++) { const s = box(0.05, 0.06, 2.3, DARK); s.position.set(10.07, 0.5 + k * 0.42, off); g.add(s); }
    const rp = hull3([[10, 0.2, off - 1.3], [10, 0.2, off + 1.3], [12.2, 0.2, off - 1.3], [12.2, 0.2, off + 1.3], [10, 0.55, off - 1.3], [10, 0.55, off + 1.3]], DECK); g.add(rp);
  }
  // stepped central tower
  const t1 = cyl(3.4, 3.8, 1.3, 8, SAND); t1.rotation.y = Math.PI / 8; t1.position.y = 4.1; tank.add(t1);
  const t1b = cyl(3.45, 3.45, 0.25, 8, MAG); t1b.rotation.y = Math.PI / 8; t1b.position.y = 4.65; tank.add(t1b);
  const t2 = cyl(2.3, 2.6, 1.5, 8, SAND); t2.rotation.y = Math.PI / 8; t2.position.y = 5.5; tank.add(t2);
  for (let k = 0; k < 8; k++) { const w = box(0.06, 0.35, 1.2, GLASS); const a = k * Math.PI / 4; w.position.set(Math.cos(a) * 2.42, 5.6, Math.sin(a) * 2.42); w.rotation.y = -a; tank.add(w); }
  const t3 = cyl(2.5, 2.5, 0.2, 8, DECK); t3.rotation.y = Math.PI / 8; t3.position.y = 6.35; tank.add(t3);
  // radar dish on a mast at the tower back, antennas
  const mast = cyl(0.12, 0.15, 1.6, 6, STEEL); mast.position.set(-1.6, 7.2, 0.6); tank.add(mast);
  const dish = cyl(1.1, 0.25, 0.4, 12, METAL); dish.position.set(-1.6, 8.1, 0.6); dish.rotation.z = 0.7; tank.add(dish);
  for (const [x, z] of [[7.3, 7.3], [-7.3, -7.3], [7.3, -7.3]]) { const an = cyl(0.04, 0.04, 2.6, 4, STEEL); an.position.set(x, 4.8, z); tank.add(an); }
  // roof crates, vents, drums
  for (const [x, z, s] of [[5, -5, 1.1], [5.8, -3.6, 0.8], [-5, 5, 1.0], [-5.5, 3.8, 0.8], [-5, -5.2, 1.2], [5.3, 5, 0.9]]) { const c = box(s, s * 0.8, s, CRATE); c.position.set(x, 3.45 + s * 0.4, z); c.rotation.y = x * 0.3; tank.add(c); }
  for (const [x, z] of [[-3, -6], [0, -6], [3, -6]]) { const v = box(1.6, 0.3, 0.9, DARK); v.position.set(x, 3.6, z); tank.add(v); }
  // sandbag walls and drums around the base
  for (const [x, z, r] of [[11.4, -8.5, 0], [11.4, 8.5, 0], [-8.5, 11.4, 1], [8.5, 11.4, 1], [-11.4, 6, 0], [-11.4, -6, 0], [6, -11.4, 1], [-6, -11.4, 1]])
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const b = box(0.75, 0.35, 0.45, BAG); b.position.set(x + (r ? (i - 1.5) * 0.78 + j * 0.39 : 0), 0.38 + j * 0.34, z + (r ? 0 : (i - 1.5) * 0.78 + j * 0.39)); b.rotation.y = r ? 0 : Math.PI / 2; tank.add(b); }
  for (const [x, z] of [[12, -2.2], [12.3, -1.4], [-2, 12], [-1.2, 12.3]]) { const d = cyl(0.35, 0.35, 0.9, 10, CRATE); d.position.set(x, 0.65, z); tank.add(d); }
  // roof gun (aims): turret on the tower top
  const tb = cyl(1.2, 1.4, 0.5, 8, METAL); tb.position.y = 0.25; turret.add(tb);
  turret.add(hull3([[-0.9, 0.5, 0.8], [-0.9, 0.5, -0.8], [0.8, 0.5, 0.75], [0.8, 0.5, -0.75], [1.1, 0.9, 0.55], [1.1, 0.9, -0.55], [-0.9, 1.4, 0.7], [-0.9, 1.4, -0.7], [0.6, 1.4, 0.6], [0.6, 1.4, -0.6]], DECK));
  for (const z of [-0.3, 0.3]) { const b = cyl(0.09, 0.11, 2.4, 8, STEEL); b.rotation.z = -Math.PI / 2; b.position.set(2.1, 1.0, z); turret.add(b); }
  turret.position.set(0.6, 6.45, 0);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
