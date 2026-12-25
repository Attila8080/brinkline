// Ashen pack, "Salvage Rights": six missions as a crew boss under Ashwell. Data for the runner in mission-kit.ts.
import { MissionDef, MORE, troops, fortress, stSiege, posted, stPosts, stStand, stHunt, held, units, removeHq, clearUnits, spawn, count, dist, near, nearest, towersOf, order, lv, due, hqOf, giveBase, addBlds, greatMast, giveMast, post, crate, recount, baseLost, allLost, army, stBuild, stTrain, stReach, stHold, stLast, stDestroy, stBase, stCount, stMasts, stHoldMasts } from './mission-kit';
import { TICK_HZ } from './data';

const FROM = 'Ashwell, the salvage yards';
const YARD = { x: 450, y: 1900 };
const EXIT = { x: 330, y: 860 };
const ROAD = { x: 1250, y: 490 }; // the convoys all pass here
const DUMPS = [{ x: 3350, y: 800 }, { x: 2450, y: 2050 }, { x: 2700, y: 300 }];
const GATE = { x: 2000, y: 720 };

/** a US raiding party, bigger every time */
const usRaid = (n: number, k: number): [string, number][] => [['rifle', Math.round((2 + n * 0.7) * k)], ['rocket', Math.round((n * 0.6) * k)], ['scout', n % 2], ['tank', n >= 3 ? Math.round((n - 1) / 2 * k) : 0]];

