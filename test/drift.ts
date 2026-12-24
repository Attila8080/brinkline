// The Drift: roster, shields, the Aegis's dome, hovering over water, dogs that find hidden units, special moves, relay
// rules, and full matches that run the same twice.
// Run: npm run drifttest
import { World, Command, Cmd, Ent, SimEvent } from '../src/sim';
import { MapDef, mapFor } from '../src/map';
import { AI } from '../src/ai';
import { CLAN_SKILL, Clan, UNITS, SIDES, SIDE_KEYS, Side, sec, sideOf, SHIELD, DOME, DRIFT, TICK_HZ, RULES, CLAN_KEYS, clansFor, BLD_SHIELD, BLDS, FACTORY } from '../src/data';
import { validCommand } from '../src/lockstep';
import { checkStart, SIDES as RELAY_SIDES, CLANS as RELAY_CLANS } from '../server/room';
import { quickStartCfg } from '../server/quick';
import { emptyLobby, seatPeer, setSlotSide, buildMatch } from '../src/net';
import { MODELS } from '../src/models-data';
import { VOICE_LINES, SHARED } from '../src/voice-lines';
import { existsSync } from 'fs';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const near = (a: number, b: number, e = 0.01) => Math.abs(a - b) <= e;
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [{ x: 1600, y: 1200, value: 1 }], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh(sides: Side[] = ['drift', 'us'], map = field) {
  const w = new World(map, 2, 9, ['A', 'B'], [0, 1], sides); w.sandbox = true; w.incomeMul = [0, 0];
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  for (const p of w.players) { p.supply = 5000; p.power = 3000; p.tier = 3; }
  return w;
}
const tough = (e: Ent) => { e.hp = e.maxHp = 1e5; e.cd = 1e6; return e; };
const press = (w: World, u: Ent) => { step(w, u.owner, { t: 'ability', ids: [u.id] }); return w.events.slice() as SimEvent[]; };

// ---------- roster ----------
{
  const w = new World(field, 2, 9, ['A', 'B'], [0, 1], ['drift', 'us']);
  ok([...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0).map(e => e.kind).sort().join() === 'hound,skiff,trooper', 'the Drift start with troopers, Hounds and a Skiff');
  const mine = Object.values(SIDES.drift.trains).flat(), rest = SIDE_KEYS.filter(s => s !== 'drift').flatMap(s => Object.values(SIDES[s].trains).flat());
  ok(mine.length === 10 && !mine.some(k => rest.includes(k)), '10 units, none shared with another side');
  for (const [f, list] of Object.entries(SIDES.drift.trains)) for (const k of list) if (!UNITS[k] || UNITS[k].from !== f) ok(false, `${k} is trained at ${f}`);
  ok(new Set(Object.values(UNITS).map(u => u.short)).size === Object.keys(UNITS).length, 'every unit has its own short name');
  ok(SIDES.drift.popCap! < (SIDES.us.popCap ?? RULES.popCap), 'they field fewer troops');
}

// ---------- shields ----------
{
  const w = fresh(), t = w.spawnUnit('trooper', 0, 1000, 800), S = UNITS.trooper.shield!;
  ok(t.sh === S, 'a new unit has a full shield');
  w.hurt(t, 60, null, 1); ok(near(t.sh, S - 60) && t.hp === t.maxHp, 'damage comes off the shield, not the health');
  w.hurt(t, S, null, 1); ok(t.sh === 0 && near(t.maxHp - t.hp, 60) && w.events.some(e => e.t === 'shieldDown'), 'what the shield cannot take carries on to health');
  idle(w, SHIELD.delay - 1); ok(t.sh === 0, 'hit lately, it stays down');
  idle(w, TICK_HZ + 2); ok(near(t.sh, S * SHIELD.rate, S * SHIELD.rate * 0.15), `then it comes back at ${SHIELD.rate * 100}% a second`);
  const hp = t.hp; idle(w, sec(14)); ok(t.sh === S && t.hp === hp, 'all the way, and health does not');
  w.hurt(t, 80, null, 1, true); ok(near(t.sh, S - 40), 'explosions do half damage to it');
  t.sh = 5; press(w, t); ok(t.sh === S && t.abilCd > 0, 'Surge fills it at once');
}

