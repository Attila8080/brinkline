// Player accounts on the hub: wins and losses, campaign progress, packs and unique gamer tags.
//
// Storage is kept as small as it can be. No match is ever stored: each player has one short line with running
// totals, their last five online results and a checksum (src/record.ts). Rows are only made when there is
// something to keep, and accounts that were never used are erased after 30 days (sweep).
//
// Tables with a pid column belong to that one player and go when the account is erased. heldtag has none on
// purpose: a tag the admin blocked stays blocked.

import type { Hub, Sql } from './friends';
import { SLOTS, slotOf, slotName } from './fourway';
import { matchDeltas, Known } from './stats';
import type { Delta } from '../src/stats';
import { Rec, Result, R, emptyRec, pack, unpack, addResult, addAi, amend, replay, minutesNow, idPrefix, tagOk, tagNorm, readMissions, writeMissions, mergeMissions, sumWL, REC_SIDES, REC_MODES, REC_SIZES, REC_MAPS } from '../src/record';

export const EMPTY_DAYS = 30, TAG_DAYS = 30, LEAVE_MS = 3 * 60 * 1000; // leaving a match in its first 3 minutes costs nothing
export const PACKS = ['ashen', 'recast', 'alien', 'victory'];
const DAY = 864e5;

export function initAccount(sql: Sql, now: number) {
  sql('CREATE TABLE IF NOT EXISTS rec(pid TEXT PRIMARY KEY, d TEXT NOT NULL, bad INTEGER) WITHOUT ROWID'); // bad = 1: started again because the line was damaged, repair() puts it right
  sql('CREATE TABLE IF NOT EXISTS prog(pid TEXT PRIMARY KEY, d TEXT NOT NULL) WITHOUT ROWID');
  // src: bought, gift or core (the four original players). ref: order number. off: day it was taken back
  sql('CREATE TABLE IF NOT EXISTS grants(pid TEXT NOT NULL, item TEXT NOT NULL, src TEXT NOT NULL, at INTEGER NOT NULL, ref TEXT, off INTEGER, PRIMARY KEY(pid, item)) WITHOUT ROWID');
  // tags nobody can take for now: given up by their owner (until = day it is free again) or blocked by the admin (until = NULL)
  sql('CREATE TABLE IF NOT EXISTS heldtag(norm TEXT PRIMARY KEY, owner TEXT, until INTEGER) WITHOUT ROWID');
  const cols = sql("SELECT * FROM pragma_table_info('players')").map(r => r.name);
  // norm: the tag as it is compared. named: day the player last chose it (0 = never). seen: day of the last sign-in
  const fresh = !cols.includes('seen');
  for (const c of ['norm TEXT', 'named INTEGER', 'seen INTEGER']) if (!cols.includes(c.split(' ')[0])) sql(`ALTER TABLE players ADD COLUMN ${c}`);
  if (fresh) sql('UPDATE players SET seen = ?', Math.floor(now / DAY)); // accounts from before this: their 30 days start now
  sql('CREATE UNIQUE INDEX IF NOT EXISTS players_norm ON players(norm)');
}

/** one person in a finished match, as the room saw it */
export interface Seat { fc: string; side: string; team: number; foes: string[]; r: R; left: boolean; place: number; score: number; kills: number; lost: number; masts: number; caps: number; powers: number; grade: number; apm: number;
  // for the match statistics only (stats.ts). seat: starting place. skip: this player switched counting off. dev: 0 = not told, else 1 + ST_DEVICES. units, used: lists as in src/stats.ts
  seat: number; skip: boolean; dev: number; units: number[]; used: number[] }
export interface MatchOver { id: number; secs: number; mode: string; size: string; map: string; versus: boolean; bots: boolean; seats: Seat[] } // versus: people against people. bots: a computer player took part too
/** what season scoring is told about a match, once, in the same transaction as the totals */
export interface Scored { id: number; at: number; mode: string; size: string; secs: number; players: { pid: string; side: string; team: number; won: boolean; place: number; score: number; left: boolean }[] }

export class Accounts {
  /** season scoring: returns the small numbers to remember per player (kept in their last five) */
  onMatch: (m: Scored) => Map<string, number[]> | void = () => {};
  onDispute: (pids: string[]) => void = () => {};
  /** a result in someone's last five is about to be changed: x are the numbers onMatch gave, and may be changed here */
  onAmend: (pid: string, rec: Rec, id: number, now: R) => void = () => {};
  /** a player's totals were kept */
  onSaved: (pid: string, rec: Rec) => void = () => {};
  /** match statistics: numbers to add to the totals, with nothing about who played */
  onStats: (d: Delta[]) => void = () => {};
  tx: (f: () => void) => void = f => f();
  constructor(public hub: Hub) {}
  get sql() { return this.hub.sql; }
  get day() { return Math.floor(this.hub.now() / DAY); }

