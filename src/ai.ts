// Simple opponent. It only reads the world and returns commands, exactly like a human
// player's input would, so it slots into lockstep later without touching the sim.

import { World, Command, Ent, Rng } from './sim';
import { SUPERS, SUPER_FX, UNITS, BLDS, TIERS, sec, Cls, PowerKind, DIR8, WIN_MODES, trainsOf, FIELD, Side, RULES, ANDROID, DERRICK, powerOf, LAUNCH_POWERS, LOADOUT, LOADOUT_MAX, LOADOUT_UNTIL, forRaces, baseOf } from './data';

export type AiLevel = 'recruit' | 'easy' | 'normal' | 'hard' | 'passive';

// Human-pace limits. thinkEvery = reaction time in ticks (20 ticks = 1s). apm = orders per minute.
// income = share of normal income (handicap, applied in the sim). armyCap = army population it stops training at.
// queue = units queued per factory. Waves: first at firstAttack minutes with attackAt pop, then +grow per wave up to
// waveMax, at least pause seconds apart; retreat = pull back after losing half a wave. maxTier = highest tech tier.
// powers: none, first = only those of Tier 1, all.
// engineers / apcs = how many it keeps; captures = sends engineers at enemy buildings; crates = sends units to grab crates.
export interface AiProfile { thinkEvery: number; apm: number; income: number; armyCap: number; queue: number; firstAttack: number; attackAt: number; grow: number; waveMax: number; pause: number; retreat: boolean; counters: boolean; tier2: number; tier3: number; maxTier: number; powers: 'none' | 'first' | 'all'; factoryMax: number; engineers: number; apcs: number; captures: boolean; crates: boolean;
  // masts and derricks (MC, 24 Dec: the AI grabbed every mast too fast): at most mastGroups at once, none before mastStart minutes,
  // only its own half of the map (closer to its base than to any enemy's) until mastAll minutes, then anywhere
  dodge: number; // how often it gets its army out of the way of a superweapon (0-1)
  mastGroups: number; mastStart: number; mastAll: number;
  direct: number } // share of its attacks that go straight for a Command base, past the masts (MC, 26 Dec: it only sat on masts)
export const AI_PROFILES: Record<AiLevel, AiProfile> = {
  recruit: { thinkEvery: 80, apm: 10, income: 0.55, armyCap: 8,   queue: 1, firstAttack: 13,  attackAt: 8,   grow: 0, waveMax: 8,  pause: 120, retreat: true,  counters: false, tier2: 99,  tier3: 99, maxTier: 1, powers: 'none', factoryMax: 1, engineers: 0, apcs: 0, captures: false, crates: false, dodge: 0, mastGroups: 1, mastStart: 2, mastAll: 99, direct: 0 },
  easy:    { thinkEvery: 60, apm: 15, income: 0.9,  armyCap: 18,  queue: 1, firstAttack: 8,   attackAt: 12,  grow: 4, waveMax: 20, pause: 90,  retreat: true,  counters: false, tier2: 8,   tier3: 99, maxTier: 2, powers: 'first', factoryMax: 2, engineers: 1, apcs: 1, captures: false, crates: true, dodge: 0.35, mastGroups: 1, mastStart: 1.5, mastAll: 99, direct: 0.4 },
  normal:  { thinkEvery: 30, apm: 30, income: 0.95, armyCap: 30,  queue: 2, firstAttack: 6.5, attackAt: 16,  grow: 6, waveMax: 32, pause: 60,  retreat: false, counters: true,  tier2: 5,   tier3: 8.5, maxTier: 3, powers: 'all', factoryMax: 3, engineers: 2, apcs: 1, captures: true, crates: true, dodge: 0.7, mastGroups: 2, mastStart: 0.75, mastAll: 6, direct: 0.6 },
  hard:    { thinkEvery: 20, apm: 45, income: 0.9,  armyCap: 999, queue: 2, firstAttack: 4.5, attackAt: 14,  grow: 6, waveMax: 44, pause: 0,   retreat: false, counters: true,  tier2: 3.5, tier3: 6.5,  maxTier: 3, powers: 'all', factoryMax: 3, engineers: 2, apcs: 2, captures: true, crates: true, dodge: 1, mastGroups: 3, mastStart: 0.33, mastAll: 0, direct: 0.6 },
  passive: { thinkEvery: 20, apm: 45, income: 1,    armyCap: 999, queue: 2, firstAttack: 999, attackAt: 999, grow: 0, waveMax: 999, pause: 0, retreat: false, counters: false, tier2: 5,   tier3: 12, maxTier: 3, powers: 'none', factoryMax: 1, engineers: 1, apcs: 0, captures: false, crates: false, dodge: 0, mastGroups: 2, mastStart: 0, mastAll: 0, direct: 0 },
};

const ORDER: Record<Side, string[]> = {
  us: ['pad', 'barracks', 'pad', 'garage', 'pad', 'gen', 'turret', 'pad', 'airpad', 'garage', 'gen', 'turret', 'pad'],
  china: ['pad', 'barracks', 'pad', 'barracks', 'pad', 'garage', 'gen', 'pad', 'airpad', 'turret', 'garage', 'gen', 'pad'], // foot soldiers first: the Garage has no fighting vehicle until Tier 2
  ashen: ['pad', 'barracks', 'pad', 'barracks', 'pad', 'pad', 'garage', 'gen', 'barracks', 'turret', 'airpad', 'garage', 'gen'], // cheap troops from two Barracks, then three; bomb cars from the Garage
  android: ['pad', 'barracks', 'pad', 'barracks', 'pad', 'garage', 'gen', 'pad', 'airpad', 'turret', 'garage', 'gen', 'pad'], // slow walkers: a second Barracks early gets enough of them out
  // shielded squads first, hover tanks at Tier 2, power for them from the generator. The Veil are quicker into the air.
  elders: ['pad', 'barracks', 'pad', 'garage', 'pad', 'gen', 'barracks', 'pad', 'turret', 'garage', 'gen', 'airpad', 'pad'],
  shards: ['pad', 'barracks', 'pad', 'garage', 'pad', 'gen', 'barracks', 'pad', 'turret', 'airpad', 'garage', 'gen', 'pad'],
  veil: ['pad', 'barracks', 'pad', 'garage', 'pad', 'gen', 'airpad', 'pad', 'barracks', 'turret', 'garage', 'gen', 'pad'],
};
// A side's own habits, on top of the level's profile.
// taste = how keen it is on each unit (default 1). With one it also leans harder on counters, and never waits for power
// it does not have. bulk = armies are counted in population, and an Ashen army of the same population is worth less, so
// it gathers more before it attacks (an alien one is worth more). tech = minutes earlier to Tier 2 (the Ashen need their explosives).
// party = how many units go to take a mast together (default 3).
// hard = what is different on Hard, where matches are shorter and armies have no size limit.
export interface Habits { taste: Record<string, number>; bulk: number; tech: number; party?: number; hard?: { taste?: Record<string, number>; bulk?: number } }
const HABITS: Partial<Record<Side, Habits>> = {
  us: { taste: {}, bulk: 1.15, tech: 0 },
  ashen: { taste: { coyote: 1.3, rattler: 2, raider: 1.1, tube: 2.2, flak: 0.6, rigger: 0.7, saboteur: 0.5, crow: 0.9 }, bulk: 1.9, tech: 0.5, party: 5, hard: { bulk: 2 } },
  china: { taste: { mortar: 2, lance: 1.5, runner: 0.5 }, bulk: 1.5, tech: 0, party: 4 }, // cheap squads: more of them to a mast and to an attack, with Mortars and Lances to break the base
  android: { taste: { picket: 1.2, anvil: 1.5, cipher: 0.7 }, bulk: 1.1, tech: 0, party: 4 },
  // the Elders walk in with few, heavy troops; the Shards stand behind domes and long beams; the Veil hunt in packs and from the air
  elders: { taste: forRaces({ hound: 0.8, piercer: 1.2, binder: 0.6, skiff: 0.4, drifter: 1.8, manta: 0.8, needle: 0.8, strider: 1.8 }), bulk: 1.35, tech: 0 },
  shards: { taste: forRaces({ hound: 1.1, piercer: 1.2, binder: 0.6, skiff: 0.5, drifter: 1.4, aegis: 1.3, manta: 1.1, needle: 1.4, strider: 1.4 }), bulk: 1.2, tech: 0, hard: { taste: { shards_hound: 1.4 } } },
  veil: { taste: forRaces({ hound: 0.7, piercer: 1.1, binder: 0.6, skiff: 0.9, drifter: 1.4, manta: 1.7, needle: 0.7, strider: 1.2 }), bulk: 1.1, tech: 0, party: 4 },
};

