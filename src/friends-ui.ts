// Friends screens: the list on the Online screen, a friend's options, inviting friends from the lobby,
// incoming invites and join requests, and the backup and privacy screen.
// Works with a controller (menus are plain buttons), touch and keyboard + mouse.

import { whenAgreed } from './consent';
import { Counter } from './count';
import { RecUi } from './rec-ui';
import { viewer } from './watch';
import qrcode from 'qrcode-generator';
import { AccountUi } from './account-ui';
import { TAG_RULE, tagOk } from './record';
import { FourwayUi } from './fourway-ui';
import { ScoresUi } from './scores-ui';
import { FriendsClient, FriendEntry, Incoming, fmtFc, fmtKey, validFc, cleanFc, hasPasskeys } from './friends';
import { WIN_MODES, winOf, teamsLabel } from './data';
import { playerColors } from './net';
import { setMyTag, takeUnsentTag, who } from './tags';
import type { OnlineUi } from './online-ui';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const STATUS_TEXT: Record<string, string> = { menu: 'online', lobby: 'in a room', match: 'in a match', off: 'offline' };
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};
// screens where an invite may pop up; never in a match
const MENU_SCREENS = ['#start', '#online', '#lobby', '#join', '#msg', '#friend', '#me', '#invite', '#pairq', '#fourway', '#scores', '#clan'];

