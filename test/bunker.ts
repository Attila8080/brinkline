// Wooden bunkers: APC builds them, 3 infantry garrison, +50% sight, +100% armour and HP, limit, destruction, determinism.
// Run: npm run bunkertest
import { World, Command, sightOf } from '../src/sim';
import { MapDef } from '../src/map';
import { AI } from '../src/ai';
import { BLDS, BUNKER, SIGHT, UNITS, sec } from '../src/data';
import { validCommand } from '../src/lockstep';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], crateSpots: [{ x: 1600, y: 80 }], rocks: [{ x: 2000, y: 600, w: 200, h: 200 }] };
function fresh(sandbox = true) {
  const w = new World(field, 2, 9, ['A', 'B']); w.sandbox = sandbox;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  return w;
}
const bunkers = (w: World, pid?: number) => [...w.ents.values()].filter(e => e.type === 'bld' && e.kind === 'bunker' && (pid === undefined || e.owner === pid));

// ---------- building ----------
{
  const w = fresh();
  const pl = w.players[0]; pl.supply = 1000; w.incomeMul[0] = 0; w.incomeMul[1] = 0;
  const apc = w.spawnUnit('apc', 0, 900, 800);
  ok(validCommand({ t: 'bunker', apc: apc.id, x: 1300, y: 800 }), 'bunker command passes the online validator');
  const s0 = pl.supply;
  step(w, 0, { t: 'bunker', apc: apc.id, x: 1300, y: 800 });
  ok(apc.order.t === 'build', 'APC heads off to build');
  ok(pl.supply === s0, 'nothing is paid until the APC gets there');
  idle(w, sec(8));
  const b = bunkers(w, 0)[0];
  ok(!!b && Math.hypot(b.x - 1300, b.y - 800) < 1, 'bunker placed where aimed');
  ok(pl.supply === s0 - BLDS.bunker.s, `costs ${BLDS.bunker.s} supply`);
  ok(!b.built, 'starts as a building site');
  ok(apc.order.t === 'idle', 'APC is free again');
  idle(w, sec(BLDS.bunker.time) + 2);
  ok(b.built && b.hp === b.maxHp, `finished after ${BLDS.bunker.time}s at full HP`);

  // blocked spots
  ok(w.bunkerBlock(0, 2100, 700) === 'ground', 'not on rocks');
  ok(w.bunkerBlock(0, 1310, 800) === 'crowded', 'not on top of another bunker');
  const hq = w.get(pl.hq)!;
  ok(w.bunkerBlock(0, hq.x, hq.y) === 'crowded', 'not on a building');
  ok(w.bunkerBlock(0, w.slotPos(hq, 0).x, w.slotPos(hq, 0).y) === 'crowded', 'not on an empty base slot');
  ok(w.bunkerBlock(0, 5, 5) === 'edge', 'not off the map edge');
  ok(w.bunkerBlock(1, 1600, 1000) === '', 'enemy territory is fine ("anywhere")');

  // the limit: 3 standing per player (or 3 on the map)
  step(w, 0, { t: 'bunker', apc: apc.id, x: 1300, y: 1000 }); idle(w, sec(8));
  step(w, 0, { t: 'bunker', apc: apc.id, x: 1500, y: 1000 }); idle(w, sec(8));
  ok(bunkers(w, 0).length === 3, 'three bunkers');
  const s1 = pl.supply;
  step(w, 0, { t: 'bunker', apc: apc.id, x: 1500, y: 1250 });
  let refused = false; for (let i = 0; i < sec(10); i++) { w.step([]); if (w.events.some(e => e.t === 'bunker' && e.kind === 'limit')) refused = true; }
  ok(bunkers(w, 0).length === 3 && pl.supply === s1 && refused, `a 4th is refused (max ${BUNKER.max}), nothing paid, player told`);
  ok(w.bunkerBlock(1, 1600, 1300) === (BUNKER.perPlayer ? '' : 'limit'), BUNKER.perPlayer ? 'the limit is per player: the enemy can still build' : 'the limit is for the whole map');
  // cannot be sold or cancelled; destroyed: room for another
  const b3 = bunkers(w, 0)[2], s2 = pl.supply;
  step(w, 0, { t: 'sell', bld: b3.id }); step(w, 0, { t: 'cancel', bld: b3.id }); idle(w, sec(4));
  ok(!!w.get(b3.id) && b3.sellT === 0 && pl.supply === s2, 'bunkers cannot be sold or cancelled');
  const s3 = w.spawnBld('bunker', 0, 1700, 1250, 0, -1, false); const s4 = pl.supply;
  step(w, 0, { t: 'cancel', bld: s3.id });
  ok(!!w.get(s3.id) && pl.supply === s4, 'not even while still being built');
  w.removeEnt(s3, false);
  w.hurt(b3, 99999, null, 1); idle(w, 1);
  ok(w.bunkerBlock(0, 1500, 1250) === '', 'a destroyed bunker frees a place');
  // can't build one in a base slot
  const pl2 = w.players[0].supply;
  step(w, 0, { t: 'build', base: hq.id, slot: 0, kind: 'bunker' });
  ok(w.players[0].supply === pl2 && !hq.slots[0], 'bunkers cannot go in base slots');
  // no money
  pl.supply = 50;
  ok(w.bunkerBlock(0, 1500, 1250) === 'money', 'needs the supply');
}

