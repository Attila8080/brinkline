// The Ashen on screen: units, traps, rigged crates, Mole, disguise and the Hauler's fuse, seen by their own side and by an enemy.
// Run: node build.mjs && node test/ashen-ui.mjs [folder for screenshots]
import { chromium } from 'playwright-core';
const out = process.argv[2]; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const errs = [];
for (const view of ['iso', 'top']) for (const side of ['ashen', 'us']) {
  const c = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(s => { localStorage.setItem('brinkline.core', '1'); localStorage.setItem('brinkline.side', s); localStorage.setItem('brinkline.aiside', s === 'us' ? 'ashen' : 'us'); }, side);
  await p.goto('file://' + process.cwd() + '/dist/index.html?view=' + view); await p.waitForTimeout(300); await p.click('#b-press'); await p.waitForTimeout(200);
  if (out && view === 'iso' && side === 'ashen') await p.screenshot({ path: `${out}/menu.png` });
  await p.click('[data-dd=diff] button'); await p.locator('[data-dd=diff] li').first().click();
  await p.click('#b-go'); await p.waitForTimeout(900);
  const shot = async n => { if (out) { await p.waitForTimeout(350); await p.screenshot({ path: `${out}/${side}-${view}-${n}.png` }); } };
  const s = await p.evaluate(side => {
    const g = window.__game(), w = g.world, hq = w.get(g.pl.hq); g.ai = []; g.ais = [];
    g.pl.supply = 3000; g.pl.power = 900; g.pl.tier = 3;
    // open ground near the middle of the map
    const m = w.map; let X = m.w / 2, Y = m.h / 2, best = -1;
    for (let x = 700; x < m.w - 700; x += 60) for (let y = 450; y < m.h - 450; y += 60) {
      let free = 1e9; for (const e of w.ents.values()) if (e.type !== 'unit') free = Math.min(free, Math.hypot(e.x - x, e.y - y)); let open = 0;
      for (let a = -300; a <= 300; a += 100) for (let q = -200; q <= 200; q += 100) if (w.grid.lineClear(x, y, x + a, y + q, false)) open++;
      const sc = open * 100 + Math.min(free, 380); if (sc > best) { best = sc; X = x; Y = y; }
    }
    const A = side === 'ashen' ? 0 : 1, ids = {}; let i = 0;
    for (const k of ['raider', 'tube', 'rigger', 'saboteur', 'coyote', 'mole', 'rattler', 'flak', 'crow', 'drumfire', 'hauler']) { const u = w.spawnUnit(k, A, X - 280 + (i % 4) * 160, Y - 170 + Math.floor(i / 4) * 150); u.fx = 0.8; u.fy = 0.6; ids[k] = u.id; i++; }
    const E = w.spawnUnit('rifle', 1 - A, X - 330, Y - 60); E.dmgOff = 1;
    g.lookAt(X, Y); g.cam.zoom = 1.25; g.clampCam();
    return { X, Y, ids, E: E.id, side: g.pl.side, me: g.me };
  }, side);
  ok(s.side === side, `${view}: playing ${side}`);
  await shot('units');
  const r = await p.evaluate(({ X, Y, ids, side, E }) => {
    const g = window.__game(), w = g.world, res = {}, U = k => w.get(ids[k]);
    for (const k of ['raider', 'tube', 'coyote', 'flak', 'rattler', 'crow', 'drumfire', 'hauler']) w.ents.delete(ids[k]);
    w.ents.delete(E);
    const A = U('rigger').owner, near = w.spawnUnit(side === 'us' ? 'scout' : 'rifle', side === 'us' ? 0 : 1, X + 200, Y + 10); near.holdFire = 1;
    Object.assign(U('rigger'), { x: X - 200, y: Y }); w.setTrap(U('rigger'), false);
    for (const t of w.traps) t.spot = 0;
    const cr = w.spawnCrate ? (w.spawnCrate(), [...w.ents.values()].filter(e => e.type === 'crate').pop()) : null; if (cr) { cr.x = X - 40; cr.y = Y - 60; cr.kind = 'crate'; cr.rig = A; cr.spot = 0; }
    w.traps.push({ id: 90, owner: A, x: X + 80, y: Y + 60, mast: 0, spot: 1 << w.teams[1 - A] });
    Object.assign(U('mole'), { x: X + 60, y: Y - 120, moveT: 999, spot: 1 << w.teams[1 - A] }); Object.assign(U('saboteur'), { x: X - 110, y: Y + 90, revealT: 0 });
    w.fuses.push({ owner: A, x: X + 330, y: Y - 40, at: w.tick + 70 });
    const sab = U('saboteur');
    res.fooled = g.fooledBy(sab); res.traps = w.traps.length; g.sel = new Set(side === 'ashen' ? [ids.rigger] : []); g.toasts = []; g.inspect(sab); res.toast = g.toasts.map(t => t.text).join();
    g.toasts = []; g.world.tickHold = 1; return res;
  }, { ...s, side });
  ok(r.fooled === (side === 'us'), `${view} ${side}: the disguise ${side === 'us' ? 'fools the enemy' : 'does not fool its own side'} (${r.toast})`);
  await shot('hidden');
  if (side === 'ashen') {
    const m = await p.evaluate(ids => { const g = window.__game(), hq = g.world.get(g.pl.hq); g.lookAt(hq.x, hq.y); g.radial = g.buildRadial(hq, hq.slots.indexOf(0), null); g.onChange(); return g.radial.items.map(i => i.label + ' ' + i.sub); }, s.ids);
    ok(m.some(t => /Barracks.*120/.test(t)), `${view}: cheaper buildings on the menu: ${m.join(' | ')}`); await shot('build');
    const t = await p.evaluate(() => { const g = window.__game(), hq = g.world.get(g.pl.hq); const u = g.trainRadial('garage', null, null, hq.x, hq.y); g.radial = u; g.onChange(); return u.items.map(i => i.label); });
    ok(t.includes('Mole') && t.includes('Rattler'), `${view}: garage menu ${t}`); await shot('train');
  }
  await p.waitForTimeout(500); await c.close();
}
ok(!errs.length, `no page errors ${[...new Set(errs)].slice(0, 4).join(' | ')}`);
await b.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
