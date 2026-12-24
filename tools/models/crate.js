import { THREE, M, C, at, box, bar, lit, rng } from './kit.js';
// Supply crate: olive ammunition box with yellow straps, corner irons, stencil plate and a parachute bundle strap.
export function crate(o) {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret); const add = m => { tank.add(m); return m; };
  const s = o.s, h = o.h, B = M(o.body), D = M(o.dark), S = M(o.strap, { r: 0.6 }), I = C.STEEL_D;
  add(at(box(s * 0.98, 0.18, s * 0.2, C.BAG), 0, 0.09, -s * 0.32)); add(at(box(s * 0.98, 0.18, s * 0.2, C.BAG), 0, 0.09, s * 0.32));
  add(at(box(s, h, s, B), 0, 0.18 + h / 2, 0));
  for (const y of [0.18 + h * 0.2, 0.18 + h * 0.8]) add(at(box(s * 1.03, h * 0.1, s * 1.03, D), 0, y, 0)); // battens
  add(at(box(s * 1.05, 0.14, s * 1.05, D), 0, 0.18 + h, 0)); add(at(box(s * 0.86, 0.1, s * 0.86, B), 0, 0.27 + h, 0));
  for (const z of [-0.26, 0.26]) add(at(box(s * 1.08, h + 0.24, s * 0.12, S), 0, 0.18 + h / 2 + 0.06, z * s));
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0.3, h + 0.1]) add(at(box(s * 0.16, h * 0.22, s * 0.16, I), x * s * 0.47, y + 0.05, z * s * 0.47));
  if (o.deco) o.deco(add, s, h + 0.33);
  lit(tank); return { tank, turret };
}
export const build = () => crate({ s: 2.1, h: 1.25, body: 0x7d7a4a, dark: 0x5b5936, strap: 0xe1b640 });
