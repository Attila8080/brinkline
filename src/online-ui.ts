// Online screens: name, create/join, the controller-friendly code picker, and the lobby.
// The host's browser owns the lobby (who sits where, AI seats, mode) and tells everyone else.

import { counted, whenAgreed } from './consent';
import { BUILD } from './rec-ui';
import { SPEEDS, SpeedKey, SPEED_NAMES, TEAM_COLORS, COLOR_NAMES, TEAM_PRESETS, TeamsKey, WIN_MODES, WIN_KEYS, winOf, teamsLabel, WEATHER_SETTINGS, WEATHER_KEYS, weatherOf, SIDES, sideOf, Side } from './data';
import { mapsFor, setOfChoice } from './map';
import { openSides } from './unlocks';
import { RelayClient, NetEvent, Lobby, SlotState, emptyLobby, seatPeer, unseatPeer, canStart, buildMatch, lobbyPlayers, slotColors, slotSides, setSlotSide, playerColors, applyPreset, cleanCode, cleanName, relayUrl, CODE_ALPHABET, CODE_LEN, MatchCfg } from './net';
import { OnlineMatch } from './match';
import { Game } from './game';
import { FriendsUi } from './friends-ui';
import { who } from './tags';
import { FC_LEN, KEY_LEN, RECOVER_LEN, fmtFc } from './friends';

export interface UiHost {
  show(id: string | null): void;
  current(): string | null;   // the open menu screen, null while playing
  toast(text: string): void;  // a short note on the battlefield (shown only during a match)
  setGame(g: Game | null, m: OnlineMatch | null): void;
  refocus(): void;
  prevMode(): Game['mode'];
  mySide(): Side;             // the side picked on this device
}

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const NAME_KEY = 'brinkline.name';
const ONLINE_DELAY = 5; // ticks (250 ms) between an order and it happening: covers typical home Wi-Fi

export class OnlineUi {
  client: RelayClient | null = null;
  lobby: Lobby | null = null;
  match: OnlineMatch | null = null;
  onName: () => void = () => {}; // the name changed (it is on the player's tag)
  code = '';
  armedKick = -1; armedAt = 0;
  welcomed = false;
  friends: FriendsUi | null = null;
  pick: 'room' | 'friend' | 'restore' | 'link' = 'room'; // what the letter picker is for
  pickBack = '#start';

  get pickLen() { return this.pick === 'room' ? CODE_LEN : this.pick === 'friend' ? FC_LEN : this.pick === 'link' ? RECOVER_LEN : KEY_LEN; } // a sign-in code has 6 letters, a recovery code 8

