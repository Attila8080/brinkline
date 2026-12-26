// The whole admin console in a real browser, against Cloudflare's own local runtime: both workers, the private link
// between them, a pretend Cloudflare Access, and a pretend phone passkey.
// Run: WRANGLER=/path/to/wrangler node test/admin-ui.mjs [folder for pictures]   (wrangler is not a dependency of the game)
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const shots = process.argv[2] || '', W = process.env.WRANGLER || 'wrangler', root = new URL('..', import.meta.url).pathname;
let fails = 0; const ok = (c, w) => { console.log((c ? '  ok   ' : '  FAIL ') + w); if (!c) fails++; };
const b64 = x => Buffer.from(x).toString('base64url');
const rsa = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', rsa.publicKey)), kid: 't' };
const team = 'http://127.0.0.1:8793';
const certs = createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ keys: [jwk] })); }).listen(8793);
const jwt = async email => { const t = b64(JSON.stringify({ alg: 'RS256', kid: 't' })) + '.' + b64(JSON.stringify({ iss: team, aud: ['A'], email, exp: Date.now() / 1000 + 3600 })); return t + '.' + b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', rsa.privateKey, Buffer.from(t))); };
const data = mkdtempSync(tmpdir() + '/admin-'), procs = [];
async function dev(cfg, port, iport, vars = []) {
  const p = spawn(W, ['dev', '-c', cfg, '--port', port, '--inspector-port', iport, '--persist-to', data, '--test-scheduled', '--show-interactive-dev-session=false', ...vars.flatMap(v => ['--var', v])], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  procs.push(p); let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.out = () => out;
  for (let i = 0; i < 240; i++) { try { await fetch(`http://localhost:${port}/`); return p; } catch { await new Promise(r => setTimeout(r, 250)); } }
  throw new Error('did not start: ' + out);
}
const stop = () => { for (const p of procs) try { process.kill(-p.pid); } catch { /* gone */ } certs.close(); };
try {
  await dev('server/wrangler.toml', 8788, 9331);
  const admin = await dev('server/admin/wrangler.toml', 8790, 9332, ['ADMIN_EMAIL:boss@example.com', 'ADMIN_SETUP_KEY:a long setup key', 'ACCESS_TEAM:' + team, 'ACCESS_AUD:A']);
  const A = 'http://localhost:8790';
  ok((await fetch(A)).status === 403, 'no Access note: refused');
  ok((await fetch(A, { headers: { 'Cf-Access-Jwt-Assertion': await jwt('x@example.com') } })).status === 403, 'another email: refused');
  ok((await fetch(A + '/nightly', { method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': await jwt('boss@example.com') } })).status === 404, 'the nightly job cannot be started from outside');
  for (const p of ['/admin', '/friends/admin', '/hub/admin']) ok((await fetch('http://localhost:8788' + p, { method: 'POST', body: '{"op":"accounts"}' })).status === 404, `the public relay does not answer ${p}`);
  const player = async (name, extra = {}) => { const ws = new WebSocket('ws://localhost:8788/friends', { headers: { Origin: 'http://localhost:1' } }); const got = []; ws.onmessage = e => got.push(JSON.parse(e.data)); await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws')); }); const key = Array.from({ length: 20 }, () => 'ACDEFGHJKMNPQRTUVWXY'[Math.floor(Math.random() * 20)]).join(''); ws.send(JSON.stringify({ k: 'hello', key, name, ...extra })); for (let i = 0; i < 100 && !got.some(m => m.k === 'me' || m.k === 'err'); i++) await new Promise(r => setTimeout(r, 20)); return { ws, got, me: got.find(m => m.k === 'me') }; };
  const ann = await player('Ann'), bob = await player('Bob'); await player('Commander 31');
  ann.ws.send(JSON.stringify({ k: 'add', code: bob.me.code })); await new Promise(r => setTimeout(r, 200)); bob.ws.send(JSON.stringify({ k: 'accept', code: ann.me.code }));
  await player('<img src=x onerror=alert(1)>');
  { // Ann beats Bob in a real room
    const V = /PROTOCOL = (\d+)/.exec((await import('node:fs')).readFileSync(root + 'src/net.ts', 'utf8'))[1], nap = ms => new Promise(r => setTimeout(r, ms));
    const ticket = async p => { p.ws.send(JSON.stringify({ k: 'ticket' })); for (let i = 0; i < 100; i++) { const t = p.got.find(m => m.k === 'ticket'); if (t) return t.t; await nap(20); } };
    const join = q => new Promise(r => { const ws = new WebSocket(`ws://localhost:8788/ws?v=${V}&${q}`, { headers: { Origin: 'http://localhost:1' } }); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.k === 'welcome') r({ ws, you: m.you, code: m.code }); }; });
    const a = await join('create=1&name=a&t=' + await ticket(ann)), b = await join(`code=${a.code}&name=b&t=${await ticket(bob)}`); await nap(200);
    a.ws.send(JSON.stringify({ k: 'start', cfg: { delay: 5, mode: 'ffa', map: 'random', win: 'destroy', players: [{ pid: 0, name: 'a', peer: a.you, team: 0, side: 'us' }, { pid: 1, name: 'b', peer: b.you, team: 1, side: 'china' }] } })); await nap(300);
    for (const p of [a, b]) p.ws.send(JSON.stringify({ k: 'res', w: [a.you], p: 'fault-line', s: [[30, 12, 4, 1, 6, 9000, 0, 0], [12, 30, 2, 0, 3, 1500, 24000, 0]], m: [71, 48] })); await nap(400); a.ws.close(); b.ws.close();
  }

  // match recordings: a match against the computer handed in, and an online one that runs in the background (two minutes of orders at the speed a room allows)
  const V2 = /PROTOCOL = (\d+)/.exec((await import('node:fs')).readFileSync(root + 'src/net.ts', 'utf8'))[1], nap2 = ms => new Promise(r => setTimeout(r, ms)), O = { Origin: 'http://localhost:1' }, BUILD = 'abcdef1234';
  const pass = async p => { p.got.length = 0; p.ws.send(JSON.stringify({ k: 'ticket' })); for (let i = 0; i < 200; i++) { const t = p.got.find(m => m.k === 'ticket'); if (t) return t.t; await nap2(20); } };
  const { gzipSync } = await import('node:zlib'), solo = gzipSync(JSON.stringify({ v: 1, build: BUILD, ver: 1, online: false, end: 7200, marks: [[200, 5]], last: [7200, -1], frames: [[10, 0, [{ t: 'surrender' }]]], cfg: { seed: 9, delay: 2, mode: 'custom', speed: 'normal', map: 'fault-line', win: 'destroy', weather: 'random', supers: true, players: [{ pid: 0, name: 'Ann', peer: 1, team: 0, color: 0, side: 'us' }, { pid: 1, name: 'x', ai: 'normal', team: 1, color: 1, side: 'china' }] } })).toString('base64');
  const hand = async p => (await fetch(`http://localhost:8788/rec?t=${await pass(p)}`, { method: 'POST', headers: O, body: solo })).status;
  ok(await hand(ann) === 404, 'recording: refused before Ann has said yes');
  for (const p of [ann, bob]) p.ws.send(JSON.stringify({ k: 'rec', yes: true })); await nap2(400); ok(bob.got.some(m => m.k === 'rec' && m.yes === true && m.on === true), 'recording: the hub keeps the answer');
  ok(await hand(ann) === 200, 'recording: a match against the computer is taken'); ok((await fetch('http://localhost:8788/rec?w=' + 'a'.repeat(32))).status === 403, 'recording: no page of ours, no answer');
  const room = q => new Promise(r => { const ws = new WebSocket(`ws://localhost:8788/ws?v=${V2}&b=${BUILD}&${q}`, { headers: O }), s = { ws }; ws.onmessage = e => { const m = JSON.parse(e.data); if (m.k === 'welcome') r(Object.assign(s, { you: m.you, code: m.code })); if (m.d?.k === 'start') s.start = m.d; }; });
  const ra = await room('create=1&name=a&t=' + await pass(ann)), rb = await room(`code=${ra.code}&name=b&t=${await pass(bob)}`); await nap2(200);
  ra.ws.send(JSON.stringify({ k: 'start', cfg: { delay: 5, mode: 'ffa', map: 'random', win: 'destroy', players: [{ pid: 0, name: 'a', peer: ra.you, team: 0, side: 'us' }, { pid: 1, name: 'b', peer: rb.you, team: 1, side: 'china' }] } })); await nap2(300);
  ok(ra.start?.rec === true && rb.start?.rec === true, 'recording: both screens are told');
  const online = (async () => { for (let t = 5; t < 2450; t++) { for (const s of [ra, rb]) s.ws.send(JSON.stringify({ k: 'f', t, c: t % 50 ? [] : [{ t: 'surrender' }] })); await nap2(18); } await nap2(200); ra.ws.close(); rb.ws.close(); await nap2(600); })();

  const br = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, extraHTTPHeaders: { 'Cf-Access-Jwt-Assertion': await jwt('boss@example.com') } });
  ctx.setDefaultTimeout(8000); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e))); pg.on('console', m => { if (m.type() === 'error' && !/40[0-9]|favicon/.test(m.text())) errs.push(m.text()); });
  const cdp = await ctx.newCDPSession(pg); await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const shot = async n => { if (shots) await pg.screenshot({ path: `${shots}/${n}.png` }); };
  const yes = async (typed) => { if (typed) await pg.fill('#ask-in', typed); await pg.click('#ask-ok'); await pg.waitForFunction(() => !document.querySelector('#ask').open || document.querySelector('#ask-err').textContent, null, { timeout: 15000 }); const e = await pg.textContent('#ask-err'); if (e) console.log('       ' + e); await pg.waitForTimeout(300); };
  const tab = async t => { const b = pg.locator('nav button:not(#more)').filter({ hasText: new RegExp('^' + t + '\\b') }); if (!await b.isVisible()) await pg.click('#more'); await b.click(); }; // on a phone some sit under More
  await pg.goto(A); await pg.waitForSelector('#setup:not([hidden])'); await shot('1-setup');
  await pg.fill('#setup-key', 'a long setup key'); await pg.click('#b-setup'); await pg.waitForSelector('#q'); ok(true, 'setup key and passkey open the console');
  ok(await pg.locator('.pl').count() === 4, 'four accounts listed'); ok(await pg.locator('.pl img').count() === 0, 'a name with HTML in it stays text');
  await pg.fill('#q', 'ann'); await pg.waitForFunction(() => document.querySelectorAll('.pl').length === 1); ok(true, 'search'); await pg.click('.pl'); await pg.waitForSelector('.one'); await shot('2-account');
  await pg.click('text=Make a recovery code'); await shot('3-ask'); await yes(); const code = (await pg.textContent('.code b')).replace('-', ''); await shot('4-code');
  ok((await player('x', { link: code })).me?.code === ann.me.code, 'the recovery code signs a new device in, through the real relay');
  ok(await pg.locator('.last5 .row').count() === 1 && /United States against China/.test(await pg.textContent('.last5')) && /with Bob/.test(await pg.textContent('.last5')), 'a match from a real room is in the last five');
  await pg.click('text=Cancel it'); await yes(); ok(/2 accounts changed/.test(await pg.textContent('#note')) && /Cancelled/.test(await pg.textContent('.last5 .row')), 'cancelled for both players'); await pg.click('text=Make it a win'); await yes(); ok(/Won/.test(await pg.textContent('.last5 .row')), 'and set right again');
  await pg.click('[aria-label="Give the Ashen expansion"]'); await yes(); ok(await pg.locator('[aria-label="Take back the Ashen expansion"]').count() === 1, 'gives a paid side'); if (shots) await pg.screenshot({ path: `${shots}/4b-results.png`, fullPage: true });
  await tab('Game'); await pg.waitForSelector('text=Side against side'); ok(/United States against China/.test(await pg.textContent('main')) && /100% won · expected 50%/.test(await pg.textContent('main')) && /Fault line, place 1/.test(await pg.textContent('main')), 'the match is in the statistics, through their own store'); await shot('4a-game'); await tab('Accounts'); await pg.waitForSelector('.one');
  // match recordings: the switch, the list, reading and the findings, on Cloudflare's own runtime
  await tab('Game'); await pg.waitForSelector('text=Collect match data'); ok(/1 · 0 online/.test(await pg.textContent('main')) && /2 said yes, 0 said no/.test(await pg.textContent('main')), 'recordings: counted in the console');
  await pg.click('text=Read the new matches'); const link = await pg.getAttribute('#rec-link', 'href'); ok(/^https:\/\/attila8080\.github\.io\/brinkline\/v\/abcdef1234\/#read=[0-9a-f]{32}$/.test(link), 'recordings: the reading link names the version');
  { const t = link.split('=')[1], g = await (await fetch(`http://localhost:8788/rec?r=${t}&b=${BUILD}`, { headers: O })).json(), seat = (side, won) => ({ side, team: won ? 0 : 1, ai: won ? '' : 'normal', won, left: false, first: ['pad', 'barracks', 'rifle'], army: [{ rifle: 4, scout: 1 }, { rifle: 8, tank: 2 }], masts: 60 });
    ok((await fetch(`http://localhost:8788/rec?r=${t}&id=${g.id}`, { method: 'POST', headers: O, body: JSON.stringify({ v: 1, ver: 1, mins: 6, map: 'Fault line', size: 2, lead: 0, winTeam: 0, seats: [seat('us', true), seat('china', false)], falls: [{ min: 6, seat: 1, side: 'china', from: 'us', how: 'destroyed', guns: 2, gun: 1, by: { rifle: 6 }, cost: 450, lost: 2, defenders: 3 }] }) })).status === 200, 'recordings: the finding is taken'); }
  await tab('Game'); await pg.waitForSelector('text=How bases fell'); ok(/China base destroyed by United States at 6 min/.test(await pg.textContent('main')) && /6 Rifle \(450 supply\) · 2 turrets/.test(await pg.textContent('main')), 'recordings: what brought the base down'); if (shots) await pg.screenshot({ path: `${shots}/4e-recordings.png`, fullPage: true });
  { const dl = pg.waitForEvent('download'); await pg.click('main >> text="Save"'); const t = (await import('node:fs')).readFileSync(await (await dl).path(), 'utf8'); ok(JSON.parse(t).v === 1 && !t.includes('Ann'), 'recordings: a file with seat numbers only'); }
  await pg.click('text=Switch off'); await yes(); ok(/Nothing is being collected/.test(await pg.textContent('main')) && await hand(ann) === 404, 'recordings: switched off, and nothing more is taken'); await pg.click('text=Switch on'); await yes(); ok(/Totals and recordings are being collected/.test(await pg.textContent('main')), 'recordings: and on again');
  await online; await tab('Game'); await pg.waitForSelector('text=1 online'); ok(true, 'recordings: an online match through the real room is saved');
  bob.ws.send(JSON.stringify({ k: 'rec', yes: false })); await nap2(400); await tab('Game'); await pg.waitForSelector('text=1 · 0 online'); ok(true, 'recordings: Bob says no, and the one Bob is in is gone');
  await pg.click('text=Delete all recordings now'); await yes('delete'); await pg.waitForSelector('text=No recordings yet'); ok(/China base destroyed/.test(await pg.textContent('main')), 'recordings: deleted now, the findings stay');
  await tab('Accounts'); await pg.waitForSelector('.pl');
  // the test match was too short to earn points, so the card is filled in on the way to the page: looks only
  await pg.route('**/api/do', async r => { const a = await r.fetch(), j = await a.json(); if (j.account) j.account.score = { season: 'October to December 2026', pts: 840, rating: 1112, n: 9, shown: true, disputes: 1, hidden: false }; await r.fulfill({ response: a, json: j }); });
  ann.ws.send(JSON.stringify({ k: 'cl', do: 'new', name: 'Rude Lot', tag: 'RUDE' })); await pg.waitForTimeout(300); const cid = ann.got.filter(m => m.k === 'cl').at(-1).clan.id;
  bob.ws.send(JSON.stringify({ k: 'cl', do: 'ask', id: cid })); bob.ws.send(JSON.stringify({ k: 'cl', do: 'report', id: cid })); await pg.waitForTimeout(200); ann.ws.send(JSON.stringify({ k: 'cl', do: 'let', code: bob.me.code })); await pg.waitForTimeout(300);
  await pg.click('.pl'); await pg.waitForSelector('[aria-label="Open the clan"]'); if (shots) await pg.screenshot({ path: `${shots}/4c-scores.png`, fullPage: true }); await pg.unroute('**/api/do');
  await pg.click('nav >> text=Clans (1)'); await pg.selectOption('.find select', 'reported'); await pg.waitForTimeout(300); await shot('4d-clans'); await pg.click('.pl'); await pg.waitForSelector('text=2 members'); ok(true, 'a reported clan, made through the real relay, with its members'); await shot('4e-clan');
  await pg.click('text=Reset the name'); await yes(); ok(/^Clan \d{4} \[C\d{3}\]$/.test(await pg.textContent('main h2')), 'its name is reset');
  await pg.click('text=Make leader'); await yes(); ok(/Bob/.test(await pg.textContent('.last5 .row')), 'its leader changed'); await pg.click('[aria-label="Remove Ann"]'); await yes(); ok(await pg.locator('.last5 .row').count() === 1, 'a member removed');
  await pg.click('nav >> text=Backups'); await pg.click('text=Back up now'); await pg.waitForSelector('main .row'); ok(true, 'backup made'); await shot('5-backups');
  const dl = pg.waitForEvent('download'); await pg.click('main .row >> text=Download'); await yes('correct horse battery'); const file = await (await dl).path(); ok(!!file, 'a locked copy downloads');
  const text = (await import('node:fs')).readFileSync(file, 'utf8'); ok(!text.includes('Ann') && !text.includes(ann.me.code), 'nothing readable in it');
  await pg.setInputFiles('#file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) }); await pg.waitForSelector('#ask[open]'); await pg.fill('#ask-in', 'wrong password!'); await pg.click('#ask-ok'); await pg.waitForFunction(() => document.querySelector('#ask-err').textContent); ok(/does not open/.test(await pg.textContent('#ask-err')), 'a wrong password does not open it');
  await yes('correct horse battery'); ok(await pg.locator('main .row').count() === 2, 'the right one puts it back in the list');
  await pg.click('nav >> text=Accounts'); await pg.waitForSelector('.one'); await pg.click('text=Delete account'); await pg.waitForSelector('#ask[open]'); ok(await pg.isDisabled('#ask-ok'), 'Delete waits for the friend code');
  await yes(ann.me.code); await pg.waitForSelector('text=Deleted (1)'); await pg.click('nav >> text=Deleted'); await pg.waitForSelector('text=erased in 30 days'); ok(true, 'deleted, with 30 days to undo'); await shot('6-deleted');
  await pg.click('text=Bring back'); await yes(); ok(await pg.locator('text=Nothing waiting').count() === 1, 'brought back');
  await pg.click('nav >> text=Backups'); await pg.click('main .row >> nth=1 >> text=Restore everyone'); await yes('restore'); ok(/Restored everyone/.test(await pg.textContent('#note')), 'restore everyone, on the real database');
  ok((await fetch(A + '/cdn-cgi/handler/scheduled?cron=0+3+*+*+*').then(r => r.status)) === 200 && (await new Promise(r => setTimeout(r, 800)), await pg.click('nav >> text=Log'), await pg.waitForSelector('text=Nightly'), true), 'the nightly job runs and is logged'); await shot('7-log');
  await pg.click('nav >> text=Passkeys'); await pg.waitForSelector('text=You have only one admin passkey'); await shot('8-passkeys');
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.click('nav >> text=Accounts'); await pg.waitForSelector('.split');
  if (await pg.isVisible('.back')) await pg.click('.back'); await pg.fill('#q', ''); await pg.waitForFunction(() => document.querySelectorAll('.pl').length === 4); await pg.evaluate(() => document.activeElement.blur()); await shot('9-phone-list'); await pg.click('#more'); await shot('9b-phone-more'); await pg.click('#more');
  for (const t of ['Clans', '4-way', 'Names', 'Backups', 'Game', 'Log', 'Passkeys', 'Accounts']) { await tab(t); await pg.waitForTimeout(300); const w = await pg.evaluate(() => document.documentElement.scrollWidth); ok(w <= 390, `fits a phone: ${t} (${w})`); }
  await pg.click('.pl >> nth=1'); await pg.waitForSelector('.one'); ok(!await pg.isVisible('#q') && await pg.isVisible('.back'), 'on a phone a player opens on their own page'); await shot('10-phone-player'); await pg.click('nav >> text=Clans'); await pg.selectOption('.find select', ''); await pg.click('.pl'); await pg.waitForSelector('.last5'); ok(await pg.evaluate(() => document.documentElement.scrollWidth) <= 390, 'fits a phone: a clan'); if (shots) await pg.screenshot({ path: `${shots}/10a-phone-clan.png`, fullPage: true }); await pg.goBack(); await pg.waitForSelector('main .find'); ok(await pg.locator('h2:text-matches("clans?$")').count() === 1, 'the back swipe leaves the clan');
  await pg.click('nav >> text=Accounts'); await pg.waitForSelector('.one'); await pg.click('.back'); await pg.click('.pl:has-text("Ann")'); await pg.waitForSelector('.last5');
  ok(await pg.locator('details[open]').count() === 1, 'on a phone only the first part of an account is open'); await shot('10c-phone-folded'); await pg.goBack(); await pg.waitForSelector('#q:visible'); ok(await pg.locator('.pl').count() === 4, 'the back swipe returns to the list'); await pg.click('.pl:has-text("Ann")'); await pg.waitForSelector('.last5');
  await pg.click('summary:has-text("Last five")'); await pg.click('summary:has-text("Account controls")'); if (shots) await pg.screenshot({ path: `${shots}/10b-phone-results.png`, fullPage: true });
  ok(await pg.evaluate(() => document.documentElement.scrollWidth) <= 390, 'fits a phone: player');
  await tab('Lock'); await pg.waitForSelector('#b-in:not([hidden])'); await shot('11-phone-lock'); await pg.click('#b-in'); await pg.waitForSelector('#q'); ok(true, 'locks, and unlocks with the passkey');
  ok(!errs.length, 'no errors on the page' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  if (fails) console.log(admin.out().slice(-3000));
  await br.close();
} catch (e) { fails++; console.error(e); for (const p of procs) console.log(p.out().slice(-2500)); } finally { stop(); }
console.log(fails ? `${fails} FAILED` : 'the admin console works end to end');
process.exit(fails ? 1 : 0);
