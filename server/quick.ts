// Quick Match: one press and the relay finds you a game.
// The matchmaker (one per relay: a Durable Object in production, a plain object in the Node relay) only
// knows which public rooms still have free seats. It hands a player the fullest open room, or a new code.
// The room itself runs the lobby (see Room.quick in room.ts): it seats people as they arrive, counts down,
// fills the empty seats with AI and starts the match. No player can change the settings or remove anyone.

import { MAX_PEERS, randomCode } from './room';

export const QUICK_TIMES = {
  wait: 45 * 1000,    // after this long the empty seats go to the AI (if 2+ people are in)
  full: 3 * 1000,     // a full room starts after this short "get ready"
  minLeft: 10 * 1000, // someone who arrives late always gets at least this long to see the lobby
}; // an object so tests can shorten the waits
export const QUICK_AI = 'normal';
export const QUICK_DELAY = 5;             // input delay in ticks, as in a normal online room (src/online-ui.ts)
const STALE_MS = 2 * 60 * 1000;           // a room the matchmaker has not heard about for this long is forgotten

export interface QuickPick { code: string; create: boolean }

export class Matchmaker {
  // room code -> free seats, and when the room last told us
  open = new Map<string, { free: number; t: number }>();

  constructor(public taken: (code: string) => boolean = () => false) {}

  // a player wants a game: the fullest room with a free seat, or a fresh code. `skip` = codes that just refused us.
  pick(skip: string[] = [], now = Date.now()): QuickPick {
    for (const c of skip) this.open.delete(c);
    for (const [c, r] of this.open) if (now - r.t > STALE_MS || r.free <= 0) this.open.delete(c);
    let best = '', bestFree = 99;
    for (const [c, r] of this.open) if (r.free < bestFree) { best = c; bestFree = r.free; }
    if (best) { const r = this.open.get(best)!; r.free--; return { code: best, create: false }; } // optimistic: the room corrects it
    let code = randomCode();
    for (let i = 0; i < 20 && (this.open.has(code) || this.taken(code)); i++) code = randomCode();
    this.open.set(code, { free: MAX_PEERS - 1, t: now });
    return { code, create: true };
  }

  // rooms report after every join and leave; 0 free = full, started or closed
  report(code: string, free: number, now = Date.now()) {
    if (free > 0) this.open.set(code, { free, t: now });
    else this.open.delete(code);
  }

  get searching() { return [...this.open.values()].reduce((n, r) => n + (MAX_PEERS - r.free), 0); }
}

// The match a quick room starts with: every person and AI on their own side (free for all), a random map,
// total destruction, normal speed, random weather. Same shape as a host's start message, so the relay's
// checkStart() cleans it and picks the seed exactly as for any other room.
export function quickStartCfg(peers: { id: number; name: string; side?: string; clan?: string }[], fillAi: boolean, sides = ['us']) {
  const n = fillAi ? MAX_PEERS : peers.length;
  const players: any[] = [], roll = new Uint8Array(MAX_PEERS); crypto.getRandomValues(roll); // each AI gets a random side
  for (let i = 0; i < n; i++) {
    const p = peers[i];
    players.push(p ? { pid: i, name: p.name, peer: p.id, team: i, color: i, side: p.side, clan: p.clan } : { pid: i, ai: QUICK_AI, team: i, color: i, side: sides[roll[i] % sides.length] });
  }
  return { players, delay: QUICK_DELAY, mode: 'ffa', speed: 'normal', map: 'random', win: 'destroy', weather: 'random' };
}
