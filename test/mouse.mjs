import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('file:///home/user/brinkline/dist/index.html'); await page.waitForTimeout(300);
await page.click('#b-press'); await page.waitForTimeout(150);
await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Sandbox' }).dispatchEvent('pointerdown'); await page.click('#b-go'); await page.waitForTimeout(300);
const g = (f) => page.evaluate(f);
const hq = await g(() => { const g = window.__game(); const h = g.world.get(g.pl.hq); return g.w2s(h.x, h.y); });
await page.mouse.click(hq.x, hq.y); await page.waitForTimeout(150);
await page.keyboard.press('1'); await page.keyboard.press('3'); // Build -> Garage
await page.waitForTimeout(150);
await g(() => { const g = window.__game(); for (let i = 0; i < 400; i++) g.tick(); });
await page.keyboard.press('h'); await page.mouse.click(640, 360);
await page.keyboard.press('5'); // tech up
await g(() => { const g = window.__game(); for (let i = 0; i < 700; i++) g.tick(); });
await page.mouse.click(640, 360); await page.keyboard.press('3'); await page.keyboard.press('2'); await page.keyboard.press('2'); // vehicles -> tank x2
await g(() => { const g = window.__game(); for (let i = 0; i < 600; i++) g.tick(); });
await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
await page.mouse.move(100, 100); await page.mouse.down(); await page.mouse.move(1200, 650, { steps: 5 }); await page.mouse.up();
const sel = await g(() => { const g = window.__game(); return [...g.sel].map(i => g.world.get(i).kind); });
console.log(await g(() => { const g = window.__game(); return { units: g.ownUnits().map(u => u.kind + '@' + Math.round(g.w2s(u.x,u.y).x)+','+Math.round(g.w2s(u.x,u.y).y)), radial: !!g.radial, q: [...g.world.ents.values()].filter(e=>e.type==='bld'&&e.owner===0).map(e=>e.kind+':'+e.queue.join('/')) }; }));
console.log('box sel', sel, 'tier', await g(() => window.__game().pl.tier));
await page.mouse.click(1100, 300, { button: 'right' });
await page.keyboard.press('f');
await g(() => { const g = window.__game(); for (let i = 0; i < 20; i++) g.tick(); });
await page.waitForTimeout(200);
await page.screenshot({ path: '/tmp/m1.png' });
console.log('orders', await g(() => { const g = window.__game(); return [...g.sel].map(i => g.world.get(i).order.t + ':' + g.world.get(i).buffT); }));
console.log('errors', errs); await browser.close();
