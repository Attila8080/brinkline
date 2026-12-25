import { THREE, M, C, V, at, box, cyl, sph, hull3, bar, lit } from './kit.js';
import { S1, S2, S3, BONE, GLOW, HIDE, HIDE_D, MAG, egg, horn, rot, torus, xc, both } from './al.js';
import { CLAN, K } from './al-clans.js';
// The Drift's buildings, one file: al-bld.js?n=<building>&clan=veil|elders|shards. Nothing is built the human way: shells
// are grown, stones raised or crystals cut, and troops step out of a lit gate. The same seven buildings on the same
// footprints as the human ones. +X = front. The gun on the base and on the turret is the aiming part.
const N = new URLSearchParams(location.search).get('n') || 'hq';
const film = (c, o) => new THREE.MeshStandardMaterial({ color: c, emissive: K[5], emissiveIntensity: 0.9, transparent: true, opacity: o, side: THREE.DoubleSide, roughness: 0.4, depthWrite: false });
const FILM = film(K[4], 0.55), BEAM = film(K[4], 0.2);
const turn = (t, n, f, o = 0) => { for (let i = 0; i < n; i++) { const p = new THREE.Group(); p.rotation.y = -(i + o) * 2 * Math.PI / n; t.add(p); f(p, i); } }; // f draws at +X, repeated round the middle
const disc = (r, y, m, n = 40) => at(cyl(r, r, 0.08, n, m), 0, y, 0);
const hoop = (R, r, x, y, z, m, arc) => rot(torus(R, r, x, y, z, m, arc), 0, Math.PI / 2, 0); // ring standing up, facing +X
const flat = (R, r, y, m) => rot(torus(R, r, 0, y, 0, m), Math.PI / 2, 0, 0);
const face = (r, x, y, z, m, n = 40) => rot(at(cyl(r, r, 0.06, n, m), x, y, z), 0, 0, Math.PI / 2);

