import { makeSoldier } from './soldier.js';
let S; export function build() { S = makeSoldier(); return S; }
export function pose(n, t) { S.pose(n, t); }
