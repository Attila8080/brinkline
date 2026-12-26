// Lockstep command session. No DOM here, so Node tests run exactly this code.
//
// Single player: commands are stamped for tick + RULES.inputDelay and run locally.
// Online: each human sends one "frame" per tick, holding the orders they gave, stamped for tick + delay.
// A peer may only simulate tick T once it holds every human's frame for T, so every browser applies the
// same orders on the same tick. AI players run on every peer from the shared world state (no traffic).
// Every second each frame also carries a checksum of the world; a mismatch means a desync.

import { World, Command, Cmd } from './sim';
import { MARK_EVERY } from './recording';
import { RULES, UNITS, BLDS, POWERS } from './data';

export const HASH_EVERY = 20; // ticks (1 s)
export const MAX_FRAME_CMDS = 50; // orders per frame; keep in sync with server/room.ts

// Orders from other players are checked for shape before they reach the simulation, so a broken or
// tampered client cannot crash everyone else's game. (Whether an order is allowed is checked by the sim.)
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const ids = (v: unknown) => Array.isArray(v) && v.length <= 300 && v.every(x => Number.isInteger(x));
export function validCommand(c: any): c is Command {
  if (!c || typeof c !== 'object' || typeof c.t !== 'string') return false;
  switch (c.t) {
    case 'move': case 'amove': return ids(c.ids) && num(c.x) && num(c.y);
    case 'attack': return ids(c.ids) && Number.isInteger(c.target);
    case 'stop': case 'ability': return ids(c.ids);
    case 'build': return Number.isInteger(c.base) && Number.isInteger(c.slot) && typeof c.kind === 'string' && Object.prototype.hasOwnProperty.call(BLDS, c.kind);
    case 'train': return Number.isInteger(c.bld) && typeof c.kind === 'string' && Object.prototype.hasOwnProperty.call(UNITS, c.kind);
    case 'cancel': return Number.isInteger(c.bld);
    case 'tier': return Number.isInteger(c.base);
    case 'outpost': return Number.isInteger(c.site);
    case 'rally': return Number.isInteger(c.base) && num(c.x) && num(c.y);
    case 'surrender': return true;
    case 'sell': return Number.isInteger(c.bld);
    case 'research': return Number.isInteger(c.base) && (c.kind === 'salvage' || c.kind === 'camo');
    case 'upgrade': return Number.isInteger(c.bld) && (c.gen === undefined || typeof c.gen === 'boolean');
    case 'load': return ids(c.ids) && Number.isInteger(c.apc);
    case 'unload': return ids(c.ids);
    case 'bunker': return Number.isInteger(c.apc) && num(c.x) && num(c.y);
    case 'super': return Array.isArray(c.pts) && c.pts.length >= 1 && c.pts.length <= 3 && c.pts.every((q: any) => !!q && num(q.x) && num(q.y)) && Number.isInteger(c.dir);
    case 'steer': return num(c.x) && num(c.y);
    case 'loadout': return Array.isArray(c.kinds) && c.kinds.length <= 40 && c.kinds.every((k: unknown) => typeof k === 'string' && k.length < 20);
    case 'power': return typeof c.kind === 'string' && Object.prototype.hasOwnProperty.call(POWERS, c.kind) && num(c.x) && num(c.y) && Number.isInteger(c.dir);
  }
  return false;
}

export interface Frame { k: 'f'; t: number; c: Command[]; h?: [number, number]; m?: [number, string] }

export interface OnlineOpts {
  me: number;                 // my player id
  humans: number[];           // player ids that send frames (including me)
  delay: number;              // ticks between giving an order and it running
  send: (f: Frame) => void;   // to the relay
  meta?: () => [number, string]; // my selections count and device, for the end-of-match report
}

export class Session {
  pending = new Map<number, Cmd[]>(); // locally scheduled commands (AI, single player)
  log: Cmd[] = []; // full command log: enough to replay a match
  marks: [number, number][] | null = null; // set to [] to keep check numbers for a recording (recording.ts)
  // online state
  online: OnlineOpts | null = null;
  frames = new Map<number, Map<number, Command[]>>();
  outbox: Command[] = [];
  sentUpTo = -1;
  lastFrame = new Map<number, number>();   // player -> last tick we hold a frame for
  dropAt = new Map<number, number>();      // player -> first tick they no longer send frames for
  myHashes = new Map<number, number>();
  theirHashes = new Map<number, Map<number, number>>(); // tick -> player -> hash
  meta = new Map<number, [number, string]>();          // player -> [selections, device]
  desync: { tick: number; player: number } | null = null;
  hashToSend: [number, number] | null = null;
  stalledOn: number[] = [];

  constructor(public world: World) {}

  goOnline(o: OnlineOpts) {
    this.online = o;
    for (const p of o.humans) this.lastFrame.set(p, o.delay - 1);
  }

