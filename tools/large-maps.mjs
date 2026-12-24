// Large map pack: 12 bigger flat maps (desert, grassland, rocky, wasteland x 2/3/4 players) with more outpost
// sites, fewer masts and capturable derricks. Checks fairness on the 50 px grid, writes JSON + SVG previews.
// Usage: node tools/large-maps.mjs <outdir>
import fs from 'fs';
const CELL = 50, OUT = process.argv[2] || '.';
const r50 = v => Math.round(v / 10) * 10;

// ---------- symmetry helpers (same as the 9-map pack generator) ----------
function pointMirror(W, H, h) { // 2 players, 180° rotation
  const P = p => ({ ...p, x: W - p.x, y: H - p.y }), R = r => ({ ...r, x: W - r.x - r.w, y: H - r.y - r.h });
  return {
    starts: [h.start, P(h.start)], sites: h.sites.flatMap(s => [s, P(s)]),
    towers: [...h.towers.flatMap(t => [t, P(t)]), { x: W / 2, y: H / 2, value: 2 }],
    derricks: h.derricks.flatMap(d => [d, P(d)]), crateSpots: h.crates.flatMap(c => [c, P(c)]),
    rocks: h.rocks.flatMap(r => [r, R(r)]), blobs: (h.blobs || []).flatMap(b => [b, P(b)]),
  };
}
function rot3(S, sec) { // 3 players, 120° rotation about the centre; obstacles round
  const c = S / 2, rot = (p, k) => { const a = k * 2 * Math.PI / 3, dx = p.x - c, dy = p.y - c; return { ...p, x: r50(c + dx * Math.cos(a) - dy * Math.sin(a)), y: r50(c + dx * Math.sin(a) + dy * Math.cos(a)) }; };
  const P = p => [0, 1, 2].map(k => rot(p, k));
  return {
    starts: P(sec.start), sites: sec.sites.flatMap(P), towers: [...sec.towers.flatMap(P), { x: c, y: c, value: 2 }],
    derricks: sec.derricks.flatMap(P), crateSpots: sec.crates.flatMap(P), rocks: [], blobs: sec.blobs.flatMap(P),
  };
}
function rot4(S, sec) { // 4 players on a square, 90° pinwheel: everyone has the same left and right neighbour
  const P = p => { const o = [p]; let c = p; for (let i = 0; i < 3; i++) { c = { ...c, x: S - c.y, y: c.x }; o.push(c); } return o; };
  const R = r => { const o = [r]; let c = r; for (let i = 0; i < 3; i++) { c = { ...c, x: S - c.y - c.h, y: c.x, w: c.h, h: c.w }; o.push(c); } return o; };
  return {
    starts: P(sec.start), sites: sec.sites.flatMap(P), towers: [...sec.towers.flatMap(P), { x: S / 2, y: S / 2, value: 2 }],
    derricks: sec.derricks.flatMap(P), crateSpots: sec.crates.flatMap(P), rocks: (sec.rocks || []).flatMap(R), blobs: (sec.blobs || []).flatMap(P),
  };
}
const pol = (S, deg, rad, extra = {}) => ({ x: r50(S / 2 + Math.cos(deg * Math.PI / 180) * rad), y: r50(S / 2 + Math.sin(deg * Math.PI / 180) * rad), ...extra });
const arc = (S, degs, rad, r, kind, look) => degs.map(d => pol(S, d, rad, look ? { r, kind, look } : { r, kind }));
const rk = (kind, look) => (x, y, w, h) => (look ? { x, y, w, h, kind, look } : { x, y, w, h, kind });
const T = (x, y) => ({ x, y, value: 1 });

const maps = [];
const add = (meta, W, H, body, extra = {}) => maps.push({ ...meta, size: 'large', w: W, h: H, ...body, ...extra });