// ---------- buildings: shields, less health ----------
{
  const w = fresh(), D = BLDS.barracks, hq = w.get(w.players[0].hq)!, foe = w.get(w.players[1].hq)!, HP = Math.round(D.hp * 0.7), S = Math.round(D.hp * 0.4);
  ok(hq.maxHp === BLDS.hq.hp * 0.7 && hq.sh === BLDS.hq.hp * 0.4 && foe.maxHp === BLDS.hq.hp && !foe.shMax && !foe.sh, 'the Command base too: 70% health and a shield worth 40%; the other side has neither');
  step(w, 0, { t: 'build', base: hq.id, slot: 0, kind: 'barracks' }); const b = [...w.ents.values()].find(e => e.kind === 'barracks')!;
  ok(!!b && !b.built && b.sh === 0, 'no shield while it goes up');
  idle(w, sec(D.time) + 1); ok(b.built && b.maxHp === HP && near(b.hp, HP) && b.sh === S, 'finished: full health, full shield');
  w.hurt(b, 100, null, 1); ok(near(b.sh, S - 100) && near(b.hp, HP), 'hits come off the shield first');
  w.hurt(b, 100, null, 1, true); ok(near(b.sh, S - 200), 'explosions at full strength');
  w.hurt(b, S, null, 1); ok(b.sh === 0 && near(b.hp, HP - 200) && w.events.some(e => e.t === 'shieldDown' && e.kind === 'barracks'), 'then the rest off its health');
  idle(w, BLD_SHIELD.delay - 1); ok(b.sh === 0, 'hit lately, it stays down');
  idle(w, TICK_HZ + 2); ok(near(b.sh, S * BLD_SHIELD.rate, S * BLD_SHIELD.rate * 0.15), `then it comes back at ${BLD_SHIELD.rate * 100}% a second`);
  const hp = b.hp; idle(w, sec(26)); ok(b.sh === S && b.hp === hp, 'all the way, and health does not');
  step(w, 0, { t: 'upgrade', bld: b.id } as any); idle(w, sec(120)); ok(b.lvl === 2 ? near(b.shMax, S * FACTORY.hpMul) && near(b.sh, b.shMax) : false, 'a factory upgrade strengthens the shield as well');
  w.takeBld(b, 1); w.hurt(b, 50, null, 0); ok(b.owner === 1 && near(b.sh, b.shMax - 50), 'captured, it keeps its shield'); ok(b.maker === 0, 'and the look of the side that built it');
}
{ // new troops are announced with their id, so the light can find them
  const w = fresh(), hq = w.get(w.players[0].hq)!, b = w.spawnBld('barracks', 0, hq.x + 150, hq.y, hq.id, 0, true); hq.slots[0] = b.id;
  step(w, 0, { t: 'train', bld: b.id, kind: 'trooper' } as any); let e: SimEvent | undefined; for (let i = 0; i < sec(60) && !e; i++) { w.step([]); e = w.events.find(v => v.t === 'ready'); }
  ok(!!e && w.get(e.id!)?.kind === 'trooper', 'a finished unit is announced with its id');
}

