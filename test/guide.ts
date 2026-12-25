// Unit guide: its damage numbers match the simulation, and every unit and building of every side has a sentence and a picture.
// Run: npm run guidetest
import { existsSync } from 'fs';
import { World } from '../src/sim';
import { UNITS, BLDS, SIDE_KEYS, baseOf } from '../src/data';
import { entries, mult, threats, picOf, TEXT } from '../src/guide';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const field: any = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
const w = new World(field, 2, 9, ['A', 'B'], [0, 1], ['us', 'china']);
const hq = [...w.ents.values()].find(e => e.kind === 'hq' && e.owner === 1)!;
const wrong: string[] = []; let n = 0;
const a = Object.keys(UNITS).map(k => w.spawnUnit(k, 0, 1000, 800)), b = Object.keys(UNITS).map(k => w.spawnUnit(k, 1, 1100, 800));
for (const x of a) for (const y of [...b, hq]) {
  const d = UNITS[x.kind], real = d.dmg && w.canHit(d, y) ? w.damageFrom(x, y) / d.dmg : 0, said = y === hq ? mult(d, 'bld') : mult(d, UNITS[y.kind].cls, y.kind); n++;
  if (Math.abs(real - said) > 1e-9) wrong.push(`${x.kind} v ${y.kind}: match ${real}, guide ${said}`);
}
ok(!wrong.length, `${n} damage multipliers match the simulation ${wrong.join('; ')}`);
for (const s of SIDE_KEYS) {
  const es = entries(s), no = es.filter(e => !TEXT[baseOf(e.key)]).map(e => e.key), np = es.filter(e => !existsSync(`guide/${picOf(e, s)}.webp`)).map(e => e.key);
  ok(!no.length, `${s}: all ${es.length} entries have a sentence ${no}`); ok(!np.length, `${s}: all have a picture ${np}`);
}
const us = entries('us'), cn = entries('china');
ok(us.some(e => e.key === 'bunker') && !us.some(e => e.key === 'trench') && cn.some(e => e.key === 'trench') && !cn.some(e => e.key === 'bunker'), 'bunkers for the US, trenches for China');
ok(threats(us.find(e => e.key === 'warden')!).some(([u, m]) => u.key === 'carrier' && m === 3), 'the Carrier does triple damage to the Warden');
ok(Object.keys(BLDS).every(k => k === 'bonewall' || TEXT[k]), 'every building has a sentence (a Bone wall is a power, not a building you put up)');
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
