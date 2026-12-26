// What the admin console may do to the accounts. Runs inside the friends hub, next to its database, and is
// reached only from the admin console's own worker (server/admin), which checks who is asking before it calls.
// Everything here works on a player's internal id: names and friend codes can change.
import { Hub, KEY_LEN, RECOVER_LEN, randomLetters, hashKey } from './friends';
import { SLOTS, ADMIN_SLOT, pidOf, slotOf, slotName } from './fourway';

export const DAY = 864e5, KEEP_DAYS = 30, RECOVER_MS = 30 * 60 * 1000;
export type Dump = { v: 1; at: number; tables: Record<string, Record<string, string | number | null>[]> };
export class AdminError extends Error {}
const PASSING = ['tickets', 'linkcodes', 'recover']; // one-use codes: never copied, and emptied by a restore
const BLANK = ['clanpts']; // points a player earned for a clan: the row stays for the clan's total, without saying whose it was
const nobody = () => 'gone-' + randomLetters(12);
const no = (msg: string): never => { throw new AdminError(msg); };
const fc = (c: string) => c.slice(0, 3) + '-' + c.slice(3);

export class AdminHub {
  constructor(public hub: Hub, public tx: (f: () => void) => void = f => f()) {}
  get sql() { return this.hub.sql; }

  /** every call answers { ok, note?, ... } or { ok: false, msg }; note is the line for the admin log */
  async run(op: string, args: any): Promise<any> {
    const f = Object.prototype.hasOwnProperty.call(OPS, op) ? OPS[op] : null;
    if (!f) return { ok: false, msg: 'Unknown order' };
    try { return { ok: true, ...(await f(this, args)) }; }
    catch (e) { if (e instanceof AdminError) return { ok: false, msg: e.message }; throw e; }
  }

