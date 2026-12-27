// Unit guide (start menu > About): every unit and building of a side, with picture, stats, strengths and weaknesses.
// All numbers come from data.ts, so a balance change shows up here by itself. Only the sentences live in this file.
// A new side in SIDES gets its tab and list automatically: add its sentences to TEXT, its pictures to guide/ (see
// tools/models/guide-jobs.py).

import { SUPER, SUPERS, bldName, UNITS, BLDS, bldCost, bldStats, SIDES, SIDE_KEYS, Side, RULES, APC, BUNKER, TRENCH, SNIPER, CARRIER, BLD_UP, TICK_HZ, TRAP, BOMB, DIG, CROWD, DRIFT, DOME, ANDROID, UnitDef, BldDef, Cls, isAlien, baseOf } from './data';
import { sideOpen } from './unlocks';

type Kind = Cls | 'bld';
type Entry = { key: string; name: string; kind: Kind; unit?: UnitDef; bld?: BldDef };

// sides that are planned but not playable yet: a tab with a note
const LATER: string[] = [];

export const TEXT: Record<string, string> = {
  // United States
  rifle: 'The cheapest all-round squad, and the best early answer to aircraft. Bullets hardly hurt buildings.',
  rocket: 'Soldiers with launchers. They stop tanks and trucks early on, but lose to other infantry.',
  sniper: 'One marksman who outranges other infantry. Shoots only infantry.',
  engineer: 'Unarmed. Heals nearby troops and buildings, takes masts quickly and captures enemy buildings. A Command base needs two.',
  scout: 'The fastest ground unit, with the longest sight. Use it to grab masts and find the enemy.',
  apc: `Carries ${APC.seats} infantry squads and builds wooden bunkers in the field. Its gun is light.`,
  tank: 'The main battle vehicle: tough and hard-hitting. Keep rifle squads near it for aircraft.',
  artillery: 'Shells from far behind the line and breaks bases. Cannot hit anything very close.',
  warden: 'Super unit, one per player. A giant tank that fights everything on the ground and in the air.',
  gunship: 'A fast attack helicopter that hunts vehicles. Rifle squads bring it down.',
  carrier: `Air super unit, one per player. Very slow, with heavy missiles and ${CARRIER.drones} drones that guard and repair it. Built to beat the Warden.`,
  // China
  runner: 'Fast, light soldiers who grab masts early and see far. Bullets hardly hurt buildings.',
  guard: 'A big rifle squad in long coats, the core of the army. Good against aircraft. Bullets hardly hurt buildings.',
  lance: 'One heavy missile on a tripod. Outranges tanks but reloads slowly.',
  mortar: 'Shells infantry from behind the line. Cannot hit anything very close.',
  sapper: 'Unarmed. Dig trenches, heal nearby troops and buildings, take masts quickly and capture enemy buildings.',
  ox: `A truck that carries ${UNITS.ox.seats} infantry squads. Its gun is only for show.`,
  mantis: 'A small, cheap tank. Send them in packs.',
  porcupine: 'Missiles that hit only aircraft. The answer to the US Carrier.',
  comet: 'Fires a wave of rockets over a wide area, then takes a long time to reload.',
  tortoise: `Super unit, one per player. A slow fortress: ${UNITS.tortoise.seats} squads ride inside and shoot out.`,
  hornet: 'A swarm of attack drones that hunts vehicles.',
  // The Ashen
  raider: 'Four masked fighters, the cheapest squad in the game. Win with numbers. Bullets hardly hurt buildings.',
  tube: 'Two people and one rocket tube. The cheap answer to tanks and trucks.',
  coyote: 'A pickup with a gun on the back. Grabs masts, hunts infantry and drives away.',
  mole: `Carries ${UNITS.mole.seats} infantry squads and digs underground after moving for ${DIG.down / TICK_HZ} seconds. Down there it cannot shoot, and the enemy sees it only from close by.`,
  rigger: `Sets hidden traps on the ground, on your masts and in supply crates, up to ${TRAP.max} at once. Each does ${TRAP.dmg} damage around it.`,
  saboteur: 'Unarmed. Looks like one of the enemy\'s own squads until a gun, a Scout or a Runner gets close. Takes masts quickly and captures enemy buildings.',
  rattler: 'A remote-controlled car full of explosives, with nobody inside. Drives into its target and is used up.',
  flak: 'Fast guns on a truck bed. The answer to gunships, Hornets and the Carrier.',
  crow: 'A small gyrocopter that drops bombs on whatever is below it.',
  drumfire: 'A home-made launcher. A rolling salvo at long range that breaks crowds and bases. Cannot hit anything very close.',
  hauler: `Super unit, one per player. A rig with welded armour that blows up ${BOMB.hauler.fuse / TICK_HZ} seconds after it is destroyed. Keep your own troops away from it.`,
  // the alien races
  hound: 'Three attack dogs. Fast and deadly to infantry, but they cannot bite anything else. They smell traps, buried transports and disguised soldiers from far away.',
  trooper: 'Two soldiers behind a shield. Fight, fall back, and the shield comes back by itself. Bullets hardly hurt buildings.',
  piercer: 'Two soldiers with heavy guns that stop tanks and trucks. Weak against infantry.',
  binder: 'Unarmed. Heals nearby troops and buildings, takes masts quickly and captures enemy buildings. A Command base needs two.',
  skiff: 'A fast hover scout with room for one squad. It crosses water and crevasses.',
  drifter: 'A hover tank with a thick shield that crosses water and crevasses.',
  aegis: `Has no gun. Its dome takes the hits for every friend inside it, up to a limit, then needs time to come back. Explosions do half damage to it.`,
  manta: 'A shielded flier that hunts vehicles. Rifle squads bring it down.',
  needle: 'One huge beam from far away, then a long wait. Made to break tanks and super units. Cannot hit anything very close.',
  strider: 'Super unit, one per player. A walking machine with the strongest shield in the game.',
  // The Recast
  picket: 'Three androids, the core of the army. They shoot down aircraft and replace lost members when left alone. Bullets hardly hurt buildings.',
  riveter: 'Two androids with rail guns that stop tanks and trucks. Weak against infantry.',
  mender: 'Unarmed. Speeds up repair for nearby troops and buildings.',
  cipher: 'Unarmed hacker. Takes masts quickly and captures enemy buildings. A Command base needs two.',
  roller: 'One big wheel and the fastest scout in the game. It finds traps and hidden units.',
  mule: `Walks ${UNITS.mule.seats} squads to the fight. They repair four times faster inside, even under fire.`,
  anvil: 'The main tank, with two rail guns on four tracks.',
  relay: `Has no gun. Broken units near it come back in half the time.`,
  kite: `A flier that hunts vehicles and holds on to them: each hit slows them by ${pct(1 - ANDROID.slow)} for ${ANDROID.slowT / TICK_HZ} seconds. It does not come back when destroyed.`,
  quiver: `Fires ${UNITS.quiver.missiles} missiles from far away, each at a target of its own. Best against crowds. Cannot hit anything very close.`,
  paragon: 'Super unit, one per player. An android as tall as a building that can hit aircraft too. It does not come back when destroyed.',
  // buildings
  hq: `Your main base. It earns supply, holds ${RULES.hqSlots} building slots, trains scouts and has its own gun. Lose it and you are out of the match.`,
  outpost: `A second base on a marked site. It earns some supply, adds ${RULES.outpostSlots} building slots and has a light gun.`,
  pad: `Earns supply, the money for everything you build. The upgrade earns ${pct(BLD_UP.padIncome - 1)} more.`,
  barracks: 'Upgrades train faster, then send out Sergeants.',
  garage: 'Upgrades build faster, then send out Sergeants.',
  airpad: 'Upgrades build faster, then send out Sergeants.',
  turret: 'A fixed gun that guards your base. The upgrade gives it more damage, reach and health.',
  gen: `Makes as much power as ${num(BLDS.gen.pincome! / RULES.towerPower)} masts, so you can advance without holding any. Build as many as you like; each costs ${BLDS.gen.more} supply more than the last.`,
  bunker: `Built in the field by an APC. ${BUNKER.seats} squads inside shoot out, see further and take less damage. ${BUNKER.max} per player.`,
  super: `Costs ${BLDS.super.s} supply and ${BLDS.super.p} power whatever your side. It charges for ${num(SUPER.first / TICK_HZ / 60)} minutes, then ${num(SUPER.again / TICK_HZ / 60)} minutes between shots, using ${SUPER.drain} power a second; with no power the countdown stops. Everyone sees where it stands, its countdown, and the target ${SUPER.delay / TICK_HZ} seconds before it lands. It never hurts your own side and takes at most a quarter of a Command base. Captured, it fires the new owner's weapon. One per player, and the lobby can switch superweapons off.`,
  trench: `Dug in the field by Sappers. ${TRENCH.seats} squads inside shoot out and take less damage. ${TRENCH.max} per player.`,
};
function pct(k: number) { return Math.round(k * 100) + '%'; }
function num(n: number) { return String(Math.round(n * 100) / 100); }

