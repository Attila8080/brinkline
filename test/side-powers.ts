// Every commander power of every side does its job, and the choice of six holds. Run: npm run powertest
import { World, Command, Ent } from '../src/sim';
import { MapDef } from '../src/map';
import { UNITS, BLDS, POWERS, PowerKind, Side, SIDE_KEYS, SIDE_POWER, LOADOUT, LOADOUT_MAX, LOADOUT_UNTIL, TRAP, powerOf, powersFor, loadoutOf, raceKind, isAlien, sec } from '../src/data';
import { validCommand } from '../src/lockstep';

let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 200, y: 800 }, { x: 3000, y: 800 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
const step = (w: World, p: number, c?: Command) => w.step(c ? [{ tick: w.tick, player: p, c }] : []);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) step(w, 0); };
const units = (w: World, o: number) => [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === o);
const hold = (e: Ent) => { e.cd = 1e6; return e; }; // does not shoot during the test
const X = 1600, Y = 800;

const done = new Set<string>();
function world(side: Side, foe: Side = 'us') {
  const w = new World(field, 2, 3, ['A', 'B'], undefined, [side, foe]); w.sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  for (const p of w.players) { p.pop = 0; p.tier = 3; p.cp = 30; p.loadout = powersFor(p.side); }
  return w;
}
// casts the power on the middle of the field; `then` looks at the world after `secs`
function run(side: Side, kind: PowerKind, setup: (w: World) => void, check: (w: World) => boolean, label: string, secs = 1, foe: Side = 'us') {
  const w = world(side, foe); setup(w); w.updateSight(); w.seen[0].fill(1);
  step(w, 0, { t: 'power', kind, x: X, y: Y, dir: 0 }); idle(w, sec(secs));
  done.add(side + ' ' + kind);
  ok(w.players[0].cp < 30 && check(w), `${side}, ${powerOf(side, kind).name}: ${label}`);
  return w;
}

// ---------- lists and loadouts ----------
for (const s of SIDE_KEYS) {
  const all = powersFor(s);
  ok(all.length === (s === 'us' ? 16 : 10) && new Set(all).size === all.length, `${s} has ${all.length} powers`);
  ok(LOADOUT[s].length === LOADOUT_MAX && LOADOUT[s].every(k => all.includes(k)), `${s}: six usual powers, all its own`);
  ok(all.every(k => powerOf(s, k).key === k && powerOf(s, k).cost > 0 && !!powerOf(s, k).info), `${s}: every power has a price and a text`);
}
ok(loadoutOf('us', ['cruise', 'flare', 'wave', 'flare', 'nuke']).join() === 'flare,cruise', 'a loadout keeps only the side\'s own powers, once each');
ok(loadoutOf('us', powersFor('us')).length === LOADOUT_MAX && loadoutOf('veil', []).join() === LOADOUT.veil.join() && loadoutOf('veil', 7).length === 6, 'six at most; no choice gives the usual six');
{
  const w = world('us'); w.players[0].loadout = LOADOUT.us.slice(); w.seen[0].fill(1);
  step(w, 0, { t: 'power', kind: 'cruise', x: X, y: Y, dir: 0 }); ok(w.zones.length === 0, 'a power left at home cannot be called');
  step(w, 0, { t: 'loadout', kinds: ['cruise', 'flare'] }); step(w, 0, { t: 'power', kind: 'cruise', x: X, y: Y, dir: 0 }); ok(w.zones.length === 1, 'one that was chosen can');
  step(w, 0, { t: 'loadout', kinds: ['emp'] }); ok(w.players[0].loadout.join() === 'flare,cruise', 'no change after the first power');
  const v = world('us'); const was = v.players[0].loadout.join(); idle(v, LOADOUT_UNTIL + 1); step(v, 0, { t: 'loadout', kinds: ['emp'] }); ok(v.players[0].loadout.join() === was, 'no change once the match is under way');
  ok(validCommand({ t: 'loadout', kinds: ['emp', 'flare'] }) && !validCommand({ t: 'loadout', kinds: 'emp' }) && !validCommand({ t: 'loadout', kinds: [1] }) && !validCommand({ t: 'loadout', kinds: new Array(99).fill('emp') }), 'online shape check for a loadout');
}

// ---------- reinforcements: the right squads, and only with room for them ----------
for (const s of SIDE_KEYS) for (const k of powersFor(s)) {
  const d = powerOf(s, k); if (!d.units) continue;
  const want = d.units.map(u => (isAlien(s) ? raceKind(s, u) : u)).sort().join();
  run(s, k, () => {}, w => units(w, 0).map(u => u.kind).sort().join() === want && w.players[0].pop === d.units!.reduce((n, u) => n + UNITS[u].pop, 0), want + ' arrive', d.delay + 1);
}
run('us', 'paradrop', w => { w.players[0].pop = w.players[0].popCap; }, w => units(w, 0).length === 0, 'nobody without room in the army', 5);

