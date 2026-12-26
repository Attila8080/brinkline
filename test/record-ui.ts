// Match recordings in the browser: the question, the answer in Settings, the Recording mark, handing in a match against
// the computer, Your data, and the pages the admin console opens (watching a recording, reading the new ones).
// Serves dist itself and starts its own relay. Run: npm run recorduitest [-- folder for screenshots]
import './env';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { chromium, Page } from 'playwright-core';
import { startRelay } from '../server/node-relay';

const out = process.argv[2], PORT = 8803, WEB = 8804; let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) fails++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const relay = await startRelay(PORT, {}), recs = relay.recs, build = readdirSync('dist/v').find(x => /^[0-9a-f]{10}$/.test(x))!;
const TYPE: Record<string, string> = { html: 'text/html', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', m4a: 'audio/mp4', svg: 'image/svg+xml', woff2: 'font/woff2' };
const missing: string[] = [];
const web = createServer((q, r) => { let p = decodeURIComponent(new URL(q.url!, 'http://x').pathname).replace('/brinkline/', '/'); if (p.endsWith('/')) p += 'index.html'; const f = 'dist' + p; if (p.includes('..') || !existsSync(f)) { if (!/favicon/.test(p)) missing.push(p); r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': TYPE[f.split('.').pop()!] || 'application/octet-stream' }).end(readFileSync(f)); }).listen(WEB);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] }), errs: string[] = [];
const Q = '?relay=' + encodeURIComponent('ws://localhost:' + PORT), HOME = `http://localhost:${WEB}/brinkline/`;
async function open(w: number, h: number, touch: boolean, url = HOME + Q) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: out ? 2 : 1, acceptDownloads: true }), p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { if (!localStorage.getItem('brinkline.agreed')) localStorage.setItem('brinkline.agreed', JSON.stringify({ v: 1, eula: 1, on: '2026-12-26', stats: false, told: true, fresh: true })); });
  await p.goto(url); await p.evaluate(() => document.body.classList.remove('sheets-inline')); return p;
}
const shot = async (p: Page, k: string) => { if (out) { await p.waitForTimeout(200); await p.screenshot({ path: `${out}/${k}.png` }); } };
const shown = (p: Page, id: string) => p.waitForFunction(id => document.querySelector(id)!.classList.contains('show'), id, { timeout: 5000 }).then(() => true, () => false);
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const note = (p: Page) => p.evaluate(() => document.querySelector('#rec-note')!.textContent!);

console.log('the question, on a phone');
const p = await open(390, 844, true); await p.tap('#b-press');
ok(await shown(p, '#recask'), 'a player who has not answered is asked'); await shot(p, 'question-phone'); ok(await wide(p), 'nothing sticks out');
ok(await p.evaluate(() => document.querySelector('.overlay.show .mb.focus')?.id) === 'b-rec-no', 'No is the button in focus');
await p.tap('#recask [data-doc=privacy]'); ok(await shown(p, '#doc') && /Match recordings/.test(await p.innerText('#doc article:not([hidden])')), 'the privacy page explains it'); await p.tap('#b-doc-back'); ok(await shown(p, '#recask'), 'and back');
await p.tap('#b-rec-no'); ok(await shown(p, '#start'), 'No goes on to the menu'); await p.waitForTimeout(200); ok(recs.sql('SELECT yes FROM say')[0]?.yes === 0, 'the server has the answer');
await p.reload(); await p.tap('#b-press'); await p.waitForTimeout(900); ok(await shown(p, '#start'), 'not asked again');
await p.tap('#b-settings'); await p.tap('#sh-settings [data-tab=privacy]'); ok(/not recorded/.test(await note(p)), 'Settings shows No');
await p.tap('[data-dd=rec] button'); await p.locator('[data-dd=rec] li', { hasText: 'Yes' }).tap(); await p.waitForFunction(() => /You are in 0/.test(document.querySelector('#rec-note')!.textContent!)); ok(recs.sql('SELECT yes FROM say')[0]?.yes === 1, 'changed to Yes there'); await shot(p, 'settings-phone');
await p.tap('#sh-settings [data-shclose]');

console.log('a match against the computer');
await p.tap('#b-go'); await p.waitForFunction(() => (window as any).__game()); await p.waitForTimeout(1500);
ok(await p.isVisible('#rec-on'), 'the Recording mark shows'); await shot(p, 'mark-phone');
await p.evaluate(() => { const g = (window as any).__game(); while (g.world.tick < 6000 && !g.over) g.tick(); g.surrender(); }); ok(await shown(p, '#over'), 'surrendered after five minutes');
await p.waitForTimeout(600); ok(recs.sql('SELECT online FROM rec').length === 1, 'the recording arrived');
await p.evaluate(() => (document.querySelector('#b-menu') as HTMLElement).click()); await p.evaluate(() => (document.querySelector('#b-account') as HTMLElement).click());
{ const dl = p.waitForEvent('download'); await p.evaluate(() => (document.querySelector('#b-me-data') as HTMLElement).click()); const d = JSON.parse(readFileSync((await (await dl).path())!, 'utf8')); ok(d.matchRecordings.length === 1 && d.matchRecordings[0].recording.frames.length > 0, 'Your data has it'); }

