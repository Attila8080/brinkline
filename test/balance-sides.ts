// Balance between sides: the same sim and bots as balance-sim.ts, one side against another.
// Run:  npm run balance-sides -- <mode> [--a china] [--b us] [options]      (a = the side being judged, b = its opponent)
//   xduel    equal-cost fights, every unit of a against every unit of b (value left, a minus b, in %)
//   xmix     equal-cost mixed armies at each stage of a match
//   xstrat   full 1v1 matches: five plans of a against five plans of b, seats swapped every game
//   xai      full 1v1 matches with the game's own computer player on both sides, per level
//   xround   every side against every other, all plans, on every processor core: one table for a rebalancing round
//            (--n games per plan pairing, default 2 = 50 games per pair of sides; --only ashen = just the pairs with that side; --teams us,china,veil = only these; --seed 9000 = other matches than usual;
//            --ai hard = the game's own computer player on both sides instead of the plans, --n games per pair of sides)
// Options:  --n 10 (games per pairing)   --patch file.json (as in balance-sim)   --row rush (one plan of a, to split the work)
//   xsiege  one unit massed, straight at the Command base of the computer player (b): --units rifle,guard --army 6 --levels normal,hard
//           --supers off (no superweapons)   --control 1 (b's plans on both sides: how even the test itself is)   --levels normal,hard
import { StratAI, STRATS, Strat } from './balance-sim';
import { World, Cmd } from '../src/sim';
import { mapFor, MapDef } from '../src/map';
import { AI, AI_PROFILES, AiLevel } from '../src/ai';
import { UNITS, BLDS, RULES, sec, Side, SIDES, sideOf, ALIEN_KEYS, raceKind, Alien } from '../src/data';
import { fork } from 'child_process';
import { cpus } from 'os';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const MODE = argv[0], N = +opt('n', '10'), ROW = opt('row', ''), CONTROL = opt('control', '') === '1';
const A = sideOf(opt('a', 'china')), B = sideOf(opt('b', 'us')), NA = SIDES[A].short, NB = SIDES[B].short;
if (opt('supers', '') === 'off') BLDS.super.tier = 9;
const cost = (k: string) => UNITS[k].s + UNITS[k].p;
type Army = Record<string, number>;
const value = (a: Army) => Object.keys(a).reduce((s, k) => s + a[k] * cost(k), 0);
// the three alien races play the same plans, each with its own units
const own = (r: Alien, a: Army): Army => Object.fromEntries(Object.entries(a).map(([k, n]) => [raceKind(r, k), n]));
const each = <T>(f: (r: Alien) => T) => Object.fromEntries(ALIEN_KEYS.map(r => [r, f(r)])) as Record<Alien, T>;

const FIELD: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 80, y: 80 }, { x: 3120, y: 1520 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
// share of its value side A keeps minus the share side B keeps; flip swaps the ends of the field
function fight(cn: Army, us: Army, rep: number, flip: boolean) {
  const sides: Side[] = flip ? [B, A] : [A, B], C = flip ? 1 : 0;
  const w = new World(FIELD, 2, 7 + rep, ['A', 'B'], [0, 1], sides);
  w.sandbox = true;
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.ents.delete(e.id);
  const put = (a: Army, o: number) => {
    const ids: number[] = []; let i = 0;
    for (const k in a) for (let j = 0; j < a[k]; j++, i++) ids.push(w.spawnUnit(k, o, (o ? 1950 : 1150) + (i % 3) * 30 + (rep * 13) % 20, 640 + Math.floor(i / 3) * 34 + (i % 2) * rep * 3).id);
    return ids;
  };
  const c = put(cn, C), u = put(us, 1 - C), alive = (ids: number[]) => ids.filter(i => w.get(i));
  for (let t = 0; t < sec(150); t++) {
    const a = alive(c), b = alive(u); if (!a.length || !b.length) break;
    w.step(t % 40 ? [] : [{ tick: w.tick, player: C, c: { t: 'amove', ids: a, x: C ? 1150 : 2000, y: 760 } }, { tick: w.tick, player: 1 - C, c: { t: 'amove', ids: b, x: C ? 2000 : 1150, y: 760 } }]);
  }
  const left = (ids: number[], v: number) => ids.reduce((s, i) => { const e = w.get(i); return s + (e ? e.hp / e.maxHp * cost(e.kind) : 0); }, 0) / v;
  return left(c, value(cn)) - left(u, value(us));
}

const MAPS = ['fault-line', 'mesa-divide', 'overwatch', 'long-dust', 'granite-pass'];
function match(ais: (w: World) => AI[], seed: number, i: number, sides: Side[], maxMin = 25) {
  const w = new World(mapFor(2, 'ffa', MAPS[i % MAPS.length]), 2, seed, ['A', 'B'], [0, 1], sides);
  const bots = ais(w), pending = new Map<number, Cmd[]>();
  for (let t = 0; t < sec(60) * maxMin && w.winTeam < 0; t++) {
    for (const a of bots) for (const c of a.update(w)) { const k = w.tick + RULES.inputDelay; (pending.get(k) || pending.set(k, []).get(k)!).push({ tick: k, player: a.me, c }); }
    const l = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick); w.step(l);
  }
  return w;
}

