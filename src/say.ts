// Quick messages: ready-made lines that people in an online match send each other. No free typing.
// They travel beside the game orders, not inside them, so they never touch the simulation.
// The relay checks the line, limits how often one person may send, and passes team lines to the team only.

export type SayKey = 'attack' | 'help' | 'defend' | 'omw' | 'wait' | 'yes' | 'no' | 'luck' | 'gg' | 'nice' | 'thanks' | 'sorry' | 'truce' | 'leader' | 'minute';
// label: on the wheel. text: what the others read. place: marks where the sender is looking (team only)
export const SAYS: Record<SayKey, { label: string; text: string; place?: true }> = {
  attack: { label: 'Attack here', text: 'Attack here!', place: true },
  help: { label: 'Need help', text: 'I need help here!', place: true },
  defend: { label: 'Defend here', text: 'Defend here!', place: true },
  omw: { label: 'On my way', text: 'On my way' },
  wait: { label: 'Wait for me', text: 'Wait for me' },
  yes: { label: 'Yes', text: 'Yes' },
  no: { label: 'No', text: 'No' },
  luck: { label: 'Good luck', text: 'Good luck!' },
  gg: { label: 'Good game', text: 'Good game!' },
  nice: { label: 'Nice move', text: 'Nice move!' },
  thanks: { label: 'Thanks', text: 'Thanks!' },
  sorry: { label: 'Sorry', text: 'Sorry!' },
  truce: { label: 'Truce?', text: 'Truce?' },
  leader: { label: 'Get the leader', text: 'Everyone, get the leader!' },
  minute: { label: 'One minute', text: 'Back in one minute' },
};
export const SAY_KEYS = Object.keys(SAYS) as SayKey[]; // keep in sync with server/room.ts (test/say.ts checks it)
export const TEAM_SAYS: SayKey[] = ['attack', 'help', 'defend', 'omw', 'wait', 'yes', 'no'];
export const ALL_SAYS: SayKey[] = ['luck', 'nice', 'yes', 'no', 'minute', 'gg'];
export const FFA_SAYS: SayKey[] = ['truce', 'leader'];    // added when three or more sides are fighting
export const DUEL_SAYS: SayKey[] = ['thanks', 'sorry'];   // added otherwise

export interface SayMsg { k: 'say'; m: SayKey; all: boolean; x?: number; y?: number }
export interface Heard { pid: number; key: SayKey; all: boolean; x?: number; y?: number; t: number; n: number }
export const SAY_SHOW_MS = 7000;
const own = (o: object, k: unknown) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
export function validSay(d: any): d is SayMsg {
  return !!d && d.k === 'say' && own(SAYS, d.m) && typeof d.all === 'boolean' && (d.x === undefined || (Number.isFinite(d.x) && Number.isFinite(d.y)));
}

// Three messages at once, then one every few seconds. A little stricter than the relay's own limit,
// so what your screen shows as sent did go out.
export const SAY_BURST = 3, SAY_EVERY_MS = 3500;
export class SayLimit {
  tokens = SAY_BURST; last = 0;
  take(now: number) {
    this.tokens = Math.min(SAY_BURST, this.tokens + (now - this.last) / SAY_EVERY_MS); this.last = now;
    if (this.tokens < 1) return false;
    this.tokens--; return true;
  }
}
