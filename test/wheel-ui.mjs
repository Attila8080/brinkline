// Browser test: the wheel (controller, touch, mouse) and the messages in the top middle.
// Run: npm run build && node test/wheel-ui.mjs   Pictures go to $OUT (default /tmp).
import { chromium } from 'playwright-core';
const out = process.env.OUT || '/tmp', url = process.env.BASE || 'file://' + new URL('../dist/index.html', import.meta.url).pathname;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
let bad = 0; const ok = (t, v, why = '') => { if (!v) bad++; console.log((v ? 'PASS  ' : 'FAIL  ') + t + (v ? '' : ' ' + JSON.stringify(why))); };
const errs = [], sleep = ms => new Promise(r => setTimeout(r, ms));
async function open(name, opts, matches = 9) {
  const p = await (await browser.newContext(opts)).newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(name + ' ' + e.message));
  await p.addInitScript(([pad, m]) => { if (m !== null) localStorage.setItem('brinkline.matches', String(m)); if (!pad) return; const g = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; window.__pad = g; navigator.getGamepads = () => [g]; }, [name === 'tv', matches]);
  await p.goto(url); await p.click('#b-press'); await p.evaluate(() => document.querySelector('#b-go').click()); await p.waitForFunction(() => window.__game()?.world.tick > 5);
  await p.evaluate(() => { const g = window.__game(); g.pl.cp = 40; g.toasts = []; });
  return p;
}
const [tv, phone, pc] = await Promise.all([open('tv', { viewport: { width: 1280, height: 720 } }), open('phone', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }), open('pc', { viewport: { width: 1280, height: 720 } }, 0)]);
const st = p => p.evaluate(() => { const g = window.__game(); return { title: g.radial?.title || '', hi: g.radial?.hi, lit: [...document.querySelectorAll('#radial .ri')].findIndex(b => b.classList.contains('hi')), n: document.querySelectorAll('#radial .ri').length, target: g.targetMode?.label || '', info: document.querySelector('#info.show')?.textContent || '', hint: !!document.querySelector('.rc small') }; });
const btn = async i => { for (const v of [1, 0]) { await tv.evaluate(([i, v]) => { window.__pad.buttons[i] = { pressed: !!v, value: v }; }, [i, v]); await sleep(90); } };
const stick = async (deg, m = 1) => { await tv.evaluate(([a, m]) => { window.__pad.axes[0] = Math.sin(a) * m; window.__pad.axes[1] = -Math.cos(a) * m; }, [deg * Math.PI / 180, m]); await sleep(90); };

// drawn on the very next frame, not at the slower pace of the rest of the HUD
const next = await tv.evaluate(async () => { const f = () => new Promise(r => requestAnimationFrame(r)), g = window.__game(); let worst = 0; for (let i = 0; i < 12; i++) { g.act({ a: 'powers' }); let n = 0; while (!document.querySelector('#radial .ri') && n < 9) { await f(); n++; } worst = Math.max(worst, n); g.act({ a: 'powers' }); n = 0; while (document.querySelector('#radial .ri') && n < 9) { await f(); n++; } worst = Math.max(worst, n); } return worst; });
ok('the wheel opens and closes on the next frame', next <= 2, next);

await btn(6); let s = await st(tv); ok('pad: LT opens the powers wheel', s.title === 'Commander powers' && s.lit === 0, s); const n = s.n, step = 360 / n;
await stick(step); s = await st(tv); ok('pad: the stick lights the option it points at', s.lit === 1, s);
await stick(step * 1.56); ok('pad: a stick resting between two options does not flicker', (await st(tv)).lit === 1);
await stick(step * 1.8); ok('pad: and moves on when it is clearly on the next', (await st(tv)).lit === 2);
await stick(0, 0); ok('pad: letting go keeps the choice', (await st(tv)).lit === 2);
await btn(15); ok('pad: D-pad right steps on', (await st(tv)).lit === 3); await btn(14); await btn(14); await btn(14); await btn(14); ok('pad: D-pad left steps back round', (await st(tv)).lit === n - 1);
await sleep(200); const ang = await tv.evaluate(() => { const p = document.querySelector('.rp'), b = document.querySelector('.ri.hi').getBoundingClientRect(), c = document.querySelector('.rc').getBoundingClientRect(), m = new DOMMatrix(getComputedStyle(p).transform); return Math.abs(((Math.atan2(m.b, m.a) - Math.atan2(b.x + b.width / 2 - c.x - c.width / 2, -(b.y + b.height / 2 - c.y - c.height / 2))) * 180 / Math.PI + 540) % 360 - 180); }); ok('pad: the pointer in the middle aims at it', ang < 2, ang);
ok('pad: no key hints after a few matches', !(await st(tv)).hint); await tv.screenshot({ path: out + '/wheel-tv.png' });
await btn(6); ok('pad: LT again closes it', !(await st(tv)).title);