export class AI {
  rng: Rng;
  attackAt: number;
  attacking = false;
  direct = false; // this wave goes straight for a Command base, past the masts
  waveStart = 0; // army pop when the current wave set off
  nextWave = 0; // tick before which no new wave starts
  posted = new Set<number>(); // units a mission has given orders of its own: left alone (empty in every other match)
  task = new Map<number, number>(); // unit id -> tower id it is sent to
  picked = false; // has it chosen its commander powers
  dodging = new Map<number, number>(); // unit id -> tick until which it keeps clear of a superweapon
  reacted = new Map<number, boolean>(); // superweapon shot -> did it notice in time
  readyAt = 0; // tick its own superweapon became ready (0: not yet)
  tokens = 0; // order budget: refills at the profile's APM, capped so it cannot bank a burst
  constructor(public me: number, public level: AiLevel, seed: number) {
    this.rng = new Rng(seed);
    this.attackAt = AI_PROFILES[level].attackAt;
  }
  get prof() { return AI_PROFILES[this.level]; }
  habits(w: World): Habits | undefined {
    const h = HABITS[w.players[this.me].side];
    return h?.hard && this.level === 'hard' ? { ...h, ...h.hard, taste: { ...h.taste, ...h.hard.taste } } : h;
  }

  // called every tick; returns orders only when its reaction time has passed, within its APM budget
  update(w: World): Command[] {
    const p = this.prof;
    if (!this.picked) { this.picked = true; if (p.powers !== 'none' && w.tick < LOADOUT_UNTIL / 2) return [{ t: 'loadout', kinds: this.pickPowers(w.players[this.me].side) }]; }
    if (w.tick % p.thinkEvery !== (this.me * 7) % p.thinkEvery) return [];
    this.tokens = Math.min(4, this.tokens + p.apm * p.thinkEvery / (60 * 20));
    if (this.tokens < 1) return [];
    const pri = (c: Command) => (c.t === 'amove' || c.t === 'move' || c.t === 'attack' || c.t === 'super' || c.t === 'steer' || c.t === 'sell' || c.t === 'power' || c.t === 'load' || c.t === 'unload' || c.t === 'ability' ? 0 : c.t === 'tier' ? 1 : c.t === 'build' || c.t === 'outpost' ? 2 : 3);
    const out = this.think(w).map((c, i) => ({ c, i })).sort((a, b) => pri(a.c) - pri(b.c) || a.i - b.i).map(x => x.c);
    const n = Math.min(out.length, Math.floor(this.tokens));
    this.tokens -= n;
    return out.slice(0, n);
  }

