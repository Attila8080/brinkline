// Map pack check: every map builds, its grid has every start, mast, site and crate spot reachable,
// and AI-only matches on it finish without errors. Run: npx esbuild test/maps.ts --bundle --platform=node --outfile=/tmp/maps.js && node /tmp/maps.js
import './env';
import { Game } from '../src/game';
import { MAPS, mapFor, Grid, CELL } from '../src/map';
const N = +(process.env.N || 3);
let bad = 0;
for (const info of MAPS) {
  for (const mode of (info.players === 4 ? ['ffa', '2v2'] : ['ffa']) as ('ffa' | '2v2')[]) {
    const m = mapFor(info.players, mode, info.id);
    if (m.id !== info.id) { console.log('WRONG MAP', info.id, m.id); bad++; }
    const g = new Grid(m);
    // flood fill from the first start
    const seen = new Uint8Array(g.cols * g.rows); const q = [g.cellOf(m.starts[0].x, m.starts[0].y)]; seen[q[0]] = 1;
    while (q.length) { const c = q.pop()!; const cx = c % g.cols, cy = (c / g.cols) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue; const i = ny * g.cols + nx; if (!seen[i] && !g.blocked[i]) { seen[i] = 1; q.push(i); } } }
    const unreach = [...m.starts, ...m.sites, ...m.towers, ...m.crateSpots].filter(p => !seen[g.cellOf(p.x, p.y)]);
    if (unreach.length && !g.hgt) { console.log('UNREACHABLE on', info.name, unreach); bad++; }
    if (g.hgt) { // Elevated: vehicles must reach every start, site, mast and crate spot by ramps (A* with cliffs)
      if (!info.elev || !m.elev) { console.log('ELEV FLAG', info.id); bad++; }
      for (const s of m.starts) for (const p of [...m.starts, ...m.sites, ...m.towers, ...m.crateSpots]) {
        const path = g.findPath(s.x, s.y, p.x, p.y);
        const end = path[path.length - 1];
        if (!end || (end.x - p.x) ** 2 + (end.y - p.y) ** 2 > 60 * 60) { console.log('NO ROUTE on', info.name, s, '->', p, end); bad++; }
      }
    }
    for (let s = 1; s <= N; s++) {
      const n = info.players;
      const game = new Game({ players: [...Array(n)].map((_, i) => ({ name: 'P' + i, ai: 'normal' as const })), teams: mode === '2v2' ? [0, 0, 1, 1] : [...Array(n)].map((_, i) => i), me: 0, seed: s * 131, mode, label: 'test', map: info.id });
      if (game.world.map.id !== info.id) { console.log('game used wrong map'); bad++; }
      while (!game.over && game.world.tick < 20 * 60 * 25) game.tick();
      const w = game.world;
      const share = w.players.map(p => (p.stats.mastShare / Math.max(1, p.stats.samples)).toFixed(2));
      console.log(`${info.name.padEnd(16)} ${n}p ${mode} seed ${s}: winner team ${w.winTeam} (${w.winReason || 'time'}) ${(w.tick / 1200).toFixed(1)} min, mast share ${share.join('/')}`);
    }
  }
}
void CELL;
console.log(bad ? `FAILED ${bad}` : 'maps ok');
if (bad) process.exit(1);
