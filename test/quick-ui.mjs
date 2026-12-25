// Browser test: Quick Match on a PC and a phone through a local relay.
// Run the relay first:  npm run relay   then: RELAY_URL=ws://localhost:8787 npm run build && node test/quick-ui.mjs
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const url = process.env.BASE || 'file:///home/user/brinkline/dist/index.html';
const out = process.env.OUT || '/tmp';
const errs = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function page(name, opts) {
  const p = await (await browser.newContext(opts)).newPage();
  p.on('pageerror', e => errs.push(name + ' ' + e.message));
  await p.goto(url); await p.click('#b-press'); await p.evaluate(() => document.querySelector('#b-online').click());
  return p;
}
const pc = await page('pc', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
await pc.fill('#on-name', 'Attila8080');
await pc.screenshot({ path: out + '/qm-1-online.png' });
await pc.click('#b-go'); // QUICK MATCH on the Online tab
await pc.waitForSelector('#quick.show');
await sleep(500);
await pc.screenshot({ path: out + '/qm-2-searching.png' });
await sleep(21000); // alone for a while: "Play the AI now" appears
console.log('alone, AI button shown:', await pc.isVisible('#b-qm-ai'));
const phone = await page('phone', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
await phone.fill('#on-name', 'Superdufus');
await phone.tap('#b-go');
await phone.waitForSelector('#quick.show');
await sleep(1500);
console.log('pc status:', await pc.textContent('#qm-status'));
console.log('phone status:', await phone.textContent('#qm-status'));
await pc.screenshot({ path: out + '/qm-3-found-pc.png' });
await phone.screenshot({ path: out + '/qm-4-found-phone.png' });
await pc.waitForFunction(() => window.__game && window.__game(), null, { timeout: 60000 });
await phone.waitForFunction(() => window.__game && window.__game(), null, { timeout: 5000 });
await sleep(4000);
const info = p => p.evaluate(() => { const g = window.__game(); return { tick: g.world.tick, me: g.me, players: g.world.players.map(p => p.name), map: g.world.map.name }; });
console.log('pc', JSON.stringify(await info(pc)));
console.log('phone', JSON.stringify(await info(phone)));
await pc.screenshot({ path: out + '/qm-5-match-pc.png' });
console.log('errors', errs);
await browser.close();
