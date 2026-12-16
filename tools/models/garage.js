import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Brinkline Garage (vehicle factory), from Leonardo garage sheet 3: hangar with sand-concrete end walls, dark corrugated
// side walls, magenta corrugated gable roof, big roll-up door with a ramp, overhead crane gantry, exhaust stacks. +X = front.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.85, metalness: o.m ?? 0.05, flatShading: true });
const SAND = M(0xbda67e), SAND_D = M(0x9c8866), PAD = M(0xa8946e), CONC = M(0x8f8a80), DECK = M(0x464b48, { r: 0.8, m: 0.2 }), CORR = M(0x50565a, { r: 0.6, m: 0.3 }),
  METAL = M(0x5f6462, { r: 0.6, m: 0.3 }), DARK = M(0x2a2d2e), STEEL = M(0x3a3e41, { r: 0.4, m: 0.6 }), MAG = M(0xff00ff, { r: 0.6 }), MAG_D = M(0xd000d0, { r: 0.6 }), CRATE = M(0x6e7150), YEL = M(0x8a8f6a);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hull3 = (pts, mat) => new THREE.Mesh(new ConvexGeometry(pts.map(p => p.isVector3 ? p : V(...p))), mat);
const cyl = (r1, r2, h, seg, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
export function build() {
  const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret);
  const L = 6.5, W = 5.0, H = 4.2, R = 6.6; // half length (x), half width (z), eave height, ridge height
  const pad = box(2 * L + 6, 0.2, 2 * W + 3, PAD); pad.position.set(2.0, 0.1, 0); tank.add(pad);
  // walls: dark corrugated sides, sand-concrete gable ends
  const body = box(2 * L, H, 2 * W, CORR); body.position.y = H / 2 + 0.2; tank.add(body);
  for (let i = 0; i < 26; i++) for (const sd of [-1, 1]) { const r = box(0.08, H - 0.2, 0.06, DARK); r.position.set(-L + 0.25 + i * 0.5, H / 2 + 0.2, sd * (W + 0.02)); tank.add(r); }
  for (const sx of [-1, 1]) tank.add(hull3([[sx * L, 0.2, W + 0.15], [sx * L, 0.2, -W - 0.15], [sx * L, H + 0.2, W + 0.15], [sx * L, H + 0.2, -W - 0.15], [sx * L, R + 0.2, 0], [sx * (L + 0.5), 0.2, W + 0.15], [sx * (L + 0.5), 0.2, -W - 0.15], [sx * (L + 0.5), H + 0.2, W + 0.15], [sx * (L + 0.5), H + 0.2, -W - 0.15], [sx * (L + 0.5), R + 0.2, 0]], SAND));
  // magenta corrugated gable roof with ribs
  for (const sd of [-1, 1]) {
    const pl = hull3([[-L - 0.7, H + 0.15, sd * (W + 0.6)], [L + 0.7, H + 0.15, sd * (W + 0.6)], [-L - 0.7, R + 0.25, 0], [L + 0.7, R + 0.25, 0],
      [-L - 0.7, H + 0.35, sd * (W + 0.6)], [L + 0.7, H + 0.35, sd * (W + 0.6)], [-L - 0.7, R + 0.45, 0], [L + 0.7, R + 0.45, 0]], MAG); tank.add(pl);
    for (let i = 0; i < 14; i++) { const x = -L - 0.4 + i * 1.0; tank.add(hull3([[x, H + 0.35, sd * (W + 0.6)], [x + 0.1, H + 0.35, sd * (W + 0.6)], [x, R + 0.47, 0], [x + 0.1, R + 0.47, 0], [x, H + 0.42, sd * (W + 0.6)], [x + 0.1, H + 0.42, sd * (W + 0.6)], [x, R + 0.54, 0], [x + 0.1, R + 0.54, 0]], MAG_D)); }
  }
  const ridge = box(2 * L + 1.6, 0.25, 0.5, DECK); ridge.position.y = R + 0.55; tank.add(ridge);
  // front: big roll-up door + ramp; side door
  const dfr = box(0.3, 3.8, 6.4, SAND_D); dfr.position.set(L + 0.55, 2.1, 0); tank.add(dfr);
  const door = box(0.12, 3.4, 5.8, METAL); door.position.set(L + 0.7, 1.9, 0); tank.add(door);
  for (let k = 0; k < 11; k++) { const s = box(0.05, 0.05, 5.7, DARK); s.position.set(L + 0.78, 0.4 + k * 0.3, 0); tank.add(s); }
  tank.add(hull3([[L + 0.7, 0.2, -3], [L + 0.7, 0.2, 3], [L + 5.5, 0.2, -3], [L + 5.5, 0.2, 3], [L + 0.7, 0.5, -3], [L + 0.7, 0.5, 3]], CONC));
  for (const z of [-3.05, 3.05]) { const st = box(4.8, 0.12, 0.25, YEL); st.position.set(L + 3.1, 0.3, z); tank.add(st); }
  const sdoor = box(0.1, 2.1, 1.3, METAL); sdoor.position.set(-L - 0.56, 1.25, 2.6); tank.add(sdoor);
  // overhead crane gantry on the side (steel)
  const gx = -1.5, gz = -W - 1.4;
  for (const x of [gx - 3.5, gx + 3.5]) { const p = box(0.35, 6.4, 0.35, STEEL); p.position.set(x, 3.4, gz); tank.add(p); }
  const beam = box(7.6, 0.5, 0.5, STEEL); beam.position.set(gx, 6.6, gz); tank.add(beam);
  const trol = box(0.8, 0.5, 0.9, DECK); trol.position.set(gx + 1.5, 6.2, gz); tank.add(trol);
  const hook = cyl(0.03, 0.03, 2.4, 4, DARK); hook.position.set(gx + 1.5, 4.8, gz); tank.add(hook);
  // exhaust stacks + roof vents
  for (const [x, z] of [[-4.5, 2.2], [-3.2, 2.6]]) { const s = cyl(0.3, 0.35, 2.4, 8, STEEL); s.position.set(x, R + 0.4, z); tank.add(s); const c = cyl(0.38, 0.38, 0.15, 8, DARK); c.position.set(x, R + 1.65, z); tank.add(c); }
  // crates, drums, engine block on the apron
  for (const [x, z, s] of [[L + 2.0, 4.4, 0.9], [L + 3.0, 4.6, 0.7], [-L - 1.4, -2.0, 0.9], [L + 1.2, -4.6, 0.8]]) { const c = box(s, s * 0.8, s, CRATE); c.position.set(x, 0.2 + s * 0.4, z); c.rotation.y = 0.4; tank.add(c); }
  for (const [x, z] of [[L + 2.3, -4.3], [L + 2.9, -4.0]]) { const d = cyl(0.35, 0.35, 0.9, 10, DECK); d.position.set(x, 0.65, z); tank.add(d); }
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { tank, turret };
}