// ---------- Veil: grown shells, long bone ribs, teal light ----------
const veil = {
  hq(t, u) { // a great open shell: ribs close over a floating light
    t.add(egg(13.2, 0.9, 13.2, 0, 0, 0, S3, 0.5, 40), egg(10.6, 3.6, 10.6, 0, 0.4, 0, S1, 0.5, 40), flat(11.6, 0.16, 0.75, GLOW), egg(6.0, 2.0, 6.0, 0, 2.9, 0, S2, 0.5, 32));
    turn(t, 8, (p, i) => { p.add(rot(egg(3.5, 0.95, 2.7, 7.6, 2.5, 0, MAG, 0.5), 0, 0, -0.42), horn([[10.4, 0.7, 0], [11.4, 4.2, 0], [9.0, 8.4, 0], [5.0, 10.9, 0], [3.1, 10.6, 0]], 0.62, 0.1, BONE, 9, 26)); });
    turn(t, 8, p => p.add(horn([[10.6, 1.0, 0], [8.6, 2.75, 0], [6.4, 3.6, 0]], 0.13, 0.08, GLOW), egg(0.9, 0.5, 0.9, 11.5, 0.6, 0, S2)), 0.5);
    t.add(egg(2.4, 2.4, 2.4, 0, 7.7, 0, GLOW), rot(flat(3.3, 0.16, 7.7, BONE), Math.PI / 2 + 0.3, 0.2, 0), cyl(0.9, 1.8, 2.2, 20, S3).translateY(4.9), hoop(1.7, 0.3, 11.2, 1.7, 0, BONE), face(1.5, 11.15, 1.7, 0, FILM));
    u.add(egg(1.5, 0.8, 1.2, 0, 0.2, 0, S2), rot(egg(1.3, 0.7, 1.0, -0.2, 0.35, 0, MAG, 0.5), 0, 0, 0.1), egg(0.42, 0.36, 0.42, 1.3, 0.2, 0, GLOW)); both(s => u.add(horn([[0.6, 0.2, s * 0.7], [2.0, 0.35, s * 1.0], [3.7, 0.2, s * 0.5]], 0.24, 0.05, BONE))); u.position.set(5.6, 5.0, 0);
  },
  barracks(t) { // a standing ring of bone with a sheet of light; troops step out down the tongue
    t.add(egg(6.6, 0.6, 6.4, 0, 0, 0, S3, 0.5, 36), egg(5.2, 1.7, 5.4, -0.9, 0.2, 0, S1, 0.5, 36), flat(5.9, 0.11, 0.5, GLOW)); const x = -0.2;
    t.add(hoop(3.5, 0.45, x, 4.6, 0, BONE), hoop(3.05, 0.12, x + 0.15, 4.6, 0, GLOW), face(3.1, x, 4.6, 0, FILM));
    both(s => { t.add(rot(egg(2.5, 2.9, 1.15, x - 0.4, 2.3, s * 4.1, MAG, 0.6), s * 0.28, 0, 0), horn([[x - 0.5, 1.2, s * 3.6], [x - 1.2, 5.2, s * 5.2], [x - 1.0, 8.6, s * 3.6], [x - 0.2, 10.2, s * 1.2]], 0.45, 0.08, BONE, 9, 20), egg(0.5, 0.35, 0.5, 4.4, 0.6, s * 2.6, GLOW)); for (let i = 0; i < 3; i++) t.add(horn([[-1.6 - i * 1.1, 1.6, s * 3.4], [-2.2 - i * 1.1, 3.4 - i * 0.5, s * 4.3], [-3.2 - i, 4.6 - i * 0.8, s * 3.9]], 0.2, 0.03, BONE)); });
    t.add(egg(3.6, 0.5, 1.9, 3.0, 0.55, 0, S2), egg(2.6, 0.1, 1.2, 3.4, 1.0, 0, GLOW), egg(2.2, 1.6, 2.4, -3.2, 1.0, 0, S2, 0.5));
  },
  garage(t) { // four ribs arch over a pool of light wide enough for a tank
    t.add(egg(9.0, 0.7, 8.0, 0, 0, 0, S3, 0.5, 40), egg(4.6, 3.4, 6.6, -4.6, 0.2, 0, S1, 0.5, 36), egg(5.2, 0.5, 5.2, 1.8, 0.4, 0, S2, 0.6, 36), at(disc(4.1, 0, FILM), 1.8, 0.95, 0), at(flat(4.3, 0.18, 0, GLOW), 1.8, 0.95, 0), at(cyl(3.6, 4.0, 5.6, 32, BEAM), 1.8, 3.8, 0));
    both(s => { for (const [a, x] of [[0, 4.8], [1, -0.6]]) t.add(horn([[x + 0.4, 0.4, s * 5.6], [x + (a ? -0.6 : 1), 4.2, s * 6.2], [x * 0.7 + 0.6, 7.6, s * 3.6], [2.0, 8.7, s * 0.9]], 0.62, 0.12, BONE, 9, 22), rot(egg(1.7, 1.5, 1.2, x + 0.3, 0.6, s * 5.7, MAG, 0.6), s * 0.3, 0, 0)); t.add(rot(egg(3.1, 1.1, 2.4, -4.6, 2.75, s * 2.6, MAG, 0.5), s * 0.38, 0, 0.1)); for (let i = 0; i < 3; i++) t.add(horn([[-3.4 - i * 1.4, 3.4 - i * 0.3, s * 0.5], [-4.2 - i * 1.4, 4.9 - i * 0.3, s * 0.9], [-5.6 - i * 1.4, 5.5 - i * 0.5, s * 0.9]], 0.24, 0.03, BONE)); });
    t.add(egg(0.8, 0.8, 0.8, 1.9, 8.3, 0, GLOW), egg(0.6, 0.9, 2.4, -0.7, 1.4, 0, S3), egg(0.3, 0.5, 1.7, -0.25, 1.6, 0, GLOW));
  },
  airpad(t) { // a perch: a lit dish held up on a stalk, like a flower for Mantas
    t.add(egg(4.4, 0.8, 4.4, 0, 0, 0, S3, 0.5, 32), horn([[0, 0.3, 0], [0, 1.8, 0], [0, 3.6, 0]], 1.5, 0.9, S1, 18), egg(5.2, 1.0, 5.2, 0, 3.9, 0, S1, 1, 40), at(disc(3.6, 0, FILM), 0, 4.92, 0), flat(3.7, 0.14, 4.85, GLOW), egg(0.8, 0.12, 0.8, 0, 4.98, 0, GLOW));
    turn(t, 5, p => p.add(rot(egg(2.0, 0.42, 1.9, 5.3, 4.35, 0, MAG, 0.55), 0, 0, 0.3), horn([[5.6, 4.2, 0], [7.0, 5.0, 0], [7.4, 6.5, 0]], 0.26, 0.04, BONE), horn([[3.2, 0.2, 1.0], [3.4, 1.8, 0.5], [4.2, 3.4, 0]], 0.28, 0.14, BONE)), 0.3);
  },
  pad(t) { // siphon: pods swell with supply around a drinking trunk
    t.add(egg(5.6, 0.6, 5.6, 0, 0, 0, S3, 0.5, 32), flat(4.9, 0.1, 0.45, GLOW), horn([[-0.6, 0.2, 0], [-0.7, 2.2, 0.2], [0.1, 4.2, 0], [1.6, 4.9, 0]], 0.95, 0.4, S1, 16, 20), egg(0.55, 0.6, 0.6, 1.9, 4.85, 0, GLOW), horn([[1.9, 4.8, 0.3], [3.0, 3.6, 0.3], [3.2, 1.0, 0.2]], 0.16, 0.1, GLOW));
    for (const [a, r, h] of [[0.75, 1.35, 1.9], [2.0, 1.5, 2.3], [3.3, 1.25, 1.8], [4.4, 1.45, 2.2], [5.5, 1.3, 1.8]]) { const x = Math.cos(a) * 3.4, z = Math.sin(a) * 3.4; t.add(egg(r, h, r, x, h * 0.75, z, S1), egg(r * 1.05, h * 0.62, r * 1.05, x, h * 1.02, z, MAG, 0.45), egg(r * 0.42, 0.3, r * 0.42, x, h * 1.68, z, GLOW)); both(s => t.add(horn([[x, 0.2, z + s * r], [x + 0.1, h * 0.9, z + s * r * 1.15], [x, h * 1.7, z + s * r * 0.55]], 0.12, 0.05, BONE))); }
  },
  gen(t) { // a small sun in a claw
    t.add(egg(5.7, 0.7, 5.7, 0, 0, 0, S3, 0.5, 32), egg(4.0, 1.9, 4.0, 0, 0.3, 0, S1, 0.5, 32), flat(4.7, 0.12, 0.6, GLOW), cyl(0.7, 1.6, 1.4, 18, S3).translateY(2.6), egg(1.95, 1.95, 1.95, 0, 5.3, 0, GLOW), rot(flat(2.7, 0.17, 5.3, MAG), Math.PI / 2 + 0.35, 0.15, 0), rot(flat(3.2, 0.1, 5.3, BONE), Math.PI / 2 - 0.4, 0.3, 0));
    turn(t, 3, p => p.add(horn([[3.6, 0.6, 0], [5.0, 3.6, 0], [4.2, 6.8, 0], [1.9, 8.4, 0]], 0.55, 0.08, BONE, 9, 20), rot(egg(1.9, 0.9, 1.5, 3.3, 1.5, 0, MAG, 0.5), 0, 0, -0.5)), 0.16); turn(t, 3, p => p.add(horn([[4.9, 0.4, 0], [3.4, 1.7, 0], [1.2, 2.5, 0]], 0.12, 0.12, GLOW)), 0.66);
  },
  turret(t, u) { // a stalk with an eye
    t.add(egg(3.5, 0.6, 3.5, 0, 0, 0, S3, 0.5, 28), flat(3.0, 0.08, 0.42, GLOW), horn([[-0.2, 0.2, 0], [-0.4, 1.4, 0], [0, 2.5, 0]], 1.2, 0.6, S1, 16)); turn(t, 5, p => p.add(horn([[2.9, 0.2, 0], [2.4, 1.2, 0], [1.2, 1.5, 0]], 0.26, 0.1, BONE), rot(egg(1.1, 0.4, 0.8, 1.7, 0.7, 0, MAG, 0.5), 0, 0, -0.5)), 0.5);
    u.add(egg(1.5, 0.95, 1.15, -0.1, 0.3, 0, S2), rot(egg(1.45, 0.85, 1.1, -0.3, 0.5, 0, MAG, 0.5), 0, 0, 0.1), egg(0.5, 0.42, 0.5, 1.15, 0.25, 0, GLOW)); both(s => u.add(horn([[0.6, 0.2, s * 0.75], [2.0, 0.3, s * 1.0], [3.8, 0.2, s * 0.35]], 0.24, 0.05, BONE), horn([[-0.6, 0.9, s * 0.4], [-1.4, 1.6, s * 0.7], [-2.3, 1.7, s * 0.7]], 0.16, 0.02, BONE))); u.position.set(0, 2.9, 0);
  },
  super(t) { // Wind caller, the superweapon building: long ribs wind round a funnel that already turns
    t.add(egg(7.2, 0.7, 7.2, 0, 0, 0, S3, 0.5, 36), egg(5.0, 1.8, 5.0, 0, 0.2, 0, S1, 0.5, 36), flat(6.0, 0.14, 0.6, GLOW), flat(3.2, 0.2, 1.8, BONE), egg(1.5, 1.0, 1.5, 0, 1.9, 0, GLOW));
    t.add(at(cyl(2.7, 0.55, 8.6, 30, BEAM), 0, 6.4, 0), at(cyl(1.7, 0.3, 8.2, 26, FILM), 0, 6.2, 0)); for (let k = 0; k < 4; k++) t.add(rot(flat(0.95 + k * 0.6, 0.11, 3.6 + k * 2.1, k % 2 ? BONE : GLOW), Math.PI / 2 + 0.16 * (k % 2 ? 1 : -1), 0.12, 0));
    turn(t, 5, p => { const w = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r]; p.add(horn([w(0, 5.6, 0.5), w(0.45, 5.6, 3.6), w(1.0, 4.6, 7.0), w(1.6, 3.9, 9.8), w(2.1, 4.2, 12.4)], 0.62, 0.07, BONE, 9, 28), rot(egg(2.4, 0.95, 1.9, 4.5, 1.5, 0.4, MAG, 0.5), 0, 0, -0.45), rot(egg(1.0, 1.7, 0.45, ...w(0.62, 5.5, 4.7), MAG, 1), 0, -0.6, 0.1), egg(0.42, 0.42, 0.42, ...w(1.0, 4.6, 7.4), GLOW)); });
    turn(t, 5, p => p.add(horn([[6.3, 0.3, 0], [5.0, 1.5, 0], [3.2, 2.0, 0]], 0.13, 0.08, GLOW)), 0.5);
  },
};

