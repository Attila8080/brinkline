import { THREE, C, V, at, cyl, hull3, M } from './kit.js';
import { MAT } from './soldier.js';
import { S1, S2, S3, BONE, GLOW, HIDE, HIDE_D, MAG, egg, horn, rot, plate, torus, xc, both } from './al.js';
// The other two alien clans' bodies (the Veil's are in al.js). Same units, joints and guns' reach, different shapes.
// Elders: ancient and heavy. Domed, layered shells, ram horns, tusks, thick legs. Shards: cut crystal. Flat facets, points, floating pieces.

// Clans have the same units in their own shapes and colours: &clan=veil (default, built in al.js) | elders | shards
// [shell, shell dark, joints, bone, glow, glow light, hide, hide dark]. Shells stay dark or grey so the team colour reads.
export const CLANS = {
  veil: [0x4b4a66, 0x34344a, 0x23232f, 0xbdb6a6, 0x7ff5e6, 0x2fd6c4, 0x5d566f, 0x3f3a50],
  elders: [0x5e4a38, 0x43352a, 0x2a221c, 0xd2c3a0, 0xe0b8ff, 0x9a4fe0, 0x6b5846, 0x4a3c30],
  shards: [0x7d858c, 0x555c64, 0x24282d, 0xe3e8ec, 0xf4fbff, 0xa8d4ff, 0x70777f, 0x4c525a],
};
export const CLAN = new URLSearchParams(location.search).get('clan') || 'veil';
export const K = CLANS[CLAN];

// ---------- Shards: faceted helpers ----------
const F1 = M(K[0], { r: 0.28, m: 0.45 }), F2 = M(K[1], { r: 0.3, m: 0.5 }), F3 = M(K[2], { r: 0.4, m: 0.5 }), ICE = M(K[3], { r: 0.25, m: 0.15 }), FMAG = M(0xff00ff, { r: 0.4 });
// cut like diamonds, as their buildings are (al-bld.js): glassy, and marked `gem` so the facets flash (render-game.html)
const cutOf = new Map(), cut = m => {
  if (m === GLOW || m === F3) return m;
  if (!cutOf.has(m)) { const c = m === FMAG ? m.clone() : M(m === ICE ? 0xeaf6ff : m === F2 ? 0x73899b : 0x9fb6c9, { r: 0.08, m: 0.25 }); c.userData.gem = m === FMAG ? 0.6 : 1; c.envMapIntensity = 5; cutOf.set(m, c); }
  return cutOf.get(m);
};
// a crystal from a to b, thickest (r) at share k of its length, with a second ring of facets above; w flattens it sideways
function shard(a, b, r, m, k = 0.35, n = 5, w = 1) {
  const A = V(...a), B = V(...b), d = B.clone().sub(A), L = d.length(), pts = [[0, 0, 0], [0, L, 0]];
  for (let i = 0; i < n; i++) { const t = i * 2 * Math.PI / n; const u = t + Math.PI / n, y = k + (1 - k) * 0.42; pts.push([Math.cos(t) * r, L * k, Math.sin(t) * r * w], [Math.cos(u) * r * 0.76, L * y, Math.sin(u) * r * 0.76 * w]); }
  const o = hull3(pts, cut(m)); o.position.copy(A); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return o;
}
const facet = (pts, m) => hull3(pts.flatMap(([x, y, z]) => (z ? [[x, y, z], [x, y, -z]] : [[x, y, 0]])), cut(m)); // mirrored left/right

