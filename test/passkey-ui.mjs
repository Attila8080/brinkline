// Browser test: save a passkey, wipe the browser's storage, sign back in with the passkey.
// Uses Chromium's virtual authenticator (like Face ID / a fingerprint that always says yes).
// Run the relay first (npm run relay), build with RELAY_URL=ws://localhost:8787, then: node test/passkey-ui.mjs
import { chromium, devices } from 'playwright-core';
import { createServer } from 'http';
import { readFileSync, existsSync } from 'fs';
import { join, extname } from 'path';
const exe = process.env.CHROME || '/opt/pw-browsers/chromium';
const types = { '.html': 'text/html', '.png': 'image/png', '.webp': 'image/webp', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.json': 'application/json' };
const http = createServer((req, res) => { const f = join('dist', decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/\/$/, '/index.html'); if (!existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); });
await new Promise(r => http.listen(8090, r));
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
let fails = 0; const ok = (c, w) => { console.log((c ? '  ok   ' : '  FAIL ') + w); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitText = async (p, sel, re, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await p.textContent(sel).catch(() => ''); if (re.test(s || '')) return s; await sleep(50); } return null; };
const ctx = await browser.newContext({ ...devices['Pixel 7'] });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const cdp = await ctx.newCDPSession(p);
await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
const url = 'http://localhost:8090/index.html?relay=' + encodeURIComponent('ws://localhost:8787');
const openMe = async () => {
  await p.goto(url); await p.tap('#b-press'); await p.evaluate(() => document.querySelector('#b-online').click());
  await p.evaluate(() => document.querySelector('#b-friends').click()); await p.waitForSelector('#online.show'); await waitText(p, '#fr-code', /[A-Z]{3}-[A-Z]{3}/);
  await p.tap('#b-fr-me'); await p.waitForSelector('#me.show'); await p.tap('[data-mtab=signin]'); await sleep(300);
};
await openMe();
const code = await p.textContent('#me-code');
ok(await p.isVisible('#b-me-pk'), 'Android phone: Save a passkey is offered');
await p.tap('#b-me-pk');
ok(await waitText(p, '#me-note', /Passkey saved/), 'passkey saved');
// wipe the browser's storage, as Safari or a private tab would
await p.evaluate(() => localStorage.clear());
await openMe();
const fresh = await p.textContent('#me-code');
ok(fresh !== code, `after a wipe the browser starts as a new account (${fresh} instead of ${code})`);
await p.tap('#b-me-pkin');
ok(await waitText(p, '#me-note', /Signed in as/), 'Sign in with passkey: welcome back');
ok(await waitText(p, '#me-code', new RegExp(code)), `the same friend code is back (${code})`);
await p.tap('#b-me-pkin');
ok(await waitText(p, '#me-note', /already signed in/), 'signing in again on the same account just says so');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close(); http.close();
console.log(fails ? `${fails} FAILED` : 'all passkey checks passed');
process.exit(fails ? 1 : 0);
