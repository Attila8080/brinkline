import { makeSoldier, launcher, rocketGear } from './soldier.js';
let S; export function build() { S = makeSoldier(launcher(), { gear: rocketGear }); return S; }
export function pose(n, t) { S.pose(n, t); }
