import { THREE, M, C, at, box, cyl, sph, hull3, rng, bar, lit } from './kit.js';
import { MAT, makeSoldier, rifle, launcher } from './soldier.js';
// Brinkline "the Ashen" (the invented terrorist side), one file: ash.js?n=<unit>. Adapted from the US models: the same
// soldier skeleton and building blocks, but everything is salvage: soot, rust and odd panels, hoods and dust masks.
// Faces +X, Y up, 1 unit ~ 1 m. Team parts use C.MAG / MAT.MAG like every other model.
const N = new URLSearchParams(location.search).get('n') || 'raider';
const SOLDIERS = ['raider', 'tube', 'tube-crew', 'rigger', 'saboteur'];
export const vehicle = !SOLDIERS.includes(N) && !['crow', 'trap', 'rigcrate'].includes(N); // mud on the lower hull
const RUST = M(0x8a4e30), SOOT = M(0x574a42), SOOT_D = M(0x3a332f), CREAM = M(0xb9a988), BLUE = M(0x5d7079), BARE = M(0x7d7a74, { r: 0.55, m: 0.45 }), GRILLE = M(0x1c1a19, { r: 0.9 }),
  TYRE = M(0x292827, { r: 0.95 }), RIM = M(0x6b5a4c, { r: 0.7, m: 0.2 }), TRACK = M(0x38342f, { r: 0.85, m: 0.2 }), DRUM = M(0xa8402a, { r: 0.6 }), DRUM2 = M(0x5a6a52, { r: 0.7 }), LAMP = M(0xe0dcc0, { r: 0.3 }), WOOD = M(0x86623c), WIRE = M(0xd9a92b, { r: 0.6 }), GLOW = M(0xff5a30, { e: 0xff3010 });
const { STEEL, STEEL_D, DARK, GLASS, MAG } = C;
const mir = pts => pts.flatMap(([x, y, z]) => [[x, y, z], [x, y, -z]]);
const xc = (r1, r2, len, x, y, z, m, seg = 12) => { const c = cyl(r1, r2, len, seg, m); c.rotation.z = -Math.PI / 2; return at(c, x, y, z); }; // cylinder along +X (r1 = front)
const zc = (r, len, x, y, z, m, seg = 14) => { const c = cyl(r, r, len, seg, m); c.rotation.x = Math.PI / 2; return at(c, x, y, z); };
const rot = (m, x = 0, y = 0, z = 0) => { m.rotation.set(x, y, z); return m; };

