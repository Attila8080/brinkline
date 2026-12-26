// Relay room logic, shared by the Cloudflare Worker (production) and the Node server (local tests).
// The relay is deliberately dumb: it knows room codes, nicknames and connection ids, and forwards
// JSON messages between the people in one room. It stores nothing and logs nothing.

export const CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY'; // keep in sync with src/net.ts
export const CODE_LEN = 5;
export const MAX_PEERS = 4;
export const MAX_MSG_BYTES = 16 * 1024;
export const MSG_RATE = 60;        // messages per second allowed per connection (a game sends 20)
export const MSG_BURST = 200;
export const IDLE_MS = 10 * 60 * 1000;   // a room nobody talks in for 10 minutes closes
export const MAX_AGE_MS = 4 * 60 * 60 * 1000; // no room lives longer than 4 hours
export const PROTOCOL = 15;          // clients older than this are asked to reload (6: clan skills, 7: shields on Drift buildings, 8: derricks, side powers, Large maps, 9: the androids, 10: the three alien races are sides of their own, 11: balance round 4, 12: powers of their own for every side, chosen before the match, 13: superweapons, 14: the computer player's habits per side, 15: the computer picks from the launch powers)
export const MAX_FRAME_CMDS = 50;   // keep in sync with src/lockstep.ts
export const STALL_MS = 20 * 1000;  // in a match, a player silent this long while the others play is removed (an AI takes over)

// Quick messages (ready-made lines): the only ones that exist, and how often one person may send them
export const SAY_KEYS = ['attack', 'help', 'defend', 'omw', 'wait', 'yes', 'no', 'luck', 'gg', 'nice', 'thanks', 'sorry', 'truce', 'leader', 'minute']; // keep in sync with src/say.ts
export const SAY_BURST = 4, SAY_EVERY_MS = 3000;
import { cleanTag } from '../src/tagcode';
import { quickStartCfg, QUICK_TIMES } from './quick';

export interface Sock { send(s: string): void; close(code?: number, reason?: string): void }

export function randomCode() {
  const b = new Uint8Array(CODE_LEN);
  crypto.getRandomValues(b);
  return [...b].map(x => CODE_ALPHABET[x % CODE_ALPHABET.length]).join(''); // 256 % 20 bias is negligible here
}
export function validCode(c: string | null) { return !!c && c.length === CODE_LEN && [...c].every(ch => CODE_ALPHABET.includes(ch)); }
export function cleanName(s: string | null) {
  const n = (s || '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 16);
  return n || 'Player';
}

const AI_LEVELS = ['recruit', 'easy', 'normal', 'hard'];
export const SIDES = ['us', 'china', 'ashen', 'android', 'elders', 'shards', 'veil']; // keep in sync with src/data.ts
export const LAUNCH_SIDES = ['us', 'china']; // the sides Quick Match gives to the AI: the ones STORE in src/unlocks.ts includes
const sideOf = (v: unknown) => (SIDES.includes(v as string) ? v as string : 'us');
const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined);
const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

