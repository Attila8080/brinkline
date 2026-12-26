// Relay client: talks to the small WebSocket relay that forwards lobby and lockstep messages.
// The relay only ever sees room codes, nicknames and game orders. Players never connect to each other,
// so nobody learns anyone else's IP address. No DOM in here, so Node tests use it too.

import { SPEEDS, SpeedKey, WinKey, winOf, TeamsKey, TEAM_PRESETS, WeatherSetting, weatherOf, Side, sideOf } from './data';
import { AiLevel } from './ai';
import { cleanTag } from './tagcode';
import { pickMap, mapsFor, isRandom, setOfChoice } from './map';

// Easy to read and to pick on a controller: no 0/O, 1/I/L, 5/S, 2/Z, 8/B lookalikes.
export const CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY';
export const CODE_LEN = 5;
export const MAX_PLAYERS = 4;
export const NAME_MAX = 16;
export const PROTOCOL = 15; // keep in sync with server/room.ts: the relay starts matches and picks the seed

export function cleanCode(s: string) { return s.toUpperCase().split('').filter(ch => CODE_ALPHABET.includes(ch)).join('').slice(0, CODE_LEN); }
export function cleanName(s: string) { return s.replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, NAME_MAX); }

export interface Peer { id: number; name: string; fc?: string; tag?: string } // fc: friend code, tag: insignia, both vouched for by the friends hub
export type SlotState =
  | { s: 'open' } | { s: 'closed' }
  | { s: 'human'; peer: number; name: string }
  | { s: 'ai'; level: Exclude<AiLevel, 'passive'> };
export type Mode = TeamsKey | 'custom'; // team preset, or 'custom' once someone picks a colour by hand

export interface Lobby { slots: SlotState[]; mode: Mode; speed?: SpeedKey; map?: string; colors?: number[]; sides?: Side[]; win?: WinKey; weather?: WeatherSetting; supers?: boolean }

export interface MatchPlayer { pid: number; name: string; peer?: number; ai?: AiLevel; team: number; color?: number; side?: Side }
export interface MatchCfg { seed: number; mode: Mode; players: MatchPlayer[]; delay: number; speed?: SpeedKey; map?: string; win?: WinKey; weather?: WeatherSetting; supers?: boolean }
// any value a peer sends that is not a known speed falls back to normal
export const speedOf = (k: unknown): number => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(SPEEDS, k) ? SPEEDS[k as SpeedKey] : 1);

// The host owns the lobby: it fills slots as people join and tells everyone the layout.
export function emptyLobby(host: Peer): Lobby {
  return { mode: 'ffa', colors: [0, 1, 2, 3], win: 'destroy', weather: 'random', supers: true, slots: [{ s: 'human', peer: host.id, name: host.name }, { s: 'open' }, { s: 'ai', level: 'normal' }, { s: 'closed' }] };
}
export function seatPeer(l: Lobby, p: Peer): boolean {
  if (l.slots.some(s => s.s === 'human' && s.peer === p.id)) return true;
  let i = l.slots.findIndex(s => s.s === 'open');
  if (i < 0) i = l.slots.findIndex(s => s.s === 'ai'); // an AI gives its seat to a person
  if (i < 0) return false;
  l.slots[i] = { s: 'human', peer: p.id, name: p.name };
  setSlotSide(l, i, 'us'); // until they say otherwise
  return true;
}
export function unseatPeer(l: Lobby, peer: number) {
  l.slots = l.slots.map(s => (s.s === 'human' && s.peer === peer ? { s: 'open' } : s));
}
export function lobbyPlayers(l: Lobby) { return l.slots.filter(s => s.s === 'human' || s.s === 'ai').length; }
const clampCol = (c: unknown, i: number) => (typeof c === 'number' && c >= 0 && c <= 3 ? Math.floor(c) : i);
// colour (= team) of every seat
export function slotColors(l: Lobby) { return l.slots.map((_, i) => clampCol(l.colors?.[i], i)); }
// who every seat fights as (US, China)
export function slotSides(l: Lobby): Side[] { return l.slots.map((_, i) => sideOf(l.sides?.[i])); }
export function setSlotSide(l: Lobby, i: number, s: unknown) { l.sides = slotSides(l); l.sides[i] = sideOf(s); }
// colours of the filled seats only, in player order
export function playerColors(l: Lobby) { const c = slotColors(l); return l.slots.flatMap((s, i) => (s.s === 'human' || s.s === 'ai' ? [c[i]] : [])); }
// apply a team preset: colours follow the filled seats in order (seat 1 keeps its colour)
export function applyPreset(l: Lobby, k: TeamsKey) {
  l.mode = k;
  const c = slotColors(l), first = c[0], others = [0, 1, 2, 3].filter(x => x !== first);
  let n = 0;
  l.colors = l.slots.map((s, i) => { if (s.s !== 'human' && s.s !== 'ai') return c[i]; const p = TEAM_PRESETS[k].seats[n++] ?? n - 1; return p === 0 ? first : others[(p - 1) % 3]; });
}
export function canStart(l: Lobby) {
  const n = lobbyPlayers(l);
  if (n < 2) return 'Need at least two players (people or AI)';
  if (new Set(playerColors(l)).size < 2) return 'Everyone has the same colour: at least two colours (sides) are needed';
  return '';
}
// slot order -> player ids; 2v2 = seats 1+2 against seats 3+4
export function buildMatch(l: Lobby, seed: number, delay: number): MatchCfg {
  const players: MatchPlayer[] = [];
  l.slots.forEach((s, i) => {
    if (s.s !== 'human' && s.s !== 'ai') return;
    const pid = players.length;
    const team = slotColors(l)[i]; // the same colour = the same team
    const side = slotSides(l)[i];
    if (s.s === 'human') players.push({ pid, name: s.name, peer: s.peer, team, color: team, side });
    else players.push({ pid, name: `AI (${s.level})`, ai: s.level, team, color: team, side });
  });
  return resolveMap({ seed, mode: l.mode, players, delay, speed: l.speed || 'normal', win: winOf(l.win), weather: weatherOf(l.weather), supers: l.supers !== false, map: mapsFor(players.length).some(m => m.id === l.map) || isRandom(l.map) ? l.map : 'random-' + setOfChoice(l.map) });
}
// The host asks for a map (or 'random'); the relay picks the seed, and every screen rolls the same
// random map from it. A map that does not fit the player count also becomes a random one.
export function resolveMap(cfg: MatchCfg): MatchCfg {
  const n = cfg.players.length;
  // 'random' (Quick Match) = any map of both sets; a map that does not fit the player count = a random one of its set
  const want = typeof cfg.map === 'string' && (mapsFor(n).some(m => m.id === cfg.map) || isRandom(cfg.map)) ? cfg.map : 'random-' + setOfChoice(cfg.map);
  return { ...cfg, map: pickMap(want, n, cfg.seed) };
}

