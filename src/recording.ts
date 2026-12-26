// A recorded match: how it started and every order people gave, enough for the game to play it again exactly.
// Shared by the game, the relay and the reader. Nothing in a recording says who played: the server keeps that apart.

export const MARK_EVERY = 200; // ticks between the check numbers (10 s) that prove a playback is right
export const REC_MIN_SECS = 120, REC_MAX = 1_500_000; // shorter matches are not kept; a longer text is given up
export const HZ = 20;          // keep in sync with TICK_HZ in src/data.ts

export interface Recording {
  v: 1;
  build: string;               // the published version it was played on: it only plays back right on that one
  ver: number;                 // balance version (STATS_VER)
  online: boolean;             // recorded by the relay. false: sent by a browser after a match against the computer
  cfg: any;                    // the match settings (MatchCfg) with seat numbers for names
  frames: [tick: number, seat: number, orders: unknown[]][];
  last: number[];              // per seat, the last tick a person sent anything for (-1: a computer player). After it, the computer plays on
  marks: [tick: number, hash: number][];
  end: number;                 // the tick it stopped
}

/** the settings without names; every person is told apart by their number only */
export function plainCfg(cfg: any) { return { ...cfg, players: cfg.players.map((p: any) => ({ ...p, name: `Seat ${p.pid + 1}` })) }; }
export const okBuild = (b: unknown): b is string => typeof b === 'string' && /^[0-9a-f]{7,40}$/.test(b);

const whole = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
/** does this make sense as a recording? (the orders themselves are checked again when it is played) */
export function validRecording(r: any): r is Recording {
  const n = r?.cfg?.players?.length, T = 8 * 3600 * HZ;
  if (r?.v !== 1 || !okBuild(r.build) || !whole(r.ver, 1e6) || typeof r.online !== 'boolean' || !whole(n, 4) || n < 2 || !whole(r.end, T)) return false;
  if (!Array.isArray(r.last) || r.last.length !== n || !r.last.every((t: unknown) => t === -1 || whole(t, T))) return false;
  if (!Array.isArray(r.frames) || !r.frames.every((f: any) => Array.isArray(f) && whole(f[0], T) && whole(f[1], n - 1) && Array.isArray(f[2]) && f[2].length <= 50)) return false;
  return Array.isArray(r.marks) && r.marks.every((m: any) => Array.isArray(m) && whole(m[0], T) && whole(m[1], 0xffffffff));
}

async function pipe(b: Uint8Array, t: any) { return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(t)).arrayBuffer()); }
/** squeezed into a line of text (gzip, base64) */
export async function squeeze(o: unknown): Promise<string> {
  const b = await pipe(new TextEncoder().encode(JSON.stringify(o)), new CompressionStream('gzip'));
  let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
}
/** max: give up on anything that unpacks to more than this, so a small upload can't fill the memory */
export async function unsqueeze(t: string, max = 8_000_000): Promise<any> {
  const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  const rd = (new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')) as ReadableStream<Uint8Array>).getReader(), dec = new TextDecoder(); let out = '', n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > max) { await rd.cancel(); throw new Error('too large'); } out += dec.decode(value, { stream: true }); }
  return JSON.parse(out + dec.decode());
}

/** the relay's side: listens to one online match */
export class Tape {
  frames: Recording['frames'] = []; marks = new Map<number, number>(); last: number[]; size = 0; broken = false;
  private seat = new Map<number, number>();
  constructor(public cfg: any, public build: string, public ver: number, public pids: Map<number, string>) { // pids: connection -> account
    this.last = cfg.players.map((p: any) => (p.peer === undefined ? -1 : cfg.delay - 1));
    for (const p of cfg.players) if (p.peer !== undefined) this.seat.set(p.peer, p.pid);
  }
  frame(peer: number, d: any) {
    const s = this.seat.get(peer); if (s === undefined || this.broken) return;
    if (d.t !== this.last[s] + 1) { this.broken = true; return; } // the game sends exactly one a tick: anything else can't be played back
    this.last[s] = d.t;
    if (d.c.length) { this.size += JSON.stringify(d.c).length; if (this.size > REC_MAX) { this.broken = true; return; } this.frames.push([d.t, s, d.c]); }
    if (Array.isArray(d.h) && d.h[0] % MARK_EVERY === 0 && whole(d.h[1], 0xffffffff) && !this.marks.has(d.h[0])) this.marks.set(d.h[0], d.h[1]);
  }
  done(): { rec: Recording; who: [number, string][] } | null {
    const end = Math.max(...this.last); if (this.broken || end < REC_MIN_SECS * HZ) return null;
    return { rec: { v: 1, build: this.build, ver: this.ver, online: true, cfg: plainCfg(this.cfg), frames: this.frames, last: this.last, marks: [...this.marks].sort((a, b) => a[0] - b[0]), end }, who: [...this.pids].map(([peer, pid]) => [this.seat.get(peer)!, pid]) };
  }
}