const GROUPS: [Kind, string][] = [['inf', 'Infantry'], ['veh', 'Vehicles'], ['air', 'Aircraft'], ['bld', 'Buildings']];
const PLURAL = Object.fromEntries(GROUPS) as Record<Kind, string>;
const ARMOUR: Record<Kind, string> = { inf: 'Infantry', veh: 'Vehicle', air: 'Aircraft', bld: 'Building' };
const unitsOf = (s: Side) => Object.values(SIDES[s].trains).flat();
const nice = (name: string) => name.replace(/ \(.*/, '');

// what a side can field, in menu order (its own field building last)
export function entries(side: Side): Entry[] {
  const us = unitsOf(side).map(k => UNITS[k]);
  const field = [...new Set(us.map(u => u.field).filter(Boolean))] as string[];
  const bs = Object.values(BLDS).filter(b => b.key !== 'bonewall' && (b.key !== 'bunker' && b.key !== 'trench' || field.includes(b.key)));
  return [...us.map(u => ({ key: u.key, name: nice(u.name), kind: u.cls as Kind, unit: u })), ...bs.map(b => ({ key: b.key, name: bldName(b.key, side), kind: 'bld' as Kind, bld: b }))];
}

// Damage multiplier of a against a class of target, or one kind of unit. Same rule as World.damageFrom / canHit in sim.ts
// (test/guide.ts checks that they agree). 0 = cannot hit.
export function mult(a: UnitDef, cls: Kind, key = ''): number {
  if (!a.dmg) return 0;
  if (cls === 'bld') return a.hits ? 0 : a.vsBld || 1;
  if (a.hits ? !a.hits.includes(cls) : cls === 'air' && a.noAir) return 0;
  return (a.strong.includes(cls) ? RULES.counterMul : 1) * (a.weak.includes(cls) ? RULES.counteredMul : 1) * (a.bonus?.[key] || 1) * (UNITS[key]?.resist?.[a.key] || 1)
    * (a.crowd && (UNITS[key]?.men || 1) >= CROWD.men ? a.crowd : 1);
}
// the units (of any side) that do bonus damage to e, worst first
export function threats(e: Entry, max = 8): [UnitDef, number][] {
  // the alien races share their unit types, so one of each is enough
  return [...new Set(SIDE_KEYS.flatMap(unitsOf).map(baseOf))].map(k => [UNITS[k], mult(UNITS[k], e.kind, e.key)] as [UnitDef, number])
    .filter(t => t[1] > 1).sort((p, q) => (q[1] * q[0].dmg) / q[0].cd - (p[1] * p[0].dmg) / p[0].cd).slice(0, max);
}

function ability(u: UnitDef): string {
  const a = u.ability, s = ` for ${a.dur} seconds`;
  const does: Partial<Record<UnitDef['ability']['kind'], string>> = {
    speed: 'double speed' + s, rate: 'double fire rate' + s, armor: 'half damage taken' + s, dmg: '50% more damage' + s,
    aimed: `${a.mul ?? SNIPER.aimedMul} times the damage on the next shot`, grenade: 'hurts everything on the ground in a small area', heal: 'heals the nearest damaged friend at once',
    detonate: 'blows up on the spot', trap: 'sets a trap where they stand', unload: u.digs ? 'comes up and lets everyone out' : undefined,
    shield: 'the shield is full again at once', recharge: 'fills the shield of the nearby friend that needs it most, or heals one',
    overload: `the next hit stops a vehicle for ${DRIFT.overload / TICK_HZ} seconds`, blink: 'jumps ahead in a flash', brace: `the dome takes ${pct(1 - DOME.brace)} less damage` + s, sweep: 'burns a long strip in front of it',
    rebuild: 'puts one broken unit nearby back together at once', override: `takes over the nearest enemy vehicle for ${ANDROID.overrideT / TICK_HZ} seconds, but never a super unit`,
    lock: 'cannot move, and takes half damage' + s, boost: `a ${pct(ANDROID.boost - 1)} wider circle` + s,
  };
  return does[a.kind] ? ` ${a.name}: ${does[a.kind]}.` : '';
}
const joined = (l: string[]) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0] || '');
function about(e: Entry, side: Side) {
  const t = e.bld && SIDES[side].trains[e.key];
  if (e.key === 'super') { const d = SUPERS[side]; return `${d.name}. ${d.info}. To get away from it: ${d.tip[0].toLowerCase()}${d.tip.slice(1)}. ${TEXT.super}`; }
  return (t ? `Makes ${joined(t.map(k => nice(UNITS[k].name)))}. ` : '') + (TEXT[baseOf(e.key)] || '') + (e.unit ? ability(e.unit) : '');
}

