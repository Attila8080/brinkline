// Finding the powers in a match: the gold button with its key, the wheel that says what each power does and what is missing, the superweapon on it, and the nudges.
//   node build.mjs && node test/powers-find.mjs     SHOTS=<folder> keeps pictures
import { chromium } from './browser.mjs';
import { readFile } from 'node:fs/promises';
const url = process.env.BASE || 'file://' + new URL('../dist/index.html', import.meta.url).pathname, SHOTS = process.env.SHOTS;
const data = await readFile(new URL('../src/data.ts', import.meta.url), 'utf8'), KEYS = [...data.matchAll(/^ {2}(\w+): \{ key: '\1', name: [^\n]*does: /gm)].map(m => m[1]);
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
let bad = 0; const ok = (t, v, why = '') => { if (!v) bad++; console.log((v ? 'PASS  ' : 'FAIL  ') + t + (v ? '' : ' ' + JSON.stringify(why))); };
ok('every power has its few words', KEYS.length === 46, KEYS.length);
const touch = { hasTouch: true, isMobile: true }, DEV = {
  pc: { viewport: { width: 1280, height: 720 } }, tv: { viewport: { width: 1920, height: 1080 } }, 'small tv': { viewport: { width: 1280, height: 720 } },
  phone: { viewport: { width: 844, height: 390 }, ...touch }, 'small phone': { viewport: { width: 667, height: 375 }, ...touch }, upright: { viewport: { width: 390, height: 844 }, ...touch }, 'small upright': { viewport: { width: 360, height: 640 }, ...touch } };
async function run(n) {
  const p = await (await browser.newContext(DEV[n])).newPage(), errs = [], pad = /tv/.test(n), hand = !!DEV[n].hasTouch, wait = ms => p.waitForTimeout(ms); p.setDefaultTimeout(15000); p.on('pageerror', e => errs.push(e.message));
  const shot = k => SHOTS && p.screenshot({ path: `${SHOTS}/${n.replace(' ', '-')}-${k}.png` });
  await p.addInitScript(pad => { localStorage.setItem('brinkline.matches', '9'); if (!pad) return; const g = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; window.__pad = g; navigator.getGamepads = () => [g]; }, pad);
  const press = async i => { for (const v of [1, 0]) { await p.evaluate(([i, v]) => { window.__pad.buttons[i] = { pressed: !!v, value: v }; }, [i, v]); await wait(110); } };
  await p.goto(url); await p.click('#b-press'); await p.evaluate(() => document.querySelector('#b-go').click()); await p.waitForFunction(() => window.__game()?.world.tick > 5);
  const says = () => p.evaluate(() => [...document.querySelectorAll('#toasts div')].map(d => d.textContent).join('|')), title = () => p.evaluate(() => window.__game().radial?.title || '');
  if (pad) await press(5); else if (hand) await p.touchscreen.tap(DEV[n].viewport.width / 2, DEV[n].viewport.height / 2); await wait(150);
  await p.evaluate(() => { const g = window.__game(); g.sel.clear(); g.selBld = 0; g.radial = null; g.toasts = []; g.pl.cp = 0; }); await wait(250);
  // the button
  const but = hand ? '[data-a=powers]' : '#c-cp', look = () => p.evaluate(b => { const e = document.querySelector(b), r = e.getBoundingClientRect(); return { t: e.innerText.replace(/\s+/g, ' '), glow: getComputedStyle(e).boxShadow !== 'none', in: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, w: r.width }; }, but);
  let l = await look(); ok(`${n}: the button names itself${hand ? '' : ' and its key'}, and is dim with nothing ready`, /Powers/.test(l.t) && (hand || l.t.startsWith(pad ? 'LT' : 'T ')) && !l.glow && l.in, l);
  // F, Y or Ability with nothing selected points to the powers
  if (pad) await press(3); else if (hand) await p.evaluate(() => window.__game().act({ a: 'ability' })); else await p.keyboard.press('f'); await wait(120);
  ok(`${n}: ability with nothing selected says where the powers are`, (pad ? /on LT/ : hand ? /★ button/ : /on T/).test(await says()), await says());
  await p.evaluate(() => { const g = window.__game(); g.toasts = []; g.pl.cp = 11.4; g.pl.tier = 2; g.pl.pready.drop = g.world.tick + 700; }); await wait(300);
  l = await look(); ok(`${n}: it glows when something is ready`, l.glow && (n === 'small tv' || /3 ready/.test(l.t)), l); ok(`${n}: and a message says so, with the way in`, (pad ? /is ready. Press LT/ : hand ? /is ready. Tap ★/ : /is ready. Press T/).test(await says()), await says()); await shot('play');
  // a crowded top bar still fits
  await p.evaluate(() => { const g = window.__game(); window.__was = [g.pl.supply, g.pl.power, g.pl.cp]; g.pl.supply = 8888; g.pl.power = 8888; g.pl.cp = 30; }); await wait(250);
  if (DEV[n].viewport.width >= 800) ok(`${n}: the top bar has room with big numbers`, await p.evaluate(() => { const r = e => document.querySelector(e).getBoundingClientRect(); return r('.res').lastElementChild === undefined || document.querySelector('.res').lastElementChild.getBoundingClientRect().right <= r('.right').left; }), await p.evaluate(() => [document.querySelector('.res').lastElementChild.getBoundingClientRect().right, document.querySelector('.right').getBoundingClientRect().left]));
  await p.evaluate(() => { const g = window.__game(); [g.pl.supply, g.pl.power, g.pl.cp] = window.__was; g.toasts = []; }); await wait(120);
  // the wheel
  if (pad) await press(6); else if (hand) await p.tap(but); else await p.keyboard.press('t'); await wait(300);
  const opts = () => p.evaluate(() => [...document.querySelectorAll('#radial .ri')].map(b => ['.l', '.d', '.s'].map(q => b.querySelector(q)?.textContent).join(' / ')));
  const o = await opts(); ok(`${n}: each option says what it does and what is missing`, o[0] === 'Recon flare / Shows a wide area / 3★' && /^Supply drop \/ \+200 supply \/ Ready in \d+s$/.test(o[1]) && o[4] === 'Paradrop / 2 squads land / Need 1 more ★' && o[5] === 'Barrage / Shells a wide area / Needs Tier 3' && o[6] === 'Thunderhead / Superweapon / Build Uplink dish', o); await shot('wheel');
  let c; if (hand) { c = await p.context().newCDPSession(p); const at = await p.evaluate(() => { const r = document.querySelectorAll('#radial .ri')[5].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }); await wait(500); }
  else { await p.evaluate(() => { window.__game().radial.hi = 5; }); await wait(150); }
  const inf = await p.evaluate(() => { const e = document.querySelector('#info.show'), r = e?.getBoundingClientRect(); return e && { t: e.textContent, in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, on: [...document.querySelectorAll('#radial .ri')].filter(b => { const q = b.getBoundingClientRect(); return q.left < r.right - 1 && q.right > r.left + 1 && q.top < r.bottom - 1 && q.bottom > r.top + 1; }).length }; });
  ok(`${n}: a power that isn't ready still explains itself, clear of the options`, inf && /Twelve shells.*Needs Tier 3/.test(inf.t) && inf.in && !inf.on, inf); await shot('read');
  if (hand) { await p.evaluate(() => { window.__game().radial = null; }); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
  // all sides, all powers: nothing cut off, nothing on top of each other, everything on screen
  const faults = await p.evaluate(async keys => { const g = window.__game(), pl = g.pl, side = pl.side, own = pl.loadout, out = [], next = () => new Promise(r => setTimeout(r, 130)); g.paused = false;
    for (const s of ['us', 'china', 'ashen', 'android', 'elders', 'shards', 'veil']) for (const poor of [0, 1]) for (let i = 0; i < keys.length; i += 6) { if (poor && i) continue;
      pl.side = s; pl.loadout = keys.slice(i, i + 6); pl.cp = poor ? 0 : 30; pl.tier = 3; g.radial = g.powersRadial(); await next(); document.getAnimations().forEach(a => a.finish());
      const top = document.querySelector('#top').getBoundingClientRect().bottom, all = [...document.querySelectorAll('#radial .ri')], box = all.map(b => b.getBoundingClientRect());
      all.forEach((b, a) => { const r = box[a], t = s + ' ' + b.innerText.replace(/\n/g, ' / '); if (b.scrollHeight > b.clientHeight + 1 || [...b.querySelectorAll('span')].some(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().width > r.width - 4)) out.push('cut: ' + t); if (r.left < 0 || r.right > innerWidth || r.top < top - 1 || r.bottom > innerHeight) out.push('off: ' + t);
        for (let c = a + 1; c < all.length; c++) { const q = box[c]; if (q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) out.push('overlap: ' + t); } }); }
    pl.side = side; pl.loadout = own; g.radial = null; return [...new Set(out)]; }, KEYS);
  ok(`${n}: the wheels of all seven sides fit`, !faults.length, faults.slice(0, 12));
  // the superweapon, stage by stage; none where they are switched off
  const stage = await p.evaluate(() => { const g = window.__game(), w = g.world, out = [], st = () => { const r = g.powersRadial(), i = r.items.find(i => i.red); out.push(i ? `${i.sub}${i.enabled() ? '!' : ''}` : 'none'); }; g.pl.power = 500; const real = w.superOf, b = { built: false, chg: 0, sellT: 0, x: 0, y: 0 }; w.superOf = () => b; const starved = w.starved; w.starved = () => false; st(); b.built = true; b.chg = 600; st(); b.chg = 0; st(); w.superOf = real; w.starved = starved; w.supers = false; st(); w.supers = true; return out; });
  ok(`${n}: the superweapon says how far along it is`, stage[0] === 'Being built' && /^Ready in \d:\d\d$/.test(stage[1]) && stage[2] === 'Ready to fire!' && stage[3] === 'none', stage);
  // having opened it once, the message stays away in the next match
  ok(`${n}: the message is not repeated for someone who knows the wheel`, await p.evaluate(() => localStorage.getItem('brinkline.powersknown') === '1'));
  // choosing one starts aiming
  await p.evaluate(() => { const g = window.__game(); g.pl.cp = 30; g.act({ a: 'powers' }); }); await wait(200); if (pad) await press(0); else if (hand) await p.locator('#radial .ri').first().tap(); else await p.keyboard.press('1'); await wait(150);
  ok(`${n}: picking one starts aiming`, await p.evaluate(() => window.__game().targetMode?.power === 'flare'), await title()); ok(`${n}: no page errors`, !errs.length, errs); await p.context().close();
}
const jobs = Object.keys(DEV); await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift());) await run(j).catch(e => ok(j + ': runs', false, e.message.slice(0, 300))); }));
await browser.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
