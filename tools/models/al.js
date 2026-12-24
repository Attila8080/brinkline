import { THREE, M, C, V, at, box, cyl, sph, hull3, bar, lit } from './kit.js';
import { MAT, makeSoldier } from './soldier.js';
// Brinkline alien side ("the Drift"), one file: al.js?n=<unit>. Soldiers use the shared skeleton, taller and hooded in
// shell plates; vehicles hover on lit keels instead of wheels; the Hound is a new four-legged body. Dark indigo shell,
// pale bone plates, teal light. Faces +X, Y up, 1 unit ~ 1 m. Team parts use C.MAG / MAT.MAG like every other model.
const N = new URLSearchParams(location.search).get('n') || 'trooper';
// Clans share every shape and differ in shell and light only: &clan=veil (default) | elders | shards
// [shell, shell dark, joints, bone, glow, glow light, hide, hide dark]. Shells stay dark or grey so the team colour reads.
export const CLANS = {
  veil: [0x4b4a66, 0x34344a, 0x23232f, 0xbdb6a6, 0x7ff5e6, 0x2fd6c4, 0x5d566f, 0x3f3a50],
  elders: [0x5e4a38, 0x43352a, 0x2a221c, 0xd2c3a0, 0xe0b8ff, 0x9a4fe0, 0x6b5846, 0x4a3c30],
  shards: [0x7d858c, 0x555c64, 0x24282d, 0xe3e8ec, 0xf4fbff, 0xa8d4ff, 0x70777f, 0x4c525a],
};
const [K1, K2, K3, K4, K5, K6, K7, K8] = CLANS[new URLSearchParams(location.search).get('clan')] || CLANS.veil;
const S1 = M(K1, { r: 0.42, m: 0.25, flat: false }), S2 = M(K2, { r: 0.45, m: 0.3, flat: false }), S3 = M(K3, { r: 0.5, m: 0.4, flat: false }),
  BONE = M(K4, { r: 0.6, flat: false }), GLOW = M(K5, { e: K6, flat: false }), HIDE = M(K7, { r: 0.8, flat: false }), HIDE_D = M(K8, { r: 0.85, flat: false }), MAG = M(0xff00ff, { r: 0.5, flat: false });
const both = f => { f(1); f(-1); };
const add = (g, ...m) => { g.add(...m); return g; };
const rot = (m, x = 0, y = 0, z = 0) => { m.rotation.set(x, y, z); return m; };
// ellipsoid; top = share of the sphere kept from the pole down (0.5 = a dome)
const egg = (rx, ry, rz, x, y, z, m, top = 1, seg = 22) => { const o = new THREE.Mesh(new THREE.SphereGeometry(1, seg, 14, 0, Math.PI * 2, 0, Math.PI * top), m); o.scale.set(rx, ry, rz); return at(o, x, y, z); };
// tapered tube through points (legs, tails, horns, light seams)
function horn(pts, r0, r1, m, seg = 8, n = 14) {
  const c = new THREE.CatmullRomCurve3(pts.map(p => V(...p))), g = new THREE.TubeGeometry(c, n, 1, seg, false), p = g.attributes.position, v = V(0, 0, 0);
  for (let i = 0; i <= n; i++) { const o = c.getPointAt(i / n), r = r0 + (r1 - r0) * i / n; for (let j = 0; j <= seg; j++) { const k = i * (seg + 1) + j; v.fromBufferAttribute(p, k).sub(o).multiplyScalar(r).add(o); p.setXYZ(k, v.x, v.y, v.z); } }
  g.computeVertexNormals(); const a = new THREE.Mesh(g, m), out = new THREE.Group(); out.add(a); const e0 = sph(r0, m, seg, 6), e1 = sph(Math.max(r1, 0.01), m, seg, 6); e0.position.copy(c.getPointAt(0)); e1.position.copy(c.getPointAt(1)); out.add(e0, e1); return out;
}
// a curved plate lying flat: outline [x, z] smoothed, domed by the bevel
function plate(pts, y, th, m, bev = 0.12, smooth = true) {
  const s = new THREE.Shape(), P = pts.map(([x, z]) => new THREE.Vector2(x, -z)); if (smooth) { const c = new THREE.SplineCurve([...P, P[0]]).getPoints(pts.length * 5); s.setFromPoints(c); } else s.setFromPoints(P);
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 8 }); g.rotateX(-Math.PI / 2); return at(new THREE.Mesh(g, m), 0, y, 0);
}
const torus = (R, r, x, y, z, m, arc = Math.PI * 2) => at(new THREE.Mesh(new THREE.TorusGeometry(R, r, 8, 40, arc), m), x, y, z);
const xc = (r1, r2, len, x, y, z, m, seg = 14) => at(rot(cyl(r1, r2, len, seg, m), 0, 0, -Math.PI / 2), x, y, z); // along +X, r1 at the front

