// The Recast on screen: every unit, falling to pieces and coming back, the Relay's circle, a vehicle taken over, in both
// views, played as the Recast and against them. Also the side picker, the train menu and the unit guide tab.
// Run: node build.mjs && node test/android-ui.mjs [folder for screenshots]
import { chromium } from 'playwright-core';
import { createServer } from 'http';
import { readFileSync } from 'fs';
const MIME = { html: 'text/html', js: 'text/javascript', webp: 'image/webp', png: 'image/png', m4a: 'audio/mp4' };
const srv = createServer((q, r) => { const f = decodeURIComponent(q.url.split('?')[0]); try { const d = readFileSync('dist' + f); r.setHeader('content-type', MIME[f.split('.').pop()] || 'application/octet-stream'); r.end(d); } catch { r.statusCode = 404; r.end(); } }).listen(0);
const base = `http://127.0.0.1:${srv.address().port}/index.html`;
const out = process.argv[2]; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const errs = [];
for (const [view, side] of [['iso', 'android'], ['iso', 'us'], ['top', 'android']]) {
  const art = new Set(), lost = new Set();
  const c = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage();
  p.on('pageerror', e => errs.push(e.message)); p.on('response', r => { if (r.status() === 404) lost.add(r.url().split('/').slice(3).join('/')); const m = /(?:art|mesh)\/(an|veil|elders|shards|ash)_/.exec(r.url()); if (m) art.add(m[1]); });
  await p.addInitScript(s => { localStorage.setItem('brinkline.core', '1'); localStorage.setItem('brinkline.side', s); localStorage.setItem('brinkline.aiside', s === 'us' ? 'android' : 'us'); localStorage.setItem('brinkline.weather', 'off'); }, side);
  await p.goto(base + '?view=' + view); await p.waitForTimeout(300); await p.click('#b-press'); await p.waitForTimeout(200);
  if (view === 'iso' && side === 'android') { const t = await p.textContent('[data-dd=side] button'); ok(/Recast/.test(t), `side picker: ${t.trim()}`); if (out) await p.screenshot({ path: `${out}/menu.png` }); }
  await p.click('[data-dd=diff] button'); await p.locator('[data-dd=diff] li').first().click();
  await p.click('#b-go'); await p.waitForTimeout(1500);
  const shot = async (n, wait = 350) => { if (out) { await p.waitForTimeout(wait); await p.screenshot({ path: `${out}/${side}-${view}-${n}.png` }); } };
  const s = await p.evaluate(side => {
    const g = window.__game(), w = g.world; g.ai = []; g.ais = [];
    for (const e of [...w.ents.values()]) if (e.type === 'unit') w.removeEnt(e, false); else if (e.type === 'bld') e.cd = 1e6; // only the units below, and no base guns joining in
    g.pl.supply = 3000; g.pl.power = 900; g.pl.tier = 3;
    const m = w.map; let X = m.w / 2, Y = m.h / 2, best = -1;
    for (let x = 700; x < m.w - 700; x += 60) for (let y = 450; y < m.h - 450; y += 60) {
      let free = 1e9; for (const e of w.ents.values()) if (e.type !== 'unit') free = Math.min(free, Math.hypot(e.x - x, e.y - y)); let open = 0;
      for (let a = -300; a <= 300; a += 100) for (let q = -200; q <= 200; q += 100) if (w.grid.lineClear(x, y, x + a, y + q, false)) open++;
      const sc = open * 100 + Math.min(free, 380); if (sc > best) { best = sc; X = x; Y = y; }
    }
    const A = side === 'android' ? 0 : 1, ids = {}; let i = 0;
    for (const k of ['picket', 'riveter', 'mender', 'cipher', 'roller', 'mule', 'anvil', 'relay', 'kite', 'quiver', 'paragon']) { const u = w.spawnUnit(k, A, X - 280 + (i % 4) * 150, Y - 170 + Math.floor(i / 4) * 150); u.cd = 1e6; ids[k] = u.id; i++; }
    if (side === 'us') { const e = w.spawnUnit('scout', 0, X + 330, Y - 60); e.cd = 1e6; }
    g.lookAt(X, Y); g.cam.zoom = 1.25; g.clampCam(); window.__got = {};
    const on = g.handleEvents.bind(g); g.handleEvents = l => { for (const e of l) window.__got[e.t + (e.t === 'shot' ? ':' + e.kind : '')] = 1; on(l); };
    return { X, Y, ids, side: g.pl.side };
  }, side);
  ok(s.side === side, `${view}: playing ${side}`);
  await shot('units');
  // break everything that can come back, then watch it lie there and stand up
  const smash = () => p.evaluate(ids => { const g = window.__game(), w = g.world; w.events = []; for (const k in ids) { const u = w.get(ids[k]); if (u && !['kite', 'paragon', 'relay', 'mender'].includes(k)) w.hurt(u, 1e5, null, 1 - u.owner); } const ev = w.events; g.handleEvents(ev); }, s.ids);
  await smash();
  ok(await p.evaluate(ids => Object.values(ids).filter(i => window.__game().world.get(i)?.broken > 0).length, s.ids) === 7, `${view} ${side}: seven units in pieces`);
  await shot('falling', 60); await p.waitForTimeout(900); await shot('pieces');
  for (const [at, n] of [[34, 'gathering'], [16, 'rising']]) { await p.evaluate(([ids, at]) => { const w = window.__game().world; for (const i of Object.values(ids)) { const u = w.get(i); if (u?.broken) u.broken = at + 6; } }, [s.ids, at]); await shot(n, 60); }
  const up = await p.waitForFunction(ids => Object.values(ids).every(i => !window.__game().world.get(i).broken), s.ids, { timeout: 15000 }).then(() => true, () => false); ok(up, `${view} ${side}: and all back on their feet`); await shot('back', 0);
  // a fight, with a Cipher taking a tank and a Kite holding another
  await p.evaluate(({ X, Y, ids, side }) => {
    const g = window.__game(), w = g.world, foe = side === 'android' ? 1 : 0, at = (k, x, y) => Object.assign(w.get(ids[k]), { x: X + x, y: Y + y, order: { t: 'idle' }, path: [], anchorX: X + x, anchorY: Y + y, cd: 0, hp: w.get(ids[k]).maxHp });
    at('anvil', -110, -40); at('picket', -90, 60); at('riveter', -150, 110); at('cipher', 90, 130); at('kite', 60, -90); at('paragon', -190, -120); at('quiver', -330, 30); at('relay', -230, 40); at('mender', -200, 120); at('roller', -20, 130); at('mule', -300, 140);
    for (const [k, x, y] of [['tank', 150, 60], ['rifle', 20, 160], ['tank', 60, -30], ['rifle', 30, 40]]) { const u = w.spawnUnit(k, foe, X + x, Y + y); u.hp = u.maxHp = 4000; u.fx = -1; u.fy = 0; }
    for (const e of w.ents.values()) if (e.type === 'unit' && e.kind === 'rifle') w.hurt(w.get(ids.picket), 1, e);
    w.updateSight(); for (const k of ['cipher', 'relay', 'anvil', 'paragon', 'quiver']) { const u = w.get(ids[k]); u.abilCd = 0; w.step([{ tick: w.tick, player: u.owner, c: { t: 'ability', ids: [u.id] } }]); g.handleEvents(w.events); }
    if (side === 'android') g.sel = new Set([ids.anvil, ids.picket]);
  }, { ...s, side });
  await shot('fight', 500); await p.waitForTimeout(1600); await shot('fight2', 0); await smash(); await p.waitForTimeout(700); await shot('fight3', 0);
  const got = await p.evaluate(() => Object.keys(window.__got));
  for (const k of ['broken', 'rebuilt', 'override', 'shot:picket', 'shot:riveter', 'shot:anvil', 'shot:kite', 'shot:quiver', 'shot:paragon']) ok(got.includes(k), `${view} ${side}: ${k}`);
  ok(await p.evaluate(() => { const g = window.__game(); return [...g.sel].every(i => !g.world.get(i)?.broken); }), `${view} ${side}: pieces are not left selected`);
  if (side === 'android') {
    const t = await p.evaluate(() => { const g = window.__game(), w = g.world, hq = w.get(g.pl.hq); ['barracks', 'garage', 'gen', 'airpad', 'pad'].forEach((k, i) => { const a = -0.9 + i * 0.9; w.spawnBld(k, 0, hq.x + Math.cos(a) * 200, hq.y + Math.sin(a) * 200, hq.id, i, true); }); g.lookAt(hq.x + 60, hq.y); const u = g.trainRadial('garage', null, null, hq.x, hq.y); window.__r = u; return u.items.map(i => i.label); });
    await shot('base', 700); await p.evaluate(() => { const g = window.__game(); g.radial = window.__r; g.onChange(); });
    ok(['Roller', 'Anvil', 'Relay', 'Quiver'].every(k => t.some(l => l.includes(k))), `${view}: garage menu ${t}`); await shot('train');
  }
  ok([...art].join() === 'an' || (side === 'us' && !art.size), `${view} ${side}: of the sides' own art only the androids' is fetched (${[...art]})`); // seen from the US their base may never come into view
  ok(!lost.size, `${view} ${side}: no missing files ${[...lost].slice(0, 6)}`);
  await c.close();
}
ok(!errs.length, `no page errors ${[...new Set(errs)].slice(0, 4).join(' | ')}`);
await b.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
