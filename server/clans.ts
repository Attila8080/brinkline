// Player clans: up to 12 people, a leader, officers and members, joined by invite or by asking.
// A clan's season score is the points of its best four members from matches against people outside the clan.
// Points stay with the clan they were earned for, also after the player leaves (role -1) or is erased (see BLANK in admin-hub.ts).

import type { Sql, HubConn } from './friends';
import type { Scores } from './scores';
import { validFc } from './friends';
import { rude } from './words';
import { tagNorm } from '../src/record';
import { addBest, dropBest, readBest, writeBest, sum, clanNameOk, clanTagOk, CLAN_MAX, CLAN_BEST, SQUAD_MAX, WAIT_DAYS, LEAD_AWAY, Role, ClanMsg, ClanView, TableRow } from '../src/season';

const DAY = 864e5, REQ_DAYS = 30, MAX_WAITING = 30;

export function initClans(sql: Sql) {
  // peak: most members this season (which table it plays in). badge: a player tag code, for its emblem. reports: how often its name was reported
  sql('CREATE TABLE IF NOT EXISTS clan(id INTEGER PRIMARY KEY, name TEXT NOT NULL, norm TEXT UNIQUE NOT NULL, tag TEXT UNIQUE NOT NULL, badge TEXT, open INTEGER NOT NULL, created INTEGER NOT NULL, season INTEGER NOT NULL, pts INTEGER NOT NULL, peak INTEGER NOT NULL, w INTEGER NOT NULL, l INTEGER NOT NULL, reports INTEGER NOT NULL)');
  // joined: day they came in. since: day their matches start counting for the clan
  sql('CREATE TABLE IF NOT EXISTS clanpts(clan INTEGER NOT NULL, pid TEXT NOT NULL, best TEXT NOT NULL, pts INTEGER NOT NULL, season INTEGER NOT NULL, joined INTEGER NOT NULL, since INTEGER NOT NULL, role INTEGER NOT NULL, PRIMARY KEY(clan, pid)) WITHOUT ROWID');
  sql('CREATE INDEX IF NOT EXISTS clanpts_pid ON clanpts(pid)');
  // kind: i = the clan invited them, a = they asked
  sql('CREATE TABLE IF NOT EXISTS clanreq(clan INTEGER NOT NULL, pid TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(clan, pid)) WITHOUT ROWID');
}
export interface Clan { id: number; name: string; norm: string; tag: string; badge: string | null; open: number; created: number; season: number; pts: number; peak: number; w: number; l: number; reports: number }
interface Member { pid: string; role: number; joined: number; since: number; pts: number; season: number; seen: number | null; name: string; code: string }

export class Clans {
  constructor(public s: Scores) {}
  get sql() { return this.s.sql; }
  get hub() { return this.s.hub; }
  get day() { return Math.floor(this.hub.now() / DAY); }

  // ---------- reading ----------
  get(id: number): Clan | null { return (this.sql('SELECT * FROM clan WHERE id = ?', id)[0] as Clan) || null; }
  of(pid: string): { clan: number; role: number; since: number } | null { return (this.sql('SELECT clan, role, since FROM clanpts WHERE pid = ? AND role >= 0', pid)[0] as any) || null; }
  tagOf(pid: string): string { return this.sql('SELECT tag FROM clan JOIN clanpts ON clanpts.clan = clan.id WHERE clanpts.pid = ? AND role >= 0', pid)[0]?.tag || ''; }
  members(id: number): Member[] { return this.sql('SELECT m.pid, m.role, m.joined, m.since, m.pts, m.season, p.seen, p.name, p.code FROM clanpts m JOIN players p ON p.id = m.pid WHERE m.clan = ? AND m.role >= 0 ORDER BY m.role DESC, m.joined, m.pid', id) as Member[]; }