// The host proposes a match (seats, teams, map, rules). The relay checks it, removes anything unknown
// and picks the random seed itself, so no player can choose a seed or map roll that favours them.
// Returns the cleaned config, or a reason it was refused.
export function checkStart(cfg: any, peerIds: number[], host: number): { cfg: any } | { why: string } {
  if (!cfg || typeof cfg !== 'object' || !Array.isArray(cfg.players)) return { why: 'Bad match settings' };
  const ps = cfg.players as any[];
  if (ps.length < 2 || ps.length > MAX_PEERS) return { why: 'A match needs 2 to 4 players' };
  const seen = new Set<number>(), players: any[] = [];
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (!p || typeof p !== 'object' || p.pid !== i || !int(p.team, 0, 3)) return { why: 'Bad seat ' + (i + 1) };
    const color = p.color === undefined ? p.team : p.color;
    if (!int(color, 0, 3)) return { why: 'Bad colour for seat ' + (i + 1) };
    if (p.peer !== undefined) {
      if (!peerIds.includes(p.peer) || seen.has(p.peer)) return { why: 'Seat ' + (i + 1) + ' is not a player in this room' };
      seen.add(p.peer);
      players.push({ pid: i, name: cleanName(str(p.name, 40) ?? null), peer: p.peer, team: p.team, color, side: sideOf(p.side) });
    } else {
      if (!AI_LEVELS.includes(p.ai)) return { why: 'Bad AI level for seat ' + (i + 1) };
      players.push({ pid: i, name: `AI (${p.ai})`, ai: p.ai, team: p.team, color, side: sideOf(p.side) });
    }
  }
  if (!seen.has(host)) return { why: 'The host must play' };
  if (new Set(players.map(p => p.team)).size < 2) return { why: 'At least two sides are needed' };
  if (!int(cfg.delay, 2, 12)) return { why: 'Bad input delay' };
  const b = new Uint32Array(1); crypto.getRandomValues(b);
  return { cfg: {
    seed: (b[0] | 1) >>> 0, players, delay: cfg.delay,
    mode: str(cfg.mode, 12) ?? 'custom', speed: str(cfg.speed, 12), map: str(cfg.map, 40) ?? 'random',
    win: str(cfg.win, 12), weather: str(cfg.weather, 12), supers: cfg.supers !== false,
  } };
}

interface PeerConn { id: number; name: string; fc: string; tag: string; side: string; sock: Sock; tokens: number; last: number; heard: number; says: number; saidAt: number }

export class Room {
  peers = new Map<number, PeerConn>();
  nextId = 1;
  host = -1;
  locked = false;    // set when the match starts: nobody new can join
  created = Date.now();
  lastActive = Date.now();
  closed = false;
  // out-of-sync vote: tick -> peer -> world checksum (frames carry one every second)
  hashes = new Map<number, Map<number, number>>();
  // match result for 4-way rankings: who played (peer -> friend code, '' for guests) and each player's report
  starters = new Map<number, string>();
  results = new Map<number, string>();
  teams = new Map<number, number>(); // peer -> team, for team messages
  reported = false;
  onResult: (r: { players: string[]; winners: string[] }) => void = () => {};
  // Quick Match room: the relay runs the lobby (seats, countdown, AI fill, start); nobody can change settings or kick.
  quick = false;
  quickDue = 0;      // when the match starts on its own (0 = waiting for a second person)
  onSeats: (free: number) => void = () => {}; // tells the matchmaker how many seats are still free (0 = full or started)
  seatsTold = 0;

  constructor(public code: string, public rate = MSG_RATE, public burst = MSG_BURST) {}

  get empty() { return this.peers.size === 0; }

  private sendTo(p: PeerConn, m: unknown) { try { p.sock.send(JSON.stringify(m)); } catch { /* gone */ } }
  private broadcast(m: unknown, except = -1) { const s = JSON.stringify(m); for (const p of this.peers.values()) if (p.id !== except) { try { p.sock.send(s); } catch { /* gone */ } } }

  static refuse(sock: Sock, msg: string) {
    try { sock.send(JSON.stringify({ k: 'error', msg })); } catch { /* ignore */ }
    try { sock.close(4000, msg.slice(0, 100)); } catch { /* ignore */ }
  }

