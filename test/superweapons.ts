// The seven superweapons: the building, its charge, and what each one does.  npm run supertest
import { World, Ent, Command } from '../src/sim';
import { BLDS, SIDE_KEYS, SIDES, SUPER, SUPERS, SUPER_FX, SLOT_BUILDS, Side, UNITS, bldStats, bldCost } from '../src/data';
import { validCommand } from '../src/lockstep';
import { MapDef, mapFor } from '../src/map';
import { AI } from '../src/ai';
import { buildMatch, emptyLobby } from '../src/net';

let bad = 0;
const field: MapDef = { name: 'Field', w: 3200, h: 1600, starts: [{ x: 200, y: 800 }, { x: 3000, y: 800 }], sites: [], towers: [], crateSpots: [{ x: 3100, y: 80 }], rocks: [] };
const ok = (c: unknown, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const near = (a: number, b: number, e = 1) => Math.abs(a - b) <= e;
const step = (w: World, n = 1, cmds: [number, Command][] = []) => { for (let i = 0; i < n; i++) w.step(i ? [] : cmds.map(([player, c]) => ({ tick: w.tick, player, c }))); };
const see = (w: World) => { for (const s of w.seen) s.fill(1); };
function world(a: Side, b: Side = 'us', n = 2, teams?: number[], real = false) {
  const w = new World(real || n > 2 ? mapFor(n, 'ffa') : field, n, 7, ['a', 'b', 'c', 'd'].slice(0, n), teams, [a, b, 'us', 'us'].slice(0, n) as Side[]);
  for (const e of [...w.ents.values()]) if (e.type === 'unit' || e.type === 'crate') w.ents.delete(e.id);
  for (const p of w.players) { p.supply = 5000; p.power = 5000; p.tier = 3; p.pop = 0; }
  see(w); return w;
}
function give(w: World, pid: number) { // a finished one, ready to fire
  const hq = w.get(w.players[pid].hq)!; step(w, 1, [[pid, { t: 'build', base: hq.id, slot: 0, kind: 'super' }]]);
  const b = w.superOf(pid)!; b.built = true; b.hp = b.maxHp; b.sh = b.shMax; b.chg = 0; return b;
}
// a clear spot in the middle of the map
const mid = (w: World) => w.grid.nearestOpen(w.map.w / 2, w.map.h / 2);
const put = (w: World, kind: string, owner: number, x: number, y: number) => { const u = w.newEnt('unit', kind, owner, x, y, UNITS[kind].hp, UNITS[kind].radius); u.men = UNITS[kind].men || 1; u.sh = UNITS[kind].shield || 0; w.players[owner].pop += UNITS[kind].pop; u.order.t = 'move'; u.stunT = 1e6; return u; };
const fire = (w: World, pid: number, pts: { x: number; y: number }[], dir = 0) => step(w, 1, [[pid, { t: 'super', pts, dir }]]);
const land = SUPER.delay; // ticks from the order until it lands

// ---- the building ----
for (const s of SIDE_KEYS) {
  const st = bldStats('super', s), c = bldCost('super', s);
  ok(st.hp + st.shield === 1500 && c.s === 800 && c.p === 150, `${SIDES[s].short}: ${SUPERS[s].bld} stands ${st.hp} + ${st.shield} and costs 800 and 150`);
}
{
  const w = world('us'), p = w.players[0], hq = w.get(p.hq)!, build = (slot: number): [number, Command][] => [[0, { t: 'build', base: hq.id, slot, kind: 'super' }]];
  ok(SLOT_BUILDS.includes('super'), 'it is in the build menu');
  p.tier = 2; step(w, 1, build(0)); ok(!w.superOf(0), 'not before Tier 3'); p.tier = 3;
  w.supers = false; step(w, 1, build(0)); ok(!w.superOf(0), 'not when the match has them switched off'); w.supers = true;
  for (const v of w.vis) v.fill(0);
  step(w, 1, build(0)); const b = w.superOf(0)!; ok(b && !b.built, 'it goes up');
  step(w, 12); ok(w.canSee(1, b), 'the enemy sees it from the moment building starts');
  step(w, 1, build(1)); ok(w.countBlds(0, 'super') === 1, 'one per player');
  step(w, BLDS.super.time * 20); ok(b.built && near(b.chg, SUPER.first, 40), 'after 60 s it starts to charge');
  const c0 = b.chg; p.power = 0; for (const e of w.ents.values()) if (e.type === 'tower') e.owner = -1;
  step(w, 100); ok(b.chg === c0 && w.starved(b), 'without power the countdown stands still');
  p.power = 10; step(w, 200); ok(near(p.power, 10 - 8.5, 0.1) && b.chg === c0 - 200, 'it uses 0.85 power a second');
  p.power = 500; fire(w, 0, [mid(w), mid(w), mid(w)]); ok(!w.shots.length, 'it cannot fire while it charges');
  step(w, b.chg); ok(b.chg === 0, 'charged'); step(w, 300); const pw = p.power; step(w, 200); ok(p.power >= pw, 'and then it uses no more power');
  w.seen[0].fill(0); fire(w, 0, [{ x: w.map.w - 60, y: w.map.h - 60 }, mid(w), mid(w)]); ok(!w.shots.length, 'never into ground its side has not seen'); see(w);
  fire(w, 0, [mid(w)]); ok(!w.shots.length, 'the rods need three targets');
  fire(w, 0, [mid(w), mid(w), mid(w)]); ok(w.shots.length === 1 && b.chg > SUPER.again - 3, 'it fires, and charges for 4 minutes');
}
// ---- captured ----
{
  const w = world('us', 'elders'), b = give(w, 0); w.takeBld(b, 1); ok(b.owner === 1 && b.chg === SUPER.first, 'captured: the charge starts again');
  b.chg = 0; fire(w, 1, [mid(w)]); ok(w.shots[0]?.side === 'elders', "and it fires the new owner's weapon");
  const w2 = world('us', 'elders'), b1 = give(w2, 0), b2 = give(w2, 1); w2.takeBld(b1, 1); step(w2, 1);
  ok(!w2.get(b1.id) && w2.superOf(1) === b2, 'somebody who has one already blows the second one up');
}
// ---- Command bases, own side ----
for (const s of SIDE_KEYS) {
  const w = world(s), hq = w.get(w.players[1].hq)!, own = w.get(w.players[0].hq)!; give(w, 0); const p = { x: hq.x, y: hq.y };
  fire(w, 0, SUPERS[s].aim === 'rods' ? [p, p, p] : [p]); step(w, land + 700); // the gun of the base has nobody to shoot at
  const lost = 1 - hq.hp / hq.maxHp; ok(lost > 0.02 && lost <= 0.2501, `${SUPERS[s].name}: a Command base loses ${Math.round(lost * 100)}%`);
  hq.hp = 100; const b = w.superOf(0)!; b.chg = 0; fire(w, 0, SUPERS[s].aim === 'rods' ? [p, p, p] : [p]); step(w, land + 700); ok(hq.hp >= 1 && w.winner < 0, 'and is never finished off by it');
  b.chg = 0; const me = put(w, 'tank', 0, own.x + 300, own.y), h0 = own.hp, q = { x: own.x + 100, y: own.y };
  fire(w, 0, SUPERS[s].aim === 'rods' ? [q, q, q] : [q]); step(w, land + 200); ok(me.hp === me.maxHp && own.hp === h0, 'it never hurts its own side');
}
{ const w = world('us', 'us', 3, [0, 1, 0]); give(w, 0); const p = mid(w), a = put(w, 'tank', 2, p.x, p.y); fire(w, 0, [p, p, p]); step(w, land + 40); ok(a.hp === a.maxHp, 'nor an ally'); }

// ---- what each one does ----
const run = (s: Side, foe: Side, f: (w: World, p: { x: number; y: number }) => void) => { const w = world(s, foe); give(w, 0); f(w, mid(w)); };
run('us', 'us', (w, p) => {
  const a = put(w, 'tank', 1, p.x, p.y), b = put(w, 'tank', 1, p.x + 400, p.y), c = put(w, 'tank', 1, p.x, p.y + 400), d = put(w, 'warden', 1, p.x + 200, p.y + 200), g = put(w, 'gunship', 1, p.x, p.y);
  fire(w, 0, [p, { x: b.x, y: b.y }, { x: c.x, y: c.y }]); step(w, land - 2); ok(a.hp > 0 && a.hp === a.maxHp, 'Thunderhead: nothing happens for 10 seconds'); step(w, 40);
  ok(a.hp <= 0 && b.hp <= 0 && c.hp <= 0, 'three rods, three Tanks'); ok(d.hp === d.maxHp && g.hp === g.maxHp, 'what stands between them, and aircraft, are fine');
});
run('china', 'us', (w, p) => {
  const L = SUPER_FX.lane, first = put(w, 'warden', 1, p.x - L.len / 2 + 80, p.y), last = put(w, 'warden', 1, p.x + L.len / 2 - 80, p.y), off = put(w, 'rifle', 1, p.x, p.y + 220);
  fire(w, 0, [p], 0); step(w, land + 45); ok(first.hp < first.maxHp && last.hp === last.maxHp, 'Marching Fire: it starts at one end'); step(w, 160);
  ok(last.hp < last.maxHp && off.hp === off.maxHp, 'and rolls to the other, only inside the lane');
});
run('ashen', 'us', (w, p) => {
  const b = w.spawnBld('garage', 1, p.x, p.y, 0, -1, true), g = put(w, 'gunship', 1, p.x, p.y); const t = put(w, 'warden', 1, p.x + 120, p.y);
  fire(w, 0, [p]); step(w, land + 5); ok(near(b.maxHp - b.hp, SUPERS.ashen.dmg) && t.hp < t.maxHp && g.hp === g.maxHp, 'Undermine: buildings and ground units, no aircraft');
  const r = put(w, 'rifle', 1, p.x - 100, p.y), h = t.hp; step(w, 200); ok(near(r.maxHp - r.hp, 10 * SUPER_FX.fumes, SUPER_FX.fumes + 1) && t.hp === h, 'fumes hurt soldiers and nothing else');
});
run('android', 'us', (w, p) => {
  for (let i = 0; i < 6; i++) put(w, 'rifle', 1, p.x + (i % 3) * 30 - 30, p.y + (i > 2 ? 20 : -20)); w.players[0].pop = 0; const bld = w.superOf(0)!;
  fire(w, 0, [p]); step(w, land + 170); const n = [...w.ents.values()].filter(e => e.kind === 'picket' && e.owner === 0).length, want = Math.min(6, Math.floor(6 * UNITS.rifle.s / SUPER_FX.remake.per));
  ok(n === want && n > 0, `The Remaking: six Rifle squads make ${n} Picket squads`);
  bld.chg = 0; w.players[0].pop = w.players[0].popCap; for (let i = 0; i < 6; i++) put(w, 'rifle', 1, p.x, p.y); fire(w, 0, [p]); step(w, land + 170);
  ok([...w.ents.values()].filter(e => e.kind === 'picket' && e.owner === 0).length <= n, 'but never past the army limit');
});
run('elders', 'us', (w, p) => {
  const kinds: [string, number][] = [['tank', 200], ['artillery', -200]], us = kinds.map(([k, o]) => put(w, k, 1, p.x + o, p.y)), v = put(w, 'elders_drifter', 0, p.x, p.y - 700); v.hp = 50;
  fire(w, 0, [p]); step(w, land + 60); ok(us.every(u => Math.abs(u.x - p.x) < 170), 'The Maw: it drags them in'); step(w, 120); ok(us.some(u => u.hp < u.maxHp) && v.hp > 60, 'eats them, and feeds the army');
});
run('shards', 'shards', (w, p) => {
  const one = put(w, 'warden', 1, p.x - 180, p.y), pack = [0, 1, 2, 3, 4].map(i => put(w, 'warden', 1, p.x + 130 + (i % 2) * 8, p.y + (i - 2) * 8)), t = put(w, 'shards_drifter', 1, p.x, p.y + 180), sh = t.sh;
  fire(w, 0, [p]); step(w, land + 2); ok(near(one.maxHp - one.hp, SUPERS.shards.dmg), 'The Last Note: a unit on its own takes the least');
  ok(pack.every(u => near(u.maxHp - u.hp, SUPERS.shards.dmg + 4 * SUPER_FX.note.per, 121)), 'a pack takes more'); ok(sh > 0 && t.sh === 0, 'shields are gone');
});
run('veil', 'us', (w, p) => {
  const a = put(w, 'warden', 1, p.x, p.y), b = put(w, 'warden', 1, p.x + 700, p.y), v = put(w, 'trooper', 0, p.x + 700, p.y + 20);
  fire(w, 0, [p]); step(w, land, [[0, { t: 'steer', x: b.x, y: b.y }]]); step(w, 20); ok(a.hp < a.maxHp, 'The Hunting Wind: hurts what it stands on'); ok(b.hp === b.maxHp, 'not what is far away');
  step(w, 130); ok(b.hp < b.maxHp, 'it goes where it is steered'); ok(w.screened(v, 1, -1e9, -1e9), 'its own units are hidden inside'); step(w, 200); ok(!w.shots.length, 'over after 15 seconds');
});
// ---- orders from the net, the lobby, and the same match twice ----
ok(validCommand({ t: 'super', pts: [{ x: 1, y: 2 }], dir: 0 }) && validCommand({ t: 'steer', x: 1, y: 2 }), 'the orders pass the check');
ok(!validCommand({ t: 'super', pts: [], dir: 0 }) && !validCommand({ t: 'super', pts: [{ x: 'a', y: 2 }], dir: 0 }) && !validCommand({ t: 'super', pts: [1, 2, 3, 4], dir: 0 }) && !validCommand({ t: 'steer', x: NaN, y: 2 }), 'broken ones do not');
{ const l = emptyLobby({ id: 1, name: 'A' } as any); ok(buildMatch(l, 1, 4).supers === true, 'on by default in a room'); l.supers = false; ok(buildMatch(l, 1, 4).supers === false, 'the host can switch them off'); }
let fired = 0;
for (const s of SIDE_KEYS) { // the computer builds, fires and dodges, and two machines agree
  const play = (seed = 3) => { const w = world(s, 'us', 2, undefined, true), ais = [new AI(0, 'hard', seed), new AI(1, 'hard', seed + 1)]; for (const p of w.players) { p.supply = 9000; p.power = 9000; } let fired = 0, dodged = 0;
    for (let i = 0; i < 20 * 60 * 9 && w.winner < 0; i++) { for (const p of w.players) p.power = Math.max(p.power, 300); w.step(ais.flatMap(a => a.update(w).map(c => ({ tick: w.tick, player: a.me, c })))); fired += w.events.filter(e => e.t === 'super' && e.cls === 'aim' && e.owner === 0).length; dodged += ais[1].dodging.size ? 1 : 0; } return { h: w.hash(), fired, dodged, t: w.tick }; };
  const a = play(), b = play(); ok(a.h === b.h, `${SIDES[s].short}: the same match twice gives the same end`); console.log(`     computer fired ${a.fired}, the other one dodged: ${a.dodged > 0}, ${(a.t / 1200).toFixed(1)} min`); fired += a.fired + play(13).fired;
}
ok(fired >= 4, `the computer fires it (${fired} times in fourteen matches)`);
console.log(bad ? `${bad} FAILED` : 'all superweapon checks passed'); if (bad) process.exit(1);
export type { Ent };
