// The hidden 4-way area: four locked profiles for the original players, their rankings and recent matches.
// The button only appears for accounts that hold a profile, or after opening the game once with ?4way.
// Location gives a hint about who you are (never the answer): the admin approves every claim.

import type { FriendsUi } from './friends-ui';
import { hasPasskeys, type FwView } from './friends';
import { who } from './tags';
import { setCore } from './unlocks';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const FLAG = 'brinkline.4way';
const flagSet = () => { try { return localStorage.getItem(FLAG) === '1'; } catch { return false; } };

// country (and UK postcode area) -> the profile it suggests, best first
export function geoHint(c: string, postcode: string): string[] {
  const iow = /^PO(3\d|4[01])$/.test(postcode.replace(/[^A-Z0-9]/g, '').slice(0, 4)); // Isle of Wight: PO30 to PO41
  if (c === 'AU') return ['wasp'];
  if (c === 'PL') return ['phoenix'];
  if (c === 'MT') return ['attila'];
  if (c === 'GB') return iow ? ['dufus', 'attila'] : ['attila', 'dufus'];
  return [];
}
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${Math.max(1, m)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

export class FourwayUi {
  hint: string[] = [];
  armed = ''; armedAt = 0;

  constructor(public f: FriendsUi, public relay: string) {
    const q = new URLSearchParams(location.search);
    if (q.has('4way')) {
      try { localStorage.setItem(FLAG, '1'); } catch { /* private mode */ }
      q.delete('4way'); try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch { /* ignore */ }
    }
    $('#b-4way').addEventListener('click', () => this.open());
    $('#b-fw-back').addEventListener('click', () => f.on.host.show('#online'));
  }

  // the button on the Play online screen
  sync() {
    if (this.f.fc.fw) setCore(!!this.f.fc.fw.member); // the four have every side open
    $('#b-4way').hidden = !(this.f.fc.fw?.member || flagSet());
    if ($('#fourway').classList.contains('show')) this.render();
  }

  async open() {
    this.f.fc.send({ k: 'fw' });
    this.render(); this.f.on.host.show('#fourway');
    if (!this.hint.length && !this.f.fc.fw?.member) {
      try {
        const r = await fetch(this.relay.replace(/^ws/, 'http').replace(/\/+$/, '') + '/geo', { cache: 'no-store' });
        const g = await r.json();
        this.hint = geoHint(String(g.c || ''), String(g.p || ''));
        this.render();
      } catch { /* no hint */ }
    }
  }

  confirm(what: string) { const now = performance.now(); if (this.armed === what && now - this.armedAt < 4000) { this.armed = ''; return true; } this.armed = what; this.armedAt = now; return false; }

  // plate: a player's row, with their insignia
  btn(label: string, sub: string, onClick: (() => void) | null, key: string, plate?: HTMLElement) {
    const b = document.createElement('button'); b.className = 'mb fr'; b.dataset.code = key;
    const name = document.createElement('span'); name.textContent = label;
    const em = document.createElement('em'); em.textContent = sub;
    if (plate) { plate.classList.add('plate'); b.append(plate); }
    if (label) b.append(name);
    b.append(em);
    if (onClick) b.addEventListener('click', onClick); else b.disabled = true;
    return b;
  }

  render() {
    const fc = this.f.fc, v: FwView | null = fc.fw, box = $('#fw-body');
    const focused = this.f.focusKey(box);
    box.innerHTML = '';
    const head = (t: string) => { const h = document.createElement('h3'); h.textContent = t; box.appendChild(h); };
    const list = () => { const d = document.createElement('div'); d.className = 'frlist'; box.appendChild(d); return d; };
    if (!v) { $('#fw-sub').textContent = fc.connected ? 'Loading…' : 'Connecting to the friends list…'; this.f.restoreFocus(box, focused); return; }
    const me = fc.me ? `This device: ${fc.me.name} · friend code ${fc.me.code.slice(0, 3)}-${fc.me.code.slice(3)}` : '';
    $('#fw-me').textContent = me;
    if (v.member) {
      $('#fw-sub').textContent = 'Online matches where every person is one of the four are ranked. AI seats are fine.';
      head('Ranking');
      const l = list();
      [...v.slots].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).forEach((s, i) => {
        const played = (s.w || 0) + (s.l || 0);
        l.appendChild(this.btn('', `${i + 1}. ${s.me ? 'you · ' : ''}${s.rating} · ${played ? `${s.w} won, ${s.l} lost` : 'no matches yet'}${s.taken ? '' : ' · not claimed'}`, null, 'r-' + s.id, who(s.tag || '', s.name)));
      });
      if (v.recent?.length) {
        head('Recent matches');
        const r = list();
        const nm = (id: string) => v.slots.find(s => s.id === id)?.name || id;
        v.recent.forEach((m, i) => r.appendChild(this.btn(`${m.w.map(nm).join(' + ')} beat ${m.l.map(nm).join(', ')}`, `${m.d.map(d => `${nm(d.slot)} ${d.delta >= 0 ? '+' : ''}${d.delta}`).join(' · ')} · ${ago(m.at)}`, null, 'm-' + i)));
      }
    } else {
      $('#fw-sub').textContent = 'Which one are you? Attila approves each player once. After that the profile is locked to your account on every device you sign in to.';
      const l = list();
      for (const s of v.slots) {
        // Attila8080 belongs to one account only; that account can take nothing else
        const adminSlot = s.id === 'attila', mine = !!v.canAdmin;
        const hint = this.hint[0] === s.id ? ' · looks like you' : this.hint.includes(s.id) ? ' · maybe you' : '';
        const k = 'cancel-' + s.id;
        const sub = s.taken ? 'taken' : s.asked ? (this.armed === k ? 'press again to cancel' : 'waiting for Attila · press to cancel') : adminSlot ? (mine ? 'claim: this is your account' : "Attila's account only") : mine ? 'not yours' : 'claim' + hint;
        const can = !s.taken && !s.asked && (adminSlot ? mine : !mine);
        const act = s.asked ? () => { if (this.confirm(k)) fc.fwCancel(); this.render(); } : can ? () => fc.fwClaim(s.id) : null;
        l.appendChild(this.btn('', sub, act, 'c-' + s.id, who(s.tag || '', s.name)));
      }
    }
    if (hasPasskeys()) { // the way back to your profile on a new or cleared browser
      const k = list();
      if (v.member && fc.pk && !fc.pk.mine.length) k.appendChild(this.btn('Save a passkey now', 'so you never lose this profile: Face ID or fingerprint', () => fc.passkeySave(), 'pk-save'));
      if (!v.member) k.appendChild(this.btn('Sign in with passkey', 'already set up on another browser? Face ID or fingerprint', () => fc.passkeySignIn(), 'pk-in'));
    }
    if (v.admin) {
      head('Admin');
      const a = list();
      for (const r of v.reqs || []) {
        const slot = v.slots.find(s => s.id === r.slot)?.name || r.slot;
        a.appendChild(this.btn(`Approve ${r.name} as ${slot}`, `friend code ${r.code.slice(0, 3)}-${r.code.slice(3)}`, () => fc.fwAnswer(r.slot, r.code, true), 'y-' + r.slot + r.code));
        a.appendChild(this.btn(`Refuse ${r.name}`, slot, () => fc.fwAnswer(r.slot, r.code, false), 'n-' + r.slot + r.code));
      }
      for (const s of v.slots) if (s.taken && !s.me) {
        const k = 'free-' + s.id;
        a.appendChild(this.btn(this.armed === k ? `Press again to free ${s.name}` : `Free ${s.name}`, 'if they lost their account: they claim it again, rating kept', () => { if (this.confirm(k)) fc.fwFree(s.id); this.render(); }, k));
      }
      if (!a.children.length) { const p = document.createElement('p'); p.className = 'fine'; p.textContent = 'No claims waiting.'; a.appendChild(p); }
    }
    this.f.restoreFocus(box, focused);
    this.f.on.host.refocus();
  }
}
