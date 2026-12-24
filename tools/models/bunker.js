import { THREE, M, C, at, box, cyl, sph, hull3, rng, bar, lit } from './kit.js';
// Brinkline Wooden bunker (field-built by APCs): stacked logs round a square pit, open firing slit on all four sides,
// a plank and earth roof with a team-coloured recognition panel, sandbags and a camouflage net. ~8 m square. +X = front.
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret); const R = rng(11);
  const L1 = M(0x8a6238), L2 = M(0x75522e), L3 = M(0x9a7044), END = M(0xc09a66), PL = M(0x7d5d38), PL2 = M(0x6a4d2d), EARTH = M(0x8f744c, { r: 1 });
  const add = m => { tank.add(m); return m; }, H = 3.7;
  add(hull3([[-5, 0, -5], [5, 0, -5], [5, 0, 5], [-5, 0, 5], [-4.1, 0.75, -4.1], [4.1, 0.75, -4.1], [4.1, 0.75, 4.1], [-4.1, 0.75, 4.1]], EARTH)); // earth bank
  add(at(box(6.4, 2.6, 6.4, C.DARK), 0, 1.6, 0));
  const log = (len, r) => { const g = new THREE.Group(), b = cyl(r, r, len, 9, [L1, L2, L3][(R() * 3) | 0]); b.rotation.z = Math.PI / 2; g.add(b); for (const s of [-1, 1]) { const e = cyl(r * 0.9, r * 0.9, 0.04, 9, END); e.rotation.z = Math.PI / 2; e.position.x = s * (len / 2 + 0.01); g.add(e); } return g; };
  for (let k = 0; k < 5; k++) { if (k === 3) continue; // course 3 is the firing slit
    const y = 0.55 + k * 0.56; for (const s of [-1, 1]) { add(at(log(8.0 + R() * 0.3, 0.3), 0, y, s * H)); const b = log(8.0 + R() * 0.3, 0.3); b.rotation.y = Math.PI / 2; add(at(b, s * H, y + 0.12, 0)); } }
  for (const x of [-H, -1.2, 1.2, H]) for (const z of [-H, -1.2, 1.2, H]) if (Math.abs(x) === H || Math.abs(z) === H) add(at(cyl(0.24, 0.24, 3.0, 8, L2), x, 1.6, z));
  // roof: planks, earth and a team panel
  for (let i = 0; i < 9; i++) add(at(box(0.94, 0.22, 8.2 + R() * 0.4, i % 2 ? PL : PL2), -3.84 + i * 0.96, 3.2, 0));
  add(hull3([[-3.4, 3.3, -3.4], [3.4, 3.3, -3.4], [3.4, 3.3, 3.4], [-3.4, 3.3, 3.4], [-2.7, 3.75, -2.7], [2.7, 3.75, -2.7], [2.7, 3.75, 2.7], [-2.7, 3.75, 2.7]], EARTH));
  add(at(box(4.6, 0.12, 4.6, C.DARK), 0, 3.74, 0)); add(at(box(4.2, 0.16, 4.2, C.MAG), 0, 3.78, 0)); add(at(box(1.2, 0.3, 1.2, PL2), -1.0, 3.9, -1.0));
  const bag = (x, y, z, a) => { const b = sph(0.5, C.BAG, 8, 6); b.scale.set(1.25, 0.52, 0.75); b.rotation.y = a; add(at(b, x, y, z)); };
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { if (i > 0) bag(-2.9 + i * 1.15, 3.6, s * 3.75, 0); if (i < 5) bag(s * 3.75, 3.6, -2.4 + i * 1.15, Math.PI / 2); }
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { bag(4.5, 0.75, s * (1.6 + i * 1.1), Math.PI / 2); if (i < 2) bag(4.55, 1.25, s * (2.1 + i * 1.1), Math.PI / 2); }
  add(bar([3.3, 3.6, -3.3], [3.3, 6.2, -3.3], 0.06, C.DARK)); add(at(box(0.05, 0.6, 1.0, C.MAG), 3.3, 5.8, -2.8));
  lit(tank); return { tank, turret };
}
