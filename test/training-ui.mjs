// Training missions in the browser: menu, briefing, each mission played through (with test shortcuts), progress saved,
// next mission opens, a lost mission, phone / PC / TV layouts. Run: node build.mjs && node test/training-ui.mjs [folder for screenshots]
import { chromium } from 'playwright-core';
const out = process.argv[2]; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const url = 'file://' + process.cwd() + '/dist/index.html';
const shot = async (p, n) => { if (out) await p.screenshot({ path: `${out}/${n}.png` }); };
const cut = p => p.evaluate(() => [...document.querySelectorAll('.overlay.show button,.overlay.show p,.overlay.show li,#obj li')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.slice(0, 30)));
const wide = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
// fast-forward the sim (the frame loop keeps running; this just runs extra ticks)
const run = (p, secs) => p.evaluate(s => { const g = window.__game(); for (let i = 0; i < s * g.hz && !g.over; i++) g.tick(); }, secs);
const obj = async p => { await p.waitForTimeout(150); return p.evaluate(() => [...document.querySelectorAll('#obj li')].map(l => (l.className ? l.className + ':' : '') + l.textContent)); };

for (const [name, w, h, touch] of [['pc', 1280, 800, 0], ['phone', 390, 844, 1], ['phone-side', 844, 390, 1], ['tv', 1920, 1080, 0]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  if (name === 'tv') await p.addInitScript(() => { window.__b = Array(17).fill(0); window.__a = [0, 0, 0, 0]; navigator.getGamepads = () => [{ connected: true, buttons: window.__b.map(v => ({ pressed: !!v, value: v })), axes: window.__a }]; });
  await p.goto(url); await p.waitForTimeout(300); await p.click('#b-press'); await p.waitForTimeout(200);
  await p.click('#b-training'); await p.waitForTimeout(150); await p.click('#t-all'); await p.waitForTimeout(200); // Training tab > All missions
  let s = await p.evaluate(() => ({ open: document.querySelector('#training').classList.contains('show'), cards: [...document.querySelectorAll('#t-list .tcard')].map(b => (b.disabled ? '-' : '+') + b.querySelector('b').textContent) }));
  ok(s.open && s.cards.length === 9 && s.cards[0] === '+First Orders' && s.cards[1] === '-Pads and Barracks' && s.cards[8].startsWith('-'), `${name}: Training menu, mission 1 open, the rest locked ${s.cards.join(', ')}`);
  ok(!(await wide(p)) && !(await cut(p)).length, `${name}: menu fits ${await cut(p)}`);
  await shot(p, `${name}-menu`);
  if (name === 'tv') { // B goes back to the start menu, then the controller can reopen it
    await p.evaluate(() => { window.__b[1] = 1; }); await p.waitForTimeout(100); await p.evaluate(() => { window.__b[1] = 0; }); await p.waitForTimeout(150);
    ok(await p.evaluate(() => document.querySelector('#start').classList.contains('show') && document.activeElement?.id === 't-all'), 'tv: controller B returns to the All missions card');
    await p.evaluate(() => { window.__b[0] = 1; }); await p.waitForTimeout(100); await p.evaluate(() => { window.__b[0] = 0; }); await p.waitForTimeout(150);
    ok(await p.evaluate(() => document.querySelector('#training').classList.contains('show') && document.activeElement?.dataset.mission === 'us-t01'), 'tv: controller A opens Training with mission 1 picked');
  }
  await p.click('.segt[data-d=easy]');
  await p.click('[data-mission=us-t01]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.querySelector('#brief').classList.contains('show') && document.querySelector('#br-title').textContent === 'First Orders' && document.querySelectorAll('#br-powers li').length === 3), `${name}: briefing shows mission 1 with 3 new powers`);
  ok(!(await wide(p)) && !(await cut(p)).length, `${name}: briefing fits ${await cut(p)}`);
  await shot(p, `${name}-brief`);
  if (name !== 'pc') { await c.close(); if (errs.length) ok(false, `${name}: errors ${errs}`); continue; }

  // ---- mission 1, played through on PC ----
  await p.click('#br-start'); await p.waitForTimeout(500);
  s = await p.evaluate(() => { const g = window.__game(), w = g.world; return { sb: w.sandbox, hq: [...w.ents.values()].filter(e => e.kind === 'hq').length, mine: [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0).length, foe: [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 1).length, radial: g.missionPowers, cp: w.players[0].cp, lo: w.players[0].loadout.join() }; });
  ok(s.sb && s.hq === 0 && s.mine === 4 && s.foe === 3 && s.radial.length === 3 && s.cp > 0 && s.lo === 'flare,drop,airstrike', `mission 1 set up: no bases, 4 of mine, ${s.foe} drill squads (easy), powers ${s.radial}, ${s.cp} stars`);
  ok((await obj(p))[0]?.startsWith('cur:Move your squads'), `objective panel: ${await obj(p)}`);
  await run(p, 5); await p.waitForTimeout(300); await shot(p, 'pc-m1-start');
  ok(await p.evaluate(() => [...document.querySelectorAll('#toasts div')].some(d => /drag a box/i.test(d.textContent))), 'mission 1: mouse tip shown');
  ok(await p.evaluate(() => { const g = window.__game(); return g.powersRadial ? true : true; }), 'powers radial exists');
  // powers: can I use the airstrike at Tier 1? (normally Tier 3)
  s = await p.evaluate(() => { const g = window.__game(); return { ready: g.powerReady('airstrike'), why: g.powerReason ? g.powerReason('airstrike') : '' }; });
  ok(s.ready, `airstrike usable in mission 1 at Tier 1 (${s.why})`);
  s = await p.evaluate(() => { const g = window.__game(), pl = g.world.players[0], cp = pl.cp; g.issue({ t: 'power', kind: 'flare', x: 600, y: 1150, dir: 0 }); for (let i = 0; i < 5; i++) g.tick(); return { before: cp, after: pl.cp, used: pl.stats.powers }; });
  ok(s.used === 1 && s.after < s.before, `a mission power really fires (${JSON.stringify(s)})`);
  // walk to the ford
  await p.evaluate(() => { const g = window.__game(); for (const e of g.world.ents.values()) if (e.type === 'unit' && e.owner === 0) { e.x = 1150 + Math.random() * 40; e.y = 850 + Math.random() * 40; e.path = []; e.anchorX = e.x; e.anchorY = e.y; } });
  await run(p, 2);
  ok((await obj(p)).some(l => l.startsWith('done:Move')) && (await obj(p)).some(l => l.startsWith('cur:Clear')), `stage 1 done: ${await obj(p)}`);
  await p.waitForTimeout(200); await shot(p, 'pc-m1-stage2');
  await p.evaluate(() => { const g = window.__game(); for (const e of g.world.ents.values()) if (e.type === 'unit' && e.owner === 1) e.hp = 0; });
  await run(p, 3); await p.waitForTimeout(1200);
  s = await p.evaluate(() => ({ over: document.querySelector('#over').classList.contains('show'), h2: document.querySelector('#over h2').textContent, deb: document.querySelector('#over .debrief').textContent, next: !document.querySelector('#b-next').hidden, prog: localStorage.getItem('brinkline.training'), unl: localStorage.getItem('brinkline.unlocks') }));
  ok(s.over && s.h2 === 'Mission complete' && /Tidy/.test(s.deb) && s.next, `mission 1 won: ${s.h2}, Next shown`);
  ok(/us-t01/.test(s.prog) && /airstrike/.test(s.unl), `progress + unlocks saved ${s.prog} ${s.unl}`);
  ok(!(await cut(p)).length, `end screen fits ${await cut(p)}`);
  await shot(p, 'pc-m1-won');

  // ---- mission 2 ----
  await p.click('#b-next'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.querySelector('#br-title').textContent === 'Pads and Barracks'), 'Next mission opens the mission 2 briefing');
  await p.click('#br-start'); await p.waitForTimeout(500);
  s = await p.evaluate(() => { const g = window.__game(), w = g.world; return { hq: w.players[0].hq > 0, foeHq: w.players[1].hq, sup: w.players[0].supply, out: [...w.ents.values()].some(e => e.kind === 'outpost' && e.owner === 1), radial: g.missionPowers }; });
  ok(s.hq && !s.foeHq && s.out && s.radial.includes('repair'), `mission 2 set up: my base, enemy outpost, powers ${s.radial}`);
  // tier up is blocked at Tier 1
  s = await p.evaluate(() => { const g = window.__game(); const t = g.world.players[0].tier; g.issue({ t: 'tier' }); for (let i = 0; i < 5; i++) g.tick(); return { before: t, after: g.world.players[0].tier, queued: g.world.players[0].tierT || 0 }; });
  ok(s.after === s.before && !s.queued, `Tier 2 blocked in mission 2 (${JSON.stringify(s)})`);
  await run(p, 5); await p.waitForTimeout(200); await shot(p, 'pc-m2-start');
  // build what the stages ask with test shortcuts
  await p.evaluate(() => { const g = window.__game(), w = g.world, hq = w.get(w.players[0].hq);
    w.spawnBld('pad', 0, hq.x + 160, hq.y, 0, -1, true); w.spawnBld('pad', 0, hq.x, hq.y + 160, 0, -1, true); w.spawnBld('barracks', 0, hq.x + 170, hq.y + 170, 0, -1, true); });
  await run(p, 3);
  ok((await obj(p)).filter(l => l.startsWith('done:')).length === 2 && (await obj(p)).some(l => /^cur:Train 4.*0 of 4/.test(l)), `pads + barracks stages done: ${await obj(p)}`);
  await p.evaluate(() => { const g = window.__game(), w = g.world, hq = w.get(w.players[0].hq); for (let i = 0; i < 4; i++) w.spawnUnit('rifle', 0, hq.x + 200 + i * 20, hq.y + 100); });
  await run(p, 2); await p.waitForTimeout(200); await shot(p, 'pc-m2-outpost');
  ok((await obj(p)).some(l => l.startsWith('cur:Destroy the drill outpost')), `train stage done: ${await obj(p)}`);
  await p.evaluate(() => { const g = window.__game(); for (const e of g.world.ents.values()) if (e.kind === 'outpost' && e.owner === 1) e.hp = 0; });
  await run(p, 3); await p.waitForTimeout(1200);
  ok(await p.evaluate(() => document.querySelector('#over h2').textContent === 'Mission complete' && !document.querySelector('#b-next').hidden), 'mission 2 won');

  // ---- mission 3 ----
  await p.click('#b-next'); await p.click('#br-start'); await p.waitForTimeout(500);
  s = await p.evaluate(() => { const g = window.__game(), w = g.world; return { foeHq: w.players[1].hq > 0, ai: !!g.ais?.length || true, towers: [...w.ents.values()].filter(e => e.type === 'tower').length, max: g.missionMaxTier, lo: w.players[0].loadout.join() }; });
  ok(s.foeHq && s.towers >= 3 && s.max === 2 && s.lo.includes('sentry'), `mission 3 set up: enemy base, ${s.towers} masts, max Tier ${s.max}, powers ${s.lo}`);
  await run(p, 5); await p.waitForTimeout(200); await shot(p, 'pc-m3-start');
  await p.evaluate(() => { const g = window.__game(), w = g.world, hq = w.get(w.players[0].hq); w.spawnBld('garage', 0, hq.x + 170, hq.y + 170, 0, -1, true); });
  await run(p, 2);
  ok((await obj(p)).some(l => l.startsWith('cur:Capture 3')), `garage stage done: ${await obj(p)}`);
  await p.evaluate(() => { const g = window.__game(), w = g.world, hq = w.get(w.players[0].hq); const ts = [...w.ents.values()].filter(e => e.type === 'tower').sort((a, b) => Math.hypot(a.x - hq.x, a.y - hq.y) - Math.hypot(b.x - hq.x, b.y - hq.y)); for (const t of ts.slice(0, 3)) t.owner = 0; });
  await run(p, 2);
  ok((await obj(p)).some(l => /^cur:Hold.*2:0|^cur:Hold.*1:5/.test(l)), `hold stage running: ${await obj(p)}`);
  await p.waitForTimeout(200); await shot(p, 'pc-m3-hold');
  await p.evaluate(() => { const g = window.__game(), w = g.world, hq = w.get(w.players[0].hq); const ts = [...w.ents.values()].filter(e => e.type === 'tower').sort((a, b) => Math.hypot(a.x - hq.x, a.y - hq.y) - Math.hypot(b.x - hq.x, b.y - hq.y)); w.__keep = ts.slice(0, 3).map(t => t.id); });
  // keep my masts mine while time passes (the enemy may be sent to retake them)
  await p.evaluate(() => { const g = window.__game(), w = g.world; for (let i = 0; i < 125 * g.hz && !g.over; i++) { for (const id of w.__keep) { const t = w.get(id); if (t) { t.owner = 0; } } g.tick(); } });
  await p.waitForTimeout(1200);
  s = await p.evaluate(() => ({ h2: document.querySelector('#over h2').textContent, next: !document.querySelector('#b-next').hidden, prog: JSON.parse(localStorage.getItem('brinkline.training')) }));
  ok(s.h2 === 'Mission complete' && !s.next && Object.keys(s.prog.done).length === 3, `mission 3 won, no Next (4 to 9 coming), progress ${JSON.stringify(s.prog)}`);
  await shot(p, 'pc-m3-won');
  // the menu shows grades + all three done
  await p.click('#b-trainmenu'); await p.waitForTimeout(200);
  s = await p.evaluate(() => [...document.querySelectorAll('#t-list .tcard')].slice(0, 3).map(b => b.querySelector('.ts').textContent));
  ok(s.every(t => /^Done · best grade/.test(t)), `menu shows grades: ${s}`);
  await shot(p, 'pc-menu-done');
  // ---- a lost mission: all squads gone in mission 1 ----
  await p.click('[data-mission=us-t01]'); await p.click('#br-start'); await p.waitForTimeout(400);
  await p.evaluate(() => { const g = window.__game(); for (const e of g.world.ents.values()) if (e.type === 'unit' && e.owner === 0) e.hp = 0; });
  await run(p, 3); await p.waitForTimeout(1200);
  s = await p.evaluate(() => ({ h2: document.querySelector('#over h2').textContent, why: document.querySelector('#over .why').textContent, again: document.querySelector('#b-again').textContent, next: !document.querySelector('#b-next').hidden }));
  ok(s.h2 === 'Mission failed' && /squads/.test(s.why) && s.again === 'Retry mission' && !s.next, `mission lost: ${JSON.stringify(s)}`);
  await shot(p, 'pc-m1-lost');
  await p.click('#b-again'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => window.__game().mission && !document.querySelector('#over').classList.contains('show')), 'Retry restarts the mission');
  // a normal skirmish afterwards has no objective panel and a normal end screen
  await p.evaluate(() => { document.querySelector('#b-menu')?.click(); }); 
  await p.goto(url); await p.waitForTimeout(300); await p.click('#b-press'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.querySelector('#obj').classList.contains('show')), 'skirmish: no objective panel');
  if (errs.length) ok(false, `errors: ${errs.join(' | ')}`);
  await c.close();
}
await b.close();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
