import { makeSoldier, sniperRifle, sniperGear } from './soldier.js';
// Sniper: lies prone when not moving; aims and fires prone.
const MAP = { idle: 'prone', aim: 'prone', fire: 'prone-fire' };
let S; export function build() { S = makeSoldier(sniperRifle(), { gear: sniperGear }); return S; }
export function pose(n, t) { S.pose(MAP[n] || n, t); }
