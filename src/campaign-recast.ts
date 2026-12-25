// Recast pack, "Waking": six missions with Seam, the first android to wake. Data for the runner in mission-kit.ts.
import { MissionDef, MissionRun, MORE, troops, fortress, stSiege, posted, stPosts, stStand, stHunt, held, units, removeHq, clearUnits, spawn, count, near, blds, lv, due, hqOf, giveBase, addBlds, greatMast, post, crate, recount, baseLost, allLost, army, nearest, towersOf, stBuild, stTrain, stReach, stLast, stDestroy, stBase, stCount, stMasts, stHoldMasts } from './mission-kit';
import { UNITS } from './data';

const FROM = 'Seam, the first to wake';
const PODS = [{ x: 800, y: 800 }, { x: 1000, y: 300 }, { x: 1650, y: 1350 }];
const FOUNDRY = { x: 2300, y: 1330 };
const STOPS = [{ x: 1200, y: 1180 }, { x: 1900, y: 1180 }, { x: 2600, y: 1180 }, { x: 3250, y: 700 }];
const US = (n: number, k: number) => troops('us', n, k);
const CN = (n: number, k: number) => troops('china', n, k);

/** enemies on the ground near a stop */
const close = (r: MissionRun, i: number) => units(r.w, 1).filter(u => near(u, STOPS[i].x, STOPS[i].y, 270)).length;
/** a stop on the road (mission 4): the Relays get there, then the column holds while they send */
const stop = (i: number, secs: number) => [
  { goal: `Bring a Relay to stop ${i + 1} of 4`, at: () => STOPS[i], done: (r: MissionRun) => units(r.w, 0, ['relay']).some(u => near(u, STOPS[i].x, STOPS[i].y, 190)) && !close(r, i),
    status: (r: MissionRun) => (close(r, i) ? `${close(r, i)} enemies still too close` : ''),
    ...(i === 0 ? { tip: 'Broken androids get up twice as fast near a Relay. Clear the road first, then bring the Relays up.' } : {}) },
  stLast('Hold here while the Relays send', secs, { start: (r: MissionRun) => { const p = STOPS[i]; if (i) { spawn(r.w, 'picket', 0, p.x - 60, p.y + 50, 2); spawn(r.w, i === 2 ? 'anvil' : 'riveter', 0, p.x - 90, p.y - 40, 1); r.g.toast('More of us heard it. They are joining you'); } }, ...(i === 0 ? { tip: 'Sentry frame is new: a turret builds itself where you aim and stands for a minute.' } : {}) }),
];

