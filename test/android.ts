// The Recast: roster, slow self-repair, falling to pieces and coming back, the Relay, the Mule, special moves, missiles,
// relay rules, and full matches that run the same twice.
// Run: npm run androidtest
import { World, Command, Cmd, Ent, SimEvent } from '../src/sim';
import { MapDef, mapFor } from '../src/map';
import { AI } from '../src/ai';
import { UNITS, SIDES, SIDE_KEYS, Side, sec, sideOf, ANDROID, TICK_HZ } from '../src/data';
import { validCommand } from '../src/lockstep';
import { checkStart, SIDES as RELAY_SIDES } from '../server/room';
import { MODELS } from '../src/models-data';
import { existsSync } from 'fs';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const near = (a: number, b: number, e = 0.01) => Math.abs(a - b) <= e;
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [{ x: 1600, y: 1200, value: 1 }], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh(sides: Side[] = ['android', 'us']) {
  const w = new World(field, 2, 9, ['A', 'B'], [0, 1], sides); w.sandbox = true; w.incomeMul = [0, 0];
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  for (const p of w.players) { p.supply = 5000; p.power = 3000; p.tier = 3; }
  return w;
}
const calm = (e: Ent) => { e.cd = 1e6; return e; };
const tough = (e: Ent) => { e.hp = e.maxHp = 1e5; return calm(e); };
const press = (w: World, u: Ent) => { step(w, u.owner, { t: 'ability', ids: [u.id] }); return w.events.slice() as SimEvent[]; };
const smash = (w: World, u: Ent) => w.hurt(u, 1e4, null, 1);
const all = Object.values(SIDES.android.trains).flat();

// ---------- roster ----------
{
  const w = new World(field, 2, 9, ['A', 'B'], [0, 1], ['android', 'us']);
  ok([...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0).map(e => e.kind).sort().join() === 'picket,picket,roller', 'the Recast start with two squads of Pickets and a Roller');
  const rest = SIDE_KEYS.filter(s => s !== 'android').flatMap(s => Object.values(SIDES[s].trains).flat());
  ok(all.length === 11 && !all.some(k => rest.includes(k)) && all.every(k => UNITS[k].android), '11 units, none shared with another side');
  for (const [f, list] of Object.entries(SIDES.android.trains)) for (const k of list) if (!UNITS[k] || UNITS[k].from !== f) ok(false, `${k} is trained at ${f}`);
  { const us = Object.values(UNITS).filter(u => !u.base || u.base === u.key); ok(new Set(us.map(u => u.short)).size === us.length, 'every unit has its own short name'); }
  const back = all.filter(k => UNITS[k].cls !== 'air' && !UNITS[k].unique);
  ok(back.length === 9 && back.every(k => MODELS[k].brk && existsSync(`art/${k}_broken.webp`) && existsSync(`art/${k}_top_broken.webp`)), 'every unit that comes back has pictures of its pieces, for both views');
  ok(['hq', 'outpost', 'pad', 'barracks', 'garage', 'airpad', 'turret', 'gen'].every(b => MODELS['an_' + b]), 'every building has their own look');
}

// ---------- self-repair ----------
{
  const w = fresh(), a = calm(w.spawnUnit('anvil', 0, 1000, 800)), us = calm(w.spawnUnit('tank', 1, 2000, 300)); idle(w, 5);
  w.hurt(a, 200, null, 1); w.hurt(us, 200, null, 0); const hp = a.hp, uh = us.hp;
  idle(w, ANDROID.delay - 1); ok(a.hp === hp, 'hit lately, it does not repair');
  idle(w, sec(5) + 1); ok(near(a.hp - hp, a.maxHp * ANDROID.rate * 5, a.maxHp * ANDROID.rate * 0.2), `then ${ANDROID.rate * 100}% of full health a second`);
  ok(us.hp === uh, 'other sides do not');
  const p = calm(w.spawnUnit('picket', 0, 1000, 400)); w.hurt(p, p.maxHp * 0.7, null, 1); ok(p.men === 1, 'a squad loses androids as it is hit');
  idle(w, sec(90)); ok(p.men === 3 && near(p.hp, p.maxHp), 'and they return when it repairs, all the way');
}

