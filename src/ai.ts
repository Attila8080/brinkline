// Simple opponent. It only reads the world and returns commands, exactly like a human
// player's input would, so it slots into lockstep later without touching the sim.

import { World, Command, Ent, Rng } from './sim';
import { UNITS, BLDS, TIERS, sec, Cls } from './data';

export type AiLevel = 'recruit' | 'easy' | 'normal' | 'hard' | 'passive';

// Human-pace limits. thinkEvery = reaction time in ticks (20 ticks = 1s). apm = orders per minute.
// income = share of normal income (handicap, applied in the sim). armyCap = army population it stops training at.
// queue = units queued per factory. Waves: first at firstAttack minutes with attackAt pop, then +grow per wave up to
// waveMax, at least pause seconds apart; retreat = pull back after losing half a wave. maxTier = highest tech tier.
export interface AiProfile { thinkEvery: number; apm: number; income: number; armyCap: number; queue: number; firstAttack: number; attackAt: number; grow: number; waveMax: number; pause: number; retreat: boolean; counters: boolean; tier2: number; tier3: number; maxTier: number }
export const AI_PROFILES: Record<AiLevel, AiProfile> = {
  recruit: { thinkEvery: 80, apm: 10, income: 0.55, armyCap: 8,   queue: 1, firstAttack: 10,  attackAt: 8,   grow: 0, waveMax: 8,  pause: 120, retreat: true,  counters: false, tier2: 99,  tier3: 99, maxTier: 1 },
  easy:    { thinkEvery: 60, apm: 15, income: 0.7,  armyCap: 14,  queue: 1, firstAttack: 8,   attackAt: 12,  grow: 4, waveMax: 20, pause: 90,  retreat: true,  counters: false, tier2: 8,   tier3: 99, maxTier: 2 },
  normal:  { thinkEvery: 30, apm: 30, income: 0.95, armyCap: 30,  queue: 2, firstAttack: 5,   attackAt: 16,  grow: 6, waveMax: 32, pause: 60,  retreat: false, counters: true,  tier2: 5,   tier3: 12, maxTier: 3 },
  hard:    { thinkEvery: 10, apm: 70, income: 1,    armyCap: 999, queue: 2, firstAttack: 3,   attackAt: 14,  grow: 6, waveMax: 44, pause: 0,   retreat: false, counters: true,  tier2: 3.5, tier3: 9,  maxTier: 3 },
  passive: { thinkEvery: 20, apm: 45, income: 1,    armyCap: 999, queue: 2, firstAttack: 999, attackAt: 999, grow: 0, waveMax: 999, pause: 0, retreat: false, counters: false, tier2: 5,   tier3: 12, maxTier: 3 },
};

const ORDER = ['pad', 'barracks', 'pad', 'garage', 'pad', 'turret', 'airpad', 'pad', 'turret'];

export class AI {
  rng: Rng;
  attackAt: number;
  attacking = false;
  waveStart = 0; // army pop when the current wave set off
  nextWave = 0; // tick before which no new wave starts
  task = new Map<number, number>(); // unit id -> tower id it is sent to
  tokens = 0; // order budget: refills at the profile's APM, capped so it cannot bank a burst
  constructor(public me: number, public level: AiLevel, seed: number) {
    this.rng = new Rng(seed);
    this.attackAt = AI_PROFILES[level].attackAt;
  }
  get prof() { return AI_PROFILES[this.level]; }

  // called every tick; returns orders only when its reaction time has passed, within its APM budget
  update(w: World): Command[] {
    const p = this.prof;
    if (w.tick % p.thinkEvery !== (this.me * 7) % p.thinkEvery) return [];
    this.tokens = Math.min(4, this.tokens + p.apm * p.thinkEvery / (60 * 20));
    if (this.tokens < 1) return [];
    const pri = (c: Command) => (c.t === 'amove' || c.t === 'move' || c.t === 'attack' ? 0 : c.t === 'tier' ? 1 : c.t === 'build' || c.t === 'outpost' ? 2 : 3);
    const out = this.think(w).map((c, i) => ({ c, i })).sort((a, b) => pri(a.c) - pri(b.c) || a.i - b.i).map(x => x.c);
    const n = Math.min(out.length, Math.floor(this.tokens));
    this.tokens -= n;
    return out.slice(0, n);
  }

