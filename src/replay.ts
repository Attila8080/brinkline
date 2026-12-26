// Plays a recording again: feeds its orders into a real Game, tick by tick, and compares the check numbers on the way.
// No DOM here: the watching screen, the reader and the Node tests all use it.

import { Game, Setup } from './game';
import { setupFromCfg } from './match';
import { MatchCfg, resolveMap } from './net';
import { validCommand, MAX_FRAME_CMDS, Session } from './lockstep';
import { Command } from './sim';
import { RULES, SPEEDS, SpeedKey } from './data';
import { Recording, plainCfg } from './recording';

export class Replay {
  game: Game; good = 0; bad = -1; // check numbers that matched, and the first tick that did not
  private at = new Map<number, [number, Command[]][]>(); private want: Map<number, number>; private people: number[];
  constructor(public rec: Recording, me?: number) {
    const cfg = resolveMap(rec.cfg as MatchCfg); this.people = cfg.players.filter(p => p.peer !== undefined).map(p => p.pid);
    const setup = setupFromCfg(cfg, cfg.players[this.people[0]].peer!); if (me !== undefined) setup.me = me;
    this.game = new Game(setup); this.game.replay = true;
    for (const [t, seat, c] of rec.frames) { const l = this.at.get(t) || []; l.push([seat, (c as any[]).filter(validCommand).slice(0, MAX_FRAME_CMDS)]); this.at.set(t, l); }
    this.want = new Map(rec.marks);
    const s = this.game.session; s.goOnline({ me: -1, humans: this.people, delay: cfg.delay, send: () => {} }); s.sentUpTo = Infinity; // nobody here gives orders
  }
  get over() { return this.game.over || this.game.world.tick >= this.rec.end; }
  /** one tick; false when it has ended */
  step(): boolean {
    if (this.over) return false;
    const g = this.game, s: Session = g.session, t = g.world.tick, m = new Map<number, Command[]>(), here = this.at.get(t) || [];
    for (const p of this.people) {
      if (t > this.rec.last[p]) { if (!s.dropAt.has(p)) s.dropAt.set(p, this.rec.last[p] + 1); continue; }
      if (t >= s.online!.delay) m.set(p, here.find(x => x[0] === p)?.[1] || []);
    }
    if (m.size) s.frames.set(t, m);
    if (!g.tick()) return false;
    const h = this.want.get(g.world.tick);
    if (h !== undefined) { if (h === g.world.hash()) this.good++; else if (this.bad < 0) this.bad = g.world.tick; }
    return true;
  }
}

/** a match against the computer, as a recording. null: not one of those */
export function soloRecording(g: Game, build: string, ver: number): Recording | null {
  const s: Setup = g.setup, speed = (Object.keys(SPEEDS) as SpeedKey[]).find(k => SPEEDS[k] === g.speed);
  if (g.online || g.mission || g.replay || s.sandbox || !speed || !g.session.marks) return null;
  const cfg = { seed: s.seed, delay: RULES.inputDelay, mode: 'custom', speed, map: g.world.map.id, win: s.win, weather: s.weather, supers: s.supers !== false,
    players: s.players.map((p, i) => ({ pid: i, name: '', peer: i === g.me ? 1 : undefined, ai: p.ai, team: s.teams[i], color: s.colors?.[i] ?? s.teams[i], side: s.sides?.[i] || 'us' })) };
  const by = new Map<number, unknown[]>();
  for (const c of g.session.log) if (c.player === g.me) by.set(c.tick, [...(by.get(c.tick) || []), c.c]);
  return JSON.parse(JSON.stringify({ v: 1, build, ver, online: false, cfg: plainCfg(cfg), frames: [...by].map(([t, c]) => [t, g.me, c]), last: s.players.map((_, i) => (i === g.me ? g.world.tick : -1)), marks: g.session.marks, end: g.world.tick }));
}
