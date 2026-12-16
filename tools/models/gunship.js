import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline gunship, from Leonardo gunship sheet 3 (narrow angular olive fuselage, tandem canopy, magenta stub wings
// and tail fin, rocket pods, chin cannon, skids) with the twin side-by-side rotors from sheet 1. Faces +X, Y up.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.75, metalness: o.m ?? 0.1, flatShading: true, transparent: !!o.t, opacity: o.t ?? 1, depthWrite: !o.t });
const OLIVE = M(0x6e7150), OLIVE_D = M(0x555a3e), SLATE = M(0x434845), STEEL = M(0x2f3235, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6, m: 0 }),
  GLASS = M(0x24323a, { r: 0.15, m: 0.6 }), BLADE = M(0x2a2c2e, { r: 0.6 }), DISC = M(0x30343a, { r: 0.8, t: 0.22 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const mirror = pts => pts.flatMap(([x, y, z]) => [V(x, y, z), V(x, y, -z)]);
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
const bar = (a, b, r, mat) => { const A = V(...a), B = V(...b), d = B.clone().sub(A); const m = cyl(r, r, d.length(), 6, mat);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return m; };
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  // fuselage: faceted nose, body, tapering tail boom
  tank.add(hull3(mirror([[3.0, 0.75, 0.15], [2.2, 0.55, 0.42], [0.2, 0.5, 0.6], [-1.2, 0.65, 0.55], [-1.3, 1.75, 0.45], [0.3, 2.0, 0.45], [1.6, 1.6, 0.35], [2.6, 1.15, 0.2]]), OLIVE));
  tank.add(hull3(mirror([[-1.2, 0.85, 0.42], [-1.2, 1.7, 0.38], [-4.2, 1.35, 0.14], [-4.2, 1.05, 0.14]]), OLIVE_D));
  // tandem canopy (stepped)
  tank.add(hull3(mirror([[2.55, 1.15, 0.22], [1.6, 1.62, 0.33], [1.2, 1.62, 0.33], [1.35, 1.2, 0.4], [2.2, 1.0, 0.36]]), GLASS));
  tank.add(hull3(mirror([[1.1, 1.65, 0.3], [0.3, 2.02, 0.36], [-0.1, 2.0, 0.36], [0.1, 1.6, 0.42], [0.9, 1.4, 0.42]]), GLASS));
  // magenta spine on top of the fuselage
  tank.add(hull3(mirror([[0.2, 2.02, 0.22], [-1.25, 1.77, 0.22], [-1.25, 1.84, 0.18], [0.2, 2.08, 0.18]]), MAG));
  // magenta stub wings with rocket pods under them
  for (const sd of [-1, 1]) {
    tank.add(hull3([[0.2, 1.0, sd * 0.5], [-0.8, 1.0, sd * 0.5], [-0.75, 1.1, sd * 0.5], [0.15, 1.12, sd * 0.5], [0.0, 0.92, sd * 2.0], [-0.65, 0.92, sd * 2.0], [-0.6, 1.0, sd * 2.0], [-0.05, 1.02, sd * 2.0]], MAG));
    for (const z of [1.15, 1.75]) { const pod = cyl(0.16, 0.16, 1.1, 8, SLATE); pod.rotation.z = Math.PI / 2; pod.position.set(-0.3, 0.72, sd * z); tank.add(pod);
      const face = cyl(0.13, 0.13, 0.04, 8, STEEL); face.rotation.z = Math.PI / 2; face.position.set(0.26, 0.72, sd * z); tank.add(face); }
    // rotor pylon at the wing and the rotor (spinning: blur disc + two blades)
    tank.add(bar([-0.35, 1.05, sd * 1.45], [-0.35, 2.35, sd * 1.45], 0.09, STEEL));
    const hub = cyl(0.18, 0.22, 0.25, 8, OLIVE_D); hub.position.set(-0.35, 2.4, sd * 1.45); tank.add(hub);
    const disc = cyl(2.05, 2.05, 0.02, 32, DISC); disc.position.set(-0.35, 2.52, sd * 1.45); tank.add(disc);
    for (const a of [0.4, 0.4 + Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.03, 0.16), BLADE); b.position.set(-0.35, 2.54, sd * 1.45); b.rotation.y = a + (sd > 0 ? 0.6 : 0); tank.add(b); }
  }
  // magenta tail fin + small olive tailplane
  tank.add(hull3(mirror([[-3.3, 1.35, 0.06], [-4.25, 1.3, 0.06], [-4.6, 2.45, 0.05], [-4.0, 2.45, 0.05]]), MAG));
  tank.add(hull3(mirror([[-3.7, 1.15, 0.1], [-4.25, 1.15, 0.1], [-4.3, 1.15, 0.9], [-4.0, 1.15, 0.9], [-4.0, 1.22, 0.1]]), OLIVE_D));
  // engine intakes either side of the rotor mast
  for (const sd of [-1, 1]) { const ex = cyl(0.17, 0.17, 0.5, 8, SLATE); ex.rotation.z = Math.PI / 2; ex.position.set(-0.6, 1.75, sd * 0.45); tank.add(ex); }
  // skids
  for (const sd of [-1, 1]) { tank.add(bar([1.4, 0.05, sd * 0.85], [-1.4, 0.05, sd * 0.85], 0.05, STEEL));
    tank.add(bar([0.8, 0.05, sd * 0.85], [0.6, 0.55, sd * 0.45], 0.04, STEEL)); tank.add(bar([-0.8, 0.05, sd * 0.85], [-0.8, 0.6, sd * 0.45], 0.04, STEEL)); }
  // chin cannon = the aiming part
  const tb = cyl(0.2, 0.22, 0.25, 8, SLATE); tb.position.y = -0.12; turret.add(tb);
  const gb = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.18, 0.22), STEEL); gb.position.set(0.15, -0.3, 0); turret.add(gb);
  const gn = cyl(0.04, 0.05, 0.9, 6, STEEL); gn.rotation.z = -Math.PI / 2; gn.position.set(0.7, -0.3, 0); turret.add(gn);
  turret.position.set(2.15, 0.55, 0);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = !o.material.transparent; o.receiveShadow = true; } });
  return { tank, turret };
}
