// Power unlocks earned in the solo story. The power collection (what is owned, experience, the radial
// loadout) belongs to the powers code; Training only reports what a finished mission opened.
// Until the collection is built every power is open in multiplayer, so this just records the unlocks
// on this device (brinkline.unlocks: { side: [power keys] }) for the collection to read later.
import { Side, PowerKind } from './data';

const KEY = 'brinkline.unlocks';

export function unlockedPowers(): Partial<Record<Side, PowerKind[]>> {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

/** a mission opened these powers for this side (kept forever; repeats are ignored) */
export function unlockPowers(side: Side, ids: PowerKind[]) {
  if (!ids.length) return;
  const all = unlockedPowers(), have = new Set(all[side] || []);
  for (const k of ids) have.add(k);
  all[side] = [...have];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode: nothing kept */ }
}
