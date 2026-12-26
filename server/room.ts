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
export const PROTOCOL = 16;          // clients older than this are asked to reload (6: clan skills, 7: shields on Drift buildings, 8: derricks, side powers, Large maps, 9: the androids, 10: the three alien races are sides of their own, 11: balance round 4, 12: powers of their own for every side, chosen before the match, 13: superweapons, 14: the computer player's habits per side, 15: the computer picks from the launch powers, 16: rifles hardly hurt buildings)
export const MAX_FRAME_CMDS = 50;   // keep in sync with src/lockstep.ts
export const STALL_MS = 20 * 1000;  // in a match, a player silent this long while the others play is removed (an AI takes over)

import { MatchOver, LEAVE_MS } from './account';
import { R } from '../src/record';
import { cleanTag } from '../src/tagcode';
import { Tape, Recording, okBuild } from '../src/recording';
import { cleanList, STATS_VER, ST_POWERS, ST_UNITS } from '../src/stats';
// Quick messages (ready-made lines): the only ones that exist, and how often one person may send them
export const SAY_KEYS = ['attack', 'help', 'defend', 'omw', 'wait', 'yes', 'no', 'luck', 'gg', 'nice', 'thanks', 'sorry', 'truce', 'leader', 'minute']; // keep in sync with src/say.ts
export const SAY_BURST = 4, SAY_EVERY_MS = 3000;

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

// What each player's game may say about a finished match besides who won (all optional, and only kept if most games agree):
// p: the map. s: a row for every seat: units destroyed, units lost, masts, buildings captured, powers used, score,
// tick their base fell (0 = never), 1 if they left before that. m: my own grade and actions per minute.
// x: for every seat the units built and lost, and the powers used (src/stats.ts); m[2]: what I played on; n = 1: leave me out of the statistics.
const ROW = 8, TOP = 1e7;
function cleanRows(v: unknown, seats: number): number[][] | null {
  if (!Array.isArray(v) || v.length !== seats) return null;
  return v.every(r => Array.isArray(r) && r.length === ROW && r.every(n => int(n, 0, TOP))) ? v : null;
}
function cleanKinds(v: unknown, seats: number): [number[], number[]][] | null {
  if (!Array.isArray(v) || v.length !== seats) return null;
  return v.map(x => [cleanList(x?.[0], 3, ST_UNITS.length), cleanList(x?.[1], 2, ST_POWERS.length)]);
}
const sizeOf = (teams: number[]) => {
  const n = [...new Set(teams)].map(t => teams.filter(x => x === t).length).sort((a, b) => a - b).join('');
  return ({ 11: '1v1', 111: 'ffa3', 1111: 'ffa4', 22: '2v2', 12: '1v2', 13: '1v3' } as Record<string, string>)[n] || 'other';
};

