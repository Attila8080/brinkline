import { THREE, M, C, at, box, cyl, hull3, oct, ring, bar, lit } from './kit.js';
// Brinkline Power mast: concrete footing with a team band, a tapering lattice tower with ladder and cable drops,
// insulator arms, equipment cabinets, and a lamp housing at the top (the game draws the lamp itself). ~13 m tall.
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  const { SAND, SAND_D, DECK, DARK, STEEL, STEEL_D, MAG } = C, INS = M(0xe4dfd0, { r: 0.4 }), LAT = M(0x565d60, { r: 0.6, m: 0.2 });
  const add = m => { tank.add(m); return m; }, H = 12.2, b0 = 1.75, b1 = 0.5;
  add(hull3([...ring(3.5, 0, 8), ...ring(3.35, 0.35, 8)], DARK)); add(hull3([...ring(3.3, 0.3, 8), ...ring(3.2, 0.62, 8)], MAG)); add(hull3([...ring(2.9, 0.3, 8), ...ring(2.75, 0.75, 8)], SAND));
  const P = (i, k) => { const t = b0 + (b1 - b0) * k, [x, z] = [[1, 1], [1, -1], [-1, -1], [-1, 1]][i % 4]; return [x * t, 0.75 + H * k, z * t]; };
  for (let i = 0; i < 4; i++) { const f = P(i, 0); add(at(box(0.75, 0.45, 0.75, SAND_D), f[0], 0.95, f[2])); add(bar(P(i, 0), P(i, 1), 0.17, LAT)); }
  const ks = [0, 0.27, 0.5, 0.7, 0.86, 1];
  for (let j = 0; j < ks.length - 1; j++) for (let i = 0; i < 4; i++) { add(bar(P(i, ks[j]), P(i + 1, ks[j + 1]), 0.085, LAT)); add(bar(P(i + 1, ks[j]), P(i, ks[j + 1]), 0.085, LAT)); add(bar(P(i, ks[j + 1]), P(i + 1, ks[j + 1]), 0.085, LAT)); }
  // cross arms with insulators
  for (const [y, w] of [[9.4, 2.6], [11.4, 2.0]]) for (const s of [-1, 1]) { add(bar([0, y, 0], [0, y + 0.25, s * w], 0.1, STEEL)); add(bar([0, y - 0.8, s * 0.6], [0, y + 0.2, s * w], 0.06, STEEL)); for (let k = 0; k < 3; k++) add(at(cyl(0.17, 0.2, 0.15, 8, INS), 0, y - 0.05 - k * 0.2, s * (w - 0.12))); }
  add(at(cyl(0.95, 0.75, 0.3, 10, DECK), 0, H + 0.8, 0)); add(at(cyl(0.55, 0.7, 0.35, 10, STEEL_D), 0, H + 1.1, 0)); // lamp platform
  // team banners on the lower lattice, cabinets, warning plate, cables
  for (const s of [-1, 1]) add(at(box(0.08, 1.5, 1.5, MAG), s * 1.35, 4.4, 0));
  add(at(box(0.9, 1.4, 1.3, DECK), 0.4, 1.45, 0)); add(at(box(0.05, 0.5, 0.5, C.YEL), 0.88, 1.6, 0)); add(at(box(0.6, 0.9, 0.7, STEEL), -0.6, 1.2, 0.5));
  for (const z of [-0.12, 0.12]) add(bar([-0.55, 2, z], [-0.1, 12.2, z], 0.05, DARK));
  lit(tank); return { tank, turret };
}
