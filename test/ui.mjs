import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
await page.goto('file:///home/user/brinkline/dist/index.html');
await page.waitForTimeout(500);
await page.screenshot({ path: '/tmp/s1-start.png' });
await page.tap('#b-press'); await page.waitForTimeout(150);
await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).dispatchEvent('pointerdown'); await page.click('[data-dd=diff] button'); await page.locator('[data-dd=diff] li', { hasText: 'Normal' }).dispatchEvent('pointerdown'); await page.tap('#b-go');
await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/s2-game.png' });
// tap own HQ to open radial
const hq = await page.evaluate(() => { const g = window.__game(); const h = g.world.get(g.pl.hq); return g.w2s(h.x, h.y); });
await page.touchscreen.tap(hq.x, hq.y);
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/s3-radial.png' });
// tap "Build" (item 0 at top)
const pos = await page.evaluate(() => [...document.querySelectorAll('.ri')].map(b => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: b.textContent }; }));
console.log('radial', JSON.stringify(pos.map(p => p.t)));
await page.touchscreen.tap(pos[0].x, pos[0].y);
await page.waitForTimeout(300);
const pos2 = await page.evaluate(() => [...document.querySelectorAll('.ri')].map(b => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: b.textContent, off: b.classList.contains('off') }; }));
console.log('build radial', JSON.stringify(pos2.map(p => p.t + (p.off ? '(off)' : ''))));
await page.screenshot({ path: '/tmp/s4-build.png' });
await page.touchscreen.tap(pos2[0].x, pos2[0].y); // supply pad
await page.waitForTimeout(400);
// select all and move to centre via tap
await page.tap('[data-a="selectAll"]');
const tgt = await page.evaluate(() => { const g = window.__game(); return g.w2s(g.cam.x + 250, g.cam.y - 60); });
await page.touchscreen.tap(tgt.x, tgt.y);
await page.waitForTimeout(3000);
const st = await page.evaluate(() => { const g = window.__game(); return { tick: g.world.tick, sel: g.sel.size, blds: [...g.world.ents.values()].filter(e => e.type === 'bld' && e.owner === 0).map(e => e.kind + (e.built ? '' : '*')), units: [...g.world.ents.values()].filter(e => e.type === 'unit' && e.owner === 0).map(u => u.order.t) }; });
console.log(JSON.stringify(st));
await page.screenshot({ path: '/tmp/s5-move.png' });
// speed up: run 2 minutes of sim quickly
await page.evaluate(() => { const g = window.__game(); for (let i = 0; i < 2400; i++) g.tick(); });
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/s6-later.png' });
// portrait + desktop sizes
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300); await page.screenshot({ path: '/tmp/s7-portrait.png' });
console.log('errors', errs);
await browser.close();
