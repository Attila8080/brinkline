// The superweapons as a player meets them: the chip with the countdown, the powers wheel, aiming with touch, mouse and controller, and steering the wind.
//   node build.mjs && node test/super-ui.mjs [side ...]     SHOTS=<folder> keeps pictures of every weapon at work
import { chromium } from 'playwright-core';
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join } from 'node:path';
const DIST = new URL('../dist/', import.meta.url).pathname, MIME = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.bin': 'application/octet-stream' };
const srv = createServer(async (q, r) => { try { const p = decodeURIComponent(q.url.split('?')[0]); const b = await readFile(join(DIST, p === '/' ? 'index.html' : p)); r.setHeader('content-type', MIME[extname(p)] || (p === '/' ? 'text/html' : 'application/octet-stream')); r.end(b); } catch { r.statusCode = 404; r.end(); } }).listen(0);
const URL0 = `http://localhost:${srv.address().port}/`, SHOTS = process.env.SHOTS, only = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0; const check = (n, ok, x = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n, ok ? '' : x); if (!ok) fails++; };
const RODS = { us: 3 };
const DEV = { phone: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }, tv: { viewport: { width: 1920, height: 1080 } }, pc: { viewport: { width: 1280, height: 720 } } };
async function run(side, dev) {
  const ctx = await browser.newContext({ ...DEV[dev], ...(SHOTS && dev !== 'phone' ? { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 } : {}) }), page = await ctx.newPage(), errs = [], n = `${side}, ${dev}`;
  page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(([s, pad]) => { localStorage.setItem('brinkline.core', '1'); localStorage.setItem('brinkline.side', s); if (pad) { window.__pad = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; navigator.getGamepads = () => [window.__pad]; } }, [side, dev === 'tv']);
  const press = async i => { await page.evaluate(i => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await page.waitForTimeout(110); await page.evaluate(i => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await page.waitForTimeout(110); };
  const G = (f, a) => page.evaluate(`(${f})(window.__game(), ${JSON.stringify(a ?? null)})`), shot = async k => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${side}-${dev}-${k}.png` }); };
  await page.goto(URL0); await page.waitForTimeout(400); if (dev === 'tv') await press(0);
  await page.evaluate(() => document.querySelector('#b-go').click()); await page.waitForFunction(() => window.__game(), null, { timeout: 20000 }); await page.waitForTimeout(600);
  // hand over a superweapon two seconds from ready, clear the enemy off our screen and put a small enemy army, and two scouts to see it, in the middle
  await G((g) => { const w = g.world, p = w.players[g.me], hq = w.get(p.hq); w.dayLen = 0; p.tier = 3; p.supply = p.power = 900; for (const s of w.seen) s.fill(1);
    const slot = hq.slots ? hq.slots.findIndex(s => !s) : 0; const q = w.slotPos ? w.slotPos(hq, Math.max(0, slot)) : null; window.__slot = [slot, q]; g.issue({ t: 'build', base: hq.id, slot: Math.max(0, slot), kind: 'super' }); });
  await page.waitForTimeout(700);
  const placed = await G((g) => { const b = g.world.superOf(g.me); if (!b) return null; b.built = true; b.hp = b.maxHp; b.sh = b.shMax; b.chg = 60; return b.id; }); check(`${n}: it can be built on the base`, !!placed); if (!placed) return ctx.close();
  await page.waitForTimeout(500); const chips = () => page.evaluate(() => [...document.querySelectorAll('#supers [data-id]')].map(c => c.textContent.trim()).join('|'));
  check(`${n}: the chip counts down`, /0:0\d/.test(await chips()), await chips()); if (SHOTS) { await G(g => { const b = g.world.superOf(g.me); g.lookAt(b.x, b.y); }); await page.waitForTimeout(900); await shot('1-building'); }
  await page.waitForFunction(() => { const g = window.__game(); return g.world.superOf(g.me)?.chg === 0; }, null, { timeout: 15000 });
  await page.waitForTimeout(300); check(`${n}: the chip says it is ready`, /ready|fire/i.test(await chips()), await chips());
  const spot = await G((g) => { const w = g.world, q = w.grid.nearestOpen(w.map.w / 2, w.map.h / 2 + 260), foe = 1 - Math.min(1, g.me); for (let i = 0; i < 12; i++) { const a = i * 0.9, r = 40 + i * 11, o = w.grid.nearestOpen(q.x + Math.cos(a) * r, q.y + Math.sin(a) * r); const u = w.spawnUnit(['rifle', 'tank', 'scout'][i % 3], foe, o.x, o.y); if (u) u.hold = true; } for (const s of [-1, 1]) { const o = w.grid.nearestOpen(q.x + s * 300, q.y + s * 60), u = w.spawnUnit('scout', g.me, o.x, o.y); if (u) u.hp = 9999; } g.lookAt(q.x, q.y); return q; });
  await page.waitForTimeout(400); const at = await G((g, q) => g.w2s(q.x, q.y), spot).catch(() => null); const cx = DEV[dev].viewport.width / 2;
  // the way in: the chip by touch and mouse, the powers wheel by controller
  if (dev === 'tv') { const has = await G(g => { g.act({ a: 'powers' }); const i = g.radial.items.findIndex(i => /Thunderhead|Marching|Undermine|Remaking|Maw|Last Note|Hunting/.test(i.label)); if (i >= 0) g.radial.items[i].run(); return i; }); check(`${n}: it is on the powers wheel`, has >= 0); }
  else { const c = page.locator('#supers [data-id]').first(); await (dev === 'phone' ? c.tap() : c.click()); }
  await page.waitForTimeout(150); check(`${n}: it asks where`, await G(g => !!g.targetMode?.super)); 
  const p0 = at && isFinite(at.x) ? at : { x: cx, y: DEV[dev].viewport.height / 2 }; if (dev === 'pc') await page.mouse.move(p0.x, p0.y); await page.waitForTimeout(300); await shot('2-aim');
  for (let i = 0; i < (RODS[side] || 1); i++) { const x = p0.x + [0, 110, -110][i], y = p0.y + [0, 25, -20][i]; if (dev === 'tv') { await press(0); } else if (dev === 'phone') await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); await page.waitForTimeout(180); }
  await page.waitForFunction(() => window.__game().world.shots.length, null, { timeout: 6000 }).catch(() => {}); // the order goes through the match's queue
  const s0 = await G(g => { const s = g.world.shots[0]; return s && { x: s.x, y: s.y }; }); check(`${n}: the order goes in, and everyone is warned`, !!s0 && !(await G(g => g.targetMode)));
  if (!s0) { console.log(await G(g => JSON.stringify([g.targetMode?.label, g.world.superOf(g.me).chg]))); return ctx.close(); }
  await page.waitForTimeout(1500); await shot('3-warning');
  const ff = async t => G((g, t) => { const w = g.world; while (w.tick < t) w.step([]); }, t); // hurry along
  const land = await G(g => g.world.shots[0].start); const T = await G(g => g.world.tick);
  if (land > T) await ff(land - 3); await page.waitForTimeout(side === 'us' ? 450 : side === 'shards' ? 400 : 900); await shot('4-hit'); await page.waitForTimeout(side === 'us' ? 500 : 1600); await shot('5-later');
  if (side === 'veil') { const a = await G(g => { const s = g.steering(); return s && { x: s.x, y: s.y }; }); check(`${n}: it can be steered`, !!a);
    if (a) { const px = DEV[dev].viewport.width; if (dev === 'phone') { const cdp = await ctx.newCDPSession(page); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px * 0.75, y: 200 }] }); await page.waitForTimeout(1500); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else if (dev === 'pc') { await page.mouse.move(px * 0.8, 360); await page.waitForTimeout(1500); } else { await page.evaluate(() => { window.__pad.axes[0] = 1; }); await page.waitForTimeout(1800); await page.evaluate(() => { window.__pad.axes[0] = 0; }); }
      const c = await G(g => { const s = g.steering(); return s && { x: s.x, y: s.y, tx: g.steerTo.x, ty: g.steerTo.y }; }); check(`${n}: and it follows`, c && c.tx >= 0 && Math.hypot(c.x - a.x, c.y - a.y) > 40, JSON.stringify([a, c])); await shot('6-steer'); } }
  check(`${n}: it recharges`, await G(g => { const b = g.world.superOf(g.me); return b.chg > 0 && b.taken === 1; })); check(`${n}: no page errors`, !errs.length, errs.join('; ')); await ctx.close();
}
const jobs = (only.length ? only : ['us', 'china', 'ashen', 'android', 'elders', 'shards', 'veil']).map(s => [s, 'pc']); if (!only.length) jobs.push(['us', 'phone'], ['us', 'tv'], ['veil', 'phone'], ['veil', 'tv'], ['china', 'tv']);
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift());) await run(...j).catch(e => check(j.join() + ': runs', false, e.message.slice(0, 400))); }));
await browser.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