  think(w: World): Command[] {
    const out: Command[] = [];
    const pl = w.players[this.me], own = this.habits(w);
    if (!pl.alive || w.winner >= 0) return out;
    const hq = w.get(pl.hq); if (!hq) return out;
    const mine: Ent[] = [], blds: Ent[] = [], enemies: Ent[] = [], towers: Ent[] = [], sites: Ent[] = [];
    for (const e of w.ents.values()) {
      if (e.type === 'tower' || e.type === 'derrick') towers.push(e); // derricks are taken the same way as masts
      else if (e.type === 'site') sites.push(e);
      else if (e.owner === this.me && (e.broken || e.decoy || e.dieT || this.posted.has(e.id))) continue; // in pieces: can't be ordered about; put there by a power: not for long
      else if (e.owner === this.me) (e.type === 'unit' ? mine : blds).push(e);
      else if (e.type === 'unit' && w.isEnemy(this.me, e.owner) && w.canSee(this.me, e) && !w.disguisedTo(e, this.me)) enemies.push(e); // the AI obeys the fog too, and falls for a disguise
    }
    const bases = blds.filter(b => (b.kind === 'hq' || b.kind === 'outpost') && b.built);

    // 0. the superweapon, once it is at Tier 3 with an army worth guarding it: make room for it if every slot is taken, and save up
    let saveSuper = 0, room = 0; // room: slots to keep free for it
    const minutes = w.tick / sec(60);
    const constructing = blds.some(b => !b.built);
    if (pl.tier >= BLDS.super.tier && this.level !== 'passive' && w.supers && !w.superOf(this.me) && !constructing) {
      const cost = w.costOf('super', this.me), base = bases.find(b => b.slots.includes(0));
      const spare = base ? undefined : blds.filter(b => b.built && !b.sellT && b.base === hq.id && (b.kind === 'turret' || ((b.kind === 'barracks' || b.kind === 'garage') && blds.filter(o => o.kind === b.kind).length > 1))).sort((a, b) => (a.kind === 'turret' ? 0 : 1) - (b.kind === 'turret' ? 0 : 1) || a.id - b.id)[0];
      if (pl.pop >= pl.popCap * 0.4 && (base || spare)) {
        room = 1;
        if (pl.supply >= cost.s && pl.power >= cost.p) out.push(base ? { t: 'build', base: base.id, slot: base.slots.indexOf(0), kind: 'super' } : { t: 'sell', bld: spare!.id });
        else saveSuper = cost.s * 0.6; // keep training, but slower
      }
    }

    // 1. build in base slots, one construction at a time
    if (!constructing && bases.reduce((n, b) => n + b.slots.filter(x => !x).length, 0) > room) {
      const have: Record<string, number> = {};
      for (const b of blds) have[b.kind] = (have[b.kind] || 0) + 1;
      const tally: Record<string, number> = {};
      for (const k of ORDER[pl.side]) {
        tally[k] = (tally[k] || 0) + 1;
        if ((have[k] || 0) >= tally[k]) continue;
        const d = BLDS[k], cost = w.costOf(k, this.me);
        if (d.tier > pl.tier) continue;
        // power generators only while short of power: enough is what four masts make, from masts and generators together
        if (d.pincome && towers.reduce((a, t) => a + (t.owner === this.me ? w.mastPower(t) : 0), 0) + (have.gen || 0) * d.pincome >= 2 * d.pincome) continue;
        if (pl.supply >= cost.s && pl.power >= cost.p) {
          for (const b of bases) { const slot = b.slots.indexOf(0); if (slot >= 0) { out.push({ t: 'build', base: b.id, slot, kind: k }); break; } }
        }
        break;
      }
    }

    // 2. tech up (save for it once the time comes)
    let saveFor = 0;
    if (pl.tierProg === 0 && pl.tier < Math.min(3, this.prof.maxTier)) {
      const t = TIERS[pl.tier + 1]!;
      const ready = pl.tier === 1 ? blds.some(b => b.kind === 'garage') && minutes > this.prof.tier2 - (own?.tech ?? 0) : minutes > this.prof.tier3;
      if (ready) {
        if (pl.supply >= t.s && pl.power >= t.p) out.push({ t: 'tier', base: hq.id });
        else saveFor = t.s;
      }
    }

    // 3. expand after a few minutes
    const wantOutposts = WIN_MODES[w.winMode].kind === 'ctf' ? 2 : 1; // capture the flag: every base scores
    if (minutes > 4 && pl.supply > w.costOf('outpost', this.me).s + 150 && blds.filter(b => b.kind === 'outpost').length < wantOutposts) {
      const free = sites.filter(s => !s.taken).sort((a, b) => dd(a, hq) - dd(b, hq))[0];
      if (free) {
        const near = mine.some(u => dd(u, free) < 250 * 250);
        if (near) out.push({ t: 'outpost', site: free.id });
        else if (mine.length) { const u = mine.slice().sort((a, b) => dd(a, free) - dd(b, free))[0]; out.push({ t: 'move', ids: [u.id], x: free.x, y: free.y }); }
      }
    }

    // 3b. upgrade factories, supply pads, turrets, the base gun and mast lasers once it has the tier and spare money,
    // lowest level first (supply pads first on a tie), one at a time
    const myTowers = towers.filter(t => t.owner === this.me);
    if (minutes > 4 && !blds.some(b => b.upProg > 0) && !myTowers.some(t => t.upProg > 0)) {
      type Up = { b: Ent; gen: boolean; lv: number };
      const laserMax = this.prof.factoryMax >= 3 ? 3 : this.prof.factoryMax >= 2 ? 1 : 0;
      const genMax = this.prof.factoryMax >= 3 ? 2 : this.prof.factoryMax >= 2 ? 1 : 0; // generator upgrades bought
      const fac: Up[] = [...blds.filter(b => b.built && !b.sellT && b.lvl < this.prof.factoryMax && w.nextLevel(b)).map(b => ({ b, gen: false, lv: b.lvl })),
        ...myTowers.filter(t => t.laser < laserMax && w.nextLevel(t) && minutes > 6).map(t => ({ b: t, gen: false, lv: t.laser + 1 })),
        ...myTowers.filter(t => t.gen < genMax && w.nextGen(t) && minutes > 5).map(t => ({ b: t, gen: true, lv: t.gen + 1 }))]
        .sort((a, b) => a.lv - b.lv || (a.b.kind === 'pad' || a.gen ? 0 : 1) - (b.b.kind === 'pad' || b.gen ? 0 : 1) || a.b.id - b.b.id);
      for (const { b, gen } of fac) {
        const nx = (gen ? w.nextGen(b) : w.nextLevel(b))!;
        if (pl.tier < nx.tier) continue;
        if (pl.supply >= nx.s + 150 + saveFor && pl.power >= nx.p) out.push(gen ? { t: 'upgrade', bld: b.id, gen: true } : { t: 'upgrade', bld: b.id });
        break;
      }
    }

    // 4. train units, countering what the enemy fields (up to the level's army size; a side with a bigger population cap fields more)
    const size = pl.popCap / RULES.popCap * (own?.bulk ?? 1);
    const armyNow = mine.reduce((s, u) => s + (UNITS[u.kind].dmg > 0 || UNITS[u.kind].captures ? UNITS[u.kind].pop : 0) + u.cargo.reduce((q, c) => q + UNITS[c.kind].pop, 0), 0)
      + blds.reduce((s, b) => s + b.queue.reduce((q, k) => q + UNITS[k].pop, 0), 0);
    const enemyCls: Record<Cls, number> = { inf: 0, veh: 0, air: 0 };
    for (const e of enemies) enemyCls[UNITS[e.kind].cls] += UNITS[e.kind].pop;
    const reserve = (constructing ? 0 : 90) + saveFor + saveSuper;
    for (const b of blds) {
      const trains = trainsOf(b.kind, pl.side);
      if (b.kind === 'hq' && (b.queue.length || mine.some(u => u.kind === trains![0]))) continue; // the Command base replaces a lost scout, no more
      if (!b.built || !trains || b.queue.length >= this.prof.queue) continue;
      const opts = trains.filter(k => UNITS[k].tier <= pl.tier && !(UNITS[k].unique && w.countUnits(this.me, k, true) > 0));
      if (!opts.length) continue;
      let best = '', bw = -1;
      for (const k of opts) {
        const d = UNITS[k];
        let wt = 1 + this.rng.next();
        if (this.prof.counters) {
          for (const c of d.strong) wt += enemyCls[c] * 0.15;
          for (const c of d.weak) wt -= enemyCls[c] * 0.05;
        }
        if (d.captures) wt = w.countUnits(this.me, k, true) < this.prof.engineers && pl.tier >= 2 ? (this.prof.captures ? 2.2 : 1.2) : 0;
        if (d.dome) wt = w.countUnits(this.me, k, true) < 2 && armyNow > 14 ? 2 : 0; // Aegis: one or two over an army worth covering
        if (d.relay || (d.heal && !d.captures)) wt = w.countUnits(this.me, k, true) < (d.relay ? 1 : 2) && armyNow > 14 ? 2 : 0; // Relay, Menders: a few behind an army worth it
        if (baseOf(k) === 'hound' && w.countUnits(this.me, k, true) >= 4) wt *= 0.3; // Hounds can't take masts or hurt vehicles
        if (d.seats && d.seats > 1 && !d.unique) wt = w.countUnits(this.me, k, true) < this.prof.apcs && minutes > 3 ? wt * 0.8 : 0;
        if ((k === 'scout' || k === 'runner' || baseOf(k) === 'skiff' || k === 'roller') && mine.filter(u => u.kind === k).length >= 3) wt *= 0.3;
        if (k === 'carrier') wt = enemies.some(e => e.kind === 'warden') ? wt + 4 : minutes > 14 ? wt * 0.8 : 0; // the Warden's answer
        if (d.hits && d.hits[0] === 'air') wt = enemies.some(e => e.kind === 'carrier') ? wt + 4 : enemyCls.air > 0 ? wt : 0; // Porcupine: only against aircraft it has seen
        if (d.ability.kind === 'trap' && w.countUnits(this.me, k, true) >= 2) wt = 0; // Riggers: two keep the traps topped up
        if (own) {
          wt = d.p > pl.power ? 0 : wt * (own.taste[k] ?? 1);
          const all = enemyCls.inf + enemyCls.veh + enemyCls.air, most = (['inf', 'veh', 'air'] as Cls[]).find(c => enemyCls[c] > all * 0.6);
          if (this.prof.counters && all > 5 && most) wt *= d.strong.includes(most) ? 1.3 : d.weak.includes(most) ? 0.7 : 1;
        }
        if (wt === 0) continue; // it has enough of these, or no use for one now
        if (wt > bw) { bw = wt; best = k; }
      }
      const d = UNITS[best];
      if (best && pl.supply >= d.s + reserve && pl.power >= d.p && pl.pop + d.pop <= pl.popCap && armyNow + d.pop <= this.prof.armyCap * size) out.push({ t: 'train', bld: b.id, kind: best });
    }

    // 5. army orders
    this.superweapon(w, out, mine, enemies);
    const army = mine.filter(u => (UNITS[u.kind].dmg > 0 || UNITS[u.kind].captures || rear(u)) && !this.dodging.has(u.id));
    this.moves(w, out, mine, enemies);
    this.powers(w, out, army, enemies, hq, towers);
    this.apcs(w, out, mine, enemies, hq);
    if (this.prof.captures) this.engineers(w, out, mine, army, enemies);
    const armyPop = army.reduce((s, u) => s + UNITS[u.kind].pop, 0);
    const threat = enemies.find(e => blds.some(b => dd(e, b) < 480 * 480));
    if (threat) {
      const ids = army.filter(u => u.order.t !== 'attack' && dd(u, threat) > 200 * 200).map(u => u.id);
      if (ids.length) out.push({ t: 'amove', ids, x: threat.x, y: threat.y });
      return out;
    }
    if (this.prof.crates) this.crates(w, out, mine, hq);
    if (this.level === 'passive') { this.towers(w, out, army.filter(u => dd(u, hq) < 900 * 900), towers, hq, 900); return out; }

    const earliest = this.prof.firstAttack;
    const targets = [...w.ents.values()].filter(e => e.kind === 'super' && w.isEnemy(this.me, e.owner)); // everybody knows where these stand
    const wave = (targets.length ? 0.8 : 1) * Math.min(Math.min(this.attackAt, this.prof.waveMax, this.prof.armyCap) * size, pl.popCap * 0.75);
    if (!this.attacking && armyPop >= wave && minutes >= earliest && w.tick >= this.nextWave) { this.attacking = true; this.direct = this.rng.next() < this.prof.direct; this.waveStart = armyPop; this.task.clear(); }
    if (this.attacking) {
      const beaten = army.length < 3 || (this.prof.retreat && armyPop * 2 < this.waveStart);
      if (beaten) {
        this.attacking = false; this.attackAt = Math.min(this.prof.waveMax, this.attackAt + this.prof.grow);
        this.nextWave = w.tick + sec(this.prof.pause);
        if (army.length) out.push({ t: 'move', ids: army.map(u => u.id), x: hq.x + (w.map.w / 2 > hq.x ? 240 : -240), y: hq.y }); // fall back home (in front of the building ring)
      }
      else {
        // target: closest enemy tower, else enemy HQ
        const enemyTowers = towers.filter(t => w.isEnemy(this.me, t.owner));
        const centre = army.reduce((a, u) => ({ x: a.x + u.x / army.length, y: a.y + u.y / army.length }), { x: 0, y: 0 });
        let goal: { x: number; y: number } | undefined = enemyTowers.sort((a, b) => dd(a, centre) - dd(b, centre))[0];
        if (!goal || this.direct || this.rng.next() < 0.002 * minutes) {
          // nearest living enemy command base
          const hqs = w.players.filter(p => p.alive && w.isEnemy(this.me, p.id)).map(p => w.get(p.hq)).filter((e): e is Ent => !!e);
          goal = hqs.sort((a, b) => dd(a, centre) - dd(b, centre))[0];
        }
        if (targets.length && this.prof.counters) goal = targets.sort((a, b) => dd(a, centre) - dd(b, centre))[0]; // a superweapon comes first
        if (goal) {
          const ids = army.filter(u => u.order.t === 'idle' || (u.order.t === 'amove' && dd(u.order, goal!) > 150 * 150)).map(u => u.id);
          if (ids.length) out.push({ t: 'amove', ids, x: goal.x, y: goal.y });
        }
      }
      return out;
    }
    this.towers(w, out, army, towers, hq, 1e9);
    return out;
  }

