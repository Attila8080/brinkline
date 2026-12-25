// Commander powers + fog: AI use, rules, determinism. Run: npx esbuild test/powers.ts --bundle --platform=node --outfile=/tmp/powers.js && node /tmp/powers.js
import { World, Cmd, Command } from '../src/sim';
import { makeMap } from '../src/map';
import { AI } from '../src/ai';
import { RULES, POWERS, powersFor } from '../src/data';
import { validCommand } from '../src/lockstep';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };

function run(seed: number, l0: any, l1: any) {
  const w = new World(makeMap(), 2, seed, ['A', 'B']);
  const ais = [new AI(0, l0, seed + 1), new AI(1, l1, seed + 2)];
  const pending = new Map<number, Cmd[]>();
  const used: Record<string, number>[] = [{}, {}];
  for (let t = 0; t < 20 * 60 * 30 && w.winner < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) {
      if (c.t === 'power') used[ai.me][c.kind] = (used[ai.me][c.kind] || 0) + 1;
      const k = w.tick + RULES.inputDelay; (pending.get(k) || pending.set(k, []).get(k)!).push({ tick: k, player: ai.me, c });
    }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
  }
  return { w, used };
}

// 1. AI levels use the powers they know
for (const [a, b] of [['normal', 'hard'], ['easy', 'normal'], ['recruit', 'hard']]) {
  for (const seed of [3, 11]) {
    const { w, used } = run(seed, a, b);
    console.log(`${a} vs ${b} seed ${seed}: winner ${w.winner} at ${(w.tick / 1200).toFixed(1)} min | P0 powers ${JSON.stringify(used[0])} cp ${w.players[0].stats.cpEarned.toFixed(0)} | P1 powers ${JSON.stringify(used[1])} cp ${w.players[1].stats.cpEarned.toFixed(0)}`);
    if (a === 'recruit') ok(Object.keys(used[0]).length === 0, 'recruit uses no powers');
    if (a === 'easy') ok(Object.keys(used[0]).every(k => POWERS[k as keyof typeof POWERS].tier === 1), 'easy only uses Tier 1 powers');
  }
}
// 2. determinism with powers
ok(run(5, 'hard', 'normal').w.hash() === run(5, 'hard', 'normal').w.hash(), 'deterministic with powers');

// 3. rules: cost, cooldown, tier, aim only on explored ground (flare anywhere), damage, drop value
{
  const w = new World(makeMap(), 2, 1, ['A', 'B']);
  for (const p of w.players) p.loadout = powersFor(p.side); // (what a loadout does is in test/side-powers.ts)
  const step = (c?: Command, p = 0) => w.step(c ? [{ tick: w.tick, player: p, c }] : []);
  const hq1 = w.get(w.players[1].hq)!;
  step({ t: 'power', kind: 'flare', x: hq1.x, y: hq1.y, dir: 0 });
  ok(w.zones.length === 0, 'no power without points');
  w.players[0].cp = 30;
  ok(!w.canAim(0, 'repair', hq1.x, hq1.y), 'cannot aim repair at unseen enemy base');
  step({ t: 'power', kind: 'flare', x: hq1.x, y: hq1.y, dir: 0 });
  ok(w.zones.length === 1 && w.players[0].cp === 27, 'flare goes anywhere, costs 3');
  ok(w.visibleTo(0, hq1.x, hq1.y), 'flare reveals the enemy base');
  step({ t: 'power', kind: 'flare', x: hq1.x, y: hq1.y, dir: 0 });
  ok(w.zones.length === 1, 'cooldown blocks a second flare');
  step({ t: 'power', kind: 'airstrike', x: hq1.x, y: hq1.y, dir: 0 });
  ok(w.zones.length === 1, 'airstrike needs tier 2');
  w.players[0].tier = 2;
  const before = hq1.hp;
  step({ t: 'power', kind: 'airstrike', x: hq1.x, y: hq1.y, dir: 0 });
  ok(w.players[0].cp === 17, 'airstrike costs 10');
  for (let i = 0; i < 20 * 4; i++) step();
  ok(hq1.hp < before - POWERS.airstrike.dmg! * 2, `airstrike hit the HQ (${before} -> ${Math.round(hq1.hp)})`);
  const hq0 = w.get(w.players[0].hq)!;
  const sup = w.players[0].supply; step({ t: 'power', kind: 'drop', x: hq0.x, y: hq0.y - 380, dir: 0 });
  for (let i = 0; i < 20 * 3; i++) step();
  ok([...w.ents.values()].some(e => e.type === 'crate' && e.kind === 'drop' && e.value === POWERS.drop.value!) || w.players[0].supply >= sup + POWERS.drop.value!, 'supply drop lands a 200 pallet');
  ok(w.players[0].stats.powers === 3, 'stats count powers');
  ok(validCommand({ t: 'power', kind: 'airstrike', x: 1, y: 2, dir: 3 }) && !validCommand({ t: 'power', kind: 'nuke', x: 1, y: 2, dir: 0 }), 'online shape check for power orders');
  ok(validCommand({ t: 'sell', bld: 3 }) && validCommand({ t: 'research', base: 1, kind: 'salvage' }), 'online shape check passes sell + research');
  // dust screen hides units from range attacks
  const u = [...w.ents.values()].find(e => e.type === 'unit' && e.owner === 1)!;
  w.players[1].cp = 30; w.players[1].tier = 2;
  w.step([{ tick: w.tick, player: 1, c: { t: 'power', kind: 'screen', x: u.x, y: u.y, dir: 0 } }]);
  ok(w.screened(u, 0, u.x + 300, u.y) && !w.screened(u, 0, u.x + 50, u.y), 'dust screen hides at range, not up close');
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