  // ---------- points ----------
  private pts(clan: number, pid: string, change: (l: number[]) => number): number {
    const r = this.sql('SELECT best, season FROM clanpts WHERE clan = ? AND pid = ?', clan, pid)[0]; if (!r) return 0;
    const s = this.s.season, l = r.season === s ? readBest(r.best) : [], out = change(l);
    this.sql('UPDATE clanpts SET best = ?, pts = ?, season = ? WHERE clan = ? AND pid = ?', writeBest(l), sum(l), s, clan, pid);
    this.count(clan); return out;
  }
  add(clan: number, pid: string, v: number) { return this.pts(clan, pid, l => addBest(l, v)); }
  drop(clan: number, pid: string, v: number, out: number) { this.pts(clan, pid, l => { dropBest(l, v, out); return 0; }); }
  /** the clan's own row, brought into this season */
  private now(id: number) {
    this.s.roll(); // the old standings are kept first
    const s = this.s.season;
    this.sql('UPDATE clan SET season = ?, pts = 0, w = 0, l = 0, peak = (SELECT COUNT(*) FROM clanpts WHERE clan = ? AND role >= 0) WHERE id = ? AND season <> ?', s, id, id, s);
  }
  /** score and size again from its people */
  count(id: number) {
    this.now(id); const s = this.s.season;
    this.sql(`UPDATE clan SET pts = (SELECT COALESCE(SUM(pts), 0) FROM (SELECT pts FROM clanpts WHERE clan = ? AND season = ? ORDER BY pts DESC LIMIT ${CLAN_BEST})), peak = MAX(peak, (SELECT COUNT(*) FROM clanpts WHERE clan = ? AND role >= 0)) WHERE id = ?`, id, s, id, id);
  }
  /** a clan battle won or lost (by = 1) or taken back (by = -1) */
  battle(pid: string, clan: number, season: number, won: boolean, by: number) {
    clan ||= this.of(pid)?.clan || 0; if (!clan || season !== this.s.season) return;
    this.now(clan); this.sql(`UPDATE clan SET ${won ? 'w = MAX(0, w + ?)' : 'l = MAX(0, l + ?)'} WHERE id = ?`, by, clan);
  }
  table(pid: string, big: boolean, season: number): { rows: TableRow[]; mine: TableRow | null } {
    const own = this.of(pid)?.clan || 0;
    const row = (c: Clan, v: number, i: number): TableRow => ({ place: i + 1, id: c.id, name: c.name, clan: c.tag, tag: c.badge || undefined, w: c.w, l: c.l, v, size: this.members(c.id).length, me: c.id === own || undefined });
    if (season !== this.s.season) { // final standings
      const l = (JSON.parse(this.sql('SELECT d FROM season WHERE id = ?', season)[0].d).c as [number, number, number][]).filter(x => (x[2] > SQUAD_MAX) === big);
      const rows = l.map(([id, v], i): TableRow => { const c = this.get(id); return c ? { ...row(c, v, i), w: undefined, l: undefined } : { place: i + 1, name: 'Former clan', v }; });
      return { rows, mine: rows.find(r => r.me) || null };
    }
    const q = `FROM clan WHERE season = ? AND pts > 0 AND peak ${big ? '>' : '<='} ${SQUAD_MAX}`;
    const rows = (this.sql(`SELECT * ${q} ORDER BY pts DESC, id LIMIT 50`, season) as Clan[]).map((c, i) => row(c, c.pts, i));
    const c = own ? this.get(own) : null, fits = c && c.season === season && c.pts > 0 && c.peak > SQUAD_MAX === big;
    return { rows, mine: rows.find(r => r.me) || (fits ? row(c, c.pts, this.sql(`SELECT COUNT(*) AS n ${q} AND pts > ?`, season, c.pts)[0].n) : null) };
  }

