// The welcome page of a new player, the notice for people who played before, the switch in Settings, the privacy page
// and the player agreement, and what the game sends about matches against the computer. Starts nothing itself:
// npm run relay, then npm run build && BASE=http://localhost:PORT/index.html node test/consent-ui.mjs [folder for screenshots]
// (BASE: dist served by any web server, because Chromium sometimes forgets a file:// page's storage)
import { chromium } from 'playwright-core';
const out = process.argv[2], relay = process.env.RELAY || 'ws://localhost:8787', errs = []; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? '  ok  ' : '  FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const url = (q = '') => (process.env.BASE || 'file://' + process.cwd() + '/dist/index.html') + '?relay=' + encodeURIComponent(relay) + q;
async function open(name, w, h, touch, store = null, q = '') {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage(); c.setDefaultTimeout(6000);
  p.sent = []; p.hosts = new Set(); p.on('request', r => { if (/^http/.test(r.url())) p.hosts.add(new URL(r.url()).host); });
  p.on('websocket', ws => { p.sockets = (p.sockets || 0) + 1; ws.on('framesent', f => { try { p.sent.push(JSON.parse(f.payload)); } catch { /* ping */ } }); });
  p.on('pageerror', e => errs.push(name + ': ' + e.message));
  await p.addInitScript(st => { window.__b = Array(17).fill(0); navigator.getGamepads = () => (window.__pad ? [{ connected: true, buttons: window.__b.map(v => ({ pressed: !!v, value: v })), axes: [0, 0, 0, window.__ry || 0], mapping: 'standard', id: 'pad', index: 0 }] : []); if (st && !localStorage.length) for (const k in st) localStorage.setItem(k, st[k]); }, store);
  await p.addInitScript(() => setInterval(() => { if (document.querySelector('#recask.show')) document.querySelector('#b-rec-no').click(); }, 20)); // the question about recording has a test of its own (record-ui.ts)
  await p.goto(url(q)); await p.evaluate(() => document.body.classList.remove('sheets-inline'));
  p.hit = s => (touch ? p.tap(s) : p.click(s)); p.shot = async k => { if (out) await p.screenshot({ path: `${out}/${k}.png` }); };
  p.until = (f, a, ms = 6000) => p.waitForFunction(f, a, { timeout: ms }).then(() => true, () => false);
  p.press = async i => { await p.evaluate(i => { window.__b[i] = 1; }, i); await p.waitForTimeout(140); await p.evaluate(i => { window.__b[i] = 0; }, i); await p.waitForTimeout(140); };
  p.on2 = s => p.evaluate(s => document.querySelector(s).classList.contains('show'), s);
  p.agreed = () => p.evaluate(() => JSON.parse(localStorage.getItem('brinkline.agreed')));
  p.notes = () => p.sent.filter(m => m.k === 'gs').flatMap(m => m.n);
  return p;
}

