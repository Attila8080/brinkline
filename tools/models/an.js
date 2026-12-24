import { THREE, M, V, at, box, cyl, sph, bar, lit } from './kit.js';
import { MAT, makeSoldier } from './soldier.js';
// Brinkline android side (working name "the Lattice"), one file: an.js?n=<unit>. Same look as its buildings (an-bld.js): clean
// white casings on a black frame, thin red light, one red eye. Foot units use the shared soldier skeleton, stripped to a frame
// and re-cased, and they stand to fire. Faces +X, Y up, 1 unit ~ 1 m. Team parts use MAG like every other model.
const N = new URLSearchParams(location.search).get('n') || 'picket';
const o = { flat: false }, WHITE = M(0xd9d6cc, { r: 0.35, m: 0.05, ...o }), GREY = M(0x9a9c9b, { r: 0.45, m: 0.2, ...o }), BLACK = M(0x24272a, { r: 0.4, m: 0.45, ...o }), FRAME = M(0x363b3f, { r: 0.4, m: 0.6, ...o }), RED = M(0xff4a38, { e: 0xff1a10, ...o }), MAG = M(0xff00ff, { r: 0.4, ...o });
const both = f => { f(1); f(-1); };
const rot = (m, x = 0, y = 0, z = 0) => { m.rotation.set(x, y, z); return m; };
// a casing: box with rounded corners, standing on y
function pod(w, h, d, x, y, z, m, r = 0.35) {
  r = Math.min(r, w * 0.45, d * 0.45); const s = new THREE.Shape(), e = Math.min(r * 0.4, h * 0.4), a = w / 2 - e, b = d / 2 - e;
  s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, h - 2 * e), bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelSegments: 3, curveSegments: 5 }); g.rotateX(-Math.PI / 2); g.translate(0, e, 0); return at(new THREE.Mesh(g, m), x, y, z);
}
// the same casing lying along +X: profile in height and width, length l from x
const podX = (l, h, d, x, y, z, m, r = 0.3) => { const p = pod(h, l, d, 0, 0, 0, m, r); p.rotation.z = -Math.PI / 2; return at(p, x, y, z); };
const xc = (r1, r2, len, x, y, z, m, seg = 16) => at(rot(cyl(r1, r2, len, seg, m), 0, 0, -Math.PI / 2), x, y, z); // along +X, r1 in front
const zc = (r, len, x, y, z, m, seg = 24) => at(rot(cyl(r, r, len, seg, m), Math.PI / 2), x, y, z); // an axle
const ringY = (R, r, y, m) => at(rot(new THREE.Mesh(new THREE.TorusGeometry(R, r, 8, 40), m), Math.PI / 2), 0, y, 0);
const eye = (g, r, x, y, z = 0) => g.add(at(sph(r, WHITE, 28, 18), x, y, z), at(sph(r * 0.6, BLACK, 24, 16), x + r * 0.56, y, z), at(sph(r * 0.37, RED, 18, 12), x + r * 0.88, y, z)); // the red eye, as on the Mainframe
const grp = (p, name, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); p.add(g); return g; }; // a named part stays in one piece when the unit breaks
const flash = (g, x, y, s, z = 0) => { const f = new THREE.Mesh(new THREE.OctahedronGeometry(s), RED); f.scale.set(1.8, 0.8, 0.8); f.position.set(x, y, z); f.visible = false; f.name = 'flash'; g.add(f); };
const showFlash = w => w.traverse(q => { if (q.name.startsWith('flash')) q.visible = true; });