  // commander powers: one per think at most, only those it brought and its level uses, only where it can see
  powers(w: World, out: Command[], army: Ent[], enemies: Ent[], hq: Ent, towers: Ent[]) {
    const pl = w.players[this.me], level = this.prof.powers;
    if (level === 'none') return;
    const def = (k: PowerKind) => powerOf(pl.side, k);
    const ready = (k: PowerKind) => { const d = def(k); return pl.loadout.includes(k) && (level === 'all' || d.tier === 1) && pl.tier >= d.tier && pl.cp >= d.cost && (pl.pready[k] || 0) <= w.tick; };
    const cast = (k: PowerKind, x: number, y: number, dir = 0) => { if (!w.canAim(this.me, k, x, y)) return false; out.push({ t: 'power', kind: k, x, y, dir }); return true; };
    const at = (k: PowerKind, us: Ent[], dir = 0) => { const c = centre(us); return cast(k, c.x, c.y, dir); };
    const pop = (us: Ent[]) => us.reduce((n, u) => n + UNITS[u.kind].pop, 0);
    // the unit in `us` with the most army around it (within r), and how much that is
    const clump = (us: Ent[], r: number): [Ent | null, number] => { let b: Ent | null = null, bn = 0; for (const e of us) { let n = 0; for (const o of us) if (dd(o, e) < r * r) n += UNITS[o.kind].pop; if (n > bn) { bn = n; b = e; } } return [b, bn]; };
    const fighting = army.filter(u => enemies.some(e => dd(e, u) < 350 * 350));
    const c = fighting.length ? centre(fighting) : centre(army.length ? army : [hq]);
    const ground = enemies.filter(e => UNITS[e.kind].cls !== 'air');
    const [best, bestN] = clump(ground, 130);
    // which of the eight ways points most from a to b
    const toward = (a: { x: number; y: number }, b: { x: number; y: number }) => { let k = 0, m = -1e18; for (let i = 0; i < 8; i++) { const v = (b.x - a.x) * DIR8[i][0] + (b.y - a.y) * DIR8[i][1]; if (v > m) { m = v; k = i; } } return k; };
    // 1. patch up an army that is hurting in a fight
    if (ready('repair')) {
      const d = def('repair'), can = fighting.filter(u => d.only !== 'inf' || UNITS[u.kind].cls === 'inf');
      const hurt = can.filter(u => u.hp < w.hpCap(u) * 0.6); // a squad that lost soldiers can only heal back to what the survivors carry
      if (can.length >= 3 && hurt.length >= Math.max(3, can.length * 0.4) && at('repair', hurt)) return;
      if (!d.only && hq.hp < hq.maxHp * 0.5 && enemies.some(e => dd(e, hq) < 400 * 400) && cast('repair', hq.x, hq.y)) return;
    }
    if (ready('surge') && fighting.filter(u => (UNITS[u.kind].shield || 0) > 0 && u.sh < UNITS[u.kind].shield! * 0.4).length >= 3 && at('surge', fighting)) return;
    if (ready('reboot')) { // where most of its army lies in pieces
      const [b, n] = clump([...w.ents.values()].filter(e => e.owner === this.me && e.broken > sec(3)), def('reboot').r);
      if (b && n >= 5 && cast('reboot', b.x, b.y)) return;
    }
    if (ready('airlift')) { // the big ones that are nearly gone
      const [b] = clump(fighting.filter(u => !u.broken && u.hp < u.maxHp * 0.35 && UNITS[u.kind].cls !== 'inf'), def('airlift').r);
      if (b && dd(b, hq) > 900 * 900 && cast('airlift', b.x, b.y)) return;
    }
    if (ready('promote')) { // the biggest clump of its own army
      const [b, n] = clump(army.filter(u => u.vet < 3), def('promote').r);
      if (b && n >= 10 && cast('promote', b.x, b.y)) return;
    }
    // 2. help for its own army in a fight
    if (fighting.length >= 2) for (const k of ['paradrop', 'wave', 'warp', 'assemble', 'tankdrop'] as PowerKind[]) if (ready(k) && pl.pop + 2 <= pl.popCap && cast(k, c.x, c.y)) return;
    if (fighting.length >= 2 && ready('sentry') && cast('sentry', c.x, c.y)) return;
    if (ready('aircover') && fighting.length + 1 && enemies.filter(e => UNITS[e.kind].cls === 'air').length >= 2) { const [b] = clump(enemies.filter(e => UNITS[e.kind].cls === 'air'), def('aircover').r); if (b && cast('aircover', b.x, b.y)) return; }
    if (fighting.length >= 4) {
      for (const k of ['rally', 'mirror', 'dome', 'overcharge', 'mirage'] as PowerKind[]) if (ready(k) && cast(k, c.x, c.y)) return;
      if (ready('overclock') && fighting.every(u => u.hp > u.maxHp * 0.2) && cast('overclock', c.x, c.y)) return;
      if (ready('blood') && pop(ground.filter(e => w.organic(e))) >= 5 && cast('blood', c.x, c.y)) return;
      if (ready('bounty') && pop(enemies) >= 10 && cast('bounty', c.x, c.y)) return;
      if (best && bestN >= 7) for (const k of ['howl', 'storm'] as PowerKind[]) if (ready(k) && cast(k, best.x, best.y)) return;
    }
    if (this.attacking && !fighting.length && army.length >= 5) { // hidden, disguised or in a hurry on the way in
      const near = towers.some(t => w.isEnemy(this.me, t.owner) && dd(t, c) < 700 * 700) || w.players.some(p => p.alive && w.isEnemy(this.me, p.id) && !!w.get(p.hq) && dd(w.get(p.hq)!, c) < 1000 * 1000);
      if (near) for (const k of ['ambush', 'mask', 'fade', 'pounce'] as PowerKind[]) if (ready(k) && at(k, army)) return;
    }
    if (ready('pounce') && fighting.length >= 4 && fighting.filter(u => u.hp < u.maxHp * 0.4).length >= fighting.length / 2 && at('pounce', fighting)) return; // or in a hurry to get out
    // what lies about after a fight
    if (ready('scrap')) { let b: { x: number; y: number } | null = null, bv = 0; for (const k of w.wrecks) { let v = 0; for (const o of w.wrecks) if (dd(o, k) < def('scrap').r ** 2) v += o.v; if (v > bv && w.exploredBy(this.me, k.x, k.y)) { bv = v; b = k; } } if (b && bv >= 600 && cast('scrap', b.x, b.y)) return; }
    if (ready('wrecks') && best && bestN >= 6 && w.wrecks.filter(k => dd(k, best) < 150 * 150).length >= 2 && cast('wrecks', best.x, best.y)) return;
    // 3. hit the biggest enemy group it can see
    const clear = (r: number) => best && !army.some(u => dd(u, best) < (r + 60) ** 2);
    if (ready('emp')) { const [b, n] = clump(enemies.filter(e => UNITS[e.kind].cls !== 'inf'), def('emp').r); if (b && n >= 8 && cast('emp', b.x, b.y)) return; }
    if (ready('takeover')) { // the biggest vehicle
      const b = enemies.filter(e => w.canTake(e, this.me)).sort((p, q) => UNITS[q.kind].s + UNITS[q.kind].p - UNITS[p.kind].s - UNITS[p.kind].p || p.id - q.id)[0];
      if (b && UNITS[b.kind].pop >= 4 && cast('takeover', b.x, b.y)) return;
    }
    if (best && fighting.length >= 3) for (const k of ['stasis', 'quake', 'gunship'] as PowerKind[]) if (bestN >= 8 && ready(k) && cast(k, best.x, best.y)) return;
    if (best) for (const [k, n] of [['cruise', 8], ['rockets', 7], ['barrage', 8]] as [PowerKind, number][]) if (bestN >= n && ready(k) && clear(def(k).r) && cast(k, best.x, best.y)) return;
    for (const [k, n] of [['carpet', 7], ['airstrike', 6]] as [PowerKind, number][]) if (best && bestN >= n && ready(k)) {
      const d = def(k); let bd = 0, bh = -1;
      for (let i = 0; i < 4; i++) { // the line through the group that hits most and none of our own
        const v = DIR8[i], along = (u: Ent) => { const rx = u.x - best.x, ry = u.y - best.y, t = rx * v[0] + ry * v[1], q = -rx * v[1] + ry * v[0]; return Math.abs(t) < d.line!.len / 2 + 35 && Math.abs(q) < d.r + 15; };
        const hits = pop(ground.filter(along)); if (!army.some(along) && hits > bh) { bh = hits; bd = i; }
      }
      if (bh >= 5 && cast(k, best.x, best.y, bd)) return;
    }
    // 4. in the way of an enemy that comes for its base
    const foe = w.players.filter(q => q.alive && w.isEnemy(this.me, q.id)).map(q => w.get(q.hq)).filter((e): e is Ent => !!e).sort((a, b) => dd(a, hq) - dd(b, hq))[0];
    if (best && bestN >= 5 && dd(best, hq) < 700 * 700 && dd(best, hq) > 330 * 330) {
      const put = (k: PowerKind, f: number) => cast(k, hq.x + (best.x - hq.x) * f, hq.y + (best.y - hq.y) * f, toward(hq, best));
      if (ready('wall') && bestN > pop(army.filter(u => dd(u, hq) < 700 * 700)) * 1.3 && put('wall', 0.6)) return; // too many of them: win some time
      if (ready('trench') && put('trench', 0.4)) return;
    }
    if (ready('minefield') && !fighting.length && pl.cp >= 12 && foe) { // mines on the way in from the nearest enemy
      const L = Math.sqrt(dd(foe, hq)) || 1, k = Math.min(0.4, 520 / L); if (cast('minefield', hq.x + (foe.x - hq.x) * k, hq.y + (foe.y - hq.y) * k)) return;
    }
    if (ready('blackout')) { // the enemy masts that count most, best with a laser on them
      const m = towers.filter(t => w.isEnemy(this.me, t.owner) && !t.offT && w.visibleTo(this.me, t.x, t.y)).sort((a, b) => b.laser + b.gen + b.value - a.laser - a.gen - a.value || a.id - b.id)[0];
      if (m && (m.laser || m.gen) && cast('blackout', m.x, m.y)) return;
    }
    for (const t of w.ents.values()) if (t.kind === 'trench' && t.owner === this.me && t.built && enemies.some(e => dd(e, t) < 600 * 600)) { // man the trenches
      const n = 2 - w.occupants(t).length - army.filter(u => u.order.t === 'load' && u.order.target === t.id).length;
      const us = n > 0 ? army.filter(u => UNITS[u.kind].cls === 'inf' && !u.gar && u.order.t !== 'load' && dd(u, t) < 350 * 350).sort((a, b) => dd(a, t) - dd(b, t)).slice(0, n) : [];
      if (us.length) { out.push({ t: 'load', ids: us.map(u => u.id), apc: t.id }); return; }
    }
    // 5. cover a retreat, or light up where the army is heading
    if (ready('screen') && this.attacking && fighting.length >= 4 && fighting.filter(u => u.hp < u.maxHp * 0.4).length >= fighting.length / 2 && cast('screen', c.x, c.y)) return;
    for (const k of ['flare', 'spy'] as PowerKind[]) if (ready(k) && this.attacking && army.length) {
      const m = centre(army), goal = army[0].order;
      if (goal.t === 'amove' && !w.visibleTo(this.me, goal.x, goal.y) && dd(goal, m) < 900 * 900 && cast(k, goal.x, goal.y)) return;
    }
    // 6. spare points: a supply drop where the army gathers at home
    const dear = Math.max(0, ...pl.loadout.filter(k => pl.tier >= def(k).tier).map(k => def(k).cost)); // (but keep enough for the dearest thing it could call)
    if (ready('drop') && pl.cp >= Math.max(18, dear + 7) && !enemies.some(e => dd(e, hq) < 500 * 500)) cast('drop', hq.rallyX, hq.rallyY);
  }
  // ---------- superweapons ----------
  superweapon(w: World, out: Command[], mine: Ent[], enemies: Ent[]) {
    const me = this.me, t = w.tick;
    for (const [id, until] of this.dodging) if (t >= until || !w.get(id)) this.dodging.delete(id);
    // 1. get out from under one that is coming down (or the wind, when it comes near)
    for (const s of w.shots) {
      if (!w.isEnemy(me, s.owner)) continue;
      if (!this.reacted.has(s.id)) this.reacted.set(s.id, this.rng.next() < this.prof.dodge);
      if (!this.reacted.get(s.id)) continue;
      const d = SUPERS[s.side], clear = 70, L = SUPER_FX.lane;
      const go = new Map<string, { ids: number[]; x: number; y: number; dx: number; dy: number; far: number }>();
      for (const u of mine) {
        if (u.gar || this.dodging.has(u.id) || (!d.air && UNITS[u.kind].cls === 'air')) continue;
        let dx = 0, dy = 0, far = 0;
        for (const p of t < s.start || d.aim !== 'steer' ? s.pts : [{ x: s.x, y: s.y }]) {
          const rx = u.x - p.x, ry = u.y - p.y;
          if (d.aim === 'lane') { // out sideways
            const along = rx * s.dx + ry * s.dy, side = -rx * s.dy + ry * s.dx;
            if (Math.abs(along) > L.len / 2 + clear || Math.abs(side) > s.r + 40) continue;
            const q = side < 0 ? -1 : 1; dx = -s.dy * q; dy = s.dx * q; far = s.r + clear - Math.abs(side);
          } else {
            const g = Math.sqrt(rx * rx + ry * ry) || 1, r = s.r + (d.aim === 'steer' && t >= s.start ? 160 : 0); if (g > r + 30) continue;
            dx = rx / g; dy = ry / g; far = r + clear - g;
          }
        }
        if (!far) continue;
        // everybody on the same side of it goes the same way
        let k = 0, m = -1e18; for (let i = 0; i < 8; i++) { const v = dx * DIR8[i][0] + dy * DIR8[i][1]; if (v > m) { m = v; k = i; } }
        const key = String(k), g = go.get(key) || { ids: [], x: 0, y: 0, dx: DIR8[k][0], dy: DIR8[k][1], far: 0 };
        g.ids.push(u.id); g.x += u.x; g.y += u.y; g.far = Math.max(g.far, far); go.set(key, g);
      }
      for (const g of [...go.values()].sort((a, b) => b.ids.length - a.ids.length).slice(0, 4)) {
        const n = g.ids.length, clampX = (v: number) => Math.max(40, Math.min(w.map.w - 40, v)), clampY = (v: number) => Math.max(40, Math.min(w.map.h - 40, v));
        out.push({ t: 'move', ids: g.ids, x: clampX(g.x / n + g.dx * (g.far + 40)), y: clampY(g.y / n + g.dy * (g.far + 40)) });
        for (const id of g.ids) this.dodging.set(id, d.aim === 'steer' && t >= s.start ? t + 60 : s.start + (s.side === 'us' || s.side === 'shards' ? 30 : 160));
      }
    }
    if (this.reacted.size > 40) this.reacted.clear();
    // what it knows of the enemy: units it sees now, buildings where it has been
    const known = [...enemies]; for (const e of w.ents.values()) if (e.type === 'bld' && w.isEnemy(me, e.owner) && e.kind !== 'bonewall' && w.exploredBy(me, e.x, e.y)) known.push(e);
    const side = w.players[me].side, d = SUPERS[side], F = SUPER_FX;
    const reach = side === 'elders' ? 190 : d.r, lasts = { us: 1, china: 2, ashen: 1, android: 5, elders: 5, shards: 1.6, veil: 6 } as Record<Side, number>;
    // supply it can expect to destroy in one thing
    const worth = (e: Ent) => {
      if (e.type === 'unit' && !d.air && UNITS[e.kind].cls === 'air') return 0;
      const price = e.kind === 'hq' ? 1000 : (e.type === 'unit' ? UNITS[e.kind].s + UNITS[e.kind].p : (BLDS[e.kind].s + BLDS[e.kind].p) * (e.kind === 'super' ? 1.5 : 0.8));
      const dmg = d.dmg * lasts[side] * (e.type === 'bld' ? d.vsBld : 1), f = e.kind === 'hq' ? Math.min(0.25, dmg / (e.maxHp + e.shMax)) : Math.min(1, dmg / (e.hp + e.sh));
      return price * (f >= 1 ? 1 : f * 0.4) * (e.type === 'unit' && e.path.length ? 0.35 : 1); // it will have walked on by then
    };
    const vals = known.map(e => ({ e, v: worth(e) })).filter(k => k.v > 0);
    const inRange = (p: { x: number; y: number }, r: number, not?: Set<number>) => vals.reduce((n, k) => n + (dd(k.e, p) < r * r && !not?.has(k.e.id) ? k.v : 0), 0);
    // 2. steer the wind to where it does most, the nearer the better
    const wind = w.shots.find(s => s.owner === me && s.side === 'veil' && t >= s.start - 20);
    if (wind) {
      let b: Ent | null = null, bv = 0;
      for (const { e } of vals) { const v = inRange(e, wind.r) / (1 + Math.sqrt(dd(e, wind)) / 250); if (v > bv) { bv = v; b = e; } }
      if (b) out.push({ t: 'steer', x: b.x, y: b.y });
    }
    // 3. fire its own: at the best thing it can find, and it gets less picky while it waits
    const b = w.superOf(me);
    if (!b || !b.built || b.chg > 0 || b.sellT) { this.readyAt = 0; return; }
    if (!this.readyAt) this.readyAt = t;
    const want = Math.max(150, 700 - (t - this.readyAt) / 20 * 8);
    const cands = vals.filter(k => w.canStrike(me, k.e.x, k.e.y)).sort((p, q) => q.v - p.v || p.e.id - q.e.id).slice(0, 40).map(k => k.e);
    const best = (r: number, not?: Set<number>) => { let c: Ent | null = null, cv = 0; for (const e of cands) { const v = inRange(e, r, not); if (v > cv) { cv = v; c = e; } } return [c, cv] as [Ent | null, number]; };
    const at = (e: Ent) => ({ x: e.x, y: e.y });
    if (d.aim === 'rods') {
      const not = new Set<number>(), pts: { x: number; y: number }[] = []; let sum = 0;
      for (let i = 0; i < F.rods; i++) { const [c, v] = best(d.r, not); if (!c) break; sum += v; pts.push(at(c)); for (const k of vals) if (dd(k.e, c) < d.r * d.r) not.add(k.e.id); }
      while (pts.length && pts.length < F.rods) pts.push(pts[0]);
      if (pts.length && sum >= want) out.push({ t: 'super', pts, dir: 0 });
    } else if (d.aim === 'lane') {
      let c: Ent | null = null, cv = 0, dir = 0;
      for (const e of cands) for (let i = 0; i < 4; i++) {
        const v = vals.reduce((n, k) => { const rx = k.e.x - e.x, ry = k.e.y - e.y; return n + (Math.abs(rx * DIR8[i][0] + ry * DIR8[i][1]) < F.lane.len / 2 && Math.abs(-rx * DIR8[i][1] + ry * DIR8[i][0]) < d.r ? k.v : 0); }, 0);
        if (v > cv) { cv = v; c = e; dir = i; }
      }
      if (c && cv >= want) { // the rows walk away from its own base
        const v = DIR8[dir]; if ((c.x - b.x) * v[0] + (c.y - b.y) * v[1] < 0) dir += 4;
        out.push({ t: 'super', pts: [at(c)], dir });
      }
    } else { const [c, v] = best(reach); if (c && v >= want) out.push({ t: 'super', pts: [at(c)], dir: 0 }); }
  }

