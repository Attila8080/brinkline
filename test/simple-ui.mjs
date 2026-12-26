// Simple and Advanced menus (src/menus.ts): the switch, the two Simple cards, what Simple hides, and the match it starts.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name, extra); if (!ok) fails++; };
const URL = 'file:///home/user/brinkline/dist/index.html';

// who starts where: tests (webdriver) start in Advanced; a device that played before is a veteran and keeps Advanced
{
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await page.addInitScript(() => { window.__agreed = true; });
  await page.goto(URL); await page.waitForTimeout(300);
  check('fresh test browser starts in Advanced', await page.evaluate(() => localStorage.getItem('brinkline.menus')) === 'advanced');
  check('fresh device is not a veteran', await page.evaluate(() => localStorage.getItem('brinkline.menus.vet')) === null);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('brinkline.side', 'us'); });
  await page.reload(); await page.waitForTimeout(300);
  check('a device that played before keeps Advanced, as a veteran', await page.evaluate(() => [localStorage.getItem('brinkline.menus'), localStorage.getItem('brinkline.menus.vet')].join()) === 'advanced,1');
  await ctx.close();
}

// a real new player (no webdriver): the welcome page first, then the Simple menus; someone who played before: the notice, then Advanced
for (const who of ['new', 'veteran']) {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }); const page = await ctx.newPage();
  await page.addInitScript(w => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); if (!sessionStorage.getItem('x')) { localStorage.clear(); if (w === 'veteran') localStorage.setItem('brinkline.diff', 'normal'); sessionStorage.setItem('x', '1'); } }, who);
  await page.goto(URL); await page.waitForTimeout(500); await page.tap('#b-press'); await page.waitForTimeout(300);
  const first = await page.evaluate(() => document.querySelector('.overlay.show')?.id);
  check(`${who}: ${who === 'new' ? 'welcome page' : 'statistics notice'} comes first`, first === (who === 'new' ? 'welcome' : 'notice'), first);
  await page.evaluate(() => document.querySelector('.overlay.show #b-accept, .overlay.show #b-nt-yes')?.click()); await page.waitForTimeout(400);
  const st = await page.evaluate(() => ({ ov: document.querySelector('.overlay.show')?.id, m: localStorage.getItem('brinkline.menus'), cards: [...document.querySelectorAll('#start .scard')].filter(e => e.offsetParent).length }));
  check(`${who}: then the start screen in ${who === 'new' ? 'Simple' : 'Advanced'}`, st.ov === 'start' && st.m === (who === 'new' ? 'simple' : 'advanced') && st.cards === (who === 'new' ? 2 : 0), JSON.stringify(st));
  await ctx.close();
}

