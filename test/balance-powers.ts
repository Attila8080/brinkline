// What a commander power is worth: two equal mixed armies fight and one of them gets the power once, on its own middle
// (or on the enemy's, for the bombs). Then the other army is made bigger until the fight is even again: that extra is
// the power's worth in supply. Run on every processor core.
// Run:  npm run balance-powers -- worth [--side us] [--foe china (else the same side)] [--n 16] [--powers repair,promote | all] [--set takeover.max:2,howl.cost:9 (numbers of one power)]
//       [--sp howl:0.7,mines:4 (numbers in SIDE_POWER)] [--air 1 (aircraft in both armies)] [--defend 1 (the army with the power stands and waits)] [--patch file.json]
import { fork } from 'child_process';
import { cpus } from 'os';
import './balance-sim'; // applies --patch
import { World, Rng } from '../src/sim';
import { MapDef } from '../src/map';
import { UNITS, PowerKind, SIDE_POWER, Side, sec, powerOf, powersFor } from '../src/data';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const N = +opt('n', '16'), SIDE = opt('side', 'us') as Side, FOE = opt('foe', SIDE) as Side;
for (const kv of opt('sp', '').split(',').filter(Boolean)) { const [k, v] = kv.split(':'); (SIDE_POWER as any)[k] = +v; }
for (const kv of opt('set', '').split(',').filter(Boolean)) { const [path, v] = kv.split(':'), [k, f] = path.split('.'); (powerOf(SIDE, k as PowerKind) as any)[f] = +v; }
const FLIER: Record<Side, string> = { us: 'gunship', china: 'hornet', ashen: 'crow', android: 'kite', elders: 'elders_manta', shards: 'shards_manta', veil: 'manta' };
const DEFEND = opt('defend', '') === '1';
const FIELD: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 80, y: 80 }, { x: 3120, y: 1520 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
const MIX: Record<string, string[]> = { // about 1,000 supply and power each; more is added from the front of the list
  us: ['rifle', 'tank', 'rocket', 'rifle', 'tank', 'sniper', 'rocket', 'rifle', 'rifle'],
  ashen: ['raider', 'rattler', 'tube', 'raider', 'coyote', 'tube', 'raider', 'flak', 'tube', 'raider', 'raider', 'tube'],
  android: ['picket', 'anvil', 'riveter', 'picket', 'anvil', 'riveter', 'picket', 'picket'],
  elders: ['elders_trooper', 'elders_drifter', 'elders_piercer', 'elders_hound', 'elders_trooper', 'elders_drifter', 'elders_piercer', 'elders_trooper'],
  shards: ['shards_trooper', 'shards_drifter', 'shards_piercer', 'shards_hound', 'shards_trooper', 'shards_drifter', 'shards_piercer', 'shards_trooper'],
  veil: ['trooper', 'drifter', 'piercer', 'hound', 'trooper', 'drifter', 'piercer', 'trooper'],
  china: ['guard', 'mantis', 'lance', 'guard', 'mantis', 'lance', 'mantis', 'guard', 'guard'],
};
if (opt('air', '')) for (const k in MIX) MIX[k] = MIX[k].flatMap((u, i) => (i % 3 === 0 ? [u, FLIER[k as Side]] : [u]));
const cost = (k: string) => UNITS[k].s + UNITS[k].p;
const total = (m: string[]) => m.reduce((s, k) => s + cost(k), 0);
const army = (scale: number, side = FOE) => { const m = MIX[side], want = total(MIX[SIDE]) * scale, out: string[] = []; let v = 0; for (let i = 0; ; i++) { const k = m[i % m.length]; if (v + cost(k) / 2 > want) break; out.push(k); v += cost(k); } return { out, v }; };
const ON_ENEMY = ['airstrike', 'barrage', 'cruise', 'emp', 'carpet', 'rockets', 'takeover', 'stasis', 'howl', 'storm', 'quake', 'gunship', 'wrecks'];
const HURT = ['repair', 'surge', 'reboot'], EARLY = ['ambush', 'fade', 'mask', 'pounce', 'minefield', 'wall', 'trench', 'sentry', 'screen'], BETWEEN = ['minefield', 'wall', 'sentry'];

// share of its value the army with the power keeps, minus the share the other keeps
function fight(power: string, scale: number, rep: number) {
  const seat = rep % 2, w = new World(FIELD, 2, 40 + rep, ['A', 'B'], [0, 1], seat ? [FOE, SIDE] : [SIDE, FOE]);
  w.sandbox = true; w.seen[seat].fill(1);
  const R = new Rng(1000 + rep); // no two fights start quite alike
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.ents.delete(e.id);
  const put = (a: string[], o: number) => a.map((k, i) => w.spawnUnit(k, o, (o ? 1950 : 1150) + (i % 3) * 34 + R.int(50) - 25, 620 + Math.floor(i / 3) * 40 + R.int(50) - 25).id);
  const A = army(1, SIDE), B = army(scale), a = put(A.out, seat), b = put(B.out, 1 - seat);
  // everybody who fights for that side now, reinforcements too (not Mirage's copies; a vehicle taken over still belongs to its owner)
  const alive = (ids: number[]) => { const o = ids === a ? seat : 1 - seat; return [...w.ents.values()].filter(e => e.type === 'unit' && !e.decoy && (e.jackT ? e.jackOf : e.owner) === o); };
  const mid = (ids: number[]) => { const u = alive(ids); return { x: u.reduce((s, e) => s + e.x, 0) / u.length, y: u.reduce((s, e) => s + e.y, 0) / u.length }; };
  let cast = power === 'none';
  for (let t = 0; t < sec(120) && alive(a).length && alive(b).length; t++) {
    const p = w.players[seat], list: any[] = [];
    p.cp = 30; p.tier = 3; p.popCap = 300; p.loadout = powersFor(SIDE); for (const q of w.players) q.popCap = 300;
    if (t % 40 === 0 && !DEFEND) list.push({ tick: w.tick, player: seat, c: { t: 'amove', ids: alive(a).map(e => e.id), x: seat ? 1150 : 2000, y: 760 } });
    if (t % 40 === 0) list.push({ tick: w.tick, player: 1 - seat, c: { t: 'amove', ids: alive(b).map(e => e.id), x: seat ? 2000 : 1150, y: 760 } });
    if (!cast) {
      const us = alive(a), them = alive(b), health = us.reduce((s, e) => s + e.hp / e.maxHp, 0) / a.length, A = mid(a), B = mid(b);
      const gap = Math.hypot(A.x - B.x, A.y - B.y), hit = us.some(e => e.hp < e.maxHp) || them.some(e => e.hp < e.maxHp);
      // Promote before the fight, hiding, mines and walls as they close in, healing once it hurts, the rest as the armies meet
      const now = power === 'promote' ? t > 20 : power === 'wrecks' ? w.wrecks.length >= 4 : HURT.includes(power) ? health < 0.75 : DEFEND && !ON_ENEMY.includes(power) ? t > 5 : EARLY.includes(power) ? gap < 480 || hit : us.some(e => e.hp < e.maxHp);
      if (now) {
        const m = ON_ENEMY.includes(power) ? B : A, k = BETWEEN.includes(power) ? Math.min(0.5, 170 / (gap || 1)) : 0;
        list.push({ tick: w.tick, player: seat, c: { t: 'power', kind: power, x: m.x + (B.x - A.x) * k, y: m.y + (B.y - A.y) * k, dir: BETWEEN.includes(power) ? 0 : 2 } }); cast = true;
      }
    } else if (power === 'trench' && t % 20 === 0) for (const b2 of w.ents.values()) if (b2.kind === 'trench') { // two squads into each
      const inf = alive(a).filter(e => UNITS[e.kind].cls === 'inf' && !e.gar && e.order.t !== 'load').sort((p, q) => Math.hypot(p.x - b2.x, p.y - b2.y) - Math.hypot(q.x - b2.x, q.y - b2.y)).slice(0, 2 - w.occupants(b2).length);
      if (inf.length) list.push({ tick: w.tick, player: seat, c: { t: 'load', ids: inf.map(e => e.id), apc: b2.id } });
    }
    w.step(list);
  }
  const left = (ids: number[], v: number) => alive(ids).reduce((s, e) => s + e.hp / e.maxHp * cost(e.kind), 0) / v;
  return left(a, A.v) > left(b, B.v) ? 1 : 0;
}
const SCALES = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.65, 1.8];
if (process.send) {
  process.on('message', ([p, s, r]: [string, number, number]) => process.send!([p, s, fight(p, s, r)]));
  process.send('ready');
} else {
  const kinds = ['none', ...(opt('powers', 'all') === 'all' ? powersFor(SIDE).filter(k => !['flare', 'drop', 'spy', 'airlift', 'aircover', 'bounty', 'scrap', 'blackout'].includes(k)) : opt('powers', '').split(','))], jobs: any[] = [], won: Record<string, number> = {};
  for (const k of kinds) for (const s of SCALES) for (let r = 0; r < N; r++) jobs.push([k, s, r]);
  let next = 0, open = 0;
  for (let c = 0; c < cpus().length; c++) {
    const kid = fork(process.argv[1], argv, { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); open++;
    kid.on('message', (m: any) => { if (m !== 'ready') won[m[0] + m[1]] = (won[m[0] + m[1]] || 0) + m[2]; if (next < jobs.length) kid.send(jobs[next++]); else kid.disconnect(); });
    kid.on('exit', () => {
      if (--open) return;
      const v = army(1, SIDE).v;
      console.log(`${SIDE}${FOE === SIDE ? '' : ' against ' + FOE}, armies of ${v}. Wins of the army with the power, %, against an army this many times its size:\n` + ''.padEnd(11) + SCALES.map(s => ('x' + (army(s).v / v).toFixed(2)).padStart(7)).join('') + '   worth');
      const even = (k: string) => { let s = army(SCALES[0]).v; for (let i = 0; i < SCALES.length; i++) s += won[k + SCALES[i]] / N * ((army(SCALES[i + 1] ?? 2).v) - army(SCALES[i]).v); return s; };
      for (const k of kinds) console.log(k.padEnd(11) + SCALES.map(s => (won[k + s] / N * 100).toFixed(0).padStart(7)).join('') + (k === 'none' ? '' : `   ${Math.round(even(k) - even('none'))} supply for ${powerOf(SIDE, k as PowerKind).cost} stars, ${Math.round((even(k) - even('none')) / powerOf(SIDE, k as PowerKind).cost)} each`));
    });
  }
}