  // what it brings: three of its side's usual powers, and others for a change, all from the ones open at launch
  pickPowers(side: Side): PowerKind[] {
    const mix = (l: PowerKind[]) => { l = l.slice(); for (let i = l.length - 1; i > 0; i--) { const j = this.rng.int(i + 1); [l[i], l[j]] = [l[j], l[i]]; } return l; };
    const usual = mix(LOADOUT[side].filter(k => LAUNCH_POWERS[side].includes(k))).slice(0, LOADOUT_MAX / 2);
    return [...usual, ...mix(LAUNCH_POWERS[side].filter(k => !usual.includes(k))).slice(0, LOADOUT_MAX - usual.length)];
  }

  // Menders put a broken unit back together, Ciphers take over a vehicle that comes close
  moves(w: World, out: Command[], mine: Ent[], enemies: Ent[]) {
    for (const u of mine) {
      const k = UNITS[u.kind].ability.kind; if ((k !== 'rebuild' && k !== 'override') || u.abilCd > 0) continue;
      let use = false;
      if (k === 'rebuild') { for (const e of w.ents.values()) if (e.broken && e.owner === this.me && dd(e, u) < ANDROID.rebuild * ANDROID.rebuild) { use = true; break; } }
      else use = enemies.some(e => UNITS[e.kind].cls === 'veh' && !UNITS[e.kind].unique && !e.broken && dd(e, u) < ANDROID.override * ANDROID.override);
      if (use) { out.push({ t: 'ability', ids: [u.id] }); return; }
    }
  }

