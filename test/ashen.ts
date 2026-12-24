// The Ashen: roster, cheaper buildings, traps, rigged crates, disguise, the underground Mole, the bomb car, the Hauler's
// last blast, relay rules, and full matches that run the same twice.
// Run: npm run ashentest
import { World, Command, Cmd, Ent } from '../src/sim';
import { MapDef, mapFor } from '../src/map';
import { AI } from '../src/ai';
import { BLDS, UNITS, SIDES, SIDE_KEYS, Side, sec, sideOf, trainsOf, bldCost, TRAP, BOMB, DISGUISE, RULES, HIDDEN } from '../src/data';
import { validCommand } from '../src/lockstep';
import { checkStart, SIDES as RELAY_SIDES } from '../server/room';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [{ x: 1600, y: 1200, value: 1 }], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh(sides: Side[] = ['ashen', 'us'], teams = [0, 1]) {
  const w = new World(field, 2, 9, ['A', 'B'], teams, sides); w.sandbox = true; w.incomeMul = [0, 0];
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  for (const p of w.players) { p.supply = 5000; p.power = 3000; p.tier = 3; }
  return w;
}
const tough = (e: Ent) => { e.hp = e.maxHp = 1e5; return e; };

// ---------- roster and buildings ----------
{
  const w = new World(field, 2, 9, ['A', 'B'], [0, 1], ['ashen', 'us']);
  ok([...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0).map(e => e.kind).sort().join() === 'coyote,raider,raider', 'the Ashen start with two Raiders and a Coyote');
  const mine = Object.values(SIDES.ashen.trains).flat(), rest = (['us', 'china'] as Side[]).flatMap(s => Object.values(SIDES[s].trains).flat());
  ok(mine.length === 11 && !mine.some(k => rest.includes(k)), '11 units, none shared with another side');
  for (const [f, list] of Object.entries(SIDES.ashen.trains)) for (const k of list) if (!UNITS[k] || UNITS[k].from !== f) ok(false, `${k} is trained at ${f}`);
  ok(w.get(w.players[0].hq)!.maxHp === BLDS.hq.hp, 'the Command base is as strong as anyone\'s');
}
{
  const w = fresh(), s0 = w.players[0].supply, u0 = w.players[1].supply;
  step(w, 0, { t: 'build', base: w.players[0].hq, slot: 0, kind: 'garage' }); step(w, 1, { t: 'build', base: w.players[1].hq, slot: 0, kind: 'garage' });
  const [a, u] = [0, 1].map(p => [...w.ents.values()].find(e => e.kind === 'garage' && e.owner === p)!);
  ok(s0 - w.players[0].supply === 160 && u0 - w.players[1].supply === 200, 'a Garage costs the Ashen 160 supply, the US 200');
  step(w, 0, { t: 'cancel', bld: a.id }); ok(w.players[0].supply === s0, 'cancelling gives back exactly what was paid');
  step(w, 0, { t: 'build', base: w.players[0].hq, slot: 0, kind: 'garage' }); idle(w, sec(BLDS.garage.time) + 2);
  const g = [...w.ents.values()].find(e => e.kind === 'garage' && e.owner === 0)!;
  ok(g.built && Math.abs(g.hp - 640) < 1 && u.maxHp === 800, 'and has 640 health instead of 800');
  ok(trainsOf('garage', 'ashen')!.every(k => { step(w, 0, { t: 'train', bld: g.id, kind: k }); const r = g.queue.includes(k); while (g.queue.length) step(w, 0, { t: 'cancel', bld: g.id }); return r; }), 'the Garage trains all six vehicles');
  const s1 = w.players[0].supply; step(w, 0, { t: 'sell', bld: g.id }); idle(w, RULES.sellTime + 1);
  ok(w.players[0].supply - s1 === 120, 'selling it gives back 75% of 160');
  ok(bldCost('pad', 'ashen').s === 80 && bldCost('pad', 'us').s === 100, 'a Supply pad costs 80');
}

