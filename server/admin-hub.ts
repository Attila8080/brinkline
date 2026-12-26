// What the admin console may do to the accounts. Runs inside the friends hub, next to its database, and is
// reached only from the admin console's own worker (server/admin), which checks who is asking before it calls.
// Everything here works on a player's internal id: names and friend codes can change.
import { Hub, RECOVER_LEN, randomLetters, hashKey } from './friends';
import { SLOTS, ADMIN_SLOT, pidOf, slotOf, slotName } from './fourway';
import { PACKS } from './account';
import { passId } from './ways';
import { R, REC_SIDES, REC_MODES, REC_SIZES, REC_MAPS, WL, EPOCH, sumWL, unpack, tagNorm } from '../src/record';
import { seasonName, SHOWN_AFTER, Role } from '../src/season';

export const DAY = 864e5, KEEP_DAYS = 30, RECOVER_MS = 30 * 60 * 1000;
export type Dump = { v: 1; at: number; tables: Record<string, Record<string, string | number | null>[]> };
export class AdminError extends Error {}
const PASSING = ['tickets', 'linkcodes', 'recover']; // one-use codes: never copied, and emptied by a restore
const KEEPS = ['erased', 'dead']; // what must stay gone: a restore only ever adds to these
const SIGNINS = ['devices', 'passkeys'];
const BLANK = ['clanpts']; // points a player earned for a clan: the row stays for the clan's total, without saying whose it was
const nobody = () => 'gone-' + randomLetters(12);
const no = (msg: string): never => { throw new AdminError(msg); };
const fc = (c: string) => c.slice(0, 3) + '-' + c.slice(3);