// ---------- foot units ----------
function chassis(J, k = {}) { // strip the human soldier to its joints and case it again
  const body = J.torso.parent, wide = k.wide || 1; for (const [j, n] of [['head', 'head'], ['torso', 'torso'], ['shR', 'armR'], ['shL', 'armL'], ['elR', 'handR'], ['elL', 'handL'], ['hipR', 'thighR'], ['hipL', 'thighL'], ['knR', 'legR'], ['knL', 'legL']]) J[j].name = n;
  for (const g of [body, ...Object.values(J)]) for (const m of [...g.children]) if (m.isMesh) g.remove(m);
  body.add(pod(0.26, 0.2, 0.34, 0, -0.1, 0, FRAME, 0.1));
  J.torso.add(at(cyl(0.09, 0.11, 0.24, 14, BLACK), 0, 0.1, 0), pod(0.36, 0.42, 0.5 * wide, 0, 0.17, 0, MAG, 0.16), pod(0.3, 0.12, 0.4 * wide, 0, 0.53, 0, WHITE, 0.12), pod(0.13, 0.36, 0.34, -0.2, 0.2, 0, WHITE, 0.08), at(box(0.03, 0.05, 0.22, RED), 0.19, 0.42, 0));
  if (k.head) k.head(J.head); else { J.head.add(at(cyl(0.06, 0.07, 0.12, 12, BLACK), 0, 0.05, 0)); eye(J.head, 0.165, 0, 0.21); }
  both(s => { const S = s > 0 ? 'L' : 'R';
    J['sh' + S].add(at(sph(0.1, BLACK, 14, 10), 0, 0, 0), pod(0.23, 0.2, 0.17, 0, -0.06, s * 0.05, WHITE, 0.09), pod(0.09, 0.28, 0.09, 0, -0.3, 0, FRAME, 0.03));
    J['el' + S].add(at(sph(0.065, BLACK, 12, 8), 0, 0, 0), pod(0.14, 0.24, 0.14, 0, -0.27, 0, WHITE, 0.06), pod(0.08, 0.1, 0.08, 0, -0.36, 0, BLACK, 0.03));
    J['hip' + S].add(zc(0.085, 0.16, 0, 0, 0, BLACK, 16), pod(0.17, 0.3, 0.16, 0.01, -0.36, 0, WHITE, 0.07));
    J['kn' + S].add(zc(0.075, 0.17, 0, 0, 0, FRAME, 16), pod(0.09, 0.4, 0.09, -0.02, -0.42, 0, FRAME, 0.03), pod(0.16, 0.24, 0.15, 0.01, -0.34, 0, k.shin || WHITE, 0.06), pod(0.3, 0.08, 0.16, 0.05, -0.48, 0, BLACK, 0.05)); });
}
const stand = (R, body) => { body.position.y = 0.94; R('torso', 0, 0, 0); R('hipL', 0, 0, 0.32); R('knL', 0, 0, -0.18); R('hipR', 0, 0, -0.26); R('knR', 0, 0, -0.1); R('head', 0, 0, 0); };
function carbine() { // white block with a red strip, held level at the hip
  const g = new THREE.Group(); g.add(podX(0.6, 0.15, 0.1, -0.22, 0, 0, WHITE, 0.05), podX(0.2, 0.17, 0.11, -0.1, 0, 0, BLACK, 0.05), xc(0.028, 0.035, 0.42, 0.55, 0.01, 0, BLACK, 10), at(box(0.3, 0.025, 0.11, RED), 0.2, 0.05, 0)); flash(g, 0.88, 0.01, 0.13);
  g.userData.place = (n, gun, R, b, t, w) => { if (n === 'aim' || n === 'fire') { stand(R, b); gun.position.set(0.36, 1.33, -0.17); gun.rotation.set(0, 0, 0); R('shR', -0.1, 0, 0.35); R('elR', 0, 0, 1.2); R('shL', 0.45, 0, 1.05); R('elL', 0, 0, 0.45); if (n === 'fire') showFlash(w); }
    else { gun.position.set(0.3, 1.12, -0.12); gun.rotation.set(0, 0, 0.35); R('torso', 0, 0, 0); R('shR', -0.1, 0, 0.15); R('elR', 0, 0, 1.1); R('shL', 0.3, 0, 0.6); R('elL', 0, 0, 0.9); } };
  return g;
}
function boltGun() { // the Riveter's rail: two black rails with red light between them, on the shoulder
  const g = new THREE.Group(); g.add(podX(0.85, 0.26, 0.24, -0.55, 0.12, 0, WHITE, 0.09), podX(0.26, 0.29, 0.27, -0.2, 0.12, 0, MAG, 0.09)); both(s => g.add(at(box(1.15, 0.06, 0.13, BLACK), 0.72, 0.12 + s * 0.085, 0))); g.add(at(box(1.0, 0.045, 0.05, RED), 0.72, 0.12, 0)); for (const x of [0.45, 0.8, 1.15]) g.add(at(box(0.07, 0.27, 0.18, FRAME), x, 0.12, 0)); flash(g, 1.5, 0.12, 0.2);
  g.userData.place = (n, gun, R, b, t, w) => { if (n === 'aim' || n === 'fire') { stand(R, b); gun.position.set(0.08, 1.5, -0.36); gun.rotation.set(0, 0, 0); R('shR', -0.25, 0, 0.9); R('elR', 0, 0, 1.2); R('shL', -0.3, 0, 1.35); R('elL', 0, 0, 0.4); if (n === 'fire') showFlash(w); }
    else { gun.position.set(0.05, 1.46, -0.36); gun.rotation.set(0, 0, 0.55); R('torso', 0, 0, 0); R('shR', -0.2, 0, 0.7); R('elR', 0, 0, 1.5); R('shL', 0.1, 0, 0.1); R('elL', 0, 0, 0.3); } };
  return g;
}
function welder() { // the Mender's tool: a bright point on a short arm
  const g = new THREE.Group(); g.add(podX(0.3, 0.15, 0.13, -0.12, 0, 0, MAG, 0.05), xc(0.02, 0.04, 0.3, 0.32, 0, 0, BLACK, 10), at(sph(0.05, RED, 10, 8), 0.5, 0, 0)); flash(g, 0.6, 0, 0.13);
  g.userData.place = (n, gun, R, b, t, w) => { R('torso', 0, 0, 0); if (n === 'aim' || n === 'fire') { stand(R, b); gun.position.set(0.62, 1.1, -0.28); gun.rotation.set(0, 0, -0.25); R('shR', -0.1, 0, 0.75); R('elR', 0, 0, 0.6); R('shL', 0.1, 0, 0.9); R('elL', 0, 0, 0.7); if (n === 'fire') showFlash(w); } else { gun.position.set(0.42, 0.98, -0.34); gun.rotation.set(0, 0, 0); R('shR', -0.1, 0, 0.3); R('elR', 0, 0, 1.1); R('shL', 0.1, 0, 0.1); R('elL', 0, 0, 0.4); } };
  return g;
}
const armBack = (J, s) => { const a = [-0.24, 0.5, s * 0.14], b = [-0.42, 1.05, s * 0.42], c = [0.16, 1.3, s * 0.5], d = [0.42, 1.0, s * 0.46]; J.torso.add(bar(a, b, 0.045, WHITE, 10), bar(b, c, 0.038, WHITE, 10), bar(c, d, 0.025, FRAME, 8), at(sph(0.07, BLACK, 12, 8), ...b), at(sph(0.06, BLACK, 12, 8), ...c), at(sph(0.045, RED, 10, 8), ...d)); }; // robot arms from the Foundry, worn
const mendGear = J => { chassis(J); J.torso.add(pod(0.26, 0.5, 0.42, -0.36, 0.12, 0, WHITE, 0.09), pod(0.27, 0.1, 0.43, -0.36, 0.42, 0, MAG, 0.09)); both(s => armBack(J, s)); };
function projector() { // the Cipher holds nothing: a red lens in an open palm
  const g = new THREE.Group(); g.add(rot(new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 28), BLACK), 0, Math.PI / 2, 0), at(sph(0.06, RED, 12, 8), 0, 0, 0)); 
  for (const [x, r] of [[0.35, 0.2], [0.65, 0.29], [0.95, 0.38]]) { const f = at(rot(new THREE.Mesh(new THREE.TorusGeometry(r, 0.018, 6, 36), RED), 0, Math.PI / 2, 0), x, 0, 0); f.visible = false; f.name = 'flash'; g.add(f); }
  g.userData.place = (n, gun, R, b, t, w) => { R('torso', 0, 0, 0); if (n === 'aim' || n === 'fire') { stand(R, b); gun.position.set(0.76, 1.46, -0.33); gun.rotation.set(0, 0, 0); R('shR', 0, 0, 1.5); R('elR', 0, 0, 0.05); R('shL', 0.15, 0, -0.1); R('elL', 0, 0, 0.3); if (n === 'fire') showFlash(w); } else { gun.position.set(0.48, 1.12, -0.33); gun.rotation.set(0, 0, 0.3); R('shR', 0, 0, 0.2); R('elR', 0, 0, 1.2); R('shL', 0.05, 0, 0); R('elL', 0, 0, 0.15); } };
  return g;
}
const cipherGear = J => { // tall flat head with a ring of aerials behind it, long coat of panels
  chassis(J, { shin: BLACK, head: h => { h.add(at(cyl(0.05, 0.06, 0.14, 12, BLACK), 0, 0.05, 0), pod(0.22, 0.38, 0.2, 0, 0.1, 0, BLACK, 0.09), at(sph(0.075, RED, 16, 12), 0.09, 0.32, 0), pod(0.1, 0.42, 0.24, -0.09, 0.09, 0, WHITE, 0.05)); const r = at(rot(new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.028, 8, 40), MAG), 0, Math.PI / 2, 0), -0.16, 0.3, 0); h.add(r); for (let i = 0; i < 7; i++) { const a = -0.3 + i * 0.62; h.add(bar([-0.16, 0.3 + Math.sin(a) * 0.33, Math.cos(a) * 0.33], [-0.2, 0.3 + Math.sin(a) * 0.5, Math.cos(a) * 0.5], 0.013, FRAME, 6)); } } });
  both(s => J.torso.add(rot(pod(0.07, 0.78, 0.26, -0.24, -0.74, s * 0.16, WHITE, 0.04), 0, 0, -0.08), rot(pod(0.075, 0.1, 0.27, -0.2, -0.72, s * 0.16, MAG, 0.04), 0, 0, -0.08), rot(pod(0.22, 0.6, 0.06, -0.02, -0.6, s * 0.29, WHITE, 0.04), s * -0.1)));
};
const riveterGear = J => { chassis(J, { wide: 1.12 }); J.torso.add(pod(0.2, 0.34, 0.4, -0.33, 0.18, 0, BLACK, 0.07)); for (const z of [-0.12, 0, 0.12]) J.torso.add(at(cyl(0.035, 0.035, 0.4, 10, RED), -0.36, 0.5, z)); both(s => J[s > 0 ? 'shL' : 'shR'].add(pod(0.27, 0.14, 0.23, 0, 0.0, s * 0.05, MAG, 0.09))); };
const KIT = { picket: [carbine, J => { chassis(J); both(s => J[s > 0 ? 'shL' : 'shR'].add(pod(0.25, 0.09, 0.19, 0, 0.06, s * 0.05, MAG, 0.08))); }], riveter: [boltGun, riveterGear], mender: [welder, mendGear], cipher: [projector, cipherGear] };