console.log('a new player on a phone');
{
  const p = await open('phone', 390, 844, true, null, '&room=ACDEF'); await p.waitForTimeout(700);
  ok(!p.sockets && await p.on2('#press'), 'nothing is sent and the room link waits');
  await p.hit('#b-press'); ok(await p.on2('#welcome'), 'the welcome page comes before the menu'); await p.shot('new-player-phone');
  ok(await p.getAttribute('[data-stats=no]', 'aria-pressed') === 'true' && await p.getAttribute('[data-stats=yes]', 'aria-pressed') === 'false', 'statistics start at No');
  const box = await p.evaluate(() => ['yes', 'no'].map(k => { const r = document.querySelector(`[data-stats=${k}]`).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)].join(); }));
  ok(box[0] === box[1], 'yes and no are the same size'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out');
  await p.hit('#welcome [data-doc=eula]'); ok(await p.on2('#doc') && /Player agreement/.test(await p.innerText('#doc h1:visible')), 'the agreement opens'); await p.shot('agreement-phone');
  await p.hit('#b-doc-back'); ok(await p.on2('#welcome'), 'and back');
  await p.reload(); await p.hit('#b-press'); ok(await p.on2('#welcome') && !p.sockets, 'closing the page without answering: asked again, still nothing sent');
  await p.hit('#b-accept'); ok(await p.until(() => document.querySelector('#join').classList.contains('show')), 'after accepting, the room link goes on');
  ok(await p.until(() => localStorage.getItem('brinkline.pkey') || Object.keys(localStorage).length > 3) && p.sockets > 0, 'and the account is made');
  const a = await p.agreed(); ok(a.eula === 1 && a.stats === false && /^\d{4}-/.test(a.on), 'accepted, counting stays off');
  await p.waitForTimeout(500); ok(!p.notes().length, 'no statistics sent');
  await p.goto(url()); await p.hit('#b-press'); ok(await p.until(() => document.querySelector('#start').classList.contains('show')), 'not asked again');
  await p.context().close();
}
console.log('a new player who says yes, on a computer');
{
  const p = await open('pc', 1280, 720, false); await p.hit('#b-press'); await p.hit('[data-stats=yes]'); await p.shot('new-player-computer'); await p.hit('#b-accept');
  ok((await p.agreed()).stats === true && await p.until(() => document.querySelector('#start').classList.contains('show')), 'counting is on, and the menu opens');
  ok(await p.until(() => !localStorage.getItem('brinkline.count')), 'the server took the first note'); ok(p.notes().some(n => n.t === 's' && n.s === 0), 'opened the game');
  await p.hit('#b-go'); await p.until(() => window.__game()); await p.waitForTimeout(400);
  ok(p.notes().some(n => n.t === 'a' && n.r === 's' && n.level === 1) && p.notes().some(n => n.s === 1), 'a match against the computer began');
  await p.evaluate(() => { const w = window.__game().world, st = w.players[0].stats; st.made.rifle = 3; st.gone.rifle = 1; st.pw.drop = 1; w.tick = 60 * 20; window.__game().surrender(); });
  ok(await p.until(() => document.querySelector('#over').classList.contains('show')), 'surrendered'); await p.waitForTimeout(400);
  const end = p.notes().find(n => n.t === 'a' && n.r === 'l'); ok(end && end.u.join() === '2,3,1' && end.p.length === 2, 'the end, with units and powers');
  await p.evaluate(() => document.querySelector('#b-again').click()); await p.waitForTimeout(300); await p.evaluate(() => document.querySelector('#b-quit').click()); await p.waitForTimeout(400);
  ok(p.notes().filter(n => n.t === 'a' && n.r === 'q').length === 1, 'walking away counts as given up');
  // Settings, Privacy
  await p.hit('#b-settings'); await p.hit('#sh-settings [data-tab=privacy]'); await p.shot('settings-privacy');
  await p.hit('#sh-settings [data-doc=privacy]'); ok(await p.on2('#doc') && /Privacy/.test(await p.innerText('#doc h1:visible')), 'the privacy page opens from Settings'); await p.shot('privacy-computer');
  await p.evaluate(() => { const d = document.querySelector('#doc .panel'); d.scrollTop = d.scrollHeight; }); await p.waitForTimeout(250); await p.shot('privacy-seal');
  await p.keyboard.press('Escape'); ok(await p.evaluate(() => document.querySelector('#sh-settings').classList.contains('show')), 'Back returns to Settings');
  await p.click('[data-dd=stats] button'); await p.locator('[data-dd=stats] li', { hasText: 'Off' }).click();
  ok((await p.agreed()).stats === false, 'switched off'); await p.keyboard.press('Escape'); const n = p.notes().length;
  await p.evaluate(() => document.querySelector('#b-go').click()); await p.until(() => window.__game()); await p.evaluate(() => document.querySelector('#b-quit').click()); await p.waitForTimeout(300);
  ok(p.notes().length === n, 'and nothing more is sent');
  ok(![...p.hosts].some(x => /google|gstatic/.test(x)), 'no font service is asked'); ok(await p.evaluate(() => document.fonts.check('700 16px "Chakra Petch"')), 'the font comes with the game');
  await p.context().close();
}
console.log('someone who played before, on a TV with a controller');
{
  const p = await open('tv', 1920, 1080, false, { 'brinkline.side': 'us' }); await p.waitForTimeout(500); ok(p.sockets > 0, 'connected at once, as before');
  ok(!p.notes().length, 'but not counted before the notice'); await p.evaluate(() => { window.__pad = 1; }); await p.waitForTimeout(200); await p.press(0);
  ok(await p.on2('#notice'), 'the notice'); await p.shot('notice-tv'); await p.press(15); await p.press(0); await p.waitForTimeout(200);
  const a = await p.agreed(); ok(a.told && !a.stats && await p.on2('#start'), 'switched off with the controller, one step from the other answer');
  await p.context().close();
  const q = await open('old', 1280, 720, false, { 'brinkline.side': 'us' }); await q.hit('#b-press'); await q.hit('#notice [data-doc=privacy]'); await q.evaluate(() => { window.__pad = 1; window.__ry = 1; }); await q.waitForTimeout(600);
  ok(await q.evaluate(() => document.querySelector('#doc .panel').scrollTop > 50), 'the stick scrolls the page'); await q.evaluate(() => { window.__ry = 0; }); await q.press(1); ok(await q.on2('#notice'), 'B goes back');
  await q.hit('#b-nt-yes'); const z = await q.agreed(); ok(z.stats && z.told && z.eula === 0, 'OK: counted'); await q.reload(); await q.hit('#b-press'); ok(await q.on2('#start'), 'told once');
  await q.hit('#b-go'); await q.until(() => window.__game()); await q.waitForTimeout(400); ok(q.notes().some(n => n.t === 'a') && !q.notes().some(n => n.t === 's'), 'matches count, first steps do not');
  await q.context().close();
}
console.log('the pages by themselves');
{
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), p = await c.newPage();
  for (const k of ['privacy', 'eula']) { await p.goto(url().replace(/index\.html.*/, k + '.html')); const t = await p.innerText('body'); ok(/Attila House Publishing/.test(t) && !/\{\{|undefined/.test(t) && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.seal').complete && document.querySelector('.seal').naturalWidth > 0), k + '.html'); }
}
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(fails ? fails + ' FAILED' : 'all good'); process.exit(fails ? 1 : 0);
