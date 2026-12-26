// Lock 2 and everything behind it: the admin passkey, short sessions, the admin log and the nightly backups.
// No Cloudflare in here, so tests can run it. Its database is separate from the accounts it looks after.
//
// Every order that changes something needs a fresh passkey check (Face ID, fingerprint or PIN) made for exactly
// that order: the challenge is stored with a fingerprint of the order and works once, for two minutes.
import { verifyCreate, verifyGet, b64u } from '../passkey';
import type { Sql } from '../friends';

export const IDLE_MS = 15 * 60e3, MAX_MS = 2 * 3600e3, CHAL_MS = 2 * 60e3, ADDKEY_MS = 5 * 60e3, WEEK_MS = 7 * 864e5, KEEP_MS = 30 * 864e5;
const CHUNK = 1_000_000, KEY_TRIES = 5;
const COOKIE = '__Host-admin';
const LOOK = new Set(['accounts', 'account', 'claims', 'names', 'clans', 'clan', 'stats', 'recs', 'recList']);
const LOGGED = new Set(['recWatch', 'recRead', 'recGet']); // looks that open what people did: written in the log
const CHANGE = new Set(['recover', 'suspend', 'unsuspend', 'remove', 'bringBack', 'erase', 'signOutAll', 'removeWay', 'resetName', 'claimYes', 'claimNo', 'claimFree', 'exportOne', 'amend', 'grant', 'revoke', 'unban', 'correct', 'hide', 'clanOk', 'clanName', 'clanLead', 'clanOut', 'clanClose', 'recOff', 'recOn', 'recExtend', 'recWipe', 'recDrop']);
const OWN = new Set(['rollback', 'restoreAll', 'download', 'import', 'addKey', 'dropKey']); // changes handled here, with a passkey check too

export interface Cfg { setupKey: string }
export type HubCall = (op: string, args: any) => Promise<any>;

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const rnd = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return b64u.enc(b); };
export const orderHash = (op: string, args: unknown) => sha('order:' + JSON.stringify([op, args ?? {}]));
async function pipe(b: Uint8Array, t: any) { return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(t)).arrayBuffer()); }
class Refuse extends Error { constructor(msg: string, public status = 400) { super(msg); } }

export function initAdmin(sql: Sql) {
  sql('CREATE TABLE IF NOT EXISTS keys(cid TEXT PRIMARY KEY, jwk TEXT NOT NULL, alg INTEGER NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER)');
  sql('CREATE TABLE IF NOT EXISTS chals(chal TEXT PRIMARY KEY, what TEXT NOT NULL, sess TEXT, exp INTEGER NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS sess(h TEXT PRIMARY KEY, cid TEXT NOT NULL, born INTEGER NOT NULL, seen INTEGER NOT NULL, addkey INTEGER NOT NULL DEFAULT 0)');
  sql('CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS backups(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, why TEXT NOT NULL, n INTEGER NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS chunks(bid INTEGER NOT NULL, i INTEGER NOT NULL, d TEXT NOT NULL, PRIMARY KEY(bid, i))');
  sql('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL)');
}

export class AdminCore {
  constructor(public sql: Sql, public hub: HubCall, public cfg: Cfg, public now = () => Date.now()) {}

  // nothing in this class changes or deletes a log line
  log(who: string, what: string) { this.sql('INSERT INTO log(at, who, what) VALUES (?, ?, ?)', this.now(), who, what.slice(0, 300)); }
  fail(what: string) { // failed tries are logged too, at most 30 an hour so nobody can flood the log
    if (this.sql("SELECT COUNT(*) AS n FROM log WHERE who = '!' AND at > ?", this.now() - 3600e3)[0].n < 30) this.log('!', what);
  }
  meta(k: string): string { return this.sql('SELECT v FROM meta WHERE k = ?', k)[0]?.v || ''; }
  setMeta(k: string, v: string) { this.sql('INSERT OR REPLACE INTO meta(k, v) VALUES (?, ?)', k, v); }
  // The setup key makes one passkey: the first one, or, after both passkeys are lost, one more once the key has been changed in GitHub
  async setupOpen() { return !!this.cfg.setupKey && this.cfg.setupKey.length >= 12 && await sha('setup:' + this.cfg.setupKey) !== this.meta('setup-used'); }