// ---------- hounds: same joints as the Veil hound (makeHound poses them) ----------
export const HOUND = {
  elders(jt, body) { // war boar: a huge hump of shoulder, low heavy head, curled horns, club tail
    body.add(egg(0.56, 0.42, 0.4, 0.28, 0.06, 0, HIDE), egg(0.5, 0.31, 0.32, -0.3, 0, 0, HIDE_D), egg(0.36, 0.3, 0.32, -0.6, 0, 0, HIDE));
    for (const [x, y, a, r, m] of [[0.46, 0.18, -0.35, 1, MAG], [0.16, 0.28, -0.05, 1.08, S1], [-0.16, 0.22, 0.12, 0.98, MAG], [-0.46, 0.14, 0.22, 0.86, S1], [-0.72, 0.05, 0.4, 0.7, MAG]]) body.add(rot(egg(0.27 * r, 0.24 * r, 0.42 * r, x, y, 0, m, 0.5), 0, 0, a)); // overlapping plates like an old beetle
    both(s => { for (let i = 0; i < 3; i++) body.add(horn([[0.4 - i * 0.36, 0.3, s * 0.24], [0.33 - i * 0.36, 0.45, s * 0.36], [0.22 - i * 0.36, 0.5, s * 0.42]], 0.06, 0.015, BONE, 6, 6)); body.add(egg(0.05, 0.05, 0.03, 0.42, -0.06, s * 0.39, GLOW), egg(0.045, 0.045, 0.03, 0.24, -0.1, s * 0.4, GLOW)); });
    const neck = jt('neck', body, 0.66, 0.02, 0); neck.add(egg(0.34, 0.27, 0.27, 0.08, 0.04, 0, HIDE));
    const head = jt('head', neck, 0.34, 0.04, 0); head.add(egg(0.3, 0.2, 0.21, 0.06, 0, 0, HIDE_D), rot(egg(0.26, 0.17, 0.22, 0, 0.06, 0, MAG, 0.5), 0, 0, -0.15), egg(0.13, 0.12, 0.14, 0.3, -0.06, 0, S3));
    both(s => { head.add(egg(0.045, 0.03, 0.03, 0.22, 0.08, s * 0.15, GLOW)); // curled ram horns
      head.add(horn([[-0.04, 0.12, s * 0.16], [-0.24, 0.26, s * 0.3], [-0.34, 0.04, s * 0.42], [-0.16, -0.16, s * 0.45], [0.06, -0.1, s * 0.44], [0.1, 0.04, s * 0.42]], 0.1, 0.02, BONE, 8, 18));
      const j = jt(s > 0 ? 'jawL' : 'jawR', head, 0.24, -0.12, s * 0.09); j.add(horn([[0, 0, 0], [0.16, -0.04, s * 0.05], [0.26, 0.12, s * 0.07], [0.24, 0.24, s * 0.06]], 0.045, 0.01, BONE, 6, 8)); });
    for (const [k, x, z] of [['fL', 0.5, 1], ['fR', 0.5, -1], ['bL', -0.62, 1], ['bR', -0.62, -1]]) { const f = k[0] === 'f', a = jt(k + 'a', body, x, -0.04, z * 0.27), b = (a.add(egg(f ? 0.2 : 0.21, 0.31, 0.15, 0, -0.14, z * 0.04, HIDE), egg(0.16, 0.18, 0.06, 0, -0.06, z * 0.16, S1)), jt(k + 'b', a, f ? -0.04 : 0.06, -0.42, z * 0.04));
      const fx = f ? 0.02 : -0.06; b.add(horn([[0, 0.06, 0], [fx, -0.24, 0], [fx, -0.44, 0]], 0.125, 0.105, HIDE_D), egg(0.09, 0.09, 0.1, 0.06, 0, 0, BONE), egg(0.16, 0.07, 0.13, fx + 0.04, -0.45, 0, S3)); }
    const tail = jt('tail', body, -0.88, 0.02, 0); tail.add(horn([[0.04, 0, 0], [-0.26, 0, 0], [-0.5, 0.1, 0]], 0.12, 0.06, HIDE_D, 7, 10), egg(0.15, 0.13, 0.14, -0.6, 0.14, 0, BONE)); both(s => tail.add(horn([[-0.6, 0.14, s * 0.08], [-0.66, 0.2, s * 0.26]], 0.05, 0.01, BONE, 6, 4)));
  },
  shards(jt, body) { // a cut-glass jackal: wedge head, blade legs, splinters floating along the back, no tail but a trailing spike
    body.add(facet([[0.78, 0.08, 0.06], [0.5, 0.22, 0.13], [0.45, -0.26, 0.05], [0.3, 0.0, 0.27], [-0.1, 0.1, 0.12], [-0.08, -0.08, 0.06]], F1), facet([[0, 0.1, 0.11], [0, -0.07, 0.06], [-0.6, 0.14, 0.19], [-0.6, -0.12, 0.08], [-0.92, 0.1, 0]], F2));
    body.add(facet([[0.62, 0.2, 0.1], [0.34, 0.16, 0.27], [0.3, 0.32, 0], [-0.02, 0.17, 0.1]], FMAG), facet([[-0.3, 0.13, 0.1], [-0.58, 0.14, 0.23], [-0.55, 0.26, 0], [-0.9, 0.15, 0.02]], FMAG));
    for (let i = 0; i < 4; i++) { const x = 0.38 - i * 0.3, h = 0.42 - Math.abs(i - 1) * 0.07; body.add(shard([x + 0.05, 0.36, 0], [x - 0.24, 0.36 + h, 0], 0.075, i % 2 ? ICE : F1, 0.3, 4, 0.5)); } // hovering just clear of the back
    both(s => body.add(shard([0.42, -0.1, s * 0.2], [-0.02, 0.03, s * 0.24], 0.03, GLOW, 0.3, 4)));
    const neck = jt('neck', body, 0.66, 0.1, 0); neck.add(shard([-0.16, -0.08, 0], [0.42, 0.34, 0], 0.15, F2, 0.3, 5));
    const head = jt('head', neck, 0.32, 0.28, 0); head.add(facet([[-0.14, 0.03, 0.14], [-0.06, 0.16, 0.03], [0.12, 0.0, 0.11], [-0.05, -0.09, 0.07], [0.56, -0.05, 0]], F1), facet([[-0.16, 0.07, 0.13], [-0.1, 0.2, 0], [0.2, 0.075, 0.05], [0.05, 0.08, 0.12]], FMAG));
    both(s => { head.add(shard([-0.1, 0.12, s * 0.1], [-0.5, 0.5, s * 0.2], 0.06, ICE, 0.25, 4, 0.5), shard([0.24, 0.045, s * 0.075], [0.02, 0.07, s * 0.14], 0.028, GLOW, 0.4, 4)); // tall ears of crystal
      const j = jt(s > 0 ? 'jawL' : 'jawR', head, 0.02, -0.09, s * 0.05); j.add(shard([-0.05, 0, 0], [0.42, -0.05, s * -0.01], 0.045, ICE, 0.25, 4)); });
    for (const [k, x, z] of [['fL', 0.5, 1], ['fR', 0.5, -1], ['bL', -0.62, 1], ['bR', -0.62, -1]]) { const f = k[0] === 'f', a = jt(k + 'a', body, x, -0.04, z * 0.2), kx = f ? -0.1 : 0.12;
      a.add(shard([0.02, 0.16, 0], [kx, -0.46, z * 0.04], 0.12, F1, 0.3, 4, 0.7)); const b = jt(k + 'b', a, kx, -0.42, z * 0.04); b.add(shard([f ? -0.05 : 0.1, 0.12, 0], [f ? 0.08 : -0.08, -0.54, 0], 0.06, ICE, 0.25, 4, 0.7)); }
    const tail = jt('tail', body, -0.92, 0.1, 0); tail.add(shard([-0.08, 0.02, 0], [-0.75, 0.2, 0], 0.07, F2, 0.25, 4, 0.6), shard([-0.82, 0.22, 0], [-1.02, 0.28, 0], 0.045, GLOW, 0.4, 4));
  },
};

