// Sniper on a phone-sized screen and on PC: Barracks menu (Sniper + Camouflage), camouflaged snipers, Aimed shot.
// Build first (npm run build). Saves screenshots to /tmp/sniper-*.png.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
async function open(phone) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push('pageerror ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
  await page.goto('file:///home/user/brinkline/dist/index.html');
  await page.waitForTimeout(500);
  if (phone) await page.tap('#b-press'); else await page.click('#b-press');
  await page.waitForTimeout(150);
  await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).click();
  if (phone) await page.tap('#b-go'); else await page.click('#b-go');
  await page.waitForTimeout(800);
  return page;
}
// my snipers on a ridge with Camouflage done, enemy infantry walking in
const setup = () => {
  const g = window.__game(); const w = g.world; const hq = w.get(g.pl.hq);
  const s = hq.x < w.map.w / 2 ? 1 : -1;
  g.pl.tier = 2; g.pl.camo = true; g.pl.supply = 2000; g.pl.power = 400;
  const brk = w.spawnBld('barracks', 0, hq.x + s * 40, hq.y + 110, hq.id, 1, true); hq.slots[1] = brk.id;
  const sn = [0, 1, 2].map(i => { const u = w.spawnUnit('sniper', 0, hq.x + s * 420, hq.y - 60 + i * 50); g.pl.pop += 2; return u; });
  const r = w.spawnUnit('rifle', 0, hq.x + s * 380, hq.y + 110); g.pl.pop += 2; // not camouflaged: shown for contrast
  w.ais = []; for (const a of (g.ais || [])) a.update = () => [];
  for (let i = 0; i < 80; i++) g.tick(); // keep still 4s: camouflage on
  g.lookAt(hq.x + s * 420, hq.y); g.cam.zoom = 1.6; g.clampCam();
  g.sel = new Set(sn.map(u => u.id)); g.onChange();
  return { brk: brk.id, sn: sn.map(u => u.id), s, x: hq.x, y: hq.y };
};
for (const phone of [true, false]) {
  const tag = phone ? 'phone' : 'pc';
  const page = await open(phone);
  const st = await page.evaluate(setup);
  await page.waitForTimeout(250);
  const camo = await page.evaluate(ids => ids.map(id => window.__game().world.camoActive(window.__game().world.get(id))), st.sn);
  await page.screenshot({ path: `/tmp/sniper-${tag}-1-camo.png` });
  // enemy rifles walk in; Aimed shot
  await page.evaluate(st => {
    const g = window.__game(); const w = g.world;
    for (let i = 0; i < 3; i++) { const e = w.spawnUnit('rifle', 1, st.x + st.s * 700, st.y - 40 + i * 40); e.order = { t: 'idle', x: e.x, y: e.y, target: 0 }; }
    g.issue({ t: 'ability', ids: st.sn });
    for (let i = 0; i < 3; i++) g.tick();
  }, st);
  await page.waitForTimeout(60);
  await page.screenshot({ path: `/tmp/sniper-${tag}-2-aimed.png` });
  // Barracks menu
  await page.evaluate(st => { const g = window.__game(); const b = g.world.get(st.brk); g.sel = new Set(); g.selBld = b.id; g.radial = g.trainRadial('barracks', b, null, b.x, b.y); g.radial.items.push(g.upgradeItem(b), g.sellItem(b, g.radial)); g.lookAt(b.x, b.y); g.cam.zoom = 1.3; g.clampCam(); }, st);
  await page.waitForTimeout(250);
  const items = await page.evaluate(() => window.__game().radial.items.map(i => `${i.label} [${i.sub}]`));
  await page.screenshot({ path: `/tmp/sniper-${tag}-3-barracks.png` });
  console.log(tag, JSON.stringify({ camo, items }));
  await page.context().close();
}
console.log('errors', errs);
await browser.close();
