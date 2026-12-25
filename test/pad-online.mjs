// Controller-only join: a fake Xbox pad walks the Online tab -> Join with code -> picks letters -> Join.
// Needs a relay: npm run relay, and a build (npm run build). Uses ?relay=ws://localhost:8787
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const url = 'file:///home/user/brinkline/dist/index.html?relay=ws://localhost:8787';
const errs = [];
const host = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await host.goto(url); await host.click('#b-press'); await host.evaluate(() => document.querySelector('#b-online').click()); await host.click('#b-create'); await host.waitForSelector('#lobby.show');
const code = (await host.textContent('#lb-code')).trim();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.on('pageerror', e => errs.push('pageerror ' + e.message));
await page.addInitScript(() => {
  const pad = { id: 'fake xbox', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  window.__pad = pad; navigator.getGamepads = () => [pad];
});
const press = async (i) => { await page.evaluate(i => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await page.waitForTimeout(70); await page.evaluate(i => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await page.waitForTimeout(70); };
const focused = () => page.evaluate(() => { const b = document.querySelector('.overlay.show .mb.focus'); if (!b) return null; const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
const target = t => page.evaluate(t => { const b = [...document.querySelectorAll('.overlay.show .mb')].find(b => b.textContent.trim().startsWith(t)); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, t);
let presses = 0;
async function goTo(t) { // press the D-pad like a person would until the wanted button is highlighted
  for (let i = 0; i < 30; i++) {
    const f = await focused(); if (f && f.t.startsWith(t)) return;
    const g = await target(t);
    const dx = g.x - f.x, dy = g.y - f.y;
    await press(Math.abs(dy) > 10 && !(Math.abs(dx) > 300 && Math.abs(dy) < 120) ? (dy < 0 ? 12 : 13) : (dx < 0 ? 14 : 15)); presses++;
  }
  throw new Error('could not reach ' + t);
}
await page.goto(url);
await page.evaluate(() => document.body.classList.remove('sheets-inline')); // the menu as a player sees it
await page.waitForTimeout(300);
await press(13); // wake the pad (any button)
await press(0); // 'Press A to start' screen
await goTo('Online'); await press(0); // the Online tab holds Create room and Join with code
await goTo('Join with code'); await press(0);
for (const ch of code) { await goTo(ch); await press(0); }
const typed = await page.$$eval('#code-boxes i', is => is.map(i => i.textContent).join(''));
await goTo('Join'); await press(0);
await page.waitForSelector('#lobby.show', { timeout: 5000 });
console.log('code', code, 'typed', typed, 'D-pad presses', presses);
await page.screenshot({ path: '/tmp/pad-lobby.png' });
// choose other powers from the lobby: take the Recon flare out, bring the EMP strike, B back to the room
await goTo('Your powers'); await press(0); await goTo('Recon flare'); await press(0); await goTo('EMP strike'); await press(0); await press(1);
if (!await page.evaluate(() => document.querySelector('#lobby').classList.contains('show'))) errs.push('B did not go back to the lobby');
await host.click('#b-start');
await page.waitForTimeout(1500);
console.log('pad player in game:', await page.evaluate(() => { const g = window.__game(); return { me: g.me, mode: g.mode, tick: g.world.tick, players: g.world.players.map(p => p.name) }; }));
const lo = p => p.evaluate(() => window.__game().world.players.map(p => p.loadout.join()));
const [la, lb] = [await lo(page), await lo(host)], meP = await page.evaluate(() => window.__game().me);
console.log('powers brought', la); if (JSON.stringify(la) !== JSON.stringify(lb) || la[meP] !== 'drop,airstrike,repair,paradrop,emp,barrage') errs.push('the powers picked in the lobby did not reach both players: ' + JSON.stringify(lb));
console.log('errors', errs);
await browser.close();
if (errs.length) process.exit(1);