// ---------- traps ----------
{
  const w = fresh(), r = w.spawnUnit('rigger', 0, 1200, 800), near = () => w.traps.filter(t => t.owner === 0);
  step(w, 0, { t: 'ability', ids: [r.id] });
  ok(near().length === 1 && r.abilCd > sec(14), 'a Rigger sets a trap, then has to wait 15 s');
  step(w, 0, { t: 'move', ids: [r.id], x: 1200, y: 1000 }); idle(w, sec(4));
  idle(w, sec(12)); ok(near().length === 2, 'left idle in the field, it sets the next one by itself');
  const mate = w.spawnUnit('raider', 0, 1200, 800); idle(w, 5); ok(near().length === 2, 'its own side walks over traps safely'); w.removeEnt(mate, false); w.removeEnt(r, false);
  const g = tough(w.spawnUnit('rifle', 1, 1120, 800)); g.cd = 1e6; ok(!w.foundBy(near()[0], 1), 'the enemy does not know about it');
  step(w, 1, { t: 'move', ids: [g.id], x: 1280, y: 800 }); idle(w, sec(2));
  ok(near().length === 1 && Math.abs(1e5 - g.hp - TRAP.dmg) < 0.01, 'an enemy squad sets it off and is hurt');
  w.removeEnt(g, false);
  const air = tough(w.spawnUnit('gunship', 1, 1200, 1000)); air.cd = 1e6; idle(w, 5); ok(near().length === 1, 'aircraft do not'); w.removeEnt(air, false);
  const eng = w.spawnUnit('engineer', 1, 1100, 1000); step(w, 1, { t: 'move', ids: [eng.id], x: 1300, y: 1000 }); idle(w, sec(2));
  ok(near().length === 0 && eng.hp === eng.maxHp, 'an Engineer defuses it unhurt');
}
{
  const w = fresh(), r = w.spawnUnit('rigger', 0, 1000, 700);
  for (let i = 0; i < TRAP.max + 2; i++) { r.x = 1000 + i * 100; r.abilCd = 0; step(w, 0, { t: 'ability', ids: [r.id] }); }
  ok(w.traps.length === TRAP.max && w.traps[0].x > 1150, `never more than ${TRAP.max}: the oldest goes`);
  r.abilCd = 0; step(w, 0, { t: 'ability', ids: [r.id] }); ok(w.traps.length === TRAP.max && r.abilCd === 0 && w.events.some(e => e.t === 'trap' && e.kind === 'close'), 'not two on the same spot');
  w.removeEnt(r, false);
  const t = w.traps[2], sc = w.spawnUnit('scout', 1, t.x, t.y - 140); sc.cd = 1e6; idle(w, HIDDEN.every + 1); ok(w.foundBy(t, 1), 'a Scout finds a trap 140 px away');
  w.removeEnt(sc, false); const rf = w.spawnUnit('rifle', 1, t.x, t.y - 140); idle(w, HIDDEN.every + 1); ok(!w.foundBy(t, 1), 'a Rifle squad does not');
  w.powerSplash(1, t.x, t.y, 50, 10); ok(!w.traps.includes(t), 'an enemy explosion clears it'); w.removeEnt(rf, false);
  w.zones.push({ id: 99, kind: 'flare', owner: 1, x: w.traps[3].x, y: w.traps[3].y, r: 420, dx: 0, dy: 0, start: w.tick, end: w.tick + 100, n: 0 }); idle(w, HIDDEN.every + 1);
  ok(w.foundBy(w.traps[3], 1), 'a Recon flare shows traps');
}
{ // squads of four or more are hurt more
  const w = fresh(['ashen', 'china']), a = tough(w.spawnUnit('guard', 1, 1000, 800)), b = tough(w.spawnUnit('lance', 1, 1040, 800)); a.cd = b.cd = 1e6;
  w.trapBlast(0, 1020, 800, 60); ok(Math.abs((1e5 - a.hp) / (1e5 - b.hp) - 1.3) < 0.001, 'a trap hurts a Guard squad 30% more than a Lance team');
}
{ // on a mast
  const w = fresh(), m = [...w.ents.values()].find(e => e.type === 'tower')!; m.owner = 0; m.capProg = RULES.captureTicks;
  const r = w.spawnUnit('rigger', 0, 1600, 1230); step(w, 0, { t: 'ability', ids: [r.id] }); w.removeEnt(r, false);
  ok(w.traps[0]?.mast === m.id, 'beside its own mast a Rigger traps the mast');
  const g = tough(w.spawnUnit('rifle', 1, 1600, 1150)); idle(w, sec(5)); ok(g.hp === 1e5 && w.traps.length === 1, 'it waits while the enemy works on the mast');
  idle(w, sec(12)); ok(m.owner !== 0 && g.hp < 1e5 && !w.traps.length, 'and goes off when the mast falls');
}
{ // in a crate
  const w = fresh(), c = w.newEnt('crate', 'crate', -1, 1200, 800, 1, 10); c.value = 100;
  const r = w.spawnUnit('rigger', 0, 1200, 870); step(w, 0, { t: 'ability', ids: [r.id] }); ok(c.rig === 0 && !w.traps.length, 'by a supply crate it rigs the crate');
  w.removeEnt(r, false); const g = tough(w.spawnUnit('rifle', 1, 1200, 700)); g.cd = 1e6; const s = w.players[1].supply;
  step(w, 1, { t: 'move', ids: [g.id], x: 1200, y: 800 }); idle(w, sec(2)); ok(!w.get(c.id) && g.hp < 1e5 && w.players[1].supply === s, 'an enemy who takes it gets the bomb and no supply');
  const c2 = w.newEnt('crate', 'crate', -1, 1500, 800, 1, 10); c2.value = 100; c2.rig = 0; w.spawnUnit('raider', 0, 1500, 800); w.removeEnt(g, false); const s0 = w.players[0].supply; idle(w, 2);
  ok(w.players[0].supply === s0 + 100, 'its own side can still open it');
  const c3 = w.newEnt('crate', 'crate', -1, 2000, 800, 1, 10); c3.value = 100; c3.rig = 0; const e = w.spawnUnit('engineer', 1, 2000, 800); idle(w, 2); ok(w.players[1].supply === s + 100 && e.hp === e.maxHp, 'an Engineer opens it safely');
}

