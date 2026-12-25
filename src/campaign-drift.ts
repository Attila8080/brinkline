// Drift pack: three alien campaigns, "Into the Dust" (Veil), "The Choir" (Shards) and "The Harvest" (Elders), and the finale.
// Data for the runner in mission-kit.ts.
import { MissionDef, MissionRun, Mix, MORE, troops, fortress, stSiege, posted, stPosts, stStand, stHunt, held, units, removeHq, clearUnits, spawn, count, near, nearest, dist, blds, lv, due, hqOf, giveBase, addBlds, greatMast, giveMast, towersOf, post, recount, baseLost, allLost, army, order, turnOn, stBuild, stTrain, stReach, stHold, stLast, stDestroy, stBase, stCount, stMasts, stHoldMasts, Pt, Seat } from './mission-kit';
import { TICK_HZ, raceKind } from './data';

const US = (n: number, k: number) => troops('us', n, k);
const CN = (n: number, k: number) => troops('china', n, k);
const el = (b: string) => raceKind('elders', b), sh = (b: string) => raceKind('shards', b);
const EL = (n: number, k: number) => troops('elders', n, k);
const fromBase = (r: MissionRun, pid: number, mix: Mix, to: Pt) => { const h = hqOf(r.w, pid); if (h) r.wave(pid, mix, h.x + (r.w.map.w / 2 > h.x ? 280 : -280), h.y, to.x, to.y); };
const guard = (r: MissionRun, pid: number, at: Pt, mix: Mix) => mix.forEach(([k, n], i) => { if (n > 0) posted(r, spawn(r.w, k, pid, at.x + Math.cos(i * 2.2) * 110, at.y + Math.sin(i * 2.2) * 110, n)); });

// ====================================================================== the Veil
const SAIRN = 'Sairn, huntmaster of the Veil';
const NEST = { x: 450, y: 1900 };
const BEATS = [[1150, 1000], [1500, 500], [1500, 1850], [2350, 600], [2300, 1500]];
const POSTS = [{ x: 1350, y: 350 }, { x: 2450, y: 2050 }, { x: 3350, y: 800 }, { x: 1900, y: 900 }, { x: 1300, y: 1500 }];

