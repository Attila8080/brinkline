import { crate } from './crate.js'; import { M, at, hull3 } from './kit.js';
// Vehicle crate: big blue container with a raised white star.
export const build = () => crate({ s: 3.4, h: 2.0, body: 0x2f74cf, dark: 0x1a427c, strap: 0x9cc8ff, deco: (add, s, y) => {
  const W = M(0xffffff, { e: 0x444444 }), k = s * 0.32;
  for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4 - Math.PI / 4, P = (r, t) => [Math.cos(t) * r * k, Math.sin(t) * r * k], q = [P(1, a), P(0.42, a + 0.63), P(0.42, a - 0.63), [0, 0]]; add(hull3(q.flatMap(p => [[p[0], y - 0.05, p[1]], [p[0], y + 0.16, p[1]]]), W)); }
} });