// ---------- infantry ----------
const drop = (J, joint, test) => { for (const o of [...J[joint].children]) if (o.isMesh && test(o)) J[joint].remove(o); };
function hood(J) { // team-colour hood, round goggles, dust mask with two filters
  drop(J, 'head', o => o.material === MAT.MAG || o.material === MAT.VISOR);
  const H = J.head; H.add(hull3([[0.13, 0.36, 0.1], [0.13, 0.36, -0.1], [0.1, 0.02, 0.2], [0.1, 0.02, -0.2], [-0.06, 0.48, 0.08], [-0.06, 0.48, -0.08], [-0.27, 0.33, 0.1], [-0.27, 0.33, -0.1], [-0.2, 0, 0.2], [-0.2, 0, -0.2], [0.05, 0.3, 0.2], [0.05, 0.3, -0.2]], MAT.MAG));
  H.add(at(box(0.05, 0.27, 0.23, MAT.BOOT), 0.115, 0.17, 0), at(box(0.1, 0.11, 0.13, MAT.STEEL), 0.16, 0.09, 0));
  for (const s of [-1, 1]) H.add(xc(0.055, 0.055, 0.05, 0.155, 0.235, s * 0.062, MAT.LENS || GLOW, 8), rot(at(cyl(0.05, 0.05, 0.09, 8, MAT.STEEL), 0.17, 0.07, s * 0.1), 0.9 * s, 0, 0));
}
function rags(J, long = true) { // a torn dust cloak over the shoulders, one scrap-metal shoulder plate
  const T = J.torso; drop(J, 'shL', o => o.material === MAT.MAG);
  J.shL.add(rot(at(box(0.26, 0.06, 0.26, BARE), 0, 0.09, 0.03), 0.35, 0, 0));
  if (long) for (let i = 0; i < 5; i++) T.add(rot(at(box(0.05, 0.62 + (i % 2) * 0.2, 0.15, i % 2 ? MAT.SUIT_D : MAT.PACK), -0.43, 0.26 - (i % 2) * 0.1, -0.28 + i * 0.14), 0, 0, -0.1));
  T.add(rot(at(box(0.44, 0.08, 0.66, MAT.SUIT_D), -0.02, 0.57, 0), 0, 0, 0.12), rot(at(box(0.43, 0.09, 0.7, MAT.BOOT), 0, 0.32, 0), 0.75, 0, 0));
}
function gun() { const g = rifle(); g.add(at(box(0.1, 0.24, 0.06, MAT.STEEL), 0.2, -0.17, 0), at(box(0.3, 0.07, 0.08, WOOD), 0.36, -0.01, 0), at(box(0.26, 0.13, 0.065, WOOD), -0.28, -0.02, 0)); return g; } // wooden stock, long magazine
function pipe() { const g = launcher(); g.children.forEach(o => { if (o.material === MAT.SUIT_D) o.material = BARE; }); g.add(xc(0.125, 0.125, 0.14, 0.4, 0.12, 0, MAT.MAG, 10), xc(0.02, 0.15, 0.34, 1.05, 0.12, 0, DRUM, 8), xc(0.13, 0.13, 0.06, -0.15, 0.12, 0, RUST, 10)); return g; }
function trapDisc(m = 1) { const g = new THREE.Group(); g.add(at(cyl(0.34 * m, 0.4 * m, 0.16, 12, SOOT_D), 0, 0.08, 0), at(cyl(0.2 * m, 0.24 * m, 0.07, 10, DRUM), 0, 0.19, 0), at(sph(0.06, GLOW, 6, 4), 0.26 * m, 0.19, 0)); return g; }
function held(make, y0) { // something carried in both hands and set down in front when working
  return () => { const g = make(); const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.01), MAT.FLASH); f.name = 'flash'; f.visible = false; g.add(f);
    g.userData.place = (n, gn, R) => { const on = n === 'aim' || n === 'fire'; gn.position.set(on ? 0.75 : 0.5, on ? 0.02 : y0, 0); gn.rotation.set(0, 0, on ? 0 : 0.25);
      R('shR', 0.25, 0, on ? 0.95 : 0.7); R('elR', 0, 0, on ? 0.1 : 0.8); R('shL', -0.25, 0, on ? 0.95 : 0.7); R('elL', 0, 0, on ? 0.1 : 0.8); if (on) { R('torso', 0, 0, -0.55); } }; return g; };
}
function satchel() { const g = new THREE.Group(); g.add(at(box(0.42, 0.3, 0.3, WOOD), 0, 0.15, 0), at(box(0.1, 0.32, 0.32, MAT.BOOT), 0.1, 0.15, 0), at(box(0.1, 0.32, 0.32, MAT.BOOT), -0.1, 0.15, 0), at(box(0.16, 0.08, 0.12, MAT.STEEL), 0, 0.34, 0), at(sph(0.045, GLOW, 6, 4), 0.05, 0.4, 0)); return g; }
const KIT = {
  raider: [gun, J => { hood(J); rags(J); }],
  tube: [pipe, J => { hood(J); rags(J, false); }],
  'tube-crew': [gun, J => { hood(J); rags(J, false); for (const z of [-0.17, 0, 0.17]) J.torso.add(at(cyl(0.08, 0.08, 0.62, 8, z ? BARE : DRUM2), -0.5, 0.55, z), at(cyl(0.01, 0.1, 0.24, 8, DRUM), -0.5, 0.98, z)); }],
  rigger: [held(() => trapDisc(1), 1.05), J => { hood(J); drop(J, 'torso', o => o.position.x < -0.25); J.torso.add(rot(at(cyl(0.2, 0.2, 0.62, 12, WOOD), -0.42, 0.62, 0), Math.PI / 2), rot(at(cyl(0.17, 0.17, 0.44, 12, WIRE), -0.42, 0.62, 0), Math.PI / 2), rot(at(cyl(0.27, 0.27, 0.06, 12, WOOD), -0.42, 0.62, 0.26), Math.PI / 2), rot(at(cyl(0.27, 0.27, 0.06, 12, WOOD), -0.42, 0.62, -0.26), Math.PI / 2), at(box(0.24, 0.3, 0.46, MAT.SUIT_D), -0.36, 0.2, 0)); for (const z of [-0.2, 0.2]) J.torso.add(at(box(0.12, 0.16, 0.15, MAT.SUIT_D), 0.21, 0.03, z)); }],
  saboteur: [held(satchel, 1.0), J => { hood(J); // stolen US uniform under the hood
    J.torso.add(rot(at(box(0.44, 0.08, 0.7, MAT.BOOT), 0, 0.32, 0), 0.75, 0, 0)); }],
};