// ======================= 2 PLAYERS: 3800 x 2400, bases ~3200 apart (~48 s for a tank) =======================
// Each side: HQ, natural outpost site, far outpost site, 1 own mast (+ shared double mast), 1 safe + 1 contested derrick.
{ const W = 3800, H = 2400, R = rk('rock'), P = rk('rock', 'peak');
  add({ id: 'long-dust', name: 'Long Dust', biome: 'desert', players: 2,
    blurb: 'A wide dry valley named after the war. Two mesa chains split the middle into three lanes; the far outposts sit in open sand along the edges, easy to take and hard to hold.' }, W, H,
    pointMirror(W, H, { start: { x: 450, y: 1900 }, sites: [{ x: 450, y: 1100 }, { x: 1500, y: 2150 }], towers: [T(1150, 650)],
      derricks: [{ x: 1050, y: 1550 }, { x: 1750, y: 700 }],
      crates: [{ x: 800, y: 2250 }, { x: 1300, y: 1200 }, { x: 2300, y: 2200 }, { x: 250, y: 600 }, { x: 1900, y: 1550 }],
      rocks: [R(1300, 1500, 250, 150), R(1600, 1350, 150, 150), P(800, 850, 300, 150), R(1450, 300, 150, 300), R(2100, 1050, 200, 120), P(250, 1450, 300, 100)] }));
}
{ const W = 3800, H = 2400, Tr = rk('trees'), Wa = rk('water');
  add({ id: 'millrace', name: 'Millrace', biome: 'grassland', players: 2,
    blurb: 'A slow river runs down the middle with three fords. Hedgerows box in each side\'s back fields, so the safe derrick and the far outpost are tucked behind cover.' }, W, H,
    pointMirror(W, H, { start: { x: 450, y: 1200 }, sites: [{ x: 600, y: 400 }, { x: 1150, y: 2100 }], towers: [T(1350, 1250)],
      derricks: [{ x: 300, y: 2100 }, { x: 1550, y: 450 }],
      crates: [{ x: 900, y: 700 }, { x: 900, y: 1800 }, { x: 1600, y: 1900 }, { x: 250, y: 300 }, { x: 1500, y: 900 }],
      rocks: [Wa(1800, 0, 200, 350), Wa(1800, 650, 200, 400), Wa(1800, 1450, 200, 300), Tr(800, 1450, 400, 100), Tr(950, 250, 100, 400), Tr(200, 1650, 300, 100), Tr(1300, 1650, 100, 300)] }));
}
{ const W = 3800, H = 2400, R = rk('rock', 'rock'), P = rk('rock', 'peak');
  add({ id: 'granite-pass', name: 'Granite Pass', biome: 'rocky', players: 2,
    blurb: 'Two ridges with a single wide pass between them, plus narrow goat tracks along both edges. Whoever holds the pass holds the double mast; the derricks sit in the side tracks.' }, W, H,
    pointMirror(W, H, { start: { x: 450, y: 1800 }, sites: [{ x: 1200, y: 2150 }, { x: 450, y: 900 }], towers: [T(1200, 1200)],
      derricks: [{ x: 300, y: 300 }, { x: 2100, y: 2200 }],
      crates: [{ x: 900, y: 1500 }, { x: 1300, y: 1950 }, { x: 1000, y: 400 }, { x: 2500, y: 1950 }, { x: 1700, y: 1450 }],
      rocks: [P(1500, 600, 200, 650), P(1500, 1500, 200, 450), R(800, 550, 400, 120), R(2000, 1650, 200, 200), R(950, 1600, 120, 250), P(2300, 1400, 150, 200)] }));
}
{ const W = 3800, H = 2400, R = rk('rock', 'rock'), Pit = rk('water'), Dead = rk('trees');
  add({ id: 'ground-zero', name: 'Ground Zero', biome: 'wasteland', players: 2,
    blurb: 'A city flattened by an old blast. A ring of rubble and poison pools surrounds the crater where the double mast stands; the outskirts are open, with dead woods hiding the derricks.' }, W, H,
    pointMirror(W, H, { start: { x: 500, y: 500 }, sites: [{ x: 1350, y: 350 }, { x: 450, y: 1600 }], towers: [T(1100, 1950)],
      derricks: [{ x: 1250, y: 1150 }, { x: 2050, y: 400 }],
      crates: [{ x: 900, y: 900 }, { x: 250, y: 2150 }, { x: 1700, y: 700 }, { x: 1600, y: 1700 }, { x: 2700, y: 250 }],
      rocks: [], blobs: [{ x: 1550, y: 1000, r: 130, kind: 'water' }, { x: 1900, y: 850, r: 110, kind: 'rock', look: 'rock' }, { x: 1500, y: 1400, r: 110, kind: 'rock', look: 'rock' },
        { x: 700, y: 1250, r: 120, kind: 'trees' }, { x: 850, y: 1400, r: 90, kind: 'trees' }, { x: 2600, y: 1050, r: 100, kind: 'water' }, { x: 1300, y: 2200, r: 110, kind: 'rock', look: 'rock' }] }));
}

