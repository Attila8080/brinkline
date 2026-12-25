// What a commander power is worth: two equal mixed armies fight and one of them gets the power once, on its own middle
// (or on the enemy's, for the bombs). Then the other army is made bigger until the fight is even again: that extra is
// the power's worth in supply. Run on every processor core.
// Run:  npm run balance-powers -- worth [--n 16] [--powers repair,promote,airstrike,barrage] [--side us] [--share 0.4 (Field repair)] [--lifted 3 (units per Promote)] [--patch file.json]
import { fork } from 'child_process';
import { cpus } from 'os';
import './balance-sim'; // applies --patch
import { World } from '../src/sim';
import { MapDef } from '../src/map';
import { UNITS, POWERS, PowerKind, STRIKE, Side, sec } from '../src/data';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const N = +opt('n', '16'), SIDE = opt('side', 'us') as Side;
STRIKE.repairShare = +opt('share', String(STRIKE.repairShare)); STRIKE.promoteMax = +opt('lifted', String(STRIKE.promoteMax));
const FIELD: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 80, y: 80 }, { x: 3120, y: 1520 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
const MIX: Record<string, string[]> = { // about 1,000 supply and power each; more is added from the front of the list
  us: ['rifle', 'tank', 'rocket', 'rifle', 'tank', 'sniper', 'rocket', 'rifle', 'rifle'],
  china: ['guard', 'mantis', 'lance', 'guard', 'mantis', 'lance', 'mantis', 'guard', 'guard'],
};
const cost = (k: string) => UNITS[k].s + UNITS[k].p;
const army = (scale: number) => { const m = MIX[SIDE], want = m.reduce((s, k) => s + cost(k), 0) * scale, out: string[] = []; let v = 0; for (let i = 0; ; i++) { const k = m[i % m.length]; if (v + cost(k) / 2 > want) break; out.push(k); v += cost(k); } return { out, v }; };
const ON_ENEMY = ['airstrike', 'barrage'];

// share of its value the army with the power keeps, minus the share the other keeps
function fight(power: string, scale: number, rep: number) {
  const seat = rep % 2, w = new World(FIELD, 2, 40 + rep, ['A', 'B'], [0, 1], [SIDE, SIDE]);
  w.sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.ents.delete(e.id);
  const put = (a: string[], o: number) => a.map((k, i) => w.spawnUnit(k, o, (o ? 1950 : 1150) + (i % 3) * 34 + (rep * 13) % 20, 620 + Math.floor(i / 3) * 40 + (rep * 7) % 15).id);
  const A = army(1), B = army(scale), a = put(A.out, seat), b = put(B.out, 1 - seat);
  const alive = (ids: number[]) => ids.map(i => w.get(i)!).filter(Boolean);
  const mid = (ids: number[]) => { const u = alive(ids); return { x: u.reduce((s, e) => s + e.x, 0) / u.length, y: u.reduce((s, e) => s + e.y, 0) / u.length }; };
  let cast = power === 'none';
  for (let t = 0; t < sec(120) && alive(a).length && alive(b).length; t++) {
    const p = w.players[seat], list: any[] = [];
    p.cp = 30; p.tier = 3;
    if (t % 40 === 0) list.push({ tick: w.tick, player: seat, c: { t: 'amove', ids: alive(a).map(e => e.id), x: seat ? 1150 : 2000, y: 760 } }, { tick: w.tick, player: 1 - seat, c: { t: 'amove', ids: alive(b).map(e => e.id), x: seat ? 2000 : 1150, y: 760 } });
    if (!cast) {
      const us = alive(a), health = us.reduce((s, e) => s + e.hp / e.maxHp, 0) / a.length;
      // Promote before the fight, repair once it hurts, bombs as the armies meet
      const now = power === 'promote' ? t > 20 : power === 'repair' ? health < 0.75 : us.some(e => e.hp < e.maxHp);
      if (now) { const m = mid(ON_ENEMY.includes(power) ? b : a); list.push({ tick: w.tick, player: seat, c: { t: 'power', kind: power, x: m.x, y: m.y, dir: 2 } }); cast = true; }
    }
    w.step(list);
  }
  const left = (ids: number[], v: number) => alive(ids).reduce((s, e) => s + e.hp / e.maxHp * cost(e.kind), 0) / v;
  return left(a, A.v) > left(b, B.v) ? 1 : 0;
}
const SCALES = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.55, 1.7, 1.9];
if (process.send) {
  process.on('message', ([p, s, r]: [string, number, number]) => process.send!([p, s, fight(p, s, r)]));
  process.send('ready');
} else {
  const kinds = ['none', ...opt('powers', 'repair,promote,airstrike,barrage').split(',')], jobs: any[] = [], won: Record<string, number> = {};
  for (const k of kinds) for (const s of SCALES) for (let r = 0; r < N; r++) jobs.push([k, s, r]);
  let next = 0, open = 0;
  for (let c = 0; c < cpus().length; c++) {
    const kid = fork(process.argv[1], argv, { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); open++;
    kid.on('message', (m: any) => { if (m !== 'ready') won[m[0] + m[1]] = (won[m[0] + m[1]] || 0) + m[2]; if (next < jobs.length) kid.send(jobs[next++]); else kid.disconnect(); });
    kid.on('exit', () => {
      if (--open) return;
      const v = army(1).v;
      console.log(`${SIDE}, armies of ${v}. Wins of the army with the power, %, against an army this many times its size:\n` + ''.padEnd(11) + SCALES.map(s => ('x' + (army(s).v / v).toFixed(2)).padStart(7)).join('') + '   worth');
      const even = (k: string) => { let s = army(SCALES[0]).v; for (let i = 0; i < SCALES.length; i++) s += won[k + SCALES[i]] / N * ((army(SCALES[i + 1] ?? 2.1).v) - army(SCALES[i]).v); return s; };
      for (const k of kinds) console.log(k.padEnd(11) + SCALES.map(s => (won[k + s] / N * 100).toFixed(0).padStart(7)).join('') + (k === 'none' ? '' : `   ${Math.round(even(k) - even('none'))} supply for ${POWERS[k as PowerKind].cost} stars`));
    });
  }
}
