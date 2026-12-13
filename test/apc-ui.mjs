// Touch flow for the APC, crates and a Command-base breach on a phone-sized screen. Saves screenshots to /tmp/apc-*.png.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
await page.goto('file:///home/user/brinkline/dist/index.html');
await page.waitForTimeout(500);
await page.tap('#b-press'); await page.waitForTimeout(150);
await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).click(); await page.click('[data-dd=diff] button'); await page.locator('[data-dd=diff] li', { hasText: 'Normal' }).click(); await page.tap('#b-go');
await page.waitForTimeout(800);
// set up: an APC and three rifles near my base, crates beside them; the AI pauses
const ids = await page.evaluate(() => {
  const g = window.__game(); const w = g.world; const hq = w.get(g.pl.hq);
  const s = hq.x < w.map.w / 2 ? 1 : -1;
  const apc = w.spawnUnit('apc', 0, hq.x + s * 260, hq.y + 40); g.pl.pop += 2;
  const r = [0, 1, 2].map(i => { const u = w.spawnUnit(i === 2 ? 'engineer' : 'rifle', 0, hq.x + s * 170, hq.y - 60 + i * 34); g.pl.pop += 2; return u.id; });
  w.newEnt('crate', 'power', -1, hq.x + s * 360, hq.y - 70, 1, 10);
  w.newEnt('crate', 'vehicle', -1, hq.x + s * 380, hq.y + 110, 1, 16);
  g.lookAt(hq.x + s * 270, hq.y + 10); g.cam.zoom = 1.3; g.clampCam();
  g.sel = new Set(r); g.onChange();
  return { apc: apc.id, r };
});
const at = id => page.evaluate(id => { const g = window.__game(); const e = g.world.get(id); return g.w2s(e.x, e.y); }, id);
await page.waitForTimeout(200);
await page.screenshot({ path: '/tmp/apc-1-selected.png' });
let p = await at(ids.apc); await page.touchscreen.tap(p.x, p.y); // load
await page.evaluate(() => { const g = window.__game(); for (let i = 0; i < 100; i++) g.tick(); });
await page.waitForTimeout(200);
const st1 = await page.evaluate(id => { const g = window.__game(); const a = g.world.get(id); return { cargo: a.cargo.length, sel: g.sel.size }; }, ids.apc);
await page.screenshot({ path: '/tmp/apc-2-loaded.png' });
p = await at(ids.apc); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(400); // select the APC
const st2 = await page.evaluate(() => window.__game().selectionSummary());
p = await at(ids.apc); await page.touchscreen.tap(p.x, p.y); // tap again: unload
await page.evaluate(() => { const g = window.__game(); for (let i = 0; i < 6; i++) g.tick(); });
await page.waitForTimeout(200);
const st3 = await page.evaluate(id => window.__game().world.get(id).cargo.length, ids.apc);
await page.screenshot({ path: '/tmp/apc-3-unloaded.png' });
// enemy base breach
await page.evaluate(() => {
  const g = window.__game(); const w = g.world; const e = w.get(w.players[1].hq);
  for (const t of w.seen) t.fill(1);
  const en = w.spawnUnit('engineer', 0, e.x - 62, e.y); g.pl.pop += 1;
  g.issue({ t: 'attack', ids: [en.id], target: e.id });
  for (let i = 0; i < 12; i++) g.tick();
  g.lookAt(e.x, e.y); g.cam.zoom = 1.2; g.clampCam();
});
await page.waitForTimeout(300);
const st4 = await page.evaluate(() => { const g = window.__game(); const e = g.world.get(g.world.players[1].hq); return { breachBy: e.breachBy, toasts: g.toasts.map(t => t.text) }; });
await page.screenshot({ path: '/tmp/apc-4-breach.png' });
// iso view of the APC + crates
await page.evaluate(id => { const g = window.__game(); const a = g.world.get(id); g.lookAt(a.x + 60, a.y); }, ids.apc);
await page.keyboard.press('v'); await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/apc-5-iso.png' });
console.log(JSON.stringify({ st1, st2, st3, st4 }));
console.log('errors', errs);
await browser.close();
