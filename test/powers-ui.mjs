// Choosing the six commander powers before a match, as a player does it: controller, mouse and touch, kept per side, and on the powers wheel in the match.
import { chromium } from './browser.mjs';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name, extra); if (!ok) fails++; };
for (const vp of [{ width: 844, height: 390, n: 'phone', touch: true }, { width: 1920, height: 1080, n: 'tv' }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.touch, isMobile: !!vp.touch });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(() => {
    const pad = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad; navigator.getGamepads = () => [pad];
  });
  const press = async i => { await page.evaluate(i => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await page.waitForTimeout(90); await page.evaluate(i => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await page.waitForTimeout(90); };
  const focus = () => page.evaluate(() => { const f = document.querySelector('.overlay.show .mb.focus'); return f ? f.dataset.power || (f.dataset.powers !== undefined ? 'powers' : f.closest('.dd')?.dataset.dd || f.dataset.sheet || f.id) : null; });
  const on = () => page.evaluate(() => [...document.querySelectorAll('#pw-list .pwr.on')].map(b => b.dataset.power).join());
  const hit = s => (vp.touch ? page.tap(s) : page.click(s));
  await page.goto(process.env.BASE || 'file:///home/user/brinkline/dist/index.html');
  await page.evaluate(() => document.body.classList.remove('sheets-inline'));
  await page.waitForTimeout(300); await press(0); await page.waitForTimeout(200);
  // controller: Commander > Powers
  await hit('[data-sheet=commander]'); await press(13);
  check(`${vp.n}: down from the side reaches Powers`, (await focus()) === 'powers', await focus());
  await press(0);
  check(`${vp.n}: A opens the 16 US powers, 8 of them locked, focus on the first`, (await page.locator('#pw-list .pwr').count()) === 16 && (await page.locator('#pw-list .pwr.locked').count()) === 8 && (await focus()) === 'flare', await focus());
  check(`${vp.n}: the usual six are ticked`, (await on()) === 'flare,drop,airstrike,repair,paradrop,barrage', await on());
  await hit('[data-power=cruise]');
  check(`${vp.n}: a locked one is refused and says which mission opens it`, !(await on()).includes('cruise') && /Training mission 9/.test(await page.textContent('#pw-note')));
  await hit('[data-power=emp]');
  check(`${vp.n}: a seventh is refused and says why`, !(await on()).includes('emp') && /Take one out/.test(await page.textContent('#pw-note')));
  await press(0); // the controller takes out the flare
  await hit('[data-power=emp]');
  check(`${vp.n}: one out, one in`, (await on()) === 'drop,airstrike,repair,paradrop,emp,barrage', await on());
  await page.screenshot({ path: `/tmp/powers-${vp.n}.png` });
  await press(1);
  check(`${vp.n}: B goes back to the Commander panel`, (await page.evaluate(() => document.querySelector('#start .sh.show')?.id)) === 'sh-commander' && (await focus()) === 'powers', await focus());
  check(`${vp.n}: the row says so`, /^Your own: Supply drop.*EMP strike, Barrage$/.test(await page.textContent('#row-powers .pwopen')));
  // kept per side: another side has its own ten
  await press(12); await press(15); await press(13); await press(0);
  check(`${vp.n}: China has its own ten, half of them locked`, (await page.textContent('#pw-side')) === 'China' && (await page.locator('#pw-list .pwr').count()) === 10 && (await page.locator('#pw-list .pwr.locked').count()) === 5);
  await hit('#b-pw-done'); await press(12); await press(14); await press(1);
  // in the match: these six on the wheel
  await page.click('#b-go'); await page.waitForTimeout(1500);
  const wheel = await page.evaluate(() => { const g = window.__game(); g.act({ a: 'powers' }); return g.radial ? g.radial.items.map(i => i.label).join() : 'none'; });
  check(`${vp.n}: the wheel in the match holds the six picked, then the superweapon`, wheel === 'Supply drop,Airstrike,Field repair,Paradrop,EMP strike,Barrage,Thunderhead', wheel);
  await page.waitForTimeout(200); await page.screenshot({ path: `/tmp/powers-${vp.n}-wheel.png` });
  check(`${vp.n}: no page errors`, !errs.length, errs.join('; '));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