export class AdminHub {
  /** the match statistics' own store: view, dump, load */
  stats: (op: 'view' | 'dump' | 'load', a?: unknown) => Promise<any> = async () => null;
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
  softDelete(pid: string) { this.setState(pid, 'deleted', this.hub.now() + KEEP_DAYS * DAY); this.hub.rec('forget', { pid }).catch(() => {}); } // recordings go now, not in 30 days
  tables(): string[] { return this.sql("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map(r => String(r.name)).filter(n => /^[a-z][a-z0-9_]*$/.test(n) && !n.startsWith('sqlite_')); }
  columns(t: string): string[] { return this.sql(`SELECT * FROM pragma_table_info('${t}')`).map(r => String(r.name)); }
  /** gone for good, from every table that has a pid column */
  purge(pid: string) {
    this.hub.rec('forget', { pid }).catch(() => {});
    this.tx(() => {
      this.sql('UPDATE fw SET pid = NULL WHERE pid = ?', pid);
      const who = nobody();
      for (const t of this.tables()) {
        if (t === 'fw' || KEEPS.includes(t) || !this.columns(t).includes('pid')) continue;
        if (BLANK.includes(t)) this.sql(`UPDATE ${t} SET pid = ? WHERE pid = ?`, who, pid); else this.sql(`DELETE FROM ${t} WHERE pid = ?`, pid);
      }
      this.sql('DELETE FROM links WHERE a = ? OR b = ?', pid, pid);
      this.sql('DELETE FROM players WHERE id = ?', pid);
      this.sql('INSERT OR REPLACE INTO erased(pid, at) VALUES (?, ?)', pid, this.hub.now());
    });
  }
  dump(): Dump {
    const tables: Dump['tables'] = {};
    for (const t of this.tables()) if (!PASSING.includes(t)) tables[t] = this.sql(`SELECT * FROM ${t}`).map(r => ({ ...r }));
    return { v: 1, at: this.hub.now(), tables };
  }
  restoreAll(d: Dump) {
    if (d?.v !== 1 || !Array.isArray(d.tables?.players)) no('That backup cannot be read');
    const blank = new Map<unknown, string>();
    // accounts that are still here keep the ways in they have now; an account that was lost gets the ones from the copy, except cancelled ones
    const here = new Map(this.sql('SELECT id, khash FROM players').map(r => [r.id, r.khash as string])), used = new Set(here.values());
    const ways = Object.fromEntries(SIGNINS.map(t => [t, this.sql(`SELECT * FROM ${t}`).map(r => ({ ...r }))]));
    const back = new Set(d.tables.players.map(r => r.id));
    for (const t of KEEPS) for (const r of d.tables[t] || []) { const k = t === 'dead' ? 'h' : 'pid'; this.sql(`INSERT OR IGNORE INTO ${t}(${k}, at) VALUES (?, ?)`, r[k], r.at); }
    const gone = new Set(this.sql('SELECT pid FROM erased').map(r => r.pid));
    this.tx(() => {
      for (const t of this.tables()) {
        if (KEEPS.includes(t)) continue;
        if (!PASSING.includes(t) && !d.tables[t]) continue; // a table newer than the backup keeps what it has
        this.sql(`DELETE FROM ${t}`);
        const cols = this.columns(t);
        for (const r of PASSING.includes(t) ? [] : d.tables[t]) {
          if ((t === 'players' && gone.has(r.id)) || (t === 'links' && (gone.has(r.a) || gone.has(r.b)))) continue;
          const row = { ...r };
          if (gone.has(row.pid)) { if (t === 'fw') row.pid = null; else if (BLANK.includes(t)) row.pid = blank.get(row.pid) || (blank.set(row.pid, nobody()), blank.get(row.pid)!); else continue; }
          if (t === 'players') { const k = here.get(row.id), old = String(row.khash); row.khash = k ?? (used.has(old) || this.hub.ways.deadKey(old) ? this.hub.noKey() : old); }
          if (SIGNINS.includes(t) && (here.has(row.pid) || (t === 'devices' ? this.hub.ways.deadKey(String(row.khash)) : this.hub.ways.deadPasskey(String(row.cid))))) continue;
          const ks = Object.keys(row).filter(k => cols.includes(k));
          this.sql(`INSERT INTO ${t}(${ks.join(', ')}) VALUES (${ks.map(() => '?').join(', ')})`, ...ks.map(k => row[k]));
        }
        for (const row of ways[t] || []) if (back.has(row.pid) && !gone.has(row.pid)) { const ks = Object.keys(row); this.sql(`INSERT OR REPLACE INTO ${t}(${ks.join(', ')}) VALUES (${ks.map(() => '?').join(', ')})`, ...ks.map(k => row[k])); }
      }
    });
    this.hub.acc.fixNames(); // copies from before tags were unique
    for (const c of this.hub.live()) this.hub.drop(c, 'Accounts were restored: connecting again');
  }
}

const RISK = "NOT EXISTS (SELECT 1 FROM passkeys k WHERE k.pid = p.id) AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.pid = p.id)";
const FILTERS: Record<string, string> = { all: "s IS NOT 'deleted'", paid: "s IS NOT 'deleted' AND EXISTS (SELECT 1 FROM grants g WHERE g.pid = p.id AND g.off IS NULL)", disputed: "s IS NOT 'deleted' AND EXISTS (SELECT 1 FROM score WHERE score.pid = p.id AND score.disputes > 0)", never: "s IS NOT 'deleted' AND NOT EXISTS (SELECT 1 FROM rec WHERE rec.pid = p.id) AND NOT EXISTS (SELECT 1 FROM prog WHERE prog.pid = p.id)", risk: `s IS NOT 'deleted' AND ${RISK}`, sus: "s = 'suspended'", deleted: "s = 'deleted'" };
const FROM = 'FROM (SELECT players.*, acct.state AS s, acct.purge_at AS purge_at FROM players LEFT JOIN acct ON acct.pid = players.id) p WHERE ';

const TWO_TEAMS = ['1v1', '2v2', '1v2', '1v3']; // in a free-for-all the others can't all have won
const bySide = (m: Map<number, WL>) => [...m].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ side: REC_SIDES[k], w: v[0], l: v[1] }));
const PACK_NAMES: Record<string, string> = { ashen: 'Ashen expansion', recast: 'Recast expansion', alien: 'Alien expansion', victory: 'Victory Pack' };
const RESULT = ['lost', 'won', 'cancelled'];

