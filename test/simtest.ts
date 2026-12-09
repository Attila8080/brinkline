import { World, Cmd } from '../src/sim';
import { makeMap } from '../src/map';
import { AI } from '../src/ai';
import { RULES } from '../src/data';

function run(seed: number, maxTicks: number, lvl0: any = 'normal', lvl1: any = 'normal') {
  const w = new World(makeMap(), 2, seed, ['A', 'B']);
  const ais = [new AI(0, lvl0, seed + 1), new AI(1, lvl1, seed + 2)];
  const pending = new Map<number, Cmd[]>();
  const hashes: number[] = [];
  let maxUnits = 0;
  for (let t = 0; t < maxTicks && w.winner < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) { const k = w.tick + RULES.inputDelay; (pending.get(k) || pending.set(k, []).get(k)!).push({ tick: k, player: ai.me, c }); }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
    if (w.tick % 1200 === 0) {
      hashes.push(w.hash());
      const units = [...w.ents.values()].filter(e => e.type === 'unit');
      maxUnits = Math.max(maxUnits, units.length);
      const p = w.players.map(p => `P${p.id}: sup ${p.supply.toFixed(0)} pow ${p.power.toFixed(0)} tier ${p.tier} pop ${p.pop} masts ${p.towers} units ${units.filter(u => u.owner === p.id).length} blds ${[...w.ents.values()].filter(e => e.type === 'bld' && e.owner === p.id).length} kills ${p.stats.kills}`).join(' | ');
      console.log(`min ${w.tick / 1200}: ${p}`);
    }
  }
  return { winner: w.winner, reason: w.winReason, tick: w.tick, hashes, final: w.hash() };
}
const t0 = Date.now();
const a = run(42, 20 * 60 * 35);
console.log('A', a.winner, a.reason, (a.tick / 1200).toFixed(1) + ' min', 'ms', Date.now() - t0);
const b = run(42, 20 * 60 * 35);
console.log('deterministic:', a.final === b.final && a.hashes.join() === b.hashes.join());
const c = run(7, 20 * 60 * 35, 'normal', 'easy');
console.log('C normal vs easy winner', c.winner, c.reason, (c.tick / 1200).toFixed(1));
