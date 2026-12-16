import { chromium, devices } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
const cdp = await ctx.newCDPSession(page);
const swipe = async (x, y0, y1) => {
  const n = 10;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= n; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + (y1 - y0) * i / n }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(400);
};
const sc = () => page.evaluate(() => { const p = document.querySelector('.overlay.show .panel'); const u = document.querySelector('.dd.open ul'); return { panel: p && Math.round(p.scrollTop), overlay: Math.round(document.querySelector('.overlay.show')?.scrollTop), list: u ? Math.round(u.scrollTop) + '/' + (u.scrollHeight - u.clientHeight) : null, music: document.querySelector('[data-dd=music] .v')?.textContent }; });
await page.goto('file:///home/user/brinkline/dist/index.html'); await page.waitForTimeout(400);
await page.tap('#b-press'); await page.waitForTimeout(300); await page.tap('#b-settings'); await page.waitForTimeout(200);
await page.evaluate(() => { window.__tl = []; document.addEventListener('touchmove', e => window.__tl.push((e.target.className||e.target.tagName) + ':' + e.defaultPrevented + ':' + e.cancelable), { passive: true }); });
console.log('vp', page.viewportSize(), 'start', await sc());
await swipe(600, 280, 40); console.log('after swipe up on start (over Sound group)', await sc(), await page.evaluate(() => window.__tl.slice(0, 3)));
await page.tap('[data-dd=music] button'); await page.waitForTimeout(200); console.log('music opened', await sc());
const box = await page.locator('.dd.open ul').boundingBox(); console.log('list box', box);
await swipe(box.x + 40, Math.min(box.y + box.height, 320) - 10, box.y + 10); console.log('after swiping list (no pick?)', await sc(), await page.evaluate(() => window.__tl.slice(-2)));
await page.locator('[data-dd=music] li', { hasText: '40%' }).tap(); await page.waitForTimeout(200); console.log('tapped 40%', await sc());
// pause menu
await page.evaluate(() => document.querySelector('[data-dd=mode] button') && 0);
await swipe(300, 60, 300);
await page.tap('#b-go'); await page.waitForTimeout(600);
await page.tap('#btn-pause'); await page.waitForTimeout(400);
console.log('pause', await sc());
await swipe(420, 280, 40); console.log('pause after swipe', await sc());
await page.screenshot({ path: '/tmp/ts-pause.png' });
console.log('errs', errs); await browser.close();
