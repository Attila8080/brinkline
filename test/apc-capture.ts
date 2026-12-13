// APC, engineer captures, power and vehicle crates: rules, AI use, determinism.
// Run: npx esbuild test/apc-capture.ts --bundle --platform=node --outfile=/tmp/apc.js && node /tmp/apc.js
import { World, Cmd, Command, Ent } from '../src/sim';
import { makeMap, MapDef } from '../src/map';
import { AI, AiLevel } from '../src/ai';
import { RULES, UNITS, APC, CAPTURE, CRATES, sec } from '../src/data';
import { validCommand } from '../src/lockstep';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const step = (w: World, p: number, c: Command) => w.step([{ tick: w.tick, player: p, c }]);
const idle = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step([]); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh(sandbox = true) {
  const w = new World(field, 2, 9, ['A', 'B']); w.sandbox = sandbox;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  return w;
}

// ---------- APC ----------
{
  const w = fresh();
  const pl = w.players[0];
  const apc = w.spawnUnit('apc', 0, 1200, 800); pl.pop += UNITS.apc.pop;
  const inf = [w.spawnUnit('rifle', 0, 1100, 700), w.spawnUnit('rocket', 0, 1100, 760), w.spawnUnit('engineer', 0, 1100, 820), w.spawnUnit('rifle', 0, 1100, 880)];
  const tank = w.spawnUnit('tank', 0, 1050, 800);
  for (const u of inf) pl.pop += UNITS[u.kind].pop;
  const pop0 = pl.pop;
  step(w, 0, { t: 'load', ids: [...inf.map(u => u.id), tank.id], apc: apc.id });
  ok(tank.order.t !== 'load', 'vehicles cannot be ordered into an APC');
  idle(w, sec(5));
  ok(apc.cargo.length === APC.seats, `APC holds ${APC.seats} infantry`);
  const aboard = apc.cargo.slice(), outside = inf.filter(u => w.get(u.id));
  ok(aboard.every(u => !w.get(u.id)) && outside.length === 1 && outside[0].order.t === 'idle', 'passengers leave the map; the 4th waits outside');
  ok(pl.pop === pop0, 'passengers still count towards population');
  step(w, 0, { t: 'move', ids: [apc.id], x: 2000, y: 800 }); idle(w, sec(12));
  ok(apc.x > 1900, 'APC drives with passengers aboard');
  step(w, 0, { t: 'unload', ids: [apc.id] });
  ok(apc.cargo.length === 0 && aboard.every(u => w.get(u.id) && Math.hypot(u.x - apc.x, u.y - apc.y) < 120), 'unload puts them next to the APC');
  // the ability button unloads too
  step(w, 0, { t: 'load', ids: [aboard[0].id], apc: apc.id }); idle(w, sec(3));
  ok(apc.cargo.length === 1, 'boards again');
  step(w, 0, { t: 'ability', ids: [apc.id] });
  ok(apc.cargo.length === 0 && !!w.get(aboard[0].id), 'Unload ability lets them out');
  // APC destroyed: passengers bail out hurt
  step(w, 0, { t: 'load', ids: [aboard[0].id, aboard[1].id], apc: apc.id }); idle(w, sec(3));
  ok(apc.cargo.length === 2, 'two aboard');
  const hp0 = aboard[0].hp;
  w.hurt(apc, 99999, null, 1); idle(w, 1);
  ok(!w.get(apc.id) && !!w.get(aboard[0].id) && !!w.get(aboard[1].id), 'passengers survive the APC being destroyed');
  ok(Math.abs(hp0 - aboard[0].hp - aboard[0].maxHp * APC.ejectDmg) < 1e-6, 'and lose 30% HP bailing out');
  // enemy can't board my APC
  const apc2 = w.spawnUnit('apc', 0, 600, 600); const foe = w.spawnUnit('rifle', 1, 620, 600);
  step(w, 1, { t: 'load', ids: [foe.id], apc: apc2.id }); idle(w, 20);
  ok(apc2.cargo.length === 0, 'cannot board an enemy APC');
  ok(validCommand({ t: 'load', ids: [1, 2], apc: 3 }) && validCommand({ t: 'unload', ids: [3] }) && !validCommand({ t: 'load', ids: [1], apc: 'x' } as any), 'online command check knows load/unload');
}