// ---------- shared by many sides ----------
for (const s of SIDE_KEYS) {
  run(s, 'flare', () => {}, w => w.visibleTo(0, X + 300, Y), 'shows the ground');
  run(s, 'drop', () => {}, w => [...w.ents.values()].some(e => e.kind === 'drop' && e.value === 200 && (e.rig === 0) === (s === 'ashen')), s === 'ashen' ? 'a rigged 200 crate' : 'a 200 crate', 3);
}
for (const s of ['us', 'china', 'android', 'shards', 'veil'] as Side[]) { let t: Ent; run(s, 'airstrike', w => { t = hold(w.spawnUnit('tank', 1, X + 180, Y)); }, () => t.hp < t.maxHp, 'hits the end of the line', 5); }
for (const s of ['us', 'china', 'ashen', 'elders'] as Side[]) {
  const d = powerOf(s, 'repair'); let inf: Ent, veh: Ent, b: Ent;
  run(s, 'repair', w => { inf = w.spawnUnit('sniper', 0, X, Y); veh = w.spawnUnit('tank', 0, X + 60, Y); b = w.spawnBld('barracks', 0, X, Y + 80, 0, -1, true); for (const e of [inf, veh, b]) e.hp = e.maxHp / 2; },
    () => { const got = (e: Ent) => e.hp / e.maxHp - 0.5, full = (e: Ent) => Math.abs(got(e) - d.share!) < 0.02; return full(inf) && (d.only === 'inf' ? got(veh) === 0 : full(veh)) && (d.only ? got(b) === 0 : full(b)); }, `${d.share! * 100}% health${d.only ? ', only ' + d.only : ''}`, 7);
}
for (const s of ['us', 'android'] as Side[]) {
  const w = run(s, 'sentry', () => {}, w => [...w.ents.values()].some(e => e.kind === 'turret' && e.built && e.dieT > 0), 'a turret stands', 3);
  const t = [...w.ents.values()].find(e => e.kind === 'turret')!; step(w, 0, { t: 'sell', bld: t.id }); ok(t.sellT === 0, 'it cannot be sold'); idle(w, SIDE_POWER.sentry); ok(!w.get(t.id), 'it is gone after its time');
}
for (const s of ['us', 'china'] as Side[]) { let u: Ent; run(s, 'screen', w => { u = w.spawnUnit('rifle', 0, X, Y); hold(w.spawnUnit('rifle', 1, X + 200, Y)); }, w => !w.canSee(1, u), 'hides a unit'); }
for (const s of ['us', 'veil'] as Side[]) {
  let us: Ent[] = []; run(s, 'airlift', w => { us = [0, 1, 2, 3].map(i => w.spawnUnit('tank', 0, X + i * 40, Y)); }, w => us.filter(u => Math.hypot(u.x - w.get(w.players[0].hq)!.x, u.y - Y) < 500).length === 3 && us[3].x > 1500, 'three go home, the fourth stays', 3);
}
for (const s of ['us', 'android'] as Side[]) { let t: Ent, r: Ent; run(s, 'emp', w => { t = w.spawnUnit('tank', 1, X, Y); r = w.spawnUnit('rifle', 1, X + 50, Y); }, () => t.stunT > 0 && !r.stunT, 'machines stop, soldiers do not', 3); }
for (const s of ['us', 'elders', 'shards'] as Side[]) run(s, 'barrage', w => { for (let i = 0; i < 9; i++) hold(w.spawnUnit('rifle', 1, X - 160 + i * 40, Y)); }, w => units(w, 1).length < 9 || units(w, 1).some(u => u.hp < u.maxHp), 'shells hit the area', 10);
{ const hurt = (s: Side) => { let t: Ent; const w = world(s); t = hold(w.spawnUnit('warden', 1, X, Y)); w.powerSplash(0, X, Y, 50, 100, powerOf(s, 'barrage')); return t.maxHp - t.hp; }; ok(Math.abs(hurt('elders') - hurt('us') * 0.35) < 0.01, 'spores do little to vehicles'); }
for (const s of ['us', 'elders'] as Side[]) { let b: Ent; run(s, 'cruise', w => { b = w.spawnBld('barracks', 1, X, Y, 0, -1, true); }, () => b.hp < b.maxHp * 0.5, 'half a Barracks gone', 6); }

