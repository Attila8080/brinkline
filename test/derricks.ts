// Derricks (Large maps) + tech costs + AI mast limits. Run: npm run derricktest
import { World, Command } from '../src/sim';
import { MapDef, mapFor } from '../src/map';
import { AI } from '../src/ai';
import { RULES, UNITS, DERRICK, TIERS, sec } from '../src/data';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], derricks: [{ x: 1600, y: 800 }], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
const fresh = () => { const w = new World(field, 2, 9, ['A', 'B']); w.sandbox = true; for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false); return w; };
const der = (w: World) => [...w.ents.values()].find(e => e.type === 'derrick')!;

ok(TIERS[2]!.p >= 150 && TIERS[2]!.s <= 200 && TIERS[3]!.p >= 300, 'tech tiers cost mostly power');
{
  const w = fresh(), pl = w.players[0], d = der(w);
  ok(!!d && d.owner === -1, 'derrick starts neutral');
  pl.supply = 100;
  const u = w.spawnUnit('rifle', 0, 1600, 760);
  idle(w, RULES.captureTicks + 20);
  ok(d.owner === -1 && d.capProg === RULES.captureTicks, 'capture waits at full while the taker cannot pay');
  pl.supply = 400; idle(w, 2);
  ok(d.owner === 0 && Math.abs(pl.supply - (400 - DERRICK.cost)) < 5, `switching on costs ${DERRICK.cost} supply`);
  const r0 = w.rates(0).s; d.owner = -1; const r1 = w.rates(0).s; d.owner = 0;
  ok(Math.abs(r0 - r1 - DERRICK.income * RULES.supplyMul) < 0.2, 'a held derrick pays supply');
  const bar = w.spawnBld('barracks', 0, 400, 400, 0, -1, true);
  idle(w, sec(1) + 1);
  const t1 = w.trainTicks(bar, 'rifle'); ok(t1 < sec(UNITS.rifle.time), `training is faster with a derrick (${t1} < ${sec(UNITS.rifle.time)} ticks)`);
  // an enemy knocks it back to neutral, then takes it
  w.removeEnt(u, false); w.players[1].supply = 500; w.spawnUnit('rifle', 1, 1600, 840);
  idle(w, RULES.captureTicks * 2 + 40);
  ok(d.owner === 1, 'an enemy can neutralise and take it');
}
// the AI takes derricks, and only so many masts at once
{
  const m = mapFor(2, 'ffa', 'long-dust');
  const w = new World(m, 2, 5, ['A', 'B']);
  const ais = [new AI(0, 'normal', 1), new AI(1, 'easy', 2)];
  let maxBusy = [0, 0];
  for (let t = 0; t < sec(60 * 8); t++) { const cmds = ais.flatMap(a => a.update(w).map(c => ({ tick: w.tick, player: a.me, c }))); w.step(cmds); ais.forEach((a, i) => { maxBusy[i] = Math.max(maxBusy[i], new Set(a.task.values()).size); }); }
  const held = [0, 1].map(p => [...w.ents.values()].filter(e => e.type === 'derrick' && e.owner === p).length);
  console.log('     derricks held after 8 min (normal, easy):', held.join(', '), '· most mast groups at once:', maxBusy.join(', '));
  ok(held[0] + held[1] > 0, 'the AI takes derricks');
  ok(maxBusy[0] <= 2 && maxBusy[1] <= 1, 'Normal sends at most 2 groups for masts, Easy 1');
}
console.log(fails ? `FAILED ${fails}` : 'derricks ok'); if (fails) process.exit(1);
