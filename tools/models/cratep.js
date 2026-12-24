import { crate } from './crate.js'; import { M, at, hull3, box, cyl, C } from './kit.js';
// Power crate: red casing with a raised yellow lightning bolt and two battery terminals.
export const build = () => crate({ s: 2.1, h: 1.25, body: 0xc23427, dark: 0x7c1d14, strap: 0x3a3e41, deco: (add, s, y) => {
  const Y = M(0xffd83a, { e: 0x8a6a00 }), k = s * 0.36, p = (a, b) => [[a[0] * k, y, a[1] * k], [b[0] * k, y, b[1] * k]].flatMap(q => [q, [q[0], y + 0.12, q[2]]]);
  const tri = t => add(hull3(t.flatMap(q => [[q[0] * k, y - 0.05, q[1] * k], [q[0] * k, y + 0.14, q[1] * k]]), Y));
  tri([[-1, 0.25], [0.12, 0.05], [0.12, -0.45]]); tri([[1, -0.25], [-0.12, -0.05], [-0.12, 0.45]]);
} });