  // ---------- gamer tags ----------
  /** why this player can't have that tag, or '' */
  taken(tag: string, pid: string): string {
    const n = tagNorm(tag);
    if (SLOTS.some(s => tagNorm(s.name) === n && slotOf(this.sql, pid) !== s.id)) return 'That gamer tag is reserved';
    if (this.sql('SELECT 1 FROM players WHERE norm = ? AND id <> ?', n, pid).length) return 'That gamer tag is taken';
    const h = this.sql('SELECT owner, until FROM heldtag WHERE norm = ?', n)[0];
    if (h && h.until === null) return 'That gamer tag is not allowed';
    if (h && h.until > this.day && h.owner !== pid) return 'That gamer tag was given up a short while ago: try again later';
    return '';
  }
  /** a free tag as close as possible to the wanted one */
  freeTag(want: string, pid: string): string {
    const base = want.normalize('NFKD').replace(/[^A-Za-z0-9 _-]/g, '').replace(/ +/g, ' ').trim().slice(0, 16).trim();
    if (tagOk(base) && !this.taken(base, pid)) return base;
    const stem = tagNorm(base).length >= 3 ? base.replace(/ \d+$/, '').slice(0, 11).trim() : 'Commander';
    for (let i = 0; ; i++) { const t = `${stem} ${10 + Math.floor(Math.random() * (i < 20 ? 990 : 9990))}`; if (tagOk(t) && !this.taken(t, pid)) return t; }
  }
  private put(pid: string, name: string, named: number) {
    this.sql('UPDATE players SET name = ?, norm = ?, named = ? WHERE id = ?', name, tagNorm(name), named, pid);
    this.sql('DELETE FROM heldtag WHERE norm = ? AND until IS NOT NULL', tagNorm(name));
  }
  /** set a name for someone (4-way profile, admin): no waiting time, and they may pick their own straight after. Returns the name they got */
  giveName(pid: string, name: string): string {
    const slot = slotOf(this.sql, pid);
    if (slot) { // the profile's own name, whoever has it now
      name = slotName(slot);
      for (const o of this.sql('SELECT id, name FROM players WHERE norm = ? AND id <> ?', tagNorm(name), pid)) { this.sql('UPDATE players SET norm = NULL WHERE id = ?', o.id); const t = this.freeTag(o.name, o.id); this.put(o.id, t, 0); this.tell(o.id); }
    } else name = this.freeTag(name, pid);
    this.put(pid, name, 0); this.tell(pid);
    return name;
  }
  /** nobody may use this tag again, unless unblocked */
  blockTag(tag: string) { this.sql('INSERT OR REPLACE INTO heldtag(norm, owner, until) VALUES (?, NULL, NULL)', tagNorm(tag)); }
  unblockTag(tag: string) { this.sql('DELETE FROM heldtag WHERE norm = ?', tagNorm(tag)); }
  /** the player picks their own tag; returns why not, or '' */
  rename(pid: string, tag: string): string {
    const p = this.sql('SELECT name, norm, named FROM players WHERE id = ?', pid)[0]; if (!p) return 'Unknown player';
    if (slotOf(this.sql, pid)) return '4-way players keep their profile name';
    tag = tag.replace(/ +/g, ' ').trim();
    if (tag === p.name) return '';
    if (!tagOk(tag)) return 'A gamer tag has 3 to 16 letters, numbers, spaces, - or _';
    const same = tagNorm(tag) === p.norm; // only capitals or spaces changed: always fine
    const wait = (p.named || 0) + TAG_DAYS - this.day;
    if (!same && p.named && wait > 0) return `You can change your gamer tag again in ${wait} day${wait > 1 ? 's' : ''}`;
    const no = this.taken(tag, pid); if (no) return no;
    if (!same && p.named && p.norm) this.sql('INSERT OR REPLACE INTO heldtag(norm, owner, until) VALUES (?, ?, ?)', p.norm, pid, this.day + TAG_DAYS);
    this.put(pid, tag, same ? p.named || 0 : this.day); this.tell(pid);
    return '';
  }
  tell(pid: string) {
    const p = this.hub.player(pid); if (!p) return;
    this.hub.sendTo(pid, this.hub.meMsg(p)); for (const o of this.hub.related(pid)) this.hub.pushList(o);
  }
  /** accounts from before tags were unique, or from an older backup: the oldest keeps the name, the others get a number */
  fixNames() {
    for (const p of this.sql('SELECT id, name FROM players WHERE norm IS NULL ORDER BY created, rowid')) {
      const ok = tagOk(p.name) && !this.sql('SELECT 1 FROM players WHERE norm = ?', tagNorm(p.name)).length;
      this.put(p.id, ok ? p.name : this.freeTag(p.name, p.id), 0); this.sql('UPDATE players SET seen = ? WHERE id = ? AND seen IS NULL', this.day, p.id);
    }
  }

