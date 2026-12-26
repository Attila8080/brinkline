// What this player can pick: the sides they have, and the commander powers that are open to them.
// Sides come from the store (STORE below). Extra powers are never sold: solo missions open them
// (brinkline.unlocks: { side: [power keys] }).
// This only decides what the menus let you pick. Every copy of the game holds everything, so anyone can play against any side.
import { Side, SIDES, PowerKind, SIDE_KEYS, LAUNCH_POWERS, LOADOUT, LOADOUT_MAX, powersFor } from './data';

const KEY = 'brinkline.unlocks', CORE_KEY = 'brinkline.core', PACKS_KEY = 'brinkline.packs';

// What the store shows, and which sides are open. `state` is the one word to change:
//   included = everyone has it, soon and later = locked, the store says when. (There is no buying yet: no payments are connected.)
export interface StoreItem { id: string; name: string; price: string; state: 'included' | 'soon' | 'later'; info: string; sides?: Side[]; pics?: string[]; tags?: true }
export const STORE: StoreItem[] = [
  { id: 'base', name: 'United States and China', price: '', state: 'included', info: 'Two sides, every map and online play.', sides: ['us', 'china'] },
  { id: 'ashen', name: 'Ashen expansion', price: '£1.49', state: 'soon', info: 'One more side, with its own superweapon and campaign.', sides: ['ashen'], pics: ['hauler'] },
  { id: 'recast', name: 'Recast expansion', price: '£1.49', state: 'soon', info: 'One more side, with its own superweapon and campaign.', sides: ['android'], pics: ['paragon'] },
  { id: 'alien', name: 'Alien expansion', price: '£2.99', state: 'later', info: 'Three more sides in one pack, each with its own superweapon and campaign.', sides: ['elders', 'shards', 'veil'], pics: ['elders_strider', 'shards_strider', 'strider'] },
  { id: 'victory', name: 'Victory Pack', price: '99p', state: 'soon', info: 'Ways to celebrate a win, and a designer for your own player tag. Looks only.', tags: true },
];

const read = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: nothing kept */ } };

// the four original players have every side (set when their 4-way profile signs in)
export const isCore = () => read(CORE_KEY) === 1;
const listeners: (() => void)[] = [];
export function onUnlock(f: () => void) { listeners.push(f); }
export function setCore(on: boolean) { if (on === isCore()) return; write(CORE_KEY, on ? 1 : 0); for (const f of listeners) f(); }

// packs this account owns, as the server last said (ids of STORE)
const myPacks = (): string[] => { const v = read(PACKS_KEY); return Array.isArray(v) ? v : []; };
export function setPacks(ids: string[]) { if (ids.join() === myPacks().join()) return; write(PACKS_KEY, ids); for (const f of listeners) f(); }

export const itemOpen = (i: StoreItem) => i.state === 'included' || (!!i.sides && isCore()) || myPacks().includes(i.id);
export const sideOpen = (s: Side) => STORE.some(i => i.sides?.includes(s) && itemOpen(i));
/** the sides this player can pick, in the order of SIDES */
export const openSides = (): Side[] => SIDE_KEYS.filter(sideOpen);

export function unlockedPowers(): Partial<Record<Side, PowerKind[]>> {
  const v = read(KEY); return v && typeof v === 'object' ? v : {};
}
/** a mission opened these powers for this side (kept forever; repeats are ignored) */
export function unlockPowers(side: Side, ids: PowerKind[]) {
  if (!ids.length) return;
  const all = unlockedPowers(), have = new Set(all[side] || []);
  for (const k of ids) have.add(k);
  all[side] = [...have];
  write(KEY, all);
}
/** the powers this player can bring as that side, in the order of POWER_SETS */
export function openPowers(side: Side): PowerKind[] {
  const own = unlockedPowers()[side], have = [...LAUNCH_POWERS[side], ...(Array.isArray(own) ? own : [])];
  return powersFor(side).filter(k => have.includes(k));
}
// The mission that opens each locked power (a mission's `newPowers` has to match). US: Training. Other sides: their own missions 2 to 6, one each.
const US_MISSION: Partial<Record<PowerKind, number>> = { spy: 4, screen: 6, airlift: 6, promote: 8, aircover: 8, tankdrop: 9, gunship: 9, cruise: 9 };
const PACK_MISSION: Partial<Record<Side, Partial<Record<PowerKind, number>>>> = {
  ashen: { flare: 2, mask: 3, repair: 4, bounty: 5, wrecks: 6 },
  android: { takeover: 2, scrap: 3, sentry: 4, flare: 5, overclock: 6 },
  veil: { flare: 2, blackout: 3, fade: 4, mirage: 5, airlift: 6 },
  shards: { overcharge: 2, flare: 3, mirror: 4, barrage: 5, stasis: 6 },
  elders: { blood: 2, flare: 3, barrage: 4, wall: 5, quake: 6 },
};
export function opensIn(side: Side, k: PowerKind): string {
  if (side === 'us') return `Training mission ${US_MISSION[k]}`;
  const own = PACK_MISSION[side]?.[k]; // the paid campaigns
  return `${SIDES[side].short} mission ${own ?? powersFor(side).filter(p => !LAUNCH_POWERS[side].includes(p)).indexOf(k) + 2}`;
}
/** what a player brings who did not choose: the side's usual powers that are open, topped up to a full wheel */
export function usualPowers(side: Side): PowerKind[] {
  const open = openPowers(side), usual = open.filter(k => LOADOUT[side].includes(k));
  const l = [...usual, ...open.filter(k => !usual.includes(k))].slice(0, LOADOUT_MAX);
  return open.filter(k => l.includes(k));
}