  // APCs: pick up idle infantry at home, ride out with the army, let them out when a fight starts or out in the field
  apcs(w: World, out: Command[], mine: Ent[], enemies: Ent[], hq: Ent) {
    for (const apc of mine) {
      const T = UNITS[apc.kind]; if (!T.seats || T.seats < 2 || apc.stunT > 0) continue; // (a Skiff is used as a scout)
      const danger = enemies.some(e => dd(e, apc) < 330 * 330);
      if (apc.cargo.length && !T.fireOut && (danger || (apc.order.t === 'idle' && dd(apc, hq) > 900 * 900))) { out.push({ t: 'unload', ids: [apc.id] }); continue; }
      const seats = T.seats - apc.cargo.length;
      if (!seats || danger || apc.order.t !== 'idle' || dd(apc, hq) > 900 * 900 || mine.some(u => u.order.t === 'load' && u.order.target === apc.id)) continue;
      const riders = mine.filter(u => UNITS[u.kind].cls === 'inf' && !UNITS[u.kind].captures && u.order.t === 'idle' && !this.task.has(u.id) && dd(u, apc) < 500 * 500)
        .sort((a, b) => dd(a, apc) - dd(b, apc)).slice(0, seats);
      if (riders.length) out.push({ t: 'load', ids: riders.map(u => u.id), apc: apc.id });
    }
  }

