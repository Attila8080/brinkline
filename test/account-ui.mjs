// The account page in the browser: plot, last five, packs, missions, gamer tag, signing in, and what the page does offline.
// Run the relay first:  npm run relay   then: npm run build && node test/account-ui.mjs [folder for screenshots]
// BASE=http://localhost:PORT/index.html (dist served by any web server) is steadier: Chromium sometimes forgets a file:// page's storage.
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
const out = process.argv[2], relay = process.env.RELAY || 'ws://localhost:8787', errs = []; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? '  ok  ' : '  FAIL', m); };
const js = (await build({ entryPoints: ['src/record.ts'], bundle: true, format: 'esm', write: false })).outputFiles[0].text;
const R = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const url = (r = relay) => (process.env.BASE || 'file://' + process.cwd() + '/dist/index.html') + '?relay=' + encodeURIComponent(r);

// a made-up record; packs = the sides it uses
function sample(sides) {
  const rec = R.emptyRec(); let seed = 7; const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
  for (let i = 0; i < 60; i++) R.addResult(rec, { id: i + 1, at: R.minutesNow(Date.now()) - (60 - i) * 700, r: rnd(5) < 3 ? 1 : 0, left: false, side: rnd(sides), foes: 1 << rnd(sides), mode: rnd(3), size: 1, map: rnd(9), secs: 900 + rnd(900), grade: 40 + rnd(50), apm: 40 + rnd(40), place: 1, kills: 20 + rnd(60), lost: 20 + rnd(50), masts: rnd(7), caps: rnd(3), powers: rnd(12), streak: 0, best: 0, others: [{ p: 1000 + (i % 3), foe: true }], x: [] });
  for (let i = 0; i < 9; i++) R.addAi(rec, i + 1, i % 2, i % 3 > 0, 800);
  const packs = sides > 2 ? ['ashen', 'recast', 'alien', 'victory'].map(item => ({ item, src: item === 'victory' ? 'gift' : 'bought', at: Date.UTC(2026, 11, 20) })) : [];
  return JSON.stringify({ rec: R.pack(rec), fix: false, joined: Date.UTC(2026, 11, 20), tagIn: 0, missions: '', packs, devices: ['iPhone'], passkeys: 1, names: { 1000: 'Dust Lord', 1001: 'Bea', 1002: '<b>x</b>' } });
}
async function open(name, w, h, touch, store = {}, r = relay) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage();
  p.on('pageerror', e => errs.push(name + ': ' + e.message));
  await p.addInitScript(([n, st]) => { window.__b = Array(17).fill(0); navigator.getGamepads = () => (window.__pad ? [{ connected: true, buttons: window.__b.map(v => ({ pressed: !!v, value: v })), axes: [0, 0, 0, 0] }] : []); if (!localStorage.getItem('brinkline.name')) { localStorage.setItem('brinkline.name', n); for (const k in st) localStorage.setItem(k, st[k]); } }, [name, store]);
  await p.goto(url(r)); await p.evaluate(() => document.body.classList.remove('sheets-inline'));
  p.hit = s => (touch ? p.tap(s) : p.click(s)); p.shot = async k => { if (out) await p.screenshot({ path: `${out}/${k}.png` }); };
  p.until = (f, a, ms = 6000) => p.waitForFunction(f, a, { timeout: ms }).then(() => true, () => false);
  p.press = async i => { await p.evaluate(i => { window.__b[i] = 1; }, i); await p.waitForTimeout(140); await p.evaluate(i => { window.__b[i] = 0; }, i); await p.waitForTimeout(140); };
  p.text = s => p.locator(s).innerText();
  p.fits = async what => { const bad = await p.evaluate(() => [...document.querySelectorAll('#me *')].filter(e => e.offsetParent && !e.closest('svg') && (e.getBoundingClientRect().right > innerWidth + 1 || (e.matches('button:not(.tagbtn),b,h3') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline'))).map(e => e.id || e.textContent.slice(0, 30))); ok(!bad.length, what + ' fits ' + bad); };
  await p.hit('#b-press'); return p;
}
const ONLY = process.env.PART || ''; // offline, signed or pad: one part on its own
const TABS = ['record', 'matches', 'packs', 'progress', 'signin'], dead = 'ws://localhost:1';

if (!ONLY || ONLY === 'offline') { for (const [dev, w, h, t] of [['phone', 390, 844, true], ['wide phone', 844, 390, true], ['pc', 1280, 800, false]]) {
  const p = await open('Sam Seven', w, h, t, { 'brinkline.account': sample(7) }, dead);
  ok(/won, \d+ lost/.test(await p.text('#b-account')), dev + ': the menu button shows the record'); await p.shot(dev + '-menu');
  await p.hit('#b-account');
  ok(await p.isVisible('#ac-off') && await p.locator('.web .sp').count() === 7, dev + ': offline, the page opens from the last copy with seven spokes');
  for (const k of TABS) { await p.hit(`[data-mtab=${k}]`); await p.fits(`${dev}: ${k}`); await p.shot(`${dev}-${k}`); }
  await p.hit('[data-mtab=matches]'); ok(await p.locator('#ac-pane .m').count() === 5 && (await p.text('#ac-pane')).includes('<b>x</b>'), dev + ': the last five, names shown as plain text');
  await p.hit('[data-mtab=packs]'); ok(await p.locator('#ac-pane .own').count() === 5, dev + ': every pack is yours');
  await p.hit('[data-mtab=record]'); await p.hit('[data-set="show:1"]'); ok((await p.text('.plot .key')).includes('50%'), dev + ': win rate'); await p.shot(dev + '-rate');
  await p.hit('[data-set="by:1"]'); ok(/Sides I face/.test(await p.text('[data-set="by:1"].on')), dev + ': by the sides you face'); await p.hit('[data-set="kind:ai"]'); ok(await p.locator('.web, .bars').count() === 1, dev + ': against the computer');
  await p.hit('#b-me-back'); ok(await p.isVisible('#start.show'), dev + ': Back goes to the menu');
  await p.context().close();
}
{ const p = await open('Two Sides', 390, 844, true, { 'brinkline.account': sample(2) }, dead); await p.hit('#b-account'); ok(await p.locator('.web .sp').count() === 4 && (await p.textContent('.web')).includes('US v China'), 'two sides: four match-ups'); await p.shot('phone-two-sides'); await p.context().close(); } }

// signed in: gamer tags, missions, the computer, closing the account
if (!ONLY || ONLY === 'signed') { const tag = 'Ace ' + Math.floor(Math.random() * 1e6);
const A = await open(tag, 1280, 800, false, { 'brinkline.training': JSON.stringify({ done: { t1: 'A' } }) });
await A.click('#b-account'); ok(await A.until(() => /^[A-Z]{3}-[A-Z]{3}$/.test(document.querySelector('#me-code').textContent)), 'signed in');
await A.click('#me [data-mytag]'); await A.fill('#tg-name', 'x'); await A.keyboard.press('Enter'); ok((await A.text('#tg-note')).includes('3 to 16'), 'a gamer tag that is too short is refused'); ok(await A.until(t => document.querySelector('#tg-name').value === t, tag, 1500), 'and the old one comes back');
await A.fill('#tg-name', 'Attila8O8O'); await A.keyboard.press('Enter'); ok(await A.until(t => document.querySelector('#tg-name').value === t && /taken|reserved|belongs/i.test(document.querySelector('#tg-note').textContent), tag), 'a look-alike of a reserved one too: ' + await A.text('#tg-note'));
await A.fill('#tg-name', tag + 'b'); await A.keyboard.press('Enter'); ok(await A.until(() => /Saved/.test(document.querySelector('#tg-note').textContent)), 'a free one is saved'); await A.shot('pc-tag');
await A.click('#b-tg-done'); ok((await A.innerHTML('#me [data-mytag]')).includes(tag + 'b'), 'and is on the plate');
const B = await open(tag.replace(' ', '-') + 'B', 1280, 800, false); await B.click('#b-account'); await B.until(() => /^[A-Z]{3}-/.test(document.querySelector('#me-code').textContent));
ok((await B.inputValue('#on-name')) !== tag.replace(' ', '-') + 'B', 'a new player cannot arrive with the same one: ' + await B.inputValue('#on-name'));
await B.context().close();
await A.click('[data-mtab=signin]'); await A.click('#b-me-link'); ok(await A.until(() => /Sign-in code: /.test(document.querySelector('#me-link').textContent)), 'a code for another device');
const dl = A.waitForEvent('download'); await A.click('#b-me-data'); const f = await (await dl).path(); const { readFileSync } = await import('fs'); ok(JSON.parse(readFileSync(f, 'utf8')).gamerTag === tag + 'b', 'my data as a file');
await A.click('#b-me-forget'); await A.click('#b-me-forget'); ok(await A.until(() => /closed/.test(document.querySelector('#me-note').textContent)), 'forget me: ' + await A.text('#me-note')); }

// a TV with a controller
if (!ONLY || ONLY === 'pad') { const T = await open('Couch', 1920, 1080, false, { 'brinkline.account': sample(7) }, dead); await T.evaluate(() => { window.__pad = 1; }); await T.press(12); await T.waitForTimeout(400);
const foc = () => T.evaluate(() => { const f = document.querySelector('.overlay.show .mb.focus'); return f ? f.id || f.dataset.mtab || f.dataset.set || f.className : ''; });
for (let i = 0; i < 5 && await foc() !== 'b-account'; i++) await T.press(12);
ok(await foc() === 'b-account', 'controller: up reaches the account button'); await T.press(0); ok(await T.isVisible('#me.show'), 'controller: A opens it'); await T.waitForTimeout(400); await T.shot('tv-record');
await T.press(5); ok(await foc() === 'matches', 'controller: RB goes to the next tab'); await T.press(4); await T.press(4); ok(await foc() === 'signin', 'controller: LB goes back, round the end'); await T.shot('tv-signin');
await T.press(5); for (let i = 0; i < 9; i++) await T.press(13); ok(await T.evaluate(() => { const p = document.querySelector('#me .panel'); return p.scrollTop + p.clientHeight >= p.scrollHeight - 4; }), 'controller: down reads to the end');
await T.press(1); ok(await T.isVisible('#start.show'), 'controller: B goes back to the menu'); }
ok(!errs.length, 'no page errors ' + errs.join(' | '));
await b.close(); console.log(fails ? fails + ' failed' : 'all account page tests passed'); process.exit(fails ? 1 : 0);
