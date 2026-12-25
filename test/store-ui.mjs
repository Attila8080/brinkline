// The store and the locks, as a new player meets them: locked sides and powers can be seen but not picked, nothing can be bought,
// a finished mission opens a power, and the four original players have every side.
// Run: node build.mjs && node test/store-ui.mjs [folder for screenshots]
import { chromium } from 'playwright-core';
const out = process.argv[2]; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
for (const [name, w, h, touch] of [['phone', 390, 844, 1], ['phone-side', 844, 390, 1], ['tv', 1920, 1080, 0]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { window.__b = Array(17).fill(0); navigator.getGamepads = () => [{ connected: true, buttons: window.__b.map(v => ({ pressed: !!v, value: v })), axes: [0, 0, 0, 0] }]; });
  const press = async i => { await p.evaluate(i => { window.__b[i] = 1; }, i); await p.waitForTimeout(140); await p.evaluate(i => { window.__b[i] = 0; }, i); await p.waitForTimeout(140); };
  const screen = () => p.evaluate(() => document.querySelector('.overlay.show')?.id), focus = () => p.evaluate(() => document.querySelector('.overlay.show .mb.focus')?.id || '');
  const hit = s => (touch ? p.tap(s) : p.click(s)), shot = async k => { if (out) await p.screenshot({ path: `${out}/${name}-${k}.png` }); };
  // someone who played the Veil before the locks came: back to the US until it opens
  await p.addInitScript(() => { if (!localStorage.getItem('brinkline.side')) localStorage.setItem('brinkline.side', 'veil'); });
  await p.goto('file://' + process.cwd() + '/dist/index.html'); await p.evaluate(() => document.body.classList.remove('sheets-inline'));
  await p.waitForTimeout(300); await press(0); await p.waitForTimeout(200); await shot('menu');
  ok(await p.evaluate(() => { const r = document.querySelector('#b-store').getBoundingClientRect(); return r.width > 0 && document.documentElement.scrollWidth <= innerWidth; }), `${name}: the Store button is on the start screen`);
  ok(/United States/.test(await p.textContent('[data-dd=side] .v')), `${name}: a saved side that is now locked falls back to the US`);
  let at = ''; for (let i = 0; i < 12 && at !== 'b-store'; i++) { await press(13); at = await focus(); for (let r = 0; r < 3 && at !== 'b-store' && await p.evaluate(() => !!document.activeElement?.closest('.startmore')); r++) { await press(15); at = await focus(); } } // down to the boxes under START, then right to the Store ok(at === 'b-store', `${name}: the controller reaches the Store`);
  await press(0); ok(await screen() === 'store', `${name}: A opens it`); await p.waitForTimeout(300); await shot('store');
  const s = await p.evaluate(() => { const g = document.querySelector('#store'); return { packs: [...g.querySelectorAll('#store-list .pack')].map(e => e.querySelector('h3').textContent + '|' + e.querySelector('.pst').textContent), buttons: [...g.querySelectorAll('button')].map(e => e.id), tries: [...g.querySelectorAll('[data-camp]')].map(e => e.dataset.camp), text: g.textContent,
    cut: [...g.querySelectorAll('h3,p,b,button,.pst')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent), broken: [...g.querySelectorAll('img')].filter(i => !i.complete || !i.naturalWidth).length }; });
  ok(s.packs.length === 5 && /Ashen.*£1.49.*Coming soon/.test(s.packs[0]) && /Alien.*£2.99.*Arriving later/.test(s.packs[2]) && /China.*Included/.test(s.packs[4]), `${name}: the packs, their prices and states: ${s.packs.join(' / ')}`);
  ok(s.buttons.filter(b => b).join() === 'b-store-back,b-store-train' && s.tries.join() === 'ashen,android,veil' && !/terror/i.test(s.text), `${name}: nothing can be bought yet`); ok(!s.cut.length && !s.broken, `${name}: nothing cut off, every picture loads ${s.cut}`);
  if (out) { await p.evaluate(() => { const l = document.querySelector('#store .panel'); l.scrollTop = 1e5; }); await shot('store-end'); }
  let seen = []; await p.evaluate(() => { document.querySelector('#store .panel').scrollTop = 0; }); for (let i = 0; i < 12 && await focus() !== 'b-store-train'; i++) { await press(13); seen.push(await p.evaluate(() => Math.round(document.querySelector('#store .panel').scrollTop))); }
  ok(await focus() === 'b-store-train' && seen.every((v, i) => !i || v >= seen[i - 1]), `${name}: down scrolls through the packs to the last button ${seen}`);
  await press(1); ok(await screen() === 'start' && await focus() === 'b-store', `${name}: B goes back to the Store button`);
  // the side list: stepping passes over the locked ones, picking one leads to the store
  await hit('[data-sheet=commander]'); await press(15); ok(/China/.test(await p.textContent('[data-dd=side] .v')), `${name}: right steps to China`);
  await press(15); ok(/United States/.test(await p.textContent('[data-dd=side] .v')), `${name}: right again passes over the locked sides`);
  await hit('[data-dd=side] .ddb'); ok(await p.locator('[data-dd=side] li.locked').count() === 5, `${name}: five sides are listed with a lock`); await shot('sides');
  await hit('[data-dd=side] li[data-v=shards]'); ok(await screen() === 'store', `${name}: a locked side leads to the store`); await press(1);
  await hit('[data-sheet=commander]'); await hit('#row-powers .pwopen'); await shot('powers'); await hit('#b-pw-done');
  // a mission opens a power; a 4-way profile opens every side
  const again = async side => { // a new page with this side saved (written as the page starts: a write just before a reload can get lost on file://)
    await p.addInitScript(s => { localStorage.setItem('brinkline.unlocks', '{"us":["spy"]}'); localStorage.setItem('brinkline.core', '1'); localStorage.setItem('brinkline.side', s); }, side); await p.reload(); await p.waitForTimeout(300);
  };
  await again('veil');
  ok(/Veil/.test(await p.textContent('[data-dd=side] .v')) && await p.locator('#store-list .pst', { hasText: 'Open for you' }).count() === 3, `${name}: one of the four has every side ${await p.textContent('[data-dd=side] .v')} ${await p.locator('#store-list .pst').allTextContents()}`);
  await again('us'); await hit('#b-press').catch(() => {}); await p.evaluate(() => document.body.classList.remove('sheets-inline')); await p.waitForTimeout(200);
  await hit('[data-sheet=commander]'); await hit('#row-powers .pwopen'); ok(await p.locator('.pwr[data-power=spy]:not(.locked)').count() === 1 && await p.locator('.pwr.locked').count() === 7, `${name}: a mission's power is open`);
  ok(!errs.length, `${name}: no errors ${errs}`); await c.close();
}
await b.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
