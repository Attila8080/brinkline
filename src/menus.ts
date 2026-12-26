// Simple or Advanced menus (Attila, 26 Dec). Simple shows only what a player needs to start a match; Advanced is every option.
// New players start in Simple. Anyone who played before this arrived keeps Advanced, and keeps it for free.
// Who is new comes from consent.ts, which looks at the device's saved data before anything else writes to it.
import { agreed } from './consent';
const KEY = 'brinkline.menus', VET = 'brinkline.menus.vet';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: nothing kept */ } };

// Advanced can become something new players buy (the purchase plan). Selling has not started, so the lock is OFF:
// set this to true to lock it. Players from before Simple existed, and the four core players, always have it.
export const ADVANCED_LOCKED = false;

if (get(KEY) !== 'simple' && get(KEY) !== 'advanced') {
  const played = !agreed().fresh; // consent.ts decided it from what was stored before the game wrote anything
  // automated browser tests drive every option, so they start in Advanced unless they ask for Simple
  const tests = typeof navigator !== 'undefined' && navigator.webdriver;
  put(KEY, played || tests ? 'advanced' : 'simple');
  if (played) put(VET, '1');
}
export const veteran = () => get(VET) === '1';

let level: 'simple' | 'advanced' = get(KEY) === 'simple' ? 'simple' : 'advanced';
const listeners: (() => void)[] = [];
export const isSimple = () => level === 'simple';
export const menuLevel = () => level;
export function setMenuLevel(v: 'simple' | 'advanced') {
  if (v === level) return;
  level = v; put(KEY, v);
  document.body.classList.toggle('simple', v === 'simple');
  for (const f of listeners) f();
}
export function onMenuLevel(f: () => void) { listeners.push(f); }
if (typeof document !== 'undefined') document.body.classList.toggle('simple', level === 'simple');
