import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline Warden super-heavy tank. Look from Leonardo warden sheet 2 (stepped wedge hull, big angular turret with
// magenta panels, angled magenta skirt plates, smoke launchers), pushed to super-heavy: four separate track pods,
// twin main cannons, secondary gun turret on the rear deck, exhaust stacks. About 1.5x the tank. Faces +X, Y up.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.75, metalness: o.m ?? 0.1, flatShading: true });
const OLIVE = M(0x6e7150), OLIVE_L = M(0x7a7d5a), OLIVE_D = M(0x555a3e), SLATE = M(0x434845), TRACK = M(0x3a3c3e, { r: 0.85, m: 0.2 }),
  STEEL = M(0x3a3d40, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6, m: 0 }), GLASS = M(0x1a2228, { r: 0.2, m: 0.5 }), LAMP = M(0xd8b060, { r: 0.3 }), GRILLE = M(0x1d1f1f, { r: 0.9 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const mirror = pts => pts.flatMap(([x, y, z]) => [V(x, y, z), V(x, y, -z)]);
const side = (pts, sd) => pts.map(([x, y, z]) => V(x, y, sd * z));
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
function trackPod(g, cx, z, L, R, wheels) {
  const tr = new THREE.Shape(); tr.absarc(L, R, R, -Math.PI / 2, Math.PI / 2, false); tr.absarc(-L, R, R, Math.PI / 2, Math.PI * 1.5, false);
  const tg = new THREE.ExtrudeGeometry(tr, { depth: 1.0, bevelEnabled: false, curveSegments: 6 }); tg.translate(cx, 0.02, -0.5);
  const t = new THREE.Mesh(tg, TRACK); t.position.z = z; g.add(t);
  const n = Math.round(2 * L / 0.26); for (let i = 0; i <= n; i++) { const rb = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 1.02), GRILLE); rb.position.set(cx - L + i * 0.26, 2 * R + 0.02, z); g.add(rb); }
  const sd = Math.sign(z);
  for (let i = 0; i < wheels; i++) { const x = cx - L + 0.35 + i * (2 * L - 0.7) / (wheels - 1);
    const w = cyl(0.48, 0.48, 0.2, 14, OLIVE_L); w.rotation.x = Math.PI / 2; w.position.set(x, 0.52, z + sd * 0.52); g.add(w);
    const h = cyl(0.12, 0.12, 0.24, 8, STEEL); h.rotation.x = Math.PI / 2; h.position.copy(w.position); g.add(h); }
}
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  // four track pods: front and rear on each side, slightly staggered
  for (const sd of [-1, 1]) { trackPod(tank, 2.25, sd * 2.25, 1.75, 0.62, 4); trackPod(tank, -2.45, sd * 2.25, 1.75, 0.62, 4); }
  // pod linkage housings between front/rear pods
  for (const sd of [-1, 1]) { const lk = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), SLATE); lk.position.set(-0.1, 0.75, sd * 2.2); tank.add(lk); }
  // lower hull
  tank.add(hull3(mirror([[-4.6, 0.55, 1.6], [3.9, 0.55, 1.6], [4.9, 1.1, 1.7], [4.9, 1.45, 1.8], [-4.7, 1.45, 1.8], [-4.8, 0.9, 1.6]]), SLATE));
  // upper hull: stepped wedge, spans over all pods
  tank.add(hull3(mirror([[-4.7, 1.4, 2.85], [4.4, 1.4, 2.85], [5.0, 1.55, 2.4], [3.4, 2.15, 2.3], [-4.4, 2.4, 2.4], [-4.8, 1.9, 2.8]]), OLIVE));
  // angled magenta skirt plates over the pods (3 per side) + olive end caps
  for (const sd of [-1, 1]) {
    for (const x0 of [-3.9, -1.6, 0.7]) tank.add(hull3(side([[x0, 1.05, 2.95], [x0 + 2.1, 1.05, 2.95], [x0 + 2.25, 1.55, 3.0], [x0 + 2.0, 2.0, 2.65], [x0 + 0.1, 2.0, 2.65], [x0 - 0.15, 1.55, 3.0],
      [x0, 1.05, 3.15], [x0 + 2.1, 1.05, 3.15], [x0 + 2.25, 1.55, 3.18], [x0 + 2.0, 2.0, 2.85], [x0 + 0.1, 2.0, 2.85], [x0 - 0.15, 1.55, 3.18]], sd), MAG));
    tank.add(hull3(side([[3.0, 1.05, 2.95], [4.3, 1.1, 2.9], [4.5, 1.6, 2.7], [3.0, 1.95, 2.7], [3.0, 1.05, 3.12], [4.3, 1.1, 3.05], [4.5, 1.55, 2.85], [3.0, 1.95, 2.88]], sd), OLIVE_D));
  }
  // front lamps + glacis details, rear deck grilles, exhaust stacks
  for (const sd of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.3), LAMP); l.position.set(4.95, 1.5, sd * 1.9); tank.add(l);
    const ex = cyl(0.16, 0.18, 0.8, 8, STEEL); ex.position.set(-4.4, 2.7, sd * 2.0); tank.add(ex);
    const cap = cyl(0.2, 0.2, 0.08, 8, GRILLE); cap.position.set(-4.4, 3.12, sd * 2.0); tank.add(cap); }
  for (let i = 0; i < 3; i++) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 2.4), GRILLE); g.position.set(-4.3 + i * 0.5, 2.42, 0.9); g.scale.z = 0.5; tank.add(g); }
  // secondary gun turret on the rear deck (fixed, faces forward-left)
  const st = new THREE.Group(); st.position.set(-3.9, 2.38, -0.9); st.rotation.y = -0.3; tank.add(st);
  st.add(hull3(mirror([[-0.6, 0, 0.5], [0.4, 0, 0.5], [0.7, 0.2, 0.35], [0.5, 0.55, 0.35], [-0.6, 0.55, 0.45]]), OLIVE_D));
  const sg = cyl(0.06, 0.07, 1.4, 8, STEEL); sg.rotation.z = -Math.PI / 2; sg.position.set(1.3, 0.32, 0); st.add(sg);
  // main turret: huge flat angular turret with magenta side + roof panels
  turret.add(hull3(mirror([[-2.5, 0, 2.05], [1.6, 0, 2.05], [2.6, 0.25, 1.5], [2.4, 1.15, 1.35], [1.0, 1.4, 1.75], [-2.5, 1.4, 1.85], [-2.9, 0.7, 2.05]]), OLIVE));
  for (const sd of [-1, 1]) for (const x0 of [-2.3, -0.9]) turret.add(hull3(side([[x0, 0.15, 2.04], [x0 + 1.25, 0.15, 2.04], [x0 + 1.25, 1.25, 1.83], [x0, 1.25, 1.83], [x0, 0.15, 2.12], [x0 + 1.25, 0.15, 2.12], [x0 + 1.25, 1.25, 1.91], [x0, 1.25, 1.91]], sd), MAG));
  turret.add(hull3(mirror([[-2.3, 1.39, 1.4], [0.6, 1.39, 1.4], [0.6, 1.46, 1.4], [-2.3, 1.46, 1.4]]), MAG));
  // smoke launchers, cupola, sight, antennas
  for (const sd of [-1, 1]) for (let k = 0; k < 4; k++) { const s = cyl(0.1, 0.1, 0.35, 8, STEEL); s.rotation.z = -Math.PI / 2 + 0.4; s.position.set(1.6, 1.45, sd * (0.9 + k * 0.22)); turret.add(s); }
  const cup = cyl(0.42, 0.46, 0.3, 8, OLIVE_D); cup.position.set(-1.0, 1.55, 0.9); turret.add(cup);
  const sb = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.35, 0.45), OLIVE_D); sb.position.set(0.3, 1.6, -0.95); turret.add(sb);
  const ln = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.32), GLASS); ln.position.set(0.62, 1.6, -0.95); turret.add(ln);
  for (const z of [-1.4, 1.5]) { const an = cyl(0.018, 0.018, 1.8, 4, STEEL); an.position.set(-2.4, 2.3, z); turret.add(an); }
  // twin main cannons
  for (const sd of [-1, 1]) {
    const mant = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.7), SLATE); mant.position.set(2.65, 0.65, sd * 0.62); turret.add(mant);
    const sl = cyl(0.24, 0.24, 1.0, 12, STEEL); sl.rotation.z = -Math.PI / 2; sl.position.set(3.3, 0.68, sd * 0.62); turret.add(sl);
    const br = cyl(0.14, 0.17, 4.4, 12, STEEL); br.rotation.z = -Math.PI / 2; br.position.set(5.2, 0.68, sd * 0.62); turret.add(br);
    const fe = cyl(0.21, 0.21, 0.5, 12, OLIVE_D); fe.rotation.z = -Math.PI / 2; fe.position.set(4.9, 0.68, sd * 0.62); turret.add(fe);
    const mb = cyl(0.24, 0.24, 0.5, 8, STEEL); mb.rotation.z = -Math.PI / 2; mb.position.set(7.35, 0.68, sd * 0.62); turret.add(mb);
  }
  turret.position.set(0.4, 2.3, 0);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
