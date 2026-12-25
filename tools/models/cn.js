import { THREE, M, C, V, at, box, cyl, sph, hull3, rng, bar, lit } from './kit.js';
import { MAT, makeSoldier, rifle } from './soldier.js';
// Brinkline China faction, one file: cn.js?n=<unit>. Adapted from the US models: the same soldier skeleton and the same
// building blocks, in cool pine green (the US is warm olive), with rounder hulls, deep helmets and long coats.
// Faces +X, Y up, 1 unit ~ 1 m. Team parts use C.MAG / MAT.MAG like every other model.
const N = new URLSearchParams(location.search).get('n') || 'guard';
const SOLDIERS = ['runner', 'guard', 'lance', 'lance-crew', 'mortar', 'mortar-crew', 'sapper'];
export const vehicle = !SOLDIERS.includes(N) && N !== 'hornet' && N !== 'trench'; // mud on the lower hull
const G = M(0x566b5c), GL = M(0x6a8070), GD = M(0x3b4b41), SL = M(0x363d3c), CANVAS = M(0x7b8468, { r: 1 }), TRACK = M(0x37393b, { r: 0.85, m: 0.2 }), GRILLE = M(0x1b1d1d, { r: 0.9 }),
  TYRE = M(0x292a2b, { r: 0.95 }), RIM = M(0x4c5452, { r: 0.6, m: 0.3 }), RED = M(0x9c3a2c), LAMP = M(0xe0dcc0, { r: 0.3 }), WOOD = M(0x86623c), EARTH = M(0x8f744c, { r: 1 });
const { STEEL, STEEL_D, DARK, GLASS, MAG } = C;
const mir = pts => pts.flatMap(([x, y, z]) => [[x, y, z], [x, y, -z]]);
const flank = (pts, sd) => pts.map(([x, y, z]) => [x, y, sd * z]);
const xc = (r1, r2, len, x, y, z, m, seg = 12) => { const c = cyl(r1, r2, len, seg, m); c.rotation.z = -Math.PI / 2; return at(c, x, y, z); }; // cylinder along +X (r1 = front)
const zc = (r, len, x, y, z, m, seg = 14) => { const c = cyl(r, r, len, seg, m); c.rotation.x = Math.PI / 2; return at(c, x, y, z); };