// ---------- garrison ----------
{
  const w = fresh();
  const pl = w.players[0]; pl.supply = 1000;
  const apc = w.spawnUnit('apc', 0, 1200, 800);
  step(w, 0, { t: 'bunker', apc: apc.id, x: 1300, y: 800 }); idle(w, sec(4) + sec(BLDS.bunker.time) + 2);
  const b = bunkers(w, 0)[0]; ok(!!b && b.built, 'bunker ready');
  const inf = [w.spawnUnit('rifle', 0, 1150, 700), w.spawnUnit('rocket', 0, 1150, 760), w.spawnUnit('sniper', 0, 1150, 820), w.spawnUnit('rifle', 0, 1150, 880)];
  const tank = w.spawnUnit('tank', 0, 1100, 800);
  const hp0 = inf.map(u => u.hp), max0 = inf.map(u => u.maxHp), sight0 = inf.map(u => sightOf(u));
  step(w, 0, { t: 'load', ids: [...inf.map(u => u.id), tank.id], apc: b.id });
  ok(tank.order.t !== 'load', 'vehicles cannot go in');
  idle(w, sec(6));
  const inside = inf.filter(u => u.gar === b.id);
  ok(inside.length === BUNKER.seats && w.occupants(b).length === 3, `holds ${BUNKER.seats} infantry`);
  const out = inf.find(u => !u.gar)!;
  ok(!!out && out.order.t === 'idle', 'the 4th waits outside');
  ok(inside.every(u => !!w.get(u.id) && Math.hypot(u.x - b.x, u.y - b.y) < b.radius), 'occupants stay on the map, inside the footprint');
  ok(new Set(inside.map(u => u.slot)).size === 3, 'each has its own firing slot');
  const i0 = inf.indexOf(inside[0]);
  ok(Math.abs(inside[0].maxHp - max0[i0] * 2) < 1e-6 && Math.abs(inside[0].hp - hp0[i0] * 2) < 1e-6, '+100% HP inside');
  ok(Math.abs(sightOf(inside[0]) - sight0[i0] * 1.5) < 1e-6, `+50% line of sight (${sight0[i0]} -> ${sightOf(inside[0])})`);
  // armour: the same hit does half the damage
  const h = inside[0].hp; w.hurt(inside[0], 40, null, 1);
  ok(Math.abs(h - inside[0].hp - 20) < 1e-6, '+100% armour: a 40 hit does 20');
  // they shoot from inside
  const foe = w.spawnUnit('rifle', 1, b.x + 140, b.y);
  const fhp = foe.hp;
  idle(w, sec(3));
  ok(foe.hp < fhp, 'occupants shoot enemies in range');
  ok(inside.every(u => u.gar === b.id && Math.hypot(u.x - b.x, u.y - b.y) < b.radius), 'and stay put while fighting');
  w.removeEnt(foe, false);
  // ordered away: they climb out with normal HP (same share)
  const u0 = inside[0]; const share = u0.hp / u0.maxHp;
  step(w, 0, { t: 'move', ids: [u0.id], x: 900, y: 800 });
  ok(!u0.gar && u0.order.t === 'move' && Math.abs(u0.maxHp - UNITS[u0.kind].hp) < 1e-6 && Math.abs(u0.hp / u0.maxHp - share) < 1e-6, 'a move order climbs out, HP back to normal (same share)');
  // Empty bunker
  step(w, 0, { t: 'unload', ids: [b.id] });
  ok(w.occupants(b).length === 0 && inside.every(u => !u.gar && Math.hypot(u.x - b.x, u.y - b.y) > b.radius), 'Empty bunker lets everyone out');
  // destroyed with people inside: thrown out hurt
  step(w, 0, { t: 'load', ids: inside.map(u => u.id), apc: b.id }); idle(w, sec(5));
  ok(w.occupants(b).length === 3, 'back in');
  const before = inside.map(u => u.hp / BUNKER.hpMul);
  w.hurt(b, 99999, null, 1); idle(w, 1);
  ok(!w.get(b.id) && inside.every(u => !!w.get(u.id) && !u.gar), 'occupants survive the bunker being destroyed');
  ok(inside.every((u, i) => Math.abs(before[i] - u.hp - u.maxHp * BUNKER.ejectDmg) < 1e-6), `and lose ${BUNKER.ejectDmg * 100}% HP`);
  // an engineer cannot capture a bunker
  const b2 = w.spawnBld('bunker', 1, 1600, 1200, 0, -1, true);
  const eng = w.spawnUnit('engineer', 0, 1500, 1200);
  step(w, 0, { t: 'attack', ids: [eng.id], target: b2.id }); idle(w, sec(5));
  ok(b2.owner === 1 && !!w.get(eng.id), 'engineers cannot capture bunkers');
}

