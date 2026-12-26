// What the player agreed to: the player agreement (EULA) and, apart from it, being counted in the match statistics.
// New players answer on the welcome page before anything is sent. People who played before that page existed stay
// counted once a notice has told them, and can switch it off there or in Settings.
// Import this first in main.ts: it looks at what this browser had stored before the game writes anything.

/** raise when the agreement changes in a way that matters: everyone is asked again */
export const EULA_VER = 1;
const KEY = 'brinkline.agreed';
/** the answer as it is stored. Versioned and self-contained, so an account can carry it later */
export interface Agreed { v: 1; eula: number; on: string; stats: boolean; told: boolean; fresh: boolean } // eula: version accepted, 0 = not. on: the day. told: the notice was shown. fresh: a new player, asked on the welcome page

const today = () => new Date().toISOString().slice(0, 10);
function read(): Agreed {
  const fresh: Agreed = { v: 1, eula: 0, on: '', stats: false, told: false, fresh: true };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.v === 1) return { v: 1, eula: +s.eula || 0, on: String(s.on || ''), stats: s.stats === true, told: s.told === true, fresh: s.fresh === true };
    const played = Object.keys(localStorage).some(k => k.startsWith('brinkline.'));
    const a: Agreed = played ? { ...fresh, stats: true, fresh: false } : fresh;
    localStorage.setItem(KEY, JSON.stringify(a)); return a; // now, because the game is about to store settings and would look played
  } catch { return fresh; }
}
let now = read();
const waiting: (() => void)[] = [], watching: (() => void)[] = [];
const skip = typeof window !== 'undefined' && !!(window as any).__agreed; // automated tests start past these pages
function set(a: Partial<Agreed>) { now = { ...now, ...a }; try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* private mode: asked again next time */ } for (const f of watching) f(); }

export const skipAsk = () => skip;
export const agreed = (): Readonly<Agreed> => now;
/** a new player who has not accepted yet: nothing may be sent */
export const mustAsk = () => !skip && now.fresh && now.eula < EULA_VER;
/** someone who played before the welcome page existed and has not seen the notice */
export const mustTell = () => !skip && !now.fresh && !now.told;
/** may this player's matches go into the totals? */
export const counted = () => now.stats && (now.fresh ? now.eula > 0 : now.told);
export function accept(stats: boolean) { set({ eula: EULA_VER, on: today(), stats, told: true }); for (const f of waiting.splice(0)) f(); }
export function tell(stats: boolean) { set({ told: true, on: today(), stats }); }
export function setCounted(on: boolean) { set({ stats: on, told: true }); }
/** run now, or as soon as a new player has accepted */
export function whenAgreed(f: () => void) { if (mustAsk()) waiting.push(f); else f(); }
export function onCounted(f: () => void) { watching.push(f); }
