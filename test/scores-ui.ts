// High scores and clans in the browser: phone with touch, TV with a controller, and an online match between two browsers
// that ends with points for both. Starts its own relay with a few made-up players.
// Run: npm run scoresuitest [-- folder for screenshots]
import './env';
import type { Page } from 'playwright-core';
// @ts-ignore: plain JavaScript, as the other browser tests use it
import { chromium as shared } from './browser.mjs';
const chromium = shared as typeof import('playwright-core').chromium;
import { startRelay } from '../server/node-relay';
import { R, tagNorm } from '../src/record';
import { MatchOver, Seat } from '../server/account';

const out = process.argv[2], PORT = 8799; let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const relay = await startRelay(PORT, {}), hub = relay.hub, sql = hub.sql, day = Math.floor(Date.now() / 864e5);

// ---------- made-up players and matches ----------
const names = ['Dust Lord', 'Iron Bea', 'Copper Fox', 'Mike Tango', 'Night Heron', 'Salt Rider', 'Old Badger', 'Quick Silver', 'Red Kestrel', 'Blue Anvil', 'Lone Pike', 'Sandstorm Sam'];
const tags = ['BT81G15022B', '', '', '', '', '', '', '', '', '', '', ''], ABC = 'CDEFGHJKLMNPQRTVWXYZ';
const bots = names.map((n, i) => { const id = (i + 1).toString(16).padStart(2, '0').repeat(12), code = 'BCDF' + ABC[i % 20] + ABC[(i * 7) % 20]; sql('INSERT INTO players(id, khash, code, name, norm, created, seen) VALUES (?, ?, ?, ?, ?, ?, ?)', id, 'h' + i, code, n, tagNorm(n), day, day); return { id, code, name: n }; });
let mid = 1;
const play = (codes: string[], sides: string[], mode = 'score15') => { const seats: Seat[] = codes.map((fc, i) => ({ fc, side: sides[i % sides.length], team: i, foes: ['us'], r: i ? R.loss : R.win, left: false, place: i + 1, score: 14000 - i * 2700 + mid * 13, kills: 5, lost: 5, masts: 1, caps: 0, powers: 1, grade: 60, apm: 40, seat: 0, skip: false, dev: 0, units: [], used: [] })); const over: MatchOver = { id: mid++, secs: 900, mode, size: codes.length === 4 ? 'ffa4' : '1v1', map: 'fault-line', versus: true, bots: false, seats }; hub.result({ players: [], winners: [], over }); };
const clan = (name: string, tag: string, who: number[]) => { sql("INSERT INTO clan(name, norm, tag, badge, open, created, season, pts, peak, w, l, reports) VALUES (?, ?, ?, 'BT81G15022B', 1, ?, ?, 0, 0, 3, 1, 0)", name, tagNorm(name), tag, day - 1, hub.scores.season); const id = sql('SELECT id FROM clan WHERE tag = ?', tag)[0].id; who.forEach((w, i) => sql("INSERT INTO clanpts VALUES (?, ?, '', 0, ?, ?, ?, ?)", id, bots[w].id, hub.scores.season, day, day, i ? 0 : 2)); hub.scores.clans.count(id); };
clan('Iron Wolves', 'IW', [0, 3, 6]); clan('Dust Devils', 'DD', [1, 4]); clan('Night Shift', 'NS', [2, 5, 7, 8, 9]);
for (let r = 0; r < 14; r++) play([0, 1, 2, 3].map(k => bots[(k * k + k * r + r) % 12].code).filter((c, i, l) => l.indexOf(c) === i), ['us', 'china', 'us'], r % 2 ? 'score30' : 'score15');
void tags;