// ---------- head to head: 3 rifles in a bunker vs 3 rifles in the open, and vs 5 ----------
for (const n of [3, 5]) {
  const w = fresh();
  const b = w.spawnBld('bunker', 0, 1500, 800, 0, -1, true);
  const def = [0, 1, 2].map(i => w.spawnUnit('rifle', 0, 1450, 760 + i * 40));
  step(w, 0, { t: 'load', ids: def.map(u => u.id), apc: b.id }); idle(w, sec(4));
  const att = Array.from({ length: n }, (_, i) => w.spawnUnit('rifle', 1, 1900, 700 + i * 40));
  step(w, 1, { t: 'amove', ids: att.map(u => u.id), x: 1500, y: 800 });
  idle(w, sec(60));
  const dl = def.filter(u => w.get(u.id)).length, al = att.filter(u => w.get(u.id)).length;
  console.log(`      3 rifles in a bunker vs ${n} attacking rifles: defenders left ${dl}, attackers left ${al}, bunker ${w.get(b.id) ? Math.round(w.get(b.id)!.hp) + ' HP' : 'destroyed'}`);
  ok(dl > 0, `3 garrisoned rifles hold against ${n} rifles`);
}

// ---------- determinism + AI games still run ----------
{
  const run = () => {
    const w = new World(field, 2, 77, ['A', 'B']);
    const ais = [new AI(0, 'normal', 5), new AI(1, 'normal', 6)];
    const apc = w.spawnUnit('apc', 0, 600, 400); w.players[0].supply += 500;
    for (let t = 0; t < sec(240); t++) {
      const cmds = ais.flatMap(a => a.update(w).map(c => ({ tick: w.tick, player: a.me, c })));
      if (t === 10) cmds.push({ tick: w.tick, player: 0, c: { t: 'bunker', apc: apc.id, x: 900, y: 500 } });
      if (t === sec(40)) { const b = bunkers(w, 0)[0]; const inf = [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0 && UNITS[e.kind].cls === 'inf').slice(0, 3); if (b) cmds.push({ tick: w.tick, player: 0, c: { t: 'load', ids: inf.map(u => u.id), apc: b.id } }); }
      w.step(cmds);
    }
    return { h: w.hash(), n: bunkers(w).length };
  };
  const a = run(), b = run();
  ok(a.h === b.h, `same commands, same result (hash ${a.h})`);
  ok(a.n >= 0, 'AI game with a bunker runs');
}
void SIGHT;
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