// ---------- infantry ----------
const showFlash = w => w.traverse(o => { if (o.name.startsWith('flash')) o.visible = true; });
function flash(g, x, y, s) { const f = new THREE.Mesh(new THREE.OctahedronGeometry(s), GLOW); f.scale.set(1.8, 0.8, 0.8); f.position.set(x, y, 0); f.visible = false; f.name = 'flash'; g.add(f); }
function shellSuit(J, o = {}) { // swept helmet, big shoulder shells, shield pack with a light core
  for (const j of ['head', 'torso', 'shR', 'shL', 'knR', 'knL']) for (const m of [...J[j].children]) if (m.isMesh && (m.material === MAT.MAG || m.material === MAT.PACK || (j === 'head' && m.material !== MAT.SUIT_D))) J[j].remove(m);
  if (o.hood) J.head.add(egg(0.2, 0.25, 0.19, -0.02, 0.22, 0, MAG), egg(0.13, 0.17, 0.13, 0.09, 0.2, 0, S3), egg(0.05, 0.03, 0.1, 0.2, 0.23, 0, GLOW));
  else { J.head.add(rot(egg(0.27, 0.15, 0.165, -0.07, 0.27, 0, MAG), 0, 0, -0.12), rot(egg(0.17, 0.05, 0.05, -0.3, 0.33, 0, BONE), 0, 0, -0.35), egg(0.16, 0.19, 0.15, 0.06, 0.15, 0, S3), rot(egg(0.1, 0.035, 0.165, 0.13, 0.19, 0, GLOW), 0, 0, -0.1)); both(s => J.head.add(horn([[0.16, 0.09, s * 0.09], [0.2, 0.0, s * 0.07], [0.16, -0.08, s * 0.04]], 0.028, 0.01, BONE))); }
  J.torso.add(egg(0.25, 0.32, 0.32, 0.02, 0.36, 0, S1), rot(egg(0.1, 0.17, 0.2, 0.2, 0.42, 0, MAG), 0, 0, 0.15), egg(0.05, 0.05, 0.05, 0.3, 0.38, 0, GLOW));
  if (o.pack !== false) { J.torso.add(egg(0.17, 0.32, 0.25, -0.27, 0.38, 0, S3)); both(s => J.torso.add(horn([[-0.28, 0.5, s * 0.14], [-0.46, 0.78, s * 0.24], [-0.4, 1.06, s * 0.3]], 0.055, 0.015, BONE), horn([[-0.44, 0.22, s * 0.05], [-0.46, 0.4, s * 0.06], [-0.41, 0.58, s * 0.05]], 0.022, 0.022, GLOW))); }
  both(s => { const j = J[s > 0 ? 'shL' : 'shR']; j.add(rot(egg(0.17, 0.15, 0.17, 0, -0.03, s * 0.05, MAG, 0.5), s * 0.55, 0, 0), rot(egg(0.14, 0.13, 0.13, 0, -0.1, s * 0.06, S1, 0.6), s * 0.55, 0, 0), egg(0.085, 0.17, 0.085, 0, -0.17, 0, S2)); J[s > 0 ? 'elL' : 'elR'].add(egg(0.09, 0.17, 0.09, 0, -0.12, 0, S1)); });
  for (const k of ['knR', 'knL']) J[k].add(rot(egg(0.09, 0.15, 0.1, 0.05, -0.02, 0, BONE), 0, 0, -0.1), egg(0.1, 0.22, 0.1, -0.01, -0.22, 0, S2));
  if (o.skirt) both(s => J.torso.add(hull3([[0.16, 0, s * 0.04], [-0.2, 0, s * 0.04], [0.16, 0, s * 0.26], [-0.2, 0, s * 0.26], [0.2, -0.72, s * 0.1], [-0.34, -0.8, s * 0.03], [0.16, -0.72, s * 0.32], [-0.34, -0.8, s * 0.34]], S2)));
}
function pulseGun() { const g = new THREE.Group(); g.add(egg(0.36, 0.085, 0.06, 0.1, 0.02, 0, S3), horn([[-0.3, -0.05, 0], [-0.05, 0.12, 0], [0.35, 0.12, 0], [0.7, 0.03, 0]], 0.035, 0.02, BONE), xc(0.02, 0.03, 0.5, 0.5, 0, 0, S3), egg(0.12, 0.035, 0.065, 0.18, 0.03, 0, GLOW)); flash(g, 0.95, 0, 0.13); return g; }
function beamLance() { // long two-pronged lance: carried upright, levelled at the shoulder to fire
  const g = new THREE.Group(); g.add(xc(0.05, 0.075, 1.5, 0.25, 0, 0, S3), egg(0.32, 0.13, 0.12, -0.3, 0.02, 0, S1), egg(0.12, 0.09, 0.09, 0.32, 0, 0, MAG), egg(0.13, 0.07, 0.13, -0.28, 0.02, 0, GLOW)); both(s => g.add(horn([[0.72, 0, 0], [1.0, s * 0.15, 0], [1.42, s * 0.07, 0]], 0.05, 0.018, BONE))); g.add(horn([[0.98, 0, 0], [1.3, 0, 0]], 0.03, 0.03, GLOW)); flash(g, 1.65, 0, 0.2);
  g.userData.place = (n, gun, R, b, t, w) => { if (n === 'aim' || n === 'fire') { gun.position.set(0.15, 1.2, -0.33); gun.rotation.set(0, 0, 0.02); R('shR', -0.3, 0, 0.9); R('elR', 0, 0, 0.9); R('shL', -0.1, 0, 1.4); R('elL', 0, 0, 0.3); if (n === 'fire') showFlash(w); } else { gun.position.set(0.3, 1.15, -0.34); gun.rotation.set(0, 0, 1.15); R('shR', -0.1, 0, 0.5); R('elR', 0, 0, 0.9); R('shL', 0.12, 0, -0.1); R('elL', 0, 0, 0.25); } };
  return g;
}
function crook() { // Binder's staff: an open ring holding a point of light
  const g = new THREE.Group(); g.add(xc(0.03, 0.03, 1.55, 0, 0, 0, BONE, 8), rot(torus(0.2, 0.035, 0.95, 0, 0, MAG, 5.2), 0, 0, 0.5), egg(0.1, 0.1, 0.1, 0.95, 0, 0, GLOW)); flash(g, 0.95, 0, 0.2);
  g.userData.place = (n, gun, R, b, t, w) => { if (n === 'aim' || n === 'fire') { gun.position.set(0.55, 1.05, -0.2); gun.rotation.set(0, 0, 0.35); R('shR', -0.2, 0, 0.9); R('elR', 0, 0, 0.6); R('shL', 0.1, 0, 1.2); R('elL', 0, 0, 0.3); if (n === 'fire') showFlash(w); } else { gun.position.set(0.32, 0.9, -0.36); gun.rotation.set(0, 0, 1.5); R('shR', -0.1, 0, 0.5); R('elR', 0, 0, 0.7); R('shL', 0.1, 0, 0.35); R('elL', 0, 0, 0.9); } };
  return g;
}
const KIT = { trooper: [pulseGun, J => shellSuit(J)], piercer: [beamLance, J => shellSuit(J, { pack: false })], binder: [crook, J => shellSuit(J, { hood: true, skirt: true })] };