// ---------- drawing ----------
const PATHS: Record<string, string> = {
  inf: '<circle cx="10" cy="5" r="3"/><path d="M4 18v-4a6 6 0 0 1 12 0v4"/>',
  veh: '<path d="M6 9V5h7v4M13 7h5M2 9h15l1 4H2z"/><circle cx="5" cy="15" r="2"/><circle cx="10" cy="15" r="2"/><circle cx="15" cy="15" r="2"/>',
  air: '<path d="M10 2l1.5 6L18 12v2l-6.5-1.5L11 16l2 2H7l2-2-.5-3.5L2 14v-2l6.5-4z"/>',
  bld: '<path d="M2 18h16M4 18V8l6-5 6 5v10M8 18v-5h4v5"/>',
  armour: '<path d="M10 2l7 2.5V10c0 4-3 6.5-7 8-4-1.5-7-4-7-8V4.5z"/>',
  health: '<path d="M8 3h4v5h5v4h-5v5H8v-5H3V8h5z"/>',
  power: '<path d="M10 1l2 5 5-3-2 5 4 2-4 2 2 5-5-3-2 5-2-5-5 3 2-5-4-2 4-2-2-5 5 3z"/>',
  rate: '<circle cx="10" cy="11" r="7"/><path d="M10 11V7M10 11l3 2M8 1.5h4"/>',
};
const ico = (k: string) => `<svg viewBox="0 0 20 20" aria-hidden="true">${PATHS[k]}</svg>`;
// the Ashen, the Recast and the aliens have buildings of their own (models.ts bldModel); field works look the same for everyone
const LOOK: Partial<Record<Side, string>> = { ashen: 'ash', android: 'an', elders: 'elders', shards: 'shards', veil: 'veil' };
export const picOf = (e: Entry, side: Side) => (e.bld && LOOK[side] && e.key !== 'bunker' && e.key !== 'trench' ? `${LOOK[side]}_${e.key}` : side === 'china' && e.key === 'super' ? 'cn_super' : e.key);
const pic = (k: string) => `<img src="guide/${k}.webp" alt="" loading="lazy">`;
// 1 to 10 blocks, spread by ratio so that a Sniper and a Carrier fit on one scale
type Range = [number, number];
const range = (v: number[]): Range => { const p = v.filter(n => n > 0); return [Math.min(...p), Math.max(...p)]; };
const blocks = (v: number, [lo, hi]: Range) => Math.max(1, Math.min(10, 1 + Math.round((9 * Math.log(v / lo)) / Math.log(hi / lo))));
const bar = (n: number, c: string) => `<span class="gbar ${c}" aria-hidden="true">${'<i class="on"></i>'.repeat(n)}${'<i></i>'.repeat(10 - n)}</span>`;
const row = (i: string, label: string, val: string) => `<div>${ico(i)}<dt>${label}</dt><dd>${val}</dd></div>`;
const chip = (icon: string, name: string, val: string) => `<li>${icon}${name} <b>${val}</b></li>`;
const none = (t: string) => `<li class="none">${t}</li>`;

