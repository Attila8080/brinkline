// Phone check for the start screen: every setup panel and every dropdown list can be swiped to its last option,
// sideways and upright, with the panels shown as pop-ups (as on a real phone, not inline as other tests see them).
import { chromium, devices } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0; const errs = [];
const check = (ok, what, info = '') => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', what, info); };
for (const dev of ['iPhone 13 landscape', 'iPhone 13', 'iPhone SE landscape']) {
  const ctx = await browser.newContext({ ...devices[dev] }); const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
  page.on('pageerror', e => errs.push(e.message));
  const vp = page.viewportSize();
  const swipe = async (y0, y1) => {
    const x = vp.width / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + (y1 - y0) * i / 10 }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(350);
  };
  // swipe up inside box (top, bottom) until the element's bottom is inside it (or nothing moves any more)
  const reach = async (boxFn, bottomFn) => {
    for (let k = 0; k < 6; k++) {
      const [t, b] = await page.evaluate(boxFn); const bot = await page.evaluate(bottomFn);
      if (bot <= Math.min(b, vp.height) + 2) return true;
      await swipe(Math.min(b, vp.height) - 12, Math.max(t, 0) + 12);
    }
    const [, b] = await page.evaluate(boxFn); return (await page.evaluate(bottomFn)) <= Math.min(b, vp.height) + 2;
  };
  await page.goto('file:///home/user/brinkline/dist/index.html'); await page.waitForTimeout(400);
  await page.evaluate(() => document.body.classList.remove('sheets-inline'));
  await page.tap('#b-press'); await page.waitForTimeout(300);
  // the start screen itself: the boxes under START can be reached
  check(await reach(() => { const r = document.querySelector('#start .panel').getBoundingClientRect(); return [r.top, r.bottom]; },
    () => document.querySelector('#start .startmore').getBoundingClientRect().bottom), `${dev}: start screen reaches the boxes under START`);
  const shp = () => { const r = document.querySelector('#start .sh.show .shp').getBoundingClientRect(); return [r.top, r.bottom]; };
  const sheets = await page.evaluate(() => [...document.querySelectorAll('#start .cards:not(.ocards):not(.tcards) [data-sheet]')].map(c => c.dataset.sheet));
  for (const id of [...sheets, 'settings']) {
    await page.evaluate(() => document.querySelector('#start .panel').scrollTop = 0);
    await page.tap(id === 'settings' ? '#b-settings' : `#start .cards [data-sheet=${id}]`); await page.waitForTimeout(250);
    for (const tab of id === 'settings' ? ['display', 'effects', 'sound'] : [null]) {
      if (tab) { await page.tap(`#sh-settings .tab[data-tab=${tab}]`); await page.waitForTimeout(150); }
      await page.evaluate(() => document.querySelector('#start .sh.show .shp').scrollTop = 0);
      check(await reach(shp, () => { const s = document.querySelector('#start .sh.show .shp'); const k = [...s.querySelectorAll('.row, .tracks > *')].filter(x => x.offsetParent); return k[k.length - 1].getBoundingClientRect().bottom; }),
        `${dev}: ${id}${tab ? ' ' + tab : ''} panel swipes to its last row`);
      const dds = await page.evaluate(() => [...document.querySelectorAll('#start .sh.show .dd')].filter(d => d.offsetParent).map(d => d.dataset.dd));
      for (const dd of dds) {
        await page.evaluate(() => document.querySelector('#start .sh.show .shp').scrollTop = 0);
        const sel = `#start .sh.show .dd[data-dd=${dd}] .ddb`;
        await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'nearest' }), sel);
        await page.tap(sel); await page.waitForTimeout(150);
        // swipe on the open list itself, as a thumb would
        const ok = await reach(() => { const s = document.querySelector('#start .sh.show .shp').getBoundingClientRect(); const u = document.querySelector('.dd.open ul')?.getBoundingClientRect() || s; return [Math.max(s.top, u.top), Math.min(s.bottom, u.bottom)]; }, () => { const u = document.querySelector('.dd.open ul'); return u ? u.lastElementChild.getBoundingClientRect().bottom : 1e9; });
        check(ok, `${dev}: ${id} ${dd} list swipes to its last option`);
        // and the last option can be picked by a tap
        const pick = await page.evaluate(() => { const li = document.querySelector('.dd.open ul')?.lastElementChild; if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, v: li.dataset.v }; });
        if (pick) { await page.touchscreen.tap(pick.x, pick.y); await page.waitForTimeout(150); }
        check(pick && !(await page.evaluate(() => !!document.querySelector('.dd.open'))), `${dev}: ${id} ${dd} last option picked by a tap`);
        // a locked side opens the Store: come back and open the panel again
        if (await page.evaluate(() => document.querySelector('#store').classList.contains('show'))) {
          await page.tap('#b-store-back'); await page.waitForTimeout(200);
          await page.tap(id === 'settings' ? '#b-settings' : `#start .cards [data-sheet=${id}]`); await page.waitForTimeout(200);
          if (tab) { await page.tap(`#sh-settings .tab[data-tab=${tab}]`); await page.waitForTimeout(150); }
        }
      }
    }
    await page.tap('#start .sh.show [data-shclose]'); await page.waitForTimeout(200);
  }
  await ctx.close();
}
check(!errs.length, 'no page errors', errs.join(' | '));
await browser.close();
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