// ---------- engineer captures ----------
{
  const w = fresh();
  const p0 = w.players[0], p1 = w.players[1];
  const hq1 = w.get(p1.hq)!;
  p1.supply = 5000;
  step(w, 1, { t: 'build', base: hq1.id, slot: 0, kind: 'pad' });
  const pad = w.get(hq1.slots[0])!; idle(w, sec(16));
  ok(pad.built && pad.owner === 1, 'enemy pad built');
  const e1 = w.spawnUnit('engineer', 0, pad.x - 80, pad.y); p0.pop += 1;
  const popBefore = p0.pop;
  step(w, 0, { t: 'attack', ids: [e1.id], target: pad.id }); idle(w, sec(4));
  ok(pad.owner === 0 && !w.get(e1.id), 'engineer captures the pad and is used up');
  ok(p0.pop === popBefore - 1 && p0.stats.captures === 1, 'pop freed, capture counted');
  ok(w.rates(0).s > w.rates(1).s - 1e-9 || w.rates(0).s > 0, 'captured pad earns for the new owner');

  // Command base: first engineer breaches and is thrown out stunned
  const a = w.spawnUnit('engineer', 0, hq1.x - 62, hq1.y);
  step(w, 0, { t: 'attack', ids: [a.id], target: hq1.id }); idle(w, 2);
  ok(hq1.owner === 1 && hq1.breachBy === 0, 'one engineer only breaches the Command base');
  ok(!!w.get(a.id) && a.stunT > 0 && Math.hypot(a.x - hq1.x, a.y - hq1.y) > hq1.radius + a.radius + 10, 'thrown out and stunned');
  const ax = a.x, ay = a.y;
  step(w, 0, { t: 'move', ids: [a.id], x: 100, y: 100 }); idle(w, 20);
  ok(a.x === ax && a.y === ay, 'stunned engineer ignores orders and stays put');
  a.hp = 100; w.hurt(a, 10, null, 1);
  ok(Math.abs(100 - a.hp - 10 * CAPTURE.stunDmgMul) < 1e-9, 'stunned units take extra damage');
  // same engineer again (after the stun) does not finish it
  a.hp = a.maxHp; a.stunT = 0;
  step(w, 0, { t: 'attack', ids: [a.id], target: hq1.id }); idle(w, sec(2));
  ok(hq1.owner === 1, 'the same engineer twice does not take it');
  // breach times out
  idle(w, CAPTURE.hqWindow + 5);
  ok(hq1.breachBy === -1, 'breach times out after 60s');
}
{
  // two engineers inside the window take the base and knock the owner out
  const w = fresh(false);
  const p1 = w.players[1]; const hq1 = w.get(p1.hq)!;
  const a = w.spawnUnit('engineer', 0, hq1.x - 62, hq1.y), b = w.spawnUnit('engineer', 0, hq1.x + 400, hq1.y);
  step(w, 0, { t: 'attack', ids: [a.id], target: hq1.id }); idle(w, sec(10));
  ok(hq1.breachBy === 0 && hq1.owner === 1, 'breached');
  b.x = hq1.x + 62; b.y = hq1.y;
  step(w, 0, { t: 'attack', ids: [b.id], target: hq1.id }); idle(w, 3);
  ok(hq1.owner === 0 && !p1.alive, 'second engineer within a minute takes the Command base; that player is out');
  ok(w.winner === 0, 'and the match is won');
  ok(b.stunT > 0 && !!w.get(b.id), 'the second engineer is thrown out stunned too');
}