// ---------- United States ----------
{ let t: Ent[]; run('us', 'promote', w => { t = [0, 1, 2, 3].map(i => w.spawnUnit('rifle', 0, X + i * 40, Y)); }, () => t.map(u => u.vet).join() === '1,1,1,0', 'three units go up'); }
{ let s: Ent; const w = run('us', 'spy', w => { s = hold(w.spawnUnit('saboteur', 1, X, Y)); }, w => w.visibleTo(0, X, Y) && !w.concealed(s, 0), 'sees through a disguise', 2, 'ashen'); idle(w, sec(44)); ok(!w.zones.length, 'the drone leaves'); }
{ let g: Ent, r: Ent; run('us', 'aircover', w => { hold(w.spawnUnit('scout', 0, X, Y)); g = hold(w.spawnUnit('gunship', 1, X + 100, Y)); r = hold(w.spawnUnit('rifle', 1, X - 100, Y)); }, w => (!w.get(g.id) || g.hp < g.maxHp - 100) && r.hp === r.maxHp, 'shoots aircraft only', 6); }
{ let g: Ent, r: Ent; run('us', 'gunship', w => { hold(w.spawnUnit('scout', 0, X, Y)); g = hold(w.spawnUnit('gunship', 1, X + 100, Y)); r = hold(w.spawnUnit('warden', 1, X - 100, Y)); }, () => r.hp < r.maxHp - 200 && g.hp === g.maxHp, 'shoots the ground only', 14); }

// ---------- China ----------
{ let r: Ent; run('china', 'rally', w => { r = w.spawnUnit('runner', 0, X, Y); }, () => r.rallyT > 0, 'a squad is rallied', 2); }
run('china', 'trench', () => {}, w => [...w.ents.values()].filter(e => e.kind === 'trench' && e.built && e.owner === 0).length === 2, 'two trenches', 2);
{ let t: Ent; run('china', 'carpet', w => { t = hold(w.spawnUnit('tank', 1, X + 300, Y)); }, () => t.hp < t.maxHp, 'bombs reach the end of the long line', 5); }

// ---------- Ashen ----------
{ let r: Ent; run('ashen', 'ambush', w => { r = hold(w.spawnUnit('raider', 0, X, Y)); hold(w.spawnUnit('rifle', 1, X + 160, Y)); }, w => !w.canSee(1, r), 'hidden from an enemy 160 px away'); }
{ let r: Ent; const w = run('ashen', 'minefield', w => { r = hold(w.spawnUnit('rifle', 1, X, Y)); }, w => w.traps.length === 5 && r.hp === r.maxHp, 'five mines, asleep at first'); idle(w, SIDE_POWER.mineArm); ok(w.traps.length === 4 && (r!.hp < r!.maxHp || !w.get(r!.id)), 'then they go off'); void TRAP; }
{ let r: Ent, e: Ent; const w = run('ashen', 'mask', w => { r = hold(w.spawnUnit('raider', 0, X, Y)); e = hold(w.spawnUnit('rifle', 1, X + 150, Y)); }, w => w.disguisedTo(r, 1) && w.concealed(r, 1) && !w.concealed(r, 0), 'taken for one of theirs'); w.fire(r!, e!); ok(!w.concealed(r!, 1), 'a shot gives it away'); }
run('ashen', 'rockets', w => { for (let i = 0; i < 9; i++) hold(w.spawnUnit('rifle', 1, X - 160 + i * 40, Y)); }, w => units(w, 1).length < 9 || units(w, 1).some(u => u.hp < u.maxHp), 'rockets hit the area', 8);
{ const w = world('ashen'); const t = w.spawnUnit('tank', 1, X, Y); step(w, 0, { t: 'power', kind: 'bounty', x: 0, y: 0, dir: 0 }); step(w, 0); const s = w.players[0].supply; w.hurt(t, 1e5, null, 0); step(w, 0); done.add('ashen bounty');
  ok(Math.abs(w.players[0].supply - s - (UNITS.tank.s + UNITS.tank.p) * SIDE_POWER.bounty) < 8, 'ashen, Bounty: a dead tank pays 30%'); idle(w, sec(31)); const t2 = w.spawnUnit('tank', 1, X, Y), s2 = w.players[0].supply; w.hurt(t2, 1e5, null, 0); step(w, 0); ok(w.players[0].supply - s2 < 8, 'and nothing once it is over'); }
const wreckHere = (w: World) => { for (let i = 0; i < 3; i++) w.hurt(w.spawnUnit('tank', 1, X + i * 60, Y), 1e5, null, 0); step(w, 0); };
{ let r: Ent; run('ashen', 'wrecks', w => { wreckHere(w); r = hold(w.spawnUnit('warden', 1, X + 60, Y)); }, w => r.hp < r.maxHp - 100 && !w.wrecks.length, 'three wrecks go off', 3); }

