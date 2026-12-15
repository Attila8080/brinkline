// Sniper: infantry-only targeting, Aimed shot, Camouflage research and hiding, AI use, determinism.
// Run: npx esbuild test/sniper.ts --bundle --platform=node --outfile=/tmp/sniper.js && node /tmp/sniper.js
import { World, Command, Cmd } from '../src/sim';
import { MapDef, makeMap } from '../src/map';
import { AI } from '../src/ai';
import { UNITS, SNIPER, RULES, sec } from '../src/data';
import { validCommand } from '../src/lockstep';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh() {
  const w = new World(field, 2, 9, ['A', 'B']); w.sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  return w;
}
const D = UNITS.sniper;

// ---------- targets: infantry only ----------
{
  const w = fresh();
  const s = w.spawnUnit('sniper', 0, 1200, 800);
  const tank = w.spawnUnit('tank', 1, 1400, 800), gun = w.spawnUnit('gunship', 1, 1400, 700);
  idle(w, sec(6));
  ok(tank.hp === tank.maxHp && gun.hp === gun.maxHp, 'sniper does nothing to vehicles or aircraft');
  ok(!w.get(s.id), 'and they kill it (it cannot shoot back)');
}
{
  const w = fresh();
  const s = w.spawnUnit('sniper', 0, 1200, 800);
  const hq = [...w.ents.values()].find(e => e.type === 'bld' && e.owner === 1)!;
  const hp0 = hq.hp;
  step(w, 0, { t: 'attack', ids: [s.id], target: hq.id });
  ok(s.order.t === 'amove', 'ordered onto a building it cannot hurt, it attack-moves instead');
  hq.x = 1350; hq.y = 800; idle(w, sec(5));
  ok(hq.hp === hp0, 'sniper does nothing to buildings');
}
{
  const w = fresh();
  const s = w.spawnUnit('sniper', 0, 1200, 800);
  const r = w.spawnUnit('rifle', 1, 1200 + D.range - 20, 800); r.order = { t: 'idle', x: r.x, y: r.y, target: 0 };
  const hp0 = r.hp;
  idle(w, 2);
  ok(r.hp < hp0 && Math.abs((hp0 - r.hp) - D.dmg * 1.5) < 0.01, `hits infantry from ${D.range} for ${D.dmg} x1.5`);
  ok(r.hp === r.maxHp - D.dmg * 1.5 && Math.hypot(r.x - s.x, r.y - s.y) > UNITS.rifle.range, 'out of a rifle squad\'s reach');
}
{
  const w = fresh();
  const s = w.spawnUnit('sniper', 0, 1200, 800);
  const r = w.spawnUnit('rifle', 1, 1400, 760), e = w.spawnUnit('engineer', 1, 1420, 840);
  idle(w, 2);
  ok(e.hp < e.maxHp && r.hp === r.maxHp, 'engineers are picked first');
}

// ---------- Aimed shot ----------
{
  const w = fresh();
  const s = w.spawnUnit('sniper', 0, 1200, 800);
  step(w, 0, { t: 'ability', ids: [s.id] });
  ok(s.abilCd === 0 && s.buffT === 0, 'Aimed shot is not wasted with no infantry in range');
  const r = w.spawnUnit('rifle', 1, 1450, 800); r.order = { t: 'idle', x: r.x, y: r.y, target: 0 };
  s.cd = 5; step(w, 0, { t: 'ability', ids: [s.id] });
  ok(s.buffT > 0 && s.abilCd > 0, 'Aimed shot readies with a target in range');
  idle(w, 8);
  ok(!w.get(r.id), 'Aimed shot kills a rifle squad in one hit');
  ok(s.buffT === 0, 'and is used up');
  const r2 = w.spawnUnit('rifle', 1, 1450, 800); r2.order = { t: 'idle', x: r2.x, y: r2.y, target: 0 };
  idle(w, sec(3));
  ok(r2.hp === r2.maxHp - D.dmg * 1.5, 'the next shot is a normal one');
}