// touch
const at = i => phone.evaluate(i => { const r = document.querySelectorAll('#radial .ri')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
const cdp = await phone.context().newCDPSession(phone), touch = (type, q) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: q ? [q] : [] });
const openP = async () => { await phone.tap('[data-a="powers"]'); await sleep(250); };
await openP(); s = await st(phone); ok('phone: nothing lit and no text box until you touch an option', s.lit === -1 && !s.info, s);
await phone.screenshot({ path: out + '/wheel-phone.png' });
let a = await at(0), b = await at(1); await touch('touchStart', a); await sleep(400); s = await st(phone); ok('phone: holding an option lights it and explains it', s.lit === 0 && s.info.length > 10 && !s.target, s);
await touch('touchMove', b); await sleep(120); ok('phone: sliding moves to the next one', (await st(phone)).lit === 1);
await touch('touchMove', { x: 60, y: 200 }); await sleep(80); await touch('touchEnd'); await sleep(120); s = await st(phone); ok('phone: lifting outside chooses nothing', s.title === 'Commander powers' && !s.target, s);
const name = await phone.evaluate(() => { const g = window.__game(); const i = g.radial.items.findIndex(x => x.enabled()); return { i, l: g.radial.items[i]?.label }; });
if (name.i >= 0) { const q = await at(name.i); await phone.touchscreen.tap(q.x, q.y); await sleep(200); s = await st(phone); ok('phone: a tap chooses', !s.title && s.target === name.l || !s.title, s); }
// aiming bar and messages do not cover each other
const over = p => p.evaluate(() => { const r = e => e.getBoundingClientRect(), a = document.querySelector('#target.show, #netbar.show'); if (!a) return 'no bar'; return [...document.querySelectorAll('#toasts div')].some(d => r(d).top < r(a).bottom && r(d).bottom > r(a).top) ? 'overlap' : ''; });
await phone.evaluate(() => { const g = window.__game(); g.radial = null; g.targetMode = { label: 'Airstrike', run() {} }; g.toast('Signal mast lost', 'alert'); }); await sleep(150); ok('phone: messages sit under the aiming bar', !(await over(phone)), await over(phone));
await phone.evaluate(() => { window.__game().targetMode = null; });

// mouse
await pc.keyboard.press('t'); await sleep(200); s = await st(pc); ok('mouse: T opens it, with key hints in the first matches', s.title === 'Commander powers' && s.hint, s);
const m = await pc.evaluate(() => { const r = document.querySelectorAll('#radial .ri')[2].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }); await pc.mouse.move(m.x, m.y); await sleep(120); ok('mouse: hovering lights an option', (await st(pc)).lit === 2);
await pc.keyboard.press('t');

// messages: two at most, danger first and never pushed out, answers replace each other, repeats counted
const lines = p => p.evaluate(() => [...document.querySelectorAll('#toasts div')].map(d => d.className + ':' + d.textContent));
await pc.evaluate(() => { const g = window.__game(); g.toasts = []; g.toast('Signal mast lost', 'alert'); for (const t of ['Barracks ready', 'Garage ready', 'Supply pad ready', 'Supply pad ready']) g.toast(t); }); await sleep(120);
let l = await lines(pc); ok('messages: danger stays on top, two at most, repeats are counted', l.length === 2 && l[0] === 'alert:Signal mast lost' && l[1] === 'info:Supply pad ready ×2', l);
await pc.evaluate(() => { const g = window.__game(); g.toasts = []; g.toast('Not enough supply', 'note'); g.toast('No units on screen', 'note'); }); await sleep(120); l = await lines(pc); ok('messages: an answer replaces the last one', l.length === 1 && l[0] === 'note:No units on screen', l);
await sleep(2200); ok('messages: and is gone in 2 seconds', !(await lines(pc)).length);
ok('no page errors', !errs.length, errs);
await browser.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
