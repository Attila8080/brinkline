// Friends hub: friend codes, friend requests, who is online, and lobby invites.
// Shared by the Cloudflare Durable Object (production, SQLite storage) and the Node relay (tests).
//
// What it stores per player: a hash of their secret key, their public friend code, their gamer tag and insignia, their
// friend links, and (account.ts) running totals of wins and losses with their last five results, missions won and packs.
// No email, no IP address, no match history. Online status lives only in the open connections and is gone the
// moment a player disconnects.

import { CODE_ALPHABET, cleanName, validCode } from './room';
import { tagNorm } from '../src/record';
import { verifyCreate, verifyGet, b64u } from './passkey';
import { Accounts, initAccount, MatchOver } from './account';
import { STATS_VER, expOf, noteDeltas } from '../src/stats';
import { Scores, initScores } from './scores';
import { initClans } from './clans';
import { Ways, What, initWays, wayId, passId } from './ways';
import { cleanTag, isFourOnly, FOUR_TAGS } from '../src/tagcode';
import { initFourway, view as fwView, slotOf, pidOf, rate, slotName, SLOTS, ADMIN_SLOT } from './fourway';

export const FC_LEN = 6;           // friend code letters, shown as ABC-DEF
export const KEY_LEN = 20;         // secret key letters (about 86 bits), also the backup code
export const HUB_MAX_MSG = 2048;
export const INVITE_MS = 2 * 60 * 1000;
export const TICKET_MS = 60 * 1000;
export const RECOVER_LEN = 8;       // letters in a recovery code made by the admin
export const LINK_MS = 5 * 60 * 1000; // a sign-in code for another device lasts 5 minutes
const LINK_PER_HOUR = 6, PAIR_PER_HOUR = 6, APPROVE_PER_HOUR = 10;
const DEVICES = ['Xbox', 'PC', 'Phone', 'Tablet', 'Mac', 'device'];
export const STALE_MS = 75 * 1000; // a connection that stopped answering heartbeats counts as offline
const STATS_PER_DAY = 80, NOTES = 5;
const ADD_PER_HOUR = 10, AI_PER_HOUR = 120, NAME_PER_HOUR = 20, TAG_PER_HOUR = 60, INVITE_GAP_MS = 30 * 1000;

export type Sql = (q: string, ...args: (string | number | null)[]) => any[];
export type Status = 'menu' | 'lobby' | 'match';
/** way: which way in this connection used (ways.ts). ok: its last passkey check: when, how old that passkey is, and which one */
export interface Att { pid: string; st: Status; open: boolean; way?: string; ok?: { t: number; at: number; id: string }; pair?: string; pairExp?: number; dev?: string; chal?: string }
export interface HubConn {
  raw: unknown;                       // the underlying socket, to tell connections apart
  send(s: string): void;
  close(code?: number, why?: string): void;
  att(): Att | null;
  setAtt(a: Att | null): void;
  seen?(): number;                    // last heartbeat time (ms), 0 if unknown
}
export interface Entry { code: string; name: string; rel: 'f' | 'in' | 'out' | 'x'; tag?: string; clan?: string; st?: Status | 'off'; open?: boolean }