  // engineers: take a lone enemy building near the army; two together take a Command base the army has reached
  engineers(w: World, out: Command[], mine: Ent[], army: Ent[], enemies: Ent[]) {
    const engs = mine.filter(u => UNITS[u.kind].captures && u.stunT <= 0);
    if (!engs.length) return;
    const busy = (u: Ent) => u.order.t === 'attack' && w.get(u.order.target)?.type === 'bld';
    const free = engs.filter(u => !busy(u));
    if (!free.length) return;
    const blds: Ent[] = [];
    for (const e of w.ents.values()) if (e.type === 'bld' && e.built && w.isEnemy(this.me, e.owner) && w.canSee(this.me, e)) blds.push(e);
    const guarded = (b: Ent, r: number) => enemies.reduce((s, e) => s + (dd(e, b) < r * r ? UNITS[e.kind].pop : 0), 0);
    // a base we breached: finish it with another engineer
    for (const b of blds) if (b.kind === 'hq' && b.breachBy >= 0 && w.isAlly(this.me, b.breachBy) && b.breachEnd - w.tick > sec(8)) {
      const u = free.filter(e => e.id !== b.breachEng).sort((a, c) => dd(a, b) - dd(c, b))[0];
      if (u && dd(u, b) < 1400 * 1400) { out.push({ t: 'attack', ids: [u.id], target: b.id }); return; }
    }
    // two engineers at an enemy Command base the army is fighting at, once its defenders are thin
    if (free.length >= 2 && this.attacking && army.length) {
      const c = centre(army);
      const hqB = blds.filter(b => b.kind === 'hq' && dd(b, c) < 650 * 650 && guarded(b, 450) <= 4).sort((a, b) => dd(a, c) - dd(b, c))[0];
      if (hqB) { const two = free.sort((a, b) => dd(a, hqB) - dd(b, hqB)).slice(0, 2); out.push({ t: 'attack', ids: two.map(u => u.id), target: hqB.id }); return; }
    }
    // one engineer at the nearest unguarded building (not a Command base)
    for (const u of free) {
      const b = blds.filter(x => x.kind !== 'hq' && !FIELD[x.kind] && dd(x, u) < 900 * 900 && guarded(x, 300) === 0).sort((a, c) => dd(a, u) - dd(c, u))[0];
      if (b) { out.push({ t: 'attack', ids: [u.id], target: b.id }); return; }
    }
  }

