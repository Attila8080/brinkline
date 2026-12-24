// China: roster per side, bigger population cap, trenches, Ox (5 seats), Tortoise (passengers fire out), Sapper captures,
// captured factories, crates, relay rules, and a full China match that runs the same twice.
// Run: npm run chinatest
import { World, Command, Cmd } from '../src/sim';
import { MapDef, mapFor } from '../src/map';
import { AI } from '../src/ai';
import { BLDS, UNITS, SIDES, SIDE_KEYS, TRENCH, RULES, RANKS, Side, sec, sideOf, trainsOf } from '../src/data';
import { validCommand } from '../src/lockstep';
import { emptyLobby, seatPeer, buildMatch } from '../src/net';
import { checkStart, SIDES as RELAY_SIDES } from '../server/room';
import { quickStartCfg } from '../server/quick';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh(sides: Side[] = ['china', 'us']) {
  const w = new World(field, 2, 9, ['A', 'B'], [0, 1], sides); w.sandbox = true; w.incomeMul = [0, 0];
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  for (const p of w.players) { p.supply = 5000; p.power = 3000; p.tier = 3; }
  return w;
}

// ---------- roster ----------
{
  const w = new World(field, 2, 9, ['A', 'B'], [0, 1], ['china', 'us']);
  const kinds = (p: number) => [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === p).map(e => e.kind).sort().join(',');
  ok(kinds(0) === 'guard,runner,runner', 'China starts with a Guard squad and two Runners');
  ok(kinds(1) === 'rifle,rifle,scout', 'the US still starts with two Rifle squads and a Scout');
  ok(w.players[0].popCap === 70 && w.players[1].popCap === RULES.popCap, `population: China 70, US ${RULES.popCap}`);
  ok(w.rankBonus(0) === 0.1 && w.rankBonus(1) === RANKS.bonus, 'Chinese veterans gain less per rank');
  for (const s of SIDE_KEYS) for (const [f, list] of Object.entries(SIDES[s].trains)) for (const k of list) if (!UNITS[k] || UNITS[k].from !== f) ok(false, `${s}: ${k} is trained at ${f}`);
  const cn = Object.values(SIDES.china.trains).flat(), us = Object.values(SIDES.us.trains).flat();
  ok(cn.length === 11 && us.length === 11 && !cn.some(k => us.includes(k)), '11 units each, none shared');
  ok(new World(field, 2, 9, ['A', 'B']).players.every(p => p.side === 'us'), 'no side given: US');
}
{
  const w = fresh(), hq = w.get(w.players[0].hq)!;
  const mk = (kind: string, owner: number, slot: number) => { const h = w.get(w.players[owner].hq)!, p = w.slotPos(h, slot), b = w.spawnBld(kind, owner, p.x, p.y, h.id, slot, true); h.slots[slot] = b.id; return b; };
  const bar = mk('barracks', 0, 0), gar = mk('garage', 0, 1), air = mk('airpad', 0, 2), ub = mk('barracks', 1, 0);
  const tries = (b: any, owner: number, k: string) => { step(w, owner, { t: 'train', bld: b.id, kind: k }); const r = b.queue.includes(k); while (b.queue.length) step(w, owner, { t: 'cancel', bld: b.id }); return r; };
  ok([['barracks', bar], ['garage', gar], ['airpad', air]].every(([k, b]) => trainsOf(k as string, 'china')!.every(u => tries(b, 0, u))), 'China can train all of its units');
  ok(!['rifle', 'rocket', 'sniper', 'engineer'].some(k => tries(bar, 0, k)) && !['tank', 'scout', 'warden'].some(k => tries(gar, 0, k)) && !['gunship', 'carrier'].some(k => tries(air, 0, k)), 'and none of the US ones');
  ok(!tries(ub, 1, 'guard') && tries(ub, 1, 'rifle'), 'the US cannot train Guards');
  step(w, 0, { t: 'research', base: bar.id, kind: 'camo' }); ok(!w.players[0].camoProg && !w.players[0].camo, 'no sniper camouflage research for China');
  // Sappers take a US Barracks: it then trains Chinese units
  const s = w.spawnUnit('sapper', 0, ub.x - 60, ub.y); w.removeEnt([...w.ents.values()].find(e => e.kind === 'x') || w.spawnUnit('runner', 0, 1500, 800), false);
  step(w, 0, { t: 'attack', ids: [s.id], target: ub.id });
  for (let i = 0; i < sec(12) && ub.owner !== 0; i++) w.step([]);
  ok(ub.owner === 0 && !w.get(s.id), 'Sappers capture a building and are used up');
  ok(tries(ub, 0, 'guard') && !tries(ub, 0, 'rifle'), 'a captured US Barracks trains Guards, not Rifle squads');
  ok(!!hq, 'base stands');
}

