// The Sign-in page in the browser: a new sign-in is shown to the other devices, the list with Remove, the passkey
// asked for first, a safer QR question, and a TV with a controller. Starts its own relay; passkeys are Chromium's pretend ones.
// Run: npm run waysuitest [-- folder for screenshots]
import './env';
import { chromium, Page } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { startRelay } from '../server/node-relay';

const out = process.argv[2], PORT = 8797, WEB = 8098; let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const relay = await startRelay(PORT, {}), sql = relay.hub.sql;
const web = createServer((q, r) => { const f = 'dist' + decodeURIComponent(new URL(q.url!, 'http://x').pathname).replace(/\/$/, '/index.html'); if (!existsSync(f)) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': /html$/.test(f) ? 'text/html' : /webp$/.test(f) ? 'image/webp' : 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(WEB);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] }), errs: string[] = [];
const XBOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox Series X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
async function open(name: string, w: number, h: number, touch: boolean, ua?: string, keys = true) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: out ? 2 : 1, ...(ua ? { userAgent: ua } : {}) }), p = await c.newPage(); p.setDefaultTimeout(6000);
  p.on('pageerror', e => errs.push(name + ': ' + e.message));
  if (keys) { const d = await c.newCDPSession(p); await d.send('WebAuthn.enable'); await d.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }); }
  await p.addInitScript(n => { const w = window as any; w.__b = Array(17).fill(0); navigator.getGamepads = () => (w.__pad ? [{ connected: true, buttons: w.__b.map((v: number) => ({ pressed: !!v, value: v })), axes: [0, 0, 0, 0] }] : []) as any; if (!localStorage.getItem('brinkline.name')) localStorage.setItem('brinkline.name', n); }, name);
  return new S(p, touch);
}
class S {
  constructor(public p: Page, public touch: boolean) {}
  hit = (s: string) => (this.touch ? this.p.tap(s) : this.p.click(s));
  text = async (s: string) => ((await this.p.textContent(s)) || '').replace(/\s+/g, ' ');
  sees = async (s: string, re: RegExp, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (re.test(await this.text(s)) && await this.p.isVisible(s)) return true; await this.p.waitForTimeout(50); } console.log('     saw: ' + await this.text(s)); return false; };
  shot = async (k: string, el?: string) => { if (!out) return; if (el) await this.p.locator(el).scrollIntoViewIfNeeded(); await this.p.waitForTimeout(150); await this.p.screenshot({ path: `${out}/${k}.png` }); };
  go = async (q = '') => { await this.p.goto(`http://localhost:${WEB}/?relay=${encodeURIComponent('ws://localhost:' + PORT)}${q}`); };
  me = async () => { if (await this.p.isVisible('#b-press')) await this.hit('#b-press'); await this.hit('#b-account'); await this.sees('#me-code', /^[A-Z]{3}-[A-Z]{3}$/); await this.hit('[data-mtab=signin]'); };
  row = (t: string) => `#ac-dev>div:has(b:text-is("${t}"))`;
  fits = async (w: string) => { const bad = await this.p.evaluate(() => [...document.querySelectorAll<HTMLElement>('.overlay.show button,.overlay.show p,.overlay.show b')].filter(e => e.offsetParent && !e.closest('svg') && (e.getBoundingClientRect().right > innerWidth + 1 || (e.tagName === 'BUTTON' && !e.matches('.tagbtn') && e.scrollWidth > e.clientWidth + 1))).map(e => e.id || e.innerText.slice(0, 30)).join()); ok(!bad, w + ' fits ' + bad); };
  press = async (i: number) => { await this.p.evaluate(i => { (window as any).__b[i] = 1; }, i); await this.p.waitForTimeout(140); await this.p.evaluate(i => { (window as any).__b[i] = 0; }, i); await this.p.waitForTimeout(140); };
}