  /** a request that has already passed Cloudflare Access; path is /api/... */
  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (req.method !== 'POST') throw new Refuse('Not found', 404);
      // only this page may call: a form or script on another site cannot send JSON with this Origin
      if (req.headers.get('Origin') !== url.origin || !(req.headers.get('Content-Type') || '').startsWith('application/json')) throw new Refuse('Forbidden', 403);
      const body: any = await req.json().catch(() => { throw new Refuse('Bad request'); });
      if (!body || typeof body !== 'object') throw new Refuse('Bad request');
      const s = await this.session(req);
      switch (url.pathname) {
        case '/api/state': return this.json({ ok: true, in: !!s, setup: await this.setupOpen(), keys: this.sql('SELECT COUNT(*) AS n FROM keys')[0].n });
        case '/api/chal': return this.json(await this.challenge(body, s));
        case '/api/login': return await this.login(body, url.origin);
        case '/api/setup': return await this.setup(body, url.origin);
        case '/api/lock': if (s) this.sql('DELETE FROM sess WHERE h = ?', s.h); return this.json({ ok: true }, this.cookie('', 0));
        case '/api/do': if (!s) throw new Refuse('Locked', 401); return this.json(await this.order(body, s, url.origin));
      }
      throw new Refuse('Not found', 404);
    } catch (e) {
      if (e instanceof Refuse) return this.json({ ok: false, msg: e.message }, undefined, e.status);
      console.error('admin error', (e as Error)?.stack || e);
      return this.json({ ok: false, msg: 'Something went wrong. Nothing was reported as done: check the account and try again' }, undefined, 500);
    }
  }
  json(o: unknown, cookie?: string, status = 200) { const h: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store' }; if (cookie) h['set-cookie'] = cookie; return new Response(JSON.stringify(o), { status, headers: h }); }
  cookie(v: string, age: number) { return `${COOKIE}=${v}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`; }

  async session(req: Request) {
    const m = (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`));
    if (!m) return null;
    const h = await sha('sess:' + m[1]), now = this.now();
    const r = this.sql('SELECT s.h, s.cid, s.born, s.seen, s.addkey, k.label FROM sess s JOIN keys k ON k.cid = s.cid WHERE s.h = ?', h)[0];
    if (!r) return null;
    if (now - r.seen > IDLE_MS || now - r.born > MAX_MS) { this.sql('DELETE FROM sess WHERE h = ?', h); return null; }
    this.sql('UPDATE sess SET seen = ? WHERE h = ?', now, h);
    return r as { h: string; cid: string; addkey: number; label: string };
  }

  async challenge(b: any, s: { h: string; addkey: number } | null) {
    let what = '';
    if (b.for === 'login') what = 'login';
    else if (b.for === 'setup') what = 'setup';
    else if (b.for === 'order' && s) what = await orderHash(String(b.op), b.args);
    else throw new Refuse('Locked', 401);
    const now = this.now(), chal = rnd();
    this.sql('DELETE FROM chals WHERE exp < ?', now);
    if (this.sql('SELECT COUNT(*) AS n FROM chals')[0].n > 200) throw new Refuse('Too many tries: wait two minutes', 429);
    this.sql('INSERT INTO chals(chal, what, sess, exp) VALUES (?, ?, ?, ?)', chal, what, s?.h ?? null, now + CHAL_MS);
    return { ok: true, chal, ids: what === 'setup' && !s ? [] : this.sql('SELECT cid FROM keys').map(k => k.cid) };
  }
  /** the browser says which challenge it signed; it must be one of ours, for this purpose, and unused */
  take(cred: any, what: string, sess: string | null) {
    let chal = '';
    try { chal = String(JSON.parse(new TextDecoder().decode(b64u.dec(String(cred?.clientDataJSON || '')))).challenge); } catch { /* refused below */ }
    const r = this.sql('SELECT what, sess, exp FROM chals WHERE chal = ?', chal)[0];
    this.sql('DELETE FROM chals WHERE chal = ?', chal);
    if (!r || r.exp < this.now() || r.what !== what || (sess !== null && r.sess !== sess)) throw new Refuse('That check has run out: try again', 403);
    return chal;
  }
  async check(cred: any, what: string, sess: string | null, origin: string) {
    const chal = this.take(cred, what, sess);
    const k = this.sql('SELECT cid, jwk, alg, label FROM keys WHERE cid = ?', String(cred?.id || ''))[0];
    if (!k) { this.fail('A passkey that is not an admin passkey was tried'); throw new Refuse('That is not an admin passkey', 403); }
    try { await verifyGet(cred, k, chal, [origin], true); } catch (e) { this.fail('An admin passkey check failed: ' + (e as Error).message); throw new Refuse('The passkey check failed', 403); }
    this.sql('UPDATE keys SET used = ? WHERE cid = ?', this.now(), k.cid);
    return k as { cid: string; label: string };
  }
  async open(cid: string) {
    const t = rnd(), now = this.now();
    this.sql('DELETE FROM sess WHERE seen < ? OR born < ?', now - IDLE_MS, now - MAX_MS);
    this.sql('INSERT INTO sess(h, cid, born, seen) VALUES (?, ?, ?, ?)', await sha('sess:' + t), cid, now, now);
    return this.cookie(t, MAX_MS / 1000);
  }
  async login(b: any, origin: string) {
    const k = await this.check(b.cred, 'login', null, origin);
    this.log(k.label, 'Signed in');
    return this.json({ ok: true }, await this.open(k.cid));
  }
  async setup(b: any, origin: string) { // first passkey, with the setup key
    if (!await this.setupOpen()) throw new Refuse('Setup is closed', 403);
    const now = this.now(), tries = (JSON.parse(this.meta('tries') || '[]') as number[]).filter(t => now - t < 3600e3);
    if (tries.length >= KEY_TRIES) throw new Refuse('Too many wrong setup keys: wait an hour', 429);
    if (await sha('setup:' + String(b.key || '')) !== await sha('setup:' + this.cfg.setupKey)) { // hashes, so timing says nothing
      this.setMeta('tries', JSON.stringify([...tries, now])); this.fail('A wrong setup key was tried'); throw new Refuse('That setup key is wrong', 403);
    }
    const k = await this.saveKey(b, 'setup', null, origin);
    this.setMeta('setup-used', await sha('setup:' + this.cfg.setupKey));
    this.log(k.label, 'Made an admin passkey with the setup key');
    return this.json({ ok: true }, await this.open(k.cid));
  }
  async saveKey(b: any, what: string, sess: string | null, origin: string) {
    const chal = this.take(b.cred, what, sess);
    let r; try { r = await verifyCreate(b.cred, chal, [origin], true); } catch (e) { throw new Refuse('The passkey was not saved: ' + (e as Error).message); }
    const label = String(b.label || '').replace(/[^\p{L}\p{N} .\-']/gu, '').trim().slice(0, 30) || 'Admin passkey';
    this.sql('INSERT OR REPLACE INTO keys(cid, jwk, alg, label, created) VALUES (?, ?, ?, ?, ?)', r.cid, r.jwk, r.alg, label, this.now());
    return { cid: r.cid, label };
  }

  async order(b: any, s: { h: string; cid: string; addkey: number; label: string }, origin: string): Promise<any> {
    const op = String(b.op), a = b.args && typeof b.args === 'object' ? b.args : {};
    if (LOOK.has(op)) return this.hub(op, a);
    if (LOGGED.has(op)) { const r = await this.hub(op, a); if (r.ok) this.log(s.label, r.note); return r; }
    if (op === 'log') { const before = Number.isInteger(a.before) ? a.before : Number.MAX_SAFE_INTEGER; const rows = this.sql('SELECT id, at, who, what FROM log WHERE id < ? ORDER BY id DESC LIMIT 101', before); return { ok: true, more: rows.length > 100, rows: rows.slice(0, 100) }; }
    if (op === 'backups') return { ok: true, rows: this.sql('SELECT id, at, why, n FROM backups ORDER BY id DESC') };
    if (op === 'keys') return { ok: true, rows: this.sql('SELECT cid AS id, label, created, used FROM keys ORDER BY created').map(k => ({ ...k, here: k.id === s.cid })) };
    if (op === 'backupNow') { const n = await this.backup('By hand'); this.log(s.label, `Backed up ${n} accounts`); return { ok: true, note: `Backed up ${n} accounts` }; }
    if (op === 'saveKey') { // the second half of addKey, within five minutes of its passkey check
      if (s.addkey < this.now()) throw new Refuse('Start again: that took too long', 403);
      this.sql('UPDATE sess SET addkey = 0 WHERE h = ?', s.h);
      const k = await this.saveKey(b.key || {}, await orderHash('saveKey', {}), s.h, origin); this.log(s.label, `Added the admin passkey "${k.label}"`); return { ok: true, note: 'Passkey added' };
    }
    if (!CHANGE.has(op) && !OWN.has(op)) throw new Refuse('Unknown order');
    await this.check(b.cred, await orderHash(op, b.args), s.h, origin); // Face ID, for exactly this order
    if (CHANGE.has(op)) {
      const r = await this.hub(op, a);
      this.log(s.label, r.ok ? r.note : `Not done (${op}): ${r.msg}`);
      return r;
    }
    switch (op) {
      case 'addKey': this.sql('UPDATE sess SET addkey = ? WHERE h = ?', this.now() + ADDKEY_MS, s.h); return { ok: true };
      case 'dropKey': {
        const k = this.sql('SELECT cid, label FROM keys WHERE cid = ?', String(a.id))[0]; if (!k) throw new Refuse('That passkey is not there');
        if (this.sql('SELECT COUNT(*) AS n FROM keys')[0].n < 2) throw new Refuse('That is the only admin passkey: add another first');
        this.sql('DELETE FROM keys WHERE cid = ?', k.cid); this.sql('DELETE FROM sess WHERE cid = ?', k.cid);
        this.log(s.label, `Removed the admin passkey "${k.label}"`); return { ok: true, note: 'Passkey removed' };
      }
      case 'download': { const dump = await this.read(a.id); this.log(s.label, 'Downloaded a locked copy of a backup'); return { ok: true, dump }; }
      case 'import': { // the text of a dump this console made (the page has already unlocked the file)
        let d: any; try { d = JSON.parse(String(a.text)); } catch { /* refused below */ }
        if (d?.v !== 1 || !Number.isFinite(d.at) || !Array.isArray(d.tables?.players)) throw new Refuse('That file is not a Brinkline backup');
        await this.keep(d, 'From a file'); this.log(s.label, 'Added a backup from a file'); return { ok: true, note: 'The backup from your file is in the list: you can restore from it now' };
      }
      case 'rollback': case 'restoreAll': {
        const dump = await this.read(a.id);
        await this.backup(op === 'restoreAll' ? 'Before restoring everyone' : 'Before a roll back'); // so it can be undone
        const r = await this.hub(op, { ...a, dump }); this.log(s.label, r.ok ? r.note : `Not done (${op}): ${r.msg}`); return r;
      }
    }
    throw new Refuse('Unknown order');
  }

  // ---------- backups: a compressed copy of every account, in this database, apart from the live one ----------
  async backup(why: string) { const r = await this.hub('dump', {}); if (!r.ok) throw new Error('backup: ' + r.msg); return this.keep(r.dump, why); }
  async keep(dump: any, why: string): Promise<number> {
    const text = b64u.enc(await pipe(new TextEncoder().encode(JSON.stringify(dump)), new CompressionStream('gzip')));
    const n = dump.tables.players.length;
    const id = this.sql('INSERT INTO backups(at, why, n) VALUES (?, ?, ?) RETURNING id', dump.at, why, n)[0].id;
    for (let i = 0; i * CHUNK < text.length; i++) this.sql('INSERT INTO chunks(bid, i, d) VALUES (?, ?, ?)', id, i, text.slice(i * CHUNK, (i + 1) * CHUNK));
    return n;
  }
  async read(id: unknown) {
    const parts = this.sql('SELECT d FROM chunks WHERE bid = ? ORDER BY i', Number(id)); if (!parts.length) throw new Refuse('That backup is not there any more');
    return JSON.parse(new TextDecoder().decode(await pipe(b64u.dec(parts.map(p => p.d).join('')), new DecompressionStream('gzip'))));
  }
  /** storage stays small: every copy for a week, then the newest one of each week, and nothing after 30 days */
  thin() {
    const now = this.now(), weeks = new Set<number>();
    for (const b of this.sql('SELECT id, at FROM backups ORDER BY at DESC, id DESC')) {
      const week = Math.floor(b.at / (7 * 864e5));
      if (now - b.at <= WEEK_MS) continue;
      if (now - b.at <= KEEP_MS && !weeks.has(week)) { weeks.add(week); continue; }
      this.sql('DELETE FROM chunks WHERE bid = ?', b.id); this.sql('DELETE FROM backups WHERE id = ?', b.id);
    }
  }
  /** a record that fails its checksum goes back to the newest good copy, plus the results since */
  async mend(pid: string) {
    for (const b of this.sql('SELECT id FROM backups ORDER BY at DESC, id DESC')) {
      const t = (await this.read(b.id)).tables; if (!t.rec) continue; // from before records were kept
      const rows = Object.fromEntries(['rec', 'prog', 'grants'].map(k => [k, (t[k] || []).filter((r: any) => r.pid === pid)]));
      const r = await this.hub('mend', { pid, rows });
      if (r.ok && r.good) return this.log('Nightly', r.note);
      if (!r.ok) break;
    }
    this.log('Nightly', `A damaged record could not be repaired: account ${pid}`);
  }
  /** every night: erase accounts whose 30 days are over, copy the rest, thin out the old copies */
  async nightly() {
    const due = await this.hub('due', {});
    if (!due.ok) throw new Error('nightly: ' + due.msg);
    for (const n of due.names) this.log('Nightly', `Erased ${n} for good: 30 days after it was deleted`);
    if (due.unused.length) this.log('Nightly', `Erased ${due.unused.length} account${due.unused.length > 1 ? 's' : ''} never used and not seen for 30 days: ${due.unused.slice(0, 5).join(', ')}${due.unused.length > 5 ? '…' : ''}`);
    if (due.recs) this.log('Nightly', `Deleted ${due.recs} match recording${due.recs > 1 ? 's' : ''} whose time was up`);
    for (const pid of due.damaged.slice(0, 50)) await this.mend(pid); // before the copy, so damage never pushes the good copies out
    const n = await this.backup('Nightly');
    this.thin();
    this.log('Nightly', `Backed up ${n} accounts`);
  }
}