// ---------- infantry: dressed over the shared skeleton (joints already cleared of the human kit) ----------
export const SUIT = {
  elders(J, o) { // broad and stooped: stacked shell collar, ram horns, hanging beard, a mantle down the back
    J.head.position.x += 0.1; J.head.add(egg(0.22, 0.2, 0.2, 0.02, 0.17, 0, S3), rot(egg(0.27, 0.22, 0.25, -0.02, 0.2, 0, MAG, 0.5), 0, 0, -0.15), egg(0.05, 0.035, 0.05, 0.2, 0.2, 0.08, GLOW), egg(0.05, 0.035, 0.05, 0.2, 0.2, -0.08, GLOW));
    both(s => J.head.add(horn([[0, 0.28, s * 0.17], [-0.16, 0.42, s * 0.33], [-0.2, 0.2, s * 0.46], [-0.02, 0.06, s * 0.45], [0.14, 0.14, s * 0.4]], 0.085, 0.015, BONE, 8, 16))); for (const z of [-0.1, 0, 0.1]) J.head.add(horn([[0.17, 0.08, z], [0.24, -0.1, z * 1.2], [0.2, -0.3 + Math.abs(z), z * 1.3]], 0.04, 0.012, BONE, 6, 7)); // beard
    J.torso.add(egg(0.36, 0.38, 0.42, -0.02, 0.32, 0, S1), rot(egg(0.4, 0.3, 0.46, -0.16, 0.46, 0, MAG, 0.5), 0, 0, 0.45), rot(egg(0.4, 0.24, 0.44, -0.2, 0.28, 0, S2, 0.55), 0, 0, 0.75), egg(0.2, 0.24, 0.3, 0.2, 0.22, 0, S2), egg(0.05, 0.08, 0.08, 0.38, 0.3, 0, GLOW));
    J.torso.add(rot(plate([[0, 0.3], [-0.5, 0.36], [-0.95, 0.22], [-0.95, -0.22], [-0.5, -0.36], [0, -0.3]], 0, 0.02, S2, 0.03), 0, 0, 1.25).translateY(0.28).translateX(0.25)); // mantle
    both(s => { const j = J[s > 0 ? 'shL' : 'shR']; j.add(rot(egg(0.27, 0.2, 0.25, 0, -0.02, s * 0.1, MAG, 0.5), s * 0.5, 0, 0), rot(egg(0.25, 0.2, 0.22, 0, -0.11, s * 0.13, S1, 0.55), s * 0.6, 0, 0), egg(0.13, 0.2, 0.13, 0, -0.18, s * 0.03, S2), horn([[0, 0.12, s * 0.14], [-0.03, 0.26, s * 0.26], [-0.08, 0.32, s * 0.3]], 0.05, 0.012, BONE, 6, 6)); J[s > 0 ? 'elL' : 'elR'].add(egg(0.13, 0.2, 0.13, 0, -0.12, 0, S1)); });
    for (const k of ['knR', 'knL']) J[k].add(egg(0.14, 0.14, 0.15, 0.05, 0, 0, BONE), egg(0.15, 0.26, 0.15, -0.01, -0.22, 0, S2), egg(0.2, 0.08, 0.14, 0.05, -0.42, 0, S3));
    if (o.hood) { J.torso.add(egg(0.3, 0.34, 0.34, -0.46, 0.42, 0, S3), rot(torus(0.3, 0.05, -0.46, 0.5, 0, BONE), Math.PI / 2, 0, 0), egg(0.22, 0.2, 0.24, -0.46, 0.66, 0, GLOW)); both(s => J.head.add(horn([[-0.08, 0.36, s * 0.1], [-0.16, 0.66, s * 0.28], [-0.02, 0.92, s * 0.34]], 0.05, 0.015, BONE, 6, 8), horn([[-0.13, 0.58, s * 0.25], [0.06, 0.72, s * 0.44]], 0.035, 0.012, BONE, 6, 5))); } // Binder: antlers, and a pot of light on the back
    if (o.pack === false) both(s => J.torso.add(rot(egg(0.12, 0.3, 0.12, -0.42, 0.62, s * 0.17, S3), 0, 0, 0.25), egg(0.09, 0.09, 0.09, -0.5, 0.9, s * 0.17, GLOW))); // Piercer: two flasks for the big gun
  },
  shards(J, o) { // thin and angular: a blade for a head, splinters standing off the shoulders and a broken halo behind
    J.head.add(facet([[0.2, 0.12, 0.03], [0.12, 0.28, 0.1], [-0.12, 0.24, 0.13], [-0.1, 0.06, 0.08], [0.08, 0.02, 0.05]], F3), facet([[0.17, 0.27, 0.06], [-0.08, 0.27, 0.15], [-0.12, 0.38, 0.06], [-0.3, 0.72, 0]], FMAG), shard([0.17, 0.2, -0.1], [0.17, 0.2, 0.1], 0.035, GLOW, 0.5, 4));
    J.torso.add(facet([[0.24, 0.42, 0.1], [0.12, 0.6, 0.24], [-0.2, 0.56, 0.24], [0.1, 0.02, 0.1], [-0.2, 0.05, 0.12], [-0.28, 0.4, 0.05]], F1), facet([[0.22, 0.56, 0.12], [0.3, 0.42, 0], [0.24, 0.3, 0.13], [0.16, 0.2, 0]], FMAG), at(new THREE.Mesh(new THREE.OctahedronGeometry(0.06), GLOW), 0.32, 0.42, 0));
    for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.62, c = Math.cos(a), z = Math.sin(a); J.torso.add(shard([-0.42, 0.5 + c * 0.24, z * 0.28], [-0.52, 0.5 + c * 0.72, z * 0.74], 0.06, i % 2 ? F1 : ICE, 0.35, 4, 0.5)); } // halo of splinters
    both(s => { const j = J[s > 0 ? 'shL' : 'shR']; j.add(shard([0.02, -0.14, s * 0.02], [-0.06, 0.34, s * 0.34], 0.14, FMAG, 0.35, 4, 0.8), shard([0, 0.04, 0], [0, -0.34, s * 0.02], 0.09, F2, 0.3, 4)); J[s > 0 ? 'elL' : 'elR'].add(shard([-0.1, 0.12, 0], [0.02, -0.32, 0], 0.09, F1, 0.4, 4)); });
    if (o.hood) for (let i = 0; i < 7; i++) { const a = i * 0.898, c = Math.cos(a), z = Math.sin(a); J.torso.add(shard([c * 0.2 - 0.05, 0.02, z * 0.24], [c * 0.42 - 0.08, -0.72, z * 0.46], 0.09, i % 2 ? F2 : FMAG, 0.3, 4, 0.4)); } // Binder: a skirt of hanging crystals
    if (o.pack === false) both(s => J.torso.add(shard([-0.3, 0.3, s * 0.1], [-0.75, 1.15, s * 0.34], 0.1, F2, 0.3, 4, 0.6), shard([-0.46, 0.55, s * 0.16], [-0.68, 0.98, s * 0.3], 0.05, GLOW, 0.4, 4))); // Piercer: two long fins feed the lance
    for (const k of ['knR', 'knL']) J[k].add(shard([0.02, 0.22, 0], [0.05, -0.2, 0], 0.09, ICE, 0.5, 4), shard([0, 0.06, 0], [-0.02, -0.46, 0], 0.11, F2, 0.3, 4));
  },
};
export const GUN = {
  elders(g) { g.add(egg(0.42, 0.14, 0.13, 0.05, 0.02, 0, S2), xc(0.13, 0.09, 0.4, 0.55, 0.02, 0, S3), rot(torus(0.13, 0.035, 0.74, 0.02, 0, BONE), 0, Math.PI / 2, 0), egg(0.09, 0.09, 0.09, 0.7, 0.02, 0, GLOW), horn([[-0.3, 0.1, 0], [0, 0.24, 0], [0.35, 0.16, 0]], 0.05, 0.02, BONE)); },
  shards(g) { g.add(shard([-0.4, 0, 0], [0.98, 0.03, 0], 0.09, F2, 0.3, 4, 0.6), shard([-0.15, 0.12, 0], [0.75, 0.13, 0], 0.055, ICE, 0.25, 4, 0.6), shard([0.05, 0.07, 0], [0.6, 0.08, 0], 0.05, GLOW, 0.4, 4)); },
};

