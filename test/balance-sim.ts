// Balance simulation suite. Read-only on the game: it imports the real sim and AI, never edits src/.
// Proposed stat changes can be tried without touching data.ts by passing a patch file (see PATCH below).
//
// Run:  npm run balance -- <mode> [options]      (try a proposal: npm run balance -- all --patch test/balance-patches/round1.json)
//   duel     cost-equal fights between every pair of unit types on an open field (counter triangle check)
//   strat    full 1v1 matches on Fault Line: AI strategies (rush, infantry, armour, air, tech, balanced) round-robin
//   mirror   balanced AI vs balanced AI: start-side fairness, unit usage, time to win
//   curve    difficulty curve: bots at 15 / 25 / 40 APM vs every AI level
//   all      everything above
// Options:  --weather random|rain|storm|sun (matches; default off)   --n 10 (seeds per pairing)   --patch path/to/patch.json   --out results/dir   --quiet   --map fault-line,mesa-divide (2-player map ids, games rotate)
// Patch file: { "units": { "tank": { "hp": 520 } }, "blds": { "turret": { "s": 140 } }, "rules": { "counterMul": 1.6 }, "tiers": { "2": { "time": 40 } }, "ai": { "hard": { "income": 0.9 } }, "strike": { "airDmg": 120 }, "powers": { "drop": { "cost": 7 } }, "cp": { "trickle": 0.04 } }
// (cd values are in ticks: 20 ticks = 1 second.)

import * as fs from 'fs';
import { World, Cmd, Command, Ent } from '../src/sim';
import { mapFor, MapDef } from '../src/map';
import { AI, AI_PROFILES, AiLevel, AiProfile } from '../src/ai';
import * as DATA from '../src/data';
import { RULES, UNITS, BLDS, TIERS, sec } from '../src/data';

// ---------- options ----------
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const MODE = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'all';
const N = +opt('n', '10');
const WEATHER_SET = opt('weather', 'off');
const OUT = opt('out', '');
const QUIET = argv.includes('--quiet');
const PATCH = opt('patch', '');
const MAPS_OPT = opt('map', 'fault-line').split(','); // one or more 2-player map ids (e.g. mesa-divide,highmoor,overwatch); games rotate through them
const log = (s: string) => { if (!QUIET) console.log(s); lines.push(s); };
const lines: string[] = [];

if (PATCH) {
  const p = JSON.parse(fs.readFileSync(PATCH, 'utf8'));
  for (const [k, v] of Object.entries(p.units || {})) Object.assign((UNITS as any)[k], v);
  for (const [k, v] of Object.entries(p.blds || {})) Object.assign((BLDS as any)[k], v);
  for (const [k, v] of Object.entries(p.tiers || {})) Object.assign((TIERS as any)[k], v);
  for (const [k, v] of Object.entries(p.ai || {})) Object.assign((AI_PROFILES as any)[k], v);
  Object.assign(RULES, p.rules || {});
  const D = DATA as any; // commander powers (only present once powers are in the game)
  if (p.strike && D.STRIKE) Object.assign(D.STRIKE, p.strike);
  if (p.cp && D.CP) Object.assign(D.CP, p.cp);
  for (const [k, v] of Object.entries(p.powers || {})) if (D.POWERS?.[k]) Object.assign(D.POWERS[k], v);
  log(`Patch applied: ${PATCH} ${JSON.stringify(p)}`);
}