// ---------- the Hound: new four-legged body, jointed (idle, walk = run, aim = crouch, fire = lunge) ----------
function makeHound() {
  const tank = new THREE.Group(), turret = new THREE.Group(), J = {}; tank.add(turret);
  const jt = (k, p, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); J[k] = g; return g; };
  const body = jt('body', tank, 0, 0.98, 0);
  body.add(egg(0.46, 0.31, 0.27, 0.32, 0.02, 0, HIDE), egg(0.42, 0.2, 0.18, -0.2, 0.02, 0, HIDE_D), egg(0.32, 0.24, 0.24, -0.58, 0.02, 0, HIDE)); // deep chest, narrow waist, haunch
  body.add(rot(egg(0.44, 0.2, 0.25, 0.3, 0.16, 0, MAG, 0.5), 0, 0, 0.1), rot(egg(0.32, 0.15, 0.21, -0.55, 0.13, 0, MAG, 0.5), 0, 0, -0.12), egg(0.2, 0.1, 0.13, -0.13, 0.13, 0, S2)); // back plates
  for (let i = 0; i < 6; i++) { const x = 0.5 - i * 0.24, h = 0.2 - Math.abs(i - 1.5) * 0.025; body.add(horn([[x, 0.24 - i * 0.012, 0], [x - 0.07, 0.24 + h * 0.6, 0], [x - 0.19, 0.24 + h, 0]], 0.04, 0.008, BONE, 6, 6)); }
  both(s => { for (let i = 0; i < 3; i++) body.add(horn([[0.42 - i * 0.15, 0.1, s * 0.255], [0.38 - i * 0.15, -0.04, s * 0.285], [0.3 - i * 0.15, -0.17, s * 0.235]], 0.016, 0.01, GLOW, 5, 6)); }); // gill lights
  const neck = jt('neck', body, 0.66, 0.1, 0); neck.add(horn([[-0.14, -0.04, 0], [0.1, 0.1, 0], [0.26, 0.24, 0]], 0.2, 0.13, HIDE));
  const head = jt('head', neck, 0.32, 0.28, 0);
  head.add(egg(0.26, 0.13, 0.14, 0.06, 0.02, 0, S2), rot(egg(0.3, 0.1, 0.13, -0.02, 0.07, 0, MAG, 0.55), 0, 0, 0.1), rot(egg(0.24, 0.055, 0.08, 0.32, -0.02, 0, HIDE_D), 0, 0, -0.12));
  both(s => head.add(horn([[0.12, 0.08, s * 0.13], [0.2, 0.05, s * 0.125], [0.3, 0.03, s * 0.09]], 0.024, 0.016, GLOW, 6, 6), horn([[-0.12, 0.06, s * 0.09], [-0.34, 0.16, s * 0.17], [-0.56, 0.14, s * 0.2]], 0.055, 0.01, BONE, 6, 8))); // eye slits, swept horns
  both(s => { const j = jt(s > 0 ? 'jawL' : 'jawR', head, 0.1, -0.07, s * 0.05); j.add(horn([[0, 0, 0], [0.2, -0.06, s * 0.06], [0.42, -0.01, s * 0.03]], 0.045, 0.012, S3, 6, 8)); for (let i = 0; i < 3; i++) j.add(horn([[0.18 + i * 0.09, -0.04 + i * 0.012, s * 0.05], [0.2 + i * 0.09, 0.045, s * 0.035]], 0.014, 0.003, BONE, 5, 3)); }); // split jaw
  for (const [k, x, z] of [['fL', 0.5, 1], ['fR', 0.5, -1], ['bL', -0.62, 1], ['bR', -0.62, -1]]) { const f = k[0] === 'f', a = jt(k + 'a', body, x, -0.04, z * 0.2);
    a.add(horn([[0, 0.05, 0], [f ? -0.05 : 0.12, -0.22, z * 0.04], [f ? -0.06 : 0.12, -0.42, z * 0.04]], f ? 0.13 : 0.165, 0.07, HIDE), egg(0.12, 0.17, 0.05, 0.01, -0.06, z * 0.1, S1));
    const b = jt(k + 'b', a, f ? -0.06 : 0.12, -0.42, z * 0.04); b.add(horn(f ? [[0, 0, 0], [0.03, -0.24, 0], [0.02, -0.46, 0]] : [[0, 0, 0], [-0.18, -0.16, 0], [-0.13, -0.44, 0]], 0.066, 0.042, HIDE_D), egg(0.05, 0.08, 0.055, f ? -0.02 : 0.03, 0.0, 0, BONE));
    const fx = f ? 0.02 : -0.13; for (const q of [-0.05, 0, 0.05]) b.add(horn([[fx, -0.46, q * 0.6], [fx + 0.12, -0.48, q * 1.2], [fx + 0.2, -0.5, q * 1.5]], 0.035, 0.008, S3, 5, 5)); }
  const tail = jt('tail', body, -0.86, 0.08, 0); tail.add(horn([[0.04, 0, 0], [-0.34, 0.1, 0], [-0.68, 0.32, 0], [-0.86, 0.62, 0]], 0.085, 0.022, HIDE_D, 7, 14), egg(0.06, 0.1, 0.03, -0.88, 0.68, 0, GLOW));
  const R = (k, z, y = 0) => J[k].rotation.set(0, y, z), jaw = o => { R('jawL', -o * 0.5, o * -0.35); R('jawR', -o * 0.5, o * 0.35); };
  const pose = (n, t) => {
    const a = t * Math.PI * 2; body.position.set(0, 0.98, 0); body.rotation.set(0, 0, 0); for (const k of ['neck', 'head', 'tail', 'fLa', 'fRa', 'bLa', 'bRa', 'fLb', 'fRb', 'bLb', 'bRb']) R(k, 0); jaw(0.15);
    if (n === 'walk') { const g = (k, ph, f) => { const s = Math.sin(a + ph); R(k + 'a', s * 0.75 + (f ? 0.05 : -0.05)); R(k + 'b', f ? -Math.max(0, Math.cos(a + ph)) * 1.0 : Math.max(0, Math.cos(a + ph)) * 0.8); }; g('fL', 0, 1); g('fR', 0.7, 1); g('bL', 2.6, 0); g('bR', 3.3, 0); body.position.y = 0.99 + Math.sin(a) * 0.06; body.rotation.z = Math.cos(a) * 0.1; R('neck', -0.3 - Math.cos(a) * 0.1); R('head', 0.2); R('tail', -0.35); }
    else if (n === 'aim') { body.position.y = 0.8; body.rotation.z = -0.14; for (const k of ['fL', 'fR']) { R(k + 'a', 0.75); R(k + 'b', -0.75); } for (const k of ['bL', 'bR']) { R(k + 'a', 0.5); R(k + 'b', -0.25); } R('neck', -0.35); R('head', 0.35); R('tail', -0.25); jaw(0.8); }
    else if (n === 'fire') { body.position.set(0.15, 1.12, 0); body.rotation.z = 0.32; R('fLa', 1.0); R('fLb', 0.25); R('fRa', 0.7); R('fRb', 0.3); R('bLa', -0.75); R('bRa', -0.55); R('neck', -0.35); R('head', 0.05); R('tail', -0.7); jaw(1.3); }
    else { R('fRa', 0.12); R('fRb', -0.1); R('bLa', -0.12); R('head', -0.12); R('neck', 0.05); }
  };
  lit(tank); return { tank, turret, pose };
}

