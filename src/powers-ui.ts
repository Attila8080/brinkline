// "Choose your powers": the screen before a match where a player picks the commander powers they bring.
// The choice is kept per side on this device; the match gets it as its first order (see `loadout` in sim.ts).

import { Side, SIDES, PowerKind, LOADOUT_MAX, loadoutOf, powerOf, powersFor } from './data';
import { openPowers, usualPowers, opensIn } from './unlocks';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const keyOf = (side: Side) => 'brinkline.powers.' + side;

// what this player brings as that side: their own choice from the powers open to them, or the usual ones
export function myLoadout(side: Side): PowerKind[] {
  let want: string[] = []; try { want = (localStorage.getItem(keyOf(side)) || '').split(','); } catch { /* private mode */ }
  const picks = openPowers(side).filter(k => want.includes(k));
  return picks.length ? loadoutOf(side, picks) : usualPowers(side);
}
const save = (side: Side, l: PowerKind[]) => { try { localStorage.setItem(keyOf(side), l.join(',')); } catch { /* private mode */ } };
export const isUsual = (side: Side) => myLoadout(side).join() === usualPowers(side).join();

export class PowersUi {
  private side: Side = 'us';
  private picks: PowerKind[] = [];
  constructor(private onChange: () => void) {
    $('#pw-list').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-power]'); if (b) this.toggle(b.dataset.power as PowerKind); });
    $('#b-pw-usual').addEventListener('click', () => { this.picks = usualPowers(this.side); this.note(); this.changed(); });
  }

  open(side: Side) {
    this.side = side; this.picks = myLoadout(side);
    $('#pw-side').textContent = SIDES[side].name;
    $('#pw-list').replaceChildren(...[...openPowers(side), ...powersFor(side).filter(k => !openPowers(side).includes(k))].map(k => {
      const shut = !openPowers(side).includes(k), d = powerOf(side, k), b = document.createElement('button'), top = document.createElement('b'), cost = document.createElement('em'), info = document.createElement('small');
      b.className = 'mb pwr' + (shut ? ' locked' : ''); b.dataset.power = k;
      top.textContent = d.name; cost.textContent = `${d.cost}★ · Tier ${d.tier} · ${d.cd}s wait`; info.textContent = d.info;
      if (shut) cost.textContent = '🔒 Opens in ' + opensIn(side, k);
      b.append(top, cost, info);
      return b;
    }));
    this.note(); this.draw();
  }

  private toggle(k: PowerKind) {
    if (!openPowers(this.side).includes(k)) { this.note(`${powerOf(this.side, k).name} is locked. It opens in ${opensIn(this.side, k)}.`); return; }
    if (this.picks.includes(k)) {
      if (this.picks.length === 1) { this.note('Bring at least one power.'); return; }
      this.picks = this.picks.filter(p => p !== k);
    } else {
      if (this.picks.length >= LOADOUT_MAX) { this.note(`You already have ${LOADOUT_MAX}. Take one out first.`); return; }
      this.picks.push(k);
    }
    this.note(); this.changed();
  }
  private changed() { this.picks = loadoutOf(this.side, this.picks); save(this.side, this.picks); this.draw(); this.onChange(); }
  private note(warn = '') { const n = $('#pw-note'); n.textContent = warn || `Pick up to ${LOADOUT_MAX}. They are the ones on your powers wheel in the match.${this.more()}`; n.classList.toggle('warn', !!warn); }
  private more() { const n = powersFor(this.side).length - openPowers(this.side).length; return n ? ` The ${n} with a lock open in solo missions.` : ''; }
  private draw() {
    $('#pw-count').textContent = `${this.picks.length} of ${Math.min(LOADOUT_MAX, openPowers(this.side).length)}`;
    document.querySelectorAll<HTMLElement>('#pw-list .pwr').forEach(b => { const on = this.picks.includes(b.dataset.power as PowerKind); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  }
}