export const ASHEN: MissionDef[] = [
  {
    id: 'as-01', num: 1, title: 'Scavengers', teaches: 'Start with nothing: crates, a stolen yard, a first crew',
    side: 'ashen', you: 'Ashen', from: FROM, look: 'salvage', map: 'long-dust', mapName: 'Long Dust', minutes: 21,
    brief: [
      'So you walked out as well. Good. Forget the ranks and the salutes. Out here you are worth what you can carry.',
      'The Accord threw us off our own yard and left a squad to sit on it. You get two Raider crews and a Coyote. Strip the crates out of the dust first, then take the yard back.',
      'Once it is ours, build it up and go and see the people who took it. They have a depot in the north-east. I would like it gone.',
    ],
    goals: ['Pick up 12 crates', 'Clear the guards off the old yard', 'Rebuild: 2 Supply pads, a Barracks and a Garage', 'Hold the yard for 5 minutes', 'Rob 3 Accord supply posts', 'Hang on to a signal mast for 4 minutes', 'Survive the Accord\'s revenge for 5 minutes', 'Destroy the Accord depot'],
    debrief: 'A yard, a crew and a grudge. People have started armies with less. I did.',
    powers: ['drop', 'ambush', 'minefield', 'paradrop'], newPowers: ['drop', 'ambush'], maxTier: 1,
    enemy: { name: 'Accord guards', side: 'us' },
    voices: [{ file: '', text: 'Ashwell: Everything out here belonged to somebody. Now it belongs to whoever gets there first.', at: 3 }],
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 0); removeHq(w, 1); clearUnits(w, 0); clearUnits(w, 1);
      spawn(w, 'raider', 0, 600, 700, 2); spawn(w, 'coyote', 0, 700, 640);
      w.players[0].supply = 0;
      for (const [x, y] of [[420, 520], [900, 420], [820, 1150], [1250, 520], [350, 1250], [1500, 900], [1150, 1350], [1700, 350], [600, 1050], [1000, 760], [1350, 1150], [780, 300]]) crate(w, x, y);
      spawn(w, 'rifle', 1, 1500, 780, 1); spawn(w, 'rifle', 1, 1150, 1450, 1); if (d !== 'easy') spawn(w, 'rifle', 1, 1700, 460, 1);
      spawn(w, 'rifle', 1, YARD.x + 60, YARD.y - 60, count(2, d)); if (d === 'hard') spawn(w, 'scout', 1, YARD.x, YARD.y);
      post(r, 1, 'depot', { x: 3300, y: 560 }, ['outpost', 'garage', 'gen', 'turret'], [['rifle', count(3, d)], ['rocket', count(2, d)], ['scout', 1]]);
      if (d !== 'easy') post(r, 1, 'gun', { x: 2950, y: 700 }, ['turret'], [['rifle', 1]]);
      recount(w); r.camAt(620, 700);
    },
    event: (r, e) => { if (e.t === 'crate' && e.owner === 0 && r.n('crates', 1) % 4 === 0 && r.stage === 0) { spawn(r.w, r.n('crates') === 8 ? 'tube' : 'raider', 0, 420, 700, 1); recount(r.w); r.g.toast('Word gets round. Another crew has joined you'); } },
    script: r => {
      if (r.stage < 2) return;
      const hq = hqOf(r.w, 0); if (!hq) return;
      const n = due(r, r.diff === 'easy' ? 150 : 120, 100, (r.w.tick - r.n('yardAt')) / r.hz);
      if (n >= 0 && n < 9) { r.wave(1, usRaid(Math.min(n, 5) * 0.7, MORE[r.diff]), 3000, 900, hq.x, hq.y); r.g.toast('An Accord patrol is coming for the yard'); }
    },
    stages: [
      stCount('Pick up 12 crates', 'crates', 12, { at: r => { const u = army(r)[0]; return u ? [...r.w.ents.values()].filter(e => e.type === 'crate').sort((a, b) => dist(a, u) - dist(b, u))[0] || null : null; }, tip: 'Drive over crates to take them. New ones keep turning up in the dust.' }),
      { goal: 'Clear the guards off the old yard', at: () => YARD, status: r => `${units(r.w, 1).filter(u => near(u, YARD.x, YARD.y, 420)).length} squads left`, done: r => units(r.w, 1).every(u => !near(u, YARD.x, YARD.y, 420)) && army(r).some(u => near(u, YARD.x, YARD.y, 330)),
        tip: 'Your Raiders can Rush. The Ambush power hides them until they are right on top of the guards.' },
      stBuild('pad', 2, 'Supply pad', { start: r => { giveBase(r, 0, YARD.x, YARD.y); r.w.players[0].supply += 250; r.vars.yardAt = r.w.tick; r.g.toast('The yard is yours again'); }, tip: 'The Ashen build for 20% less, but their walls are thinner.' }),
      stBuild('barracks', 1, 'Barracks'),
      stBuild('garage', 1, 'Garage'),
      stStand('Hold the yard', 300, [1], 0.5, { news: 'An Accord patrol is coming for the yard' }),
      stTrain(['raider', 'tube', 'coyote'], 9, 'Get a crew of 9 together: Raiders, Tube teams, Coyotes', { tip: 'Tube teams stop vehicles. Raiders are cheap and many.' }),
      stPosts('Rob the 3 Accord supply posts', 'store', 1, [{ x: 1300, y: 500 }, { x: 1900, y: 1950 }, { x: 2350, y: 800 }], 0.6, { what: ['pad'], tip: 'Each post you burn is one less that shoots at you on the way to the depot.' }),
      stMasts(1), stHoldMasts(1, 240, { tip: 'A mast brings power. It also brings company.' }),
      stStand('Survive the Accord\'s revenge', 300, [1], 1.6, { news: 'They want their supplies back' }),
      stDestroy('Destroy the Accord depot', ['depot', 'gun'], { tip: 'Bring everybody. Tube teams for the turrets, Raiders for the rifles.' }),
    ],
    lost: allLost,
  },
  {
    id: 'as-02', num: 2, title: 'Ambush', teaches: 'Riggers, traps and a road that belongs to somebody else',
    side: 'ashen', you: 'Ashen', from: FROM, look: 'salvage', map: 'granite-pass', mapName: 'Granite Pass', minutes: 21,
    brief: [
      'The Accord moves its spare parts through the pass every week. Four convoys, three trucks each, and nobody ever asks us for permission.',
      'Riggers bury the charges, everyone else hides and waits. Put the traps on the road before the first convoy rolls. Then hit whatever is still moving.',
      'A few trucks may slip through. Not many. When the road is ours, follow it back and burn the depot it comes from.',
    ],
    goals: ['Lay 4 traps on the convoy road', 'Stop the convoys: twelve trucks, only a few may get through', 'Beat off the Accord\'s answer', 'Burn the 3 watch posts along the road', 'Destroy the convoy depot'],
    debrief: 'Twelve trucks. The Accord calls it terrorism. I call it a toll.',
    powers: ['flare', 'drop', 'ambush', 'minefield', 'rockets', 'paradrop'], newPowers: ['flare'], maxTier: 2, stars: 12,
    enemy: { name: 'Accord convoy', side: 'us' },
    voices: [{ file: '', text: 'Ashwell: Patience. A trap is just a battle you win while sitting down.', at: 3 }],
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 1); clearUnits(w, 1); addBlds(w, 0, ['barracks', 'pad']);
      w.players[0].tier = 2; w.players[0].supply = 700; w.players[0].power = 150;
      spawn(w, 'rigger', 0, 760, 1500, 2); spawn(w, 'raider', 0, 720, 1600, 2); spawn(w, 'tube', 0, 660, 1680, 2);
      post(r, 1, 'depot', { x: 3300, y: 620 }, ['outpost', 'garage', 'pad', 'turret'], [['rifle', count(3, d)], ['rocket', count(2, d)], ['tank', d === 'easy' ? 0 : 1]]);
      recount(w); r.camAt(900, 1400);
    },
    event: (r, e) => { if (e.t === 'death' && e.owner === 1 && e.kind === 'apc' && r.stage >= 1) r.n('stopped', 1); },
    script: r => {
      const w = r.w, k = MORE[r.diff], hq = hqOf(w, 0); if (!hq) return;
      if (r.stage === 1) {
        const n = due(r, 135, 15, r.inStage);
        if (n >= 0 && n < 4) {
          const trucks = spawn(w, 'apc', 1, 3150, 700, 3);
          w.apply({ player: 1, c: { t: 'move', ids: trucks.map(t => t.id), ...EXIT } } as any);
          const guard = [...spawn(w, 'rifle', 1, 3080, 760, Math.round((1 + n * 0.7) * k)), ...spawn(w, 'scout', 1, 3000, 720, 1), ...spawn(w, 'tank', 1, 3200, 640, n >= 2 ? Math.round(k) : 0)];
          order(w, 1, guard, EXIT.x, EXIT.y); r.g.toast(`Convoy ${n + 1} of 4 is on the road`);
        }
        for (const t of units(w, 1, ['apc'])) {
          if (dist(t, EXIT) < 150) { w.players[1].pop -= 2; w.ents.delete(t.id); r.n('escaped', 1); r.g.toast('A truck got through'); }
          else if (t.order.t === 'idle') w.apply({ player: 1, c: { t: 'move', ids: [t.id], ...EXIT } } as any);
        }
      } else if (r.stage === 2) {
        const n = due(r, 60, 20, r.inStage);
        if (n >= 0 && n < 6) { r.wave(1, usRaid(n * 0.7 + 1, k), 3000, 800, hq.x, hq.y); r.g.toast('The Accord wants its trucks back'); }
      }
    },
    stages: [
      { goal: 'Lay 4 traps on the convoy road', at: () => ROAD, status: r => `${Math.min(4, r.w.traps.filter(t => t.owner === 0).length)} of 4`, done: r => r.w.traps.filter(t => t.owner === 0).length >= 4 || r.inStage > 240,
        tip: 'Send the Riggers to the road and use Set trap. Left standing out there, they lay more by themselves. The Minefield power counts too.' },
      { goal: 'Stop the convoys', status: r => `${r.n('stopped')} stopped, ${r.n('escaped')} got through (${r.diff === 'easy' ? 6 : r.diff === 'normal' ? 5 : 4} is too many)`, at: r => units(r.w, 1, ['apc'])[0] || ROAD, done: r => r.n('stopped') + r.n('escaped') >= 12,
        tip: 'The trucks never stop to fight. Tube teams kill them quickest.' },
      stLast('Beat off the Accord\'s answer', 360, { tip: 'They will come down the same road. So will your traps.' }),
      stPosts('Burn the 3 watch posts along the road', 'watch', 1, [{ x: 1700, y: 700 }, { x: 2250, y: 1500 }, { x: 2650, y: 700 }], 1.6),
      stDestroy('Destroy the convoy depot', ['depot']),
    ],
    lost: r => baseLost(r) || (r.n('escaped') >= (r.diff === 'easy' ? 6 : r.diff === 'normal' ? 5 : 4) ? 'Too many trucks got through' : ''),
  },
  {
    id: 'as-03', num: 3, title: 'Wolves\' Clothing', teaches: 'Saboteurs in disguise, captures and False colours',
    side: 'ashen', you: 'Ashen', from: FROM, look: 'salvage', map: 'millrace', mapName: 'Millrace', minutes: 26,
    brief: [
      'Colonel Lin has a signal mast in the middle of the valley, a laser on top of it and half a brigade around it. I have a buyer for that mast.',
      'You will not shoot your way to it. Saboteurs wear the other side\'s coats. Walk them past the guards, take the mast, and hold it until the buyer has listened in.',
      'While Lin is busy being angry, take the listening post too. Capture it: the walls are too thick to flatten. The codes are inside.',
    ],
    goals: ['Train 2 teams of Saboteurs', 'Take the great mast from the Chinese', 'Hold it for 4 minutes', 'Capture the Chinese listening post', 'Survive Lin\'s revenge for 5 minutes', 'Destroy the 3 mortar camps', 'Hold 2 masts for 4 minutes', 'Destroy Lin\'s Command base'],
    debrief: 'They saluted your people on the way in. I am going to enjoy that one for years.',
    powers: ['flare', 'drop', 'ambush', 'mask', 'paradrop', 'rockets'], newPowers: ['mask'], maxTier: 3, stars: 14,
    enemy: { name: 'Colonel Lin', side: 'china', ai: lv('recruit', 'easy', 'easy') },
    voices: [{ file: '', text: 'Ashwell: If someone asks, you are from headquarters. Nobody ever checks headquarters.', at: 4 }],
    setup: r => {
      const w = r.w, d = r.diff;
      addBlds(w, 0, ['barracks', 'pad']); w.players[0].tier = 2; w.players[0].supply = 800; w.players[0].power = 150;
      spawn(w, 'raider', 0, 760, 1100, 2); spawn(w, 'tube', 0, 760, 1300, 1);
      const m = greatMast(w); giveMast(m, 1, d === 'hard' ? 2 : 1);
      spawn(w, 'guard', 1, m.x + 130, m.y - 80, count(2, d)); spawn(w, 'lance', 1, m.x + 140, m.y + 100, count(1, d));
      post(r, 1, 'listen', { x: 2650, y: 420 }, ['barracks'], [['guard', count(2, d)], ['mortar', d === 'hard' ? 1 : 0]]);
      const b = r.marked('listen0')!; b.maxHp *= 5; b.hp = b.maxHp; // hard to flatten by accident
      fortress(r, 1); recount(w); r.camAt(700, 1200);
    },
    script: r => {
      if (r.stage !== 2) return;
      const n = due(r, 60, 25, r.inStage), m = greatMast(r.w), k = MORE[r.diff];
      if (n >= 0 && n < 6) { r.wave(1, [['guard', Math.round((1 + n * 0.4) * k)], ['runner', 1], ['mantis', n >= 2 ? Math.round(k) : 0]], 2900, 1100, m.x, m.y); r.g.toast('Lin is sending troops to the mast'); }
    },
    stages: [
      stTrain(['saboteur'], 2, 'Train 2 teams of Saboteurs', { tip: 'Saboteurs come from the Barracks. The enemy sees them as its own, until they get too close to one of its squads.' }),
      { goal: 'Take the great mast', at: r => greatMast(r.w), done: r => held(r, greatMast(r.w)), tip: 'False colours is new: it dresses everyone in the circle as the enemy for 15 seconds.' },
      stHold('Hold the great mast', 240, r => held(r, greatMast(r.w)), 'Take the mast back: the clock is waiting', { at: r => greatMast(r.w), tip: 'A Rigger next to a mast you hold traps it for whoever takes it from you.' }),
      { goal: 'Capture the listening post', at: r => r.marked('listen0'), done: r => r.marked('listen0')?.owner === 0,
        tick: r => { const b = r.marked('listen0'); if (b && b.owner !== 0) b.hp = b.maxHp; }, tip: 'Order Saboteurs onto the building to take it. Clear the guards first. Shooting at the building does nothing.' },
      stStand('Survive Lin\'s revenge', 300, [1], 1.4, { news: 'Lin is coming for the codes' }),
      stPosts('Destroy the mortar camps', 'mortars', 1, [{ x: 1700, y: 350 }, { x: 1500, y: 2050 }, { x: 2450, y: 1550 }], 1.8, { what: ['barracks'] }),
      stMasts(2), stHoldMasts(2, 240, { tip: 'The buyer may want a second one.' }),
      ...stSiege('Destroy or capture Lin\'s Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'as-04', num: 4, title: 'Underground', teaches: 'Moles, raids behind the lines and Patch-up',
    side: 'ashen', you: 'Ashen', from: FROM, look: 'salvage', map: 'ground-zero', mapName: 'Ground Zero', minutes: 23,
    brief: [
      'Varga has pulled a proper line across Ground Zero. Tanks at the front, everything that feeds them at the back. So we go under the front.',
      'A Mole digs while it moves and nobody sees it unless they stand on it. Load up, come out behind them, and burn the three fuel dumps.',
      'She will hit back hard. She always did hate it when I was right. Hold on, then finish the base while the tanks are dry.',
    ],
    goals: ['Have 2 Moles ready', 'Destroy the three fuel dumps behind the lines', 'Hold out against Varga\'s counter-attack for 8 minutes', 'Take 2 masts and hold them for 3 minutes', 'Break the 3 tank parks', 'Destroy the US Command base'],
    debrief: 'Varga taught me to look after my supply line. I suppose she thought I would never look at hers.',
    powers: ['drop', 'ambush', 'minefield', 'mask', 'repair', 'paradrop'], newPowers: ['repair'], maxTier: 3, stars: 16,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'easy') },
    voices: [{ file: '', text: 'Major Varga: Ashwell. You could have come home. The door was open for a year.', at: 6 }],
    setup: r => {
      const w = r.w, d = r.diff;
      addBlds(w, 0, ['barracks', 'garage', 'pad']); w.players[0].tier = 2; w.players[0].supply = 700; w.players[0].power = 160;
      spawn(w, 'mole', 0, 760, 640); spawn(w, 'raider', 0, 760, 760, 2); spawn(w, 'tube', 0, 680, 820);
      DUMPS.forEach((p, i) => { post(r, 1, 'dump' + i, p, ['gen'], [['rifle', count(1 + (i === 1 ? 1 : 0), d)], ['rocket', d === 'hard' ? 1 : 0]]); if (d !== 'easy') post(r, 1, 'gun' + i, { x: p.x - 130, y: p.y + 60 }, ['turret'], []); });
      spawn(w, 'tank', 1, 1900, 1050, count(2, d)); spawn(w, 'rifle', 1, 1850, 1250, count(2, d)); // the front
      fortress(r, 1); recount(w); r.camAt(720, 700);
    },
    script: r => {
      if (r.stage !== 2) return;
      const n = due(r, 55, 20, r.inStage), hq = hqOf(r.w, 0), k = MORE[r.diff];
      if (n >= 0 && n < 8 && hq) { r.wave(1, [['rifle', Math.round((2 + n * 0.4) * k)], ['tank', Math.round((0.6 + n * 0.3) * k)], ['gunship', n >= 2 ? Math.round(k) : 0]], n % 2 ? 2600 : 2100, n % 2 ? 500 : 1500, hq.x, hq.y); r.g.toast('Varga is counter-attacking'); }
    },
    stages: [
      stTrain(['mole'], 2, 'Have 2 Moles ready', { tip: 'Moles come from the Garage. Each one carries three squads. Send the squads onto it, then drive.' }),
      stDestroy('Destroy the fuel dumps', ['dump'], { tip: 'Go round the front line. A moving Mole is hidden; it comes up when it stops.' }),
      stLast('Hold out against the counter-attack', 480, { tip: 'Patch-up is new: it repairs units and buildings in the circle.' }),
      stMasts(2), stHoldMasts(2, 180, { tip: 'Take the power away from her as well. Traps round a mast save you a guard.' }),
      stPosts('Break the tank parks', 'park', 1, [{ x: 1500, y: 1500 }, { x: 2350, y: 900 }, { x: 2700, y: 1500 }], 2.6, { what: ['garage'] }),
      ...stSiege('Destroy the US Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'as-05', num: 5, title: 'The Hauler', teaches: 'Escort the super unit, then blow it up on purpose',
    side: 'ashen', you: 'Ashen', from: FROM, look: 'salvage', map: 'fallout-wells', mapName: 'Fallout Wells', minutes: 24,
    brief: [
      'For once the Accord and Lin agree on something: a wall across the wells to keep the likes of us out. One gate, both flags on it.',
      'My welders are finishing the biggest truck you have ever seen. Buy them six minutes. Then drive it up to the gate, park it, and hold everyone off while they set the charges.',
      'It goes bang whether you are standing next to it or not. Do not be standing next to it.',
    ],
    goals: ['Protect the yard until the Hauler is finished', 'Hold 2 masts for 4 minutes to power the welders', 'Clear the 3 road blocks', 'Escort the Hauler to the wall gate', 'Hold for a minute while the charges are set', 'Hold the gap for 5 minutes', 'Destroy the US camp behind the wall'],
    debrief: 'They will hear that in both capitals. Good. Now they know we have something to sell.',
    powers: ['ambush', 'minefield', 'mask', 'repair', 'rockets', 'bounty'], newPowers: ['bounty'], maxTier: 3, stars: 16,
    enemy: { name: 'Wall garrison', side: 'us' },
    others: [{ name: 'Lin\'s garrison', side: 'china', team: 1 }],
    voices: [{ file: '', text: 'Ashwell: The welders say six minutes. When the welders say six minutes, it is seven.', at: 4 }],
    setup: r => {
      const w = r.w, d = r.diff;
      addBlds(w, 0, ['barracks', 'garage', 'pad', 'pad', 'turret']); w.players[0].tier = 2; w.players[0].supply = 800; w.players[0].power = 200;
      spawn(w, 'raider', 0, 2000, 3150, 2); spawn(w, 'tube', 0, 2120, 3200, 1); spawn(w, 'rigger', 0, 1900, 3200, 1);
      removeHq(w, 2); clearUnits(w, 2); clearUnits(w, 1); addBlds(w, 1, d === 'easy' ? ['barracks', 'pad'] : ['barracks', 'garage', 'turret', 'pad']);
      const h = hqOf(w, 1)!; spawn(w, 'rifle', 1, h.x + 260, h.y + 60, count(2, d)); spawn(w, 'rocket', 1, h.x + 240, h.y + 180, count(2, d)); spawn(w, 'tank', 1, h.x + 200, h.y - 120, count(1, d));
      post(r, 1, 'wall', GATE, ['bunker', 'turret', 'turret'], [['rifle', count(2, d)], ['tank', d === 'easy' ? 0 : 1]]);
      const g = r.marked('wall0')!; g.maxHp = g.hp = 9000; // only the Hauler opens this one
      spawn(w, 'guard', 2, 2000, 2050, count(1, d)); spawn(w, 'lance', 2, 2100, 1950, count(1, d)); spawn(w, 'guard', 2, 2060, 1400, count(1, d));
      fortress(r, 1); recount(w); r.camAt(2000, 3250);
    },
    script: r => {
      const w = r.w, k = MORE[r.diff], hq = hqOf(w, 0);
      if (r.stage === 0) {
        const n = due(r, 58, 45);
        if (n >= 0 && n < 7 && hq) { const cn = n % 2 === 1; r.wave(cn ? 2 : 1, cn ? [['guard', Math.round((1 + n * 0.4) * k)], ['mantis', n >= 3 ? Math.round(k) : 0]] : [['rifle', Math.round((2 + n * 0.4) * k)], ['rocket', Math.round(n * 0.4 * k)], ['tank', n >= 4 ? Math.round(k) : 0]], cn ? 3000 : 1000, 2300, hq.x, hq.y); r.g.toast(cn ? 'Chinese troops are coming for the yard' : 'US troops are coming for the yard'); }
      } else if (r.stage === 4 || r.stage === 5) {
        const h = r.marked('hauler'), n = due(r, r.stage === 5 ? 22 : 50, r.stage === 5 ? 6 : 30, r.inStage);
        if (h && n >= 0 && n < 8) { const cn = n % 2 === 0; r.wave(cn ? 2 : 1, cn ? [['guard', Math.round(1.2 * k)], ['lance', 1]] : [['rifle', Math.round(1.6 * k)], ['rocket', 1]], cn ? 3000 : 1050, h.y - 250, h.x, h.y); }
      }
    },
    stages: [
      stLast('Protect the yard until the Hauler is finished', 420, { tip: 'Riggers and turrets do most of the work here. Bounty is new: for 30 seconds every kill pays.' }),
      stMasts(2), stHoldMasts(2, 240, { tip: 'The welders need more power for the last seams.' }),
      stPosts('Clear the road blocks', 'block', 2, [{ x: 1800, y: 2450 }, { x: 2350, y: 1900 }, { x: 1750, y: 1350 }], 1.5, { tip: 'The Hauler waits until the road is open.' }),
      stReach('Escort the Hauler to the wall gate', { x: GATE.x, y: GATE.y + 110 }, { who: 'hauler', r: 190, start: r => { const [h] = spawn(r.w, 'hauler', 0, 2000, 3180); r.mark('hauler', h); h.maxHp = h.hp = h.maxHp * (r.diff === 'hard' ? 1.2 : 1.5); r.g.toast('The Hauler is ready'); }, tip: 'Keep crews in front of the Hauler. If it dies early, it still blows up, just in the wrong place.' }),
      { goal: 'Hold while the charges are set', at: r => r.marked('hauler'), status: r => `${Math.max(0, Math.ceil(60 - r.inStage))} s`, done: r => {
        if (r.inStage < 60) return false;
        const h = r.marked('hauler'); if (h) h.hp = 0; for (const e of r.left(['wall'])) e.hp = 0; r.w.powerSplash(0, GATE.x, GATE.y, 260, 200); r.g.toast('The wall is down'); return true;
      }, tip: 'Get your people back before the minute is up.' },
      stStand('Hold the gap in the wall', 300, [1, 2], 1.8, { at: () => GATE, to: () => GATE, every: 45, news: 'They are trying to close the gap' }),
      ...stSiege('Destroy the US camp behind the wall', [1]),
    ],
    lost: r => baseLost(r) || ((r.stage === 4 || r.stage === 5) && !r.marked('hauler') ? 'The Hauler was lost before the charges were set' : ''),
  },
  {
    id: 'as-06', num: 6, title: 'The Deal', teaches: 'Everything, against everybody: hold the mast for the buyer',
    side: 'ashen', you: 'Ashen', from: FROM, look: 'salvage', map: 'dead-city', mapName: 'Dead City', minutes: 24,
    brief: [
      'The buyer is coming in person. If you can call it a person. The Elders want the great mast in the middle of the old city, and they pay in things no one on this planet can make.',
      'Varga wants to stop it. Lin wants to stop it. Take the great mast and two more to carry the signal, then hold the great mast until the Elders have heard enough.',
      'After that their envoy walks in. Keep it alive. I am not explaining a dead envoy to a mothership.',
    ],
    goals: ['Capture the great mast and two others', 'Hold the great mast for 10 minutes', 'Destroy the 4 posts on the envoy\'s road', 'Survive the last attack for 7 minutes', 'Keep the Elders\' envoy alive until it reaches the mast'],
    debrief: 'It is done. One mast, sold. Do not look at me like that. Somebody was going to sell it. At least we got paid.',
    powers: ['ambush', 'minefield', 'mask', 'repair', 'rockets', 'wrecks'], newPowers: ['wrecks'], maxTier: 3, stars: 14,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'easy') },
    others: [{ name: 'Colonel Lin', side: 'china', ai: lv('recruit', 'easy', 'easy'), team: 2 }, { name: 'The envoy', side: 'elders', team: 0 }],
    voices: [{ file: '', text: 'Major Varga: You have no idea what you are inviting in, Ashwell.', at: 5 }, { file: '', text: 'Ashwell: Neither do they. That is what makes it a good price.', at: 11 }],
    setup: r => {
      const w = r.w;
      removeHq(w, 3); clearUnits(w, 3); addBlds(w, 0, ['barracks', 'garage', 'pad']); w.players[0].supply = 600; w.players[0].power = 100;
      recount(w);
    },
    script: r => {
      const w = r.w, m = greatMast(w), k = MORE[r.diff];
      if (r.stage === 1) {
        const n = due(r, 75, 45, r.inStage);
        if (n >= 0) { const us = n % 2 === 0, h = hqOf(w, us ? 1 : 2), q = Math.min(n, 6); if (h) { r.wave(us ? 1 : 2, us ? [['rifle', Math.round((1 + q * 0.4) * k)], ['tank', q >= 2 ? Math.round(q * 0.35 * k) : 0]] : [['guard', Math.round((1 + q * 0.35) * k)], ['mantis', q >= 3 ? Math.round(q * 0.3 * k) : 0]], h.x + (m.x > h.x ? 260 : -260), h.y, m.x, m.y); r.g.toast(us ? 'US troops are heading for the great mast' : 'Chinese troops are heading for the great mast'); } }
      }
      if (r.stage === 4) { // the envoy walks on by itself, whatever happens round it
        const e = r.marked('envoy'); if (e && (w.tick - r.stageAt) % (2 * TICK_HZ) < r.every) order(w, 3, units(w, 3), m.x, m.y);
        if (e && (w.tick - r.stageAt) % (4 * TICK_HZ) < r.every) w.apply({ player: 3, c: { t: 'move', ids: [e.id], x: m.x, y: m.y + 60 } } as any);
        const n = due(r, 30, 8, r.inStage); if (e && n >= 0 && n < 4) r.wave(1 + n % 2, n % 2 ? [['guard', Math.round(1.5 * k)], ['lance', 1]] : [['rifle', Math.round(1.6 * k)], ['rocket', Math.round(k)]], (e.x + m.x) / 2 + 380, (e.y + m.y) / 2 - 300, e.x, e.y);
      }
    },
    stages: [
      { goal: 'Capture the great mast and two others', at: r => { const m = greatMast(r.w); return m.owner === 0 ? nearest(m, [...towersOf(r.w, -1), ...towersOf(r.w, 1), ...towersOf(r.w, 2)]) : m; }, status: r => `${Math.min(3, towersOf(r.w, 0).length)} of 3${held(r, greatMast(r.w)) ? ', great mast held' : ''}`, done: r => held(r, greatMast(r.w)) && towersOf(r.w, 0).length >= 3,
        tip: 'Rigged wrecks is new: up to five wrecks in the circle explode. There will be plenty of wrecks.' },
      stHold('Hold the great mast', 600, r => held(r, greatMast(r.w)), 'Take the great mast back: the Elders are waiting', { at: r => greatMast(r.w), tip: 'Trap the mast, build an outpost near it, and give it a laser.' }),
      stPosts('Clear the envoy\'s road', 'road', 1, [{ x: 2700, y: 2700 }, { x: 1400, y: 1400 }, { x: 2650, y: 1350 }, { x: 1350, y: 2650 }], 2.2, { tip: 'Nobody told the envoy to duck. Clear every post near the great mast before it sets off.' }),
      stStand('Survive the last attack', 420, [1, 2], 2, { every: 50, to: r => greatMast(r.w), news: 'They are both coming for the mast' }),
      { goal: 'Keep the envoy alive until it reaches the great mast', at: r => r.marked('envoy'), status: r => { const e = r.marked('envoy'); return e ? `envoy at ${Math.ceil(e.hp / e.maxHp * 100)}%` : ''; }, start: r => { const s = r.w.map.starts[3]; const [e] = spawn(r.w, 'elders_strider', 3, s.x, s.y); r.mark('envoy', e); spawn(r.w, 'elders_trooper', 3, s.x + 80, s.y, r.diff === 'hard' ? 1 : 2); r.g.toast('The Elders\' envoy has arrived'); },
        done: r => { const e = r.marked('envoy'); return !!e && dist(e, greatMast(r.w)) < 190; } },
    ],
    lost: r => baseLost(r) || (r.stage === 4 && !r.marked('envoy') ? 'The envoy was killed' : ''),
  },
];