  // returns the new peer id, or -1 if refused
  // fc: the player's friend code, only when the friends hub vouched for it (a one-use ticket)
  // tag: their insignia, from the hub as well; for show only, it is no part of the match
  join(sock: Sock, rawName: string | null, creating: boolean, fc = '', tag = ''): number {
    if (this.closed) { Room.refuse(sock, 'That room has closed'); return -1; }
    if (!creating && this.empty) { Room.refuse(sock, 'No room with that code'); return -1; }
    if (this.locked) { Room.refuse(sock, 'That match has already started'); return -1; }
    if (this.peers.size >= MAX_PEERS) { Room.refuse(sock, 'That room is full'); return -1; }
    const p: PeerConn = { id: this.nextId++, name: cleanName(rawName), fc, tag: cleanTag(tag), side: 'us', sock, tokens: this.burst, last: Date.now(), heard: Date.now(), says: SAY_BURST, saidAt: Date.now() };
    if (this.empty) this.host = p.id;
    this.peers.set(p.id, p);
    this.lastActive = Date.now();
    this.sendTo(p, { k: 'welcome', code: this.code, you: p.id, host: this.host, quick: this.quick || undefined, peers: [...this.peers.values()].map(q => ({ id: q.id, name: q.name, fc: q.fc || undefined, tag: q.tag || undefined })) });
    this.broadcast({ k: 'peer', id: p.id, name: p.name, fc: p.fc || undefined, tag: p.tag || undefined }, p.id);
    if (this.quick) this.quickUpdate(true);
    return p.id;
  }