// ---------- one native skill per clan ----------
{
  const clan = (c?: Clan, foe: Side = 'us') => { const w = new World(field, 2, 9, ['A', 'B'], [0, 1], ['drift', foe], [c, 'elders']); w.sandbox = true; w.incomeMul = [0, 0]; for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false); return w; };
  ok(clan('elders').players[1].clan === undefined, 'only the Drift have a clan');
  // Elders
  const hitBy = (c: Clan | undefined, foe: string, side: Side = 'us', from = 50) => { const w = clan(c, side), t = w.spawnUnit('trooper', 0, 1000, 800), v = w.spawnUnit(foe, 1, 1080, 800); t.hp = from; t.sh = 0; v.maxHp = v.hp = 1000; v.sh = 0; w.events = []; w.hurt(v, 100, t); return { got: t.hp - from, w, t, v }; };
  const D = 100 * CLAN_SKILL.drain;
  ok(near(hitBy('elders', 'rifle', 'us', 40).got, D), 'an Elder heals from the soldiers it hurts');
  { const w = clan('elders'), t = w.spawnUnit('trooper', 0, 1000, 800), v = w.spawnUnit('rifle', 1, 1080, 800); t.sh = 0; w.hurt(t, 80, null, 1); v.hp = v.maxHp = 1e4; w.hurt(v, 5000, t); ok(t.men === 1 && near(t.hp, t.maxHp / 2), 'but never past what the soldiers left can carry: the dead stay dead'); }
  { const r = hitBy('elders', 'rifle', 'us', 40), e = r.w.events.find(x => x.t === 'drain'); ok(!!e && e.id === r.t.id && e.owner === 0, 'and it shows'); }
  ok(near(hitBy('elders', 'hound', 'drift', 40).got, D), 'dogs count as living');
  ok(['tank', 'gunship'].every(k => hitBy('elders', k, 'us', 40).got === 0), 'vehicles and aircraft give nothing');
  ok(hitBy('shards', 'rifle', 'us', 40).got === 0 && hitBy('veil', 'rifle', 'us', 40).got === 0, 'the other clans do not drain');
  { const w = clan('elders', 'drift'), t = w.spawnUnit('trooper', 0, 1000, 800), v = w.spawnUnit('trooper', 1, 1080, 800); t.hp = 40; w.hurt(v, 50, t); ok(t.hp === 40, 'damage a shield soaks up gives nothing'); }
  { const w = clan('elders'), t = w.spawnUnit('trooper', 0, 1000, 800), v = w.spawnUnit('rifle', 1, 1080, 800); t.hp = 40; v.hp = 10; w.hurt(v, 100, t); ok(near(t.hp, 40 + 10 * CLAN_SKILL.drain), 'nor does overkill'); }
  // Shards
  const refill = (c: Clan | undefined, k = 'trooper') => { const w = clan(c), t = w.spawnUnit(k, 0, 1000, 800); w.hurt(t, 1, null, 1); t.sh = 0; let n = 0; while (t.sh < UNITS[k].shield! && n < 2000) { w.step([]); n++; } return n / TICK_HZ; };
  const a = refill(undefined), b = refill('shards'); ok(near(a, 18.5, 0.2) && near(b, 8, 0.2), `an empty shield is full in ${b.toFixed(1)} s for the Shards, ${a.toFixed(1)} s for others`);
  ok(refill('elders') === a && refill('veil') === a, 'only for the Shards'); ok(refill('shards', 'aegis') < refill(undefined, 'aegis'), 'domes too');
  // Veil
  const run = (c: Clan | undefined, k: string) => { const w = clan(c), u = w.spawnUnit(k, 0, 1000, 800); step(w, 0, { t: 'move', ids: [u.id], x: 2200, y: 800 }); const x = u.x; idle(w, 60); return u.x - x; };
  ok(SIDES.drift.trains.barracks.concat('drifter', 'manta', 'strider').every(k => near(run('veil', k) / run('elders', k), CLAN_SKILL.speed, 0.02)), 'every Veil unit moves 10% faster');
}