// ---------- instrumentation (wraps sim methods, does not change results) ----------
interface KindStats { built: number; died: number; dmg: number; dmgCounter: number; killValue: number }
let track: Record<string, KindStats> = {};
const ks = (k: string) => (track[k] ||= { built: 0, died: 0, dmg: 0, dmgCounter: 0, killValue: 0 });
const valueOf = (e: Ent) => e.type === 'unit' ? UNITS[e.kind].s + UNITS[e.kind].p : e.kind === 'hq' ? 1000 : BLDS[e.kind].s + BLDS[e.kind].p;
let counting = false;
const P = World.prototype as any;
const origHurt = P.hurt, origRemove = P.removeEnt, origSpawn = P.spawnUnit;
P.hurt = function (t: Ent, dmg: number, by: Ent | null, byOwner?: number, blast?: boolean) {
  if (counting && by && t.hp > 0) {
    const s = ks(by.kind), dealt = Math.min(dmg, t.hp);
    s.dmg += dealt;
    if (by.type === 'unit' && t.type === 'unit' && UNITS[by.kind].strong.includes(UNITS[t.kind].cls)) s.dmgCounter += dealt;
    if (t.hp - dmg <= 0 && (t.type === 'unit' || t.type === 'bld')) s.killValue += valueOf(t);
  }
  return origHurt.call(this, t, dmg, by, byOwner, blast);
};
P.removeEnt = function (e: Ent, died: boolean) { if (counting && died && e.type === 'unit') ks(e.kind).died++; return origRemove.call(this, e, died); };
P.spawnUnit = function (kind: string, owner: number, x: number, y: number) { if (counting) ks(kind).built++; return origSpawn.call(this, kind, owner, x, y); };

// ---------- strategies ----------
// Each strategy is the real AI with a different profile, build list and unit mix. Its orders still pass
// through the same reaction-time and APM budget as the base AI.
export interface Strat { name: string; prof: Partial<AiProfile>; builds?: string[]; mix?: Record<string, number>; siege?: number } // siege: this many units, then straight at the Command base
export const BASE: AiProfile = { ...AI_PROFILES.normal, income: 1, armyCap: 40, waveMax: 36, apm: 30 };
export const STRATS: Record<string, Strat> = {
  balanced: { name: 'Balanced (current AI, counters)', prof: {} },
  rush: { name: 'Scout rush', prof: { firstAttack: 2.5, attackAt: 8, grow: 2, pause: 20, maxTier: 1, tier2: 99 }, builds: ['garage', 'pad', 'garage', 'pad', 'pad'], mix: { scout: 1 } },
  infantry: { name: 'Infantry spam (T1 only)', prof: { firstAttack: 4, attackAt: 14, maxTier: 1, tier2: 99 }, builds: ['pad', 'barracks', 'pad', 'barracks', 'pad', 'turret'], mix: { rifle: 1, rocket: 1 } },
  armour: { name: 'Tank push', prof: { firstAttack: 6, attackAt: 16, tier2: 3.5, maxTier: 2 }, builds: ['pad', 'garage', 'pad', 'barracks', 'pad', 'garage', 'turret'], mix: { tank: 4, scout: 1, rocket: 1 } },
  air: { name: 'Gunship air', prof: { firstAttack: 6, attackAt: 14, tier2: 3, maxTier: 2 }, builds: ['pad', 'barracks', 'pad', 'garage', 'airpad', 'pad', 'airpad'], mix: { gunship: 4, rifle: 1 } },
  marks: { name: 'Infantry + snipers', prof: { firstAttack: 6, attackAt: 14, tier2: 3, maxTier: 2 }, builds: ['pad', 'barracks', 'pad', 'garage', 'barracks', 'pad', 'turret'], mix: { rifle: 2, rocket: 1, sniper: 2 } },
  genrush: { name: 'Generator rush (tanks)', prof: { firstAttack: 4, attackAt: 12, tier2: 1.5, maxTier: 2 }, builds: ['gen', 'garage', 'pad', 'pad', 'barracks', 'garage', 'pad'], mix: { tank: 4, scout: 1 } },
  tech: { name: 'Turtle to Warden + artillery', prof: { firstAttack: 13, attackAt: 24, tier2: 3, tier3: 7.5 }, builds: ['pad', 'barracks', 'turret', 'pad', 'garage', 'pad', 'turret', 'airpad'], mix: { warden: 6, artillery: 2, tank: 1, rifle: 1, rocket: 1 } },
};

// how much bigger an army a side gathers before it attacks (the Ashen win far less without it)
const PLAN_BULK: Partial<Record<DATA.Side, number>> = { ashen: 1.4, elders: 1.15, veil: 1.1 };

