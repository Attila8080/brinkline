// Basic infantry cannot take a base by itself, and base guns are worth building (playtest, 2026-12-26: six rifle squads
// took a Command base with two guns). Run: npm run basetest
import { World, Ent } from '../src/sim';
import { mapFor, MAPS } from '../src/map';
import { sec, Side, SIDE_KEYS, SCOUTS, UNITS } from '../src/data';

let bad = 0; const ok = (c: boolean, m: string) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
// n units of kind k go straight for a US Command base with nobody home but its guns; what is left of its health (0 = destroyed)
function siege(side: Side, k: string, n: number, guns: number) {
  const map = mapFor(2, 'ffa', 'fault-line'), w = new World(map, 2, 7, ['A', 'B'], [0, 1], [side, 'us']);
  for (const e of [...w.ents.values()]) if (e.type === 'unit') w.ents.delete(e.id);
  const hq = w.get(w.players[1].hq)!; w.incomeMul = [0, 0];
  for (let i = 0; i < guns; i++) {
    w.players[1].supply = 500; w.step([{ tick: w.tick, player: 1, c: { t: 'build', base: hq.id, slot: i * 2, kind: 'turret' } }]);
    for (let t = 0; t < sec(20); t++) w.step([]);
  }
  if ([...w.ents.values()].filter(e => e.kind === 'turret' && e.built).length !== guns) throw new Error('the guns were not built');
  const L = Math.hypot(map.w / 2 - hq.x, map.h / 2 - hq.y), x = hq.x + (map.w / 2 - hq.x) / L * 330, y = hq.y + (map.h / 2 - hq.y) / L * 330, ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(w.spawnUnit(k, 0, x + (i % 4) * 30 - 45, y + Math.floor(i / 4) * 30).id);
  const alive = () => ids.filter(i => w.get(i)); let h: Ent | undefined = hq;
  for (let t = 0; t < sec(120) && h && alive().length; t++) { w.step(t % 40 ? [] : [{ tick: w.tick, player: 0, c: { t: 'attack', ids: alive(), target: hq.id } }]); h = w.get(hq.id); }
  return h ? h.hp / h.maxHp : 0;
}
const pct = (x: number) => Math.round(x * 100) + '%';
for (const [side, k] of [['us', 'rifle'], ['china', 'guard'], ['china', 'runner'], ['ashen', 'raider'], ['android', 'picket'], ['elders', 'elders_trooper'], ['shards', 'shards_trooper'], ['veil', 'trooper']] as [Side, string][]) {
  const a = siege(side, k, 6, 0), b = siege(side, k, 6, 2);
  ok(a > 0.8, `6 ${k} squads against a bare base: ${pct(a)} left`); ok(b > 0.9, `... against a base with 2 guns: ${pct(b)} left`);
}
const r = siege('us', 'rocket', 6, 2), t = siege('us', 'tank', 6, 2);
ok(r > 0.5, `2 guns hold 6 Rocket squads: ${pct(r)} left`); ok(t === 0, `6 Tanks still break 2 guns and the base: ${pct(t)} left`);
// eight slots round the Command base, on open ground on every map, with room between them; scouts without a Garage
{
  for (const m of MAPS) {
    const w = new World(mapFor(m.players, 'ffa', m.id), m.players, 1, Array(m.players).fill('a'), [0, 1, 2, 3].slice(0, m.players)); let clear = true;
    for (const p of w.players) { const hq = w.get(p.hq)!, at = hq.slots.map((_, i) => w.slotPos(hq, i)), l = w.grid.levelAt(hq.x, hq.y);
      at.forEach((a, i) => { const b = at[(i + 1) % at.length]; if (Math.hypot(a.x - b.x, a.y - b.y) < 140) clear = false;
        for (const [x, y] of [[0, 0], [36, 0], [-36, 0], [0, 36], [0, -36]]) if (a.x + x < 0 || a.y + y < 0 || a.x + x > w.map.w || a.y + y > w.map.h || w.grid.levelAt(a.x + x, a.y + y) !== l || w.grid.blocked[w.grid.cellOf(a.x + x, a.y + y)]) clear = false; }); }
    if (!clear) ok(false, `${m.name}: a slot stands on blocked ground`);
  }
  ok(true, `slots checked on ${MAPS.length} maps`);
  for (const side of SIDE_KEYS) {
    const w = new World(mapFor(2, 'ffa', 'fault-line'), 2, 3, ['A', 'B'], [0, 1], [side, 'us']), k = SCOUTS[side], n = w.countUnits(0, k, true);
    w.step([{ tick: w.tick, player: 0, c: { t: 'train', bld: w.players[0].hq, kind: k } }]); for (let i = 0; i < sec(12); i++) w.step([]);
    ok(UNITS[k].tier === 1 && [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0 && e.kind === k).length === n + 1, `${side}: the Command base trains a ${UNITS[k].name}`);
  }
}
console.log(bad ? bad + ' FAILED' : 'all passed'); if (bad) process.exitCode = 1;
