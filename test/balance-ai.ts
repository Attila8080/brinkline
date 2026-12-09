// AI level check: a controller-speed bot (25 orders/min, 1.5 s reaction, full income, no handicap)
// plays each AI level on several seeds and both start sides. Run: npx esbuild test/balance-ai.ts --bundle --platform=node --outfile=/tmp/bal.js && node /tmp/bal.js
import { World, Cmd } from '../src/sim';
import { mapFor } from '../src/map';
import { AI, AI_PROFILES, AiLevel, AiProfile } from '../src/ai';
import { RULES } from '../src/data';

const BOT: AiProfile = { ...AI_PROFILES.normal, thinkEvery: 30, apm: 25, income: 1, armyCap: 40, queue: 2, firstAttack: 6, attackAt: 14, grow: 6, waveMax: 36, pause: 45 };
class Bot extends AI { get prof() { return BOT; } }

function run(seed: number, level: AiLevel, botSeat: number) {
  const w = new World(mapFor(2, 'ffa'), 2, seed, ['A', 'B'], [0, 1]);
  const ais = [0, 1].map(i => i === botSeat ? new Bot(i, 'normal', seed + 1 + i) : new AI(i, level, seed + 1 + i));
  w.incomeMul[1 - botSeat] = AI_PROFILES[level].income;
  const pending = new Map<number, Cmd[]>();
  for (let t = 0; t < 20 * 60 * 30 && w.winTeam < 0; t++) {
    for (const ai of ais) for (const c of ai.update(w)) { const k = w.tick + RULES.inputDelay; (pending.get(k) || pending.set(k, []).get(k)!).push({ tick: k, player: ai.me, c }); }
    const list = (pending.get(w.tick) || []).sort((a, b) => a.player - b.player); pending.delete(w.tick);
    w.step(list);
  }
  return { win: w.winTeam < 0 ? 'draw' : w.teamWon(botSeat) ? 'bot' : 'ai', min: w.tick / 1200, reason: (w as any).winReason };
}
const levels = (process.argv[2] || 'recruit,easy,normal,hard').split(',') as AiLevel[];
const N = +(process.argv[3] || 10);
for (const lv of levels) {
  let bot = 0, ai = 0, draw = 0, mins = 0; const firsts: string[] = [];
  for (let i = 0; i < N; i++) {
    const r = run(1000 + i * 37, lv, i % 2);
    if (r.win === 'bot') bot++; else if (r.win === 'ai') ai++; else draw++;
    mins += r.min; firsts.push(`${r.win[0]}${r.min.toFixed(0)}`);
  }
  console.log(`${lv.padEnd(8)} bot wins ${bot}/${N}, AI wins ${ai}, draws ${draw}, avg ${(mins / N).toFixed(1)} min  [${firsts.join(' ')}]`);
}