const A = await open('Dust Lord', 390, 844, true, IPHONE); await A.go(); await A.me();
ok(await A.sees('#ac-dev', /First browser and backup code.*This device/), 'the list starts with this browser');
await A.hit('#b-me-pk'); ok(await A.sees('#me-note', /Passkey saved/) && await A.sees('#ac-dev', /Passkey.*Added today/), 'a passkey is saved and listed'); ok(!await A.p.isVisible('#ac-new'), 'nothing is asked about your own change');
const link = async () => { await A.hit('#b-me-link'); await A.sees('#me-link', /Sign-in code/); return (await A.text('#me-link')).match(/: ([A-Z]{3})-([A-Z]{3})/)!.slice(1).join(''); };
const join = async (s: S, code: string) => { await s.go(); await s.me(); await s.hit('#b-me-uselink'); await s.p.keyboard.type(code); await s.hit('#b-join-go'); return s.sees('#me-note', /Signed in as Dust Lord/); };
const P = await open('Visitor', 1280, 800, false); ok(await join(P, await link()), 'a PC signs in with a code');
ok(await A.sees('#ac-new', /Was this you\? Signed in on a PC today/), 'the phone asks: was this you?'); ok(!await P.p.isVisible('#ac-new'), 'the PC itself does not'); await A.fits('phone: the question'); await A.shot('phone-was-this-you', '#ac-new');
await A.hit('#b-me-back'); ok(await A.sees('#b-account', /Check sign-in/), 'and the main menu says so'); await A.shot('phone-menu'); await A.hit('#b-account'); await A.hit('[data-mtab=signin]');
await A.hit('#b-new-ok'); ok(!await A.p.isVisible('#ac-new'), 'answered: it goes away'); await A.go(); await A.me(); ok(!await A.p.isVisible('#ac-new'), 'and stays away after a reload');
await P.hit('#b-me-pk'); ok(await P.sees('#me-note', /Passkey saved/) && await A.sees('#ac-news', /Passkey saved on a PC today/), 'a passkey made on the PC is shown on the phone');
await P.hit('#b-me-key'); await P.hit('#b-me-key'); ok(await P.sees('#me-note', /less than a week/), 'the PC may not sign the phone out: ' + await P.text('#me-note')); await P.shot('pc-too-young');
await A.shot('phone-list', '#ac-dev'); await A.hit(A.row('PC') + ' button'); ok(await A.sees(A.row('PC') + ' button', /Sure\?/), 'Remove asks once more');
await A.hit(A.row('PC') + ' button'); ok(await P.sees('#me-note', /signed out from another device/) && await A.sees('#me-note', /can’t open your account any more/) && !await A.p.isVisible(A.row('PC')), 'the PC is signed out and gone from the list');

const Q = await open('Visitor 2', 1280, 800, false, undefined, false); await join(Q, await link()); await A.sees('#ac-new', /Signed in on a PC/);
await A.hit('#b-new-no'); ok(await A.sees('#b-new-no', /Press again/), 'No asks once more'); await A.hit('#b-new-no'); ok(await A.sees('#me-note', /Everything else is signed out/) && await Q.sees('#me-note', /signed out from another device/) && !await A.p.isVisible('#ac-new'), 'No signs everything else out');
ok(!await A.p.isVisible(A.row('Passkey')), 'with passkeys too');

// a passkey a week old: asked for first
await A.hit('#b-me-pk'); await A.sees('#me-note', /Passkey saved/); sql('UPDATE passkeys SET at = at - 20000'); await A.go(); await A.me();
const checks = () => relay.hub.conns().filter(c => c.att()?.ok).length;
await A.p.waitForTimeout(300); await A.hit('#b-me-pk'); ok(await A.sees('#me-note', /Checked\. Now press/) && checks() === 1, 'saving another passkey asks for the one you have, then for one more press');
await A.hit('#b-me-pk'); ok(await A.sees('#me-note', /already has a passkey|Passkey saved/), 'and goes on: ' + await A.text('#me-note'));
const T = await open('Couch', 1920, 1080, false, XBOX, false); await T.go(); await T.me(); await T.hit('#b-me-pair'); await T.sees('#me-qr-text', /Code/); const code = (await T.text('#me-qr-text')).match(/Code ([A-Z]{3})-([A-Z]{3})/)!.slice(1).join('');
await A.go('&pair=' + code); ok(await A.sees('#pairq', /Did someone send you this link or code\? Press No/), 'the QR question warns about links from others'); await A.fits('phone: the QR question'); await A.shot('phone-qr-question');
await A.p.waitForTimeout(300); const had = checks(); await A.hit('#b-pq-yes'); ok(await T.sees('#me-note', /Signed in as Dust Lord/) && !had, 'yes, with the passkey: the TV is signed in');
await T.p.evaluate(() => { (window as any).__pad = 1; }); await T.press(13); await T.p.waitForTimeout(300); await T.fits('TV: sign-in'); await T.shot('tv-signin');
let hitIt = ''; for (let i = 0; i < 25 && !hitIt; i++) { hitIt = await T.p.evaluate(() => document.querySelector<HTMLElement>('.overlay.show .mb.focus')?.dataset.way || ''); if (!hitIt) await T.press(i % 5 === 4 ? 15 : 13); }
ok(hitIt, 'controller: reaches a Remove button'); await T.press(0); ok(await T.p.evaluate(() => /Sure/.test(document.querySelector('.overlay.show .mb.focus')?.textContent || '')), 'controller: A asks once more, and stays on it'); await T.press(0);
ok(await T.sees('#me-note', /needs your passkey/), 'a TV without the passkey is sent to the phone: ' + await T.text('#me-note'));
ok(!errs.length, 'no page errors ' + errs.join(' | '));
await b.close(); web.close(); relay.close(); console.log(fails ? fails + ' FAILED' : 'all sign-in page tests passed'); process.exit(fails ? 1 : 0);
