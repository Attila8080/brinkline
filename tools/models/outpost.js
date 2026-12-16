import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline Outpost, from Leonardo outpost sheet 2: octagonal sand-concrete fort with slightly battered walls, a tall
// magenta parapet band around an open sand roof deck, central round cupola with a small domed roof gun (= turret part),
// antenna, blast door + ramp on the front face, side door, small round windows, sandbags, crates, deck clutter. ~13 m. +X = front.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.85, metalness: o.m ?? 0.05, flatShading: true, side: o.s ?? THREE.FrontSide });
const SAND = M(0xc2ab82), SAND2 = M(0xb09a72), DECK = M(0xa89470), DARK = M(0x2a2d2e), STEEL = M(0x5f666b, { r: 0.45, m: 0.55 }), STEEL2 = M(0x464b4f, { r: 0.4, m: 0.6 }),
  MAG = M(0xff00ff, { r: 0.6 }), BAG = M(0xcfc0a0, { r: 0.95 }), WOOD = M(0x8a7350), GLASS = M(0x3a4a55, { r: 0.3, m: 0.3 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
const ring = (r, y, n = 8, rot = Math.PI / 8) => Array.from({ length: n }, (_, i) => { const a = rot + i * 2 * Math.PI / n; return [r * Math.cos(a), y, r * Math.sin(a)]; });
// apothem (face distance) for an octagon of circumradius r
const AP = r => r * Math.cos(Math.PI / 8);
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group();
  const R0 = 6.6, R1 = 6.2, WH = 3.6, PH = 1.5;
  tank.add(hull3([...ring(R0 + 0.8, 0), ...ring(R0 + 0.5, 0.25)], SAND2));                 // sand apron
  tank.add(hull3([...ring(R0, 0), ...ring(R1, WH)], SAND));                                // walls
  // magenta parapet: 8 wall segments (outer magenta) around the open deck, dark cap on top
  const o0 = ring(R1 + 0.05, 0), i0 = ring(R1 - 0.35, 0);
  for (let k = 0; k < 8; k++) { const n = (k + 1) % 8, P = (p, y) => [p[0], y, p[2]];
    tank.add(hull3([P(o0[k], WH - 0.05), P(o0[n], WH - 0.05), P(i0[k], WH - 0.05), P(i0[n], WH - 0.05), P(o0[k], WH + PH), P(o0[n], WH + PH), P(i0[k], WH + PH), P(i0[n], WH + PH)], MAG));
    tank.add(hull3([P(o0[k], WH + PH), P(o0[n], WH + PH), P(i0[k], WH + PH), P(i0[n], WH + PH), P(o0[k], WH + PH + 0.08), P(o0[n], WH + PH + 0.08), P(i0[k], WH + PH + 0.08), P(i0[n], WH + PH + 0.08)], DARK)); }
  tank.add(hull3([...ring(R1 - 0.3, WH + 0.2), ...ring(R1 - 0.3, WH + 0.3)], DECK));    // deck floor (raised inside)
  // panel seams on walls
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, d = AP((R0 + R1) / 2) + 0.02;
    for (const s of [-1, 1]) { const m = box(0.06, WH - 0.2, 0.06, SAND2); m.position.set(d * Math.cos(a) - s * 1.3 * Math.sin(a), WH / 2, d * Math.sin(a) + s * 1.3 * Math.cos(a)); tank.add(m); } }
  // round windows on 5 faces
  for (const k of [1, 2, 3, 5, 7]) { const a = k * Math.PI / 4, d = AP((R0 + R1) / 2) + 0.04; const w = cyl(0.32, 0.32, 0.1, 10, GLASS); w.rotation.x = Math.PI / 2; w.rotation.y = -a + Math.PI / 2;
    w.position.set(d * Math.cos(a), 2.2, d * Math.sin(a)); tank.add(w); const f = cyl(0.42, 0.42, 0.06, 10, DARK); f.rotation.copy(w.rotation); f.position.set((d - 0.02) * Math.cos(a), 2.2, (d - 0.02) * Math.sin(a)); tank.add(f); }
  // front blast door + ramp (+X face) and a side door (-Z face)
  const door = (a, w, ramp) => { const d = AP(R0) - 0.05, c = Math.cos(a), s = Math.sin(a), g = new THREE.Group(); g.position.set(d * c, 0, d * s); g.rotation.y = -a; tank.add(g);
    g.add(at(box(0.5, 2.7, w + 0.7, SAND2), 0.1, 1.35, 0)); g.add(at(box(0.55, 2.3, w, DARK), 0.12, 1.15, 0));
    for (let i = 0; i < 6; i++) g.add(at(box(0.04, 0.05, w - 0.1, STEEL2), 0.4, 0.3 + i * 0.35, 0));
    if (ramp) { g.add(hull3([[0.3, 0.3, -w / 2], [0.3, 0.3, w / 2], [2.4, 0, -w / 2], [2.4, 0, w / 2], [0.3, 0.05, -w / 2], [0.3, 0.05, w / 2]], STEEL));
      for (let i = 0; i < 7; i++) g.add(at(box(0.05, 0.04, w - 0.1, DARK), 0.5 + i * 0.28, 0.29 - i * 0.037, 0)); } };
  door(0, 1.9, true); door(-Math.PI / 2, 1.4, false);
  // central cupola + small domed roof gun (turret part)
  tank.add(at(cyl(1.4, 1.5, 1.1, 16, SAND), 0, WH + 0.85, 0));
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; const p = cyl(0.17, 0.17, 0.1, 8, DARK); p.rotation.x = Math.PI / 2; p.rotation.y = -a + Math.PI / 2; p.position.set(1.47 * Math.cos(a), WH + 0.85, 1.47 * Math.sin(a)); tank.add(p); }
  turret.position.set(0, WH + 1.4, 0); tank.add(turret);
  turret.add(at(cyl(0.75, 0.8, 0.2, 12, STEEL2), 0, 0.1, 0));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), STEEL); dome.position.y = 0.2; turret.add(dome);
  for (const z of [-0.16, 0.16]) { const b = cyl(0.07, 0.08, 1.7, 8, STEEL2); b.rotation.z = Math.PI / 2; b.position.set(1.3, 0.5, z); turret.add(b); }
  turret.add(at(box(0.35, 0.3, 0.6, STEEL2), 0.6, 0.5, 0));
  tank.add(at(cyl(0.03, 0.03, 3.2, 4, DARK), -0.9, WH + 2.9, -0.9));                     // antenna
  // deck clutter: crates, ammo, cable drums
  for (const [x, z, w, d] of [[-2.8, 1.8, 1.0, 0.7], [2.6, -2.4, 0.8, 0.8], [-1.6, -3.2, 1.2, 0.6], [3.0, 2.0, 0.7, 1.0]]) tank.add(at(box(w, 0.35, d, WOOD), x, WH + 0.48, z));
  tank.add(at(box(0.5, 0.4, 0.4, STEEL2), 1.2, WH + 0.5, 3.4));
  // ground: sandbag piles, crates
  const bag = (x, z, a, y = 0.35) => { const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), BAG); b.scale.set(1.3, 0.48, 0.75); b.position.set(x, y, z); b.rotation.y = a; tank.add(b); };
  for (const [x, z] of [[6.2, 3.0], [6.0, 4.0], [5.4, -3.6], [6.0, -3.0]]) bag(x, z, Math.atan2(x, z));
  bag(6.1, 3.5, 0.4, 0.7);
  for (const [x, z] of [[-6.0, 3.6], [-6.4, 2.4], [-3.4, 6.4], [-2.4, 6.7]]) bag(x, z, Math.atan2(x, z));
  for (const [x, z] of [[4.6, 5.6], [-5.8, -4.0]]) { tank.add(at(box(1.2, 0.8, 0.8, WOOD), x, 0.65, z)); for (const y of [0.45, 0.85]) tank.add(at(box(1.22, 0.06, 0.82, DARK), x, y, z)); }
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