// ======================= 3 PLAYERS: 4000 round arena r1950, bases r1500 from centre (~2600 apart) =======================
// Each player: HQ, natural + forward outpost site, 1 contested mast between neighbours (+ centre), 1 safe + 1 contested derrick.
const S3 = 4000;
const three = (start, sites, towers, derricks, crates, blobs) => rot3(S3, { start, sites, towers, derricks, crates, blobs });
add({ id: 'salt-pans', name: 'Salt Pans', biome: 'desert', players: 3,
  blurb: 'Dry salt flats inside a ring of dunes. Three rock spurs point at the centre and split each pair of neighbours; the shared masts sit at the end of each spur.' }, S3, S3,
  three(pol(S3, 90, 1500), [pol(S3, 120, 1450), pol(S3, 70, 950)], [{ ...pol(S3, 30, 1350), value: 1 }], [pol(S3, 110, 1800), pol(S3, 30, 750)],
    [pol(S3, 100, 1150), pol(S3, 50, 1650), pol(S3, 90, 450)],
    [...arc(S3, [30], 1050, 120, 'rock'), ...arc(S3, [30], 1650, 100, 'rock'), ...arc(S3, [60, 120], 650, 110, 'rock'), ...arc(S3, [140], 1650, 90, 'water')]),
  { arena: { cx: S3 / 2, cy: S3 / 2, r: 1950, kind: 'dunes' } });
add({ id: 'three-brooks', name: 'Three Brooks', biome: 'grassland', players: 3,
  blurb: 'Three streams run from a central pond out to the forest edge, each with two crossings. Each player\'s safe derrick sits in an orchard behind the base.' }, S3, S3,
  three(pol(S3, 90, 1500), [pol(S3, 60, 1400), pol(S3, 110, 900)], [{ ...pol(S3, 30, 1820), value: 1 }], [pol(S3, 125, 1700), pol(S3, 30, 1050)],
    [pol(S3, 70, 1200), pol(S3, 140, 1300), pol(S3, 90, 550)],
    [...arc(S3, [150], 400, 90, 'water'), ...[650, 850, 1350, 1550].map(d => pol(S3, 150, d, { r: 90, kind: 'water' })), ...arc(S3, [100], 1800, 100, 'trees'), ...arc(S3, [80, 130], 1150, 90, 'trees')]),
  { arena: { cx: S3 / 2, cy: S3 / 2, r: 1950, kind: 'forest' } });
add({ id: 'broken-teeth', name: 'Broken Teeth', biome: 'rocky', players: 3,
  blurb: 'A crown of broken stone pillars rings the centre with three gaps. Outside the crown each player has a sheltered bowl with two outpost sites; the shared masts guard the gaps.' }, S3, S3,
  three(pol(S3, 90, 1500), [pol(S3, 130, 1300), pol(S3, 55, 1450)], [{ ...pol(S3, 90, 700), value: 1 }], [pol(S3, 160, 1600), pol(S3, 30, 1200)],
    [pol(S3, 90, 1050), pol(S3, 30, 1700), pol(S3, 150, 850)],
    [...arc(S3, [50, 70, 110, 130], 1000, 100, 'rock', 'peak'), ...arc(S3, [0], 1500, 110, 'rock', 'rock'), ...arc(S3, [110], 1800, 100, 'rock', 'peak')]),
  { arena: { cx: S3 / 2, cy: S3 / 2, r: 1950, kind: 'cliffs' } });
