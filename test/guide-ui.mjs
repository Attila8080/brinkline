// Unit guide in the browser: opens from the start menu, layout at phone / PC / TV sizes, touch, keyboard and a faked controller.
// Run: node build.mjs && node test/guide-ui.mjs [folder for screenshots]
import { chromium } from 'playwright-core';
const out = process.argv[2]; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const url = 'file://' + process.cwd() + '/dist/index.html';
const st = p => p.evaluate(() => { const g = document.querySelector('#guide'), l = g.querySelector('.glist'); return { open: g.classList.contains('show'), side: g.querySelector('[aria-selected=true]')?.textContent, type: g.querySelector('[aria-current]')?.dataset.g, top: Math.round(l.scrollTop), n: l.querySelectorAll('article').length,
  wide: document.documentElement.scrollWidth > innerWidth || l.scrollWidth > l.clientWidth, cut: [...g.querySelectorAll('button,h3,dd,.gvs li')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent), listH: l.clientHeight }; });
for (const [name, w, h, touch] of [['phone', 390, 844, 1], ['phone-side', 844, 390, 1], ['small', 360, 640, 1], ['pc', 1280, 800, 0], ['tv', 1920, 1080, 0]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('requestfailed', r => /guide/.test(r.url()) && errs.push(r.url()));
  if (name === 'tv') await p.addInitScript(() => { window.__b = Array(17).fill(0); window.__a = [0, 0, 0, 0]; navigator.getGamepads = () => [{ connected: true, buttons: window.__b.map(v => ({ pressed: !!v, value: v })), axes: window.__a }]; });
  await p.goto(url); await p.waitForTimeout(300); await p.click('#b-press'); await p.waitForTimeout(200);
  if (out) { await p.locator('#b-guide').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/menu-${name}.png` }); }
  if (name === 'tv') { // the controller walks the menu as players see it, not the inline test layout
    await p.evaluate(() => document.body.classList.remove('sheets-inline'));
    const press = async i => { await p.evaluate(i => { window.__b[i] = 1; }, i); await p.waitForTimeout(80); await p.evaluate(i => { window.__b[i] = 0; }, i); await p.waitForTimeout(80); };
    let found = false; for (let i = 0; i < 25 && !found; i++) { await press(13); found = await p.evaluate(() => document.activeElement?.id === 'b-guide'); // the three boxes under START sit in one row (Settings, Controls and rules, About): step right along it
      for (let r = 0; r < 2 && !found && await p.evaluate(() => !!document.activeElement?.closest('.startmore')); r++) { await press(15); found = await p.evaluate(() => document.activeElement?.id === 'b-guide'); } }
    ok(found, 'controller: D-pad reaches the About button'); await press(0);
    let s = await st(p); ok(s.open && s.side === 'US' && s.n === 21, 'controller: A opens the guide');
    if (out) { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/tv.png` }); }
    ok(!s.wide && !s.cut.length, `tv: nothing cut off ${s.cut}`);
    await press(13); await press(13); const s1 = await st(p); ok(s1.top > s.top, 'controller: D-pad down moves to the next entry');
    await press(12); ok((await st(p)).top < s1.top, 'controller: D-pad up moves back');
    await press(15); s = await st(p); ok(s.type === 'veh', 'controller: right = next unit type');
    await p.evaluate(() => { window.__a[1] = 1; }); await p.waitForTimeout(300); await p.evaluate(() => { window.__a[1] = 0; }); ok((await st(p)).top > s.top + 100, 'controller: stick scrolls');
    await press(5); s = await st(p); ok(s.side === 'China' && s.n === 21 && s.top === 0, 'controller: RB = next side'); await press(4); ok((await st(p)).side === 'US', 'controller: LB = previous side');
    await press(1); ok(!(await st(p)).open && await p.evaluate(() => document.querySelector('#start').classList.contains('show') && document.activeElement?.id === 'b-guide'), 'controller: B returns to the About button');
  } else {
    await p.click('#b-guide'); await p.waitForTimeout(300); let s = await st(p);
    ok(s.open && s.n === 21 && !s.wide && !s.cut.length, `${name}: opens with 21 US entries, nothing cut off ${s.cut} (list ${s.listH}px high)`);
    if (out) await p.screenshot({ path: `${out}/${name}.png` });
    for (const k of ['bld', 'air', 'veh', 'inf']) { await p.click(`.gtypes [data-g=${k}]`); await p.waitForTimeout(80); ok((await st(p)).type === k, `${name}: ${k} box jumps and lights up`); }
    await p.click('.gsides button:nth-child(2)'); await p.waitForTimeout(200); s = await st(p); ok(s.side === 'China' && s.n === 21 && !s.wide && !s.cut.length, `${name}: China list ${s.cut}`);
    if (out) await p.screenshot({ path: `${out}/${name}-china.png` });
    await p.click('.gsides button:nth-child(4)'); await p.waitForTimeout(200); s = await st(p); ok(s.side === '🔒 Recast' && s.n === 20 && !s.wide && !s.cut.length && await p.isVisible('.glock'), `${name}: Recast list, with a lock ${s.side} ${s.n} ${s.cut}`);
    if (out) await p.screenshot({ path: `${out}/${name}-android.png` });
    await p.click('.gsides button:nth-child(1)');
    if (name === 'phone') { // a real swipe
      const cdp = await c.newCDPSession(p); const t = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y }] });
      await t('touchStart', 700); for (let y = 660; y >= 300; y -= 40) await t('touchMove', y); await t('touchEnd'); await p.waitForTimeout(400); ok((await st(p)).top > 200, 'phone: swipe scrolls');
    }
    if (name === 'pc') { await p.mouse.move(640, 500); await p.mouse.wheel(0, 500); await p.waitForTimeout(300); ok((await st(p)).top > 200, 'pc: wheel scrolls');
      await p.keyboard.press('e'); ok((await st(p)).side === 'China', 'pc: E = next side'); await p.keyboard.press('ArrowRight'); ok((await st(p)).type === 'veh', 'pc: arrow = next unit type');
      await p.keyboard.press('Escape'); ok(!(await st(p)).open, 'pc: Esc goes back'); await p.click('#b-guide'); }
    await p.click('.gback'); ok(!(await st(p)).open, `${name}: Back returns to the menu`);
    await p.click('#b-go'); await p.waitForTimeout(300); ok(await p.evaluate(() => !!window.__game()), `${name}: a match still starts`);
  }
  ok(!errs.length, `${name}: no errors ${errs}`); await c.close();
}
await b.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