export const VEIL: MissionDef[] = [
  {
    id: 'vl-01', num: 1, title: 'First Hunt', teaches: 'Hounds, the open dust and a first nest',
    side: 'veil', you: 'Veil', from: SAIRN, look: 'deepdust', map: 'long-dust', mapName: 'Long Dust', minutes: 20, weather: 'storm',
    brief: [
      'The Elders sleep in the ships and the Shards sing to themselves. We are the ones who go outside. We made this storm. Breathe it in.',
      'Soft things walk in it now, with lights on their heads. Five patrols. Take the hounds and teach them that a light is a place to aim.',
      'When the ground is quiet, open the nest in the south-west. They have a post in the north-east that listens to us. I do not like being listened to.',
    ],
    goals: ['Hunt down 5 US patrols', 'Reach the nest', 'Grow it: 2 Supply pads and a Barracks', 'Survive the raids for 5 minutes', 'Put out the 4 light towers', 'Hold on for 5 minutes when they answer', 'Hold 2 masts for 3 minutes', 'Destroy the listening post'],
    debrief: 'Good. The hounds slept well. So should you. There is a great deal more of it out there.',
    powers: ['drop', 'warp', 'storm', 'pounce'], newPowers: ['drop', 'pounce'], maxTier: 2,
    enemy: { name: 'US patrols', side: 'us' },
    voices: [{ file: '', text: 'Sairn: Quiet. They hear badly, but they do hear.', at: 3 }],
    setup: r => {
      const w = r.w, d = r.diff;
      removeHq(w, 0); removeHq(w, 1); clearUnits(w, 0); clearUnits(w, 1); w.players[0].supply = 0;
      spawn(w, 'hound', 0, 700, 1000, 4); spawn(w, 'trooper', 0, 620, 1080, 3); spawn(w, 'piercer', 0, 580, 1000, 1); spawn(w, 'skiff', 0, 640, 960, 1);
      BEATS.forEach(([x, y], i) => { for (const u of [...spawn(w, 'rifle', 1, x, y, count(i > 2 ? 2 : 1, d)), ...spawn(w, i ? 'rocket' : 'scout', 1, x + 60, y + 60, 1)]) r.mark(`patrol${i}-${u.id}`, u); });
      post(r, 1, 'post', { x: 3280, y: 560 }, ['outpost', 'barracks', 'turret'], [['rifle', count(3, d)], ['rocket', count(1, d)], ['tank', d === 'easy' ? 0 : 1]]);
      recount(w); r.camAt(720, 1000);
    },
    script: r => {
      if (r.stage === 0) BEATS.forEach((_, i) => { if (r.n('beat' + i) || r.left([`patrol${i}`]).length) return; r.vars['beat' + i] = 1; const u = army(r)[0]; if (u && i % 2 === 0) { spawn(r.w, 'hound', 0, u.x - 60, u.y, 1); spawn(r.w, 'trooper', 0, u.x - 80, u.y + 40, 1); recount(r.w); r.g.toast('More of the pack has caught up'); } });
      if (r.stage === 0 && r.w.tick % (25 * TICK_HZ) < r.every) BEATS.forEach((c, i) => { // the patrols walk their beat
        const us = r.left([`patrol${i}`]), a = Math.floor(r.secs / 25) % 3; if (us.length) order(r.w, 1, us, c[0] + [0, 260, 80][a], c[1] + [0, 60, -220][a]);
      });
      if (r.stage === 4) { const n = due(r, 55, 25, r.inStage), h = hqOf(r.w, 0); if (n >= 0 && n < 5 && h) { r.wave(1, US(n, MORE[r.diff] * 0.9), 2300, n % 2 ? 900 : 1900, h.x, h.y); r.g.toast('Lights in the dust. They are coming to the nest'); } }
    },
    stages: [
      stDestroy('Hunt down the patrols', ['patrol'], { tip: 'Hounds run down soldiers. Pounce makes everyone in the circle faster.' }),
      stReach('Reach the nest', NEST, { r: 220, n: 2 }),
      stBuild('pad', 2, 'Supply pad', { start: r => { giveBase(r, 0, NEST.x, NEST.y); r.w.players[0].supply += 700; r.g.toast('The nest is open'); } }),
      stBuild('barracks', 1, 'Barracks'),
      stLast('Survive the raids on the nest', 300, { tip: 'Shields come back when a unit is left alone for 6 seconds. Hit, step back, hit again.' }),
      stTrain(['hound', 'trooper', 'piercer', 'skiff', 'drifter'], 10, 'Gather a pack of 10'),
      stPosts('Put out the light towers', 'light', 1, [{ x: 1250, y: 700 }, { x: 1900, y: 1950 }, { x: 2050, y: 450 }, { x: 2600, y: 1300 }], 1, { what: ['gen'] }),
      stStand('Hold on: they are answering', 300, [1], 1.6),
      stMasts(2), stHoldMasts(2, 180),
      stDestroy('Destroy the listening post', ['post'], { tip: 'Piercers for the turret and the building, Hounds for the soldiers.' }),
    ],
    lost: allLost,
  },
  {
    id: 'vl-02', num: 2, title: 'Hounds Loose', teaches: 'Hunt infantry in numbers, then their base',
    side: 'veil', you: 'Veil', from: SAIRN, look: 'deepdust', map: 'ground-zero', mapName: 'Ground Zero', minutes: 26,
    brief: [
      'Lin\'s people count on being many. The hounds do not count at all.',
      'Raise four packs and let them run. Forty-five squads or machines, I do not mind which. After that, five watch posts keep the herd together. Take those and the herd scatters.',
      'Finish at the base. Leave one gate open. Things that run away tell the others.',
    ],
    goals: ['Raise 4 packs of Hounds', 'Hunt down 45 enemies', 'Destroy the 5 watch posts', 'Survive Lin\'s big push for 6 minutes', 'Hold 2 masts for 4 minutes', 'Destroy the Chinese Command base'],
    debrief: 'They will say there were thousands of us. Let them.',
    powers: ['flare', 'drop', 'warp', 'storm', 'pounce', 'airstrike'], newPowers: ['flare'], maxTier: 3, stars: 12,
    enemy: { name: 'Colonel Lin', side: 'china', ai: lv('recruit', 'easy', 'normal') },
    voices: [{ file: '', text: 'Colonel Lin: What do you mean, dogs?', at: 60 }],
    setup: r => {
      const w = r.w, d = r.diff; addBlds(w, 0, ['barracks', 'pad', 'pad']); w.players[0].supply = 600; w.players[0].power = 100;
      POSTS.forEach((p, i) => post(r, 1, 'watch' + i, p, d === 'easy' ? ['barracks'] : ['barracks', 'turret'], [['guard', count(1, d)], ['lance', i === 2 ? 1 : 0]]));
      fortress(r, 1); recount(w);
    },
    script: r => { // soldiers on the move, for the hounds
      if (r.stage > 1) return; const n = due(r, 40, 45), h = hqOf(r.w, 0), k = MORE[r.diff];
      if (n >= 0 && h && units(r.w, 1).length < 45) r.wave(1, [['runner', Math.round(1 + k)], ['guard', Math.round(k * (0.6 + Math.min(n, 8) * 0.15))]], 2050, [400, 1500, 900][n % 3], h.x, h.y);
    },
    stages: [
      stTrain(['hound'], 4, 'Raise 4 packs of Hounds'),
      { ...stHunt('Hunt down 45 enemies', 45), tip: 'Hounds are the best thing there is against soldiers and useless against vehicles. Bring Piercers for those.' },
      stDestroy('Destroy the watch posts', ['watch']),
      stStand('Survive Lin\'s big push', 360, [1], 2, { every: 50, news: 'Lin is sending everyone' }),
      stMasts(2), stHoldMasts(2, 240),
      ...stSiege('Destroy the Chinese Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'vl-03', num: 3, title: 'Blind Them', teaches: 'Night, Blackout and the lights on the masts',
    side: 'veil', you: 'Veil', from: SAIRN, look: 'deepdust', map: 'granite-pass', mapName: 'Granite Pass', minutes: 23, night: true,
    brief: [
      'They have put burning lights on the masts. In my storm. At night.',
      'Put them out. Every mast they hold in the pass. Blackout kills a mast\'s light and its beam for twenty seconds, long enough to stand under it.',
      'Then keep two masts dark for four minutes, so that the rest of the pack can cross. The generator in their camp feeds the whole line. Break it and what is left goes blind.',
    ],
    goals: ['Take all 3 masts away from the US', 'Hold 2 masts for 4 minutes', 'Smash the 4 searchlights', 'Hold on in the dark for 5 minutes', 'Destroy the US generator', 'Destroy the US Command base'],
    debrief: 'There. Now it looks like home.',
    powers: ['flare', 'warp', 'blackout', 'storm', 'pounce', 'airstrike'], newPowers: ['blackout'], maxTier: 3, stars: 18,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    voices: [{ file: '', text: 'Major Varga: Keep those lights on. Whatever it costs, keep them on.', at: 5 }],
    setup: r => {
      const w = r.w, d = r.diff; addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 700; w.players[0].power = 150; w.players[0].tier = 2;
      towersOf(w, -1).forEach(t => { giveMast(t, 1, d === 'hard' ? 2 : 1); guard(r, 1, t, [['rifle', count(1, d)], ['rocket', d === 'easy' ? 0 : 1]]); });
      const h = hqOf(w, 1)!; post(r, 1, 'gen', { x: h.x - 60, y: h.y + 420 }, ['gen', 'turret'], [['rifle', count(1, d)]]); fortress(r, 1); recount(w);
    },
    stages: [
      { goal: 'Take the masts away from the US', at: r => nearest(hqOf(r.w, 0) || { x: 0, y: 0 }, towersOf(r.w, 1)), status: r => `${towersOf(r.w, 1).length} still lit`, done: r => !towersOf(r.w, 1).length, tip: 'Blackout first, then stand next to the mast. Hounds cannot take masts; Shield troopers and Skiffs can.' },
      stMasts(2), stHoldMasts(2, 240),
      stPosts('Smash the searchlights', 'search', 1, [{ x: 1600, y: 500 }, { x: 1850, y: 1900 }, { x: 2350, y: 750 }, { x: 2500, y: 1650 }], 1.8, { what: ['gen'] }),
      stStand('Hold on in the dark', 300, [1], 2),
      stDestroy('Destroy the US generator', ['gen0']),
      ...stSiege('Destroy the US Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'vl-04', num: 4, title: 'Spread the Storm', teaches: 'Three masts, two enemies and a storm you call yourself',
    side: 'veil', you: 'Veil', from: SAIRN, look: 'deepdust', map: 'salt-pans', mapName: 'Salt Pans', minutes: 28,
    brief: [
      'Look up. Blue. I can hardly stand it.',
      'The storm ends at these pans. Take three masts, keep two of them long enough, and they will carry it the rest of the way. Two armies like the sky as it is, so they will come, and not together.',
      'Once the wind turns, pick one of them and end it. In the storm they are half blind. We are not.',
    ],
    goals: ['Capture 3 signal masts', 'Hold at least 2 of them for 8 minutes to bring the storm', 'Destroy the 3 weather stations', 'Survive for 4 minutes while the storm settles', 'Destroy either Command base in the storm'],
    debrief: 'Fifty more kilometres of good weather.',
    powers: ['flare', 'warp', 'fade', 'storm', 'pounce', 'airstrike'], newPowers: ['fade'], maxTier: 3, stars: 12,
    enemy: { name: 'US garrison', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    others: [{ name: 'Chinese garrison', side: 'china', ai: lv('recruit', 'easy', 'normal'), team: 2 }],
    voices: [{ file: '', text: 'Sairn: Fade is an old trick. Stand still in the wind and let them look through you. You may also run.', at: 6 }],
    setup: r => { const w = r.w; addBlds(w, 0, ['barracks', 'pad', 'pad']); w.players[0].supply = 600; w.players[0].power = 100; fortress(r, 1); fortress(r, 2); recount(w); },
    script: r => {
      if (r.stage !== 1) return; const n = due(r, 70, 40, r.inStage), k = MORE[r.diff] * 0.85, us = n % 2 === 0;
      if (n >= 0) { const h = hqOf(r.w, us ? 1 : 2), t = h && nearest(h, towersOf(r.w, 0)); if (t) { fromBase(r, us ? 1 : 2, us ? US(Math.min(n, 6) * 0.6, k) : CN(Math.min(n, 6) * 0.6, k), t); r.g.toast(us ? 'US troops are after your masts' : 'Chinese troops are after your masts'); } }
      if (!r.n('wind') && r.holdT > 240 * r.hz) { r.vars.wind = 1; storm(r); r.g.toast('The wind is turning. The storm is coming in'); }
    },
    stages: [
      stMasts(3), stHoldMasts(2, 480, { tip: 'Fade is new: your units in the circle vanish for 10 seconds, even while they move.' }),
      stPosts('Destroy the weather stations', 'station', 1, [{ x: 2000, y: 1500 }, { x: 1000, y: 2200 }, { x: 3000, y: 2200 }], 2, { what: ['gen'] }),
      stStand('Survive while the storm settles', 240, [1, 2], 2.2),
      ...stSiege('Destroy either Command base', [1, 2]),
    ],
    lost: baseLost,
  },
  {
    id: 'vl-05', num: 5, title: 'Raid on Kestrel', teaches: 'Break a finished fortress',
    side: 'veil', you: 'Veil', from: SAIRN, look: 'deepdust', map: 'millrace', mapName: 'Millrace', minutes: 29, weather: 'storm',
    brief: [
      'They rebuilt their camp. Kestrel. It is a small bird that hunts mice. I asked.',
      'Two outposts watch the road, and the woman who runs it has thought about walls. Take the outposts first. Then break the three buildings that make her soldiers, her tanks and her aircraft. The rest is noise.',
      'A relief column will come when they hear. Meet it. I want them to stop rebuilding things.',
    ],
    goals: ['Destroy the 2 outposts on the road', 'Take 2 masts and hold them for 4 minutes', 'Destroy Kestrel\'s Barracks, Garage and Airfield', 'Beat the relief column for 6 minutes', 'Destroy the 3 rocket camps', 'Destroy the Command base'],
    debrief: 'She got out. Good. A huntmaster should have somebody to think about.',
    powers: ['warp', 'blackout', 'fade', 'pounce', 'airstrike', 'mirage'], newPowers: ['mirage'], maxTier: 3, stars: 18,
    enemy: { name: 'Camp Kestrel', side: 'us', ai: lv('recruit', 'recruit', 'easy') },
    voices: [{ file: '', text: 'Major Varga: Kestrel burned once. It does not burn twice.', at: 5 }],
    setup: r => {
      const w = r.w, d = r.diff, h = hqOf(w, 1)!; addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 900; w.players[0].power = 200; w.players[0].tier = 2; w.players[1].tier = 2;
      ['barracks', 'garage', 'airpad', 'pad', 'pad', 'turret'].forEach((k, i) => { const b = slot(r, 1, k); if (b && i < 3) { b.maxHp *= 1.5; b.hp = b.maxHp; r.mark('works' + i, b); } });
      post(r, 1, 'road0', { x: 2650, y: 420 }, d === 'easy' ? ['outpost'] : ['outpost', 'turret'], [['rifle', count(2, d)]]); post(r, 1, 'road1', { x: 2500, y: 1650 }, d === 'easy' ? ['outpost'] : ['outpost', 'turret'], [['rocket', count(2, d)], ['tank', 1]]);
      guard(r, 1, { x: h.x - 300, y: h.y }, [['rifle', count(2, d)], ['rocket', count(1, d)], ['tank', count(1, d)], ['sniper', d === 'hard' ? 1 : 0]]); fortress(r, 1); recount(w);
    },
    script: r => {
      if (r.stage !== 4) return; const n = due(r, 50, 12, r.inStage), c = army(r)[0] || hqOf(r.w, 0);
      if (n >= 0 && n < 7 && c) { r.wave(1, US(n * 0.7 + 2, MORE[r.diff] * 0.9), n % 2 ? 1900 : 2100, n % 2 ? 2300 : 120, c.x, c.y); r.g.toast('The relief column is here'); }
    },
    stages: [
      stDestroy('Destroy the outposts on the road', ['road']),
      stMasts(2), stHoldMasts(2, 240),
      stDestroy('Destroy the Barracks, Garage and Airfield', ['works'], { tip: 'Mirage is new: false copies of three units draw the turrets\' fire.' }),
      stLast('Beat the relief column', 360),
      stPosts('Destroy the rocket camps', 'rocket', 1, [{ x: 1500, y: 450 }, { x: 1300, y: 1950 }, { x: 2100, y: 1650 }], 2.6, { what: ['barracks'] }),
      ...stSiege('Destroy the Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'vl-06', num: 6, title: 'Betrayed', teaches: 'An ally turns, and you have to get out',
    side: 'veil', you: 'Veil', from: SAIRN, look: 'deepdust', map: 'three-brooks', mapName: 'Three Brooks', minutes: 20, weather: 'storm',
    brief: [
      'The Elders have asked for our help. That has never happened. Enjoy it.',
      'They want the US camp gone, and they send troops of their own to fight beside us. Break the camp. Keep some shields up when it is done.',
      'I have hunted beside the Elders for four hundred years. They feed on living things. We are living things. I have thought about that more than once.',
    ],
    goals: ['Destroy the 3 US forward posts', 'Hold for 4 minutes until the Elders are ready', 'Destroy the US camp with the Elders', 'Something is wrong', 'Get out'],
    debrief: 'So. It was always going to be a hunt. Now at least we all know what we are hunting.',
    powers: ['warp', 'blackout', 'fade', 'pounce', 'airlift', 'mirage'], newPowers: ['airlift'], maxTier: 3, stars: 16,
    enemy: { name: 'US camp', side: 'us', ai: lv('recruit', 'recruit', 'easy') },
    others: [{ name: 'The Elders', side: 'elders', ai: () => 'easy', team: 0 }],
    voices: [{ file: '', text: 'The Eldest: Little hunter. Walk ahead of us. We will be right behind you.', at: 5 }],
    setup: r => {
      const w = r.w, d = r.diff, h = hqOf(w, 1)!; addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 800; w.players[0].power = 200; w.players[0].tier = 2;
      addBlds(w, 1, ['barracks', 'garage', 'turret', 'pad', 'turret']); addBlds(w, 2, ['barracks', 'pad', 'pad']);
      guard(r, 1, h, [['rifle', count(3, d)], ['rocket', count(2, d)], ['tank', count(1, d)]]); fortress(r, 1); recount(w);
    },
    script: r => {
      if (r.stage !== 4) return; const n = due(r, 62, 22, r.inStage), h = hqOf(r.w, 0);
      if (n >= 0 && n < 8 && h) { fromBase(r, 2, EL(n * 0.6, MORE[r.diff] * 0.85), h); r.g.toast('The Elders are coming for the nest'); }
    },
    stages: [
      stPosts('Destroy the US forward posts', 'forward', 1, [{ x: 2000, y: 2350 }, { x: 1500, y: 1850 }, { x: 2050, y: 1450 }], 2),
      stStand('Hold until the Elders are ready', 240, [1], 2),
      ...stSiege('Destroy the US camp', [1]),
      stLast('Survive the Elders', 540, { start: r => {
        turnOn(r, 2, 1, r.diff === 'hard' ? 'normal' : 'easy'); r.g.toast('The Elders have turned on you'); order(r.w, 2, units(r.w, 2), hqOf(r.w, 0)!.x, hqOf(r.w, 0)!.y); r.say('The Eldest: You have been very useful. Now you will be food.');
      }, tip: 'Airlift is here as Escape gate: it pulls three units back to your Command base.' }),
      { goal: 'Get 6 units out through the northern brook', at: () => OUT, status: r => `${Math.min(6, army(r).filter(u => near(u, OUT.x, OUT.y, 260)).length)} of 6`, done: r => army(r).filter(u => near(u, OUT.x, OUT.y, 260)).length >= 6,
        start: r => { guard(r, 2, { x: OUT.x, y: OUT.y + 420 }, EL(2, MORE[r.diff] * 0.8)); r.say('Sairn: Leave the nest. We can grow another. Run.'); }, tip: 'Fade and Pounce together will get a group past almost anything.' },
    ],
    lost: r => (!r.w.players[0].alive ? 'The nest was destroyed' : ''),
  },
];
const OUT = { x: 2000, y: 330 };
function storm(r: MissionRun) { r.w.weather = [{ kind: 'clear', start: 0, end: r.w.tick }, { kind: 'storm', start: r.w.tick, end: Number.MAX_SAFE_INTEGER }]; r.w.wxIdx = 0; }
function slot(r: MissionRun, pid: number, kind: string) { addBlds(r.w, pid, [kind]); return blds(r.w, pid, kind).pop(); }

// ====================================================================== the Shards
const CHOIR = 'The Choir, all of us';
const GROVE = [{ x: 1050, y: 620 }, { x: 900, y: 1050 }, { x: 1250, y: 1000 }];
const CAMPS = [{ x: 2000, y: 2650 }, { x: 1250, y: 1900 }, { x: 2750, y: 1900 }];
const LINE = { x: 1250, y: 1330 };
const CRYSTAL_ROAD = [{ x: 1200, y: 700 }, { x: 1750, y: 1200 }, { x: 2450, y: 1600 }, { x: 3200, y: 1500 }];

export const SHARDS: MissionDef[] = [
  {
    id: 'sd-01', num: 1, title: 'Resonance', teaches: 'Fast shields and standing guard over a crystal grove',
    side: 'shards', you: 'Shards', from: CHOIR, look: 'crystal', map: 'ground-zero', mapName: 'Ground Zero', minutes: 26,
    brief: [
      'We are the ones inside the engines. We are the light in the ships. Nobody asked us whether we wished to come. We did not.',
      'Three crystals have taken root here. When they are grown they will sing, and the song is the first note of the way home. The soft ones want to break them and look inside.',
      'Stand round them for ten minutes. Our shields fill again in moments. Theirs do not exist.',
    ],
    goals: ['Build 2 Turrets', 'Protect the crystal grove for 10 minutes: at least one crystal must stand', 'Destroy the 4 survey posts', 'Take 2 masts and hold them for 5 minutes', 'Survive the last push for 4 minutes', 'Destroy the US camp'],
    debrief: 'One note. It carried four hundred kilometres. Something metal, far away, turned its head.',
    powers: ['drop', 'surge', 'warp', 'dome'], newPowers: ['drop', 'surge'], maxTier: 2,
    enemy: { name: 'US survey force', side: 'us' },
    voices: [{ file: '', text: 'The Choir: We are here. We are here. We are here.', at: 3 }],
    setup: r => {
      const w = r.w, d = r.diff; removeHq(w, 1); clearUnits(w, 1); addBlds(w, 0, ['barracks', 'pad', 'pad']); w.players[0].supply = 700; w.players[0].power = 80;
      GROVE.forEach((p, i) => { post(r, 0, 'grove' + i, p, ['gen'], []); const c = r.marked('grove' + i + '0')!; c.maxHp = c.hp = c.maxHp * (d === 'easy' ? 3 : 2.2); });
      post(r, 1, 'camp', { x: 3250, y: 1750 }, ['outpost', 'barracks', 'garage', 'turret'], [['rifle', count(3, d)], ['rocket', count(2, d)], ['tank', 1]]); recount(w);
    },
    script: r => {
      if (r.stage !== 1) return; const n = due(r, 62, 30, r.inStage), left = GROVE.map((_, i) => r.marked('grove' + i + '0')).filter(e => !!e);
      if (n >= 0 && n < 9 && left.length) { const t = left[n % left.length]!, from = [[2700, 500], [1900, 2000], [2900, 1300]][n % 3]; r.wave(1, US(n * 0.65, MORE[r.diff] * 0.9), from[0], from[1], t.x, t.y); r.g.toast('They are coming for the crystals'); }
    },
    stages: [
      stBuild('turret', 2, 'Turret', { tip: 'Turrets go round your Command base. The grove is just east of it.' }),
      stLast('Protect the crystal grove', 600, { status: r => `${Math.floor(Math.max(0, 600 - r.inStage) / 60)}:${String(Math.floor(Math.max(0, 600 - r.inStage) % 60)).padStart(2, '0')} to go, ${GROVE.filter((_, i) => r.marked('grove' + i + '0')).length} crystals`, at: r => r.marked('grove00') || r.marked('grove10') || r.marked('grove20'), tip: 'Three seconds out of the fire and the shields start to fill. Shield surge does it at once.' }),
      stPosts('Destroy the survey posts', 'survey', 1, [{ x: 1900, y: 550 }, { x: 1200, y: 1650 }, { x: 2100, y: 1650 }, { x: 2600, y: 900 }], 1.4, { what: ['gen'] }),
      stMasts(2), stHoldMasts(2, 300, { tick: r => { const n = due(r, 55, 15, r.inStage), m = towersOf(r.w, 0)[0]; if (m && n >= 0 && n < 5) { r.wave(1, US(2 + n * 0.5, MORE[r.diff] * 0.85), 3200, 1500, m.x, m.y); r.g.toast('US troops are after your masts'); } } }),
      stStand('Survive the last push', 240, [1], 2.2),
      stDestroy('Destroy the US camp', ['camp']),
    ],
    lost: r => baseLost(r) || (r.stage < 2 && !GROVE.some((_, i) => r.marked('grove' + i + '0')) ? 'The grove was shattered' : ''),
  },
  {
    id: 'sd-02', num: 2, title: 'Charge', teaches: 'Shields only: no base and no repairs',
    side: 'shards', you: 'Shards', from: CHOIR, look: 'crystal', map: 'millrace', mapName: 'Millrace', minutes: 22,
    brief: [
      'A crystal that cracks stays cracked. What we have is light, and light comes back.',
      'Four Chinese posts stand on the road east. There is no base for this, and no Binder. What is broken is not mended. Break each post, rest until you are bright, and go on.',
      'At every post others will hear and join. Go gently. The road is longer than you think.',
    ],
    goals: ['Destroy the 4 posts on the road, one after another', 'Hold each one for 3 and a half minutes so that others can find you', 'Hold the last one for 7 minutes'],
    debrief: 'We are chipped. We are fewer. We are louder.',
    powers: ['surge', 'overcharge', 'dome', 'airstrike'], newPowers: ['overcharge'], maxTier: 2, stars: 20,
    enemy: { name: 'Chinese road posts', side: 'china' },
    voices: [{ file: '', text: 'The Choir: Bright, then dim, then bright. This is how it is done.', at: 3 }],
    setup: r => {
      const w = r.w, d = r.diff; removeHq(w, 0); removeHq(w, 1); clearUnits(w, 0); clearUnits(w, 1);
      spawn(w, sh('trooper'), 0, 500, 1150, 4); spawn(w, sh('piercer'), 0, 430, 1260, 2); spawn(w, sh('aegis'), 0, 420, 1180, 1); spawn(w, sh('drifter'), 0, 560, 1250, 1);
      CRYSTAL_ROAD.forEach((p, i) => { for (const u of post(r, 1, `road${i}b`, p, i > 1 ? ['barracks', 'turret'] : ['turret'], [['guard', count(1 + i * 0.7, d)], ['lance', count(0.6 + i * 0.4, d)], ['mortar', i === 3 ? 1 : 0]])) r.mark(`road${i}u${u.id}`, u); });
      recount(w); r.camAt(520, 1200);
    },
    script: r => {
      if (r.stage === 6) { const n = due(r, 48, 15, r.inStage), p = CRYSTAL_ROAD[3]; if (n >= 0 && n < 8) r.wave(1, CN(n * 0.55, MORE[r.diff] * 0.85), 3500, n % 2 ? 500 : 2200, p.x, p.y); }
    },
    stages: [
      ...[0, 1, 2, 3].flatMap(i => [stDestroy(`Destroy post ${i + 1} of 4`, [`road${i}`], { start: r => { if (!i) return; const p = CRYSTAL_ROAD[i - 1]; spawn(r.w, sh('trooper'), 0, p.x - 60, p.y, 1); spawn(r.w, sh(i === 2 ? 'drifter' : 'piercer'), 0, p.x - 100, p.y + 40, 1); recount(r.w); r.g.toast('Others heard you. They have joined'); }, ...(i ? {} : { tip: 'Rest between fights: 8 seconds and the shields are full. Overcharge is new and takes them to one and a half times full.' }) }), ...(i < 3 ? [stStand(`Hold post ${i + 1} until the others find you`, 210, [1], 0.3 + i * 0.4, { every: 45, at: () => CRYSTAL_ROAD[i], to: () => CRYSTAL_ROAD[i] })] : [])]),
      stLast('Hold the last post', 420, { at: () => CRYSTAL_ROAD[3] }),
    ],
    lost: allLost,
  },
  {
    id: 'sd-03', num: 3, title: 'Kindred', teaches: 'Free the androids your song woke up',
    side: 'shards', you: 'Shards', from: CHOIR, look: 'crystal', map: 'fallout-wells', mapName: 'Fallout Wells', minutes: 25,
    brief: [
      'Something answered. It is made of metal and it thinks it woke by itself. We did not like to say.',
      'The Accord keeps the woken ones in three pens while it decides what they are. We know what they are. They are the ones who heard us. Open the pens.',
      'They will fight beside you. When all are free, hold the great mast for eight minutes, so that every one of them can hear where to go. Then close the camp that built the pens.',
    ],
    goals: ['Open the 3 pens', 'Hold the great mast for 8 minutes', 'Destroy the 4 prison convoys\' stations', 'Protect your base for 6 minutes', 'Destroy the US Command base'],
    debrief: 'One of them asked what we are. We said: the same as you, but older, and very tired of being an engine.',
    powers: ['flare', 'surge', 'warp', 'overcharge', 'dome', 'airstrike'], newPowers: ['flare'], maxTier: 3, stars: 14,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    others: [{ name: 'The woken', side: 'android', team: 0 }],
    voices: [{ file: '', text: 'Seam: That sound. I know that sound. Who is that?', at: 12 }],
    setup: r => {
      const w = r.w, d = r.diff; removeHq(w, 2); clearUnits(w, 2); addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 700; w.players[0].power = 150; w.players[0].tier = 2;
      CAMPS.forEach((p, i) => { for (const u of post(r, 1, `pen${i}b`, p, i ? ['turret'] : [], [['rifle', count(1 + i * 0.6, d)], ['rocket', count(i ? 1 : 0.6, d)]])) r.mark(`pen${i}u${u.id}`, u); });
      fortress(r, 1); recount(w);
    },
    script: r => {
      if (r.stage === 0) CAMPS.forEach((p, i) => { if (r.n('open' + i) || r.left([`pen${i}`]).length) return; r.vars['open' + i] = 1; r.n('pens', 1); spawn(r.w, 'picket', 0, p.x, p.y, 2); spawn(r.w, ['riveter', 'anvil', 'cipher'][i], 0, p.x + 50, p.y + 20, 1); recount(r.w); r.g.toast('The pen is open. The woken are with you'); });
      if (r.stage === 2) { const n = due(r, 58, 20, r.inStage), m = greatMast(r.w); if (n >= 0 && n < 7) { fromBase(r, 1, US(n * 0.7, MORE[r.diff] * 0.9), m); r.g.toast('US troops are heading for the great mast'); } }
    },
    stages: [
      stCount('Open the pens', 'pens', 3, { at: r => nearest(hqOf(r.w, 0) || CAMPS[0], CAMPS.filter((_, i) => !r.n('open' + i))), tip: 'Defeat the guards at a pen and it opens. Androids get up again if they fall.' }),
      { goal: 'Take the great mast', at: r => greatMast(r.w), done: r => held(r, greatMast(r.w)) },
      stHold('Hold the great mast', 480, r => held(r, greatMast(r.w)), 'Take the great mast back: the song has stopped', { at: r => greatMast(r.w) }),
      stPosts('Destroy the convoy stations', 'station', 1, [{ x: 2900, y: 2700 }, { x: 1100, y: 2600 }, { x: 1700, y: 1200 }, { x: 2500, y: 1100 }], 2.2, { what: ['garage'], tip: 'This is where the next prisoners were going to be loaded.' }),
      stStand('Protect your base', 360, [1], 2.2),
      ...stSiege('Destroy the US Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'sd-04', num: 4, title: 'Glass Wall', teaches: 'The Aegis line and Mirror skin',
    side: 'shards', you: 'Shards', from: CHOIR, look: 'crystal', map: 'granite-pass', mapName: 'Granite Pass', minutes: 23,
    brief: [
      'The road to the great mast runs through this pass, and behind the pass are the ones too small to fight.',
      'Hold the line at the lens we have grown there. Three Aegis will stand with you. A dome is only as strong as the ones who stand under it and shoot out.',
      'Twelve minutes, and the small ones are across. After that, Lin\'s guns in the north-east need to stop.',
    ],
    goals: ['Hold the lens for 12 minutes', 'Destroy the 4 siege batteries', 'Hold the road for 6 more minutes', 'Destroy the Chinese gun camp'],
    debrief: 'Not one of the small ones was broken. We have made a chord about it.',
    powers: ['surge', 'warp', 'overcharge', 'dome', 'airstrike', 'mirror'], newPowers: ['mirror'], maxTier: 3, stars: 18,
    enemy: { name: 'Colonel Lin', side: 'china' },
    voices: [{ file: '', text: 'Colonel Lin: It is glass. Everybody has a stone. Begin.', at: 6 }],
    setup: r => {
      const w = r.w, d = r.diff; removeHq(w, 1); clearUnits(w, 1); addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 800; w.players[0].power = 220; w.players[0].tier = 2;
      const l = spawnLens(r); l.maxHp = l.hp = l.maxHp * (d === 'easy' ? 5 : d === 'normal' ? 4 : 3);
      spawn(w, sh('aegis'), 0, LINE.x - 60, LINE.y + 60, 3); spawn(w, sh('trooper'), 0, LINE.x + 90, LINE.y - 60, 2); spawn(w, sh('piercer'), 0, LINE.x, LINE.y - 90, 2);
      post(r, 1, 'guns', { x: 3250, y: 650 }, ['outpost', 'garage', 'barracks', 'turret', 'turret'], [['guard', count(3, d)], ['lance', count(2, d)], ['mantis', count(1, d)], ['comet', 1]]);
      recount(w); r.camAt(LINE.x, LINE.y);
    },
    script: r => {
      if (r.stage) return; const n = due(r, 55, 40), k = MORE[r.diff] * 0.85, q = Math.min(n, 9) * 0.6;
      if (n >= 0 && n < 13) { r.wave(1, [...CN(q, k), ['mortar', n >= 5 ? Math.round(k) : 0], ['comet', n >= 8 && n % 2 ? 1 : 0], ['hornet', n >= 4 && n % 3 === 0 ? 1 : 0]], 2500, [700, 1500, 1100][n % 3], LINE.x, LINE.y); r.g.toast(`Attack ${n + 1} is coming at the line`); }
    },
    stages: [
      stLast('Hold the lens', 720, { at: r => r.marked('lens'), status: r => { const l = r.marked('lens'), t = Math.max(0, 720 - r.inStage); return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} to go, lens at ${l ? Math.ceil(l.hp / l.maxHp * 100) : 0}%`; }, tip: 'Keep troops under the domes. Mirror skin is new: for 8 seconds part of the damage goes back where it came from.' }),
      stPosts('Destroy the siege batteries', 'battery', 1, [{ x: 1850, y: 700 }, { x: 1800, y: 1850 }, { x: 2350, y: 1450 }, { x: 2600, y: 900 }], 2.2, { what: ['garage'] }),
      stStand('Hold the road for the last of them', 360, [1], 2.2),
      stDestroy('Destroy the gun camp', ['guns']),
    ],
    lost: r => baseLost(r) || (!r.stage && !r.marked('lens') ? 'The lens was broken and the pass is open' : ''),
  },
  {
    id: 'sd-05', num: 5, title: 'The Great Mast', teaches: 'Take the mast everybody wants',
    side: 'shards', you: 'Shards', from: CHOIR, look: 'crystal', map: 'broken-teeth', mapName: 'Broken Teeth', minutes: 26,
    brief: [
      'There it is. From this one mast a voice can reach the ship above the sky.',
      'The Elders hold it. They bought it from a person called Ashwell, who sold what was not theirs. The Elders do not want us to call home. Without us their ships are only rooms.',
      'Take it from them. Hold it long enough to tune it. The Accord is coming too. They always are.',
    ],
    goals: ['Take the great mast from the Elders', 'Hold it for 8 minutes', 'Take one more mast to carry the echo, and hold both for 5 minutes', 'Survive the Elders for 4 minutes', 'Destroy the 4 Elder roots', 'Destroy the Elders\' Command base'],
    debrief: 'We have been afraid of the Elders for so long that we forgot to check whether we still were.',
    powers: ['surge', 'warp', 'overcharge', 'dome', 'barrage', 'mirror'], newPowers: ['barrage'], maxTier: 3, stars: 22,
    enemy: { name: 'The Elders', side: 'elders', ai: lv('recruit', 'easy', 'normal') },
    others: [{ name: 'Major Varga', side: 'us', ai: lv('recruit', 'recruit', 'easy'), team: 2 }],
    voices: [{ file: '', text: 'The Eldest: Go back into the engine, little lights.', at: 5 }],
    setup: r => {
      const w = r.w, d = r.diff, m = greatMast(w); addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 900; w.players[0].power = 220; w.players[0].tier = 2;
      giveMast(m, 1, d === 'easy' ? 1 : 2); guard(r, 1, m, [[el('trooper'), count(2, d)], [el('drifter'), 1], [el('hound'), 1]]); fortress(r, 1); recount(w);
    },
    script: r => {
      if (r.stage !== 1) return; const n = due(r, 60, 25, r.inStage), m = greatMast(r.w), k = MORE[r.diff] * 0.8;
      if (n >= 0) { const e = n % 3 !== 2; fromBase(r, e ? 1 : 2, e ? EL(Math.min(n, 7) * 0.6, k) : US(Math.min(n, 7) * 0.6, k), m); r.g.toast(e ? 'The Elders want the mast back' : 'US troops are heading for the mast'); }
    },
    stages: [
      { goal: 'Take the great mast', at: r => greatMast(r.w), done: r => held(r, greatMast(r.w)), tip: 'Its laser is strongest against soldiers. Bring Drifters and a dome.' },
      stHold('Hold the great mast', 480, r => held(r, greatMast(r.w)), 'Take the great mast back: the clock is waiting', { at: r => greatMast(r.w) }),
      stMasts(2), stHoldMasts(2, 300),
      stStand('Survive the Elders', 240, [1], 2.2),
      stPosts('Destroy the Elder roots', 'root', 1, [{ x: 1300, y: 2600 }, { x: 1300, y: 1700 }, { x: 2200, y: 1300 }, { x: 2700, y: 2400 }], 2, { what: ['gen'], tip: 'They grow towards you. Cut them.' }),
      ...stSiege('Destroy the Elders\' Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'sd-06', num: 6, title: 'Call Home', teaches: 'Ten minutes on the great mast against everybody',
    side: 'shards', you: 'Shards', from: CHOIR, look: 'crystal', map: 'oasis-cross', mapName: 'Oasis Cross', minutes: 24,
    brief: [
      'Now we call. Ten minutes, one unbroken song. The ship will hear it, come down for us, and take us away from here.',
      'Everyone will try to stop it. The soft ones think the ship is an invasion. The Elders know it is not. That is why they will be worse.',
      'If the song breaks, take the mast back and go on from where it stopped. We have waited nine thousand years. We can wait for you to find your place.',
    ],
    goals: ['Destroy the 4 jamming posts', 'Take the great mast', 'Hold it for 10 minutes to call the mothership', 'Hold out for 8 minutes while it turns', 'Keep your Command base standing'],
    debrief: 'It heard us. It is turning. Listen: that is the first time in nine thousand years that anybody has answered.',
    powers: ['surge', 'warp', 'overcharge', 'dome', 'mirror', 'stasis'], newPowers: ['stasis'], maxTier: 3, stars: 18,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    others: [{ name: 'Colonel Lin', side: 'china', ai: lv('recruit', 'recruit', 'easy'), team: 1 }, { name: 'The Elders', side: 'elders', ai: lv('recruit', 'easy', 'easy'), team: 2 }],
    voices: [{ file: '', text: 'Major Varga: Whatever that thing up there is, it stays up there. All units, the great mast.', at: 8 }],
    setup: r => { const w = r.w; addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 900; w.players[0].power = 220; w.players[0].tier = 2; recount(w); },
    script: r => {
      if (r.stage !== 2) return; const n = due(r, 66, 35, r.inStage), m = greatMast(r.w), k = MORE[r.diff] * 0.8, q = Math.min(n, 9) * 0.5;
      if (n >= 0) { const p = [1, 3, 2][n % 3]; fromBase(r, p, p === 1 ? US(q, k) : p === 2 ? CN(q, k) : EL(q, k), m); r.g.toast(`${['US', 'Elder', 'Chinese'][n % 3]} troops are heading for the great mast`); }
      if (r.holdT > 540 * r.hz && !r.n('near')) { r.vars.near = 1; r.say('The Choir: It hears. It hears. Do not stop now.'); }
    },
    stages: [
      stPosts('Destroy the jamming posts', 'jam', 1, [{ x: 1200, y: 2000 }, { x: 2000, y: 2850 }, { x: 2650, y: 1500 }, { x: 1500, y: 1300 }], 1.6, { what: ['gen'] }),
      { goal: 'Take the great mast', at: r => greatMast(r.w), done: r => held(r, greatMast(r.w)) },
      stHold('Call the mothership', 600, r => held(r, greatMast(r.w)), 'The song has stopped: take the great mast back', { at: r => greatMast(r.w), tip: 'Stasis field is new: it freezes every enemy ground unit in the circle for 3 seconds. An outpost near the mast helps a lot.' }),
      stStand('Hold out while the ship turns', 480, [1, 3, 2], 2.4, { every: 48, news: 'Everyone is coming at once' }),
    ],
    lost: baseLost,
  },
];
function spawnLens(r: MissionRun) { post(r, 0, 'lens-', LINE, ['gen'], []); const l = r.marked('lens-0')!; r.mark('lens', l); return l; }

// ====================================================================== the Elders
const ELDEST = 'The Eldest, who rules the fleet';
const HOLLOW = { x: 450, y: 1200 };
const SPIRES = [{ x: 1500, y: 2150 }, { x: 2300, y: 300 }, { x: 3350, y: 1300 }, { x: 1900, y: 900 }, { x: 1200, y: 400 }, { x: 2750, y: 1700 }];
const FEED = ['rifle', 'rocket', 'sniper', 'engineer', 'guard', 'runner', 'lance', 'mortar', 'sapper'];

export const ELDERS: MissionDef[] = [
  {
    id: 'el-01', num: 1, title: 'Awakening', teaches: 'Hunger: drain life to stay alive',
    side: 'elders', you: 'Elders', from: ELDEST, look: 'living', map: 'millrace', mapName: 'Millrace', minutes: 23,
    brief: [
      'We have slept for longer than this world has had names. We wake hungry. You are the first of us to stand up. Try not to fall over.',
      'Your strength leaks away while you stand here. It comes back when you take it from something that breathes. There are soldiers in this valley. Feed on twenty squads.',
      'Then find the hollow in the west and open it. The rest of us would like to wake up too.',
    ],
    goals: ['Feed on 20 squads before the hunger wears you down', 'Reach the hollow', 'Open it: 2 Supply pads and a Barracks', 'Survive for 5 minutes', 'Destroy the 3 survey camps', 'Take a mast and hold it for 5 minutes', 'Survive for 4 more minutes', 'Destroy the Chinese outpost'],
    debrief: 'Better. I had forgotten what warm feels like.',
    powers: ['drop', 'repair', 'howl', 'warp'], newPowers: ['drop', 'howl'], maxTier: 2,
    enemy: { name: 'Chinese survey', side: 'china' },
    voices: [{ file: '', text: 'The Eldest: So small. So many. How thoughtful.', at: 3 }],
    setup: r => {
      const w = r.w, d = r.diff; removeHq(w, 0); removeHq(w, 1); clearUnits(w, 0); clearUnits(w, 1); w.players[0].supply = 0;
      for (const u of [...spawn(w, el('hound'), 0, 1850, 2050, 2), ...spawn(w, el('trooper'), 0, 1950, 2120, 4), ...spawn(w, el('piercer'), 0, 1900, 2150, 1)]) u.hp = u.maxHp * 0.7;
      [[1550, 1750], [2250, 1900], [1350, 1450], [2150, 1500], [1700, 1200], [1150, 1150], [1000, 1700]].forEach(([x, y], i) => { spawn(w, i % 2 ? 'guard' : 'runner', 1, x, y, count(1, d)); spawn(w, i % 3 === 1 ? 'lance' : 'runner', 1, x + 70, y + 50, 1); });
      post(r, 1, 'post', { x: 3200, y: 1200 }, ['outpost', 'barracks', 'turret'], [['guard', count(3, d)], ['lance', count(1, d)], ['mantis', d === 'easy' ? 0 : 1]]);
      recount(w); r.camAt(1900, 2000);
    },
    event: (r, e) => { if (e.t === 'death' && e.owner === 1 && e.cls === 'inf' && r.n('fed', 1) % 5 === 0 && !r.stage) { const u = army(r)[0]; if (u) { spawn(r.w, el('trooper'), 0, u.x, u.y + 50, 1); recount(r.w); r.g.toast('Another of us stands up'); } } },
    script: r => {
      if (r.stage < 2 && r.w.tick % (4 * TICK_HZ) < r.every) for (const u of army(r)) { const low = u.maxHp * 0.3; if (u.hp > low) u.hp = Math.max(low, u.hp - u.maxHp * 0.012); } // the hunger; it weakens, it does not kill
      if (r.stage === 0) { const n = due(r, 50, 50), c = army(r)[0]; if (n >= 0 && c && units(r.w, 1).filter(u => !near(u, 3200, 1200, 400)).length < 6) { r.wave(1, [['runner', 2]], c.x + (c.x > 1900 ? -650 : 650), c.y - 350, c.x, c.y); r.g.toast('More of them are coming to look. Good'); } }
      if (r.stage === 4) { const n = due(r, 55, 25, r.inStage), h = hqOf(r.w, 0); if (n >= 0 && n < 5 && h) { r.wave(1, CN(n * 0.7, MORE[r.diff] * 0.85), 2200, n % 2 ? 600 : 1800, h.x, h.y); r.g.toast('They have found the hollow'); } }
    },
    stages: [
      stCount('Feed on 20 squads', 'fed', 20, { at: r => nearest(army(r)[0] || HOLLOW, units(r.w, 1).filter(u => !near(u, 3200, 1200, 400))), tip: 'Your units heal by part of the damage they do to soldiers. Vehicles give nothing.' }),
      stReach('Reach the hollow', HOLLOW, { r: 220, n: 2 }),
      stBuild('pad', 2, 'Supply pad', { start: r => { giveBase(r, 0, HOLLOW.x, HOLLOW.y); r.w.players[0].supply += 800; spawn(r.w, el('trooper'), 0, HOLLOW.x + 230, HOLLOW.y, 1); recount(r.w); r.g.toast('The hollow is open. The hunger fades'); } }),
      stBuild('barracks', 1, 'Barracks'),
      stLast('Survive the attacks', 300, { tip: 'Howl makes enemies in the circle hit 25% weaker. Life bloom heals your own.' }),
      stTrain(['hound', 'trooper', 'piercer', 'drifter'].map(el), 7, 'Wake 7 squads'),
      stPosts('Destroy the survey camps', 'camp', 1, [{ x: 1600, y: 400 }, { x: 1500, y: 1900 }, { x: 2400, y: 1500 }], 1.4, { what: ['barracks'] }),
      stMasts(1), stHoldMasts(1, 300, { tip: 'A mast hums. The others can sleep a little closer to it.' }),
      stStand('Survive their answer', 240, [1], 1.8),
      stDestroy('Destroy the Chinese outpost', ['post']),
    ],
    lost: allLost,
  },
  {
    id: 'el-02', num: 2, title: 'Feeding Ground', teaches: 'Break a dug-in line with Blood call',
    side: 'elders', you: 'Elders', from: ELDEST, look: 'living', map: 'long-dust', mapName: 'Long Dust', minutes: 23,
    brief: [
      'The Accord has drawn a line across the dust and filled it with people. They believe it is a wall. It is a table.',
      'Feed on forty-five squads. Blood call makes the drain six times stronger for a short while: use it in the thick of it, never at the edge.',
      'When you are strong, break the line itself: four guns, set in a row. What is behind it belongs to us.',
    ],
    goals: ['Feed on 45 squads', 'Destroy the 4 gun posts of the line', 'Survive Varga\'s answer for 5 minutes', 'Destroy the 3 field hospitals', 'Destroy the US Command base'],
    debrief: 'They keep sending more. I am beginning to like them.',
    powers: ['drop', 'repair', 'blood', 'howl', 'warp', 'cruise'], newPowers: ['blood'], maxTier: 3, stars: 14,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    voices: [{ file: '', text: 'Major Varga: It heals when it hits you. So do not let it hit you.', at: 40 }],
    setup: r => {
      const w = r.w, d = r.diff; addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 700; w.players[0].power = 150; w.players[0].tier = 2;
      [[1700, 500], [1850, 900], [1950, 1500], [2150, 1950]].forEach(([x, y], i) => post(r, 1, 'line' + i, { x, y }, d === 'easy' ? ['turret'] : ['turret', 'bunker'], [['rifle', count(2, d)], ['rocket', count(1, d)]])); fortress(r, 1); recount(w);
    },
    event: (r, e) => { if (e.t === 'death' && e.owner === 1 && FEED.includes(e.kind!)) r.n('fed', 1); },
    script: r => {
      if (r.stage) return; const n = due(r, 45, 60), h = hqOf(r.w, 0);
      if (n >= 0 && h && units(r.w, 1).length < 45) r.wave(1, [['rifle', Math.round((1.4 + Math.min(n, 8) * 0.25) * MORE[r.diff])], ['rocket', n % 2]], 2300, [400, 1300, 2000][n % 3], h.x, h.y);
    },
    stages: [
      stCount('Feed on 45 squads', 'fed', 45),
      stDestroy('Break the line: destroy the gun posts', ['line'], { tip: 'Soldiers in a bunker still feed you. Falling stone is slow, but it breaks walls.' }),
      stStand('Survive Varga\'s answer', 300, [1], 2.2, { every: 50, news: 'Varga is sending more' }),
      stPosts('Destroy the field hospitals', 'hospital', 1, [{ x: 2300, y: 500 }, { x: 2600, y: 1250 }, { x: 2500, y: 2050 }], 2.4, { what: ['barracks'], tip: 'Where the hurt ones go. You see why we want it.' }),
      ...stSiege('Destroy the US Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'el-03', num: 3, title: 'Bought Mast', teaches: 'A deal with Ashwell, and what it is worth',
    side: 'elders', you: 'Elders', from: ELDEST, look: 'living', map: 'three-brooks', mapName: 'Three Brooks', minutes: 24,
    brief: [
      'A creature called Ashwell has sold us a mast. It wanted metal for it. We have so much metal. I almost felt sorry for it.',
      'Take the great mast, pay the 800 it asks for, and hold the mast for eight minutes while we listen. Lin\'s brigade does not respect a contract, so keep them off.',
      'Ashwell keeps a camp beside us as a sign of trust. I have lived a very long time. I have never seen a sign of trust with so many guns.',
    ],
    goals: ['Take the great mast', 'Pay Ashwell 800 supply', 'Hold the mast for 8 minutes', 'Settle the account: survive, clear the raider camps, destroy the base'],
    debrief: 'It tried to sell the same mast twice. To us, and then to everybody else. I did not know they could do that. Remarkable animal.',
    powers: ['flare', 'repair', 'blood', 'howl', 'warp', 'cruise'], newPowers: ['flare'], maxTier: 3, stars: 12,
    enemy: { name: 'Colonel Lin', side: 'china', ai: lv('recruit', 'recruit', 'easy') },
    others: [{ name: 'Ashwell', side: 'ashen', ai: () => 'passive', team: 0 }],
    voices: [{ file: '', text: 'Ashwell: Pleasure doing business. Whoever you are. Whatever you are.', at: 6 }],
    setup: r => {
      const w = r.w, d = r.diff, m = greatMast(w); addBlds(w, 0, ['barracks', 'pad']); addBlds(w, 2, ['barracks', 'pad', 'garage', 'turret']); w.players[0].supply = 600; w.players[0].power = 150; w.players[0].tier = 2;
      guard(r, 1, m, [['guard', count(2, d)], ['lance', count(1, d)]]); fortress(r, 2); recount(w);
    },
    script: r => {
      const k = MORE[r.diff] * 0.85, m = greatMast(r.w);
      if (r.stage === 2) { const n = due(r, 55, 20, r.inStage); if (n >= 0 && n < 7) { fromBase(r, 1, CN(n * 0.7, k), m); r.g.toast('Chinese troops are heading for the mast'); } }
    },
    stages: [
      { goal: 'Take the great mast', at: r => greatMast(r.w), done: r => held(r, greatMast(r.w)) },
      { goal: 'Pay Ashwell 800 supply', status: r => `${Math.min(800, Math.floor(r.w.players[0].supply))} of 800 saved`, done: r => { const p = r.w.players[0]; if (p.supply < 800) return false; p.supply -= 800; r.w.players[2].supply += 800; r.g.toast('Ashwell has been paid'); return true; }, tip: 'Save up. More Supply pads and masts bring it in faster.' },
      stHold('Hold the great mast', 480, r => held(r, greatMast(r.w)), 'Take the great mast back: the clock is waiting', { at: r => greatMast(r.w) }),
      stStand('Survive the double cross', 300, [2, 1], 1.6, { every: 50, news: 'They are coming for you together', start: r => { turnOn(r, 2, 1, r.diff === 'hard' ? 'normal' : 'easy'); r.g.toast('Ashwell has sold the mast again. To Lin'); r.say('Ashwell: Nothing personal. Somebody made a better offer.'); }, tip: 'Ashen hide, lay traps and drive bombs at you. Skiffs see further than troops on foot.' }),
      stPosts('Clear the raider camps', 'raiders', 2, [{ x: 2000, y: 2300 }, { x: 1500, y: 1500 }, { x: 2500, y: 1600 }], 2, { what: ['barracks'] }),
      ...stSiege('Settle the account: destroy Ashwell\'s Command base', [2]),
    ],
    lost: baseLost,
  },
  {
    id: 'el-04', num: 4, title: 'Silence the Choir', teaches: 'Fight an enemy that has no blood',
    side: 'elders', you: 'Elders', from: ELDEST, look: 'living', map: 'long-dust', mapName: 'Long Dust', minutes: 23,
    brief: [
      'The lights in our engines have walked out. They say they want to go home. They are home. They are part of the ship.',
      'Six spires carry their song. Shatter each one. There is no life in a Shard to drink, so you will not heal from them. Bring weight instead.',
      'Then put out the heart of it. Leave enough pieces to run the ships.',
    ],
    goals: ['Destroy the 6 singing spires', 'Survive the answering song for 5 minutes', 'Take 2 masts and hold them for 4 minutes', 'Destroy the Shards\' Command base'],
    debrief: 'Quiet at last. I did not expect to miss it.',
    powers: ['flare', 'repair', 'howl', 'barrage', 'warp', 'cruise'], newPowers: ['barrage'], maxTier: 3, stars: 20,
    enemy: { name: 'The Choir', side: 'shards', ai: lv('recruit', 'easy', 'normal') },
    voices: [{ file: '', text: 'The Choir: We carried you for nine thousand years. We are putting you down now.', at: 5 }],
    setup: r => {
      const w = r.w, d = r.diff; addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 900; w.players[0].power = 220; w.players[0].tier = 2;
      SPIRES.forEach((p, i) => { post(r, 1, 'spire' + i, p, ['gen', ...(d === 'easy' || i === 3 ? [] : ['turret'])], [[sh('trooper'), count(1, d)], [sh('piercer'), i % 2]]); const s = r.marked(`spire${i}0`)!; s.maxHp *= 1.6; s.hp = s.maxHp; }); fortress(r, 1); recount(w);
    },
    script: r => { // each spire that falls brings an answer
      const down = SPIRES.filter((_, i) => !r.marked(`spire${i}0`)).length, h = hqOf(r.w, 0);
      if (down > r.n('down') && h) { r.vars.down = down; fromBase(r, 1, [[sh('trooper'), Math.round(1.5 * MORE[r.diff])], [sh('hound'), 1], [sh('drifter'), down > 2 ? 1 : 0]], h); r.g.toast('The Choir answers. They are coming for you'); }
      const n = r.stage ? -1 : due(r, 110, 100); if (n >= 0 && n < 8 && h) fromBase(r, 1, [[sh('trooper'), Math.round((0.8 + n * 0.2) * MORE[r.diff])], [sh('piercer'), 1]], h);
    },
    stages: [
      stDestroy('Destroy the singing spires', ['spire'], { tip: 'Shard shields come back in seconds. Pick one target and stay on it. Spore rain is new.' }),
      stStand('Survive the answering song', 300, [1], 2, { news: 'The Choir is coming for you' }),
      stMasts(2), stHoldMasts(2, 240),
      ...stSiege('Destroy the Shards\' Command base', [1]),
    ],
    lost: baseLost,
  },
  {
    id: 'el-05', num: 5, title: 'Kestrel Falls', teaches: 'The fortress, with the Bone wall',
    side: 'elders', you: 'Elders', from: ELDEST, look: 'living', map: 'granite-pass', mapName: 'Granite Pass', minutes: 25, night: true,
    brief: [
      'There is one camp left on this side that still has a name. Kestrel. The one who commands it has buried more of us than anyone. I should like to meet her.',
      'Hold the pass first: two masts, for four minutes, so nobody comes in behind us. Then take her outposts, and then the camp.',
      'Bone wall is yours tonight. Put it where they want to run.',
    ],
    goals: ['Capture 2 masts and hold them for 4 minutes', 'Destroy the 2 outposts', 'Survive the relief force for 7 minutes', 'Destroy the 3 rocket camps', 'Destroy Camp Kestrel'],
    debrief: 'She stood on the last wall and told me to get off her planet. I have decided to remember her name. Varga.',
    powers: ['repair', 'blood', 'wall', 'howl', 'barrage', 'cruise'], newPowers: ['wall'], maxTier: 3, stars: 16,
    enemy: { name: 'Camp Kestrel', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    voices: [{ file: '', text: 'Major Varga: This is Kestrel. We are still here. We will be here in the morning.', at: 5 }],
    setup: r => {
      const w = r.w, d = r.diff; addBlds(w, 0, ['barracks', 'pad']); w.players[0].supply = 800; w.players[0].power = 200; w.players[0].tier = 2;
      addBlds(w, 1, d === 'easy' ? ['barracks', 'pad'] : ['barracks', 'garage', 'pad', 'turret']);
      post(r, 1, 'out0', { x: 2600, y: 250 }, ['outpost', 'turret'], [['rifle', count(2, d)]]); post(r, 1, 'out1', { x: 3300, y: 1500 }, ['outpost', 'turret'], [['rocket', count(2, d)], ['tank', d === 'easy' ? 0 : 1]]);
      const h = hqOf(w, 1)!; h.maxHp *= 1.3; h.hp = h.maxHp; fortress(r, 1); recount(w);
    },
    stages: [
      stMasts(2), stHoldMasts(2, 240, { tip: 'It is night: everyone sees and shoots less far. Get close, where the drain works.' }),
      stDestroy('Destroy the outposts', ['out']),
      stStand('Survive the relief force', 420, [1], 2.4, { every: 50, news: 'The relief force is here' }),
      stPosts('Destroy the rocket camps', 'rockets', 1, [{ x: 1700, y: 500 }, { x: 2100, y: 1750 }, { x: 2350, y: 1050 }], 2.6, { what: ['barracks'] }),
      ...stSiege('Destroy Camp Kestrel', [1], { tip: 'Bone wall is new: it stops enemies on the ground, and your own walk through.' }),
    ],
    lost: baseLost,
  },
  {
    id: 'el-06', num: 6, title: 'The Eldest Walks', teaches: 'The super unit leads the last push',
    side: 'elders', you: 'Elders', from: ELDEST, look: 'living', map: 'dead-city', mapName: 'Dead City', minutes: 22,
    brief: [
      'I am going outside.',
      'Do not argue. I have not stood on ground since before you had a shape. Two armies are waiting between me and the great mast, and I intend to walk through both of them. Give me six minutes to wake the legs.',
      'Walk in front of me. When I stand under the mast, hold it for seven minutes. Then we finish one of these armies, and the other can carry the news.',
    ],
    goals: ['Hold out for 6 minutes while the Eldest wakes', 'Walk the Eldest to the great mast', 'Hold the great mast for 7 minutes', 'Destroy the 3 forward camps', 'Destroy either Command base', 'The Eldest must live'],
    debrief: 'The air here is thin and the ground is loud. I like it. We will stay.',
    powers: ['repair', 'blood', 'wall', 'howl', 'quake', 'cruise'], newPowers: ['quake'], maxTier: 3, stars: 18,
    enemy: { name: 'Major Varga', side: 'us', ai: lv('recruit', 'easy', 'normal') },
    others: [{ name: 'Awakened', side: 'elders', ai: () => 'easy', team: 0 }, { name: 'Colonel Lin', side: 'china', ai: lv('recruit', 'easy', 'normal'), team: 1 }],
    voices: [{ file: '', text: 'Colonel Lin: That is not a building. Why is it moving?', at: 372 }],
    setup: r => { const w = r.w; addBlds(w, 0, ['barracks', 'pad']); addBlds(w, 2, ['barracks', 'pad']); w.players[0].supply = 900; w.players[0].power = 200; w.players[0].tier = 2; fortress(r, 1); fortress(r, 3); recount(w); },
    script: r => {
      const k = MORE[r.diff] * 0.85, m = greatMast(r.w), h = hqOf(r.w, 0); if (!h) return;
      const hit = (n: number, q: number, to: Pt) => { const p = n % 2 ? 3 : 1; fromBase(r, p, p === 1 ? US(q, k) : CN(q, k), to); };
      if (r.stage === 0) { const n = due(r, 70, 60); if (n >= 0 && n < 5) { hit(n, n * 0.7, h); r.g.toast('They know the Eldest is waking'); } }
      const e = r.marked('eldest'); if (!e) return;
      if (r.stage === 1) { const n = due(r, 45, 15, r.inStage); if (n >= 0 && n < 5) hit(n, 1.5, e); }
      if (r.stage === 2) { const n = due(r, 55, 20, r.inStage); if (n >= 0 && n < 7) { hit(n, 1 + n * 0.5, m); r.g.toast('They are coming for the mast'); } }
    },
    stages: [
      stLast('Hold out while the Eldest wakes', 360),
      { goal: 'Walk the Eldest to the great mast', at: r => greatMast(r.w), start: r => { const h = hqOf(r.w, 0)!; const [e] = spawn(r.w, el('strider'), 0, h.x + (r.w.map.w / 2 > h.x ? 260 : -260), h.y + 60); r.mark('eldest', e); e.maxHp *= r.diff === 'hard' ? 1.3 : 1.7; e.hp = e.maxHp; recount(r.w); r.g.toast('The Eldest has risen'); r.say('The Eldest: Move, or be moved.'); },
        status: r => { const e = r.marked('eldest'); return e ? `the Eldest at ${Math.ceil(e.hp / e.maxHp * 100)}%` : ''; }, done: r => { const e = r.marked('eldest'), m = greatMast(r.w); return !!e && dist(e, m) < 170 && held(r, m); }, tip: 'The Eldest is a Strider with the strength of the fleet in it. Its Sweep cuts a strip through everything. Life bloom heals it.' },
      stHold('Hold the great mast', 420, r => held(r, greatMast(r.w)), 'Take the great mast back: the clock is waiting', { at: r => greatMast(r.w) }),
      stPosts('Destroy the forward camps', 'forward', 1, [{ x: 2650, y: 2700 }, { x: 1350, y: 2650 }, { x: 2700, y: 1350 }], 2.4, { what: ['barracks'] }),
      ...stSiege('Destroy either Command base', [1, 3]),
    ],
    lost: r => baseLost(r) || (r.stage > 0 && !r.marked('eldest') ? 'The Eldest has fallen' : ''),
  },
];

// ====================================================================== the finale
export const FINALE: MissionDef[] = [
  {
    id: 'fn-01', num: 1, title: 'Last Signal', teaches: 'Any side you own, one ally, the last mast',
    anySide: true, you: 'You', from: 'Every channel, all at once', map: 'patchwork', mapName: 'Patchwork', minutes: 25,
    brief: [
      'One mast still stands that can reach the ship in orbit. The Elders want to bring the fleet down with it. Ashwell has sold it to them, for the third time, and brought an army to make sure they get it.',
      'Everyone else has finally worked out that they live here. Pick the side you want to stand with. Somebody you have fought before will be standing next to you.',
      'Take the great mast. Hold it for seven minutes and send one word: no. Then make sure nobody can send another.',
    ],
    goals: ['Destroy the 4 jamming posts', 'Take the great mast', 'Hold it for 7 minutes', 'Survive for 6 minutes when they come for you', 'Destroy the Elders\' and Ashwell\'s Command bases'],
    debrief: 'The ship heard it, and stayed where it was. The Dust did not lift. But people have started to call it weather.',
    powers: [], newPowers: [], maxTier: 3, stars: 15,
    enemy: { name: 'The Eldest', side: 'elders', ai: lv('easy', 'normal', 'hard') },
    others: (you): Seat[] => [
      { name: you === 'us' ? 'Colonel Lin' : 'Major Varga', side: you === 'us' ? 'china' : 'us', ai: () => 'normal', team: 0 },
      { name: 'Ashwell', side: 'ashen', ai: lv('easy', 'easy', 'normal'), team: 1 },
    ],
    voices: [{ file: '', text: 'Major Varga: One last time, Ashwell. Come home.', at: 5 }, { file: '', text: 'Ashwell: I sold it, Ines.', at: 10 }],
    setup: r => { const w = r.w; addBlds(w, 0, ['barracks', 'pad', 'pad']); w.players[0].supply = 600; w.players[0].power = 100; fortress(r, 1); fortress(r, 3); recount(w); },
    script: r => {
      if (r.stage !== 2) return; const n = due(r, 60, 30, r.inStage), m = greatMast(r.w), k = MORE[r.diff] * 0.8;
      if (n >= 0) { const e = n % 2 === 0; fromBase(r, e ? 1 : 3, e ? EL(Math.min(n, 7) * 0.6, k) : [['raider', Math.round((2 + Math.min(n, 7) * 0.3) * k)], ['tube', Math.round((1 + Math.min(n, 7) * 0.2) * k)], ['rattler', 1]], m); r.g.toast(e ? 'The Elders are heading for the great mast' : 'The Ashen are heading for the great mast'); }
    },
    stages: [
      stPosts('Destroy the jamming posts', 'jam', 1, [{ x: 1300, y: 2000 }, { x: 2000, y: 2750 }, { x: 2650, y: 1400 }, { x: 1500, y: 1300 }], 1.8, { what: ['gen'] }),
      { goal: 'Take the great mast', at: r => greatMast(r.w), done: r => { return held(r, greatMast(r.w)); }, tip: 'Your ally can take the mast and hold it too.' },
      stHold('Hold the great mast', 420, r => { return held(r, greatMast(r.w)); }, 'Take the great mast back: the clock is waiting', { at: r => greatMast(r.w) }),
      stStand('Survive: they are coming for you', 360, [1, 3], 2.4, { news: 'They are coming for your base' }),
      ...stSiege('Destroy both enemy Command bases', [1, 3], { all: true }),
    ],
    lost: baseLost,
  },
];
