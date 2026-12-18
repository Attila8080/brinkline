// Browser test: friends list, presence, invite into a room, ask to join, verified tick.
// Run the relay first:  npm run relay   then: npm run build && RELAY=ws://localhost:8787 node test/friends-ui.mjs
// SHOTS=dir saves screenshots.
import { chromium } from 'playwright-core';
const exe = process.env.CHROME || '/opt/pw-browsers/chromium';
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const base = process.env.BASE || 'file:///home/user/brinkline/dist/index.html';
const relay = process.env.RELAY || 'ws://localhost:8787';
const withQ = q => base + '?' + [q, 'relay=' + encodeURIComponent(relay)].filter(Boolean).join('&');
const shots = process.env.SHOTS || '';
const errs = [];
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
await A.fill('#on-name', 'Attila'); await A.press('#on-name', 'Enter');
const codeTxt = await waitText(A, '#fr-code', /^[A-Z]{3}-[A-Z]{3}$/);
ok(codeTxt, `A has a friend code (${codeTxt})`);
const code = codeTxt.replace('-', '');

// B opens A's WhatsApp link: a request goes out on its own
await B.goto(withQ('friend=' + code));
await B.evaluate(() => { localStorage.setItem('brinkline.name', 'Bea'); });
await B.reload(); await B.goto(withQ('friend=' + code));
await B.tap('#b-press'); await B.evaluate(() => document.querySelector('#b-online').click());
ok(await waitText(B, '#fr-list', /Attila.*request sent/), 'B: request to Attila sent from the link');
ok(await waitText(A, '#fr-list', /Bea.*wants to be friends/), 'A: Bea wants to be friends');
await shot(A, 'pc-request');
await A.click('#fr-list .fr');
await A.waitForSelector('#friend.show');
await A.click('#fd-acts .mb.primary'); // Accept
ok(await waitText(A, '#fr-list', /Bea.*online/), 'A sees Bea online');
ok(await waitText(B, '#fr-list', /Attila.*online/), 'B sees Attila online');
await shot(B, 'phone-friends');

// A makes a room and invites B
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
await B.waitForSelector('#online.show');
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
await B.tap('#b-leave'); await B.waitForSelector('#online.show');
await B.tap('#b-fr-me'); await B.waitForSelector('#me.show');
await B.tap('#b-me-show');
ok(/^[A-Z]{5} [A-Z]{5} [A-Z]{5} [A-Z]{5}$/.test(await B.textContent('#me-key')), 'backup code shows as 4 groups of 5');
// sign in on another device: B makes a code, a fresh browser types it and becomes Bea
await B.tap('#b-me-link');
ok(await waitText(B, '#me-link', /Sign-in code: [A-Z]{3}-[A-Z]{3}/), 'B shows a sign-in code with a countdown');
await shot(B, 'phone-signin-code');
const linkCode = (await B.textContent('#me-link')).match(/([A-Z]{3})-([A-Z]{3})/).slice(1).join('');
const N = await page('N', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: shots ? 2 : 1 });
await N.goto(withQ('')); await N.click('#b-press'); await N.evaluate(() => document.querySelector('#b-online').click());
await N.fill('#on-name', 'Someone'); await N.press('#on-name', 'Enter'); await N.waitForSelector('#online.show');
await sleep(500);
await N.click('#b-fr-me'); await N.waitForSelector('#me.show');
await N.click('#b-me-uselink'); await N.waitForSelector('#join.show');
await N.keyboard.type(linkCode); await N.click('#b-join-go');
ok(await waitText(N, '#me-note', /Signed in as Bea/), 'the new device is signed in as Bea');
ok(await waitText(N, '#me-code', new RegExp(await B.textContent('#me-code'))), 'with Bea\'s friend code');
await shot(N, 'pc-signed-in');
await shot(B, 'phone-backup');

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all friends UI checks passed');
process.exit(fails ? 1 : 0);
