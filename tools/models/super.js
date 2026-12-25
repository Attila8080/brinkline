import { THREE, M, C, V, at, box, cyl, sph, hull3, ring, oct, bar, lit } from './kit.js';
// Brinkline Uplink dish, the US superweapon building: the generator's concrete slab and team band, a round plinth and
// the Command base's radar dish grown to twelve metres, tilted at the sky on a yoke, with a cabin, a transformer and
// cable runs. ~14 m square. +X = front.
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  const { SAND, SAND_D, DECK, DARK, STEEL, STEEL_D, MAG, YEL, CRATE, GLASS } = C, PALE = M(0xd8d2c0, { r: 0.5 }), HOT = M(0x9fd8ff, { e: 0x3f9fe8 });
  const add = (...m) => tank.add(...m);
  add(hull3([...oct(7.0, 1.6, 0), ...oct(7.0, 1.6, 0.35)], DARK), hull3([...oct(6.85, 1.55, 0.3), ...oct(6.85, 1.55, 0.75)], MAG), hull3([...oct(6.35, 1.45, 0.3), ...oct(6.35, 1.45, 0.9)], SAND));
  add(at(hull3([...ring(4.2, 0, 12), ...ring(3.5, 1.5, 12)], SAND_D), 0, 0.9, 0), at(cyl(3.65, 3.65, 0.4, 24, MAG), 0, 2.4, 0), at(cyl(2.6, 2.9, 1.0, 20, STEEL_D), 0, 3.0, 0), at(cyl(2.9, 2.9, 0.25, 20, DECK), 0, 3.55, 0));
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.39, b = box(0.5, 1.5, 0.9, i % 2 ? STEEL : SAND); b.position.set(Math.cos(a) * 3.75, 1.65, Math.sin(a) * 3.75); b.rotation.y = -a; add(b); }
  // yoke: two arms hold the dish at its hips
  for (const s of [-1, 1]) add(hull3([[-1.3, 3.6, s * 1.9], [1.3, 3.6, s * 1.9], [-1.3, 3.6, s * 2.5], [1.3, 3.6, s * 2.5], [-0.5, 7.2, s * 1.9], [0.5, 7.2, s * 1.9], [-0.5, 7.2, s * 2.5], [0.5, 7.2, s * 2.5]], STEEL), at(cyl(0.7, 0.7, 0.9, 16, MAG).rotateX(Math.PI / 2), 0, 6.8, s * 2.3));
  // the dish, opening towards its own +Y, then tipped forward
  const D = new THREE.Group(); D.position.set(0, 6.9, 0); D.rotation.z = -0.62; add(D);
  const R = 6.1, cup = r => 0.6 + 2.5 * (r / R) ** 2, rs = [0.3, 1.5, 2.7, 3.9, 5.0, R];
  const shell = (pts, m) => { const g = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 32), m); return g; };
  const face = PALE.clone(), back = STEEL.clone(); face.side = back.side = THREE.DoubleSide;
  D.add(shell(rs.map(r => [r, cup(r)]), face), shell(rs.map(r => [r, cup(r) - 0.22]), back));
  const band = MAG.clone(); band.side = THREE.DoubleSide; D.add(shell([[4.7, cup(4.7) + 0.04], [5.35, cup(5.35) + 0.04], [R + 0.02, cup(R) + 0.04]], band), shell([[R + 0.02, cup(R) + 0.05], [R + 0.16, cup(R) - 0.05], [R + 0.02, cup(R) - 0.26]], STEEL_D));
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, p = r => [Math.cos(a) * r, cup(r) + 0.05, Math.sin(a) * r]; D.add(bar(p(0.6), p(2.6), 0.05, STEEL), bar(p(2.6), p(4.7), 0.05, STEEL)); const q = r => [Math.cos(a) * r, cup(r) - 0.3, Math.sin(a) * r]; D.add(bar([Math.cos(a) * 1.0, -0.9, Math.sin(a) * 1.0], q(4.6), 0.09, STEEL_D)); }
  D.add(at(cyl(1.3, 1.0, 1.7, 16, DECK), 0, -0.3, 0), at(cyl(0.55, 0.75, 0.5, 14, STEEL_D), 0, 0.85, 0));
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; D.add(bar([Math.cos(a) * 4.4, cup(4.4), Math.sin(a) * 4.4], [Math.cos(a) * 0.35, 6.4, Math.sin(a) * 0.35], 0.09, STEEL)); }
  D.add(at(cyl(0.65, 0.5, 0.9, 14, MAG), 0, 6.6, 0), at(cyl(0.45, 0.3, 0.5, 14, HOT), 0, 5.95, 0), at(sph(0.32, HOT), 0, 7.25, 0));
  // control cabin, transformer, cable runs, warning board
  add(at(box(2.2, 2.0, 2.8, SAND), 4.7, 1.9, 3.9), at(box(2.5, 0.28, 3.1, MAG), 4.7, 3.0, 3.9), at(box(0.08, 0.7, 2.0, GLASS), 5.83, 2.2, 3.9), at(box(0.8, 0.35, 0.8, DECK), 4.4, 3.3, 3.4), bar([5.3, 3.1, 4.9], [5.3, 5.2, 4.9], 0.05, STEEL));
  for (const z of [-4.9, -3.4]) { add(at(box(1.7, 1.5, 1.1, DECK), 4.4, 1.65, z)); for (let k = 0; k < 4; k++) add(at(box(0.08, 1.2, 1.16, STEEL_D), 3.8 + k * 0.4, 1.6, z)); for (const o of [-0.45, 0.45]) add(at(cyl(0.12, 0.17, 0.7, 8, PALE), 4.4 + o, 2.7, z)); }
  for (const z of [-0.6, 0, 0.6]) add(bar([3.6, 1.15, z], [6.3, 1.15, z], 0.16, STEEL_D, 8)); add(bar([4.4, 1.1, -3.0], [2.8, 1.8, -1.8], 0.14, DARK, 8), at(box(0.1, 0.9, 0.9, YEL), 6.42, 1.45, -1.6));
  for (const [x, z] of [[-5.3, 4.3], [-4.5, 5.0], [-5.6, -3.9]]) add(at(cyl(0.4, 0.4, 1.05, 10, CRATE), x, 1.4, z), at(cyl(0.41, 0.41, 0.07, 10, DARK), x, 1.95, z)); add(at(box(1.2, 1.0, 1.2, CRATE), -5.1, 1.4, -5.0));
  lit(tank); return { tank, turret };
}
