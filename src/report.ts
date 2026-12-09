// End-of-match performance report: APM, five category scores, strengths/weaknesses,
// an absolute grade (fixed targets, same for everyone) and a relative grade (vs this opponent).
// All targets live in TARGETS so they can be tuned after playtests.

import { World } from './sim';
import { TICK_HZ } from './data';

export const TARGETS = {
  incomePerMin: 1200,  // supply earned per minute that scores 100
  bankOk: 250,         // average unspent supply with no penalty
  bankPenaltyPer: 8,   // each 8 supply above bankOk costs 1 point of the spending half
  mastShareFull: 0.6,  // holding 60% of mast value on average scores 100
  tradeFull: 0.75,     // destroying 75% of all value traded scores 100
  counterFull: 0.55,   // 55% of damage dealt with the counter bonus scores 100
  apmFull: 60,         // 60 actions per minute scores 100
  weights: { economy: 0.2, map: 0.2, trading: 0.25, counters: 0.15, production: 0.1, apm: 0.1 },
  winBonus: 8,
};

export type Device = 'touch' | 'mouse' | 'gamepad' | 'ai' | 'unknown';
export const DEVICE_NAMES: Record<Device, string> = { touch: 'Touch', mouse: 'Keyboard + mouse', gamepad: 'Controller', ai: 'AI', unknown: 'Unknown' };

export interface Cat { key: string; name: string; score: number; detail: string; tip: string }
export interface Report {
  apm: number; actions: number; minutes: number; device: Device; won: boolean;
  cats: Cat[]; absolute: number; absGrade: string; relative: number; relGrade: string;
  strengths: Cat[]; weaknesses: Cat[];
}

const clamp = (x: number) => Math.max(0, Math.min(100, x));

export function grade(score: number) {
  const bands: [number, string][] = [[90, 'S'], [80, 'A'], [70, 'B'], [60, 'C'], [50, 'D'], [0, 'E']];
  for (const [min, letter] of bands) {
    if (score >= min) {
      const top = min === 90 ? 100 : min + 10;
      const pos = (score - min) / (top - min);
      return letter + (pos >= 0.67 ? '+' : pos < 0.33 && letter !== 'E' ? '−' : '');
    }
  }
  return 'E';
}

export function baseReport(w: World, pid: number, selections: number, device: Device, speed = 1): Omit<Report, 'relative' | 'relGrade'> {
  const st = w.players[pid].stats;
  const gameMin = Math.max(0.5, w.tick / TICK_HZ / 60); // economy rates use game time, so speed does not change them
  const minutes = gameMin / speed; // real minutes: APM and match length
  const actions = device === 'ai' ? st.cmds * 2 : st.cmds + selections; // an AI order counts as select + command
  const apm = actions / minutes;
  const avgBank = st.samples ? st.bankSum / st.samples : 0;
  const income = st.supplyEarned / gameMin;
  const share = st.samples ? st.mastShare / st.samples : 0;
  const traded = st.valueKilled + st.valueLost;
  const tradeRatio = traded ? st.valueKilled / traded : 0.5;
  const counterFrac = st.dmg ? st.dmgCounter / st.dmg : 0;
  const idle = st.prodTotal ? st.prodIdle / st.prodTotal : 1;
  const spend = clamp(100 - Math.max(0, avgBank - TARGETS.bankOk) / TARGETS.bankPenaltyPer);
  const cats: Cat[] = [
    { key: 'economy', name: 'Economy', score: clamp(0.65 * clamp(income / TARGETS.incomePerMin * 100) + 0.35 * spend),
      detail: `${Math.round(income)} supply/min, ${Math.round(avgBank)} unspent on average`,
      tip: avgBank > 500 ? 'Spend your supply: queue units and fill base slots.' : 'Build supply pads early and grab crates.' },
    { key: 'map', name: 'Map control', score: clamp(share / TARGETS.mastShareFull * 100),
      detail: `held ${Math.round(share * 100)}% of mast value on average`, tip: 'Send a scout to masts early and retake lost ones quickly.' },
    { key: 'trading', name: 'Army trading', score: clamp((tradeRatio - 0.25) / (TARGETS.tradeFull - 0.25) * 100),
      detail: `destroyed ${Math.round(st.valueKilled)} vs lost ${Math.round(st.valueLost)}`, tip: 'Fight where you have the bigger army or a turret, and pull back hurt units.' },
    { key: 'counters', name: 'Counters', score: clamp(counterFrac / TARGETS.counterFull * 100),
      detail: `${Math.round(counterFrac * 100)}% of damage with a counter bonus`, tip: 'Infantry beat air, vehicles beat infantry, air beats vehicles. Build what beats their army.' },
    { key: 'production', name: 'Production', score: st.prodTotal ? clamp((1 - idle) * 100) : 0,
      detail: st.prodTotal ? `buildings busy ${Math.round((1 - idle) * 100)}% of the time` : 'no production buildings', tip: 'Keep every barracks, garage and airfield training.' },
  ];
  const won = w.teamWon(pid);
  const W = TARGETS.weights;
  const apmScore = clamp(apm / TARGETS.apmFull * 100);
  let absolute = cats.reduce((a, c) => a + c.score * (W as any)[c.key], 0) + apmScore * W.apm + (won ? TARGETS.winBonus : 0);
  absolute = clamp(absolute);
  const sorted = [...cats].sort((a, b) => b.score - a.score);
  return { apm, actions, minutes, device, won, cats, absolute, absGrade: grade(absolute), strengths: sorted.slice(0, 2), weaknesses: sorted.slice(-2).reverse() };
}

// relative grade: your result against this opponent; it rises against weaker opponents by design
// foe may be one opponent or the average absolute score of several (online: the human opponents)
export function withRelative(me: Omit<Report, 'relative' | 'relGrade'>, foe: Omit<Report, 'relative' | 'relGrade'> | number): Report {
  const foeAbs = typeof foe === 'number' ? foe : foe.absolute;
  const rel = clamp(70 + (me.absolute - foeAbs) * 0.5 + (me.won ? 6 : -6));
  return { ...me, relative: rel, relGrade: grade(rel) };
}

// ---- match history kept on this device (for comparing devices later) ----
export interface HistoryRow { at: string; level: string; result: 'win' | 'loss'; device: Device; apm: number; abs: number; absGrade: string; rel: number; relGrade: string; minutes: number; cats: Record<string, number> }
const KEY = 'brinkline.history.v1';
export function loadHistory(): HistoryRow[] { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
export function saveHistory(row: HistoryRow) {
  try { const h = loadHistory(); h.push(row); localStorage.setItem(KEY, JSON.stringify(h.slice(-200))); } catch { /* storage unavailable */ }
}
