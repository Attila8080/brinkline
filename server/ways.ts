// Ways into an account: the first browser ("main"), devices signed in since, and passkeys.
//
// Two rules protect an account from someone who got hold of one of its devices:
//  1. A change to the ways in needs a fresh passkey check (Face ID, fingerprint or PIN) once the account has a
//     passkey that is a week old. Accounts without one can't be checked, so rule 2 and the notices protect them.
//  2. A way in that is less than a week old can't remove an older one or close the account.
// The other devices are told about each new way in, and the last few changes are kept for the account page.
//
// Cancelled ways in are remembered (part of a hash, no account), so a restored backup never lets one back in.

import type { Hub, HubConn, Sql } from './friends';

export const MIN = 60e3, SETTLE = 7 * 24 * 60, CHECK_MS = 5 * MIN, LOG_KEEP = 8, DEAD_DAYS = 365;
/** what changed: joined with a code, opened with the backup code, recovered with a code from the admin, passkey saved, something removed, everything else signed out */
export type What = 'join' | 'back' | 'code' | 'key' | 'off' | 'out';
export interface Sign { at: number; what: What; dev: string; way: string }
export const wayId = (khash: string) => khash.slice(0, 16);
export const passId = (cid: string) => cid.slice(0, 32);

export function initWays(sql: Sql) {
  // at: minute it was added; none = from before this was kept, so old
  for (const t of ['devices', 'passkeys']) if (!sql(`SELECT * FROM pragma_table_info('${t}')`).some(r => r.name === 'at')) sql(`ALTER TABLE ${t} ADD COLUMN at INTEGER`);
  sql('CREATE TABLE IF NOT EXISTS signlog(pid TEXT PRIMARY KEY, d TEXT NOT NULL) WITHOUT ROWID');
  sql('CREATE TABLE IF NOT EXISTS dead(h TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID');
}

export class Ways {
  constructor(private hub: Hub) {}
  private get sql() { return this.hub.sql; }
  get min() { return Math.floor(this.hub.now() / MIN); }
  private get settled() { return this.min - SETTLE; }

  // ---------- cancelled for good ----------
  private bury(h: string) { this.sql('INSERT OR REPLACE INTO dead(h, at) VALUES (?, ?)', h, Math.floor(this.hub.now() / 864e5)); }
  buryKey(khash: string) { if (!khash.startsWith('out:')) this.bury(khash.slice(0, 32)); }
  buryPasskey(cid: string) { this.bury('p' + passId(cid)); }
  deadKey(khash: string) { return this.sql('SELECT 1 FROM dead WHERE h = ?', khash.slice(0, 32)).length > 0; }
  deadPasskey(cid: string) { return this.sql('SELECT 1 FROM dead WHERE h = ?', 'p' + passId(cid)).length > 0; }
  sweep() { this.sql('DELETE FROM dead WHERE at < ?', Math.floor(this.hub.now() / 864e5) - DEAD_DAYS); }

  // ---------- who may do what ----------
  /** the minute this connection's own way in was added, or the passkey it has just used if that is older */
  private power(c: HubConn): number {
    const a = c.att()!, dv = a.way === 'main' ? null : this.sql('SELECT at FROM devices WHERE pid = ? AND substr(khash, 1, 16) = ?', a.pid, a.way || '')[0];
    const own = a.way === 'main' ? 0 : dv ? dv.at || 0 : this.min;
    return this.fresh(c) ? Math.min(own, a.ok!.at) : own;
  }
  private fresh(c: HubConn) { const a = c.att()!; return !!a.ok && this.hub.now() - a.ok.t < CHECK_MS && this.sql('SELECT 1 FROM passkeys WHERE pid = ? AND substr(cid, 1, 32) = ?', a.pid, a.ok.id).length > 0; }
  /** a passkey check has to come first */
  needsCheck(c: HubConn) { return !this.fresh(c) && this.sql('SELECT 1 FROM passkeys WHERE pid = ? AND COALESCE(at, 0) <= ? LIMIT 1', c.att()!.pid, this.settled).length > 0; }
  /** may this connection remove something added at that minute? */
  private outranks(c: HubConn, at: number) { const p = this.power(c); return p <= this.settled || p <= at; }
  /** may it sign everything else out, or close the account? */
  boss(c: HubConn) {
    const a = c.att()!, others = this.list(a.pid).filter(w => w.id !== a.way && !(w.kind === 'passkey' && this.fresh(c) && w.id === a.ok!.id));
    return others.every(w => this.outranks(c, w.min));
  }