// ---------- trenches ----------
{
  const w = fresh(), pl = w.players[0], s = w.spawnUnit('sapper', 0, 1200, 800), s0 = pl.supply;
  ok(validCommand({ t: 'bunker', apc: s.id, x: 1300, y: 800 }), 'the order passes the online validator');
  step(w, 0, { t: 'bunker', apc: s.id, x: 1300, y: 800 }); idle(w, sec(BLDS.trench.time + 6));
  const t = [...w.ents.values()].find(e => e.kind === 'trench')!;
  ok(!!t && t.built && pl.supply === s0 - BLDS.trench.s, `Sappers dig a trench for ${BLDS.trench.s} supply`);
  ok(![...w.ents.values()].some(e => e.kind === 'bunker'), 'and not a bunker');
  const g = [0, 1, 2].map(i => w.spawnUnit('guard', 0, 1260 + i * 20, 860)), hp = g[0].hp;
  step(w, 0, { t: 'load', ids: g.map(u => u.id), apc: t.id }); idle(w, sec(5));
  const inside = w.occupants(t);
  ok(inside.length === TRENCH.seats, `${TRENCH.seats} squads fit`);
  ok(Math.abs(inside[0].maxHp - hp * TRENCH.hpMul) < 0.01, 'they get +50% HP inside');
  w.hurt(t, 1e6, null, 1); idle(w, 1);
  ok(inside.every(u => !u.gar && Math.abs(u.maxHp - hp) < 0.01 && u.hp > 0), 'destroyed: they climb out alive with their normal HP');
  for (let i = 0; i < TRENCH.max; i++) w.spawnBld('trench', 0, 600 + i * 120, 1200, 0, -1, true);
  ok(w.bunkerBlock(0, 1500, 700, 0, 'trench') === 'limit' && w.bunkerBlock(0, 1500, 700, 0, 'bunker') === '', `at most ${TRENCH.max} trenches, counted apart from bunkers`);
  const a = w.spawnUnit('guard', 0, 1200, 700); step(w, 0, { t: 'bunker', apc: a.id, x: 1500, y: 700 });
  ok(a.order.t !== 'build', 'other units cannot dig');
}

// ---------- transports ----------
{
  const w = fresh(), ox = w.spawnUnit('ox', 0, 1000, 800), g = Array.from({ length: 6 }, (_, i) => w.spawnUnit('runner', 0, 960 + i * 16, 850));
  step(w, 0, { t: 'load', ids: g.map(u => u.id), apc: ox.id }); idle(w, sec(5));
  ok(ox.cargo.length === 5, 'the Ox carries five squads');
  const foe = w.spawnUnit('rifle', 1, 1080, 800); foe.hp = foe.maxHp = 1e5; idle(w, sec(3));
  const oxOnly = 1e5 - foe.hp; w.removeEnt(foe, false);
  step(w, 0, { t: 'unload', ids: [ox.id] }); idle(w, 2);
  ok(ox.cargo.length === 0 && g.every(u => w.get(u.id)), 'and lets them all out');
  const w2 = fresh(), tt = w2.spawnUnit('tortoise', 0, 1000, 800), gs = [0, 1, 2, 3].map(i => w2.spawnUnit('guard', 0, 960 + i * 20, 870));
  step(w2, 0, { t: 'load', ids: gs.map(u => u.id), apc: tt.id }); idle(w2, sec(6));
  ok(tt.cargo.length === 3, 'the Tortoise carries three');
  w2.removeEnt(gs.find(u => !tt.cargo.includes(u))!, false);
  const air = w2.spawnUnit('gunship', 1, 1060, 800); air.hp = air.maxHp = 1e5; air.cd = 1e6; idle(w2, sec(3));
  ok(air.hp < 1e5, 'its passengers shoot at aircraft, which its own gun cannot reach');
  ok(oxOnly < 200, 'squads inside an Ox do not shoot');
  w2.hurt(tt, 1e7, null, 1); idle(w2, 1);
  ok(gs.filter(u => w2.get(u.id)).length === 3, 'passengers get out when it is destroyed');
}
{ // Porcupine: aircraft only
  const w = fresh(), p = w.spawnUnit('porcupine', 0, 1000, 800), tank = w.spawnUnit('tank', 1, 1100, 800); tank.cd = 1e6; const h = tank.hp;
  idle(w, sec(2)); ok(tank.hp === h && !!w.get(p.id), 'the Porcupine leaves tanks alone');
  const c = w.spawnUnit('carrier', 1, 1150, 800); c.cd = c.dcd = 1e6; idle(w, sec(2)); ok(c.hp < c.maxHp, 'and shoots the Carrier');
}
{ // squads lose soldiers one by one
  const w = fresh(), g = w.spawnUnit('guard', 0, 1000, 800); ok(g.men === 6, 'six men in a Guard squad');
  w.hurt(g, g.maxHp / 2, null, 1); idle(w, 1); ok(g.men === 3, 'half its health gone: three left');
}

