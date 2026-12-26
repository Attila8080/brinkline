// Opens recordings with a link from the admin console: #watch=... plays one on screen, #read=... plays all the new
// ones as fast as it can and sends back what they show (find.ts). The link's code is good for an hour.

import type { Game } from './game';
import { Replay } from './replay';
import { findFacts } from './find';
import { unsqueeze, validRecording } from './recording';
import { BUILD } from './rec-ui';
import { SIDES, TICK_HZ } from './data';

const m = typeof location !== 'undefined' ? /^#(watch|read)=([0-9a-f]{32})$/.exec(location.hash) : null;
/** opened with a link from the console: this page plays recordings, and does nothing else */
export const viewer = m ? { kind: m[1] as 'watch' | 'read', token: m[2] } : null;
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const text = (s: string, t: string) => { const e = $(s); if (e.textContent !== t) e.textContent = t; };
const clock = (ticks: number) => { const s = Math.floor(ticks / TICK_HZ); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const SPEEDS = [1, 2, 4, 8, 16];

export class Watch {
  replay: Replay | null = null; speed = 1; paused = false; jump = 0; private acc = 0; private rec: any = null;
  constructor(public http: string, public use: (g: Game) => void, public tell: (title: string, body: string) => void) {}

  async open() {
    const v = viewer!; history.replaceState(null, '', location.pathname + location.search); // the code does not stay in the address bar
    try { if (v.kind === 'read') await this.readAll(v.token); else await this.watch(v.token); }
    catch (e) { console.error(e); this.tell('That did not work', 'Check the connection, then open the link from the console again.'); }
  }
  private async get(q: string) { const r = await fetch(`${this.http}/rec?${q}`); return r.ok ? r.json() : null; }

  // ---------- watching ----------
  private async watch(t: string) {
    this.tell('Opening the recording…', '');
    const r = await this.get('w=' + t), rec = r && await unsqueeze(r.d);
    if (!rec || !validRecording(rec)) { this.tell('This link has run out', 'Open the recording from the console again.'); return; }
    this.rec = rec; $('#watchbar').hidden = false; document.body.classList.add('watching');
    $('#w-play').addEventListener('click', () => { this.paused = !this.paused; this.bar(); });
    $('#w-speed').addEventListener('click', () => { this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length]; this.bar(); });
    $('#w-skip').addEventListener('click', () => { const g = this.replay!.game; this.jump = Math.max(this.jump, g.world.tick) + 60 * TICK_HZ; });
    $('#w-again').addEventListener('click', () => this.start());
    $('#w-view').addEventListener('click', () => { // everything, then each player in turn
      const g = this.replay!.game, n = g.world.players.length;
      if (!g.seeAs) { g.seeAs = true; g.me = 0; } else if (g.me + 1 < n) g.me++; else { g.seeAs = false; g.me = 0; }
      if (g.seeAs) { const hq = g.world.get(g.pl.hq); if (hq) g.lookAt(hq.x, hq.y); } this.bar();
    });
    this.start();
  }
  private start() { this.replay = new Replay(this.rec, 0); this.jump = 0; this.acc = 0; this.paused = false; this.use(this.replay.game); this.bar(); }
  private bar() {
    const r = this.replay; if (!r) return; const g = r.game, p = g.pl;
    text('#w-play', this.paused ? 'Play' : 'Pause'); text('#w-speed', this.speed + '×'); text('#w-view', g.seeAs ? `View: ${p.name} (${SIDES[p.side].short})` : 'View: everything');
    text('#w-time', `${clock(g.world.tick)} of ${clock(r.rec.end)}${r.bad >= 0 ? ' · not right after ' + clock(r.bad) : r.over ? ' · the end' : ''}`);
  }
  /** once a frame; how far to the next step, for smooth drawing */
  advance(dt: number): number {
    const r = this.replay; if (!r) return 1; const g = r.game, until = performance.now() + 14;
    if (this.jump > g.world.tick) { const stop = performance.now() + 40; while (this.jump > g.world.tick && performance.now() < stop) if (!r.step()) this.jump = 0; this.acc = 0; }
    else if (!this.paused && !g.paused && !r.over) { this.acc += dt * this.speed; while (this.acc >= 1 / g.hz && performance.now() < until) { if (!r.step()) { this.acc = 0; break; } this.acc -= 1 / g.hz; } this.acc = Math.min(this.acc, 2 / g.hz); } // a slow device plays slower instead of falling behind
    this.bar(); return Math.min(1, this.acc * g.hz);
  }

  // ---------- reading ----------
  private async readAll(t: string) {
    let done = 0, bad = 0;
    for (;;) {
      const r = await this.get(`r=${t}&b=${BUILD}`); if (!r) { this.tell('This link has run out', 'Press Read the new matches in the console again.'); return; }
      if (!r.id) {
        if (!r.build) { this.tell('All matches are read', `${done} here${bad ? `, and ${bad} that did not play back right were left out` : ''}. The console now shows what they say. You can close this page.`); return; }
        const next = new URL(`v/${r.build}/`, document.baseURI); // the rest were played on another version of the game: that one has to read them
        if (!(await fetch(next, { method: 'HEAD' }).catch(() => null))?.ok) { this.tell('Some matches could not be read', `${r.left} were played on version ${r.build}, which is not kept any more.`); return; }
        next.hash = 'read=' + t; location.replace(next); return;
      }
      this.tell('Reading matches', `${r.left} to go. Keep this page open.`);
      let f = null; try { const rec = await unsqueeze(r.d); if (validRecording(rec)) f = await findFacts(new Replay(rec), () => new Promise(ok => setTimeout(ok, 0))); } catch (e) { console.error(e); }
      if (f) done++; else bad++;
      await fetch(`${this.http}/rec?r=${t}&id=${r.id}`, { method: 'POST', body: JSON.stringify(f) });
    }
  }
}