  // ---------- the list ----------
  list(pid: string): { id: string; kind: 'main' | 'device' | 'passkey'; dev: string; min: number }[] {
    const main = !String(this.sql('SELECT khash FROM players WHERE id = ?', pid)[0]?.khash || 'out:').startsWith('out:');
    return [...(main ? [{ id: 'main', kind: 'main' as const, dev: '', min: 0 }] : []),
      ...this.sql('SELECT khash, dev, at FROM devices WHERE pid = ? ORDER BY at', pid).map(d => ({ id: wayId(d.khash), kind: 'device' as const, dev: d.dev || 'device', min: d.at || 0 })),
      ...this.sql('SELECT cid, at FROM passkeys WHERE pid = ? ORDER BY at', pid).map(k => ({ id: passId(k.cid), kind: 'passkey' as const, dev: '', min: k.at || 0 }))];
  }
  /** for the account page */
  view(pid: string) { return this.list(pid).map(w => ({ id: w.id, kind: w.kind, dev: w.dev, at: w.min * MIN })); }

  // ---------- changes ----------
  /** remove one way in; returns why not, or '' */
  remove(c: HubConn, id: string): string {
    const a = c.att()!, w = this.list(a.pid).find(x => x.id === id);
    if (!w) return 'That is not there any more';
    if (w.id === a.way) return 'That is this device: use another one to sign it out';
    if (!this.outranks(c, w.min)) return 'This device joined less than a week ago, so it can’t remove an older one. Use an older device, or ask Attila';
    this.cancel(a.pid, w.id); this.note(a.pid, 'off', a.dev || 'device', a.way || ''); return '';
  }
  /** cancel one way in and end the connections that used it */
  cancel(pid: string, id: string) {
    if (id === 'main') { this.buryKey(this.sql('SELECT khash FROM players WHERE id = ?', pid)[0]?.khash || 'out:'); this.sql('UPDATE players SET khash = ? WHERE id = ?', this.hub.noKey(), pid); }
    for (const d of this.sql('SELECT khash FROM devices WHERE pid = ? AND substr(khash, 1, 16) = ?', pid, id)) { this.buryKey(d.khash); this.sql('DELETE FROM devices WHERE khash = ?', d.khash); }
    for (const k of this.sql('SELECT cid FROM passkeys WHERE pid = ? AND substr(cid, 1, 32) = ?', pid, id)) { this.buryPasskey(k.cid); this.sql('DELETE FROM passkeys WHERE cid = ?', k.cid); }
    this.sql('DELETE FROM linkcodes WHERE pid = ?', pid);
    this.end(pid, x => x.att()?.way === id);
  }
  private end(pid: string, which: (c: HubConn) => boolean) {
    for (const x of this.hub.connsOf(pid)) if (which(x)) { try { x.send(JSON.stringify({ k: 'signedout' })); } catch { /* gone */ } this.hub.drop(x, 'Signed out from another device'); }
  }
  /** every way in goes, except the passkey with this id. The caller gives the account a new main key, or none */
  clear(pid: string, keep = '') {
    this.buryKey(this.sql('SELECT khash FROM players WHERE id = ?', pid)[0]?.khash || 'out:');
    for (const d of this.sql('SELECT khash FROM devices WHERE pid = ?', pid)) this.buryKey(d.khash);
    for (const k of this.sql('SELECT cid FROM passkeys WHERE pid = ?', pid)) if (passId(k.cid) !== keep) { this.buryPasskey(k.cid); this.sql('DELETE FROM passkeys WHERE cid = ?', k.cid); }
    for (const t of ['devices', 'linkcodes', 'recover', 'tickets']) this.sql(`DELETE FROM ${t} WHERE pid = ?`, pid);
  }
  /** "Sign out other devices": this one stays, with the new key it brings, and the passkey it has just used */
  signOutOthers(c: HubConn, khash: string) {
    const a = c.att()!; this.clear(a.pid, this.fresh(c) ? a.ok!.id : '');
    this.sql('UPDATE players SET khash = ? WHERE id = ?', khash, a.pid);
    c.setAtt({ ...a, way: 'main' }); this.end(a.pid, x => x.raw !== c.raw);
    this.note(a.pid, 'out', a.dev || 'device', 'main');
  }

  // ---------- telling the player ----------
  log(pid: string): Sign[] {
    return String(this.sql('SELECT d FROM signlog WHERE pid = ?', pid)[0]?.d || '').split(';').filter(Boolean).map(s => { const [t, what, dev, way] = s.split(','); return { at: parseInt(t, 36) * MIN, what: what as What, dev, way }; });
  }
  /** keep a change, and tell every other device that is connected. way: the device that did it, or that joined */
  note(pid: string, what: What, dev: string, way: string) {
    const line = [this.min.toString(36), what, dev, way].join(','), had = String(this.sql('SELECT d FROM signlog WHERE pid = ?', pid)[0]?.d || '');
    this.sql('INSERT OR REPLACE INTO signlog(pid, d) VALUES (?, ?)', pid, [...had.split(';').filter(Boolean), line].slice(-LOG_KEEP).join(';'));
    for (const c of this.hub.connsOf(pid)) this.tell(c);
    this.hub.acc.push(pid);
  }
  /** a connection's own id, and the last changes */
  tell(c: HubConn) { const a = c.att(); if (a) try { c.send(JSON.stringify({ k: 'signs', way: a.way, l: this.log(a.pid) })); } catch { /* gone */ } }
}