const STATUSES: Status[] = ['menu', 'lobby', 'match'];
export const validFc = (c: unknown): c is string => typeof c === 'string' && c.length === FC_LEN && [...c].every(ch => CODE_ALPHABET.includes(ch));
export const validKey = (k: unknown): k is string => typeof k === 'string' && k.length === KEY_LEN && [...k].every(ch => CODE_ALPHABET.includes(ch));
const cleanFc = (c: unknown) => (typeof c === 'string' ? c.toUpperCase().replace(/[^A-Z]/g, '') : '');
const cleanInfo = (s: unknown) => (typeof s === 'string' ? s.replace(/[^\p{L}\p{N} _.\-'·:()+]/gu, '').trim().slice(0, 32) : '');

export function randomLetters(n: number) {
  const out: string[] = [];
  while (out.length < n) {
    const b = new Uint8Array(n * 2); crypto.getRandomValues(b);
    for (const x of b) if (x < 240 && out.length < n) out.push(CODE_ALPHABET[x % 20]); // 240 = 12 x 20: no bias
  }
  return out.join('');
}
function randomHex(bytes: number) { const b = new Uint8Array(bytes); crypto.getRandomValues(b); return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); }
export async function hashKey(key: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('brinkline-friends:' + key));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}

/** once: a table made before December 2026 is rebuilt without SQLite's hidden second copy of its key (about a third smaller) */
function slim(sql: Sql, t: string, cols: string) {
  if (/WITHOUT ROWID/.test(sql("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", t)[0].sql)) return;
  const have = sql(`SELECT * FROM pragma_table_info('${t}')`).map(r => r.name).join(', ');
  sql(`DROP TABLE IF EXISTS ${t}_new`); sql(`CREATE TABLE ${t}_new${cols} WITHOUT ROWID`);
  sql(`INSERT INTO ${t}_new(${have}) SELECT ${have} FROM ${t}`);
  sql(`DROP TABLE ${t}`); sql(`ALTER TABLE ${t}_new RENAME TO ${t}`);
}
export function initSchema(sql: Sql) {
  sql('CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, khash TEXT UNIQUE NOT NULL, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL)');
  // links: (a, b, s) with s = 'f' friends (stored both ways), 'r' a asked b, 'x' a blocked b
  sql('CREATE TABLE IF NOT EXISTS links(a TEXT NOT NULL, b TEXT NOT NULL, s TEXT NOT NULL, PRIMARY KEY(a, b)) WITHOUT ROWID');
  slim(sql, 'links', '(a TEXT NOT NULL, b TEXT NOT NULL, s TEXT NOT NULL, PRIMARY KEY(a, b))');
  sql('CREATE INDEX IF NOT EXISTS links_b ON links(b)');
  sql('CREATE TABLE IF NOT EXISTS tickets(t TEXT PRIMARY KEY, pid TEXT NOT NULL, exp INTEGER NOT NULL)');
  // extra signed-in devices: each has its own key (hash only); the backup code stays in players.khash
  sql('CREATE TABLE IF NOT EXISTS devices(khash TEXT PRIMARY KEY, pid TEXT NOT NULL, dev TEXT) WITHOUT ROWID');
  slim(sql, 'devices', '(khash TEXT PRIMARY KEY, pid TEXT NOT NULL, dev TEXT)');
  sql('CREATE TABLE IF NOT EXISTS linkcodes(code TEXT PRIMARY KEY, pid TEXT NOT NULL, exp INTEGER NOT NULL)');
  // passkeys: credential id -> player, with the public key (JWK) and its algorithm
  sql('CREATE TABLE IF NOT EXISTS passkeys(cid TEXT PRIMARY KEY, pid TEXT NOT NULL, jwk TEXT NOT NULL, alg INTEGER NOT NULL, created INTEGER NOT NULL)');
  // player tags (insignia): a short code of picks from fixed lists (src/tagcode.ts), never text or pictures
  sql('CREATE TABLE IF NOT EXISTS tags(pid TEXT PRIMARY KEY, tag TEXT NOT NULL) WITHOUT ROWID');
  initFourway(sql);
  // set by the admin console (server/admin-hub.ts): no row = an ordinary, active account
  sql('CREATE TABLE IF NOT EXISTS acct(pid TEXT PRIMARY KEY, state TEXT NOT NULL, at INTEGER NOT NULL, purge_at INTEGER)');
  // one-use recovery codes made by the admin (hash only), and ids erased for good (a restored backup leaves them out)
  sql('CREATE TABLE IF NOT EXISTS recover(chash TEXT PRIMARY KEY, pid TEXT NOT NULL, exp INTEGER NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS erased(pid TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  initWays(sql); initAccount(sql, Date.now()); initScores(sql); initClans(sql);
}

interface Player { id: string; code: string; name: string }

export class Hub {
  hits = new Map<string, number[]>();     // rate limits (memory only, best effort)
  buckets = new WeakMap<object, { tokens: number; last: number }>();
  gone = new Set<unknown>();              // sockets closing right now
  asks = new Map<string, number>();       // "asker:host" -> when they asked to join
  fwAdmin = '';
  origins: string[] = [];                 // pages allowed to use passkeys (the relay's allowed origins)                           // friend code of the 4-way admin (Attila), from the relay's settings

  acc: Accounts;
  ways: Ways;
  scores: Scores;
  /** close an account at the player's own wish (set to the admin's softDelete: hidden now, erased 30 days later) */
  /** the match recordings' own store (records.ts) */
  rec: (op: string, a?: any) => Promise<any> = async () => null;
  closeAccount: (pid: string) => void = () => { throw new Error('not set up'); };

  constructor(public sql: Sql, public conns: () => HubConn[], public now = () => Date.now()) { this.acc = new Accounts(this); this.ways = new Ways(this); this.scores = new Scores(this); this.acc.fixNames(); }

  // ---------- storage helpers ----------
  player(id: string): Player | null { return (this.sql('SELECT id, code, name FROM players WHERE id = ?', id)[0] as Player) || null; }
  byCode(code: string): Player | null { const p = this.sql('SELECT id, code, name FROM players WHERE code = ?', code)[0] as Player | undefined; return p && this.state(p.id) !== 'deleted' ? p : null; }
  /** '' = active; the admin console sets the others */
  state(id: string): '' | 'suspended' | 'deleted' { return this.sql('SELECT state FROM acct WHERE pid = ?', id)[0]?.state || ''; }
  // the player's own tag, else the insignia of their 4-way profile, else '' (the game then shows its plain one)
  tagOf(id: string): string {
    const t = cleanTag(this.sql('SELECT tag FROM tags WHERE pid = ?', id)[0]?.tag), slot = slotOf(this.sql, id);
    return t && (slot || !isFourOnly(t)) ? t : (slot && FOUR_TAGS[slot]) || '';
  }
  meMsg(p: Player, name = p.name) { return { k: 'me', code: p.code, name, tag: this.tagOf(p.id), clan: this.scores.clans.tagOf(p.id) || undefined }; }
  link(a: string, b: string): string | null { const r = this.sql('SELECT s FROM links WHERE a = ? AND b = ?', a, b)[0]; return r ? r.s : null; }
  setLink(a: string, b: string, s: string) { this.sql('INSERT OR REPLACE INTO links(a, b, s) VALUES (?, ?, ?)', a, b, s); }
  dropLink(a: string, b: string) { this.sql('DELETE FROM links WHERE a = ? AND b = ?', a, b); }
  friendsOf(id: string): string[] { return this.sql("SELECT b FROM links WHERE a = ? AND s = 'f'", id).map(r => r.b); }
  /** a value no key can hash to: the account has no main key */
  noKey() { return 'out:' + randomLetters(KEY_LEN); }
  newCode() { for (;;) { const c = randomLetters(FC_LEN); if (!this.sql('SELECT 1 FROM players WHERE code = ?', c).length) return c; } }

  // ---------- connections ----------
  live(): HubConn[] {
    const now = this.now();
    return this.conns().filter(c => { if (this.gone.has(c.raw)) return false; const s = c.seen?.() || 0; return !s || now - s < STALE_MS; });
  }
  connsOf(pid: string) { return this.live().filter(c => c.att()?.pid === pid); }
  sendTo(pid: string, m: unknown) { const s = JSON.stringify(m); for (const c of this.connsOf(pid)) { try { c.send(s); } catch { /* gone */ } } }
  status(pid: string): { st: Status | 'off'; open: boolean } {
    let st: Status | 'off' = 'off', open = false;
    for (const c of this.connsOf(pid)) {
      const a = c.att()!;
      if (st === 'off' || STATUSES.indexOf(a.st) > STATUSES.indexOf(st as Status)) st = a.st; // match > lobby > menu
      if (a.st === 'lobby' && a.open) open = true;
    }
    return { st, open };
  }
  list(pid: string): Entry[] {
    const rows = this.sql('SELECT a, b, s FROM links WHERE a = ? OR b = ?', pid, pid);
    const mine = new Map<string, string>(), theirs = new Map<string, string>();
    for (const r of rows) { if (r.a === pid) mine.set(r.b, r.s); else theirs.set(r.a, r.s); }
    const out: Entry[] = [];
    for (const other of new Set([...mine.keys(), ...theirs.keys()])) {
      const m = mine.get(other), t = theirs.get(other);
      let rel: Entry['rel'] | null = null;
      if (m === 'f') rel = 'f'; else if (m === 'x') rel = 'x'; else if (m === 'r') rel = 'out'; else if (t === 'r') rel = 'in';
      if (!rel) continue;
      const p = this.player(other); if (!p || this.state(other) === 'deleted') continue;
      const e: Entry = { code: p.code, name: p.name, rel, tag: this.tagOf(other) || undefined, clan: this.scores.clans.tagOf(other) || undefined };
      if (rel === 'f') Object.assign(e, this.status(other));
      out.push(e);
    }
    return out.sort((x, y) => (x.rel === y.rel ? x.name.localeCompare(y.name) : 'inf outx'.indexOf(x.rel) - 'inf outx'.indexOf(y.rel)));
  }
  pushList(pid: string) { if (this.connsOf(pid).length) this.sendTo(pid, { k: 'list', friends: this.list(pid) }); }
  pushStatus(pid: string) {
    const p = this.player(pid); if (!p) return;
    const m = { k: 'st', code: p.code, ...this.status(pid) };
    for (const f of this.friendsOf(pid)) this.sendTo(f, m);
  }
  limited(key: string, n: number, ms: number) {
    const now = this.now(), h = (this.hits.get(key) || []).filter(t => now - t < ms);
    if (this.hits.size > 20000) this.hits.clear();
    if (h.length >= n) { this.hits.set(key, h); return true; }
    h.push(now); this.hits.set(key, h); return false;
  }

  // ---------- 4-way ----------
  isFwAdmin(p: Player) { return slotOf(this.sql, p.id) === ADMIN_SLOT || (!!this.fwAdmin && p.code === this.fwAdmin); }
  fwAdmins(): string[] { const a = pidOf(this.sql, ADMIN_SLOT), b = this.fwAdmin ? this.byCode(this.fwAdmin)?.id : undefined; return [...new Set([a, b].filter(Boolean) as string[])]; }
  // a 4-way profile also becomes the account's name, on every device
  fwAssign(slot: string, pid: string) {
    this.sql('UPDATE fw SET pid = ? WHERE slot = ?', pid, slot);
    this.sql('DELETE FROM fwreq WHERE pid = ? OR slot = ?', pid, slot);
    const p = this.player(pid); if (!p) return;
    this.sql('DELETE FROM tags WHERE pid = ?', pid); // start with the profile's own insignia
    this.acc.giveName(pid, slotName(slot)); this.acc.push(pid);
  }
  pushFw(pid: string) {
    const p = this.player(pid); if (!p || !this.connsOf(pid).length) return;
    this.sendTo(pid, fwView(this.sql, pid, this.isFwAdmin(p), !!this.fwAdmin && p.code === this.fwAdmin, id => this.player(id), id => this.tagOf(id)));
  }
  // a finished match, reported by the room: account friend codes of every human, and of the winners
  result(r: { players?: unknown; winners?: unknown; over?: MatchOver }) {
    if (r.over && Array.isArray(r.over.seats)) { this.acc.finish(r.over); this.scores.tell([...this.scores.later.keys()]); }
    if (!Array.isArray(r.players) || !r.players.length) return null; // nothing to rate
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter(validFc).map(c => this.byCode(c)?.id).filter(Boolean) as string[] : []);
    const players = ids(r.players), winners = ids(r.winners);
    if (players.length !== (Array.isArray(r.players) ? r.players.length : -1)) return null; // a guest or unknown player: not rated
    const out = rate(this.sql, this.now(), players, winners);
    if (out) for (const p of players) { this.sendTo(p, { k: 'fwres', d: out.map(x => ({ ...x, name: slotName(x.slot) })) }); this.pushFw(p); }
    return out;
  }

  // ---------- messages ----------
  async message(c: HubConn, raw: unknown) {
    const now = this.now();
    const b = this.buckets.get(c.raw as object) || { tokens: 20, last: now };
    b.tokens = Math.min(20, b.tokens + ((now - b.last) / 1000) * 5); b.last = now; this.buckets.set(c.raw as object, b);
    if (--b.tokens < 0) { this.drop(c, 'Too many messages'); return; }
    if (typeof raw !== 'string' || raw.length > HUB_MAX_MSG) { this.drop(c, 'Message too large'); return; }
    if (raw === 'ping') { try { c.send('pong'); } catch { /* gone */ } return; } // the Durable Object answers these itself
    let d: any; try { d = JSON.parse(raw); } catch { return; }
    if (!d || typeof d !== 'object' || typeof d.k !== 'string') return;
    if (d.k === 'hello') { await this.hello(c, d); return; }
    const a = c.att(); if (!a) return;
    const me = this.player(a.pid);
    if (!me) { this.drop(c, 'Unknown player'); return; }
    const err = (msg: string) => c.send(JSON.stringify({ k: 'err', msg }));
    // a change to the ways into the account: refused until this device has just checked a passkey, if there is one to check
    const unchecked = () => { if (!this.ways.needsCheck(c)) return false; c.send(JSON.stringify({ k: 'err', check: true, msg: 'Use your passkey first, then try again. If nothing asks for it, reload the page' })); return true; };
    const YOUNG = 'This device joined less than a week ago, so it can’t do that. Use an older device or an older passkey';
    switch (d.k) {
      case 'st': {
        const st: Status = STATUSES.includes(d.st) ? d.st : 'menu';
        c.setAtt({ ...a, st, open: st === 'lobby' && !!d.open });
        this.pushStatus(me.id); break;
      }
      case 'name': {
        if (typeof d.name !== 'string' || d.name.length > 40) break;
        if (this.limited('name:' + me.id, NAME_PER_HOUR, 3600e3)) { err('Too many tries: wait an hour'); break; }
        const no = this.acc.rename(me.id, d.name);
        if (no) { c.send(JSON.stringify({ k: 'err', msg: no, tag: true })); c.send(JSON.stringify(this.meMsg(me))); } else { c.send(JSON.stringify({ k: 'tagok' })); this.acc.push(me.id); }
        break;
      }
      case 'ac': this.acc.push(me.id); break;
      case 'hs': c.send(JSON.stringify(this.scores.table(me.id, d))); break; // a high score table
      case 'cl': this.scores.clans.message(c, me, d); break;               // clans: look, make, join, run
      case 'ai': { // a finished match against the computer, reported by this browser: counted apart from online matches
        if (!Number.isInteger(d.id) || d.id < 1 || d.id >= 2 ** 30 || typeof d.side !== 'string' || !Number.isInteger(d.secs) || d.secs < 0 || d.secs > 6 * 3600) { c.send(JSON.stringify({ k: 'aiok', id: d.id })); break; }
        if (this.limited('ai:' + me.id, AI_PER_HOUR, 3600e3)) break; // the browser keeps it and tries again later
        this.acc.ai(me.id, d.id, d.side, d.won === true, d.secs);
        c.send(JSON.stringify({ k: 'aiok', id: d.id })); break;
      }
      case 'gs': { // match statistics: a match against the computer or a mission began or ended, or a first step. Added to the totals, then forgotten
        if (Array.isArray(d.n) && Number.isInteger(d.id)) {
          for (const n of d.n.slice(0, NOTES)) { // too many from one player are dropped, so nobody can fill the totals
            if (this.limited('gs:' + me.id, STATS_PER_DAY, 864e5)) break;
            if (n?.v === STATS_VER) { const ds = noteDeltas(n, expOf(this.acc.matches(me.id))); if (ds.length) this.acc.onStats(ds); }
          }
          c.send(JSON.stringify({ k: 'gsok', id: d.id }));
        }
        break;
      }
      case 'rec': // may my matches be recorded? A no also deletes the recordings I am in
        if (typeof d.yes !== 'boolean' || this.limited('rec:' + me.id, 60, 3600e3)) break;
        await this.rec('say', { pid: me.id, yes: d.yes }); await this.recState(c, me.id); break;
      case 'recs': // Your data: my own recordings, one at a time
        try { c.send(JSON.stringify({ k: 'recs', ...await this.rec('mine', { pid: me.id, i: d.i }) })); } catch { c.send(JSON.stringify({ k: 'recs', n: 0, i: d.i, r: null })); } break;
      case 'prog': c.send(JSON.stringify({ k: 'prog', d: this.acc.mission(me.id, d.d) })); break; // missions won: joined with what the account has
      case 'tag': { // a new insignia from the tag designer
        const t = cleanTag(d.t);
        if (t && t !== this.tagOf(me.id)) {
          if (isFourOnly(t) && !slotOf(this.sql, me.id)) err('That emblem belongs to one of the four original players');
          else if (this.limited('tag:' + me.id, TAG_PER_HOUR, 3600e3)) err('You changed your tag many times: try again in an hour');
          else { this.sql('INSERT OR REPLACE INTO tags(pid, tag) VALUES (?, ?)', me.id, t); for (const o of this.related(me.id)) this.pushList(o); }
        }
        this.sendTo(me.id, this.meMsg(me)); // what the account wears now, on all their devices
        break;
      }
      case 'add': {
        const code = cleanFc(d.code);
        if (!validFc(code)) { err('A friend code has 6 letters'); break; }
        if (code === me.code) { err('That is your own code'); break; }
        if (this.limited('add:' + me.id, ADD_PER_HOUR, 3600e3)) { err('Too many friend requests: try again in an hour'); break; }
        const o = this.byCode(code); if (!o) { err('No player has that code'); break; }
        if (this.link(me.id, o.id) === 'f') { err(`${o.name} is already your friend`); break; }
        if (this.link(o.id, me.id) === 'r') this.befriend(me.id, o.id);
        else { this.setLink(me.id, o.id, 'r'); if (this.link(o.id, me.id) !== 'x') { this.pushList(o.id); this.sendTo(o.id, { k: 'req', from: me.code, name: me.name }); } }
        this.pushList(me.id); break;
      }
      case 'accept': {
        const o = this.byCode(cleanFc(d.code)); if (!o) break;
        if (this.link(o.id, me.id) === 'r') this.befriend(me.id, o.id);
        this.pushList(me.id); break;
      }
      case 'remove': { // unfriend, cancel or decline a request, or unblock
        const o = this.byCode(cleanFc(d.code)); if (!o) break;
        this.dropLink(me.id, o.id);
        if (this.link(o.id, me.id) !== 'x') this.dropLink(o.id, me.id);
        this.pushList(me.id); this.pushList(o.id); break;
      }
      case 'block': {
        const o = this.byCode(cleanFc(d.code)); if (!o) break;
        if (this.link(o.id, me.id) !== 'x') this.dropLink(o.id, me.id);
        this.setLink(me.id, o.id, 'x');
        this.pushList(me.id); this.pushList(o.id); break;
      }
      case 'inv': case 'ask': case 'no': {
        const o = this.byCode(cleanFc(d.to)); if (!o || this.link(me.id, o.id) !== 'f') { err('You can only invite friends'); break; }
        if (d.k === 'inv') {
          const room = typeof d.room === 'string' ? d.room.toUpperCase() : '';
          if (!validCode(room)) break;
          // letting in a friend who asked to join is always allowed; other invites: one per friend per 30 s
          const asked = this.asks.get(`${o.id}:${me.id}`); this.asks.delete(`${o.id}:${me.id}`);
          if (!(asked && now - asked < INVITE_MS) && this.limited(`inv:${me.id}:${o.id}`, 1, INVITE_GAP_MS)) { err(`You invited ${o.name} a moment ago`); break; }
          this.sendTo(o.id, { k: 'inv', from: me.code, name: me.name, room, info: cleanInfo(d.info), exp: now + INVITE_MS });
          c.send(JSON.stringify({ k: 'sent', to: o.code, name: o.name }));
        } else if (d.k === 'ask') {
          if (this.limited(`ask:${me.id}:${o.id}`, 1, INVITE_GAP_MS)) { err(`You asked ${o.name} a moment ago`); break; }
          this.asks.set(`${me.id}:${o.id}`, now); if (this.asks.size > 5000) this.asks.clear();
          this.sendTo(o.id, { k: 'ask', from: me.code, name: me.name });
          c.send(JSON.stringify({ k: 'sent', to: o.code, name: o.name }));
        } else this.sendTo(o.id, { k: 'no', from: me.code, name: me.name, what: d.what === 'ask' ? 'ask' : 'inv' });
        break;
      }
      case 'ticket': {
        this.sql('DELETE FROM tickets WHERE exp < ?', now);
        const t = randomHex(16);
        this.sql('INSERT INTO tickets(t, pid, exp) VALUES (?, ?, ?)', t, me.id, now + TICKET_MS);
        c.send(JSON.stringify({ k: 'ticket', t })); break;
      }
      case 'pair': { // a new device (e.g. an Xbox) shows a QR code; a signed-in phone scans it and approves
        if (this.limited('pair:' + me.id, PAIR_PER_HOUR, 3600e3)) { err('Too many QR codes: try again later'); break; }
        const live = new Set(this.live().map(x => x.att()?.pair).filter(Boolean));
        let code = randomLetters(FC_LEN); while (live.has(code)) code = randomLetters(FC_LEN);
        c.setAtt({ ...a, pair: code, pairExp: now + LINK_MS, dev: DEVICES.includes(d.dev) ? d.dev : a.dev || 'device' });
        c.send(JSON.stringify({ k: 'pair', code, exp: now + LINK_MS })); break;
      }
      case 'pairinfo': case 'approve': { // the phone that scanned: look up the waiting device, then sign it in as me
        const code = cleanFc(d.code);
        const x = validFc(code) ? this.live().find(y => { const t = y.att(); return t?.pair === code && (t.pairExp || 0) >= now; }) : undefined;
        if (!x) { err('That QR code has run out: make a new one on the other device'); break; }
        const xa = x.att()!;
        if (d.k === 'pairinfo') { c.send(JSON.stringify({ k: 'pairinfo', code, dev: xa.dev || 'device', same: xa.pid === me.id })); break; }
        if (xa.pid === me.id) { err('That device is already signed in as you'); break; }
        if (unchecked()) break;
        if (this.limited('approve:' + me.id, APPROVE_PER_HOUR, 3600e3)) { err('Too many sign-ins: try again later'); break; }
        this.sql('DELETE FROM linkcodes WHERE exp < ?', now);
        let link = randomLetters(FC_LEN);
        while (this.sql('SELECT code FROM linkcodes WHERE code = ?', link).length) link = randomLetters(FC_LEN);
        this.sql('INSERT INTO linkcodes(code, pid, exp) VALUES (?, ?, ?)', link, me.id, now + 60e3);
        x.setAtt({ ...xa, pair: undefined, pairExp: undefined });
        x.send(JSON.stringify({ k: 'paired', link, name: me.name }));
        c.send(JSON.stringify({ k: 'approved', dev: xa.dev || 'device' })); break;
      }
      case 'fw': c.send(JSON.stringify(fwView(this.sql, me.id, this.isFwAdmin(me), !!this.fwAdmin && me.code === this.fwAdmin, id => this.player(id), id => this.tagOf(id)))); break;
      case 'fwclaim': { // ask for one of the four profiles; the admin approves (the admin's own is checked by code)
        const slot = SLOTS.find(x => x.id === d.slot)?.id; if (!slot) break;
        if (slotOf(this.sql, me.id)) { err('You already have a 4-way profile'); break; }
        if (slot !== ADMIN_SLOT && this.fwAdmin && me.code === this.fwAdmin) { err('Your profile is Attila8080'); break; }
        if (pidOf(this.sql, slot)) { err('That profile is taken'); break; }
        if (slot === ADMIN_SLOT) {
          if (!this.fwAdmin || me.code !== this.fwAdmin) { err(`Only Attila's own account can take Attila8080. This device is signed in as ${me.code.slice(0, 3)}-${me.code.slice(3)}: sign it in to Attila's account first (Your account)`); break; }
          this.fwAssign(slot, me.id);
        } else {
          if (this.limited('fwclaim:' + me.id, 5, 3600e3)) { err('Too many requests: try again later'); break; }
          this.sql('DELETE FROM fwreq WHERE pid = ?', me.id);
          this.sql('INSERT OR REPLACE INTO fwreq(slot, pid, at) VALUES (?, ?, ?)', slot, me.id, now);
          for (const ad of this.fwAdmins()) { this.pushFw(ad); this.sendTo(ad, { k: 'fwask', name: me.name, slot: slotName(slot) }); }
        }
        this.pushFw(me.id); break;
      }
      case 'pkchal': { // start saving or using a passkey: a fresh challenge, kept on this connection
        const b = new Uint8Array(32); crypto.getRandomValues(b);
        const chal = b64u.enc(b);
        c.setAtt({ ...a, chal });
        c.send(JSON.stringify({ k: 'pkchal', chal, uid: b64u.enc(new TextEncoder().encode(me.id)), name: me.name, code: me.code, need: this.ways.needsCheck(c), mine: this.sql('SELECT cid FROM passkeys WHERE pid = ?', me.id).map((r: any) => r.cid) })); break;
      }
      case 'pkreg': case 'pklogin': case 'pkcheck': {
        const chal = a.chal; c.setAtt({ ...a, chal: undefined }); // one use
        if (!chal || !d.cred || typeof d.cred !== 'object') { err('Passkey: start again'); break; }
        try {
          if (d.k === 'pkreg') {
            if (unchecked()) break;
            const r = await verifyCreate(d.cred, chal, this.origins, true); // it must be able to ask for Face ID, a fingerprint or a PIN
            if (c.att()?.pid !== me.id) break; // signed out while that was checked
            if (this.sql('SELECT COUNT(*) AS n FROM passkeys WHERE pid = ?', me.id)[0].n >= 10) { err('Too many passkeys on this account'); break; }
            this.sql('INSERT INTO passkeys(cid, pid, jwk, alg, created, at) VALUES (?, ?, ?, ?, ?, ?)', r.cid, me.id, r.jwk, r.alg, Math.floor(now / 864e5), this.ways.min);
            this.ways.note(me.id, 'key', a.dev || 'device', a.way || '');
            c.send(JSON.stringify({ k: 'pksaved' }));
          } else if (d.k === 'pkcheck') { // it really is the player, right now: good for five minutes on this connection
            const row = this.sql('SELECT cid, jwk, alg, at FROM passkeys WHERE cid = ? AND pid = ?', String(d.cred.id || ''), me.id)[0];
            if (!row) { err('That passkey is for another account'); break; }
            await verifyGet(d.cred, row, chal, this.origins, true); if (c.att()?.pid !== me.id) break;
            c.setAtt({ ...c.att()!, ok: { t: now, at: row.at || 0, id: passId(row.cid) } });
            c.send(JSON.stringify({ k: 'checked' }));
          } else {
            const row = this.sql('SELECT pid, jwk, alg FROM passkeys WHERE cid = ?', String(d.cred.id || ''))[0];
            if (!row) { err('That passkey is not known: it may have been made for an account that was deleted'); break; }
            await verifyGet(d.cred, row, chal, this.origins);
            if (this.state(row.pid)) { err('That account is closed. Ask Attila about it'); break; }
            if (row.pid === me.id) { c.send(JSON.stringify({ k: 'pkin', same: true })); break; }
            // sign this browser in to the passkey's account, the same way as a sign-in code
            this.sql('DELETE FROM linkcodes WHERE exp < ?', now);
            let link = randomLetters(FC_LEN);
            while (this.sql('SELECT code FROM linkcodes WHERE code = ?', link).length) link = randomLetters(FC_LEN);
            this.sql('INSERT INTO linkcodes(code, pid, exp) VALUES (?, ?, ?)', link, row.pid, now + 60e3);
            c.send(JSON.stringify({ k: 'pkin', link, name: this.player(row.pid)?.name || '' }));
          }
        } catch (e) { err('Passkey check failed: ' + String((e as Error).message || e).slice(0, 60)); }
        break;
      }
      case 'fwcancel': { // take back my own waiting claim
        this.sql('DELETE FROM fwreq WHERE pid = ?', me.id);
        for (const ad of this.fwAdmins()) this.pushFw(ad);
        this.pushFw(me.id); break;
      }
      case 'fwok': case 'fwfree': { // admin only: approve or refuse a claim, or free a profile (lost account)
        if (!this.isFwAdmin(me)) break;
        const slot = SLOTS.find(x => x.id === d.slot)?.id; if (!slot) break;
        if (d.k === 'fwfree') {
          const was = pidOf(this.sql, slot);
          if (was === me.id) { err('You cannot free your own profile'); break; }
          this.sql('UPDATE fw SET pid = NULL WHERE slot = ?', slot);
          if (was) { const o = this.player(was); if (o) this.sendTo(was, this.meMsg(o)); this.pushFw(was); }
        } else {
          const o = this.byCode(cleanFc(d.code)); if (!o) break;
          if (d.yes && !pidOf(this.sql, slot) && !slotOf(this.sql, o.id) && this.sql('SELECT 1 FROM fwreq WHERE slot = ? AND pid = ?', slot, o.id).length) {
            this.fwAssign(slot, o.id);
          } else this.sql('DELETE FROM fwreq WHERE slot = ? AND pid = ?', slot, o.id);
          this.pushFw(o.id);
        }
        this.pushFw(me.id); break;
      }
      case 'linkcode': { // sign in on another device: a short one-use code, typed there within 5 minutes
        if (this.limited('link:' + me.id, LINK_PER_HOUR, 3600e3)) { err('Too many sign-in codes: try again later'); break; }
        this.sql('DELETE FROM linkcodes WHERE exp < ? OR pid = ?', now, me.id);
        let code = randomLetters(FC_LEN);
        while (this.sql('SELECT code FROM linkcodes WHERE code = ?', code).length) code = randomLetters(FC_LEN);
        this.sql('INSERT INTO linkcodes(code, pid, exp) VALUES (?, ?, ?)', code, me.id, now + LINK_MS);
        c.send(JSON.stringify({ k: 'linkcode', code, exp: now + LINK_MS })); break;
      }
      case 'signout': { // sign out every other device: their keys stop working, and this device gets a new key
        if (!validKey(d.key) || unchecked()) break;
        if (!this.ways.boss(c)) { err(YOUNG); break; }
        const kh = await hashKey(d.key); if (!c.att()) break; // signed out from elsewhere in the meantime
        this.ways.signOutOthers(c, kh);
        c.send(JSON.stringify({ k: 'rekeyed', signout: true })); break;
      }
      case 'unway': { // sign out one device, or remove one passkey
        if (typeof d.id !== 'string' || unchecked()) break;
        const no = this.ways.remove(c, d.id); if (no) err(no); else c.send(JSON.stringify({ k: 'unwayed' }));
        break;
      }
      case 'forget': { // hidden and signed out now, erased in 30 days; until then the admin can bring it back
        if (unchecked()) break;
        if (!this.ways.boss(c)) { err(YOUNG); break; }
        for (const x of this.connsOf(me.id)) { try { x.send(JSON.stringify({ k: 'forgotten' })); } catch { /* gone */ } }
        this.closeAccount(me.id); break;
      }
    }
  }

  async hello(c: HubConn, d: any) {
    if (c.att()) return;
    if (!validKey(d.key)) { this.drop(c, 'Bad key'); return; }
    const khash = await hashKey(d.key);
    let p = this.sql('SELECT id, code, name FROM players WHERE khash = ?', khash)[0] as Player | undefined;
    let way = p ? 'main' : wayId(khash);
    if (!p) { const dv = this.sql('SELECT pid FROM devices WHERE khash = ?', khash)[0]; if (dv) p = this.player(dv.pid) || undefined; }
    const st0 = p ? this.state(p.id) : '';
    if (st0) { c.send(JSON.stringify({ k: 'err', closed: true, msg: st0 === 'deleted' ? 'This account was deleted. Ask Attila within 30 days if you want it back' : 'This account is suspended. Ask Attila about it' })); this.drop(c, 'Account closed'); return; }
    if (!p && !d.restore && this.ways.deadKey(khash)) { c.send(JSON.stringify({ k: 'signedout' })); this.drop(c, 'Signed out from another device'); return; } // it was offline when that happened
    const day = Math.floor(this.now() / 864e5), dev = DEVICES.includes(d.dev) ? d.dev : 'device';
    let what: What | '' = p && d.restore ? 'back' : '';
    if (!p && typeof d.link === 'string') { // signing in with a code from another device: this new key joins that player
      const now = this.now(), code = cleanFc(d.link);
      let r = validFc(code) ? this.sql('SELECT pid, exp FROM linkcodes WHERE code = ?', code)[0] : null;
      if (r) this.sql('DELETE FROM linkcodes WHERE code = ?', code);
      what = code.length === RECOVER_LEN ? 'code' : 'join';
      if (code.length === RECOVER_LEN) { // a recovery code from the admin
        const ch = await hashKey('recover:' + code);
        r = this.sql('SELECT pid, exp FROM recover WHERE chash = ?', ch)[0];
        if (r) this.sql('DELETE FROM recover WHERE chash = ?', ch);
      }
      const owner = r && r.exp >= now && !this.state(r.pid) ? this.player(r.pid) : null;
      if (!owner) { c.send(JSON.stringify({ k: 'err', msg: 'That sign-in code is wrong or has run out: make a new one', link: true })); this.drop(c, 'Unknown sign-in code'); return; }
      this.sql('INSERT OR REPLACE INTO devices(khash, pid, dev, at) VALUES (?, ?, ?, ?)', khash, owner.id, dev, what === 'code' ? null : this.ways.min); // let in by the admin: counts as an old device, so it can sign out the lost ones
      p = owner;
      c.send(JSON.stringify({ k: 'linked' }));
      d.restore = true; // keep the account's name
    }
    if (!p) {
      if (d.restore) { c.send(JSON.stringify({ k: 'err', msg: 'That backup code is not known', restore: true })); this.drop(c, 'Unknown backup code'); return; }
      way = 'main';
      const id = randomHex(12), tag = this.acc.freeTag(cleanName(d.name), id);
      p = { id, code: this.newCode(), name: tag };
      this.sql('INSERT INTO players(id, khash, code, name, norm, created, seen) VALUES (?, ?, ?, ?, ?, ?, ?)', id, khash, p.code, tag, tagNorm(tag), day, day);
    } else this.sql('UPDATE players SET seen = ? WHERE id = ? AND seen IS NOT ?', day, p.id, day); // the name is the account's: only 'name' changes it
    const st: Status = STATUSES.includes(d.st) ? d.st : 'menu';
    c.setAtt({ pid: p.id, st, open: st === 'lobby' && !!d.open, way, dev });
    c.send(JSON.stringify(this.meMsg(p)));
    if (what) this.ways.note(p.id, what, dev, what === 'back' ? '' : way); else this.ways.tell(c);
    c.send(JSON.stringify({ k: 'list', friends: this.list(p.id) }));
    this.pushStatus(p.id);
    await this.recState(c, p.id);
  }
  /** what the player answered about recording, and whether matches are being recorded at all */
  async recState(c: HubConn, pid: string) { try { const s = await this.rec('state', { pid }); if (s) c.send(JSON.stringify({ k: 'rec', ...s })); } catch { /* the game plays on without it */ } }

  closed(c: HubConn) {
    const a = c.att();
    this.gone.add(c.raw);
    try { if (a) this.pushStatus(a.pid); } finally { this.gone.delete(c.raw); }
  }

  drop(c: HubConn, why: string) {
    const a = c.att();
    try { c.setAtt(null); } catch { /* already closed */ }
    try { c.send(JSON.stringify({ k: 'bye', msg: why })); } catch { /* gone */ }
    try { c.close(4000, why.slice(0, 100)); } catch { /* gone */ }
    if (a) { this.gone.add(c.raw); try { this.pushStatus(a.pid); } finally { this.gone.delete(c.raw); } }
  }

  // every player who has me on their list in any way (friends, requests either way)
  related(id: string): string[] { return [...new Set(this.sql('SELECT a, b FROM links WHERE a = ? OR b = ?', id, id).map(r => (r.a === id ? r.b : r.a)))]; }

  befriend(a: string, b: string) {
    this.setLink(a, b, 'f'); this.setLink(b, a, 'f');
    this.pushList(a); this.pushList(b);
  }

  // the relay swaps a one-use ticket for the player's friend code and account name: in rooms the player
  // then appears under that name with their code, and anyone without a ticket is marked as a guest
  redeem(t: string | null): { fc: string; name: string; tag: string; pid: string } | null {
    if (!t || !/^[0-9a-f]{32}$/.test(t)) return null;
    const r = this.sql('SELECT pid, exp FROM tickets WHERE t = ?', t)[0];
    this.sql('DELETE FROM tickets WHERE t = ?', t);
    if (!r || r.exp < this.now()) return null;
    const p = this.player(r.pid); if (!p || this.state(p.id)) return null;
    const slot = slotOf(this.sql, p.id); // 4-way members always appear under their profile name
    return { fc: p.code, name: slot ? slotName(slot) : p.name, tag: this.tagOf(p.id), pid: p.id };
  }
}