// ---------- Recast ----------
{ let a: Ent, b: Ent; run('android', 'reboot', w => { a = w.spawnUnit('anvil', 0, X, Y); b = w.spawnUnit('picket', 0, X + 50, Y); w.hurt(a, 1e4, null, 1); w.hurt(b, 60, null, 1); }, () => !a.broken && a.hp > a.maxHp * 0.3 && b.hp > b.maxHp - 60, 'pieces stand up, the others repair'); }
{ let s = 0; run('android', 'scrap', w => { wreckHere(w); s = w.players[0].supply; }, w => { const v = Math.min(SIDE_POWER.scrapMax, 3 * (UNITS.tank.s + UNITS.tank.p) * powerOf('android', 'scrap').share!); return Math.abs(w.players[0].supply - s - v) < 12 && !w.wrecks.length; }, 'wrecks turn into supply'); }
{ let t: Ent[] = [], wd: Ent; run('android', 'takeover', w => { hold(w.spawnUnit('picket', 0, X - 100, Y)); t = ['scout', 'tank', 'scout'].map((k, i) => hold(w.spawnUnit(k, 1, X + i * 40, Y))); wd = hold(w.spawnUnit('warden', 1, X, Y + 70)); }, () => t.map(e => e.owner).join() === '1,0,1' && wd.owner === 1, 'the tank changes hands, not the scouts or the Warden', 3); }
{ let u: Ent; const w = run('android', 'overclock', w => { u = w.spawnUnit('picket', 0, X, Y); }, () => u.clockT > 0, 'runs hot'); const e = w.spawnUnit('warden', 1, X + 100, Y); w.fire(u!, e); ok(u!.cd === Math.floor(UNITS.picket.cd / SIDE_POWER.overRate), 'fires faster'); hold(e); const was = u!.hp; w.ents.delete(e.id); idle(w, sec(9.2)); ok(!u!.clockT && u!.hp < was, 'and pays for it'); }
{ const w = world('us', 'android'); const br = w.spawnUnit('anvil', 1, X, Y); w.hurt(br, 1e4, null, 0); w.seen[0].fill(1); step(w, 0, { t: 'power', kind: 'emp', x: X, y: Y, dir: 0 }); idle(w, sec(3)); ok(br.broken > 0 && br.stunT === 0, 'an EMP does nothing to pieces'); }

// ---------- Elders ----------
{ let u: Ent; const got = (b: boolean) => { const w = world('elders'); u = w.spawnUnit('elders_drifter', 0, X, Y); u.hp = 50; const e = hold(w.spawnUnit('rifle', 1, X + 80, Y)); w.seen[0].fill(1); if (b) { step(w, 0, { t: 'power', kind: 'blood', x: X, y: Y, dir: 0 }); u.hp = 50; } w.hurt(e, 40, u); return u.hp - 50; }; ok(Math.abs(got(true) - got(false) * SIDE_POWER.blood) < 0.01, 'elders, Blood call: six times the drain'); done.add('elders blood'); }
{ let r: Ent; const w = run('elders', 'wall', w => { r = hold(w.spawnUnit('scout', 1, X + 200, Y)); }, w => [...w.ents.values()].filter(e => e.kind === 'bonewall').length === 5, 'five pieces', 2); r!.cd = 1e6; step(w, 1, { t: 'move', ids: [r!.id], x: X - 300, y: Y }); idle(w, sec(4)); ok(r!.x > X, 'a Scout does not get through'); idle(w, sec(16)); ok(![...w.ents.values()].some(e => e.kind === 'bonewall'), 'it crumbles after its time'); void BLDS; }
{ let r: Ent, v: Ent; run('elders', 'howl', w => { r = hold(w.spawnUnit('rifle', 1, X, Y)); v = hold(w.spawnUnit('elders_strider', 0, X + 900, Y)); }, w => { const a = w.damageFrom(r, v); r.howlT = 0; return Math.abs(a - w.damageFrom(r, v) * 0.75) < 0.01; }, 'a quarter less damage'); }
{ let r: Ent, b: Ent; run('elders', 'quake', w => { r = hold(w.spawnUnit('rifle', 1, X, Y)); b = w.spawnBld('barracks', 1, X + 100, Y, 0, -1, true); }, () => r.quakeT > 0 && b.hp < b.maxHp - 200, 'slows and cracks', 3); }

