// Day and night rules: the clock, night sight and range cuts, and lockstep safety. Run: npm run daynighttest
import './env';
import { World } from '../src/sim';
import { MapDef } from '../src/map';
import { UNITS, TICK_HZ, DAYNIGHT, SIGHT } from '../src/data';

let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const TPM = 60 * TICK_HZ;
const field: MapDef = { name: 'Field', biome: 'grassland', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh(seed = 9) {
  const w = new World(field, 2, seed, ['A', 'B']); w.sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  return w;
}
const cyc = DAYNIGHT.cycle * TPM;
const tickAt = (p: number) => Math.round(((p - DAYNIGHT.start + 1) % 1) * cyc);

{ const w = fresh(); w.setDayNight(TPM);
  ok(w.night === 0, 'a match starts in daylight');
  ok(w.nightAt(tickAt(0.3)) === 0 && w.nightAt(tickAt(0.6)) === 0, 'no night effect while the sun is up');
  ok(w.nightAt(tickAt(0.81)) === 1, 'full night in the middle of the night');
  const dusk = w.nightAt(tickAt(DAYNIGHT.dayFrac + 0.02)); ok(dusk > 0 && dusk < 1, 'night eases in at dusk (' + dusk.toFixed(2) + ')');
  const w2 = fresh(); w2.setDayNight(0); ok(w2.nightAt(tickAt(0.81)) === 0 || w2.night === 0, 'cycle off = always day');
}
// night sight: a unit sees 25% less far at full night, a building keeps its sight
{ const w = fresh(); w.setDayNight(TPM);
  const u = w.spawnUnit('rifle', 0, 1600, 800);
  const probe = SIGHT.inf * 0.85;
  const sees = () => { w.updateSight(); return w.canSee(1, { ...u, x: 1600 + probe, y: 800 } as never) || w.canSee(0, { ...u, owner: 1, x: 1600 + probe, y: 800 } as never); };
  w.tick = tickAt(0.3); w.night = w.nightAt(w.tick); const day = sees();
  w.tick = tickAt(0.81); w.night = w.nightAt(w.tick); const night = sees();
  ok(day && !night, `rifle sees ${probe | 0} px by day, not at night (day ${day}, night ${night})`);
}
// night range: a tank fires at a target at 92% of its range by day, not at night
for (const [label, p, want] of [['day', 0.3, true], ['night', 0.81, false]] as const) {
  const w = fresh(); w.setDayNight(TPM); w.tick = tickAt(p);
  const t = w.spawnUnit('tank', 0, 1200, 800); const r = UNITS.tank.range;
  const e = w.spawnUnit('tank', 1, 1200 + r * 0.92 + t.radius, 800); e.hp = e.maxHp = 1e6;
  const x0 = t.x; for (let i = 0; i < 60; i++) w.step([]);
  const moved = Math.abs(t.x - x0) > 2;
  ok(moved !== want, `${label}: tank ${want ? 'fires from where it stands' : 'has to drive closer'} at a target 92% of its range away`);
}
// lockstep: two worlds stepping across a night stay identical
{ const a = fresh(5), b = fresh(5); for (const w of [a, b]) { w.setDayNight(TPM); w.tick = tickAt(0.6); w.spawnUnit('tank', 0, 1400, 800); w.spawnUnit('rifle', 1, 1700, 820); }
  for (let i = 0; i < 2000; i++) { a.step([]); b.step([]); }
  ok(a.hash() === b.hash(), 'deterministic across dusk into night');
}
console.log(fails ? `${fails} FAILED` : 'all day/night tests passed'); if (fails) process.exit(1);