// ---------- vehicles ----------
const LEGS = []; // walkers: { hip, knee, f: 1 front / -1 back / 0 two-legged, s: side }
function trackPod(t, l, h, w, x, y, z, m = BLACK) { const p = grp(t, 'track'); // a closed track: rounded casing with ribs
  const s = new THREE.Shape(), R = h / 2, L = l / 2 - R; s.absarc(L, 0, R, -Math.PI / 2, Math.PI / 2, false); s.absarc(-L, 0, R, Math.PI / 2, Math.PI * 1.5, false); const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 10 }); g.translate(0, 0, -w / 2); p.add(at(new THREE.Mesh(g, m), x, y + R, z));
  for (let i = 0; i < Math.floor(2 * L / 0.32); i++) p.add(at(box(0.12, 0.06, w + 0.02, FRAME), x - L + 0.16 + i * 0.32, y + h, z)); for (const e of [-1, 1]) for (let k = 1; k < 6; k++) { const a = k * Math.PI / 6; p.add(at(rot(box(0.06, 0.12, w + 0.02, FRAME), 0, 0, e * (Math.PI / 2 - a)), x + e * (L + Math.sin(a) * R), y + R + Math.cos(a) * R, z)); }
  return p;
}
const BUILD = {
  roller(t, u) { // scout: one big wheel with the eye riding inside its hub line
    const R = 1.5, wh = grp(t, 'wheel'); wh.add(at(new THREE.Mesh(new THREE.TorusGeometry(R - 0.24, 0.27, 12, 48), BLACK), 0, R, 0), at(new THREE.Mesh(new THREE.TorusGeometry(R - 0.52, 0.1, 10, 48), MAG), 0, R, 0)); for (let i = 0; i < 28; i++) { const a = i * Math.PI / 14; wh.add(at(rot(box(0.12, 0.07, 0.42, FRAME), 0, 0, a), Math.sin(a) * -(R + 0.01), R + Math.cos(a) * (R + 0.01), 0)); }
    both(s => t.add(at(rot(new THREE.Mesh(new THREE.TorusGeometry(R - 0.5, 0.05, 8, 40), RED)), 0, R, s * 0.17), pod(1.5, 1.15, 0.36, 0, R - 0.55, s * 0.42, WHITE, 0.16), pod(1.0, 0.24, 0.4, 0, R + 0.34, s * 0.43, MAG, 0.12), rot(pod(0.95, 0.16, 0.14, 0.95, R - 0.25, s * 0.5, WHITE, 0.06), 0, 0, 0), xc(0.045, 0.06, 0.7, 1.55, R - 0.17, s * 0.5, BLACK, 10), bar([-0.6, R - 0.3, s * 0.45], [-1.75, 0.35, s * 0.62], 0.07, FRAME, 10), at(sph(0.2, BLACK, 14, 10), -1.8, 0.2, s * 0.64)));
    u.add(at(cyl(0.12, 0.16, 0.5, 14, BLACK), 0, 0.1, 0)); eye(u, 0.42, 0, 0.62); u.add(rot(pod(0.5, 0.1, 0.5, -0.14, 0.95, 0, MAG, 0.15), 0, 0, 0.1), bar([-0.2, 0.9, 0.2], [-0.35, 1.65, 0.25], 0.02, FRAME, 6)); u.position.set(-0.1, 2 * R - 0.05, 0);
  },
  mule(t, u) { // carrier: a box on four legs, two squads folded up in racks along its sides
    const Y = 1.75; t.add(podX(4.6, 1.0, 1.7, -2.3, Y + 0.45, 0, WHITE, 0.4), podX(4.2, 0.3, 1.3, -2.1, Y - 0.1, 0, BLACK, 0.12), podX(3.6, 0.22, 1.2, -1.95, Y + 1.0, 0, MAG, 0.1), at(box(3.4, 0.05, 0.1, RED), -0.1, Y + 1.13, 0));
    both(s => { t.add(pod(3.1, 0.18, 0.8, -0.1, Y - 0.05, s * 1.15, BLACK, 0.08), pod(3.1, 0.12, 0.7, -0.1, Y + 1.12, s * 1.1, WHITE, 0.08)); for (let i = 0; i < 4; i++) { const x = -1.3 + i * 0.8; t.add(pod(0.46, 0.55, 0.4, x, Y + 0.2, s * 1.14, i % 2 ? WHITE : MAG, 0.12), at(sph(0.17, WHITE, 14, 10), x, Y + 0.92, s * 1.14), at(sph(0.08, RED, 10, 8), x, Y + 0.92, s * 1.28)); } // folded androids
      for (const f of [1, -1]) { const hip = grp(t, 'thigh'), knee = grp(hip, 'leg'); hip.position.set(f * 1.95, Y + 0.2, s * 0.98); hip.add(zc(0.36, 0.44, 0, 0, 0, BLACK), zc(0.2, 0.5, 0, 0, 0, MAG), rot(pod(0.48, 1.0, 0.34, f * 0.17, -1.0, s * 0.1, WHITE, 0.15), 0, 0, f * 0.18)); knee.position.set(f * 0.3, -1.0, s * 0.1); knee.add(zc(0.2, 0.38, 0, 0, 0, BLACK), bar([0, 0, 0], [-f * 0.28, -0.85, 0], 0.11, FRAME, 12), pod(0.6, 0.16, 0.46, -f * 0.24, -0.95, 0, BLACK, 0.12)); LEGS.push({ hip, knee, f, s }); } });
    t.add(pod(0.7, 0.5, 0.8, 2.25, Y + 0.25, 0, BLACK, 0.2)); eye(u, 0.4, 0, 0); u.add(xc(0.05, 0.07, 0.8, 0.55, -0.32, 0, BLACK, 10)); u.position.set(2.65, Y + 0.72, 0);
  },
  anvil(t, u) { // tank: four track pods, a flat white hull and twin rails; the feet between the tracks come down when it anchors
    both(s => { for (const f of [1, -1]) { trackPod(t, 3.1, 1.15, 0.85, f * 1.75, 0, s * 1.55).add(podX(2.5, 0.34, 0.95, f * 1.75 - 1.25, 1.22, s * 1.56, MAG, 0.12)); } t.add(pod(0.6, 1.0, 0.6, 0, 0.18, s * 1.6, FRAME, 0.15), pod(0.9, 0.16, 0.8, 0, 0.06, s * 1.6, BLACK, 0.12), at(box(1.7, 0.07, 0.06, RED), 1.8, 1.0, s * 2.0)); });
    t.add(podX(6.0, 0.95, 2.5, -3.0, 1.05, 0, WHITE, 0.4), podX(5.4, 0.3, 2.1, -2.7, 1.5, 0, GREY, 0.12), pod(0.3, 0.5, 1.5, 2.95, 0.8, 0, BLACK, 0.12), at(box(0.05, 0.09, 1.2, RED), 3.12, 1.1, 0), pod(1.1, 0.35, 1.7, -2.2, 1.6, 0, BLACK, 0.2)); for (let i = 0; i < 4; i++) t.add(at(box(0.1, 0.05, 1.3, RED), -2.55 + i * 0.24, 1.97, 0));
    u.add(at(cyl(1.0, 1.15, 0.3, 32, BLACK), 0, 0.1, 0), pod(2.4, 0.85, 2.0, -0.2, 0.2, 0, WHITE, 0.6), pod(1.5, 0.2, 1.3, -0.45, 1.0, 0, MAG, 0.4)); eye(u, 0.45, 0.75, 0.72); both(s => u.add(podX(1.7, 0.6, 0.5, -0.3, 0.62, s * 1.15, MAG, 0.16), xc(0.12, 0.15, 3.0, 2.8, 0.62, s * 1.15, BLACK), xc(0.2, 0.2, 0.55, 4.1, 0.62, s * 1.15, FRAME), at(box(1.6, 0.05, 0.05, RED), 2.6, 0.78, s * 1.15))); u.position.set(-0.3, 1.75, 0);
  },
  relay(t, u) { // no gun: a mast that carries the Link further
    both(s => trackPod(t, 4.0, 0.95, 0.7, 0, 0, s * 1.25)); t.add(podX(3.7, 0.9, 2.0, -1.85, 1.1, 0, WHITE, 0.35), podX(3.0, 0.24, 2.1, -1.5, 1.2, 0, MAG, 0.1), pod(0.5, 0.5, 1.2, 1.8, 0.75, 0, BLACK, 0.15), at(box(0.05, 0.09, 0.9, RED), 2.06, 1.0, 0));
    t.add(at(cyl(0.6, 0.8, 0.4, 28, BLACK), 0, 1.7, 0), at(cyl(0.2, 0.32, 3.6, 20, WHITE), 0, 3.5, 0)); for (const [y, r] of [[2.7, 0.95], [3.5, 0.78], [4.3, 0.6]]) { t.add(ringY(r, 0.09, y, y === 3.5 ? MAG : BLACK), ringY(r - 0.13, 0.045, y, RED)); for (let i = 0; i < 3; i++) { const a = i * 2.094 + y; t.add(bar([0, y, 0], [Math.cos(a) * r, y, Math.sin(a) * r], 0.045, FRAME, 8)); } }
    eye(u, 0.5, 0, 0); both(s => u.add(bar([-0.1, 0.1, s * 0.4], [-0.2, 0.55, s * 1.05], 0.05, FRAME, 8), pod(0.12, 0.7, 0.36, -0.2, 0.3, s * 1.1, MAG, 0.05))); u.position.set(0, 5.6, 0);
  },
  quiver(t, u) { // missile carrier: twelve cells, each missile picks its own target
    both(s => trackPod(t, 6.2, 1.05, 0.8, 0, 0, s * 1.45).add(podX(4.6, 0.28, 0.9, -2.5, 1.2, s * 1.48, MAG, 0.1), at(box(3.0, 0.07, 0.05, RED), -0.4, 1.02, s * 1.9))); t.add(podX(5.9, 0.85, 2.3, -2.95, 1.15, 0, WHITE, 0.35), pod(1.5, 0.75, 2.2, 2.1, 1.4, 0, WHITE, 0.4), pod(1.0, 0.16, 1.5, 2.0, 2.1, 0, MAG, 0.25)); eye(t, 0.36, 2.75, 1.85);
    u.add(at(cyl(0.95, 1.1, 0.35, 28, BLACK), 0, 0.1, 0)); both(s => u.add(pod(0.8, 1.2, 0.26, -0.1, 0.1, s * 1.25, FRAME, 0.1))); const b = grp(u, 'launcher', 0, 1.15, 0); b.rotation.z = 0.5; b.add(podX(2.6, 1.35, 2.2, -1.4, 0, 0, WHITE, 0.3), podX(0.5, 1.42, 2.27, -0.6, 0, 0, MAG, 0.3), podX(0.14, 1.15, 2.0, 1.14, 0, 0, BLACK, 0.12)); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) b.add(xc(0.17, 0.17, 0.12, 1.25, -0.36 + j * 0.36, -0.72 + i * 0.48, FRAME, 18), xc(0.03, 0.12, 0.24, 1.36, -0.36 + j * 0.36, -0.72 + i * 0.48, RED, 14)); u.position.set(-1.3, 1.85, 0);
  },
  kite(t, u) { // flier: the Drone tower's drone, grown up, with a claw that holds on to vehicles
    const Y = 1.3; t.add(podX(2.9, 0.75, 1.3, -1.5, Y, 0, WHITE, 0.32), podX(2.0, 0.2, 0.85, -1.3, Y + 0.42, 0, MAG, 0.09)); eye(t, 0.42, 1.3, Y); for (const a of [-1, 1]) for (const s of [-1, 1]) { const x = a * 1.75 - 0.1, z = s * 1.95, ro = grp(t, 'rotor'); ro.add(bar([a * 0.8 - 0.1, Y + 0.1, s * 0.45], [x, Y + 0.25, z], 0.13, FRAME, 10), at(rot(new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.1, 10, 40), WHITE), Math.PI / 2), x, Y + 0.35, z), at(rot(new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.115, 10, 14, 1.5), MAG), Math.PI / 2, 0, a > 0 ? (s > 0 ? 0 : -1.5) : (s > 0 ? 1.6 : 3.2)), x, Y + 0.35, z), at(cyl(0.2, 0.2, 0.3, 16, BLACK), x, Y + 0.33, z), at(sph(0.07, RED, 10, 8), x, Y + 0.5, z)); for (let k = 0; k < 3; k++) ro.add(at(rot(box(1.75, 0.03, 0.16, BLACK), 0, k * Math.PI / 3 + a + s, 0), x, Y + 0.38, z)); }
    u.add(at(cyl(0.28, 0.34, 0.3, 18, BLACK), 0, 0, 0), at(sph(0.2, RED, 14, 10), 0, -0.2, 0)); for (let i = 0; i < 3; i++) { const a = i * 2.094; u.add(bar([Math.cos(a) * 0.25, -0.05, Math.sin(a) * 0.25], [Math.cos(a) * 0.62, -0.3, Math.sin(a) * 0.62], 0.055, FRAME, 8), bar([Math.cos(a) * 0.62, -0.3, Math.sin(a) * 0.62], [Math.cos(a) * 0.3, -0.72, Math.sin(a) * 0.3], 0.045, WHITE, 8)); } u.position.set(0.1, Y - 0.45, 0);
  },
  paragon(t, u) { // super unit: one android the height of a building
    const Y = 4.3; t.add(pod(1.7, 1.0, 2.2, 0, Y - 0.45, 0, FRAME, 0.45), pod(1.85, 0.5, 1.3, 0, Y - 0.6, 0, WHITE, 0.4), at(cyl(0.8, 0.95, 0.6, 28, BLACK), 0, Y + 0.7, 0));
    both(s => { const hip = grp(t, 'thigh'), knee = grp(hip, 'leg'); hip.position.set(0, Y, s * 1.35); hip.add(zc(0.62, 0.7, 0, 0, 0, BLACK), zc(0.36, 0.8, 0, 0, 0, RED), pod(1.25, 1.6, 1.1, 0.08, -1.85, s * 0.1, WHITE, 0.4), pod(1.32, 0.36, 1.17, 0.08, -0.85, s * 0.1, MAG, 0.4)); knee.position.set(0.05, -2.0, s * 0.1); 
      knee.add(zc(0.48, 1.05, 0, 0, 0, BLACK), pod(0.6, 1.9, 0.6, -0.1, -1.95, 0, FRAME, 0.2), pod(1.15, 1.35, 1.12, 0.05, -1.72, 0, WHITE, 0.4), pod(0.3, 0.7, 0.75, 0.62, -0.75, 0, MAG, 0.12), at(box(0.06, 0.8, 0.12, RED), 0.65, -1.25, 0), pod(2.1, 0.42, 1.35, 0.3, -2.3, 0, BLACK, 0.3), pod(0.7, 0.35, 1.2, 0.95, -2.12, 0, WHITE, 0.25)); LEGS.push({ hip, knee, f: 0, s }); });
    u.add(pod(1.9, 0.9, 2.3, 0, 0, 0, BLACK, 0.5), pod(2.5, 1.9, 3.5, 0, 0.7, 0, WHITE, 0.8), pod(0.5, 1.15, 2.2, 1.15, 1.05, 0, MAG, 0.22), at(cyl(0.45, 0.45, 0.2, 28, BLACK).rotateZ(Math.PI / 2), 1.42, 1.62, 0), at(sph(0.32, RED, 18, 12), 1.45, 1.62, 0), pod(1.0, 2.0, 2.4, -1.45, 0.8, 0, BLACK, 0.3)); for (let i = 0; i < 4; i++) u.add(at(box(0.06, 0.13, 1.7, RED), -1.96, 1.2 + i * 0.42, 0)); both(s => u.add(at(cyl(0.24, 0.3, 1.0, 18, WHITE), -1.5, 3.1, s * 0.75), at(cyl(0.2, 0.2, 0.1, 16, RED), -1.5, 3.62, s * 0.75)));
    const hd = grp(u, 'head'); hd.add(at(cyl(0.4, 0.5, 0.5, 20, BLACK), 0.1, 2.75, 0)); eye(hd, 0.78, 0.1, 3.5); hd.add(rot(pod(0.95, 0.16, 0.95, -0.15, 4.12, 0, MAG, 0.3), 0, 0, 0.12));
    both(s => { const a = grp(u, 'arm', 0, 2.05, s * 2.25); a.add(at(sph(0.7, BLACK, 22, 14), 0, 0, 0), pod(1.6, 1.0, 1.15, 0, -0.2, s * 0.25, MAG, 0.45), pod(0.6, 1.3, 0.6, 0, -1.55, s * 0.25, FRAME, 0.2)); });
    // right arm: a twin rail cannon; left arm: an open hand
    const ra = grp(u, 'cannon'), la = grp(u, 'hand');
    ra.add(zc(0.42, 0.8, 0, 0.45, -2.5, BLACK), podX(1.9, 1.05, 1.05, -0.1, 0.4, -2.5, WHITE, 0.32), podX(0.4, 1.12, 1.12, 0.5, 0.4, -2.5, MAG, 0.32)); both(q => ra.add(at(box(2.6, 0.24, 0.5, BLACK), 2.9, 0.4 + q * 0.32, -2.5))); ra.add(at(box(2.3, 0.16, 0.2, RED), 2.8, 0.4, -2.5)); for (const x of [2.2, 3.0, 3.8]) ra.add(at(box(0.2, 1.05, 0.66, FRAME), x, 0.4, -2.5));
    la.add(zc(0.42, 0.8, 0, 0.45, 2.5, BLACK), rot(podX(1.7, 0.9, 0.95, 0.1, 0.4, 2.5, WHITE, 0.3), 0, 0, -Math.PI / 2 - 0.35), pod(0.55, 0.6, 0.75, 1.75, -0.45, 2.5, BLACK, 0.2)); for (const q of [-0.26, 0, 0.26]) la.add(bar([1.95, -0.2, 2.5 + q], [2.5, -0.35, 2.5 + q], 0.1, WHITE, 8), bar([2.5, -0.35, 2.5 + q], [2.6, -0.8, 2.5 + q], 0.08, FRAME, 8)); u.position.set(0, Y + 0.95, 0);
  },
};
// ---------- falling to pieces: the android native skill ----------
// pose('broken', t): 0 = pieces lying on the ground, 1 = whole again. Meshes close together move as one piece, each on its own
// curve, and every piece comes to rest on the ground. The red eye stays lit, which is what a player has to shoot at.
const frac = v => v - Math.floor(v), rnd = (i, k) => frac(Math.sin(i * 127.1 + k * 311.7) * 43758.5453);
const partOf = (m, root) => { for (let p = m.parent; p && p !== root; p = p.parent) if (p.name) return p; return null; };
function shatterer(root, count) { // named groups are pieces; whatever is left over is split into `count` more
  root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), list = [], v = V(0, 0, 0), c = V(0, 0, 0);
  root.traverse(m => { if (m.isMesh && !m.name.startsWith('flash')) { const L = inv.clone().multiply(m.matrixWorld), g = m.geometry; g.computeBoundingBox(); list.push({ m, L, part: partOf(m, root), P: inv.clone().multiply(m.parent.matrixWorld).invert(), c: g.boundingBox.getCenter(V(0, 0, 0)).applyMatrix4(L), v: g.boundingBox.getSize(V(0, 0, 0)).length() }); } });
  const named = new Map(), loose = list.filter(q => { if (!q.part) return true; if (!named.has(q.part)) named.set(q.part, []); named.get(q.part).push(q); return false; });
  const seeds = [loose.reduce((a, b) => (b.v > a.v ? b : a)).c.clone()]; // spread the piece centres as far apart as possible
  while (seeds.length < Math.min(count, loose.length)) { let b = null, bd = -1; for (const q of loose) { const d = Math.min(...seeds.map(s => s.distanceTo(q.c))); if (d > bd) { bd = d; b = q; } } seeds.push(b.c.clone()); }
  const parts = seeds.map((s, i) => ({ s, i, q: [] })); for (const q of loose) parts.reduce((a, b) => (b.s.distanceTo(q.c) < a.s.distanceTo(q.c) ? b : a)).q.push(q);
  const size = Math.max(...list.map(q => Math.hypot(q.c.x, q.c.z) + q.v * 0.25)), all = [...parts.filter(p => p.q.length), ...[...named.values()].map((q, i) => ({ i: i + 40, q }))];
  for (const p of all) { p.c = p.q.reduce((a, q) => a.add(q.c), V(0, 0, 0)).divideScalar(p.q.length); const a = Math.atan2(p.c.z, p.c.x) + (rnd(p.i, 1) - 0.5) * 1.6, r = size * (0.35 + 0.6 * rnd(p.i, 2));
    p.to = V(Math.cos(a) * r, 0, Math.sin(a) * r); const w = 1.3 - Math.min(1, Math.max(...p.q.map(q => q.v)) / size); // long pieces lie flatter
    p.rot = new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd(p.i, 3) - 0.5) * 3 * w, (rnd(p.i, 4) - 0.5) * 4, (rnd(p.i, 5) - 0.5) * 3 * w)); let lo = 1e9;
    for (const q of p.q) { const g = q.m.geometry.attributes.position, st = Math.max(1, Math.floor(g.count / 60)); for (let i = 0; i < g.count; i += st) { v.fromBufferAttribute(g, i).applyMatrix4(q.L).sub(p.c).applyQuaternion(p.rot); lo = Math.min(lo, v.y); } } p.to.y = -lo * 0.9; }
  const T = new THREE.Matrix4(), B = new THREE.Matrix4(), Q = new THREE.Quaternion(), I = new THREE.Quaternion(), one = V(1, 1, 1);
  return t => { for (const p of all) { const k0 = Math.min(1, Math.max(0, t * 1.5 - rnd(p.i, 6) * 0.5)), k = t >= 1 ? 1 : k0 * k0 * (3 - 2 * k0); c.copy(p.to).lerp(p.c, k); c.y += Math.sin(k * Math.PI) * size * 0.25; Q.copy(p.rot).slerp(I, k); T.compose(c, Q, one).multiply(B.makeTranslation(-p.c.x, -p.c.y, -p.c.z)); for (const q of p.q) { q.m.matrixAutoUpdate = false; q.m.matrix.copy(q.P).multiply(T).multiply(q.L); q.m.matrixWorldNeedsUpdate = true; } } };
}
let S, ROOT, SHATTER, BROKEN = false;
export function build() {
  if (KIT[N]) { S = makeSoldier(KIT[N][0](), { gear: KIT[N][1] }); S.tank.scale.setScalar(N === 'cipher' ? 1.14 : 1.08); ROOT = S.tank; return S; }
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret); BUILD[N](tank, turret); lit(tank); ROOT = tank; return { tank, turret };
}
export function pose(n, t) {
  if (n === 'broken') { if (!SHATTER) { pose('idle', 0); SHATTER = shatterer(ROOT, KIT[N] ? 2 : N === 'paragon' ? 6 : 5); } BROKEN = true; SHATTER(t); return; }
  if (BROKEN) { BROKEN = false; ROOT.traverse(m => { if (m.isMesh && !m.matrixAutoUpdate) { m.matrixAutoUpdate = true; } }); }
  if (S) return S.pose(n, t);
  for (const { hip, knee, f, s } of LEGS) { const a = (t + ((f ? f * s : s) > 0 ? 0 : 0.5)) * Math.PI * 2, w = n === 'walk' ? 1 : 0; hip.rotation.z = Math.sin(a) * 0.42 * w; knee.rotation.z = -Math.max(0, Math.cos(a)) * 0.6 * w; }
}
