// Browser test: quick messages on a phone (touch), a PC (mouse + keyboard) and a TV with a controller, in one 2v2.
// Run the relay first (npm run relay), npm run build, then: node test/say-ui.mjs   Pictures go to $OUT (default /tmp).
import { chromium } from 'playwright-core';
const out = process.env.OUT || '/tmp', url = 'file://' + new URL('../dist/index.html', import.meta.url).pathname + '?relay=' + (process.env.RELAY || 'ws://localhost:8787');
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
let bad = 0; const ok = (t, v, why = '') => { if (!v) bad++; console.log((v ? 'PASS  ' : 'FAIL  ') + t + (v ? '' : ' ' + why)); };
const soon = async (p, f) => { let s; for (let i = 0; i < 60; i++) { s = await st(p); if (f(s)) break; await sleep(50); } return s; }; // a slow computer shows a message late
const errs = [], sleep = ms => new Promise(r => setTimeout(r, ms));
async function open(name, opts) { const p = await (await browser.newContext(opts)).newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(name + ' ' + e.message)); return p; }
const pc = await open('pc', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
const phone = await open('phone', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const tv = await open('tv', { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await tv.addInitScript(() => { const pad = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; window.__pad = pad; navigator.getGamepads = () => [pad]; });
const btn = async (i, ms = 80) => { await tv.evaluate(i => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await sleep(ms); await tv.evaluate(i => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await sleep(120); };

await pc.goto(url); await pc.click('#b-press'); await pc.evaluate(() => document.querySelector('#b-online').click());
await pc.fill('#on-name', 'Attila'); await pc.click('#b-create'); await pc.waitForSelector('#lobby.show');
const code = (await pc.textContent('#lb-code')).trim();
for (const [p, n] of [[phone, 'Sandy Wasp'], [tv, 'Super Doofus']]) {
  await p.goto(url + '&room=' + code); await p.waitForSelector('#join.show');
  await p.evaluate(n => { const i = document.querySelector('#on-name'); i.value = n; i.dispatchEvent(new Event('change')); document.querySelector('#b-join-go').click(); }, n); await p.waitForSelector('#lobby.show');
}
await sleep(300); const seat4 = () => pc.evaluate(() => [...document.querySelectorAll('#lb-seats .seat')][3].click()); await seat4(); await sleep(150); await seat4(); await sleep(150);
for (let i = 0; i < 6 && !/2 v 2/.test(await pc.textContent('#b-mode')); i++) { await pc.evaluate(() => document.querySelector('#b-mode').click()); await sleep(100); }
await pc.evaluate(() => document.querySelector('#b-start').click()); await sleep(3500);

const st = p => p.evaluate(() => { const g = window.__game(); return { title: g.radial?.title || '', labels: g.radial?.items.map(i => i.label) || [], feed: [...document.querySelectorAll('#says button')].map(b => b.textContent), mode: g.mode, alert: g.lastAlert, cam: { x: g.cam.x, y: g.cam.y } }; });
const pick = (p, t) => p.evaluate(t => { const b = [...document.querySelectorAll('#radial .ri')].find(b => b.querySelector('.l').textContent === t); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, t);
// nothing important may cover the messages, and they stay on screen
const clear = p => p.evaluate(() => { const hit = [], r = e => e.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  for (const m of document.querySelectorAll('#says button')) { const a = r(m); if (a.left < 0 || a.right > W || a.bottom > H) hit.push('off screen');
    for (const s of ['#top .chip', '#top button', '#toasts div', '.tb', '#mini', '#supers button', '#info.show']) for (const e of document.querySelectorAll(s)) { const b = r(e); if (b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) hit.push(s + ' ' + e.textContent); } } return hit.join('; '); });

// phone: the Message button, then a tap
const mb = await phone.$('[data-a="messages"]'); ok('phone: Message button shows', !!(await mb.boundingBox()));
await mb.tap(); await sleep(200); let s = await st(phone); ok('phone: wheel opens on team lines', s.title === 'To your team', JSON.stringify(s));
ok('phone: the help line beside the wheel is on screen', await phone.evaluate(() => { const r = document.querySelector('#info').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }));
await phone.screenshot({ path: out + '/say-phone-wheel.png' });
let q = await pick(phone, 'Attack here'); await phone.touchscreen.tap(q.x, q.y);
s = await soon(pc, s => s.feed.length); ok('PC teammate reads it, with a marker', /Sandy Wasp.*Attack here/.test(s.feed.join()) && !!s.alert, JSON.stringify(s));
ok('the enemy on the TV does not', !(await st(tv)).feed.length);
{ const over = await clear(pc); ok('PC: message covers nothing', !over, over); }
await pc.evaluate(() => document.querySelector('#says .go').click()); // pictures come after: the message goes away by itself await sleep(150); s = await st(pc); ok('PC: clicking the message looks there', Math.hypot(s.cam.x - s.alert.x, s.cam.y - s.alert.y) < 700, JSON.stringify(s)); await pc.screenshot({ path: out + '/say-pc.png' });

// PC: Enter, number key; and the button by the clock
await pc.keyboard.press('Enter'); await sleep(150); ok('PC: Enter opens the wheel', (await st(pc)).title === 'To your team');
await pc.keyboard.press('4'); s = await soon(phone, s => /On my way/.test(s.feed.join())); ok('phone reads "On my way"', /Attila.*On my way/.test(s.feed.join()), JSON.stringify(s));
await phone.screenshot({ path: out + '/say-phone.png' }); ok('phone: message covers nothing', !(await clear(phone)), await clear(phone));
await pc.click('#btn-say'); await sleep(150); ok('PC: the button opens it too', (await st(pc)).title === 'To your team'); await pc.mouse.click(700, 60); await sleep(120); ok('a click beside the wheel closes it', !(await st(pc)).title);

// controller: a tap still jumps to the alert, holding opens the wheel, stick + A sends
await btn(13); s = await st(tv); ok('pad: D-pad down tap does not open messages', !s.title && s.mode === 'gamepad', JSON.stringify(s));
await btn(13, 450); s = await st(tv); ok('pad: holding D-pad down opens the wheel (everyone: the teammate is an AI)', s.title === 'To everyone', JSON.stringify(s));
await sleep(200); await tv.screenshot({ path: out + '/say-tv-wheel.png' });
await btn(0); await sleep(300);
ok('pad: A sends "Good luck" to both others', /Super Doofus.*Good luck/.test((await st(pc)).feed.join()) && /Super Doofus.*Good luck/.test((await st(phone)).feed.join()));
await tv.screenshot({ path: out + '/say-tv.png' }); ok('TV: message covers nothing', !(await clear(tv)), await clear(tv));
await phone.setViewportSize({ width: 390, height: 844 }); await sleep(400); await phone.screenshot({ path: out + '/say-phone-upright.png' }); ok('phone upright: message covers nothing', !(await clear(phone)), await clear(phone));
await sleep(7200); ok('messages go away by themselves', !(await st(pc)).feed.length);
const d = await Promise.all([pc, phone, tv].map(p => p.evaluate(() => window.__game().session.desync))); ok('all three games still in step', d.every(x => !x));
// solo: no button, and Enter only explains
const solo = await open('solo', { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
await solo.goto(url); await solo.tap('#b-press'); await solo.evaluate(() => { document.querySelector('#b-go').click(); }); await sleep(1500);
ok('against the AI: a match runs, with no Message button', await solo.evaluate(() => !!window.__game() && !document.querySelector('[data-a="messages"]').offsetParent));
ok('no page errors', !errs.length, errs.join('; '));
await browser.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