export class StratAI extends AI {
  p: AiProfile;
  wave = new Set<number>(); // units of a siege plan that have set off
  constructor(me: number, public st: Strat, seed: number, base: AiProfile = BASE) { super(me, 'normal', seed); this.p = { ...base, ...st.prof }; this.attackAt = this.p.attackAt; }
  get prof() { return this.p; }
  // fixed here, apart from the computer player's own habits (ai.ts), so that teaching it something does not move these results
  habits(w: World) { return { taste: {}, bulk: PLAN_BULK[w.players[this.me].side] ?? 1, tech: 0 }; }
  think(w: World): Command[] {
    const out = super.think(w);
    if (!this.st.builds && !this.st.mix) return out;
    const pl = w.players[this.me];
    const mine = [...w.ents.values()].filter(e => e.owner === this.me && e.type === 'bld');
    const res: Command[] = [];
    for (const c of out) {
      if (c.t === 'build' && this.st.builds) continue; // replaced below
      if (c.t === 'train' && this.st.mix) {
        const b = w.get(c.bld)!; const opts = (DATA.trainsOf(b.kind, pl.side) || []).filter(k => this.st.mix![k] && UNITS[k].tier <= pl.tier
          && !(UNITS[k].unique && w.countUnits(this.me, k, true) > 0) && pl.supply >= UNITS[k].s && pl.power >= UNITS[k].p);
        if (!opts.length) continue;
        let tot = opts.reduce((a, k) => a + this.st.mix![k], 0), r = this.rng.next() * tot, pick = opts[0];
        for (const k of opts) { r -= this.st.mix![k]; if (r <= 0) { pick = k; break; } }
        res.push({ ...c, kind: pick });
        continue;
      }
      res.push(c);
    }
    if (this.st.siege) { // straight at the Command base with everything, past masts and derricks, and new units follow
      const army = [...w.ents.values()].filter(e => e.owner === this.me && e.type === 'unit' && UNITS[e.kind].dmg > 0 && this.st.mix![e.kind]), foe = w.players.find(p => p.alive && w.isEnemy(this.me, p.id));
      const mineIds = new Set(army.map(u => u.id));
      for (let i = res.length - 1; i >= 0; i--) { const c = res[i] as any; if (c.ids && c.ids.some((id: number) => mineIds.has(id))) { c.ids = c.ids.filter((id: number) => !mineIds.has(id)); if (!c.ids.length) res.splice(i, 1); } }
      const home = army.filter(u => !this.wave.has(u.id)), goal = foe && w.get(foe.hq);
      if (home.length >= this.st.siege) for (const u of home) this.wave.add(u.id); // wave after wave, never one by one
      const d2 = (a: any, b: any) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2, foes = [...w.ents.values()].filter(e => e.type === 'unit' && w.isEnemy(this.me, e.owner) && w.canSee(this.me, e));
      const fight: number[] = [], hit: number[] = [];
      if (goal) for (const u of army) if (this.wave.has(u.id)) { // soldiers on the way and round the base first, then the base itself
        if (d2(u, goal) > 420 ** 2 || foes.some(f => d2(f, u) < 260 ** 2)) { if (u.order.t !== 'amove') fight.push(u.id); } else if (u.order.t !== 'attack') hit.push(u.id);
      }
      if (fight.length) res.push({ t: 'amove', ids: fight, x: goal!.x, y: goal!.y });
      if (hit.length) res.push({ t: 'attack', ids: hit, target: goal!.id });
      for (const u of army) if (u.abilCd <= 0 && UNITS[u.kind].ability.kind !== 'speed' && foe && w.get(foe.hq) && Math.hypot(u.x - w.get(foe.hq)!.x, u.y - w.get(foe.hq)!.y) < 280) res.push({ t: 'ability', ids: [u.id] });
    }
    if (this.st.builds && !mine.some(b => !b.built)) {
      const have: Record<string, number> = {}, tally: Record<string, number> = {};
      for (const b of mine) have[b.kind] = (have[b.kind] || 0) + 1;
      for (const k of this.st.builds) {
        tally[k] = (tally[k] || 0) + 1;
        if ((have[k] || 0) >= tally[k]) continue;
        const d = BLDS[k], cost = w.costOf(k, this.me);
        if (d.tier <= pl.tier && pl.supply >= cost.s && pl.power >= cost.p) {
          const bases = mine.filter(b => (b.kind === 'hq' || b.kind === 'outpost') && b.built);
          for (const b of bases) { const slot = b.slots.indexOf(0); if (slot >= 0) { res.push({ t: 'build', base: b.id, slot, kind: k }); break; } }
        }
        break;
      }
    }
    return res;
  }
}