// the Piercers' lance and the Binder's staff, along +X; al.js poses them
export const LANCE = {
  elders(g) { g.add(xc(0.16, 0.13, 0.8, 0.1, 0, 0, S2), xc(0.24, 0.14, 0.5, 0.75, 0, 0, S3), rot(torus(0.24, 0.05, 1.0, 0, 0, BONE), 0, Math.PI / 2, 0), egg(0.1, 0.19, 0.19, 1.0, 0, 0, GLOW), egg(0.28, 0.2, 0.2, -0.4, 0, 0, MAG), horn([[-0.5, 0.1, 0], [0, 0.32, 0], [0.7, 0.26, 0]], 0.055, 0.025, BONE)); for (const x of [0.0, 0.3]) g.add(rot(torus(0.17, 0.035, x, 0, 0, BONE), 0, Math.PI / 2, 0)); },
  shards(g) { g.add(shard([-0.7, 0, 0], [1.75, 0, 0], 0.11, F2, 0.22, 4, 0.6), shard([-0.45, 0.16, 0], [1.1, 0.12, 0], 0.07, FMAG, 0.3, 4, 0.5), shard([0.1, 0.085, 0], [1.5, 0.05, 0], 0.045, GLOW, 0.3, 4)); both(s => g.add(shard([0.5, 0, s * 0.16], [1.45, 0, s * 0.1], 0.045, ICE, 0.3, 4))); },
};
export const STAFF = {
  elders(g) { g.add(horn([[-0.8, 0, 0], [-0.2, 0.05, 0], [0.4, -0.03, 0], [0.8, 0.02, 0]], 0.04, 0.06, BONE)); both(s => g.add(horn([[0.7, 0, 0], [0.95, s * 0.2, 0], [1.2, s * 0.2, 0], [1.36, s * 0.05, 0]], 0.05, 0.015, BONE))); g.add(egg(0.15, 0.15, 0.15, 1.05, 0, 0, GLOW), egg(0.12, 0.1, 0.1, 0.62, 0, 0, MAG)); },
  shards(g) { g.add(shard([-0.8, 0, 0], [0.78, 0, 0], 0.045, F1, 0.6, 4)); for (let i = 0; i < 5; i++) { const a = i * 1.2566; g.add(shard([0.85, Math.cos(a) * 0.17, Math.sin(a) * 0.17], [1.25, Math.cos(a) * 0.3, Math.sin(a) * 0.3], 0.05, i % 2 ? ICE : FMAG, 0.4, 4)); } const o = at(new THREE.Mesh(new THREE.OctahedronGeometry(0.13), GLOW), 1.0, 0, 0); g.add(o); },
};
// the Skiff's rider, sitting at r
const RIDER = {
  elders(r) { r.add(rot(egg(0.32, 0.42, 0.36, 0, 0.35, 0, S1), 0, 0, -0.3), rot(egg(0.34, 0.26, 0.42, -0.1, 0.55, 0, MAG, 0.5), 0, 0, 0.3), egg(0.22, 0.2, 0.2, 0.24, 0.8, 0, S3), egg(0.05, 0.04, 0.12, 0.44, 0.8, 0, GLOW)); both(s => r.add(horn([[0.16, 0.92, s * 0.15], [0, 1.02, s * 0.33], [0.0, 0.78, s * 0.42], [0.24, 0.7, s * 0.36]], 0.075, 0.015, BONE, 7, 12), horn([[0.1, 0.55, s * 0.3], [0.4, 0.35, s * 0.4], [0.66, 0.32, s * 0.2]], 0.1, 0.07, S2), egg(0.3, 0.16, 0.15, 0.2, 0.05, s * 0.36, S2))); },
  shards(r) { r.add(facet([[0.05, 0, 0.16], [0.4, 0.62, 0.22], [0.16, 0.75, 0.1], [-0.2, 0.05, 0.1], [-0.1, 0.55, 0.16]], F1), facet([[0.62, 0.72, 0], [0.3, 0.66, 0.12], [0.3, 0.92, 0.1], [-0.25, 1.12, 0]], FMAG), shard([0.47, 0.76, -0.09], [0.47, 0.76, 0.09], 0.03, GLOW, 0.5, 4)); both(s => r.add(shard([0.3, 0.62, s * 0.22], [0.72, 0.3, s * 0.16], 0.07, F2, 0.3, 4), shard([0.1, 0.55, s * 0.2], [-0.5, 1.05, s * 0.42], 0.08, ICE, 0.3, 4, 0.5))); },
};