  message(id: number, raw: string | ArrayBuffer) {
    const p = this.peers.get(id); if (!p) return;
    const now = Date.now();
    p.tokens = Math.min(this.burst, p.tokens + ((now - p.last) / 1000) * this.rate); p.last = now;
    if (--p.tokens < 0) { this.kick(id, 'Too many messages'); return; }
    if (typeof raw !== 'string' || raw.length > MAX_MSG_BYTES) { this.kick(id, 'Message too large'); return; }
    let d: any; try { d = JSON.parse(raw); } catch { return; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return;
    this.lastActive = now;
    if (d.k === 'ping') { this.sendTo(p, { k: 'pong', t: d.t }); return; }
    // Only the messages the game really sends are passed on; anything else is dropped.
    if (!this.locked && this.quick) {
      // all a player can ask in a quick room: which side they fight as, and "nobody else is here, let me play the AI now"
      if (d.k === 'side') p.side = sideOf(d.s);
      if (d.k === 'qgo' && this.peers.size === 1) this.quickStart();
      return;
    }
    if (!this.locked) {
      if (id === this.host) {
        if (d.k === 'kick') { if (d.id !== id && this.peers.has(d.id)) this.kick(d.id, 'Removed by the host'); return; }
        if (d.k === 'start') { this.start(d.cfg); return; }
        if (d.k !== 'lobby') return;
      } else if (d.k !== 'col' && d.k !== 'side') return; // a guest may only ask for a colour or a side; the host decides
      this.broadcast({ k: 'm', f: id, d }, id);
      return;
    }
    if (d.k === 'res') { this.result(id, d.w); return; }
    if (d.k === 'say') { this.say(p, d, now); return; }
    if (d.k !== 'f' || !Number.isInteger(d.t) || !Array.isArray(d.c) || d.c.length > MAX_FRAME_CMDS) return;
    p.heard = now; // pings do not count: only game frames show a player is still playing
    this.broadcast({ k: 'm', f: id, d }, id);
    if (Array.isArray(d.h) && Number.isInteger(d.h[0]) && typeof d.h[1] === 'number') this.vote(id, d.h[0], d.h[1]);
  }

  // A quick message in a match: a known line only, rebuilt here so nothing else can ride along.
  // Team lines (with the place they mark) go to the sender's own team only. Too many are dropped quietly.
  private say(p: PeerConn, d: any, now: number) {
    if (!SAY_KEYS.includes(d.m) || !this.teams.has(p.id)) return;
    p.says = Math.min(SAY_BURST, p.says + (now - p.saidAt) / SAY_EVERY_MS); p.saidAt = now;
    if (p.says < 1) return;
    p.says--;
    const all = d.all === true, m: any = { k: 'say', m: d.m, all };
    if (!all && Number.isFinite(d.x) && Number.isFinite(d.y)) { m.x = Math.round(d.x); m.y = Math.round(d.y); }
    for (const q of this.peers.values()) if (q.id !== p.id && (all || this.teams.get(q.id) === this.teams.get(p.id))) this.sendTo(q, { k: 'm', f: p.id, d: m });
  }

  // The host's start: checked, seeded and sent to everyone (the host too), and the room locks.
  start(raw: unknown) {
    const r = checkStart(raw, [...this.peers.keys()], this.host);
    const host = this.peers.get(this.host);
    if ('why' in r) { if (host) this.sendTo(host, { k: 'nostart', msg: r.why }); return; }
    const seated = new Set(r.cfg.players.map((p: any) => p.peer));
    for (const q of [...this.peers.values()]) if (!seated.has(q.id)) this.kick(q.id, 'Match started without you: all seats were taken');
    this.locked = true;
    for (const q of this.peers.values()) if (seated.has(q.id)) this.starters.set(q.id, q.fc);
    for (const q of r.cfg.players) if (q.peer !== undefined) this.teams.set(q.peer, q.team);
    const now = Date.now();
    for (const q of this.peers.values()) q.heard = now;
    this.broadcast({ k: 'm', f: this.host, d: { k: 'start', cfg: r.cfg } });
  }

  // End of match: each player's game reports which humans won. Once everyone still here has reported and
  // a clear majority agrees, the result goes to the friends hub (rated only if every human has an account
  // there and they are all 4-way members). Reports are never passed on to other players.
  result(id: number, w: unknown) {
    if (this.reported || !this.starters.has(id) || this.results.has(id) || !Array.isArray(w) || w.length > MAX_PEERS) return;
    const win = [...new Set(w.filter(x => this.starters.has(x)))].sort((a, b) => a - b);
    this.results.set(id, win.join(','));
    this.settle();
  }
  settle() {
    if (this.reported || !this.results.size) return;
    const here = [...this.peers.keys()].filter(i => this.starters.has(i));
    if (!here.every(i => this.results.has(i))) return;
    const count = new Map<string, number>();
    for (const v of this.results.values()) count.set(v, (count.get(v) || 0) + 1);
    const [best, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n * 2 <= this.results.size) return;
    this.reported = true;
    const fcs = [...this.starters.values()];
    if (fcs.some(f => !f) || fcs.length < 2) return; // a guest played: nothing to rate
    const winners = best ? best.split(',').map(Number).map(i => this.starters.get(i)!) : [];
    this.onResult({ players: fcs, winners });
  }

  // Out-of-sync vote. Once every player still in the match has reported their checksum for a tick:
  // if one side is a clear majority, the players who disagree are removed (an AI takes over their side
  // on every screen, at the same tick). With no majority (1v1, or 2 against 2) nobody can tell who is
  // right, so the match goes on and every screen shows the out-of-sync warning.
  vote(id: number, tick: number, hash: number) {
    let m = this.hashes.get(tick);
    if (!m) {
      m = new Map(); this.hashes.set(tick, m);
      while (this.hashes.size > 40) this.hashes.delete(Math.min(...this.hashes.keys())); // bounded memory
    }
    m.set(id, hash);
    this.tally(tick);
  }
  tally(tick: number) {
    const m = this.hashes.get(tick); if (!m) return;
    const ids = [...this.peers.keys()];
    if (!ids.every(i => m.has(i))) return;
    this.hashes.delete(tick);
    const count = new Map<number, number>();
    for (const i of ids) count.set(m.get(i)!, (count.get(m.get(i)!) || 0) + 1);
    if (count.size < 2) return; // all agree
    const [best, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n * 2 <= ids.length) return; // no majority
    for (const i of ids) if (m.get(i) !== best) this.kick(i, 'Your game went out of sync with the others: an AI took over your side');
  }

  kick(id: number, why: string) {
    const p = this.peers.get(id); if (!p) return;
    Room.refuse(p.sock, why);
    this.leave(id);
  }

  leave(id: number) {
    if (!this.peers.delete(id)) return;
    for (const t of [...this.hashes.keys()]) this.tally(t); // a tick may now be complete without them
    this.settle();
    this.broadcast({ k: 'gone', id });
    if (this.quick && !this.locked) { if (id === this.host) this.host = this.peers.size ? Math.min(...this.peers.keys()) : -1; this.quickUpdate(false); }
    else if (id === this.host && !this.locked) this.close('The host left'); // lobby without a host is useless
    else if (id === this.host) this.host = this.peers.size ? Math.min(...this.peers.keys()) : -1;
    if (this.empty) this.closed = true;
  }

  // Quick room lobby: after every join and leave, work out when the match starts and tell everyone.
  // 2+ people: start 45 s after the room opened (late arrivals still get 10 s); full: start in 3 s (QUICK_TIMES).
  quickUpdate(joined: boolean, now = Date.now()) {
    const n = this.peers.size;
    if (n < 2) this.quickDue = 0;
    else if (n >= MAX_PEERS) this.quickDue = Math.min(this.quickDue || Infinity, now + QUICK_TIMES.full);
    else if (joined) this.quickDue = Math.max(this.quickDue, this.created + QUICK_TIMES.wait, now + QUICK_TIMES.minLeft);
    this.broadcast({ k: 'q', names: [...this.peers.values()].map(q => q.name), tags: [...this.peers.values()].map(q => q.tag), max: MAX_PEERS, left: this.quickDue ? Math.max(0, this.quickDue - now) : -1 });
    this.seats(this.closed || this.locked || !n ? 0 : MAX_PEERS - n, now);
  }
  quickStart() {
    if (!this.quick || this.locked || !this.peers.size) return;
    const peers = [...this.peers.values()].sort((a, b) => a.id - b.id);
    this.host = peers[0].id;
    this.start(quickStartCfg(peers, true, LAUNCH_SIDES));
    this.seats(0);
  }
  seats(free: number, now = Date.now()) { this.seatsTold = now; this.onSeats(free); }

  close(why: string) {
    this.closed = true;
    if (this.quick) this.seats(0);
    for (const p of [...this.peers.values()]) Room.refuse(p.sock, why);
    this.peers.clear();
  }

  // Stall griefing guard: in a running match, a player who stops sending while someone else is still
  // playing freezes everyone (lockstep waits for them). After STALL_MS they are removed and an AI takes over.
  // When everybody is quiet (the match is over, everyone is on the report screen) nobody is removed.
  stalled(now = Date.now()) {
    if (!this.locked || this.peers.size < 2) return;
    const active = [...this.peers.values()].some(q => now - q.heard < 5000);
    if (!active) return;
    for (const q of [...this.peers.values()]) if (now - q.heard > STALL_MS) this.kick(q.id, 'Stopped responding: an AI took over your side');
  }

  // call now and then; true when the room should go away
  expired(now = Date.now()) {
    if (this.closed) return true;
    if (this.quick && !this.locked && this.quickDue && now >= this.quickDue) this.quickStart();
    // remind the matchmaker now and then: it keeps rooms in memory only, and may have restarted
    if (this.quick && !this.locked && !this.empty && now - this.seatsTold > 15000) this.seats(MAX_PEERS - this.peers.size, now);
    this.stalled(now);
    if (now - this.lastActive > IDLE_MS) { this.close('Room closed after 10 idle minutes'); return true; }
    if (now - this.created > MAX_AGE_MS) { this.close('Room closed after 4 hours'); return true; }
    return false;
  }
}

// Best-effort per-address limit on opening connections (stops code guessing and floods).
// Addresses are kept in memory for one minute only, never stored or logged.
export class ConnLimiter {
  hits = new Map<string, { n: number; t: number }>();
  constructor(public perMinute = 20) {}
  allow(addr: string, now = Date.now()) {
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (now - v.t > 60000) this.hits.delete(k);
    const h = this.hits.get(addr);
    if (!h || now - h.t > 60000) { this.hits.set(addr, { n: 1, t: now }); return true; }
    return ++h.n <= this.perMinute;
  }
}