const PLANS: Record<Side, Record<string, Strat>> = {
  us: { rush: STRATS.rush, infantry: STRATS.infantry, armour: STRATS.armour, air: STRATS.air,
    combined: { ...STRATS.marks, name: 'Combined', mix: { rifle: 2, rocket: 1, sniper: 1, tank: 3 } } },
  china: {
    rush: { ...STRATS.rush, builds: ['barracks', 'pad', 'barracks', 'pad', 'pad'], mix: { runner: 3, lance: 1 } }, // Runners alone cannot take a base
    infantry: { ...STRATS.infantry, mix: { guard: 1, lance: 1 } },
    armour: { ...STRATS.armour, builds: ['pad', 'barracks', 'pad', 'garage', 'pad', 'garage', 'turret'], mix: { mantis: 4, runner: 1, lance: 1 } }, // Barracks first: its Garage has no fighting vehicle before Tier 2
    air: { ...STRATS.air, mix: { hornet: 4, guard: 1 } },
    combined: { ...STRATS.marks, name: 'Combined', mix: { guard: 2, lance: 1, mortar: 1, mantis: 3, porcupine: 1 } },
  },
  ...each(r => Object.fromEntries(Object.entries({
      rush: { ...STRATS.rush, mix: { skiff: 1 } },
      dogs: { ...STRATS.rush, name: 'Hound rush', builds: ['barracks', 'pad', 'barracks', 'pad', 'pad'], mix: { hound: 2, trooper: 2 } },
      infantry: { ...STRATS.infantry, mix: { trooper: 3, piercer: 3, hound: 1 } },
      armour: { ...STRATS.armour, mix: { drifter: 4, hound: 1, skiff: 1 } },
      air: { ...STRATS.air, mix: { manta: 4, trooper: 1 } },
      combined: { ...STRATS.marks, name: 'Combined', mix: { trooper: 2, piercer: 1, hound: 1, drifter: 3, aegis: 0.4 } },
    } as Record<string, Strat>).map(([k, p]) => [k, { ...p, mix: own(r, p.mix!) }]))),
  ashen: {
    rush: { ...STRATS.rush, mix: { coyote: 1 } },
    infantry: { ...STRATS.infantry, mix: { raider: 1, tube: 1 } },
    armour: { ...STRATS.armour, builds: ['pad', 'barracks', 'pad', 'garage', 'pad', 'garage', 'turret'], mix: { rattler: 3, tube: 2, raider: 2, flak: 1, coyote: 1 } },
    air: { ...STRATS.air, mix: { crow: 3, raider: 2, flak: 1 } },
    combined: { ...STRATS.marks, name: 'Combined', builds: ['pad', 'barracks', 'pad', 'garage', 'barracks', 'pad', 'turret'], mix: { raider: 2, tube: 3, rattler: 2, flak: 0.5, coyote: 2, rigger: 0.5 } },
  },
  android: {
    rush: { ...STRATS.rush, mix: { roller: 1 } },
    infantry: { ...STRATS.infantry, mix: { picket: 1, riveter: 1 } },
    armour: { ...STRATS.armour, mix: { anvil: 4, picket: 1 } },
    air: { ...STRATS.air, mix: { kite: 4, picket: 1 } },
    combined: { ...STRATS.marks, name: 'Combined', mix: { picket: 2, riveter: 1, anvil: 3 } },
  },
};
// typical armies at four stages of a match, about equal in cost
const STAGES = ['Tier 1 infantry', 'Tier 2 ground', 'Tier 2 with air', 'Tier 3'];
const ARMIES: Record<Side, Army[]> = {
  us: [{ rifle: 6, rocket: 5, scout: 2 }, { rifle: 4, rocket: 2, sniper: 3, tank: 3 }, { rifle: 4, rocket: 3, tank: 2, gunship: 3 }, { rifle: 3, rocket: 3, tank: 3, artillery: 2, gunship: 1 }],
  china: [{ guard: 5, lance: 4, runner: 2 }, { guard: 3, lance: 3, mortar: 2, mantis: 5 }, { guard: 3, lance: 2, mantis: 4, hornet: 3, porcupine: 1 }, { guard: 3, lance: 2, mantis: 4, comet: 2, porcupine: 2 }],
  android: [{ picket: 6, riveter: 5, roller: 2 }, { picket: 4, riveter: 3, anvil: 3 }, { picket: 4, riveter: 3, anvil: 2, kite: 3 }, { picket: 3, riveter: 3, anvil: 3, quiver: 2 }],
  ...each(r => ([{ trooper: 5, piercer: 3, hound: 2 }, { trooper: 3, piercer: 3, hound: 2, drifter: 2, aegis: 1 }, { trooper: 2, piercer: 2, drifter: 2, manta: 3 }, { trooper: 2, piercer: 2, hound: 1, drifter: 3, aegis: 1, needle: 1 }] as Army[]).map(a => own(r, a))),
  ashen: [{ raider: 7, tube: 5, coyote: 2 }, { raider: 6, tube: 5, rattler: 4, flak: 1, coyote: 2 }, { raider: 5, tube: 3, rattler: 3, crow: 4, flak: 2 }, { raider: 6, tube: 5, rattler: 3, drumfire: 2, flak: 2 }],
};

