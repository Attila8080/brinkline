// The account page: wins and losses on a spider plot, the last five results, packs, campaign progress and signing in.
// The server owns all of it (server/account.ts); the last copy it sent is kept in this browser, so the page also opens offline.
// It also passes on what only this browser knows: missions won and matches against the computer, kept until the server has them.

import { SIDES, Side, SIDE_KEYS, WIN_MODES, WIN_KEYS } from './data';
import { MAPS } from './map';
import { STORE, StoreItem, itemOpen, openSides, setPacks, openPowers, unlockPowers } from './unlocks';
import { CAMPAIGNS, doneIn } from './campaigns';
import { builtPowers, loadProgress, mergeProgress, sideOfMission } from './mission-kit';
import { grade } from './report';
import { discSvg, myTag } from './tags';
import { FriendsClient, KeyStore, Sign, fmtFc } from './friends';
import { Rec, R, Result, WL, EPOCH, REC_MAPS, REC_MODES, REC_SIDES, emptyRec, unpack, sumWL, xpOf, readMissions, writeMissions } from './record';
import { MyScore, SHOWN_AFTER, rankOf } from './season';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const VIEW = 'brinkline.account', WAIT = 'brinkline.unsent', HINT = 'brinkline.keyhint';
const WIN = '#3b8cff', LOSS = '#e8602f';
interface View { rec: string; fix: boolean; joined: number; tagIn: number; missions: string; packs: { item: string; src: string; at: number }[]; devices: string[]; passkeys: number; ways?: { id: string; kind: string; dev: string; at: number }[]; names: Record<string, string>; score?: MyScore }
interface Unsent { id: number; side: string; won: boolean; secs: number }
type Row = [name: string, won: number, lost: number, side: Side];

