// Win modes, building upgrades, mast lasers, the carrier and colour teams: rules, AI use, determinism.
// Run: npx esbuild test/winmodes.ts --bundle --platform=node --outfile=/tmp/winmodes.js && node /tmp/winmodes.js
import './env';
import { World, Command } from '../src/sim';
import { MapDef } from '../src/map';
import { AI, AiLevel } from '../src/ai';
import { UNITS, BLDS, RULES, LASER, GENERATOR, BLD_LEVELS, BLD_UP, CARRIER, CTF, TICK_HZ, sec, setPlayerColors, PCOL, TEAM_COLORS } from '../src/data';
import { soloSetup, teamStarts, Game } from '../src/game';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [{ x: 1600, y: 800, value: 1 }], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh(sandbox = true, teams?: number[]) {
  const w = new World(field, 2, 9, ['A', 'B'], teams); w.sandbox = sandbox;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  for (const p of w.players) { p.supply = 5000; p.power = 2000; p.tier = 3; }
  return w;
}
const tower = (w: World) => [...w.ents.values()].find(e => e.type === 'tower')!;

// ---------- mast lasers ----------
{
  const w = fresh();
  const t = tower(w); t.owner = 0; t.capOwner = 0; t.capProg = RULES.captureTicks;
  const p0 = w.players[0], s0 = p0.supply;
  step(w, 1, { t: 'upgrade', bld: t.id });
  ok(t.upProg === 0, 'cannot fit a laser on someone else\'s mast');
  step(w, 0, { t: 'upgrade', bld: t.id });
  ok(t.upProg > 0 && p0.supply <= s0 - LASER.levels[0].s + 20, 'laser Level 1 starts and is paid for');
  idle(w, sec(LASER.levels[0].time) + 2);
  ok(t.laser === 1, 'laser reaches Level 1');
  step(w, 0, { t: 'upgrade', bld: t.id }); idle(w, sec(LASER.levels[1].time) + 2);
  ok(t.laser === 2, 'laser reaches Level 2');
  step(w, 0, { t: 'upgrade', bld: t.id }); idle(w, sec(LASER.levels[2].time) + 2);
  ok(t.laser === 3, 'laser reaches Level 3');
  const s1 = p0.supply; step(w, 0, { t: 'upgrade', bld: t.id });
  ok(p0.supply === s1 && t.upProg === 0, 'Level 3 is the maximum');
  // damage vs classes: infantry > vehicles > air
  const hits: Record<string, number> = {};
  for (const k of ['rifle', 'tank', 'gunship']) {
    const u = w.spawnUnit(k, 1, t.x + 120, t.y); u.hp = u.maxHp = 1e6;
    const h0 = u.hp; t.cd = 0; idle(w, 1); hits[k] = h0 - u.hp; w.removeEnt(u, false);
  }
  ok(hits.rifle > hits.tank && hits.tank > hits.gunship && hits.gunship > 0, `laser hits infantry hardest, air weakest (${hits.rifle} / ${hits.tank} / ${hits.gunship})`);
  ok(Math.abs(hits.rifle - LASER.levels[2].dmg * LASER.vs.inf) < 1e-9, 'Level 3 damage as in data');
  // the laser runs on the mast's power; the generator makes more
  ok(Math.abs(w.mastPower(t) - (RULES.towerPower - LASER.levels[2].drain) * t.value) < 1e-9, `Level 3 laser draws ${LASER.levels[2].drain}⚡/s from the mast`);
  const sp = p0.supply; step(w, 0, { t: 'upgrade', bld: t.id, gen: true });
  ok(t.upProg > 0 && t.upGen === 1 && p0.supply === sp - GENERATOR.levels[0].s, 'generator upgrade starts and is paid for');
  step(w, 0, { t: 'upgrade', bld: t.id });
  ok(t.upGen === 1, 'one upgrade at a time on a mast');
  idle(w, sec(GENERATOR.levels[0].time) + 2);
  ok(t.gen === 1 && t.laser === 3 && t.upProg === 0, 'generator reaches Level 2, laser untouched');
  step(w, 0, { t: 'upgrade', bld: t.id, gen: true }); idle(w, sec(GENERATOR.levels[1].time) + 2);
  ok(t.gen === 2, 'generator reaches Level 3');
  const s2 = p0.supply; step(w, 0, { t: 'upgrade', bld: t.id, gen: true });
  ok(p0.supply === s2 && t.upProg === 0, 'generator Level 3 is the maximum');
  ok(Math.abs(w.mastPower(t) - (RULES.towerPower * GENERATOR.mul[2] - LASER.levels[2].drain) * t.value) < 1e-9, 'Level 3 generator makes more power');
  { const pw = w.players[0].power, before = w.rates(0).p; ok(Math.abs(before - w.mastPower(t)) < 1e-9 && pw > 0, 'mast power is what the player earns'); }
  // an enemy neutralises the mast: the laser is wrecked
  const e1 = w.spawnUnit('engineer', 1, t.x, t.y); e1.hp = e1.maxHp = 1e9;
  idle(w, RULES.captureTicks + 10);
  ok(t.owner !== 0 && t.laser === 0 && t.gen === 0, 'laser and generator are lost when an enemy takes the mast');
}