  // send the nearest idle ground unit to a crate it can see near home (vehicle and power crates first)
  crates(w: World, out: Command[], mine: Ent[], hq: Ent) {
    const rank = (k: string) => (k === 'vehicle' ? 0 : k === 'power' ? 1 : 2);
    const cs: Ent[] = [];
    for (const e of w.ents.values()) if (e.type === 'crate' && dd(e, hq) < 1300 * 1300 && w.canSee(this.me, e) && !(e.rig >= 0 && (w.isAlly(this.me, e.rig) || w.foundBy(e, this.me)))) cs.push(e); // not the rigged ones it knows of
    cs.sort((a, b) => rank(a.kind) - rank(b.kind) || dd(a, hq) - dd(b, hq));
    for (const c of cs) {
      if (mine.some(u => (u.order.t === 'move' || u.order.t === 'amove') && dd(u.order, c) < 50 * 50)) continue; // someone is on the way
      const u = mine.filter(u => u.order.t === 'idle' && UNITS[u.kind].cls !== 'air' && u.stunT <= 0 && !this.task.has(u.id) && dd(u, c) < 800 * 800)
        .sort((a, b) => dd(a, c) - dd(b, c))[0];
      if (u) { out.push({ t: 'move', ids: [u.id], x: c.x, y: c.y }); return; }
    }
  }

  // send small groups to take neutral or enemy towers near home
  towers(w: World, out: Command[], army: Ent[], towers: Ent[], hq: Ent, maxDist: number) {
    const p = this.prof, minutes = w.tick / (20 * 60);
    if (minutes < p.mastStart) return;
    const foes = w.players.filter(q => q.alive && w.isEnemy(this.me, q.id)).map(q => w.get(q.hq)).filter((e): e is Ent => !!e);
    const ownHalf = (t: Ent) => foes.every(f => dd(t, hq) <= dd(t, f));
    const want = towers.filter(t => !w.isAlly(this.me, t.owner) && dd(t, hq) < maxDist * maxDist && (minutes >= p.mastAll || ownHalf(t)) && (t.type !== 'derrick' || w.players[this.me].supply >= DERRICK.cost))
      .sort((a, b) => dd(a, hq) - dd(b, hq));
    for (const [uid, tid] of this.task) {
      const u = w.get(uid), t = w.get(tid);
      if (!u || !t || w.isAlly(this.me, t.owner) || (u.order.t === 'idle' && dd(u, t) > 150 * 150)) this.task.delete(uid);
    }
    const busy = new Set(this.task.values());
    const idle = army.filter(u => !this.task.has(u.id) && u.order.t === 'idle' && baseOf(u.kind) !== 'hound' && !rear(u));
    for (const t of want) {
      if (busy.size >= p.mastGroups) break;
      if (busy.has(t.id) || !idle.length) continue;
      idle.sort((a, b) => dd(a, t) - dd(b, t));
      const group = idle.splice(0, Math.min(this.habits(w)?.party ?? 3, idle.length));
      for (const u of group) this.task.set(u.id, t.id);
      out.push({ t: 'amove', ids: group.map(u => u.id), x: t.x, y: t.y });
      busy.add(t.id);
    }
  }
}

// goes with the army but has no business taking masts: Aegis, Relay, Menders
const rear = (u: Ent) => { const d = UNITS[u.kind]; return !!d.dome || !!d.relay || (!!d.heal && !d.captures); };
function dd(a: { x: number; y: number }, b: { x: number; y: number }) { return (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y); }

function centre(us: Ent[]) { return us.reduce((a, u) => ({ x: a.x + u.x / us.length, y: a.y + u.y / us.length }), { x: 0, y: 0 }); }