// ---------- match runner ----------
interface Result { winSeat: number; min: number; reason: string; stats: any[]; t2: number[] }
function match(makeAis: (w: World, seed: number) => AI[], seed: number, incomeMul?: number[], maxMin = 30): Result {
  const w = new World(mapFor(2, 'ffa', MAPS_OPT[Math.floor(seed / 7) % MAPS_OPT.length]), 2, seed, ['A', 'B'], [0, 1]);
  if (WEATHER_SET !== 'off') w.setWeather(DATA.weatherOf(WEATHER_SET), 60 * DATA.TICK_HZ);
  if (incomeMul) w.incomeMul = incomeMul.slice();
  const ais = makeAis(w, seed);
  const pending = new Map<number, Cmd[]>();
  counting = true;
  const t2 = [-1, -1];
  for (let t = 0; t < 20 * 60 * maxMin && w.winTeam < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) { const k = w.tick + RULES.inputDelay; (pending.get(k) || pending.set(k, []).get(k)!).push({ tick: k, player: ai.me, c }); }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
    if (t % 20 === 0) for (const p of w.players) if (p.tier >= 2 && t2[p.id] < 0) t2[p.id] = w.tick / 1200;
  }
  counting = false;
  return { winSeat: w.winTeam < 0 ? -1 : w.winner, min: w.tick / 1200, reason: w.winReason || 'time limit', stats: w.players.map(p => ({ ...p.stats, tier: p.tier })), t2 };
}
const reasonShort = (r: string) => r.startsWith('Held') ? 'masts' : r.startsWith('All') ? 'bases' : r;

// ---------- per-unit table ----------
function unitTable(title: string) {
  log(`\n${title}`);
  log('unit        built  died  dmg/built  kill value / cost  counter dmg%');
  const rows = Object.entries(track).filter(([k]) => UNITS[k] || BLDS[k]?.gun).sort((a, b) => b[1].dmg - a[1].dmg);
  for (const [k, s] of rows) {
    const cost = UNITS[k] ? (UNITS[k].s + UNITS[k].p) * Math.max(1, s.built) : 0;
    log(`${k.padEnd(10)} ${String(s.built).padStart(6)} ${String(s.died).padStart(5)} ${(s.built ? s.dmg / s.built : 0).toFixed(0).padStart(10)} ${(cost ? (s.killValue / cost).toFixed(2) : '  (building)').padStart(18)} ${(s.dmg ? s.dmgCounter / s.dmg * 100 : 0).toFixed(0).padStart(12)}%`);
  }
}

// ---------- modes ----------
const summary: any = { n: N, patch: PATCH || null };

