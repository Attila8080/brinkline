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
export const STALL_MS = 20 * 1000;  // in a match, a player silent this long while the others play is removed (an AI takes over)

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

interface PeerConn { id: number; name: string; fc: string; sock: Sock; tokens: number; last: number; heard: number }

export class Room {
  peers = new Map<number, PeerConn>();
  nextId = 1;
  host = -1;
  locked = false;    // set when the match starts: nobody new can join
  created = Date.now();
  lastActive = Date.now();
  closed = false;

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
  join(sock: Sock, rawName: string | null, creating: boolean, fc = ''): number {
    if (this.closed) { Room.refuse(sock, 'That room has closed'); return -1; }
    if (!creating && this.empty) { Room.refuse(sock, 'No room with that code'); return -1; }
    if (this.locked) { Room.refuse(sock, 'That match has already started'); return -1; }
    if (this.peers.size >= MAX_PEERS) { Room.refuse(sock, 'That room is full'); return -1; }
    const p: PeerConn = { id: this.nextId++, name: cleanName(rawName), fc, sock, tokens: this.burst, last: Date.now(), heard: Date.now() };
    if (this.empty) this.host = p.id;
    this.peers.set(p.id, p);
    this.lastActive = Date.now();
    this.sendTo(p, { k: 'welcome', code: this.code, you: p.id, host: this.host, peers: [...this.peers.values()].map(q => ({ id: q.id, name: q.name, fc: q.fc || undefined })) });
    this.broadcast({ k: 'peer', id: p.id, name: p.name, fc: p.fc || undefined }, p.id);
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
    if (d.k === 'kick') { if (id === this.host && !this.locked && d.id !== id && this.peers.has(d.id)) this.kick(d.id, 'Removed by the host'); return; }
    if (d.k === 'lock') { if (id === this.host && !this.locked) { this.locked = true; for (const q of this.peers.values()) q.heard = now; } return; }
    if (d.k === 'ping') { this.sendTo(p, { k: 'pong', t: d.t }); return; }
    p.heard = now; // pings do not count: only game messages show a player is still playing
    this.broadcast({ k: 'm', f: id, d }, id);
  }

  kick(id: number, why: string) {
    const p = this.peers.get(id); if (!p) return;
    Room.refuse(p.sock, why);
    this.leave(id);
  }

  leave(id: number) {
    if (!this.peers.delete(id)) return;
    this.broadcast({ k: 'gone', id });
    if (id === this.host && !this.locked) this.close('The host left'); // lobby without a host is useless
    else if (id === this.host) this.host = this.peers.size ? Math.min(...this.peers.keys()) : -1;
    if (this.empty) this.closed = true;
  }

  close(why: string) {
    this.closed = true;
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
