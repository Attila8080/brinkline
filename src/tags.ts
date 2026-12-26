// Draws player tags as SVG: the full name plate and the round emblem on its own. The codes come from tagcode.ts.
// Used by the lobby, friends list, 4-way area, results and the tag designer. Tags never touch the battlefield or the simulation.

import { Colour, DEFAULT_TAG, Emblem, Pattern, Shape, TAG_LISTS, Tag, decodeTag } from './tagcode';

// ---------- the emblems of the four, in their own colours, in a 100 x 100 box ----------
const both = (d: string) => d + `<g transform="matrix(-1 0 0 1 100 0)">${d}</g>`;
const ART: Partial<Record<Emblem, () => string>> = {
  Wasp: () => both(`<g fill="none" stroke="#14110a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M46 36L32 27L27 15"/><path d="M44 42L27 45L17 57"/><path d="M45 47L33 58L29 74"/><path stroke-width="2.2" d="M47 21C43 13 38 9 31 8"/></g>
<path fill="#14110a" d="M44 36C30 26 14 24 4 33C6 43 26 47 44 42Z"/><path fill="#fff4c0" opacity=".8" d="M40 36.5C29 30 17 29 9 34C15 39 28 41 40 39Z"/><path fill="#14110a" d="M44 42C32 44 21 52 19 62C28 65 41 55 46 46Z"/><path fill="#fff4c0" opacity=".8" d="M41 45C33 48 26 54 24 59C31 58 38 52 43 47Z"/>`) +
`<path fill="#14110a" d="M50 50C60 50 64 60 63 69C62 80 54 88 50 98C46 88 38 80 37 69C36 60 40 50 50 50Z"/><path fill="#ffc81f" d="M39.500 60Q50 65 60.5 60L61.500 65Q50 70.5 38.5 65ZM39 71Q50 76.5 61 71L59.300 76Q50 80.5 40.7 76ZM43.500 81Q50 84 56.5 81L54.500 85Q50 86.5 45.5 85Z"/><ellipse cx="50" cy="41" rx="9.5" ry="10.5" fill="#14110a"/><path fill="none" stroke="#ffc81f" stroke-width="2.2" d="M43.500 37Q50 32.5 56.5 37"/><path fill="#14110a" d="M50 15C58 15 61 21 60 26C59 30 55 32 53 34L50 31L47 34C45 32 41 30 40 26C39 21 42 15 50 15Z"/><path fill="#ffc81f" d="M43 20Q41.500 26 46 28Q47.500 23 43 20ZM57 20Q58.500 26 54 28Q52.500 23 57 20Z"/>`,
  Phoenix: () => { const fan = (n: number, a0: number, a1: number, l0: number, l1: number, w: number, c: string) => Array.from({ length: n }, (_, i) => { const f = i / (n - 1), a = a0 + (a1 - a0) * f, l = l0 + (l1 - l0) * Math.sin(f * 2.2 + .35); return `<path fill="${c}" transform="translate(45 50) rotate(${a})" d="M0 0C${-w} ${-l * .35} ${-w * .9} ${-l * .75} ${w * .5} ${-l}C${w * 1.1} ${-l * .7} ${w} ${-l * .3} 0 0Z"/>`; }).join('');
    return both(fan(7, -112, -14, 24, 49, 6.5, '#c31d1d') + fan(6, -104, -20, 18, 38, 5.5, '#f2601c') + fan(5, -96, -26, 12, 26, 4.5, '#ffc62e') +
`<path fill="#c31d1d" d="M48 62C40 74 28 76 22 90C32 88 42 86 49 74Z"/><path fill="#ffc62e" d="M49 66C44 76 37 80 33 88C41 85 47 80 50 74Z"/>`) +
`<path fill="#f2601c" d="M50 60C55 74 57 86 50 98C43 86 45 74 50 60Z"/><path fill="#ffe27a" d="M50 66C52.500 76 53.5 84 50 92C46.500 84 47.5 76 50 66Z"/><path fill="#c31d1d" d="M50 29C59 35 62 48 58 58C55 66 50 70 50 70C50 70 45 66 42 58C38 48 41 35 50 29Z"/><path fill="#ffc62e" d="M50 42C54 46 56 53 53.5 60C52 64 50 66 50 66C50 66 48 64 46.5 60C44 53 46 46 50 42Z"/>
<path fill="#c31d1d" d="M45 40C41 32 42 21 51 18C59 16.5 64 21 71 24.5C65 26.5 61 28 59 31C57 34 57 38 56 42Z"/><path fill="#ffc62e" d="M61 21.5L72 24.5L61.500 27.5Z"/><path fill="#ffc62e" d="M50 18C45 14 45 8 48 3C49 8 52 11 55 17ZM46 21C40 19 37 14 37 8C41 13 45 15 50 18Z"/><circle cx="57" cy="22.5" r="1.9" fill="#fff6d6"/>`; },
  Warrior: () => `<path fill="#4b3425" d="M10 100C11 84 22 78 34 74H66C78 78 89 84 90 100Z"/><path fill="#6d4e37" d="M14 100L20 84L25 92L31 78L37 90L43 79L50 92L57 79L63 90L69 78L75 92L80 84L86 100Z"/>
<path fill="#8e1f1f" d="M46 14C44 4 54 -1 66 1C82 4 92 16 93 36C86 26 78 21 70 21C62 18 54 18 46 14Z"/><path fill="#c0322b" d="M50 11C52 4 62 3 70 7C78 11 84 17 87 25C78 17 66 14 50 14Z"/>
<path fill="#b97e58" d="M29 42H71V62C71 76 60 86 50 86C40 86 29 76 29 62Z"/><path fill="#93603f" d="M50 42H71V62C71 76 60 86 50 86Z"/>
<path fill="#241812" d="M29 58C33 62 38 63 42 62C46 60 54 60 58 62C62 63 67 62 71 58V66C70 82 60 94 50 97C40 94 30 82 29 66Z"/><path fill="#7c4a34" d="M43 68Q50 65.5 57 68Q50 71.5 43 68Z"/><path fill="#3d2a1f" d="M36 74L42 88L46 76L50 94L54 76L58 88L64 74L58 78L50 75L42 78Z"/>
<path fill="#f3efe2" d="M33.500 50L45.500 53L43 56.5Q36 56.5 33.5 50ZM66.500 50L54.500 53L57 56.5Q64 56.5 66.5 50Z"/><circle cx="41" cy="53.7" r="2" fill="#161210"/><circle cx="59" cy="53.7" r="2" fill="#161210"/><path fill="#241812" d="M31 45L46 50.5V53L31 49ZM69 45L54 50.5V53L69 49Z"/>
<path fill="#8a949b" d="M22 46C20 24 32 10 50 10C68 10 80 24 78 46L78 47H22Z"/><path fill="#c3ccd1" d="M22 46C20 24 32 10 50 10C43 18 39 30 39 47H22Z"/><path fill="#5f686f" d="M66 14C76 21 79 33 78 47H70C71 34 70 22 66 14Z"/>
<path fill="#c79a45" d="M20 39Q50 31 80 39V48Q50 41 20 48Z"/><path fill="#8d6727" d="M50 35.2Q66 35.4 80 39V48Q66 44.5 50 44.3Z"/><path fill="#c79a45" d="M46 40H50V67L45 63Z"/><path fill="#8d6727" d="M54 40H50V67L55 63Z"/>
<path fill="#aab4ba" d="M21 47L32 45.5C31 58 33 68 37 78C27 73 21 62 21 47Z"/><path fill="#6f7980" d="M79 47L68 45.5C69 58 67 68 63 78C73 73 79 62 79 47Z"/>
<g fill="#fbe3a5"><circle cx="27" cy="42.5" r="1.7"/><circle cx="38" cy="40.5" r="1.7"/><circle cx="62" cy="40.5" r="1.7"/><circle cx="73" cy="42.5" r="1.7"/></g>
<path fill="none" stroke="#f0a58c" stroke-width="2.2" stroke-linecap="round" d="M63 45L60 62M57.500 57.5L64.500 58.5"/><path fill="none" stroke="#4d565c" stroke-width="1.8" stroke-linecap="round" d="M29 19L36 29M33 17L38 24"/>`
};
// ---------- one-colour emblems, in the same box ----------
const EMB: Partial<Record<Emblem, string>> = {
  Crown: 'M12 78V30L32 50L50 18L68 50L88 30V78ZM12 84H88V92H12Z',
  Bolt: 'M58 6L20 56H46L38 94L80 40H52Z',
  Star: 'M50 6L62 38H96L69 58L79 92L50 71L21 92L31 58L4 38H38Z',
  Skull: 'M50 8C24 8 12 26 12 46C12 58 18 66 28 71V90H40V80H46V90H54V80H60V90H72V71C82 66 88 58 88 46C88 26 76 8 50 8ZM34 38A10 10 0 1 0 34.1 38ZM66 38A10 10 0 1 0 66.1 38ZM50 56L56 68H44Z',
  Duck: 'M38 10C24 10 18 22 20 32L4 38L20 46C22 50 25 53 28 56C16 60 12 70 16 80C20 90 32 92 50 92C76 92 92 78 94 48C84 58 72 58 60 56C62 50 62 44 62 34C62 20 52 10 38 10ZM36 24A5 5 0 1 0 36.1 24Z',
  Sight: 'M46 4H54V20A30 30 0 0 1 80 46H96V54H80A30 30 0 0 1 54 80V96H46V80A30 30 0 0 1 20 54H4V46H20A30 30 0 0 1 46 20ZM50 30A20 20 0 1 0 50.1 30ZM50 43A7 7 0 1 1 49.9 43Z',
  Flame: 'M52 4C58 24 82 36 82 62C82 82 68 96 50 96C32 96 18 82 18 62C18 48 26 40 32 30C36 40 40 42 44 42C52 34 54 20 52 4ZM50 56C44 64 38 68 38 77C38 84 43 88 50 88C57 88 62 84 62 77C62 68 54 66 50 56Z',
  Shield: 'M50 4L88 16V46C88 72 72 88 50 97C28 88 12 72 12 46V16ZM50 16V84C66 76 77 64 77 46V25Z',
  Spade: 'M50 4C58 24 90 36 90 58C90 72 74 80 58 70C58 82 62 90 70 96H30C38 90 42 82 42 70C26 80 10 72 10 58C10 36 42 24 50 4Z',
  Tank: 'M30 34H62L66 42H98V50H68L72 56H90L96 68L86 84H14L4 68L10 56H24ZM22 65A6 6 0 1 0 22.1 65ZM41 65A6 6 0 1 0 41.1 65ZM60 65A6 6 0 1 0 60.1 65ZM79 65A6 6 0 1 0 79.1 65Z'
};
const PAL: Record<Colour, string> = { Olive: '#59604a', 'Dark olive': '#232a1c', Black: '#16150f', Charcoal: '#3a4046', Steel: '#8b99a3', Snow: '#e4ecef', Sand: '#cfae78', Brown: '#6b4a2c', Maroon: '#5a1518', Red: '#c9302c', Orange: '#f07a22', Yellow: '#ffc81f', Green: '#2f8f57', Teal: '#1f7f86', Navy: '#1c2a4d', Purple: '#5b3a86' };
const SHAPES: Record<Shape, string> = {
  Plain: 'M8 2H392Q398 2 398 8V76Q398 82 392 82H8Q2 82 2 76V8Q2 2 8 2Z',
  Armour: 'M14 2H386L398 14V70L386 82H14L2 70V14Z',
  Torn: 'M6 6L60 2L130 5L210 2L300 5L394 2L398 40L393 80L330 78L300 83L240 79L170 83L100 79L40 82L3 78L5 44Z',
  Dagger: 'M14 2H362L398 42L362 82H14L2 70V14Z',
  Pill: 'M42 2H358A40 40 0 0 1 358 82H42A40 40 0 0 1 42 2Z'
};
const rnd = (i: number) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }; // fixed scatter: the same on every screen
// each pattern gets its own colour and the plate colour
const PATS: Record<Pattern, (c: string, base: string) => string> = {
  None: () => '',
  Camo: c => Array.from({ length: 16 }, (_, i) => { const x = rnd(i + 3) * 400, y = rnd(i + 34) * 84, w = 24 + rnd(i + 9) * 34; return `<path fill="${c}" opacity="${i % 2 ? .95 : .5}" d="M${x - w} ${y}q${w * .4} ${-w * .5} ${w} ${-w * .22}q${w * .7} ${-w * .3} ${w} ${w * .18}q${-w * .2} ${w * .45} ${-w * .9} ${w * .3}q${-w * .6} ${w * .3} ${-w * 1.1} ${-w * .26}z"/>`; }).join(''),
  Hazard: (c, b) => Array.from({ length: 16 }, (_, i) => `<path fill="${c}" d="M${i * 30 - 30} 84L${i * 30 + 4} 0H${i * 30 + 19}L${i * 30 - 15} 84Z"/>`).join('') + `<rect x="12" y="12" width="376" height="60" rx="4" fill="${b}"/>`,
  Slash: c => `<path fill="${c}" d="M318 0H338L304 84H284ZM348 0H378L344 84H314ZM388 0H398L364 84H354Z"/>`,
  Rivets: c => `<path fill="#fff" opacity=".1" d="M0 0H400V26L0 40Z"/><path fill="#000" opacity=".2" d="M0 66H400V84H0Z"/><path fill="${c}" d="M334 0H368L346 84H312Z"/>` + [[380,14],[380,70],[290,14],[290,70]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#0008"/><circle cx="${x - 1}" cy="${y - 1.2}" r="2.4" fill="#fff9"/>`).join(''),
  Hive: c => { let d = ''; for (let q = 0; q < 7; q++) for (let r = 0; r < 4; r++) { const x = 284 + q * 21, y = r * 24.2 + (q % 2 ? 12.1 : 0), s = 12.5; if (rnd(q * 5 + r) < .16 + (6 - q) * .07) continue; d += `<path d="M${x + s} ${y}L${x + s / 2} ${y + s * .866}H${x - s / 2}L${x - s} ${y}L${x - s / 2} ${y - s * .866}H${x + s / 2}Z" fill="${c}" fill-opacity="${(.15 + rnd(q * 9 + r + 2) * .7).toFixed(2)}" stroke="${c}" stroke-width="2"/>`; } return d; },
  Radar: c => `<g fill="none" stroke="${c}" stroke-width="1.8">${[16, 34, 54, 76].map(r => `<circle cx="330" cy="42" r="${r}"/>`).join('')}<path d="M230 42H400M330 0V84"/></g><path fill="${c}" opacity=".45" d="M330 42L410 42A80 80 0 0 0 387 -14Z"/><circle cx="306" cy="58" r="3.5" fill="${c}"/><circle cx="352" cy="24" r="4" fill="${c}"/>`,
  Embers: c => ['6" opacity=".4', '2.4'].map(w => `<path fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" d="M400 20L352 32L330 18L296 44L318 62L300 84M352 32L372 56L400 62M296 44L262 50L250 84"/>`).join(''),
  Flames: c => `<path fill="${c}" opacity=".55" d="M400 84V6C388 22 380 20 376 36C368 26 366 18 368 6C352 20 350 38 340 50C334 44 332 38 332 30C318 44 316 60 304 66C298 62 296 58 296 52C284 64 270 78 240 84Z"/><path fill="${c}" d="M400 84V34C392 46 386 48 382 58C376 52 374 46 374 40C362 52 358 62 350 70C346 66 344 62 344 58C334 70 316 80 296 84Z"/>`,
  Ribbon: c => [c, '#f0e6cf', c, '#2b4f9c', '#f0e6cf', '#2b4f9c', c, '#f0e6cf', c].map((k, i) => `<rect x="${286 + i * 10}" y="14" width="10" height="56" fill="${k}"/>`).join('') + '<rect x="286" y="14" width="90" height="56" fill="none" stroke="#d9b75c" stroke-width="3"/>'
};

export const colourOf = (i: number) => PAL[TAG_LISTS.base[i] as Colour];
/** how light a colour is, 0 to 1 */
export const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return ((n >> 16) * .299 + (n >> 8 & 255) * .587 + (n & 255) * .114) / 255; };
const esc = (s: string) => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
let uid = 0, ruler: CanvasRenderingContext2D | null = null;
const wide = (n: string) => { ruler ||= document.createElement('canvas').getContext('2d')!; ruler.font = '700 27px "Chakra Petch", sans-serif'; return ruler.measureText(n).width; };

