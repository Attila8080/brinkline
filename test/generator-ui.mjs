// Power generator through the real build menu: build it, check the second one costs 100 more, then a full base of eight and the Scout on the Command base wheel; screenshots top-down + 3D.
// Run: npm run build && node test/generator-ui.mjs   (screenshots to /tmp/gen-*.png)
import { chromium } from './browser.mjs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', e => errs.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
await page.goto('file:///home/user/brinkline/dist/index.html');
await page.waitForTimeout(500);
await page.click('#b-press'); await page.waitForTimeout(150);
await page.click('[data-mode=ai]');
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
if (r.second !== true || !r.sub.includes('450')) errs.push('second generator: ' + r.sub + ' ' + r.reason);
// a full base on a computer, and the Command base wheel on a phone and on a TV
const full = p => p.evaluate(() => {
  const g = window.__game(), w = g.world, hq = w.get(g.pl.hq); g.pl.supply = 9000; g.pl.power = 900; g.pl.tier = 3;
  ['pad', 'barracks', 'garage', 'gen', 'turret', 'airpad', 'gen', 'super'].forEach(k => { const slot = hq.slots.indexOf(0); if (slot >= 0) { g.issue({ t: 'build', base: hq.id, slot, kind: k }); for (let i = 0; i < 4; i++) g.tick(); } });
  for (let i = 0; i < 20 * 62; i++) g.tick();
  g.lookAt(hq.x, hq.y); g.cam.zoom = Math.min(1, innerWidth / 1100); g.clampCam(); g.onChange(); return hq.slots.filter(x => x).length;
});
const wheel = p => p.evaluate(() => {
  const g = window.__game(), hq = g.world.get(g.pl.hq); g.radial = g.baseRadial(hq); const it = g.radial.items.find(i => i.label === 'Scout'), can = it.enabled(); it.run(); g.tick(); g.tick(); g.tick(); g.tick(); g.onChange();
  return { can, queue: hq.queue.join(), labels: g.radial.items.map(i => i.label).join(', ') };
});
const n = await full(page); if (n !== 8) errs.push('slots filled: ' + n);
await page.waitForTimeout(500); await page.screenshot({ path: '/tmp/base8-iso.png' }); await page.keyboard.press('v'); await page.waitForTimeout(500); await page.screenshot({ path: '/tmp/base8-top.png' });
for (const [name, viewport, hasTouch] of [['phone', { width: 844, height: 390 }, true], ['tv', { width: 1920, height: 1080 }, false]]) {
  const p = await (await browser.newContext({ viewport, hasTouch })).newPage(); p.on('pageerror', e => errs.push(name + ' ' + e.message));
  await p.goto(page.url()); await p.waitForTimeout(500); await p.click('#b-press'); await p.waitForTimeout(150); await p.click('[data-mode=ai]'); await p.click('#b-go'); await p.waitForTimeout(800);
  const x = await wheel(p); console.log(name, JSON.stringify(x)); if (!x.can || x.queue !== 'scout') errs.push(name + ': no Scout from the Command base');
  await p.waitForTimeout(400); await p.screenshot({ path: `/tmp/base-wheel-${name}.png` });
}
console.log(errs.length ? errs.join('\n') : 'no page errors');
await browser.close(); process.exitCode = errs.length ? 1 : 0;
