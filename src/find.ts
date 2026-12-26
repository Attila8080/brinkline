// Watches a playback once a second and notes the facts (facts.ts): first builds, armies over time, masts, and what brought each base down.
import { World, Ent } from './sim';
import { UNITS } from './data';
import { EVERY_MIN, Fall, Facts, FIRSTS, SeatFacts } from './facts';
import { Replay } from './replay';
import { STATS_VER } from './stats';
import { HZ } from './recording';

const NEAR = 420, LAST = 60;       // an attack: enemies this close to the base, over its last 60 seconds
const SEC = HZ;                    // match seconds, whatever speed was picked
const count = (l: Ent[]) => { const o: Record<string, number> = {}; for (const e of l) o[e.kind] = (o[e.kind] || 0) + 1; return o; };
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < NEAR;
interface Look { at: number; foes: Map<number, string>; guns: number; own: number; lvl: number; hp: number; hitBy: number }

export class Finder {
  seats: SeatFacts[]; falls: Fall[] = []; lead = -1; private looks: Look[][]; private had = new Set<number>(); private out = new Set<number>(); private mast: number[]; private secs = 0;
  constructor(public r: Replay) {
    const g = r.game, w = g.world;
    this.seats = r.rec.cfg.players.map((p: any) => ({ side: w.players[p.pid].side, team: w.teams[p.pid], ai: p.ai || '', won: false, left: false, first: [], army: [], masts: 0 }));
    this.looks = w.players.map(() => []); this.mast = w.players.map(() => 0);
    for (const e of w.ents.values()) this.had.add(e.id); // what everyone starts with
  }
  /** after every tick */
  see() {
    const w = this.r.game.world, t = w.tick;
    if (t % SEC === 0) this.second(w, Math.round(t / SEC));
    for (const p of w.players) if (!p.alive && !this.out.has(p.id)) { this.out.add(p.id); this.fell(w, p.id); }
  }
  private second(w: World, s: number) {
    this.secs = s;
    const units = [...w.ents.values()].filter(e => e.type === 'unit' && !e.decoy), towers = [...w.ents.values()].filter(e => e.type === 'tower');
    for (const e of w.ents.values()) {
      if (this.had.has(e.id) || e.owner < 0 || (e.type !== 'unit' && e.type !== 'bld')) continue;
      this.had.add(e.id); const f = this.seats[e.owner]?.first; if (f && f.length < FIRSTS && !e.decoy && e.dieT === 0) f.push(e.kind);
    }
    for (const p of w.players) {
      if (towers.length) this.mast[p.id] += towers.filter(x => x.owner === p.id).length / towers.length;
      if (s % (EVERY_MIN * 60) === 0 && p.alive) this.seats[p.id].army.push(count(units.filter(u => u.owner === p.id)));
      const hq = w.get(p.hq), l = this.looks[p.id]; if (!p.alive || !hq) continue;
      l.push({ at: s, foes: new Map(units.filter(u => w.isEnemy(p.id, u.owner) && near(u, hq)).map(u => [u.id, u.kind])), guns: [...w.ents.values()].filter(e => e.type === 'bld' && e.built && e.kind === 'turret' && w.isAlly(p.id, e.owner) && near(e, hq)).length,
        own: units.filter(u => w.isAlly(p.id, u.owner) && near(u, hq)).length, lvl: hq.lvl, hp: hq.hp / hq.maxHp, hitBy: hq.lastBy });
      while (l[0].at < s - LAST) l.shift();
    }
    if (s === 300) { const by = new Map<number, number>(); for (const x of towers) if (x.owner >= 0) by.set(w.teams[x.owner], (by.get(w.teams[x.owner]) || 0) + 1); const o = [...by].sort((a, b) => b[1] - a[1]); if (o.length && o[0][1] > (o[1]?.[1] || 0)) this.lead = o[0][0]; }
  }
  private fell(w: World, pid: number) {
    const l = this.looks[pid], last = l[l.length - 1], hq = w.get(w.players[pid].hq); if (!last) return;
    const captured = !!hq && hq.hp > 0 && hq.owner !== pid && hq.owner >= 0;
    if (!captured && last.hp > 0.35) return; // surrendered, or walked out: nobody brought it down
    const by: Record<string, number> = {}, seen = new Map<number, string>();
    for (const x of l) { const c: Record<string, number> = {}; for (const [id, k] of x.foes) { c[k] = (c[k] || 0) + 1; seen.set(id, k); } for (const k in c) by[k] = Math.max(by[k] || 0, c[k]); }
    let lost = 0; for (const id of seen.keys()) if (!w.get(id)) lost++;
    const foe = captured ? hq!.owner : w.isEnemy(pid, last.hitBy) ? last.hitBy : w.players.find(p => w.isEnemy(pid, p.id) && [...seen.keys()].some(id => w.get(id)?.owner === p.id))?.id ?? -1;
    this.falls.push({ min: Math.round(w.tick / SEC / 6) / 10, seat: pid, side: this.seats[pid].side, from: this.seats[foe]?.side || 'unknown', how: captured ? 'captured' : 'destroyed', guns: Math.max(...l.map(x => x.guns)), gun: last.lvl,
      by, cost: Math.round(Object.entries(by).reduce((n, [k, c]) => n + c * (UNITS[k]?.s || 0), 0)), lost, defenders: Math.max(...l.map(x => x.own)) });
  }
  done(): Facts {
    const w = this.r.game.world, rec = this.r.rec;
    this.seats.forEach((s, i) => { s.won = w.teamWon(i); s.left = !s.ai && rec.last[i] < rec.end - 10 * SEC && w.players[i].outAt === 0 || (!s.ai && w.players[i].outAt > rec.last[i] + 10 * SEC); s.masts = Math.round(100 * this.mast[i] / Math.max(1, this.secs)); });
    return { v: 1, ver: STATS_VER, mins: Math.round(w.tick / SEC / 6) / 10, map: String(w.map.name).slice(0, 40), size: this.seats.length, seats: this.seats, falls: this.falls.slice(0, 4), lead: this.lead, winTeam: w.winTeam };
  }
}

/** plays a recording to the end and says what it shows, or null if it did not play back right */
export async function findFacts(r: Replay, breathe: () => Promise<void> = async () => {}): Promise<Facts | null> {
  const f = new Finder(r); let at = Date.now();
  while (r.step()) { f.see(); if (r.bad >= 0) return null; if (Date.now() - at > 40) { await breathe(); at = Date.now(); } }
  f.see(); return r.good > 0 && r.bad < 0 ? f.done() : null;
}