export const isOwnArt = (e: Emblem) => !!ART[e];
/** the emblem alone, for a 100 x 100 box; the four's own ones keep their own colours */
export const emblem = (e: Emblem, colour: string) => ART[e]?.() ?? `<path fill="${colour}" fill-rule="evenodd" d="${EMB[e]}"/>`;
export const shapePath = (s: Shape) => SHAPES[s];
export const patternOf = (p: Pattern, colour: string, base: string) => PATS[p](colour, base);

const read = (code: string): Tag => decodeTag(code) || decodeTag(DEFAULT_TAG)!;
function disc(t: Tag, ring: string, r = 31) { // circle and emblem around 0,0
  const e = TAG_LISTS.emb[t.emb] as Emblem, k = (isOwnArt(e) ? 1.66 : 1.16) * r / 100, id = 'tgc' + uid++;
  return `<circle r="${r}" fill="${colourOf(t.disc)}"/><clipPath id="${id}"><circle r="${r - 1}"/></clipPath><g clip-path="url(#${id})"><g transform="scale(${k}) translate(-50 -50)">${emblem(e, colourOf(t.embc))}</g></g><circle r="${r}" fill="none" stroke="#10130c" stroke-width="${r * .19}"/><circle r="${r}" fill="none" stroke="${ring}" stroke-width="${r * .11}"/>`;
}
const RING = '#8b99a3'; // outside a match nobody has a team colour yet
/** the round emblem. ring = the player's team colour */
export const discSvg = (code: string, ring = RING) => `<svg class="tagd" viewBox="-35 -35 70 70" aria-hidden="true">${disc(read(code), ring)}</svg>`;
/** the full plate with the player's name. Hidden from screen readers: whoever shows it also writes the name as text */
export function tagSvg(code: string, name: string, ring = RING) {
  const t = read(code), id = 'tgp' + uid++, base = colourOf(t.base), ink = lum(base) < .56 ? '#ffffff' : '#15160f', n = name || 'Player', titled = t.ttl > 0;
  const px = Math.min(27, 27 * 196 / wide(n)), sh = SHAPES[TAG_LISTS.shape[t.shape] as Shape], halo = ` stroke="${base}" stroke-width="6" stroke-linejoin="round" paint-order="stroke"`;
  return `<svg class="tagp" viewBox="0 0 400 84" aria-hidden="true"><clipPath id="${id}"><path d="${sh}"/></clipPath><g clip-path="url(#${id})"><path fill="${base}" d="M0 0H400V84H0Z"/>${PATS[TAG_LISTS.pat[t.pat] as Pattern](colourOf(t.patc), base)}</g><path d="${sh}" fill="none" stroke="${colourOf(t.rim)}" stroke-width="3"/><g transform="translate(46 42)">${disc(t, ring)}</g><g font-family="'Chakra Petch',sans-serif" font-weight="700" fill="${ink}"><text x="92" y="${titled ? 41 : 42 + px * .35}" font-size="${px}"${halo}>${esc(n)}</text>${titled ? `<text x="92" y="63" font-size="16.5"${halo}>${TAG_LISTS.ttl[t.ttl]}</text>` : ''}</g></svg>`;
}
/** a player in a list: the full plate where there is room, the round emblem and the name on a phone (see .who in index.html) */
export function who(code: string, name: string, ring?: string): HTMLElement {
  const s = document.createElement('span'); s.className = 'who';
  s.innerHTML = tagSvg(code, name, ring) + discSvg(code, ring);
  const b = document.createElement('b'); b.textContent = name; s.appendChild(b);
  return s;
}

// ---------- the tag of the player on this device ----------
const KEY = 'brinkline.tag', UNSENT = 'brinkline.tag.unsent';
const get = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const put = (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode: kept for this visit only */ } };
let mine = decodeTag(get(KEY)) ? get(KEY) : '';
const listeners: (() => void)[] = [];
export const onMyTag = (f: () => void) => { listeners.push(f); };
export const myTag = () => mine || DEFAULT_TAG;
/** unsent = made here and not on the account yet; the friends hub gets it on the next connection */
export function setMyTag(code: string, unsent: boolean) {
  put(UNSENT, unsent ? '1' : '');
  if (code === mine) return;
  mine = decodeTag(code) ? code : ''; put(KEY, mine); for (const f of listeners) f();
}
/** the tag still to be sent to the account ('' = none). Asking counts as sending it */
export function takeUnsentTag() { const t = get(UNSENT) ? mine : ''; put(UNSENT, ''); return t; }