// ---------- disguise ----------
{
  const w = fresh(), s = w.spawnUnit('saboteur', 0, 1200, 800), g = w.spawnUnit('rifle', 1, 1320, 800);
  idle(w, sec(3)); ok(w.canSee(1, s) && w.disguisedTo(s, 1) && s.hp === s.maxHp, 'enemy guns ignore Saboteurs in disguise, though they can be seen');
  step(w, 1, { t: 'attack', ids: [g.id], target: s.id }); idle(w, 10); ok(s.hp === s.maxHp && g.order.t !== 'attack', 'and cannot be ordered to shoot them');
  step(w, 0, { t: 'move', ids: [s.id], x: 1280, y: 800 }); idle(w, sec(3)); ok(s.hp < s.maxHp, 'up close they are found out and shot');
}
{
  const w = fresh(), s = tough(w.spawnUnit('saboteur', 0, 1200, 800)), g = w.spawnUnit('rifle', 1, 1200, 1100); idle(w, 5);
  w.hurt(s, 5, g); ok(!w.disguisedTo(s, 1), 'a hit blows the disguise'); idle(w, DISGUISE.back + 1); ok(w.disguisedTo(s, 1), 'left alone for 8 s, they are in disguise again');
  const sc = w.spawnUnit('scout', 1, 1200, 660); sc.cd = 1e6; idle(w, HIDDEN.every + 1); ok(!w.disguisedTo(s, 1), 'a Scout sees through it from 140 px'); w.removeEnt(sc, false); w.removeEnt(g, false);
  const b = w.spawnBld('pad', 1, 1700, 800, 0, -1, true); idle(w, DISGUISE.back + 1); step(w, 0, { t: 'attack', ids: [s.id], target: b.id });
  let shown = false; for (let i = 0; i < sec(12) && b.owner !== 0; i++) { w.step([]); if (w.get(s.id) && s.revealT > 0) shown = true; }
  ok(b.owner === 0 && shown && !w.get(s.id), 'they capture a building, showing themselves as they reach it');
}

// ---------- the Mole ----------
{
  const w = fresh(), m = w.spawnUnit('mole', 0, 900, 800), g = w.spawnUnit('rifle', 1, 1250, 900), r = [0, 1, 2, 3].map(i => w.spawnUnit('raider', 0, 870 + i * 14, 850));
  tough(m); g.cd = 0; w.updateSight(); idle(w, 2); step(w, 0, { t: 'load', ids: r.map(u => u.id), apc: m.id }); idle(w, sec(4)); ok(m.cargo.length === 3, 'the Mole takes three squads');
  w.removeEnt(r.find(u => w.get(u.id))!, false);
  ok(!w.concealed(m, 1), 'standing still it is above ground'); step(w, 0, { t: 'move', ids: [m.id], x: 1600, y: 800 }); m.hp = m.maxHp; let hid = false, shot = 0;
  for (let i = 0; i < sec(7); i++) { w.step([]); if (i > 15 && w.underground(m) && !w.canSee(1, m)) hid = true; shot += w.events.filter(e => e.t === 'shot' && e.kind === 'mole').length; }
  ok(hid && m.hp === m.maxHp && !shot, 'on the move it is hidden, is not shot at and does not shoot');
  step(w, 0, { t: 'move', ids: [m.id], x: 1300, y: 860 }); idle(w, sec(5)); w.updateSight(); ok(!w.concealed(m, 1) && m.hp < m.maxHp, 'it comes up where it stops, and can be shot');
  step(w, 0, { t: 'ability', ids: [m.id] }); ok(m.cargo.length === 0, 'and lets everyone out');
}

