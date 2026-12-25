import { THREE, M, C, V, at, box, cyl, sph, hull3, bar, lit } from './kit.js';
// The androids' buildings (fifth side, first direction), one file: an-bld.js?n=<building>. Machines built by machines: one
// rounded white casing repeated on a black frame, thin red light, no doors, windows, steps or sandbags because nobody lives
// here. Same seven buildings and footprints as the human ones. +X = front. The base gun and the turret head aim.
const N = new URLSearchParams(location.search).get('n') || 'hq';
const o = { flat: false }, WHITE = M(0xd9d6cc, { r: 0.35, m: 0.05, ...o }), GREY = M(0x9a9c9b, { r: 0.45, m: 0.2 }), BLACK = M(0x24272a, { r: 0.4, m: 0.45 }), FRAME = M(0x363b3f, { r: 0.4, m: 0.6 }), RED = M(0xff4a38, { e: 0xff1a10, ...o }), MAG = M(0xff00ff, { r: 0.4, ...o });
const { STEEL, GLASS } = C;
const both = f => { f(1); f(-1); };
const rot = (m, x = 0, y = 0, z = 0) => { m.rotation.set(x, y, z); return m; };
// a casing: box with rounded corners, standing on y
function pod(w, h, d, x, y, z, m, r = 0.35) {
  r = Math.min(r, w * 0.45, d * 0.45); const s = new THREE.Shape(), a = w / 2 - r * 0.4, b = d / 2 - r * 0.4, e = r * 0.4;
  s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, h - 2 * e), bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelSegments: 3, curveSegments: 5 }); g.rotateX(-Math.PI / 2); g.translate(0, e, 0); return at(new THREE.Mesh(g, m), x, y, z);
}
const xc = (r1, r2, len, x, y, z, m, seg = 16) => at(rot(cyl(r1, r2, len, seg, m), 0, 0, -Math.PI / 2), x, y, z);
const ringY = (R, r, y, m) => { const g = at(new THREE.Mesh(new THREE.TorusGeometry(R, r, 8, 40), m), 0, y, 0); g.rotation.x = Math.PI / 2; return g; };
const base = (t, w, d) => { t.add(pod(w, 0.5, d, 0, 0, 0, BLACK, 1.6), pod(w - 0.9, 0.3, d - 0.9, 0, 0.42, 0, GREY, 1.4)); }; // the same slab under everything
const lamp = (t, x, y, z, w, d, h = 0.1) => t.add(at(box(w, h, d, RED), x, y, z)); // a strip of light
function bot(g, x, y, z, ry = 0, part = 5) { // an android, as far as it is built: 1 legs, 2 body, 3 arms, 5 finished
  const b = new THREE.Group(); b.position.set(x, y, z); b.rotation.y = ry; g.add(b);
  both(s => b.add(pod(0.24, 0.85, 0.22, 0, 0, s * 0.17, FRAME, 0.08), pod(0.32, 0.42, 0.28, 0.02, 0.08, s * 0.17, WHITE, 0.1))); if (part > 1) b.add(pod(0.3, 0.28, 0.4, 0, 0.82, 0, FRAME, 0.1), pod(0.44, 0.6, 0.66, 0, 1.05, 0, part > 4 ? MAG : WHITE, 0.16)); 
  if (part > 2) both(s => b.add(pod(0.26, 0.26, 0.24, 0, 1.4, s * 0.46, WHITE, 0.1), pod(0.17, 0.72, 0.17, 0.03, 0.72, s * 0.47, FRAME, 0.06))); if (part > 4) b.add(pod(0.34, 0.36, 0.3, 0.02, 1.7, 0, WHITE, 0.13), at(box(0.05, 0.07, 0.24, RED), 0.2, 1.9, 0));
}
function arm(g, x, y, z, ry, hot = true, k = 1) { // robot arm: turning foot, two links, a tool
  const a = new THREE.Group(); a.position.set(x, y, z); a.rotation.y = ry; a.scale.setScalar(k); g.add(a);
  a.add(at(cyl(0.6, 0.75, 0.5, 18, BLACK), 0, 0.25, 0), at(cyl(0.45, 0.5, 0.5, 18, MAG), 0, 0.7, 0), bar([0, 0.9, 0], [-0.5, 3.0, 0], 0.27, WHITE, 12), at(rot(cyl(0.38, 0.38, 0.7, 16, BLACK), Math.PI / 2), -0.5, 3.0, 0), bar([-0.5, 3.0, 0], [2.1, 3.6, 0], 0.21, WHITE, 12), at(rot(cyl(0.28, 0.28, 0.5, 14, BLACK), Math.PI / 2), 2.1, 3.6, 0), bar([2.1, 3.6, 0], [2.4, 2.5, 0], 0.13, FRAME, 10)); if (hot) a.add(at(sph(0.17, RED, 10, 8), 2.42, 2.4, 0));
}
function drone(g, x, y, z, ry = 0, k = 1) { const d = new THREE.Group(); d.position.set(x, y, z); d.rotation.y = ry; d.scale.setScalar(k); g.add(d); d.add(pod(1.1, 0.34, 0.7, 0, 0, 0, WHITE, 0.2), at(sph(0.13, RED, 10, 8), 0.52, 0.16, 0)); for (const a of [-1, 1]) for (const b of [-1, 1]) d.add(bar([a * 0.35, 0.2, b * 0.25], [a * 0.85, 0.28, b * 0.75], 0.06, FRAME, 6), at(cyl(0.46, 0.46, 0.05, 20, BLACK), a * 0.85, 0.34, b * 0.75), at(cyl(0.14, 0.14, 0.1, 10, MAG), a * 0.85, 0.37, b * 0.75)); }
const BUILD = {
  hq(t, u) { // Mainframe: a black core between four white towers, one red eye on top
    base(t, 23, 23); t.add(pod(17.5, 1.7, 17.5, 0, 0.7, 0, WHITE, 1.8), pod(17.7, 0.5, 17.7, 0, 1.2, 0, MAG, 1.8), pod(12.4, 0.7, 12.4, 0, 2.3, 0, GREY, 1.4), pod(7.4, 6.4, 7.4, 0, 2.6, 0, BLACK, 0.7));
    for (let f = 0; f < 4; f++) { const p = new THREE.Group(); p.rotation.y = f * Math.PI / 2; t.add(p); for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) p.add(at(box(0.08, 0.16, [1.5, 0.7, 1.1][(i + j) % 3], (i * 2 + j) % 4 === 0 ? MAG : RED), 3.72, 3.7 + i * 0.75, -2.1 + j * 2.1)); // racks of lights
      p.add(pod(3.5, 5.0, 3.5, 6.6, 2.2, 6.6, WHITE, 0.9), pod(3.65, 1.1, 3.65, 6.6, 5.6, 6.6, MAG, 0.9), pod(2.5, 0.6, 2.5, 6.6, 7.2, 6.6, BLACK, 0.6), at(box(0.1, 3.0, 0.34, RED), 8.36, 3.9, 6.6), at(box(0.34, 3.0, 0.1, RED), 6.6, 3.9, 8.36));
      for (const z of [-3.2, 0, 3.2]) p.add(pod(2.2, 1.0, 2.0, 9.4, 0.6, z, z ? WHITE : BLACK, 0.4)); p.add(at(box(0.08, 0.14, 1.5, RED), 10.52, 1.1, 0)); for (const z of [-1.6, 1.6]) p.add(bar([3.5, 7.6, z], [5.4, 6.9, z * 2.6], 0.2, FRAME, 8)); }
    t.add(pod(6.0, 0.5, 6.0, 0, 8.9, 0, WHITE, 1.0), ringY(2.0, 0.14, 9.45, RED)); u.add(at(cyl(1.6, 1.8, 0.5, 28, BLACK), 0, 0.25, 0), at(sph(1.75, WHITE, 28, 18), 0, 1.6, 0), at(sph(1.0, BLACK, 24, 16), 1.0, 1.6, 0), at(sph(0.62, RED, 20, 14), 1.5, 1.6, 0)); both(s => u.add(pod(1.7, 1.0, 0.8, 0.1, 1.1, s * 1.9, MAG, 0.3), xc(0.17, 0.2, 2.0, 1.8, 1.6, s * 1.9, BLACK))); u.position.set(0, 9.35, 0);
  },
  barracks(t) { // Assembly line: androids come down the belt a part at a time and walk off the end
    base(t, 12.6, 11.4); t.add(pod(11.2, 4.0, 3.2, -0.3, 0.7, -3.5, WHITE, 0.7), pod(11.4, 0.7, 3.4, -0.3, 3.5, -3.5, MAG, 0.7), pod(2.6, 5.4, 9.6, -4.7, 0.7, 0, WHITE, 0.8), pod(2.8, 0.8, 9.8, -4.7, 5.0, 0, MAG, 0.8), pod(1.6, 0.5, 6.6, -4.7, 6.1, 0, BLACK, 0.4));
    t.add(pod(9.6, 0.5, 2.0, 1.2, 0.7, 1.5, BLACK, 0.3)); for (let i = 0; i < 17; i++) t.add(at(box(0.12, 0.06, 1.7, FRAME), -3.2 + i * 0.55, 1.22, 1.5)); both(s => lamp(t, 1.2, 1.22, 1.5 + s * 0.95, 9.2, 0.08)); lamp(t, -3.34, 2.6, 1.5, 0.1, 1.9, 2.4);
    [1, 2, 3, 5].forEach((p, i) => bot(t, -1.9 + i * 2.2, 1.25, 1.5, 0, p)); for (let i = 0; i < 5; i++) { const x = -2.5 + i * 1.75; t.add(at(box(1.2, 2.3, 0.1, BLACK), x, 2.1, -1.9)); lamp(t, x, 3.3, -1.86, 1.0, 0.1); bot(t, x, 0.95, -1.55, -Math.PI / 2, 5); }
    arm(t, -0.6, 0.7, -0.3, -1.35, true, 0.8); arm(t, 3.8, 0.7, -0.3, -1.8, true, 0.8); t.add(pod(1.8, 1.4, 1.8, -2.2, 0.7, 4.3, WHITE, 0.4)); lamp(t, -2.2, 1.5, 5.21, 1.0, 0.06, 0.14);
  },
  garage(t) { // Foundry: four arms weld a hull under a moving gantry
    base(t, 17.4, 14.2); t.add(pod(8.6, 0.6, 5.6, 1.6, 0.7, 0, BLACK, 0.6)); both(s => { lamp(t, 1.6, 1.32, s * 2.6, 8.0, 0.12); arm(t, 4.4, 0.7, s * 4.6, s * 1.9, true, 1.1); arm(t, -0.6, 0.7, s * 4.6, s * 1.15, true, 1.1); t.add(pod(1.3, 7.0, 1.3, -3.2, 0.7, s * 5.7, WHITE, 0.4), pod(1.45, 0.9, 1.45, -3.2, 5.4, s * 5.7, MAG, 0.4), pod(1.3, 7.0, 1.3, 7.0, 0.7, s * 5.7, WHITE, 0.4), pod(1.45, 0.9, 1.45, 7.0, 5.4, s * 5.7, MAG, 0.4), pod(12.0, 0.8, 1.1, 1.9, 7.6, s * 5.7, BLACK, 0.3)); lamp(t, 1.9, 8.0, s * 6.27, 11, 0.06, 0.12); });
    t.add(pod(1.5, 0.8, 12.4, 0.4, 8.3, 0, WHITE, 0.4), pod(2.0, 1.1, 2.4, 0.4, 7.4, 1.2, MAG, 0.4), bar([0.4, 7.4, 1.2], [0.4, 5.4, 1.2], 0.1, FRAME, 8), pod(0.7, 0.4, 0.7, 0.4, 5.1, 1.2, BLACK, 0.2)); 
    both(s => t.add(pod(5.6, 1.0, 1.0, 1.8, 1.35, s * 1.55, FRAME, 0.45))); t.add(pod(4.8, 0.9, 2.5, 1.7, 1.9, 0, WHITE, 0.5), at(cyl(0.95, 1.05, 0.3, 20, BLACK), 1.2, 2.9, 0), at(box(1.5, 0.1, 2.0, RED), 3.2, 2.72, 0)); // the hull on the line
    t.add(pod(4.0, 5.6, 11.6, -6.1, 0.7, 0, WHITE, 1.0), pod(4.2, 1.0, 11.8, -6.1, 4.6, 0, MAG, 1.0), pod(2.6, 0.7, 9.4, -6.1, 6.2, 0, BLACK, 0.6), at(box(0.12, 3.4, 5.2, BLACK), -4.08, 2.6, 0)); for (let i = 0; i < 4; i++) lamp(t, -4.0, 1.5 + i * 0.8, 0, 0.1, 4.6, 0.12);
  },
  airpad(t) { // Drone tower: shelves of drones round a mast, no runway
    base(t, 11.6, 11.6); t.add(pod(4.6, 1.2, 4.6, 0, 0.7, 0, WHITE, 1.0), at(cyl(1.0, 1.2, 8.6, 24, BLACK), 0, 5.6, 0)); for (let k = 0; k < 4; k++) t.add(ringY(1.13, 0.08, 2.5 + k * 2.0, RED));
    [[4.9, 2.7, 0], [4.0, 5.0, 0.8], [3.0, 7.3, 0]].forEach(([r, y, a], k) => { t.add(at(cyl(r, r, 0.34, 6, WHITE), 0, y, 0), at(cyl(r + 0.14, r + 0.14, 0.18, 6, MAG), 0, y, 0), at(cyl(r - 0.8, r - 0.8, 0.02, 6, FRAME), 0, y + 0.18, 0)); for (let i = 0; i < 3; i++) { const q = a + k + i * 2.094; drone(t, Math.cos(q) * (r - 1.35), y + 0.2, Math.sin(q) * (r - 1.35), -q, 0.95); } });
    t.add(at(sph(1.1, WHITE, 24, 16), 0, 10.3, 0), at(sph(0.5, RED, 16, 12), 0.75, 10.5, 0.45)); drone(t, 4.4, 8.6, 2.6, -0.5, 1.0); both(s => t.add(pod(1.6, 0.9, 1.6, s * 4.4, 0.7, 4.4, WHITE, 0.4), pod(1.6, 0.9, 1.6, s * 4.4, 0.7, -4.4, WHITE, 0.4)));
  },
  pad(t) { // Fabricator: prints the same block for ever
    base(t, 10.4, 10.4); t.add(pod(5.6, 0.5, 5.6, -1.5, 0.7, -1.5, BLACK, 0.5)); for (const [x, z] of [[-4.0, -4.0], [-4.0, 1.0], [1.0, -4.0]]) t.add(pod(0.7, 5.4, 0.7, x, 0.7, z, WHITE, 0.2)); for (const z of [-4.0, 1.0]) t.add(pod(5.7, 0.7, 0.9, -1.5, 5.9, z, MAG, 0.3)); for (const x of [-4.0, 1.0]) t.add(pod(0.9, 0.7, 5.7, x, 5.9, -1.5, MAG, 0.3));
    t.add(pod(5.4, 0.4, 0.6, -1.5, 4.7, -1.1, FRAME, 0.15), pod(1.1, 1.0, 1.1, -1.0, 4.2, -1.1, WHITE, 0.3), at(cyl(0.28, 0.05, 0.7, 12, BLACK), -1.0, 3.85, -1.1), at(sph(0.14, RED, 10, 8), -1.0, 3.48, -1.1)); lamp(t, -1.5, 1.22, -1.5, 4.9, 4.9, 0.05);
    const cube = (x, y, z) => t.add(pod(1.3, 1.15, 1.3, x, y, z, WHITE, 0.2), at(box(1.34, 0.16, 1.34, MAG), x, y + 0.57, z)); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) cube(-2.2 + i * 1.4, 1.22, -2.2 + j * 1.4); cube(-0.8, 2.38, -0.8); for (const [x, y, z] of [[-3, 0.7, 3.4], [-1.55, 0.7, 3.4], [-0.1, 0.7, 3.4], [-2.3, 1.86, 3.4], [-0.8, 1.86, 3.4], [3.5, 0.7, -3.2], [3.5, 0.7, -1.75], [3.5, 1.86, -2.5]]) cube(x, y, z); arm(t, 3.2, 0.7, 2.6, 2.7, false, 0.8);
  },
  gen(t) { // Reactor: a stack of cooling rings with red heat inside
    base(t, 10.6, 10.6); t.add(at(cyl(3.7, 4.1, 0.9, 32, WHITE), 0, 1.15, 0), at(cyl(1.75, 1.75, 5.6, 28, RED), 0, 4.3, 0)); for (let i = 0; i < 5; i++) t.add(at(cyl(2.9 - i * 0.12, 2.9 - i * 0.12, 0.62, 36, i % 2 ? MAG : WHITE), 0, 2.3 + i * 1.05, 0)); t.add(at(cyl(1.7, 2.3, 0.8, 32, WHITE), 0, 7.5, 0), at(cyl(1.35, 1.35, 0.2, 28, RED), 0, 7.95, 0));
    for (let i = 0; i < 4; i++) { const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2 + Math.PI / 4; t.add(p); p.add(pod(0.9, 6.8, 0.8, 3.7, 0.7, 0, BLACK, 0.25), pod(1.8, 1.7, 1.5, 4.6, 0.7, 0, WHITE, 0.4), pod(1.9, 0.4, 1.6, 4.6, 1.5, 0, MAG, 0.4), bar([3.7, 6.9, 0], [2.3, 6.9, 0], 0.22, FRAME, 10), at(box(0.06, 4.0, 0.2, RED), 4.17, 5.2, 0)); }
    for (let i = 0; i < 4; i++) { const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2; t.add(p); for (const z of [-0.5, 0, 0.5]) p.add(bar([3.6, 1.0, z], [5.0, 0.85, z], 0.15, FRAME, 8)); }
  },
  super(t) { // Swarm foundry, the superweapon building: a tall hive of launch cells, small machines pouring out of the top
    base(t, 13.6, 13.6); t.add(pod(9.4, 1.4, 9.4, 0, 0.7, 0, WHITE, 1.8), pod(9.7, 0.5, 9.7, 0, 1.1, 0, MAG, 1.8), at(cyl(3.0, 3.9, 6.4, 6, BLACK), 0, 5.2, 0), at(cyl(2.3, 2.3, 0.3, 24, RED), 0, 9.0, 0));
    for (let i = 0; i < 6; i++) { const p = new THREE.Group(); p.rotation.y = i * Math.PI / 3 + Math.PI / 6; t.add(p); // six ribs with a column of cells in each gap
      p.add(bar([4.3, 1.9, 0], [3.2, 8.6, 0], 0.5, WHITE, 12), at(sph(0.62, MAG, 16, 12), 3.2, 8.7, 0), bar([3.2, 8.7, 0], [2.4, 10.2, 0], 0.28, WHITE, 10), at(sph(0.3, RED, 12, 8), 2.35, 10.35, 0));
      const q = new THREE.Group(); q.rotation.y = i * Math.PI / 3; t.add(q); for (let k = 0; k < 4; k++) { const r = 3.42 - k * 0.2; q.add(pod(0.8, 1.05, 2.3 - k * 0.2, r, 2.3 + k * 1.45, 0, k % 2 ? MAG : WHITE, 0.3), at(box(0.08, 0.42, 1.3 - k * 0.12, RED), r + 0.42, 2.85 + k * 1.45, 0)); } }
    t.add(ringY(3.3, 0.24, 8.55, WHITE)); for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 1.2 + i * 0.33; drone(t, Math.cos(a) * r, 10.4 + i * 0.36, Math.sin(a) * r, -a - 1.6, 0.72); }
    for (const a of [-1, 1]) for (const b of [-1, 1]) t.add(pod(1.9, 1.9, 1.9, a * 5.2, 0.7, b * 5.2, WHITE, 0.5), pod(2.0, 0.4, 2.0, a * 5.2, 1.7, b * 5.2, MAG, 0.5), bar([a * 4.6, 1.6, b * 4.6], [a * 3.0, 3.0, b * 3.0], 0.26, FRAME, 10));
  },
  turret(t, u) { // Sentinel: a ball with an eye and two barrels
    base(t, 6.4, 6.4); t.add(at(cyl(1.5, 2.2, 1.1, 28, WHITE), 0, 1.2, 0), at(cyl(1.0, 1.1, 1.1, 24, BLACK), 0, 2.2, 0), ringY(1.12, 0.09, 1.85, RED)); for (const a of [-1, 1]) for (const b of [-1, 1]) t.add(pod(1.2, 1.0, 1.2, a * 2.1, 0.6, b * 2.1, MAG, 0.35));
    u.add(at(sph(1.45, WHITE, 28, 18), 0, 0.5, 0), at(sph(0.85, BLACK, 24, 16), 0.8, 0.5, 0), at(sph(0.5, RED, 18, 12), 1.27, 0.5, 0)); both(s => u.add(pod(1.9, 1.1, 0.75, -0.1, -0.05, s * 1.6, MAG, 0.3), xc(0.17, 0.21, 3.0, 2.2, 0.5, s * 1.6, BLACK), xc(0.26, 0.26, 0.5, 3.5, 0.5, s * 1.6, FRAME))); u.position.set(0, 3.2, 0);
  },
};
export function build() { const tank = new THREE.Group(), turret = new THREE.Group(); tank.add(turret); BUILD[N](tank, turret); lit(tank); return { tank, turret }; }
