// The campaign menu in the browser: seven campaigns, what is locked, every briefing fits, a pack's free mission starts, the
// last win earns the title, the finale's side picker. Phone, PC and TV with a controller.
// Run: node build.mjs && node test/campaigns-ui.mjs [folder for screenshots]
import { chromium } from 'playwright-core';
const out = process.argv[2]; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const url = 'file://' + process.cwd() + '/dist/index.html';
const KEYS = ['us', 'ashen', 'android', 'veil', 'shards', 'elders', 'finale'];
const cut = p => p.evaluate(() => [...document.querySelectorAll('.overlay.show button,.overlay.show b,.overlay.show small,.overlay.show p,.overlay.show li,.overlay.show h2')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.textContent.slice(0, 40)));
const wide = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
const cards = p => p.evaluate(() => [...document.querySelectorAll('#t-list .tcard')].map(e => ({ id: e.dataset.mission, shut: e.disabled, say: e.querySelector('.ts').textContent })));

await Promise.all([['pc', 1280, 800, 0], ['phone', 390, 844, 1], ['phone-side', 844, 390, 1], ['tv', 1920, 1080, 0]].map(async ([name, w, h, touch]) => {
  const open = async init => { const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    if (name === 'tv') await p.addInitScript(() => { window.__b = Array(17).fill(0); navigator.getGamepads = () => [{ connected: true, buttons: window.__b.map(v => ({ pressed: !!v, value: v })), axes: [0, 0, 0, 0], mapping: 'standard', id: 'pad', index: 0 }]; });
    if (init) await p.addInitScript(init);
    await p.goto(url); await p.waitForTimeout(300); await p.click('#b-press'); await p.waitForTimeout(200); await p.click('#b-training'); await p.waitForTimeout(150); return p; };
  const shot = async (p, n) => { if (out) await p.screenshot({ path: `${out}/${name}-${n}.png` }); };
  // ---- a new player ----
  let p = await open();
  await p.click('#t-all'); await p.waitForTimeout(150);
  ok((await p.evaluate(() => [...document.querySelectorAll('.tcamp')].map(e => e.dataset.camp))).join() === KEYS.join(), `${name}: seven campaigns`);
  for (const k of KEYS) {
    await p.click(`.tcamp[data-camp=${k}]`); await p.waitForTimeout(60); const l = await cards(p), free = l.filter(c => !c.shut).length;
    ok(l.length === (k === 'us' ? 9 : k === 'finale' ? 1 : 6) && free === (['us', 'ashen', 'android', 'veil'].includes(k) ? 1 : 0) && (k === 'us' || l.slice(1).every(c => /🔒 Part of the/.test(c.say))), `${name}: ${k} has ${l.length} missions, ${free} open`);
    const bad = await cut(p); ok(!bad.length && !(await wide(p)), `${name}: ${k} list fits ${bad}`); if (k === 'ashen' || k === 'us') await shot(p, 'list-' + k);
  }
  await p.click('.tcamp[data-camp=ashen]'); await p.click('[data-mission=as-01]'); await p.waitForTimeout(100);
  ok(/Ashwell/.test(await p.textContent('#br-from')) && /Salvage Rights · Mission 1 of 6/.test(await p.textContent('#br-kicker')) && await p.locator('#br-sidebox').isHidden(), `${name}: Ashwell gives the briefing`); await shot(p, 'brief');
  if (name === 'tv') { const press = async i => { await p.evaluate(i => { window.__b[i] = 1; }, i); await p.waitForTimeout(100); await p.evaluate(i => { window.__b[i] = 0; }, i); await p.waitForTimeout(150); };
    await press(1); ok(await p.evaluate(() => document.querySelector('#training').classList.contains('show')), 'tv: B goes back to the list'); await press(12);
    for (let i = 0; i < 6 && !(await p.evaluate(() => document.activeElement?.classList.contains('tcamp'))); i++) await press(12);
    ok(await p.evaluate(() => document.activeElement?.classList.contains('tcamp')), 'tv: the controller reaches the campaigns'); await press(15); await press(0); ok(await p.evaluate(() => document.activeElement?.classList.contains('tcamp') && document.activeElement.classList.contains('on')), 'tv: A picks one and stays on it');
    await p.click('.tcamp[data-camp=ashen]'); await p.click('[data-mission=as-01]'); }
  await p.click('#br-start'); await p.waitForTimeout(700);
  const g = await p.evaluate(() => { const g = window.__game(); return { side: g.pl.side, look: g.world.map.biome, pw: g.missionPowers.join(), obj: document.querySelector('#obj').textContent }; });
  ok(g.side === 'ashen' && g.look === 'salvage' && /^drop,ambush/.test(g.pw) && /12 crates/.test(g.obj), `${name}: the free Ashen mission starts ${JSON.stringify(g)}`);
  // win it: the rest stays shut without the pack
  await p.evaluate(() => { const g = window.__game(), r = g.mission; r.stage = r.def.stages.length - 1; for (const e of g.world.ents.values()) if (e.owner === 1) e.hp = 0; for (let i = 0; i < 60; i++) g.tick(); }); await p.waitForTimeout(500);
  const o = await p.evaluate(() => ({ h: document.querySelector('#over h2').textContent, d: document.querySelector('#over .debrief').textContent, next: !document.querySelector('#b-next').hidden }));
  ok(o.h === 'Mission complete' && /^Ashwell: /.test(o.d) && /comes with the Ashen expansion/.test(o.d) && !o.next, `${name}: won, and it says where the rest is`); await shot(p, 'won-free');
  ok(!p.errs.length, `${name}: no errors ${p.errs}`); await p.context().close();
  // ---- everything open (one of the four), all but the last Ashen mission won ----
  p = await open(() => { if (!localStorage.getItem('brinkline.core')) { localStorage.setItem('brinkline.core', '1'); localStorage.setItem('brinkline.training', JSON.stringify({ done: Object.fromEntries(['as', 'an', 'vl', 'sd', 'el'].flatMap(c => [1, 2, 3, 4, 5, 6].map(n => [`${c}-0${n}`, 'B'])).filter(([id]) => id !== 'as-06')) })); } });
  await p.click('#t-all'); let n = 0; const badBriefs = [];
  for (const k of KEYS.slice(1)) { await p.click(`.tcamp[data-camp=${k}]`); for (const c of await cards(p)) { if (c.shut) { badBriefs.push(c.id + ' shut'); continue; } await p.click(`[data-mission=${c.id}]`); await p.waitForTimeout(20); n++; const bad = await cut(p); if (bad.length || await wide(p)) badBriefs.push(c.id + ' ' + bad); if (c.id === 'fn-01') { const s = await p.evaluate(() => [...document.querySelectorAll('#br-sides button')].map(e => e.dataset.side)); ok(s.length === 7, `${name}: the finale offers ${s}`); await shot(p, 'finale'); await p.click('#br-sides [data-side=veil]'); await p.click('#br-start'); await p.waitForTimeout(500); ok(await p.evaluate(() => window.__game().pl.side === 'veil' && window.__game().world.players[2].side === 'us'), `${name}: the finale starts as the Veil with the US beside them`); } else await p.click('#br-back'); await p.waitForTimeout(20); } }
  ok(n === 31 && !badBriefs.length, `${name}: ${n} briefings open and fit ${badBriefs}`); await p.context().close();
  p = await open(() => { if (!localStorage.getItem('brinkline.core')) { localStorage.setItem('brinkline.core', '1'); localStorage.setItem('brinkline.campaign', 'ashen'); localStorage.setItem('brinkline.training', JSON.stringify({ done: Object.fromEntries([1, 2, 3, 4, 5].map(n => [`as-0${n}`, 'B'])) })); } });
  ok(/The Deal/.test(await p.textContent('#t-next')), `${name}: START plays the next mission of the campaign last looked at`); await shot(p, 'tab');
  await p.click('#t-next'); await p.click('#br-start'); await p.waitForTimeout(500);
  await p.evaluate(() => { const r = window.__game().mission; r.end(true, 'test'); for (let i = 0; i < 4; i++) window.__game().tick(); }); await p.waitForTimeout(500);
  const t = await p.evaluate(() => ({ h: document.querySelector('#over h2').textContent, d: document.querySelector('#over .debrief').textContent })); ok(t.h === 'Campaign complete' && /Title earned: Lord of the Yards/.test(t.d), `${name}: the last win earns the title`); await shot(p, 'title');
  ok(!p.errs.length, `${name}: no errors ${p.errs}`); await p.context().close();
}));
await b.close(); console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
