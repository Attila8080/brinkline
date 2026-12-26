// Match recordings, in a store of their own: apart from the accounts, and left out of the nightly backups.
// A match is kept only while collecting is switched on and only if every person in it said yes. That is asked again
// here, at the moment of saving. Who played is a list beside the recordings; the recordings carry seat numbers only.
// Findings (src/facts.ts) are what stays when a recording is deleted: they say nothing about who played.

import type { Sql } from './friends';
import { Recording, squeeze, unsqueeze, validRecording, okBuild, plainCfg, HZ, REC_MIN_SECS } from '../src/recording';
import { factReport, validFacts, Facts } from '../src/facts';
import { checkStart } from './room';

const DAY = 864e5;
export const KEEP_MS = 90 * DAY, OFF_MS = 30 * DAY;     // a recording goes 90 days after its match, or 30 days after collecting stopped
export const UNTIL = Date.UTC(2027, 3, 1);              // recording stops by itself after 31 March 2027 unless it is extended
export const MAX_ROW = 900_000, SOLO_MAX = 400_000, SOLO_PER_DAY = 30, MAX_RECS = 20_000, TOKEN_MS = 3600e3;

const token = () => { const b = new Uint8Array(16); crypto.getRandomValues(b); return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); };
const sizeName = (cfg: any) => { const t = cfg.players.map((p: any) => p.team), n = [...new Set(t)].map(x => t.filter((y: unknown) => y === x).length); return n.every(x => x === 1) && n.length > 2 ? `all against all, ${n.length}` : n.sort((a, b) => a - b).join(' v '); };

export class Records {
  constructor(public sql: Sql, public now = () => Date.now()) {
    sql('CREATE TABLE IF NOT EXISTS rec(id TEXT PRIMARY KEY, at INTEGER NOT NULL, build TEXT NOT NULL, ver INTEGER NOT NULL, online INTEGER NOT NULL, secs INTEGER NOT NULL, map TEXT NOT NULL, size TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, d TEXT NOT NULL)'); // read: 1 = played back and right, 2 = did not play back right
    sql('CREATE TABLE IF NOT EXISTS who(rec TEXT NOT NULL, pid TEXT NOT NULL, seat INTEGER NOT NULL, PRIMARY KEY(rec, pid))');
    sql('CREATE INDEX IF NOT EXISTS who_pid ON who(pid)');
    sql('CREATE TABLE IF NOT EXISTS say(pid TEXT PRIMARY KEY, yes INTEGER NOT NULL, at INTEGER NOT NULL)');
    sql('CREATE TABLE IF NOT EXISTS cfg(k TEXT PRIMARY KEY, v INTEGER NOT NULL)');
    sql('CREATE TABLE IF NOT EXISTS fact(id INTEGER PRIMARY KEY AUTOINCREMENT, ver INTEGER NOT NULL, online INTEGER NOT NULL, d TEXT NOT NULL)');
    sql('CREATE TABLE IF NOT EXISTS tok(t TEXT PRIMARY KEY, rec TEXT NOT NULL, exp INTEGER NOT NULL)'); // rec: the one recording it opens; '' = reading the new ones
  }
  private get(k: string) { return this.sql('SELECT v FROM cfg WHERE k = ?', k)[0]?.v as number | undefined; }
  private set(k: string, v: number | null) { if (v === null) this.sql('DELETE FROM cfg WHERE k = ?', k); else this.sql('INSERT OR REPLACE INTO cfg(k, v) VALUES (?, ?)', k, v); }
  /** the one switch: match totals and recordings */
  on() { return !this.get('off'); }
  until() { return this.get('until') ?? UNTIL; }
  recording() { return this.on() && this.now() < this.until(); }
  yes(pid: string): boolean | null { const r = this.sql('SELECT yes FROM say WHERE pid = ?', pid)[0]; return r ? !!r.yes : null; }
  may(pid: string) { return this.recording() && this.yes(pid) === true; }
  state(pid: string) { return { on: this.recording(), yes: this.yes(pid), n: this.sql('SELECT COUNT(*) AS n FROM who WHERE pid = ?', pid)[0].n as number }; }
  say(pid: string, yes: boolean) {
    this.sql('INSERT OR REPLACE INTO say(pid, yes, at) VALUES (?, ?, ?)', pid, yes ? 1 : 0, this.now());
    if (!yes) this.clear(pid);
    return this.state(pid);
  }
  private drop(id: string) { this.sql('DELETE FROM who WHERE rec = ?', id); this.sql('DELETE FROM tok WHERE rec = ?', id); this.sql('DELETE FROM rec WHERE id = ?', id); }
  private clear(pid: string) { for (const r of this.sql('SELECT rec FROM who WHERE pid = ?', pid)) this.drop(r.rec); }
  /** the account is closed: every recording this player is in goes, and their answer */
  forget(pid: string) { this.clear(pid); this.sql('DELETE FROM say WHERE pid = ?', pid); }