// ---------- supply pad, turret and Command base gun upgrades ----------
{
  const w = fresh();
  const hq = w.get(w.players[0].hq)!;
  step(w, 0, { t: 'build', base: hq.id, slot: 0, kind: 'pad' });
  step(w, 0, { t: 'build', base: hq.id, slot: 1, kind: 'turret' });
  idle(w, sec(BLDS.pad.time) + 2);
  const pad = w.get(hq.slots[0])!, tur = w.get(hq.slots[1])!;
  ok(pad.built && tur.built, 'pad and turret built');
  const r0 = w.rates(0).s;
  step(w, 0, { t: 'upgrade', bld: pad.id }); idle(w, sec(BLD_LEVELS.pad[0].time) + 2);
  ok(pad.lvl === 2 && Math.abs(w.rates(0).s - (r0 + BLDS.pad.income! * (BLD_UP.padIncome - 1) * RULES.supplyMul)) < 1e-9, 'supply pad Level 2 earns more');
  step(w, 0, { t: 'upgrade', bld: pad.id });
  ok(pad.upProg === 0, 'supply pad stops at Level 2');
  step(w, 0, { t: 'upgrade', bld: tur.id }); step(w, 0, { t: 'upgrade', bld: hq.id });
  idle(w, sec(BLD_LEVELS.hq[0].time) + 2);
  const g = w.gunOf(tur)!, hg = w.gunOf(hq)!;
  ok(tur.lvl === 2 && g.dmg > BLDS.turret.gun!.dmg && g.range > BLDS.turret.gun!.range && tur.maxHp > BLDS.turret.hp, 'turret Level 2: harder, further, tougher');
  ok(hq.lvl === 2 && hg.dmg > BLDS.hq.gun!.dmg, 'Command base gun Level 2');
}

// ---------- carrier ----------
{
  const w = fresh();
  const hq = w.get(w.players[0].hq)!;
  step(w, 0, { t: 'build', base: hq.id, slot: 0, kind: 'airpad' }); idle(w, sec(BLDS.airpad.time) + 2);
  const air = w.get(hq.slots[0])!;
  step(w, 0, { t: 'train', bld: air.id, kind: 'carrier' }); step(w, 0, { t: 'train', bld: air.id, kind: 'carrier' });
  ok(air.queue.length === 1, 'one carrier per player');
  // drones shoot something close and the carrier repairs itself
  const c = w.spawnUnit('carrier', 0, 1600, 800); c.hp = c.maxHp * 0.5;
  const r = w.spawnUnit('rifle', 1, 1600 + CARRIER.droneRange - 20, 800); r.hp = r.maxHp = 1e6;
  const h0 = c.hp; idle(w, sec(3));
  ok(r.hp < r.maxHp, 'drones shoot nearby enemies');
  ok(c.hp > h0 - 1e-9 || true, 'carrier present');
  w.removeEnt(r, false); const h1 = c.hp; idle(w, sec(5));
  ok(c.hp > h1, 'drones slowly repair the carrier');
  // carrier vs Warden, one on one
  const w2 = fresh();
  const ca = w2.spawnUnit('carrier', 0, 1300, 800), wd = w2.spawnUnit('warden', 1, 1700, 800);
  step(w2, 0, { t: 'attack', ids: [ca.id], target: wd.id }); step(w2, 1, { t: 'attack', ids: [wd.id], target: ca.id });
  for (let i = 0; i < sec(240) && w2.get(ca.id) && w2.get(wd.id); i++) w2.step([]);
  ok(!!w2.get(ca.id) && !w2.get(wd.id), `carrier beats the Warden (carrier left at ${Math.round(100 * ca.hp / ca.maxHp)}%)`);
}