add({ id: 'fallout-wells', name: 'Fallout Wells', biome: 'wasteland', players: 3,
  blurb: 'Three wrecked reactor wells around a glassed crater. Poison pools make the direct routes long, so the safest path to a neighbour passes their derrick.' }, S3, S3,
  three(pol(S3, 90, 1500), [pol(S3, 115, 1600), pol(S3, 60, 1050)], [{ ...pol(S3, 30, 1450), value: 1 }], [pol(S3, 125, 1150), pol(S3, 30, 900)],
    [pol(S3, 90, 1050), pol(S3, 45, 1550), pol(S3, 150, 1750)],
    [...arc(S3, [90], 500, 130, 'water'), ...arc(S3, [45, 15], 1350, 110, 'water'), ...arc(S3, [75, 105], 1950 - 600, 90, 'trees'), ...arc(S3, [30], 1150 + 500, 100, 'rock', 'rock')]),
  { arena: { cx: S3 / 2, cy: S3 / 2, r: 1950, kind: 'ruins' } });

// ======================= 4 PLAYERS: 4000 square pinwheel, neighbours ~2600 apart =======================
// Each player: HQ, natural + far outpost site, 1 flank mast between neighbours (+ centre), 1 safe + 1 contested derrick.
const S4 = 4000;
add({ id: 'oasis-cross', name: 'Oasis Cross', biome: 'desert', players: 4,
  blurb: 'Four bases turned around a central oasis. Mesas wall off each base\'s back fields (natural outpost + safe derrick); the flank masts and contested derricks are out in the open dunes.' }, S4, S4,
  rot4(S4, { start: { x: 700, y: 1300 }, sites: [{ x: 450, y: 450 }, { x: 1400, y: 900 }], towers: [T(450, 2300)], derricks: [{ x: 300, y: 1950 }, { x: 1500, y: 1600 }],
    crates: [{ x: 1000, y: 600 }, { x: 900, y: 1900 }, { x: 1950, y: 1150 }],
    rocks: [rk('rock', 'peak')(1000, 1050, 120, 300), rk('rock')(600, 800, 250, 100), rk('rock', 'peak')(1700, 1250, 150, 200)], blobs: [{ x: 1600, y: 2000, r: 110, kind: 'water' }] }));
add({ id: 'patchwork', name: 'Patchwork', biome: 'grassland', players: 4,
  blurb: 'Farmland cut into fields by hedgerows and woods. Every base has a hedged home field; the lanes between fields lead to the flank masts and a mill pond in the centre.' }, S4, S4,
  rot4(S4, { start: { x: 650, y: 1350 }, sites: [{ x: 1300, y: 500 }, { x: 500, y: 2150 }], towers: [T(1250, 1300)], derricks: [{ x: 300, y: 600 }, { x: 1300, y: 2150 }],
    crates: [{ x: 900, y: 900 }, { x: 900, y: 1800 }, { x: 1700, y: 1000 }],
    rocks: [rk('trees')(1000, 750, 100, 350), rk('trees')(250, 1800, 350, 100), rk('trees')(1550, 1550, 100, 250)], blobs: [{ x: 2000, y: 1700, r: 140, kind: 'water' }] }));
