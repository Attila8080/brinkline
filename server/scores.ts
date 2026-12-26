// Season points, skill rating and the high score tables. No match is kept: each player who played online has one short
// row, made at their first counted match. What a match added is remembered only inside the player's last five results
// (account.ts), so a match can be cancelled or corrected exactly while it is still there.

import type { Hub, Sql } from './friends';
import type { Scored } from './account';
import { Rec, R, Result, REC_MODES, REC_SIDES, idPrefix, minutesNow } from '../src/record';
import { seasonOf, score, readBest, writeBest, addBest, dropBest, sum, START, SHOWN_AFTER, Person, TableKind, TableRow, TableView, MyScore, Role } from '../src/season';
import { Clans } from './clans';

const DAY = 864e5, TOP_ROWS = 50, KEEP_PLAYERS = 100, KEEP_CLANS = 20, SEEN_DAYS = 30, MIN_SECS = 180;

export function initScores(sql: Sql) {
  // best: the best 20 matches of the season (src/season.ts). side: the side they use most. hide: kept out of the tables by the admin
  sql('CREATE TABLE IF NOT EXISTS score(pid TEXT PRIMARY KEY, rating INTEGER NOT NULL, n INTEGER NOT NULL, season INTEGER NOT NULL, w INTEGER NOT NULL, l INTEGER NOT NULL, best TEXT NOT NULL, pts INTEGER NOT NULL, best15 INTEGER NOT NULL, best30 INTEGER NOT NULL, streak INTEGER NOT NULL, disputes INTEGER NOT NULL, side INTEGER NOT NULL, hide INTEGER) WITHOUT ROWID');
  sql('CREATE INDEX IF NOT EXISTS score_pts ON score(season, pts)');
  sql('CREATE INDEX IF NOT EXISTS score_rating ON score(rating)');
  // one row per season: d = its final standings, account and clan ids only (NULL while it runs)
  sql('CREATE TABLE IF NOT EXISTS season(id INTEGER PRIMARY KEY, d TEXT)');
}

export interface Row { rating: number; n: number; season: number; w: number; l: number; best: string; pts: number; best15: number; best30: number; streak: number; disputes: number; side: number }
/** what a last-five result remembers (Result.x), in this order */
interface X { season: number; won: number; pts: number; out: number; delta: number; altPts: number; altDelta: number; clan: number; cpts: number; cout: number; score: number; old: number; battle: number }
const XK = ['season', 'won', 'pts', 'out', 'delta', 'altPts', 'altDelta', 'clan', 'cpts', 'cout', 'score', 'old', 'battle'] as const;
const toX = (x: X) => XK.map(k => x[k]);
const fromX = (l: number[]): X | null => (l.length === XK.length ? Object.fromEntries(XK.map((k, i) => [k, l[i]])) as unknown as X : null);
const recordOf = (mode: number) => (REC_MODES[mode] === 'score15' ? 'best15' : REC_MODES[mode] === 'score30' ? 'best30' : null);

export class Scores {
  clans: Clans;
  constructor(public hub: Hub) {
    this.clans = new Clans(this);
    hub.acc.onMatch = m => this.match(m);
    hub.acc.onDispute = pids => { for (const p of pids) { const r = this.row(p); r.disputes++; this.save(p, r); } };
    hub.acc.onAmend = (pid, rec, id, now) => this.amend(pid, rec, id, now);
    hub.acc.onSaved = (pid, rec) => this.follow(pid, rec);
  }
  get sql() { return this.hub.sql; }
  get season() { return seasonOf(this.hub.now()); }

  // ---------- one player's row ----------
  /** the row, with last season's points cleared when a new season has begun */
  row(pid: string): Row {
    this.roll();
    const r = this.sql('SELECT rating, n, season, w, l, best, pts, best15, best30, streak, disputes, side FROM score WHERE pid = ?', pid)[0] as Row | undefined, s = this.season;
    if (!r) return { rating: START, n: 0, season: s, w: 0, l: 0, best: '', pts: 0, best15: 0, best30: 0, streak: 0, disputes: 0, side: 0 };
    return r.season === s ? { ...r } : { ...r, season: s, w: 0, l: 0, best: '', pts: 0 };
  }
  save(pid: string, r: Row) {
    const k = ['rating', 'n', 'season', 'w', 'l', 'best', 'pts', 'best15', 'best30', 'streak', 'disputes', 'side'] as const;
    this.sql(`INSERT INTO score(pid, ${k.join(', ')}) VALUES (?${', ?'.repeat(k.length)}) ON CONFLICT(pid) DO UPDATE SET ${k.map(c => `${c} = excluded.${c}`).join(', ')}`, pid, ...k.map(c => r[c]));
  }