// ---------- Camouflage ----------
{
  const w = fresh();
  const pl = w.players[0];
  const hq = w.get(pl.hq)!;
  pl.tier = 2; pl.supply = 5000; pl.power = 1000;
  ok(validCommand({ t: 'research', base: 1, kind: 'camo' }), 'online shape check passes camo research');
  step(w, 0, { t: 'research', base: hq.id, kind: 'camo' });
  ok(pl.camoProg === 0, 'Camouflage is researched at a Barracks, not the Command base');
  const brk = w.spawnBld('barracks', 0, hq.x + 100, hq.y, hq.id, 0, true);
  pl.tier = 1; step(w, 0, { t: 'research', base: brk.id, kind: 'camo' });
  ok(pl.camoProg === 0, 'needs Tier 2');
  pl.tier = 2; const s0 = pl.supply, p0 = pl.power;
  step(w, 0, { t: 'research', base: brk.id, kind: 'camo' });
  ok(pl.camoProg > 0 && s0 - pl.supply === SNIPER.camo.s && p0 - pl.power === SNIPER.camo.p, `costs ${SNIPER.camo.s} supply, ${SNIPER.camo.p} power`);
  w.removeEnt(brk, true);
  idle(w, sec(SNIPER.camo.time));
  ok(pl.camo, 'finishes even if the Barracks is lost');

  const s = w.spawnUnit('sniper', 0, 1200, 800);
  const scoutFar = w.spawnUnit('scout', 1, 1480, 800); scoutFar.order = { t: 'idle', x: scoutFar.x, y: scoutFar.y, target: 0 };
  // scouts can't be shot by the sniper, so it stays still and the scout (range 140) is too far to shoot it
  idle(w, SNIPER.stillTime + 12);
  ok(w.camoActive(s), 'still for 3s: camouflaged');
  ok(!w.canSee(1, s), 'hidden from an enemy 280 px away');
  const near = w.spawnUnit('rifle', 1, 1200 + SNIPER.seeIn - 30, 800 + 40); near.order = { t: 'idle', x: near.x, y: near.y, target: 0 };
  idle(w, 10);
  ok(w.canSee(1, s), `seen by an enemy within ${SNIPER.seeIn}`);
  ok(s.revealT > 0 && !w.camoActive(s), 'firing gives it away');
  w.removeEnt(near, true);
  idle(w, SNIPER.revealTime + 2);
  ok(w.camoActive(s) && !w.canSee(1, s), 'hidden again once the shot is forgotten');
  // a recon flare shows it
  w.players[1].cp = 30; w.players[1].tier = 2;
  step(w, 1, { t: 'power', kind: 'flare', x: s.x, y: s.y, dir: 0 });
  idle(w, 12);
  ok(w.canSee(1, s), 'a Recon flare shows it');
  // moving breaks camouflage
  const w2 = fresh(); w2.players[0].camo = true;
  const m = w2.spawnUnit('sniper', 0, 1200, 800); idle(w2, SNIPER.stillTime + 5);
  ok(w2.camoActive(m), 'camouflaged when still');
  step(w2, 0, { t: 'move', ids: [m.id], x: 1600, y: 800 }); idle(w2, 5);
  ok(!w2.camoActive(m), 'moving breaks it');
  // turrets and units can't target it from beyond seeIn
  const w3 = fresh(); w3.players[0].camo = true;
  const h = w3.spawnUnit('sniper', 0, 1200, 800); idle(w3, SNIPER.stillTime + 5);
  ok(w3.acquire(1400, 800, 1, 300, UNITS.rifle) === null, 'enemies cannot pick it as a target from afar');
  ok(w3.acquire(1300, 800, 1, 300, UNITS.rifle) === h, 'but can from close by');
  // without the research nothing hides
  const w4 = fresh(); const n = w4.spawnUnit('sniper', 0, 1200, 800); idle(w4, SNIPER.stillTime + 5);
  ok(!w4.camoActive(n), 'no Camouflage research: never hidden');
}

// ---------- AI builds it, deterministic ----------
function run(seed: number) {
  const w = new World(makeMap(), 2, seed, ['A', 'B']);
  const ais = [new AI(0, 'hard', seed + 1), new AI(1, 'hard', seed + 2)];
  const pending = new Map<number, Cmd[]>(); let snipers = 0, shots = 0;
  for (let t = 0; t < 20 * 60 * 20 && w.winner < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) { const kk = w.tick + RULES.inputDelay; (pending.get(kk) || pending.set(kk, []).get(kk)!).push({ tick: kk, player: ai.me, c }); }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
    for (const e of w.events) { if (e.t === 'ready' && e.kind === 'sniper') snipers++; if (e.t === 'shot' && e.kind === 'sniper') shots++; }
  }
  return { h: w.hash(), snipers, shots };
}
{
  const a = run(31), b = run(31);
  ok(a.h === b.h, 'same seed, same game (lockstep safe)');
  let built = a.snipers, fired = a.shots; for (const sd of [32, 33]) { const r = run(sd); built += r.snipers; fired += r.shots; }
  ok(built > 0 && fired > 0, `the AI trains snipers and they fight (${built} built, ${fired} shots in 3 games)`);
}

console.log(fails ? `\n${fails} FAILED` : '\nall sniper tests passed');
process.exit(fails ? 1 : 0);
