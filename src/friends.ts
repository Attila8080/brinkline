// Friends client: keeps this device's secret key, talks to the friends hub on the relay, and tracks
// the friends list, who is online, and incoming invites. No DOM in here.
//
// The secret key (20 letters) never leaves this browser except to the hub, which keeps only a hash of it.
// It doubles as the backup code: typing it on another device restores the same friend code and friends.

import { CODE_ALPHABET } from './net';

export const FC_LEN = 6, KEY_LEN = 20;
export const RECOVER_LEN = 8; // a one-use recovery code from the admin, typed where a sign-in code goes
export type Status = 'menu' | 'lobby' | 'match';
export interface FriendEntry { code: string; name: string; rel: 'f' | 'in' | 'out' | 'x'; tag?: string; clan?: string; st?: Status | 'off'; open?: boolean }
export interface Incoming { k: 'inv' | 'ask'; from: string; name: string; room?: string; info?: string; exp: number }
export interface FwSlot { id: string; name: string; tag?: string; taken: boolean; me: boolean; asked: boolean; rating?: number; w?: number; l?: number }
export interface FwView { member: string | null; admin: boolean; canAdmin?: boolean; slots: FwSlot[]; recent?: { at: number; w: string[]; l: string[]; d: { slot: string; delta: number }[] }[]; reqs?: { slot: string; name: string; code: string; at: number }[] }
/** a change to the ways into the account, as the server remembers it */
export interface Sign { at: number; what: string; dev: string; way: string }
export interface KeyStore { get(k: string): string | null; set(k: string, v: string): void; del(k: string): void }

const KEY = 'brinkline.key', SEEN = 'brinkline.signs';
const sig = (s: Sign) => [s.at, s.what, s.way].join();
export const fmtFc = (c: string) => (c && c.length === FC_LEN ? c.slice(0, 3) + '-' + c.slice(3) : c);
export const cleanFc = (s: string) => s.toUpperCase().split('').filter(ch => CODE_ALPHABET.includes(ch)).join('');
export const validFc = (s: string) => s.length === FC_LEN && [...s].every(ch => CODE_ALPHABET.includes(ch));
export function newKey() {
  const out: string[] = [];
  while (out.length < KEY_LEN) { const b = new Uint8Array(32); crypto.getRandomValues(b); for (const x of b) if (x < 240 && out.length < KEY_LEN) out.push(CODE_ALPHABET[x % 20]); }
  return out.join('');
}
export const hasPasskeys = () => typeof window !== 'undefined' && !!(window as any).PublicKeyCredential && !!navigator.credentials && window.isSecureContext;
const b64u = (b: ArrayBuffer) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (s: string) => { const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; };
function passkeyErr(e: unknown, what: 'save' | 'in') {
  const n = (e as any)?.name || '';
  if (n === 'NotAllowedError' || /cancel/i.test(String((e as any)?.message))) return what === 'save' ? 'Passkey not saved (cancelled)' : 'No passkey chosen. If you never saved one on this phone or its account, use the QR or a sign-in code';
  if (n === 'InvalidStateError') return 'This device already has a passkey for your account';
  return 'Passkeys did not work here: ' + (n || String(e)).slice(0, 60);
}
export const fmtKey = (k: string) => k.replace(/(.{5})(?=.)/g, '$1 ');

export class FriendsClient {
  ws: WebSocket | null = null;
  me: { code: string; name: string } | null = null;
  friends: FriendEntry[] = [];
  incoming: Incoming[] = [];      // invites and join requests waiting for an answer
  asked = new Map<string, number>(); // friend code -> when we asked to join them (their invite then auto-joins)
  connected = false;
  st: Status = 'menu'; open = false;
  stopped = false; closed = false;
  retry = 0;
  timer: any = null; pinger: any = null;
  restoring: string | null = null; prevKey: string | null = null;
  ticketWait: ((t: string) => void) | null = null;
  lastErr = '';
  onChange: () => void = () => {};
  onScores: (m: any) => boolean = () => false; // high scores and clans (scores-ui.ts)
  onHello: () => void = () => {};
  onIncoming: (i: Incoming) => void = () => {};
  onNote: (text: string) => void = () => {};
  takeTag: () => string = () => '';        // a tag designed here that the account does not have yet
  onTag: (tag: string) => void = () => {}; // the tag the account wears ('' = none)
  onAccount: (m: any) => void = () => {}; // messages for the account page. me: signed in, gone: signed out or closed
  dev = 'device';                         // what this device is called in the account's list
  wantName = '';                          // a gamer tag typed while offline: asked for once connected
  onSignedIn: (name: string) => void = () => {}; // this device became an existing player: use that player's name here too