/** totals and the last five, newest first, for the console */
function record(h: AdminHub, pid: string) {
  const row = h.sql('SELECT d, bad FROM rec WHERE pid = ?', pid)[0]; if (!row) return null;
  const r = unpack(row.d); if (!r) return { damaged: true, played: [], ai: [], last: [], w: 0, l: 0, hours: 0, best: 0 };
  const [w, l] = sumWL(r.played);
  const named = (p: number) => { const lo = p.toString(16).padStart(7, '0'); return h.sql('SELECT id, name FROM players WHERE id >= ? AND id < ? LIMIT 2', lo, lo + 'g').map(x => x.name as string)[0] || 'an erased player'; };
  return { damaged: !!row.bad, w, l, hours: Math.round(r.secs / 360) / 10, best: r.best, played: bySide(r.played), ai: bySide(r.ai), last: [...r.last].reverse().map(e => ({
    id: e.id, at: EPOCH + e.at * 60000, r: RESULT[e.r], left: e.left, side: REC_SIDES[e.side], foes: REC_SIDES.filter((_, i) => e.foes & (1 << i)),
    mode: REC_MODES[e.mode], size: REC_SIZES[e.size], map: REC_MAPS[e.map] || '', mins: Math.round(e.secs / 60), twoTeams: TWO_TEAMS.includes(REC_SIZES[e.size]),
    others: e.others.map(o => ({ name: named(o.p), foe: o.foe })) })) };
}

/** season points and skill rating, or null before the first counted match */
function points(h: AdminHub, pid: string) {
  const s = h.sql('SELECT hide FROM score WHERE pid = ?', pid)[0]; if (!s) return null;
  const r = h.hub.scores.row(pid);
  return { season: seasonName(r.season), pts: r.pts, rating: r.rating, n: r.n, shown: r.n >= SHOWN_AFTER, disputes: r.disputes, hidden: !!s.hide };
}
function clanOf(h: AdminHub, pid: string) { const m = h.hub.scores.clans.of(pid), c = m && h.hub.scores.clans.get(m.clan); return c ? { id: c.id, name: c.name, tag: c.tag, role: m!.role } : null; }
const theClan = (h: AdminHub, id: unknown) => (Number.isInteger(id) && h.hub.scores.clans.get(id as number)) || no('That clan is not there any more');
const clanLabel = (c: { name: string; tag: string }) => `the clan ${c.name} [${c.tag}]`;
function inClan(h: AdminHub, a: any) { const c = theClan(h, a.id), m = h.hub.scores.clans.members(c.id).find(x => x.pid === a.pid) || no('That player is not in this clan any more'); return { c, m }; }