function scales() {
  const us = SIDE_KEYS.flatMap(unitsOf).map(k => UNITS[k]), bs = Object.values(BLDS), guns = [...us, ...bs.flatMap(b => (b.gun ? [b.gun] : []))].filter(g => g.dmg);
  return { unit: range(us.map(u => u.hp)), bld: range(bs.map(b => b.hp)), dmg: range(guns.map(g => g.dmg)), rate: range(guns.map(g => 1 / g.cd)) };
}

// what the side is good at from the start
function skillBox(side: Side) {
  const s = SIDES[side].skill; return s ? `<section class="gskill"><h3>Native skill</h3><p><b>${s.name}.</b> ${s.info}</p></section>` : '';
}
function card(e: Entry, side: Side, S: ReturnType<typeof scales>) {
  const u = e.unit, b = e.bld, c = b ? bldCost(b.key, side) : u!, { hp, shield } = b ? bldStats(b.key, side) : { hp: u!.hp, shield: u!.shield ?? 0 }, d = (u || b)!, gun = u ? (u.dmg ? u : undefined) : b!.gun;
  const good: string[] = [], weak: string[] = [];
  if (u && gun) {
    for (const [k, name] of GROUPS) {
      const m = mult(u, k);
      if (m > 1) good.push(chip(ico(k), name, '×' + num(m))); else if (m < 1) weak.push(chip(ico(k), name, m ? '×' + num(m) : "can't hit"));
    }
    if (u.crowd) good.push(chip(ico('inf'), `Squads of ${CROWD.men} or more`, '×' + num(u.crowd)));
    for (const k in u.bonus) good.push(chip(pic(k), nice(UNITS[k].name), '×' + num(mult(u, UNITS[k].cls, k))));
  }
  const bad = threats(e).map(([a, m]) => chip(pic(a.key), nice(a.name), '×' + num(m)));
  if (b && b.key !== 'bunker' && b.key !== 'trench') for (const k of new Set(SIDE_KEYS.flatMap(unitsOf).map(baseOf))) if (UNITS[k].captures) bad.push(chip(pic(k), nice(UNITS[k].name), UNITS[k].men! > 1 ? 'capture it' : 'captures it'));
  const cost = c.s ? `${c.s} supply${c.p ? `, ${c.p} power` : ''}` : 'You start with it';
  const stats = row('armour', 'Armour', `<b>${ARMOUR[e.kind]}</b>`) + row('health', 'Health', bar(blocks(hp, b ? S.bld : S.unit), 'g-hp') + `<b>${num(hp)}</b>`)
    + (shield ? row('armour', 'Shield', bar(blocks(shield, b ? S.bld : S.unit), 'g-sh') + `<b>${num(shield)}</b>`) : '')
    + (gun ? row('power', 'Power', bar(blocks(gun.dmg, S.dmg), 'g-pw') + `<b>${gun.dmg}<span class="wide"> a shot</span></b>`) + row('rate', 'Fire rate', bar(blocks(1 / gun.cd, S.rate), 'g-fr') + `<b><span class="wide">every </span>${num(gun.cd / TICK_HZ)} s</b>`)
      : row('power', 'Power', `<b>${u?.heal ? `Heals ${u.heal} a second` : 'No gun'}</b>`))
    + (b?.income ? row('bld', 'Earns', `<b>${(b.income * RULES.supplyMul).toFixed(1)} supply a second</b>`) : b?.pincome ? row('bld', 'Earns', `<b>${b.pincome.toFixed(1)} power a second</b>`) : '');
  const box = (cls: string, title: string, items: string[], empty: string) => `<div class="${cls}"><h4>${title}</h4><ul>${items.join('') || none(empty)}</ul></div>`;
  return `<article data-unit="${e.key}"><div class="gpic"><div>${pic(picOf(e, side))}</div><h3>${e.name}<small>Tier ${d.tier}</small><small>${cost}</small></h3></div>
<div class="gtxt"><p>${about(e, side)}</p><dl>${stats}</dl></div>
<div class="gvs">${b ? (gun ? box('good', 'Strong against', [], 'Hits infantry, vehicles and aircraft equally') : '') : box('good', 'Strong against', good, gun ? 'No bonus against any type' : 'Unarmed') + box('weak', 'Weak against', weak, gun ? 'No weak type' : 'Anything armed')}
${box('weak', 'Takes extra damage from', bad, 'Nothing')}</div></article>`;
}