  who(pid: unknown) { const p = typeof pid === 'string' ? this.hub.player(pid) : null; return p || no('That account is not there any more'); }
  other(pid: unknown) { // orders that would lock the admin out of their own account
    const p = this.who(pid);
    if (this.hub.fwAdmins().includes(p.id)) no('That is your own account: the console will not lock you out of it');
    return p;
  }
  label(p: { name: string; code: string }) { return `${p.name} (${fc(p.code)})`; }
  kick(pid: string, why: string) { for (const c of this.hub.connsOf(pid)) this.hub.drop(c, why); }
  refresh(pid: string) { for (const o of this.hub.related(pid)) this.hub.pushList(o); }
  setState(pid: string, state: 'suspended' | 'deleted', purgeAt: number | null) {
    this.sql('INSERT OR REPLACE INTO acct(pid, state, at, purge_at) VALUES (?, ?, ?, ?)', pid, state, this.hub.now(), purgeAt);
    this.sql('DELETE FROM recover WHERE pid = ?', pid); this.sql('DELETE FROM linkcodes WHERE pid = ?', pid);
    this.kick(pid, 'Account closed'); this.refresh(pid);
  }
  /** hidden at once, erased KEEP_DAYS later: also for a player's own delete */
  softDelete(pid: string) { this.setState(pid, 'deleted', this.hub.now() + KEEP_DAYS * DAY); }
  tables(): string[] { return this.sql("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map(r => String(r.name)).filter(n => /^[a-z][a-z0-9_]*$/.test(n) && !n.startsWith('sqlite_')); }
  columns(t: string): string[] { return this.sql(`SELECT * FROM pragma_table_info('${t}')`).map(r => String(r.name)); }
  /** gone for good, from every table that has a pid column */
  purge(pid: string) {
    this.tx(() => {
      this.sql('UPDATE fw SET pid = NULL WHERE pid = ?', pid);
      const who = nobody();
      for (const t of this.tables()) {
        if (t === 'fw' || t === 'erased' || !this.columns(t).includes('pid')) continue;
        if (BLANK.includes(t)) this.sql(`UPDATE ${t} SET pid = ? WHERE pid = ?`, who, pid); else this.sql(`DELETE FROM ${t} WHERE pid = ?`, pid);
      }
      this.sql('DELETE FROM links WHERE a = ? OR b = ?', pid, pid);
      this.sql('DELETE FROM players WHERE id = ?', pid);
      this.sql('INSERT OR REPLACE INTO erased(pid, at) VALUES (?, ?)', pid, this.hub.now());
    });
  }
  dump(): Dump {
    const tables: Dump['tables'] = {};
    for (const t of this.tables()) if (!PASSING.includes(t) && t !== 'erased') tables[t] = this.sql(`SELECT * FROM ${t}`).map(r => ({ ...r }));
    return { v: 1, at: this.hub.now(), tables };
  }
  restoreAll(d: Dump) {
    if (d?.v !== 1 || !Array.isArray(d.tables?.players)) no('That backup cannot be read');
    const blank = new Map<unknown, string>();
    const gone = new Set(this.sql('SELECT pid FROM erased').map(r => r.pid));
    this.tx(() => {
      for (const t of this.tables()) {
        if (t === 'erased') continue;
        if (!PASSING.includes(t) && !d.tables[t]) continue; // a table newer than the backup keeps what it has
        this.sql(`DELETE FROM ${t}`);
        const cols = this.columns(t);
        for (const r of PASSING.includes(t) ? [] : d.tables[t]) {
          if ((t === 'players' && gone.has(r.id)) || (t === 'links' && (gone.has(r.a) || gone.has(r.b)))) continue;
          const row = { ...r };
          if (gone.has(row.pid)) { if (t === 'fw') row.pid = null; else if (BLANK.includes(t)) row.pid = blank.get(row.pid) || (blank.set(row.pid, nobody()), blank.get(row.pid)!); else continue; }
          const ks = Object.keys(row).filter(k => cols.includes(k));
          this.sql(`INSERT INTO ${t}(${ks.join(', ')}) VALUES (${ks.map(() => '?').join(', ')})`, ...ks.map(k => row[k]));
        }
      }
    });
    for (const c of this.hub.live()) this.hub.drop(c, 'Accounts were restored: connecting again');
  }
}

const RISK = "NOT EXISTS (SELECT 1 FROM passkeys k WHERE k.pid = p.id) AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.pid = p.id)";
const FILTERS: Record<string, string> = { all: "s IS NOT 'deleted'", risk: `s IS NOT 'deleted' AND ${RISK}`, sus: "s = 'suspended'", deleted: "s = 'deleted'" };
const FROM = 'FROM (SELECT players.*, acct.state AS s, acct.purge_at AS purge_at FROM players LEFT JOIN acct ON acct.pid = players.id) p WHERE ';

const OPS: Record<string, (h: AdminHub, a: any) => any> = {
  // ---------- looking ----------
  accounts(h, a) {
    const f = Object.prototype.hasOwnProperty.call(FILTERS, a.f) ? a.f : 'all';
    const q = String(a.q || '').slice(0, 40), like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%', code = '%' + (q.toUpperCase().replace(/[^A-Z]/g, '') || '-') + '%';
    const off = Number.isInteger(a.from) && a.from > 0 ? a.from : 0;
    const match = q ? " AND (name LIKE ? ESCAPE '\\' OR code LIKE ?)" : '', bind = q ? [like, code] : [];
    const rows = h.sql(`SELECT id, code, name, created, s, purge_at ${FROM}${FILTERS[f]}${match} ORDER BY name COLLATE NOCASE, id LIMIT 51 OFFSET ?`, ...bind, off);
    const counts: Record<string, number> = {};
    for (const k of Object.keys(FILTERS)) counts[k] = h.sql(`SELECT COUNT(*) AS n ${FROM}${FILTERS[k]}`)[0].n;
    counts.claims = h.sql('SELECT COUNT(*) AS n FROM fwreq')[0].n;
    return { counts, more: rows.length > 50, rows: rows.slice(0, 50).map(r => ({ id: r.id, code: r.code, name: r.name, joined: r.created * DAY, state: r.s || 'active', purgeAt: r.purge_at, on: h.hub.status(r.id).st })) };
  },
  account(h, a) {
    const p = h.who(a.pid), r = h.sql('SELECT created, khash FROM players WHERE id = ?', p.id)[0], ac = h.sql('SELECT state, purge_at FROM acct WHERE pid = ?', p.id)[0];
    const slot = slotOf(h.sql, p.id), fw = slot ? h.sql('SELECT rating, w, l FROM fw WHERE slot = ?', slot)[0] : null;
    return { account: {
      id: p.id, name: p.name, code: p.code, joined: r.created * DAY, state: ac?.state || 'active', purgeAt: ac?.purge_at ?? null, on: h.hub.status(p.id).st, me: h.hub.fwAdmins().includes(p.id),
      friends: h.hub.list(p.id).filter(f => f.rel === 'f').map(f => f.name),
      main: !r.khash.startsWith('out:'),
      devices: h.sql('SELECT khash FROM devices WHERE pid = ?', p.id).map(d => d.khash.slice(0, 16)),
      passkeys: h.sql('SELECT cid, created FROM passkeys WHERE pid = ?', p.id).map(k => ({ id: k.cid, at: k.created * DAY })),
      fw: fw ? { name: slotName(slot!), rating: Math.round(fw.rating), w: fw.w, l: fw.l } : null,
    } };
  },
  claims(h) {
    return { slots: SLOTS.map(s => { const pid = pidOf(h.sql, s.id), p = pid ? h.hub.player(pid) : null; return { id: s.id, name: s.name, mine: s.id === ADMIN_SLOT, held: p ? h.label(p) : null,
      asks: h.sql('SELECT pid, at FROM fwreq WHERE slot = ? ORDER BY at', s.id).map(r => { const o = h.hub.player(r.pid); return o ? { pid: o.id, who: h.label(o), at: r.at } : null; }).filter(Boolean) }; }) };
  },
  exportOne(h, a) {
    const p = h.who(a.pid), out: Record<string, unknown> = {};
    for (const t of h.tables()) {
      if (PASSING.includes(t) || t === 'devices') continue;
      const rows = t === 'players' ? h.sql('SELECT id, code, name, created FROM players WHERE id = ?', p.id) : t === 'links' ? h.sql('SELECT * FROM links WHERE a = ?', p.id)
        : h.columns(t).includes('pid') ? h.sql(`SELECT * FROM ${t} WHERE pid = ?`, p.id) : [];
      if (rows.length) out[t] = rows;
    }
    return { note: `Exported the data of ${h.label(p)}`, data: out };
  },
  dump(h) { return { dump: h.dump() }; },
  due(h) { // nightly: accounts whose 30 days are over
    const due = h.sql("SELECT pid FROM acct WHERE state = 'deleted' AND purge_at <= ?", h.hub.now()).map(r => r.pid as string);
    const names = due.map(d => { const p = h.hub.player(d); return p ? h.label(p) : d; });
    for (const d of due) h.purge(d);
    return { names };
  },
  // ---------- changing ----------
  async recover(h, a) {
    const p = h.who(a.pid);
    if (h.hub.state(p.id)) no('Lift the suspension or bring the account back first');
    const code = randomLetters(RECOVER_LEN), now = h.hub.now(), chash = await hashKey('recover:' + code);
    h.sql('DELETE FROM recover WHERE pid = ? OR exp < ?', p.id, now); // one live code per account
    h.sql('INSERT INTO recover(chash, pid, exp) VALUES (?, ?, ?)', chash, p.id, now + RECOVER_MS);
    return { note: `Made a recovery code for ${h.label(p)}`, code: code.slice(0, 4) + '-' + code.slice(4), exp: now + RECOVER_MS };
  },
  suspend(h, a) { const p = h.other(a.pid); if (h.hub.state(p.id)) no('That account is already closed'); h.setState(p.id, 'suspended', null); return { note: `Suspended ${h.label(p)}` }; },
  unsuspend(h, a) { const p = h.who(a.pid); if (h.hub.state(p.id) !== 'suspended') no('That account is not suspended'); h.sql('DELETE FROM acct WHERE pid = ?', p.id); return { note: `Lifted the suspension of ${h.label(p)}` }; },
  remove(h, a) { const p = h.other(a.pid); if (h.hub.state(p.id) === 'deleted') no('That account is already deleted'); h.softDelete(p.id); return { note: `Deleted ${h.label(p)}: can be brought back for ${KEEP_DAYS} days` }; },
  bringBack(h, a) { const p = h.who(a.pid); if (h.hub.state(p.id) !== 'deleted') no('That account is not deleted'); h.sql('DELETE FROM acct WHERE pid = ?', p.id); h.refresh(p.id); return { note: `Brought back ${h.label(p)}` }; },
  erase(h, a) { const p = h.other(a.pid); if (h.hub.state(p.id) !== 'deleted') no('Delete the account first'); h.purge(p.id); return { note: `Erased ${h.label(p)} for good` }; },
  signOutAll(h, a) {
    const p = h.other(a.pid);
    h.sql("UPDATE players SET khash = ? WHERE id = ?", 'out:' + randomLetters(KEY_LEN), p.id); // no key can hash to this
    for (const t of ['devices', 'passkeys', 'linkcodes', 'recover', 'tickets']) h.sql(`DELETE FROM ${t} WHERE pid = ?`, p.id);
    h.kick(p.id, 'Signed out'); return { note: `Signed ${h.label(p)} out everywhere` };
  },
  removeWay(h, a) {
    const p = h.other(a.pid), id = String(a.id || '');
    if (a.kind === 'main') h.sql('UPDATE players SET khash = ? WHERE id = ?', 'out:' + randomLetters(KEY_LEN), p.id);
    else if (a.kind === 'device' && /^[0-9a-f]{16}$/.test(id)) h.sql('DELETE FROM devices WHERE pid = ? AND substr(khash, 1, 16) = ?', p.id, id);
    else if (a.kind === 'passkey' && id) h.sql('DELETE FROM passkeys WHERE pid = ? AND cid = ?', p.id, id);
    else no('Unknown way to sign in');
    h.kick(p.id, 'Signed out'); // connections don't say which key they used: the ones still allowed come straight back
    return { note: `Removed ${a.kind === 'passkey' ? 'a passkey' : a.kind === 'main' ? 'the first device and backup code' : 'a device'} from ${h.label(p)}` };
  },
  resetName(h, a) {
    const p = h.other(a.pid); if (slotOf(h.sql, p.id)) no('4-way players keep their profile name');
    let n = ''; do n = 'Commander ' + (100 + Math.floor(Math.random() * 9900)); while (h.sql('SELECT 1 FROM players WHERE name = ?', n).length);
    h.sql('UPDATE players SET name = ? WHERE id = ?', n, p.id);
    h.hub.sendTo(p.id, { k: 'me', code: p.code, name: n }); h.refresh(p.id);
    return { note: `Reset the name of ${h.label(p)} to ${n}` };
  },
  rollback(h, a) { // one player back to a backup: name and friends. Sign-ins stay as they are now.
    const p = h.who(a.pid), d = a.dump as Dump, old = d?.tables?.players?.find(r => r.id === p.id);
    if (!old) no('That backup does not have this account');
    h.tx(() => {
      if (!slotOf(h.sql, p.id)) h.sql('UPDATE players SET name = ? WHERE id = ?', old!.name, p.id);
      h.sql("DELETE FROM links WHERE a = ? OR (b = ? AND s <> 'x')", p.id, p.id); // blocks that others made stay
      for (const l of d.tables.links || []) if ((l.a === p.id || l.b === p.id) && h.hub.player(String(l.a)) && h.hub.player(String(l.b)) && !(l.a !== p.id && l.s === 'x')
        && !(l.a === p.id && h.hub.link(String(l.b), p.id) === 'x')) h.sql('INSERT OR IGNORE INTO links(a, b, s) VALUES (?, ?, ?)', l.a, l.b, l.s);
    });
    h.kick(p.id, 'Account restored'); h.refresh(p.id);
    return { note: `Rolled ${h.label(p)} back to the copy of ${new Date(d.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` };
  },
  restoreAll(h, a) { h.restoreAll(a.dump); return { note: `Restored everyone to the copy of ${new Date(a.dump.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` }; },
  claimYes(h, a) {
    const s = SLOTS.find(x => x.id === a.slot) || no('Unknown profile'), p = h.who(a.pid);
    if (s.id === ADMIN_SLOT || pidOf(h.sql, s.id) || slotOf(h.sql, p.id) || !h.sql('SELECT 1 FROM fwreq WHERE slot = ? AND pid = ?', s.id, p.id).length) no('That claim is not waiting any more');
    h.hub.fwAssign(s.id, p.id); h.hub.pushFw(p.id); return { note: `Approved ${h.label(p)} as ${s.name}` };
  },
  claimNo(h, a) { const s = SLOTS.find(x => x.id === a.slot) || no('Unknown profile'), p = h.who(a.pid); h.sql('DELETE FROM fwreq WHERE slot = ? AND pid = ?', s.id, p.id); h.hub.pushFw(p.id); return { note: `Refused ${h.label(p)} as ${s.name}` }; },
  claimFree(h, a) {
    const s = SLOTS.find(x => x.id === a.slot) || no('Unknown profile'); if (s.id === ADMIN_SLOT) no('You cannot free your own profile');
    const was = pidOf(h.sql, s.id); h.sql('UPDATE fw SET pid = NULL WHERE slot = ?', s.id); if (was) h.hub.pushFw(was); return { note: `Freed the profile ${s.name}` };
  },
};
