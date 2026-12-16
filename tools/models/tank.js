import * as THREE from 'three';
// Brinkline tank, built from Leonardo sheet 2 (low wedge hull, magenta sloped side skirts, low angular turret).
// Units: 1 = ~1 m. Tank faces +X. Y up. Z = world y.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.75, metalness: o.m ?? 0.1, flatShading: true });
const OLIVE = M(0x6b6e45), OLIVE_D = M(0x4f5236), SLATE = M(0x3f4441), TRACK = M(0x3a3c3e, { r: 0.85, m: 0.2 }),
  WHEEL = M(0x5c605e, { r: 0.6, m: 0.3 }), STEEL = M(0x3a3d40, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6, m: 0 }),
  GLASS = M(0x1a2228, { r: 0.2, m: 0.5 }), GRILLE = M(0x1d1f1f, { r: 0.9 });
function extrudeSide(pts, depth, mat) { // profile in X (len) / Y (height), extruded along Z, centred
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2);
  return new THREE.Mesh(g, mat);
}
function extrudeX(pts, len, mat, x0 = 0) { // cross-section in Z/Y, extruded along X
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
  g.rotateY(Math.PI / 2); g.translate(x0, 0, 0);
  const m = new THREE.Mesh(g, mat); m.scale.z = -1; return m;
}
export function build() {
  const tank = new THREE.Group(), hull = new THREE.Group(), turret = new THREE.Group();
  tank.add(hull, turret);
  // lower hull between tracks
  hull.add(extrudeSide([[-3.0, 0.45], [2.55, 0.45], [3.15, 0.95], [3.15, 1.15], [-3.05, 1.15], [-3.15, 0.8]], 2.0, SLATE));
  // tracks + wheels, both sides
  for (const sd of [-1, 1]) {
    const tr = new THREE.Shape(); const L = 2.75, R = 0.55;
    tr.absarc(L, R, R, -Math.PI / 2, Math.PI / 2, false); tr.absarc(-L, R, R, Math.PI / 2, Math.PI * 1.5, false);
    const tg = new THREE.ExtrudeGeometry(tr, { depth: 0.72, bevelEnabled: false, curveSegments: 6 }); tg.translate(0, 0.02, -0.36);
    const t = new THREE.Mesh(tg, TRACK); t.position.z = sd * 1.42; hull.add(t);
    // track tread ribs on top run
    for (let i = 0; i < 22; i++) { const rb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.74), GRILLE); rb.position.set(-2.65 + i * 0.252, 1.14, sd * 1.42); hull.add(rb); }
    for (const [cx, a0] of [[2.75, -Math.PI / 2], [-2.75, Math.PI / 2]]) for (let k = 0; k <= 6; k++) { const a = a0 + k * Math.PI / 6; const rb = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.74), GRILLE); rb.position.set(cx + Math.cos(a) * 0.56, 0.57 + Math.sin(a) * 0.56, sd * 1.42); rb.rotation.z = a; hull.add(rb); }
    for (let i = 0; i < 7; i++) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 12), WHEEL); w.rotation.x = Math.PI / 2; w.position.set(-2.4 + i * 0.8, 0.42, sd * 1.8); hull.add(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.24, 8), STEEL); hub.rotation.x = Math.PI / 2; hub.position.copy(w.position); hull.add(hub); }
    const spr = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 10), STEEL); spr.rotation.x = Math.PI / 2; spr.position.set(2.75, 0.62, sd * 1.8); hull.add(spr);
  }
  // upper deck (olive), spans over the tracks, wedge front
  hull.add(extrudeSide([[-3.1, 1.15], [3.25, 1.15], [3.45, 1.25], [2.2, 1.62], [-2.95, 1.62], [-3.15, 1.45]], 2.5, OLIVE));
  // magenta sloped side skirts (team colour), sloping out and down from the deck edge over the tracks
  for (const sd of [-1, 1]) {
    const sk = extrudeX([[0, 0], [0.75, -0.42], [0.75, -0.62], [0, -0.3]], 5.2, MAG, -2.6);
    sk.position.set(0, 1.62, sd * 1.25); if (sd < 0) { sk.scale.z = 1; } hull.add(sk);
    // olive front fender cap (olive, keeps magenta to the flanks like the sheet)
    const cap = extrudeX([[0, 0], [0.75, -0.42], [0.75, -0.62], [0, -0.3]], 0.75, OLIVE_D, 2.6);
    cap.position.copy(sk.position); cap.scale.z = sk.scale.z; hull.add(cap);
    const rear = extrudeX([[0, 0], [0.75, -0.42], [0.75, -0.62], [0, -0.3]], 0.45, OLIVE_D, -3.05);
    rear.position.copy(sk.position); rear.scale.z = sk.scale.z; hull.add(rear);
  }
  // magenta glacis stripe on the front slope
  const gl = extrudeSide([[2.35, 1.585], [2.95, 1.36], [3.0, 1.38], [2.4, 1.605]], 2.3, MAG); hull.add(gl);
  // rear engine deck grilles + exhausts
  for (let i = 0; i < 2; i++) { const gr = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.8), GRILLE); gr.position.set(-2.35 + i * 1.0, 1.65, 0); hull.add(gr); }
  for (const sd of [-1, 1]) { const ex = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.35), STEEL); ex.position.set(-2.9, 1.55, sd * 0.75); hull.add(ex);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.2), GLASS); hl.position.set(3.2, 1.3, sd * 1.0); hull.add(hl); }
  // driver hatch
  const dh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.6), OLIVE_D); dh.position.set(1.7, 1.66, -0.5); hull.add(dh);
  // turret: low angular hex, pointed nose, sits slightly behind centre
  const ts = new THREE.Shape([[-1.35, -0.95], [0.55, -0.95], [1.35, -0.45], [1.35, 0.45], [0.55, 0.95], [-1.35, 0.95], [-1.55, 0.6], [-1.55, -0.6]].map(([a, b]) => new THREE.Vector2(a, b)));
  const tg = new THREE.ExtrudeGeometry(ts, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.12, bevelSegments: 1 });
  tg.rotateX(-Math.PI / 2); const tb = new THREE.Mesh(tg, OLIVE); tb.position.y = 0.12; turret.add(tb);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 0.14, 16), SLATE); ring.position.y = 0.07; turret.add(ring);
  // commander cupola + hatch, sight box, antennas
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.2, 8), OLIVE_D); cup.position.set(-0.55, 0.68, -0.42); turret.add(cup);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.28, 0.4), OLIVE_D); sight.position.set(0.15, 0.7, 0.45); turret.add(sight);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.28), GLASS); lens.position.set(0.39, 0.7, 0.45); turret.add(lens);
  for (const z of [-0.6, 0.65]) { const an = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.3, 4), STEEL); an.position.set(-1.35, 1.2, z); turret.add(an); }
  // stowage box at turret rear (magenta stripe on top so team colour reads from above)
  const bin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.34, 1.5), OLIVE_D); bin.position.set(-1.7, 0.38, 0); turret.add(bin);
  // mantlet + gun with muzzle brake
  const mant = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.42, 0.6), SLATE); mant.position.set(1.5, 0.36, 0); turret.add(mant);
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 3.6, 10), STEEL); gun.rotation.z = -Math.PI / 2; gun.position.set(3.4, 0.38, 0); turret.add(gun);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.7, 10), STEEL); sleeve.rotation.z = -Math.PI / 2; sleeve.position.set(2.1, 0.38, 0); turret.add(sleeve);
  const mb = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.42, 8), STEEL); mb.rotation.z = -Math.PI / 2; mb.position.set(5.25, 0.38, 0); turret.add(mb);
  turret.position.set(-0.45, 1.62, 0);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, hull, turret };
}
