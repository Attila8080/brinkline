// Focused balance scenarios for features added after the round-2 pass (2026-12-20). Read-only on the game: imports the
// real sim and never edits src/. Same patch format as balance-sim.ts (--patch file.json) to try proposed numbers.
//
// Run:  npx esbuild test/balance-scenarios.ts --bundle --platform=node --outfile=/tmp/bs.js --log-level=warning && node /tmp/bs.js <mode> [--patch p.json] [--out dir]
//   supers   Warden vs Carrier head to head, and each super unit vs its own cost in ordinary units
//   bunker   3 squads in a wooden bunker vs attackers worth 1x / 1.5x / 2x the garrison (bunker included), and the same squads in the open
//   laser    how many of each unit it takes to neutralise a mast with a Level 1 / 2 / 3 laser, and what they lose doing it
//   height   equal armies across a cliff on an Elevated map: high side vs low side
//   all      everything above

import * as fs from 'fs';
import { World, Ent } from '../src/sim';
import { MapDef, mapFor } from '../src/map';
import * as DATA from '../src/data';
import { UNITS, BLDS, RULES, LASER, sec } from '../src/data';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const MODE = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'all';
const OUT = opt('out', ''), PATCH = opt('patch', '');
const lines: string[] = [];
const log = (s: string) => { console.log(s); lines.push(s); };
if (PATCH) {
  const p = JSON.parse(fs.readFileSync(PATCH, 'utf8')), D = DATA as any;
  for (const [k, v] of Object.entries(p.units || {})) Object.assign((UNITS as any)[k], v);
  for (const [k, v] of Object.entries(p.blds || {})) Object.assign((BLDS as any)[k], v);
  Object.assign(RULES, p.rules || {});
  for (const [k, v] of Object.entries(p.bunker || {})) D.BUNKER[k] = v;
  for (const [k, v] of Object.entries(p.carrier || {})) D.CARRIER[k] = v;
  for (const [k, v] of Object.entries(p.height || {})) D.HEIGHT[k] = v;
  (p.laser || []).forEach((v: any, i: number) => Object.assign(LASER.levels[i], v));
  log(`Patch applied: ${PATCH}`);
}

