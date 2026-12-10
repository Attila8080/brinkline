import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror ' + e.message));
await page.addInitScript(() => {
  const pad = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  window.__pad = pad;
  navigator.getGamepads = () => [pad];
});
const press = async (i, ms = 80) => { await page.evaluate(i => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await page.waitForTimeout(ms); await page.evaluate(i => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await page.waitForTimeout(120); };
const stick = async (x, y, ms) => { await page.evaluate(([x, y]) => { window.__pad.axes[0] = x; window.__pad.axes[1] = y; }, [x, y]); await page.waitForTimeout(ms); await page.evaluate(() => { window.__pad.axes[0] = 0; window.__pad.axes[1] = 0; }); await page.waitForTimeout(100); };
await page.goto('file:///home/user/brinkline/dist/index.html');
await page.waitForTimeout(400);
await press(0); await page.waitForTimeout(200); // A on the Press A screen
await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).dispatchEvent('pointerdown'); await page.click('[data-dd=diff] button'); await page.locator('[data-dd=diff] li', { hasText: 'Normal' }).dispatchEvent('pointerdown'); await page.click('#b-go');
await page.waitForTimeout(500);
const s = () => page.evaluate(() => { const g = window.__game(); return { mode: g.mode, radial: g.radial && g.radial.title, hi: g.radial && g.radial.hi, sel: g.sel.size, selBld: g.selBld, blds: [...g.world.ents.values()].filter(e => e.type === 'bld' && e.owner === 0).map(e => e.kind), queue: [...g.world.ents.values()].filter(e => e.type === 'bld' && e.owner === 0).map(e => e.queue.length).join(), cam: [Math.round(g.cam.x), Math.round(g.cam.y)] }; });
console.log('started', await s());
await press(12); // dpad up: home base (selects base)
console.log('home', await s());
await press(0); // A on base at screen centre -> radial
console.log('A on base', await s());
await stick(0, -1, 150); await press(0); // up = Build
console.log('build menu', await s());
await stick(0.95, -0.3, 150); await press(0); // barracks (index 1 of 5 at 72deg)
console.log('built?', await s());
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/p1.png' });
// skip time so barracks finishes
await page.evaluate(() => { const g = window.__game(); for (let i = 0; i < 400; i++) g.tick(); });
await press(12); await press(0); // open base radial
await stick(0.95, -0.3, 150); await press(0); // Infantry
console.log('infantry menu', await s());
await stick(0, -1, 150); await press(0); await press(0); // rifle twice
console.log('queued', await s());
await press(1); await press(1); // back out
await press(4); // LB all units
console.log('LB', await s());
await stick(1, 0, 600); // pan right
await press(2); // X move
const o = await page.evaluate(() => { const g = window.__game(); return [...g.sel].map(i => g.world.get(i).order.t); });
console.log('X orders', o, await s());
await page.screenshot({ path: '/tmp/p2.png' });
await press(9); console.log('paused', await page.evaluate(() => window.__game().paused));
await page.screenshot({ path: '/tmp/p3.png' });
await press(1); console.log('B resumes', await page.evaluate(() => window.__game().paused));
console.log('errors', errs);
await browser.close();