interface PeerConn { id: number; name: string; fc: string; tag: string; side: string; skip: boolean; rec: string; build: string; sock: Sock; tokens: number; last: number; heard: number; says: number; saidAt: number }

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
  cfg: any = null; startedAt = 0; matchId = 0;
  rows = new Map<number, { map: string; rows: number[][]; kinds: [number[], number[]][] | null }>(); // each game's facts about every seat
  skip = new Set<number>();               // who switched the match statistics off
  mine = new Map<number, number[]>();     // each player's own grade and actions per minute
  leftAt = new Map<number, number>();     // who left the running match, and when
  // players and winners: for the 4-way rating (empty when it should not be rated). over: for everyone's wins and losses
  onResult: (r: { players: string[]; winners: string[]; over?: MatchOver }) => void = () => {};
  // A recording of the match: only when every person in it said yes and all play the same version. Handed over when it ends
  tape: Tape | null = null;
  onTape: (t: { rec: Recording; who: [number, string][] }) => void = () => {};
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
  // skip: they switched the match statistics off
  // rec: their account, if they said yes to recording (the hub vouches for it). build: the game version they play
  join(sock: Sock, rawName: string | null, creating: boolean, fc = '', tag = '', skip = false, rec = '', build = ''): number {
    if (this.closed) { Room.refuse(sock, 'That room has closed'); return -1; }
    if (!creating && this.empty) { Room.refuse(sock, 'No room with that code'); return -1; }
    if (this.locked) { Room.refuse(sock, 'That match has already started'); return -1; }
    if (this.peers.size >= MAX_PEERS) { Room.refuse(sock, 'That room is full'); return -1; }
    const p: PeerConn = { id: this.nextId++, name: cleanName(rawName), fc, tag: cleanTag(tag), side: 'us', skip, rec, build: okBuild(build) ? build : '', sock, tokens: this.burst, last: Date.now(), heard: Date.now(), says: SAY_BURST, saidAt: Date.now() };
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
    if (d.k === 'res') { this.result(id, d.w, d); return; }
    if (d.k === 'mine') { this.own(id, d.m); return; } // knocked out, the others play on
    if (d.k === 'say') { this.say(p, d, now); return; }
    if (d.k !== 'f' || !Number.isInteger(d.t) || !Array.isArray(d.c) || d.c.length > MAX_FRAME_CMDS) return;
    this.tape?.frame(id, d);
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
    for (const q of this.peers.values()) if (seated.has(q.id)) { this.starters.set(q.id, q.fc); if (q.skip) this.skip.add(q.id); }
    for (const q of r.cfg.players) if (q.peer !== undefined) this.teams.set(q.peer, q.team);
    const now = Date.now(), b = new Uint32Array(1); crypto.getRandomValues(b);
    this.cfg = r.cfg; this.startedAt = now; this.matchId = (b[0] >>> 2) || 1;
    for (const q of this.peers.values()) q.heard = now;
    const all = [...this.peers.values()], build = all[0]?.build;
    if (build && all.every(q => q.rec && q.build === build)) this.tape = new Tape(r.cfg, build, STATS_VER, new Map(all.map(q => [q.id, q.rec])));
    this.broadcast({ k: 'm', f: this.host, d: { k: 'start', cfg: r.cfg, rec: this.tape ? true : undefined } });
  }

  // End of match: each player's game reports which humans won. Once everyone still here has reported and
  // a clear majority agrees, the result goes to the friends hub (rated only if every human has an account
  // there and they are all 4-way members). Reports are never passed on to other players.
  result(id: number, w: unknown, d: any = {}) {
    if (this.reported || !this.starters.has(id) || this.results.has(id) || !Array.isArray(w) || w.length > MAX_PEERS) return;
    const win = [...new Set(w.filter(x => this.starters.has(x)))].sort((a, b) => a - b);
    this.results.set(id, win.join(','));
    const rows = this.cfg && cleanRows(d.s, this.cfg.players.length);
    if (rows) this.rows.set(id, { map: str(d.p, 40) ?? '', rows, kinds: cleanKinds(d.x, this.cfg.players.length) });
    if (d.n === 1) this.skip.add(id);
    this.own(id, d.m);
    this.settle();
  }
  private tapeOut() { const t = this.tape?.done(); this.tape = null; if (t) this.onTape(t); }
  own(id: number, m: unknown) { if (this.starters.has(id) && !this.mine.has(id) && Array.isArray(m) && int(m[0], 0, 100) && int(m[1], 0, 999)) this.mine.set(id, [m[0], m[1], int(m[2], 0, 3) ? m[2] : 0]); }
  settle() {
    if (this.reported || !this.results.size) return;
    const here = [...this.peers.keys()].filter(i => this.starters.has(i));
    if (!here.every(i => this.results.has(i))) return;
    this.tapeOut();
    const count = new Map<string, number>();
    for (const v of this.results.values()) count.set(v, (count.get(v) || 0) + 1);
    const [best, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    this.reported = true;
    if (n * 2 <= this.results.size) { this.tellOver(null); return; } // the games disagree: a disputed match, counts for nobody
    const winners = best ? best.split(',').map(Number) : [];
    this.tellOver(winners, [...this.results].filter(([, v]) => v === best).map(([k]) => k));
  }
  // The match is decided (or disputed: winners = null). agree: the games to believe about the facts.
  tellOver(winners: number[] | null, agree: number[] = []) {
    const fcs = [...this.starters.values()], rated = !!winners && !!agree.length && fcs.length >= 2 && fcs.every(f => f); // with a guest, or decided by walking out: not rated
    const over = this.cfg && fcs.some(f => f) ? this.facts(winners, agree) : undefined;
    if (!rated && !over) return;
    this.onResult({ players: rated ? fcs : [], winners: rated ? winners!.map(i => this.starters.get(i)!) : [], over });
  }
  // who played on to the end: everyone still here, or the last to go when the room is empty
  stayed(): number[] {
    const all = [...this.starters.keys()], here = all.filter(i => !this.leftAt.has(i));
    return here.length ? here : [...this.leftAt.keys()].slice(-1);
  }
  // everyone who walked out of a match of people against people, leaving one side alone: that side wins
  walkover(rows: number[][] | null): number | null {
    const ps = this.cfg.players as any[], stay = this.stayed();
    const teams = new Set(ps.filter(p => stay.includes(p.peer)).map(p => p.team)); if (teams.size !== 1) return null;
    const t = [...teams][0], foes = ps.filter(p => p.team !== t);
    if (!foes.length || foes.some(p => p.peer === undefined)) return null; // the computer still had to be beaten
    return foes.some(p => rows ? rows[p.pid][7] : true) ? t : null;
  }
  facts(winners: number[] | null, agree: number[]): MatchOver | undefined {
    const ps = this.cfg.players as any[], end = Date.now(), secs = Math.max(0, Math.round((end - this.startedAt) / 1000));
    // the facts most of the believed games gave
    const said = agree.map(i => this.rows.get(i)).filter(x => !!x);
    const common = (l: string[]) => l.sort((a, b) => l.filter(x => x === b).length - l.filter(x => x === a).length)[0];
    const most = common(said.map(x => JSON.stringify({ map: x.map, rows: x.rows }))), f = most ? JSON.parse(most) as { map: string; rows: number[][] } : null;
    // units and powers apart: only the statistics use them, so games that disagree here still agree on the match
    const kinds = JSON.parse(common(said.filter(x => x.kinds).map(x => JSON.stringify(x.kinds))) || 'null') as [number[], number[]][] | null;
    const stay = this.stayed(), away = (p: any) => p.peer !== undefined && (f ? !!f.rows[p.pid][7] : !stay.includes(p.peer) && !this.results.has(p.peer)) && this.leftAt.has(p.peer);
    const early = (p: any) => away(p) && this.leftAt.get(p.peer)! - this.startedAt < LEAVE_MS;
    const alone = winners ? this.walkover(f?.rows || null) : null; // whoever stayed wins, however the match against the computer that took over went
    const won = (p: any) => (alone !== null ? p.team === alone : !!winners && winners.includes(p.peer));
    const people = ps.filter(p => p.peer !== undefined), real = people.filter(p => !early(p));
    const versus = new Set(real.map(p => p.team)).size > 1;
    if (!versus && new Set(people.map(p => p.team)).size > 1 && !ps.some(p => p.ai)) return undefined; // over before it began
    if (!winners && !versus) return undefined;
    const row = (p: any) => f?.rows[p.pid] || [0, 0, 0, 0, 0, 0, 0, 0];
    const last = (p: any) => (away(p) ? -1 : row(p)[6] || Infinity); // later out is better; walking out is last
    const order = [...real].sort((a, b) => +(won(b) && !away(b)) - +(won(a) && !away(a)) || (last(a) === last(b) ? 0 : last(b) - last(a)) || row(b)[5] - row(a)[5]);
    return {
      id: this.matchId, secs, mode: String(this.cfg.win || 'destroy'), size: sizeOf(ps.map(p => p.team)), map: f?.map || String(this.cfg.map || ''), versus, bots: ps.some(p => p.ai),
      seats: real.map(p => { const r = row(p), m = this.mine.get(p.peer) || [0, 0, 0]; return {
        fc: this.starters.get(p.peer) || '', side: p.side, team: p.team, foes: [...new Set(ps.filter(q => q.team !== p.team).map(q => q.side))] as string[],
        r: !winners ? R.none : away(p) || !won(p) ? R.loss : R.win, left: away(p), place: order.indexOf(p) + 1, score: r[5],
        kills: r[0], lost: r[1], masts: r[2], caps: r[3], powers: r[4], grade: m[0], apm: m[1],
        seat: p.pid, skip: this.skip.has(p.peer), dev: m[2], units: kinds?.[p.pid][0] || [], used: kinds?.[p.pid][1] || [] }; }),
    };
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
    if (this.starters.has(id)) this.leftAt.set(id, Date.now());
    for (const t of [...this.hashes.keys()]) this.tally(t); // a tick may now be complete without them
    this.settle();
    this.broadcast({ k: 'gone', id });
    if (this.quick && !this.locked) { if (id === this.host) this.host = this.peers.size ? Math.min(...this.peers.keys()) : -1; this.quickUpdate(false); }
    else if (id === this.host && !this.locked) this.close('The host left'); // lobby without a host is useless
    else if (id === this.host) this.host = this.peers.size ? Math.min(...this.peers.keys()) : -1;
    if (this.empty && this.locked && !this.reported && this.cfg) { // everyone went before the end: the last side to stay wins
      this.reported = true;
      const t = this.walkover(null); if (t !== null) this.tellOver(this.cfg.players.filter((p: any) => p.team === t && p.peer !== undefined).map((p: any) => p.peer));
    }
    if (this.empty) { this.closed = true; this.tapeOut(); }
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
    this.closed = true; this.tapeOut();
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
