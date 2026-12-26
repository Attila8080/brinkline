// Player tags (insignia): the parts a tag is made of, and the short code that carries one.
// A tag is only a list of picks from these lists, so nothing a player types or draws can reach anyone else.
// Shared by the game and the relay. Lists only ever grow at the END: a tag saved today must look the same later.

const COLOURS = ['Olive', 'Dark olive', 'Black', 'Charcoal', 'Steel', 'Snow', 'Sand', 'Brown', 'Maroon', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Navy', 'Purple'] as const;
const LISTS = {
  shape: ['Plain', 'Armour', 'Torn', 'Dagger', 'Pill'],
  base: COLOURS,
  pat: ['None', 'Camo', 'Hazard', 'Slash', 'Rivets', 'Hive', 'Radar', 'Embers', 'Flames', 'Ribbon'],
  patc: COLOURS,
  rim: COLOURS,
  emb: ['Crown', 'Bolt', 'Star', 'Skull', 'Duck', 'Sight', 'Flame', 'Shield', 'Spade', 'Tank', 'Wasp', 'Phoenix', 'Warrior'],
  embc: COLOURS,
  disc: COLOURS,
  ttl: ['No title', 'Dune Marshal', 'Sand Shark', 'Tank Whisperer', 'Bunker Goblin', 'Mast Hunter', 'Crate Thief', 'Armchair General', 'Battle Hardened', 'The Sting', 'From the Ashes', 'Lame Duck'],
} as const;
export type Part = keyof typeof LISTS;
export const PARTS = Object.keys(LISTS) as Part[]; // also the order of the letters in the code
export const TAG_LISTS: Record<Part, readonly string[]> = LISTS;
/** a tag: which entry of each list is picked */
export type Tag = Record<Part, number>;
export type Shape = typeof LISTS.shape[number];
export type Colour = typeof COLOURS[number];
export type Pattern = typeof LISTS.pat[number];
export type Emblem = typeof LISTS.emb[number];

/** 'BT' and one character per part, e.g. BT10482C238 */
export const encodeTag = (t: Tag) => 'BT' + PARTS.map(k => t[k].toString(36)).join('').toUpperCase();
/** the tag behind a code, or null when it is not exactly a valid one */
export function decodeTag(code: unknown): Tag | null {
  if (typeof code !== 'string' || !/^BT[0-9A-Z]{9}$/.test(code) || code.length !== PARTS.length + 2) return null;
  const t = {} as Tag;
  for (const [i, k] of PARTS.entries()) { const v = parseInt(code[i + 2], 36); if (v >= LISTS[k].length) return null; t[k] = v; }
  return t;
}
/** the code when it is valid, otherwise '' (no tag) */
export const cleanTag = (code: unknown): string => (decodeTag(code) ? code as string : '');

export function makeTag(shape: Shape, base: Colour, pat: Pattern, patc: Colour, rim: Colour, emb: Emblem, embc: Colour, disc: Colour, ttl: typeof LISTS.ttl[number]): string {
  const picks: Record<Part, string> = { shape, base, pat, patc, rim, emb, embc, disc, ttl };
  return encodeTag(Object.fromEntries(PARTS.map(k => [k, TAG_LISTS[k].indexOf(picks[k])])) as Tag);
}

/** what a player without a tag of their own wears */
export const DEFAULT_TAG = makeTag('Plain', 'Dark olive', 'Slash', 'Olive', 'Olive', 'Star', 'Snow', 'Charcoal', 'No title');
/** the four original players' own insignia, by 4-way profile */
export const FOUR_TAGS: Record<string, string> = {
  wasp: makeTag('Dagger', 'Black', 'Hive', 'Yellow', 'Yellow', 'Wasp', 'Black', 'Yellow', 'The Sting'),
  phoenix: makeTag('Torn', 'Maroon', 'Flames', 'Orange', 'Orange', 'Phoenix', 'Black', 'Black', 'From the Ashes'),
  attila: makeTag('Armour', 'Olive', 'Rivets', 'Maroon', 'Black', 'Warrior', 'Black', 'Charcoal', 'Battle Hardened'),
  dufus: makeTag('Plain', 'Dark olive', 'None', 'Olive', 'Olive', 'Duck', 'Black', 'Yellow', 'No title'),
};
/** emblems only the four can wear */
export const FOUR_EMBLEMS: readonly Emblem[] = ['Wasp', 'Phoenix', 'Warrior'];
export const isFourOnly = (code: string) => { const t = decodeTag(code); return !!t && (FOUR_EMBLEMS as readonly string[]).includes(TAG_LISTS.emb[t.emb]); };