const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] }), errs: string[] = [];
const url = (q = '') => 'file://' + process.cwd() + '/dist/index.html?relay=' + encodeURIComponent('ws://localhost:' + PORT) + (q ? '&' + q : '');
class S { constructor(public p: Page, public touch: boolean) {}
  hit = (s: string) => (this.touch ? this.p.tap(s) : this.p.click(s));
  text = (s: string) => this.p.locator(s).allInnerTexts().then(l => l.join(' | ').replace(/\s+/g, ' '));
  until = (f: string, ms = 6000) => this.p.waitForFunction(f, undefined, { timeout: ms }).then(() => true, () => false);
  shot = async (k: string) => { if (out) { await this.p.waitForTimeout(150); await this.p.screenshot({ path: `${out}/${k}.png`, timeout: 20000 }); } };
  press = async (i: number) => { await this.p.evaluate(i => { (window as any).__b[i] = 1; }, i); await this.p.waitForTimeout(140); await this.p.evaluate(i => { (window as any).__b[i] = 0; }, i); await this.p.waitForTimeout(140); };
  focus = () => this.p.evaluate(() => { const f = document.querySelector<HTMLElement>('.overlay.show .mb.focus'); return f ? f.id || f.dataset.t || f.dataset.code || '' : ''; });
  /** with the D-pad, towards a button */
  go = async (sel: string) => { for (let i = 0; i < 30; i++) { const d = await this.p.evaluate(sel => { const f = document.querySelector('.overlay.show .mb.focus'), t = document.querySelector(sel)!; if (f === t) return 0; if (!f) return 13; const a = f.getBoundingClientRect(), b = t.getBoundingClientRect(), y = b.y + b.height / 2 - a.y - a.height / 2, x = b.x + b.width / 2 - a.x - a.width / 2; return Math.abs(y) > 20 ? (y < 0 ? 12 : 13) : x < 0 ? 14 : 15; }, sel); if (!d) return; await this.press(d); } };
  /** anything cut off or outside the screen */
  cut = () => this.p.evaluate(() => { const s = document.querySelector('.overlay.show')!; return [...s.querySelectorAll<HTMLElement>('button,.tgbox,input')].filter(e => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1)).map(e => e.innerText.slice(0, 30)).join(','); });
}
async function open(name: string, w: number, h: number, touch: boolean, q = '') {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage(), s = new S(p, touch);
  p.setDefaultTimeout(6000);   p.on('pageerror', e => errs.push(name + ': ' + e.message));
  await p.addInitScript(n => { const w = window as any; w.__b = Array(17).fill(0); navigator.getGamepads = () => (w.__pad ? [{ connected: true, buttons: w.__b.map((v: number) => ({ pressed: !!v, value: v })), axes: [0, 0, 0, 0] }] : []) as any; if (!localStorage.getItem('brinkline.name')) localStorage.setItem('brinkline.name', n); }, name);
  await p.goto(url(q)); await p.evaluate(() => document.body.classList.remove('sheets-inline'));
  await s.until("/^[A-Z]{3}-[A-Z]{3}$/.test(document.querySelector('#fr-code').textContent)");
  if (await p.isVisible('#b-press')) await s.hit('#b-press'); if (await p.isVisible('.segb[data-mode=online]')) await s.hit('.segb[data-mode=online]');
  return s;
}
const code = (s: S) => s.p.evaluate(() => document.querySelector('#fr-code')!.textContent!.replace('-', ''));