  // ---------- wins, losses and totals ----------
  /** matches counted so far, online and against the computer */
  matches(pid: string): number { const r = this.rec(pid); return r ? [...sumWL(r.played), ...sumWL(r.ai)].reduce((a, b) => a + b, 0) : 0; }
  /** how many accounts have played each side online: one keen player can tilt the totals */
  players(): Record<string, number> {
    const n: Record<string, number> = {}; if (this.sql('SELECT COUNT(*) AS n FROM rec')[0].n > 20000) return n; // too many to read at once, and by then no one player matters
    for (const row of this.sql('SELECT d FROM rec')) for (const k of unpack(row.d)?.played.keys() || []) n[REC_SIDES[k]] = (n[REC_SIDES[k]] || 0) + 1;
    return n;
  }
  rec(pid: string): Rec | null { const r = this.sql('SELECT d FROM rec WHERE pid = ?', pid)[0]; return r ? unpack(r.d) : null; }
  private save(pid: string, r: Rec, bad: number | null = this.sql('SELECT bad FROM rec WHERE pid = ?', pid)[0]?.bad ?? null) { this.sql('INSERT OR REPLACE INTO rec(pid, d, bad) VALUES (?, ?, ?)', pid, pack(r), bad); }
  /** the record to add to. A damaged line starts again from nothing and is marked, so repair() can add these results to a good copy */
  private open(pid: string): { r: Rec; bad: number | null } {
    const row = this.sql('SELECT d, bad FROM rec WHERE pid = ?', pid)[0]; if (!row) return { r: emptyRec(), bad: null };
    const r = unpack(row.d); return r ? { r, bad: row.bad } : { r: emptyRec(), bad: 1 };
  }
  /** a finished match from a room. Guests are left out */
  finish(m: MatchOver) {
    const who = m.seats.map(s => ({ s, pid: s.fc ? this.hub.byCode(s.fc)?.id || '' : '' })).filter(x => x.pid);
    if (!who.length || new Set(who.map(x => x.pid)).size !== who.length) return;
    let stats: Delta[] = [];
    const at = minutesNow(this.hub.now()), idx = (l: string[], v: string) => Math.max(0, l.indexOf(v));
    this.tx(() => {
      if (!m.versus) { for (const { s, pid } of who) if (s.r !== R.none) this.ai(pid, m.id, s.side, s.r === R.win, m.secs); return; }
      const fresh = who.filter(x => !this.rec(x.pid)?.last.some(l => l.id === m.id)), counted = fresh.filter(x => x.s.r !== R.none);
      if (fresh.length) { // before anything is counted: the ratings as they were when they played
        const known = new Map<number, Known>(); for (const { s, pid } of who) if (!s.skip) known.set(s.seat, { rating: this.hub.scores.row(pid).rating, matches: this.matches(pid) });
        stats = matchDeltas(m, known);
      }
      if (fresh.length && !counted.length) this.onDispute(fresh.map(x => x.pid));
      const x = (counted.length && this.onMatch({ id: m.id, at: this.hub.now(), mode: m.mode, size: m.size, secs: m.secs, players: counted.map(({ s, pid }) => ({ pid, side: s.side, team: s.team, won: s.r === R.win, place: s.place, score: s.score, left: s.left })) })) || new Map<string, number[]>();
      for (const { s, pid } of fresh) {
        const { r, bad } = this.open(pid);
        addResult(r, {
          id: m.id, at, r: s.r, left: s.left, side: idx(REC_SIDES, s.side), foes: s.foes.reduce((a, f) => a | (1 << idx(REC_SIDES, f)), 0),
          mode: idx(REC_MODES, m.mode), size: idx(REC_SIZES, m.size), map: idx(REC_MAPS, m.map), secs: m.secs, grade: s.grade, apm: s.apm, place: s.place,
          kills: s.kills, lost: s.lost, masts: s.masts, caps: s.caps, powers: s.powers, streak: 0, best: 0,
          others: who.filter(o => o.pid !== pid).map(o => ({ p: idPrefix(o.pid), foe: o.s.team !== s.team })), x: x.get(pid) || [],
        });
        this.save(pid, r, bad); this.onSaved(pid, r);
      }
    });
    if (stats.length) this.onStats(stats);
    for (const x of who) this.push(x.pid);
  }
  /** a match against the computer: counted apart, with no last-five entry. false = counted already */
  ai(pid: string, id: number, side: string, won: boolean, secs: number): boolean {
    if (!REC_SIDES.includes(side)) return false;
    const { r, bad } = this.open(pid);
    if (!addAi(r, id, REC_SIDES.indexOf(side), won, secs)) return false;
    this.save(pid, r, bad); return true;
  }
  /** correct or cancel (R.none) one of a player's last five results, for everyone who played in it. Returns the accounts it changed */
  amend(pid: string, id: number, to: R): string[] {
    const mine = this.rec(pid)?.last.find(e => e.id === id); if (!mine) return [];
    const all = [pid], done: string[] = [];
    for (const o of mine.others) { // accounts are remembered by the start of their id; the match id settles which one
      const lo = o.p.toString(16).padStart(7, '0');
      for (const p of this.sql('SELECT id FROM players WHERE id >= ? AND id < ?', lo, lo + 'g')) if (this.rec(p.id)?.last.some(e => e.id === id)) all.push(p.id);
    }
    this.tx(() => {
      for (const p of all) {
        const r = this.rec(p), was = r?.last.find(e => e.id === id); if (!r || !was) continue;
        const foe = p !== pid && !!mine.others.find(o => o.p === idPrefix(p))?.foe;
        const now = to === R.none || !foe ? to : to === R.win ? R.loss : R.win; if (was.r === now) continue;
        this.onAmend(p, r, id, now);
        amend(r, id, now); this.save(p, r); this.onSaved(p, r); done.push(p);
      }
    });
    for (const p of done) this.push(p);
    return done;
  }
  /** accounts whose line fails its checksum, or was started again after damage. For the nightly check, before a copy is kept */
  damaged(): string[] { return this.sql('SELECT pid, d, bad FROM rec').filter(r => r.bad || !unpack(r.d)).map(r => r.pid); }
  /** put one player back from an older copy of the rec, prog and grants tables, then add the results since that are still in their last five.
   *  add = false leaves the newer results out. Returns how many were added */
  repair(pid: string, copy: Record<string, Record<string, unknown>[]>, add = true): number {
    let n = 0;
    this.tx(() => {
      const row = (t: string) => (copy[t] || []).filter(r => r.pid === pid);
      const old = unpack(row('rec')[0]?.d) || emptyRec(), now = this.rec(pid);
      if (add && now) n = replay(old, now.last);
      this.save(pid, old, null);
      const p = row('prog')[0]; if (p) this.mission(pid, String(p.d));
      for (const g of row('grants')) this.sql('INSERT OR IGNORE INTO grants(pid, item, src, at, ref, off) VALUES (?, ?, ?, ?, ?, ?)', pid, String(g.item), String(g.src), Number(g.at), g.ref == null ? null : String(g.ref), g.off == null ? null : Number(g.off));
    });
    this.push(pid); return n;
  }

