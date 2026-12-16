import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline Airfield, from Leonardo airfield sheet 3: low square sand-concrete helipad slab with a big magenta landing
// circle, magenta-capped guard rails on two sides, a small octagonal control cab on a post (magenta glazing band),
// a round sandbag-ringed fuel pit, two steel access stairs on the front face, a magenta flag and a floodlight. ~14 m. +X = front.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.85, metalness: o.m ?? 0.05, flatShading: true, emissive: o.e ?? 0, side: o.s ?? THREE.FrontSide });
const SAND = M(0xc2ab82), SAND2 = M(0xb09a72), DARK = M(0x2a2d2e), STEEL = M(0x3a3e41, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6 }),
  GLASS = M(0xd000d0, { r: 0.3, m: 0.3 }), LAMP = M(0xfff2c0, { e: 0x998855 }), FLAG = M(0xff00ff, { r: 0.7, s: THREE.DoubleSide }), WHITE = M(0xe8e2d0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  const H = 7, T = 0.9;                                                   // half size, slab height
  tank.add(hull3([[H + 0.3, 0, H + 0.3], [H + 0.3, 0, -H - 0.3], [-H - 0.3, 0, H + 0.3], [-H - 0.3, 0, -H - 0.3],
    [H, T, H], [H, T, -H], [-H, T, H], [-H, T, -H]], SAND2));            // slab with slightly battered sides
  tank.add(at(box(2 * H - 0.4, 0.04, 2 * H - 0.4, SAND), 0, T + 0.02, 0));
  // landing circle + centre marker
  tank.add(at(cyl(4.4, 4.4, 0.06, 48, MAG), 0.3, T + 0.05, 0.3));
  tank.add(at(cyl(3.9, 3.9, 0.07, 48, SAND), 0.3, T + 0.06, 0.3));
  tank.add(at(cyl(3.6, 3.6, 0.08, 48, MAG), 0.3, T + 0.07, 0.3));
  tank.add(at(cyl(0.25, 0.3, 0.3, 8, DARK), 0.3, T + 0.2, 0.3));
  // corner markers / tie-downs
  for (const [x, z] of [[H - 0.6, H - 0.6], [H - 0.6, -H + 0.6], [-H + 0.6, H - 0.6], [-H + 0.6, -H + 0.6]]) tank.add(at(cyl(0.22, 0.28, 0.18, 8, DARK), x, T + 0.1, z));
  // guard rails with magenta top rail along back (-X) and left (-Z) edges
  const rail = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(z1 - z0, x1 - x0);
    const top = box(len, 0.14, 0.14, MAG); top.position.set((x0 + x1) / 2, T + 1.0, (z0 + z1) / 2); top.rotation.y = -a; tank.add(top);
    const mid = box(len, 0.05, 0.05, STEEL); mid.position.set((x0 + x1) / 2, T + 0.55, (z0 + z1) / 2); mid.rotation.y = -a; tank.add(mid);
    const n = Math.round(len / 1.4); for (let i = 0; i <= n; i++) { const t = i / n; tank.add(at(box(0.07, 1.0, 0.07, STEEL), x0 + (x1 - x0) * t, T + 0.5, z0 + (z1 - z0) * t)); } };
  rail(-H + 0.25, H - 0.6, -H + 0.25, -H + 0.25); rail(-H + 0.25, -H + 0.25, H - 0.6, -H + 0.25);
  for (const [x, z] of [[-H + 0.25, H - 0.6], [H - 0.6, -H + 0.25]]) tank.add(at(cyl(0.18, 0.18, 0.2, 8, MAG), x, T + 1.08, z));
  // control cab on a post (back-left corner)
  const cx = -H + 1.3, cz = -H + 1.3;
  tank.add(at(cyl(0.45, 0.6, 1.4, 8, SAND2), cx, T + 0.7, cz));
  tank.add(at(cyl(0.85, 0.7, 0.35, 8, DARK), cx, T + 1.55, cz));
  tank.add(at(cyl(0.8, 0.8, 0.55, 8, GLASS), cx, T + 2.0, cz));
  tank.add(at(cyl(0.95, 0.85, 0.2, 8, DARK), cx, T + 2.37, cz));
  tank.add(at(cyl(0.3, 0.4, 0.25, 8, STEEL), cx, T + 2.6, cz));
  tank.add(at(cyl(0.02, 0.02, 1.4, 4, DARK), cx + 0.2, T + 3.3, cz));
  // fuel pit: sandbag ring with dark hatch (back-right)
  const fx = -H + 1.6, fz = H - 2.0;
  tank.add(at(cyl(1.1, 1.2, 0.5, 14, SAND2), fx, T + 0.25, fz));
  tank.add(at(cyl(0.85, 0.85, 0.52, 14, DARK), fx, T + 0.27, fz));
  tank.add(at(cyl(0.35, 0.35, 0.3, 8, STEEL), fx, T + 0.6, fz));
  // fuel line + white hose reel
  tank.add(at(box(0.1, 0.08, 2.6, DARK), fx + 1.3, T + 0.05, fz - 1.6));
  tank.add(at(cyl(0.3, 0.3, 0.25, 10, WHITE), fx + 1.3, T + 0.2, fz - 2.9));
  // two steel access stairs down the front face
  for (const z of [-4.2, 4.2]) {
    tank.add(hull3([[H, T, z - 0.75], [H, T, z + 0.75], [H + 2.1, 0, z - 0.75], [H + 2.1, 0, z + 0.75], [H, T - 0.15, z - 0.75], [H, T - 0.15, z + 0.75]], STEEL));
    for (let i = 1; i < 6; i++) tank.add(at(box(0.07, 0.05, 1.5, DARK), H + i * 0.35, T - i * 0.15 + 0.03, z));
    for (const s of [-1, 1]) { const r = box(2.4, 0.06, 0.06, DARK); r.position.set(H + 1.05, T + 0.45, z + s * 0.75); r.rotation.z = -Math.atan2(T, 2.1); tank.add(r); }
  }
  // magenta flag (back-left of the pad, near the front-left corner in sheet)
  const fpx = H - 0.7, fpz = -H + 0.7;
  tank.add(at(cyl(0.05, 0.06, 4.6, 6, STEEL), fpx, T + 2.3, fpz));
  tank.add(hull3([[fpx, T + 4.5, fpz], [fpx, T + 3.4, fpz], [fpx, T + 4.5, fpz + 0.04], [fpx, T + 3.4, fpz + 0.04], [fpx, T + 3.95, fpz + 1.3], [fpx, T + 3.95, fpz + 1.34]], FLAG));
  // floodlight pole (back-right)
  const lx = -H + 0.6, lz = H - 0.6;
  tank.add(at(cyl(0.07, 0.09, 3.6, 6, STEEL), lx, T + 1.8, lz));
  tank.add(at(box(0.45, 0.3, 0.35, DARK), lx, T + 3.65, lz));
  tank.add(at(box(0.05, 0.2, 0.28, LAMP), lx + 0.24, T + 3.6, lz));
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
