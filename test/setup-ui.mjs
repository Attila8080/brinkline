// Start menu cards and panels, as a player sees them (not the inline test layout): touch, mouse and controller.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name, extra); if (!ok) fails++; };
for (const vp of [{ width: 844, height: 390, n: 'phone', touch: true }, { width: 1920, height: 1080, n: 'tv' }, { width: 390, height: 844, n: 'portrait', touch: true }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.touch, isMobile: !!vp.touch });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('x')) { localStorage.clear(); sessionStorage.setItem('x', '1'); }
    const pad = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad; navigator.getGamepads = () => [pad];
  });
  const press = async i => { await page.evaluate(i => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await page.waitForTimeout(80); await page.evaluate(i => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await page.waitForTimeout(150); };
  const focus = () => page.evaluate(() => { const f = document.querySelector('.overlay.show .mb.focus'); return f ? (f.dataset.sheet || f.dataset.tab || f.closest('.dd')?.dataset.dd || f.id || f.textContent.trim().slice(0, 16)) : null; });
  const sheet = () => page.evaluate(() => document.querySelector('#start .sh.show')?.id || null);
  await page.goto('file:///home/user/brinkline/dist/index.html');
  await page.evaluate(() => document.body.classList.remove('sheets-inline'));
  await page.waitForTimeout(300);
  await press(0); await page.waitForTimeout(300);
  const lay = await page.evaluate(() => { const r = id => document.querySelector(id).getBoundingClientRect(); const go = r('#b-go'), cards = [...document.querySelectorAll('[data-sheet]')].filter(c => c.offsetParent).length;
    return { goBottom: Math.round(go.bottom), h: innerHeight, cards, rows: [...document.querySelectorAll('#start .ddb')].filter(b => b.offsetParent).length }; });
  check(`${vp.n}: START on screen without scrolling`, lay.goBottom <= lay.h, JSON.stringify(lay));
  check(`${vp.n}: 4 cards, no dropdowns on the main screen`, lay.cards === 4 && lay.rows === 0);
  check(`${vp.n}: START has focus`, (await focus()) === 'b-go');
  // controller: left to a card, A opens its panel on the first row, right steps it, B closes back to the card
  await press(vp.n === 'portrait' ? 12 : 14); const card = await focus(); // upright, the cards sit above START
  check(`${vp.n}: ${vp.n === 'portrait' ? 'up' : 'left'} from START lands on a card`, ['commander', 'opponents', 'battlefield', 'rules'].includes(card), card);
  const before = await page.evaluate(c => document.querySelector(`[data-sheet=${c}] .cs`).textContent, card);
  await press(0);
  check(`${vp.n}: A opens the ${card} panel`, (await sheet()) === 'sh-' + card);
  const row = await focus();
  check(`${vp.n}: focus on its first row`, !!row && row !== 'b-go', row);
  await press(15); await press(1);
  check(`${vp.n}: B closes the panel`, (await sheet()) === null);
  check(`${vp.n}: focus back on the card`, (await focus()) === card);
  const after = await page.evaluate(c => document.querySelector(`[data-sheet=${c}] .cs`).textContent, card);
  check(`${vp.n}: card summary follows the change`, before !== after, `${before} -> ${after}`);
  // tap / click: Battlefield > Map pack list, Settings tabs
  await page.click('[data-sheet=battlefield]');
  await page.click('#sh-battlefield [data-dd=terrain] button'); await page.locator('#sh-battlefield [data-dd=terrain] li', { hasText: 'Elevated' }).click();
  await page.click('#sh-battlefield [data-shclose]');
  check(`${vp.n}: Battlefield card says elevated`, (await page.textContent('[data-sheet=battlefield] .cs')).includes('elevated'));
  await page.click('#b-settings');
  await page.click('#sh-settings [data-tab=effects]');
  const vis = await page.evaluate(() => [...document.querySelectorAll('#sh-settings .ddb')].filter(b => b.offsetParent).map(b => b.closest('.dd').dataset.dd));
  check(`${vp.n}: Effects tab shows only effects`, vis.includes('wfx') && !vis.includes('music') && !vis.includes('view'), vis.join(','));
  await page.screenshot({ path: `/tmp/setup-${vp.n}-settings.png` });
  await page.mouse.click(5, 5); await page.waitForTimeout(100);
  check(`${vp.n}: tapping outside closes Settings`, (await sheet()) === null);
  // modes: sandbox hides Opponents, online keeps only Commander
  await page.click('[data-mode=sandbox]');
  check(`${vp.n}: sandbox Opponents card is the passive AI`, (await page.textContent('[data-sheet=opponents] .cs')).includes('Passive'));
  await page.click('[data-mode=online]');
  const on = await page.evaluate(() => [...document.querySelectorAll('#start .card')].filter(c => c.offsetParent).map(c => c.dataset.sheet || c.id).join(','));
  check(`${vp.n}: online shows Commander, Friends, High scores and Clan`, on === 'commander,b-friends,b-scores,b-clan', on);
  check(`${vp.n}: online START is Quick Match, with Create room and Join with code`, (await page.textContent('#b-go')).startsWith('QUICK MATCH') && await page.isVisible('#b-create') && await page.isVisible('#b-join'));
  // Training tab: next mission, difficulty and the list, START opens the briefing
  await page.click('[data-mode=training]');
  const tc = await page.evaluate(() => [...document.querySelectorAll('#start .card')].filter(c => c.offsetParent).map(c => c.id).join(','));
  check(`${vp.n}: Training tab shows its three cards`, tc === 't-next,t-diffc,t-all', tc);
  await page.click('#b-go'); await page.waitForTimeout(200);
  check(`${vp.n}: Training START opens the next briefing`, await page.isVisible('#brief') && (await page.textContent('#br-title')).length > 2);
  await page.click('#br-back'); await page.waitForTimeout(200);
  check(`${vp.n}: Back from the briefing returns to the Training tab`, await page.isVisible('#t-next'));
  // Controls: its own panel, on the tab of the device in use
  await page.click('#b-help'); await page.waitForTimeout(150);
  const ct = await page.evaluate(() => document.querySelector('#sh-controls .tab.on')?.dataset.tab);
  check(`${vp.n}: Controls opens as a panel on the Controller tab (a controller was used)`, (await sheet()) === 'sh-controls' && ct === 'pad', ct);
  await page.click('#sh-controls [data-shclose]');
  await page.click('[data-mode=ai]');
  await page.screenshot({ path: `/tmp/setup-${vp.n}-home.png` });
  await page.click('#b-go'); await page.waitForTimeout(600);
  check(`${vp.n}: START starts a match`, await page.evaluate(() => !!window.__game?.()));
  check(`${vp.n}: no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
