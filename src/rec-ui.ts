// Match recordings, the player's side: the question, the answer in Settings, and handing in matches against the computer.
// Online matches are recorded by the relay, and only when everyone in them said yes. The answer lives with the account.

import type { Game } from './game';
import type { FriendsClient } from './friends';
import { skipAsk } from './consent';
import { soloRecording } from './replay';
import { squeeze, unsqueeze, okBuild, REC_MIN_SECS } from './recording';
import { STATS_VER } from './stats';
import { TICK_HZ } from './data';

declare const __BUILD__: string;
/** the published version this is, or '' in a build that can't be found again: nothing is recorded on those */
export const BUILD = typeof __BUILD__ === 'string' && okBuild(__BUILD__) ? __BUILD__ : '';

export class RecUi {
  on = false; yes: boolean | null = null; n = 0; known = false; // what the server says: is anything being recorded, my answer, and how many recordings I am in
  onState: () => void = () => {};
  private wait: ((m: any) => void) | null = null; private sent = new WeakSet<Game>();
  constructor(public fc: FriendsClient, public http: string) {}
  handle(m: any) {
    if (m.k === 'rec') { this.known = true; this.on = m.on === true; this.yes = typeof m.yes === 'boolean' ? m.yes : null; this.n = Number(m.n) || 0; this.onState(); }
    else if (m.k === 'recs') { this.wait?.(m); this.wait = null; }
    else if (m.k === 'gone') { this.known = false; this.yes = null; this.on = false; this.n = 0; this.onState(); }
  }
  /** asked once an account, while matches are being recorded */
  mustAsk() { return !skipAsk() && this.fc.connected && this.known && this.on && this.yes === null; }
  answer(yes: boolean) { if (!this.fc.send({ k: 'rec', yes })) { this.known = false; this.onState(); return false; } this.yes = yes; if (!yes) this.n = 0; this.onState(); return true; }

  /** a match against the computer begins */
  begin(g: Game) { if (this.fc.connected && this.on && this.yes && BUILD && !g.online && !g.mission && !g.replay && !g.setup.sandbox) { g.session.marks = []; g.recording = true; } }
  /** it ended, or the player left it */
  async finish(g: Game) {
    if (!g.recording || g.online || this.sent.has(g)) return; this.sent.add(g);
    if (!this.yes || g.world.tick < REC_MIN_SECS * TICK_HZ) return;
    const r = soloRecording(g, BUILD, STATS_VER); if (!r) return;
    try { const d = await squeeze(r), t = await this.fc.ticket(); if (t) { await fetch(`${this.http}/rec?t=${t}`, { method: 'POST', body: d }); this.n++; } } catch { /* no connection: this one is lost */ }
  }
  /** every recording I am in, for Your data */
  async mine(): Promise<unknown[]> {
    const out: unknown[] = [];
    for (let i = 0, n = this.n ? 1e4 : 0; i < n; i++) {
      const m = await new Promise<any>(ok => { this.wait = ok; if (!this.fc.send({ k: 'recs', i })) { this.wait = null; ok(null); return; } setTimeout(() => { if (this.wait === ok) { this.wait = null; ok(null); } }, 6000); });
      if (!m?.r) break;
      n = m.n; out.push({ ended: new Date(m.r.at).toISOString(), against: m.r.online ? 'people' : 'the computer', map: m.r.map, minutes: Math.round(m.r.secs / 60), youAreSeat: m.r.seat, recording: await unsqueeze(m.r.d) });
      await new Promise(ok => setTimeout(ok, 220)); // the server takes a few messages a second
    }
    return out;
  }
}