export type NetEvent =
  | { k: 'welcome'; code: string; you: number; host: number; peers: Peer[]; quick?: boolean }
  | { k: 'q'; names: string[]; tags: string[]; max: number; left: number } // Quick Match lobby: who is in, and ms until the start (-1 = waiting for one more)
  | { k: 'peer'; id: number; name: string; fc?: string; tag?: string }
  | { k: 'gone'; id: number }
  | { k: 'error'; msg: string }
  | { k: 'nostart'; msg: string }
  | { k: 'closed' }
  | { k: 'msg'; from: number; d: any };

export class RelayClient {
  ws: WebSocket | null = null;
  code = ''; you = -1; host = -1; quick = false;
  peers = new Map<number, string>();
  peerFc = new Map<number, string>(); // verified friend codes of the people in the room
  peerTag = new Map<number, string>(); // their insignia (a tag code); not set = none, show the plain one
  onEvent: (e: NetEvent) => void = () => {};
  closedByMe = false;

  constructor(public url: string) {}

  open(params: { create?: boolean; code?: string; quick?: boolean; name: string; t?: string; skip?: boolean; build?: string }) { // skip: leave me out of the match statistics
    const u = new URL(this.url.replace(/\/+$/, '') + '/ws');
    if (params.create) u.searchParams.set('create', '1');
    if (params.code) u.searchParams.set('code', params.code);
    if (params.quick) u.searchParams.set('quick', '1');
    u.searchParams.set('name', cleanName(params.name) || 'Player');
    u.searchParams.set('v', String(PROTOCOL));
    if (params.t) u.searchParams.set('t', params.t);
    if (params.skip) u.searchParams.set('ns', '1');
    if (params.build) u.searchParams.set('b', params.build); // a match is only recorded when everyone plays the same version
    const ws = new WebSocket(u.toString());
    this.ws = ws;
    ws.onmessage = ev => {
      let m: any; try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (!m || typeof m !== 'object') return;
      switch (m.k) {
        case 'welcome':
          this.code = m.code; this.you = m.you; this.host = m.host; this.quick = !!m.quick;
          for (const p of m.peers) { this.peers.set(p.id, p.name); if (typeof p.fc === 'string') this.peerFc.set(p.id, p.fc); if (cleanTag(p.tag)) this.peerTag.set(p.id, p.tag); }
          this.onEvent(m); break;
        case 'peer': this.peers.set(m.id, m.name); if (typeof m.fc === 'string') this.peerFc.set(m.id, m.fc); if (cleanTag(m.tag)) this.peerTag.set(m.id, m.tag); this.onEvent(m); break;
        case 'gone': this.peers.delete(m.id); this.peerFc.delete(m.id); this.peerTag.delete(m.id); this.onEvent(m); break;
        case 'error': this.onEvent(m); break;
        case 'q':
          if (Array.isArray(m.names)) this.onEvent({ k: 'q', names: m.names.slice(0, 4).map((n: unknown) => String(n).slice(0, 16)), tags: m.names.slice(0, 4).map((_: unknown, i: number) => cleanTag(m.tags?.[i])), max: Number(m.max) || 4, left: typeof m.left === 'number' ? m.left : -1 });
          break;
        case 'nostart': this.onEvent({ k: 'nostart', msg: String(m.msg || '').slice(0, 100) }); break;
        case 'm': this.onEvent({ k: 'msg', from: m.f, d: m.d }); break;
      }
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; if (!this.closedByMe) this.onEvent({ k: 'closed' }); } };
    ws.onerror = () => { /* onclose follows */ };
  }

  send(d: any) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(d)); }
  kick(peer: number) { this.send({ k: 'kick', id: peer }); }
  close() { this.closedByMe = true; try { this.ws?.close(); } catch { /* ignore */ } this.ws = null; }
  get isHost() { return this.you === this.host; }
}

// Where the relay lives: ?relay=... on the page URL wins (for testing), then the address baked in at build time.
declare const __RELAY_URL__: string;
export function relayUrl(search = ''): string {
  const q = new URLSearchParams(search).get('relay');
  const built = typeof __RELAY_URL__ === 'string' ? __RELAY_URL__ : '';
  const u = (q || built || '').trim();
  return u.replace(/^http/, 'ws');
}
