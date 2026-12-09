import { World, Cmd } from '../src/sim';
import { makeMap } from '../src/map';
import { AI } from '../src/ai';
import { RULES } from '../src/data';
import { baseReport, withRelative } from '../src/report';
function run(seed: number, l0: any, l1: any) {
  const w = new World(makeMap(), 2, seed, ['A', 'B']);
  const ais = [new AI(0, l0, seed + 1), new AI(1, l1, seed + 2)];
  const pending = new Map<number, Cmd[]>();
  for (let t = 0; t < 20 * 60 * 30 && w.winner < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) { const k = w.tick + RULES.inputDelay; (pending.get(k) || pending.set(k, []).get(k)!).push({ tick: k, player: ai.me, c }); }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
  }
  const r0 = baseReport(w, 0, 0, 'ai'), r1 = baseReport(w, 1, 0, 'ai');
  const a = withRelative(r0, r1), b = withRelative(r1, r0);
  console.log(`${l0} vs ${l1} seed ${seed}: winner ${w.winner} (${w.winReason}) at ${(w.tick / 1200).toFixed(1)} min | P0 ${a.absGrade}/${a.relGrade} apm ${a.apm.toFixed(0)} [${a.cats.map(c => c.key + ' ' + c.score.toFixed(0)).join(', ')}] | P1 ${b.absGrade}/${b.relGrade} apm ${b.apm.toFixed(0)} | hash ${w.hash()}`);
  return w.hash();
}
for (const [a, b] of [['easy', 'normal'], ['normal', 'hard'], ['hard', 'easy'], ['normal', 'normal']]) run(11, a, b);
console.log('deterministic', run(5, 'hard', 'normal') === run(5, 'hard', 'normal'));
