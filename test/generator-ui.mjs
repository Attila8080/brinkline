// Power generator through the real build menu: build it, check the second one is refused, screenshots top-down + 3D.
// Run: npm run build && node test/generator-ui.mjs   (screenshots to /tmp/gen-*.png)
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', e => errs.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
await page.goto('file:///home/user/brinkline/dist/index.html');
await page.waitForTimeout(500);
await page.click('#b-press'); await page.waitForTimeout(150);
await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).click();
await page.click('[data-dd=diff] button'); await page.locator('[data-dd=diff] li', { hasText: 'Normal' }).click();
await page.click('#b-go'); await page.waitForTimeout(800);
const r = await page.evaluate(() => {
  const g = window.__game(), w = g.world, hq = w.get(g.pl.hq);
  g.pl.supply = 3000; g.pl.power = 0;
  const menu = g.buildRadial(hq, 0, null), it = menu.items.find(i => i.label === 'Power generator');
  const info = it.info, before = it.enabled();
  it.run();
  for (let i = 0; i < 20 * 34; i++) g.tick();
  const gen = [...w.ents.values()].find(e => e.kind === 'gen' && e.owner === g.me);
  const menu2 = g.buildRadial(hq, 1, null), it2 = menu2.items.find(i => i.label === 'Power generator');
  const p0 = g.pl.power; for (let i = 0; i < 20 * 10; i++) g.tick();
  g.selBld = gen.id; const sum = g.selectionSummary(); g.selBld = 0;
  g.lookAt(gen.x, gen.y); g.cam.zoom = 1.6; g.clampCam(); g.onChange();
  return { info, before, built: gen.built, second: it2.enabled(), reason: it2.reason(), sub: it2.sub, gain: +(g.pl.power - p0).toFixed(1), sum };
});
console.log(JSON.stringify(r, null, 1));
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/gen-top.png' });
await page.keyboard.press('v'); await page.waitForTimeout(400);
await page.screenshot({ path: '/tmp/gen-iso.png' });
console.log(errs.length ? errs.join('\n') : 'no page errors');
await browser.close();
