// Notes for the match statistics about matches against the computer, missions and a new player's first steps
// (online matches are counted by the relay). Nothing is noted while the player has counting switched off.
// Notes wait on the device until the server has them, a few dozen at most.

import type { Game } from './game';
import type { MissionRun } from './mission-kit';
import { agreed, counted, onCounted } from './consent';
import { Note, STATS_VER, ST_DIFFS, ST_LEVELS, ST_MISSIONS, ST_POWERS, ST_UNITS, cleanList, powerList, unitList } from './stats';
import { REC_SIDES } from './record';

const WAIT = 'brinkline.count', STEPS = 'brinkline.steps', KEEP = 40, BYTES = 1900; // BYTES: under the hub's limit for one message
type Store = { get(k: string): string | null; set(k: string, v: string): void; del(k: string): void };
type End = 'w' | 'l' | 'q';

export class Counter {
  private wait: Note[] = []; private sent = { id: 0, n: 0 };
  private open = new Map<Game, true>(); // started, and not yet ended for the totals
  constructor(private send: (m: any) => void, private store: Store) {
    try { const l = JSON.parse(store.get(WAIT) || '[]'); if (Array.isArray(l)) this.wait = l.filter(n => n?.v === STATS_VER).slice(-KEEP); } catch { /* start empty */ }
    onCounted(() => { if (!counted()) { this.wait = []; this.sent = { id: 0, n: 0 }; this.keep(); } else this.step(0); });
    if (counted()) { this.step(0); if (agreed().on && agreed().on < new Date().toISOString().slice(0, 10)) this.step(4); }
  }
  private keep() { if (this.wait.length) this.store.set(WAIT, JSON.stringify(this.wait)); else this.store.del(WAIT); }
  private note(n: Note) { if (!counted()) return; this.wait.push(n); if (this.wait.length > KEEP) { this.wait = this.wait.slice(-KEEP); this.sent = { id: 0, n: 0 }; } this.keep(); if (!this.sent.id) this.flush(); }
  /** signed in, or signed in again: send what is waiting */
  flush() {
    this.sent = { id: 0, n: 0 }; if (!this.wait.length || !counted()) return;
    let n = 1; while (n < Math.min(5, this.wait.length) && JSON.stringify(this.wait.slice(0, n + 1)).length < BYTES) n++;
    this.sent = { id: 1 + Math.floor(Math.random() * 1e9), n }; this.send({ k: 'gs', id: this.sent.id, n: this.wait.slice(0, n) });
  }
  acked(id: number) { if (!id || id !== this.sent.id) return; this.wait.splice(0, this.sent.n); this.keep(); this.flush(); }

  /** first steps, each once, and only for players who began with the welcome page */
  step(s: number) {
    if (!agreed().fresh || !counted()) return;
    const had = this.store.get(STEPS) || ''; if (had.includes(String(s))) return;
    this.store.set(STEPS, had + s); this.note({ t: 's', v: STATS_VER, s });
  }
  start(g: Game, online: boolean) {
    if (!online && g.level === 'passive' && !g.mission) return; // the sandbox
    this.step(1); if (online) return;
    this.open.clear(); this.open.set(g, true);
    const n = this.about(g, 's'); if (n) this.note(n);
  }
  end(g: Game, won: boolean, online: boolean) {
    if (!online && g.level === 'passive' && !g.mission) return;
    this.step(2); if (won) this.step(3);
    if (!online) this.close(g, won ? 'w' : 'l');
  }
  /** the player walked away before the end; out already means it was lost */
  left(g: Game) { this.close(g, g.pl.alive ? 'q' : 'l'); }
  private close(g: Game, r: End) { if (!this.open.delete(g)) return; const n = this.about(g, r); if (n) this.note(n); }

  private about(g: Game, r: 's' | End): Note | null {
    const secs = r === 's' ? undefined : Math.min(6 * 3600, Math.round(g.world.tick / g.hz)), run = g.mission as MissionRun | null;
    if (run) {
      const m = ST_MISSIONS.indexOf(run.def.id), d = ST_DIFFS.indexOf(run.diff); if (m < 0 || d < 0) return null;
      return { t: 'm', v: STATS_VER, r, m, d, secs, at: r === 'q' ? Math.min(2, Math.floor((run.stage / Math.max(1, run.def.stages.length)) * 3)) as 0 | 1 | 2 : undefined };
    }
    const level = ST_LEVELS.indexOf(g.level), side = REC_SIDES.indexOf(g.pl.side); if (level < 0 || side < 0) return null;
    const many = g.world.players.filter(p => g.world.isEnemy(g.me, p.id)).length > 1 ? 1 : 0, st = g.pl.stats, over = r === 'w' || r === 'l';
    return { t: 'a', v: STATS_VER, r, level, side, many, secs, u: over ? cleanList(unitList(st.made, st.gone), 3, ST_UNITS.length) : undefined, p: over ? cleanList(powerList(st.pw), 2, ST_POWERS.length) : undefined };
  }
}