const cost = (k: string) => UNITS[k].s + UNITS[k].p;
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 80, y: 80 }, { x: 3120, y: 1520 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
function fresh(map: MapDef = field, seed = 7) {
  const w = new World(map, 2, seed, ['A', 'B'], [0, 1]);
  w.sandbox = true; w.incomeMul = [0, 0];
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.ents.delete(e.id);
  return w;
}
function spawnArmy(w: World, mix: Record<string, number>, owner: number, x: number, y: number, rep = 0) {
  const ids: number[] = []; let i = 0;
  for (const [k, n] of Object.entries(mix)) for (let j = 0; j < n; j++, i++)
    ids.push(w.spawnUnit(k, owner, x + (i % 4) * 34 * (owner ? 1 : -1) + (rep * 13) % 20, y + Math.floor(i / 4) * 38 - 60 + (i % 2) * rep * 3).id);
  return ids;
}
const valueLeft = (w: World, ids: number[]) => ids.reduce((s, id) => { const e = w.get(id); return s + (e ? e.hp / e.maxHp * cost(e.kind) : 0); }, 0);
const mixValue = (mix: Record<string, number>) => Object.entries(mix).reduce((s, [k, n]) => s + n * cost(k), 0);
const alive = (w: World, ids: number[]) => ids.some(id => w.get(id));
// armies attack-move at each other until one is gone (or the time runs out); returns share of value left for each
function brawl(w: World, A: number[], B: number[], ax: number, ay: number, bx: number, by: number, maxSec = 180) {
  const va = valueLeft(w, A), vb = valueLeft(w, B);
  let t = 0;
  for (; t < sec(maxSec) && alive(w, A) && alive(w, B); t++) {
    if (t % 40 === 0) w.step([{ tick: w.tick, player: 0, c: { t: 'amove', ids: A.filter(id => w.get(id)), x: bx, y: by } }, { tick: w.tick, player: 1, c: { t: 'amove', ids: B.filter(id => w.get(id)), x: ax, y: ay } }]);
    else w.step([]);
  }
  return { a: valueLeft(w, A) / va, b: valueLeft(w, B) / vb, sec: t / 20 };
}
// n units of kind k, as close to `budget` as whole units allow
const forBudget = (k: string, budget: number) => Math.max(1, Math.round(budget / cost(k)));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const summary: any = {};

// ---------- super units ----------
function supers() {
  log('\n=== SUPER UNITS (open field, 5 runs each; "left" = share of the winner\'s value still alive) ===');
  const res: any = {};
  const row = (label: string, a: Record<string, number>, b: Record<string, number>) => {
    let wa = 0, left = 0, secs = 0;
    for (let r = 0; r < 5; r++) {
      const w = fresh(field, 11 + r);
      const A = spawnArmy(w, a, 0, 1250, 760, r), B = spawnArmy(w, b, 1, 1950, 760, r);
      const x = brawl(w, A, B, 1250, 760, 1950, 760, 240);
      if (x.a > x.b) { wa++; left += x.a; } else left += x.b; secs += x.sec;
    }
    res[label] = { winA: wa / 5, left: left / 5, sec: secs / 5 };
    log(`${label.padEnd(46)} ${pct(wa / 5).padStart(5)} win   winner keeps ${pct(left / 5).padStart(4)}   ~${Math.round(secs / 5)} s`);
  };
  row('Carrier vs Warden', { carrier: 1 }, { warden: 1 });
  const wb = cost('warden'), cb = cost('carrier');
  for (const k of ['tank', 'rocket', 'rifle', 'gunship', 'scout']) row(`Warden (${wb}) vs ${forBudget(k, wb)} ${k}`, { warden: 1 }, { [k]: forBudget(k, wb) });
  for (const k of ['rifle', 'rocket', 'gunship', 'tank', 'sniper']) row(`Carrier (${cb}) vs ${forBudget(k, cb)} ${k}`, { carrier: 1 }, { [k]: forBudget(k, cb) });
  row(`Carrier vs Warden + ${forBudget('rifle', cb - wb)} rifle (same cost)`, { carrier: 1 }, { warden: 1, rifle: forBudget('rifle', cb - wb) });
  summary.supers = res;
}

// ---------- wooden bunker ----------
function bunker() {
  log('\n=== WOODEN BUNKER: 3 squads inside (bunker counted in the cost) vs attackers; 5 runs each ===');
  log('cell = garrison win rate (attackers dead or gone within 3 min)');
  const res: any = {};
  const garrisons: Record<string, string> = { '3 rifle': 'rifle', '3 rocket': 'rocket' };
  const attackers = ['rifle', 'rocket', 'scout', 'tank', 'sniper', 'gunship', 'artillery'];
  log('garrison'.padEnd(22) + 'vs'.padEnd(10) + ['1x', '1.5x', '2x', '(open, 1x)'].map(s => s.padStart(12)).join(''));
  for (const [gname, gk] of Object.entries(garrisons)) for (const ak of attackers) {
    const gval = 3 * cost(gk) + BLDS.bunker.s;
    let line = gname.padEnd(22) + ak.padEnd(10); res[gname + ' vs ' + ak] = {};
    for (const [lab, mul, inBunker] of [['1x', 1, true], ['1.5x', 1.5, true], ['2x', 2, true], ['open', 1, false]] as [string, number, boolean][]) {
      let wins = 0;
      for (let r = 0; r < 5; r++) {
        const w = fresh(field, 21 + r);
        const bx = 1500, by = 800;
        const G = spawnArmy(w, { [gk]: 3 }, 0, bx - 40, by, r);
        let bid = 0;
        if (inBunker) {
          const b = w.spawnBld('bunker', 0, bx, by, 0, -1, true); bid = b.id;
          w.step([{ tick: w.tick, player: 0, c: { t: 'load', ids: G, apc: b.id } }]);
          for (let i = 0; i < sec(6) && G.some(id => !w.get(id)!.gar); i++) w.step([]);
        }
        const A = spawnArmy(w, { [ak]: forBudget(ak, gval * mul) }, 1, 2300, by, r);
        let t = 0;
        for (; t < sec(180) && alive(w, A) && (alive(w, G) || (bid && w.get(bid))); t++) {
          if (t % 40 === 0) w.step([{ tick: w.tick, player: 1, c: { t: 'amove', ids: A.filter(id => w.get(id)), x: bx, y: by } }]); else w.step([]);
        }
        if (!alive(w, A) || (t >= sec(180) && alive(w, G))) wins++;
      }
      res[gname + ' vs ' + ak][lab] = wins / 5;
      line += pct(wins / 5).padStart(12);
    }
    log(line);
  }
  summary.bunker = res;
}

// ---------- mast laser ----------
function laser() {
  log('\n=== MAST LASER: fewest units that neutralise a held mast (laser shoots them while they stand on it), 3 runs each ===');
  const res: any = {};
  const kinds = ['rifle', 'rocket', 'scout', 'tank', 'apc'];
  const L = LASER.levels; let paid = 0;
  log('level (total cost)'.padEnd(26) + kinds.map(k => k.padStart(18)).join(''));
  for (let lv = 0; lv <= 3; lv++) {
    if (lv) paid += L[lv - 1].s + L[lv - 1].p;
    let line = (lv ? `L${lv} (${paid})` : 'no laser').padEnd(26); res['L' + lv] = {};
    for (const k of kinds) {
      let need = 0, lost = 0;
      for (let n = 1; n <= 12 && !need; n++) {
        let ok = 0, lv2 = 0;
        for (let r = 0; r < 3; r++) {
          const map: MapDef = { ...field, towers: [{ x: 1600, y: 800, value: 1 }] };
          const w = fresh(map, 31 + r);
          const tw = [...w.ents.values()].find(e => e.type === 'tower')!;
          tw.owner = 0; tw.capOwner = 0; tw.capProg = RULES.captureTicks; tw.laser = lv;
          const A = spawnArmy(w, { [k]: n }, 1, 1900, 800, r);
          w.step([{ tick: w.tick, player: 1, c: { t: 'move', ids: A, x: 1600, y: 800 } }]);
          let t = 0; for (; t < sec(90) && tw.owner === 0 && alive(w, A); t++) w.step([]);
          if (tw.owner !== 0) { ok++; lv2 += n * cost(k) - valueLeft(w, A); }
        }
        if (ok >= 2) { need = n; lost = lv2 / ok; }
      }
      res['L' + lv][k] = { need, lost };
      line += (need ? `${need} (lose ${Math.round(lost)})` : '>12').padStart(18);
    }
    log(line);
  }
  log(`(laser power drain at L1/L2/L3: ${L.map(l => l.drain).join(' / ')} per s of the mast's ${RULES.towerPower}/s)`);
  summary.laser = res;
}

// ---------- high ground ----------
function height() {
  log('\n=== HIGH GROUND: equal armies (~800 value) a cliff apart on Mesa Divide; high side vs low side, 5 runs ===');
  const map = mapFor(2, 'ffa', 'mesa-divide');
  const w0 = fresh(map);
  const g = w0.grid;
  // a high spot and a low spot ~200 px apart with flat, open ground round each
  const flat = (x: number, y: number, lv: number) => { for (let dx = -90; dx <= 90; dx += 30) for (let dy = -90; dy <= 90; dy += 30) { if (g.levelAt(x + dx, y + dy) !== lv || g.blocked[g.cellOf(x + dx, y + dy)]) return false; } return true; };
  let spot: { hx: number; hy: number; lx: number; ly: number } | null = null;
  for (let y = 200; y < map.h - 200 && !spot; y += 25) for (let x = 200; x < map.w - 200 && !spot; x += 25) {
    if (!flat(x, y, 1)) continue;
    for (const [dx, dy] of [[220, 0], [-220, 0], [0, 220], [0, -220]]) if (flat(x + dx, y + dy, 0)) { spot = { hx: x, hy: y, lx: x + dx, ly: y + dy }; break; }
  }
  if (!spot) { log('no cliff spot found'); return; }
  log(`(high ${spot.hx},${spot.hy}  low ${spot.lx},${spot.ly})`);
  const res: any = {};
  const pairs: [string, string][] = [['rifle', 'rifle'], ['rocket', 'rocket'], ['tank', 'tank'], ['tank', 'rocket'], ['rocket', 'tank'], ['sniper', 'rifle'], ['artillery', 'tank']];
  for (const [hk, lk] of pairs) {
    let wh = 0, left = 0;
    for (let r = 0; r < 5; r++) {
      const w = fresh(map, 41 + r);
      const H = spawnArmy(w, { [hk]: forBudget(hk, 800) }, 0, spot.hx, spot.hy, r), Lo = spawnArmy(w, { [lk]: forBudget(lk, 800) }, 1, spot.lx, spot.ly, r);
      // both sides hold and shoot: high side stays up top, low side stays below (no ramp walking)
      let t = 0;
      for (; t < sec(120) && alive(w, H) && alive(w, Lo); t++) w.step([]);
      const a = valueLeft(w, H) / mixValue({ [hk]: forBudget(hk, 800) }), b = valueLeft(w, Lo) / mixValue({ [lk]: forBudget(lk, 800) });
      if (a > b) { wh++; left += a; } else left += b;
    }
    // same fight on flat ground for comparison
    let wf = 0;
    for (let r = 0; r < 5; r++) {
      const w = fresh(field, 41 + r);
      const H = spawnArmy(w, { [hk]: forBudget(hk, 800) }, 0, 1500, 800, r), Lo = spawnArmy(w, { [lk]: forBudget(lk, 800) }, 1, 1720, 800, r);
      let t = 0; for (; t < sec(120) && alive(w, H) && alive(w, Lo); t++) w.step([]);
      if (valueLeft(w, H) / mixValue({ [hk]: forBudget(hk, 800) }) > valueLeft(w, Lo) / mixValue({ [lk]: forBudget(lk, 800) })) wf++;
    }
    res[`${hk} high vs ${lk} low`] = { high: wh / 5, flat: wf / 5, left: left / 5 };
    log(`${(hk + ' (high) vs ' + lk + ' (low)').padEnd(34)} high side wins ${pct(wh / 5).padStart(4)}, winner keeps ${pct(left / 5).padStart(4)}   (same fight on flat: ${pct(wf / 5)})`);
  }
  summary.height = res;
}

const t0 = Date.now();
if (MODE === 'supers' || MODE === 'all') supers();
if (MODE === 'bunker' || MODE === 'all') bunker();
if (MODE === 'laser' || MODE === 'all') laser();
if (MODE === 'height' || MODE === 'all') height();
log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(`${OUT}/scenarios-${MODE}.txt`, lines.join('\n') + '\n'); fs.writeFileSync(`${OUT}/scenarios-${MODE}.json`, JSON.stringify(summary, null, 1)); }