// ---------- Elders: raised stones, stacked shells, tusks, violet light ----------
const stone = (x, z, h, w, m, ry = 0, y0 = 0.3, lit1 = true) => { const g = new THREE.Group(), d = w * 0.55; g.add(hull3([[-d, 0, -w], [d, 0, -w], [-d, 0, w], [d, 0, w], [-d * 0.8, h, -w * 0.72], [d * 0.55, h * 0.96, -w * 0.72], [-d * 0.8, h * 0.93, w * 0.72], [d * 0.55, h * 0.88, w * 0.72]], m)); if (lit1) g.add(hull3([[d + 0.05, h * 0.2, -0.1 * w], [d + 0.05, h * 0.2, 0.1 * w], [d * 0.72 + 0.05, h * 0.7, -0.1 * w], [d * 0.72 + 0.05, h * 0.7, 0.1 * w], [d * 0.4, h * 0.2, 0], [d * 0.3, h * 0.7, 0]], GLOW)); g.position.set(x, y0, z); g.rotation.y = ry; return g; };
const tier = (r, y, h, m, n = 14) => at(cyl(r * 0.95, r, h, n, m), 0, y + h / 2, 0);
const elders = {
  hq(t, u) { // a stepped mound inside a circle of standing stones, horned gate in front
    t.add(tier(13.4, 0, 0.6, S3, 20), tier(9.6, 0.6, 1.5, S1, 16), flat(9.7, 0.14, 0.72, GLOW), tier(8.0, 2.1, 1.3, S2, 16), flat(8.05, 0.12, 2.2, GLOW));
    for (const [r, h, y, m] of [[6.6, 3.0, 3.2, S1], [5.6, 3.5, 3.5, MAG], [4.3, 3.9, 3.9, S2], [2.9, 4.3, 4.3, MAG]]) t.add(egg(r, h, r, 0, y - 0.3, 0, m, 0.5, 36)); t.add(egg(1.5, 1.3, 1.5, 0, 8.2, 0, GLOW), flat(1.6, 0.25, 8.1, BONE)); turn(t, 4, p => p.add(horn([[1.5, 7.9, 0], [2.2, 9.2, 0], [1.2, 10.4, 0]], 0.3, 0.05, BONE)), 0.5);
    turn(t, 11, (p, i) => { if (i === 10 || i === 0) return; p.add(stone(11.4, 0, i % 2 ? 5.2 : 4.2, 1.25, i % 2 ? MAG : S1, 0, 0.5)); }, 0.5);
    both(s => t.add(stone(10.4, s * 2.5, 4.6, 1.0, S1, 0, 0.5), horn([[10.8, 4.6, s * 2.6], [12.0, 6.0, s * 4.4], [13.2, 8.0, s * 4.0], [13.4, 9.6, s * 2.4]], 0.6, 0.07, BONE, 9, 20))); t.add(at(rot(box(1.4, 0.9, 7.2, S2), 0, 0, 0), 10.4, 5.2, 0), at(box(0.1, 4.2, 3.6, FILM), 10.6, 2.8, 0));
    u.add(egg(1.7, 0.9, 1.5, -0.1, 0.2, 0, S2), rot(egg(1.6, 0.9, 1.4, -0.3, 0.35, 0, MAG, 0.5), 0, 0, 0.12), xc(0.5, 0.42, 2.4, 2.1, 0.4, 0, S3), xc(0.7, 0.5, 0.5, 3.3, 0.4, 0, BONE), egg(0.16, 0.5, 0.5, 3.5, 0.4, 0, GLOW)); u.position.set(6.3, 3.9, 0); // on the second step, over the gate
  },
  barracks(t) { // two great stones and a lintel; the light hangs between them
    t.add(tier(6.7, 0, 0.5, S3, 16), tier(5.4, 0.5, 0.6, S1, 14), flat(5.5, 0.11, 0.6, GLOW), tier(4.2, 1.1, 0.5, S2, 14));
    both(s => { t.add(stone(-0.4, s * 3.1, 7.0, 1.15, MAG, 0, 1.4), horn([[-0.4, 8.6, s * 3.6], [0.2, 9.9, s * 5.3], [1.2, 9.0, s * 6.4], [2.2, 7.4, s * 6.0]], 0.62, 0.07, BONE, 9, 20), stone(-3.6, s * 3.3, 3.6, 0.9, S1, s * -0.7, 0.9), stone(3.4, s * 4.1, 2.0, 0.7, S1, s * -0.5, 0.6)); });
    t.add(hull3([[-1.3, 8.0, -4.6], [0.7, 8.0, -4.6], [-1.3, 8.0, 4.6], [0.7, 8.0, 4.6], [-1.1, 9.4, -4.1], [0.5, 9.2, -4.1], [-1.1, 9.4, 4.1], [0.5, 9.2, 4.1]], S1), egg(0.35, 0.5, 0.9, 0.55, 8.7, 0, GLOW), at(box(0.1, 6.5, 4.3, FILM), -0.4, 4.8, 0)); for (let i = 0; i < 3; i++) t.add(at(box(1.0, 0.36, 4.2 + i * 0.5, S2), 3.9 + i * 0.95, 1.3 - i * 0.36, 0));
    t.add(egg(2.0, 1.5, 2.2, -3.4, 1.0, 0, S2, 0.5), egg(1.4, 1.5, 1.6, -3.4, 1.4, 0, MAG, 0.5));
  },
  garage(t) { // the hollow shell of something huge, its mouth lit from inside
    t.add(tier(9.2, 0, 0.5, S3, 20), egg(5.2, 6.0, 6.8, -2.9, 0.4, 0, S3, 0.5, 40)); for (const [x, r, m] of [[1.6, 0.98, S1], [0.1, 1.06, MAG], [-1.6, 1.08, S1], [-3.3, 1.02, MAG], [-5.0, 0.84, S1], [-6.4, 0.6, MAG]]) t.add(rot(egg(1.15, 6.3 * r, 7.1 * r, x, 0.3, 0, m, 0.5, 34), 0, 0, (x + 1.6) * -0.05));
    t.add(egg(0.06, 4.8, 4.8, 2.75, 0.6, 0, GLOW, 0.5, 40), egg(0.08, 4.1, 4.1, 2.8, 0.6, 0, S3, 0.5, 40), egg(0.1, 4.1, 4.1, 2.95, 0.6, 0, FILM, 0.5, 40), hoop(4.9, 0.42, 2.75, 0.6, 0, BONE, Math.PI), hoop(4.4, 0.14, 2.95, 0.6, 0, GLOW, Math.PI), at(cyl(4.6, 4.9, 0.4, 20, S2), 4.6, 0.6, 0), at(disc(3.6, 0, FILM), 4.8, 0.86, 0), at(flat(3.7, 0.13, 0, GLOW), 4.8, 0.88, 0));
    both(s => { t.add(horn([[2.6, 1.6, s * 5.6], [5.6, 0.8, s * 7.4], [8.2, 2.2, s * 6.6], [9.0, 4.6, s * 5.0]], 0.75, 0.07, BONE, 10, 22)); for (let i = 0; i < 4; i++) t.add(horn([[0.6 - i * 1.7, 4.6 - i * 0.3, s * 4.6], [0.3 - i * 1.7, 5.9 - i * 0.4, s * 5.7], [-0.5 - i * 1.7, 6.7 - i * 0.5, s * 6.0]], 0.3, 0.04, BONE)); });
  },
  airpad(t) { // an altar on pillars
    t.add(tier(5.6, 0, 0.5, S3, 18), tier(1.9, 0.5, 2.8, S2, 12), flat(2.2, 0.13, 1.6, GLOW)); turn(t, 6, p => p.add(stone(4.3, 0, 3.2, 0.75, S1, 0, 0.4)), 0.5);
    t.add(at(cyl(6.6, 5.9, 0.9, 18, S1), 0, 4.0, 0), at(cyl(5.7, 5.7, 0.2, 18, S2), 0, 4.5, 0), flat(6.45, 0.12, 4.1, GLOW), at(disc(3.3, 0, FILM), 0, 4.66, 0), flat(3.4, 0.16, 4.66, GLOW));
    turn(t, 6, (p, i) => p.add(rot(egg(1.3, 1.0, 1.5, 5.6, 4.4, 0, i % 2 ? S2 : MAG, 0.5), 0, 0, 0), ...(i % 2 ? [] : [horn([[6.0, 4.6, 0], [7.2, 5.8, 0], [6.8, 7.6, 0], [5.8, 8.4, 0]], 0.42, 0.06, BONE, 8, 16)])));
  },
  pad(t) { // sealed jars around a well
    t.add(tier(5.7, 0, 0.5, S3, 16), tier(5.0, 0.5, 0.35, S1, 16), flat(5.1, 0.1, 0.6, GLOW), at(cyl(1.5, 1.8, 1.2, 14, S2), 0, 1.4, 0), at(disc(1.25, 0, GLOW), 0, 2.0, 0), at(cyl(0.9, 1.1, 2.6, 18, BEAM), 0, 3.2, 0));
    turn(t, 5, (p, i) => { const h = i % 2 ? 1.9 : 1.55; p.add(egg(1.35, h, 1.35, 3.4, 0.8 + h * 0.8, 0, S1), at(torus(1.3, 0.13, 0, 0, 0, BONE), 3.4, 0.8 + h * 0.8, 0).rotateX(Math.PI / 2), egg(1.0, 0.75, 1.0, 3.4, 0.75 + h * 1.45, 0, MAG, 0.5), egg(0.24, 0.24, 0.24, 3.4, 1.5 + h * 1.45, 0, BONE), egg(0.12, 0.6, 0.12, 4.75, 0.8 + h * 0.8, 0, GLOW)); }, 0.2);
  },
  gen(t) { // a caged light in a small stone circle
    t.add(tier(5.8, 0, 0.6, S3, 18), tier(4.4, 0.6, 0.8, S1, 16), flat(4.6, 0.12, 0.75, GLOW), at(cyl(0.9, 1.5, 1.7, 16, S3), 0, 2.2, 0)); turn(t, 7, (p, i) => p.add(stone(4.7, 0, i % 2 ? 3.0 : 4.0, 0.85, i % 2 ? S1 : MAG, Math.PI, 0.5)));
    t.add(egg(2.0, 2.0, 2.0, 0, 5.0, 0, GLOW)); for (let i = 0; i < 4; i++) t.add(rot(torus(2.35, 0.19, 0, 5.0, 0, i % 2 ? MAG : BONE), 0, i * Math.PI / 4 + 0.3, 0)); t.add(egg(0.8, 0.5, 0.8, 0, 7.4, 0, S2), horn([[0, 7.6, 0], [0, 9.0, 0]], 0.2, 0.03, BONE));
  },
  turret(t, u) { // squat stone drum, bell-mouthed cannon
    t.add(tier(3.6, 0, 0.4, S3, 14), tier(2.6, 0.4, 1.4, S1, 12), flat(2.75, 0.1, 0.55, GLOW)); turn(t, 5, p => p.add(stone(2.75, 0, 1.7, 0.55, MAG, 0, 0.3, false)), 0.5); u.add(cyl(1.5, 1.7, 0.35, 18, S3), egg(1.85, 1.35, 1.7, -0.1, 0.15, 0, S2, 0.5), rot(egg(1.7, 1.35, 1.5, -0.25, 0.3, 0, MAG, 0.5), 0, 0, 0.1), xc(0.5, 0.42, 2.4, 2.2, 0.75, 0, S3), xc(0.75, 0.5, 0.55, 3.45, 0.75, 0, BONE), egg(0.16, 0.52, 0.52, 3.65, 0.75, 0, GLOW)); both(s => u.add(horn([[-0.2, 1.1, s * 1.2], [-1.2, 2.0, s * 2.0], [-0.6, 2.4, s * 2.7], [0.6, 1.8, s * 2.6]], 0.33, 0.05, BONE, 8, 16))); u.position.set(0, 2.0, 0);
  },
  super(t) { // Feeding pit, the superweapon building: a ring of teeth round a throat of violet light
    t.add(tier(7.4, 0, 0.6, S3, 20), tier(6.6, 0.6, 0.9, S1, 18), flat(6.75, 0.13, 0.75, GLOW)); for (const [R, r, y, m] of [[5.0, 1.15, 1.7, S2], [4.7, 0.95, 2.5, MAG], [4.2, 0.7, 3.1, S1]]) t.add(flat(R, r, y, m));
    t.add(at(cyl(3.7, 3.7, 0.1, 30, S3), 0, 2.6, 0), at(flat(2.7, 0.3, 0, GLOW), 0, 2.72, 0), egg(1.7, 0.5, 1.7, 0, 2.7, 0, GLOW), at(cyl(2.9, 1.7, 5.2, 26, BEAM), 0, 5.3, 0));
    turn(t, 9, (p, i) => p.add(horn([[4.9, 2.6, 0], [5.4, i % 2 ? 4.6 : 5.6, 0], [4.4, i % 2 ? 6.5 : 8.2, 0], [2.4, i % 2 ? 7.2 : 9.3, 0]], 0.68, 0.05, BONE, 9, 20), egg(0.85, 0.7, 1.0, 5.0, 2.7, 0, S3))); turn(t, 9, p => p.add(horn([[3.9, 3.2, 0], [3.5, 4.1, 0], [2.6, 4.4, 0]], 0.3, 0.04, BONE)), 0.5);
    turn(t, 4, (p, i) => p.add(stone(6.7, 0, i % 2 ? 4.2 : 5.2, 1.1, MAG, 0, 0.4)), 0.5); turn(t, 4, p => { for (const z of [-0.8, 0.8]) p.add(egg(0.55, 0.75, 0.55, 6.5, 0.9, z, S1), egg(0.2, 0.2, 0.2, 6.6, 1.6, z, GLOW)); });
  },
};

