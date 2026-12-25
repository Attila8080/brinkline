// Unit voices: lines play (Web Audio) on select / move / attack / APC load, subtitles show, throttle
// works, the joke line comes on the 6th click, and Voices Off silences everything.
// Needs the built game served over http (sound is off for file://):  npm run build && node test/voice.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
const srv = spawn('python3', ['-m', 'http.server', '8765', '-d', 'dist'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
const voiceReqs = []; page.on('response', r => { if (r.url().includes('/audio/voice/')) voiceReqs.push(r.status()); });
// count every voice line actually started through Web Audio
await page.addInitScript(() => {
  window.__starts = 0;
  const orig = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { if (this.buffer && this.buffer.duration < 6 && this.buffer.duration > 0.05) window.__starts++; return orig.apply(this, a); };
});
let ok = true; const check = (name, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name, extra); if (!cond) ok = false; };
await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(400);
await page.click('#b-press'); await page.waitForTimeout(300); await page.click('#b-settings'); await page.waitForTimeout(150);
const MODE_BTN = { 'Vs AI': 'ai', Sandbox: 'sandbox', Online: 'online' };
const pick = async (k, t) => { if (k === 'mode') { await page.click(`[data-mode=${MODE_BTN[t]}]`); await page.waitForTimeout(100); return; } await page.locator(`[data-dd=${k}] button:visible`).first().click(); await page.locator(`[data-dd=${k}] li:visible`, { hasText: t }).first().click(); await page.waitForTimeout(100); };
check('voices + subtitles menus exist', await page.locator('[data-dd=voice]').count() > 0 && await page.locator('[data-dd=subs]').count() > 0);
await pick('subs', 'On');
await pick('sfx', /^\s*0%/); // gunfire also starts buffers: count voices only
await pick('mode', 'Sandbox'); await page.click('#b-go'); await page.waitForTimeout(2500); // preload
check('voice files loaded', voiceReqs.length >= 150 && voiceReqs.every(s => s === 200), `${voiceReqs.length} requests`);
const setup = await page.evaluate(() => {
  const g = window.__game(); const w = g.world; const c = g.cam;
  const t = w.spawnUnit('tank', g.me, c.x, c.y); const r1 = w.spawnUnit('rifle', g.me, c.x + 40, c.y); const r2 = w.spawnUnit('rifle', g.me, c.x + 60, c.y + 20);
  const a = w.spawnUnit('apc', g.me, c.x - 80, c.y);
  const foe = w.spawnUnit('tank', g.me === 0 ? 1 : 0, c.x + 150, c.y + 100);
  window.__ids = { t: t.id, r1: r1.id, r2: r2.id, a: a.id, foe: foe.id };
  return window.__ids;
});
const starts = () => page.evaluate(() => window.__starts);
const sub = () => page.evaluate(() => { const e = document.getElementById('voice-sub'); return { on: e.classList.contains('on'), text: e.textContent }; });
const g = (f, ...a) => page.evaluate(f, ...a);
let s0 = await starts();
await g(() => { const g = window.__game(); g.setSel([window.__ids.t, window.__ids.r1, window.__ids.r2]); });
await page.waitForTimeout(100);
let s1 = await starts(), st = await sub();
check('select speaks once', s1 - s0 === 1, `starts ${s1 - s0}`);
check('rifles outnumber tank so rifle line', st.on && ['Rifles ready.', 'Squad here.', 'On you, Commander.', 'Boots on the line.', 'Say the word.'].includes(st.text), JSON.stringify(st));
await g(() => { const g = window.__game(); for (let i = 0; i < 5; i++) g.setSel([window.__ids.t]); });
check('rapid reselect throttled', (await starts()) - s1 === 0);
await page.waitForTimeout(2500);
s1 = await starts();
await g(() => { const g = window.__game(); const u = g.world.get(window.__ids.t); g.act({ a: 'command', x: u.x + 300, y: u.y - 200 }); });
await page.waitForTimeout(100);
st = await sub();
check('move order speaks', (await starts()) - s1 === 1, JSON.stringify(st));
await page.waitForTimeout(2500);
s1 = await starts();
await g(() => { const g = window.__game(); const f = g.world.get(window.__ids.foe); g.act({ a: 'command', x: f.x, y: f.y }); });
await page.waitForTimeout(100);
st = await sub();
check('attack order speaks', (await starts()) - s1 === 1 && ['Main gun, fire!', 'Hammer them!', 'Target locked, firing!', "Light 'em up!", 'Weapons free!', 'Engaging!'].includes(st.text), JSON.stringify(st));
await page.waitForTimeout(2500);
// super unit wins a mixed group
await g(() => { const g = window.__game(); const c = g.cam; const w = g.world.spawnUnit('warden', g.me, c.x, c.y + 60); g.setSel([w.id, window.__ids.r1, window.__ids.r2]); });
await page.waitForTimeout(100);
st = await sub();
check('warden speaks for a mixed group', ['The Warden stands.', 'Warden online.', 'I am the line.', 'Command me.', 'Unbreakable.'].includes(st.text), JSON.stringify(st));
await page.waitForTimeout(2500);
// 6 clicks on the same unit -> joke line
await g(() => { const g = window.__game(); const u = g.world.get(window.__ids.r1); for (let i = 0; i < 6; i++) g.act({ a: 'pick', x: u.x, y: u.y }); });
await page.waitForTimeout(100);
st = await sub();
check('6th click gives the joke line', st.text === "We've been standing here since breakfast.", JSON.stringify(st));
await page.waitForTimeout(2500);
// APC load line
await g(() => { const g = window.__game(); g.setSel([window.__ids.r1], false, false); const a = g.world.get(window.__ids.a); g.act({ a: 'command', x: a.x, y: a.y }); });
await page.waitForTimeout(100);
st = await sub();
check('APC load line', st.text === 'Everybody in.', JSON.stringify(st));
await page.waitForTimeout(2500);
// under fire: hurt a selected unit on screen
s1 = await starts();
await g(() => { const g = window.__game(); g.setSel([window.__ids.t], false, false); g.world.get(window.__ids.t).hp -= 50; });
await page.waitForTimeout(400);
st = await sub();
check('under fire line', st.text === 'Hull hit, keep going!', JSON.stringify(st));
// voices off: nothing plays
await page.waitForTimeout(2500);
await page.click('#btn-pause'); await page.waitForTimeout(300);
await page.click('#b-p-settings'); await page.waitForTimeout(150); // the pause menu opens the same Settings panel
await pick('voice', /^\s*0%/); await page.click('#b-resume'); await page.waitForTimeout(300);
s1 = await starts();
await g(() => { const g = window.__game(); g.setSel([window.__ids.t]); });
await page.waitForTimeout(200);
check('Voices 0% is silent', (await starts()) - s1 === 0);
await page.screenshot({ path: '/tmp/voice-test.png' });
check('no page errors', !errs.length, errs.join(' | '));
await browser.close(); srv.kill();
process.exit(ok ? 0 : 1);