const OPS: Record<string, (h: AdminHub, a: any) => any> = {
  // ---------- looking ----------
  accounts(h, a) { // whoever signed in last comes first
    const f = Object.prototype.hasOwnProperty.call(FILTERS, a.f) ? a.f : 'all';
    const q = String(a.q || '').slice(0, 40), like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%', code = '%' + (q.toUpperCase().replace(/[^A-Z]/g, '') || '-') + '%';
    const off = Number.isInteger(a.from) && a.from > 0 ? a.from : 0;
    const match = q ? " AND (name LIKE ? ESCAPE '\\' OR code LIKE ?)" : '', bind = q ? [like, code] : [];
    const rows = h.sql(`SELECT id, code, name, created, s, purge_at ${FROM}${FILTERS[f]}${match} ORDER BY seen DESC, name COLLATE NOCASE, id LIMIT 51 OFFSET ?`, ...bind, off);
    const counts: Record<string, number> = {};
    for (const k of Object.keys(FILTERS)) counts[k] = h.sql(`SELECT COUNT(*) AS n ${FROM}${FILTERS[k]}`)[0].n;
    counts.claims = h.sql('SELECT COUNT(*) AS n FROM fwreq')[0].n; counts.reported = h.sql('SELECT COUNT(*) AS n FROM clan WHERE reports > 0')[0].n;
    return { counts, more: rows.length > 50, rows: rows.slice(0, 50).map(r => ({ id: r.id, code: r.code, name: r.name, joined: r.created * DAY, state: r.s || 'active', purgeAt: r.purge_at, on: h.hub.status(r.id).st })) };
  },
  account(h, a) {
    const p = h.who(a.pid), r = h.sql('SELECT created, khash, seen FROM players WHERE id = ?', p.id)[0], ac = h.sql('SELECT state, purge_at FROM acct WHERE pid = ?', p.id)[0];
    const slot = slotOf(h.sql, p.id), fw = slot ? h.sql('SELECT rating, w, l FROM fw WHERE slot = ?', slot)[0] : null;
    return { account: {
      id: p.id, name: p.name, code: p.code, joined: r.created * DAY, state: ac?.state || 'active', purgeAt: ac?.purge_at ?? null, on: h.hub.status(p.id).st, me: h.hub.fwAdmins().includes(p.id),
      friends: h.hub.list(p.id).filter(f => f.rel === 'f').map(f => f.name),
      main: !r.khash.startsWith('out:'),
      devices: h.sql('SELECT khash, dev FROM devices WHERE pid = ?', p.id).map(d => ({ id: d.khash.slice(0, 16), what: d.dev || 'device' })),
      passkeys: h.sql('SELECT cid, created FROM passkeys WHERE pid = ?', p.id).map(k => ({ id: k.cid, at: k.created * DAY })),
      seen: r.seen == null ? null : r.seen * DAY, rec: record(h, p.id), score: points(h, p.id), clan: clanOf(h, p.id),
      packs: PACKS.map(item => { const g = h.hub.acc.packs(p.id).find(x => x.item === item); return { item, name: PACK_NAMES[item] || item, src: g?.src || null, at: g?.at || null }; }),
      fw: fw ? { name: slotName(slot!), rating: Math.round(fw.rating), w: fw.w, l: fw.l } : null,
    } };
  },
  claims(h) {
    return { slots: SLOTS.map(s => { const pid = pidOf(h.sql, s.id), p = pid ? h.hub.player(pid) : null; return { id: s.id, name: s.name, mine: s.id === ADMIN_SLOT, held: p ? h.label(p) : null,
      asks: h.sql('SELECT pid, at FROM fwreq WHERE slot = ? ORDER BY at', s.id).map(r => { const o = h.hub.player(r.pid); return o ? { pid: o.id, who: h.label(o), at: r.at } : null; }).filter(Boolean) }; }) };
  },
  async exportOne(h, a) {
    const p = h.who(a.pid), out: Record<string, unknown> = {};
    for (const t of h.tables()) {
      if (PASSING.includes(t) || t === 'devices') continue;
      const rows = t === 'players' ? h.sql('SELECT id, code, name, created FROM players WHERE id = ?', p.id) : t === 'links' ? h.sql('SELECT * FROM links WHERE a = ?', p.id)
        : h.columns(t).includes('pid') ? h.sql(`SELECT * FROM ${t} WHERE pid = ?`, p.id) : [];
      if (rows.length) out[t] = rows;
    }
    const recs = await h.hub.rec('mine', { pid: p.id, i: 0 }).catch(() => null);
    for (let i = 0; i < (recs?.n || 0); i++) (out.recordings ??= [] as unknown[], out.recordings as unknown[]).push((await h.hub.rec('mine', { pid: p.id, i })).r);
    if (recs) out.recordingAnswer = (await h.hub.rec('state', { pid: p.id })).yes;
    return { note: `Exported the data of ${h.label(p)}`, data: out };
  },
  async stats(h, a) { return { stats: { ...await h.stats('view', a.ver), players: h.hub.acc.players() } }; },
  // match recordings (records.ts): the console sees seat numbers, never who played
  async recs(h) { return { recs: await h.hub.rec('view') }; },
  async recList(h, a) { return await h.hub.rec('list', { from: a.from }); },
  async recWatch(h, a) { const r = await h.hub.rec('watch', { id: a.id }); return r ? { ...r, note: 'Opened a match recording' } : no('That recording is not there any more'); },
  async recRead(h) { const r = await h.hub.rec('reading'); return r ? { ...r, note: 'Read the new match recordings' } : no('There are no new recordings to read'); },
  async recGet(h, a) { const r = await h.hub.rec('one', { id: a.id }); return r ? { ...r, note: 'Downloaded a match recording' } : no('That recording is not there any more'); },
  async recOff(h) { await h.hub.rec('collect', { on: false }); return { note: 'Match data switched off: no recordings and no totals. Recordings are deleted in 30 days' }; },
  async recOn(h) { await h.hub.rec('collect', { on: true }); return { note: 'Match data switched on' }; },
  async recExtend(h) { const v = await h.hub.rec('extend'); return { note: `Recording now stops by itself on ${new Date(v.until - 1).toISOString().slice(0, 10)}` }; },
  async recWipe(h) { const n = await h.hub.rec('wipe'); return { note: `Deleted ${n} match recording${n === 1 ? '' : 's'}` }; },
  async recDrop(h, a) { return await h.hub.rec('drop', { id: a.id }) ? { note: 'Deleted a match recording' } : no('That recording is not there any more'); },
  async dump(h) { return { dump: { ...h.dump(), stats: await h.stats('dump').catch(() => null) } }; }, // accounts are copied even when the statistics can't be
  async due(h) { // nightly: accounts whose 30 days are over
    const due = h.sql("SELECT pid FROM acct WHERE state = 'deleted' AND purge_at <= ?", h.hub.now()).map(r => r.pid as string);
    const names = due.map(d => { const p = h.hub.player(d); return p ? h.label(p) : d; });
    for (const d of due) h.purge(d);
    const unused = h.hub.acc.sweep(); // never used for anything and not seen for 30 days
    return { names, unused, damaged: h.hub.acc.damaged(), recs: await h.hub.rec('night').catch(() => 0) };
  },
  /** nightly: one damaged record put right from a copy. good = false: that copy is no better, try an older one */
  mend(h, a) {
    const p = h.who(a.pid), old = (a.rows?.rec || [])[0]; if (old && (old.bad || !unpack(old.d))) return { good: false };
    const n = h.hub.acc.repair(p.id, a.rows); return { good: true, note: `Repaired the damaged record of ${h.label(p)}${n ? `, with ${n} newer result${n > 1 ? 's' : ''} added` : ''}` };
  },
  names(h) { return { rows: h.sql('SELECT norm FROM heldtag WHERE until IS NULL ORDER BY norm').map(r => r.norm) }; },
  clans(h, a) {
    const q = String(a.q || '').slice(0, 40), like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%', off = Number.isInteger(a.from) && a.from > 0 ? a.from : 0; h.hub.scores.roll();
    const rows = h.sql(`SELECT id, name, tag, reports, CASE WHEN season = ? THEN pts ELSE 0 END AS pts, (SELECT COUNT(*) FROM clanpts WHERE clan = clan.id AND role >= 0) AS n FROM clan
      WHERE ${a.f === 'reported' ? 'reports > 0' : '1'} AND (name LIKE ? ESCAPE '\\' OR tag LIKE ? ESCAPE '\\') ORDER BY reports DESC, name COLLATE NOCASE, id LIMIT 51 OFFSET ?`, h.hub.scores.season, like, like, off);
    const n = h.sql('SELECT COUNT(*) AS n, COALESCE(SUM(reports > 0), 0) AS r FROM clan')[0];
    return { all: n.n, reported: n.r, more: rows.length > 50, rows: rows.slice(0, 50).map(r => ({ ...r })) };
  },
  clan(h, a) {
    const c = theClan(h, a.id), s = h.hub.scores.season, on = c.season === s;
    return { clan: { id: c.id, name: c.name, tag: c.tag, open: !!c.open, made: c.created * DAY, reports: c.reports, season: seasonName(s), pts: on ? c.pts : 0, w: on ? c.w : 0, l: on ? c.l : 0,
      members: h.hub.scores.clans.members(c.id).map(m => ({ pid: m.pid, name: m.name, code: m.code, role: m.role, pts: m.season === s ? m.pts : 0, seen: m.seen == null ? null : m.seen * DAY, state: h.hub.state(m.pid) || 'active' })) } };
  },
  // ---------- changing ----------
  correct(h, a) { // by hand, for matches that are no longer in the last five
    const p = h.who(a.pid), num = (v: unknown, max: number) => (v === undefined ? null : Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? v as number : no(`Use a whole number from 0 to ${max}`));
    const rating = num(a.rating, 4000), pts = num(a.pts, 3400); if (rating === null && pts === null) no('Nothing to change');
    const was = points(h, p.id) || no('They have no counted matches yet');
    h.hub.scores.correct(p.id, rating, pts);
    return { note: `Changed ${h.label(p)}: ${[rating !== null && `skill rating ${was.rating} to ${rating}`, pts !== null && `season points ${was.pts} to ${pts}`].filter(Boolean).join(', ')}` };
  },
  hide(h, a) {
    const p = h.who(a.pid); if (!points(h, p.id)) no('They are not in any table yet');
    h.hub.scores.hide(p.id, a.on === true); return { note: a.on === true ? `Hid ${h.label(p)} from the high score tables` : `Put ${h.label(p)} back in the high score tables` };
  },
  clanOk(h, a) { const c = theClan(h, a.id); h.sql('UPDATE clan SET reports = 0 WHERE id = ?', c.id); return { note: `Kept the name of ${clanLabel(c)} and cleared its reports` }; },
  clanName(h, a) {
    const c = theClan(h, a.id); let name = '', tag = '';
    for (let i = 0; i < 50; i++) { name = 'Clan ' + (1000 + Math.floor(Math.random() * 9000)); tag = 'C' + Math.floor(100 + Math.random() * 900); if (!h.hub.scores.clans.bad(name, tag, c.id)) break; if (i === 49) no('No free name was found: try again'); }
    h.hub.scores.clans.rename(c.id, name, tag); return { note: `Reset the name of ${clanLabel(c)} to ${name} [${tag}]` };
  },
  clanLead(h, a) { const { c, m } = inClan(h, a); if (m.role === Role.leader) no('They lead it already'); if (h.hub.state(m.pid)) no('That account is closed'); h.hub.scores.clans.hand(c.id, m.pid); return { note: `Made ${h.label(m)} the leader of ${clanLabel(c)}` }; },
  clanOut(h, a) { const { c, m } = inClan(h, a); h.hub.scores.clans.leave(c.id, m.pid); return { note: `Took ${h.label(m)} out of ${clanLabel(c)}` }; },
  clanClose(h, a) { const c = theClan(h, a.id); h.hub.scores.clans.disband(c.id); return { note: `Closed ${clanLabel(c)} for good` }; },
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
    h.hub.ways.clear(p.id); h.sql('UPDATE players SET khash = ? WHERE id = ?', h.hub.noKey(), p.id);
    h.kick(p.id, 'Signed out'); return { note: `Signed ${h.label(p)} out everywhere` };
  },
  removeWay(h, a) {
    const p = h.other(a.pid), id = String(a.id || '');
    const way = a.kind === 'main' ? 'main' : a.kind === 'device' && /^[0-9a-f]{16}$/.test(id) ? id : a.kind === 'passkey' && id ? passId(id) : no('Unknown way to sign in');
    h.hub.ways.cancel(p.id, way); h.hub.ways.note(p.id, 'off', 'Attila', '');
    return { note: `Removed ${a.kind === 'passkey' ? 'a passkey' : a.kind === 'main' ? 'the first device and backup code' : 'a device'} from ${h.label(p)}` };
  },
  resetName(h, a) {
    const p = h.other(a.pid); if (slotOf(h.sql, p.id)) no('4-way players keep their profile name');
    if (a.ban === true) { const n = tagNorm(p.name); if (n.startsWith('commander')) no('Names that start with Commander are what a reset gives out: they cannot be banned'); h.hub.acc.blockTag(p.name); }
    const n = h.hub.acc.giveName(p.id, 'Commander ' + (100 + Math.floor(Math.random() * 900))); // they can pick their own again at once
    return { note: `Reset the name of ${h.label(p)} to ${n}${a.ban === true ? ' and banned the old one' : ''}` };
  },
  unban(h, a) { const n = tagNorm(String(a.name || '')); if (!h.sql('SELECT 1 FROM heldtag WHERE norm = ? AND until IS NULL', n).length) no('That name is not banned'); h.hub.acc.unblockTag(n); return { note: `Allowed the name "${n}" again` }; },
  amend(h, a) { // one of the last five, for everyone who played in it
    const p = h.who(a.pid), e = h.hub.acc.rec(p.id)?.last.find(x => x.id === a.id) || no('That match is not in their last five any more');
    const to = a.to === 'won' ? R.win : a.to === 'lost' ? R.loss : a.to === 'cancelled' ? R.none : no('Unknown result');
    if (e.r === to) no('It already says that');
    if (to === R.loss && !TWO_TEAMS.includes(REC_SIZES[e.size])) no('This match had more than two sides: open the account of whoever won and set the win there');
    const n = h.hub.acc.amend(p.id, e.id, to).length;
    return { note: `${to === R.none ? 'Cancelled a match' : `Changed a match to ${RESULT[to]}`} for ${h.label(p)}, played ${new Date(EPOCH + e.at * 60000).toISOString().slice(0, 16).replace('T', ' ')} UTC: ${n} account${n === 1 ? '' : 's'} changed` };
  },
  grant(h, a) {
    const p = h.who(a.pid), item = PACKS.includes(a.item) ? a.item as string : no('Unknown pack');
    if (h.hub.acc.packs(p.id).some(g => g.item === item)) no('They have that already');
    if (h.sql('SELECT 1 FROM grants WHERE pid = ? AND item = ?', p.id, item).length) { h.sql('UPDATE grants SET off = NULL WHERE pid = ? AND item = ?', p.id, item); h.hub.acc.push(p.id); } // taken back earlier: still says how they got it
    else h.hub.acc.grant(p.id, item, 'gift');
    return { note: `Gave ${h.label(p)} the ${PACK_NAMES[item] || item}` };
  },
  revoke(h, a) {
    const p = h.who(a.pid), g = h.hub.acc.packs(p.id).find(x => x.item === a.item) || no('They do not have that');
    if (g.src === 'core') no('The four original players always have everything');
    h.hub.acc.revoke(p.id, g.item); return { note: `Took the ${PACK_NAMES[g.item] || g.item} (${g.src === 'bought' ? 'bought' : 'a gift'}) back from ${h.label(p)}` };
  },
  rollback(h, a) { // one player back to a backup: name, tag, friends, record, missions and packs. Sign-ins stay as they are now.
    const p = h.who(a.pid), d = a.dump as Dump, old = d?.tables?.players?.find(r => r.id === p.id);
    if (!old) no('That backup does not have this account');
    h.tx(() => {
      if (!slotOf(h.sql, p.id)) h.hub.acc.giveName(p.id, String(old!.name));
      const tag = d.tables.tags?.find(r => r.pid === p.id);
      if (tag) { const ks = h.columns('tags').filter(k => k in tag); h.sql(`INSERT OR REPLACE INTO tags(${ks.join(', ')}) VALUES (${ks.map(() => '?').join(', ')})`, ...ks.map(k => tag[k])); }
      h.sql("DELETE FROM links WHERE a = ? OR (b = ? AND s <> 'x')", p.id, p.id); // blocks that others made stay
      for (const l of d.tables.links || []) if ((l.a === p.id || l.b === p.id) && h.hub.player(String(l.a)) && h.hub.player(String(l.b)) && !(l.a !== p.id && l.s === 'x')
        && !(l.a === p.id && h.hub.link(String(l.b), p.id) === 'x')) h.sql('INSERT OR IGNORE INTO links(a, b, s) VALUES (?, ?, ?)', l.a, l.b, l.s);
    });
    const rec = d.tables.rec?.find(r => r.pid === p.id), readable = !!d.tables.rec && !(rec && !unpack(rec.d)); // copies from before records were kept leave today's alone
    const n = readable ? h.hub.acc.repair(p.id, d.tables, a.newer !== false) : 0;
    h.kick(p.id, 'Account restored'); h.refresh(p.id);
    return { note: `Rolled ${h.label(p)} back to the copy of ${new Date(d.at).toISOString().slice(0, 16).replace('T', ' ')} UTC${n ? `, with ${n} newer result${n > 1 ? 's' : ''} added` : ''}${readable ? '' : '. That copy has no readable record, so their results stay as they are now'}` };
  },
  async restoreAll(h, a) { h.restoreAll(a.dump); if (a.dump.stats) await h.stats('load', a.dump.stats).catch(() => {}); return { note: `Restored everyone to the copy of ${new Date(a.dump.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` }; },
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
