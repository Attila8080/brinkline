// The High scores and Clan screens. Everything shown comes from the friends hub (server/scores.ts, server/clans.ts).
// Every row is a plain menu button, so a controller scrolls the lists by moving through them.

import type { FriendsUi } from './friends-ui';
import { SIDES, SIDE_KEYS } from './data';
import { ClanMember, ClanMsg, ClanView, CLAN_MAX, Role, ROLE_NAMES, SHOWN_AFTER, SQUAD_MAX, TableKind, TableRow, TableView, rankOf, seasonEnd, seasonName, seasonOf } from './season';
import { discSvg, myTag, who } from './tags';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const ON: Record<string, string> = { menu: 'online', lobby: 'in a room', match: 'in a match', off: 'offline' };
const num = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const many = (n: number, one: string, more = one + 's') => `${num(n)} ${n === 1 ? one : more}`;
const nth = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
function el(tag: string, cls = '', text = '') { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
const chip = (t: string) => el('i', 'ctag', t);

export class ScoresUi {
  // what the High scores screen is set to
  t: TableKind = 'season'; whom = 'all'; side = ''; size = 'small'; rec = 'best15'; season = 0;
  view: TableView | null = null; clan: ClanMsg | null = null;
  open = ''; inviting = false; naming = false; tagSet = false;
  pending = ''; // a clan link opened before we were connected

  constructor(public f: FriendsUi) {
    const show = f.on.host;
    $('#b-scores').addEventListener('click', () => this.openScores());
    $('#b-clan').addEventListener('click', () => this.openClan());
    $('#b-hs-back').addEventListener('click', () => show.show('#start'));
    $('#b-cl-back').addEventListener('click', () => show.show('#start'));
    $('#hs-tabs').querySelectorAll<HTMLElement>('.mb').forEach(b => b.addEventListener('click', () => { this.t = b.dataset.t as TableKind; this.season = 0; this.load(); }));
    // the clan's three letters follow the name until they are typed by hand
    $('#cl-name').addEventListener('input', () => { if (!this.tagSet) $<HTMLInputElement>('#cl-tag').value = $<HTMLInputElement>('#cl-name').value.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w, _, l) => (l.length > 1 ? w[0] : w.slice(0, 3))).join('').slice(0, 4).toUpperCase(); });
    $('#cl-tag').addEventListener('input', () => { const i = $<HTMLInputElement>('#cl-tag'); this.tagSet = !!i.value; i.value = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    $('#cl-form').addEventListener('submit', e => { e.preventDefault(); this.sendName(); });
    const q = new URLSearchParams(location.search), c = (q.get('clan') || '').toUpperCase();
    if (/^[A-Z0-9]{2,4}$/.test(c)) { this.pending = c; q.delete('clan'); try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch { /* ignore */ } }
  }
  send(m: any) { this.f.fc.send(m); }

  /** a message from the hub; true when it was for these screens */
  handle(m: any): boolean {
    if (m.k === 'hs') { if (m.t !== this.t) return true; this.view = m; this.renderScores(); return true; }
    if (m.k === 'cl') { this.clan = m; if (!m.clan) { this.inviting = this.naming = false; } this.card(); this.renderClan(); return true; }
    if (m.k === 'clnote') { this.f.note(String(m.msg)); return true; }
    if (m.k === 'scres') {
      const t = `${m.pts >= 0 ? '+' : ''}${m.pts} season points, ${num(m.total)} in all${m.half ? ' (half points: the same opponents all day)' : ''}` + (m.rating ? ` · skill ${m.rating} (${m.delta >= 0 ? '+' : ''}${m.delta}), ${rankOf(m.rating)}` : '');
      $('#over-score').textContent = t; $('#over-score').hidden = false; return true;
    }
    return false;
  }
  /** connected (again): what the menu cards show, and a clan link that was waiting */
  hello() { this.send({ k: 'cl' }); if (this.pending) { this.send({ k: 'cl', do: 'ask', tag: this.pending }); this.pending = ''; $('.segb[data-mode=online]').click(); this.openClan(); } }
  card() {
    const c = this.clan?.clan, set = (id: string, a: string, b: string) => { $(id + ' .cs').textContent = a; $(id + ' .cs2').textContent = b; };
    const n = this.clan?.invites.length || 0, asks = c?.asks.length || 0;
    set('#b-clan', c ? `${c.name} [${c.tag}]` : n ? many(n, 'invite') : 'Play for a clan', c ? (asks ? `${many(asks, 'person', 'people')} asking to join` : `${many(c.pts, 'point')} this season`) : `up to ${CLAN_MAX} players, free`);
    set('#b-scores', seasonName(seasonOf(Date.now())), 'season, skill, clans and records');
  }

  // ---------- high scores ----------
  openScores(t?: TableKind) { if (t) this.t = t; this.f.on.host.show('#scores'); this.load(); }
  load() {
    this.view = null; this.renderScores();
    this.send({ k: 'hs', t: this.t, who: this.whom, f: this.t === 'clans' ? this.size : this.t === 'records' ? this.rec : this.side, season: this.season || undefined });
  }
  private pick(box: HTMLElement, key: string, list: [string, string][], now: string, set: (v: string) => void) {
    const d = el('div', 'tabs'); d.setAttribute('role', 'group');
    for (const [v, label] of list) { const b = el('button', 'mb' + (v === now ? ' on' : ''), label); b.dataset.code = key + v; b.setAttribute('aria-pressed', String(v === now)); b.addEventListener('click', () => { set(v); this.load(); }); d.append(b); }
    box.append(d);
  }
  renderScores() {
    if (!$('#scores').classList.contains('show')) return;
    const v = this.view, now = seasonOf(Date.now()), s = v?.season || this.season || now, fb = $('#hs-filter'), box = $('#hs-list'), at = this.f.focusKey(fb) || this.f.focusKey(box);
    const days = Math.max(1, Math.ceil((seasonEnd(now) - Date.now()) / 864e5)), old = s !== now;
    $('#hs-sub').textContent = this.t === 'season' || this.t === 'clans' ? `${seasonName(s)} · ${old ? 'final standings' : many(days, 'day') + ' left'}` : this.t === 'skill' ? 'Moves with every online match, carries on between seasons' : 'The best of all time';
    $('#hs-tabs').querySelectorAll<HTMLElement>('.mb').forEach(b => { b.classList.toggle('on', b.dataset.t === this.t); b.setAttribute('aria-pressed', String(b.dataset.t === this.t)); });
    fb.innerHTML = '';
    if (this.t === 'clans') this.pick(fb, 'z', [['small', `Squads, up to ${SQUAD_MAX}`], ['big', `Companies, ${SQUAD_MAX + 1} to ${CLAN_MAX}`]], this.size, x => { this.size = x; });
    if (this.t === 'records') this.pick(fb, 'r', [['best15', '15 minutes'], ['best30', '30 minutes'], ['streak', 'Winning run']], this.rec, x => { this.rec = x; });
    if (this.t !== 'clans' && !old) this.pick(fb, 'w', [['all', 'Everyone'], ['friends', 'Friends'], ['clan', 'My clan']], this.whom, x => { this.whom = x; });
    // two buttons that step through a longer list
    const step = el('div', 'tabs'), next = (key: string, label: string, fn: () => void) => { const b = el('button', 'mb', label); b.dataset.code = key; b.addEventListener('click', () => { fn(); this.load(); }); step.append(b); };
    if ((this.t === 'season' || this.t === 'skill') && !old) { const l = ['', ...SIDE_KEYS]; next('side', `Side: ${this.side ? SIDES[this.side as keyof typeof SIDES].name : 'all'}`, () => { this.side = l[(l.indexOf(this.side) + 1) % l.length]; }); }
    if ((this.t === 'season' || this.t === 'clans') && v?.past?.length) { const l = [now, ...v.past]; next('past', old ? 'Next: ' + seasonName(l[(l.indexOf(s) + 1) % l.length]) : 'Earlier seasons', () => { this.season = l[(l.indexOf(s) + 1) % l.length]; }); }
    if (step.children.length) fb.append(step);
    box.innerHTML = '';
    if (!v) box.append(el('p', 'frempty', this.f.fc.connected ? 'Loading…' : 'Connecting…'));
    else if (!v.rows.length) box.append(el('p', 'frempty', this.whom === 'clan' && this.t !== 'clans' && !this.clan?.clan ? 'You are not in a clan yet.' : this.t === 'clans' ? 'No clan has points here yet.' : `Nobody here yet. An online match of three minutes or more against another person counts${this.t === 'skill' ? `, and skill shows after ${SHOWN_AFTER}` : ''}.`));
    else { for (const r of v.rows) box.append(this.line(r)); if (v.mine && !v.rows.some(r => r.me)) box.append(el('p', 'hsgap', '…'), this.line(v.mine)); }
    $('#hs-how').textContent = this.t === 'season' ? '20 points for finishing, up to 100 for your place, more against stronger players. Your best 20 matches count.' : this.t === 'skill' ? 'Everyone starts at 1000. Players seen in the last 30 days.' : this.t === 'clans' ? 'The points of a clan\'s best four members, from matches against other people. The most members it had this season decides the table.' : this.rec === 'streak' ? 'Most online wins in a row.' : `Highest score in one online ${this.rec === 'best15' ? '15' : '30'} minute match.`;
    this.f.restoreFocus(fb, at); this.f.restoreFocus(box, at); this.f.on.host.refocus();
  }
  private line(r: TableRow) {
    const b = el('button', 'mb fr hsr' + (r.me ? ' me' : '')), v = el('em', 'hv'), wl = r.w || r.l ? `${r.w} won, ${r.l} lost` : '';
    b.dataset.code = 'p' + r.place + r.name; b.append(el('b', 'hp' + (r.place < 4 ? ' m' + r.place : ''), String(r.place)));
    if (this.t === 'clans') { const n = el('span', 'who'); n.innerHTML = discSvg(r.tag || ''); n.append(el('b', '', r.name)); b.append(n); if (r.clan) b.append(chip(r.clan)); }
    else { const p = who(r.tag || '', r.name); p.classList.add('plate'); b.append(p); if (r.clan) b.append(chip(r.clan)); }
    v.append(el('strong', '', num(r.v)), el('small', '', this.t === 'skill' ? rankOf(r.v) : this.t === 'records' ? (this.rec === 'streak' ? 'wins' : 'score') : wl || 'points')); b.append(v);
    if (this.t === 'clans' && r.id && !r.me) b.addEventListener('click', () => this.about(r)); else b.classList.add('still');
    return b;
  }
  /** pressing a clan in the table: ask to join it, or report its name */
  private about(r: TableRow) {
    const box = $('#hs-list'), was = box.querySelector('.hsact'), same = was?.getAttribute('data-id') === String(r.id); was?.remove(); if (same) return;
    const d = el('div', 'mbs hsact'); d.dataset.id = String(r.id);
    if (!this.clan?.clan) d.append(this.btn('Ask to join', () => { this.send({ k: 'cl', do: 'ask', id: r.id }); this.openClan(); }));
    d.append(this.btn('Report this name', () => { this.send({ k: 'cl', do: 'report', id: r.id }); d.remove(); this.f.on.host.refocus(); }));
    box.querySelector(`[data-code="${CSS.escape('p' + r.place + r.name)}"]`)!.after(d); this.f.on.host.refocus();
  }

  // ---------- clan ----------
  openClan() { this.open = ''; this.f.on.host.show('#clan'); $('#cl-note').textContent = ''; this.send({ k: 'cl' }); this.renderClan(); }
  private btn(label: string, fn: () => void, cls = '', code = label) { const b = el('button', 'mb ' + cls, label); b.dataset.code = code; b.addEventListener('click', fn); return b; }
  /** a button that must be pressed twice */
  private sure(label: string, again: string, key: string, fn: () => void) { return this.btn(this.f.armed === key ? again : label, () => { if (this.f.confirm(key)) fn(); this.renderClan(); }, '', key); }
  private sendName() {
    const name = $<HTMLInputElement>('#cl-name').value.trim(), tag = $<HTMLInputElement>('#cl-tag').value.trim(); $('#cl-note').textContent = '';
    this.send({ k: 'cl', do: this.clan?.clan ? 'name' : 'new', name, tag }); (document.activeElement as HTMLElement)?.blur?.(); this.naming = false;
  }
  renderClan() {
    if (!$('#clan').classList.contains('show')) return;
    const m = this.clan, c = m?.clan || null, box = $('#cl-body'), form = $('#cl-form'), at = this.f.focusKey(box);
    $('#cl-title').textContent = c ? c.name : 'Clan'; box.innerHTML = '';
    form.hidden = !m || (!!c && !this.naming); $('#cl-formt').textContent = c ? 'New name and tag' : 'Start a clan'; $('#b-cl-new').textContent = c ? 'Save' : 'Start clan';
    if (!m) { $('#cl-sub').textContent = this.f.fc.connected ? 'Loading…' : 'Connecting…'; return; }
    if (c) this.inClan(box, c); else this.noClan(box, m);
    this.f.restoreFocus(box, at); this.f.on.host.refocus();
  }
  private group(box: HTMLElement, title: string) { const g = el('div', 'tgbox'); g.append(el('h3', '', title)); box.append(g); return g; }
  private rows(g: HTMLElement) { const l = el('div', 'frlist'); g.append(l); return l; }
  private ask(l: HTMLElement, name: HTMLElement[], a: [string, () => void], b: [string, () => void], code: string) {
    const r = el('div', 'clask'), n = el('span', 'cln'); n.append(...name); r.append(n, this.btn(a[0], a[1], 'primary', 'y' + code), this.btn(b[0], b[1], '', 'n' + code)); l.append(r);
  }
  private noClan(box: HTMLElement, m: ClanMsg) {
    $('#cl-sub').textContent = `Up to ${CLAN_MAX} players under one tag. Everyone's matches add to the clan's season score.`;
    const nameOf = (x: { name: string; tag: string }) => [el('b', '', x.name), chip(x.tag)];
    if (m.invites.length) { const l = this.rows(this.group(box, 'You are invited')); for (const x of m.invites) this.ask(l, nameOf(x), ['Join', () => this.send({ k: 'cl', do: 'yes', id: x.id })], ['No thanks', () => this.send({ k: 'cl', do: 'no', id: x.id })], String(x.id)); }
    const asked = new Set(m.asked.map(x => x.id)), g = this.group(box, 'Clans looking for players'), l = this.rows(g), list = [...m.asked.filter(x => !m.open.some(o => o.id === x.id)).map(x => ({ ...x, n: 0, pts: 0 })), ...m.open];
    if (!list.length) l.append(el('p', 'frempty', 'No open clans yet. Start the first one below.'));
    for (const x of list) {
      const wait = asked.has(x.id), b = this.btn('', () => this.send({ k: 'cl', do: wait ? 'no' : 'ask', id: x.id }), 'fr', 'o' + x.id), n = el('span', 'cln'); n.append(...nameOf(x));
      b.append(n, el('em', '', wait ? 'asked · press to cancel' : `${x.n} of ${CLAN_MAX} · ask to join`)); l.append(b);
    }
  }
  private inClan(box: HTMLElement, c: ClanView) {
    const boss = c.role === Role.leader, staff = c.role >= Role.officer;
    $('#cl-sub').textContent = `${seasonName(seasonOf(Date.now()))} · ${c.open ? 'open to requests' : 'by invite only'}`;
    const top = el('div', 'clstats'), badge = el('div', 'tgbox clbadge'); badge.innerHTML = discSvg(c.badge); badge.append(el('b', '', `[${c.tag}]`)); top.append(badge);
    for (const [a, b] of [[num(c.pts), 'season points'], [c.place ? nth(c.place) : '–', c.big ? 'of the companies' : 'of the squads'], [c.w || c.l ? `${c.w}–${c.l}` : '–', 'clan battles won–lost'], [`${c.members.length} of ${CLAN_MAX}`, 'members']]) { const s = el('div', 'tgbox clstat'); s.append(el('b', '', a), el('small', '', b)); top.append(s); }
    box.append(top);
    if (c.asks.length) { const l = this.rows(this.group(box, 'Asking to join')); for (const a of c.asks) this.ask(l, [el('b', '', a.name)], ['Let in', () => this.send({ k: 'cl', do: 'let', code: a.code })], ['Refuse', () => this.send({ k: 'cl', do: 'refuse', code: a.code })], a.code); }
    const l = this.rows(this.group(box, 'Members · the best four make the score')), by = [...c.members].sort((a, b) => b.pts - a.pts);
    by.forEach((p, i) => { l.append(this.member(p, c, i < 4 && p.pts > 0)); if (this.open === p.code) l.append(this.memberActs(p, boss)); });
    if (c.gone) l.append(el('p', 'fine', `${many(c.gone, 'point')} earned by people who have left still count this season.`));
    const acts = el('div', 'tgmesh clacts'); box.append(acts); acts.style.setProperty('--n', '3');
    if (staff) acts.append(this.btn('Invite a friend', () => { this.inviting = !this.inviting; this.renderClan(); }, this.inviting ? 'on' : '', 'inv'));
    acts.append(this.btn('Share a link', () => this.share(c), '', 'share'));
    acts.append(this.btn('Clan table', () => { this.size = c.big ? 'big' : 'small'; this.season = 0; this.openScores('clans'); }, '', 'table'));
    if (boss) {
      acts.append(this.btn(c.open ? 'Invite only' : 'Open to requests', () => this.send({ k: 'cl', do: 'open', on: !c.open }), '', 'open'));
      acts.append(this.btn('Use my emblem', () => { this.send({ k: 'cl', do: 'badge' }); this.f.note('The clan now wears your emblem'); }, '', 'badge'));
      acts.append(this.btn('Change name', () => { this.naming = !this.naming; $<HTMLInputElement>('#cl-name').value = c.name; $<HTMLInputElement>('#cl-tag').value = c.tag; this.tagSet = true; this.renderClan(); if (this.naming) $('#cl-form').scrollIntoView({ block: 'center' }); }, this.naming ? 'on' : '', 'name'));
      acts.append(this.sure('Close the clan', 'Press again: it is gone for good', 'clclose', () => this.send({ k: 'cl', do: 'close' })));
    }
    if (c.members.length > 1) acts.append(this.sure('Leave the clan', boss ? 'Press again: an officer takes over' : 'Press again to leave', 'clleave', () => this.send({ k: 'cl', do: 'leave' })));
    if (this.inviting && staff) {
      const fl = this.rows(this.group(box, 'Friends without a clan')), free = this.f.fc.friends.filter(x => x.rel === 'f' && !x.clan);
      if (!free.length) fl.append(el('p', 'frempty', 'None right now. Share the link instead.'));
      for (const x of free) { const b = this.btn('', () => this.send({ k: 'cl', do: 'inv', code: x.code }), 'fr', 'i' + x.code); b.append(who(x.tag || '', x.name), el('em', '', 'invite')); fl.append(b); }
    }
  }
  private member(p: ClanMember, c: ClanView, best: boolean) {
    const can = !p.me && (c.role === Role.leader || (c.role === Role.officer && p.role === Role.member)), b = el('button', 'mb fr hsr' + (p.me ? ' me' : '') + (this.open === p.code ? ' on' : '')); b.dataset.code = 'm' + p.code;
    const dot = el('i', 'dot ' + p.on), w = who(p.me ? myTag() : p.tag, p.name), v = el('em', 'hv'); w.classList.add('plate');
    const parts = [ROLE_NAMES[p.role], p.counts ? `counts in ${many(p.counts, 'day')}` : ON[p.on]]; if (!p.role) parts.shift();
    v.append(el('strong', best ? 'best' : '', num(p.pts)), el('small', '', parts.join(' · '))); b.append(dot, w, v);
    if (can) b.addEventListener('click', () => { this.open = this.open === p.code ? '' : p.code; this.renderClan(); }); else b.classList.add('still');
    return b;
  }
  private memberActs(p: ClanMember, boss: boolean) {
    const d = el('div', 'mbs hsact'), done = (m: any) => { this.open = ''; this.send({ k: 'cl', code: p.code, ...m }); };
    if (boss) d.append(this.btn(p.role ? 'Make a member' : 'Make an officer', () => done({ do: 'role', up: !p.role })), this.sure('Make leader', 'Press again: they lead', 'cllead' + p.code, () => done({ do: 'lead' })));
    d.append(this.sure('Remove', 'Press again to remove', 'clout' + p.code, () => done({ do: 'out' }))); return d;
  }
  private share(c: ClanView) {
    const url = location.origin + location.pathname + '?clan=' + c.tag, text = `Join my Brinkline clan ${c.name} [${c.tag}]`, nav: any = navigator;
    if (nav.share && matchMedia('(pointer: coarse)').matches) { nav.share({ title: 'Brinkline', text, url }).catch(() => {}); return; }
    if (nav.clipboard?.writeText) nav.clipboard.writeText(`${text} ${url}`).then(() => this.f.note(`Link copied: ${url}`), () => this.f.note(`Clan link: ${url}`)); else this.f.note(`Clan link: ${url}`);
  }
}
