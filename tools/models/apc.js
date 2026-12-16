import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline APC, from Leonardo APC sheet 3: 8 big wheels, wedge nose, faceted upper hull,
// magenta belt along the sides + magenta nose block, small remote gun front-left, raised rear roof, cupola.
// Faces +X, Y up, 1 unit ~ 1 m.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.75, metalness: o.m ?? 0.1, flatShading: true });
const OLIVE = M(0x6e7150), OLIVE_D = M(0x555a3e), SLATE = M(0x434845), TYRE = M(0x2b2c2d, { r: 0.95 }), RIM = M(0x4a4e4f, { r: 0.6, m: 0.3 }),
  STEEL = M(0x3a3d40, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6, m: 0 }), GLASS = M(0x1a2228, { r: 0.2, m: 0.5 }), LAMP = M(0xd8dccf, { r: 0.3 }), GRILLE = M(0x1d1f1f, { r: 0.9 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts), mat);
const mirror = pts => pts.flatMap(([x, y, z]) => [V(x, y, z), V(x, y, -z)]);
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  // lower hull: V-ish belly, wedge nose
  tank.add(hull3(mirror([[-3.1, 0.6, 0.9], [2.6, 0.6, 0.9], [3.35, 1.05, 1.05], [3.35, 1.3, 1.3], [-3.2, 1.3, 1.3], [-3.25, 0.8, 1.0]]), SLATE));
  // magenta belt band (team colour) along the flanks
  tank.add(hull3(mirror([[-3.18, 1.15, 1.38], [1.6, 1.15, 1.38], [2.0, 1.55, 1.5], [1.75, 1.88, 1.36], [-3.18, 1.88, 1.36], [-3.2, 1.55, 1.5]]), MAG));
  // magenta wedge on the front roof around the gun mount
  tank.add(hull3(mirror([[1.7, 2.02, 0.95], [2.45, 1.98, 0.9], [2.9, 1.8, 0.95], [2.1, 2.14, 0.4], [1.7, 2.16, 0.4]]), MAG));
  // upper hull: faceted, sides slope in to the roof; nose slopes down
  tank.add(hull3(mirror([[-3.15, 1.5, 1.42], [2.3, 1.5, 1.42], [3.3, 1.3, 1.28], [3.3, 1.75, 1.1], [2.0, 2.15, 0.95], [-3.05, 2.3, 1.0], [-3.2, 1.85, 1.3]]), OLIVE));
  // magenta nose block
  tank.add(hull3(mirror([[2.95, 1.22, 0.75], [3.44, 1.22, 0.75], [3.44, 1.75, 0.7], [2.75, 1.9, 0.7]]), MAG));
  // headlights either side of the nose block
  for (const sd of [-1, 1]) for (const dz of [0, 0.22]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 10), LAMP); l.rotation.z = Math.PI / 2; l.position.set(3.37, 1.5, sd * (0.88 + dz)); tank.add(l); }
  // raised rear roof section + rear hatch box
  tank.add(hull3(mirror([[-2.95, 2.25, 0.85], [-0.4, 2.2, 0.8], [-0.1, 2.55, 0.62], [-2.85, 2.6, 0.7]]), OLIVE_D));
  tank.add(hull3(mirror([[-2.7, 2.55, 0.35], [-1.7, 2.55, 0.35], [-1.85, 2.72, 0.3], [-2.6, 2.72, 0.3]]), OLIVE));
  // side vision blocks
  for (const sd of [-1, 1]) { const vb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.1), GLASS); vb.position.set(0.6, 1.95, sd * 1.12); vb.rotation.x = sd * 0.5; tank.add(vb); }
  // wheels: 4 axles, big tyres
  for (const sd of [-1, 1]) for (const x of [-2.25, -0.95, 0.6, 1.95]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.48, 16), TYRE); t.rotation.x = Math.PI / 2; t.position.set(x, 0.62, sd * 1.22); tank.add(t);
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.5, 12), RIM); r.rotation.x = Math.PI / 2; r.position.copy(t.position); tank.add(r);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.56, 8), STEEL); h.rotation.x = Math.PI / 2; h.position.copy(t.position); tank.add(h);
    for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; const lug = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.5), GRILLE); lug.position.set(x + Math.cos(a) * 0.62, 0.62 + Math.sin(a) * 0.62, sd * 1.22); lug.rotation.z = a + Math.PI / 2; tank.add(lug); }
  }
  // remote weapon station (the turret part that aims): front-left of the roof
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.2, 8), SLATE); base.position.y = 0.1; turret.add(base);
  const box = hull3(mirror([[-0.35, 0.18, 0.32], [0.3, 0.18, 0.32], [0.45, 0.32, 0.24], [0.3, 0.6, 0.26], [-0.35, 0.6, 0.3]]), OLIVE_D); turret.add(box);
  const vent = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.36), GRILLE); vent.position.set(0.41, 0.42, 0); turret.add(vent);
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.7, 8), STEEL); gun.rotation.z = -Math.PI / 2; gun.position.set(1.15, 0.42, 0.12); turret.add(gun);
  const mz = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.22, 8), STEEL); mz.rotation.z = -Math.PI / 2; mz.position.set(1.95, 0.42, 0.12); turret.add(mz);
  turret.position.set(1.55, 2.0, -0.45);
  // commander cupola with sight, centre roof
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.22, 8), OLIVE_D); cup.position.set(0.25, 2.3, 0.35); tank.add(cup);
  const sb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.32), OLIVE); sb.position.set(0.3, 2.53, 0.35); tank.add(sb);
  const sl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.24), GLASS); sl.position.set(0.56, 2.53, 0.35); tank.add(sl);
  // antenna + rear grille
  const an = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.6, 4), STEEL); an.position.set(-1.0, 3.0, -0.6); tank.add(an);
  const gr = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.35, 1.0), GRILLE); gr.position.set(-3.22, 1.75, 0); tank.add(gr);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