for (const vp of [{ width: 844, height: 390, n: 'phone', touch: true }, { width: 1920, height: 1080, n: 'tv' }, { width: 390, height: 844, n: 'portrait', touch: true }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.touch, isMobile: !!vp.touch });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(() => {
    window.__agreed = true;
    if (!sessionStorage.getItem('x')) { localStorage.clear(); localStorage.setItem('brinkline.menus', 'simple'); sessionStorage.setItem('x', '1'); }
    const pad = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad; navigator.getGamepads = () => [pad];
  });
  const press = async i => { await page.evaluate(i => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await page.waitForTimeout(80); await page.evaluate(i => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await page.waitForTimeout(150); };
  const focus = () => page.evaluate(() => { const f = document.querySelector('.overlay.show .mb.focus'); return f ? (f.dataset.menus || f.closest('.dd')?.dataset.dd || f.id || f.textContent.trim().slice(0, 16)) : null; });
  const seen = sel => page.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.offsetParent).length, sel);
  const tap = sel => vp.touch ? page.tap(sel) : page.click(sel);
  await page.goto(URL);
  await page.evaluate(() => document.body.classList.remove('sheets-inline'));
  await page.waitForTimeout(300);
  await press(0); await page.waitForTimeout(300);
  check(`${vp.n}: Simple shows the two cards only`, await seen('#start .scard') === 2 && await seen('#start .cards [data-sheet]') === 0);
  check(`${vp.n}: Simple hides Sandbox`, await seen('[data-mode=sandbox]') === 0);
  check(`${vp.n}: START has focus`, (await focus()) === 'b-go');
  const lay = await page.evaluate(() => ({ b: Math.round(document.querySelector('#b-go').getBoundingClientRect().bottom), h: innerHeight }));
  check(`${vp.n}: START on screen`, lay.b <= lay.h, JSON.stringify(lay));
  // controller: from START to the Opponent card, A changes it
  await press(vp.n === 'portrait' ? 12 : 14); const f = await focus();
  check(`${vp.n}: ${vp.n === 'portrait' ? 'up' : 'left'} from START reaches a Simple card`, f === 's-diff' || f === 's-side', f);
  await tap('#s-diff'); const d1 = await page.textContent('#s-diff .cs'); await tap('#s-diff'); const d2 = await page.textContent('#s-diff .cs');
  check(`${vp.n}: pressing Opponent steps the difficulty`, d1 !== d2 && /AI · 1 v 1/.test(d2), `${d1} -> ${d2}`);
  check(`${vp.n}: START line follows it`, (await page.textContent('#go-sub')).includes(d2.split(' AI')[0] + ' AI'));
  const s1 = await page.textContent('#s-side .cs'); await tap('#s-side'); const s2 = await page.textContent('#s-side .cs');
  check(`${vp.n}: pressing Your side changes the side (open sides only)`, s1 !== s2 && ['United States', 'China'].includes(s2), `${s1} -> ${s2}`);
  // Online tab: no High scores or Clan
  await tap('[data-mode=online]');
  check(`${vp.n}: Online in Simple has Commander + Friends only`, await seen('#start .ocards .card') === 2);
  // Settings: one short list
  await tap('#b-settings'); await page.waitForTimeout(200);
  const rows = await page.evaluate(() => [...document.querySelectorAll('#sh-settings .row')].filter(r => r.offsetParent).map(r => r.querySelector('label').textContent));
  check(`${vp.n}: Simple Settings = Menus, Interface size, Sound, Music, Subtitles, statistics switch`, rows.join() === 'Menus,Interface size,Sound,Music,Subtitles,Help improve the game', rows.join());
  check(`${vp.n}: no tabs in Simple Settings`, await seen('#sh-settings .tab') === 0);
  // switch to Advanced from Settings: everything comes back, choices kept
  await tap('#sh-settings [data-dd=menus] .ddb'); await tap('#sh-settings [data-dd=menus] li[data-v=advanced]');
  check(`${vp.n}: Advanced Settings has the tabs again`, await seen('#sh-settings .tab') === 4);
  await tap('#sh-settings [data-shclose]'); await tap('[data-mode=ai]');
  check(`${vp.n}: Advanced shows the four cards`, await seen('#start .cards [data-sheet]') === 4 && await seen('#start .scard') === 0);
  check(`${vp.n}: the switch says Advanced`, await page.evaluate(() => document.querySelector('[data-menus=advanced]').classList.contains('on')));
  check(`${vp.n}: choice kept`, await page.evaluate(() => localStorage.getItem('brinkline.menus')) === 'advanced');
  await tap('[data-menus=simple]');
  check(`${vp.n}: the start-screen switch goes back to Simple`, await seen('#start .scard') === 2);
  if (vp.n === 'tv') {
    // a 4-player Advanced setup stays saved, but a Simple START is always 1 v 1
    await page.evaluate(() => localStorage.setItem('brinkline.players', '4'));
    await page.click('#b-go'); await page.waitForTimeout(800);
    const n = await page.evaluate(() => window.__game()?.world?.players?.length ?? window.__game()?.w?.players?.length ?? -1);
    check('tv: Simple START plays 1 v 1', n === 2, String(n));
  }
  check(`${vp.n}: no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