// ---------- Shards ----------
{ let u: Ent; run('shards', 'surge', w => { u = w.spawnUnit('shards_trooper', 0, X, Y); u.sh = 0; }, () => u.sh > 0 && u.sh >= UNITS.shards_trooper.shield!, 'shields filled'); }
{ let u: Ent; const w = run('shards', 'overcharge', w => { u = w.spawnUnit('shards_trooper', 0, X, Y); }, () => u.sh === UNITS.shards_trooper.shield! * 1.5, 'shields at 150%'); idle(w, sec(15)); ok(u!.sh === UNITS.shards_trooper.shield, 'back to full after its time'); }
{ let u: Ent, e: Ent; const w = run('shards', 'dome', w => { u = hold(w.spawnUnit('shards_trooper', 0, X, Y)); e = hold(w.spawnUnit('rifle', 1, X + 400, Y)); }, w => { w.hurt(u, SIDE_POWER.dome - 10, e); return u.hp === u.maxHp && u.sh === UNITS.shards_trooper.shield; }, 'soaks up a hit of 390'); w.hurt(u!, 200, e!); ok(u!.sh < UNITS.shards_trooper.shield!, 'and lets the rest through once it is full'); }
{ let r: Ent, g: Ent; run('shards', 'stasis', w => { r = w.spawnUnit('rifle', 1, X, Y); g = w.spawnUnit('gunship', 1, X + 50, Y); }, () => r.stunT > 0 && !g.stunT, 'freezes the ground, not the air', 2); }
{ let u: Ent, e: Ent; run('shards', 'mirror', w => { u = hold(w.spawnUnit('shards_strider', 0, X, Y)); e = hold(w.spawnUnit('tank', 1, X + 500, Y)); }, w => { w.hurt(u, 100, e); return Math.abs(e.maxHp - e.hp - 100 * SIDE_POWER.mirror) < 0.01; }, '40% goes back'); }

// ---------- Veil ----------
{ let u: Ent; const w = run('veil', 'fade', w => { u = hold(w.spawnUnit('trooper', 0, X, Y)); hold(w.spawnUnit('rifle', 1, X + 160, Y)); }, w => !w.canSee(1, u), 'gone'); w.ents.get(u!.id)!.y += 260; w.updateSight(); ok(!w.canSee(1, u!), 'also out of the circle'); }
{ let t: Ent; const w = run('veil', 'blackout', w => { t = w.newEnt('tower', 'tower', 1, X, Y, 1, 30); }, w => w.mastPower(t) === 0, 'a mast gives no power'); idle(w, sec(20)); ok(w.mastPower(t!) > 0, 'and is back after its time'); }
{ let r: Ent, u: Ent; run('veil', 'storm', w => { r = w.spawnUnit('rifle', 1, X, Y); u = hold(w.spawnUnit('strider', 0, X + UNITS.rifle.range * 0.8 + UNITS.strider.radius, Y)); r.order = { t: 'idle', x: X, y: Y, target: 0 }; }, () => r.dimT > 0, 'the enemy squints'); void u!; }
{ let u: Ent; run('veil', 'pounce', w => { u = w.spawnUnit('trooper', 0, X, Y); }, () => u.dashT > 0, 'they run'); }
{ let u: Ent[]; const w = run('veil', 'mirage', w => { u = [0, 1, 2, 3].map(i => hold(w.spawnUnit('drifter', 0, X + i * 50, Y))); w.players[0].pop = 20; }, w => units(w, 0).filter(e => e.decoy).length === 3 && w.players[0].pop === 20, 'three copies, no room taken');
  const c = units(w, 0).find(e => e.decoy)!, e = hold(w.spawnUnit('rifle', 1, X + 100, Y)); w.fire(c, e); ok(e.hp === e.maxHp, 'a copy does no harm'); const cp = w.players[1].cp; w.hurt(c, 1e5, e); step(w, 0); ok(!w.get(c.id) && e.kills === 0 && w.players[1].cp - cp < 0.1 && w.players[0].stats.lost === 0, 'and is worth nothing'); idle(w, SIDE_POWER.mirageT); ok(units(w, 0).length === 4, 'the rest fade away'); }

{ const w = world('us'); w.seen[0].fill(1); step(w, 0, { t: 'power', kind: 'wave', x: X, y: Y, dir: 0 }); ok(!w.zones.length, 'another side\'s power cannot be called'); }
const missing = SIDE_KEYS.flatMap(s => powersFor(s).map(k => s + ' ' + k)).filter(k => !done.has(k));
ok(!missing.length, `all ${done.size} powers were tried${missing.length ? ', but not ' + missing.join(', ') : ''}`);
void POWERS;
console.log(fails ? `${fails} FAILED` : 'side powers ok'); if (fails) process.exit(1);