  // ---------- a finished match ----------
  match(m: Scored): Map<string, number[]> {
    const out = new Map<string, number[]>(); this.roll();
    if (m.players.length < 2 || m.secs < MIN_SECS) return out;
    const rows = new Map(m.players.map(p => [p.pid, this.row(p.pid)]));
    const people: Person[] = m.players.map(p => ({ ...p, rating: rows.get(p.pid)!.rating, n: rows.get(p.pid)!.n }));
    const got = score(people); if (!got.size) return out;
    const clan = new Map(m.players.map(p => [p.pid, this.clans.of(p.pid)]));
    const battle = this.battle(m, pid => clan.get(pid)?.clan || 0), mode = Math.max(0, REC_MODES.indexOf(m.mode));
    for (const p of m.players) {
      const me = got.get(p.pid)!, r = rows.get(p.pid)!, foes = m.players.filter(q => q.team !== p.team).map(q => q.pid);
      // the same match with the opposite result, in case the admin corrects it
      const turned = people.map(q => ({ ...q, left: false, won: q.team === p.team ? !p.won : p.won, place: q.pid === p.pid ? (p.won ? 99 : 0) : q.place }));
      const alt = score(turned).get(p.pid)!, half = this.samePeople(p.pid, foes, m.at), cut = (v: number) => (half ? Math.round(v / 2) : v);
      const c = clan.get(p.pid), counts = !!c && c.since <= Math.floor(m.at / DAY), outside = counts ? foes.filter(f => clan.get(f)?.clan !== c!.clan).length / foes.length : 0;
      const x: X = { season: this.season, won: p.won ? 1 : 0, pts: cut(me.pts), out: 0, delta: me.delta, altPts: cut(alt.pts), altDelta: alt.delta, clan: outside ? c!.clan : 0, cpts: Math.round(cut(me.pts) * outside), cout: 0, score: p.score, old: 0, battle: battle.has(p.pid) ? 1 : 0 };
      r.rating += x.delta; r.n++; if (p.won) r.w++; else r.l++;
      this.redo(p.pid, r, x, mode);
      this.save(p.pid, r); out.set(p.pid, toX(x));
      this.later.set(p.pid, { k: 'scres', pts: x.pts, delta: x.delta, rating: r.n >= SHOWN_AFTER ? r.rating : 0, half, total: r.pts });
    }
    return out;
  }
  later = new Map<string, unknown>(); // told to each player once the match is safely kept
  /** the last five were all today against exactly these people */
  private samePeople(pid: string, foes: string[], at: number): boolean {
    const last = this.hub.acc.rec(pid)?.last || [], key = (l: number[]) => [...l].sort((a, b) => a - b).join(), want = key(foes.map(idPrefix)), day = Math.floor(minutesNow(at) / 1440);
    return last.length === 5 && last.every(e => Math.floor(e.at / 1440) === day && key(e.others.filter(o => o.foe).map(o => o.p)) === want);
  }
  /** 2 v 2 with each team from one clan: one player of each team carries the result for their clan */
  private battle(m: Scored, clanOf: (pid: string) => number): Set<string> {
    const teams = [...new Set(m.players.map(p => p.team))].map(t => m.players.filter(p => p.team === t));
    if (m.size !== '2v2' || teams.length !== 2 || teams.some(t => t.length !== 2 || !clanOf(t[0].pid) || clanOf(t[0].pid) !== clanOf(t[1].pid)) || clanOf(teams[0][0].pid) === clanOf(teams[1][0].pid)) return new Set();
    return new Set(teams.map(t => t[0].pid));
  }
  /** put one result's points, clan points and record in place */
  private redo(pid: string, r: Row, x: X, mode: number) {
    if (x.season === r.season) {
      const l = readBest(r.best); x.out = addBest(l, x.pts); r.best = writeBest(l); r.pts = sum(l);
      if (x.clan) x.cout = this.clans.add(x.clan, pid, x.cpts);
    }
    if (x.battle) this.clans.battle(pid, x.clan, x.season, !!x.won, 1);
    const k = recordOf(mode); x.old = 0;
    if (k && x.score > r[k]) { x.old = r[k] + 1; r[k] = x.score; }
  }
  private undo(pid: string, r: Row, x: X, mode: number) {
    const k = recordOf(mode); if (k && x.old) r[k] = x.old - 1;
    if (x.battle) this.clans.battle(pid, x.clan, x.season, !!x.won, -1);
    if (x.season !== r.season) return;
    const l = readBest(r.best); dropBest(l, x.pts, x.out); r.best = writeBest(l); r.pts = sum(l);
    if (x.clan) this.clans.drop(x.clan, pid, x.cpts, x.cout);
  }
  /** one of the last five is about to be cancelled or corrected: take the newer ones off, change it, put them back */
  amend(pid: string, rec: Rec, id: number, now: R) {
    this.roll();
    const r = this.row(pid), i = rec.last.findIndex(e => e.id === id), e = rec.last[i], x = e && fromX(e.x); if (!x) return;
    const later = rec.last.slice(i + 1).map(o => ({ o, x: fromX(o.x) })).filter((y): y is { o: Result; x: X } => !!y.x && y.o.r !== R.none);
    for (const y of [...later].reverse()) this.undo(pid, r, y.x, y.o.mode);
    if (e.r !== R.none) { this.undo(pid, r, x, e.mode); r.rating -= x.delta; r.n--; if (x.season === r.season) { if (x.won) r.w--; else r.l--; } }
    if (now !== R.none) {
      if (x.won !== (now === R.win ? 1 : 0)) {
        const part = x.pts ? x.cpts / x.pts : x.clan ? 1 : 0;
        [x.pts, x.altPts, x.delta, x.altDelta] = [x.altPts, x.pts, x.altDelta, x.delta]; x.won = 1 - x.won; x.cpts = Math.round(x.pts * part);
      }
      r.rating += x.delta; r.n++; if (x.season === r.season) { if (x.won) r.w++; else r.l++; }
      this.redo(pid, r, x, e.mode);
    }
    for (const y of later) { this.redo(pid, r, y.x, y.o.mode); y.o.x = toX(y.x); }
    e.x = toX(x); this.save(pid, r);
  }
  /** after the totals are kept: the winning run and the side used most, copied for sorting */
  follow(pid: string, rec: Rec) {
    let side = 0, most = -1; for (const [s, v] of rec.played) if (v[0] + v[1] > most) { most = v[0] + v[1]; side = s; }
    this.sql('UPDATE score SET streak = ?, side = ? WHERE pid = ?', rec.best, side, pid);
  }
  /** tell everyone what the match gave them */
  tell(pids: string[]) { for (const p of pids) { const m = this.later.get(p); if (m) this.hub.sendTo(p, m); } this.later.clear(); }