  think(w: World): Command[] {
    const out: Command[] = [];
    const pl = w.players[this.me];
    if (!pl.alive || w.winner >= 0) return out;
    const hq = w.get(pl.hq); if (!hq) return out;
    const mine: Ent[] = [], blds: Ent[] = [], enemies: Ent[] = [], towers: Ent[] = [], sites: Ent[] = [];
    for (const e of w.ents.values()) {
      if (e.type === 'tower') towers.push(e);
      else if (e.type === 'site') sites.push(e);
      else if (e.owner === this.me) (e.type === 'unit' ? mine : blds).push(e);
      else if (e.type === 'unit' && w.isEnemy(this.me, e.owner)) enemies.push(e);
    }
    const bases = blds.filter(b => (b.kind === 'hq' || b.kind === 'outpost') && b.built);

    // 1. build in base slots, one construction at a time
    const constructing = blds.some(b => !b.built);
    if (!constructing) {
      const have: Record<string, number> = {};
      for (const b of blds) have[b.kind] = (have[b.kind] || 0) + 1;
      const tally: Record<string, number> = {};
      for (const k of ORDER) {
        tally[k] = (tally[k] || 0) + 1;
        if ((have[k] || 0) >= tally[k]) continue;
        const d = BLDS[k];
        if (d.tier > pl.tier) continue;
        if (pl.supply >= d.s && pl.power >= d.p) {
          for (const b of bases) { const slot = b.slots.indexOf(0); if (slot >= 0) { out.push({ t: 'build', base: b.id, slot, kind: k }); break; } }
        }
        break;
      }
    }

    // 2. tech up (save for it once the time comes)
    const minutes = w.tick / sec(60);
    let saveFor = 0;
    if (pl.tierProg === 0 && pl.tier < Math.min(3, this.prof.maxTier)) {
      const t = TIERS[pl.tier + 1]!;
      const ready = pl.tier === 1 ? blds.some(b => b.kind === 'garage') && minutes > this.prof.tier2 : minutes > this.prof.tier3;
      if (ready) {
        if (pl.supply >= t.s && pl.power >= t.p) out.push({ t: 'tier', base: hq.id });
        else saveFor = t.s;
      }
    }

    // 3. expand after a few minutes
    if (minutes > 4 && pl.supply > BLDS.outpost.s + 150 && !blds.some(b => b.kind === 'outpost')) {
      const free = sites.filter(s => !s.taken).sort((a, b) => dd(a, hq) - dd(b, hq))[0];
      if (free) {
        const near = mine.some(u => dd(u, free) < 250 * 250);
        if (near) out.push({ t: 'outpost', site: free.id });
        else if (mine.length) { const u = mine.slice().sort((a, b) => dd(a, free) - dd(b, free))[0]; out.push({ t: 'move', ids: [u.id], x: free.x, y: free.y }); }
      }
    }

    // 4. train units, countering what the enemy fields (up to the level's army size)
    const armyNow = mine.reduce((s, u) => s + (UNITS[u.kind].dmg > 0 || u.kind === 'engineer' ? UNITS[u.kind].pop : 0), 0)
      + blds.reduce((s, b) => s + b.queue.reduce((q, k) => q + UNITS[k].pop, 0), 0);
    const enemyCls: Record<Cls, number> = { inf: 0, veh: 0, air: 0 };
    for (const e of enemies) enemyCls[UNITS[e.kind].cls] += UNITS[e.kind].pop;
    const reserve = (constructing ? 0 : 90) + saveFor;
    for (const b of blds) {
      const trains = BLDS[b.kind].trains;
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
        if (k === 'engineer') wt = mine.filter(u => u.kind === 'engineer').length < 1 && pl.tier >= 2 ? 1.2 : 0;
        if (k === 'scout' && mine.filter(u => u.kind === 'scout').length >= 3) wt *= 0.3;
        if (wt > bw) { bw = wt; best = k; }
      }
      const d = UNITS[best];
      if (best && pl.supply >= d.s + reserve && pl.power >= d.p && pl.pop + d.pop <= pl.popCap && armyNow + d.pop <= this.prof.armyCap) out.push({ t: 'train', bld: b.id, kind: best });
    }