// ---------- a phone ----------
const P = await open('Ada', 390, 844, true); await P.shot('phone-menu'); ok(!(await P.cut()), 'phone: the online menu fits ' + await P.cut());
const ada = await code(P); for (let i = 0; i < 6; i++) play([ada, bots[i].code, bots[i + 5].code], ['china', 'us']);
await P.hit('#b-scores'); await P.until("document.querySelectorAll('#hs-list .hsr').length > 5");
ok((await P.text('#hs-list .hsr.me')).includes('Ada'), 'phone: the season table, own row marked'); ok(!(await P.cut()), 'phone: it fits ' + await P.cut()); await P.shot('phone-season');
await P.hit('#hs-filter [data-code=side]'); await P.until("document.querySelector('[data-code=side]').textContent.includes('US')"); await P.hit('#hs-filter [data-code=side]');
ok(await P.until("document.querySelectorAll('#hs-list .hsr').length > 0 && document.querySelectorAll('#hs-list .hsr').length < 9"), 'phone: by side');
for (const t of ['skill', 'clans', 'records']) { await P.hit(`#hs-tabs [data-t=${t}]`); ok(await P.until("document.querySelectorAll('#hs-list .hsr').length > 0"), 'phone: ' + t); ok(!(await P.cut()), `phone: ${t} fits ` + await P.cut()); await P.shot('phone-' + t); }
await P.hit('#b-hs-back'); await P.hit('#b-clan'); ok(await P.until("document.querySelectorAll('#cl-body .fr').length === 3"), 'phone: no clan yet, three to ask'); ok(!(await P.cut()), 'phone: fits ' + await P.cut()); await P.shot('phone-noclan');
await P.p.fill('#cl-name', 'Sh1t Lords'); await P.hit('#b-cl-new'); ok(await P.until("document.querySelector('#cl-note').textContent.includes('not allowed')"), 'phone: a rude name is refused, and it says so');
await P.p.fill('#cl-name', ''); await P.p.locator('#cl-name').pressSequentially('Salt Flats Crew'); ok(await P.p.inputValue('#cl-tag') === 'SFC' || await P.p.inputValue('#cl-tag') === 'SL', 'phone: a tag is suggested'); await P.p.fill('#cl-tag', 'sfc'); await P.hit('#b-cl-new');
ok(await P.until("document.querySelector('#cl-title').textContent === 'Salt Flats Crew' && document.querySelectorAll('.clstat').length === 4"), 'phone: a clan is started'); ok(!(await P.cut()), 'phone: the clan fits ' + await P.cut());

// ---------- a TV with a controller, joining by link ----------
const T = await open('Couch', 1920, 1080, false, 'clan=SFC'); await T.p.evaluate(() => { (window as any).__pad = 1; });
ok(await T.until("document.querySelector('#clan.show') && document.querySelector('#cl-body').textContent.includes('press to cancel')"), 'tv: the clan link asks to join');
await P.until("document.querySelector('#cl-body').textContent.includes('Couch')"); await P.shot('phone-request'); ok(!(await P.cut()), 'phone: a request fits ' + await P.cut()); await P.hit('#cl-body [data-code^=y]');
ok(await T.until("document.querySelectorAll('#cl-body .hsr').length === 2"), 'tv: let in');
for (let i = 0; i < 5; i++) play([ada, bots[i].code], ['us']); play([await code(T), bots[8].code, bots[9].code], ['us']);
await P.hit('#b-cl-back'); await P.hit('#b-clan'); await P.until("document.querySelector('.clstat b').textContent !== '0'"); await P.hit('#cl-body [data-code^=m]:not(.me)'); ok(await P.until("!!document.querySelector('.hsact')"), 'phone: a member\'s options'); await P.shot('phone-clan'); ok(!(await P.cut()), 'phone: they fit ' + await P.cut());
await P.p.locator('.hsact .mb', { hasText: 'Make an officer' }).tap(); ok(await T.until("[...document.querySelectorAll('#cl-body [data-code]')].some(e => e.dataset.code === 'inv')"), 'tv: made an officer, can now invite');
await T.press(1); ok(await T.p.isVisible('#start.show'), 'controller: B goes back'); await T.p.waitForTimeout(400); await T.shot('tv-menu'); ok(!(await T.cut()), 'tv: the online menu fits ' + await T.cut());
await T.go('#b-scores');
ok(await T.focus() === 'b-scores', 'controller: reaches High scores'); await T.press(0); await T.until("document.querySelectorAll('#hs-list .hsr').length > 5"); await T.shot('tv-season'); ok(!(await T.cut()), 'tv: fits ' + await T.cut());
for (let i = 0; i < 12; i++) await T.press(13); ok((await T.focus()).startsWith('p'), 'controller: moves down through the rows');
await T.go('#hs-tabs [data-t=clans]'); await T.press(0); ok(await T.until("document.querySelector('#hs-tabs .on').dataset.t === 'clans' && document.querySelectorAll('#hs-list .hsr').length > 0"), 'controller: the clan table'); ok(await T.focus() === 'clans', 'controller: focus stays on the tab'); await T.shot('tv-clans');
await T.press(1); await T.p.click('#b-clan'); await T.until("document.querySelectorAll('.clstat').length === 4"); await T.shot('tv-clan'); ok(!(await T.cut()), 'tv: the clan fits ' + await T.cut());
await T.p.locator('[data-code=clleave]').click(); await T.p.locator('[data-code=clleave]').click(); ok(await T.until("document.querySelector('#cl-title').textContent === 'Clan' && !document.querySelector('#cl-form').hidden"), 'tv: left, after pressing twice');

