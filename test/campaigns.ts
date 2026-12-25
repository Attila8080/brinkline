// Plays the campaign missions without a screen: a computer player follows each stage's marker with its army and builds,
// trains and defends in between. Shows whether a mission can be won and how long it takes; with "idle" nobody touches
// anything, which must never win.
// Run: npm run campaigntest [-- <mission id or campaign prefix> [easy|normal|hard] [play|idle] [seed] [side for the finale]]
// It also checks the data: ids, powers against the store's promises, maps, who opens when.
import './env';
import { Game } from '../src/game';
import { AI } from '../src/ai';
import { World, Command, Ent } from '../src/sim';
import { MAPS } from '../src/map';
import { UNITS, Side, LAUNCH_POWERS, powersFor, trainsOf, TICK_HZ } from '../src/data';
import { MissionRun, missionSetup, Diff, MissionDef } from '../src/mission-kit';
import { CAMPAIGNS, shut, campaignOf } from '../src/campaigns';
import { opensIn } from '../src/unlocks';

const [want = '', diff = 'normal', how = 'play', seed = '7', as] = process.argv.slice(2);
const d2 = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const all = CAMPAIGNS.flatMap(c => c.missions);

// ---- the data ----
let bad = 0; const no = (m: string) => { bad++; console.log('FAIL ' + m); };
if (!want || want === 'data') {
  if (new Set(all.map(m => m.id)).size !== all.length) no('two missions share an id');
  for (const c of CAMPAIGNS) for (const m of c.missions) {
    if (m.num !== c.missions.indexOf(m) + 1) no(`${m.id}: number ${m.num}`);
    const map = MAPS.find(x => x.id === m.map), seats = 2 + (typeof m.others === 'function' ? m.others('us') : m.others || []).length;
    if (!map || map.players !== seats) no(`${m.id}: ${seats} seats on ${m.map} (${map?.players})`); else if (map.name !== m.mapName) no(`${m.id}: map is called ${map.name}`);
    const side = m.side || 'us'; if (m.anySide) continue;
    for (const k of [...m.powers, ...m.newPowers]) if (!powersFor(side).includes(k)) no(`${m.id}: the ${side} have no ${k}`);
    if (c.key !== 'us') { if (m.powers.length > 6) no(`${m.id}: ${m.powers.length} powers`); for (const k of m.newPowers) if (!m.powers.includes(k)) no(`${m.id}: teaches ${k} without bringing it`); }
    for (const k of powersFor(side)) { // what the powers screen promises
      if (LAUNCH_POWERS[side].includes(k)) continue; const n = +(opensIn(side, k).match(/mission (\d+)/)?.[1] || 0);
      if (n === m.num && !m.newPowers.includes(k)) no(`${m.id}: should open ${k}`); if (n !== m.num && m.newPowers.includes(k)) no(`${m.id}: opens ${k}, promised in ${n}`);
    }
  }
  const open = all.filter(m => !shut(m, { done: {} })).map(m => m.id).join(), won = { done: Object.fromEntries(all.map(m => [m.id, 'A'])) };
  if (open !== 'us-t01,as-01,an-01,vl-01') no('open for a new player: ' + open);
  if (all.filter(m => !shut(m, won)).some(m => campaignOf(m).key !== 'us' && m.num > 1)) no('a locked pack opened after its free mission');
  console.log(bad ? `${bad} data problems` : `ok   ${all.length} missions: ids, maps, seats, powers and locks`); if (want === 'data' || bad) process.exit(bad ? 1 : 0);
}

