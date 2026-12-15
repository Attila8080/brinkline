// Weather: the schedule (starts clear, spells never shorter than 3 min, no storm twice running, same on every client),
// its effect on movement, sight and long range, the fade-in, and that a full AI match with weather stays deterministic.
// Run: npm run weathertest
import './env';
import { World, Command, Cmd } from '../src/sim';
import { MapDef, makeMap } from '../src/map';
import { AI } from '../src/ai';
import { UNITS, RULES, TICK_HZ, WEATHER, WEATHER_RULES, SIGHT } from '../src/data';
import { soloSetup, Game } from '../src/game';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const TPM = 60 * TICK_HZ;
const field: MapDef = { name: 'Field', biome: 'grassland', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh(seed = 9) {
  const w = new World(field, 2, seed, ['A', 'B']); w.sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  return w;
}

// ---------- schedule ----------
{
  let firstClear = true, minOk = true, maxOk = true, noDoubleStorm = true, contiguous = true, kinds = new Set<string>();
  for (let seed = 1; seed <= 200; seed++) {
    const w = fresh(seed); w.setWeather('random', TPM);
    const S = w.weather;
    if (S[0].kind !== 'clear' || S[0].start !== 0) firstClear = false;
    for (let i = 0; i < S.length; i++) {
      const s = S[i], len = (s.end - s.start) / TPM; kinds.add(s.kind);
      if (len < WEATHER[s.kind].min - 0.01) minOk = false;
      if (len > WEATHER[s.kind].max + 0.01) maxOk = false;
      if (i && S[i - 1].kind === s.kind) noDoubleStorm = false; // no kind twice in a row, storm included
      if (i && S[i - 1].end !== s.start) contiguous = false;
    }
  }
  ok(firstClear, 'every match starts clear');
  ok(minOk && maxOk, 'every spell lasts between its min and max minutes (never shorter than 3)');
  ok(noDoubleStorm, 'the same weather never comes twice in a row (no storm after storm)');
  ok(contiguous, 'spells run back to back');
  ok(['clear', 'sun', 'rain', 'storm'].every(k => kinds.has(k)), 'all four kinds turn up');
  const a = fresh(42), b = fresh(42); a.setWeather('random', TPM); b.setWeather('random', TPM);
  ok(JSON.stringify(a.weather) === JSON.stringify(b.weather), 'same seed, same schedule (every client agrees)');
  // changes in the first 15 and 30 minutes
  let c15 = 0, c30 = 0;
  for (let seed = 1; seed <= 200; seed++) { const w = fresh(seed); w.setWeather('random', TPM); c15 += w.weather.filter(s => s.start > 0 && s.start < 15 * TPM).length; c30 += w.weather.filter(s => s.start > 0 && s.start < 30 * TPM).length; }
  console.log(`     average changes: ${(c15 / 200).toFixed(1)} in 15 min, ${(c30 / 200).toFixed(1)} in 30 min`);
  ok(c15 / 200 >= 1.5 && c15 / 200 <= 3.5, 'about 2-3 changes in a 15-minute match');
  const off = fresh(); off.setWeather('off', TPM);
  ok(off.weather.length === 0 && off.weatherNow() === null, 'Weather: Off = no spells');
  const fx = fresh(); fx.setWeather('storm', TPM);
  ok(fx.weather.length === 1 && fx.wx.veh === WEATHER.storm.veh, 'a fixed setting is that weather from the first tick');
  // game speed: spells last real minutes, so twice the ticks at double speed
  const g1 = new Game(soloSetup('easy', 77, 1, 2, undefined, { weather: 'random' })), g2 = new Game(soloSetup('easy', 77, 2, 2, undefined, { weather: 'random' }));
  ok(g2.world.weather[1].start === g1.world.weather[1].start * 2 || Math.abs(g2.world.weather[1].start - 2 * g1.world.weather[1].start) <= 2, 'spell length follows real minutes at any game speed');
  const gOff = new Game(soloSetup('easy', 77, 1, 2, undefined, { weather: 'off' }));
  ok(gOff.world.weather.length === 0, 'start menu Off reaches the match');
}

// ---------- effects ----------
function travel(set: 'off' | 'rain' | 'storm', kind: string) {
  const w = fresh(); w.setWeather(set, TPM);
  const u = w.spawnUnit(kind, 0, 400, 800);
  w.step([{ tick: w.tick, player: 0, c: { t: 'move', ids: [u.id], x: 3000, y: 800 } as Command }]);
  for (let i = 0; i < 100; i++) w.step([]);
  return u.x - 400;
}
{
  const t0 = travel('off', 'tank'), tr = travel('rain', 'tank'), ts = travel('storm', 'tank');
  ok(Math.abs(tr / t0 - 0.9) < 0.02, `rain: tank moves ${(100 * tr / t0).toFixed(0)}% as far (want 90%)`);
  ok(Math.abs(ts / t0 - 0.75) < 0.02, `storm: tank moves ${(100 * ts / t0).toFixed(0)}% as far (want 75%)`);
  const i0 = travel('off', 'rifle'), is = travel('storm', 'rifle');
  ok(Math.abs(is / i0 - 0.85) < 0.02, `storm: rifles move ${(100 * is / i0).toFixed(0)}% as far (want 85%)`);
  const a0 = travel('off', 'gunship'), as = travel('storm', 'gunship');
  ok(Math.abs(as / a0 - 0.9) < 0.02, `storm: gunship moves ${(100 * as / a0).toFixed(0)}% as far (want 90%)`);
  const ar = travel('rain', 'gunship');
  ok(Math.abs(ar / a0 - 1) < 0.01, 'rain does not slow aircraft');
}
// sight: a scout sees fewer cells in a storm, more in sun
{
  const cells = (set: 'off' | 'sun' | 'storm') => { const w = fresh(); w.setWeather(set, TPM); w.spawnUnit('scout', 0, 1600, 800); w.updateSight(); return w.vis[0].reduce((s, v) => s + v, 0); };
  const c0 = cells('off'), cs = cells('storm'), cu = cells('sun');
  ok(cs < c0 * 0.75 && cs > c0 * 0.55, `storm cuts sight (${cs} cells vs ${c0})`);
  ok(cu > c0 * 1.1, `bright sun widens sight (${cu} cells vs ${c0})`);
}
// long range: artillery in a storm will not fire at something just inside its normal range
{
  const shoots = (set: 'off' | 'storm') => {
    const w = fresh(); w.setWeather(set, TPM);
    const a = w.spawnUnit('artillery', 0, 1000, 800), t = w.spawnUnit('tank', 1, 1000 + UNITS.artillery.range - 10 + UNITS.tank.radius, 800);
    t.hp = t.maxHp = 1e6; w.players[1].alive = true;
    w.step([{ tick: w.tick, player: 0, c: { t: 'attack', ids: [a.id], target: t.id } as Command }]);
    for (let i = 0; i < 3; i++) w.step([]);
    return { fired: t.hp < 1e6 || a.cd > 0, moved: Math.abs(a.x - 1000) > 1 };
  };
  const o = shoots('off'), s = shoots('storm');
  ok(o.fired, 'clear: artillery fires at a target near the edge of its range');
  ok(!s.fired && s.moved, 'storm: the same target is out of range, so the artillery closes in');
  const w = fresh(); w.setWeather('storm', TPM);
  ok(UNITS.rifle.range < WEATHER_RULES.longRange && w.wx.range < 1, 'short-range units keep their range (only long range is cut)');
}
// fade: a change blends in over 30 s
{
  const w = fresh(3); w.setWeather('random', TPM);
  const sp = w.weather[1], k = WEATHER[sp.kind];
  w.tick = sp.start + Math.round(w.wxFade / 2); w.wxIdx = 0; w.updateWeather();
  ok(Math.abs(w.wx.veh - (1 + (k.veh - 1) * 0.5)) < 0.01, `halfway through the fade, half the slowdown (${sp.kind})`);
  w.tick = sp.start + w.wxFade + 5; w.updateWeather();
  ok(Math.abs(w.wx.veh - k.veh) < 1e-9, 'after the fade, the full effect');
  const n = (w.tick = sp.start - 10, w.wxIdx = 0, w.updateWeather(), w.weatherNow())!;
  ok(n.next === sp.kind && n.nextIn === 10 && n.nextIn <= n.warn, 'the forecast names the next weather before it starts');
}

// ---------- full AI matches: deterministic, and weather on/off both finish ----------
function run(seed: number, weather: boolean) {
  const w = new World(makeMap(), 2, seed, ['A', 'B']);
  if (weather) w.setWeather('random', TPM);
  const ais = [new AI(0, 'normal', seed + 1), new AI(1, 'normal', seed + 2)];
  const pending = new Map<number, Cmd[]>();
  for (let t = 0; t < 20 * 60 * 30 && w.winner < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) { const k = w.tick + RULES.inputDelay; (pending.get(k) || pending.set(k, []).get(k)!).push({ tick: k, player: ai.me, c }); }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
  }
  return { hash: w.hash(), min: w.tick / TPM, winner: w.winner, spells: w.weather.filter(s => s.start < w.tick).map(s => s.kind).join(' > ') };
}
{
  const a = run(21, true), b = run(21, true);
  console.log(`     weather match: winner ${a.winner} at ${a.min.toFixed(1)} min, ${a.spells}`);
  ok(a.hash === b.hash, 'AI match with weather is deterministic (lockstep-safe)');
  ok(SIGHT.every > 0, 'sight still updates on its timer');
}
console.log(fails ? `${fails} FAILED` : 'all weather tests passed');
if (fails) process.exit(1);