// ---------- infantry ----------
function flash(g, x, y = 0, s = 0.16) { const f = new THREE.Mesh(new THREE.OctahedronGeometry(s), MAT.FLASH); f.position.set(x, y, 0); f.visible = false; f.name = 'flash'; g.add(f); }
const showFlash = w => w.traverse(o => { if (o.name.startsWith('flash')) o.visible = true; });
function brim(J) { // deep modern helmet: ear guards, goggles pushed up, a small peak
  for (const s of [-1, 1]) J.head.add(at(box(0.2, 0.17, 0.05, MAT.MAG), -0.03, 0.2, s * 0.175), at(box(0.1, 0.09, 0.05, MAT.STEEL), 0, 0.16, s * 0.205));
  J.head.add(at(box(0.08, 0.17, 0.3, MAT.MAG), -0.17, 0.19, 0), at(box(0.1, 0.03, 0.28, MAT.MAG), 0.19, 0.27, 0), at(box(0.05, 0.08, 0.25, MAT.VISOR), 0.15, 0.35, 0));
}
function coat(J) { // long coat: two flared skirts split at the front
  for (const s of [-1, 1]) J.torso.add(hull3([[0.2, 0, s * 0.03], [-0.21, 0, s * 0.03], [0.2, 0, s * 0.28], [-0.21, 0, s * 0.28], [0.27, -0.56, s * 0.08], [-0.3, -0.56, s * 0.02], [0.24, -0.56, s * 0.36], [-0.3, -0.56, s * 0.36]], MAT.SUIT));
  J.torso.add(at(box(0.42, 0.09, 0.56, MAT.BOOT), 0, 0.04, 0));
}
const drop = (J, joint, test) => { for (const o of [...J[joint].children]) if (o.isMesh && test(o)) J[joint].remove(o); };
function smg() { const g = rifle(); g.scale.set(0.78, 0.9, 1); const d = zc(0.1, 0.07, 0.14, -0.13, 0, MAT.STEEL, 10); g.add(d); return g; }
function lanceTube() { // wire-guided missile launcher: on a tripod to fire, on the shoulder to walk
  const g = new THREE.Group(), tri = new THREE.Group();
  g.add(xc(0.17, 0.17, 1.7, 0.1, 0.1, 0, MAT.SUIT_D), xc(0.21, 0.19, 0.18, 0.95, 0.1, 0, MAT.STEEL), xc(0.19, 0.21, 0.18, -0.75, 0.1, 0, MAT.STEEL), xc(0.178, 0.178, 0.22, 0.45, 0.1, 0, MAT.MAG));
  g.add(at(box(0.36, 0.26, 0.18, MAT.STEEL), -0.1, 0.3, -0.24), at(box(0.04, 0.14, 0.12, MAT.VISOR), 0.1, 0.33, -0.24));
  for (const [x, z] of [[0.55, 0], [-0.4, 0.5], [-0.4, -0.5]]) tri.add(bar([0, 0, 0], [x, -0.86, z], 0.035, MAT.STEEL)); tri.add(at(cyl(0.07, 0.09, 0.16, 8, MAT.STEEL), 0, -0.02, 0)); g.add(tri);
  flash(g, 1.25, 0.1, 0.26);
  g.userData.place = (n, gun, R, body, t, w) => { const f = n === 'aim' || n === 'fire'; tri.visible = f;
    if (f) { gun.position.set(0.72, 0.88, 0.12); gun.rotation.set(0, 0, 0.03); R('shR', -0.1, 0, 1.0); R('elR', 0, 0, 0.7); R('shL', 0.1, 0, 1.0); R('elL', 0, 0, 0.7); if (n === 'fire') showFlash(w); }
    else { gun.position.set(-0.05, 1.5, -0.34); gun.rotation.set(0, 0, 0.18); R('shR', -0.2, 0, 0.7); R('elR', 0, 0, 1.6); } };
  return g;
}
function mortarTube() { // barrel, base plate and bipod to fire; barrel on the shoulder to walk
  const g = new THREE.Group(), rest = new THREE.Group(), tube = new THREE.Group(); g.add(tube, rest);
  tube.add(at(cyl(0.12, 0.13, 1.35, 12, MAT.STEEL), 0, 0.68, 0), at(cyl(0.145, 0.145, 0.1, 12, MAT.MAG), 0, 1.0, 0), at(cyl(0.15, 0.13, 0.1, 12, MAT.STEEL), 0, 1.35, 0), at(sph(0.13, MAT.STEEL), 0, 0.02, 0));
  rest.add(at(cyl(0.42, 0.46, 0.07, 12, MAT.SUIT_D), -0.02, 0, 0)); for (const z of [-0.38, 0.38]) rest.add(bar([0.42, 0.95, 0], [0.78, 0, z], 0.035, MAT.STEEL)); rest.add(bar([0.62, 0.45, -0.19], [0.62, 0.45, 0.19], 0.025, MAT.STEEL));
  const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.24), MAT.FLASH); f.position.y = 1.6; f.visible = false; f.name = 'flash'; tube.add(f);
  g.userData.place = (n, gun, R, body, t, w) => { const on = n === 'aim' || n === 'fire'; rest.visible = on; gun.rotation.set(0, 0, 0);
    if (on) { gun.position.set(0.7, 0.05, 0.1); tube.rotation.z = -0.42; tube.position.set(0, 0, 0); R('shR', -0.1, 0, 1.75); R('elR', 0, 0, 0.35); R('shL', 0.1, 0, 1.2); R('elL', 0, 0, 0.6); if (n === 'fire') showFlash(w); }
    else { gun.position.set(-0.55, 1.45, -0.34); tube.rotation.z = -1.35; R('shR', -0.2, 0, 0.7); R('elR', 0, 0, 1.6); } };
  return g;
}
function shell() { // a mortar bomb held in both hands
  const g = new THREE.Group(); g.add(xc(0.03, 0.11, 0.2, 0.26, 0, 0, MAT.STEEL, 8), xc(0.11, 0.09, 0.3, 0.02, 0, 0, MAT.SUIT_D, 8), xc(0.04, 0.04, 0.16, -0.2, 0, 0, MAT.STEEL, 6), xc(0.11, 0.11, 0.05, -0.28, 0, 0, MAT.STEEL, 6)); flash(g, 0, 0, 0.001);
  g.userData.place = (n, gun, R) => { const on = n === 'aim' || n === 'fire'; gun.position.set(0.48, on ? 0.92 : 1.18, 0); gun.rotation.set(0, 0, 0.9); R('shR', 0.25, 0, 0.75); R('elR', 0, 0, 0.8); R('shL', -0.25, 0, 0.75); R('elL', 0, 0, 0.8); };
  return g;
}
function shovel() {
  const g = new THREE.Group(); g.add(xc(0.028, 0.028, 1.15, 0, 0, 0, WOOD, 6)); const b = hull3([[0.55, 0.02, -0.15], [0.55, 0.02, 0.15], [0.86, 0.02, -0.14], [0.86, 0.02, 0.14], [0.98, 0, 0], [0.55, -0.03, -0.15], [0.55, -0.03, 0.15], [0.9, -0.03, 0]], MAT.STEEL); g.add(b); g.add(at(box(0.05, 0.05, 0.22, WOOD), -0.58, 0, 0)); flash(g, 0, 0, 0.001);
  g.userData.place = (n, gun, R) => { if (n === 'aim' || n === 'fire') { gun.position.set(0.62, 0.62, -0.05); gun.rotation.set(0, 0, n === 'fire' ? -0.9 : -0.65); R('shR', -0.2, 0, 0.7); R('elR', 0, 0, 0.6); R('shL', 0.2, 0, 1.0); R('elL', 0, 0, 0.3); R('torso', 0, 0, -0.35); }
    else { gun.position.set(0.34, 1.28, -0.02); gun.rotation.set(0.9, 0, 0.75); } };
  return g;
}
const crewPack = J => { drop(J, 'torso', o => o.position.x < -0.25); };
const KIT = {
  runner: [smg, J => { crewPack(J); drop(J, 'shR', o => o.material === MAT.MAG); drop(J, 'shL', o => o.material === MAT.MAG); // light: cap, scarf, bare forearms
    J.head.add(at(box(0.18, 0.03, 0.26, MAT.MAG), 0.2, 0.25, 0)); J.head.children.forEach(o => { if (o.material === MAT.MAG && o.geometry.type === 'SphereGeometry') o.scale.set(1.0, 0.62, 1.0); if (o.material === MAT.VISOR) o.visible = false; });
    J.torso.add(at(cyl(0.17, 0.22, 0.13, 8, MAT.MAG), 0.02, 0.6, 0)); const sash = box(0.44, 0.1, 0.72, MAT.SUIT_D); sash.rotation.x = 0.75; J.torso.add(at(sash, 0, 0.32, 0)); for (const k of ['elR', 'elL']) J[k].children[0].material = MAT.SKIN; J.torso.add(at(box(0.16, 0.24, 0.3, MAT.SUIT_D), -0.24, 0.25, 0)); }],
  guard: [rifle, J => { brim(J); coat(J); const roll = zc(0.09, 0.5, -0.3, 0.68, 0, MAT.SUIT_D, 8); J.torso.add(roll); }],
  lance: [lanceTube, J => { brim(J); }],
  'lance-crew': [rifle, J => { brim(J); const t = new THREE.Group(); t.add(at(cyl(0.13, 0.13, 1.15, 10, MAT.SUIT_D), 0, 0, 0), at(cyl(0.145, 0.145, 0.1, 10, MAT.STEEL), 0, 0.57, 0), at(cyl(0.137, 0.137, 0.16, 10, MAT.MAG), 0, 0.25, 0)); t.rotation.x = 0.5; J.torso.add(at(t, -0.5, 0.5, 0)); }],
  mortar: [mortarTube, J => { brim(J); crewPack(J); }],
  'mortar-crew': [shell, J => { brim(J); for (const z of [-0.13, 0, 0.13]) J.torso.add(at(cyl(0.065, 0.065, 0.5, 8, MAT.SUIT), -0.47, 0.42, z)); }],
  sapper: [shovel, J => { brim(J); J.head.add(at(box(0.05, 0.09, 0.24, MAT.VISOR), 0.17, 0.31, 0)); for (let i = 0; i < 3; i++) { const p = box(0.07, 0.95, 0.12, WOOD); p.rotation.x = 0.12 * (i - 1); J.torso.add(at(p, -0.48, 0.5, -0.14 + i * 0.14)); } for (const z of [-0.2, 0.2]) J.torso.add(at(box(0.12, 0.15, 0.15, MAT.SUIT_D), 0.2, 0.02, z)); }],
};

