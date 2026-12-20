// Battle effects cost: a big staged fight (24 v 24) in the 3D view; prints average / 95th-percentile frame time.
// Build first. Run: node test/battlefx-perf.mjs [path to dist/index.html]
import { chromium } from 'playwright-core';
const url = 'file://' + (process.argv[2] || '/home/user/brinkline/dist/index.html');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(url); if (process.argv[3]) await page.evaluate(([q, sh]) => localStorage.setItem('brinkline.battlefx', JSON.stringify({ shake: sh, quality: q })), [process.argv[3], process.argv[4] || 'full']); await page.reload(); await page.waitForTimeout(500);
await page.click('#b-press'); await page.waitForTimeout(150);
await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).click();
await page.click('[data-dd=map] button'); await page.locator('[data-dd=map] li', { hasText: 'Fault Line' }).first().click();
await page.click('#b-go'); await page.waitForTimeout(800);
await page.evaluate(() => {
  const g = window.__game(), w = g.world; w.ais = []; for (const a of (g.ais || [])) a.update = () => [];
  const cx = w.map.w / 2, cy = w.map.h / 2, kinds = ['tank', 'rocket', 'rifle', 'artillery', 'scout', 'tank'];
  for (let i = 0; i < 24; i++) { const k = kinds[i % kinds.length]; w.spawnUnit(k, 0, cx - 90 - (i % 4) * 30, cy - 140 + ((i / 4) | 0) * 50); w.spawnUnit(k, 1, cx + 90 + (i % 4) * 30, cy - 140 + ((i / 4) | 0) * 50); }
  g.lookAt(cx, cy); g.cam.zoom = 1.4; g.clampCam(); g.onChange();
});
await page.waitForTimeout(1500);
const r = await page.evaluate(() => new Promise(res => {
  const ts = []; let last = performance.now(); const end = last + 6000;
  const f = () => { const n = performance.now(); ts.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res({ frames: ts.length, avg: +(ts.reduce((a, b) => a + b, 0) / ts.length).toFixed(1), p95: +ts[Math.floor(ts.length * 0.95)].toFixed(1) }); } };
  requestAnimationFrame(f);
}));
console.log(JSON.stringify(r), await page.evaluate(() => [((window.__bt||0)/(window.__bn||1)).toFixed(2), window.__bp]), errs.length ? errs : '');
await browser.close();
