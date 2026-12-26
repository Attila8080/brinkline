// Player tags in the browser: the designer with touch, mouse and controller, saving to the account, and tags in the friends list,
// a room, the 4-way area, Quick Match and the results of an online match.
// Run the relay first:  npm run relay   then: npm run build && node test/tag-ui.mjs [folder for screenshots]
// BASE=http://localhost:PORT/index.html (dist served by any web server) is steadier: Chromium sometimes forgets a file:// page's storage.
import { chromium } from 'playwright-core';
const out = process.argv[2], relay = process.env.RELAY || 'ws://localhost:8787'; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const url = q => (process.env.BASE || 'file://' + process.cwd() + '/dist/index.html') + '?relay=' + encodeURIComponent(relay) + (q ? '&' + q : ''), errs = [];
async function open(name, w, h, touch, q) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage();
  p.on('pageerror', e => errs.push(name + ': ' + e.message));
  await p.addInitScript(n => { window.__b = Array(17).fill(0); navigator.getGamepads = () => (window.__pad ? [{ connected: true, buttons: window.__b.map(v => ({ pressed: !!v, value: v })), axes: [0, 0, 0, 0] }] : []); if (!localStorage.getItem('brinkline.name')) localStorage.setItem('brinkline.name', n); }, name);
  await p.goto(url(q)); await p.evaluate(() => document.body.classList.remove('sheets-inline'));
  p.hit = s => (touch ? p.tap(s) : p.click(s)); p.shot = async k => { if (out) await p.screenshot({ path: `${out}/${k}.png` }); };
  p.until = async (f, a, ms = 5000) => p.waitForFunction(f, a, { timeout: ms }).then(() => true, () => false);
  p.press = async i => { await p.evaluate(i => { window.__b[i] = 1; }, i); await p.waitForTimeout(140); await p.evaluate(i => { window.__b[i] = 0; }, i); await p.waitForTimeout(140); };
  p.tag = () => p.evaluate(() => localStorage.getItem('brinkline.tag') || '');
  await p.hit('#b-press'); await p.hit('.segb[data-mode=online]');
  await p.until(() => /^[A-Z]{3}-[A-Z]{3}$/.test(document.querySelector('#fr-code').textContent));
  return p;
}
const cut = p => p.evaluate(() => { const s = document.querySelector('.overlay.show'); return [...s.querySelectorAll('button')].filter(e => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1)).map(e => e.id || e.textContent.slice(0, 30)); });

// a phone, with touch
const P = await open('Bea', 390, 844, true);
await P.hit('#o-cmd'); await P.shot('phone-commander'); await P.hit('#row-tag .tagbtn');
ok(await P.isVisible('#tag.show'), 'phone: the tag row in the Commander panel opens the designer');
ok(await P.locator('.tgr').count() === 8, 'phone: eight ready made tags'); await P.shot('phone-ready');
await P.hit('.tgr >> nth=3'); await P.hit('[data-p=emb]');
ok(!(await P.locator('#tg-opts [title=Wasp]').count()) && await P.locator('#tg-opts [title=Duck]').count() === 1, 'phone: the emblems of the four are not offered to others, the duck is');
await P.hit('#tg-opts [title=Duck]'); await P.shot('phone-emblem'); ok(!(await cut(P)).length, 'phone: nothing cut off ' + await cut(P));
await P.hit('#b-tg-undo'); ok(await P.locator('#tg-opts [title=Shield].on').count() === 1, 'phone: undo'); await P.hit('#tg-opts [title=Duck]');
for (const t of ['shape', 'pat', 'patc', 'ttl']) { await P.hit(`[data-p=${t}]`); ok(!(await cut(P)).length, `phone: ${t} fits`); await P.shot('phone-' + t); }
await P.hit('#b-tg-done'); const bea = await P.tag();
ok(/^BT[0-9A-Z]{9}$/.test(bea) && await P.isVisible('#sh-commander.show'), `phone: saved, back in the Commander panel (${bea})`);
await P.hit('#sh-commander [data-shclose]');
await P.reload(); await P.until(() => document.querySelector('#fr-code').textContent.includes('-')); await P.waitForTimeout(300);
ok(await P.tag() === bea, 'phone: the account keeps the tag after a reload');
await P.evaluate(() => { document.body.classList.remove('sheets-inline'); localStorage.removeItem('brinkline.tag'); }); await P.reload();
ok(await P.until(t => localStorage.getItem('brinkline.tag') === t, bea), 'phone: and gives it back to a browser that lost it');
await P.evaluate(() => document.body.classList.remove('sheets-inline')); await P.hit('#b-press'); await P.hit('.segb[data-mode=online]');

