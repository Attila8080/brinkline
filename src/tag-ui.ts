// The tag designer: the player's tag in the middle, its ten parts in an even grid around it, and the choices for one part below.
// Everything is a plain menu button, so a controller, touch and the keyboard all work. Closing it saves.
// Open to everyone while the game is in development; it belongs to the Victory Pack once there are payments (unlocks.ts).

import { Colour, Emblem, FOUR_EMBLEMS, FOUR_TAGS, PARTS, Part, Pattern, Shape, TAG_LISTS, Tag, decodeTag, encodeTag, makeTag } from './tagcode';
import { colourOf, discSvg, emblem, lum, myTag, onMyTag, patternOf, shapePath, tagSvg } from './tags';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;

const READY: [string, string][] = [
  ['Warden plate', makeTag('Armour', 'Olive', 'Rivets', 'Navy', 'Black', 'Crown', 'Black', 'Sand', 'Dune Marshal')],
  ['Dune camo', makeTag('Plain', 'Sand', 'Camo', 'Brown', 'Brown', 'Sight', 'Sand', 'Brown', 'Sand Shark')],
  ['Winter camo', makeTag('Torn', 'Snow', 'Camo', 'Steel', 'Steel', 'Star', 'Snow', 'Navy', 'Mast Hunter')],
  ['Medal', makeTag('Plain', 'Navy', 'Ribbon', 'Red', 'Sand', 'Shield', 'Sand', 'Maroon', 'Armchair General')],
  ['Radar', makeTag('Armour', 'Dark olive', 'Radar', 'Green', 'Green', 'Sight', 'Dark olive', 'Green', 'Mast Hunter')],
  ['Hazard', makeTag('Plain', 'Black', 'Hazard', 'Yellow', 'Black', 'Skull', 'Yellow', 'Black', 'Crate Thief')],
  ['Scorched', makeTag('Torn', 'Black', 'Embers', 'Orange', 'Orange', 'Flame', 'Orange', 'Maroon', 'Tank Whisperer')],
  ['Duck pond', makeTag('Pill', 'Teal', 'Slash', 'Navy', 'Yellow', 'Duck', 'Yellow', 'Navy', 'Lame Duck')],
];
// the parts left and right of the tag, five each, so the two sides mirror; n = how many choices go in one row
type Tile = 'ready' | Part;
const SIDES: { key: Tile; name: string; n: number }[][] = [
  [{ key: 'ready', name: 'Ready made', n: 4 }, { key: 'shape', name: 'Shape', n: 5 }, { key: 'base', name: 'Plate colour', n: 8 }, { key: 'rim', name: 'Edge colour', n: 8 }, { key: 'ttl', name: 'Title', n: 4 }],
  [{ key: 'pat', name: 'Pattern', n: 5 }, { key: 'patc', name: 'Pattern colour', n: 8 }, { key: 'emb', name: 'Emblem', n: 5 }, { key: 'embc', name: 'Emblem colour', n: 8 }, { key: 'disc', name: 'Circle colour', n: 8 }],
];
const PENCIL = '<svg class="ico pen" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.5L16.5 4a2 2 0 013 0l.5.5a2 2 0 010 3L8.5 19z"/><path d="M14.5 6l3.5 3.5"/></svg>';

export interface TagHost {
  name(): string;                    // the name on the plate
  member(): string | null;           // the player's 4-way profile, if they have one
  rename(name: string): void;        // ask for another gamer tag
  save(code: string): void;
  focus(b: HTMLElement): void;       // move the controller's focus to this button
}

export class TagUi {
  private t: Tag = decodeTag(myTag())!;
  private past: Tag[] = [];
  private tile: Tile = 'ready';

  constructor(private host: TagHost) {
    SIDES.forEach((side, i) => $(i ? '#tg-right' : '#tg-left').replaceChildren(...side.map(d => {
      const b = this.btn('tgp', '', () => { this.tile = d.key; this.options(); this.host.focus(document.querySelector<HTMLElement>('#tg-opts .mb.on') || $('#tg-opts .mb')); });
      b.dataset.p = d.key; b.innerHTML = `<i></i><span>${d.name}</span>`; return b;
    })));
    $('#b-tg-rand').addEventListener('click', () => this.set(this.surprise()));
    $('#b-tg-undo').addEventListener('click', () => { const t = this.past.pop(); if (!t) return; this.t = t; if (!this.past.length) this.host.focus($('#b-tg-rand')); this.draw(); });
    $('#tg-name').addEventListener('change', () => setTimeout(() => this.host.rename($<HTMLInputElement>('#tg-name').value))); // once the box has lost the focus, so it can show the answer
    $('#tg-name').addEventListener('keydown', e => { if (e.key === 'Enter') $('#tg-name').blur(); });
    onMyTag(() => this.labels());
    this.labels();
    document.fonts?.load('700 27px "Chakra Petch"').then(() => this.labels(), () => { /* offline: the system font */ });
  }

  /** the buttons elsewhere that show the player's tag and open the designer */
  labels() { document.querySelectorAll<HTMLElement>('[data-mytag]').forEach(b => { b.innerHTML = tagSvg(myTag(), this.host.name()) + PENCIL; b.setAttribute('aria-label', 'Change your gamer tag and insignia'); }); if ($('#tag').classList.contains('show')) this.draw(); }

