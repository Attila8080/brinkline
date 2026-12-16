// Day and night: the sun climbs, crosses the sky and sets over a match, then night falls and lights come on.
// Draw-only. The time of day comes from the match tick, so every player sees the same sky, but nothing here
// feeds back into the sim (night sight, if we add it, would live in sim.ts like the weather rules).
//
// Phase p runs 0..1 over one full cycle: 0 = sunrise, DAY_FRAC = sunset, back to 0 = the next sunrise.
// Demo/test hooks: ?tod=dawn|morning|noon|evening|dusk|night|0..1 pins the time; ?day=fast runs a 2-minute cycle.

export const DN_SET = { on: true, cycleSec: 14 * 60, startPhase: 0.06, pinned: -1 };
const DAY_FRAC = 0.62; // share of the cycle the sun is up
const NAMED: Record<string, number> = { dawn: 0.985, sunrise: 0.0, morning: 0.08, noon: 0.31, evening: 0.55, sunset: 0.615, dusk: 0.64, night: 0.8 };
if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search);
  const t = q.get('tod'); if (t) { const v = t in NAMED ? NAMED[t] : parseFloat(t); if (isFinite(v)) DN_SET.pinned = ((v % 1) + 1) % 1; }
  if (q.get('day') === 'fast') DN_SET.cycleSec = 120;
  if (q.get('day') === 'off') DN_SET.on = false;
}

export interface DayNight {
  phase: number;
  elev: number; // sun height -1..1 (below 0 = night)
  sun: { x: number; y: number }; // shadow offset per px of height (world units), points away from the sun / moon
  shadowA: number; // shadow opacity multiplier 0..1
  tint: [number, number, number]; // multiply colour for the whole scene (255 = no change)
  desat: number; // 0..1 how much colour drains away
  lights: number; // 0..1 headlights, windows, floodlights
  label: string;
}

// colour grade keyed on sun height: [elev, r, g, b, desat, lights]
const KEYS: number[][] = [
  [1.0, 255, 255, 255, 0, 0],
  [0.35, 255, 250, 240, 0, 0],
  [0.14, 255, 218, 170, 0.04, 0],
  [0.03, 250, 190, 146, 0.08, 0.3],
  [-0.06, 200, 146, 160, 0.22, 0.8],
  [-0.16, 128, 122, 168, 0.42, 1],
  [-0.32, 86, 100, 146, 0.55, 1],
  [-1.0, 76, 90, 134, 0.6, 1],
];
function grade(e: number) {
  for (let i = 1; i < KEYS.length; i++) {
    const a = KEYS[i - 1], b = KEYS[i];
    if (e >= b[0]) { const k = (e - b[0]) / (a[0] - b[0]); return a.map((v, j) => b[j] + (v - b[j]) * k); }
  }
  return KEYS[KEYS.length - 1];
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function dayPhase(tick: number, hz = 20) {
  if (DN_SET.pinned >= 0) return DN_SET.pinned;
  return (DN_SET.startPhase + tick / hz / DN_SET.cycleSec) % 1;
}

const NOON: DayNight = { phase: 0.31, elev: 1, sun: { x: 0.85, y: 0.2 }, shadowA: 1, tint: [255, 255, 255], desat: 0, lights: 0, label: 'Day' };
export function dayNight(tick: number, hz = 20): DayNight {
  if (!DN_SET.on) return NOON;
  const p = dayPhase(tick, hz);
  const day = p < DAY_FRAC;
  const s = day ? p / DAY_FRAC : (p - DAY_FRAC) / (1 - DAY_FRAC); // progress through the day or the night
  const elev = day ? Math.sin(Math.PI * s) : -Math.sin(Math.PI * s);
  // sun: rises in the east (right of the map), swings round the north, sets in the west, so shadows sweep across.
  // At night a dim moon hangs in the north-west and casts faint short shadows.
  let az: number, len: number, shadowA: number;
  if (day || elev > -0.05) {
    const t = day ? s : 1;
    az = -0.3 - t * (Math.PI - 0.6); // toward the sun: east (-0.3 rad) through north (-pi/2) to west
    const e = Math.max(0.02, elev);
    len = Math.min(3.2, 0.45 + 2.4 * (1 - e) * (1 - e));
    shadowA = smooth(0.0, 0.14, elev);
  } else {
    az = -2.2; len = 0.7; shadowA = 0.32 * smooth(-0.08, -0.3, elev);
  }
  const g = grade(elev);
  const label = elev > 0.14 ? 'Day' : elev > -0.17 ? (day ? (s < 0.5 ? 'Dawn' : 'Dusk') : (s < 0.5 ? 'Dusk' : 'Dawn')) : 'Night';
  return { phase: p, elev, sun: { x: -Math.cos(az) * len, y: -Math.sin(az) * len }, shadowA, tint: [g[1], g[2], g[3]], desat: g[4], lights: g[5], label };
}

// HUD clock text, e.g. "Dusk 19:40" (a 24 h clock where the sun rises at 06:00 and sets at 20:52)
export function clockText(d: DayNight) {
  const hrs = (6 + d.phase * 24 + 24) % 24, h = Math.floor(hrs), m = Math.floor((hrs - h) * 60);
  return `${d.label} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
if (typeof window !== 'undefined') (window as unknown as { __daynight: typeof DN_SET }).__daynight = DN_SET; // test hook