// ---------- vehicles: (hull group, turret group, legs of a walker as [hip, 1 front / -1 back, side, step offset]) ----------
export const BODY = { elders: {
  skiff(t, u) { // a fat horned beetle carrying a howdah
    t.add(egg(2.1, 0.5, 0.95, 0, 0.85, 0, S3), egg(1.9, 0.62, 0.9, -0.2, 0.92, 0, S1, 0.5)); for (const [x, r, m] of [[1.0, 0.78, MAG], [-1.1, 0.95, S2], [-1.75, 0.7, MAG]]) t.add(rot(egg(0.5, 0.72 * r, 1.02 * r, x, 0.9, 0, m, 0.5), 0, 0, x > 0 ? -0.2 : 0.25)); t.add(egg(0.5, 0.36, 0.45, 1.95, 0.85, 0, HIDE_D), horn([[2.1, 1.0, 0], [2.75, 1.1, 0], [3.1, 1.6, 0]], 0.17, 0.03, BONE));
    both(s => { t.add(egg(0.08, 0.07, 0.06, 2.32, 0.95, s * 0.24, GLOW), rot(egg(1.15, 0.16, 0.4, -0.35, 0.62, s * 1.12, S2), 0, s * -0.08, 0), horn([[2.1, 0.7, s * 0.3], [2.6, 0.5, s * 0.55], [2.9, 0.75, s * 0.4]], 0.1, 0.02, BONE), horn([[0.9, 0.42, s * 0.85], [-0.4, 0.34, s * 0.95], [-1.6, 0.42, s * 0.8]], 0.1, 0.1, GLOW, 8, 10)); for (const x of [0.3, -0.9]) t.add(horn([[x, 1.05, s * 0.75], [x - 0.05, 1.3, s * 1.05], [x - 0.15, 1.55, s * 1.12]], 0.09, 0.02, BONE, 6, 6)); });
    const r = new THREE.Group(); r.position.set(-0.4, 1.35, 0); t.add(r); r.add(egg(0.5, 0.2, 0.5, -0.05, 0, 0, S3)); RIDER.elders(r);
    u.add(egg(0.24, 0.18, 0.18, 0, 0, 0, S3), xc(0.09, 0.07, 0.5, 0.38, 0, 0, BONE), egg(0.05, 0.08, 0.08, 0.64, 0, 0, GLOW)); u.position.set(1.0, 0.42, 0);
  },
  manta(t, u) { // a great moth-winged beetle: stubby layered wings, curled horns, a heavy tail
    t.add(egg(2.0, 0.65, 0.95, 0.1, 1.2, 0, S3), egg(1.9, 0.75, 0.95, -0.1, 1.25, 0, S1, 0.5)); for (const [x, r, m] of [[0.9, 0.8, S2], [0.1, 1, MAG], [-0.8, 0.95, S2], [-1.5, 0.75, MAG]]) t.add(rot(egg(0.55, 0.88 * r, 1.05 * r, x, 1.22, 0, m, 0.5), 0, 0, x * -0.15)); t.add(egg(0.62, 0.45, 0.58, 2.05, 1.15, 0, HIDE_D));
    both(s => { t.add(egg(0.1, 0.09, 0.07, 2.5, 1.3, s * 0.32, GLOW), horn([[2.0, 1.45, s * 0.35], [1.7, 1.9, s * 0.95], [2.1, 1.6, s * 1.45], [2.7, 1.25, s * 1.25]], 0.18, 0.03, BONE, 8, 14)); const w = new THREE.Group(); w.position.set(0, 1.2, s * 0.6); w.rotation.x = -s * 0.12; t.add(w);
      w.add(plate([[1.6, 0], [1.75, s * 1.4], [1.2, s * 2.6], [0.1, s * 2.9], [-0.5, s * 1.8], [-0.6, 0]], 0.12, 0.1, S2, 0.1), plate([[-0.3, 0], [-0.2, s * 1.4], [-0.9, s * 2.3], [-2.0, s * 2.2], [-2.0, s * 0.9], [-1.5, 0]], -0.05, 0.1, S1, 0.1), plate([[1.2, s * 0.7], [1.35, s * 1.5], [0.95, s * 2.2], [0.25, s * 2.35], [0.0, s * 1.3]], 0.33, 0.03, MAG, 0.05), plate([[-0.7, s * 0.8], [-0.75, s * 1.5], [-1.2, s * 1.85], [-1.65, s * 1.6], [-1.5, s * 0.8]], 0.16, 0.03, MAG, 0.05));
      for (const q of [0.5, 1.3]) w.add(horn([[1.3 - q, 0.3, s * 0.2], [1.5 - q, 0.32, s * 1.3], [1.0 - q * 1.1, 0.26, s * 2.5]], 0.08, 0.03, BONE, 6, 10)); w.add(horn([[-1.9, 0.05, s * 0.5], [-2.1, 0.05, s * 1.3], [-1.95, 0.05, s * 2.0]], 0.07, 0.05, GLOW)); });
    t.add(horn([[-1.8, 1.2, 0], [-2.7, 1.2, 0], [-3.4, 1.45, 0]], 0.4, 0.2, HIDE_D, 10), egg(0.42, 0.34, 0.4, -3.6, 1.5, 0, BONE)); both(s => t.add(horn([[-3.6, 1.5, s * 0.2], [-3.9, 1.7, s * 0.75]], 0.13, 0.02, BONE, 6, 4)));
    u.add(egg(0.32, 0.24, 0.28, 0, 0, 0, S3), xc(0.14, 0.1, 0.6, 0.45, -0.03, 0, S2), egg(0.06, 0.13, 0.13, 0.76, -0.03, 0, GLOW)); u.position.set(1.3, 0.62, 0);
  },
  needle(t, u) { // an old siege horn on a domed carriage: thick, ringed, flaring at the mouth
    t.add(egg(2.7, 0.55, 1.75, -0.6, 0.9, 0, S3), egg(2.55, 0.85, 1.65, -0.7, 0.95, 0, S1, 0.5)); for (const [x, r, m] of [[0.8, 0.8, MAG], [-1.9, 0.92, MAG], [-2.6, 0.7, S2]]) t.add(rot(egg(0.6, 0.95 * r, 1.75 * r, x, 0.95, 0, m, 0.5), 0, 0, x > 0 ? -0.25 : 0.25)); t.add(torus(1.75, 0.1, -0.6, 0.45, 0, GLOW).rotateX(Math.PI / 2));
    both(s => { for (const [x, f] of [[1.2, 1], [-2.3, -1]]) t.add(horn([[x, 1.0, s * 1.2], [x + f * 0.7, 1.35, s * 1.9], [x + f * 1.0, 0.7, s * 2.2], [x + f * 1.0, 0.15, s * 2.2]], 0.3, 0.24, HIDE_D, 10), egg(0.36, 0.16, 0.36, x + f * 1.0, 0.14, s * 2.2, BONE)); });
    t.add(cyl(0.8, 1.0, 0.6, 18, S3).translateY(1.75)); const g = new THREE.Group(); g.rotation.z = 0.2; u.add(g);
    g.add(egg(1.5, 0.78, 0.85, -0.8, 0.35, 0, S1), rot(egg(1.15, 0.72, 0.8, -0.9, 0.45, 0, MAG, 0.5), 0, 0, 0.1), egg(0.42, 0.5, 0.5, -2.1, 0.35, 0, GLOW), horn([[0.3, 0.35, 0], [2.0, 0.3, 0], [3.8, 0.35, 0], [5.0, 0.5, 0]], 0.42, 0.3, S2, 14), xc(0.75, 0.32, 1.1, 5.6, 0.55, 0, BONE, 18), egg(0.14, 0.58, 0.58, 6.12, 0.55, 0, GLOW));
    for (const [x, r] of [[1.1, 0.5], [2.1, 0.47], [3.1, 0.45], [4.1, 0.43]]) g.add(rot(torus(r, 0.09, x, 0.33, 0, x === 2.1 ? MAG : BONE), 0, Math.PI / 2, 0)); both(s => g.add(horn([[-0.6, 0.9, s * 0.5], [-1.3, 1.6, s * 0.95], [-0.8, 2.0, s * 1.1]], 0.16, 0.03, BONE))); u.position.set(-0.5, 2.05, 0);
  },
  drifter(t, u) { // great turtle: layered dome, tusks, stub fins, a bell-mouthed cannon
    t.add(egg(3.0, 0.55, 2.2, -0.2, 0.95, 0, S3), egg(2.9, 0.95, 2.1, -0.25, 1.0, 0, S1, 0.5)); for (const [x, r, m] of [[1.5, 0.72, MAG], [0.75, 0.9, S2], [-1.35, 0.92, MAG], [-2.1, 0.7, S2]]) t.add(rot(egg(0.7, 0.8 * r + 0.32, 2.15 * r, x, 1.02, 0, m, 0.5), 0, 0, x > 0 ? -0.2 : 0.2));
    t.add(egg(0.75, 0.5, 0.72, 2.75, 0.98, 0, HIDE_D), rot(egg(0.62, 0.42, 0.7, 2.7, 1.08, 0, S1, 0.5), 0, 0, -0.15), torus(2.2, 0.1, -0.2, 0.5, 0, GLOW).rotateX(Math.PI / 2)); both(s => { t.add(egg(0.12, 0.09, 0.08, 3.25, 1.18, s * 0.38, GLOW), horn([[2.8, 0.8, s * 0.5], [3.4, 0.55, s * 0.85], [4.0, 0.75, s * 0.8], [4.2, 1.15, s * 0.6]], 0.2, 0.03, BONE), rot(egg(0.85, 0.16, 0.5, 1.4, 0.72, s * 2.0, S2), 0, s * -0.5, 0), rot(egg(0.75, 0.16, 0.45, -1.7, 0.72, s * 1.95, S2), 0, s * 0.5, 0)); for (let i = 0; i < 4; i++) t.add(horn([[1.1 - i * 0.85, 1.25, s * 1.75], [1.0 - i * 0.85, 1.5, s * 2.15], [0.8 - i * 0.85, 1.75, s * 2.3]], 0.13, 0.02, BONE, 6, 6)); });
    u.add(cyl(0.75, 0.95, 0.3, 20, S3), egg(1.1, 0.75, 1.0, -0.1, 0.2, 0, S2, 0.55), rot(egg(1.0, 0.66, 0.86, -0.2, 0.38, 0, MAG, 0.5), 0, 0, 0.12), xc(0.36, 0.3, 2.0, 1.75, 0.42, 0, S3), xc(0.5, 0.34, 0.45, 2.85, 0.42, 0, BONE), egg(0.16, 0.36, 0.36, 3.0, 0.42, 0, GLOW)); for (const x of [1.3, 2.0]) u.add(rot(torus(0.36, 0.08, x, 0.42, 0, BONE), 0, Math.PI / 2, 0)); u.position.set(-0.3, 1.98, 0);
  },
  aegis(t, u) { // a moving stone circle: worn standing stones round a caged light
    t.add(egg(2.4, 0.55, 2.25, 0, 0.85, 0, S2), cyl(1.95, 2.3, 0.45, 10, S1).translateY(1.15), torus(2.05, 0.1, 0, 0.5, 0, GLOW).rotateX(Math.PI / 2), cyl(0.55, 0.85, 0.5, 14, S3).translateY(1.6));
    for (let i = 0; i < 6; i++) { const p = new THREE.Group(); p.rotation.y = (i + 0.5) * Math.PI / 3; t.add(p); const h = i % 2 ? 1.75 : 2.25, w = hull3([[-0.24, 0, -0.42], [0.24, 0, -0.42], [-0.24, 0, 0.42], [0.24, 0, 0.42], [-0.2, h, -0.3], [0.12, h - 0.1, -0.3], [-0.2, h - 0.15, 0.3], [0.12, h - 0.25, 0.3]], i % 2 ? S1 : MAG); w.position.set(1.62, 1.3, 0); w.rotation.z = -0.08; p.add(w, at(hull3([[0.3, 0.4, -0.05], [0.3, 0.4, 0.05], [0.24, h * 0.75, -0.05], [0.24, h * 0.75, 0.05], [0.1, 0.4, 0], [0.1, h * 0.75, 0]], GLOW), 1.63, 1.3, 0)); if (i % 2 === 0) p.add(horn([[1.6, 1.0, 0.55], [2.2, 0.75, 0.62], [2.6, 0.95, 0.6]], 0.14, 0.03, BONE, 6, 7)); }
    u.add(egg(0.6, 0.6, 0.6, 0, 0, 0, GLOW)); for (let i = 0; i < 4; i++) u.add(rot(torus(0.74, 0.075, 0, 0, 0, i % 2 ? MAG : BONE), 0, i * Math.PI / 4, 0)); u.position.set(0, 2.75, 0);
  },
  strider(t, u, LEGS) { // colossus: a mountain of shell on six pillar legs
    const Y = 4.2; t.add(egg(4.0, 1.3, 2.7, -0.4, Y, 0, S3), egg(3.9, 2.4, 2.6, -0.5, Y + 0.1, 0, S1, 0.5)); for (const [x, r, m] of [[1.6, 0.8, MAG], [0.5, 0.98, S2], [-0.7, 1.03, MAG], [-1.9, 0.94, S2], [-3.0, 0.72, MAG]]) t.add(rot(egg(0.85, 2.45 * r, 2.65 * r, x, Y + 0.12, 0, m, 0.5), 0, 0, (x + 0.5) * -0.1));
    for (let i = 0; i < 5; i++) t.add(horn([[1.4 - i * 1.0, Y + 2.0 + (i === 1 || i === 2 ? 0.35 : 0), 0], [1.1 - i * 1.0, Y + 2.9, 0], [0.6 - i * 1.0, Y + 3.3 - i * 0.12, 0]], 0.26, 0.03, BONE)); t.add(egg(1.0, 0.35, 1.0, -0.3, Y - 1.2, 0, GLOW));
    both(s => { for (const f of [1, 0, -1]) { const x = f * 2.3 - 0.4, z = s * 2.1, hip = new THREE.Group(), L = new THREE.Group(); hip.position.set(x, Y, z); L.position.set(-x, -Y, -z); hip.add(L); t.add(hip); LEGS.push([hip, f, s, f === 0 ? 0.5 : 0]); const X = x + f * 0.7, Z = s * 3.4;
      L.add(egg(0.95, 0.95, 0.75, x + f * 0.2, Y + 0.05, s * 2.55, S2), rot(egg(0.95, 0.75, 0.55, x + f * 0.25, Y + 0.25, s * 2.85, MAG, 0.5), s * 0.9, 0, 0), horn([[x + f * 0.2, Y, s * 2.6], [X, Y - 1.1, Z], [X, 1.6, Z + s * 0.05], [X, 0.4, Z]], 0.72, 0.5, HIDE_D, 12), egg(0.62, 0.5, 0.62, X, 2.2, Z + s * 0.1, BONE), cyl(0.6, 0.8, 0.55, 12, S3).translateX(X).translateY(0.28).translateZ(Z), torus(0.62, 0.07, X, 0.75, Z, GLOW).rotateX(Math.PI / 2)); for (const a of [-0.7, 0, 0.7]) L.add(egg(0.24, 0.16, 0.18, X + Math.cos(a) * 0.78, 0.16, Z + Math.sin(a) * 0.78, BONE)); } });
    u.add(egg(1.5, 1.05, 1.2, 0.4, 0, 0, HIDE_D), rot(egg(1.45, 0.95, 1.2, 0.2, 0.15, 0, MAG, 0.5), 0, 0, -0.2), xc(0.42, 0.36, 1.5, 2.1, -0.1, 0, S3), egg(0.18, 0.36, 0.36, 2.85, -0.1, 0, GLOW)); both(s => u.add(egg(0.16, 0.13, 0.1, 1.55, 0.4, s * 0.62, GLOW), horn([[0.3, 0.6, s * 0.9], [-0.5, 1.2, s * 1.6], [-0.4, 0.1, s * 2.0], [0.7, -0.5, s * 1.95], [1.5, 0.0, s * 1.75]], 0.36, 0.05, BONE, 10, 20), horn([[1.4, -0.55, s * 0.6], [2.4, -0.95, s * 0.95], [3.3, -0.6, s * 0.85], [3.6, 0.0, s * 0.7]], 0.26, 0.04, BONE))); u.position.set(3.3, Y + 0.1, 0);
  },
}, shards: {
  skiff(t, u) { // one long splinter with two outrigger blades that ride free of it
    t.add(facet([[3.3, 0.85, 0], [1.0, 1.12, 0.3], [0.9, 0.62, 0.22], [-1.3, 1.1, 0.42], [-1.6, 0.6, 0.3], [-2.5, 1.0, 0]], F1), facet([[2.5, 1.02, 0.08], [0.9, 1.16, 0.32], [0.6, 1.32, 0], [0.3, 1.16, 0.28]], FMAG), facet([[-0.9, 1.12, 0.36], [-1.2, 1.4, 0], [-2.4, 1.06, 0.06]], FMAG));
    both(s => t.add(shard([2.2, 0.62, s * 0.85], [-2.7, 0.75, s * 1.35], 0.26, F2, 0.6, 4, 0.7), shard([0.6, 0.88, s * 1.1], [-2.0, 0.95, s * 1.3], 0.14, FMAG, 0.5, 4, 0.7), shard([1.5, 0.42, s * 0.95], [-1.9, 0.46, s * 1.25], 0.09, GLOW, 0.5, 4), shard([-1.7, 1.1, s * 0.3], [-3.0, 2.0, s * 0.75], 0.15, ICE, 0.3, 4, 0.5)));
    const r = new THREE.Group(); r.position.set(-0.4, 1.15, 0); t.add(r); RIDER.shards(r);
    u.add(shard([-0.25, 0, 0], [0.9, 0, 0], 0.11, ICE, 0.3, 4), shard([0.1, 0.09, 0], [0.7, 0.04, 0], 0.04, GLOW, 0.4, 4)); u.position.set(1.0, 0.45, 0);
  },
  manta(t, u) { // a boomerang of glass: swept razor wings with detached tips
    t.add(facet([[3.0, 1.15, 0], [1.0, 1.55, 0.4], [0.9, 0.95, 0.45], [-1.6, 1.6, 0.3], [-1.9, 1.05, 0.35], [-2.4, 1.3, 0]], F2), facet([[2.1, 1.38, 0.08], [0.9, 1.6, 0.42], [0.2, 1.85, 0], [-1.5, 1.66, 0.25]], FMAG), shard([2.5, 1.22, 0], [1.5, 1.5, 0], 0.1, GLOW, 0.4, 4));
    both(s => { t.add(hull3([[1.6, 1.2, s * 0.3], [-1.5, 1.25, s * 0.3], [0.4, 1.45, s * 0.6], [-1.6, 1.5, s * 2.6], [-2.6, 1.55, s * 2.6], [-1.7, 1.4, s * 1.2], [0.0, 1.05, s * 1.0]], F1), hull3([[0.7, 1.45, s * 0.75], [-0.9, 1.48, s * 0.8], [-1.5, 1.6, s * 2.35], [-2.2, 1.62, s * 2.35], [-0.6, 1.6, s * 1.4]], FMAG));
      t.add(shard([-1.8, 1.55, s * 2.85], [-3.9, 1.95, s * 4.0], 0.32, ICE, 0.3, 4, 0.3), shard([0.9, 1.15, s * 0.95], [-1.7, 1.4, s * 2.75], 0.09, GLOW, 0.5, 4), shard([-1.6, 1.5, s * 0.35], [-3.2, 2.6, s * 0.6], 0.2, F1, 0.3, 4, 0.4)); });
    t.add(shard([-2.6, 1.3, 0], [-4.4, 1.4, 0], 0.15, ICE, 0.25, 4)); u.add(shard([-0.3, 0, 0], [1.1, -0.03, 0], 0.13, F2, 0.3, 4), shard([0.1, 0.02, 0], [0.95, -0.02, 0], 0.07, GLOW, 0.6, 4)); u.position.set(1.3, 0.75, 0);
  },
  needle(t, u) { // two rails of crystal with the beam growing between them, on three splayed blades
    t.add(facet([[1.6, 1.1, 0.3], [0.6, 1.6, 0.8], [0.5, 0.7, 0.7], [-2.6, 1.5, 0.9], [-2.9, 0.75, 0.6], [-3.2, 1.2, 0.2]], F2), facet([[0.9, 1.5, 0.5], [-0.2, 1.75, 0.65], [-2.4, 1.62, 0.85], [-2.0, 1.85, 0.2]], FMAG), hull3([[1.0, 0.6, 0.35], [1.0, 0.6, -0.35], [-2.4, 0.6, 0.45], [-2.4, 0.6, -0.45], [0.7, 0.42, 0], [-2.1, 0.42, 0]], GLOW));
    both(s => { t.add(shard([0.6, 1.15, s * 0.6], [2.9, 0.05, s * 2.2], 0.34, F1, 0.35, 4, 0.6), shard([-2.2, 1.15, s * 0.7], [-3.8, 0.05, s * 2.2], 0.34, F1, 0.35, 4, 0.6), shard([0.95, 1.35, s * 0.95], [2.1, 0.8, s * 1.75], 0.2, FMAG, 0.4, 4, 0.6)); });
    t.add(hull3([[0.6, 1.5, 0.6], [0.6, 1.5, -0.6], [-0.8, 1.5, 0.6], [-0.8, 1.5, -0.6], [0.3, 2.1, 0.35], [0.3, 2.1, -0.35], [-0.5, 2.1, 0.35], [-0.5, 2.1, -0.35]], F2)); const g = new THREE.Group(); g.rotation.z = 0.2; u.add(g);
    g.add(facet([[0.8, 0.35, 0.35], [0.3, 0.75, 0.35], [0.3, -0.05, 0.3], [-1.9, 0.7, 0.45], [-1.8, 0.0, 0.35], [-2.5, 0.4, 0]], F1), facet([[0.4, 0.78, 0.3], [-0.5, 1.05, 0], [-1.8, 0.78, 0.4], [-2.2, 1.35, 0]], FMAG), shard([0.6, 0.35, 0], [6.9, 0.35, 0], 0.13, GLOW, 0.12, 4)); both(s => g.add(shard([0.0, 0.35 + s * 0.38, 0], [6.6, 0.35 + s * 0.2, 0], 0.27, F2, 0.15, 4, 0.8), shard([0.3, 0.45, s * 0.45], [3.3, 0.38, s * 0.32], 0.14, ICE, 0.25, 4, 0.6)));
    for (const x of [2.4, 4.2]) for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; g.add(shard([x, 0.35 + Math.cos(a) * 0.62, Math.sin(a) * 0.62], [x + 0.6, 0.35 + Math.cos(a) * 0.5, Math.sin(a) * 0.5], 0.1, x < 3 ? FMAG : ICE, 0.4, 4)); } u.position.set(-0.5, 2.05, 0);
  },
  drifter(t, u) { // arrowhead: two long blades joined at the tail, splinters riding alongside
    t.add(facet([[1.0, 0.95, 0.35], [0.4, 1.7, 0.45], [-2.3, 1.75, 0.6], [-2.6, 0.9, 0.9], [0.2, 0.55, 0.6], [-1.6, 0.5, 0.7]], F2)); both(s => { t.add(hull3([[4.2, 0.85, s * 0.7], [0.8, 1.4, s * 0.6], [0.2, 0.9, s * 2.15], [-2.7, 1.3, s * 2.5], [-2.2, 1.6, s * 0.7], [-2.4, 0.7, s * 1.2], [1.0, 0.55, s * 0.9]], F1), hull3([[2.9, 1.17, s * 0.78], [0.7, 1.52, s * 0.72], [0.0, 1.2, s * 1.85], [-1.4, 1.5, s * 1.9], [-1.7, 1.72, s * 0.85]], FMAG)); t.add(shard([-1.6, 1.5, s * 2.35], [-3.6, 2.6, s * 2.9], 0.26, ICE, 0.3, 4, 0.5), shard([2.6, 0.7, s * 1.55], [0.4, 0.8, s * 2.6], 0.2, ICE, 0.4, 4, 0.6), shard([2.9, 0.5, s * 0.85], [-2.4, 0.5, s * 1.3], 0.13, GLOW, 0.5, 4)); });
    u.add(facet([[1.0, 0.2, 0.3], [0.5, 0.0, 0.75], [-1.1, 0.0, 0.7], [-1.4, 0.35, 0.3], [0.3, 0.6, 0.35], [-0.7, 0.75, 0.25]], F2), facet([[0.6, 0.58, 0.34], [-0.2, 0.66, 0.62], [-1.1, 0.7, 0.4], [-0.8, 1.05, 0]], FMAG)); both(s => u.add(shard([0.5, 0.36, s * 0.32], [3.9, 0.36, s * 0.12], 0.2, ICE, 0.2, 4, 0.7))); u.add(shard([0.8, 0.36, 0], [3.3, 0.36, 0], 0.09, GLOW, 0.2, 4), shard([-1.0, 0.8, 0], [-1.9, 2.1, 0], 0.16, F1, 0.3, 4, 0.5)); u.position.set(-0.55, 1.85, 0);
  },
  aegis(t, u) { // a cut plinth with tall crystals floating free around the core
    const hex = (r, y, o = 0) => Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3 + o) * r, y, Math.sin(i * Math.PI / 3 + o) * r]);
    t.add(hull3([...hex(1.1, 0.45), ...hex(2.3, 1.0), ...hex(1.5, 1.45)], F2), hull3([...hex(1.5, 1.45), ...hex(0.7, 1.75)], F1), at(hull3([...hex(1.7, 0), ...hex(1.7, 0.1)], GLOW), 0, 0.45, 0), shard([1.9, 1.0, 0], [2.9, 1.0, 0], 0.2, ICE, 0.3, 4, 0.5));
    for (let i = 0; i < 6; i++) { const p = new THREE.Group(); p.rotation.y = (i + 0.5) * Math.PI / 3; t.add(p); const b = i % 2 === 0; p.add(shard([1.75, b ? 1.55 : 1.75, 0], [1.3, b ? 4.1 : 3.3, 0], b ? 0.42 : 0.3, b ? FMAG : ICE, 0.35, 5, 0.6), shard([1.72, 1.25, 0.0], [1.72, 1.5, 0], 0.1, GLOW, 0.5, 4)); }
    const o = at(new THREE.Mesh(new THREE.OctahedronGeometry(0.62), GLOW), 0, 0, 0); o.scale.y = 1.5; u.add(o); for (let i = 0; i < 3; i++) { const a = i * 2.094; u.add(shard([Math.cos(a) * 0.95, -0.35, Math.sin(a) * 0.95], [Math.cos(a) * 0.95, 0.35, Math.sin(a) * 0.95], 0.1, FMAG, 0.5, 4)); } u.position.set(0, 2.75, 0);
  },
  strider(t, u, LEGS) { // a hanging spire on four needle legs
    const Y = 5.2; t.add(facet([[2.3, Y, 0.3], [1.0, Y + 0.7, 1.0], [1.0, Y - 0.6, 0.7], [-1.6, Y + 0.6, 1.25], [-1.6, Y - 0.5, 0.8], [-3.0, Y + 0.4, 0.2]], F2), hull3([[1.1, Y - 0.6, 0], [-1.2, Y - 0.6, 0], [0, Y - 0.6, 0.9], [0, Y - 0.6, -0.9], [-0.1, Y - 2.7, 0]], F1), shard([-0.1, Y - 2.8, 0], [-0.1, Y - 3.7, 0], 0.22, GLOW, 0.3, 4)); // the spire hangs below
    t.add(facet([[1.8, Y + 0.32, 0.45], [0.9, Y + 0.72, 1.05], [0.6, Y + 1.25, 0], [-1.5, Y + 0.65, 1.2], [-1.3, Y + 1.35, 0], [-2.8, Y + 0.6, 0.15]], FMAG)); for (let i = 0; i < 4; i++) t.add(shard([0.5 - i * 0.8, Y + 1.45, 0], [-0.3 - i * 1.0, Y + 3.0 - Math.abs(i - 1) * 0.45, 0], 0.26, i % 2 ? F1 : ICE, 0.3, 4, 0.5));
    both(s => { for (const f of [1, -1]) { const x = f * 1.3 - 0.2, z = s * 1.2, kx = x + f * 1.5, kz = s * 3.0, X = f * 4.0 - 0.2, Z = s * 4.1, hip = new THREE.Group(), L = new THREE.Group(); hip.position.set(x, Y, z); L.position.set(-x, -Y, -z); hip.add(L); t.add(hip); LEGS.push([hip, f, s, 0]);
      L.add(shard([x, Y - 0.1, z], [kx + f * 0.3, Y + 2.1, kz + s * 0.3], 0.42, F1, 0.35, 4, 0.7), shard([x + f * 0.5, Y + 0.95, z + s * 0.7], [kx + f * 0.1, Y + 2.3, kz + s * 0.05], 0.4, FMAG, 0.4, 4, 0.6), shard([kx - f * 0.15, Y + 2.3, kz - s * 0.15], [X, 0, Z], 0.36, F2, 0.2, 4, 0.7), shard([kx + f * 0.4, Y + 0.9, kz + s * 0.4], [X + f * 0.18, 1.5, Z + s * 0.18], 0.1, GLOW, 0.3, 4)); } });
    u.add(facet([[2.0, -0.1, 0], [0.9, 0.35, 0.65], [0.7, -0.45, 0.45], [-0.6, 0.3, 0.6], [-0.7, -0.3, 0.4]], F2), facet([[1.7, 0.08, 0.05], [0.8, 0.38, 0.7], [0.2, 0.8, 0], [-0.7, 0.35, 0.55]], FMAG), shard([1.5, -0.12, 0], [4.2, -0.12, 0], 0.16, GLOW, 0.2, 4)); both(s => u.add(shard([0.5, -0.1, s * 0.65], [3.9, -0.12, s * 0.35], 0.24, ICE, 0.25, 4, 0.7))); u.position.set(2.6, Y + 0.1, 0);
  },
} };