// ---- the player ----
const TRAIN: [RegExp, string][] = [[/Cipher/, 'cipher'], [/2 Moles/, 'mole'], [/Saboteur/, 'saboteur'], [/packs of Hounds/, 'hound'], [/Anvil/, 'anvil'], [/Mule/, 'mule']];
const BUILD: [RegExp, string][] = [[/Turret/, 'turret'], [/Garage/, 'garage'], [/generator/, 'gen'], [/Barracks/, 'barracks'], [/Supply pad/, 'pad']];
class Player {
  brain: AI; last = 0;
  constructor(public g: Game, public r: MissionRun) { this.brain = new AI(0, 'hard', 5); this.brain.attackAt = 999; }
  give(c: Command) { this.g.session.submit(0, c); }
  think() {
    const w = this.g.world, r = this.r, t = w.tick;
    // one order a second for the base and the powers, about what a practised player manages beside the fighting
    const now = r.def.stages[r.stage]?.goal || '', busy = /^Build/.test(now) ? 'build' : /^(Train|Have)/.test(now) && w.players[0].pop > 15 ? 'train' : ''; // what think() below looks after itself
    const mine0 = (c: Command) => !((c.t === 'amove' || c.t === 'move') && c.ids.length !== 1) && c.t !== busy && !(busy === 'train' && (c.t === 'upgrade' || c.t === 'research'));
    if (t % 20 === 0) { const l = this.brain.think(w).filter(mine0), c = l[(t / 20) % (l.length || 1)]; if (c) this.give(c); }
    if (t % 40) return;
    const s = r.def.stages[r.stage]; if (!s) return;
    const mine = [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0 && !e.broken && !e.decoy && e.hp > 0), hq = w.get(w.players[0].hq), pl = w.players[0];
    const foes = [...w.ents.values()].filter(e => w.isEnemy(0, e.owner) && e.hp > 0 && e.type === 'unit' && w.canSee(0, e));
    const goal = s.goal, blds = [...w.ents.values()].filter(e => e.type === 'bld' && e.owner === 0);
    const freeSlot = blds.find(b => b.kind === 'hq' || b.kind === 'outpost' ? b.built && b.slots.includes(0) : false);
    if (/^(Build|Get)/.test(goal) && freeSlot && !blds.some(b => !b.built)) for (const [re, k] of BUILD) {
      const n = +(goal.match(/Build (\d+)/)?.[1] || (k === 'pad' ? 3 : 1)); if ((re.test(goal) || goal === 'Build the homeland') && blds.filter(b => b.kind === k).length < n && pl.supply >= w.costOf(k, 0).s) { this.give({ t: 'build', base: freeSlot.id, slot: freeSlot.slots.indexOf(0), kind: k }); break; }
    }
    for (const [re, k] of TRAIN) if (re.test(goal)) {
      const home = blds.find(b => b.built && trainsOf(b.kind, pl.side)?.includes(k)); if (home && UNITS[k].tier > pl.tier && hq && pl.supply > 300) this.give({ t: 'tier', base: hq.id });
      if (home && !home.queue.includes(k) && (k === 'hound' || mine.filter(u => u.kind === k).length < 2)) { if (home.queue.length > 1) this.give({ t: 'cancel', bld: home.id }); this.give({ t: 'train', bld: home.id, kind: k }); }
    }
    if (/vehicles/.test(goal) && mine.filter(u => u.kind === 'cipher').length < 3) { const b = blds.find(b => b.kind === 'barracks' && b.built); if (b && !b.queue.includes('cipher')) this.give({ t: 'train', bld: b.id, kind: 'cipher' }); }
    if (/^Capture the/.test(goal)) { const b = s.at?.(r) as Ent | null, us = mine.filter(u => UNITS[u.kind].captures && u.order.t !== 'attack'); if (b && us.length && pl.pop > 14) this.give({ t: 'attack', ids: us.map(u => u.id), target: b.id }); else if (!mine.some(u => UNITS[u.kind].captures)) { const h = blds.find(b => b.kind === 'barracks' && b.built); if (h) this.give({ t: 'train', bld: h.id, kind: 'saboteur' }); } }
    const slow = mine.filter(u => UNITS[u.kind].relay || r.marked('eldest') === u || r.marked('hauler') === u), army = mine.filter(u => !slow.includes(u) && !u.stunT && u.order.t !== 'attack' && !(u.kind === 'rigger') && !(UNITS[u.kind].captures && /listening/.test(goal)));
    if (!army.length && !slow.length) return;
    const c = army.length ? { x: army.reduce((a, u) => a + u.x, 0) / army.length, y: army.reduce((a, u) => a + u.y, 0) / army.length } : slow[0];
    const at = s.at?.(r) || null, near = foes.filter(f => army.some(u => d2(u, f) < 420));
    const send = (us: Ent[], p: { x: number; y: number }, kind: 'amove' | 'move' = 'amove') => { const ids = us.filter(u => u.order.t === 'idle' ? d2(u, p) > (/crates|salvage/.test(goal) ? 15 : 130) : d2(u.order, p) > 90).map(u => u.id); if (ids.length) this.give({ t: kind, ids, x: p.x, y: p.y }); };
    const home = hq ? { x: hq.x + (w.map.w / 2 > hq.x ? 250 : -250), y: hq.y } : c;
    if (!hq && army.length) { const out: Command[] = []; this.brain.powers(w, out, army, foes, army[0], []); for (const c of out) this.give(c); }
    const raid = hq && foes.filter(f => blds.some(b => d2(f, b) < 480)).sort((a, b) => d2(a, hq) - d2(b, hq))[0];
    // how strong does a person want to be before leaving home?
    const pop = army.reduce((a, u) => a + UNITS[u.kind].pop, 0), need = !hq ? 0 : /base|camp|Kestrel|account/i.test(goal) && /^Destroy|^Settle|^Finish/.test(goal) ? 34 : /^Destroy|^Break/.test(goal) ? 22 : /mast|pens|vehicles|listening/.test(goal) ? 14 : 6;
    if (pop >= Math.min(need, pl.popCap * 0.6)) this.last = t; // off we go, and keep going until beaten
    const out = pop > 0 && (this.last === t || (this.last && pop > need * 0.4));
    if (!out) this.last = 0;
    if (raid && (!at || d2(c, raid) < 1300 || hq!.hp < hq!.maxHp * 0.7)) { send(army, raid); send(slow, home, 'move'); return; }
    if (!hq && !near.length && army.length) { // nothing behind us: rest until patched up
      const fit = army.reduce((a, u) => a + (u.hp / w.hpCap(u) + (UNITS[u.kind].shield ? u.sh / UNITS[u.kind].shield! : 1)) / 2, 0) / army.length; if (fit < ({ android: 0.8, shards: 0.8, veil: 0.75, elders: 0.35 }[pl.side as string] || 0) && r.inStage % 60 < 50) return;
      if ([...w.ents.values()].some(e => e.broken && e.owner === 0)) return;
    }
    const rough = near.length && army.length; // slow ones wait behind the fight
    if (slow.length) { const lead = /stop|great mast|gate/i.test(goal) && !rough ? at || c : at && d2(slow[0], at) < 200 ? slow[0] : c; for (const u of slow) if (!rough && d2(u, lead) > 90) send([u], lead, 'move'); else if (rough && u.order.t !== 'idle') this.give({ t: 'amove', ids: [u.id], x: u.x, y: u.y }); }
    const block = /Bring a Relay/.test(goal) && at && foes.find(f => d2(f, at) < 420); if (block) { send(army, block); return; }
    if (/charges/.test(goal)) { send(army, { x: at!.x, y: at!.y + 330 }); return; }
    if (at && (out || !hq)) send(army, at, /Get 6 units/.test(goal) ? 'move' : 'amove'); else if (hq) send(army, home);
  }
}

