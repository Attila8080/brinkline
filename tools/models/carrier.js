import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline Carrier (air super-unit), from Leonardo carrier sheet 2: flat angular flying-wing hull, lift fans set into
// the deck, magenta outer wing panels, small command tower, big ducted fans at the rear. About 2.2x the Warden's length.
// Faces +X, Y up, 1 unit ~ 1 m.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.75, metalness: o.m ?? 0.1, flatShading: true, transparent: !!o.t, opacity: o.t ?? 1, depthWrite: !o.t });
const OLIVE = M(0x6e7150), OLIVE_L = M(0x7a7d5a), OLIVE_D = M(0x555a3e), SLATE = M(0x434845), DECK = M(0x3c403f, { r: 0.9 }), STEEL = M(0x2f3235, { r: 0.4, m: 0.6 }),
  MAG = M(0xff00ff, { r: 0.6, m: 0 }), GLASS = M(0x24323a, { r: 0.15, m: 0.6 }), GRILLE = M(0x1d1f1f, { r: 0.9 }), MARK = M(0xb9b9a8, { r: 0.8 }), DISC = M(0x30343a, { r: 0.8, t: 0.3 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const mirror = pts => pts.flatMap(([x, y, z]) => [V(x, y, z), V(x, y, -z)]);
const side = (pts, sd) => pts.map(([x, y, z]) => V(x, y, sd * z));
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
function fan(g, x, y, z, r, axis) { // ducted fan: ring + hub + blades + blur
  const f = new THREE.Group(); f.position.set(x, y, z); if (axis === 'x') f.rotation.z = Math.PI / 2; g.add(f);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.18, 6, 20), SLATE); ring.rotation.x = Math.PI / 2; f.add(ring);
  const hub = cyl(r * 0.22, r * 0.22, r * 0.5, 10, STEEL); f.add(hub);
  for (let k = 0; k < 6; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(r * 1.9, 0.05, r * 0.22), GRILLE); b.rotation.y = k * Math.PI / 6; f.add(b); }
  const d = cyl(r, r, 0.04, 24, DISC); d.position.y = 0.05; f.add(d);
  return f;
}
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  // main hull: flat angular flying wing, keel below
  tank.add(hull3(mirror([[13.5, 2.0, 0.6], [6.0, 2.3, 7.5], [-8.5, 2.3, 7.0], [-11.5, 2.2, 5.0], [-11.5, 3.1, 4.6], [-8.0, 3.3, 6.5], [6.0, 3.3, 7.0], [13.0, 2.7, 0.6]]), OLIVE));
  tank.add(hull3(mirror([[11.5, 2.1, 0.5], [3.0, 0.6, 3.5], [-9.0, 0.7, 3.2], [-11.0, 2.2, 4.0], [5.0, 2.2, 6.0]]), SLATE));
  // magenta outer wing panels (both sides, front and rear sections)
  for (const sd of [-1, 1]) {
    tank.add(hull3(side([[10.5, 3.0, 2.2], [5.8, 3.33, 6.9], [1.5, 3.33, 7.0], [3.5, 3.33, 4.3], [10.5, 3.07, 2.2], [5.8, 3.4, 6.9], [1.5, 3.4, 7.0], [3.5, 3.4, 4.3]], sd), MAG));
    tank.add(hull3(side([[-3.5, 3.33, 4.6], [-3.5, 3.33, 6.85], [-8.0, 3.33, 6.45], [-10.8, 3.15, 4.7], [-3.5, 3.4, 4.6], [-3.5, 3.4, 6.85], [-8.0, 3.4, 6.45], [-10.8, 3.22, 4.7]], sd), MAG));
  }
  // raised central flight deck with runway marks
  tank.add(hull3(mirror([[11.0, 3.0, 1.2], [8.0, 3.3, 2.6], [-10.0, 3.3, 2.6], [-10.5, 3.2, 2.4], [-10.0, 3.75, 2.4], [8.0, 3.75, 2.4], [10.5, 3.4, 1.1]]), DECK));
  for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.03, 0.14), MARK); m.position.set(-8.5 + i * 2.0, 3.77, 0); tank.add(m); }
  for (const sd of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(17.5, 0.03, 0.08), MARK); m.position.set(-0.8, 3.77, sd * 2.1); tank.add(m); }
  // missile cells near the nose (left of the deck)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.55), GRILLE); c.position.set(5.0 + i * 0.75, 3.36, -3.2 - j * 0.75); tank.add(c); }
  // command tower on the right side of the deck
  const tw = new THREE.Group(); tw.position.set(-1.5, 3.3, 3.6); tank.add(tw);
  tw.add(hull3(mirror([[-1.8, 0, 1.1], [1.6, 0, 1.1], [2.1, 0.3, 0.7], [1.4, 2.2, 0.7], [-1.6, 2.2, 0.8]]), OLIVE_L));
  tw.add(hull3(mirror([[-1.2, 2.2, 0.85], [1.5, 2.2, 0.85], [1.8, 2.6, 0.95], [1.4, 3.0, 0.7], [-1.2, 3.0, 0.7]]), OLIVE_D));
  const win = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 1.5), GLASS); win.position.set(1.75, 2.65, 0); tw.add(win);
  const mast = cyl(0.06, 0.06, 2.2, 4, STEEL); mast.position.set(0, 4.1, 0); tw.add(mast);
  const dish = cyl(0.5, 0.1, 0.2, 10, SLATE); dish.position.set(-0.6, 3.25, 0); tw.add(dish);
  // four lift fans set into the wings, magenta collars on top
  for (const [x, z] of [[5.5, 4.9], [5.5, -4.9], [-6.5, 4.6], [-6.5, -4.6]]) {
    fan(tank, x, 3.4, z, 1.3);
    const col = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.14, 4, 24), MAG); col.rotation.x = Math.PI / 2; col.position.set(x, 3.42, z); tank.add(col);
  }
  // two big rear ducted thrust fans in pods
  for (const sd of [-1, 1]) { const pod = cyl(1.6, 1.6, 2.4, 16, OLIVE_D); pod.rotation.z = Math.PI / 2; pod.position.set(-11.2, 2.4, sd * 3.0); tank.add(pod);
    fan(tank, -12.45, 2.4, sd * 3.0, 1.35, 'x'); }
  // drone bays underneath + nose sensor
  for (const sd of [-1, 1]) for (const x of [-4, 0, 4]) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.25, 1.0), GRILLE); b.position.set(x, 0.78, sd * 1.6); tank.add(b); }
  const sn = cyl(0.35, 0.35, 0.3, 10, GLASS); sn.position.set(12.0, 1.95, 0); tank.add(sn);
  // missile launcher on the forward deck = the aiming part
  turret.add(hull3(mirror([[-0.8, 0, 0.7], [0.8, 0, 0.7], [0.9, 0.3, 0.6], [0.7, 0.9, 0.6], [-0.8, 0.9, 0.65]]), OLIVE_D));
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) { const t = cyl(0.12, 0.12, 0.05, 8, GRILLE); t.rotation.z = Math.PI / 2; t.position.set(0.92, 0.25 + i * 0.35, -0.35 + j * 0.35); turret.add(t); }
  turret.position.set(8.2, 3.75, 0);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = !o.material.transparent; o.receiveShadow = true; } });
  return { tank, turret };
}
