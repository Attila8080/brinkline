// Browser test: three players in separate browsers (desktop, phone, desktop) through a local relay.
// Run the relay first:  npm run relay   then: RELAY_URL=ws://localhost:8787 npm run build && node test/online.mjs
import { chromium } from 'playwright-core';
const exe = process.env.CHROME || '/opt/pw-browsers/chromium';
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
// BASE: page address; RELAY (optional): relay address passed as ?relay=
const base = process.env.BASE || 'file:///home/user/brinkline/dist/index.html';
const withQ = q => { const extra = process.env.RELAY ? 'relay=' + encodeURIComponent(process.env.RELAY) : ''; const all = [q, extra].filter(Boolean).join('&'); return base + (all ? '?' + all : ''); };
const url = withQ('');
const errs = [];
async function page(name, opts) {
  const ctx = await browser.newContext(opts);
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(name + ' pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(name + ' console ' + m.text()); });
  return p;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const host = await page('host', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const phone = await page('phone', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const pc = await page('pc', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

// the host plays the Drift as the Elders: everyone must see it in the lobby and load that clan's art for the match
await host.addInitScript(() => { localStorage.setItem('brinkline.side', 'drift'); localStorage.setItem('brinkline.clan', 'elders'); });
const clanArt = {}; for (const [n, p] of [['host', host], ['phone', phone], ['pc', pc]]) p.on('request', r => { const m = /art\/(elders|shards)_/.exec(r.url()); if (m) (clanArt[n] ||= new Set()).add(m[1]); });
await host.goto(url);
await host.click('#b-press'); await host.evaluate(() => document.querySelector('#b-online').click());
await host.fill('#on-name', 'Attila');
await host.click('#b-create');
await host.waitForSelector('#lobby.show');
const code = (await host.textContent('#lb-code')).trim();
console.log('room code', code);

// phone joins via shared link
await phone.goto(withQ('room=' + code));
await phone.waitForSelector('#join.show');
await phone.tap('#b-join-go');
// pc joins by typing the code
await pc.goto(url);
await pc.click('#b-press'); await pc.evaluate(() => document.querySelector('#b-online').click());
await pc.fill('#on-name', 'Friend PC');
await pc.click('#b-join');
await pc.keyboard.type(code.toLowerCase());
await pc.keyboard.press('Enter');
await pc.waitForSelector('#lobby.show');
await phone.waitForSelector('#lobby.show');
await sleep(400);
// host: seat 4 is closed -> one press makes it an AI (easy); seat 3 holds the default AI and gave its seat to a person
const seats = await host.$$('#lb-seats .seat');
console.log('seats before', await host.$$eval('#lb-seats .seat', bs => bs.map(b => b.textContent)));
await seats[3].click(); await sleep(200); await (await host.$$('#lb-seats .seat'))[3].click();
await sleep(300);
console.log('host seats', await host.$$eval('#lb-seats .seat', bs => bs.map(b => b.textContent)));
console.log('phone seats', await phone.$$eval('#lb-seats .seat', bs => bs.map(b => b.textContent)));
for (const [n, p] of [['host', host], ['phone', phone], ['pc', pc]]) { const t = await p.$$eval('#lobby .sidebtn', bs => bs.map(b => b.textContent)); if (!/Elders/.test(t[0])) errs.push(`${n} does not see the host's clan: ${t}`); console.log(n, 'sides', t.join(' | ')); }
await host.screenshot({ path: '/tmp/o1-lobby-host.png' });
await phone.screenshot({ path: '/tmp/o2-lobby-phone.png' });
await host.click('#b-start');
await sleep(800);
for (const n of ['host', 'phone', 'pc']) if (!clanArt[n]?.has('elders')) errs.push(n + ' did not load the host\'s clan');
const info = p => p.evaluate(() => { const g = window.__game(); return g && { me: g.me, tick: g.world.tick, players: g.world.players.map(p => p.name), map: g.world.map.name, desync: g.session.desync, hashes: [...g.session.myHashes.entries()].slice(-40) }; });
console.log('host', JSON.stringify((await info(host))).slice(0, 200));
// play a bit: each sends some orders
for (const [p, x] of [[host, 0], [pc, 0]]) {
  await p.keyboard.press('e'); // select all units
  await p.mouse.click(640, 200, { button: 'right' });
}
await phone.tap('[data-a="selectAll"]');
await phone.touchscreen.tap(500, 150);
await sleep(12000);
await host.screenshot({ path: '/tmp/o3-game-host.png' });
await phone.screenshot({ path: '/tmp/o4-game-phone.png' });
const [a, b, c] = [await info(host), await info(phone), await info(pc)];
const common = a.hashes.filter(([t, h]) => b.hashes.some(([t2]) => t2 === t) && c.hashes.some(([t2]) => t2 === t));
const agree = common.every(([t, h]) => b.hashes.find(x => x[0] === t)[1] === h && c.hashes.find(x => x[0] === t)[1] === h);
console.log('ticks', a.tick, b.tick, c.tick, 'me', a.me, b.me, c.me, 'map', a.map, 'common checks', common.length, 'all agree', agree, 'desync', a.desync, b.desync, c.desync);
// pc surrenders -> eliminated screen, match goes on
await pc.keyboard.press('Escape'); await pc.keyboard.press('Escape'); await sleep(200);
await pc.click('#b-surrender');
await sleep(1500);
await pc.screenshot({ path: '/tmp/o5-eliminated.png' });
console.log('pc over title', await pc.textContent('#over h2'), '| host alive', await host.evaluate(() => window.__game().world.players.map(p => p.alive)));
// phone closes its browser -> host gets a toast and an AI takes over
await phone.context().close();
await sleep(2500);
console.log('host toasts', await host.evaluate(() => window.__game().toasts.map(t => t.text)), 'host AI seats', await host.evaluate(() => window.__game().ais.map(a => a.me)));
const t1 = await host.evaluate(() => window.__game().world.tick); await sleep(2000); const t2 = await host.evaluate(() => window.__game().world.tick);
console.log('host still running after drop:', t2 - t1, 'ticks in 2s');
// host surrenders: only the AI is left on the other side -> match over, report
await host.keyboard.press('Escape'); await host.keyboard.press('Escape'); await sleep(200);
await host.click('#b-surrender');
await sleep(1500);
await host.screenshot({ path: '/tmp/o6-report-host.png', fullPage: true });
console.log('host over', await host.textContent('#over h2'), '|', await host.textContent('#over .why'));
console.log('board', await host.$$eval('.board tr', rs => rs.map(r => r.textContent)));
console.log('errors', errs);
await browser.close();
