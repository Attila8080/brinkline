import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline scout buggy, from Leonardo scout sheet 2 (top-right variant): olive wedge bonnet, magenta side pods
// and magenta roof panel on a roll cage, big off-road wheels, spare wheel at the back, light gun on the roof.
// Faces +X, Y up, 1 unit ~ 1 m.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.75, metalness: o.m ?? 0.1, flatShading: true });
const OLIVE = M(0x6e7150), OLIVE_D = M(0x555a3e), SLATE = M(0x3b3f3d), TYRE = M(0x2b2c2d, { r: 0.95 }), RIM = M(0x303335, { r: 0.6, m: 0.3 }),
  STEEL = M(0x2f3235, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6, m: 0 }), SEAT = M(0x1e2022, { r: 0.9 }), LAMP = M(0xd8dccf, { r: 0.3 }), GRILLE = M(0x1d1f1f, { r: 0.9 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts), mat);
const mirror = pts => pts.flatMap(([x, y, z]) => [V(x, y, z), V(x, y, -z)]);
const bar = (a, b, r, mat) => { const A = V(...a), B = V(...b), d = B.clone().sub(A); const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 6), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return m; };
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  // chassis tub
  tank.add(hull3(mirror([[-1.95, 0.55, 0.7], [1.9, 0.55, 0.6], [2.25, 0.8, 0.65], [2.2, 0.95, 0.7], [-2.05, 0.95, 0.75]]), SLATE));
  // olive wedge bonnet with front fender bulges
  tank.add(hull3(mirror([[0.55, 0.9, 0.78], [2.3, 0.85, 0.72], [2.35, 1.0, 0.7], [1.6, 1.28, 0.6], [0.55, 1.42, 0.7]]), OLIVE));
  for (const sd of [-1, 1]) tank.add(hull3([[0.85, 0.95, 0.75], [2.05, 0.95, 0.75], [1.85, 1.3, 0.85], [1.0, 1.35, 0.85], [0.85, 0.95, 1.38], [2.05, 0.95, 1.38], [1.85, 1.22, 1.32], [1.0, 1.25, 1.32]].map(([x, y, z]) => V(x, y, sd * z)), OLIVE));
  // magenta side pods (team colour) + rear fender flares
  for (const sd of [-1, 1]) {
    tank.add(hull3([[-1.95, 0.85, 0.62], [0.55, 0.85, 0.7], [0.5, 1.5, 0.7], [-1.9, 1.5, 0.62], [-1.95, 0.85, 1.02], [0.55, 0.9, 1.0], [0.35, 1.42, 0.92], [-1.9, 1.42, 0.95]].map(([x, y, z]) => V(x, y, sd * z)), MAG));
    tank.add(hull3([[-2.0, 1.0, 0.95], [-0.85, 1.0, 0.95], [-1.0, 1.4, 1.0], [-1.85, 1.4, 1.0], [-2.0, 1.0, 1.38], [-0.85, 1.0, 1.38], [-1.0, 1.32, 1.34], [-1.85, 1.32, 1.34]].map(([x, y, z]) => V(x, y, sd * z)), MAG));
  }
  // open cabin: floor + two seats
  const fl = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 1.25), SEAT); fl.position.set(-0.4, 0.98, 0); tank.add(fl);
  for (const z of [-0.33, 0.33]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.46), SEAT); s.position.set(-0.35, 1.1, z); tank.add(s);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.6, 0.46), SEAT); b.position.set(-0.62, 1.4, z); b.rotation.z = 0.15; tank.add(b); }
  // roll cage + windscreen frame
  for (const sd of [-1, 1]) {
    tank.add(bar([0.55, 1.42, sd * 0.68], [-0.15, 1.98, sd * 0.68], 0.035, STEEL));
    tank.add(bar([-1.4, 1.45, sd * 0.68], [-1.4, 1.98, sd * 0.68], 0.035, STEEL));
    tank.add(bar([-1.4, 1.45, sd * 0.68], [-1.95, 1.0, sd * 0.68], 0.035, STEEL));
  }
  // magenta roof panel on the cage
  tank.add(hull3(mirror([[-1.5, 1.96, 0.78], [-0.1, 1.96, 0.78], [-0.15, 2.04, 0.74], [-1.45, 2.04, 0.74]]), MAG));
  // spare wheel lying on the rear deck
  const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.26, 14), TYRE); sp.position.set(-1.75, 1.62, 0); sp.rotation.z = 0.25; tank.add(sp);
  const spr = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.28, 10), RIM); spr.position.copy(sp.position); spr.rotation.z = 0.25; tank.add(spr);
  // front bumper bar, grille, lamps
  tank.add(bar([2.38, 0.72, -0.62], [2.38, 0.72, 0.62], 0.05, STEEL));
  const gr = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.7), GRILLE); gr.position.set(2.3, 0.9, 0); tank.add(gr);
  for (const sd of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.24), LAMP); l.position.set(2.32, 0.99, sd * 0.5); tank.add(l); }
  // wheels: big, long-travel suspension arms
  for (const sd of [-1, 1]) for (const x of [-1.4, 1.45]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.48, 16), TYRE); t.rotation.x = Math.PI / 2; t.position.set(x, 0.58, sd * 1.12); tank.add(t);
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 10), RIM); r.rotation.x = Math.PI / 2; r.position.copy(t.position); tank.add(r);
    for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; const lug = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.5), GRILLE); lug.position.set(x + Math.cos(a) * 0.58, 0.58 + Math.sin(a) * 0.58, sd * 1.12); lug.rotation.z = a + Math.PI / 2; tank.add(lug); }
    tank.add(bar([x, 0.62, sd * 0.88], [x * 0.75, 0.72, sd * 0.45], 0.05, STEEL));
  }
  // roof gun on a pivot (aims independently)
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.24, 8), STEEL); post.position.y = 0.12; turret.add(post);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.14, 0.14), STEEL); body.position.set(0.05, 0.28, 0); turret.add(body);
  const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 6), STEEL); brl.rotation.z = -Math.PI / 2; brl.position.set(0.75, 0.28, 0); turret.add(brl);
  const scope = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.07, 0.07), STEEL); scope.position.set(0.05, 0.39, 0); turret.add(scope);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.4), OLIVE_D); shield.position.set(0.3, 0.3, 0); turret.add(shield);
  turret.position.set(-0.75, 2.04, 0);
  // antenna
  const an = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.4, 4), STEEL); an.position.set(-1.9, 2.0, -0.6); tank.add(an);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
