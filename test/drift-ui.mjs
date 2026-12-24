// The Drift on screen: every unit, shields and their bars, the Aegis's dome, beams and special moves, in both views, played
// as the Drift and against them. Also the side picker, the train menu and the unit guide tab.
// Run: node build.mjs && node test/drift-ui.mjs [folder for screenshots]
import { chromium } from 'playwright-core';
import { createServer } from 'http';
import { readFileSync } from 'fs';
// served over http, as players get it: a file:// page can neither fetch voices nor read the art's pixels (the Shards' glints)
const MIME = { html: 'text/html', js: 'text/javascript', webp: 'image/webp', png: 'image/png', m4a: 'audio/mp4' };
const srv = createServer((q, r) => { const f = decodeURIComponent(q.url.split('?')[0]); try { const d = readFileSync('dist' + f); r.setHeader('content-type', MIME[f.split('.').pop()] || 'application/octet-stream'); r.end(d); } catch { r.statusCode = 404; r.end(); } }).listen(0);
const base = `http://127.0.0.1:${srv.address().port}/index.html`;
const out = process.argv[2]; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const errs = [];
for (const [view, side, clan] of [['iso', 'drift', 'veil'], ['iso', 'drift', 'elders'], ['iso', 'drift', 'shards'], ['iso', 'us', ''], ['top', 'drift', 'veil'], ['top', 'drift', 'elders'], ['top', 'drift', 'shards'], ['top', 'us', '']]) {
  const who = clan || side, art = [], voices = new Set();
  const c = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage();
  p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { const m = /art\/(elders|shards)_/.exec(r.url()); if (m && !art.includes(m[1])) art.push(m[1]); const v = /audio\/voice\/(.+)\//.exec(r.url()); if (v) voices.add(v[1]); });
  await p.addInitScript(([s, c]) => { localStorage.setItem('brinkline.side', s); if (c) localStorage.setItem('brinkline.clan', c); localStorage.setItem('brinkline.aiside', s === 'us' ? 'drift' : 'us'); localStorage.setItem('brinkline.weather', 'off'); }, [side, clan]);
  await p.goto(base + '?view=' + view); await p.waitForTimeout(300); await p.click('#b-press'); await p.waitForTimeout(200);
  ok(await p.isVisible('#row-clan') === (side === 'drift'), `${who}: the clan row shows only for the Drift`);
  if (view === 'iso' && clan === 'elders') { await p.locator('#row-clan').scrollIntoViewIfNeeded(); ok(/Elders/.test(await p.textContent('[data-dd=clan] button')), 'clan picker'); }
  if (view === 'iso' && clan === 'elders') { const t = await p.textContent('[data-dd=side] button'); ok(/Drift/.test(t), `side picker: ${t.trim()}`); if (out) await p.screenshot({ path: `${out}/menu.png` }); }
  await p.click('[data-dd=diff] button'); await p.locator('[data-dd=diff] li').first().click();
  await p.click('#b-go'); await p.waitForTimeout(1200);
  if (side === 'drift') ok(art.join() === (clan === 'veil' ? '' : clan), `${view} ${who}: only its own art is fetched (${art.join() || 'none'})`), ok([...voices].sort().join() === [clan, 'shared'].sort().join(), `${view} ${who}: and only its own voices (${[...voices]})`);
  const shot = async (n, wait = 350) => { if (out) { await p.waitForTimeout(wait); await p.screenshot({ path: `${out}/${who}-${view}-${n}.png` }); } };
  const s = await p.evaluate(side => {
    const g = window.__game(), w = g.world; g.ai = []; g.ais = [];
    g.pl.supply = 3000; g.pl.power = 900; g.pl.tier = 3;
    const m = w.map; let X = m.w / 2, Y = m.h / 2, best = -1;
    for (let x = 700; x < m.w - 700; x += 60) for (let y = 450; y < m.h - 450; y += 60) {
      let free = 1e9; for (const e of w.ents.values()) if (e.type !== 'unit') free = Math.min(free, Math.hypot(e.x - x, e.y - y)); let open = 0;
      for (let a = -300; a <= 300; a += 100) for (let q = -200; q <= 200; q += 100) if (w.grid.lineClear(x, y, x + a, y + q, false)) open++;
      const sc = open * 100 + Math.min(free, 380); if (sc > best) { best = sc; X = x; Y = y; }
    }
    const A = side === 'drift' ? 0 : 1, ids = {}; let i = 0;
    for (const k of ['hound', 'trooper', 'piercer', 'binder', 'skiff', 'drifter', 'manta', 'needle', 'aegis', 'strider']) { const u = w.spawnUnit(k, A, X - 280 + (i % 4) * 150, Y - 170 + Math.floor(i / 4) * 150); u.cd = 1e6; ids[k] = u.id; i++; }
    if (side === 'us') { const e = w.spawnUnit('scout', 0, X + 330, Y - 60); e.cd = 1e6; }
    g.lookAt(X, Y); g.cam.zoom = 1.25; g.clampCam();
    return { X, Y, ids, side: g.pl.side };
  }, side);
  ok(s.side === side, `${view}: playing ${side}`);
  await shot('units');
  // a fight: enemies shoot into the dome, big guns fire, special moves go off
  const ev = await p.evaluate(({ X, Y, ids, side }) => {
    const g = window.__game(), w = g.world, U = k => w.get(ids[k]), foe = side === 'drift' ? 1 : 0, got = {};
    const at = (k, x, y) => Object.assign(U(k), { x: X + x, y: Y + y, order: { t: 'idle' }, path: [], anchorX: X + x, anchorY: Y + y });
    at('aegis', -170, 0); at('trooper', -110, -50); at('piercer', -110, 60); at('drifter', -40, 90); at('binder', -230, -40); at('hound', 90, -40); at('strider', -60, -170); at('needle', -330, 0); at('manta', -40, 150); at('skiff', -330, 130);
    for (const [k, x, y] of [['tank', 170, 0], ['rifle', 160, 90], ['tank', 190, -130], ['rifle', 110, -40]]) { const u = w.spawnUnit(k, foe, X + x, Y + y); u.hp = u.maxHp = 4000; u.fx = -1; u.fy = 0; }
    for (const k of ['trooper', 'piercer', 'drifter', 'needle', 'strider', 'manta', 'skiff', 'hound']) U(k).cd = 0;
    U('trooper').sh = 30; U('strider').sh = 500;
    const on = g.handleEvents.bind(g); g.handleEvents = l => { for (const e of l) got[e.t + (e.t === 'shot' ? ':' + e.kind : '')] = 1; on(l); }; window.__got = got;
    if (side === 'drift') g.sel = new Set([ids.aegis, ids.trooper]);
  }, { ...s, side });
  await shot('fight', 200);
  await p.evaluate(({ ids }) => { const w = window.__game().world; for (const k of ['strider', 'aegis', 'drifter', 'needle', 'piercer', 'trooper']) { const u = w.get(ids[k]); if (u) { u.abilCd = 0; w.step([{ tick: w.tick, player: u.owner, c: { t: 'ability', ids: [u.id] } }]); window.__game().handleEvents(w.events); } } }, s);
  await p.evaluate(({ ids }) => { const g = window.__game(), w = g.world, t = w.get(ids.trooper), a = w.get(ids.aegis), foe = [...w.ents.values()].find(e => e.kind === 'tank' && e.hp > 0); a.sh = 600; t.x = a.x + 60; t.y = a.y; w.events = []; w.fire(foe, t); g.handleEvents(w.events); }, s);
  await shot('moves', 150);
  await p.waitForTimeout(2500); await shot('after', 0);
  const got = await p.evaluate(() => Object.keys(window.__got));
  for (const k of ['shot:trooper', 'shot:drifter', 'shot:strider', 'shot:hound', 'dome', 'sweep', 'blink']) ok(got.includes(k), `${view} ${who}: ${k}`);
  if (side === 'drift') {
    const t = await p.evaluate(() => { const g = window.__game(), hq = g.world.get(g.pl.hq); g.lookAt(hq.x, hq.y); const u = g.trainRadial('garage', null, null, hq.x, hq.y); g.radial = u; g.onChange(); return u.items.map(i => i.label); });
    ok(['Skiff', 'Aegis', 'Needle'].every(k => t.some(l => l.includes(k))), `${view}: garage menu ${t}`); await shot('train');
  }
  await c.close();
}
ok(!errs.length, `no page errors ${[...new Set(errs)].slice(0, 4).join(' | ')}`);
await b.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