// ---- play ----
const list = all.filter(m => (want ? m.id.startsWith(want) : campaignOf(m).key !== 'us'));
const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
for (const def of list) {
  const g = new Game(missionSetup(def, diff as Diff, +seed, def.anySide ? ((as || 'us') as Side) : undefined));
  const r = new MissionRun(def, diff as Diff, g); g.mission = r; r.begin();
  const p = how === 'play' ? new Player(g, r) : null, times: string[] = []; let st = 0, at = 0;
  const limit = (how === 'play' ? 55 : 40) * 60 * TICK_HZ;
  while (!g.over && !r.ended && g.world.tick < limit) {
    p?.think(); if (!g.tick()) break;
    if (r.stage !== st) { times.push(mm((g.world.tick - at) / TICK_HZ)); st = r.stage; at = g.world.tick; }
  }
  const s = def.stages[r.stage], res = r.won ? 'WON ' : r.ended ? 'lost' : 'TIME';
  const okay = how === 'play' ? r.won : !r.won; if (!okay) bad++;
  console.log(`${okay ? 'ok  ' : 'FAIL'} ${def.id} ${diff} ${how} ${res} ${mm(r.secs)} (said ${def.minutes}) stages ${times.join(' ')}${r.won ? '' : ` | stuck at ${r.stage + 1}/${def.stages.length} "${s?.goal}" ${s?.status?.(r) || ''} ${r.reason} pop ${g.world.players[0].pop}`}`);
}
process.exit(bad ? 1 : 0);
