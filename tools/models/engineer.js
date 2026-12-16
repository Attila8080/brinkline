import { makeSoldier, torch, engineerGear } from './soldier.js';
let S; export function build() { S = makeSoldier(torch(), { gear: engineerGear }); return S; }
export function pose(n, t) { S.pose(n, t); }
