// Glue between the relay and a Game: turns a MatchCfg into a Setup, and routes frames and departures.
// No DOM here, so Node tests use exactly this path.

import { Game, Setup } from './game';
import { RelayClient, MatchCfg, NetEvent, speedOf, resolveMap } from './net';
import { Frame } from './lockstep';
import { baseReport, Device } from './report';
import { ST_DEVICES, powerList, unitList } from './stats';
import { counted } from './consent';
import { winOf, teamsLabel, weatherOf, sideOf } from './data';

export function setupFromCfg(cfg: MatchCfg, myPeer: number): Setup {
  const me = cfg.players.find(p => p.peer === myPeer);
  if (!me) throw new Error('not in this match');
  return {
    players: cfg.players.map(p => ({ name: p.name, ai: p.ai, human: p.peer !== undefined })),
    teams: cfg.players.map(p => Math.min(3, Math.max(0, p.team | 0))),
    colors: cfg.players.map(p => Math.min(3, Math.max(0, (typeof p.color === 'number' ? p.color : p.team) | 0))),
    sides: cfg.players.map(p => sideOf(p.side)),
    me: me.pid, seed: cfg.seed, mode: cfg.mode, speed: speedOf(cfg.speed), win: winOf(cfg.win), weather: weatherOf(cfg.weather), supers: cfg.supers !== false, map: typeof cfg.map === 'string' ? cfg.map : undefined,
    label: new Set(cfg.players.map(p => p.team)).size === cfg.players.length ? `online FFA (${cfg.players.length})` : `online ${teamsLabel(cfg.players.map(p => p.team))}`,
  };
}

export class OnlineMatch {
  game: Game;
  pidOfPeer = new Map<number, number>();
  tags: string[]; // insignia of every seat ('' = none, or the AI), for the results screen: kept from the start, as people may leave
  lost = false; // our own connection dropped
  onLost: () => void = () => {};
  constructor(public client: RelayClient, public cfg: MatchCfg, meta: () => [number, string]) {
    this.cfg = cfg = resolveMap(cfg); // a 'random' map is rolled from the relay's seed, the same on every screen
    this.tags = cfg.players.map(p => (p.peer !== undefined && client.peerTag.get(p.peer)) || '');
    this.game = new Game(setupFromCfg(cfg, client.you));
    for (const p of cfg.players) if (p.peer !== undefined) this.pidOfPeer.set(p.peer, p.pid);
    this.game.session.goOnline({
      me: this.game.me,
      humans: cfg.players.filter(p => p.peer !== undefined).map(p => p.pid),
      delay: cfg.delay,
      send: f => client.send(f),
      meta,
    });
    this.game.sendSay = m => client.send(m);
    // the match was decided: tell the relay which people won (it only rates 4-way members)
    this.game.onOver = () => {
      const wt = this.game.world.winTeam;
      client.send({ k: 'res', w: cfg.players.filter(p => p.peer !== undefined && p.team === wt).map(p => p.peer), p: cfg.map, s: this.rows(), m: this.mine(), x: this.game.world.players.map(p => [unitList(p.stats.made, p.stats.gone), powerList(p.stats.pw)]), n: counted() ? 0 : 1 });
    };
    // knocked out while the others play on: my own grade now, in case I leave before the end
    this.game.onOut = () => client.send({ k: 'mine', m: this.mine() });
    // humans who already left between the start message and now
    for (const [peer, pid] of this.pidOfPeer) if (peer !== client.you && !client.peers.has(peer)) this.game.playerLeft(pid);
  }
  /** the same on every screen, so the relay can compare them (see cleanRows in server/room.ts) */
  rows(): number[][] {
    const w = this.game.world, drops = this.game.session.dropAt;
    return w.players.map(p => { const st = p.stats, end = p.outAt || w.tick, at = drops.get(p.id);
      return [st.kills, st.lost, st.towersTaken, st.captures, st.powers, w.score(p.id), p.outAt, at !== undefined && at < end ? 1 : 0].map(n => Math.max(0, Math.min(1e7, Math.floor(n)))); });
  }
  mine(): number[] {
    const g = this.game, r = baseReport(g.world, g.me, g.selections, g.mainDevice() as Device, g.speed);
    return [Math.round(r.absolute), Math.min(999, Math.round(r.apm)), ST_DEVICES.indexOf(g.mainDevice()) + 1];
  }
  handle(e: NetEvent) {
    if (e.k === 'msg' && e.d && e.d.k === 'f') {
      const pid = this.pidOfPeer.get(e.from);
      if (pid !== undefined) this.game.session.receive(pid, e.d as Frame);
    } else if (e.k === 'msg' && e.d && e.d.k === 'say') {
      const pid = this.pidOfPeer.get(e.from);
      if (pid !== undefined) this.game.hearSay(pid, e.d);
    } else if (e.k === 'gone') {
      const pid = this.pidOfPeer.get(e.id);
      if (pid !== undefined) this.game.playerLeft(pid);
    } else if (e.k === 'closed' || e.k === 'error') {
      if (!this.lost) { this.lost = true; this.onLost(); }
    }
  }
}