  submit(player: number, c: Command) {
    if (this.online && player === this.online.me) { this.outbox.push(c); return; }
    const delay = this.online ? this.online.delay : RULES.inputDelay;
    const cmd: Cmd = { tick: this.world.tick + delay, player, c };
    const list = this.pending.get(cmd.tick) || [];
    list.push(cmd); this.pending.set(cmd.tick, list);
  }

  // send my frame for (current tick + delay) once; safe to call every animation frame
  pump() {
    const o = this.online; if (!o) return;
    const t = this.world.tick + o.delay;
    if (this.sentUpTo >= t) return;
    if (this.dropAt.has(o.me)) return;
    // Send (and run ourselves) exactly what the other screens will accept: orders that pass the same checks,
    // at most MAX_FRAME_CMDS a frame (any extra wait for the next frame). Otherwise our own game could differ.
    const ok = this.outbox.filter(validCommand);
    const f: Frame = { k: 'f', t, c: JSON.parse(JSON.stringify(ok.slice(0, MAX_FRAME_CMDS))) };
    this.outbox = ok.slice(MAX_FRAME_CMDS);
    if (this.hashToSend) { f.h = this.hashToSend; this.hashToSend = null; if (o.meta) f.m = o.meta(); }
    this.sentUpTo = t;
    this.receive(o.me, f);
    o.send(f);
  }

  receive(player: number, f: Frame) {
    if (!this.online || !Number.isInteger(f.t) || !Array.isArray(f.c)) return;
    if (this.dropAt.has(player)) return;
    if (player !== this.online.me) {
      if (f.t < this.world.tick || this.frames.get(f.t)?.has(player)) return; // too late or a repeat: ignore
      f = { ...f, c: f.c.filter(validCommand).slice(0, MAX_FRAME_CMDS) };
    }
    let m = this.frames.get(f.t); if (!m) { m = new Map(); this.frames.set(f.t, m); }
    m.set(player, f.c);
    if (f.t > (this.lastFrame.get(player) ?? -1)) this.lastFrame.set(player, f.t);
    if (f.m) this.meta.set(player, f.m);
    if (f.h && player !== this.online.me) {
      const [tick, hash] = f.h;
      const mine = this.myHashes.get(tick);
      if (mine !== undefined) this.check(tick, player, hash, mine);
      else { let tm = this.theirHashes.get(tick); if (!tm) { tm = new Map(); this.theirHashes.set(tick, tm); } tm.set(player, hash); }
    }
  }

  check(tick: number, player: number, theirs: number, mine: number) {
    if (theirs !== mine && !this.desync) this.desync = { tick, player };
  }

  // a player left: everything they sent still counts, after that they send nothing (an AI takes over)
  drop(player: number) {
    if (this.dropAt.has(player)) return this.dropAt.get(player)!;
    const at = (this.lastFrame.get(player) ?? -1) + 1;
    this.dropAt.set(player, at);
    return at;
  }

  activeHumans() { return this.online ? this.online.humans.filter(p => !this.dropAt.has(p)) : []; }

  ready(tick = this.world.tick) {
    const o = this.online; if (!o) return true;
    if (tick < o.delay) return true;
    const missing: number[] = [];
    for (const p of o.humans) {
      const d = this.dropAt.get(p);
      if (d !== undefined && tick >= d) continue;
      if (!this.frames.get(tick)?.has(p)) missing.push(p);
    }
    if (tick === this.world.tick) this.stalledOn = missing;
    return missing.length === 0;
  }

  // how many ticks ahead we could run right now (used to catch up after a hiccup)
  lead() {
    let n = 0;
    while (n < 30 && this.ready(this.world.tick + n)) n++;
    return n;
  }

  step() {
    const tick = this.world.tick;
    const list = this.pending.get(tick) || [];
    this.pending.delete(tick);
    const fr = this.frames.get(tick);
    if (fr) {
      for (const p of [...fr.keys()].sort((a, b) => a - b)) {
        const d = this.dropAt.get(p);
        if (d !== undefined && tick >= d) continue;
        for (const c of fr.get(p)!) list.push({ tick, player: p, c });
      }
      this.frames.delete(tick);
    }
    list.sort((a, b) => a.player - b.player); // stable: per player in issue order
    this.log.push(...list);
    this.world.step(list);
    if (this.marks && this.world.tick % MARK_EVERY === 0) this.marks.push([this.world.tick, this.world.hash()]);
    if (this.online && this.world.tick % HASH_EVERY === 0) {
      const t = this.world.tick, h = this.world.hash();
      this.myHashes.set(t, h);
      this.hashToSend = [t, h];
      const tm = this.theirHashes.get(t);
      if (tm) { for (const [p, hh] of tm) this.check(t, p, hh, h); this.theirHashes.delete(t); }
      this.myHashes.delete(t - HASH_EVERY * 60); // keep a minute
    }
    return this.world.events;
  }
}