  // ---------- a new season ----------
  /** the first thing to happen in a new quarter keeps the final standings of the one before */
  roll() {
    const s = this.season; if (this.sql('SELECT 1 FROM season WHERE id = ?', s).length) return;
    for (const o of this.sql('SELECT id FROM season WHERE d IS NULL AND id < ?', s)) {
      const p = this.sql(`SELECT pid, pts FROM score WHERE season = ? AND pts > 0 AND ${SHOW} ORDER BY pts DESC, pid LIMIT ${KEEP_PLAYERS}`, o.id).map(r => [r.pid, r.pts]);
      const c = this.sql(`SELECT id, pts, peak FROM clan WHERE season = ? AND pts > 0 ORDER BY pts DESC, id LIMIT ${KEEP_CLANS}`, o.id).map(r => [r.id, r.pts, r.peak]);
      this.sql('UPDATE season SET d = ? WHERE id = ?', JSON.stringify({ p, c }), o.id);
    }
    this.sql('INSERT INTO season(id, d) VALUES (?, NULL)', s);
    this.sql('DELETE FROM clanpts WHERE role = ? AND season < ?', Role.left, s); // people who left: their points were for the old season
  }

  // ---------- the tables ----------
  table(pid: string, d: any): TableView {
    this.roll();
    const t: TableKind = ['season', 'skill', 'clans', 'records'].includes(d.t) ? d.t : 'season', now = this.season;
    const who = ['friends', 'clan'].includes(d.who) ? String(d.who) : 'all', past = this.sql('SELECT id FROM season WHERE d IS NOT NULL ORDER BY id DESC LIMIT 8').map(r => r.id as number);
    const f = String(d.f ?? ''), season = past.includes(d.season) ? d.season as number : now, base = { k: 'hs' as const, t, who, season, past };
    if (t === 'clans') { const g = f === 'big' ? 'big' : 'small'; return { ...base, f: g, ...this.clans.table(pid, g === 'big', season) }; }
    if (t === 'season' && season !== now) { // final standings: everyone, no filters
      const l = (JSON.parse(this.sql('SELECT d FROM season WHERE id = ?', season)[0].d).p as [string, number][]);
      const rows = l.map(([id, v], i) => ({ ...this.face(id, pid), place: i + 1, v }));
      return { ...base, who: 'all', f: '', rows: rows.slice(0, TOP_ROWS), mine: rows.find(r => r.me) || null };
    }
    const col = t === 'season' ? 'pts' : t === 'skill' ? 'rating' : f === 'best30' ? 'best30' : f === 'streak' ? 'streak' : 'best15';
    const args: (string | number)[] = [], where = [SHOW];
    if (t === 'season') { where.push('season = ?', 'pts > 0'); args.push(now); }
    if (t === 'skill') { where.push(`n >= ${SHOWN_AFTER}`, 'EXISTS (SELECT 1 FROM players p WHERE p.id = score.pid AND p.seen >= ?)'); args.push(Math.floor(this.hub.now() / DAY) - SEEN_DAYS); }
    if (t === 'records') where.push(`${col} > 0`);
    const side = t === 'season' || t === 'skill' ? REC_SIDES.indexOf(f) : -1; if (side >= 0) { where.push('side = ?'); args.push(side); }
    if (who === 'friends') { where.push("(pid = ? OR pid IN (SELECT b FROM links WHERE a = ? AND s = 'f'))"); args.push(pid, pid); }
    if (who === 'clan') { where.push('pid IN (SELECT pid FROM clanpts WHERE role >= 0 AND clan = ?)'); args.push(this.clans.of(pid)?.clan || 0); }
    const q = `FROM score WHERE ${where.join(' AND ')}`, own = this.sql(`SELECT ${col} AS v ${q} AND pid = ?`, ...args, pid)[0];
    const show = (r: any, place: number): TableRow => ({ ...this.face(r.pid, pid), place, v: r.v, side: REC_SIDES[r.side], w: r.w, l: r.l, rating: r.n >= SHOWN_AFTER ? r.rating : undefined });
    const pick = `SELECT pid, ${col} AS v, side, n, rating, CASE WHEN season = ${now} THEN w ELSE 0 END AS w, CASE WHEN season = ${now} THEN l ELSE 0 END AS l ${q}`;
    let last = -1, place = 0; // equal scores share a place
    const rows = this.sql(`${pick} ORDER BY ${col} DESC, pid LIMIT ${TOP_ROWS}`, ...args).map((r, i) => { if (r.v !== last) { place = i + 1; last = r.v; } return show(r, place); });
    const mine = rows.find(r => r.me) || (own ? show(this.sql(`${pick} AND pid = ?`, ...args, pid)[0], 1 + this.sql(`SELECT COUNT(*) AS n ${q} AND ${col} > ?`, ...args, own.v)[0].n) : null);
    return { ...base, f: side >= 0 || t === 'records' ? (t === 'records' ? col : f) : '', rows, mine };
  }
  /** how a player looks in a table; erased and closed accounts lose their name */
  face(id: string, me: string) {
    const p = this.hub.state(id) ? null : this.hub.player(id); if (!p) return { name: 'Former player' };
    return { name: p.name, tag: this.hub.tagOf(id) || undefined, clan: this.clans.tagOf(id) || undefined, me: id === me || undefined };
  }
  /** for the account page */
  mine(pid: string): MyScore {
    this.roll();
    const r = this.row(pid), s = this.season, c = this.clans.of(pid), k = c && this.clans.get(c.clan);
    const medals: MyScore['medals'] = [];
    for (const o of this.sql('SELECT id, d FROM season WHERE d IS NOT NULL ORDER BY id DESC LIMIT 20')) { const i = (JSON.parse(o.d).p as [string, number][]).findIndex(x => x[0] === pid); if (i >= 0 && i < 3) medals.push({ season: o.id, place: i + 1 }); }
    return { season: s, pts: r.pts, place: r.pts ? 1 + this.sql(`SELECT COUNT(*) AS n FROM score WHERE season = ? AND pts > ? AND ${SHOW}`, s, r.pts)[0].n : 0, rating: r.n >= SHOWN_AFTER ? r.rating : 0, n: r.n, w: r.w, l: r.l, medals, clan: k ? { name: k.name, tag: k.tag } : null };
  }

  // ---------- for the admin console ----------
  /** set numbers by hand, when a match is no longer in the last five */
  correct(pid: string, rating: number | null, pts: number | null) {
    const r = this.row(pid);
    if (rating !== null) r.rating = Math.max(0, Math.min(4000, Math.round(rating)));
    if (pts !== null && pts !== r.pts) { // spread over the matches played, so later results still fit in
      const want = Math.max(0, Math.min(3400, Math.round(pts))), n = Math.max(Math.ceil(want / 170), Math.min(readBest(r.best).length, want));
      const l = Array.from({ length: n }, (_, i) => Math.floor(want / n) + (i < want % n ? 1 : 0)).sort((a, b) => b - a); r.best = writeBest(l); r.pts = sum(l);
    }
    this.save(pid, r); this.hub.acc.push(pid);
  }
  hide(pid: string, on: boolean) { this.sql('UPDATE score SET hide = ? WHERE pid = ?', on ? 1 : null, pid); }
  disputes(pid: string): number { return this.sql('SELECT disputes FROM score WHERE pid = ?', pid)[0]?.disputes || 0; }
}
const SHOW = '(hide IS NULL AND NOT EXISTS (SELECT 1 FROM acct WHERE acct.pid = score.pid))';
