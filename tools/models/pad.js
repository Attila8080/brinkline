import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline Supply pad, from Leonardo supply pad sheet 2: raised square sand-concrete pad with chamfered corners and a
// magenta edge band, dark corrugated shed with a magenta hip roof, crates and pallets, a loading crane arm, fuel drums,
// floodlight poles. ~11 m square. +X = front.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.85, metalness: o.m ?? 0.05, flatShading: true, emissive: o.e ?? 0 });
const SAND = M(0xc2ab82), DARK = M(0x2a2d2e), CORR = M(0x3e4346, { r: 0.6, m: 0.3 }), STEEL = M(0x3a3e41, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6 }),
  WOOD = M(0x8a7350), CRATE = M(0x6e7150), DRUM = M(0x5a4a3c), LAMP = M(0xfff2c0, { e: 0x998855 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const oct = (h, c, y) => [[h, y, h - c], [h, y, -h + c], [-h, y, h - c], [-h, y, -h + c], [h - c, y, h], [-h + c, y, h], [h - c, y, -h], [-h + c, y, -h]];
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  tank.add(hull3([...oct(5.9, 0.9, 0), ...oct(5.9, 0.9, 0.35)], DARK));          // dark base
  tank.add(hull3([...oct(5.75, 0.85, 0.3), ...oct(5.75, 0.85, 0.75)], MAG));      // magenta edge band
  tank.add(hull3([...oct(5.2, 0.75, 0.3), ...oct(5.2, 0.75, 0.8)], SAND));         // sand pad top
  // dark shed with magenta hip roof (back-left)
  const sx = -1.3, sz = -1.3, sw = 2.0, sd = 2.4, sh = 2.4;
  const shed = box(2 * sw, sh, 2 * sd, CORR); shed.position.set(sx, 0.8 + sh / 2, sz); tank.add(shed);
  for (let i = 0; i < 12; i++) { const r = box(0.05, sh - 0.1, 0.05, DARK); r.position.set(sx + sw + 0.02, 0.8 + sh / 2, sz - sd + 0.2 + i * 0.4); tank.add(r); }
  const door = box(0.08, 1.9, 2.2, DARK); door.position.set(sx + sw + 0.03, 1.75, sz + 0.4); tank.add(door);
  tank.add(hull3([[sx + sw + 0.5, 0.8 + sh, sz + sd + 0.5], [sx + sw + 0.5, 0.8 + sh, sz - sd - 0.5], [sx - sw - 0.5, 0.8 + sh, sz + sd + 0.5], [sx - sw - 0.5, 0.8 + sh, sz - sd - 0.5],
    [sx + 0.6, 0.8 + sh + 1.2, sz + 1.0], [sx + 0.6, 0.8 + sh + 1.2, sz - 1.0], [sx - 0.6, 0.8 + sh + 1.2, sz + 1.0], [sx - 0.6, 0.8 + sh + 1.2, sz - 1.0]], MAG));
  // crates on pallets (front-left), drums (front-right)
  for (const [x, z, n] of [[2.8, -3.2, 3], [3.4, -1.6, 2]]) { const p = box(1.4, 0.15, 1.2, WOOD); p.position.set(x, 0.88, z); tank.add(p);
    for (let k = 0; k < n; k++) { const c = box(0.6, 0.55, 0.55, CRATE); c.position.set(x - 0.32 + (k % 2) * 0.64, 1.23 + Math.floor(k / 2) * 0.55, z + (k % 2 ? 0.1 : -0.2)); tank.add(c); } }
  for (const [x, z] of [[3.6, 2.4], [3.0, 2.9], [3.7, 3.2], [2.4, 3.4], [3.1, 3.8]]) { const d = cyl(0.3, 0.3, 0.85, 10, DRUM); d.position.set(x, 1.22, z); tank.add(d); const t = cyl(0.31, 0.31, 0.05, 10, DARK); t.position.set(x, 1.66, z); tank.add(t); }
  // loading crane arm (back-right)
  const cb = cyl(0.35, 0.45, 0.4, 8, STEEL); cb.position.set(-3.8, 1.0, 3.6); tank.add(cb);
  const mast = box(0.3, 3.2, 0.3, STEEL); mast.position.set(-3.8, 2.8, 3.6); tank.add(mast);
  const jib = box(3.4, 0.25, 0.25, STEEL); jib.position.set(-2.4, 4.3, 3.6); jib.rotation.z = 0.12; tank.add(jib);
  const cable = cyl(0.02, 0.02, 1.8, 4, DARK); cable.position.set(-0.9, 3.5, 3.6); tank.add(cable);
  const hook = box(0.25, 0.2, 0.25, DARK); hook.position.set(-0.9, 2.55, 3.6); tank.add(hook);
  // floodlight poles on two corners
  for (const [x, z] of [[4.6, 4.6], [-4.6, -4.6], [4.6, -4.6]]) { const p = cyl(0.07, 0.09, 4.2, 6, STEEL); p.position.set(x, 2.9, z); tank.add(p);
    const h = box(0.45, 0.3, 0.35, DARK); h.position.set(x, 5.05, z); tank.add(h); const l = box(0.05, 0.2, 0.28, LAMP); l.position.set(x - Math.sign(x) * 0.24, 5.0, z); tank.add(l); }
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