// ---------- a real online match, both games report, both are told their points ----------
await T.p.click('#b-cl-back'); await T.p.click('#b-create'); await T.until("document.querySelector('#lobby.show')"); const room = (await T.p.textContent('#lb-code'))!.trim();
await P.hit('#b-cl-back'); await P.hit('#b-join'); await P.p.keyboard.type(room); await P.hit('#b-join-go'); await P.until("document.querySelector('#lobby.show')"); await T.until("/Ada/.test(document.querySelector('#lb-seats').textContent)"); await T.p.waitForTimeout(300);
const seats = T.p.locator('#lb-seats .seat'); for (let i = 0; i < await seats.count(); i++) for (let k = 0; k < 6 && /AI/.test(await seats.nth(i).innerText()); k++) { await seats.nth(i).click(); await T.p.waitForTimeout(120); }
const was = hub.scores.mine(hub.byCode(await code(T))!.id).pts; await T.p.click('#b-start'); ok(await T.until("!document.querySelector('.overlay.show')", 15000), 'match: started'); await P.until("!document.querySelector('.overlay.show')", 15000); await T.p.waitForTimeout(1000);
relay.rooms.get(room)!.startedAt -= 10 * 60000; // ten minutes in
await P.p.evaluate(() => document.querySelector<HTMLElement>('#btn-pause')!.click()); await P.p.waitForTimeout(300); await P.p.evaluate(() => document.querySelector<HTMLElement>('#b-surrender')!.click());
for (const [n, s] of [['the winner', T], ['the loser', P]] as const) ok(await s.until("document.querySelector('#over.show') && !document.querySelector('#over-score').hidden", 20000), `match: ${n} sees points on the results: ` + await s.text('#over-score'));
ok(hub.scores.mine(hub.byCode(await code(T))!.id).pts > was, 'match: the winner\'s season points went up'); await P.shot('phone-results'); if (out) await P.p.setViewportSize({ width: 844, height: 390 });
await P.p.evaluate(() => document.querySelector<HTMLElement>('#b-menu')!.click()); await P.until("document.querySelector('#start.show')"); await P.p.setViewportSize({ width: 844, height: 390 }); for (const [id, back] of [['#b-scores', '#b-hs-back'], ['#b-clan', '#b-cl-back']]) { await P.hit(id); await P.p.waitForTimeout(400); ok(!(await P.cut()), 'phone sideways: fits ' + await P.cut()); await P.shot('side' + id.slice(1)); await P.hit(back); }

await P.p.setViewportSize({ width: 390, height: 844 }); await P.hit('#b-account'); ok(await P.until("/season points[^]*skill[^]*Salt Flats Crew/.test(document.querySelector('#ac-score')?.innerText || '')"), 'account page: season points, skill and clan'); await P.p.locator('#ac-score').scrollIntoViewIfNeeded(); await P.shot('phone-account');
ok(!errs.length, 'no errors in the pages ' + errs.join(' / '));
await b.close(); relay.close(); console.log(fails ? fails + ' FAILED' : 'all score screens fine'); process.exit(fails ? 1 : 0);
