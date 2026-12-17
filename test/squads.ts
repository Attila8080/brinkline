// Squads of 3 lose soldiers one at a time; healing never brings a fallen soldier back; fewer soldiers deal less damage.
// Run: npx esbuild test/squads.ts --bundle --platform=node --outfile=/tmp/squads.js && node /tmp/squads.js
import { World } from '../src/sim';
import { MapDef } from '../src/map';
import { UNITS } from '../src/data';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 300, y: 300 }, { x: 2900, y: 1300 }], sites: [], towers: [], crateSpots: [{ x: 1600, y: 80 }], rocks: [] };
function fresh() {
  const w = new World(field, 2, 9, ['A', 'B']); w.sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.removeEnt(e, false);
  return w;
}
{
  const w = fresh();
  const r = w.spawnUnit('rifle', 0, 1200, 800), k = w.spawnUnit('rocket', 0, 1200, 900), e = w.spawnUnit('engineer', 0, 1200, 1000), t = w.spawnUnit('tank', 0, 1200, 600);
  ok(r.men === 3 && k.men === 3 && e.men === 1 && t.men === 1, 'rifle + rocket squads start with 3 soldiers, others with 1');
  const third = r.maxHp / 3;
  w.hurt(r, third * 0.9, null); ok(r.men === 3, 'a scratch under a third: still 3');
  w.hurt(r, third * 0.2, null); ok(r.men === 2, 'past a third lost: one soldier falls');
  w.hurt(r, third, null); ok(r.men === 1 && r.hp > 0, 'past two thirds: down to the last soldier');
  // healing caps at the survivors' share
  r.hp = 1; w.hurt(r, 0, null);
  w.spawnUnit('engineer', 0, 1210, 810); // engineers heal what is near them
  for (let i = 0; i < 20 * 120; i++) w.step([]);
  ok(r.men === 1, 'two minutes of engineer healing: still 1 soldier');
  ok(Math.abs(r.hp - third) < 0.01, `healed only up to one soldier's share (${r.hp.toFixed(1)} of ${third.toFixed(1)})`);
  ok(w.hpCap(t) === t.maxHp, 'vehicles heal to full as before');
}
{ // damage scales with soldiers left
  const w = fresh();
  const a = w.spawnUnit('rifle', 0, 1200, 800), b = w.spawnUnit('rifle', 0, 1200, 900), tgt = w.spawnUnit('tank', 1, 1300, 800);
  const full = w.damageFrom(a, tgt);
  b.hp = b.maxHp * 0.5; w.hurt(b, 0, null);
  ok(b.men === 2 && Math.abs(w.damageFrom(b, tgt) - full * 2 / 3) < 1e-9, 'two soldiers deal 2/3 of the damage');
  b.hp = b.maxHp * 0.2; w.hurt(b, 0, null);
  ok(b.men === 1 && Math.abs(w.damageFrom(b, tgt) - full / 3) < 1e-9, 'one soldier deals 1/3');
}
{ // rank healing (Major/General) stops at the cap
  const w = fresh();
  const r = w.spawnUnit('rifle', 0, 1200, 800); w.setRank(r, 3);
  r.hp = r.maxHp * 0.3; w.hurt(r, 0, null);
  for (let i = 0; i < 20 * 200; i++) w.step([]);
  ok(r.men === 1 && r.hp <= r.maxHp / 3 + 1e-9, 'a General squad self-heals but not past its last soldier');
}
{ // bunker in/out keeps the soldier count
  const w = fresh();
  const r = w.spawnUnit('rifle', 0, 1200, 800); r.hp = r.maxHp * 0.6; w.hurt(r, 0, null);
  const men = r.men, h0 = w.hash(); r.men = 3; const h1 = w.hash(); r.men = men;
  ok(men === 2 && h0 !== h1, 'soldier count is part of the desync checksum');
}
console.log(fails ? `${fails} FAILED` : 'all squad tests passed');
process.exit(fails ? 1 : 0);
