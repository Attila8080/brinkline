// 4-player map balance: AI-only matches on Crossroads, FFA and 2v2. Every corner should win about equally.
import './env';
import { Game } from '../src/game';
const res: string[] = [];
const modes = (process.env.MODES || 'ffa,2v2').split(',') as ('ffa' | '2v2')[];
const N = +(process.env.N || 6);
for (const mode of modes) for (let seed = 1; seed <= N; seed++) {
  const g = new Game({ players: [0, 1, 2, 3].map(i => ({ name: 'P' + i, ai: 'normal' as const })), teams: mode === '2v2' ? [0, 0, 1, 1] : [0, 1, 2, 3], me: 0, seed: seed * 101, mode, label: 'test' });
  // me=0 is also an AI here
  while (!g.over && g.world.tick < 20 * 60 * 25) g.tick();
  const w = g.world;
  const share = w.players.map(p => (p.stats.mastShare / Math.max(1, p.stats.samples)).toFixed(2));
  res.push(`${mode} seed ${seed}: winner team ${w.winTeam} (${w.winReason || 'time'}) at ${(w.tick / 1200).toFixed(1)} min, mast share ${share.join('/')}`);
  console.log(res[res.length - 1]);
}
