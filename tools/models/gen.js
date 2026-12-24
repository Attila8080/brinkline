import { THREE, M, C, at, box, cyl, hull3, ring, oct, bar, lit } from './kit.js';
// Brinkline Power generator: chamfered sand-concrete slab with a team edge band, a round turbine drum with team
// panels and a glowing core, two tall exhaust stacks, a transformer bank with insulators, cable runs. ~11 m square. +X = front.
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  const { SAND, SAND_D, DECK, DARK, STEEL, STEEL_D, MAG, YEL, CRATE } = C, HOT = M(0xffe27a, { e: 0xffc23a }), COP = M(0xa8623a, { r: 0.4, m: 0.6 });
  const add = m => { tank.add(m); return m; };
  add(hull3([...oct(5.9, 1, 0), ...oct(5.9, 1, 0.35)], DARK)); add(hull3([...oct(5.75, 0.95, 0.3), ...oct(5.75, 0.95, 0.7)], MAG)); add(hull3([...oct(5.25, 0.85, 0.3), ...oct(5.25, 0.85, 0.8)], SAND));
  // turbine hall: drum on a sloped plinth
  const dx = -0.7, dz = 0.8;
  add(at(hull3([...ring(3.7, 0, 12), ...ring(3.3, 1.0, 12)], SAND_D), dx, 0.8, dz));
  add(at(cyl(2.95, 3.0, 2.9, 24, STEEL_D), dx, 3.2, dz));
  for (let i = 0; i < 12; i++) { const a = (i + 0.5) * Math.PI / 6, m = i % 3 === 1 ? STEEL : MAG; const p = box(0.28, 2.3, 1.22, m); p.position.set(dx + Math.cos(a) * 2.98, 3.2, dz + Math.sin(a) * 2.98); p.rotation.y = -a; add(p); }
  add(at(cyl(3.2, 3.2, 0.32, 24, DECK), dx, 4.75, dz)); add(at(cyl(2.5, 3.05, 0.5, 24, MAG), dx, 5.15, dz)); add(at(cyl(1.75, 1.75, 0.5, 20, DARK), dx, 5.25, dz));
  add(at(cyl(1.4, 1.55, 0.55, 18, HOT), dx, 5.35, dz));
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3; add(bar([dx + Math.cos(a) * 0.35, 5.95, dz + Math.sin(a) * 0.35], [dx + Math.cos(a) * 2.2, 5.45, dz + Math.sin(a) * 2.2], 0.12, STEEL_D)); }
  add(at(cyl(0.45, 0.5, 0.35, 10, STEEL), dx, 5.9, dz));
  // exhaust stacks with banded tops, braced to the drum
  for (const z of [-3.7, -1.9]) { const x = -3.7; add(at(cyl(0.85, 1.05, 0.9, 12, SAND_D), x, 1.2, z)); add(at(cyl(0.55, 0.7, 6.6, 14, STEEL), x, 4.7, z)); add(at(cyl(0.66, 0.66, 0.6, 14, MAG), x, 6.9, z)); add(at(cyl(0.7, 0.62, 0.35, 14, DARK), x, 8.05, z)); }
  add(bar([-3.7, 5.2, -3.7], [-3.7, 5.2, -1.9], 0.1, STEEL_D)); add(bar([-3.7, 4.2, -1.9], [dx - 1.5, 4.2, dz - 2], 0.3, STEEL, 8));
  // transformers with copper coils and white insulators
  const INS = M(0xe4dfd0, { r: 0.4 });
  for (const x of [1.6, 3.7]) { add(at(box(1.5, 1.5, 1.6, DECK), x, 1.55, -3.6)); for (let k = 0; k < 4; k++) add(at(box(1.56, 1.2, 0.08, STEEL_D), x, 1.5, -4.2 + k * 0.4));
    for (const o of [-0.4, 0.4]) { for (let k = 0; k < 3; k++) add(at(cyl(0.17, 0.2, 0.16, 8, INS), x + o, 2.42 + k * 0.22, -3.6)); add(at(cyl(0.08, 0.08, 0.3, 6, COP), x + o, 3.1, -3.6)); } }
  add(bar([1.2, 3.2, -3.6], [4.1, 3.2, -3.6], 0.05, DARK)); add(bar([1.2, 3.2, -3.6], [dx + 1.2, 5.3, dz - 1.6], 0.05, DARK));
  // control cabin + warning board at the front, pipe run, drums
  add(at(box(1.8, 1.9, 2.4, SAND), 3.9, 1.75, 2.6)); add(at(box(2.1, 0.25, 2.7, MAG), 3.9, 2.82, 2.6)); add(at(box(0.08, 0.6, 1.6, C.GLASS), 4.83, 2.0, 2.6)); add(at(box(0.6, 0.3, 0.6, DECK), 3.7, 3.08, 2.2));
  add(at(box(0.1, 0.9, 0.9, YEL), 4.86, 1.35, 0.2)); add(bar([4.8, 0.8, 0.2], [4.8, 1.8, 0.2], 0.06, DARK));
  for (const z of [-0.7, -0.2]) add(bar([2.2, 1.15, z], [4.9, 1.15, z], 0.16, COP, 8));
  for (const [x, z] of [[-4.4, 4.2], [-3.6, 4.6], [-4.6, 3.3]]) { add(at(cyl(0.36, 0.36, 0.95, 10, CRATE), x, 1.27, z)); add(at(cyl(0.37, 0.37, 0.06, 10, DARK), x, 1.77, z)); }
  lit(tank); return { tank, turret };
}
