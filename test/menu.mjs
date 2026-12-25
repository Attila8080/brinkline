import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const out = [];
const log = (...a) => { console.log(...a); };
for (const vp of [{ width: 1280, height: 720, n: 'pc' }, { width: 844, height: 390, n: 'phone' }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.n === 'phone' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('x')) { localStorage.clear(); sessionStorage.setItem('x', '1'); }
    const pad = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad; navigator.getGamepads = () => [pad];
  });
  const press = async (i) => { await page.evaluate(i => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await page.waitForTimeout(80); await page.evaluate(i => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await page.waitForTimeout(140); };
  const st = () => page.evaluate(() => {
    const vis = id => { const e = document.getElementById(id); return !!e && !!e.offsetParent || (e && e.classList.contains('show')); };
    const f = document.querySelector('.overlay.show .mb.focus');
    return { start: vis('start'), pause: vis('pause'), online: vis('online'), mode: document.querySelector('.segb.on')?.textContent, diff: document.querySelector('[data-dd=diff] .v')?.textContent, speed: document.querySelector('[data-dd=speed] .v')?.textContent, go: document.getElementById('b-go')?.textContent.trim().replace(/\s+/g, ' '), diffRow: vis('row-diff'), speedRow: vis('row-speed'), open: document.querySelector('.dd.open')?.dataset.dd || false, focus: f ? (f.id || f.closest('.dd')?.dataset.dd || f.textContent.trim().slice(0, 20)) : null, gameMode: window.__game ? (() => { try { return window.__game().mode; } catch { return 'x'; } })() : 'none' };
  });
  await page.goto('file:///home/user/brinkline/dist/index.html');
  await page.waitForTimeout(400);
  await press(0); await page.waitForTimeout(300);
  log(vp.n, 'after A', await st());
  await page.screenshot({ path: `/tmp/menu-${vp.n}-start.png` });
  // pad: up from START to speed, up to diff, right to step diff
  await press(12); log(vp.n, 'up', await st());
  await press(12); log(vp.n, 'up2', await st());
  await press(15); log(vp.n, 'right (step)', await st());
  await press(0); log(vp.n, 'A open', await st());
  await press(13); await press(0); log(vp.n, 'down+A pick', await st());
  await press(0); await press(1); log(vp.n, 'open+B close', await st());
  // the pad walk may have gone into Training and started a mission: start again from the start screen
  if (!(await page.evaluate(() => document.querySelector('#start').classList.contains('show')))) { await page.goto('file:///home/user/brinkline/dist/index.html'); await page.waitForTimeout(400); await page.click('#b-press'); await page.waitForTimeout(300); }
  // mouse: open mode dropdown and pick Sandbox, then Online, then back to Vs AI
  await page.click('[data-mode=online]'); await page.waitForTimeout(150);
  log(vp.n, 'online picked', await st());
  await page.click('[data-mode=ai]'); await page.waitForTimeout(150);
  log(vp.n, 'ai picked', await st());
  // start via keyboard Enter on START
  await page.click('#b-go'); await page.waitForTimeout(600);
  log(vp.n, 'started', await st());
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  log(vp.n, 'paused', await st());
  await page.screenshot({ path: `/tmp/menu-${vp.n}-pause.png` });
  const sc = await page.evaluate(() => { const p = document.querySelector('#pause .panel'); return { sh: p.scrollHeight, ch: p.clientHeight, w: p.clientWidth, ps: document.getElementById('pause-speed')?.textContent }; });
  log(vp.n, 'pause panel', sc);
  for (let i = 0; i < 6; i++) await press(13);
  log(vp.n, 'pause down x6', await st());
  await page.screenshot({ path: `/tmp/menu-${vp.n}-pause2.png` });
  await press(1); await page.waitForTimeout(300); log(vp.n, 'B (resume?)', await st());
  // online flow
  await page.reload(); await page.waitForTimeout(400); await press(0); await page.waitForTimeout(200);
  log(vp.n, 'reload remembered', await st());
  log(vp.n, 'errors', errs);
  await ctx.close();
}
await browser.close();