// ---------- crates ----------
{
  ok(CRATES.power.every === RULES.crateEvery * 2 && CRATES.vehicle.every === RULES.crateEvery * 10, 'power crates at half, vehicle crates at a tenth of the supply crate rate');
  const w = fresh(); const pl = w.players[0];
  const seen = new Set<number>();
  for (let i = 0; i < 30; i++) {
    const c = w.newEnt('crate', 'power', -1, 1000, 1000, 1, 10);
    const u = w.spawnUnit('scout', 0, 1000, 1000); const p0 = pl.power;
    idle(w, 1); seen.add(pl.power - p0); w.removeEnt(u, false);
    if (w.get(c.id)) { ok(false, 'power crate picked up'); break; }
  }
  ok([...seen].every(v => CRATES.power.values.includes(v)) && seen.size === 3, `power crate gives 25, 50 or 75 (saw ${[...seen].sort().join(', ')})`);
  const got = new Set<string>();
  for (let i = 0; i < 30; i++) {
    w.newEnt('crate', 'vehicle', -1, 1500, 1000, 1, 16);
    const u = w.spawnUnit('rifle', 0, 1500, 1000); const before = new Set(w.ents.keys()); const pop0 = pl.pop;
    idle(w, 1);
    const nu = [...w.ents.values()].filter(e => !before.has(e.id) && e.type === 'unit');
    if (nu.length === 1 && UNITS[nu[0].kind].cls === 'veh' && pl.pop === pop0 + UNITS[nu[0].kind].pop) got.add(nu[0].kind);
    for (const e of nu) w.removeEnt(e, false);
    w.removeEnt(u, false);
  }
  ok(got.size >= 3 && [...got].every(k => CRATES.vehicle.kinds.includes(k)), `vehicle crate gives a random vehicle (saw ${[...got].join(', ')})`);
  // spawn rates over 30 minutes with nobody picking anything up
  const w2 = new World(makeMap(), 2, 4, ['A', 'B']); w2.sandbox = true;
  for (const e of [...w2.ents.values()]) if (e.type === 'unit') w2.removeEnt(e, false);
  let pw = 0, vh = 0;
  const pass = (k: string) => { for (const e of w2.ents.values()) if (e.type === 'crate' && e.kind === k) return 1; return 0; };
  const t0 = w2.tick;
  for (let t = 0; t < sec(60 * 12); t++) { w2.step([]); }
  pw = [...w2.ents.values()].filter(e => e.type === 'crate' && e.kind === 'power').length;
  vh = [...w2.ents.values()].filter(e => e.type === 'crate' && e.kind === 'vehicle').length;
  ok(pw >= 2 && pw <= CRATES.power.max && vh === 1 && pass('crate') === 1 && w2.tick > t0, `crates appear over 12 minutes (power ${pw}, vehicle ${vh})`);
}

// ---------- AI uses it, deterministic ----------
function run(seed: number, l0: AiLevel, l1: AiLevel, mins = 25) {
  const w = new World(makeMap(), 2, seed, ['A', 'B']);
  const ais = [new AI(0, l0, seed + 1), new AI(1, l1, seed + 2)];
  const pending = new Map<number, Cmd[]>(); const n = { load: 0, unload: 0, boarded: 0, breach: 0, captured: 0, capturedHq: 0, crates: 0, power: 0, vehicle: 0, apcs: 0 };
  for (let t = 0; t < 20 * 60 * mins && w.winner < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) {
      if (c.t === 'load') n.load++; if (c.t === 'unload') n.unload++;
      const kk = w.tick + RULES.inputDelay; (pending.get(kk) || pending.set(kk, []).get(kk)!).push({ tick: kk, player: ai.me, c });
    }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
    for (const e of w.events) {
      if (e.t === 'load') n.boarded++; if (e.t === 'breach') n.breach++; if (e.t === 'captured') { n.captured++; if (e.kind === 'hq') n.capturedHq++; }
      if (e.t === 'crate') { n.crates++; if (e.kind === 'power') n.power++; if (e.kind === 'vehicle') n.vehicle++; }
      if (e.t === 'ready' && e.kind === 'apc') n.apcs++;
    }
  }
  return { h: w.hash(), n, min: w.tick / 1200, winner: w.winner, reason: w.winReason };
}
const tot: Record<string, number> = {};
for (const [a, b] of [['hard', 'normal'], ['normal', 'normal'], ['normal', 'easy'], ['hard', 'hard']] as [AiLevel, AiLevel][]) for (const seed of [1, 2]) {
  const r = run(seed, a, b);
  for (const [k, v] of Object.entries(r.n)) tot[k] = (tot[k] || 0) + v;
  console.log(`  ${a} vs ${b} seed ${seed}: ${r.min.toFixed(1)} min, winner ${r.winner} (${r.reason}) ${JSON.stringify(r.n)}`);
}
ok(tot.apcs > 0 && tot.boarded > 0 && tot.unload > 0, 'AI builds APCs, loads and unloads them');
ok(tot.captured > 0, 'AI captures buildings with engineers');
ok(tot.power > 0 && tot.crates > 0, 'AI grabs crates');
ok(run(5, 'hard', 'normal').h === run(5, 'hard', 'normal').h, 'same seed, same result (lockstep-safe)');
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
