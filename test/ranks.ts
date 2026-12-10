// Unit ranks + factory levels + Promote: rules, AI use, determinism.
// Run: npx esbuild test/ranks.ts --bundle --platform=node --outfile=/tmp/ranks.js && node /tmp/ranks.js
import { World, Cmd, Command, Ent } from '../src/sim';
import { makeMap, MapDef } from '../src/map';
import { AI } from '../src/ai';
import { RULES, RANKS, FACTORY, FACTORY_LEVELS, UNITS, BLDS, sec } from '../src/data';
import { validCommand } from '../src/lockstep';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };

// ---------- factory levels ----------
{
  const w = new World(makeMap(), 2, 3, ['A', 'B']);
  const pl = w.players[0]; const hq = w.get(pl.hq)!;
  pl.supply = 5000; pl.power = 2000;
  step(w, 0, { t: 'build', base: hq.id, slot: 0, kind: 'garage' });
  const gar = w.get(hq.slots[0])!; idle(w, sec(BLDS.garage.time) + 2);
  ok(gar.built && gar.lvl === 1, 'garage starts at level 1');
  step(w, 0, { t: 'upgrade', bld: gar.id });
  ok(gar.upProg === 0, 'upgrade refused at tier 1');
  pl.tier = 2;
  const s0 = pl.supply;
  step(w, 0, { t: 'upgrade', bld: gar.id });
  ok(gar.upProg > 0 && pl.supply === s0 - FACTORY_LEVELS.garage[0].s, 'level 2 upgrade starts and is paid for');
  step(w, 0, { t: 'upgrade', bld: gar.id });
  ok(pl.supply === s0 - FACTORY_LEVELS.garage[0].s, 'cannot start a second upgrade at once');
  step(w, 0, { t: 'train', bld: gar.id, kind: 'scout' });
  idle(w, sec(FACTORY_LEVELS.garage[0].time) + 2);
  ok(gar.lvl === 2 && gar.maxHp === BLDS.garage.hp * FACTORY.hpMul, 'level 2 reached, building tougher');
  ok(w.trainTicks(gar, 'tank') === Math.floor(sec(UNITS.tank.time) * FACTORY.trainMul), 'level 2 trains faster');
  step(w, 0, { t: 'upgrade', bld: gar.id }); idle(w, sec(FACTORY_LEVELS.garage[1].time) + 2);
  ok(gar.lvl === 3 && !w.nextLevel(gar), 'level 3 reached, no level 4');
  const before = new Set(w.ents.keys());
  step(w, 0, { t: 'train', bld: gar.id, kind: 'scout' }); idle(w, w.trainTicks(gar, 'scout') + 2);
  const born = [...w.ents.values()].filter(e => !before.has(e.id) && e.type === 'unit');
  ok(born.length === 1 && born[0].vet === 1, 'level 3 factory trains Sergeants');
  // sell during an upgrade refunds it
  step(w, 0, { t: 'build', base: hq.id, slot: 1, kind: 'barracks' });
  const br = w.get(hq.slots[1])!; idle(w, sec(BLDS.barracks.time) + 2);
  step(w, 0, { t: 'upgrade', bld: br.id });
  const s1 = pl.supply;
  step(w, 0, { t: 'sell', bld: br.id }); idle(w, RULES.sellTime + 2);
  ok(!w.get(br.id) && pl.supply >= s1 + FACTORY_LEVELS.barracks[0].s + Math.floor(BLDS.barracks.s * RULES.sellRefund) - 1, 'selling mid-upgrade refunds the upgrade');
  ok(validCommand({ t: 'upgrade', bld: 5 } as any) && !validCommand({ t: 'upgrade', bld: 'x' } as any), 'online command check accepts upgrade');
}