  // ---------- what a player sees ----------
  view(pid: string): ClanMsg {
    this.s.roll();
    const old = this.day - REQ_DAYS; this.sql('DELETE FROM clanreq WHERE at < ?', old);
    const mine = this.of(pid), short = (kind: string) => this.sql('SELECT c.id, c.name, c.tag, (SELECT COUNT(*) FROM clanpts WHERE clan = c.id AND role >= 0) AS n FROM clanreq r JOIN clan c ON c.id = r.clan WHERE r.pid = ? AND r.kind = ? ORDER BY r.at DESC', pid, kind).map(r => ({ ...r })) as any[];
    const open = mine ? [] : this.sql(`SELECT * FROM (SELECT c.id, c.name, c.tag, CASE WHEN c.season = ? THEN c.pts ELSE 0 END AS pts, (SELECT COUNT(*) FROM clanpts WHERE clan = c.id AND role >= 0) AS n FROM clan c WHERE c.open = 1) WHERE n > 0 AND n < ${CLAN_MAX} ORDER BY pts DESC, id LIMIT 20`, this.s.season).map(r => ({ ...r })) as any[];
    return { k: 'cl', clan: mine ? this.one(mine.clan, pid) : null, invites: mine ? [] : short('i'), asked: mine ? [] : short('a'), open };
  }
  one(id: number, pid: string): ClanView | null {
    this.tidy(id); this.now(id); const c = this.get(id); if (!c) return null;
    const role = this.of(pid)?.role ?? Role.left, s = this.s.season, all = this.members(id).filter(m => !this.hub.state(m.pid));
    const big = c.peak > SQUAD_MAX, place = c.pts ? 1 + this.sql(`SELECT COUNT(*) AS n FROM clan WHERE season = ? AND pts > ? AND peak ${big ? '>' : '<='} ${SQUAD_MAX}`, s, c.pts)[0].n : 0;
    return {
      id, name: c.name, tag: c.tag, badge: c.badge || '', open: !!c.open, role, pts: c.pts, place, big, w: c.w, l: c.l,
      members: all.map(m => ({ code: m.code, name: m.name, tag: this.hub.tagOf(m.pid), role: m.role, pts: m.season === s ? m.pts : 0, counts: Math.max(0, m.since - this.day), on: this.hub.status(m.pid).st, me: m.pid === pid || undefined })),
      asks: role >= Role.officer ? this.sql("SELECT p.code, p.name FROM clanreq r JOIN players p ON p.id = r.pid WHERE r.clan = ? AND r.kind = 'a' ORDER BY r.at", id).map(r => ({ code: r.code, name: r.name })) : [],
      gone: this.sql('SELECT COALESCE(SUM(pts), 0) AS n FROM clanpts m WHERE clan = ? AND season = ? AND (role < 0 OR NOT EXISTS (SELECT 1 FROM players WHERE id = m.pid))', id, s)[0].n,
    };
  }
  push(pid: string) { if (this.hub.connsOf(pid).length) this.hub.sendTo(pid, this.view(pid)); }
  pushAll(id: number) { for (const m of this.members(id)) this.push(m.pid); }
  private note(pid: string, msg: string) { this.hub.sendTo(pid, { k: 'clnote', msg }); }
  private noteStaff(id: number, msg: string) { for (const m of this.members(id)) if (m.role >= Role.officer) this.note(m.pid, msg); }

  // ---------- changing ----------
  /** a leader who was away for 30 days, or whose account is closed, hands over; people erased for good stop being members */
  tidy(id: number) {
    this.sql('UPDATE clanpts SET role = ? WHERE clan = ? AND role >= 0 AND NOT EXISTS (SELECT 1 FROM players WHERE id = clanpts.pid)', Role.left, id);
    const all = this.members(id), here = (m: Member) => !this.hub.state(m.pid) && (m.seen ?? this.day) > this.day - LEAD_AWAY;
    if (!all.length) { this.disband(id); return; }
    const lead = all.find(m => m.role === Role.leader); if (lead && here(lead)) return;
    const next = all.find(m => m !== lead && m.role === Role.officer && here(m)) || all.find(m => m !== lead && here(m)) || (lead ? null : all[0]); if (!next) return;
    if (lead) this.role(id, lead.pid, Role.member);
    this.role(id, next.pid, Role.leader); this.note(next.pid, 'You are now the leader of your clan');
  }
  role(id: number, pid: string, r: number) { this.sql('UPDATE clanpts SET role = ? WHERE clan = ? AND pid = ?', r, id, pid); }
  private join(id: number, pid: string, role: number) {
    const c = this.get(id)!, d = this.day, since = d - c.created < WAIT_DAYS ? d : d + WAIT_DAYS; // a brand new clan counts at once
    this.sql("INSERT INTO clanpts(clan, pid, best, pts, season, joined, since, role) VALUES (?, ?, '', 0, ?, ?, ?, ?) ON CONFLICT(clan, pid) DO UPDATE SET joined = excluded.joined, since = excluded.since, role = excluded.role", id, pid, this.s.season, d, since, role);
    this.sql('DELETE FROM clanreq WHERE pid = ?', pid); this.count(id); this.seen(pid);
  }
  /** out of the clan; the points earned for it stay until the season ends */
  leave(id: number, pid: string) {
    this.role(id, pid, Role.left);
    this.sql('DELETE FROM clanpts WHERE clan = ? AND pid = ? AND (pts = 0 OR season <> ?)', id, pid, this.s.season);
    this.tidy(id); this.seen(pid); this.push(pid); this.pushAll(id);
  }
  disband(id: number) {
    const all = this.members(id);
    for (const t of ['clanreq', 'clanpts']) this.sql(`DELETE FROM ${t} WHERE clan = ?`, id);
    this.sql('DELETE FROM clan WHERE id = ?', id);
    for (const m of all) { this.seen(m.pid); this.note(m.pid, 'Your clan was closed'); this.push(m.pid); }
  }
  /** the clan tag beside someone's name changed: friends and the account page show it */
  private seen(pid: string) { this.hub.acc.tell(pid); this.hub.acc.push(pid); }
  /** why a name or tag is no good, or '' */
  bad(name: string, tag: string, id = 0): string {
    if (!clanNameOk(name)) return 'A clan name has 3 to 20 letters, numbers, spaces, - or _';
    if (!clanTagOk(tag)) return 'A clan tag has 2 to 4 letters or numbers';
    if (rude(name) || rude(tag)) return 'That name or tag is not allowed';
    if (this.sql('SELECT 1 FROM clan WHERE norm = ? AND id <> ?', tagNorm(name), id).length) return 'Another clan has that name';
    if (this.sql('SELECT 1 FROM clan WHERE tag = ? AND id <> ?', tag, id).length) return 'Another clan has that tag';
    return '';
  }
  /** admin and leader: a new name and tag */
  rename(id: number, name: string, tag: string) { this.sql('UPDATE clan SET name = ?, norm = ?, tag = ?, reports = 0 WHERE id = ?', name, tagNorm(name), tag, id); for (const m of this.members(id)) this.seen(m.pid); this.pushAll(id); }
  hand(id: number, to: string) { for (const m of this.members(id)) if (m.role === Role.leader) this.role(id, m.pid, Role.officer); this.role(id, to, Role.leader); this.pushAll(id); }