export function deviceLabel() {
  const ua = navigator.userAgent;
  return /Xbox/i.test(ua) ? 'Xbox' : /iPhone|Android.*Mobile/i.test(ua) ? 'Phone' : /iPad|Android/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'Tablet' : /Macintosh/.test(ua) ? 'Mac' : 'PC';
}
// a QR code as an SVG string: dark squares on white, with the quiet margin scanners need
export function qrSvg(text: string) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4, size = n + m * 2;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + m} ${y + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

export class FriendsUi {
  fc: FriendsClient;
  sel: FriendEntry | null = null;
  cur: Incoming | null = null; backTo = '#start';
  armed = ''; armedAt = 0;
  showKey = false;
  pendingAdd = '';
  pendingPair = '';
  fw: FourwayUi;
  sc: ScoresUi;
  acct: AccountUi; count: Counter; recs: RecUi; meFrom = '#online'; private wasOn = false; private noteAt = 0;
  pairAsk: { code: string; dev: string } | null = null;
  qrFor = '';
  invited = new Set<string>();

  constructor(public on: OnlineUi, url: string) {
    this.fc = new FriendsClient(url, store, () => on.savedName());
    this.fc.dev = deviceLabel();
    this.fw = new FourwayUi(this, url);
    this.sc = new ScoresUi(this);
    this.fc.onScores = m => this.sc.handle(m); this.fc.onHello = () => this.sc.hello();
    this.acct = new AccountUi(this.fc, store); this.count = new Counter(m => this.fc.send(m), store);
    this.recs = new RecUi(this.fc, url.replace(/^ws/, 'http').replace(/\/+$/, '')); this.acct.recordings = () => this.recs.mine();
    this.fc.onAccount = m => { this.recs.handle(m); if (m.k === 'me') { this.acct.ready(); this.count.flush(); } else if (m.k === 'gsok') this.count.acked(+m.id); else if (m.k === 'gone') this.acct.clear(); else if (m.k === 'tagok') this.nameNote('Saved: that gamer tag is yours'); else if (m.k === 'err') this.nameNote(m.msg); else { this.acct.handle(m); if (m.k === 'ac' && Date.now() - this.noteAt > 8000) this.nameNote(''); } };
    $('#b-account').hidden = false;
    $('#b-account').addEventListener('click', () => this.openMe('#start'));
    this.acct.armed = id => this.armed === 'way:' + id && performance.now() - this.armedAt < 4000;
    this.fc.onNews = () => { this.acct.draw(); if (!on.match) this.note('Something new can open your account. Look at Sign-in on your account page'); };
    $('#ac-dev').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-way]'); if (!b) return; const id = b.dataset.way!; if (this.confirm('way:' + id)) this.fc.removeWay(id); this.acct.draw(); this.on.host.refocus(); });
    $('#b-new-ok').addEventListener('click', () => { this.fc.seen(); this.note(''); this.on.host.refocus(); });
    $('#b-new-no').addEventListener('click', async () => { if (this.confirm('news')) { await this.fc.signOutOthers(); } this.renderMe(); });
    this.fc.onChange = () => this.render();
    this.fc.onNote = t => this.note(t);
    this.fc.onSignedIn = n => on.saveName(n);
    this.fc.takeTag = takeUnsentTag;
    this.fc.onTag = t => setMyTag(t, false);
    this.fc.onIncoming = i => this.incoming(i);
    $('#fr-box').hidden = false;
    $('#b-invite').hidden = false;
    $('#b-fr-add').addEventListener('click', () => on.openPicker('friend'));
    $('#b-fr-share').addEventListener('click', () => this.share());
    $('#b-fr-me').addEventListener('click', () => this.openMe('#online'));
    $('#b-ac-risk').addEventListener('click', () => this.fc.passkeySave());
    $('#b-invite').addEventListener('click', () => this.openInvite());
    $('#b-iv-back').addEventListener('click', () => on.host.show('#lobby'));
    $('#b-in-yes').addEventListener('click', () => this.answer(true));
    $('#b-in-no').addEventListener('click', () => this.answer(false));
    $('#b-me-show').addEventListener('click', () => { this.showKey = !this.showKey; this.renderMe(); });
    $('#b-me-restore').addEventListener('click', () => on.openPicker('restore'));
    $('#b-me-key').addEventListener('click', () => { if (this.confirm('key')) { this.fc.signOutOthers(); this.showKey = false; } this.renderMe(); });
    $('#b-me-link').addEventListener('click', () => { this.fc.linkCode(); this.renderMe(); });
    $('#b-me-uselink').addEventListener('click', () => on.openPicker('link'));
    $('#b-me-pk').addEventListener('click', () => this.fc.passkeySave());
    $('#b-me-pkin').addEventListener('click', () => this.fc.passkeySignIn());
    if (!hasPasskeys()) { $('#b-me-pk').hidden = true; $('#b-me-pkin').hidden = true; $('#b-ac-risk').hidden = true; }
    $('#b-me-pair').addEventListener('click', () => { this.fc.pairStart(deviceLabel()); this.renderMe(); });
    $('#b-pq-yes').addEventListener('click', () => { if (this.pairAsk) this.fc.approve(this.pairAsk.code); this.pairAsk = null; on.host.show('#online'); });
    $('#b-pq-no').addEventListener('click', () => { this.pairAsk = null; on.host.show('#online'); });
    this.fc.onPairInfo = p => {
      if (p.same) { this.note('That device is already signed in as you'); return; }
      this.pairAsk = p;
      $('#pq-title').textContent = `Sign in your ${p.dev} as ${this.fc.me?.name || 'you'}?`;
      $('#pq-text').textContent = `Say yes only if you are looking at your own ${p.dev} right now, and it shows the code ${fmtFc(p.code)}. It can then play as you and change your account.`;
      on.host.show('#pairq');
    };
    $('#b-me-forget').addEventListener('click', () => { if (this.confirm('forget')) this.fc.forget(); this.renderMe(); });
    $('#b-me-back').addEventListener('click', () => on.host.show(this.meFrom));
    // a shared link like ...?friend=ABCDEF sends that player a friend request once we are connected
    const q = new URLSearchParams(location.search), f = cleanFc(q.get('friend') || '');
    // a scanned QR code like ...?pair=ABCDEF: once connected, ask whether to sign that device in as us
    const pc = cleanFc(q.get('pair') || '');
    if (validFc(pc)) { this.pendingPair = pc; q.delete('pair'); try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch { /* ignore */ } }
    if (validFc(f)) {
      this.pendingAdd = f;
      q.delete('friend'); try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch { /* ignore */ }
    }
    if (!viewer) whenAgreed(() => this.fc.start()); // this makes the account on the server, so a new player accepts first
    setInterval(() => this.tick(), 1000);
  }

  openMe(from: string) { this.showKey = false; this.armed = ''; this.meFrom = from; this.note(''); this.on.host.show('#me'); this.acct.draw(); this.renderMe(); this.fc.send({ k: 'ac' }); }

  // ---------- the gamer tag ----------
  nameNote(t: string) { if (t) this.noteAt = Date.now(); for (const id of ['#nm-note', '#tg-note']) { const e = $(id), days = this.acct?.view?.tagIn || 0; e.textContent = t || (days > 0 ? `You can change it again in ${days} day${days > 1 ? 's' : ''}.` : days < 0 ? '4-way players keep their profile name.' : `Your gamer tag: ${TAG_RULE}. No two players can have the same one.`); } }
  /** ask for another gamer tag; the server says yes or no */
  rename(raw: string) {
    const n = raw.replace(/ +/g, ' ').trim(), at = document.activeElement; if (at instanceof HTMLInputElement) at.blur(); // so the box can show the answer
    if (!tagOk(n)) { this.on.saveName(this.on.savedName()); this.nameNote(`A gamer tag has ${TAG_RULE}`); return; }
    if (this.fc.connected && this.fc.me) { if (n !== this.fc.me.name) { this.nameNote('Checking…'); this.fc.rename(n); } }
    else { this.on.saveName(n); this.fc.wantName = n; this.nameNote('Checked as soon as you are online'); }
  }

  // two presses within 4 seconds for anything that removes or resets
  confirm(what: string) { const now = performance.now(); if (this.armed === what && now - this.armedAt < 4000) { this.armed = ''; return true; } this.armed = what; this.armedAt = now; return false; }

  note(t: string) {
    for (const id of ['#fr-note', '#iv-note', '#me-note', '#fw-note', '#cl-note', '#hs-note']) $(id).textContent = t;
    if (!this.on.host.current()) this.on.host.toast(t);
  }

  // what friends see about us, and invites that waited for the end of a match
  tick() {
    if (this.fc.link || this.fc.pair) this.renderLink();
    const o = this.on, inMatch = !!o.match, inRoom = !!o.client && !!o.lobby && !inMatch;
    const open = inRoom && o.isHost && o.lobby!.slots.some(s => s.s === 'open');
    this.fc.setStatus(inMatch ? 'match' : inRoom ? 'lobby' : 'menu', open);
    if (this.cur && this.cur.exp < Date.now()) { this.fc.drop(this.cur); this.cur = null; this.note('The invite ran out'); this.on.host.show(this.backTo); }
    const where = o.host.current();
    if (!this.cur && where && MENU_SCREENS.includes(where) && !o.match) { const i = this.fc.pending()[0]; if (i) this.incoming(i); }
  }

  render() {
    this.fw.sync();
    if (this.pendingPair && this.fc.connected && this.fc.me) { this.fc.pairInfo(this.pendingPair); this.pendingPair = ''; }
    if (this.pendingAdd && this.fc.connected && this.fc.me) {
      if (this.pendingAdd !== this.fc.me.code) { this.fc.add(this.pendingAdd); this.note(`Friend request sent to ${fmtFc(this.pendingAdd)}`); }
      this.pendingAdd = '';
    }
    $('#fr-code').textContent = this.fc.me ? fmtFc(this.fc.me.code) : this.fc.closed ? 'closed' : this.fc.connected ? '…' : 'connecting…';
    const box = $('#fr-list');
    const focused = this.focusKey(box);
    box.innerHTML = '';
    if (!this.fc.friends.length) {
      const p = document.createElement('p'); p.className = 'frempty';
      p.textContent = this.fc.me ? 'No friends yet. Add a friend with their code, or share yours on WhatsApp.' : 'Connecting to the friends list…';
      box.appendChild(p);
    }
    for (const f of this.fc.friends) {
      const b = this.row(f);
      b.addEventListener('click', () => this.openFriend(f.code));
      box.appendChild(b);
    }
    this.restoreFocus(box, focused);
    if ($('#invite').classList.contains('show')) this.renderInvite();
    if ($('#me').classList.contains('show')) this.renderMe();
    if ($('#friend').classList.contains('show') && this.sel) this.openFriend(this.sel.code, true);
    this.on.host.refocus();
  }

  row(f: FriendEntry) {
    const b = document.createElement('button'); b.className = 'mb fr' + (f.rel === 'in' ? ' req' : ''); b.dataset.code = f.code;
    const dot = document.createElement('i'); dot.className = 'dot ' + (f.rel === 'f' ? f.st || 'off' : '');
    const name = who(f.tag || '', f.name); name.classList.add('plate');
    const em = document.createElement('em');
    em.textContent = f.rel === 'in' ? 'wants to be friends' : f.rel === 'out' ? 'request sent' : f.rel === 'x' ? 'blocked' : STATUS_TEXT[f.st || 'off'] + (f.st === 'lobby' && f.open ? ' · seat free' : '');
    b.append(dot, name); if (f.clan) { const t = document.createElement('i'); t.className = 'ctag'; t.textContent = f.clan; b.append(t); } b.append(em);
    return b;
  }
  focusKey(box: HTMLElement) { const a = document.activeElement as HTMLElement | null; return a && box.contains(a) ? a.dataset.code || '' : ''; }
  restoreFocus(box: HTMLElement, code: string) { if (!code) return; const b = box.querySelector<HTMLElement>(`[data-code="${code}"]`); b?.focus({ preventScroll: true }); }

  // ---------- one friend's options ----------
  openFriend(code: string, refresh = false) {
    const f = this.fc.friends.find(x => x.code === code);
    if (!f) { if (refresh) this.on.host.show('#online'); return; }
    this.sel = f;
    $('#fd-name').textContent = f.name;
    $('#fd-text').textContent = `Friend code ${fmtFc(f.code)} · ` + (f.rel === 'in' ? 'wants to be your friend' : f.rel === 'out' ? 'waiting for them to accept' : f.rel === 'x' ? 'blocked: they cannot see you or send you anything' : STATUS_TEXT[f.st || 'off'] + (f.st === 'lobby' && f.open ? ', with a free seat' : ''));
    const acts = $('#fd-acts'); acts.innerHTML = '';
    const add = (label: string, fn: () => void, primary = false) => { const b = document.createElement('button'); b.className = 'mb' + (primary ? ' primary' : ''); b.textContent = label; b.addEventListener('click', fn); acts.appendChild(b); };
    const done = () => this.on.host.show('#online');
    if (f.rel === 'in') {
      add('Accept', () => { this.fc.accept(f.code); done(); }, true);
      add('Decline', () => { this.fc.remove(f.code); done(); });
      add('Block', () => { this.fc.block(f.code); done(); });
    } else if (f.rel === 'out') add('Cancel request', () => { this.fc.remove(f.code); done(); });
    else if (f.rel === 'x') add('Unblock', () => { this.fc.remove(f.code); done(); });
    else {
      if (f.st === 'lobby' && f.open) add('Ask to join', () => { this.fc.ask(f.code); this.note(`Asked ${f.name}: you join as soon as they let you in`); done(); }, true);
      add(this.armed === 'rm' + f.code ? 'Press again to remove' : 'Remove friend', () => { if (this.confirm('rm' + f.code)) { this.fc.remove(f.code); done(); } else this.openFriend(f.code, true); });
      add(this.armed === 'bl' + f.code ? 'Press again to block' : 'Block', () => { if (this.confirm('bl' + f.code)) { this.fc.block(f.code); done(); } else this.openFriend(f.code, true); });
    }
    add('Back', done);
    if (!refresh) this.on.host.show('#friend'); else this.on.host.refocus();
  }

  // ---------- inviting from the lobby ----------
  inviteInfo() {
    const l = this.on.lobby; if (!l) return '';
    const free = l.slots.filter(s => s.s === 'open').length;
    return `${teamsLabel(playerColors(l))} · ${WIN_MODES[winOf(l.win)].name}` + (free ? ` · ${free} free seat${free > 1 ? 's' : ''}` : '');
  }
  openInvite() {
    if (!this.on.client || !this.on.lobby || $('#lobby').classList.contains('show') === false) return;
    $('#iv-note').textContent = this.fc.connected ? '' : 'Not connected to the friends list right now.';
    this.renderInvite(); this.on.host.show('#invite');
  }
  renderInvite() {
    const box = $('#iv-list'), focused = this.focusKey(box);
    box.innerHTML = '';
    const friends = this.fc.friends.filter(f => f.rel === 'f').sort((a, b) => +(a.st === 'off') - +(b.st === 'off'));
    if (!friends.length) { const p = document.createElement('p'); p.className = 'frempty'; p.textContent = 'No friends yet: add them on the Online screen.'; box.appendChild(p); }
    const inRoom = new Set([...(this.on.client?.peerFc.values() || [])]);
    for (const f of friends) {
      const b = this.row(f);
      const here = inRoom.has(f.code);
      if (here) b.querySelector('em')!.textContent = 'in this room';
      else if (this.invited.has(f.code)) b.querySelector('em')!.textContent = 'invited';
      if (f.st === 'off' || here) (b as HTMLButtonElement).disabled = true;
      b.addEventListener('click', () => {
        const c = this.on.client; if (!c) return;
        this.fc.invite(f.code, c.code, this.inviteInfo()); this.invited.add(f.code); this.renderInvite(); this.on.host.refocus();
      });
      box.appendChild(b);
    }
    this.restoreFocus(box, focused);
  }

  // ---------- invites and join requests coming in ----------
  incoming(i: Incoming) {
    const o = this.on;
    if (i.k === 'ask' && !(o.client && o.isHost && o.lobby && !o.match)) { this.fc.decline(i); return; }
    // we asked to join them: their invite is the answer, so go straight in
    const asked = this.fc.asked.get(i.from);
    if (i.k === 'inv' && asked && Date.now() - asked < 120000) { this.fc.asked.delete(i.from); this.fc.drop(i); this.join(i); return; }
    const where = o.host.current();
    if (o.match || !where || !MENU_SCREENS.includes(where)) { o.host.toast(i.k === 'inv' ? `${i.name} invited you to play: answer after this match` : `${i.name} wants to join`); return; }
    if (this.cur) return;
    this.cur = i; this.backTo = where;
    $('#in-title').textContent = i.k === 'inv' ? `${i.name} invites you` : `${i.name} wants to join`;
    $('#in-text').textContent = i.k === 'inv' ? `${i.info ? i.info + '. ' : ''}Join their room?${o.client ? ' You will leave this room.' : ''}` : 'Let them into your room?';
    $('#b-in-yes').textContent = i.k === 'inv' ? 'Join' : 'Let in';
    $('#b-in-no').textContent = 'Not now';
    o.host.show('#incoming');
  }
  answer(yes: boolean) {
    const i = this.cur; if (!i) return;
    this.cur = null;
    if (!yes) { this.fc.decline(i); this.on.host.show(this.backTo); return; }
    this.fc.drop(i);
    if (i.k === 'inv') this.join(i);
    else {
      const c = this.on.client;
      if (c && this.on.lobby) this.fc.invite(i.from, c.code, this.inviteInfo());
      this.on.host.show('#lobby');
    }
  }
  join(i: Incoming) { if (!i.room) return; this.on.leave(); this.on.connect({ code: i.room }); }

  // ---------- my code, backup, privacy ----------
  renderMe() {
    if (this.wasOn !== this.fc.connected) { this.wasOn = this.fc.connected; this.acct.draw(); }
    const me = this.fc.me;
    $('#me-code').textContent = me ? fmtFc(me.code) : '…';
    $('#me-key').textContent = this.showKey ? fmtKey(this.fc.key()) : '20 letters to write down, for when nothing else works';
    $('#b-me-show').textContent = this.showKey ? 'Hide backup code' : 'Show backup code';
    $('#b-me-key').textContent = this.armed === 'key' ? 'Press again: devices, other passkeys and the old backup code stop working' : 'Sign out everything else';
    $('#b-new-no').textContent = this.armed === 'news' ? 'Press again: everything else is signed out' : 'No, sign it out';
    this.renderLink();
    $('#b-me-forget').textContent = this.armed === 'forget' ? 'Press again to close your account' : 'Forget me';
    this.on.host.refocus();
  }

  renderLink() {
    const mmss = (ms: number) => { const t = Math.ceil(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
    const now = Date.now(), l = this.fc.link, p = this.fc.pair;
    $('#me-link').textContent = l && l.exp > now ? `Sign-in code: ${fmtFc(l.code)} · type it on the other device within ${mmss(l.exp - now)}` : 'Get a code here and type it there, or let your phone scan this screen';
    const box = $('#me-qr');
    if (p && p.exp > now) {
      if (this.qrFor !== p.code) { this.qrFor = p.code; box.querySelector('.qr')!.innerHTML = qrSvg(location.origin + location.pathname + '?pair=' + p.code); }
      $('#me-qr-text').textContent = `Scan this with the camera of a phone where you play Brinkline. The phone asks you to approve this ${deviceLabel()}. Code ${fmtFc(p.code)}, valid for ${mmss(p.exp - now)}.`;
      box.hidden = false;
    } else { box.hidden = true; this.qrFor = ''; }
  }

  share() {
    const me = this.fc.me; if (!me) { this.note('Not connected to the friends list yet'); return; }
    const link = location.origin + location.pathname + '?friend=' + me.code;
    const text = `Add me on Brinkline: my friend code is ${fmtFc(me.code)}`;
    const nav: any = navigator;
    if (nav.share && matchMedia('(pointer: coarse)').matches) { nav.share({ title: 'Brinkline', text, url: link }).catch(() => {}); return; }
    if (nav.clipboard?.writeText) nav.clipboard.writeText(`${text} ${link}`).then(() => this.note(`Link copied: ${link}`), () => this.note(`Your link: ${link}`));
    else this.note(`Your link: ${link}`);
  }
}
