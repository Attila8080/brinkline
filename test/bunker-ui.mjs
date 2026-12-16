// Wooden bunkers through the real controls: touch on a phone (APC menu > Build bunker > tap the spot, then infantry in),
// a controller-style pass (A on the APC, A on the menu, X to build), and the 3D view. Screenshots to /tmp/bunker-*.png.
// Run: npm run build && node test/bunker-ui.mjs
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const out = {};
async function start(ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push('pageerror ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
  await page.goto('file:///home/user/brinkline/dist/index.html');
  await page.waitForTimeout(500);
  if (ctxOpts.hasTouch) await page.tap('#b-press'); else await page.click('#b-press');
  await page.waitForTimeout(150);
  await page.click('[data-dd=mode] button'); await page.locator('[data-dd=mode] li', { hasText: 'Vs AI' }).click();
  await page.click('[data-dd=diff] button'); await page.locator('[data-dd=diff] li', { hasText: 'Normal' }).click();
  if (ctxOpts.hasTouch) await page.tap('#b-go'); else await page.click('#b-go');
  await page.waitForTimeout(800);
  return page;
}
const ticks = (page, n) => page.evaluate(n => { const g = window.__game(); for (let i = 0; i < n; i++) g.tick(); }, n);
const setup = page => page.evaluate(() => {
  const g = window.__game(); const w = g.world; const hq = w.get(g.pl.hq);
  const s = hq.x < w.map.w / 2 ? 1 : -1;
  g.pl.supply = 2000;
  const apc = w.spawnUnit('apc', 0, hq.x + s * 300, hq.y + 60); g.pl.pop += 2;
  const r = ['rifle', 'rocket', 'sniper'].map((k, i) => { const u = w.spawnUnit(k, 0, hq.x + s * 220, hq.y - 80 + i * 34); g.pl.pop += 2; return u.id; });
  g.lookAt(hq.x + s * 380, hq.y + 10); g.cam.zoom = 1.3; g.clampCam();
  g.sel = new Set([apc.id]); g.onChange();
  let spot = null; // open ground ahead of the base with room for two more below it
  for (let d = 420; d < 900 && !spot; d += 25) for (const dy of [20, -60, 100, -140]) { const x = hq.x + s * d, y = hq.y + dy; if (!w.bunkerBlock(0, x, y) && !w.bunkerBlock(0, x, y + 140) && !w.bunkerBlock(0, x, y + 280)) { spot = { x, y }; break; } }
  g.lookAt(apc.x + s * 60, apc.y); g.clampCam();
  return { apc: apc.id, r, s, spot };
});
const scr = (page, x, y) => page.evaluate(([x, y]) => window.__game().w2s(x, y), [x, y]);
const at = (page, id) => page.evaluate(id => { const g = window.__game(); const e = g.world.get(id); return g.w2s(e.x, e.y); }, id);

// ---------- phone, touch ----------
{
  const page = await start({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const ids = await setup(page);
  await page.waitForTimeout(200);
  let p = await at(page, ids.apc); await page.touchscreen.tap(p.x, p.y); // APC already selected: its menu
  await page.waitForTimeout(250);
  out.phoneMenu = await page.evaluate(([id, px, py]) => { const g = window.__game(); const r = g.radial; const w = g.s2w(px, py); const a = g.world.get(id); return r ? r.items.map(i => i.label + ' ' + (i.sub || '')) : { at: g.entityAt(w.x, w.y, 26)?.kind, w, a: [a.x, a.y], sel: [...g.sel], view: g.view, tm: !!g.targetMode }; }, [ids.apc, p.x, p.y]);
  await page.screenshot({ path: '/tmp/bunker-1-apc-menu.png' });
  if (!out.phoneMenu.length) { console.log(JSON.stringify(out, null, 1)); process.exit(1); }
  await page.evaluate(() => { const g = window.__game(); g.radial.hi = 1; g.radialConfirm(); }); // Build bunker (tapping the item does the same)
  await page.evaluate(sp => { const g = window.__game(); g.lookAt(sp.x, sp.y); g.clampCam(); }, ids.spot);
  p = await scr(page, ids.spot.x, ids.spot.y); await page.touchscreen.tap(p.x, p.y);
  out.phoneOrder = await page.evaluate(id => { const g = window.__game(); const a = g.world.get(id); return { order: a.order.t, tm: !!g.targetMode, toasts: g.toasts.map(t => t.text) }; }, ids.apc);
  await ticks(page, 20 * 4);
  await page.waitForTimeout(150);
  await page.screenshot({ path: '/tmp/bunker-2-building.png' });
  await ticks(page, 20 * 13);
  out.phoneBuilt = await page.evaluate(() => { const w = window.__game().world; return [...w.ents.values()].filter(e => e.kind === 'bunker').map(b => ({ built: b.built, owner: b.owner })); });
  // infantry in: select them, tap the bunker
  const bid = await page.evaluate(() => [...window.__game().world.ents.values()].find(e => e.kind === 'bunker')?.id);
  if (!bid) { console.log(JSON.stringify(out)); process.exit(1); }
  await page.evaluate(([r, id]) => { const g = window.__game(); const b = g.world.get(id); g.sel = new Set(r); g.lookAt(b.x, b.y); g.clampCam(); g.onChange(); }, [ids.r, bid]);
  p = await at(page, bid); await page.touchscreen.tap(p.x, p.y);
  await ticks(page, 20 * 8);
  out.phoneInside = await page.evaluate(id => { const g = window.__game(); return { inside: g.world.occupants(g.world.get(id)).length, summary: (g.selBld = id, g.selectionSummary()) }; }, bid);
  // an enemy squad walks up
  await page.evaluate(id => {
    const g = window.__game(); const w = g.world; const b = w.get(id);
    const s = b.x < w.map.w / 2 ? 1 : -1;
    for (let i = 0; i < 3; i++) w.spawnUnit('rifle', 1, b.x + s * 175, b.y - 40 + i * 40);
    g.selBld = 0; g.sel.clear(); g.lookAt(b.x + s * 60, b.y); g.onChange();
  }, bid);
  await ticks(page, 20 * 3);
  await page.waitForTimeout(150);
  await page.screenshot({ path: '/tmp/bunker-3-garrison-fight.png' });
  await page.evaluate(id => { const g = window.__game(); const b = g.world.get(id); g.lookAt(b.x, b.y); g.clampCam(); }, bid);
  p = await at(page, bid); await page.touchscreen.tap(p.x, p.y); // select the bunker: its menu
  await page.waitForTimeout(250);
  out.bunkerMenu = await page.evaluate(() => { const r = window.__game().radial; return r && r.items.map(i => i.label + ' ' + (i.sub || '')); });
  await page.screenshot({ path: '/tmp/bunker-4-bunker-menu.png' });
  await page.close();
}

// ---------- PC, controller-style actions (the same Actions the pad sends: A = pick, X = command) ----------
{
  const page = await start({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  const ids = await setup(page);
  const res = await page.evaluate(ids => {
    const g = window.__game(); g.mode = 'gamepad';
    const a = g.world.get(ids.apc);
    g.act({ a: 'pick', x: a.x, y: a.y }); // A on the selected APC: its menu
    const menu = g.radial && g.radial.title;
    g.act({ a: 'radialDir', dx: 1, dy: 0.2 }); g.act({ a: 'radialConfirm' }); // stick to Build bunker, A
    const aiming = !!(g.targetMode && g.targetMode.bunker);
    g.lookAt(ids.spot.x, ids.spot.y);
    return { menu, aiming };
  }, ids);
  await page.waitForTimeout(200);
  await page.screenshot({ path: '/tmp/bunker-5-pc-aim.png' }); // the yellow footprint under the cursor
  const res2 = await page.evaluate(ids => {
    const g = window.__game();
    g.act({ a: 'command', x: ids.spot.x, y: ids.spot.y }); // X: build here
    for (let i = 0; i < 20 * 18; i++) g.tick();
    const b = [...g.world.ents.values()].find(e => e.kind === 'bunker');
    g.sel = new Set(ids.r);
    g.act({ a: 'command', x: b.x, y: b.y }); // X on the bunker with infantry selected: in
    for (let i = 0; i < 20 * 8; i++) g.tick();
    // a 2nd and 3rd bunker, then a 4th is refused
    const a = g.world.get(ids.apc);
    for (const dy of [140, 280]) { g.sel = new Set([a.id]); g.act({ a: "pick", x: a.x, y: a.y }); if (!g.radial) return { dbg: [a.x, a.y, a.hp, g.sel.size, g.selBld, g.entityAt(a.x, a.y, 34)?.kind, g.toasts.map(t => t.text)] }; g.radial.hi = 1; g.radialConfirm(); g.act({ a: 'command', x: b.x, y: b.y + dy }); for (let i = 0; i < 20 * 8; i++) g.tick(); }
    g.sel = new Set([a.id]); g.act({ a: 'pick', x: a.x, y: a.y });
    const fourth = { enabled: g.radial.items[1].enabled(), reason: g.radial.items[1].reason() };
    g.closeRadial(); g.sel.clear();
    g.lookAt(b.x, b.y + 140); g.cam.zoom = 1.1; g.clampCam(); g.onChange();
    return { bunkers: [...g.world.ents.values()].filter(e => e.kind === 'bunker').length, inside: g.world.occupants(b).length, fourth };
  }, ids);
  await page.waitForTimeout(200);
  await page.screenshot({ path: '/tmp/bunker-6-pc-three.png' });
  await page.keyboard.press('v'); await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/bunker-7-pc-iso.png' });
  out.pc = { ...res, ...res2 };
  await page.close();
}
console.log(JSON.stringify(out, null, 1));
console.log('errors', errs);
await browser.close();