  // ---------- campaign progress and packs ----------
  /** missions won in this browser joined with those already kept; returns the joined list */
  mission(pid: string, d: unknown): string {
    const had = String(this.sql('SELECT d FROM prog WHERE pid = ?', pid)[0]?.d || ''), all = writeMissions(mergeMissions(readMissions(had), readMissions(d)));
    if (all !== had) this.sql('INSERT OR REPLACE INTO prog(pid, d) VALUES (?, ?)', pid, all);
    return all;
  }
  grant(pid: string, item: string, src: 'bought' | 'gift' | 'core', ref: string | null = null) {
    if (!PACKS.includes(item)) throw new Error('Unknown pack');
    this.sql('INSERT OR REPLACE INTO grants(pid, item, src, at, ref, off) VALUES (?, ?, ?, ?, ?, NULL)', pid, item, src, this.day, ref); this.push(pid);
  }
  revoke(pid: string, item: string) { this.sql('UPDATE grants SET off = ? WHERE pid = ? AND item = ?', this.day, pid, item); this.push(pid); }
  /** packs this account may use now: what was bought or given, and everything for the four original players */
  packs(pid: string): { item: string; src: string; at: number }[] {
    const out = this.sql('SELECT item, src, at FROM grants WHERE pid = ? AND off IS NULL ORDER BY at, item', pid).map(g => ({ item: g.item, src: g.src, at: g.at * DAY }));
    if (slotOf(this.sql, pid)) for (const item of PACKS) if (!out.some(g => g.item === item)) out.push({ item, src: 'core', at: 0 });
    return out;
  }

