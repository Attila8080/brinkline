// The store on the start screen. It only shows what there is and what is coming: nothing can be bought until payments are connected.

import { SIDES, powersFor } from './data';
import { CAMPAIGNS } from './campaigns';
import { STORE, StoreItem, itemOpen, openSides, openPowers } from './unlocks';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;

/** a way into the pack's campaign, where its first mission is free */
const tryIt = (i: StoreItem) => { const c = CAMPAIGNS.find(c => c.pack === i.name && c.free); return c ? `<button class="mb try" data-camp="${c.key}">${itemOpen(i) ? 'Play its campaign' : 'Play its first mission free'}</button>` : ''; };

export class StoreUi {
  constructor() { this.draw(); }

  draw() {
    const shut = STORE.filter(i => !itemOpen(i));
    $('#store-sub').textContent = shut.length ? 'more sides and powers' : 'everything is open';
    // what is still to come first, what you have below it
    $('#store-list').innerHTML = [...shut, ...STORE.filter(itemOpen)].map(i => {
      const open = itemOpen(i);
      const pics = i.pics && i.sides ? `<div class="ppics">${i.sides.map((s, n) => `<figure><img src="guide/${i.pics![n]}.webp" alt=""><b>${open ? '' : '🔒 '}${SIDES[s].short}</b><small>${SIDES[s].info}</small></figure>`).join('')}</div>` : '';
      return `<section class="pack${pics ? ' n' + i.sides!.length : ''}${open ? ' own' : ''}">${pics}<div class="ptxt"><h3>${open || pics ? '' : '🔒 '}${i.name}${i.price && !open ? `<em>${i.price}</em>` : ''}</h3><p>${i.info}</p>${tryIt(i)}${i.tags ? '<button class="mb try" data-design>Design your tag, open to everyone for now</button>' : ''}</div><div class="pst">${i.state === 'included' ? '✓ Included' : open ? '✓ Open for you' : i.state === 'later' ? 'Arriving later' : 'Coming soon'}</div></section>`;
    }).join('');
    $('#store-powers').textContent = openSides().map(s => `${SIDES[s].short} ${openPowers(s).length} of ${powersFor(s).length}`).join(' · ') + ' open';
  }
}