// ---------- pieces ----------
{
  const w = fresh(), p = calm(w.spawnUnit('picket', 0, 1000, 800)), a = calm(w.spawnUnit('anvil', 0, 1200, 800));
  smash(w, p); ok(w.get(p.id) === p && p.broken === ANDROID.inf && near(p.hp, p.maxHp * ANDROID.pieces) && w.events.some(e => e.t === 'broken'), 'at zero health it falls to pieces instead of dying');
  smash(w, a); ok(a.broken === ANDROID.veh, 'vehicles too, for longer');
  step(w, 0, { t: 'move', ids: [p.id], x: 1500, y: 800 }); idle(w, 20); ok(p.x === 1000 && p.order.t === 'idle', 'pieces take no orders');
  const left = p.broken; idle(w, left - 1); ok(p.broken === 1, 'they lie there for the whole time'); idle(w, 1);
  ok(!p.broken && near(p.hp, p.maxHp * ANDROID.back, 0.1) && p.men === 3 && w.events.some(e => e.t === 'rebuilt'), 'then stand up, the whole squad, at a third of its health');
  smash(w, p); ok(p.broken > 0, 'any number of times');
  const n = w.players[0].stats.lost, pop = w.players[0].pop; w.hurt(p, p.maxHp * ANDROID.pieces + 1, null, 1); idle(w, 1);
  ok(!w.get(p.id) && w.players[0].stats.lost === n + 1 && w.players[0].pop === pop - UNITS.picket.pop, 'finished off, it is gone for good');
  const hp = a.hp; w.hurt(a, 10, null, 1, true); ok(near(hp - a.hp, 10 * ANDROID.blast), 'explosions hurt pieces more');
}
{
  const w = fresh(), k = calm(w.spawnUnit('kite', 0, 1000, 800)), g = calm(w.spawnUnit('paragon', 0, 1200, 800)); smash(w, k); smash(w, g); idle(w, 1);
  ok(!w.get(k.id) && !w.get(g.id), 'the Kite and the Paragon do not come back');
  const m = calm(w.spawnUnit('mule', 0, 1000, 800)), p = calm(w.spawnUnit('picket', 0, 1030, 800)); step(w, 0, { t: 'load', ids: [p.id], apc: m.id }); idle(w, sec(3));
  ok(m.cargo.length === 1, 'a squad climbs on a Mule'); w.hurt(m.cargo[0], 100, null, 1); const h = m.cargo[0].hp;
  idle(w, TICK_HZ); ok(near(m.cargo[0]?.hp - h, p.maxHp * ANDROID.inside, 1), `and repairs ${ANDROID.inside * 100}% a second there, at once`);
  smash(w, m); idle(w, 1); const out = [...w.ents.values()].find(e => e.kind === 'picket'); ok(m.broken > 0 && !m.cargo.length && !!out && out.hp > 0, 'a Mule that falls apart throws its squad out');
}
{ // who gets shot first
  const w = fresh(), a = w.spawnUnit('anvil', 0, 1000, 800), b = tough(w.spawnUnit('anvil', 0, 1130, 800)), t = w.spawnUnit('tank', 1, 900, 800); calm(a); smash(w, a); b.hp = 1e5;
  const hp = a.hp; idle(w, sec(4)); ok(b.hp < 1e5 && a.hp === hp, 'enemies shoot a unit that still stands before the nearer pieces');
  b.x = 2800; b.y = 200; idle(w, sec(5)); ok(a.hp < hp || !w.get(a.id), 'and the pieces when nothing else is in range'); void t;
  const w2 = fresh(), c = calm(w2.spawnUnit('anvil', 0, 1000, 800)), t2 = w2.spawnUnit('tank', 1, 850, 800), s = tough(w2.spawnUnit('picket', 0, 950, 800)); smash(w2, c);
  step(w2, 1, { t: 'attack', ids: [t2.id], target: c.id }); let first = true; for (let i = 0; i < sec(12) && w2.get(c.id); i++) { w2.step([]); if (s.hp < 1e5) first = false; } ok(!w2.get(c.id) && first, 'an order to finish them off is obeyed');
}