// ---------- the page ----------
export class Guide {
  private root = document.querySelector('#guide') as HTMLElement;
  private list = this.root.querySelector('.glist') as HTMLElement;
  private sides = this.root.querySelector('.gsides') as HTMLElement;
  private types = this.root.querySelector('.gtypes') as HTMLElement;
  private tab = -1;

  constructor(back: () => void) {
    this.types.innerHTML = GROUPS.map(([k, n]) => `<button data-g="${k}">${n}</button>`).join('');
    const btn = (e: Event) => (e.target as HTMLElement).closest('button');
    this.sides.addEventListener('click', e => { const b = btn(e); if (b) this.pick(+b.dataset.i!); });
    this.types.addEventListener('click', e => { const b = btn(e); if (b) this.jump(b.dataset.g as Kind); });
    this.root.querySelector('.gback')!.addEventListener('click', back);
    this.list.addEventListener('scroll', () => this.mark(), { passive: true });
  }
  isOpen() { return this.root.classList.contains('show'); }
  // call once the screen is showing; `pad`: a controller is in use
  opened(pad: boolean) {
    this.root.classList.toggle('pad-on', pad);
    // a locked side can be read about too, it just carries a lock
    this.sides.innerHTML = [...SIDE_KEYS.map(k => (sideOpen(k) ? '' : '🔒 ') + SIDES[k].short), ...LATER].map((n, i) => `<button role="tab" data-i="${i}">${n}</button>`).join('');
    this.pick(Math.max(0, this.tab)); this.list.focus({ preventScroll: true });
  }