    // 5. army orders
    const army = mine.filter(u => UNITS[u.kind].dmg > 0 || u.kind === 'engineer');
    const armyPop = army.reduce((s, u) => s + UNITS[u.kind].pop, 0);
    const threat = enemies.find(e => blds.some(b => dd(e, b) < 480 * 480));
    if (threat) {
      const ids = army.filter(u => u.order.t !== 'attack' && dd(u, threat) > 200 * 200).map(u => u.id);
      if (ids.length) out.push({ t: 'amove', ids, x: threat.x, y: threat.y });
      return out;
    }
    if (this.level === 'passive') { this.towers(w, out, army.filter(u => dd(u, hq) < 900 * 900), towers, hq, 900); return out; }

    const earliest = this.prof.firstAttack;
    const wave = Math.min(this.attackAt, this.prof.waveMax, this.prof.armyCap);
    if (!this.attacking && armyPop >= wave && minutes >= earliest && w.tick >= this.nextWave) { this.attacking = true; this.waveStart = armyPop; this.task.clear(); }
    if (this.attacking) {
      const beaten = army.length < 3 || (this.prof.retreat && armyPop * 2 < this.waveStart);
      if (beaten) {
        this.attacking = false; this.attackAt = Math.min(this.prof.waveMax, this.attackAt + this.prof.grow);
        this.nextWave = w.tick + sec(this.prof.pause);
        if (army.length) out.push({ t: 'move', ids: army.map(u => u.id), x: hq.x + (w.map.w / 2 > hq.x ? 160 : -160), y: hq.y }); // fall back home
      }
      else {
        // target: closest enemy tower, else enemy HQ
        const enemyTowers = towers.filter(t => w.isEnemy(this.me, t.owner));
        const centre = army.reduce((a, u) => ({ x: a.x + u.x / army.length, y: a.y + u.y / army.length }), { x: 0, y: 0 });
        let goal: { x: number; y: number } | undefined = enemyTowers.sort((a, b) => dd(a, centre) - dd(b, centre))[0];
        if (!goal || this.rng.next() < 0.002 * minutes) {
          // nearest living enemy command base
          const hqs = w.players.filter(p => p.alive && w.isEnemy(this.me, p.id)).map(p => w.get(p.hq)).filter((e): e is Ent => !!e);
          goal = hqs.sort((a, b) => dd(a, centre) - dd(b, centre))[0];
        }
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

  // send small groups to take neutral or enemy towers near home
  towers(w: World, out: Command[], army: Ent[], towers: Ent[], hq: Ent, maxDist: number) {
    const want = towers.filter(t => !w.isAlly(this.me, t.owner) && dd(t, hq) < maxDist * maxDist).sort((a, b) => dd(a, hq) - dd(b, hq));
    for (const [uid, tid] of this.task) {
      const u = w.get(uid), t = w.get(tid);
      if (!u || !t || w.isAlly(this.me, t.owner) || (u.order.t === 'idle' && dd(u, t) > 150 * 150)) this.task.delete(uid);
    }
    const busy = new Set(this.task.values());
    const idle = army.filter(u => !this.task.has(u.id) && u.order.t === 'idle');
    for (const t of want) {
      if (busy.has(t.id) || !idle.length) continue;
      idle.sort((a, b) => dd(a, t) - dd(b, t));
      const group = idle.splice(0, Math.min(3, idle.length));
      for (const u of group) this.task.set(u.id, t.id);
      out.push({ t: 'amove', ids: group.map(u => u.id), x: t.x, y: t.y });
      busy.add(t.id);
    }
  }
}

function dd(a: { x: number; y: number }, b: { x: number; y: number }) { return (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y); }