// ---------- lobby and relay ----------
{
  ok(JSON.stringify(RELAY_SIDES) === JSON.stringify(SIDE_KEYS), 'relay and game know the same sides');
  ok(sideOf('china') === 'china' && sideOf('__proto__') === 'us' && sideOf(5) === 'us', 'an unknown side becomes US');
  const l = emptyLobby({ id: 1, name: 'Host' }); l.sides = ['china', 'us', 'us', 'us']; seatPeer(l, { id: 2, name: 'Guest' });
  const cfg = buildMatch(l, 1, 5); ok(cfg.players.map(p => p.side).join() === 'china,us,us', 'the lobby passes each seat its side');
  const r: any = checkStart(cfg, [1, 2], 1); ok(r.cfg?.players.map((p: any) => p.side).join() === 'china,us,us', 'the relay keeps valid sides');
  const bad: any = checkStart({ ...cfg, players: cfg.players.map(p => ({ ...p, side: { x: 1 } })) }, [1, 2], 1); ok(bad.cfg.players.every((p: any) => p.side === 'us'), 'and replaces anything else');
  const q = quickStartCfg([{ id: 1, name: 'A', side: 'china' }, { id: 2, name: 'B', side: 'us' }], true, RELAY_SIDES);
  ok(q.players[0].side === 'china' && q.players[1].side === 'us' && q.players.every((p: any) => RELAY_SIDES.includes(p.side)), 'Quick Match keeps your side and gives each AI one');
}

// ---------- same match twice, China on both sides and mixed ----------
for (const sides of [['china', 'us'], ['china', 'china']] as Side[][]) {
  const run = () => {
    const w = new World(mapFor(2, 'ffa', 'fault-line'), 2, 77, ['A', 'B'], [0, 1], sides), ais = [new AI(0, 'hard', 5), new AI(1, 'hard', 6)], pend: Cmd[] = [], seen = new Set<string>(); let bad = 0;
    for (let t = 0; t < sec(60) * 12 && w.winTeam < 0; t++) {
      for (const a of ais) for (const c of a.update(w)) { if (!validCommand(c)) bad++; pend.push({ tick: w.tick + 3, player: a.me, c }); }
      const now = pend.filter(c => c.tick === w.tick); w.step(now);
      if (t % 100 === 0) for (const e of w.ents.values()) if (e.type === 'unit') seen.add(e.owner + e.kind);
    }
    return { h: w.hash(), t: w.tick, seen, bad };
  };
  const a = run(), b = run();
  ok(a.h === b.h && a.t === b.t && !a.bad, `${sides.join(' v ')}: the same match twice, no refused orders`);
  ok([...a.seen].every(s => Object.values(SIDES[sides[+s[0]]].trains).flat().includes(s.slice(1))), 'each side only ever fields its own units');
}
console.log(fails ? `\n${fails} FAILED` : '\nall China checks passed'); process.exit(fails ? 1 : 0);