  constructor(public url: string, public store: KeyStore, public name: () => string) {}

  key() { let k = this.store.get(KEY); if (!k || k.length !== KEY_LEN) { k = newKey(); this.store.set(KEY, k); } return k; }

  start() {
    if (!this.url || this.ws) return;
    try { (navigator as any).storage?.persist?.(); } catch { /* ask the browser to keep our data; it may say no */ }
    this.stopped = false; this.closed = false;
    const ws = new WebSocket(this.url.replace(/\/+$/, '') + '/friends');
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      ws.send(JSON.stringify({ k: 'hello', key: this.key(), name: this.name(), st: this.st, open: this.open, restore: !!this.restoring, link: this.linking || undefined, dev: this.dev }));
      this.pinger = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 25000);
    };
    ws.onmessage = ev => { if (ev.data === 'pong') return; let m: any; try { m = JSON.parse(String(ev.data)); } catch { return; } if (m && typeof m === 'object') this.handle(m); };
    ws.onclose = () => {
      clearInterval(this.pinger);
      if (this.ws !== ws) return;
      this.ws = null; this.connected = false; this.onChange();
      if (this.stopped) return;
      const wait = Math.min(30000, 2000 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.start(), wait);
    };
    ws.onerror = () => { /* onclose follows */ };
  }
  stop() { this.stopped = true; clearTimeout(this.timer); clearInterval(this.pinger); const ws = this.ws; this.ws = null; this.connected = false; try { ws?.close(); } catch { /* ignore */ } }
  restart() { this.stop(); this.retry = 0; this.start(); }

  handle(m: any) {
    if (this.onScores(m)) return;
    switch (m.k) {
      case 'me':
        this.me = { code: String(m.code), name: String(m.name) }; this.connected = true;
        if (typeof m.tag === 'string') { // a tag made while offline goes up, unless we just became another player: then theirs counts
          const own = this.takeTag();
          if (own && own !== m.tag && !this.restoring && !this.linking) this.saveTag(own); else this.onTag(m.tag);
        }
        this.send({ k: 'fw' }); // are we one of the 4-way players? (shows the hidden 4-way button)
        if (this.restoring) { this.restoring = null; this.prevKey = null; this.onSignedIn(this.me.name); this.onNote('Restored: welcome back'); }
        this.passkeyPrep();
        { const want = this.wantName; this.wantName = ''; if (want && want !== this.me.name) this.rename(want); this.onSignedIn(this.me.name); } // the server owns the name
        this.onAccount({ k: 'me' }); this.onHello();
        if (this.linking) { this.linking = null; this.prevKey = null; this.onSignedIn(this.me.name); this.onNote(`Signed in as ${this.me.name}: welcome back`); }
        break;
      case 'fw': {
        this.fw = m as FwView;
        const mine = this.fw.slots?.find(s => s.me); // a 4-way player's name is always their profile name, on every device
        if (mine) this.onSignedIn(mine.name);
        break;
      }
      case 'ac': case 'prog': case 'aiok': case 'gsok': case 'tagok': case 'rec': case 'recs': this.onAccount(m); break; // the account page (account-ui.ts)
      case 'fwres': { const me = (m.d as any[])?.find(x => x.slot === this.fw?.member); if (me) this.onNote(`4-way ranking: ${me.delta >= 0 ? '+' : ''}${me.delta}`); break; }
      case 'fwask': this.onNote(`${m.name} asks to be ${m.slot} in 4-way`); break;
      case 'list': this.friends = Array.isArray(m.friends) ? m.friends : []; break;
      case 'st': { const f = this.friends.find(x => x.code === m.code); if (f) { f.st = m.st; f.open = !!m.open; } break; }
      case 'req': this.onNote(`${m.name} wants to be friends`); break;
      case 'inv': case 'ask': {
        const i: Incoming = { k: m.k, from: m.from, name: m.name, room: m.room, info: m.info, exp: m.k === 'inv' ? Math.min(Number(m.exp) || 0, Date.now() + 120000) : Date.now() + 60000 };
        this.incoming = this.incoming.filter(x => !(x.from === i.from && x.k === i.k)).concat(i);
        this.onIncoming(i); break;
      }
      case 'no': this.onNote(m.what === 'ask' ? `${m.name} can't take you right now` : `${m.name} said no thanks`); break;
      case 'sent': this.onNote(`Sent to ${m.name}`); break;
      case 'err':
        this.lastErr = m.msg; this.checkWait?.(false); this.checkWait = null;
        if (m.check) this.passkeyPrep();
        if (m.tag) this.onAccount(m); // a gamer tag that was refused
        if ((m.restore && this.restoring) || (m.link && this.linking)) { // unknown code: go back to our own key
          this.restoring = null; this.linking = null;
          if (this.prevKey) this.store.set(KEY, this.prevKey); this.prevKey = null;
        }
        if (m.closed) { this.stop(); this.closed = true; } // suspended or deleted: don't keep trying
        this.onNote(String(m.msg)); break;
      case 'ticket': this.ticketWait?.(String(m.t)); this.ticketWait = null; break;
      case 'rekeyed': if (this.pendingKey) { this.store.set(KEY, this.pendingKey); this.pendingKey = null; this.seen(); this.onNote('Everything else is signed out, and you have a new backup code'); this.passkeyPrep(); } break;
      case 'linkcode': this.link = { code: String(m.code), exp: Date.now() + Math.min(300000, Math.max(0, Number(m.exp) - Date.now() || 300000)) }; break;
      case 'linked': break;
      case 'pkchal': this.pk = { need: !!m.need, chal: String(m.chal), uid: String(m.uid), name: String(m.name), code: String(m.code), mine: Array.isArray(m.mine) ? m.mine.map(String) : [] }; break;
      case 'pksaved': this.onNote('Passkey saved: on a new or cleared browser, press Sign in with passkey'); this.passkeyPrep(); break;
      case 'checked': this.checkWait?.(true); this.checkWait = null; break;
      case 'unwayed': this.onNote('Done: that can’t open your account any more'); this.passkeyPrep(); break;
      case 'signs': this.way = String(m.way || ''); this.signs = Array.isArray(m.l) ? m.l : []; this.newSigns(); break;
      case 'pkin': if (m.same) { this.onNote('This browser is already signed in to that account'); this.passkeyPrep(); } else { this.useLink(String(m.link)); this.onNote(`Passkey accepted: signing in as ${m.name}…`); } break;
      case 'pair': this.pair = { code: String(m.code), exp: Date.now() + Math.min(300000, Math.max(0, Number(m.exp) - Date.now() || 300000)) }; break;
      case 'paired': this.pair = null; this.useLink(String(m.link)); this.onNote(`Approved on your phone: signing in as ${m.name}…`); break;
      case 'pairinfo': this.onPairInfo({ code: String(m.code), dev: String(m.dev), same: !!m.same }); break;
      case 'approved': this.onNote(`Your ${m.dev} is now signed in as you`); break;
      case 'signedout': // another device signed this one out: start again as a new, empty player
        this.store.del(KEY); this.store.del(SEEN); this.me = null; this.friends = []; this.link = null; this.onTag('');
        this.onAccount({ k: 'gone' }); this.onNote('You were signed out from another device'); break;
      case 'forgotten': this.store.del(KEY); this.store.del(SEEN); this.me = null; this.friends = []; this.onTag(''); this.onAccount({ k: 'gone' }); this.onNote('Your account is closed, and erased in 30 days. Changed your mind? Ask Attila before then'); break;
    }
    this.onChange();
  }
  pendingKey: string | null = null;
  linking: string | null = null;                         // sign-in code being used on this device
  link: { code: string; exp: number } | null = null;     // sign-in code this device made for another one
  pair: { code: string; exp: number } | null = null;
  fw: FwView | null = null;
  pk: { need: boolean; chal: string; uid: string; name: string; code: string; mine: string[] } | null = null; // a fresh passkey challenge, fetched ahead
     // QR code this device shows, for a signed-in phone to approve
  onPairInfo: (p: { code: string; dev: string; same: boolean }) => void = () => {};

  send(m: any) { if (this.ws && this.ws.readyState === 1 && this.connected) { this.ws.send(JSON.stringify(m)); return true; } return false; }
  setStatus(st: Status, open: boolean) { if (st === this.st && open === this.open) return; this.st = st; this.open = open; this.send({ k: 'st', st, open }); }
  rename(name: string) { this.send({ k: 'name', name }); }
  saveTag(t: string) { return this.send({ k: 'tag', t }); }
  add(code: string) { return this.send({ k: 'add', code: cleanFc(code) }); }
  accept(code: string) { this.send({ k: 'accept', code }); }
  remove(code: string) { this.send({ k: 'remove', code }); }
  block(code: string) { this.send({ k: 'block', code }); }
  invite(to: string, room: string, info: string) { this.send({ k: 'inv', to, room, info }); }
  ask(to: string) { if (this.send({ k: 'ask', to })) this.asked.set(to, Date.now()); }
  decline(i: Incoming) { this.drop(i); this.send({ k: 'no', to: i.from, what: i.k }); }
  drop(i: Incoming) { this.incoming = this.incoming.filter(x => x !== i); }
  pending() { const now = Date.now(); this.incoming = this.incoming.filter(i => i.exp > now); return this.incoming; }
  forget() { return this.guarded(() => { this.send({ k: 'forget' }); }); }
  // sign in on another device: ask for a short code to type there
  linkCode() { this.send({ k: 'linkcode' }); }
  // sign this device in with a code from a signed-in device: a fresh key joins that player
  useLink(code: string) {
    if (code.length !== FC_LEN && code.length !== RECOVER_LEN) return;
    this.prevKey = this.store.get(KEY); this.linking = code; this.store.set(KEY, newKey()); this.store.set(SEEN, 'new');
    this.me = null; this.friends = []; this.restart();
  }
  // this device (e.g. an Xbox) asks to be signed in from a phone: the hub gives a code to show as a QR code
  pairStart(dev: string) { this.send({ k: 'pair', dev }); }
  pairInfo(code: string) { return this.send({ k: 'pairinfo', code }); }
  approve(code: string) { return this.guarded(() => { this.send({ k: 'approve', code }); }); }
  // ---------- ways into the account ----------
  way = ''; signs: Sign[] = [];
  /** changes made somewhere else that the player has not answered yet */
  news(): Sign[] { const seen = (this.store.get(SEEN) || '').split('|'); return this.signs.filter(s => s.way !== this.way && !seen.includes(sig(s))); }
  private newSigns() { if (this.store.get(SEEN) === 'new') this.seen(); else if (this.news().length) this.onNews(); } // a device that has just signed in starts with a clean slate
  onNews: () => void = () => {};
  seen() { this.store.set(SEEN, this.signs.map(sig).join('|')); this.onAccount({ k: 'seen' }); }
  /** sign out one device or remove one passkey */
  removeWay(id: string) { return this.guarded(() => { this.send({ k: 'unway', id }); }); }
  private checkWait: ((ok: boolean) => void) | null = null;
  /** asks for the passkey if the server wants to see one first. Call it straight from a tap */
  async check(): Promise<boolean> {
    const pk = this.pk; if (!pk) { this.onNote('Not ready yet: try again in a moment'); this.passkeyPrep(); return false; }
    if (!pk.need) return true;
    if (!hasPasskeys()) { this.onNote('This needs your passkey, and this browser has none. Do it on your phone or computer'); return false; }
    this.pk = null;
    this.onNote('This needs your passkey. If it isn’t on this device, do it on your phone or computer');
    try {
      const c = await navigator.credentials.get({ publicKey: { challenge: unb64u(pk.chal), rpId: location.hostname, userVerification: 'required', timeout: 120000, allowCredentials: pk.mine.map(id => ({ type: 'public-key' as const, id: unb64u(id) })) } }) as PublicKeyCredential | null;
      if (!c) throw new Error('cancelled');
      const r = c.response as AuthenticatorAssertionResponse;
      const ok = new Promise<boolean>(res => { this.checkWait = res; setTimeout(() => { if (this.checkWait === res) { this.checkWait = null; res(false); } }, 8000); });
      if (!this.send({ k: 'pkcheck', cred: { id: c.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature) } })) { this.onNote('Not connected: try again in a moment'); return false; }
      return await ok;
    } catch (e) { this.onNote((e as any)?.name === 'NotAllowedError' ? 'Nothing changed: this needs your passkey. If you lost it, ask Attila' : passkeyErr(e, 'in')); return false; }
    finally { this.passkeyPrep(); }
  }
  private async guarded(f: () => void) { if (await this.check()) f(); }

  // Passkeys. Browsers only open the Face ID / fingerprint prompt straight from a tap, so the challenge
  // is fetched ahead of time and the tap calls the browser at once.
  passkeyPrep() { this.pk = null; this.send({ k: 'pkchal' }); }
  async passkeySave() {
    const pk = this.pk; if (!pk || !hasPasskeys()) { this.onNote('Passkeys are not available here yet: try again in a moment'); this.passkeyPrep(); return; }
    if (pk.need) { if (await this.check()) this.onNote('Checked. Now press Save another passkey once more'); return; } // each prompt needs its own tap
    this.pk = null;
    try {
      const c = await navigator.credentials.create({ publicKey: {
        rp: { id: location.hostname, name: 'Brinkline' },
        user: { id: unb64u(pk.uid), name: `${pk.name} (${fmtFc(pk.code)})`, displayName: pk.name },
        challenge: unb64u(pk.chal),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        excludeCredentials: pk.mine.map(id => ({ type: 'public-key' as const, id: unb64u(id) })),
        attestation: 'none', timeout: 120000,
      } }) as PublicKeyCredential | null;
      if (!c) throw new Error('cancelled');
      const r = c.response as AuthenticatorAttestationResponse;
      this.send({ k: 'pkreg', cred: { id: c.id, clientDataJSON: b64u(r.clientDataJSON), attestationObject: b64u(r.attestationObject) } });
    } catch (e) { this.onNote(passkeyErr(e, 'save')); this.passkeyPrep(); }
  }
  async passkeySignIn() {
    const pk = this.pk; if (!pk || !hasPasskeys()) { this.onNote('Passkeys are not available here yet: try again in a moment'); this.passkeyPrep(); return; }
    this.pk = null;
    try {
      const c = await navigator.credentials.get({ publicKey: { challenge: unb64u(pk.chal), rpId: location.hostname, userVerification: 'preferred', timeout: 120000 } }) as PublicKeyCredential | null;
      if (!c) throw new Error('cancelled');
      const r = c.response as AuthenticatorAssertionResponse;
      this.send({ k: 'pklogin', cred: { id: c.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature) } });
    } catch (e) { this.onNote(passkeyErr(e, 'in')); this.passkeyPrep(); }
  }
  fwClaim(slot: string) { this.send({ k: 'fwclaim', slot }); }
  fwAnswer(slot: string, code: string, yes: boolean) { this.send({ k: 'fwok', slot, code, yes }); }
  fwFree(slot: string) { this.send({ k: 'fwfree', slot }); }
  fwCancel() { this.send({ k: 'fwcancel' }); }
  signOutOthers() { return this.guarded(() => { const k = newKey(); this.pendingKey = k; this.send({ k: 'signout', key: k }); }); }
  restore(key: string) {
    if (key.length !== KEY_LEN) return;
    this.prevKey = this.store.get(KEY); this.restoring = key; this.store.set(KEY, key); this.store.set(SEEN, 'new');
    this.me = null; this.friends = []; this.restart();
  }
  // a one-use ticket that lets the room show friends a verified tick beside our name
  ticket(): Promise<string> {
    if (!this.send({ k: 'ticket' })) return Promise.resolve('');
    return new Promise(res => { this.ticketWait = res; setTimeout(() => { if (this.ticketWait === res) { this.ticketWait = null; res(''); } }, 1500); });
  }
  isFriend(code: string | undefined) { return !!code && this.friends.some(f => f.code === code && f.rel === 'f'); }
}
