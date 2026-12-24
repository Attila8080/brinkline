// High ground (Elevated maps): cliffs block, ramps connect, scrambles are for infantry, and the 15% edge
// (damage, range, sight) goes to the higher shooter only. Run: npm run heighttest
import './env';
import { Game } from '../src/game';
import { World } from '../src/sim';
import { mapFor, Grid, MAPS, pickMap } from '../src/map';
import { HEIGHT, UNITS, sec } from '../src/data';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const m = mapFor(2, 'ffa', 'mesa-divide');
const w = new World(m, 2, 7, ['A', 'B']); w.sandbox = true;
for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
const G = w.grid;
ok(!!G.hgt, 'Mesa Divide has a height grid');
ok(G.levelAt(1250, 900) === 1 && G.levelAt(1250, 1450) === 0 && G.levelAt(1500, 950) === 2, 'mesa top is high ground, the road below is low, the summit is level 2');
const hi = w.spawnUnit('tank', 0, 1250, 900), lo = w.spawnUnit('tank', 1, 1250, 1450);
const flat = w.spawnUnit('tank', 1, 1000, 1450);
const dHi = w.damageFrom(hi, lo), dLo = w.damageFrom(lo, hi), dFlat = w.damageFrom(flat, lo);
ok(near(dHi / dFlat, HEIGHT.dmg), `shooting down: +15% damage (${dHi.toFixed(2)} vs ${dFlat.toFixed(2)})`);
ok(near(dLo, dFlat), 'shooting up: no bonus and no penalty');
ok(w.hiRange(hi, lo) === HEIGHT.range && w.hiRange(lo, hi) === 1 && w.hiRange(flat, lo) === 1, '+15% range only over lower ground');
ok(w.upHigh(hi) && !w.upHigh(lo), 'high ground gives +15% sight');
const gs = w.spawnUnit('gunship', 1, 1250, 1450);
ok(!w.higher(hi, gs) && !w.higher(gs, lo), 'air units neither give nor get the edge');
// cliffs: a tank sent from the road below onto the mesa takes a ramp, never climbs a cliff
w.removeEnt(hi, false); w.removeEnt(gs, false); w.removeEnt(lo, false);
const t = w.spawnUnit('tank', 1, 1000, 1450);
w.step([{ tick: w.tick, player: 1, c: { t: 'move', ids: [t.id], x: 1250, y: 900 } }]);
let jumped = 0, px = t.x, py = t.y;
for (let i = 0; i < sec(40); i++) { w.step([]); if (!G.lineClear(px, py, t.x, t.y)) jumped++; px = t.x; py = t.y; }
ok(jumped === 0, 'the tank never crossed a cliff edge');
ok(G.levelAt(t.x, t.y) === 1 && (t.x - 1250) ** 2 + (t.y - 900) ** 2 < 120 * 120, `the tank drove up a ramp onto the mesa (at ${t.x.toFixed(0)},${t.y.toFixed(0)})`);
// infantry scrambles: rifles take the short climb at the back of the base, tanks cannot
let scr = -1; for (let i = 0; i < m.elev!.length; i++) if (m.elev!.charCodeAt(i) - 48 >= 40) { scr = i; break; }
ok(scr >= 0 && G.blocked[scr] === 1 && G.blockedInf[scr] === 0, 'scramble cells: closed to vehicles, open to infantry');
const mg = new Grid(m), sx = (scr % mg.cols) * 50 + 25, sy = Math.floor(scr / mg.cols) * 50 + 25;
ok(mg.isBlockedAt(sx, sy) && !mg.isBlockedAt(sx, sy, true), 'isBlockedAt tells infantry from vehicles');
// sets and random picks
ok(MAPS.filter(x => x.elev).length === 9 && MAPS.filter(x => !x.elev && x.size === 'std').length === 9 && MAPS.filter(x => x.size === 'large').length === 12, '9 flat + 9 elevated + 12 large maps');
for (const n of [2, 3, 4]) {
  const seen = new Set<string>(), seenF = new Set<string>(), seenA = new Set<string>();
  const seenL = new Set<string>();
  for (let s = 0; s < 60; s++) { seen.add(pickMap('random-elev', n, s)); seenF.add(pickMap('random-flat', n, s)); seenA.add(pickMap('random', n, s)); seenL.add(pickMap('random-large', n, s)); }
  ok([...seen].every(id => MAPS.find(x => x.id === id)!.elev) && seen.size === 3, `${n}p: Random (Elevated) picks only the 3 elevated maps`);
  ok([...seenF].every(id => !MAPS.find(x => x.id === id)!.elev && MAPS.find(x => x.id === id)!.size === 'std') && seenF.size === 3, `${n}p: Random (Flat) picks only the 3 flat maps`);
  ok([...seenL].every(id => MAPS.find(x => x.id === id)!.size === 'large') && seenL.size === 4, `${n}p: Random (Large) picks only the 4 large maps`);
  ok(seenA.size === 10, `${n}p: Quick Match random picks from all 10`);
}
// lockstep: the same match on an Elevated map plays out the same on every screen
const run = () => { const g = new Game({ players: [0, 1, 2, 3].map(i => ({ name: 'P' + i, ai: 'normal' as const })), teams: [0, 1, 2, 3], me: 0, seed: 77, mode: 'ffa', label: 'test', map: 'the-spires' });
  for (let i = 0; i < 20 * 60 * 6; i++) g.tick();
  let h = 0; for (const e of g.world.ents.values()) h = (h * 31 + Math.round(e.x * 10) * 7 + Math.round(e.y * 10) + Math.round(e.hp)) | 0; return h; };
ok(run() === run(), 'two runs of The Spires (6 min, 4 AI) end identical');
void UNITS;
console.log(fails ? `FAILED ${fails}` : 'height ok');
if (fails) process.exit(1);
