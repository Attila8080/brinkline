// Online screens: name, create/join, the controller-friendly code picker, and the lobby.
// The host's browser owns the lobby (who sits where, AI seats, mode) and tells everyone else.

import { SPEEDS, SpeedKey, SPEED_NAMES } from './data';
import { mapsFor } from './map';
import { RelayClient, NetEvent, Lobby, SlotState, emptyLobby, seatPeer, unseatPeer, canStart, buildMatch, lobbyPlayers, cleanCode, cleanName, relayUrl, CODE_ALPHABET, CODE_LEN, MatchCfg } from './net';
import { OnlineMatch } from './match';
import { Game } from './game';
import { TEAM_COLORS } from './data';

export interface UiHost {
  show(id: string | null): void;
  setGame(g: Game | null, m: OnlineMatch | null): void;
  refocus(): void;
  prevMode(): Game['mode'];
}

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const NAME_KEY = 'brinkline.name';
const ONLINE_DELAY = 5; // ticks (250 ms) between an order and it happening: covers typical home Wi-Fi

export class OnlineUi {
  client: RelayClient | null = null;
  lobby: Lobby | null = null;
  match: OnlineMatch | null = null;
  code = '';
  armedKick = -1; armedAt = 0;
  welcomed = false;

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
    name.addEventListener('change', () => this.saveName(name.value));
    name.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });
    $('#b-online').addEventListener('click', () => this.open());
    $('#b-on-back').addEventListener('click', () => host.show('#start'));
    $('#b-create').addEventListener('click', () => this.connect({ create: true }));
    $('#b-join').addEventListener('click', () => this.openJoin(''));
    $('#b-del').addEventListener('click', () => { this.code = this.code.slice(0, -1); this.renderCode(); });
    $('#b-join-go').addEventListener('click', () => this.joinCode());
    $('#b-join-back').addEventListener('click', () => host.show('#online'));
    $('#b-speed').addEventListener('click', () => { if (this.lobby && this.isHost) { const ks = Object.keys(SPEEDS) as SpeedKey[]; this.lobby.speed = ks[(ks.indexOf(this.lobby.speed || 'normal') + 1) % ks.length]; this.pushLobby(); } });
    $('#b-map').addEventListener('click', () => {
      if (!this.lobby || !this.isHost) return;
      const ids = ['random', ...mapsFor(lobbyPlayers(this.lobby)).map(m => m.id)];
      const cur = ids.indexOf(this.lobby.map || 'random');
      this.lobby.map = ids[(cur + 1) % ids.length]; this.pushLobby();
    });
    $('#b-mode').addEventListener('click', () => { if (this.lobby && this.isHost) { this.lobby.mode = this.lobby.mode === 'ffa' ? '2v2' : 'ffa'; this.pushLobby(); } });
    $('#b-start').addEventListener('click', () => this.start());
    $('#b-leave').addEventListener('click', () => { this.leave(); host.show('#online'); });
    $('#b-msg-ok').addEventListener('click', () => host.show(this.client ? '#lobby' : '#online'));
    if (!url) {
      $('#on-status').textContent = 'Online play is not switched on yet: the game server has not been set up. Playing against the AI works as normal.';
      for (const id of ['#b-create', '#b-join']) $<HTMLButtonElement>(id).disabled = true;
    }
    // a shared link like ...?room=ABCDE opens the join screen with the code filled in
    const room = cleanCode(new URLSearchParams(location.search).get('room') || '');
    if (room.length === CODE_LEN && url) setTimeout(() => this.openJoin(room), 0);
  }

  get isHost() { return !!this.client && this.client.isHost; }
  savedName() { try { return localStorage.getItem(NAME_KEY) || 'Commander ' + (10 + Math.floor(Math.random() * 90)); } catch { return 'Commander'; } }
  saveName(n: string) { const c = cleanName(n) || 'Commander'; $<HTMLInputElement>('#on-name').value = c; try { localStorage.setItem(NAME_KEY, c); } catch { /* private mode */ } return c; }

  open() { this.host.show('#online'); }

  openJoin(code: string) {
    this.code = cleanCode(code); this.renderCode(); $('#join-err').textContent = '';
    this.host.show('#join');
  }
  typeLetter(ch: string) { if (this.code.length < CODE_LEN) { this.code += ch; this.renderCode(); } }
  renderCode() {
    const boxes = [...document.querySelectorAll<HTMLElement>('#code-boxes i')];
    boxes.forEach((b, i) => { b.textContent = this.code[i] || ''; b.classList.toggle('cur', i === this.code.length); });
  }
  joinCode() {
    if (this.code.length !== CODE_LEN) { $('#join-err').textContent = `The code has ${CODE_LEN} letters`; return; }
    this.connect({ code: this.code });
  }

  // keys while a menu is open: typing a code on the join screen; the name box types normally
  menuKey(e: KeyboardEvent): boolean {
    if (document.activeElement === $('#on-name')) return e.key !== 'Escape';
    if (!$('#join').classList.contains('show')) return false;
    const k = e.key.toUpperCase();
    if (k.length === 1 && CODE_ALPHABET.includes(k)) { this.typeLetter(k); e.preventDefault(); return true; }
    if (e.key === 'Backspace') { this.code = this.code.slice(0, -1); this.renderCode(); e.preventDefault(); return true; }
    if (e.key === 'Enter') { this.joinCode(); e.preventDefault(); return true; }
    if (e.key === 'Escape') { this.host.show('#online'); return true; }
    return false;
  }

  connect(p: { create?: boolean; code?: string }) {
    const url = relayUrl(location.search); if (!url) return;
    this.leave();
    const name = this.saveName($<HTMLInputElement>('#on-name').value);
    const c = new RelayClient(url);
    this.client = c; this.welcomed = false;
    c.onEvent = e => { if (this.client === c) this.onNet(e); };
    c.open({ ...p, name });
    this.message('Connecting', p.create ? 'Making a room…' : `Looking for room ${p.code}…`, false);
  }

  leave() {
    this.client?.close(); this.client = null; this.lobby = null; this.match = null;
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
        if (c.isHost) { this.lobby = emptyLobby({ id: c.you, name: c.peers.get(c.you) || 'Host' }); this.pushLobby(); }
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
      case 'msg':
        if (e.from !== c.host) break; // only the host speaks for the lobby
        if (e.d.k === 'lobby' && e.d.l && Array.isArray(e.d.l.slots)) { this.lobby = e.d.l; this.renderLobby(); }
        if (e.d.k === 'start' && e.d.cfg) this.begin(e.d.cfg);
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

  renderLobby() {
    const l = this.lobby, c = this.client;
    if (!c) return;
    $('#lb-code').textContent = c.code;
    const link = location.origin + location.pathname + '?room=' + c.code;
    $('#lb-share').textContent = `Friends join with code ${c.code} (Play online → Join with code), or open ${link}`;
    const box = $('#lb-seats');
    const focused = [...box.children].indexOf(document.activeElement as Element);
    box.innerHTML = '';
    if (!l) { box.textContent = 'Waiting for the host…'; return; }
    let pid = 0;
    l.slots.forEach((s, i) => {
      const b = document.createElement('button'); b.className = 'mb seat';
      const dot = document.createElement('i'); dot.className = 'dot';
      const filled = s.s === 'human' || s.s === 'ai';
      dot.style.background = filled ? TEAM_COLORS[pid] : 'transparent';
      if (filled) pid++;
      const label = document.createElement('span');
      const hint = document.createElement('em');
      if (s.s === 'human') {
        label.textContent = s.name + (s.peer === c.you ? ' (you)' : '') + (s.peer === c.host ? ' · host' : '');
        hint.textContent = this.isHost && s.peer !== c.you ? (this.armedKick === i ? 'press again to remove' : 'remove?') : '';
      } else if (s.s === 'ai') { label.textContent = `AI (${s.level})`; hint.textContent = this.isHost ? 'change' : ''; }
      else if (s.s === 'open') { label.textContent = 'Open seat'; hint.textContent = this.isHost ? 'add AI' : 'waiting for a friend'; }
      else { label.textContent = 'Closed'; hint.textContent = this.isHost ? 'open' : ''; }
      const team = l.mode === '2v2' ? (i < 2 ? 'Team A · ' : 'Team B · ') : '';
      label.textContent = `${i + 1}. ${team}${label.textContent}`;
      b.append(dot, label, hint);
      if (this.isHost) b.addEventListener('click', () => this.cycleSeat(i)); else b.disabled = true;
      box.appendChild(b);
    });
    $('#b-mode').textContent = l.mode === 'ffa' ? 'Mode: free-for-all' : 'Mode: 2v2 (seats 1-2 vs 3-4)';
    $<HTMLButtonElement>('#b-mode').disabled = !this.isHost;
    $('#b-speed').textContent = `Speed: ${SPEED_NAMES[(l.speed && Object.prototype.hasOwnProperty.call(SPEEDS, l.speed) ? l.speed : 'normal') as SpeedKey]}`;
    $<HTMLButtonElement>('#b-speed').disabled = !this.isHost;
    const mapId = typeof l.map === 'string' ? l.map : 'random', fit = mapsFor(lobbyPlayers(l)).find(m => m.id === mapId);
    $('#b-map').textContent = `Map: ${fit ? fit.name : 'Random'}`;
    $<HTMLButtonElement>('#b-map').disabled = !this.isHost;
    const why = canStart(l);
    $<HTMLButtonElement>('#b-start').disabled = !this.isHost || !!why;
    $('#lb-note').textContent = !this.isHost ? 'Waiting for the host to start the match.' : why || 'Empty seats stay empty. AI seats play on every screen. Press a seat to change it.';
    if (focused >= 0 && box.children[focused]) (box.children[focused] as HTMLElement).focus({ preventScroll: true });
    this.host.refocus();
  }

  start() {
    const l = this.lobby, c = this.client;
    if (!l || !c || !this.isHost || canStart(l)) return;
    const seed = (Math.floor(Math.random() * 0x7fffffff) | 1) >>> 0;
    const cfg = buildMatch(l, seed, ONLINE_DELAY);
    c.lock();
    c.send({ k: 'start', cfg });
    this.begin(cfg);
  }

  begin(cfg: MatchCfg) {
    const c = this.client!;
    if (!cfg.players.some(p => p.peer === c.you)) { this.leave(); this.message('Match started without you', 'All seats were taken.'); return; }
    const m = new OnlineMatch(c, cfg, () => { const g = this.match?.game; return g ? [g.selections, g.mainDevice()] : [0, 'unknown']; });
    this.match = m;
    m.game.mode = this.host.prevMode();
    m.onLost = () => { m.game.toast('Connection lost'); m.game.netLost = true; };
    this.host.setGame(m.game, m);
  }
}