  pick(i: number) {
    const n = this.sides.children.length; this.tab = i = (i + n) % n;
    [...this.sides.children].forEach((b, j) => b.setAttribute('aria-selected', String(j === i)));
    const side = SIDE_KEYS[i];
    this.types.classList.toggle('off', !side);
    if (side) {
      const es = entries(side), S = scales();
      this.list.innerHTML = (sideOpen(side) ? '' : `<p class="glock">🔒 ${SIDES[side].name} is locked for now. See the Store on the start screen.</p>`) + skillBox(side) + GROUPS.map(([k, name]) => `<h2 data-h="${k}">${name}</h2>` + es.filter(e => e.kind === k).map(e => card(e, side, S)).join('')).join('')
        + `<p class="gnote">× numbers are damage: ×${num(RULES.counterMul)} is half as much again, ×${num(RULES.counteredMul)} is a third less. Power is damage a shot and fire rate is the time between shots. More blocks means more health, more damage or faster fire. Units and buildings have separate health scales. Numbers are before ranks and upgrades.</p>`;
    } else this.list.innerHTML = `<div class="gsoon"><h2>${LATER[i - SIDE_KEYS.length]}</h2><p>This side is not in the game yet. Its units will be listed here when it is.</p></div>`;
    this.list.scrollTop = 0; this.mark();
  }
  private top(el: Element) { return el.getBoundingClientRect().top - this.list.getBoundingClientRect().top; }
  jump(k: Kind) { const h = this.list.querySelector(`[data-h=${k}]`); if (h) { this.list.scrollTop += this.top(h); this.mark(k); } }
  // light up the box of the section on screen
  private current: Kind = 'inf';
  private mark(k?: Kind) {
    if (!k) { k = 'inf'; for (const h of this.list.querySelectorAll<HTMLElement>('[data-h]')) if (this.top(h) < 40) k = h.dataset.h as Kind; }
    this.current = k;
    for (const b of this.types.children) b.toggleAttribute('aria-current', (b as HTMLElement).dataset.g === k);
  }

  // controller and keyboard: left/right = unit type, up/down = previous/next entry, LB/RB (Q/E) = side, sticks scroll
  nav(dx: number, dy: number) {
    if (dx) { const ks = GROUPS.map(g => g[0]); this.jump(ks[(ks.indexOf(this.current) + dx + ks.length) % ks.length]); return; }
    const as = [...this.list.querySelectorAll('article')], gap = 8;
    const to = dy > 0 ? as.find(a => this.top(a) > gap + 4) : as.reverse().find(a => this.top(a) < gap - 4);
    if (to) this.list.scrollTop += this.top(to) - gap; else this.list.scrollTop = dy > 0 ? this.list.scrollHeight : 0;
  }
  side(d: number) { this.pick(this.tab + d); }
  scroll(v: number, dt: number) { if (v) this.list.scrollTop += v * Math.abs(v) * 2200 * dt; }
  key(e: KeyboardEvent): boolean { // true = handled here
    const k = e.key.toLowerCase();
    if (k === 'q' || k === 'e') { this.side(k === 'e' ? 1 : -1); return true; }
    return ['enter', ' ', 'tab', 'pageup', 'pagedown', 'home', 'end'].includes(k); // the browser does these: press the focused button, move focus, page
  }
}
