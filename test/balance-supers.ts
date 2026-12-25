// What one shot of each superweapon is worth, in supply: against an army caught where it stands, the same army when it
// walks out six seconds after the warning, and a base with six buildings. Averaged over the seven sides it can hit.
// Run:  npm run balance-supers -- [--n 4] [--only us,veil] [--set veil.dmg:90,ashen.r:180] [--fx maw.pull:45,note.per:50]
import { World, Rng, Ent } from '../src/sim';
import { MapDef } from '../src/map';
import { UNITS, BLDS, SUPERS, SUPER_FX, SIDE_KEYS, Side, TICK_HZ } from '../src/data';
const argv = process.argv.slice(2), opt = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
for (const kv of opt('set', '').split(',').filter(Boolean)) { const [p, v] = kv.split(':'), [s, f] = p.split('.'); (SUPERS as any)[s][f] = +v; }
for (const kv of opt('fx', '').split(',').filter(Boolean)) { const [p, v] = kv.split(':'), [a, b] = p.split('.'); if (b) (SUPER_FX as any)[a][b] = +v; else (SUPER_FX as any)[a] = +v; }
const FIELD: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 1300 }, { x: 2800, y: 500 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
const MIX: Record<Side, string[]> = { // as in balance-powers.ts, with one aircraft in ten units: what an army looks like by the time these fire
  us: ['rifle', 'tank', 'rocket', 'rifle', 'tank', 'sniper', 'rocket', 'rifle', 'rifle', 'gunship'], china: ['guard', 'mantis', 'lance', 'guard', 'mantis', 'lance', 'mantis', 'guard', 'guard', 'hornet'],
  ashen: ['raider', 'rattler', 'tube', 'raider', 'coyote', 'tube', 'raider', 'flak', 'tube', 'crow'], android: ['picket', 'anvil', 'riveter', 'picket', 'anvil', 'riveter', 'picket', 'picket', 'kite'],
  elders: ['trooper', 'drifter', 'piercer', 'hound', 'trooper', 'drifter', 'piercer', 'trooper', 'manta'].map(k => 'elders_' + k), shards: ['trooper', 'drifter', 'piercer', 'hound', 'trooper', 'drifter', 'piercer', 'trooper', 'manta'].map(k => 'shards_' + k),
  veil: ['trooper', 'drifter', 'piercer', 'hound', 'trooper', 'drifter', 'piercer', 'trooper', 'manta'],
};
const cost = (e: Ent) => (e.type === 'bld' ? (e.kind === 'hq' ? 1200 : BLDS[e.kind].s + BLDS[e.kind].p) : UNITS[e.kind].s + UNITS[e.kind].p); // a Command base counts as 1,200
const worth = (w: World, o: number) => [...w.ents.values()].reduce((s, e) => s + (e.owner === o && (e.type === 'unit' || e.type === 'bld') && e.kind !== 'super' ? cost(e) * (e.hp + e.sh) / (e.maxHp + (e.type === 'unit' ? UNITS[e.kind].shield || 0 : e.shMax)) : 0), 0);
type Case = 'caught' | 'walks out' | 'base';
function shot(side: Side, foe: Side, kase: Case, seed: number) {
  const w = new World(FIELD, 2, 100 + seed, ['A', 'B'], [0, 1], [side, foe]), R = new Rng(500 + seed);
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.ents.delete(e.id);
  for (const p of w.players) { p.supply = 9000; p.power = 9000; p.tier = 3; p.popCap = 300; } for (const s of w.seen) s.fill(1); w.sandbox = true;
  const give = (o: number, kind: string, slot: number) => { w.step([{ tick: w.tick, player: o, c: { t: 'build', base: w.players[o].hq, slot, kind } }]); for (const e of w.ents.values()) if (e.type === 'bld' && !e.built) { e.built = true; e.hp = e.maxHp; e.sh = e.shMax; } };
  give(0, 'super', 0); const b = w.superOf(0)!, foeHq = w.get(w.players[1].hq)!;
  const ids: number[] = []; let v = 0; const want = kase === 'base' ? 500 : 2400, cx = kase === 'base' ? foeHq.x - 200 : 1600, cy = kase === 'base' ? foeHq.y + 150 : 800, cols = kase === 'base' ? 3 : 5;
  if (kase === 'base') ['barracks', 'garage', 'pad', 'pad', 'gen', 'turret'].forEach((k, i) => give(1, k, i));
  for (let i = 0; v < want; i++) { const k = MIX[foe][i % MIX[foe].length], u = w.spawnUnit(k, 1, cx + (i % cols - (cols - 1) / 2) * 66 + R.int(50) - 25, cy + (Math.floor(i / cols) - 2) * 66 + R.int(50) - 25); ids.push(u.id); v += cost(u); }
  // the army that fires has been in a fight: half its health is gone when it is the Elders', for the Maw to give back
  const own: Ent[] = []; for (let i = 0, a = 0; a < 1600; i++) { const u = w.spawnUnit(MIX[side][i % MIX[side].length], 0, 700 + (i % 5) * 40, 1000 + Math.floor(i / 5) * 40); a += cost(u); own.push(u); }
  for (let i = 0; i < 20; i++) w.step([]); for (const u of own) u.hp = side === 'elders' ? Math.round(u.maxHp / 2) : u.maxHp; b.chg = 0;
  const foes = () => [...w.ents.values()].filter(e => e.owner === 1 && (e.type === 'unit' || (kase === 'base' && e.type === 'bld')));
  const dense = (from?: { x: number; y: number }) => { let best = { x: cx, y: cy }, m = -1; const l = foes(); for (const e of l) { let s = 0; for (const o of l) if (Math.hypot(o.x - e.x, o.y - e.y) < SUPERS[side].r * 0.9) s += Math.min(cost(o), 900); if (from) s /= 1 + Math.hypot(e.x - from.x, e.y - from.y) / 300; if (s > m) { m = s; best = { x: e.x, y: e.y }; } } return best; };
  const us0 = worth(w, 0), them0 = worth(w, 1); let pts = [dense()];
  if (SUPERS[side].aim === 'rods') { const l = foes().slice(); pts = []; for (let k = 0; k < SUPER_FX.rods; k++) { let best = l[0], m = -1; for (const e of l) { let s = 0; for (const o of l) if (Math.hypot(o.x - e.x, o.y - e.y) < 100) s += Math.min(cost(o), 900); if (s > m) { m = s; best = e; } } if (!best) { pts.push(pts[0]); continue; } pts.push({ x: best.x, y: best.y }); for (let i = l.length; i--;) if (Math.hypot(l[i].x - best.x, l[i].y - best.y) < 100) l.splice(i, 1); } }
  pts = pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  w.step([{ tick: w.tick, player: 0, c: { t: 'super', pts, dir: 0 } }]); if (!w.shots.length) throw new Error('no shot');
  for (let t = 0; t < 45 * TICK_HZ; t++) {
    const c: any[] = [];
    if (kase === 'walks out' && t === 120) c.push({ tick: w.tick, player: 1, c: { t: 'move', ids, x: 2300, y: 1250 } });
    const s = w.shots[0]; if (s && SUPERS[side].aim === 'steer' && t % 10 === 0 && w.tick >= s.start) { const d = dense(s); c.push({ tick: w.tick, player: 0, c: { t: 'steer', x: Math.round(d.x), y: Math.round(d.y) } }); }
    w.step(c); if (t > 30 && !w.shots.length) break;
  }
  return them0 - worth(w, 1) + worth(w, 0) - us0;
}
const n = +opt('n', '4'), sides = opt('only', SIDE_KEYS.join()).split(',') as Side[], cases: Case[] = ['caught', 'walks out', 'base'];
console.log('side'.padEnd(10) + cases.map(c => c.padStart(11)).join('') + '      mean   caught, by who is hit: ' + SIDE_KEYS.join(' '));
for (const s of sides) {
  const by: number[][] = cases.map(c => SIDE_KEYS.map(f => { let t = 0; for (let i = 0; i < n; i++) t += shot(s, f, c, i); return t / n; })), m = by.map(l => l.reduce((a, b) => a + b, 0) / l.length);
  console.log(s.padEnd(10) + m.map(v => v.toFixed(0).padStart(11)).join('') + (m.reduce((a, b) => a + b, 0) / 3).toFixed(0).padStart(10) + '   ' + by[0].map(v => v.toFixed(0).padStart(5)).join(''));
}