{ // an Elder gets no life out of them
  const w = new World(field, 2, 9, ['A', 'B'], [0, 1], ['android', 'elders']), p = calm(w.spawnUnit('picket', 0, 1000, 800)), t = calm(w.spawnUnit('elders_trooper', 1, 1080, 800)); t.hp = 40; w.hurt(p, 50, t);
  ok(t.hp === 40, 'the Elders cannot drain life from androids'); ok(!!SIDES.android.skill, 'their skill is named in the menu and the guide');
}

// ---------- the Relay ----------
{
  const w = fresh(), r = calm(w.spawnUnit('relay', 0, 1000, 800)), p = calm(w.spawnUnit('picket', 0, 1100, 800)), far = calm(w.spawnUnit('picket', 0, 1000 + UNITS.relay.relay! + 60, 800));
  smash(w, p); smash(w, far); idle(w, 40); ok(p.broken === ANDROID.inf - 40 * ANDROID.relay && far.broken === ANDROID.inf - 40, 'pieces near a Relay come back in half the time');
  press(w, r); const b = far.broken; idle(w, 10); ok(far.broken === b - 10 * ANDROID.relay, 'Boost widens its circle');
}

// ---------- special moves ----------
{
  const w = fresh(), m = calm(w.spawnUnit('mender', 0, 1000, 800)), p = calm(w.spawnUnit('picket', 0, 1080, 800)), a = calm(w.spawnUnit('anvil', 0, 1140, 800));
  press(w, m); ok(m.abilCd === 0, 'Rebuild with nothing broken is not wasted');
  smash(w, p); smash(w, a); press(w, m); ok(!a.broken && p.broken > 0 && m.abilCd > 0, 'Rebuild stands up the dearest broken unit at once');
}
{
  const w = fresh(), c = calm(w.spawnUnit('cipher', 0, 1000, 800)), t = tough(w.spawnUnit('tank', 1, 1120, 800)), pop = [w.players[0].pop, w.players[1].pop].join();
  w.updateSight(); press(w, c); ok(t.owner === 0 && t.jackOf === 1 && c.abilCd > 0, 'Override takes over an enemy vehicle');
  step(w, 1, { t: 'move', ids: [t.id], x: 2000, y: 800 }); ok(t.order.t === 'idle', 'its owner cannot order it'); step(w, 0, { t: 'move', ids: [t.id], x: 1000, y: 1000 }); ok(t.order.t === 'move', 'the Cipher\'s side can');
  idle(w, ANDROID.overrideT); ok(t.owner === 1 && t.jackT === 0 && t.jackOf === -1, `after ${ANDROID.overrideT / TICK_HZ} s it goes back`); ok([w.players[0].pop, w.players[1].pop].join() === pop, 'and the troop counts are as before');
  t.x = c.x + 100; t.y = c.y; c.abilCd = 0; w.updateSight(); press(w, c); const v = w.players[1].stats.lost; w.hurt(t, 1e6, null, 1); idle(w, 1); ok(w.players[1].stats.lost === v + 1 && !w.get(t.id), 'lost while taken over, it is its owner\'s loss');
  const g = tough(w.spawnUnit('warden', 1, c.x + 100, c.y)); c.abilCd = 0; w.updateSight(); press(w, c); ok(g.owner === 1 && c.abilCd === 0, 'never a super unit');
}
{
  const w = fresh(), a = calm(w.spawnUnit('anvil', 0, 1000, 800)); const tk = calm(w.spawnUnit('tank', 1, 1000, 1000)), full = w.damageFrom(tk, a); press(w, a); ok(near(w.damageFrom(tk, a), full / 2), 'Lock down halves damage');
  step(w, 0, { t: 'move', ids: [a.id], x: 1600, y: 800 }); idle(w, 20); ok(near(a.x, 1000, 1), 'and it stands still'); idle(w, sec(8)); ok(a.x > 1050, 'until it ends');
  const k = calm(w.spawnUnit('kite', 0, 1000, 400)), t = tough(w.spawnUnit('tank', 1, 1100, 400)), r = tough(w.spawnUnit('rifle', 1, 1100, 440)); w.fire(k, t); w.fire(k, r); ok(t.slowT === ANDROID.slowT && !r.slowT, 'a Kite slows vehicles, not soldiers');
}
{
  const w = fresh(), q = calm(w.spawnUnit('quiver', 0, 1000, 800)), e = [0, 1, 2, 3, 4].map(i => tough(w.spawnUnit('rifle', 1, 1200, 600 + i * 90))); w.fire(q, e[2]);
  ok(e.filter(x => x.hp < 1e5).length === UNITS.quiver.missiles, 'the Quiver\'s missiles each pick their own target');
}