// ---------- Shards: cut crystal, sharp points, pieces that float ----------
const F1 = M(K[0], { r: 0.28, m: 0.45 }), F2 = M(K[1], { r: 0.3, m: 0.5 }), F3 = M(K[2], { r: 0.4, m: 0.5 }), ICE = M(K[3], { r: 0.25, m: 0.15 }), FM = M(0xff00ff, { r: 0.4 });
// crystals are cut like diamonds: many small facets, glassy, and marked `gem` so they flash as the light moves (render-game.html)
const cutOf = new Map(), cut = m => { if (m === GLOW) return m; if (!cutOf.has(m)) { const c = m === FM ? m.clone() : M({ [F1.uuid]: 0x9fb6c9, [ICE.uuid]: 0xeaf6ff }[m.uuid] ?? 0x9fb6c9, { r: 0.08, m: 0.25 }); c.userData.gem = m === FM ? 0.6 : 1; c.envMapIntensity = 5; cutOf.set(m, c); } return cutOf.get(m); };
function shard(a, b, r, m, k = 0.35, n = 5, w = 1) { // a crystal from a to b, thickest (r) at share k of its length, with a second ring of facets above
  const A = V(...a), B = V(...b), d = B.clone().sub(A), L = d.length(), pts = [[0, 0, 0], [0, L, 0]], q = n + 1, k2 = k + (1 - k) * 0.42, r2 = 0.76;
  for (let i = 0; i < q; i++) { const e = i * 2 * Math.PI / q, f = e + Math.PI / q; pts.push([Math.cos(e) * r, L * k, Math.sin(e) * r * w], [Math.cos(f) * r * r2, L * k2, Math.sin(f) * r * r2 * w], [Math.cos(f) * r * 0.72, L * k * 0.5, Math.sin(f) * r * 0.72 * w]); }
  const o = hull3(pts, cut(m)); o.position.copy(A); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return o;
}
const hex = (r, y, o = 0, n = 6) => Array.from({ length: n }, (_, i) => [Math.cos(i * 2 * Math.PI / n + o) * r, y, Math.sin(i * 2 * Math.PI / n + o) * r]);
const slab = (r0, r1, y0, y1, m, n = 6, o = 0) => hull3([...hex(r0, y0, o, n), ...hex(r1, y1, o, n)], m);
const gem = (r, h, x, y, z, m) => { const o = at(hull3([[0, 1, 0], [0, -1, 0], ...hex(0.8, 0.42, 0, 8), ...hex(1, 0.05, Math.PI / 8, 8), ...hex(0.72, -0.4, 0, 8)], cut(m)), x, y, z); o.scale.set(r, h, r); return o; };
const shards = {
  hq(t, u) { // a crown of leaning crystals round one that never touches the ground
    t.add(slab(12.2, 13.4, 0, 0.7, F3), slab(12.0, 9.4, 0.7, 1.7, F1), slab(9.55, 9.55, 1.35, 1.5, GLOW), slab(9.0, 6.4, 1.7, 3.3, F2), slab(5.0, 4.2, 3.3, 3.6, GLOW), gem(2.7, 5.4, 0, 9.4, 0, ICE));
    turn(t, 6, (p, i) => p.add(shard([8.6, 0.6, 0], [i % 2 ? 6.2 : 5.2, i % 2 ? 9.2 : 12.6, 0], i % 2 ? 1.35 : 1.75, i % 2 ? ICE : FM, 0.32, 5, 0.75), shard([10.2, 0.6, 1.5], [10.9, i % 2 ? 4.4 : 3.2, 1.9], 0.7, F1, 0.35, 5), shard([9.8, 0.6, -1.7], [10.6, 2.8, -2.2], 0.55, ICE, 0.35, 4)), 0.5);
    turn(t, 6, (p, i) => { if (i) p.add(hull3([[10.6, 1.3, -2.6], [10.6, 1.3, 2.6], [7.2, 2.95, -2.0], [7.2, 2.95, 2.0], [8.9, 2.55, 0]], FM)); }); turn(t, 5, p => p.add(shard([4.0, 8.4, 0], [4.4, 11.0, 0], 0.4, F1, 0.5, 4)), 0.3);
    t.add(hull3([[11.4, 0.7, -1.9], [11.4, 0.7, 1.9], [10.4, 5.0, 0], [9.2, 0.7, -1.9], [9.2, 0.7, 1.9]], F2), hull3([[11.52, 0.7, -1.2], [11.52, 0.7, 1.2], [10.75, 3.9, 0], [11.0, 0.7, 0]], GLOW));
    u.add(gem(1.0, 0.8, 0, 0.6, 0, FM)); both(s => u.add(shard([-1.2, 0.7, s * 0.6], [4.4, 0.6, s * 0.2], 0.42, ICE, 0.25, 4, 0.7))); u.add(shard([0.4, 0.6, 0], [3.6, 0.6, 0], 0.18, GLOW, 0.3, 4)); u.position.set(6.4, 3.9, 0);
  },
  barracks(t) { // two blades lean together; the light fills the gap
    t.add(slab(6.2, 6.7, 0, 0.5, F3), slab(6.0, 4.6, 0.5, 1.2, F1), slab(5.55, 5.55, 0.62, 0.78, GLOW));
    both(s => t.add(shard([-0.2, 0.4, s * 4.4], [-0.2, 10.6, s * 0.35], 1.25, FM, 0.3, 4, 1), shard([-1.8, 0.8, s * 4.2], [-3.2, 7.4, s * 2.4], 0.8, ICE, 0.35, 5, 0.7), shard([-3.4, 0.8, s * 2.2], [-4.9, 4.8, s * 1.9], 0.7, F1, 0.35, 5), shard([3.6, 0.7, s * 3.4], [4.4, 3.4, s * 4.0], 0.5, F1, 0.35, 5), shard([1.5, 5.0, s * 3.6], [1.2, 8.0, s * 2.6], 0.3, ICE, 0.4, 4)));
    t.add(hull3([[-0.25, 1.2, -3.2], [-0.25, 1.2, 3.2], [-0.25, 9.0, 0], [-0.15, 1.2, -3.2], [-0.15, 1.2, 3.2], [-0.15, 9.0, 0]], FILM), gem(0.6, 1.1, -0.2, 11.8, 0, GLOW), hull3([[1.0, 1.2, -2.4], [1.0, 1.2, 2.4], [6.8, 0.1, -1.7], [6.8, 0.1, 1.7], [1.0, 0.4, 0], [6.6, 0.6, 0]], F2), hull3([[1.4, 1.22, -0.5], [1.4, 1.22, 0.5], [6.4, 0.62, 0], [1.4, 0.8, 0]], GLOW));
  },
  garage(t) { // a tent of long blades over a cut and lit floor
    t.add(slab(8.6, 9.2, 0, 0.5, F3), slab(8.2, 6.4, 0.5, 1.0, F1), at(slab(3.7, 3.7, 0, 0.1, GLOW), 1.6, 0.98, 0), at(slab(3.3, 3.3, 0, 0.16, F2), 1.6, 0.98, 0), at(slab(3.0, 2.6, 0, 6.4, BEAM), 1.6, 1.2, 0));
    both(s => { for (const [x, h, m, r] of [[4.6, 8.2, ICE, 1.0], [1.4, 10.2, FM, 1.35], [-2.0, 9.4, F1, 1.3], [-5.0, 7.6, FM, 1.2]]) t.add(shard([x, 0.3, s * 6.3], [x - 1.0, h, s * 0.5], r, m, 0.33, 4, 0.8)); t.add(shard([6.8, 0.5, s * 3.6], [8.8, 2.4, s * 4.4], 0.5, F1, 0.35, 5)); });
    t.add(hull3([[-5.8, 0.8, -4.4], [-5.8, 0.8, 4.4], [-3.4, 0.8, -4.0], [-3.4, 0.8, 4.0], [-5.8, 4.6, 0], [-4.2, 4.0, 0]], F2), hull3([[-3.32, 1.2, -2.6], [-3.32, 1.2, 2.6], [-3.95, 3.4, 0], [-3.7, 1.2, 0]], GLOW), gem(0.7, 1.3, 0.4, 11.4, 0, GLOW));
  },
  airpad(t) { // a slab that hangs in the air over its own light
    t.add(slab(4.2, 4.6, 0, 0.4, F3), slab(4.4, 2.6, 0.4, 1.0, F1), gem(1.0, 1.5, 0, 2.2, 0, GLOW), slab(2.6, 6.4, 3.2, 4.4, F2), slab(6.4, 5.7, 4.4, 4.8, F1), slab(6.0, 6.0, 4.42, 4.55, GLOW), slab(3.7, 3.7, 4.8, 4.86, GLOW), slab(3.2, 3.2, 4.8, 4.92, F3), gem(0.7, 0.12, 0, 4.98, 0, GLOW));
    turn(t, 6, (p, i) => p.add(hull3([[5.7, 4.82, -2.2], [5.7, 4.82, 2.2], [4.3, 4.86, -1.6], [4.3, 4.86, 1.6], [5.1, 5.05, 0]], i % 2 ? ICE : FM)), 0.5); turn(t, 6, (p, i) => p.add(shard([5.9, i % 2 ? 3.4 : 2.6, 0], [6.9, i % 2 ? 6.4 : 8.0, 0], 0.5, i % 2 ? ICE : FM, 0.4, 4), shard([3.9, 0.3, 0], [4.7, 2.2, 0], 0.4, F1, 0.35, 5)));
  },
  pad(t) { // crystals grown in rows and cut to size
    t.add(slab(5.3, 5.8, 0, 0.5, F3), slab(5.6, 4.7, 0.5, 0.9, F1), slab(5.15, 5.15, 0.6, 0.72, GLOW)); let i = 0; for (const [x, z, h, r] of [[-1.6, -1.4, 6.2, 1.15], [-2.9, 0.8, 4.4, 0.95], [0.3, -2.9, 4.8, 0.95], [-0.6, 0.6, 3.6, 0.85], [-3.2, -2.6, 3.6, 0.8], [-1.6, 2.8, 2.8, 0.75], [1.4, -1.1, 3.0, 0.75]]) t.add(shard([x, 0.5, z], [x * 1.25, h, z * 1.25], r, [FM, ICE, FM, F1, ICE, FM, ICE][i++], 0.4, 5));
    for (const [x, y, z] of [[2.7, 1.5, 1.8], [2.7, 1.5, 3.2], [1.3, 1.5, 3.3], [2.4, 2.7, 2.7]]) t.add(rot(at(box(1.05, 1.05, 1.05, ICE), x, y, z), 0, 0.3, 0), rot(at(box(1.09, 0.16, 1.09, GLOW), x, y, z), 0, 0.3, 0)); t.add(gem(0.5, 0.9, 3.2, 3.0, -1.4, GLOW), shard([3.2, 0.7, -1.4], [3.2, 1.9, -1.4], 0.6, F1, 0.2, 5));
  },
  gen(t) { // a spinning light pinned between four spikes
    t.add(slab(5.3, 5.9, 0, 0.6, F3), slab(5.7, 4.0, 0.6, 1.4, F1), slab(4.95, 4.95, 0.85, 1.0, GLOW), slab(2.4, 1.0, 1.4, 2.4, F2), gem(1.8, 2.6, 0, 5.6, 0, ICE));
    turn(t, 4, (p, i) => p.add(shard([4.4, 0.5, 0], [2.4, 9.6, 0], 1.0, i % 2 ? ICE : FM, 0.3, 4, 0.8), shard([3.0, 5.6, 0], [2.0, 5.6, 0], 0.24, GLOW, 0.3, 4)), 0.5); turn(t, 4, p => p.add(shard([2.8, 4.8, 0], [2.8, 6.6, 0], 0.3, F1, 0.5, 4), shard([4.6, 0.6, 0], [5.2, 2.6, 0], 0.55, FM, 0.35, 5)));
  },
  turret(t, u) { // a blade that floats and follows you
    t.add(slab(3.2, 3.6, 0, 0.4, F3), slab(3.4, 1.8, 0.4, 1.4, F1), slab(2.75, 2.75, 0.7, 0.82, GLOW), gem(0.5, 0.6, 0, 1.9, 0, GLOW)); turn(t, 6, (p, i) => p.add(shard([2.5, 0.3, 0], [3.0, i % 2 ? 2.0 : 2.8, 0], 0.42, i % 2 ? ICE : FM, 0.35, 5)), 0.5);
    u.add(hull3([[1.4, 0.3, 0], [-0.4, 0.3, 1.0], [-0.4, 0.3, -1.0], [-1.6, 0.4, 0], [-0.4, 1.2, 0], [-0.2, -0.4, 0]], F2), hull3([[0.9, 0.62, 0], [-0.4, 0.6, 0.85], [-0.4, 0.6, -0.85], [-1.5, 0.6, 0], [-0.5, 1.35, 0]], FM), shard([0.8, 0.3, 0], [4.0, 0.3, 0], 0.17, GLOW, 0.3, 4)); both(s => u.add(shard([0.0, 0.3, s * 0.65], [4.6, 0.3, s * 0.2], 0.32, ICE, 0.25, 4, 0.7), shard([-1.0, 0.8, s * 0.5], [-2.6, 2.0, s * 0.9], 0.24, ICE, 0.3, 4))); u.position.set(0, 2.9, 0);
  },
  super(t) { // Choir spire, the superweapon building: one tall note, and a ring of forks tuned to it that hang in the air
    t.add(slab(6.8, 7.4, 0, 0.5, F3), slab(7.0, 5.0, 0.5, 1.4, F1), slab(6.2, 6.2, 0.72, 0.88, GLOW), slab(3.4, 2.0, 1.4, 2.8, F2), shard([0, 2.4, 0], [0, 15.2, 0], 1.55, ICE, 0.34, 6), slab(2.3, 2.3, 2.3, 2.45, GLOW));
    turn(t, 6, (p, i) => p.add(shard([5.4, 0.5, 0], [4.7, i % 2 ? 4.6 : 6.6, 0], 0.95, i % 2 ? F1 : FM, 0.34, 5, 0.8), shard([2.4, 1.2, 0], [1.6, 7.0, 0], 0.55, FM, 0.3, 4)), 0.5);
    turn(t, 6, (p, i) => { const y = i % 2 ? 8.2 : 9.4; p.add(shard([4.0, y - 1.6, 0], [4.0, y, 0], 0.3, F1, 0.4, 4)); both(s => p.add(shard([4.0, y - 0.3, s * 0.12], [4.1, y + 3.0, s * 0.62], 0.34, ICE, 0.45, 4))); p.add(gem(0.24, 0.3, 4.0, y + 1.5, 0, GLOW)); });
    for (const [r, y] of [[2.1, 6.2], [1.6, 9.8]]) t.add(at(new THREE.Mesh(new THREE.TorusGeometry(r, 0.09, 4, 6), GLOW).rotateX(Math.PI / 2), 0, y, 0));
  },
};
export function build() { const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret); ({ veil, elders, shards })[CLAN][N](tank, turret); lit(tank); return { tank, turret }; }