// ---------- the Aegis ----------
{
  const w = fresh(), g = w.spawnUnit('aegis', 0, 1000, 800), t = w.spawnUnit('trooper', 0, 1060, 800), far = tough(w.spawnUnit('rifle', 1, 1500, 800)), in_ = tough(w.spawnUnit('rifle', 1, 1090, 800));
  const D = UNITS.aegis.shield!, S = UNITS.trooper.shield!; idle(w, 1);
  w.hurt(t, 100, far); ok(near(g.sh, D - 100) && t.sh === S && w.events.some(e => e.t === 'dome'), 'a shot from outside is soaked up by the dome');
  w.hurt(t, 50, in_); ok(near(g.sh, D - 100) && near(t.sh, S - 50), 'an enemy inside the dome shoots past it');
  w.hurt(g, 30, far); ok(near(g.maxHp - g.hp, 30), 'the Aegis itself is not covered');
  g.sh = D; t.sh = S; press(w, g); w.hurt(t, 100, far); ok(near(g.sh, D - 100 * DOME.brace), `braced, the dome takes ${DOME.brace * 100}% of it`); g.buffT = 0;
  g.sh = 20; w.hurt(t, 50, far); ok(g.sh === 0 && near(t.sh, S - 30), 'a dome that breaks lets the rest through');
  idle(w, DOME.delay - 1); ok(g.sh === 0, 'and stays down for a while'); idle(w, sec(14)); ok(g.sh === D, 'then comes back');
}

// ---------- hovering ----------
{
  const wall = (kind?: 'water', look?: 'chasm'): MapDef => ({ ...field, rocks: [{ x: 1500, y: 0, w: 200, h: 1300, kind, look } as any] }); // a gap at the bottom
  const low = (m: MapDef, k: string) => { const w = fresh(['drift', 'us'], m), u = w.spawnUnit(k, 0, 1300, 500); step(w, 0, { t: 'move', ids: [u.id], x: 1900, y: 500 }); let y = 0; for (let i = 0; i < sec(50); i++) { w.step([]); y = Math.max(y, u.y); } return Math.abs(u.x - 1900) < 30 ? y : -1; };
  ok(['skiff', 'drifter', 'aegis', 'needle'].every(k => { const y = low(wall('water'), k); return y > 0 && y < 700; }), 'hover vehicles cross a river in a straight line');
  const y = low(wall(undefined, 'chasm'), 'drifter'); ok(y > 0 && y < 700, 'and a crevasse');
  ok(low(wall('water'), 'strider') > 1300 && low(wall('water'), 'trooper') > 1300 && low(wall('water'), 'tank') > 1300, 'the Strider, troopers and other sides go round');
  ok(low(wall(), 'drifter') > 1300, 'round rock, hover vehicles do too');
  const w = fresh(['drift', 'us'], wall('water')), sk = w.spawnUnit('skiff', 0, 1300, 500), t = w.spawnUnit('trooper', 0, 1300, 540);
  sk.x = 1300; sk.y = 500; step(w, 0, { t: 'load', ids: [t.id], apc: sk.id }); idle(w, sec(3));
  if (sk.cargo.length) { step(w, 0, { t: 'move', ids: [sk.id], x: 1600, y: 500 }); idle(w, sec(3)); sk.x = 1600; press(w, sk); ok(sk.cargo.length === 1, 'nobody gets out over the water'); sk.x = 1850; sk.abilCd = 0; press(w, sk); ok(!sk.cargo.length, 'they do on land'); } else ok(false, 'a squad boards the Skiff');
}

// ---------- Hounds ----------
{
  const w = fresh(['drift', 'ashen']), sab = w.spawnUnit('saboteur', 1, 1200, 800), tr = tough(w.spawnUnit('trooper', 0, 1000, 800));
  idle(w, 2); w.updateSight(); ok(w.disguisedTo(sab, 0), 'a Saboteur fools troopers at 200 px');
  const h = w.spawnUnit('hound', 0, 1010, 800); h.cd = 1e6; idle(w, 12); w.updateSight(); ok(!w.disguisedTo(sab, 0), 'Hounds smell it');
  ok(!w.canHit(UNITS.hound, w.spawnUnit('coyote', 1, 1300, 900)) && !w.canHit(UNITS.hound, [...w.ents.values()].find(e => e.kind === 'hq' && e.owner === 1)!) && w.canHit(UNITS.hound, sab), 'they bite infantry only');
  void tr;
}