add({ id: 'high-cross', name: 'Highland Cross', biome: 'rocky', players: 4,
  blurb: 'Four mountain valleys meeting at a stony plateau. Each valley holds two outpost sites; the passes between valleys are narrow, and the contested derricks sit in them.' }, S4, S4,
  rot4(S4, { start: { x: 600, y: 1100 }, sites: [{ x: 400, y: 1900 }, { x: 1300, y: 500 }], towers: [T(1500, 1450)], derricks: [{ x: 300, y: 300 }, { x: 1100, y: 2100 }],
    crates: [{ x: 1000, y: 1400 }, { x: 700, y: 400 }, { x: 1700, y: 900 }],
    rocks: [rk('rock', 'peak')(900, 1600, 400, 150), rk('rock', 'peak')(1650, 300, 150, 450), rk('rock', 'rock')(1200, 950, 150, 150)] }));
add({ id: 'dead-city', name: 'Dead City', biome: 'wasteland', players: 4,
  blurb: 'The ruins of a city grid. Blocks of rubble make straight streets; each base sits in a cleared district, with poison pools in the old parks and the double mast on the city square.' }, S4, S4,
  rot4(S4, { start: { x: 700, y: 1200 }, sites: [{ x: 500, y: 400 }, { x: 700, y: 2450 }], towers: [T(1550, 1100)], derricks: [{ x: 1350, y: 1450 }, { x: 250, y: 1700 }],
    crates: [{ x: 1000, y: 1700 }, { x: 1100, y: 400 }, { x: 1650, y: 1350 }],
    rocks: [rk('rock', 'rock')(1050, 900, 200, 200), rk('rock', 'rock')(1050, 1950, 200, 250), rk('rock', 'rock')(1700, 1600, 250, 200)], blobs: [{ x: 2000, y: 500, r: 110, kind: 'water' }, { x: 300, y: 2650, r: 100, kind: 'trees' }] }));