// ---------- rank effects ----------
{
  const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 80, y: 80 }, { x: 3120, y: 1520 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
  const w = new World(field, 2, 9, ['A', 'B']); (w as any).sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.ents.delete(e.id);
  const a = w.spawnUnit('tank', 0, 1000, 800), b = w.spawnUnit('tank', 1, 1100, 800), g = w.spawnUnit('tank', 0, 1500, 800);
  const d0 = w.damageFrom(a, b); a.vet = 3; const d3 = w.damageFrom(a, b);
  ok(Math.abs(d3 / d0 - (1 + 3 * RANKS.bonus)) < 1e-9, 'General deals +60% damage');
  b.hp = 500; w.hurt(b, 120, null, -1); const plain = 500 - b.hp;
  b.vet = 3; b.hp = 500; w.hurt(b, 120, null, -1); const armoured = 500 - b.hp;
  ok(Math.abs(plain / armoured - (1 + 3 * RANKS.bonus)) < 1e-9, 'General takes 1/1.6 damage');
  const x0 = g.x; w.stepToward(g, 3000, 800, 50); const v0 = g.x - x0; g.vet = 2; const x1 = g.x; w.stepToward(g, 3000, 800, 50);
  ok(Math.abs((g.x - x1) / v0 - (1 + 2 * RANKS.bonus)) < 1e-6, 'Major moves 40% faster');
  g.hp = 100; const h0 = g.hp; idle(w, 20);
  ok(Math.abs(g.hp - h0 - g.maxHp * RANKS.heal[2]) < 1e-6, 'Major heals 0.5% a second');
  ok(a.maxHp === UNITS.tank.hp, 'ranks give armour, not extra HP');
  // kills still promote
  const k = w.spawnUnit('rifle', 0, 1200, 300);
  for (let i = 0; i < RULES.vetKills[1]; i++) { const t = w.spawnUnit('scout', 1, 1210, 300); w.hurt(t, 99999, k); }
  ok(k.vet === 2, 'kills still rank units up (5 kills = Major)');
  // promote power
  const p = w.players[0]; p.tier = 2; p.cp = 30;
  for (const e of w.ents.values()) if (e.type === 'unit') w.seen[0].fill(1);
  const near = w.spawnUnit('rifle', 0, 1000, 820);
  step(w, 0, { t: 'power', kind: 'promote', x: 1000, y: 800, dir: 0 }); idle(w, 2);
  ok(near.vet === 1 && a.vet === 3 && (p.pready.promote || 0) > w.tick, 'Promote lifts units one rank, General stays General, goes on cooldown');
  
}

// ---------- AI uses it, deterministic ----------
function run(seed: number) {
  const w = new World(makeMap(), 2, seed, ['A', 'B']);
  const ais = [new AI(0, 'hard', seed + 1), new AI(1, 'normal', seed + 2)];
  const pending = new Map<number, Cmd[]>(); let prom = 0, ups = 0, maxRank = 0;
  for (let t = 0; t < 20 * 60 * 25 && w.winner < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) {
      if (c.t === 'power' && c.kind === 'promote') prom++;
      const kk = w.tick + RULES.inputDelay; (pending.get(kk) || pending.set(kk, []).get(kk)!).push({ tick: kk, player: ai.me, c });
    }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
    for (const e of w.events) { if (e.t === 'upgraded') ups++; }
    if (t % 200 === 0) for (const e of w.ents.values()) if (e.type === 'unit') maxRank = Math.max(maxRank, e.vet);
  }
  return { h: w.hash(), prom, ups, maxRank, min: w.tick / 1200 };
}
let tp = 0, tu = 0, tr = 0;
for (const seed of [1, 2, 3]) { const r = run(seed); tp += r.prom; tu += r.ups; tr = Math.max(tr, r.maxRank); console.log(`  seed ${seed}: ${r.min.toFixed(1)} min, promotes ${r.prom}, factory upgrades ${r.ups}, top rank ${r.maxRank}`); }
ok(tu > 0, 'AI upgrades factories');
ok(tp > 0, 'AI uses Promote');
ok(run(5).h === run(5).h, 'same seed, same result (lockstep-safe)');
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