function duel() {
  log('\n=== DUEL: equal-cost armies (1200 supply+power each) on an open field, 5 runs per pair ===');
  log('Cell = attacker row vs defender column: % of runs row won, then share of its army value left (0.0-1.0).');
  const kinds = ['scout', 'rifle', 'rocket', 'sniper', 'tank', 'gunship', 'artillery'];
  const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 80, y: 80 }, { x: 3120, y: 1520 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
  const fight = (a: string, b: string, rep: number) => {
    const w = new World(field, 2, 7 + rep, ['A', 'B'], [0, 1]);
    w.sandbox = true;
    for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.ents.delete(e.id);
    const army = (k: string, owner: number, x: number) => {
      const n = Math.max(1, Math.round(1200 / (UNITS[k].s + UNITS[k].p)));
      const ids: number[] = [];
      for (let i = 0; i < n; i++) ids.push(w.spawnUnit(k, owner, x + (i % 3) * 30 + (rep * 13) % 20, 640 + Math.floor(i / 3) * 34 + (i % 2) * rep * 3).id);
      return { ids, value: n * (UNITS[k].s + UNITS[k].p) };
    };
    const A = army(a, 0, 1150), B = army(b, 1, 1950);
    w.step([{ tick: 0, player: 0, c: { t: 'amove', ids: A.ids, x: 2000, y: 760 } }, { tick: 0, player: 1, c: { t: 'amove', ids: B.ids, x: 1150, y: 760 } }]);
    const left = (ids: number[]) => ids.reduce((s, id) => { const e = w.get(id); return s + (e ? e.hp / e.maxHp * (UNITS[e.kind].s + UNITS[e.kind].p) : 0); }, 0);
    for (let t = 0; t < sec(120); t++) {
      if (!A.ids.some(id => w.get(id)) || !B.ids.some(id => w.get(id))) break;
      if (t % 40 === 0) w.step([{ tick: w.tick, player: 0, c: { t: 'amove', ids: A.ids.filter(id => w.get(id)), x: 2000, y: 760 } }, { tick: w.tick, player: 1, c: { t: 'amove', ids: B.ids.filter(id => w.get(id)), x: 1150, y: 760 } }]);
      else w.step([]);
    }
    const la = left(A.ids) / A.value, lb = left(B.ids) / B.value;
    return la > lb ? la : -lb;
  };
  const grid: Record<string, Record<string, { win: number; left: number }>> = {};
  log('vs'.padEnd(10) + kinds.map(k => k.padStart(11)).join(''));
  for (const a of kinds) {
    grid[a] = {};
    let row = a.padEnd(10);
    for (const b of kinds) {
      if (a === b) { row += '—'.padStart(11); continue; }
      let wins = 0, left = 0;
      for (let r = 0; r < 5; r++) { const x = fight(a, b, r); if (x > 0) { wins++; left += x; } }
      grid[a][b] = { win: wins / 5, left: wins ? left / wins : 0 };
      row += `${Math.round(wins / 5 * 100)}% ${(wins ? left / wins : 0).toFixed(2)}`.padStart(11);
    }
    log(row);
  }
  summary.duel = grid;
}