// ---------- vehicle parts ----------
function wheel(g, x, z, r, w, rim = RIM) { g.add(zc(r, w, x, r, z, TYRE, 16), zc(r * 0.55, w + 0.03, x, r, z, rim, 10), zc(r * 0.18, w + 0.1, x, r, z, STEEL, 8)); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; g.add(rot(at(box(r * 0.2, 0.06, w + 0.02, GRILLE), x + Math.cos(a) * r, r + Math.sin(a) * r, z), 0, 0, a + Math.PI / 2)); } }
function track(g, cx, z, L, R, w, wheels) {
  const s = new THREE.Shape(); s.absarc(L, R, R, -Math.PI / 2, Math.PI / 2, false); s.absarc(-L, R, R, Math.PI / 2, Math.PI * 1.5, false);
  const tg = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 6 }); tg.translate(cx, 0.02, -w / 2); g.add(at(new THREE.Mesh(tg, TRACK), 0, 0, z));
  const n = Math.round(2 * L / 0.26); for (let i = 0; i <= n; i++) g.add(at(box(0.1, 0.05, w + 0.02, GRILLE), cx - L + i * 0.26, 2 * R + 0.03, z));
  const o = z + Math.sign(z) * w / 2; for (let i = 0; i < wheels; i++) { const x = cx - L + 0.25 + i * (2 * L - 0.5) / (wheels - 1); g.add(zc(R * 0.7, 0.18, x, R * 0.8, o, RIM), zc(R * 0.2, 0.24, x, R * 0.8, o, STEEL, 8)); }
}
const aerial = (g, x, y, z, h, tip) => { g.add(at(cyl(0.018, 0.018, h, 4, STEEL), x, y + h / 2, z)); if (tip) g.add(at(box(0.5, 0.26, 0.03, MAG), x - 0.25, y + h - 0.15, z)); };
const drum = (g, x, y, z, r = 0.29, h = 0.88, m = DRUM) => { const d = new THREE.Group(); d.add(at(cyl(r, r, h, 12, m), 0, h / 2, 0), at(cyl(r * 1.05, r * 1.05, 0.05, 12, m), 0, h * 0.33, 0), at(cyl(r * 1.05, r * 1.05, 0.05, 12, m), 0, h * 0.66, 0), at(cyl(r * 0.85, r * 0.85, 0.03, 12, STEEL_D), 0, h, 0)); g.add(at(d, x, y, z)); return d; };
const plate = (g, w, h, x, y, z, m, tilt = 0, ry = 0) => { g.add(rot(at(box(w, h, 0.07, m), x, y, z), 0, ry, tilt)); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.add(at(box(0.07, 0.07, 0.1, STEEL), x + a * w * 0.4 * Math.cos(ry), y + b * h * 0.36, z - a * w * 0.4 * Math.sin(ry))); }; // bolted scrap plate
const crew = (g, x, y, z, m = SOOT) => g.add(at(box(0.36, 0.55, 0.46, m), x, y + 0.27, z), at(sph(0.24, MAG, 9, 7), x - 0.02, y + 0.78, z), at(box(0.34, 0.12, 0.44, MAG), x - 0.05, y + 0.58, z), at(box(0.1, 0.22, 0.24, DARK), x + 0.19, y + 0.75, z));
function pickup(t, body, o = {}) { // old pickup or car: bonnet, cab, open bed; four wheels
  const r = 0.52; for (const s of [-1, 1]) for (const x of [1.6, -1.5]) wheel(t, x, s * 0.98, r, 0.38);
  t.add(at(box(4.9, 0.24, 1.2, SOOT_D), 0, 0.68, 0), hull3(mir([[0.75, 0.72, 0.98], [2.5, 0.72, 0.92], [2.55, 1.08, 0.88], [2.3, 1.26, 0.82], [0.75, 1.36, 0.92]]), body));
  t.add(hull3(mir([[-0.75, 0.72, 0.98], [0.8, 0.72, 0.98], [0.8, 1.34, 0.96], [-0.75, 1.34, 0.96]]), o.door || body), hull3(mir([[-0.72, 1.3, 0.92], [0.78, 1.3, 0.92], [0.2, 2.0, 0.74], [-0.62, 2.02, 0.76]]), DARK));
  t.add(hull3(mir([[-0.68, 1.98, 0.8], [0.24, 1.96, 0.78], [0.18, 2.06, 0.74], [-0.62, 2.08, 0.76]]), o.roof || MAG));
  for (const s of [-1, 1]) { t.add(bar([0.78, 1.32, s * 0.9], [0.2, 2.0, s * 0.76], 0.05, body), bar([-0.72, 1.3, s * 0.92], [-0.64, 2.0, s * 0.78], 0.06, body), at(box(0.06, 0.18, 0.26, LAMP), 2.55, 0.98, s * 0.62)); for (const x of [1.6, -1.5]) t.add(hull3([[x - 0.72, 0.95, s * 0.8], [x + 0.72, 0.95, s * 0.8], [x - 0.4, 1.2, s * 0.8], [x + 0.4, 1.2, s * 0.8], [x - 0.72, 0.95, s * 1.18], [x + 0.72, 0.95, s * 1.18], [x - 0.4, 1.18, s * 1.14], [x + 0.4, 1.18, s * 1.14]], x > 0 ? RUST : body)); }
  t.add(at(box(0.05, 0.28, 0.85, GRILLE), 2.55, 0.95, 0));
  if (!o.noBed) { t.add(at(box(1.85, 0.1, 1.8, SOOT_D), -1.7, 0.98, 0)); for (const s of [-1, 1]) t.add(at(box(1.8, 0.42, 0.08, s > 0 ? body : CREAM), -1.68, 1.2, s * 0.93)); t.add(at(box(0.08, 0.42, 1.8, RUST), -2.6, 1.2, 0)); }
}
function truckCab(g, x, w, m) { // boxy lorry cab, welded slit plates instead of a windscreen
  g.add(hull3(mir([[x - 0.9, 0.95, w], [x + 0.9, 0.95, w], [x + 1.0, 1.5, w], [x + 0.8, 2.5, w * 0.9], [x - 0.9, 2.55, w * 0.92]]), m), hull3(mir([[x + 0.95, 1.72, w * 0.84], [x + 0.8, 2.36, w * 0.78], [x + 1.01, 1.72, w * 0.84], [x + 0.86, 2.36, w * 0.78]]), GLASS));
  g.add(rot(at(box(0.07, 0.32, w * 1.75, BARE), x + 0.95, 2.26, 0), 0, 0, 0.22), at(box(0.95, 0.07, w * 1.4, MAG), x - 0.2, 2.57, 0), at(box(0.16, 0.3, w * 2.1, RUST), x + 1.08, 0.85, 0), at(box(0.06, 0.4, w * 0.95, GRILLE), x + 1.0, 1.3, 0));
  for (const s of [-1, 1]) { g.add(at(box(0.7, 0.42, 0.05, GLASS), x + 0.1, 2.05, s * w * 0.96)); plate(g, 1.0, 0.5, x + 0.05, 1.42, s * (w + 0.03), s > 0 ? MAG : BLUE); g.add(at(box(0.06, 0.18, 0.26, LAMP), x + 1.02, 1.3, s * w * 0.72)); }
}
const BUILD = {
  coyote(t, u) { // gun pickup: roll bar, a gunner behind a shield
    pickup(t, SOOT, { door: CREAM }); plate(t, 0.95, 0.42, 0.05, 1.03, 1.01, MAG); plate(t, 0.95, 0.42, 0.05, 1.03, -1.01, MAG);
    t.add(bar([2.72, 0.6, -0.8], [2.72, 0.6, 0.8], 0.06, STEEL), bar([2.72, 1.05, -0.7], [2.72, 1.05, 0.7], 0.05, STEEL)); for (const s of [-1, 1]) t.add(bar([2.72, 0.55, s * 0.5], [2.72, 1.1, s * 0.5], 0.05, STEEL), at(box(0.12, 0.16, 0.18, LAMP), 0.0, 2.17, s * 0.45));
    t.add(at(box(0.5, 0.34, 0.5, WOOD), -2.2, 1.2, 0.55)); const sp = cyl(0.44, 0.44, 0.24, 14, TYRE); t.add(rot(at(sp, 1.45, 1.42, 0), 0, 0, -0.1)); aerial(t, -0.6, 2.0, -0.7, 1.6, true);
    u.add(at(cyl(0.08, 0.14, 1.1, 8, STEEL), 0, 0.55, 0)); crew(u, -0.5, 0.35, 0);
    for (const s of [-1, 1]) u.add(hull3([[0.28, 0.85, s * 0.08], [0.28, 1.6, s * 0.08], [0.1, 0.85, s * 0.62], [0.1, 1.5, s * 0.55], [0.34, 0.85, s * 0.08], [0.34, 1.6, s * 0.08], [0.16, 0.85, s * 0.62], [0.16, 1.5, s * 0.55]], s > 0 ? RUST : BARE));
    u.add(at(box(0.8, 0.2, 0.2, STEEL_D), 0.1, 1.18, 0), xc(0.045, 0.055, 1.4, 1.1, 1.2, 0, STEEL_D, 8), xc(0.08, 0.08, 0.2, 1.85, 1.2, 0, STEEL_D, 8), at(box(0.26, 0.26, 0.24, DRUM2), 0.1, 1.12, 0.24)); u.position.set(-1.55, 1.0, 0);
  },
  rattler(t) { // bomb car: nobody inside, a camera and aerial on the seat, drums wired together, a ram
    pickup(t, CREAM, { door: RUST, noBed: true, roof: MAG }); t.add(hull3(mir([[-0.72, 0.72, 0.98], [-2.6, 0.72, 0.9], [-2.6, 1.05, 0.88], [-0.72, 1.2, 0.95]]), SOOT));
    for (const [x, z, m] of [[-1.15, 0.6, DRUM], [-1.15, 0, DRUM2], [-1.15, -0.6, DRUM], [-1.85, 0.32, DRUM], [-1.85, -0.32, DRUM]]) drum(t, x, 1.05, z, 0.3, 0.95, m);
    for (const s of [-1, 1]) t.add(bar([-0.8, 1.6, s * 0.93], [-2.25, 1.5, s * 0.6], 0.035, WIRE)); t.add(bar([-1.15, 2.05, -0.6], [-1.15, 2.05, 0.6], 0.035, WIRE), bar([-1.85, 2.05, -0.3], [-1.15, 2.05, 0.5], 0.035, WIRE), at(box(0.34, 0.2, 0.3, STEEL_D), -1.5, 2.08, 0), at(sph(0.1, GLOW, 8, 6), -1.5, 2.24, 0));
    t.add(hull3(mir([[2.6, 0.35, 1.05], [2.6, 1.05, 1.0], [3.3, 0.35, 0.05], [3.15, 1.0, 0.05]]), BARE)); for (const s of [-1, 1]) { t.add(rot(at(box(0.9, 0.16, 0.05, RUST), 2.98, 0.72, s * 0.56), 0, s * 0.97, 0)); plate(t, 1.1, 0.42, 0.05, 1.03, s * 1.01, MAG); }
    t.add(at(box(0.22, 0.2, 0.26, STEEL_D), -0.1, 2.18, 0), xc(0.08, 0.08, 0.1, 0.05, 2.2, 0, GLASS, 8), at(box(0.8, 0.05, 0.9, BLUE), 1.55, 1.33, 0)); aerial(t, -0.5, 2.05, 0.5, 1.9); aerial(t, -0.5, 2.05, -0.5, 1.5);
  },
  mole(t) { // digger: low armoured hull on tracks, a big spiral drill, hatches for the three squads
    for (const s of [-1, 1]) track(t, -0.7, s * 1.25, 2.1, 0.5, 0.66, 5);
    t.add(hull3(mir([[-3.2, 0.5, 0.92], [1.9, 0.5, 0.92], [2.0, 1.2, 1.2], [1.8, 2.0, 1.0], [-2.7, 2.1, 1.1], [-3.3, 1.3, 1.2]]), SOOT), hull3(mir([[-3.0, 1.12, 1.62], [1.6, 1.12, 1.62], [1.7, 1.3, 1.5], [-3.0, 1.45, 1.5]]), RUST));
    for (const [x, s, m] of [[-2.1, 1, MAG], [-0.7, 1, CREAM], [0.7, 1, MAG], [-2.1, -1, MAG], [-0.7, -1, BLUE], [0.7, -1, MAG]]) plate(t, 1.2, 0.55, x, 1.68, s * 1.18, m);
    t.add(at(box(1.5, 0.07, 1.4, MAG), -1.6, 2.1, 0), at(cyl(0.45, 0.5, 0.2, 10, SOOT_D), 0.2, 2.14, 0), at(cyl(0.38, 0.38, 0.08, 10, RUST), 0.2, 2.28, 0), at(box(0.3, 0.25, 0.5, SOOT_D), 0.95, 2.1, 0), at(box(0.05, 0.14, 0.4, GLASS), 1.12, 2.12, 0));
    t.add(xc(1.3, 1.35, 0.45, 2.2, 1.25, 0, STEEL_D, 18), xc(0.05, 1.22, 2.5, 3.65, 1.25, 0, BARE, 18)); // drill cone
    let p = null; for (let i = 0; i <= 54; i++) { const f = i / 54, a = f * Math.PI * 7, r = 1.3 * (1 - f) + 0.08, q = [2.45 + f * 2.4, 1.25 + Math.sin(a) * r, Math.cos(a) * r]; if (p) t.add(bar(p, q, 0.075, i % 9 < 1 ? STEEL_D : RUST, 5)); p = q; }
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; t.add(at(box(0.3, 0.26, 0.26, STEEL), 2.45, 1.25 + Math.sin(a) * 1.28, Math.cos(a) * 1.28)); }
    for (const s of [-1, 1]) t.add(at(cyl(0.1, 0.12, 0.8, 8, STEEL), -2.7, 2.35, s * 0.75), rot(at(cyl(0.16, 0.2, 0.18, 8, LAMP), 1.55, 2.12, s * 0.75), 0, 0, -1.4));
  },
  flak(t, u) { // half-track lorry with four light guns on a turntable
    for (const s of [-1, 1]) { wheel(t, 2.55, s * 1.08, 0.58, 0.44); track(t, -1.5, s * 1.1, 1.6, 0.46, 0.56, 4); }
    t.add(at(box(6.4, 0.3, 1.5, SOOT_D), -0.4, 0.95, 0)); truckCab(t, 2.0, 1.12, RUST); t.add(at(box(4.0, 0.16, 2.6, SOOT), -1.6, 1.2, 0));
    for (const s of [-1, 1]) { plate(t, 1.25, 0.5, -0.4, 1.42, s * 1.3, MAG); plate(t, 1.15, 0.45, -1.7, 1.4, s * 1.3, s > 0 ? CREAM : BLUE); plate(t, 1.0, 0.5, -2.9, 1.42, s * 1.3, SOOT); } t.add(at(box(0.55, 0.45, 0.9, WOOD), -3.25, 1.5, 0.6));
    u.add(at(cyl(0.95, 1.05, 0.2, 14, SOOT_D), 0, 0.1, 0), at(box(0.7, 0.7, 0.5, SOOT), 0, 0.5, 0)); crew(u, -0.75, 0.25, 0);
    const g = new THREE.Group(); g.position.set(0.1, 1.0, 0); g.rotation.z = 0.5; u.add(g); g.add(at(box(0.5, 0.3, 1.7, STEEL_D), 0, 0, 0));
    for (const z of [-0.72, -0.38, 0.38, 0.72]) g.add(at(box(0.75, 0.22, 0.2, STEEL_D), 0.2, 0.02, z), xc(0.045, 0.06, 1.8, 1.4, 0.04, z, STEEL_D, 8), xc(0.09, 0.07, 0.24, 2.3, 0.04, z, STEEL, 8));
    for (const s of [-1, 1]) { g.add(rot(at(cyl(0.3, 0.3, 0.26, 12, DRUM2), 0, 0.1, s * 1.05), Math.PI / 2)); u.add(rot(at(box(0.07, 0.95, 0.8, s > 0 ? MAG : RUST), 0.62, 0.72, s * 0.66), 0, s * -0.25, 0.12)); }
    aerial(t, 1.2, 2.55, -0.9, 1.5, true); u.position.set(-1.6, 1.28, 0);
  },
  crow(t) { // home-made gyrocopter: open frame, pilot, pusher propeller, bombs in a rack; no gun
    const DISC = M(0x30343a, { r: 0.8 }); DISC.transparent = true; DISC.opacity = 0.22; DISC.depthWrite = false;
    t.add(bar([2.0, 0.75, 0], [-3.3, 0.95, 0], 0.1, RUST), bar([0, 0.8, 0], [-0.35, 3.0, 0], 0.1, STEEL), bar([-1.6, 0.9, 0], [-0.35, 2.7, 0], 0.06, STEEL), bar([0, 0.65, -1.3], [0, 0.65, 1.3], 0.07, STEEL));
    t.add(hull3(mir([[2.5, 0.75, 0.15], [1.9, 0.5, 0.42], [0.2, 0.5, 0.5], [0.1, 1.0, 0.5], [1.3, 1.25, 0.42], [2.2, 1.1, 0.25]]), MAG), hull3(mir([[1.5, 1.2, 0.36], [1.05, 1.7, 0.3], [1.55, 1.2, 0.36], [1.1, 1.7, 0.3]]), GLASS)); crew(t, 0.5, 0.95, 0);
    t.add(at(box(0.75, 0.6, 0.62, SOOT_D), -0.95, 1.35, 0), xc(0.12, 0.12, 0.4, -1.5, 1.4, 0, STEEL, 8), xc(0.82, 0.82, 0.02, -1.75, 1.4, 0, DISC, 24), at(box(0.05, 1.6, 0.14, WOOD), -1.76, 1.4, 0)); for (const s of [-1, 1]) t.add(xc(0.07, 0.09, 0.8, -1.05, 1.75, s * 0.3, RUST, 8));
    t.add(at(cyl(0.17, 0.2, 0.25, 8, SOOT_D), -0.35, 3.05, 0), at(cyl(3.0, 3.0, 0.02, 36, DISC), -0.35, 3.2, 0), rot(at(box(6.0, 0.05, 0.24, DARK), -0.35, 3.22, 0), 0, 0.7, 0));
    t.add(hull3(mir([[-2.7, 1.0, 0.04], [-3.5, 1.0, 0.04], [-3.7, 2.1, 0.04], [-3.15, 2.1, 0.04]]), RUST), hull3(mir([[-2.7, 0.98, 0.05], [-3.4, 0.98, 0.05], [-3.45, 0.98, 1.0], [-3.0, 0.98, 1.0], [-2.8, 1.05, 0.05]]), CREAM));
    for (const s of [-1, 1]) { t.add(bar([0.3, 0.85, s * 0.4], [0.1, 0.85, s * 1.6], 0.06, RUST)); for (const z of [0.72, 1.28]) t.add(xc(0.05, 0.2, 0.26, 0.62, 0.42, s * z, DRUM, 10), xc(0.2, 0.18, 0.62, 0.18, 0.42, s * z, DRUM2, 10), at(box(0.28, 0.34, 0.04, STEEL), -0.25, 0.42, s * z), at(box(0.28, 0.04, 0.34, STEEL), -0.25, 0.42, s * z)); t.add(zc(0.24, 0.16, -0.9, 0.2, s * 0.95, TYRE), bar([-0.6, 0.85, 0], [-0.9, 0.2, s * 0.95], 0.05, STEEL)); } t.add(zc(0.22, 0.15, 1.9, 0.2, 0, TYRE), bar([1.8, 0.7, 0], [1.9, 0.2, 0], 0.05, STEEL));
  },
  drumfire(t, u) { // flatbed that lobs fuel drums from four fat tubes: short reach, enormous bang
    for (const s of [-1, 1]) for (const x of [2.7, -1.3, -2.8]) wheel(t, x, s * 1.12, 0.62, 0.5);
    t.add(at(box(7.4, 0.32, 1.5, SOOT_D), -0.25, 0.95, 0)); truckCab(t, 2.5, 1.18, SOOT); t.add(at(box(5.0, 0.18, 2.6, RUST), -1.5, 1.24, 0));
    for (const s of [-1, 1]) { plate(t, 1.5, 0.45, -0.1, 1.42, s * 1.3, MAG); plate(t, 1.3, 0.42, -2.9, 1.42, s * 1.3, s > 0 ? BLUE : CREAM); t.add(at(box(0.25, 0.9, 0.3, STEEL_D), -4.0, 0.75, s * 0.95), at(box(0.5, 0.1, 0.5, STEEL_D), -4.05, 0.3, s * 0.95)); } drum(t, 0.85, 1.33, 0.75); drum(t, 0.85, 1.33, 0.05); drum(t, 0.85, 1.33, -0.65, 0.29, 0.88, DRUM2);
    u.add(at(cyl(0.95, 1.05, 0.24, 14, SOOT_D), 0, 0.12, 0)); for (const s of [-1, 1]) u.add(bar([-0.9, 0.2, s * 0.95], [-0.2, 1.35, s * 0.95], 0.11, STEEL), bar([0.8, 0.2, s * 0.95], [-0.2, 1.35, s * 0.95], 0.11, STEEL));
    const p = new THREE.Group(); p.position.set(-0.3, 1.05, 0); p.rotation.z = 0.72; u.add(p); for (let i = 0; i < 2; i++) for (const s of [-1, 1]) { const y = i * 0.92, m = [[RUST, SOOT], [CREAM, BARE]][i][(s + 1) / 2]; p.add(xc(0.45, 0.45, 2.5, 0.35, y, s * 0.47, m, 14), xc(0.5, 0.5, 0.16, 1.5, y, s * 0.47, STEEL_D, 14), xc(0.5, 0.5, 0.12, -0.8, y, s * 0.47, STEEL_D, 14), xc(0.33, 0.33, 0.5, 1.5, y, s * 0.47, DRUM, 12), xc(0.24, 0.33, 0.12, 1.8, y, s * 0.47, WIRE, 12)); }
    p.add(at(box(0.34, 2.0, 2.02, MAG), 0.45, 0.46, 0)); aerial(t, 1.8, 2.55, 0.9, 1.4, true); u.position.set(-2.1, 1.33, 0);
  },
  hauler(t, u) { // super unit: a giant mine truck walled with scrap, a bed full of drums, twin guns on the cab roof
    for (const s of [-1, 1]) for (const x of [3.7, -1.5, -4.3]) { wheel(t, x, s * 2.35, 1.35, 1.1, SOOT); t.add(zc(0.5, 1.24, x, 1.35, s * 2.35, x > 0 ? MAG : RUST, 10)); }
    t.add(at(box(11.4, 0.8, 2.8, SOOT_D), -0.4, 1.7, 0), hull3(mir([[3.0, 1.5, 1.7], [6.0, 1.3, 1.6], [6.2, 2.9, 1.6], [5.8, 3.4, 1.5], [3.0, 3.4, 1.7]]), RUST), at(box(0.1, 1.2, 2.2, GRILLE), 6.18, 2.2, 0));
    t.add(hull3(mir([[6.1, 0.55, 2.7], [6.2, 1.9, 2.6], [7.3, 0.5, 0.1], [7.0, 1.8, 0.1]]), BARE)); for (const s of [-1, 1]) { t.add(rot(at(box(2.6, 0.26, 0.08, MAG), 6.72, 1.2, s * 1.35), 0, s * 1.15, 0), at(box(0.1, 0.35, 0.45, LAMP), 6.15, 3.0, s * 1.15), hull3([[2.2, 2.85, s * 1.6], [5.2, 2.85, s * 1.6], [2.2, 3.0, s * 1.6], [5.2, 3.0, s * 1.6], [2.2, 2.85, s * 3.0], [5.2, 2.85, s * 3.0], [2.2, 3.0, s * 3.0], [5.2, 3.0, s * 3.0]], SOOT)); for (let k = 0; k < 4; k++) t.add(at(box(0.5, 0.08, 0.7, STEEL), 5.35 + k * 0.12, 2.6 - k * 0.55, s * 2.65)); }
    t.add(hull3(mir([[2.1, 3.3, 1.75], [4.3, 3.3, 1.75], [4.0, 4.9, 1.6], [2.1, 4.95, 1.65]]), SOOT), hull3(mir([[4.28, 3.75, 1.5], [4.06, 4.6, 1.42], [4.36, 3.75, 1.5], [4.14, 4.6, 1.42]]), GLASS), at(box(2.2, 0.12, 3.5, MAG), 3.05, 4.98, 0)); for (const z of [-1.0, -0.3, 0.4, 1.1]) t.add(rot(at(box(0.1, 1.0, 0.2, BARE), 4.32, 4.15, z), 0, 0, 0.24));
    const B = y => (y - 2.4) * 0.34; // the bed: sloped walls made of odd plates
    t.add(hull3(mir([[-6.0, 2.4, 2.1], [1.3, 2.4, 2.1], [1.7, 4.6, 2.75], [-6.7, 4.6, 2.75]]), SOOT_D), at(box(7.4, 0.1, 4.7, DARK), -2.4, 4.62, 0));
    for (const s of [-1, 1]) { const ms = s > 0 ? [RUST, MAG, CREAM, MAG, SOOT] : [BLUE, MAG, RUST, MAG, CREAM]; ms.forEach((m, i) => { const x = -5.6 + i * 1.62; t.add(rot(at(box(1.54, 2.35 + (i % 2) * 0.35, 0.12, m), x, 3.62 + (i % 2) * 0.12, s * 2.55), s * 0.29, 0, 0)); for (const [a, b] of [[-0.6, -0.8], [0.6, -0.8], [0.6, 0.8], [-0.6, 0.8]]) t.add(at(box(0.12, 0.12, 0.18, STEEL), x + a, 3.62 + b, s * (2.55 + 0.29 * b + 0.05))); }); t.add(bar([-6.6, 4.75, s * 2.85], [1.7, 4.75, s * 2.85], 0.12, STEEL)); }
    t.add(rot(at(box(0.14, 2.4, 4.9, RUST), -6.5, 3.6, 0), 0, 0, 0.3), hull3(mir([[1.4, 2.6, 2.2], [1.6, 2.6, 2.2], [1.7, 5.3, 2.7], [1.9, 5.3, 2.7]]), RUST));
    const R = rng(5); for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) drum(t, -5.6 + i * 1.2 + (j % 2) * 0.3, 4.5 - R() * 0.25, -1.7 + j * 1.12, 0.5, 1.15 + R() * 0.2, R() > 0.35 ? DRUM : DRUM2); for (let i = 0; i < 3; i++) t.add(bar([-5.2 + i * 2.2, 5.8, -2.6], [-4.6 + i * 2.2, 5.8, 2.6], 0.05, WIRE));
    for (const s of [-1, 1]) t.add(at(cyl(0.2, 0.22, 2.2, 8, STEEL), 1.95, 5.6, s * 2.0), at(cyl(0.26, 0.26, 0.1, 8, GRILLE), 1.95, 6.7, s * 2.0)); aerial(t, 2.3, 5.0, -1.3, 2.6, true);
    u.add(at(cyl(0.95, 1.05, 0.3, 12, SOOT_D), 0, 0.15, 0), hull3(mir([[-0.9, 0.3, 0.8], [0.7, 0.3, 0.85], [0.95, 0.6, 0.7], [0.6, 1.3, 0.6], [-0.8, 1.3, 0.65]]), RUST), at(box(1.0, 0.06, 0.9, MAG), -0.1, 1.33, 0)); for (const s of [-1, 1]) u.add(xc(0.12, 0.15, 2.9, 2.2, 0.8, s * 0.36, STEEL_D, 10), xc(0.2, 0.2, 0.4, 3.6, 0.8, s * 0.36, STEEL, 10)); u.position.set(2.95, 5.04, 0);
  },
  trap(t) { t.add(at(trapDisc(1.6), 0, 0, 0)); for (let k = 0; k < 3; k++) { const a = k * 2.1 + 0.4; t.add(bar([Math.cos(a) * 0.6, 0.1, Math.sin(a) * 0.6], [Math.cos(a) * 1.4, 0.03, Math.sin(a) * 1.4], 0.03, WIRE)); } },
  rigcrate(t) { // a rigged supply crate: the enemy sees a normal one, this is what its owner sees
    t.add(at(box(2.0, 1.4, 1.6, C.CRATE), 0, 0.72, 0)); for (const x of [-0.85, 0, 0.85]) t.add(at(box(0.16, 1.46, 1.68, SOOT_D), x, 0.72, 0)); for (const s of [-1, 1]) t.add(at(box(0.5, 0.5, 0.05, MAG), 0.42, 0.75, s * 0.84));
    t.add(at(box(0.6, 0.12, 0.4, STEEL_D), 0.1, 1.48, 0), at(sph(0.12, GLOW, 8, 6), 0.1, 1.62, 0), bar([-0.2, 1.5, 0.1], [-0.6, 1.5, 0.84], 0.04, WIRE), bar([-0.6, 1.5, 0.88], [-0.6, 0.2, 0.88], 0.04, WIRE)); },
};
let S;
export function build() {
  if (KIT[N]) { // the shared soldier in charred browns; the saboteur keeps the US olive
    if (N !== 'saboteur') { MAT.SUIT.color.set(0x6a5648); MAT.SUIT_D.color.set(0x4a3b32); MAT.VEST.color.set(0x3d3632); MAT.PACK.color.set(0x7d5a3e); }
    S = makeSoldier(KIT[N][0](), { gear: KIT[N][1] }); return S;
  }
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret); BUILD[N](tank, turret); lit(tank); return { tank, turret };
}
export function pose(n, t) { if (S) S.pose(n, t); }