if (MODE === 'xduel') {
  const us = Object.values(SIDES[B].trains).flat().filter(k => UNITS[k].dmg > 0), cn = Object.values(SIDES[A].trains).flat().filter(k => UNITS[k].dmg > 0);
  const n = (k: string) => ({ [k]: Math.max(1, Math.round(1300 / cost(k))) });
  console.log(`${NA} value left minus ${NB} value left, %, equal cost (above 0: ${NA} wins)\n` + ''.padEnd(10) + us.map(k => k.padStart(10)).join(''));
  for (const c of cn) console.log(c.padEnd(10) + us.map(k => { let s = 0; for (let r = 0; r < N; r++) s += fight(n(c), n(k), r, r % 2 === 1); return (s / N * 100).toFixed(0).padStart(10); }).join(''));
}
if (MODE === 'xmix') {
  for (let i = 0; i < STAGES.length; i++) {
    const name = STAGES[i], u = ARMIES[B][i], c = { ...ARMIES[A][i] };
    if (A === 'ashen') { while (value(c) + 27 < value(u)) c.raider++; while (value(c) - 28 > value(u) && c.raider > 1) c.raider--; } // topped up to the same cost
    let s = 0, won = 0; for (let r = 0; r < N; r++) { const x = fight(c, u, r, r % 2 === 1); s += x; if (x > 0) won++; }
    console.log(`${name.padEnd(18)} ${NA} ${value(c)} v ${NB} ${value(u)}: ${NA} wins ${won}/${N}, margin ${(s / N * 100).toFixed(0)}`);
  }
}
if (MODE === 'xstrat') {
  const cols = PLANS[B], rows = CONTROL ? cols : PLANS[A]; let tot = 0, g = 0, mins = 0;
  console.log(`${CONTROL ? NB : NA} row v ${NB} column, row win %`.padEnd(33) + Object.keys(cols).map(k => k.padStart(9)).join(''));
  for (const c of Object.keys(rows)) {
    if (ROW && c !== ROW) continue;
    let line = c.padEnd(33);
    for (const u of Object.keys(cols)) {
      let won = 0;
      for (let i = 0; i < N; i++) {
        const seat = i % 2, seed = 3000 + i * 53, sides: Side[] = [B, B]; if (!CONTROL) sides[seat] = A;
        const w = match(() => [0, 1].map(p => new StratAI(p, p === seat ? rows[c] : cols[u], seed + p)), seed, i, sides);
        won += w.winTeam < 0 ? 0.5 : w.winner === seat ? 1 : 0; mins += w.tick / sec(60);
      }
      tot += won; g += N; line += ((won / N * 100).toFixed(0) + '%').padStart(9);
    }
    console.log(line);
  }
  console.log(`total ${tot} of ${g} (${(tot / g * 100).toFixed(1)}%), ${(mins / g).toFixed(1)} min a game`);
}
if (MODE === 'xai') {
  for (const lv of opt('levels', 'easy,normal,hard').split(',') as AiLevel[]) {
    let won = 0, mins = 0; const made: Record<string, number>[] = [{}, {}];
    for (let i = 0; i < N; i++) {
      const seat = i % 2, seed = 5000 + i * 71, sides: Side[] = [B, B]; sides[seat] = A;
      const w = match(x => { x.incomeMul = [AI_PROFILES[lv].income, AI_PROFILES[lv].income]; const sp = x.spawnUnit.bind(x); x.spawnUnit = (k, o, a, b) => { const m = made[o === seat ? 0 : 1]; m[k] = (m[k] || 0) + 1; return sp(k, o, a, b); }; return [0, 1].map(p => new AI(p, lv, seed + p)); }, seed, i, sides, 40);
      won += w.winTeam < 0 ? 0.5 : w.winner === seat ? 1 : 0; mins += w.tick / sec(60);
    }
    console.log(`${lv.padEnd(8)} ${NA} wins ${won}/${N}, ${(mins / N).toFixed(1)} min a game; trained: ${made.map((m, i) => (i ? NB + ' ' : NA + ' ') + Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / N).toFixed(1)}`).join(', ')).join('; ')}`);
  }
}

const SEED = +opt('seed', '3000'), AI_LEVEL = opt('ai', '') as AiLevel | '';
// One unit massed and sent straight at the Command base, the way people play it, against the computer player. The plans above go for masts first
// and never showed that six rifle squads took a whole base (found by a playtester, 2026-12-26).
if (MODE === 'xsiege') {
  const levels = opt('levels', 'normal,hard').split(',') as AiLevel[], army = +opt('army', '6');
  const home = (k: string) => (UNITS[k].from === 'barracks' ? ['pad', 'barracks', 'pad', 'barracks', 'pad', 'pad'] : ['pad', 'garage', 'pad', 'garage', 'pad', 'pad']);
  for (const k of opt('units', 'rifle,rocket,scout,guard,lance,runner').split(',')) {
    const side = (Object.keys(SIDES) as Side[]).find(s => Object.values(SIDES[s].trains).flat().includes(k))!, out: string[] = [];
    for (const lv of levels) {
      let won = 0, mins = 0;
      for (let g = 0; g < N; g++) {
        const seat = g % 2, sides: Side[] = [B, B]; sides[seat] = side;
        const plan: Strat = { name: k, prof: { maxTier: UNITS[k].tier, tier2: UNITS[k].tier > 1 ? 3 : 99 }, builds: home(k), mix: { [k]: 1 }, siege: army };
        const w = match(x => { x.incomeMul[1 - seat] = AI_PROFILES[lv].income; return [0, 1].map(p => (p === seat ? new StratAI(p, plan, SEED + g * 53) : new AI(p, lv, SEED + g * 53 + 1))); }, SEED + g * 53, g, sides);
        if (w.winner === seat) { won++; mins += w.tick / sec(60); }
      }
      out.push(`${lv} ${won}/${N}${won ? ` in ${(mins / won).toFixed(1)} min` : ''}`.padEnd(26));
    }
    console.log(k.padEnd(10) + out.join(''));
  }
}

// One round: the same seeds and maps every time, so two patches can be compared game by game.
interface Job { a: Side; b: Side; pa: string; pb: string; i: number }
interface Done { job: Job; score: number; min: number; made: Record<string, number>[]; lost: Record<string, number>[]; tier: number[] }
function play(j: Job): Done {
  const seat = j.i % 2, seed = SEED + j.i * 53, sides: Side[] = [j.b, j.b]; sides[seat] = j.a;
  const made: Record<string, number>[] = [{}, {}], lost: Record<string, number>[] = [{}, {}], row = (o: number) => (o === seat ? 0 : 1);
  const w = match(x => {
    const spawn = x.spawnUnit.bind(x), gone = (x as any).removeEnt.bind(x);
    x.spawnUnit = (k, o, px, py) => { const m = made[row(o)]; m[k] = (m[k] || 0) + 1; return spawn(k, o, px, py); };
    (x as any).removeEnt = (e: any, died: boolean) => { if (died && e.type === 'unit') { const m = lost[row(e.owner)]; m[e.kind] = (m[e.kind] || 0) + 1; } return gone(e, died); };
    if (AI_LEVEL) { x.incomeMul = [AI_PROFILES[AI_LEVEL].income, AI_PROFILES[AI_LEVEL].income]; return [0, 1].map(p => new AI(p, AI_LEVEL, seed + p)); }
    return [0, 1].map(p => new StratAI(p, p === seat ? PLANS[j.a][j.pa] : PLANS[j.b][j.pb], seed + p));
  }, seed, j.i, sides);
  return { job: j, score: w.winTeam < 0 ? 0.5 : w.winner === seat ? 1 : 0, min: w.tick / sec(60), made, lost, tier: [w.players[seat].tier, w.players[1 - seat].tier] };
}
if (MODE === 'xround' && process.send) {
  process.on('message', (j: Job) => process.send!(play(j)));
  process.send('ready');
} else if (MODE === 'xround') {
  const G = +opt('n', '2'), only = opt('only', ''), keys = (Object.keys(SIDES) as Side[]).filter(t => opt('teams', Object.keys(SIDES).join()).split(',').includes(t)), jobs: Job[] = [];
  let c = 0;
  for (let x = 0; x < keys.length; x++) for (let y = x + 1; y < keys.length; y++) {
    if (only && keys[x] !== only && keys[y] !== only) continue;
    if (AI_LEVEL) { for (let g = 0; g < G; g++) jobs.push({ a: keys[x], b: keys[y], pa: AI_LEVEL, pb: AI_LEVEL, i: g }); continue; }
    for (const pa of Object.keys(PLANS[keys[x]])) for (const pb of Object.keys(PLANS[keys[y]])) {
      if (pa === 'dogs' || pb === 'dogs') continue; // a dogs-only army is no real plan: it cannot hurt vehicles or buildings
      for (let g = 0; g < G; g++) jobs.push({ a: keys[x], b: keys[y], pa, pb, i: g + c % 10 });
      c++;
    }
  }
  const all: Done[] = []; let next = 0, open = 0;
  const report = () => {
    const pct = (r: number[]) => (r.length ? (r.reduce((a, b) => a + b, 0) / r.length * 100).toFixed(0) + '%' : '-');
    const res = (f: (s: Side, o: Side, plan: string) => boolean) => all.flatMap(d => [...(f(d.job.a, d.job.b, d.job.pa) ? [d.score] : []), ...(f(d.job.b, d.job.a, d.job.pb) ? [1 - d.score] : [])]);
    console.log(`\n${all.length} games, ${(all.reduce((a, d) => a + d.min, 0) / all.length).toFixed(1)} min a game. Row side's wins:\n` + ''.padEnd(10) + keys.map(k => k.padStart(9)).join('') + '      all');
    for (const s of keys) console.log(s.padEnd(10) + keys.map(o => (o === s ? '-' : pct(res((a, b) => a === s && b === o))).padStart(9)).join('') + pct(res(a => a === s)).padStart(9));
    if (!AI_LEVEL) console.log('\nEach plan of a side against everything the others do:');
    if (!AI_LEVEL) for (const s of keys) console.log(s.padEnd(10) + Object.keys(PLANS[s]).filter(p => p !== 'dogs').map(p => `${p} ${pct(res((a, _, q) => a === s && q === p))}`.padStart(16)).join(''));
    console.log('\nTrained a game (share lost):');
    for (const s of keys) {
      const m: Record<string, number> = {}, l: Record<string, number> = {}; let n = 0;
      for (const d of all) for (const [i, k] of [d.job.a, d.job.b].entries()) if (k === s) { n++; for (const u in d.made[i]) m[u] = (m[u] || 0) + d.made[i][u]; for (const u in d.lost[i]) l[u] = (l[u] || 0) + d.lost[i][u]; }
      console.log(s.padEnd(10) + Object.keys(m).sort((a, b) => m[b] - m[a]).map(u => `${u} ${(m[u] / n).toFixed(1)} (${((l[u] || 0) / m[u] * 100).toFixed(0)}%)`).join(', '));
    }
  };
  for (let k = 0; k < Math.min(cpus().length, jobs.length); k++) {
    const kid = fork(process.argv[1], argv, { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); open++;
    kid.on('message', (m: Done | 'ready') => { if (m !== 'ready') all.push(m); if (next < jobs.length) kid.send(jobs[next++]); else kid.disconnect(); });
    kid.on('exit', code => { if (code) { console.error('a worker stopped: ' + code); process.exitCode = 1; } if (!--open) report(); });
  }
}
