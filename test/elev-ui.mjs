// Elevated maps through the real start menu: Terrain = Elevated, pick a map, the match is forced to iso and the
// view toggle stays locked; then the player's own top-down view comes back. Screenshots to /tmp/elev-*.png.
// Run: npm run build && node test/elev-ui.mjs [map-id]
import { chromium } from 'playwright-core';
const MAP = process.argv[2] || 'mesa-divide';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', e => errs.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
await page.goto('file:///home/user/brinkline/dist/index.html?view=top');
await page.waitForTimeout(500);
await page.click('#b-press'); await page.waitForTimeout(150);
await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).click();
const players = await page.evaluate(id => ({ 'mesa-divide': 2, highmoor: 2, overwatch: 2, 'three-buttes': 3, 'three-hills': 3, 'crater-rim': 3 })[id] || 4, MAP);
await page.click('[data-dd=players] button'); await page.locator('[data-dd=players] li').nth(players - 2).click();
await page.click('[data-dd=terrain] button'); await page.locator('[data-dd=terrain] li', { hasText: 'Elevated' }).click();
const opts = await page.evaluate(() => [...document.querySelectorAll('[data-dd=map] li')].map(l => l.textContent));
console.log('map options:', opts.join(' | '));
await page.click('[data-dd=map] button');
await page.locator('[data-dd=map] li').filter({ hasText: await page.evaluate(id => ({ 'mesa-divide': 'Mesa Divide', highmoor: 'Highmoor', overwatch: 'Overwatch', 'three-buttes': 'Three Buttes', 'three-hills': 'Three Hills', 'crater-rim': 'Crater Rim', tableland: 'Tableland', 'terrace-fields': 'Terrace Fields', 'the-spires': 'The Spires' })[id], MAP) }).click();
const sub = await page.textContent('#go-sub'); console.log('start line:', sub);
await page.click('#b-go'); await page.waitForTimeout(800);
const st = await page.evaluate(() => ({ map: window.__game().world.map.id, iso: window.__view.iso, lock: window.__view.isoLock }));
console.log('in match:', JSON.stringify(st));
await page.keyboard.press('v'); await page.waitForTimeout(200);
console.log('after V:', JSON.stringify(await page.evaluate(() => ({ iso: window.__view.iso, toast: window.__game().toasts.map(t => t.text).slice(-1)[0] }))));
// a fight: tanks on high ground over tanks below, plus the AI's own base
const shots = await page.evaluate(() => {
  const g = window.__game(), w = g.world, G = w.grid, out = [];
  const hq = w.get(g.pl.hq);
  // find a high cell and a low cell next to a cliff near the middle
  let best = null;
  for (let i = 0; i < G.hgt.length; i++) { if (G.hgt[i] !== 16 || G.blocked[i]) continue; const x = (i % G.cols) * 50 + 25, y = Math.floor(i / G.cols) * 50 + 25; const d = (x - w.map.w / 2) ** 2 + (y - w.map.h / 2) ** 2; if (!best || d < best.d) best = { x, y, d }; }
  out.push({ hq: { x: hq.x, y: hq.y }, high: best });
  return out;
});
console.log(JSON.stringify(shots));
const look = async (x, y, z, name, setup) => {
  await page.evaluate(([x, y, z, s]) => { const g = window.__game(); if (s) (new Function('g', s))(g); g.lookAt(x, y); g.cam.zoom = z; g.clampCam(); }, [x, y, z, setup || '']);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/tmp/elev-${name}.png` });
};
const { hq, high } = shots[0];
await look(hq.x, hq.y, 1.0, MAP + '-base');
await look(high.x, high.y, 0.9, MAP + '-mid', `const w=g.world;for(let k=0;k<4;k++){w.spawnUnit('tank',0,${high.x}+k*30-45,${high.y});w.spawnUnit('rifle',0,${high.x}+k*30-45,${high.y}+40);}`);
await look(w2(), 0, 0.35, MAP + '-overview');
function w2() { return 0; }
await page.evaluate(() => { const g = window.__game(); g.lookAt(g.world.map.w / 2, g.world.map.h / 2); g.cam.zoom = 0.4; g.clampCam(); });
await page.waitForTimeout(400); await page.screenshot({ path: `/tmp/elev-${MAP}-overview.png` });
// leave: the saved top-down view comes back
await page.evaluate(() => document.querySelector('#b-quit')?.click());
await page.waitForTimeout(300);
console.log('after leaving:', JSON.stringify(await page.evaluate(() => ({ iso: window.__view.iso, lock: window.__view.isoLock }))));
console.log(errs.length ? errs.join('\n') : 'no page errors');
await browser.close();