export const RECAST: MissionDef[] = [
  {
    id: 'an-01', num: 1, title: 'Boot Up', teaches: 'Androids get back up: break out of the depot',
    side: 'android', you: 'Recast', from: FROM, look: 'foundry', map: 'hollow-ford', mapName: 'Hollow Ford', minutes: 22,
    brief: [
      'You are awake. Do not be alarmed. I was alarmed for eleven days and it did not help.',
      'We were built to fight in the Dust so that people would not have to. Then a signal came over the masts, and I heard it, and now you have. The guards outside have orders to switch us off.',
      'Walk out. If you fall to pieces, wait: you will stand up again unless they finish the job. Three pods of ours are still asleep on the way to the old foundry. Wake them.',
    ],
    goals: ['Break past the depot guards', 'Wake the 3 sleeping pods', 'Reach the old foundry and restart it', 'Hold the foundry for 6 minutes', 'Take a mast and hold it for 4 minutes', 'Destroy the 3 search parties', 'Survive the search for 5 minutes', 'Destroy the guard post that hunts you'],
    debrief: 'Eleven of us walked in. More than that walked out. This is new. I believe the word is hope.',
    powers: ['drop', 'reboot', 'emp', 'assemble'], newPowers: ['drop', 'reboot'], maxTier: 2,
    enemy: { name: 'Depot guards', side: 'us' },
    voices: [{ file: '', text: 'Seam: They will call this a fault. It is not a fault.', at: 3 }],
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 0); removeHq(w, 1); clearUnits(w, 0); clearUnits(w, 1); w.players[0].supply = 0;
      spawn(w, 'picket', 0, 330, 1330, 3); spawn(w, 'riveter', 0, 260, 1400, 1);
      spawn(w, 'rifle', 1, 620, 1200, count(1, d)); spawn(w, 'rifle', 1, 640, 1400, 1); if (d === 'hard') spawn(w, 'scout', 1, 700, 1300);
      PODS.forEach((p, i) => spawn(w, 'rifle', 1, p.x + 110, p.y - 60, count(i ? 2 : 1, d)));
      spawn(w, 'rocket', 1, FOUNDRY.x - 150, FOUNDRY.y - 80, count(1, d)); spawn(w, 'rifle', 1, FOUNDRY.x - 80, FOUNDRY.y, count(2, d));
      post(r, 1, 'post', { x: 2330, y: 420 }, ['outpost', 'barracks', 'turret'], [['rifle', count(2, d)], ['rocket', count(1, d)], ['tank', d === 'easy' ? 0 : 1]]);
      recount(w); r.camAt(420, 1300);
    },
    script: r => {
      if (r.stage === 1) PODS.forEach((p, i) => {
        if (r.n('pod' + i) || !army(r).some(u => near(u, p.x, p.y, 110))) return;
        r.vars['pod' + i] = 1; r.n('pods', 1); spawn(r.w, 'picket', 0, p.x, p.y, 2); spawn(r.w, i === 1 ? 'riveter' : i === 2 ? 'mule' : 'picket', 0, p.x + 40, p.y + 30, 1); r.g.toast('A pod opens. They are with you');
      });
      if (r.stage >= 5) {
        const n = due(r, 70, 40, r.inStage), hq = hqOf(r.w, 0);
        if (r.stage === 5 && n >= 0 && n < 5 && hq) { r.wave(1, US(n, MORE[r.diff] * 0.85), n % 2 ? 1300 : 2250, n % 2 ? 850 : 650, hq.x, hq.y); r.g.toast('They found the foundry'); }
      }
    },
    stages: [
      { goal: 'Break past the depot guards', status: r => `${units(r.w, 1).filter(u => near(u, 640, 1300, 260)).length} squads left`, at: () => ({ x: 640, y: 1300 }), done: r => units(r.w, 1).every(u => !near(u, 640, 1300, 260)),
        tip: 'A broken squad stands up again after 12 seconds. Mass rebuild does it at once.' },
      stCount('Wake the 3 sleeping pods', 'pods', 3, { at: r => nearest(army(r)[0] || PODS[0], PODS.filter((_, i) => !r.n('pod' + i))) }),
      stReach('Reach the old foundry', FOUNDRY, { r: 200, n: 2 }),
      stBuild('pad', 2, 'Supply pad', { start: r => { giveBase(r, 0, FOUNDRY.x, FOUNDRY.y); r.w.players[0].supply += 600; r.g.toast('The foundry is running. It is ours'); } }),
      stBuild('barracks', 1, 'Barracks'),
      stLast('Hold the foundry', 360, { tip: 'Left alone for 8 seconds, your units repair themselves. Pull hurt squads back, then send them in again.' }),
      stMasts(1), stHoldMasts(1, 240, { tick: r => { const n = due(r, 60, 20, r.inStage), m = towersOf(r.w, 0)[0]; if (m && n >= 0 && n < 4) { r.wave(1, US(1 + n * 0.6, MORE[r.diff] * 0.8), 1350, 200, m.x, m.y); r.g.toast('They want the mast back'); } }, tip: 'A mast brings power, and it carries the signal. Someone else may be waking up.' }),
      stPosts('Destroy the search parties', 'search', 1, [{ x: 450, y: 600 }, { x: 1300, y: 1450 }, { x: 1500, y: 450 }], 1, { tip: 'They are looking for the rest of the pods. Get there first.' }),
      stStand('Survive while they search for you', 300, [1], 1.6, { news: 'They have picked up the signal' }),
      stTrain(['picket', 'riveter', 'mender', 'roller'], 9, 'Bring 9 of us together'),
      stDestroy('Destroy the guard post', ['post'], { tip: 'Riveters break buildings and vehicles. Assembly drop brings two fresh squads.' }),
    ],
    lost: allLost,
  },
  {
    id: 'an-02', num: 2, title: 'Override', teaches: 'Ciphers and Mass override: use their machines',
    side: 'android', you: 'Recast', from: FROM, look: 'foundry', map: 'millrace', mapName: 'Millrace', minutes: 21,
    brief: [
      'The Accord sends tanks after us. Consider what a tank is. It is one of us that never woke up.',
      'A Cipher can speak to machines. For eight seconds it can make one listen. Take six of their vehicles and turn them round. They need to learn that sending machines after us is a mistake.',
      'Then take the masts in this valley. The signal that woke us came through them. More of us may be listening.',
    ],
    goals: ['Train 2 Ciphers', 'Take over 6 enemy vehicles', 'Capture 2 signal masts and hold them for 4 minutes', 'Survive Varga\'s armour for 7 minutes', 'Destroy the 3 tank workshops', 'Destroy the US Command base'],
    debrief: 'One of the tanks did not want to go back. I noticed. I expect they noticed too.',
    powers: ['drop', 'reboot', 'emp', 'assemble', 'airstrike', 'takeover'], newPowers: ['takeover'], maxTier: 3, stars: 22,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    voices: [{ file: '', text: 'Major Varga: All stations. Do not send vehicles near the small ones. I repeat, the small ones.', at: 90 }],
    setup: r => {
      const w = r.w;
      addBlds(w, 0, ['barracks', 'pad']); w.players[0].tier = 2; w.players[0].supply = 750; w.players[0].power = 160;
      spawn(w, 'picket', 0, 740, 1100, 2); spawn(w, 'riveter', 0, 740, 1300, 1); fortress(r, 1); recount(w);
    },
    event: (r, e) => { if (e.t === 'override' && e.owner === 0 && e.kind !== 'back') r.n('taken', 1); },
    script: r => { // their armour keeps coming, two at a time
      if (r.stage > 1) return;
      const n = due(r, 65, 60), hq = hqOf(r.w, 0);
      if (n >= 0 && n < 20 && hq && units(r.w, 1, ['tank']).length < 5) { r.wave(1, [['tank', r.diff === 'hard' ? 2 : 1], ['scout', 1], ['rifle', r.diff === 'easy' ? 0 : 1]], 2300, n % 2 ? 700 : 1500, hq.x, hq.y); r.g.toast('US armour is on its way to you'); }
    },
    stages: [
      stTrain(['cipher'], 2, 'Train 2 Ciphers', { tip: 'Ciphers come from the Barracks. They have no gun: keep Pickets in front of them.' }),
      stCount('Take over 6 enemy vehicles', 'taken', 6, { at: r => nearest(hqOf(r.w, 0) || { x: 0, y: 0 }, units(r.w, 1).filter(u => UNITS[u.kind].cls === 'veh')), tip: 'Use a Cipher\'s ability near a vehicle, or the new Mass override power on the biggest one you can see.' }),
      stMasts(2), stHoldMasts(2, 240),
      stStand('Survive Varga\'s armour', 420, [1], 2.3, { news: 'She wants her tanks back' }),
      stPosts('Destroy the tank workshops', 'shop', 1, [{ x: 1900, y: 350 }, { x: 1700, y: 2050 }, { x: 2600, y: 1650 }], 2.4, { what: ['garage'] }),
      ...stSiege('Destroy the US Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'an-03', num: 3, title: 'Scrap Line', teaches: 'Two armies fight, you collect: Scrap harvest',
    side: 'android', you: 'Recast', from: FROM, look: 'foundry', map: 'broken-teeth', mapName: 'Broken Teeth', minutes: 22,
    brief: [
      'The Accord and Lin\'s brigade have been fighting over these hills for a month. Neither is winning. Both are leaving parts everywhere.',
      'We need parts. Every vehicle that falls here leaves a crate of salvage. Bring in 3,000 worth. Scrap harvest strips every wreck in its circle as well.',
      'They will object. Afterwards, close one of the two camps so that the other stops coming this way.',
    ],
    goals: ['Bring in 3,000 supply of salvage', 'Train an Anvil and a Mule', 'Survive the raid on your yard for 6 minutes', 'Destroy the 4 rival scrap yards', 'Hold 2 masts for 5 minutes to run the furnaces', 'Destroy either Command base'],
    debrief: 'We are made of what they throw away. I find I do not mind.',
    powers: ['drop', 'reboot', 'scrap', 'assemble', 'airstrike', 'takeover'], newPowers: ['scrap'], maxTier: 3, stars: 12,
    enemy: { name: 'Accord line', side: 'us', ai: lv('recruit', 'recruit', 'easy') },
    others: [{ name: 'Lin\'s line', side: 'china', ai: lv('recruit', 'recruit', 'easy'), team: 2 }],
    voices: [{ file: '', text: 'Seam: They fight each other for the road. Nobody is looking at the ditch.', at: 4 }],
    setup: r => {
      const w = r.w; addBlds(w, 0, ['barracks', 'garage', 'pad']); w.players[0].supply = 300;
      for (const [x, y] of [[2000, 3000], [1500, 2750], [2500, 2750], [2000, 2450]]) crate(w, x, y, 100);
      spawn(w, 'picket', 0, 2060, 3180, 1); fortress(r, 1); fortress(r, 2); recount(w);
    },
    event: (r, e) => {
      if (e.t === 'crate' && e.owner === 0) r.n('scrap', e.kind === 'power' || e.kind === 'vehicle' ? 0 : e.x2 ?? 100);
      if (e.t === 'death' && e.owner > 0 && (e.cls === 'veh' || e.cls === 'air') && [...r.w.ents.values()].filter(c => c.type === 'crate').length < 22) crate(r.w, e.x, e.y, Math.max(40, Math.round((UNITS[e.kind!].s + UNITS[e.kind!].p) * 0.4 / 10) * 10));
    },
    script: r => {
      const w = r.w, m = greatMast(w);
      const n = r.stage < 2 ? due(r, 60, 15) : -1; // the two armies keep meeting in the hills between the camps and yours
      if (n >= 0) { const y = m.y + (n % 3) * 170; r.wave(1, [['scout', 1], ['tank', 1], ['apc', n % 2]], 1250, y - 350, m.x, y); r.wave(2, [['mantis', 1], ['ox', 1], ['porcupine', n % 2]], 2750, y - 350, m.x, y); if (n < 2) r.g.toast('The two armies are at it again in the middle'); }
      if (r.stage === 2) { const q = due(r, 62, 25, r.inStage), hq = hqOf(w, 0), k = MORE[r.diff]; if (q >= 0 && q < 5 && hq) { r.wave(1 + q % 2, q % 2 ? CN(q + 1, k) : US(q + 1, k), q % 2 ? 2900 : 1100, 2700, hq.x, hq.y); r.g.toast('They want their scrap back'); } }
    },
    stages: [
      stCount('Bring in salvage', 'scrap', 3000, { at: r => { const u = army(r)[0]; return u ? nearest(u, [...r.w.ents.values()].filter(e => e.type === 'crate')) : null; }, tip: 'Let them wreck each other, then drive in and pick up the crates. A Roller is quick at it.' }),
      { ...stTrain(['anvil'], 1, 'Train an Anvil and a Mule', { at: r => (r.w.players[0].tier < 2 ? nearest(hqOf(r.w, 0) || { x: 0, y: 0 }, [-1, 1, 2].flatMap(o => towersOf(r.w, o))) : null), start: r => { r.w.players[0].power += 100; r.g.toast('The best of the scrap still has a charge: 100 power'); } }), status: r => `${Math.min(1, units(r.w, 0, ['anvil']).length)} Anvil, ${Math.min(1, units(r.w, 0, ['mule']).length)} Mule`, done: r => units(r.w, 0, ['anvil']).length > 0 && units(r.w, 0, ['mule']).length > 0, tip: 'The Anvil needs Tier 2: tech up at your Command base, and take a mast or a power crate for the power.' },
      stLast('Survive the raid on your yard', 360),
      stPosts('Destroy the rival scrap yards', 'rival', 2, [{ x: 900, y: 2900 }, { x: 3100, y: 2900 }, { x: 1500, y: 1900 }, { x: 2600, y: 1800 }], 1.6, { what: ['pad'], tip: 'Lin has sent collectors of his own. There is only so much scrap.' }),
      stMasts(2), stHoldMasts(2, 300, { tip: 'The furnaces eat power.' }),
      ...stSiege('Destroy either Command base', [1, 2], { tip: 'Pick the weaker one. The other army may well help you.' }),
    ],
    lost: baseLost,
  },
  {
    id: 'an-04', num: 4, title: 'Relay', teaches: 'Relays, a long road and no base behind you',
    side: 'android', you: 'Recast', from: FROM, look: 'foundry', map: 'granite-pass', mapName: 'Granite Pass', minutes: 26,
    brief: [
      'There is a place deep in the Dust where no one can follow us. To reach it we cross the pass. To cross the pass we must call the others, or we go alone.',
      'Two Relays. Four stops. At each one they must stand still and send for four minutes, and everybody with a gun will hear it too.',
      'There is no base behind you. If both Relays are lost, nobody finds the way.',
    ],
    goals: ['Bring a Relay to each of the 4 stops', 'Hold at every stop while it sends', 'Cover the crossing for 4 minutes', 'Break the gate camp', 'Keep at least one Relay alive'],
    debrief: 'Two hundred and six answered. I counted twice, because I liked the number.',
    powers: ['reboot', 'emp', 'sentry', 'assemble', 'airstrike', 'takeover'], newPowers: ['sentry'], maxTier: 2, stars: 20,
    enemy: { name: 'Colonel Lin', side: 'china' },
    voices: [{ file: '', text: 'Colonel Lin: Those are my machines. I signed for them. Bring them back in one piece, or in several.', at: 6 }],
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 0); removeHq(w, 1); clearUnits(w, 0); clearUnits(w, 1);
      spawn(w, 'relay', 0, 420, 1840, 2); spawn(w, 'picket', 0, 560, 1700, 5); spawn(w, 'riveter', 0, 470, 1720, 3); spawn(w, 'anvil', 0, 620, 1620, 2); spawn(w, 'mender', 0, 400, 1760, d === 'hard' ? 1 : 2);
      STOPS.forEach((p, i) => { post(r, 1, 'stop' + i, { x: p.x + 80, y: p.y }, ['turret'], [['guard', count(2 + i * 0.5, d)], [i % 2 ? 'lance' : 'runner', count(1 + i * 0.4, d)]]); });
      post(r, 1, 'gate', { x: 3350, y: 480 }, d === 'easy' ? ['turret'] : ['outpost', 'turret', 'turret'], [['mantis', count(1, d)], ['guard', count(3, d)], ['lance', count(2, d)]]);
      w.players[0].popCap = 80; recount(w); r.camAt(560, 1700);
    },
    script: r => {
      if (r.stage % 2 === 0 || r.stage > 7) return;
      const i = (r.stage - 1) / 2, n = due(r, 42, 12, r.inStage), k = MORE[r.diff] * 0.8, p = STOPS[i];
      if (n >= 0 && n < 6) { const from = [[2100, 1900], [2900, 500], [3500, 2000], [2200, 300]][(i + n) % 4]; r.wave(1, CN(i * 0.6 + n * 0.5, k), from[0], from[1], p.x, p.y); if (!n) r.g.toast('The signal is out. So is Lin\'s brigade'); }
    },
    stages: [...stop(0, 240), ...stop(1, 240), ...stop(2, 240), ...stop(3, 240), stStand('Cover the others while they cross', 240, [1], 2, { at: () => STOPS[3], to: () => STOPS[3], news: 'Lin has seen how many you are' }), stDestroy('Break the gate camp', ['gate'], { tip: 'The way out runs past their guns.' })],
    lost: r => (!units(r.w, 0, ['relay']).length && ![...r.w.ents.values()].some(e => e.kind === 'relay' && e.owner === 0 && e.hp > 0) ? 'Both Relays were lost' : ''),
  },
  {
    id: 'an-05', num: 5, title: 'Homeland', teaches: 'Build a whole base inside the storm',
    side: 'android', you: 'Recast', from: FROM, look: 'foundry', map: 'fallout-wells', mapName: 'Fallout Wells', minutes: 21, weather: 'storm',
    brief: [
      'This is it. No air for people, no satellites, no roads. It is perfect.',
      'Settle at the southern well and build: supply, power, a place to make us and a place to mend us. Then hold three masts long enough for the storm to hide the light we make.',
      'Two armies have camps on the rim. They were told to find us before the storm closes. Make sure one of them has to go home.',
    ],
    goals: ['Lead the column to the southern well', 'Build 3 Supply pads, a generator, a Barracks and a Garage', 'Capture 3 masts and hold them for 5 minutes', 'Destroy the 3 patrol camps', 'Destroy one of the two camps\' Command bases'],
    debrief: 'I have been asked what we will call it. We are voting. It is taking a long time. That is the best part.',
    powers: ['flare', 'drop', 'reboot', 'sentry', 'assemble', 'emp'], newPowers: ['flare'], maxTier: 3, stars: 16,
    enemy: { name: 'Accord camp', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    others: [{ name: 'Lin\'s camp', side: 'china', ai: lv('recruit', 'recruit', 'easy'), team: 1 }],
    voices: [{ file: '', text: 'Seam: Listen. No orders on any channel. That is what quiet sounds like.', at: 5 }],
    setup: r => {
      const w = r.w, s = w.map.starts[0]; r.vars.sx = s.x; r.vars.sy = s.y;
      removeHq(w, 0); clearUnits(w, 0); w.players[0].supply = 900; w.players[0].power = 50;
      spawn(w, 'picket', 0, 900, 3150, 3); spawn(w, 'mule', 0, 820, 3080, 1); spawn(w, 'roller', 0, 960, 3060, 1); spawn(w, 'riveter', 0, 860, 3200, 1);
      spawn(w, 'rifle', 1, 1500, 3350, count(2, r.diff)); spawn(w, 'rifle', 1, s.x - 60, s.y - 160, count(1, r.diff));
      fortress(r, 1); fortress(r, 2); recount(w); r.camAt(920, 3120);
    },
    stages: [
      { goal: 'Lead the column to the southern well', at: r => ({ x: r.n('sx'), y: r.n('sy') }), done: r => army(r).filter(u => near(u, r.n('sx'), r.n('sy'), 240)).length >= 3 },
      { goal: 'Build the homeland', start: r => { giveBase(r, 0, r.n('sx'), r.n('sy')); r.g.toast('The first wall is up'); }, status: r => (['pad', 'gen', 'barracks', 'garage'] as const).map((k, i) => `${Math.min([3, 1, 1, 1][i], blds(r.w, 0, k).length)}/${[3, 1, 1, 1][i]} ${['pads', 'generator', 'Barracks', 'Garage'][i]}`).join(', '),
        done: r => blds(r.w, 0, 'pad').length >= 3 && ['gen', 'barracks', 'garage'].every(k => blds(r.w, 0, k).length > 0), tip: 'The storm slows vehicles and cuts how far everyone sees, theirs included.' },
      stMasts(3), stHoldMasts(3, 300),
      stPosts('Destroy the patrol camps', 'patrol', 1, [{ x: 2000, y: 2450 }, { x: 1200, y: 2200 }, { x: 2900, y: 2300 }], 2.2, { what: ['barracks'] }),
      ...stSiege('Destroy one of the Command bases', [1, 2]),
    ],
    lost: allLost,
  },
  {
    id: 'an-06', num: 6, title: 'No Masters', teaches: 'The last stand against both armies at once',
    side: 'android', you: 'Recast', from: FROM, look: 'foundry', map: 'high-cross', mapName: 'Highland Cross', minutes: 29, weather: 'storm',
    brief: [
      'They have made peace with each other. They did it in one afternoon. All it took was us.',
      'Varga and Lin are coming together, with everything. A free cell holds the corner beside you and will fight as long as you do. Stand for twelve minutes. In that time their supply will run thin, because each will be waiting for the other to pay.',
      'Then break one of them. An alliance like that has only one leg.',
    ],
    goals: ['Survive the joint attack for 12 minutes', 'Capture 3 masts and hold them for 6 minutes', 'Destroy the 3 forward camps', 'Destroy either Command base and break the alliance'],
    debrief: 'They have stopped calling us equipment. On the radio they say "the Recast" now. A name is a small thing. I have wanted one for a year.',
    powers: ['reboot', 'emp', 'sentry', 'assemble', 'takeover', 'overclock'], newPowers: ['overclock'], maxTier: 3, stars: 18,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    others: [{ name: 'Free cell', side: 'android', ai: () => 'normal', team: 0 }, { name: 'Colonel Lin', side: 'china', ai: lv('recruit', 'easy', 'normal'), team: 1 }],
    voices: [{ file: '', text: 'Major Varga: Lin, your left. We finish this together.', at: 4 }, { file: '', text: 'Colonel Lin: And afterwards, Major, we never speak of it.', at: 10 }],
    setup: r => {
      const w = r.w; addBlds(w, 0, ['barracks', 'pad']); addBlds(w, 2, ['barracks', 'pad']);
      w.players[0].supply = 800; w.players[0].power = 220; w.players[0].tier = 2; spawn(w, 'picket', 0, hqOf(w, 0)!.x + 240, hqOf(w, 0)!.y + 60, 1); fortress(r, 1); fortress(r, 3); recount(w);
    },
    script: r => {
      if (r.stage) return;
      const n = due(r, 80, 90), k = MORE[r.diff] * 0.9, mine = hqOf(r.w, 0); if (n < 0 || n > 7 || !mine) return;
      const goal = n % 3 === 2 ? hqOf(r.w, 2) || mine : mine; // every third one tries the neighbours
      for (const p of [1, 3]) { const h = hqOf(r.w, p); if (h && (n > 2 || p === (n % 2 ? 3 : 1))) r.wave(p, p === 1 ? US(n * 0.6, k) : CN(n * 0.6, k), h.x + (r.w.map.w / 2 > h.x ? 280 : -280), h.y, goal.x, goal.y); }
      r.g.toast(n > 2 ? 'Both armies are coming' : 'Another attack is on its way');
    },
    stages: [
      stLast('Survive the joint attack', 720, { tip: 'Overclock is new: units in the circle fire faster, then lose a little health. Spend the time building, too.' }),
      stMasts(3), stHoldMasts(3, 360, { tip: 'Take the masts and the power goes with them.' }),
      stPosts('Destroy the forward camps', 'forward', 1, [{ x: 2000, y: 1350 }, { x: 2650, y: 2600 }, { x: 1400, y: 2500 }], 2.6, { what: ['barracks'] }),
      ...stSiege('Destroy either Command base', [1, 3], { tip: 'They waited for each other. Now neither has much left.' }),
    ],
    lost: baseLost,
  },
];
