import * as THREE from 'three';
import { ConvexGeometry } from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
// Small shared kit for the code-built models: materials in the house palette and basic shapes.
export { THREE };
export const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.85, metalness: o.m ?? 0.05, flatShading: o.flat ?? true, emissive: o.e ?? 0 });
export const C = { SAND: M(0xc2ab82), SAND_D: M(0x9c8866), PAD: M(0xa8946e), DECK: M(0x464b48, { r: 0.8, m: 0.2 }), DARK: M(0x2a2d2e), STEEL: M(0x5f666b, { r: 0.45, m: 0.55 }),
  STEEL_D: M(0x3a3e41, { r: 0.4, m: 0.6 }), MAG: M(0xff00ff, { r: 0.6 }), BAG: M(0xb8a57e, { r: 1 }), CRATE: M(0x6e7150), YEL: M(0xd9a92b, { r: 0.6 }), GLASS: M(0x24323a, { r: 0.15, m: 0.6 }) };
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
export const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
export const cyl = (r1, r2, h, seg, m) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m);
export const sph = (r, m, a = 10, b = 7) => new THREE.Mesh(new THREE.SphereGeometry(r, a, b), m);
export const hull3 = (pts, m) => new THREE.Mesh(new ConvexGeometry(pts.map(p => V(...p))), m);
export const ring = (r, y, n = 8, rot = Math.PI / 8) => Array.from({ length: n }, (_, i) => { const a = rot + i * 2 * Math.PI / n; return [r * Math.cos(a), y, r * Math.sin(a)]; });
export const oct = (h, c, y) => [[h, y, h - c], [h, y, -h + c], [-h, y, h - c], [-h, y, -h + c], [h - c, y, h], [-h + c, y, h], [h - c, y, -h], [-h + c, y, -h]];
// a bar between two points
export function bar(a, b, w, m, seg = 4) { const A = V(...a), B = V(...b), d = B.clone().sub(A), g = cyl(w, w, d.length(), seg, m); g.position.copy(A).addScaledVector(d, 0.5); g.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return g; }
export function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
export const lit = g => { g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g; };