  async save(rec: Recording, who: [number, string][]): Promise<boolean> {
    if (!validRecording(rec) || rec.end < REC_MIN_SECS * HZ) return false;
    const d = await squeeze(rec); // before the checks, so nothing can change between them and the writing
    const people = rec.cfg.players.filter((p: any) => p.peer !== undefined).map((p: any) => p.pid).sort().join(), seats = who.map(w => w[0]).sort().join();
    if (d.length > MAX_ROW || !who.length || people !== seats || !who.every(([, pid]) => this.may(pid))) return false;
    if (this.sql('SELECT COUNT(*) AS n FROM rec')[0].n >= MAX_RECS) return false;
    const id = token();
    this.sql('INSERT INTO rec(id, at, build, ver, online, secs, map, size, d) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, this.now(), rec.build, rec.ver, rec.online ? 1 : 0, Math.round(rec.end / HZ), String(rec.cfg.map || '').slice(0, 40), sizeName(rec.cfg), d);
    for (const [seat, pid] of who) this.sql('INSERT OR REPLACE INTO who(rec, pid, seat) VALUES (?, ?, ?)', id, pid, seat);
    return true;
  }
  /** a match against the computer, sent by the player's own browser: checked like a room's settings, and kept apart */
  async solo(pid: string, text: string): Promise<boolean> {
    if (!this.may(pid) || text.length > SOLO_MAX) return false;
    if (this.sql('SELECT COUNT(*) AS n FROM rec JOIN who ON who.rec = rec.id WHERE who.pid = ? AND rec.online = 0 AND rec.at > ?', pid, this.now() - DAY)[0].n >= SOLO_PER_DAY) return false;
    let r: any; try { r = await unsqueeze(text); } catch { return false; }
    if (!validRecording(r)) return false;
    const c = checkStart(r.cfg, [1], 1); if ('why' in c || !Number.isInteger(r.cfg.seed) || r.cfg.seed < 1 || r.cfg.seed > 0xffffffff) return false;
    const seat = c.cfg.players.find((p: any) => p.peer === 1).pid as number;
    return this.save({ v: 1, build: r.build, ver: r.ver, online: false, cfg: plainCfg({ ...c.cfg, seed: r.cfg.seed }), frames: r.frames, last: r.last, marks: r.marks, end: r.end }, [[seat, pid]]);
  }
  /** a player's own recordings, one at a time (Your data) */
  mine(pid: string, i: unknown) {
    const n = this.state(pid).n, at = Number(i), r = Number.isInteger(at) && at >= 0 ? this.sql('SELECT rec.at, rec.online, rec.secs, rec.map, rec.d, who.seat FROM rec JOIN who ON who.rec = rec.id WHERE who.pid = ? ORDER BY rec.at, rec.id LIMIT 1 OFFSET ?', pid, at)[0] : null;
    return { n, i: at, r: r ? { at: r.at, online: !!r.online, secs: r.secs, map: r.map, seat: r.seat + 1, d: r.d } : null };
  }

  /** old recordings go. Every night, and whenever the console looks */
  night(): number {
    const t = this.now(), stopped = this.get('off') || (t >= this.until() ? this.until() : 0);
    const old = this.sql('SELECT id FROM rec WHERE at <= ?', stopped && t - stopped >= OFF_MS ? t : t - KEEP_MS);
    for (const r of old) this.drop(r.id);
    this.sql('DELETE FROM tok WHERE exp < ?', t);
    return old.length;
  }

  // ---------- the admin console ----------
  view() {
    this.night();
    const n = (q: string, ...a: any[]) => this.sql(`SELECT COUNT(*) AS n FROM ${q}`, ...a)[0].n as number, off = this.get('off') || null, until = this.until(), stop = off || (this.now() >= until ? until : null);
    const facts = (online: number) => this.sql('SELECT d FROM fact WHERE online = ? AND ver = (SELECT MAX(ver) FROM fact)', online).map(r => JSON.parse(r.d) as Facts);
    return { on: this.on(), recording: this.recording(), until, wipe: stop ? stop + OFF_MS : null, n: n('rec'), online: n('rec WHERE online = 1'), bytes: this.sql('SELECT COALESCE(SUM(LENGTH(d)), 0) AS n FROM rec')[0].n, yes: n('say WHERE yes = 1'), no: n('say WHERE yes = 0'),
      unread: n('rec WHERE read = 0'), bad: n('rec WHERE read = 2'), reports: [factReport(facts(1)), factReport(facts(0))] };
  }
  list(from: unknown) {
    const off = Number.isInteger(from) && (from as number) > 0 ? from as number : 0, rows = this.sql('SELECT id, at, build, online, secs, map, size, read FROM rec ORDER BY at DESC, id LIMIT 21 OFFSET ?', off);
    return { more: rows.length > 20, rows: rows.slice(0, 20).map(r => ({ ...r, online: !!r.online })) };
  }
  one(id: unknown) { return this.sql('SELECT build, at, d FROM rec WHERE id = ?', String(id))[0] || null; }
  /** a link that opens one recording in the game, for an hour */
  watch(id: unknown) { const r = this.one(id); return r ? { build: r.build, token: this.pass(String(id)) } : null; }
  reading() { const b = this.nextBuild(); return b ? { build: b, token: this.pass('') } : null; }
  private pass(rec: string) { const t = token(); this.sql('INSERT INTO tok(t, rec, exp) VALUES (?, ?, ?)', t, rec, this.now() + TOKEN_MS); return t; }
  private opens(t: unknown): string | null { const r = typeof t === 'string' ? this.sql('SELECT rec FROM tok WHERE t = ? AND exp > ?', t, this.now())[0] : null; return r ? r.rec : null; }
  private nextBuild(not = ''): string | null { return this.sql('SELECT build FROM rec WHERE read = 0 AND build != ? ORDER BY at DESC LIMIT 1', not)[0]?.build ?? null; }
  open(t: unknown) { const id = this.opens(t); return id ? this.one(id) : null; }
  /** the next recording made on this version that nobody has read yet, or the next version to go to */
  next(t: unknown, build: unknown) {
    if (this.opens(t) !== '' || !okBuild(build)) return null;
    const r = this.sql('SELECT id, d FROM rec WHERE read = 0 AND build = ? ORDER BY at LIMIT 1', build)[0];
    return { id: r?.id ?? null, d: r?.d ?? null, left: this.sql('SELECT COUNT(*) AS n FROM rec WHERE read = 0')[0].n as number, build: r ? null : this.nextBuild(build) };
  }
  /** what a playback found. A recording that did not play back right counts for nothing */
  found(t: unknown, id: unknown, f: unknown) {
    if (this.opens(t) !== '') return false;
    const r = this.sql('SELECT online FROM rec WHERE id = ? AND read = 0', String(id))[0]; if (!r) return false;
    const ok = validFacts(f); // the balance version comes from the playback: a page left open over an update is still on the old one
    this.sql('UPDATE rec SET read = ? WHERE id = ?', ok ? 1 : 2, String(id));
    if (ok) this.sql('INSERT INTO fact(ver, online, d) VALUES (?, ?, ?)', (f as Facts).ver, r.online, JSON.stringify(f));
    return true;
  }

  /** every call from the hub, the rooms and the console comes in here, by name */
  async call(op: string, a: any): Promise<any> {
    switch (op) {
      case 'on': return this.on();
      case 'may': return this.may(String(a.pid));
      case 'state': return this.state(String(a.pid));
      case 'say': return this.say(String(a.pid), a.yes === true);
      case 'mine': return this.mine(String(a.pid), a.i);
      case 'forget': return this.forget(String(a.pid));
      case 'save': return this.save(a.rec, a.who);
      case 'solo': return this.solo(String(a.pid), String(a.text));
      case 'night': return this.night();
      case 'view': return this.view();
      case 'list': return this.list(a.from);
      case 'one': return this.one(a.id);
      case 'watch': return this.watch(a.id);
      case 'reading': return this.reading();
      case 'open': return this.open(a.t);
      case 'next': return this.next(a.t, a.build);
      case 'found': return this.found(a.t, a.id, a.f);
      case 'collect': this.set('off', a.on === true ? null : this.get('off') || this.now()); return this.view();
      case 'extend': this.set('until', Math.max(this.now(), this.until()) + KEEP_MS); return this.view();
      case 'drop': { const had = !!this.one(a.id); this.drop(String(a.id)); return had; }
      case 'wipe': { const n = this.sql('SELECT id FROM rec'); for (const r of n) this.drop(r.id); return n.length; }
    }
    throw new Error('records: unknown call ' + op);
  }
}

/** /rec on the relay: a browser hands in a match against the computer, or the game opens a recording with a link from the console */
export async function recHttp(call: (op: string, a: any) => Promise<any>, pidOf: (ticket: string) => Promise<string>, method: string, q: URLSearchParams, body: () => Promise<string>): Promise<{ status: number; body: any }> {
  const no = { status: 404, body: null };
  if (method === 'POST' && q.get('t')) { const pid = await pidOf(q.get('t')!); return pid && await call('solo', { pid, text: await body() }) ? { status: 200, body: true } : no; }
  if (method === 'POST' && q.get('r')) { let f: any = null; try { f = JSON.parse(await body()); } catch { /* did not play back */ } return await call('found', { t: q.get('r'), id: q.get('id'), f }) ? { status: 200, body: true } : no; }
  if (method !== 'GET') return no;
  const r = q.get('w') ? await call('open', { t: q.get('w') }) : q.get('r') ? await call('next', { t: q.get('r'), build: q.get('b') }) : null;
  return r ? { status: 200, body: r } : no;
}