  open() { this.t = decodeTag(myTag())!; this.past = []; this.tile = 'ready'; this.options(); this.draw(); }
  close() { const code = encodeTag(this.t); if (code !== myTag()) this.host.save(code); }

  private set(change: Partial<Tag>) {
    const next = { ...this.t, ...change };
    if (encodeTag(next) === encodeTag(this.t)) return;
    this.past = [...this.past.slice(-29), this.t]; this.t = next; this.draw();
  }
  private btn(cls: string, label: string, onClick: () => void) {
    const b = document.createElement('button'); b.className = 'mb ' + cls; b.textContent = label; b.addEventListener('click', onClick); return b;
  }
  private emblems() { return TAG_LISTS.emb.map((e, i) => [e as Emblem, i] as const).filter(([e]) => this.host.member() || !FOUR_EMBLEMS.includes(e)); }

  // a small picture of one choice
  private art(part: Part, i: number) {
    const n = TAG_LISTS[part][i];
    if (part === 'shape') return `<svg viewBox="0 0 400 84" aria-hidden="true"><path d="${shapePath(n as Shape)}" fill="#6a7359" stroke="#eef0e6" stroke-width="8"/></svg>`;
    if (part === 'pat') return `<svg viewBox="230 0 170 84" aria-hidden="true"><path fill="#16150f" d="M0 0H400V84H0Z"/>${patternOf(n as Pattern, '#cfae78', '#16150f')}</svg>`;
    if (part === 'emb') return `<svg class="sq" viewBox="0 0 100 100" aria-hidden="true">${n === 'Wasp' ? '<circle cx="50" cy="50" r="50" fill="#ffc81f"/>' : ''}${emblem(n as Emblem, '#eef0e6')}</svg>`;
    return part === 'ttl' ? '<b>Aa</b>' : `<u style="background:${colourOf(i)}"></u>`;
  }

  private options() {
    const d = SIDES.flat().find(x => x.key === this.tile)!, box = $('#tg-opts'), own = this.host.member();
    $('#tg-title').textContent = d.name;
    document.querySelectorAll<HTMLElement>('.tgp').forEach(b => { b.classList.toggle('on', b.dataset.p === d.key); b.setAttribute('aria-pressed', String(b.dataset.p === d.key)); });
    box.className = 'tgmesh ' + (d.key === 'ready' || d.key === 'ttl' ? 'wide' : ''); box.style.setProperty('--n', String(d.n));
    if (d.key === 'ready') box.replaceChildren(...[...(own ? [['Your own insignia', FOUR_TAGS[own]]] : []), ...READY].slice(0, 8).map(([name, code]) => {
      const b = this.btn('tgr', '', () => this.set(decodeTag(code)!)); b.dataset.code = code; b.innerHTML = tagSvg(code, this.host.name()) + `<small>${name}</small>`; return b;
    }));
    else {
      const part = d.key, all = part === 'emb' ? this.emblems().map(([, i]) => i) : TAG_LISTS[part].map((_, i) => i);
      box.replaceChildren(...all.map(i => {
        const n = TAG_LISTS[part][i], b = this.btn(part === 'ttl' ? 'tgt' : 'tgo', n, () => this.set({ [part]: i }));
        if (part !== 'ttl') b.innerHTML = this.art(part, i) + (part === 'shape' || part === 'pat' ? `<small>${n}</small>` : '');
        b.title = n; b.setAttribute('aria-label', n); b.dataset.part = part; b.dataset.i = String(i); return b;
      }));
    }
    this.marks();
  }

  private marks() {
    const code = encodeTag(this.t);
    document.querySelectorAll<HTMLElement>('#tg-opts .mb').forEach(b => { const on = b.dataset.part ? this.t[b.dataset.part as Part] === +b.dataset.i! : b.dataset.code === code; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  }
  private draw() {
    const code = encodeTag(this.t), box = $<HTMLInputElement>('#tg-name'); if (document.activeElement !== box) box.value = this.host.name();
    $('#tg-big').innerHTML = tagSvg(code, this.host.name()); document.querySelectorAll<HTMLElement>('.tgp').forEach(b => { const k = b.dataset.p as Tile; b.querySelector('i')!.innerHTML = k === 'ready' ? discSvg(code) : this.art(k, this.t[k]); });
    $<HTMLButtonElement>('#b-tg-undo').disabled = !this.past.length;
    this.marks();
  }

  // any mix, as long as the emblem, the pattern and the edge can be told from what is behind them
  private surprise(): Tag {
    const pick = (n: number) => Math.floor(Math.random() * n), far = (a: number, b: number) => Math.abs(lum(colourOf(a)) - lum(colourOf(b)));
    const t = Object.fromEntries(PARTS.map(k => [k, pick(TAG_LISTS[k].length)])) as Tag, es = this.emblems();
    t.emb = es[pick(es.length)][1];
    while (far(t.patc, t.base) < .15) t.patc = pick(TAG_LISTS.patc.length);
    while (far(t.embc, t.disc) < .3) t.embc = pick(TAG_LISTS.embc.length);
    while (far(t.rim, t.base) < .1) t.rim = pick(TAG_LISTS.rim.length);
    return t;
  }
}