// ---------- relay ----------
{
  ok(JSON.stringify(RELAY_SIDES) === JSON.stringify(SIDE_KEYS) && sideOf('android') === 'android', 'the relay and the game know the side');
  const r: any = checkStart({ players: [{ pid: 0, name: 'A', peer: 1, team: 0, color: 0, side: 'android' }, { pid: 1, ai: 'normal', team: 1, color: 1, side: 'android' }], delay: 4, mode: 'ffa', speed: 'normal', map: 'random', win: 'destroy', weather: 'random' }, [1], 1);
  ok(r.cfg?.players.every((p: any) => p.side === 'android'), 'and it survives the relay\'s start check');
}

// ---------- same match twice ----------
let fell = 0, back = 0; // over all the matches: in a single lost one the enemy may finish every one of them off
for (const sides of (process.argv[2] === 'quick' ? [] : [['android', 'us'], ['china', 'android'], ['android', 'ashen'], ['veil', 'android'], ['android', 'android']]) as Side[][]) {
  const run = () => {
    const w = new World(mapFor(2, 'ffa', 'fault-line'), 2, 77, ['A', 'B'], [0, 1], sides), ais = [new AI(0, 'hard', 5), new AI(1, 'hard', 6)], pend: Cmd[] = [], seen = new Set<string>(), got: Record<string, number> = {}; let bad = 0;
    for (let t = 0; t < sec(60) * 12 && w.winTeam < 0; t++) {
      for (const a of ais) for (const c of a.update(w)) { if (!validCommand(c)) bad++; pend.push({ tick: w.tick + 3, player: a.me, c }); }
      w.step(pend.filter(c => c.tick === w.tick)); for (const e of w.events) if (e.t === 'broken' || e.t === 'rebuilt' || e.t === 'override') got[e.t] = (got[e.t] || 0) + 1;
      if (t % 100 === 0) { const pop = w.players.map(() => 0); for (const e of w.ents.values()) { if (e.type === 'unit') { if (!e.jackT) seen.add(e.owner + e.kind); if (e.broken && !UNITS[e.kind].android) bad++; for (const x of [e, ...e.cargo]) pop[e.jackT ? e.jackOf : e.owner] += UNITS[x.kind].pop; } if (!(e.hp > -1e9)) bad++; } w.players.forEach((p, i) => { if (p.alive && p.pop < pop[i] - 0.01) bad++; }); }
    }
    return { h: w.hash(), t: w.tick, seen, bad, got };
  };
  const a = run(), b = run();
  ok(a.h === b.h && a.t === b.t && !a.bad, `${sides.join(' v ')}: the same match twice, no refused orders, troop counts right (${a.bad} bad, ${(a.t / sec(60)).toFixed(1)} min, ${JSON.stringify(a.got)}, ${[...a.seen].filter(s => sides[+s[0]] === 'android').map(s => s.slice(1)).join(' ')})`);
  fell += a.got.broken || 0; back += a.got.rebuilt || 0;
  ok([...a.seen].every(s => Object.values(SIDES[sides[+s[0]]].trains).flat().includes(s.slice(1))), 'each side only ever fields its own units');
}
if (process.argv[2] !== 'quick') ok(fell > 100 && back > 30, `androids fell apart ${fell} times in these matches and came back ${back} times`);
console.log(fails ? `\n${fails} FAILED` : '\nall Recast checks passed'); process.exit(fails ? 1 : 0);