  // ---------- what the account page shows ----------
  view(pid: string) {
    const p = this.sql('SELECT created, named FROM players WHERE id = ?', pid)[0]; if (!p) return null;
    const row = this.sql('SELECT d, bad FROM rec WHERE pid = ?', pid)[0];
    const names: Record<string, string> = {}; // the people in the last five, by the start of their account id
    const met = new Set<number>(((row && unpack(row.d)?.last) || []).flatMap((e: Result) => e.others.map(x => x.p)));
    for (const o of met) {
      const lo = o.toString(16).padStart(7, '0'), q = this.sql('SELECT name FROM players WHERE id >= ? AND id < ? LIMIT 2', lo, lo + 'g');
      if (q.length === 1) names[o] = q[0].name;
    }
    return { k: 'ac', score: this.hub.scores.mine(pid), names, rec: row?.d || '', fix: !!row && (!!row.bad || !unpack(row.d)), joined: p.created * DAY, tagIn: slotOf(this.sql, pid) ? -1 : p.named ? Math.max(0, p.named + TAG_DAYS - this.day) : 0,
      missions: this.sql('SELECT d FROM prog WHERE pid = ?', pid)[0]?.d || '', packs: this.packs(pid),
      devices: this.sql('SELECT dev FROM devices WHERE pid = ?', pid).map(d => d.dev || 'device'), passkeys: this.sql('SELECT COUNT(*) AS n FROM passkeys WHERE pid = ?', pid)[0].n, ways: this.hub.ways.view(pid) };
  }
  push(pid: string) { if (this.hub.connsOf(pid).length) { const v = this.view(pid); if (v) this.hub.sendTo(pid, v); } }

  // ---------- keeping it small ----------
  /** erase accounts that hold nothing and were not seen for 30 days; returns their names. purge: the admin's eraser */
  sweep(): string[] {
    const old = this.sql(`SELECT id, name, code FROM players p WHERE seen < ?
      AND NOT EXISTS (SELECT 1 FROM rec WHERE pid = p.id) AND NOT EXISTS (SELECT 1 FROM prog WHERE pid = p.id) AND NOT EXISTS (SELECT 1 FROM grants WHERE pid = p.id)
      AND NOT EXISTS (SELECT 1 FROM tags WHERE pid = p.id) AND NOT EXISTS (SELECT 1 FROM score WHERE pid = p.id) AND NOT EXISTS (SELECT 1 FROM clanpts WHERE pid = p.id) AND NOT EXISTS (SELECT 1 FROM links WHERE a = p.id) AND NOT EXISTS (SELECT 1 FROM links WHERE b = p.id) AND NOT EXISTS (SELECT 1 FROM passkeys WHERE pid = p.id) AND NOT EXISTS (SELECT 1 FROM devices WHERE pid = p.id)
      AND NOT EXISTS (SELECT 1 FROM fw WHERE pid = p.id) AND NOT EXISTS (SELECT 1 FROM fwreq WHERE pid = p.id) AND NOT EXISTS (SELECT 1 FROM acct WHERE pid = p.id) LIMIT 5000`, this.day - EMPTY_DAYS).filter(p => !this.hub.connsOf(p.id).length);
    this.tx(() => { for (const p of old) { this.sql('DELETE FROM tickets WHERE pid = ?', p.id); this.sql('DELETE FROM linkcodes WHERE pid = ?', p.id); this.sql('DELETE FROM recover WHERE pid = ?', p.id); this.sql('DELETE FROM signlog WHERE pid = ?', p.id); this.sql('DELETE FROM players WHERE id = ?', p.id); } });
    this.sql('DELETE FROM heldtag WHERE until IS NOT NULL AND until <= ?', this.day); this.hub.ways.sweep();
    return old.map(p => `${p.name} (${p.code.slice(0, 3)}-${p.code.slice(3)})`);
  }
}