// ---------- special moves ----------
{
  const w = fresh(), p = w.spawnUnit('piercer', 0, 1000, 800), tk = tough(w.spawnUnit('tank', 1, 1120, 800)); p.cd = 1e6;
  press(w, p); w.fire(p, tk); ok(tk.stunT === DRIFT.overload && p.buffT === 0, 'Overload: the next hit stops a vehicle for 3 s'); w.fire(p, tk); ok(tk.stunT <= DRIFT.overload, 'once');
  const wd = tough(w.spawnUnit('warden', 1, 1120, 900)); p.abilCd = 0; press(w, p); w.fire(p, wd); ok(wd.stunT === DRIFT.overloadBig, 'a super unit for 1 s');
}
{
  const w = fresh(), b = w.spawnUnit('binder', 0, 1000, 800), a = w.spawnUnit('trooper', 0, 1050, 800), c = w.spawnUnit('drifter', 0, 1100, 800); a.sh = 60; c.sh = 10;
  press(w, b); ok(c.sh === UNITS.drifter.shield && a.sh < 70, 'Recharge fills the shield that is missing most');
}
{
  const w = fresh(), d = w.spawnUnit('drifter', 0, 1000, 800); step(w, 0, { t: 'move', ids: [d.id], x: 1900, y: 800 }); idle(w, 5); const x = d.x;
  const ev = press(w, d); ok(ev.some(e => e.t === 'blink') && d.x - x > DRIFT.blink * 0.9 && near(d.y, 800, 3), 'Blink jumps the way it is going'); idle(w, sec(12)); ok(near(d.x, 1900, 20), 'and it carries on to where it was sent');
  const hq = w.get(w.players[0].hq)!; d.x = hq.x - 150; d.y = hq.y; d.fx = 1; d.fy = 0; d.abilCd = 0; d.order = { t: 'idle' } as any; d.path = []; press(w, d); ok(Math.hypot(d.x - hq.x, d.y - hq.y) >= hq.radius + d.radius - 1, 'never into a building');
}
{
  const w = fresh(), s = w.spawnUnit('strider', 0, 1000, 800), a = tough(w.spawnUnit('rifle', 1, 1120, 800)), b = tough(w.spawnUnit('rifle', 1, 1270, 805)), off = tough(w.spawnUnit('rifle', 1, 1150, 900)); s.cd = 1e6;
  press(w, s); ok(a.hp < 1e5 && b.hp < 1e5 && off.hp === 1e5, 'Sweep hits everything on the strip and nothing beside it');
  const n = w.spawnUnit('needle', 0, 1000, 400), t = tough(w.spawnUnit('tank', 1, 1250, 400)); w.fire(n, t); const one = 1e5 - t.hp; t.hp = 1e5; n.cd = 1e6; press(w, n); w.fire(n, t); ok(near((1e5 - t.hp) / one, 2), 'Full charge doubles the Needle\'s next shot');
}

// ---------- relay ----------
{
  ok(JSON.stringify(RELAY_SIDES) === JSON.stringify(SIDE_KEYS) && sideOf('drift') === 'drift', 'the relay and the game know the side');
  const r: any = checkStart({ players: [{ pid: 0, name: 'A', peer: 1, team: 0, color: 0, side: 'drift' }, { pid: 1, ai: 'normal', team: 1, color: 1, side: 'drift' }], delay: 4, mode: 'ffa', speed: 'normal', map: 'random', win: 'destroy', weather: 'random' }, [1], 1);
  ok(r.cfg?.players.every((p: any) => p.side === 'drift'), 'and it survives the relay\'s start check');
}