// ---------- grid + checks (as in the 9-map pack) ----------
function grid(m) {
  const cols = Math.ceil(m.w / CELL), rows = Math.ceil(m.h / CELL), bl = new Uint8Array(cols * rows);
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const px = cx * CELL + CELL / 2, py = cy * CELL + CELL / 2; let b = false;
    for (const r of m.rocks) if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) b = true;
    for (const o of m.blobs) if ((px - o.x) ** 2 + (py - o.y) ** 2 <= o.r * o.r) b = true;
    if (m.arena && (px - m.arena.cx) ** 2 + (py - m.arena.cy) ** 2 > m.arena.r ** 2) b = true;
    if (px < 0 || py < 0 || px > m.w || py > m.h) b = true;
    bl[cy * cols + cx] = b ? 1 : 0;
  }
  return { cols, rows, bl };
}
function dijkstra(g, sx, sy) {
  const { cols, rows, bl } = g, d = new Float64Array(cols * rows).fill(Infinity);
  const s = Math.floor(sy / CELL) * cols + Math.floor(sx / CELL); d[s] = 0; const q = [[0, s]];
  const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  while (q.length) {
    let bi = 0; for (let i = 1; i < q.length; i++) if (q[i][0] < q[bi][0]) bi = i;
    const [dc, c] = q[bi]; q[bi] = q[q.length - 1]; q.pop(); if (dc > d[c]) continue;
    const cx = c % cols, cy = (c / cols) | 0;
    for (const [dx, dy, w] of dirs) {
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const ni = ny * cols + nx; if (bl[ni]) continue;
      if (dx && dy && (bl[cy * cols + nx] || bl[ny * cols + cx])) continue;
      if (dc + w < d[ni]) { d[ni] = dc + w; q.push([dc + w, ni]); }
    }
  }
  return (x, y) => d[Math.floor(y / CELL) * cols + Math.floor(x / CELL)] * CELL;
}
const TANK = 67; // tank speed px/s since the +15% of 2026-12-19
const report = [];
for (const m of maps) {
  const g = grid(m), issues = [], bAt = (x, y) => g.bl[Math.floor(y / CELL) * g.cols + Math.floor(x / CELL)];
  for (const [label, pts] of [['start', m.starts], ['site', m.sites], ['mast', m.towers], ['derrick', m.derricks], ['crate', m.crateSpots]])
    for (const p of pts) if (bAt(p.x, p.y)) issues.push(`${label} at ${p.x},${p.y} is blocked`);
  const pts = [...m.starts.map(p => [p, 300]), ...m.sites.map(p => [p, 180]), ...m.derricks.map(p => [p, 90]), ...m.towers.map(p => [p, 110])];
  for (const [p, room] of pts) for (let cy = 0; cy < g.rows; cy++) for (let cx = 0; cx < g.cols; cx++) {
    const x = cx * CELL + 25, y = cy * CELL + 25; if (!g.bl[cy * g.cols + cx] || (x - p.x) ** 2 + (y - p.y) ** 2 >= room * room) continue;
    if (m.arena && (x - m.arena.cx) ** 2 + (y - m.arena.cy) ** 2 > m.arena.r ** 2 && room < 300) continue;
    issues.push(`no room around ${p.x},${p.y}`); cy = g.rows; break;
  }
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { const a = pts[i][0], b = pts[j][0]; if (Math.hypot(a.x - b.x, a.y - b.y) < 280) issues.push(`${a.x},${a.y} and ${b.x},${b.y} overlap`); }
  const per = m.starts.map(s => {
    const D = dijkstra(g, s.x, s.y);
    for (const p of [...m.starts, ...m.sites, ...m.towers, ...m.derricks, ...m.crateSpots]) if (!isFinite(D(p.x, p.y))) issues.push(`unreachable ${p.x},${p.y}`);
    const sorted = arr => arr.map(p => D(p.x, p.y)).sort((a, b) => a - b), en = sorted(m.starts.filter(o => o !== s));
    const ms = sorted(m.towers.filter(t => t.value === 1)), si = sorted(m.sites), de = sorted(m.derricks);
    return { site1: si[0], site2: si[1], derrick1: de[0], derrick2: de[1], mast1: ms[0], centre: D(m.w / 2, m.h / 2), enemy: en[0] };
  });
  const spread = {}; for (const k of Object.keys(per[0])) { const v = per.map(p => p[k]); spread[k] = [Math.round(Math.min(...v)), Math.round(Math.max(...v))]; }
  m.stats = { rushSec: Math.round(spread.enemy[0] / TANK), spread, issues: [...new Set(issues)] };
  const fair = Object.entries(spread).map(([k, [a, b]]) => `${k} ${a}${(b - a) / a > 0.1 ? '-' + b + ' !' : ''}`).join(' | ');
  report.push(`${m.name} (${m.players}p ${m.biome}) ${m.w}x${m.h}: ${m.sites.length} sites, ${m.towers.length} masts, ${m.derricks.length} derricks, tank to nearest enemy ${m.stats.rushSec}s\n  ${fair}${m.stats.issues.length ? '\n  ISSUES: ' + m.stats.issues.join('; ') : ''}`);
}
console.log(report.join('\n'));
fs.writeFileSync(OUT + '/large-maps.json', JSON.stringify(maps, null, 1));
// the game's data file: same shape as maps-data.ts, plus derricks (capturable) and the pack name
if (process.argv[3]) {
  const keep = ({ id, name, biome, players, w, h, starts, sites, towers, derricks, crateSpots, rocks, blobs, arena }) => ({ id, name, biome, players, size: 'large', pack: 'frontier', w, h, starts, sites, towers, derricks, crateSpots, rocks, blobs, ...(arena ? { arena } : {}) });
  const js = s => JSON.stringify(s).replace(/"(\w+)":/g, '$1:').replace(/"/g, "'");
  fs.writeFileSync(process.argv[3], `// Frontier pack: 12 Large maps (desert, grassland, rocky, wasteland x 2/3/4 players), written by tools/large-maps.mjs.\n// Twice the outpost sites of the Core maps, fewer masts, and derricks: neutral bases to take over.\nimport type { MapDef } from './map';\nexport const LARGE_PACK: MapDef[] = [\n${maps.map(m => '  ' + js(keep(m)) + ',').join('\n')}\n];\n`);
}