// ---------- vehicles ----------
const keel = (t, x0, x1, z, y = 0.42) => t.add(horn([[x0, y, z], [(x0 + x1) / 2, y - 0.1, z], [x1, y, z]], 0.09, 0.09, GLOW, 8, 10)); // the light it floats on
const LEGS = []; // the strider's legs: [hip joint, 1 front / -1 back, side]
const BUILD = {
  skiff(t, u) { // one rider on a slim blade, one squad on the running boards
    t.add(plate([[2.7, 0], [1.2, 0.55], [-0.6, 0.62], [-1.9, 0.42], [-2.1, 0], [-1.9, -0.42], [-0.6, -0.62], [1.2, -0.55]], 0.75, 0.2, S2, 0.16)); t.add(egg(1.5, 0.42, 0.42, 0.35, 0.98, 0, S1), rot(egg(0.75, 0.2, 0.3, 1.5, 1.08, 0, MAG, 0.6), 0, 0, -0.18)); t.add(egg(0.6, 0.2, 0.32, -0.95, 1.15, 0, S3));
    both(s => { t.add(at(plate([[1.5, 0], [0.6, s * 0.42], [-1.6, s * 0.4], [-2.4, s * 0.1], [-1.4, 0]], 0.62, 0.1, MAG, 0.08), 0, 0.62, s * 0.95)); t.add(horn([[0.5, 0.85, s * 0.35], [0.2, 0.86, s * 0.8], [-0.1, 0.7, s * 1.1]], 0.08, 0.06, BONE), horn([[0.2, 0.86, s * 0.45], [-0.8, 0.88, s * 0.75], [-1.3, 0.7, s * 1.1]], 0.07, 0.05, BONE), horn([[-1.6, 0.95, s * 0.2], [-2.3, 1.35, s * 0.5], [-2.9, 1.6, s * 0.55]], 0.11, 0.02, S1)); keel(t, 1.0, -1.7, s * 1.05, 0.48); }); t.add(horn([[2.0, 0.95, 0], [2.8, 0.9, 0]], 0.05, 0.03, GLOW));
    const r = new THREE.Group(); r.position.set(-0.35, 1.25, 0); t.add(r); r.add(rot(egg(0.2, 0.36, 0.25, 0.05, 0.35, 0, S1), 0, 0, -0.35), rot(egg(0.34, 0.16, 0.16, 0.15, 0.82, 0, MAG), 0, 0, -0.35), egg(0.05, 0.03, 0.1, 0.36, 0.72, 0, GLOW)); both(s => r.add(horn([[0.1, 0.55, s * 0.24], [0.35, 0.35, s * 0.34], [0.62, 0.32, s * 0.18]], 0.07, 0.05, S2), horn([[-0.05, 0.1, s * 0.2], [0.35, 0.1, s * 0.42], [0.2, -0.25, s * 0.42]], 0.1, 0.06, S2)));
    u.add(egg(0.2, 0.13, 0.13, 0, 0, 0, S3), xc(0.03, 0.05, 0.7, 0.4, 0, 0, BONE), egg(0.05, 0.05, 0.05, 0.75, 0, 0, GLOW)); u.position.set(1.0, 0.55, 0);
  },
  drifter(t, u) { // hover tank: a horseshoe hull open at the front, turret floating over it
    t.add(egg(2.5, 0.62, 1.75, -0.55, 1.05, 0, S2), egg(2.3, 0.75, 1.5, -0.7, 1.2, 0, S1, 0.5)); both(s => { t.add(rot(egg(2.35, 0.5, 0.62, 1.35, 0.98, s * 1.35, S1), 0, s * 0.1, 0), rot(egg(1.75, 0.34, 0.5, 1.5, 1.18, s * 1.42, MAG, 0.5), 0, s * 0.1, -0.05), rot(egg(1.1, 0.28, 0.5, -1.8, 1.3, s * 1.05, MAG, 0.5), 0, s * -0.35, 0.18)); keel(t, 3.0, -2.0, s * 1.35, 0.52); t.add(horn([[3.3, 1.0, s * 1.15], [3.75, 0.95, s * 0.98], [4.05, 0.9, s * 0.75]], 0.16, 0.03, BONE), horn([[-2.2, 1.3, s * 0.7], [-3.1, 1.75, s * 0.95], [-3.6, 2.3, s * 1.0]], 0.19, 0.02, S2)); });
    t.add(egg(0.7, 0.3, 0.55, 1.35, 0.98, 0, S3), egg(0.32, 0.2, 0.3, 1.95, 1.0, 0, GLOW), torus(0.95, 0.07, -0.35, 1.93, 0, GLOW).rotateX(Math.PI / 2));
    u.add(egg(1.35, 0.5, 1.0, -0.1, 0.35, 0, S1), rot(egg(1.05, 0.3, 0.72, -0.25, 0.62, 0, MAG, 0.5), 0, 0, 0.08), egg(0.5, 0.35, 0.5, 0.95, 0.35, 0, S3)); both(s => u.add(horn([[0.8, 0.42, s * 0.3], [2.0, 0.55, s * 0.36], [3.6, 0.36, s * 0.13]], 0.17, 0.05, BONE))); u.add(horn([[1.2, 0.36, 0], [3.3, 0.36, 0]], 0.07, 0.05, GLOW), horn([[-0.9, 0.6, 0.3], [-1.5, 1.1, 0.35], [-1.7, 1.75, 0.35]], 0.05, 0.012, BONE)); u.position.set(-0.35, 1.98, 0);
  },
  aegis(t, u) { // shield projector: a crown of petals round a floating core
    t.add(egg(2.2, 0.5, 1.9, 0, 0.98, 0, S2), egg(1.95, 0.6, 1.65, 0, 1.12, 0, S1, 0.5), torus(1.75, 0.09, 0, 0.62, 0, GLOW).rotateX(Math.PI / 2));
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) * Math.PI / 3, p = new THREE.Group(); p.rotation.y = a; t.add(p); p.add(rot(egg(0.62, 0.2, 0.55, 1.55, 1.28, 0, i % 3 === 1 ? S1 : MAG, 0.55), 0, 0, -0.35), horn([[1.35, 1.35, 0], [1.7, 2.1, 0], [1.35, 3.0, 0], [0.85, 3.45, 0]], 0.16, 0.03, BONE)); }
    t.add(cyl(0.5, 0.75, 0.5, 18, S3).translateY(1.75), rot(egg(0.5, 0.15, 0.45, 2.0, 1.05, 0, S3), 0, 0, -0.2), egg(0.12, 0.07, 0.25, 2.32, 1.02, 0, GLOW));
    u.add(egg(0.52, 0.52, 0.52, 0, 0, 0, GLOW), rot(torus(0.82, 0.07, 0, 0, 0, MAG), 1.2, 0.3, 0), rot(torus(0.98, 0.05, 0, 0, 0, BONE), 1.75, -0.35, 0)); u.position.set(0, 2.75, 0);
  },
  manta(t, u) { // flier: a ray with raked wings and a whip tail
    t.add(egg(2.4, 0.42, 0.8, 0.2, 1.2, 0, S1), egg(1.0, 0.24, 0.42, 1.35, 1.42, 0, S3), egg(0.32, 0.09, 0.26, 2.15, 1.38, 0, GLOW), rot(egg(1.2, 0.18, 0.42, -0.45, 1.5, 0, MAG, 0.55), 0, 0, 0.06));
    both(s => { const w = new THREE.Group(); w.position.set(0, 1.12, s * 0.45); w.rotation.x = -s * 0.16; t.add(w); w.add(plate([[1.7, 0], [1.35, s * 1.0], [0.1, s * 2.3], [-1.5, s * 3.5], [-1.15, s * 2.1], [-1.35, s * 1.0], [-1.6, 0]], 0, 0.1, S2, 0.1)); w.add(plate([[0.95, s * 0.95], [-0.05, s * 2.05], [-1.2, s * 3.05], [-0.85, s * 1.9], [-0.75, s * 1.0]], 0.2, 0.03, MAG, 0.05), horn([[1.75, 0.08, s * 0.2], [1.4, 0.08, s * 1.05], [0.1, 0.08, s * 2.4], [-1.6, 0.08, s * 3.6]], 0.09, 0.03, BONE), horn([[-1.6, 0.05, s * 0.4], [-1.42, 0.05, s * 1.1], [-1.28, 0.05, s * 2.0]], 0.07, 0.05, GLOW)); t.add(horn([[2.2, 1.15, s * 0.4], [2.75, 1.1, s * 0.55], [3.2, 1.1, s * 0.35]], 0.11, 0.02, BONE)); });
    t.add(horn([[-1.9, 1.2, 0], [-3.0, 1.25, 0], [-4.0, 1.5, 0], [-4.7, 1.95, 0]], 0.2, 0.03, S2), egg(0.09, 0.2, 0.05, -4.75, 2.05, 0, GLOW)); both(s => t.add(horn([[-1.7, 1.35, s * 0.3], [-2.2, 1.9, s * 0.6], [-2.8, 2.2, s * 0.7]], 0.14, 0.02, MAG)));
    u.add(egg(0.28, 0.2, 0.24, 0, 0, 0, S3), xc(0.04, 0.07, 0.8, 0.45, -0.03, 0, BONE), egg(0.07, 0.07, 0.07, 0.88, -0.03, 0, GLOW)); u.position.set(1.3, 0.72, 0);
  },
  needle(t, u) { // siege beam: a spine-thin gun longer than its carriage
    t.add(egg(2.9, 0.55, 1.45, -0.5, 1.0, 0, S2), egg(2.6, 0.7, 1.2, -0.7, 1.15, 0, S1, 0.5)); both(s => { t.add(rot(egg(1.5, 0.3, 0.5, -0.9, 1.0, s * 1.25, MAG, 0.55), s * 0.25, 0, 0), horn([[0.7, 1.0, s * 0.8], [1.8, 1.15, s * 1.5], [2.6, 0.6, s * 1.85], [2.7, 0.06, s * 1.95]], 0.24, 0.1, BONE), horn([[-1.9, 1.05, s * 0.8], [-2.8, 1.2, s * 1.5], [-3.4, 0.6, s * 1.85], [-3.5, 0.06, s * 1.95]], 0.24, 0.1, BONE)); keel(t, 1.3, -2.4, s * 0.75, 0.5); });
    t.add(cyl(0.62, 0.8, 0.5, 18, S3).translateY(1.75));
    const g = new THREE.Group(); g.rotation.z = 0.2; u.add(g); g.add(egg(1.35, 0.52, 0.62, -0.7, 0.35, 0, S1), rot(egg(1.05, 0.3, 0.5, -0.8, 0.62, 0, MAG, 0.55), 0, 0, 0.05), egg(0.35, 0.34, 0.34, -1.95, 0.35, 0, GLOW), xc(0.05, 0.2, 6.2, 3.4, 0.35, 0, S3), xc(0.025, 0.035, 0.9, 6.8, 0.35, 0, GLOW));
    for (const [x, r] of [[1.3, 0.46], [2.4, 0.4], [3.5, 0.34], [4.6, 0.28]]) g.add(rot(torus(r, 0.06, x, 0.35, 0, x === 2.4 ? MAG : BONE), 0, Math.PI / 2, 0), rot(torus(r * 0.62, 0.035, x, 0.35, 0, GLOW), 0, Math.PI / 2, 0)); both(s => g.add(horn([[0.3, 0.35 + s * 0.4, 0], [2.2, 0.35 + s * 0.46, 0], [4.9, 0.35 + s * 0.22, 0]], 0.06, 0.02, BONE))); u.position.set(-0.5, 2.05, 0);
  },
  strider(t, u) { // super unit: four arched legs carry a shelled body high above the field
    const Y = 5.0; t.add(egg(3.1, 0.95, 2.1, -0.3, Y, 0, S2), egg(2.9, 1.25, 1.9, -0.4, Y + 0.25, 0, S1, 0.5), rot(egg(1.5, 0.35, 1.1, -1.35, Y + 1.12, 0, MAG, 0.5), 0, 0, 0.3), egg(1.5, 0.45, 1.1, 0, Y - 0.8, 0, S3), egg(0.75, 0.3, 0.75, 0, Y - 1.15, 0, GLOW));
    both(s => { t.add(rot(egg(1.9, 0.4, 0.7, -0.2, Y + 0.45, s * 1.55, MAG, 0.55), s * 0.5, 0, 0)); for (let i = 0; i < 3; i++) t.add(horn([[-1.4 - i * 0.55, Y + 1.15 - i * 0.2, s * 0.5], [-2.2 - i * 0.6, Y + 2.0 - i * 0.25, s * 0.8], [-3.0 - i * 0.6, Y + 2.3 - i * 0.35, s * 0.85]], 0.17, 0.02, BONE));
      for (const f of [1, -1]) { const x = f * 1.5 - 0.2, X = f * 4.0 - 0.2, Z = s * 4.1, hip = new THREE.Group(), L = new THREE.Group(); hip.position.set(x, Y - 0.1, s * 1.75); L.position.set(-x, 0.1 - Y, -s * 1.75); hip.add(L); t.add(hip); LEGS.push([hip, f, s]); t.add(egg(0.7, 0.62, 0.7, x, Y - 0.1, s * 1.75, S3)); L.add(horn([[x, Y - 0.1, s * 1.75], [x + f * 0.75, Y + 1.0, s * 2.45], [x + f * 1.45, Y + 1.05, s * 3.1]], 0.46, 0.33, S1, 12), rot(egg(0.75, 0.34, 0.5, x + f * 0.85, Y + 1.12, s * 2.5, MAG, 0.6), s * 0.35, -s * f * 0.75, f * -0.2), egg(0.45, 0.45, 0.45, x + f * 1.45, Y + 1.0, s * 3.1, BONE), horn([[x + f * 1.45, Y + 1.0, s * 3.1], [X + f * 0.15, 3.2, Z - s * 0.1], [X, 1.4, Z], [X + f * 0.12, 0.12, Z + s * 0.12]], 0.36, 0.12, S2, 12), horn([[x + f * 1.75, Y + 0.35, s * 3.45], [X + f * 0.42, 3.2, Z + s * 0.12], [X + f * 0.24, 1.6, Z + s * 0.12]], 0.07, 0.04, GLOW));
        for (const a of [-0.8, 0.4, 1.6]) { const q = Math.atan2(s, f) + (a - 0.4), cx = X + f * 0.1, cz = Z + s * 0.1; L.add(horn([[cx, 0.35, cz], [cx + Math.cos(q) * 0.55, 0.3, cz + Math.sin(q) * 0.55], [cx + Math.cos(q) * 0.95, 0.02, cz + Math.sin(q) * 0.95]], 0.14, 0.03, BONE)); } } });
    u.add(egg(1.35, 0.72, 0.95, 0.4, 0, 0, S2), rot(egg(1.4, 0.55, 0.9, 0.25, 0.2, 0, MAG, 0.5), 0, 0, -0.12), egg(0.4, 0.3, 0.34, 1.6, -0.05, 0, S3), egg(0.24, 0.2, 0.24, 1.9, -0.05, 0, GLOW)); both(s => u.add(horn([[1.0, -0.05, s * 0.7], [2.3, 0.0, s * 0.95], [3.5, -0.18, s * 0.45]], 0.24, 0.05, BONE), horn([[0.3, 0.45, s * 0.5], [-0.3, 1.2, s * 0.75], [-1.1, 1.65, s * 0.8]], 0.15, 0.02, BONE))); u.position.set(2.75, Y + 0.1, 0);
  },
};
let S;
export function build() {
  if (N === 'hound') { S = makeHound(); return S; }
  if (KIT[N]) { MAT.SUIT.color.set(K1); MAT.SUIT_D.color.set(K2); MAT.VEST.color.set(K3); MAT.BOOT.color.set(K3); MAT.GLOVE.color.set(K3);
    S = makeSoldier(KIT[N][0](), { gear: KIT[N][1] }); S.tank.scale.setScalar(1.16); return S; } // taller than a human
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret); BUILD[N](tank, turret); lit(tank); return { tank, turret };
}
export function pose(n, t) {
  if (S) return S.pose(n, t);
  for (const [hip, f, s] of LEGS) { // diagonal pairs step together: swing the raised leg forward, push back with the planted one
    const a = (t + (f * s > 0 ? 0 : 0.5)) * Math.PI * 2, w = n === 'walk' ? 1 : 0, yaw = Math.cos(a) * 0.2 * w, up = Math.max(0, -Math.sin(a)) * 0.2 * w;
    hip.rotation.set(-s * up, s * yaw, f * up * 0.5, 'YXZ');
  }
}
