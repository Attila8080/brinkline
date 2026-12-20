// Battle effects preview: a staged fight (tanks, rockets, rifles, a gunship, a building) in the 3D view.
// Build first (npm run build). Run: node test/battlefx-ui.mjs [tag] [frames]  -> /tmp/bfx-<tag>-NN.jpg
import { chromium } from 'playwright-core';
const tag = process.argv[2] || 'now', frames = +(process.argv[3] || 24);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', e => errs.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
await page.goto('file:///home/user/brinkline/dist/index.html');
await page.waitForTimeout(500);
await page.click('#b-press'); await page.waitForTimeout(150);
await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).click();
await page.click('[data-dd=map] button'); await page.locator('[data-dd=map] li', { hasText: 'Fault Line' }).first().click();
await page.click('#b-go'); await page.waitForTimeout(800);
await page.evaluate(() => {
  const g = window.__game(), w = g.world, hq = w.get(g.pl.hq);
  w.ais = []; for (const a of (g.ais || [])) a.update = () => [];
  const s = hq.x < w.map.w / 2 ? 1 : -1, cx = w.map.w / 2, cy = w.map.h / 2;
  window.__fight = { cx, cy };
  const mine = [['tank', -60, -60], ['tank', -60, 0], ['tank', -60, 60], ['rocket', -110, -30], ['rocket', -110, 30], ['rifle', -100, 90], ['artillery', -170, 0]];
  const theirs = [['tank', 60, -50], ['tank', 60, 10], ['scout', 70, 70], ['rifle', 90, -100], ['rifle', 100, 100], ['gunship', 40, -10]];
  for (const [k, dx, dy] of mine) w.spawnUnit(k, 0, cx + s * dx, cy + dy);
  for (const [k, dx, dy] of theirs) w.spawnUnit(k, 1, cx + s * dx, cy + dy);
  const b = w.spawnBld('barracks', 1, cx + s * 170, cy - 20, 0, 0, true); b.hp = 60;
  g.lookAt(cx + s * 20, cy); g.cam.zoom = 2.2; g.clampCam(); g.onChange();
});
if (process.env.TOP) { await page.keyboard.press('v'); }
await page.waitForTimeout(1200);
for (let i = 0; i < frames; i++) {
  await page.screenshot({ path: `/tmp/bfx-${tag}-${String(i).padStart(2, '0')}.jpg`, quality: 80 });
  await page.waitForTimeout(150);
}
console.log(errs.length ? errs.join('\n') : 'no page errors');
await browser.close();
