import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline artillery, from Leonardo artillery sheet 2: long tracked hull with a wedge nose, big boxy turret
// at the rear, very long howitzer raised high, magenta panels on turret sides/roof and hull flanks, magenta nose plate.
// Faces +X, Y up, 1 unit ~ 1 m.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.75, metalness: o.m ?? 0.1, flatShading: true });
const OLIVE = M(0x6e7150), OLIVE_L = M(0x7a7d5a), OLIVE_D = M(0x555a3e), SLATE = M(0x434845), TRACK = M(0x3a3c3e, { r: 0.85, m: 0.2 }),
  STEEL = M(0x3a3d40, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6, m: 0 }), GLASS = M(0x1a2228, { r: 0.2, m: 0.5 }), LAMP = M(0xd8b060, { r: 0.3 }), GRILLE = M(0x1d1f1f, { r: 0.9 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const mirror = pts => pts.flatMap(([x, y, z]) => [V(x, y, z), V(x, y, -z)]);
const side = (pts, sd) => pts.map(([x, y, z]) => V(x, y, sd * z));
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  // tracks, road wheels, sprockets
  for (const sd of [-1, 1]) {
    const tr = new THREE.Shape(); const L = 3.0, R = 0.55;
    tr.absarc(L, R, R, -Math.PI / 2, Math.PI / 2, false); tr.absarc(-L, R, R, Math.PI / 2, Math.PI * 1.5, false);
    const tg = new THREE.ExtrudeGeometry(tr, { depth: 0.72, bevelEnabled: false, curveSegments: 6 }); tg.translate(0, 0.02, -0.36);
    const t = new THREE.Mesh(tg, TRACK); t.position.z = sd * 1.42; tank.add(t);
    for (let i = 0; i < 24; i++) { const rb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.74), GRILLE); rb.position.set(-2.9 + i * 0.252, 1.14, sd * 1.42); tank.add(rb); }
    for (let i = 0; i < 6; i++) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 14), OLIVE_L); w.rotation.x = Math.PI / 2; w.position.set(-2.45 + i * 0.95, 0.48, sd * 1.8); tank.add(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.24, 8), STEEL); hub.rotation.x = Math.PI / 2; hub.position.copy(w.position); tank.add(hub); }
    for (const x of [3.0, -3.0]) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.22, 10), STEEL); s.rotation.x = Math.PI / 2; s.position.set(x, 0.6, sd * 1.8); tank.add(s); }
  }
  // lower hull + magenta nose plate
  tank.add(hull3(mirror([[-3.3, 0.5, 1.05], [2.8, 0.5, 1.05], [3.7, 0.95, 1.05], [3.7, 1.15, 1.05], [-3.4, 1.15, 1.05]]), SLATE));
  tank.add(hull3(mirror([[2.9, 0.62, 1.0], [3.72, 1.0, 1.0], [3.72, 1.18, 1.02], [3.0, 1.18, 1.02]]), MAG));
  // upper hull: wedge front deck, taller boxy rear
  tank.add(hull3(mirror([[-3.4, 1.15, 1.9], [3.55, 1.15, 1.9], [3.75, 1.3, 1.75], [2.2, 1.75, 1.55], [-0.2, 1.95, 1.65], [-3.35, 1.95, 1.7], [-3.45, 1.5, 1.9]]), OLIVE));
  // hull flank panels (magenta), rear half, both sides
  for (const sd of [-1, 1]) for (const x0 of [-3.1, -2.2, -1.3, -0.4]) tank.add(hull3(side([[x0, 1.25, 1.88], [x0 + 0.75, 1.25, 1.88], [x0 + 0.75, 1.85, 1.72], [x0, 1.85, 1.72], [x0, 1.25, 1.95], [x0 + 0.75, 1.25, 1.95], [x0 + 0.75, 1.85, 1.79], [x0, 1.85, 1.79]], sd), MAG));
  // front deck grilles, lamps, side stowage box
  for (const sd of [-1, 1]) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.45), GRILLE); g.position.set(1.9, 1.78, sd * 0.7); g.rotation.z = -0.17; tank.add(g);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.25), LAMP); l.position.set(3.72, 1.28, sd * 1.35); tank.add(l);
    const bx = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.12), OLIVE_D); bx.position.set(0.55, 1.55, sd * 1.78); tank.add(bx); }
  // folded stabiliser spades at the rear
  for (const sd of [-1, 1]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.7), SLATE); sp.position.set(-3.55, 1.15, sd * 0.85); sp.rotation.z = -0.25; tank.add(sp); }
  // turret: big angular box at the rear
  turret.add(hull3(mirror([[-1.6, 0, 1.35], [1.1, 0, 1.35], [1.7, 0.25, 1.0], [1.5, 1.0, 0.95], [0.6, 1.25, 1.2], [-1.6, 1.25, 1.25], [-1.85, 0.6, 1.35]]), OLIVE));
  for (const sd of [-1, 1]) for (const x0 of [-1.4, -0.45]) turret.add(hull3(side([[x0, 0.2, 1.33], [x0 + 0.75, 0.2, 1.33], [x0 + 0.75, 1.05, 1.21], [x0, 1.05, 1.21], [x0, 0.2, 1.4], [x0 + 0.75, 0.2, 1.4], [x0 + 0.75, 1.05, 1.28], [x0, 1.05, 1.28]], sd), MAG));
  turret.add(hull3(mirror([[-1.45, 1.24, 0.95], [0.45, 1.24, 0.95], [0.45, 1.3, 0.95], [-1.45, 1.3, 0.95]]), MAG)); // roof panel
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.24, 8), OLIVE_D); cup.position.set(-0.6, 1.4, 0.75); turret.add(cup);
  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.35, 10, 1, true), STEEL); hatch.position.set(0.9, 1.25, -0.6); turret.add(hatch);
  const an = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 4), STEEL); an.position.set(-1.5, 1.9, -0.9); turret.add(an);
  // howitzer: mantlet ring, long barrel raised ~22 degrees, fume extractor, muzzle brake
  const gun = new THREE.Group(); gun.position.set(1.55, 0.65, 0); gun.rotation.z = 0.38; turret.add(gun);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.5, 12), OLIVE_D); ring.rotation.z = -Math.PI / 2; ring.position.x = 0.1; gun.add(ring);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.4, 12), OLIVE); sleeve.rotation.z = -Math.PI / 2; sleeve.position.x = 0.95; gun.add(sleeve);
  const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 4.6, 12), OLIVE); brl.rotation.z = -Math.PI / 2; brl.position.x = 3.6; gun.add(brl);
  const fume = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.5, 12), OLIVE_D); fume.rotation.z = -Math.PI / 2; fume.position.x = 3.6; gun.add(fume);
  const mb = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 8), STEEL); mb.rotation.z = -Math.PI / 2; mb.position.x = 6.0; gun.add(mb);
  for (const sd of [-1, 1]) { const rec = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.0, 8), STEEL); rec.rotation.z = -Math.PI / 2; rec.position.set(0.9, 0.3, sd * 0.2); gun.add(rec); }
  turret.position.set(-1.35, 1.95, 0);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