  constructor(public host: UiHost) {
    const url = relayUrl(location.search);
    // letter grid for the code picker
    const grid = $('#letters');
    for (const ch of CODE_ALPHABET) {
      const b = document.createElement('button'); b.className = 'mb'; b.textContent = ch;
      b.addEventListener('click', () => this.typeLetter(ch));
      grid.appendChild(b);
    }
    const name = $<HTMLInputElement>('#on-name');
    name.value = this.savedName();
    name.addEventListener('change', () => { if (this.friends) setTimeout(() => this.friends!.rename(name.value)); else this.saveName(name.value); });
    name.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });
    $('#b-on-back').addEventListener('click', () => host.show('#start'));
    $('#b-create').addEventListener('click', () => this.connect({ create: true }));
    $('#b-quick').addEventListener('click', () => this.connect({ quick: true }));
    $('#b-qm-cancel').addEventListener('click', () => { this.leave(); host.show('#start'); });
    $('#b-qm-ai').addEventListener('click', () => { this.client?.send({ k: 'qgo' }); $<HTMLButtonElement>('#b-qm-ai').disabled = true; });
    $('#b-join').addEventListener('click', () => this.openJoin(''));
    $('#b-del').addEventListener('click', () => { this.code = this.code.slice(0, -1); this.renderCode(); });
    $('#b-join-go').addEventListener('click', () => this.joinCode());
    $('#b-join-back').addEventListener('click', () => host.show(this.pickBack));
    $('#b-speed').addEventListener('click', () => { if (this.lobby && this.isHost) { const ks = Object.keys(SPEEDS) as SpeedKey[]; this.lobby.speed = ks[(ks.indexOf(this.lobby.speed || 'normal') + 1) % ks.length]; this.pushLobby(); } });
    $('#b-map').addEventListener('click', () => {
      if (!this.lobby || !this.isHost) return;
      const set = setOfChoice(this.lobby.map), ids = ['random-' + set, ...mapsFor(lobbyPlayers(this.lobby), set).map(m => m.id)];
      const cur = ids.indexOf(this.lobby.map || 'random-flat');
      this.lobby.map = ids[(cur + 1) % ids.length]; this.pushLobby();
    });
    // Terrain: Flat (the first 9 maps), Elevated (high ground, iso view only) or Large (Frontier maps); switching sets picks a random map of the set
    $('#b-terrain').addEventListener('click', () => {
      if (!this.lobby || !this.isHost) return;
      this.lobby.map = 'random-' + ({ flat: 'elev', elev: 'large', large: 'flat' } as const)[setOfChoice(this.lobby.map)]; this.pushLobby();
    });
    // Teams: cycles the presets that fit the number of players (free for all, 2v2, 1v2, 1v3, ...)
    $('#b-mode').addEventListener('click', () => {
      const l = this.lobby; if (!l || !this.isHost) return;
      const n = lobbyPlayers(l), ks = (Object.keys(TEAM_PRESETS) as TeamsKey[]).filter(k => TEAM_PRESETS[k].n.includes(n));
      const at = ks.indexOf(l.mode as TeamsKey);
      applyPreset(l, ks[(at + 1) % ks.length]); this.pushLobby();
    });
    $('#b-win').addEventListener('click', () => { const l = this.lobby; if (!l || !this.isHost) return; l.win = WIN_KEYS[(WIN_KEYS.indexOf(winOf(l.win)) + 1) % WIN_KEYS.length]; this.pushLobby(); });
    $('#b-weather').addEventListener('click', () => { const l = this.lobby; if (!l || !this.isHost) return; l.weather = WEATHER_KEYS[(WEATHER_KEYS.indexOf(weatherOf(l.weather)) + 1) % WEATHER_KEYS.length]; this.pushLobby(); });
    $('#b-supers').addEventListener('click', () => { const l = this.lobby; if (!l || !this.isHost) return; l.supers = l.supers === false; this.pushLobby(); });
    $('#b-start').addEventListener('click', () => this.start());
    $('#b-leave').addEventListener('click', () => { this.leave(); host.show('#start'); });
    $('#b-msg-ok').addEventListener('click', () => host.show(this.client ? '#lobby' : '#start'));
    if (!url) {
      $('#on-status').textContent = 'Online play is not switched on yet: the game server has not been set up. Playing against the AI works as normal.';
      for (const id of ['#b-quick', '#b-create', '#b-join']) $<HTMLButtonElement>(id).disabled = true;
    }
    // a shared link like ...?room=ABCDE opens the join screen with the code filled in
    const room = cleanCode(new URLSearchParams(location.search).get('room') || '');
    if (room.length === CODE_LEN && url) whenAgreed(() => setTimeout(() => this.openJoin(room), 0));
    if (url) this.friends = new FriendsUi(this, url);
  }

  get isHost() { return !!this.client && this.client.isHost; }
  savedName() { try { return localStorage.getItem(NAME_KEY) || 'Commander ' + (10 + Math.floor(Math.random() * 90)); } catch { return 'Commander'; } }
  saveName(n: string) { const c = cleanName(n) || 'Commander'; const box = $<HTMLInputElement>('#on-name'); if (document.activeElement !== box) box.value = c; try { localStorage.setItem(NAME_KEY, c); } catch { /* private mode */ } this.onName(); return c; }

  open() { this.host.show('#online'); }

  openJoin(code: string) { this.openPicker('room', code); }
  // one letter picker for room codes (5), friend codes (6) and backup codes (20)
  openPicker(kind: OnlineUi['pick'], code = '') {
    this.pick = kind;
    this.pickBack = kind === 'restore' || kind === 'link' ? '#me' : kind === 'room' ? '#start' : '#online';
    this.code = cleanCode(code).slice(0, this.pickLen);
    $('#join-title').textContent = kind === 'room' ? 'Join a room' : kind === 'friend' ? 'Add a friend' : kind === 'link' ? 'Sign in with a code' : 'Use a backup code';
    $('#join-sub').textContent = kind === 'room' ? 'Type the 5-letter code, or pick the letters below.' : kind === 'friend' ? 'Type your friend\'s 6-letter friend code, or pick the letters below. They accept, then you see when they are online.' : kind === 'link' ? 'On a device where you are signed in, open Friends → My code and press Sign in on another device. Type the 6-letter code it shows. If you were sent a recovery code, type its 8 letters.' : 'Type the 20-letter backup code from your other device. This device then becomes that player, with their friend code and friends.';
    $('#b-join-go').textContent = kind === 'room' ? 'Join' : kind === 'friend' ? 'Send request' : kind === 'link' ? 'Sign in' : 'Restore';
    const boxes = $('#code-boxes'); boxes.innerHTML = ''; boxes.classList.toggle('long', this.pickLen > 6);
    for (let i = 0; i < this.pickLen; i++) boxes.appendChild(document.createElement('i'));
    this.renderCode(); $('#join-err').textContent = '';
    this.host.show('#join');
  }
  typeLetter(ch: string) { if (this.code.length < this.pickLen) { this.code += ch; this.renderCode(); } }
  renderCode() {
    const boxes = [...document.querySelectorAll<HTMLElement>('#code-boxes i')];
    boxes.forEach((b, i) => { b.textContent = this.code[i] || ''; b.classList.toggle('cur', i === this.code.length); });
  }
  joinCode() {
    if (this.code.length !== this.pickLen && !(this.pick === 'link' && this.code.length === FC_LEN)) { $('#join-err').textContent = `The code has ${this.pick === 'link' ? '6 or 8' : this.pickLen} letters`; return; }
    const f = this.friends;
    if (this.pick === 'room') this.connect({ code: this.code });
    else if (this.pick === 'friend' && f) {
      if (f.fc.add(this.code)) { f.note(`Friend request sent to ${fmtFc(this.code)}`); this.host.show('#online'); }
      else $('#join-err').textContent = 'Not connected to the friends list right now: try again in a moment';
    } else if (this.pick === 'restore' && f) { f.fc.restore(this.code); f.note('Restoring…'); this.host.show('#me'); }
    else if (this.pick === 'link' && f) { f.fc.useLink(this.code); f.note('Signing in…'); this.host.show('#me'); }
  }
  // B / Escape on the online screens; true when handled here
  back(): boolean {
    const cur = this.host.current();
    if (cur === '#join') { this.host.show(this.pickBack); return true; }
    if (cur === '#me') { this.host.show(this.friends?.meFrom || '#online'); return true; }
    if (cur === '#friend' || cur === '#pairq' || cur === '#fourway') { this.host.show('#online'); return true; }
    if (cur === '#scores' || cur === '#clan') { this.host.show('#start'); return true; }
    if (cur === '#invite') { this.host.show('#lobby'); return true; }
    if (cur === '#quick') { this.leave(); this.host.show('#start'); return true; }
    if (cur === '#incoming') { this.friends?.answer(false); return true; }
    return false;
  }
  // Y on a controller
  alt() { if (this.host.current() === '#lobby') this.friends?.openInvite(); }

  // keys while a menu is open: typing a code on the join screen; the name box types normally
  menuKey(e: KeyboardEvent): boolean {
    if (document.activeElement === $('#on-name') || document.activeElement?.closest('#cl-form input')) return e.key !== 'Escape';
    if (this.host.current() === '#lobby' && e.key.toLowerCase() === 'i') { this.alt(); e.preventDefault(); return true; }
    if (!$('#join').classList.contains('show')) return false;
    const k = e.key.toUpperCase();
    if (k.length === 1 && CODE_ALPHABET.includes(k)) { this.typeLetter(k); e.preventDefault(); return true; }
    if (e.key === 'Backspace') { this.code = this.code.slice(0, -1); this.renderCode(); e.preventDefault(); return true; }
    if (e.key === 'Enter') { this.joinCode(); e.preventDefault(); return true; }
    if (e.key === 'Escape') { this.host.show(this.pickBack); return true; }
    return false;
  }

  async connect(p: { create?: boolean; code?: string; quick?: boolean }) {
    const url = relayUrl(location.search); if (!url) return;
    this.leave();
    this.friends?.rename($<HTMLInputElement>('#on-name').value); // a gamer tag typed just now goes first, so the room shows it
    const name = this.saveName($<HTMLInputElement>('#on-name').value);
    const c = new RelayClient(url);
    this.client = c; this.welcomed = false;
    c.onEvent = e => { if (this.client === c) this.onNet(e); };
    this.message('Connecting', p.quick ? 'Finding a game…' : p.create ? 'Making a room…' : `Looking for room ${p.code}…`, false);
    // a one-use ticket from the friends hub lets friends in the room see a verified tick beside our name
    const t = this.friends ? await this.friends.fc.ticket() : '';
    if (this.client !== c) return;
    c.open({ ...p, name, t, skip: !counted(), build: BUILD });
  }

  leave() {
    this.client?.close(); this.client = null; this.lobby = null; this.match = null;
    this.stopQuickTimer();
  }

  // Quick Match lobby: the relay seats people, counts down and starts; we only show it
  qNames: string[] = []; qTags: string[] = []; qMax = 4; qDue = 0; qSince = 0; qTimer: any = null;
  stopQuickTimer() { if (this.qTimer) { clearInterval(this.qTimer); this.qTimer = null; } }
  renderQuick() {
    const c = this.client; if (!c) return;
    const box = $('#qm-seats'); box.innerHTML = '';
    for (let i = 0; i < this.qMax; i++) {
      const d = document.createElement('div'), n = this.qNames[i];
      const dot = document.createElement('i'); dot.className = 'dot'; dot.style.background = 'transparent';
      if (n) { d.append(who(this.qTags[i], n, TEAM_COLORS[i])); if (i === this.qNames.indexOf(c.peers.get(c.you) || '\u0000')) d.append(' (you)'); }
      else d.append(dot, 'Searching…');
      if (!n) d.className = 'empty';
      box.appendChild(d);
    }
    const left = this.qDue ? Math.max(0, Math.ceil((this.qDue - performance.now()) / 1000)) : -1;
    const alone = this.qNames.length < 2, waited = (performance.now() - this.qSince) / 1000;
    $('#qm-status').textContent = !alone
      ? (left > 0 ? `${this.qNames.length} of ${this.qMax} players found. Starting in ${left} s.` : 'Starting…')
      : waited > 45 ? 'Nobody else is looking right now. Keep waiting, or play the AI now.' : 'Looking for players…';
    const ai = $<HTMLButtonElement>('#b-qm-ai');
    const showAi = alone && waited > 20;
    if (ai.hidden === showAi) { ai.hidden = !showAi; this.host.refocus(); }
  }

  message(title: string, text: string, ok = true) {
    $('#msg-title').textContent = title; $('#msg-text').textContent = text;
    $('#b-msg-ok').style.display = ok ? '' : 'none';
    this.host.show('#msg');
  }

  onNet(e: NetEvent) {
    if (this.match) { this.match.handle(e); return; }
    const c = this.client!;
    switch (e.k) {
      case 'welcome':
        this.welcomed = true;
        if (c.quick) {
          c.send({ k: 'side', s: this.host.mySide() });
          this.qNames = [c.peers.get(c.you) || 'You']; this.qTags = [c.peerTag.get(c.you) || '']; this.qDue = 0; this.qSince = performance.now();
          $<HTMLButtonElement>('#b-qm-ai').hidden = true; $<HTMLButtonElement>('#b-qm-ai').disabled = false;
          this.host.show('#quick'); this.renderQuick();
          this.stopQuickTimer(); this.qTimer = setInterval(() => { if (this.client === c && !this.match) this.renderQuick(); else this.stopQuickTimer(); }, 250);
          break;
        }
        if (c.isHost) { this.lobby = emptyLobby({ id: c.you, name: c.peers.get(c.you) || 'Host' }); this.setSide(0, this.host.mySide()); }
        else c.send({ k: 'side', s: this.host.mySide() });
        this.host.show('#lobby'); this.renderLobby();
        break;
      case 'peer':
        if (this.isHost && this.lobby) {
          if (!seatPeer(this.lobby, { id: e.id, name: e.name })) c.kick(e.id);
          this.pushLobby();
        }
        break;
      case 'gone':
        if (this.isHost && this.lobby) { unseatPeer(this.lobby, e.id); this.pushLobby(); }
        else this.renderLobby();
        break;
      case 'q':
        this.qNames = e.names; this.qTags = e.tags; this.qMax = e.max; this.qDue = e.left >= 0 ? performance.now() + e.left : 0;
        this.renderQuick();
        break;
      case 'msg':
        // in a Quick Match only the relay can start the match (players cannot send a start)
        if (c.quick) { if (e.d && e.d.k === 'start' && e.d.cfg) this.begin(e.d.cfg, e.d.rec === true); break; }
        // a player picked their colour: the host checks it is their own seat and updates the lobby
        if (this.isHost && this.lobby && e.d && e.d.k === 'col') { const i = this.lobby.slots.findIndex(s => s.s === 'human' && s.peer === e.from); if (i >= 0) this.setColor(i, e.d.c); break; }
        if (this.isHost && this.lobby && e.d && e.d.k === 'side') { const i = this.lobby.slots.findIndex(s => s.s === 'human' && s.peer === e.from); if (i >= 0) this.setSide(i, e.d.s); break; }
        if (e.from !== c.host) break; // only the host speaks for the lobby
        if (e.d.k === 'lobby' && e.d.l && Array.isArray(e.d.l.slots)) { this.lobby = e.d.l; this.renderLobby(); }
        if (e.d.k === 'start' && e.d.cfg) this.begin(e.d.cfg, e.d.rec === true);
        break;
      case 'nostart':
        this.renderLobby();
        $('#lb-note').textContent = 'Could not start: ' + e.msg;
        break;
      case 'error': {
        const was = this.welcomed;
        this.client = null; this.lobby = null;
        this.message(was ? 'You left the room' : 'Could not join', e.msg);
        break;
      }
      case 'closed':
        this.client = null; this.lobby = null;
        this.message(this.welcomed ? 'Connection lost' : 'Could not reach the game server', this.welcomed ? 'The connection to the room dropped.' : 'Check your internet connection and try again.');
        break;
    }
  }

  pushLobby() { if (this.client && this.lobby) { this.client.send({ k: 'lobby', l: this.lobby }); this.renderLobby(); } }

  cycleSeat(i: number) {
    const l = this.lobby; if (!l || !this.isHost) return;
    const s = l.slots[i];
    if (s.s === 'human') {
      if (s.peer === this.client!.you) return;
      if (this.armedKick === i && performance.now() - this.armedAt < 4000) { this.client!.kick(s.peer); this.armedKick = -1; }
      else { this.armedKick = i; this.armedAt = performance.now(); }
      this.renderLobby(); return;
    }
    const order: SlotState[] = [{ s: 'open' }, { s: 'ai', level: 'recruit' }, { s: 'ai', level: 'easy' }, { s: 'ai', level: 'normal' }, { s: 'ai', level: 'hard' }, { s: 'closed' }];
    const key = (x: SlotState) => x.s === 'ai' ? 'ai-' + x.level : x.s;
    const at = order.findIndex(o => key(o) === key(s));
    l.slots[i] = order[(at + 1) % order.length];
    this.pushLobby();
  }

  setColor(i: number, c: unknown) {
    const l = this.lobby; if (!l || typeof c !== 'number' || !(c >= 0 && c <= 3)) return;
    l.colors = slotColors(l); l.colors[i] = Math.floor(c); l.mode = 'custom';
    this.pushLobby();
  }
  // seat colour button: the host can change any seat's colour; everyone else only their own
  cycleColor(i: number) {
    const l = this.lobby, c = this.client; if (!l || !c) return;
    const next = (slotColors(l)[i] + 1) % 4, s = l.slots[i];
    if (this.isHost) this.setColor(i, next);
    else if (s.s === 'human' && s.peer === c.you) c.send({ k: 'col', c: next });
  }

  setSide(i: number, s: unknown) {
    const l = this.lobby; if (!l) return;
    setSlotSide(l, i, s);
    this.pushLobby();
  }
  // the side of my own seat
  lobbySide(): Side { const l = this.lobby, i = l ? l.slots.findIndex(s => s.s === 'human' && s.peer === this.client?.you) : -1; return i >= 0 ? slotSides(l!)[i] : this.host.mySide(); }
  // side button (steps through the sides open on this device): the host can change any seat's; everyone else only their own
  cycleSide(i: number) {
    const l = this.lobby, c = this.client; if (!l || !c) return;
    const open = openSides(), next = open[(open.indexOf(slotSides(l)[i]) + 1) % open.length], s = l.slots[i];
    if (this.isHost) this.setSide(i, next);
    else if (s.s === 'human' && s.peer === c.you) c.send({ k: 'side', s: next });
  }

  renderLobby() {
    const l = this.lobby, c = this.client;
    if (!c) return;
    $('#lb-code').textContent = c.code;
    const link = location.origin + location.pathname + '?room=' + c.code;
    $('#lb-share').textContent = (this.friends ? 'Press Invite friends, or share the code: ' : '') + `friends join with code ${c.code} (Online → Join with code), or open ${link}`;
    const box = $('#lb-seats');
    const focused = [...box.children].indexOf(document.activeElement as Element);
    box.innerHTML = '';
    if (!l) { box.textContent = 'Waiting for the host…'; return; }
    const cols = slotColors(l), sides = slotSides(l);
    l.slots.forEach((s, i) => {
      const b = document.createElement('button'); b.className = 'mb seat';
      const filled = s.s === 'human' || s.s === 'ai';
      // colour = allegiance: same colour, same team
      const cb = document.createElement('button'); cb.className = 'mb colbtn';
      const dot = document.createElement('i'); dot.className = 'dot'; dot.style.background = filled ? TEAM_COLORS[cols[i]] : 'transparent';
      cb.append(dot, document.createTextNode(filled ? COLOR_NAMES[cols[i]] : '—'));
      const mine = s.s === 'human' && s.peer === c.you;
      if (filled && (this.isHost || mine)) cb.addEventListener('click', () => this.cycleColor(i)); else cb.disabled = true;
      cb.title = 'Colour = team. Players with the same colour are allies';
      box.appendChild(cb);
      // who they fight as: decides which units they can train
      const sb = document.createElement('button'); sb.className = 'mb sidebtn';
      sb.textContent = filled ? SIDES[sides[i]].short : '—'; sb.title = filled ? `${SIDES[sides[i]].name}: ${SIDES[sides[i]].info}` : '';
      if (filled && (this.isHost || mine)) sb.addEventListener('click', () => this.cycleSide(i)); else sb.disabled = true;
      box.appendChild(sb);
      const label = document.createElement('span'), num = `${i + 1}. `; let plate: HTMLElement | null = null;
      const hint = document.createElement('em');
      if (s.s === 'human') {
        const friend = s.peer !== c.you && !!this.friends?.fc.isFriend(c.peerFc.get(s.peer));
        const fc = c.peerFc.get(s.peer); // set only when the friends hub vouched for this player
        plate = who(c.peerTag.get(s.peer) || '', s.name, TEAM_COLORS[cols[i]]); plate.classList.add('plate');
        label.textContent = (fc ? ` ${fmtFc(fc)}` : ' (guest)') + (s.peer === c.you ? ' (you)' : '') + (friend ? ' ✓ friend' : '') + (s.peer === c.host ? ' · host' : '');
        hint.textContent = this.isHost && s.peer !== c.you ? (this.armedKick === i ? 'press again to remove' : 'remove?') : '';
      } else if (s.s === 'ai') { label.textContent = `AI (${s.level})`; hint.textContent = this.isHost ? 'change' : ''; }
      else if (s.s === 'open') { label.textContent = 'Open seat'; hint.textContent = this.isHost ? 'add AI' : 'waiting for a friend'; }
      else { label.textContent = 'Closed'; hint.textContent = this.isHost ? 'open' : ''; }
      if (plate) b.append(num, plate, label, hint);
      else { label.textContent = num + label.textContent; b.append(label, hint); }
      if (this.isHost) b.addEventListener('click', () => this.cycleSeat(i)); else b.disabled = true;
      box.appendChild(b);
    });
    // values only: the labels are on the rows of the Battlefield and Rules panels
    const teams = teamsLabel(playerColors(l)), win = WIN_MODES[winOf(l.win)].name, weather = WEATHER_SETTINGS[weatherOf(l.weather)].name;
    const supers = l.supers === false ? 'Off' : 'On', speed = SPEED_NAMES[(l.speed && Object.prototype.hasOwnProperty.call(SPEEDS, l.speed) ? l.speed : 'normal') as SpeedKey];
    const mapId = typeof l.map === 'string' ? l.map : 'random-flat', set = setOfChoice(mapId), fit = mapsFor(lobbyPlayers(l), set).find(m => m.id === mapId);
    const pack = ({ flat: 'Flat', elev: 'Elevated', large: 'Large' } as const)[set], map = fit ? fit.name : 'Random';
    for (const [id, t] of [['#b-mode', teams], ['#b-win', win], ['#b-weather', weather], ['#b-supers', supers], ['#b-speed', speed], ['#b-map', map], ['#b-terrain', pack]]) {
      const b = $<HTMLButtonElement>(id); if (b.textContent !== t) b.textContent = t; b.disabled = !this.isHost;
    }
    const card = (id: string, a: string, b: string) => { const c = $(id); c.querySelector('.cs')!.textContent = a; c.querySelector('.cs2')!.textContent = b; };
    card('#lc-bf', `${map} · ${pack.toLowerCase()}`, `weather ${weather.toLowerCase()}${this.isHost ? '' : ' · set by the host'}`);
    card('#lc-rules', win, `${teams} · ${speed.toLowerCase().replace(/ \(.*\)/, '')} speed · superweapons ${supers.toLowerCase()}`);
    const why = canStart(l);
    $<HTMLButtonElement>('#b-start').disabled = !this.isHost || !!why;
    // a short line under START MATCH; how seats work is on the seats themselves (press a seat to change it)
    const filled = l.slots.filter(x => x.s === 'human' || x.s === 'ai').length;
    $('#lb-note').textContent = !this.isHost ? 'waiting for the host to start' : why || `${filled} of ${l.slots.length} seats filled · you are the host · press a seat to change it`;
    if (focused >= 0 && box.children[focused]) (box.children[focused] as HTMLElement).focus({ preventScroll: true });
    this.host.refocus();
  }

  start() {
    const l = this.lobby, c = this.client;
    if (!l || !c || !this.isHost || canStart(l)) return;
    // the relay checks the settings, picks the random seed and starts the match on every screen, ours too
    const cfg = { ...buildMatch(l, 0, ONLINE_DELAY), map: typeof l.map === 'string' ? l.map : 'random-flat' };
    c.send({ k: 'start', cfg });
    $<HTMLButtonElement>('#b-start').disabled = true;
    $('#lb-note').textContent = 'Starting…';
  }

  begin(cfg: MatchCfg, rec = false) {
    const c = this.client!;
    this.stopQuickTimer();
    if (!cfg.players.some(p => p.peer === c.you)) { this.leave(); this.message('Match started without you', 'All seats were taken.'); return; }
    const m = new OnlineMatch(c, cfg, () => { const g = this.match?.game; return g ? [g.selections, g.mainDevice()] : [0, 'unknown']; });
    this.match = m; m.game.recording = rec;
    m.game.mode = this.host.prevMode();
    m.onLost = () => { m.game.toast('Connection lost'); m.game.netLost = true; };
    this.host.setGame(m.game, m);
  }
}
