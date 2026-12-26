// Browser test: friends list, presence, invite into a room, ask to join, verified tick.
// Run the relay first:  npm run relay   then: npm run build && RELAY=ws://localhost:8787 node test/friends-ui.mjs
// SHOTS=dir saves screenshots.
// BASE=http://localhost:PORT/index.html (dist served by any web server) is steadier: Chromium sometimes forgets a file:// page's storage.
import { chromium } from 'playwright-core';
const exe = process.env.CHROME || '/opt/pw-browsers/chromium';
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const base = process.env.BASE || 'file:///home/user/brinkline/dist/index.html';
const relay = process.env.RELAY || 'ws://localhost:8787';
const withQ = q => base + '?' + [q, 'relay=' + encodeURIComponent(relay)].filter(Boolean).join('&');
const shots = process.env.SHOTS || '';
const errs = [];
const toFriends = p => p.evaluate(() => document.querySelector('#b-friends').click()); // the Friends card on the start screen's Online tab
let fails = 0;
const ok = (c, what) => { console.log((c ? '  ok   ' : '  FAIL ') + what); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function page(name, opts) {
  const ctx = await browser.newContext(opts);
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(name + ' pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(name + ' console ' + m.text()); });
  return p;
}
const shot = async (p, n) => { if (shots) await p.screenshot({ path: `${shots}/${n}.png` }); };
const waitText = async (p, sel, re, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await p.textContent(sel).catch(() => ''); if (re.test(s || '')) return s; await sleep(50); } return null; };

const A = await page('A', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: shots ? 2 : 1 });
const B = await page('B', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });

await A.goto(withQ(''));
await A.click('#b-press'); await A.evaluate(() => document.querySelector('#b-online').click());
await A.fill('#on-name', 'Attila'); await A.press('#on-name', 'Enter'); await toFriends(A);
const codeTxt = await waitText(A, '#fr-code', /^[A-Z]{3}-[A-Z]{3}$/);
ok(codeTxt, `A has a friend code (${codeTxt})`);
const code = codeTxt.replace('-', '');

// B opens A's WhatsApp link: a request goes out on its own
await B.addInitScript(() => { if (!localStorage.getItem('brinkline.name')) localStorage.setItem('brinkline.name', 'Bea'); }); // before the account is made: the account keeps its first name
await B.goto(withQ('friend=' + code));
await B.tap('#b-press'); await B.evaluate(() => document.querySelector('#b-online').click()); await toFriends(B);
ok(await waitText(B, '#fr-list', /Attila.*request sent/), 'B: request to Attila sent from the link');
ok(await waitText(A, '#fr-list', /Bea.*wants to be friends/), 'A: Bea wants to be friends');
await shot(A, 'pc-request');
await A.click('#fr-list .fr');
await A.waitForSelector('#friend.show');
await A.click('#fd-acts .mb.primary'); // Accept
ok(await waitText(A, '#fr-list', /Bea.*online/), 'A sees Bea online');
ok(await waitText(B, '#fr-list', /Attila.*online/), 'B sees Attila online');
await shot(B, 'phone-friends');

// A makes a room and invites B (back from Friends to the Online tab)
await A.evaluate(() => document.querySelector('#b-on-back').click()); await A.waitForSelector('#start.show');
await A.click('#b-create');
await A.waitForSelector('#lobby.show');
ok(await waitText(B, '#fr-list', /Attila.*in a room · seat free/), 'B sees Attila in a room with a free seat');
await A.keyboard.press('i');
await A.waitForSelector('#invite.show');
await shot(A, 'pc-invite-list');
await A.click('#iv-list .fr');
ok(await waitText(A, '#iv-list', /invited/), 'A: Bea marked invited');
await B.waitForSelector('#incoming.show');
ok(/Attila invites you/.test(await B.textContent('#in-title')), 'B gets the invite');
await shot(B, 'phone-invite');
await B.tap('#b-in-yes');
await B.waitForSelector('#lobby.show');
ok(await waitText(A, '#lb-seats', /Bea [A-Z]{3}-[A-Z]{3} ✓ friend/), 'A sees Bea in the room with her friend code and the friend tick');
await A.click('#b-iv-back').catch(() => {});
await A.waitForSelector('#lobby.show');
await shot(A, 'pc-lobby-tick');

// B leaves, then asks to join; A lets B in; B joins on its own
await B.tap('#b-leave');
await B.waitForSelector('#start.show'); await toFriends(B); await B.waitForSelector('#online.show');
await waitText(B, '#fr-list', /seat free/);
await B.tap('#fr-list .fr');
await B.waitForSelector('#friend.show');
await B.tap('#fd-acts .mb.primary'); // Ask to join
await A.waitForSelector('#incoming.show');
ok(/Bea wants to join/.test(await A.textContent('#in-title')), 'A is asked to let Bea in');
await A.click('#b-in-yes');
await B.waitForSelector('#lobby.show', { timeout: 5000 }).catch(() => {});
ok(await B.isVisible('#lobby.show'), 'B joined the room after A let them in');