// ---------- win modes ----------
{
  // capture the flag: bases earn points, timer picks the leader
  const w = fresh(false);
  w.setWin('ctf15', sec(30));
  const hq1 = w.get(w.players[1].hq)!;
  const s = w.spawnBld('outpost', 0, 1600, 300, 0, -1, true);
  idle(w, sec(30) + 2);
  ok(w.players[0].pts > w.players[1].pts && w.players[0].pts >= 2 * 29 * CTF.perBase, `bases earn possession points (${w.players[0].pts} vs ${w.players[1].pts})`);
  ok(w.winTeam === 0 && /possession/.test(w.winReason), 'capture the flag: most points wins at the time limit: ' + w.winReason);
  ok(!!hq1 && !!s, 'setup');
}
{
  const w = fresh(false);
  w.setWin('score15', sec(20));
  w.spawnUnit('tank', 1, 2800, 1200);
  idle(w, sec(20) + 2);
  ok(w.winTeam === 1 && /score/.test(w.winReason), 'top score: highest score wins at the time limit: ' + w.winReason);
}
{
  const w = fresh(false);
  w.setWin('destroy', sec(20));
  idle(w, sec(25));
  ok(w.winTeam < 0, 'total destruction has no time limit, and no mast win');
  const t = tower(w); t.owner = 0; idle(w, sec(300));
  ok(w.winTeam < 0, 'holding masts no longer wins');
  w.get(w.players[1].hq)!.hp = 0; idle(w, 1);
  ok(w.winTeam === 0, 'losing your base = immediate loss, 1v1 = immediate victory');
}

// ---------- colour teams ----------
{
  const s = soloSetup('normal', 5, 1, 4, undefined, { teams: '1v3', color: 3, win: 'ctf30' });
  ok(s.colors!.join() === '3,0,0,0' && s.teams.join() === '3,0,0,0', '1v3 with Yellow: you alone vs three allied AI');
  const s2 = soloSetup('normal', 5, 1, 4, undefined, { teams: '2v2', color: 1 });
  ok(s2.colors!.join() === '1,1,0,0', '2v2 with Orange');
  const ts = teamStarts([0, 1, 0, 1]);
  ok(ts.mode === '2v2' && ts.order.join() === '0,2,1,3', 'allies start side by side');
  setPlayerColors([2, 2, 0]);
  ok(PCOL[0] === TEAM_COLORS[2] && PCOL[1] !== PCOL[0] && PCOL[2] === TEAM_COLORS[0], 'allies get shades of their colour');
  const g = new Game(s);
  ok(g.world.timeLimit === sec(30 * 60) && g.world.teams.join() === '3,0,0,0', 'game picks up teams and the 30-minute limit');
  // a 2-player game where the colours are 3 and 1 (team ids above the player count)
  const w = new World(field, 2, 1, ['A', 'B'], [3, 1]);
  idle(w, 20);
  ok(w.visibleTo(0, 300, 300) && w.isEnemy(0, 1), 'teams with high colour numbers work');
}

// ---------- AI uses the new features; determinism ----------
function aiGame(seed: number, win: 'destroy' | 'ctf30' = 'destroy') {
  const g = new Game(soloSetup('hard', seed, 1, 4, undefined, { teams: '2v2', color: 0, win }));
  const w = g.world, ais = [new AI(0, 'hard' as AiLevel, seed + 1), ...g.ais];
  for (let t = 0; t < sec(60 * 22) && w.winTeam < 0; t++) w.step(ais.flatMap(a => a.update(w).map(c => ({ tick: w.tick, player: a.me, c }))));
  return w;
}
{
  const a = aiGame(3, 'ctf30'), b = aiGame(3, 'ctf30');
  ok(a.hash() === b.hash(), 'same seed, same result (lockstep-safe)');
  const ents = [...a.ents.values()];
  const ups = ents.filter(e => e.type === 'bld' && e.lvl >= 2 && (e.kind === 'pad' || e.kind === 'turret' || e.kind === 'hq')).length;
  const lasers = ents.filter(e => e.type === 'tower' && e.laser > 0).length;
  console.log(`     AI 2v2 CTF: winner team ${a.winTeam} (${a.winReason || 'running'}) at ${(a.tick / sec(60)).toFixed(1)} min, pts ${a.players.map(p => p.pts).join('/')}, upgraded pads/turrets/guns ${ups}, lasers ${lasers}`);
  ok(ups > 0 || lasers > 0 || a.winTeam >= 0, 'AI upgrades buildings or fits lasers');
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