const esc = (s: unknown) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const num = (n: number) => n.toLocaleString('en-GB');
const pct = (w: number, l: number) => (w + l ? Math.round((w / (w + l)) * 100) : 0);
const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const ago = (ms: number) => { const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const hours = (secs: number) => (secs < 3600 ? `${Math.round(secs / 60)} min` : `${num(Math.round(secs / 3600))} h`);
const PIC: Record<Side, string> = { us: 'tank', china: 'ox', ashen: 'hauler', android: 'paragon', elders: 'elders_strider', shards: 'shards_strider', veil: 'strider' };
const LAND: Record<string, string> = { us: 'desert-ground', base: 'desert-ground', ashen: 'salvage-ground', android: 'foundry-rocktop', recast: 'foundry-rocktop', veil: 'deepdust-ground', shards: 'crystal-ground', alien: 'crystal-ground', elders: 'living-ground', finale: 'wasteland-ground', victory: 'wasteland-ground' };
/** a change to the ways into the account, in words */
const said = (s: Sign) => { const on = s.dev === 'device' ? 'another device' : s.dev === 'Attila' ? 'Attila' : `a ${s.dev}`, when = ago(s.at), t = /day$/.test(when) ? when.toLowerCase() : 'on ' + when;
  return ({ join: `Signed in on ${on} ${t}.`, back: `Backup code used on ${on} ${t}.`, code: `Recovery code used on ${on} ${t}.`, key: `Passkey saved on ${on} ${t}.`, off: `A sign-in was removed ${s.dev === 'Attila' ? 'by Attila' : 'on ' + on} ${t}.`, out: `Everything else was signed out on ${on} ${t}.` } as Record<string, string>)[s.what] || ''; };
const short = (i: number) => SIDES[REC_SIDES[i] as Side]?.short || '?';

/** wins and losses round a circle, one spoke per row (three or more) */
export function spider(rows: Row[], rate: boolean): string {
  const n = rows.length, C = [280, 226], R0 = 150, top = Math.max(...rows.map(r => Math.max(r[1], r[2]))), max = rate ? 100 : Math.max(4, Math.ceil(top / 4) * 4);
  const wide = rows.some(r => r[0].length > 9); // long names need more room at the sides
  const ang = (i: number) => (i / n) * Math.PI * 2 - Math.PI / 2;
  const at = (i: number, v: number) => { const d = (v / max) * R0; return [C[0] + Math.cos(ang(i)) * d, C[1] + Math.sin(ang(i)) * d]; };
  const pt = (p: number[]) => p.map(x => x.toFixed(1)).join(' '), poly = (f: (r: Row) => number) => rows.map((r, i) => pt(at(i, f(r)))).join(' ');
  const shape = (f: (r: Row) => number, c: string, dash = false) => `<polygon points="${poly(f)}" fill="${c}" fill-opacity=".3" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"${dash ? ' stroke-dasharray="7 4"' : ''}/>` + rows.map((r, i) => { const [x, y] = at(i, f(r)); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="${c}" stroke="#141a11" stroke-width="2"/>`; }).join('');
  const rings = [1, 2, 3, 4].map(k => `<polygon points="${poly(() => (max * k) / 4)}" fill="none" stroke="${rate && k === 2 ? '#eef0e6' : '#77806a'}"/>`).join('');
  const scale = [2, 4].map(k => { const [x, y] = at(0, (max * k) / 4); return `<text class="r" x="${x + 6}" y="${y + (k === 4 ? 15 : -4)}">${(max * k) / 4}${rate ? '%' : ''}</text>`; }).join('');
  const spokes = rows.map((r, i) => {
    const c = Math.cos(ang(i)), s = Math.sin(ang(i)), end = pt(at(i, max)), [lx, ly] = at(i, max * 1.13), an = Math.abs(c) < 0.15 ? 'middle' : c > 0 ? 'start' : 'end', dy = s < -0.9 ? -20 : s > 0.9 ? 10 : -4;
    return `<g class="sp" data-i="${i}"><title>${r[0]}: ${r[1]} won, ${r[2]} lost</title><path d="M${pt(C)}L${end}" stroke="transparent" stroke-width="30"/><path class="ax" d="M${pt(C)}L${end}"/><text x="${lx.toFixed(1)}" y="${(ly + dy).toFixed(1)}" text-anchor="${an}">${r[0]}</text><text class="n" x="${lx.toFixed(1)}" y="${(ly + dy).toFixed(1)}" dy="1.15em" text-anchor="${an}">${rate ? (r[1] + r[2] ? `${pct(r[1], r[2])}% of ${r[1] + r[2]}` : 'not yet') : `${r[1]}–${r[2]}`}</text></g>`;
  }).join('');
  return `<svg class="web" viewBox="${wide ? '-70 0 700 440' : '-10 0 580 440'}" role="img" aria-label="Spider plot of ${rate ? 'win rate' : 'wins and losses'}. The table has the same numbers">${rings}${spokes}${rate ? shape(r => pct(r[1], r[2]), WIN) : shape(r => r[2], LOSS, true) + shape(r => r[1], WIN)}${scale}</svg>`;
}

export class AccountUi {
  view: View | null = null; rec: Rec = emptyRec();
  tab = 'record'; kind: 'online' | 'ai' = 'online'; by = 0; rate = false;
  private waiting: Unsent[] = [];
  focus: (b: HTMLElement) => void = () => {};
  armed: (id: string) => boolean = () => false; // pressed once already

  constructor(private fc: FriendsClient, private store: KeyStore) {
    try { const v = JSON.parse(store.get(VIEW) || 'null'); if (v && Array.isArray(v.packs)) this.take(v); } catch { /* start empty */ }
    try { const q = JSON.parse(store.get(WAIT) || '[]'); if (Array.isArray(q)) this.waiting = q.slice(-50); } catch { /* nothing waiting */ }
    document.querySelectorAll<HTMLElement>('[data-mtab]').forEach(b => b.addEventListener('click', () => this.open(b.dataset.mtab!)));
    $('#ac-pane').addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-set]'), r = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (b) { const [k, v] = b.dataset.set!.split(':'); if (k === 'kind') { this.kind = v as 'online' | 'ai'; this.by = 0; } else if (k === 'by') this.by = +v; else this.rate = v === '1'; this.draw(); const again = $(`#ac-pane [data-set="${k}:${v}"]`); if (again) this.focus(again); }
      else if (r) document.querySelectorAll<HTMLElement>('#ac-pane [data-i]').forEach(x => x.classList.toggle('on', x.dataset.i === r.dataset.i && !r.classList.contains('on')));
    });
    $('#b-me-data').addEventListener('click', () => this.download());
  }

  // ---------- to and from the server ----------
  handle(m: any) {
    if (m.k === 'ac') { this.take(m); this.store.set(VIEW, JSON.stringify(this.view)); this.draw(); }
    else if (m.k === 'seen') this.draw();
    else if (m.k === 'prog') this.joined(String(m.d));
    else if (m.k === 'aiok') { this.waiting = this.waiting.filter(u => u.id !== m.id); this.keep(); if (this.waiting.length) this.flush(); else this.fc.send({ k: 'ac' }); }
  }
  /** signed in: hand over what this browser has and ask for the account */
  ready() { this.missions(); if (this.waiting.length) this.flush(); this.fc.send({ k: 'ac' }); }
  /** another account, or none: forget the copy of the last one */
  clear() { this.view = null; this.rec = emptyRec(); this.store.del(VIEW); setPacks([]); this.draw(); }
  private take(m: any) {
    this.view = { rec: String(m.rec || ''), fix: !!m.fix, joined: +m.joined || 0, tagIn: +m.tagIn || 0, missions: String(m.missions || ''), packs: m.packs || [], devices: m.devices || [], passkeys: +m.passkeys || 0, ways: Array.isArray(m.ways) ? m.ways : [], names: m.names || {}, score: m.score };
    this.rec = unpack(this.view.rec) || emptyRec();
    setPacks(this.view.packs.map(p => p.item));
  }
  missions() { const d = writeMissions(loadProgress().done); if (d) this.fc.send({ k: 'prog', d }); }
  private joined(d: string) { // missions won on another device: open here too, with the powers they gave
    const done = readMissions(d); if (!mergeProgress(done)) return;
    for (const m of CAMPAIGNS.flatMap(c => c.missions)) if (done[m.id] && !m.anySide) unlockPowers(sideOfMission(m), builtPowers(m.newPowers, sideOfMission(m)));
    this.draw();
  }
  private keep() { this.store.set(WAIT, JSON.stringify(this.waiting)); }
  private flush() { this.fc.send({ k: 'ai', ...this.waiting[0] }); } // one at a time: the next goes when this one is confirmed
  /** a match against the computer is over */
  aiDone(side: Side, won: boolean, secs: number) {
    this.waiting.push({ id: 1 + Math.floor(Math.random() * (2 ** 30 - 2)), side, won, secs: Math.min(6 * 3600, Math.round(secs)) }); this.waiting = this.waiting.slice(-50); this.keep();
    if (this.waiting.length === 1) this.flush();
  }
  /** once, after a first win: why a passkey is worth it */
  hint(): string {
    if (!this.view || this.view.passkeys || this.store.get(HINT)) return '';
    this.store.set(HINT, '1'); return 'Only this browser can open your account for now. Save a passkey on your account page and you can always get your wins back.';
  }

  // ---------- the page ----------
  open(tab: string) { this.tab = tab; this.draw(); }
  step(d: number) { const all = [...document.querySelectorAll<HTMLElement>('[data-mtab]')], b = all[(all.findIndex(x => x.dataset.mtab === this.tab) + d + all.length) % all.length]; this.open(b.dataset.mtab!); this.focus(b); $('#me .panel').scrollTop = 0; }
  draw() {
    this.button();
    if (!$('#me').classList.contains('show')) return;
    document.querySelectorAll<HTMLElement>('[data-mtab]').forEach(b => { const on = b.dataset.mtab === this.tab; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const v = this.view, on = this.fc.connected;
    $('#ac-since').textContent = v?.joined ? day(v.joined) : '…'; $('#ac-xp').textContent = num(xpOf(this.rec));
    $('#ac-off').hidden = on; $('#ac-off').textContent = v ? 'Not connected. This is your account as last seen on this device.' : 'Not connected. Your account shows here once you are online.';
    $('#ac-sign').hidden = this.tab !== 'signin'; const box = $('#ac-pane'); box.hidden = this.tab === 'signin';
    if (this.tab === 'signin') { this.signin(); return; }
    box.innerHTML = (v?.fix ? '<p class="fine warn">Your record was damaged and has started again. It is put back from last night\'s copy, with your matches since.</p>' : '') + (this.tab === 'matches' ? this.matches() : this.tab === 'packs' ? this.packs() : this.tab === 'progress' ? this.progress() : this.record());
  }
  /** the button on the main menu */
  button() { const b = $('#b-account'); b.innerHTML = discSvg(myTag()) + `<span><b>${esc($<HTMLInputElement>('#on-name').value)}</b><small>${sumWL(this.rec.played).some(x => x) ? `${sumWL(this.rec.played)[0]} won, ${sumWL(this.rec.played)[1]} lost` : 'Your account'}</small></span>`; if (this.fc.news().length) b.querySelector('small')!.innerHTML = '<b style="color:var(--amber)">Check sign-in</b>'; }

  private rows(): { name: string; rows: Row[] }[] {
    const r = this.rec, own = openSides(), idx = (s: Side) => REC_SIDES.indexOf(s), wl = (m: Map<number, WL>, k: number): WL => m.get(k) || [0, 0];
    const src = this.kind === 'ai' ? r.ai : r.played;
    const play = SIDE_KEYS.filter(s => own.includes(s) || src.has(idx(s))), met = SIDE_KEYS.filter(s => s === 'us' || s === 'china' || [...r.vs.keys()].some(k => k % 8 === idx(s)));
    const mine = { name: 'Sides I play', rows: play.map((s): Row => [SIDES[s].short, ...wl(src, idx(s)), s]) };
    if (this.kind === 'ai') return [mine];
    const face = { name: 'Sides I face', rows: met.map((f): Row => { let w = 0, l = 0; for (const [k, v] of r.vs) if (k % 8 === idx(f)) { w += v[0]; l += v[1]; } return [SIDES[f].short, w, l, f]; }) };
    // with two sides a plot by side would only have two spokes, so each match-up gets one
    const pairs = { name: 'Match-ups', rows: play.flatMap(s => (['us', 'china'] as Side[]).map((f): Row => [`${SIDES[s].short} v ${SIDES[f].short}`, ...wl(r.vs, idx(s) * 8 + idx(f)), s])) };
    return [...(play.length > 2 ? [mine] : [pairs]), ...(met.length > 2 ? [face] : [])];
  }
  private record() {
    const r = this.rec, views = this.rows(), v = views[Math.min(this.by, views.length - 1)], ai = this.kind === 'ai', [w, l] = sumWL(ai ? r.ai : r.played), spokes = v.rows.length > 2 && w + l > 0;
    const pick = (k: string, val: string | number, t: string, on: boolean) => `<button class="mb${on ? ' on' : ''}" data-set="${k}:${val}" aria-pressed="${on}">${t}</button>`;
    const top = [pick('kind', 'online', 'Online', !ai), pick('kind', 'ai', 'Against AI', ai), ...(views.length > 1 ? views.map((x, i) => pick('by', i, x.name, x === v)) : []), ...(spokes ? [pick('show', 0, 'Matches', !this.rate), pick('show', 1, 'Win rate', this.rate)] : [])];
    const best = [...(ai ? r.ai : r.played)].sort((a, b) => b[1][0] - b[1][1] - (a[1][0] - a[1][1]) || b[1][0] - a[1][0])[0];
    const t = (big: string | number, small: string) => `<div class="pl t"><b>${big}</b><small>${small}</small></div>`;
    const key = this.rate ? `<span><i style="background:${WIN}"></i>Win rate, the bright ring is 50%</span>` : `<span><i style="background:${WIN}"></i>Won</span><span><i style="background:${LOSS}"></i>Lost (dashed)</span>`;
    const plot = spokes ? spider(v.rows, this.rate) + `<div class="key">${key}</div>${v.name === 'Match-ups' ? '<p class="fine">Each spoke is a match-up: your side, then theirs.</p>' : v.name === 'Sides I face' ? '<p class="fine">Several opponents in one match each count here.</p>' : ''}`
      : w + l ? `<div class="bars">${v.rows.map(x => `<div><span>${x[0]}</span><u><i style="width:${(x[1] / Math.max(1, x[1] + x[2])) * 100}%;background:${WIN}"></i><i style="width:${(x[2] / Math.max(1, x[1] + x[2])) * 100}%;background:${LOSS}"></i></u><b>${x[1]}–${x[2]}</b></div>`).join('')}</div><div class="key">${key.replace(' (dashed)', '')}</div>`
      : `<div class="none">${spider([['US v US', 3, 1, 'us'], ['US v China', 2, 2, 'us'], ['China v US', 3, 2, 'us'], ['China v China', 1, 2, 'us']], false)}<p><b>${ai ? 'No matches against the computer yet' : 'No online matches yet'}</b><br>${ai ? 'Finish one and it shows here.' : 'Your first one starts your plot.'}</p></div>`;
    const sc = ai ? null : this.view?.score, season = sc ? `<div class="g c3" id="ac-score">${t(num(sc.pts), sc.place ? `season points, place ${num(sc.place)}` : 'season points')}${t(sc.rating ? num(sc.rating) : '–', sc.rating ? `skill, ${rankOf(sc.rating)}` : `skill, after ${SHOWN_AFTER} matches`)}${t(sc.clan ? esc(sc.clan.tag) : '–', sc.clan ? esc(sc.clan.name) : 'no clan yet')}</div>` : '';
    const g = r.graded, facts = ai ? '' : `<div class="g c3">${t(r.best, `best streak, now ${r.streak}`)}${t(best ? short(best[0]) : '–', 'best side')}${t(g ? grade(r.grade / g) : '–', 'average grade')}</div>`;
    const totals = ai ? '' : `<div class="pl"><h3>Online totals</h3><dl>${([['Units destroyed', r.kills], ['Units lost', r.lost], ['Masts captured', r.masts], ['Buildings captured', r.caps], ['Powers used', r.powers], ['Actions a minute', g ? Math.round(r.apm / g) : 0]] as [string, number][]).map(([k, n]) => `<div><dt>${k}</dt><dd>${num(n)}</dd></div>`).join('')}<div class="w2"><dt>Time in matches, computer matches included</dt><dd>${hours(r.secs)}</dd></div></dl></div>`;
    return `<div class="g flt n${top.length}">${top.join('')}</div><div class="rec"><div class="col"><div class="plot">${plot}</div>${facts}</div><div class="col"><div class="g"><div class="g c3 big">${t(w, 'won')}${t(l, 'lost')}${t(pct(w, l) + '%', 'win rate')}</div>${season}</div>
      <div class="pl"><table class="num"><thead><tr><th>${v.name === 'Match-ups' ? 'Match-up' : 'Side'}</th><th>Won</th><th>Lost</th><th>Rate</th></tr></thead><tbody>${v.rows.map((x, i) => `<tr data-i="${i}"><td><img src="guide/${PIC[x[3]]}.webp" alt="">${x[0]}</td><td>${x[1]}</td><td>${x[2]}</td><td>${x[1] + x[2] ? pct(x[1], x[2]) + '%' : '–'}</td></tr>`).join('')}</tbody></table></div>${totals}</div></div>${ai ? '<p class="fine">Matches against only the computer are counted apart and earn no experience.</p>' : ''}`;
  }
  private matches() {
    const one = (e: Result) => {
      const foes = e.others.filter(o => o.foe).map(o => this.view?.names[o.p]).filter(Boolean).map(esc), sides = REC_SIDES.map((_, i) => i).filter(i => e.foes & (1 << i)).map(short).join(', ');
      const map = MAPS.find(m => m.id === REC_MAPS[e.map])?.name || 'Unknown map', mode = WIN_MODES[WIN_KEYS.find(k => k === REC_MODES[e.mode]) || 'destroy'].name;
      const [cls, word] = e.r === R.win ? ['w', 'Won'] : e.r === R.loss ? ['l', e.left ? 'Left' : 'Lost'] : ['n', 'Void'];
      return `<div class="pl m"><b class="${cls}">${word}</b><span><b>${short(e.side)}</b> v ${sides}${foes.length ? ` <small>${foes.join(', ')}</small>` : ''}</span><span class="dim">${map} · ${mode} · ${Math.max(1, Math.round(e.secs / 60))} min</span><b class="gr">${e.grade ? grade(e.grade) : '–'}</b><span class="dim">${ago(EPOCH + e.at * 60000)}</span></div>`;
    };
    const l = [...this.rec.last].reverse();
    return l.length ? `<div class="g">${l.map(one).join('')}</div><p class="fine">Your last five online matches. Older ones live on in your totals.${l.some(e => e.r === R.none) ? ' Void: the players\' games did not agree on who won, or it was cancelled, so it counts for nobody.' : ''}</p>` : '<div class="pl none"><p><b>No online matches yet</b><br>Your last five show here.</p></div>';
  }
  private land(key: string, pic: string, lock: boolean, body: string, small = false) { return `<div class="pl land${lock ? ' lk' : ''}${small ? ' sm' : ''}"><div class="sc" style="background-image:url(terrain/${LAND[key] || 'desert-ground'}.jpg)">${pic}</div><div class="bd">${body}</div></div>`; }
  private packs() {
    const src: Record<string, string> = { bought: 'Bought', gift: 'A gift', core: 'Free for the original four' };
    const cell = (i: StoreItem) => {
      const g = this.view?.packs.find(p => p.item === i.id), yours = itemOpen(i) || !!g;
      const state = i.state === 'included' ? ['Yours', 'Comes with the game'] : yours ? ['Yours', g ? src[g.src] + (g.at ? `, ${day(g.at)}` : '') : src.core] : [`🔒 Locked, ${i.price}`, i.state === 'later' ? 'Arriving later' : 'Coming soon'];
      return this.land(i.id, i.sides ? `<img src="guide/${PIC[i.sides.at(-1)!]}.webp" alt="">` : discSvg(myTag()), !yours, `<h3>${i.name}</h3><span class="dim">${i.info}</span><b class="${yours ? 'own' : 'lock'}">${state[0]}</b><small>${state[1]}</small>`);
    };
    return `<div class="g c3">${STORE.map(cell).join('')}${this.land('elders', '<b class="cap">£9.99</b>', false, '<h3>The price promise</h3><span class="dim">Everything together never costs more than £9.99.</span>')}</div><p class="fine">You can always play against a side you don't own. Packs belong to your account, so they open on every device you sign in to.</p>`;
  }
  private progress() {
    const cell = (c: typeof CAMPAIGNS[number]) => { const n = doneIn(c), all = c.missions.length; return this.land(c.key, `<img src="guide/${PIC[c.side || 'china']}.webp" alt="">`, !n, `<h3>${c.name}</h3><u><i style="width:${(n / all) * 100}%"></i></u><span class="dim">${n} of ${all} won</span>`, true); };
    const own = openSides();
    return `<div class="g c4">${CAMPAIGNS.map(cell).join('')}<div class="pl t two"><div><b>${num(xpOf(this.rec))}</b><small>experience</small></div><div><b>${own.reduce((a, s) => a + openPowers(s).length, 0)}</b><small>powers open, all your sides</small></div></div></div><p class="fine">Experience: 100 points for each finished online match and 50 more for a win. Missions you win are saved to your account and open on your other devices.</p>`;
  }
  private signin() {
    const v = this.view, n = v?.passkeys || 0;
    $('#ac-risk').hidden = !v || n > 0;
    $('#ac-pk').textContent = n ? `${n === 1 ? 'One is saved. It opens' : n + ' are saved. Each opens'} your account with Face ID or your fingerprint, on any device` : 'None yet. It opens your account with Face ID or your fingerprint, even after clearing the browser';
    $('#b-me-pk').textContent = n ? 'Save another passkey' : 'Save a passkey';
    const news = this.fc.connected ? this.fc.news() : [];
    $('#ac-new').hidden = !news.length; $('#ac-news').textContent = news.map(said).join(' ');
    const WAY: Record<string, string> = { main: 'First browser and backup code', passkey: 'Passkey' };
    $('#ac-dev').innerHTML = (v?.ways || []).map(w => {
      const here = w.id === this.fc.way, name = WAY[w.kind] || (w.dev === 'device' ? 'Another device' : w.dev);
      return `<div><span><b>${esc(name)}</b><small>${here ? 'This device' : w.at ? 'Added ' + (/day$/.test(ago(w.at)) ? ago(w.at).toLowerCase() : ago(w.at)) : 'Added a while ago'}</small></span>${here ? '' : `<button class="mb" data-way="${esc(w.id)}" aria-label="Remove ${esc(name)}">${this.armed(w.id) ? 'Sure?' : 'Remove'}</button>`}</div>`;
    }).join('') || '<p>Shows here once you are online</p>';
  }
  /** everything the account holds, in plain words, as a file */
  /** the recordings of matches this player is in (rec-ui.ts) */
  recordings: () => Promise<unknown[]> = async () => [];
  private async download() {
    const recordings = await this.recordings();
    const r = this.rec, name = (m: Map<number, WL>, f: (k: number) => string) => Object.fromEntries([...m].map(([k, [won, lost]]) => [f(k), { won, lost }]));
    const data = {
      gamerTag: $<HTMLInputElement>('#on-name').value, friendCode: this.fc.me ? fmtFc(this.fc.me.code) : '', joined: this.view?.joined ? day(this.view.joined) : '', insignia: myTag(), packs: this.view?.packs || [], passkeys: this.view?.passkeys || 0, otherDevices: this.view?.devices || [],
      friends: this.fc.friends.map(f => ({ name: f.name, code: fmtFc(f.code) })), missions: readMissions(this.view?.missions || ''),
      online: { bySidePlayed: name(r.played, short), byMatchUp: name(r.vs, k => `${short(k >> 3)} v ${short(k & 7)}`), unitsDestroyed: r.kills, unitsLost: r.lost, masts: r.masts, buildingsCaptured: r.caps, powersUsed: r.powers, bestStreak: r.best, minutesPlayed: Math.round(r.secs / 60) }, againstComputer: name(r.ai, short),
      lastFive: r.last.map(e => ({ ended: new Date(EPOCH + e.at * 60000).toISOString(), result: ['lost', 'won', 'void'][e.r], leftEarly: e.left, side: short(e.side), map: REC_MAPS[e.map], minutes: Math.round(e.secs / 60), grade: e.grade ? grade(e.grade) : '' })),
      matchRecordings: recordings,
    };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = 'brinkline-account.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
}