// ---------- vehicle parts ----------
function track(g, cx, z, L, R, w, wheels) {
  const s = new THREE.Shape(); s.absarc(L, R, R, -Math.PI / 2, Math.PI / 2, false); s.absarc(-L, R, R, Math.PI / 2, Math.PI * 1.5, false);
  const tg = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 6 }); tg.translate(cx, 0.02, -w / 2); g.add(at(new THREE.Mesh(tg, TRACK), 0, 0, z));
  const n = Math.round(2 * L / 0.26); for (let i = 0; i <= n; i++) g.add(at(box(0.1, 0.05, w + 0.02, GRILLE), cx - L + i * 0.26, 2 * R + 0.03, z));
  const o = z + Math.sign(z) * w / 2; for (let i = 0; i < wheels; i++) { const x = cx - L + 0.25 + i * (2 * L - 0.5) / (wheels - 1); g.add(zc(R * 0.72, 0.18, x, R * 0.8, o, GL), zc(R * 0.2, 0.24, x, R * 0.8, o, STEEL, 8)); }
}
function wheel(g, x, z, r, w) { g.add(zc(r, w, x, r, z, TYRE, 16), zc(r * 0.58, w + 0.03, x, r, z, RIM, 12), zc(r * 0.2, w + 0.1, x, r, z, STEEL, 8)); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5, l = box(r * 0.2, 0.06, w + 0.02, GRILLE); l.rotation.z = a + Math.PI / 2; g.add(at(l, x + Math.cos(a) * r, r + Math.sin(a) * r, z)); } }
const aerial = (g, x, y, z, h) => g.add(at(cyl(0.018, 0.018, h, 4, STEEL), x, y + h / 2, z));
function cab(g, x, w = 1.2) { // blunt truck cab, front at x + 1.0
  g.add(hull3(mir([[x - 0.9, 0.95, w], [x + 0.95, 0.95, w], [x + 1.05, 1.5, w], [x + 0.75, 2.55, w * 0.88], [x - 0.9, 2.6, w * 0.9], [x - 0.9, 1.6, w]]), G));
  g.add(hull3(mir([[x + 0.98, 1.7, w * 0.86], [x + 0.78, 2.4, w * 0.78], [x + 1.04, 1.7, w * 0.86], [x + 0.84, 2.4, w * 0.78]]), GLASS)); g.add(at(box(0.08, 0.7, 0.07, G), x + 0.94, 2.05, 0));
  for (const s of [-1, 1]) { g.add(at(box(0.75, 0.5, 0.05, GLASS), x + 0.2, 2.08, s * w * 0.95), at(box(1.0, 0.42, 0.05, MAG), x + 0.05, 1.45, s * (w + 0.02)), at(box(0.06, 0.16, 0.3, LAMP), x + 1.05, 1.2, s * w * 0.72), at(box(0.1, 0.34, 0.16, DARK), x + 0.85, 2.15, s * (w + 0.18))); }
  g.add(at(box(0.14, 0.26, w * 2.1, SL), x + 1.1, 0.85, 0), at(box(0.05, 0.32, w * 0.9, GRILLE), x + 1.05, 1.25, 0), at(box(0.9, 0.06, w * 1.3, MAG), x - 0.25, 2.62, 0));
}
const BUILD = {
  ox(t) { // troop truck: cab, open bed with benches, half a canvas cover
    for (const s of [-1, 1]) for (const x of [2.75, -1.45, -2.85]) wheel(t, x, s * 1.12, 0.62, 0.5);
    t.add(at(box(7.4, 0.3, 1.5, SL), -0.2, 0.92, 0)); cab(t, 2.55);
    t.add(at(box(5.2, 0.16, 2.7, GD), -1.45, 1.2, 0));
    for (const s of [-1, 1]) { for (let i = 0; i < 4; i++) t.add(at(box(1.22, 0.62, 0.1, i % 2 ? MAG : G), -3.4 + i * 1.3, 1.6, s * 1.32)); t.add(at(box(5.0, 0.12, 0.45, WOOD), -1.45, 1.68, s * 0.95), at(box(1.3, 0.35, 0.2, GD), 0.9, 0.95, s * 1.15)); }
    t.add(at(box(0.1, 0.62, 2.6, G), -4.02, 1.6, 0), at(box(0.12, 1.1, 2.6, GD), 1.15, 1.75, 0));
    const hoop = x => { const p = [[1.3, 1.85], [1.3, 2.6], [0.85, 3.1], [-0.85, 3.1], [-1.3, 2.6], [-1.3, 1.85]]; for (let i = 0; i < 5; i++) t.add(bar([x, p[i][1], p[i][0]], [x, p[i + 1][1], p[i + 1][0]], 0.045, STEEL)); };
    for (const x of [-3.9, -2.9, -1.9]) hoop(x);
    t.add(hull3(mir([[1.05, 2.0, 1.36], [1.05, 2.62, 1.36], [1.05, 3.17, 0.88], [-1.0, 2.0, 1.36], [-1.0, 2.62, 1.36], [-1.0, 3.17, 0.88]]), CANVAS)); // cover over the front half
    const R = rng(4); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const x = -3.4 + i * 0.75, m = R() > 2 ? G : MAT.SUIT; t.add(at(box(0.36, 0.55, 0.42, m), x, 2.0, s * 0.9), at(box(0.42, 0.22, 0.36, MAT.SUIT_D), x, 1.82, s * 0.6), at(sph(0.13, MAT.SKIN), x, 2.38, s * 0.88), at(cyl(0.17, 0.27, 0.16, 10, MAG), x, 2.5, s * 0.88), at(bar([x + 0.12, 1.7, s * 0.55], [x + 0.12, 2.75, s * 0.62], 0.03, DARK), x + 0.12, 2.2, s * 0.58)); }
    aerial(t, 1.6, 2.6, -0.9, 1.4);
  },
  mantis(t, u) { // light tank: short low hull, round flat turret, long thin gun
    for (const s of [-1, 1]) track(t, 0, s * 1.18, 2.05, 0.46, 0.56, 5);
    t.add(hull3(mir([[-2.4, 0.4, 0.9], [2.0, 0.4, 0.9], [2.65, 0.8, 0.95], [2.6, 1.0, 1.3], [-2.55, 1.0, 1.3], [-2.55, 0.7, 0.9]]), SL), hull3(mir([[-2.55, 0.95, 1.5], [2.35, 0.95, 1.5], [2.7, 1.02, 1.2], [1.1, 1.38, 1.15], [-2.4, 1.42, 1.2], [-2.6, 1.2, 1.4]]), G));
    for (const s of [-1, 1]) { for (const x of [-2.2, -0.75, 0.7]) t.add(hull3(flank([[x, 0.72, 1.5], [x + 1.35, 0.72, 1.5], [x + 1.35, 1.2, 1.42], [x, 1.2, 1.42], [x, 0.72, 1.58], [x + 1.35, 0.72, 1.58], [x + 1.35, 1.2, 1.5], [x, 1.2, 1.5]], s), MAG)); t.add(at(box(0.06, 0.12, 0.22, LAMP), 2.55, 1.08, s * 0.9)); }
    t.add(at(box(0.9, 0.05, 1.5, GRILLE), -1.8, 1.43, 0)); const ex = xc(0.13, 0.13, 0.7, -2.6, 1.2, 0.7, STEEL, 8); t.add(ex);
    const ring = (r, y, sx = 1) => Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6 + 0.26; return [Math.cos(a) * r * sx, y, Math.sin(a) * r]; });
    u.add(hull3([...ring(1.15, 0, 1.12), ...ring(1.22, 0.2, 1.12), ...ring(0.72, 0.55)], G), at(cyl(0.6, 0.72, 0.05, 12, MAG), 0, 0.57, 0), at(cyl(0.27, 0.3, 0.16, 10, GD), -0.35, 0.66, -0.3), at(box(0.3, 0.3, 0.34, SL), 0.25, 0.7, 0.35), at(box(0.04, 0.16, 0.22, GLASS), 0.42, 0.72, 0.35));
    u.add(at(box(0.5, 0.34, 0.5, SL), 1.2, 0.3, 0), xc(0.065, 0.085, 3.5, 3.0, 0.32, 0, STEEL, 10), xc(0.12, 0.12, 0.45, 2.9, 0.32, 0, GD, 10), xc(0.11, 0.11, 0.26, 4.7, 0.32, 0, STEEL, 8), at(box(0.5, 0.3, 1.3, GD), -1.25, 0.3, 0));
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const p = xc(0.07, 0.07, 0.26, 0.75, 0.42 - k * 0.02, s * (0.72 + k * 0.15), STEEL, 8); p.rotation.y = -s * 0.4; u.add(p); }
    aerial(u, -1.1, 0.4, 0.6, 1.3); u.position.set(-0.25, 1.42, 0);
  },
  porcupine(t, u) { // anti-air: eight wheels, a bristling block of missile tubes and a radar
    for (const s of [-1, 1]) for (const x of [-2.2, -0.95, 0.6, 1.85]) wheel(t, x, s * 1.18, 0.58, 0.44);
    t.add(hull3(mir([[-3.0, 0.6, 0.85], [2.6, 0.6, 0.85], [3.2, 1.0, 1.0], [3.2, 1.25, 1.2], [-3.1, 1.25, 1.25]]), SL), hull3(mir([[-3.1, 1.15, 1.38], [2.4, 1.15, 1.38], [3.25, 1.2, 1.1], [2.7, 1.72, 0.95], [1.9, 1.95, 1.0], [-3.0, 1.95, 1.1], [-3.15, 1.6, 1.35]]), G));
    for (const s of [-1, 1]) { t.add(hull3(flank([[-2.9, 1.3, 1.36], [1.6, 1.3, 1.36], [1.5, 1.68, 1.24], [-2.9, 1.68, 1.27], [-2.9, 1.3, 1.43], [1.6, 1.3, 1.43], [1.5, 1.68, 1.31], [-2.9, 1.68, 1.34]], s), MAG), at(box(0.06, 0.14, 0.24, LAMP), 3.18, 1.35, s * 0.85)); }
    t.add(hull3(mir([[2.78, 1.66, 0.7], [2.1, 1.9, 0.74], [2.84, 1.7, 0.7], [2.14, 1.98, 0.74]]), GLASS));
    u.add(at(cyl(0.8, 0.9, 0.28, 12, SL), 0, 0.14, 0), at(box(0.7, 0.9, 0.6, G), 0, 0.7, 0));
    for (const s of [-1, 1]) { const pod = new THREE.Group(); pod.position.set(0.1, 1.05, s * 0.86); pod.rotation.z = 0.62; u.add(pod); pod.add(at(box(1.7, 1.0, 1.0, G), 0, 0, 0), at(box(0.5, 1.04, 1.04, MAG), -0.45, 0, 0));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const y = -0.32 + i * 0.32, z = -0.32 + j * 0.32; pod.add(xc(0.13, 0.13, 0.12, 0.88, y, z, STEEL_D, 10), xc(0.02, 0.095, 0.5, 1.1, y, z, i + j === 2 ? RED : LAMP, 8)); } }
    const dish = new THREE.Group(); dish.position.set(-0.55, 1.75, 0); u.add(bar([-0.35, 0.8, 0], [-0.55, 1.75, 0], 0.08, STEEL)); dish.add(at(box(0.1, 0.62, 1.3, GD), 0, 0.3, 0), at(box(0.04, 0.5, 1.15, SL), 0.07, 0.3, 0)); dish.rotation.z = 0.15; u.add(dish);
    u.position.set(-0.9, 1.95, 0);
  },
  comet(t, u) { // rocket truck: Ox chassis, a rack of 24 rockets
    for (const s of [-1, 1]) for (const x of [2.9, 1.3, -1.6, -3.0]) wheel(t, x, s * 1.14, 0.62, 0.5);
    t.add(at(box(7.8, 0.32, 1.5, SL), -0.25, 0.92, 0)); cab(t, 2.75, 1.22); t.add(at(box(5.4, 0.2, 2.6, G), -1.6, 1.22, 0), at(box(0.7, 1.2, 2.3, GD), 1.35, 1.75, 0));
    for (const s of [-1, 1]) { t.add(at(box(2.0, 0.35, 0.1, MAG), -0.2, 1.4, s * 1.3), at(box(0.25, 0.9, 0.3, SL), -4.1, 0.75, s * 0.95), at(box(0.5, 0.1, 0.5, SL), -4.15, 0.3, s * 0.95), at(box(1.0, 0.4, 0.25, GD), -0.2, 0.95, s * 1.1)); }
    u.add(at(cyl(0.9, 1.0, 0.26, 14, SL), 0, 0.13, 0)); for (const s of [-1, 1]) u.add(hull3(flank([[-1.1, 0.2, 0.75], [0.7, 0.2, 0.75], [-0.7, 1.2, 0.75], [-0.2, 1.2, 0.75], [-1.1, 0.2, 0.9], [0.7, 0.2, 0.9], [-0.7, 1.2, 0.9], [-0.2, 1.2, 0.9]], s), GD));
    const p = new THREE.Group(); p.position.set(-0.4, 1.15, 0); p.rotation.z = 0.5; u.add(p); p.add(at(box(3.9, 0.12, 2.6, GD), 0.9, -0.08, 0), at(box(0.45, 1.5, 2.72, MAG), -0.1, 0.62, 0), at(box(0.3, 1.5, 2.72, G), 2.1, 0.62, 0));
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) { const y = 0.13 + i * 0.35, z = -1.05 + j * 0.42; p.add(xc(0.165, 0.165, 3.7, 0.95, y, z, i % 2 ? GL : G, 8), xc(0.13, 0.13, 0.05, 2.81, y, z, DARK, 8), xc(0.02, 0.1, 0.26, 2.92, y, z, RED, 8)); }
    aerial(t, 1.9, 2.6, 0.9, 1.5); u.position.set(-2.0, 1.32, 0);
  },
  super(t) { // Rocket field, the superweapon building: a walled earth yard with the Comet's racks set in two rows, a fire control post between
    const wall = (x, z, w, d) => t.add(hull3([[x - w / 2, 0, z - d / 2], [x + w / 2, 0, z - d / 2], [x - w / 2, 0, z + d / 2], [x + w / 2, 0, z + d / 2], [x - w * 0.36, 1.25, z - d * 0.36], [x + w * 0.36, 1.25, z - d * 0.36], [x - w * 0.36, 1.25, z + d * 0.36], [x + w * 0.36, 1.25, z + d * 0.36]], EARTH));
    t.add(at(box(13.4, 0.3, 13.4, EARTH), 0, 0.15, 0), at(box(12.0, 0.16, 12.0, SL), 0, 0.36, 0)); wall(-6.3, 0, 1.7, 14.2); for (const s of [-1, 1]) { wall(0, s * 6.3, 14.2, 1.7); wall(6.4, s * 4.7, 1.6, 4.6); for (let i = 0; i < 6; i++) t.add(at(box(1.5, 0.3, 0.7, i % 2 ? CANVAS : MAG), -5 + i * 2, 1.38, s * 6.3)); }
    for (const x of [-3.4, 1.9]) for (const s of [-1, 1]) { // a rack: legs, cradle, 5 x 4 tubes with red noses
      const z = s * 2.95; t.add(at(box(3.6, 0.35, 3.9, GD), x, 0.6, z), at(cyl(1.3, 1.5, 0.5, 16, SL), x, 1.0, z)); for (const q of [-1, 1]) t.add(hull3(flank([[-1.2, 1.1, 1.35], [1.1, 1.1, 1.35], [-1.1, 2.5, 1.35], [-0.5, 2.5, 1.35], [-1.2, 1.1, 1.6], [1.1, 1.1, 1.6], [-1.1, 2.5, 1.6], [-0.5, 2.5, 1.6]], q).map(([a, b, c]) => [a + x, b, c + z]), GD), bar([x + 1.3, 0.8, z + q * 1.2], [x + 0.9, 3.0, z + q * 1.2], 0.11, STEEL));
      const p = new THREE.Group(); p.position.set(x - 0.9, 2.2, z); p.rotation.z = 0.72; t.add(p); p.add(at(box(4.6, 0.16, 3.1, GD), 1.0, -0.12, 0), at(box(0.55, 2.0, 3.2, MAG), -0.4, 0.85, 0), at(box(0.4, 2.0, 3.2, MAG), 2.3, 0.85, 0));
      for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) { const y = 0.2 + i * 0.44, w = -1.2 + j * 0.6; p.add(xc(0.21, 0.21, 4.5, 1.1, y, w, i % 2 ? GL : G, 8), xc(0.17, 0.17, 0.05, 3.36, y, w, DARK, 8), xc(0.02, 0.15, 0.55, 3.62, y, w, RED, 8)); } }
    t.add(at(box(2.0, 1.9, 1.7, G), 4.9, 1.4, 0), at(box(2.3, 0.25, 2.0, MAG), 4.9, 2.45, 0), at(box(0.06, 0.5, 1.2, GLASS), 5.92, 1.7, 0), at(box(0.12, 1.0, 1.6, GD), 4.6, 3.9, 0), at(box(0.05, 0.85, 1.4, SL), 4.68, 3.9, 0), bar([4.6, 2.5, 0], [4.6, 3.6, 0], 0.09, STEEL)); // fire control
    for (const [x, z] of [[-0.8, -0.5], [-0.8, 0.5], [-1.9, 0]]) { t.add(at(box(0.9, 0.55, 0.8, WOOD), x, 0.72, z)); } for (const k of [-0.35, 0, 0.35]) t.add(xc(0.02, 0.12, 0.4, 0.95, 1.1, k, RED, 8), xc(0.13, 0.13, 1.8, -0.15, 1.1, k, GL, 8)); // spare rockets
    t.add(bar([-5.6, 1.2, -5.6], [-5.6, 6.6, -5.6], 0.08, STEEL), at(box(1.9, 1.1, 0.05, MAG), -4.6, 6.0, -5.6));
  },
  hornet(t) { // attack drone, one of six: X frame, four rotors, a warhead in the nose
    const DISC = M(0x30343a, { r: 0.8 }); DISC.transparent = true; DISC.opacity = 0.25; DISC.depthWrite = false;
    t.add(hull3(mir([[1.25, 0.5, 0.06], [0.75, 0.3, 0.26], [-0.9, 0.32, 0.24], [-1.1, 0.6, 0.12], [-0.6, 0.86, 0.18], [0.5, 0.8, 0.2]]), G), hull3(mir([[0.3, 0.84, 0.13], [-0.75, 0.84, 0.15], [0.3, 0.9, 0.11], [-0.75, 0.92, 0.12]]), MAG), at(sph(0.17, GLASS), 0.9, 0.36, 0), xc(0.02, 0.15, 0.4, 1.35, 0.52, 0, RED, 8));
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const X = x * 0.95, Z = z * 1.05; t.add(bar([x * 0.3, 0.62, z * 0.12], [X, 0.72, Z], 0.075, x > 0 ? MAG : SL), at(cyl(0.12, 0.14, 0.26, 8, STEEL), X, 0.78, Z), at(cyl(0.72, 0.72, 0.02, 24, DISC), X, 0.95, Z)); for (const a of [0.5, 0.5 + Math.PI / 2]) { const b = box(1.4, 0.03, 0.1, DARK); b.rotation.y = a + x * z; t.add(at(b, X, 0.95, Z)); } }
    for (const s of [-1, 1]) t.add(hull3(flank([[-0.95, 0.7, 0.08], [-1.35, 1.2, 0.26], [-1.55, 1.2, 0.26], [-1.15, 0.6, 0.08], [-1.35, 1.2, 0.31], [-1.0, 0.7, 0.13]], s), MAG), bar([0.5, 0.35, s * 0.2], [0.55, 0.02, s * 0.34], 0.03, STEEL), bar([-0.6, 0.35, s * 0.2], [-0.65, 0.02, s * 0.34], 0.03, STEEL));
  },
  tortoise(t, u) { // super unit: a domed shell of overlapping plates on four track pods, firing slits all round
    for (const s of [-1, 1]) for (const x of [2.7, -2.8]) track(t, x, s * 2.55, 2.0, 0.7, 1.15, 4);
    t.add(hull3(mir([[-5.0, 0.6, 1.8], [4.4, 0.6, 1.8], [5.4, 1.1, 1.8], [5.4, 1.5, 2.2], [-5.4, 1.5, 2.2]]), SL));
    const ell = (r, y, n = 14, o = 0) => Array.from({ length: n }, (_, i) => { const a = (i + o) * 2 * Math.PI / n; return [Math.cos(a) * 5.7 * r, y, Math.sin(a) * 3.75 * r]; });
    t.add(hull3([...ell(1, 1.45, 28), ...ell(1.07, 1.72, 28)], GD), hull3([...ell(0.95, 1.7, 28), ...ell(0.93, 2.6, 28)], DARK)); // deck, then the dark firing slit
    const plates = (r0, y0, r1, y1, n, team) => { for (let i = 0; i < n; i++) { const a0 = (i + 0.03) * 2 * Math.PI / n, a1 = (i + 0.97) * 2 * Math.PI / n, am = (a0 + a1) / 2, P = (r, y, a, k = 1) => [Math.cos(a) * 5.7 * r * k, y, Math.sin(a) * 3.75 * r * k];
      t.add(hull3([a0, am, a1].flatMap(a => [P(r0, y0, a), P(r1, y1, a), P(r0, y0 - 0.14, a, 0.95), P(r1, y1 - 0.2, a, 0.93)]), team(i) ? MAG : i % 2 ? G : GL)); } };
    plates(0.99, 2.42, 0.8, 3.1, 14, i => i % 7 === 2 || i % 7 === 4 || i % 7 === 3 ); plates(0.84, 3.05, 0.58, 3.7, 12, () => false); plates(0.61, 3.67, 0.3, 4.1, 8, i => i % 2 === 0);
    t.add(hull3([...ell(0.8, 2.2, 20), ...ell(0.55, 3.4, 20), ...ell(0.3, 3.92, 20)], GD));
    for (let i = 0; i < 14; i++) { const a = (i + 0.5) * 2 * Math.PI / 14; if (Math.abs(Math.cos(a)) > 0.93) continue; const x = Math.cos(a) * 5.7, z = Math.sin(a) * 3.75; t.add(bar([x * 0.9, 2.05, z * 0.9], [x * 1.16, 2.02, z * 1.16], 0.075, STEEL_D, 6)); } // the squads inside
    t.add(hull3(mir([[4.6, 1.0, 1.35], [6.5, 1.05, 0.9], [6.9, 1.4, 0.75], [6.5, 1.95, 0.8], [4.8, 2.35, 1.3]]), G), hull3(mir([[6.62, 1.5, 0.66], [6.3, 1.98, 0.7], [6.74, 1.58, 0.66], [6.4, 2.06, 0.7]]), GLASS)); // the head
    for (const s of [-1, 1]) { t.add(at(box(0.1, 0.18, 0.3, LAMP), 6.72, 1.3, s * 0.55), at(cyl(0.18, 0.2, 0.9, 8, STEEL), -4.9, 2.6, s * 1.2), at(cyl(0.22, 0.22, 0.08, 8, GRILLE), -4.9, 3.08, s * 1.2)); }
    const ring = (r, y, n = 12) => Array.from({ length: n }, (_, i) => [Math.cos(i * 2 * Math.PI / n + 0.26) * r, y, Math.sin(i * 2 * Math.PI / n + 0.26) * r]);
    u.add(hull3([...ring(1.65, 0), ...ring(1.7, 0.45), ...ring(1.0, 1.05)], G), at(cyl(0.85, 1.0, 0.06, 12, MAG), 0, 1.08, 0), at(cyl(0.34, 0.38, 0.28, 8, GD), -0.35, 1.22, 0.3));
    for (const s of [-1, 1]) u.add(at(box(0.6, 0.62, 0.62, SL), 1.55, 0.5, s * 0.55), xc(0.27, 0.31, 2.5, 2.9, 0.52, s * 0.55, STEEL, 12), xc(0.36, 0.36, 0.45, 4.2, 0.52, s * 0.55, STEEL_D, 12), xc(0.24, 0.24, 0.04, 4.44, 0.52, s * 0.55, DARK, 12));
    aerial(u, -1.2, 0.6, -0.9, 1.9); u.position.set(-0.1, 4.0, 0);
  },
  trench(t) { // dug by Sappers: earth bank, sandbags, a timbered pit
    const R = rng(8); t.add(hull3([[-5, 0, -2.6], [5, 0, -2.6], [5, 0, 2.6], [-5, 0, 2.6], [-4.4, 0.55, -2.1], [4.4, 0.55, -2.1], [4.4, 0.55, 2.1], [-4.4, 0.55, 2.1]], EARTH), at(box(7.8, 0.06, 2.3, DARK), 0, 0.57, 0));
    for (let i = 0; i < 12; i++) t.add(at(box(0.5, 0.05, 2.1, i % 3 ? WOOD : M(0x6d4f30)), -3.6 + i * 0.655, 0.62, 0));
    const bag = (x, y, z, a) => { const b = sph(0.42, R() > 0.5 ? C.BAG : M(0xa99770, { r: 1 }), 8, 6); b.scale.set(1.25, 0.55, 0.75); b.rotation.y = a + (R() - 0.5) * 0.25; t.add(at(b, x, y, z)); };
    for (const s of [-1, 1]) { for (let r = 0; r < 3; r++) for (let i = 0; i < 9 - (r % 2); i++) bag(-3.9 + i * 0.97 + (r % 2) * 0.48, 0.72 + r * 0.38, s * 1.5, 0); for (let r = 0; r < 2; r++) for (let i = 0; i < 3 - r; i++) bag(s * 4.2, 0.72 + r * 0.38, -0.95 + i * 0.95 + r * 0.45, Math.PI / 2); }
    for (const x of [-3.6, -1.2, 1.2, 3.6]) for (const s of [-1, 1]) t.add(at(cyl(0.09, 0.09, 1.5, 6, WOOD), x, 1.2, s * 1.12));
    t.add(at(box(2.3, 0.1, 2.9, WOOD), -2.4, 1.95, 0), at(box(1.9, 0.06, 2.5, MAG), -2.4, 2.03, 0), bar([4.2, 0.6, -1.4], [4.2, 3.4, -1.4], 0.05, DARK), at(box(0.05, 0.55, 0.95, MAG), 4.2, 3.05, -0.9));
  },
};
let S;
export function build() {
  if (KIT[N]) { // the shared soldier, in China's colours
    MAT.SUIT.color.set(0x5d7466); MAT.SUIT_D.color.set(0x42554a); MAT.VEST.color.set(0x39433f); MAT.PACK.color.set(0x5b6654);
    S = makeSoldier(KIT[N][0](), { gear: KIT[N][1] }); return S;
  }
  MAT.SUIT.color.set(0x5d7466); MAT.SUIT_D.color.set(0x42554a);
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret); BUILD[N](tank, turret); lit(tank); return { tank, turret };
}
export function pose(n, t) { if (S) S.pose(n, t); }
