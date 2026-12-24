// Derricks (Large maps) + tech costs + AI mast limits. Run: npm run derricktest
import { World, Command } from '../src/sim';
import { MapDef, mapFor } from '../src/map';
import { AI } from '../src/ai';
import { RULES, UNITS, DERRICK, TIERS, sec, POWERS, PowerKind, Side, powersFor } from '../src/data';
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
// side leadership powers: each side has the shared seven plus its own three, and each one does its job
{
  const sides: Side[] = ['us', 'china', 'ashen', 'android', 'elders', 'shards', 'veil'];
  for (const sd of sides) ok(powersFor(sd).length === 10 && powersFor(sd).filter(k => POWERS[k].side).length === 3, `${sd} has 10 powers (3 of its own)`);
  const run = (side: Side, kind: PowerKind, setup: (w: World) => void, check: (w: World) => boolean, label: string, secs = 8) => {
    const w = new World(field, 2, 3, ['A', 'B'], undefined, [side, 'us']); w.sandbox = true;
    for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
    w.players[0].pop = 0; w.players[1].pop = 0;
    const pl = w.players[0]; pl.tier = 3; pl.cp = 30; setup(w); w.updateSight();
    w.seen[w.teams[0]].fill(1); // aim anywhere for the test
    step(w, 0, { t: 'power', kind, x: 1600, y: 800, dir: 0 }); idle(w, sec(secs));
    ok(check(w), `${POWERS[kind].name}: ${label}`);
    return w;
  };
  const units = (w: World, o: number) => [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === o);
  run('us', 'paradrop', () => {}, w => units(w, 0).length === 2, 'two squads land');
  run('china', 'wave', () => {}, w => units(w, 0).length === 3, 'three squads join');
  for (const [r, k] of [['elders', 'elders_hound'], ['shards', 'shards_hound'], ['veil', 'hound']] as [Side, string][]) run(r, 'warp', () => {}, w => units(w, 0).map(u => u.kind).join() === `${k},${k}`, `two Hounds of the ${r} warp in`);
  let tk: any; run('us', 'emp', w => { tk = w.spawnUnit('tank', 1, 1620, 800); }, () => tk.stunT > 0, 'enemy tank shut down', 3);
  let rf: any; run('elders', 'stasis', w => { rf = w.spawnUnit('rifle', 1, 1620, 800); }, () => rf.stunT > 0, 'enemy squad frozen', 2);
  let hq: any; run('us', 'cruise', w => { hq = w.spawnBld('barracks', 1, 1600, 800, 0, -1, true); }, () => hq.hp < hq.maxHp - 400, 'big blast on a building');
  let t2: any; run('china', 'carpet', w => { t2 = w.spawnUnit('tank', 1, 1600 + 300, 800); }, () => t2.hp < t2.maxHp, 'bombs reach the end of the long line');
  let t3: any; run('ashen', 'rockets', w => { for (let i = 0; i < 6; i++) t3 = w.spawnUnit('rifle', 1, 1550 + i * 20, 800); }, w => units(w, 1).some(u => u.hp < u.maxHp || u.men < UNITS.rifle.men!) || units(w, 1).length < 6, 'rockets hit the area');
  let ra: any; run('china', 'rally', w => { ra = w.spawnUnit('runner', 0, 1600, 820); }, () => ra.rallyT > 0, 'own squad rallied', 2);
  let sh: any; run('elders', 'surge', w => { sh = w.spawnUnit('elders_trooper', 0, 1600, 820); sh.sh = 0; }, () => sh.sh >= (UNITS.elders_trooper.shield || 0) && sh.sh > 0, 'shields filled', 1);
  run('ashen', 'minefield', () => {}, w => w.traps.filter(t => t.owner === 0).length === 5, 'five mines planted', 1);
  let am: any; run('ashen', 'ambush', w => { am = w.spawnUnit('raider', 0, 1600, 800); w.spawnUnit('rifle', 1, 1760, 800); }, w => !w.canSee(1, am), 'hidden from an enemy 160px away', 2);
  run('android', 'assemble', () => {}, w => units(w, 0).map(u => u.kind).sort().join() === 'picket,riveter', 'two squads assemble');
  let an: any, an2: any; run('android', 'reboot', w => { an = w.spawnUnit('anvil', 0, 1600, 820); an2 = w.spawnUnit('picket', 0, 1650, 820); w.hurt(an, 1e4, null, 1); w.hurt(an2, 60, null, 1); }, () => !an.broken && an.hp > an.maxHp * 0.3 && an2.hp > an2.maxHp - 60, 'pieces stand up, the others repair', 1);
  let tks: any[] = [], wd: any; run('android', 'takeover', w => { w.spawnUnit('picket', 0, 1500, 800).cd = 1e6; tks = [0, 1, 2, 3].map(i => w.spawnUnit('tank', 1, 1560 + i * 30, 800)); tks.forEach(t => { t.cd = 1e6; }); wd = w.spawnUnit('warden', 1, 1600, 860); wd.cd = 1e6; }, () => tks.filter(t => t.owner === 0).length === 3 && wd.owner === 1, 'three tanks change hands, not the fourth or the Warden', 3);
  { const w = new World(field, 2, 3, ['A', 'B'], undefined, ['us', 'android']); w.sandbox = true; const pl = w.players[0]; pl.tier = 3; pl.cp = 30; const br = w.spawnUnit('anvil', 1, 1600, 800); w.hurt(br, 1e4, null, 0); w.seen[w.teams[0]].fill(1); step(w, 0, { t: 'power', kind: 'emp', x: 1600, y: 800, dir: 0 }); idle(w, sec(4)); ok(br.broken > 0 && br.stunT === 0, 'an EMP does nothing to pieces'); }
  run('us', 'wave', () => {}, w => units(w, 0).length === 0, 'another side cannot call it');
}
console.log(fails ? `FAILED ${fails}` : 'derricks ok'); if (fails) process.exit(1);
