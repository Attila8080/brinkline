// Power generator building: makes the power of two masts, one per player, the AI builds it only when short of masts.
// Run: npx esbuild test/generator.ts --bundle --platform=node --outfile=/tmp/generator.js && node /tmp/generator.js
import './env';
import { World, Command } from '../src/sim';
import { MapDef } from '../src/map';
import { AI } from '../src/ai';
import { BLDS, RULES, SLOT_BUILDS, sec } from '../src/data';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [{ x: 1600, y: 800, value: 1 }, { x: 1700, y: 800, value: 1 }], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh() {
  const w = new World(field, 2, 9, ['A', 'B']); w.sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  for (const p of w.players) { p.supply = 5000; p.power = 0; }
  return w;
}
const D = BLDS.gen;
ok(SLOT_BUILDS.includes('gen'), 'the generator is in the build menu');
ok(D.tier === 1 && D.s === 350 && D.p === 0 && D.hp === 800 && D.max === 1, 'Tier 1, 350 supply, no power, 800 HP, one each');
ok(Math.abs(D.pincome! - 2 * RULES.towerPower) < 1e-9, 'makes the power of two masts');
{
  const w = fresh(), p0 = w.players[0], hq = w.get(p0.hq)!;
  step(w, 0, { t: 'build', base: hq.id, slot: 0, kind: 'gen' });
  const g = [...w.ents.values()].find(e => e.type === 'bld' && e.kind === 'gen')!;
  ok(!!g && p0.supply <= 5000 - D.s + 10, 'building one starts and is paid for');
  const s1 = p0.supply; step(w, 0, { t: 'build', base: hq.id, slot: 1, kind: 'gen' });
  ok(w.countBlds(0, 'gen') === 1 && p0.supply >= s1 - 1, 'a second one is refused while the first goes up');
  const pw0 = p0.power; idle(w, sec(5));
  ok(p0.power - pw0 < 0.01, 'no power while it is still being built');
  idle(w, sec(D.time) + 2);
  ok(g.built, 'it finishes');
  const pw1 = p0.power; idle(w, sec(10));
  const rate = (p0.power - pw1) / 10;
  ok(Math.abs(rate - D.pincome!) < 0.2, `makes ~${D.pincome}⚡/s with no masts (measured ${rate.toFixed(2)})`);
  ok(w.players[1].power < 0.01, 'the other side gets nothing from it');
  step(w, 0, { t: 'build', base: hq.id, slot: 1, kind: 'gen' });
  ok(w.countBlds(0, 'gen') === 1, 'still only one when the first is finished');
  w.removeEnt(g, true); hq.slots[hq.slots.indexOf(g.id)] = 0;
  step(w, 0, { t: 'build', base: hq.id, slot: 1, kind: 'gen' });
  ok(w.countBlds(0, 'gen') === 1, 'a new one can be built once it is destroyed');
}
// the AI: builds it when it holds no masts (they are kept neutral), skips it while it holds two masts' worth
for (const hold of [false, true]) {
  const w = fresh(); w.sandbox = false;
  const p0 = w.players[0]; p0.supply = 400;
  if (hold) for (const t of w.ents.values()) if (t.type === 'tower') { t.owner = 0; t.capOwner = 0; t.capProg = RULES.captureTicks; }
  const ai = new AI(0, 'normal', 3);
  let built = false;
  for (let i = 0; i < sec(240) && !built; i++) {
    const cs = ai.update(w).map(c => ({ tick: w.tick, player: 0, c }));
    w.step(cs);
    for (const t of w.ents.values()) if (t.type === 'tower') { if (hold) t.owner = 0; else { t.owner = -1; t.capProg = 0; } } // no masts: keep them neutral
    built = w.countBlds(0, 'gen') > 0;
  }
  ok(built === !hold, hold ? 'AI holding two masts does not build one' : 'AI with no masts builds one');
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