// backup screen
await B.tap('#b-leave'); await B.waitForSelector('#start.show'); await toFriends(B); await B.waitForSelector('#online.show');
await B.tap('#b-fr-me'); await B.waitForSelector('#me.show'); await B.tap('[data-mtab=signin]');
await B.tap('#b-me-show');
ok(/^[A-Z]{5} [A-Z]{5} [A-Z]{5} [A-Z]{5}$/.test(await B.textContent('#me-key')), 'backup code shows as 4 groups of 5');
// sign in on another device: B makes a code, a fresh browser types it and becomes Bea
await B.tap('#b-me-link');
ok(await waitText(B, '#me-link', /Sign-in code: [A-Z]{3}-[A-Z]{3}/), 'B shows a sign-in code with a countdown');
await shot(B, 'phone-signin-code');
const linkCode = (await B.textContent('#me-link')).match(/([A-Z]{3})-([A-Z]{3})/).slice(1).join('');
const N = await page('N', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: shots ? 2 : 1 });
await N.goto(withQ('')); await N.click('#b-press'); await N.evaluate(() => document.querySelector('#b-online').click());
await N.fill('#on-name', 'Someone'); await N.press('#on-name', 'Enter'); await toFriends(N); await N.waitForSelector('#online.show');
await sleep(500);
await N.click('#b-fr-me'); await N.waitForSelector('#me.show'); await N.click('[data-mtab=signin]');
await N.click('#b-me-uselink'); await N.waitForSelector('#join.show');
await N.keyboard.type(linkCode); await N.click('#b-join-go');
ok(await waitText(N, '#me-note', /Signed in as Bea/), 'the new device is signed in as Bea');
ok(await waitText(N, '#me-code', new RegExp(await B.textContent('#me-code'))), 'with Bea\'s friend code');
await shot(N, 'pc-signed-in');
// sign in with a phone: an "Xbox" shows a QR code, B (signed in as Bea) opens the scanned link and approves
const X = await page('X', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: shots ? 2 : 1, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox Series X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0' });
await X.goto(withQ('')); await X.click('#b-press'); await X.evaluate(() => document.querySelector('#b-online').click());
await X.fill('#on-name', 'Couch'); await X.press('#on-name', 'Enter'); await toFriends(X); await X.waitForSelector('#online.show');
await sleep(500);
await X.click('#b-fr-me'); await X.waitForSelector('#me.show'); await X.click('[data-mtab=signin]');
await X.click('#b-me-pair');
ok(await waitText(X, '#me-qr-text', /approve this Xbox\. Code [A-Z]{3}-[A-Z]{3}/), 'the Xbox shows a QR code and its code');
ok(await X.isVisible('#me-qr .qr svg'), 'QR code is drawn');
await shot(X, 'xbox-qr');
const pcode = (await X.textContent('#me-qr-text')).match(/Code ([A-Z]{3})-([A-Z]{3})/).slice(1).join('');
await B.goto(withQ('pair=' + pcode));
await B.waitForSelector('#pairq.show', { timeout: 8000 }).catch(() => {});
ok(/Sign in your Xbox as Bea\?/.test(await B.textContent('#pq-title')), 'the phone asks: Sign in your Xbox as Bea?');
await shot(B, 'phone-approve');
await B.tap('#b-pq-yes');
ok(await waitText(X, '#me-code', new RegExp(await B.textContent('#fr-code'))), 'the Xbox is now signed in as Bea');
await shot(X, 'xbox-signed-in');
await shot(B, 'phone-backup');

// hidden 4-way area: no button normally; ?4way shows it; location hint; a claim waits for Attila
ok(!(await A.isVisible('#b-4way')), 'no 4-way button for ordinary players');
const W = await page('W', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: shots ? 2 : 1 });
await W.goto(withQ('4way')); await W.click('#b-press'); await W.evaluate(() => document.querySelector('#b-online').click());
await W.fill('#on-name', 'Wasp'); await W.press('#on-name', 'Enter'); await toFriends(W); await W.waitForSelector('#online.show');
ok(await W.isVisible('#b-4way'), 'opening the game once with ?4way shows the 4-way button');
await sleep(500); await W.click('#b-4way'); await W.waitForSelector('#fourway.show');
ok(await waitText(W, '#fw-body', /Shaolin Wasp.*looks like you/), 'Australia: Shaolin Wasp looks like you (relay GEO_C=AU)');
await shot(W, 'pc-4way-claim');
await W.click('[data-code="c-wasp"]');
ok(await waitText(W, '#fw-body', /waiting for Attila/), 'claim sent: waiting for Attila');
ok(!(await W.evaluate(() => location.search.includes('4way'))), 'the ?4way flag is removed from the address');

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all friends UI checks passed');
process.exit(fails ? 1 : 0);