// ---------- bomb car and Hauler ----------
{
  const w = fresh(), c = w.spawnUnit('rattler', 0, 1000, 800), a = tough(w.spawnUnit('rifle', 1, 1300, 800)), b = tough(w.spawnUnit('rifle', 1, 1340, 830)); a.cd = b.cd = 1e6;
  step(w, 0, { t: 'attack', ids: [c.id], target: a.id }); idle(w, sec(5));
  const full = 1e5 - a.hp; ok(!w.get(c.id) && full > 200 && b.hp < 1e5, 'the Rattler drives in, blows up once and is gone');
  const d = w.spawnUnit('rattler', 0, a.x + 40, a.y); a.hp = 1e5; w.hurt(d, 1e4, null, 1); idle(w, 1); ok(Math.abs((1e5 - a.hp) / full - BOMB.early) < 0.01, 'shot early, it goes off at 40%');
  const e = w.spawnUnit('rattler', 0, a.x + 40, a.y); a.hp = 1e5; step(w, 0, { t: 'ability', ids: [e.id] }); ok(Math.abs(1e5 - a.hp - full) < 0.01 && !w.get(e.id), 'Detonate sets it off on the spot at full strength');
}
{
  const w = fresh(), h = w.spawnUnit('hauler', 0, 1200, 800), foe = tough(w.spawnUnit('tank', 1, 1300, 800)), own = tough(w.spawnUnit('coyote', 0, 1100, 800)); foe.cd = own.cd = 1e6;
  w.hurt(h, 1e6, null, 1); idle(w, 1); ok(!w.get(h.id) && w.fuses.length === 1 && foe.hp === 1e5, 'a destroyed Hauler does not blow up at once');
  idle(w, BOMB.hauler.fuse - 3); ok(foe.hp === 1e5, 'there is time to run'); idle(w, 4); ok(1e5 - foe.hp === BOMB.hauler.dmg && 1e5 - own.hp === BOMB.hauler.dmg && !w.fuses.length, '4 s later it hurts both sides alike');
}

// ---------- relay ----------
{
  ok(JSON.stringify(RELAY_SIDES) === JSON.stringify(SIDE_KEYS) && sideOf('ashen') === 'ashen', 'the relay and the game know the side');
  const r: any = checkStart({ players: [{ pid: 0, name: 'A', peer: 1, team: 0, color: 0, side: 'ashen' }, { pid: 1, ai: 'normal', team: 1, color: 1, side: 'ashen' }], delay: 4, mode: 'ffa', speed: 'normal', map: 'random', win: 'destroy', weather: 'random' }, [1], 1);
  ok(r.cfg?.players.every((p: any) => p.side === 'ashen'), 'and it survives the relay\'s start check');
}

// ---------- same match twice ----------
for (const sides of (process.argv[2] === 'quick' ? [] : [['ashen', 'us'], ['china', 'ashen'], ['ashen', 'ashen']]) as Side[][]) {
  const run = () => {
    const w = new World(mapFor(2, 'ffa', 'fault-line'), 2, 77, ['A', 'B'], [0, 1], sides), ais = [new AI(0, 'hard', 5), new AI(1, 'hard', 6)], pend: Cmd[] = [], seen = new Set<string>(); let bad = 0, traps = 0;
    for (let t = 0; t < sec(60) * 12 && w.winTeam < 0; t++) {
      for (const a of ais) for (const c of a.update(w)) { if (!validCommand(c)) bad++; pend.push({ tick: w.tick + 3, player: a.me, c }); }
      const now = pend.filter(c => c.tick === w.tick); w.step(now);
      traps += w.events.filter(e => e.t === 'trap' && e.kind === 'sprung').length;
      if (t % 100 === 0) for (const e of w.ents.values()) if (e.type === 'unit') seen.add(e.owner + e.kind);
    }
    return { h: w.hash(), t: w.tick, seen, bad, traps };
  };
  const a = run(), b = run();
  ok(a.h === b.h && a.t === b.t && !a.bad, `${sides.join(' v ')}: the same match twice, no refused orders (${(a.t / sec(60)).toFixed(1)} min, ${a.traps} traps sprung)`);
  ok([...a.seen].every(s => Object.values(SIDES[sides[+s[0]]].trains).flat().includes(s.slice(1))), 'each side only ever fields its own units');
}
console.log(fails ? `\n${fails} FAILED` : '\nall Ashen checks passed'); process.exit(fails ? 1 : 0);