// ---------- clans: picked per seat ----------
{
  ok(JSON.stringify(RELAY_CLANS) === JSON.stringify(CLAN_KEYS), 'the relay and the game know the clans');
  const cfg = (clan: unknown) => (checkStart({ players: [{ pid: 0, name: 'A', peer: 1, team: 0, color: 0, side: 'drift', clan }, { pid: 1, ai: 'normal', team: 1, color: 1, side: 'drift' }], delay: 4, mode: 'ffa' }, [1], 1) as any).cfg.players;
  ok(cfg('elders')[0].clan === 'elders' && cfg('<b>')[0].clan === undefined && cfg('elders')[1].clan === undefined, 'a clan survives the start check, nonsense does not');
  const l = emptyLobby({ id: 1, name: 'A' }); seatPeer(l, { id: 2, name: 'B' }); setSlotSide(l, 0, 'drift', 'shards'); setSlotSide(l, 1, 'us', 'elders');
  const m = buildMatch(JSON.parse(JSON.stringify(l)), 7, 4).players; ok(m[0].clan === 'shards' && m[1].clan === undefined, 'the lobby carries it into the match, for the Drift only');
  const q = quickStartCfg([{ id: 1, name: 'A', side: 'drift', clan: 'elders' }], true, ['us']); ok(q.players[0].clan === 'elders', 'so does Quick Match');
  ok(clansFor(5, [undefined, 'veil', undefined]).join() === clansFor(5, [undefined, 'veil', undefined]).join() && clansFor(5, [undefined, 'veil'])[1] === 'veil' && new Set([0, 1, 2].map(s => clansFor(s, [undefined])[0])).size === 3, 'an AI gets one from the seed, the same on every screen');
  const units = Object.values(SIDES.drift.trains).flat();
  ok(units.every(k => UNITS[k].clan && ['elders', 'shards'].every(c => MODELS[c + '_' + k])), 'every unit has a model for every clan');
  ok(units.every(k => Object.entries(VOICE_LINES[k]).every(([ev, t]) => t!.every((_, i) => (SHARED.includes(k) ? ['shared'] : CLAN_KEYS).every(c => existsSync(`audio/voice/${c}/${k}_${ev}_${i + 1}.m4a`))))), 'and a recording for every line');
}

// ---------- same match twice ----------
for (const sides of (process.argv[2] === 'quick' ? [] : [['drift', 'us'], ['china', 'drift'], ['drift', 'ashen'], ['drift', 'drift']]) as Side[][]) {
  const run = () => {
    const w = new World(mapFor(2, 'ffa', 'fault-line'), 2, 77, ['A', 'B'], [0, 1], sides, sides[0] === sides[1] ? ['elders', 'shards'] : ['elders', 'veil']), ais = [new AI(0, 'hard', 5), new AI(1, 'hard', 6)], pend: Cmd[] = [], seen = new Set<string>(); let bad = 0;
    for (let t = 0; t < sec(60) * 12 && w.winTeam < 0; t++) {
      for (const a of ais) for (const c of a.update(w)) { if (!validCommand(c)) bad++; pend.push({ tick: w.tick + 3, player: a.me, c }); }
      w.step(pend.filter(c => c.tick === w.tick));
      if (t % 100 === 0) for (const e of w.ents.values()) { if (e.type === 'unit') seen.add(e.owner + e.kind); if (!(e.sh >= 0 || e.type !== 'unit') || !(e.hp > -1e9)) bad++; }
    }
    return { h: w.hash(), t: w.tick, seen, bad };
  };
  const a = run(), b = run();
  ok(a.h === b.h && a.t === b.t && !a.bad, `${sides.join(' v ')}: the same match twice, no refused orders (${(a.t / sec(60)).toFixed(1)} min, ${[...a.seen].filter(s => sides[+s[0]] === 'drift').map(s => s.slice(1)).join(' ')})`);
  ok([...a.seen].every(s => Object.values(SIDES[sides[+s[0]]].trains).flat().includes(s.slice(1))), 'each side only ever fields its own units');
}
console.log(fails ? `\n${fails} FAILED` : '\nall Drift checks passed'); process.exit(fails ? 1 : 0);