// a TV, with a controller
const T = await open('Couch', 1920, 1080, false);
await T.evaluate(() => { window.__pad = 1; }); await T.press(12); await T.waitForTimeout(400);
await T.click('#o-cmd'); let on = ''; const focus = () => T.evaluate(() => { const f = document.querySelector('.overlay.show .mb.focus'); return f ? f.id || f.dataset.p || f.title || f.className : ''; });
for (let i = 0; i < 6 && !on.includes('tagbtn'); i++) { await T.press(13); on = await focus(); }
if (!on.includes('tagbtn')) for (let i = 0; i < 6 && !on.includes('tagbtn'); i++) { await T.press(12); on = await focus(); }
ok(on.includes('tagbtn'), 'controller: reaches the tag row'); await T.press(0);
ok(await focus() === 'ready', 'controller: A opens the designer on the first part');
for (let i = 0; i < 6 && await focus() !== 'emb'; i++) { const f = await focus(); await T.press(f === 'ready' || f.startsWith('b-tg') ? 15 : /^(embc|disc)$/.test(f) ? 12 : 13); }
ok(await focus() === 'emb', 'controller: right, then up or down, reach the emblem'); await T.press(0); ok(await focus() === 'Star', 'controller: A goes to the choices, on the one worn now'); await T.press(15); await T.press(0);
ok(await T.locator('#tg-opts .mb.focus.on').count() === 1, 'controller: A picks an emblem'); await T.shot('tv-emblem'); ok(!(await cut(T)).length, 'tv: nothing cut off');
await T.press(1); ok(await T.isVisible('#sh-commander.show') && (await focus()).includes('tagbtn') && await T.tag(), 'controller: B saves and goes back to the row');
await T.press(1);

// friends, a room, a match
const fcode = p => p.evaluate(() => document.querySelector('#fr-code').textContent.replace('-', ''));
await P.goto(url('friend=' + await fcode(T))); await P.evaluate(() => document.body.classList.remove('sheets-inline')); await P.hit('#b-press'); await P.hit('.segb[data-mode=online]');
await T.click('#b-friends'); await T.waitForSelector('#fr-list .fr.req'); await T.click('#fr-list .fr'); await T.click('#fd-acts .mb.primary');
ok(await T.until(() => /Bea.*online/.test(document.querySelector('#fr-list').textContent)), 'friends list: Bea'); await T.waitForTimeout(200); await T.shot('tv-friends');
const fills = (p, s) => p.evaluate(s => document.querySelector(s)?.innerHTML.match(/#[0-9a-f]{6}/g)?.length || 0, s);
ok(await T.isVisible('#fr-list .tagp') && await fills(T, '#fr-list .tagp') > 3, 'friends list: her full tag on a big screen');
await P.hit('#b-friends'); await P.waitForTimeout(300); ok(await P.isVisible('#fr-list .tagd') && !(await P.isVisible('#fr-list .tagp')), 'friends list: the round emblem on a phone'); await P.shot('phone-friends');
await P.hit('#fr-list .fr'); await P.hit('#fd-acts .mb:last-child'); await P.hit('#b-on-back');
await T.click('#b-on-back'); await T.click('#b-create'); await T.waitForSelector('#lobby.show'); const room = await T.textContent('#lb-code');
await P.hit('#b-join'); await P.keyboard.type(room); await P.hit('#b-join-go'); await P.waitForSelector('#lobby.show');
await T.until(() => /Bea/.test(document.querySelector('#lb-seats').textContent)); await T.waitForTimeout(200);
ok(await T.locator('#lb-seats .tagp').count() === 2 && await P.locator('#lb-seats .tagd').count() === 2, 'room: both people wear their tags on both screens');
ok(await T.evaluate(() => { const d = [...document.querySelectorAll('#lb-seats .who')].map(e => e.innerHTML); return d[1].includes('#1c2a4d') && d[1].includes('#ff6a3d'); }), 'room: Bea has her own plate and the ring of her colour');
await T.shot('tv-room'); await P.shot('phone-room'); ok(!(await cut(P)).length, 'room: fits on a phone ' + await cut(P));
await T.click('#b-start'); await T.until(() => !document.querySelector('.overlay.show')); await T.waitForTimeout(1500);
await P.evaluate(() => { document.querySelector('#btn-pause').click(); }); await P.waitForTimeout(300); await P.evaluate(() => document.querySelector('#b-surrender').click());
const over = p => p.until(() => document.querySelector('#over.show'), null, 15000);
if (await over(P)) { await P.waitForTimeout(400); await P.shot('phone-results'); }
await T.waitForTimeout(500);
ok(await P.locator('#over-tag .tagp').count() === 1 && await P.locator('#report .board .tagd').count() === 2, 'results: my tag, and an emblem beside both people');

// the 4-way area shows the four insignia
const W = await open('Wasp', 1280, 720, false, '4way'); await W.click('#b-friends'); await W.click('#b-4way'); await W.waitForSelector('#fw-body .who');
ok(await W.locator('#fw-body .tagp').count() === 4, '4-way: four insignia'); await W.waitForTimeout(300); await W.shot('pc-4way'); await W.click('#b-fw-back'); await W.click('#b-on-back');
await W.click('#b-store'); await W.click('[data-design]'); ok(await W.isVisible('#tag.show'), 'store: the Victory Pack leads to the designer'); await W.click('#b-tg-rand'); await W.shot('pc-designer'); await W.setViewportSize({ width: 844, height: 390 }); await W.click('[data-p=base]'); await W.waitForTimeout(300); await W.shot('side-designer'); await W.setViewportSize({ width: 1280, height: 720 }); await W.keyboard.press('Escape'); ok(await W.isVisible('#store.show'), 'store: Escape goes back');
await W.click('#b-store-back'); await W.click('.segb[data-mode=online]'); await W.click('#b-go'); await W.waitForSelector('#quick.show'); ok(await W.locator('#qm-seats .tagd').count() === 1, 'Quick Match: my emblem in the queue'); await W.shot('pc-quick');
ok(!errs.length, 'no page errors ' + errs);
await b.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