console.log('watching');
{
  // a longer match with something to see, played by two bots in this browser's own game code
  const id = recs.sql('SELECT id FROM rec')[0].id, w = (await relay.admin.run('recWatch', { id }));
  ok(w.build === build, 'recorded with the version of this build');
  for (const [name, W, H, touch] of [['computer', 1280, 720, false], ['phone', 390, 844, true]] as const) {
    const v = await open(W, H, touch, `${HOME}v/${build}/${Q}#watch=${w.token}`);
    await v.waitForFunction(() => (window as any).__game(), undefined, { timeout: 15000 }); ok(!v.url().includes('#'), name + ': the version kept under v/ plays it, and the code leaves the address');
    ok(await v.evaluate(() => (window as any).__game().replay && !document.querySelector('.overlay.show')), name + ': straight into the match');
    const hit = (s: string) => (touch ? v.tap(s) : v.click(s)), tick = () => v.evaluate(() => (window as any).__game().world.tick as number);
    await hit('#w-skip'); await hit('#w-skip'); await hit('#w-skip'); await v.waitForFunction(() => (window as any).__game().world.tick >= 3600, undefined, { timeout: 15000 }); ok(true, name + ': three minutes on'); await shot(v, 'watch-' + name);
    await hit('#w-play'); const t = await tick(); await v.waitForTimeout(400); ok(await tick() === t && await v.textContent('#w-play') === 'Play', name + ': paused'); await hit('#w-play');
    await hit('#w-view'); ok(/^View: Seat 1/.test((await v.textContent('#w-view'))!) && await v.evaluate(() => (window as any).__game().seeAs), name + ': as seat 1 sees it'); await shot(v, `watch-seat-${name}`); await hit('#w-view'); ok(await v.evaluate(() => (window as any).__game().me) === 1, name + ': then seat 2'); await hit('#w-view');
    await hit('#w-speed'); await hit('#w-speed'); await hit('#w-speed'); await hit('#w-speed'); await v.waitForFunction(() => /the end/.test(document.querySelector('#w-time')!.textContent!), undefined, { timeout: 25000 }); ok(!/not right/.test((await v.textContent('#w-time'))!), name + ': to the end at 16 times, every check right');
    await hit('#w-again'); ok(await tick() < 200, name + ': from the start'); ok(await wide(v), name + ': nothing sticks out');
    ok(await v.evaluate(() => { const r = document.querySelector('#watchbar')!.getBoundingClientRect(), m = document.querySelector('#mini')!.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && (m.bottom <= r.top || m.right <= r.left); }), name + ': the bar fits and leaves the map free'); await v.context().close();
  }
  ok(!missing.length, 'pictures and sounds are found from there' + (missing.length ? ': ' + missing.slice(0, 3).join() : ''));
  const x = await open(1280, 720, false, `${HOME}v/${build}/${Q}#watch=${'a'.repeat(32)}`); await x.waitForFunction(() => /run out/.test(document.querySelector('#msg h2')!.textContent!)); ok(true, 'a wrong link says it has run out'); await x.context().close();
}
console.log('reading');
{
  recs.sql("INSERT INTO rec(id, at, build, ver, online, secs, map, size, read, d) SELECT 'damaged', at, build, ver, online, secs, map, size, 0, 'AAAA' FROM rec LIMIT 1");
  const t = (await relay.admin.run('recRead', {})).token, v = await open(1280, 720, false, `${HOME}v/${build}/${Q}#read=${t}`);
  await v.waitForFunction(() => /All matches are read/.test(document.querySelector('#msg h2')!.textContent!), undefined, { timeout: 30000 }); ok(/1 here, and 1 that did not/.test((await v.textContent('#msg-text'))!), 'one read, the damaged one left out'); await shot(v, 'reading');
  const r = (await relay.admin.run('recs', {})).recs; ok(r.unread === 0 && r.bad === 1 && r.reports[1].first.length === 0 || r.reports[1].army.length > 0, 'the console has the findings'); await v.context().close();
}
console.log('taking it back');
await p.reload(); await p.tap('#b-press'); await p.waitForTimeout(600); await p.tap('#b-settings'); await p.tap('#sh-settings [data-tab=privacy]'); ok(/You are in 1 recording\b/.test(await note(p)), 'Settings says how many');
recs.sql("DELETE FROM rec WHERE id = 'damaged'"); await p.tap('[data-dd=rec] button'); await p.locator('[data-dd=rec] li', { hasText: 'No' }).tap(); await p.waitForTimeout(300); ok(recs.sql('SELECT id FROM rec').length === 0, 'No deletes them');
ok(!errs.length, 'no errors on the pages' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close(); web.close(); relay.close(); console.log(fails ? `${fails} FAILED` : 'recordings work in the browser'); process.exit(fails ? 1 : 0);
