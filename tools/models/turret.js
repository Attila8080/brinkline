import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline defence Turret, from Leonardo turret sheet 4 (base) with the gun head kept as a hemispheric dome
// (Attila's earlier pick, live in code): round sand plinth, sand mound, magenta octagonal armour collar, sandbags,
// ammo boxes, two magenta-capped bollards; dark steel dome with mantlet, long barrel + muzzle brake = turret part. +X = front.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.85, metalness: o.m ?? 0.05, flatShading: true });
const SAND = M(0xc2ab82), SAND2 = M(0xb09a72), DARK = M(0x2a2d2e), STEEL = M(0x5f666b, { r: 0.45, m: 0.55 }), STEEL2 = M(0x464b4f, { r: 0.4, m: 0.6 }),
  MAG = M(0xff00ff, { r: 0.6 }), BAG = M(0xcfc0a0, { r: 0.95 }), AMMO = M(0x3c4038, { r: 0.6, m: 0.3 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
const ring = (r, y, n = 8, rot = Math.PI / 8) => Array.from({ length: n }, (_, i) => { const a = rot + i * 2 * Math.PI / n; return [r * Math.cos(a), y, r * Math.sin(a)]; });
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group();
  tank.add(at(cyl(3.6, 3.75, 0.3, 32, SAND2), 0, 0.15, 0));                      // plinth
  tank.add(at(cyl(2.3, 3.2, 0.9, 20, SAND), 0, 0.75, 0));                        // sand mound
  tank.add(hull3([...ring(2.05, 1.1), ...ring(1.75, 2.05)], MAG));               // magenta collar (sloped octagon)
  tank.add(at(cyl(1.55, 1.55, 0.1, 16, DARK), 0, 2.06, 0));                       // dark well
  // sandbags around the mound front + sides
  for (let i = 0; i < 9; i++) { const a = -1.3 + i * 0.33; if (i === 4) continue;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), BAG); b.scale.set(1.25, 0.5, 0.75);
    b.position.set(3.0 * Math.cos(a), 0.5, 3.0 * Math.sin(a)); b.rotation.y = -a + Math.PI / 2; tank.add(b); }
  // ammo boxes on the front of the mound
  for (const [x, z] of [[-3.0, -0.5], [-3.0, 0.3], [-2.75, 1.05]]) { tank.add(at(box(0.55, 0.5, 0.65, AMMO), x, 0.55, z)); tank.add(at(box(0.57, 0.07, 0.22, DARK), x, 0.82, z)); }
  // two bollards with magenta caps (back corners)
  for (const z of [-2.4, 2.4]) { tank.add(at(box(0.55, 0.7, 0.55, DARK), -2.0, 0.65, z)); tank.add(at(box(0.6, 0.25, 0.6, MAG), -2.0, 1.12, z)); }
  // gun head: ring base + hemispheric dome + mantlet + barrel
  turret.position.set(0, 2.1, 0); tank.add(turret);
  turret.add(at(cyl(1.4, 1.5, 0.35, 16, STEEL2), 0, 0.17, 0));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), STEEL); dome.position.y = 0.34; turret.add(dome);
  turret.add(at(cyl(0.3, 0.3, 0.15, 8, STEEL2), -0.3, 1.7, 0.35));                 // hatch
  turret.add(at(box(0.2, 0.15, 0.2, DARK), 0.2, 1.68, -0.45));                     // periscope
  const ant = at(cyl(0.02, 0.02, 1.3, 4, DARK), -0.8, 1.6, -0.6); turret.add(ant);
  const mant = cyl(0.55, 0.6, 0.6, 10, STEEL2); mant.rotation.z = Math.PI / 2; mant.position.set(1.2, 0.85, 0); turret.add(mant);
  const bar = cyl(0.16, 0.2, 3.6, 10, STEEL2); bar.rotation.z = Math.PI / 2; bar.position.set(3.2, 0.85, 0); turret.add(bar);
  const sleeve = cyl(0.24, 0.24, 0.6, 10, STEEL2); sleeve.rotation.z = Math.PI / 2; sleeve.position.set(2.0, 0.85, 0); turret.add(sleeve);
  const brake = cyl(0.25, 0.25, 0.45, 8, DARK); brake.rotation.z = Math.PI / 2; brake.position.set(5.1, 0.85, 0); turret.add(brake);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
