// Every solo campaign: Training (free) and the paid packs. Which missions are open, what comes next, and what a pack keeps shut.
// Saved progress is one list for all of them (mission-kit.ts), so a mission's id is never renamed or used again.
import { Side } from './data';
import { MissionDef, loadProgress } from './mission-kit';
import { TRAINING } from './missions';
import { ASHEN } from './campaign-ashen';
import { RECAST } from './campaign-recast';
import { VEIL, SHARDS, ELDERS, FINALE } from './campaign-drift';
import { STORE, itemOpen, openSides } from './unlocks';

export interface Campaign {
  key: string; name: string; side?: Side; // side: who you play as (none: you choose)
  who: string; // one line under the name
  missions: MissionDef[];
  pack?: string; // the store item it comes with (none: free)
  free?: number; // how many of its first missions anyone may play
  after?: string[]; // campaigns that have to be finished first
  title?: string; // what finishing it earns: a title, never strength
}
export const CAMPAIGNS: Campaign[] = [
  { key: 'us', name: 'Training', side: 'us', who: 'Camp Kestrel · you play the US', missions: TRAINING },
  { key: 'ashen', name: 'Salvage Rights', side: 'ashen', who: 'You play the Ashen', missions: ASHEN, pack: 'Ashen expansion', free: 1, title: 'Lord of the Yards' },
  { key: 'android', name: 'Waking', side: 'android', who: 'You play the Recast', missions: RECAST, pack: 'Recast expansion', free: 1, title: 'Nobody\'s Machine' },
  { key: 'veil', name: 'Into the Dust', side: 'veil', who: 'You play the Veil', missions: VEIL, pack: 'Alien expansion', free: 1, title: 'Huntmaster' },
  { key: 'shards', name: 'The Choir', side: 'shards', who: 'You play the Shards', missions: SHARDS, pack: 'Alien expansion', title: 'First Voice' },
  { key: 'elders', name: 'The Harvest', side: 'elders', who: 'You play the Elders', missions: ELDERS, pack: 'Alien expansion', title: 'Keeper of the Hollow' },
  { key: 'finale', name: 'Last Signal', who: 'You play any side you own', missions: FINALE, pack: 'Alien expansion', after: ['veil', 'shards', 'elders'], title: 'The Last Word' },
];
export const campaignOf = (def: MissionDef) => CAMPAIGNS.find(c => c.missions.includes(def))!;
export const campaignBy = (key: string) => CAMPAIGNS.find(c => c.key === key) || CAMPAIGNS[0];
/** does this player have the pack (or is there none to have) */
export const owned = (c: Campaign) => { const i = STORE.find(s => s.name === c.pack); return !i || itemOpen(i); };
export const doneIn = (c: Campaign, p = loadProgress()) => c.missions.filter(m => p.done[m.id]).length;
export const finished = (c: Campaign, p = loadProgress()) => doneIn(c, p) === c.missions.length;
/** why a mission is shut, or '' when it can be played. The one before it has to be won; past the free ones the pack is needed */
export function shut(def: MissionDef, p = loadProgress()): string {
  const c = campaignOf(def), i = c.missions.indexOf(def);
  if (i >= (c.free || 0) && !owned(c)) return `Part of the ${c.pack}`;
  const first = (c.after || []).map(campaignBy).find(a => !finished(a, p)); if (first) return `Finish ${first.name} to open`;
  return i > 0 && !p.done[c.missions[i - 1].id] ? `Win mission ${i} to open` : '';
}
export const isOpen = (def: MissionDef, p = loadProgress()) => !shut(def, p);
export const missionById = (id: string) => CAMPAIGNS.flatMap(c => c.missions).find(m => m.id === id);
/** the one after it in the same campaign, if it can be played */
export const nextMission = (def: MissionDef) => { const c = campaignOf(def), n = c.missions[c.missions.indexOf(def) + 1]; return n && isOpen(n) ? n : null; };
/** the first mission that is open and not won yet */
export const upNext = (c: Campaign, p = loadProgress()) => c.missions.find(m => isOpen(m, p) && !p.done[m.id]) || null;
/** the sides to choose from where a mission lets you */
export const sidesFor = (def: MissionDef): Side[] => (def.anySide ? openSides() : [def.side || 'us']);