function strat() {
  const keys = Object.keys(STRATS);
  log(`\n=== STRATEGIES: round-robin 1v1 on ${MAPS_OPT.join(', ')}, ${N} seeds per pairing, seats swapped every game ===`);
  track = {};
  const table: Record<string, Record<string, number>> = {}, mins: Record<string, number[]> = {};
  for (const a of keys) { table[a] = {}; mins[a] = []; }
  const reasons: Record<string, number> = {};
  const t2s: Record<string, number[]> = {}; for (const a of keys) t2s[a] = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const a = keys[i], b = keys[j]; let wa = 0, wb = 0, dr = 0;
    for (let s = 0; s < N; s++) {
      const seed = 2000 + s * 53, aSeat = s % 2;
      const r = match(w => [0, 1].map(p => new StratAI(p, STRATS[p === aSeat ? a : b], seed + p)), seed);
      if (r.winSeat === aSeat) wa++; else if (r.winSeat < 0) dr++; else wb++;
      reasons[reasonShort(r.reason)] = (reasons[reasonShort(r.reason)] || 0) + 1;
      if (r.winSeat >= 0) mins[r.winSeat === aSeat ? a : b].push(r.min);
      if (r.t2[aSeat] >= 0) t2s[a].push(r.t2[aSeat]); if (r.t2[1 - aSeat] >= 0) t2s[b].push(r.t2[1 - aSeat]);
    }
    table[a][b] = (wa + dr / 2) / N; table[b][a] = (wb + dr / 2) / N;
  }
  log('row vs column = row win rate'.padEnd(34) + keys.map(k => k.slice(0, 8).padStart(9)).join('') + '   overall');
  const overall: Record<string, number> = {};
  for (const a of keys) {
    const vals = keys.filter(b => b !== a).map(b => table[a][b]);
    overall[a] = vals.reduce((x, y) => x + y, 0) / vals.length;
    log(STRATS[a].name.padEnd(34) + keys.map(b => (a === b ? '—' : Math.round(table[a][b] * 100) + '%').padStart(9)).join('') + `${Math.round(overall[a] * 100)}%`.padStart(10)
      + `   avg win at ${mins[a].length ? (mins[a].reduce((x, y) => x + y, 0) / mins[a].length).toFixed(1) : '-'} min`
      + `   tier 2 at ${t2s[a].length ? (t2s[a].reduce((x, y) => x + y, 0) / t2s[a].length).toFixed(1) + ' min' : 'never'}`);
  }
  log(`How games ended: ${Object.entries(reasons).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  unitTable('Units across all strategy games:');
  summary.strat = { table, overall, reasons, units: track };
}

function mirror() {
  log(`\n=== MIRROR: balanced AI vs balanced AI, ${N * 2} seeds ===`);
  track = {};
  let seat0 = 0, seat1 = 0, draws = 0; const ms: number[] = []; const reasons: Record<string, number> = {};
  let t2 = 0, t3 = 0;
  for (let s = 0; s < N * 2; s++) {
    const seed = 5000 + s * 31;
    const r = match(w => [0, 1].map(p => new StratAI(p, STRATS.balanced, seed + p)), seed);
    if (r.winSeat === 0) seat0++; else if (r.winSeat === 1) seat1++; else draws++;
    if (r.winSeat >= 0) ms.push(r.min);
    reasons[reasonShort(r.reason)] = (reasons[reasonShort(r.reason)] || 0) + 1;
    for (const st of r.stats) { if (st.tier >= 2) t2++; if (st.tier >= 3) t3++; }
  }
  ms.sort((a, b) => a - b);
  log(`Left start ${seat0} wins, right start ${seat1} wins, ${draws} draws (30 min cap).`);
  if (ms.length) log(`Time to win: median ${ms[ms.length >> 1].toFixed(1)} min, fastest ${ms[0].toFixed(1)}, slowest ${ms[ms.length - 1].toFixed(1)} (game minutes).`);
  log(`How games ended: ${Object.entries(reasons).map(([k, v]) => `${k} ${v}`).join(', ')}. Reached tier 2: ${t2}/${N * 4} players, tier 3: ${t3}/${N * 4}.`);
  unitTable('Units in mirror games:');
  summary.mirror = { seat0, seat1, draws, minutes: ms, reasons, units: track };
}

function curve() {
  log(`\n=== DIFFICULTY CURVE: bot (controller-like, no handicap) vs each AI level, ${N} seeds ===`);
  const apms = [15, 25, 40];
  const levels: AiLevel[] = ['recruit', 'easy', 'normal', 'hard'];
  log('bot APM'.padEnd(10) + levels.map(l => l.padStart(16)).join(''));
  const out: any = {};
  for (const apm of apms) {
    const bot: AiProfile = { ...AI_PROFILES.normal, thinkEvery: apm >= 40 ? 20 : 30, apm, income: 1, armyCap: 40, queue: 2, firstAttack: 6, attackAt: 14, grow: 6, waveMax: 36, pause: 45 };
    let row = String(apm).padEnd(10); out[apm] = {};
    for (const lv of levels) {
      let wins = 0, mins = 0;
      for (let s = 0; s < N; s++) {
        const seed = 1000 + s * 37, botSeat = s % 2;
        const r = match(w => [0, 1].map(p => p === botSeat ? new StratAI(p, STRATS.balanced, seed + 1 + p, bot) : new AI(p, lv, seed + 1 + p)), seed,
          [0, 1].map(p => p === botSeat ? 1 : AI_PROFILES[lv].income));
        if (r.winSeat === botSeat) wins++; mins += r.min;
      }
      out[apm][lv] = { botWin: wins / N, avgMin: mins / N };
      row += `${Math.round(wins / N * 100)}% ${(mins / N).toFixed(1)}m`.padStart(16);
    }
    log(row);
  }
  log('(cell = bot win rate and average game length; a smooth curve goes ~100% → ~70% → ~45% → ~15% left to right for a 25 APM player)');
  summary.curve = out;
}

const t0 = Date.now();
if (MODE === 'duel' || MODE === 'all') duel();
if (MODE === 'strat' || MODE === 'all') strat();
if (MODE === 'mirror' || MODE === 'all') mirror();
if (MODE === 'curve' || MODE === 'all') curve();
log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
if (OUT) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/balance-${MODE}.txt`, lines.join('\n') + '\n');
  fs.writeFileSync(`${OUT}/balance-${MODE}.json`, JSON.stringify(summary, null, 1));
}