  /** an order from a player's clan screen */
  message(c: HubConn, me: { id: string; name: string; code: string }, d: any) {
    const err = (msg: string) => c.send(JSON.stringify({ k: 'err', msg })), mine = this.of(me.id), id = mine?.clan || 0, boss = mine?.role === Role.leader, staff = (mine?.role ?? -1) >= Role.officer;
    const person = () => { const p = validFc(d.code) ? this.hub.byCode(d.code) : null; return p; };
    const inClan = () => { const p = person(); return p ? this.members(id).find(m => m.pid === p.id) || null : null; };
    const text = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/ +/g, ' ').trim().slice(0, n + 1) : '');
    const full = (x: number) => this.members(x).length >= CLAN_MAX;
    switch (d.do) {
      case undefined: this.push(me.id); break;
      case 'new': {
        if (id) { err('Leave your clan first'); break; }
        const name = text(d.name, 20), tag = text(d.tag, 4).toUpperCase(), no = this.bad(name, tag); if (no) { err(no); break; }
        if (this.hub.limited('clan:' + me.id, 3, DAY)) { err('You made several clans today: try again tomorrow'); break; }
        this.s.roll();
        for (const o of this.sql('SELECT id FROM clan WHERE NOT EXISTS (SELECT 1 FROM clanpts m JOIN players p ON p.id = m.pid WHERE m.clan = clan.id AND role >= 0)')) this.disband(o.id); // everyone was erased
        this.sql('INSERT INTO clan(name, norm, tag, badge, open, created, season, pts, peak, w, l, reports) VALUES (?, ?, ?, ?, 1, ?, ?, 0, 0, 0, 0, 0)', name, tagNorm(name), tag, this.hub.tagOf(me.id) || null, this.day, this.s.season);
        this.join(this.sql('SELECT id FROM clan WHERE tag = ?', tag)[0].id, me.id, Role.leader); this.push(me.id); break;
      }
      case 'name': { // leader: name and tag
        if (!boss) break;
        const name = text(d.name, 20), tag = text(d.tag, 4).toUpperCase(), no = this.bad(name, tag, id); if (no) { err(no); break; }
        if (this.hub.limited('clname:' + id, 3, 30 * DAY)) { err('The clan changed its name a few times already: try again later'); break; }
        this.rename(id, name, tag); break;
      }
      case 'badge': if (boss) { this.sql('UPDATE clan SET badge = ? WHERE id = ?', this.hub.tagOf(me.id) || null, id); this.pushAll(id); } break; // the emblem the leader wears now
      case 'open': if (boss) { this.sql('UPDATE clan SET open = ? WHERE id = ?', d.on ? 1 : 0, id); this.pushAll(id); } break;
      case 'ask': { // by id from the list, or by tag from a shared link
        if (id) { err('You are in a clan already: leave it first'); break; }
        const k = (typeof d.tag === 'string' ? this.sql('SELECT * FROM clan WHERE tag = ?', d.tag.toUpperCase().slice(0, 4))[0] : Number.isInteger(d.id) ? this.get(d.id) : null) as Clan | null;
        if (!k) { err('That clan is not there any more'); break; }
        if (typeof d.tag !== 'string' && !k.open) { err('That clan is not taking requests'); break; }
        if (this.sql("SELECT 1 FROM clanreq WHERE clan = ? AND pid = ? AND kind = 'i'", k.id, me.id).length) { this.enter(c, me, k); break; } // they had invited you
        if (full(k.id)) { err(`${k.name} is full`); break; }
        if (this.hub.limited('clask:' + me.id, 10, 3600e3) || this.sql("SELECT COUNT(*) AS n FROM clanreq WHERE clan = ? AND kind = 'a'", k.id)[0].n >= MAX_WAITING) { err('Too many requests: try again later'); break; }
        this.sql("INSERT OR REPLACE INTO clanreq(clan, pid, kind, at) VALUES (?, ?, 'a', ?)", k.id, me.id, this.day);
        this.noteStaff(k.id, `${me.name} asks to join ${k.name}`); this.pushAll(k.id); this.push(me.id); break;
      }
      case 'yes': { const k = Number.isInteger(d.id) ? this.get(d.id) : null; if (!id && k && this.sql("SELECT 1 FROM clanreq WHERE clan = ? AND pid = ? AND kind = 'i'", k.id, me.id).length) this.enter(c, me, k); else this.push(me.id); break; }
      case 'no': if (Number.isInteger(d.id)) { this.sql('DELETE FROM clanreq WHERE clan = ? AND pid = ?', d.id, me.id); this.push(me.id); this.pushAll(d.id); } break; // refuse an invite, or take back a request
      case 'inv': {
        const p = person(); if (!staff || !p) break;
        if (this.hub.link(me.id, p.id) !== 'f') { err('You can only invite friends'); break; }
        if (this.of(p.id)) { err(`${p.name} is in a clan already`); break; }
        if (full(id)) { err('Your clan is full'); break; }
        if (this.sql("SELECT 1 FROM clanreq WHERE clan = ? AND pid = ? AND kind = 'a'", id, p.id).length) { this.join(id, p.id, Role.member); this.push(p.id); this.pushAll(id); break; } // they had asked
        if (this.hub.limited('clinv:' + me.id, 20, 3600e3)) { err('Too many invites: try again later'); break; }
        this.sql("INSERT OR REPLACE INTO clanreq(clan, pid, kind, at) VALUES (?, ?, 'i', ?)", id, p.id, this.day);
        this.note(p.id, `${me.name} invites you to the clan ${this.get(id)!.name}`); this.push(p.id); this.note(me.id, `Invited ${p.name}`); break;
      }
      case 'let': case 'refuse': {
        const p = person(); if (!staff || !p || !this.sql("SELECT 1 FROM clanreq WHERE clan = ? AND pid = ? AND kind = 'a'", id, p.id).length) { this.push(me.id); break; }
        if (d.do === 'refuse') { this.sql('DELETE FROM clanreq WHERE clan = ? AND pid = ?', id, p.id); this.push(p.id); this.pushAll(id); break; }
        if (this.of(p.id)) { this.sql('DELETE FROM clanreq WHERE pid = ?', p.id); err(`${p.name} joined another clan`); this.pushAll(id); break; }
        if (full(id)) { err('Your clan is full'); break; }
        this.join(id, p.id, Role.member); this.note(p.id, `Welcome to ${this.get(id)!.name}`); this.push(p.id); this.pushAll(id); break;
      }
      case 'out': { const m = inClan(); if (!m || m.pid === me.id || !(boss || (staff && m.role === Role.member))) break; this.leave(id, m.pid); this.note(m.pid, `You were removed from ${this.get(id)?.name || 'your clan'}`); break; }
      case 'role': { const m = inClan(); if (!boss || !m || m.pid === me.id) break; this.role(id, m.pid, d.up ? Role.officer : Role.member); this.pushAll(id); break; }
      case 'lead': { const m = inClan(); if (!boss || !m || m.pid === me.id) break; this.hand(id, m.pid); this.note(m.pid, 'You are now the leader of your clan'); break; }
      case 'leave': if (id) this.leave(id, me.id); break;
      case 'close': if (boss) this.disband(id); break;
      case 'report': { // someone's clan name is offensive
        const k = Number.isInteger(d.id) ? this.get(d.id) : null; if (!k) break;
        if (!this.hub.limited(`clrep:${me.id}:${k.id}`, 1, 7 * DAY) && !this.hub.limited('clrep:' + me.id, 5, DAY)) this.sql('UPDATE clan SET reports = reports + 1 WHERE id = ?', k.id);
        this.note(me.id, 'Thank you: the clan name was reported'); break;
      }
    }
  }
  private enter(c: HubConn, me: { id: string; name: string }, k: Clan) {
    if (this.members(k.id).length >= CLAN_MAX) { c.send(JSON.stringify({ k: 'err', msg: `${k.name} is full` })); return; }
    this.join(k.id, me.id, Role.member); this.push(me.id); this.pushAll(k.id); this.noteStaff(k.id, `${me.name} joined ${k.name}`);
  }
}
