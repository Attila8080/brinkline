// Voices of the other sides: every line of China and the Ashen has a file that plays, only the player's
// own side is preloaded, and each unit says its own words.  npm run build && node test/voice-sides.mjs
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'child_process';
import { readdirSync } from 'fs';
execFileSync('npx', ['esbuild', 'src/voice-lines.ts', '--format=esm', '--outfile=/tmp/voice-lines.mjs', '--log-level=warning']);
execFileSync('npx', ['esbuild', 'src/data.ts', '--bundle', '--format=esm', '--outfile=/tmp/data.mjs', '--log-level=warning']);
const { VOICE_LINES, SHARED, RACE_LINES } = await import('/tmp/voice-lines.mjs'); const { SIDES } = await import('/tmp/data.mjs');
let ok = true; const check = (name, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name, extra); if (!cond) ok = false; };
const have = new Set(readdirSync('dist/audio/voice', { recursive: true }).filter(f => f.endsWith('.m4a')));
const RACES = ['elders', 'shards', 'veil'], dirs = u => (Object.values(SIDES.veil.trains).flat().includes(u) ? (SHARED.includes(u) ? ['shared/'] : RACES.map(c => c + '/')) : ['']); // the aliens' lines sit in a folder per race, under the units' base names
const want = Object.entries(VOICE_LINES).flatMap(([u, evs]) => Object.entries(evs).flatMap(([e, l]) => l.flatMap((_, i) => dirs(u).map(d => `${d}${u}_${e}_${i + 1}.m4a`))));
const tongue = f => /^(elders|shards|veil)\/(lang|call)_/.test(f); // alien phrases and creature sounds: no text
check('every line has a file and every file has a line', want.every(f => have.has(f)) && want.length === [...have].filter(f => !tongue(f)).length, `${want.length} lines, ${have.size} files`);
for (const c of RACES) check(`${c}: has alien phrases for select, move and attack, and a creature sound`, ['lang_select_', 'lang_move_', 'lang_attack_', 'call_'].every(p => [...have].some(f => f.startsWith(`${c}/${p}`))));
const srv = spawn('python3', ['-m', 'http.server', '8766', '-d', 'dist'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
for (const [side, boss, race] of [['china', 'tortoise'], ['ashen', 'hauler'], ['elders', 'elders_strider', 'elders'], ['shards', 'shards_strider', 'shards']]) {
  const base = u => u.replace(/^(elders|shards)_/, '');
  const lines = (u, e) => VOICE_LINES[base(u)][e].map((t, i) => (race && RACE_LINES[race]?.[`${base(u)}_${e}_${i + 1}`]) || t); // what this race says
  const units = Object.values(SIDES[side].trains).flat();
  check(`${side}: every unit has lines`, units.every(u => VOICE_LINES[base(u)]?.select?.length === (base(u) === 'hound' ? 3 : 5)), units.join(' '));
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [], files = []; page.on('pageerror', e => errs.push(e.message));
  page.on('response', r => { const m = /audio\/voice\/(.+)$/.exec(r.url()); if (m) files.push([m[1], r.status()]); });
  await page.addInitScript(s => {
    localStorage.setItem('brinkline.core', '1'); localStorage.setItem('brinkline.side', s); localStorage.setItem('brinkline.subs', '1');
    window.__starts = 0; const orig = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { if (this.buffer && this.buffer.duration < 6 && this.buffer.duration > 0.05) window.__starts++; return orig.apply(this, a); };
  }, side);
  await page.goto('http://localhost:8766/index.html'); await page.waitForTimeout(400);
  await page.click('#b-press'); await page.waitForTimeout(300); await page.click('#b-settings'); await page.waitForTimeout(150);
  await page.locator('[data-dd=subs] button:visible').first().click(); await page.locator('[data-dd=subs] li:visible', { hasText: 'On' }).first().click();
  await page.locator('[data-dd=sfx] button:visible').first().click(); await page.locator('[data-dd=sfx] li:visible', { hasText: /^\s*0%/ }).first().click(); // count voices only
  await page.click('[data-mode=sandbox]'); await page.click('#b-go'); await page.waitForTimeout(2500);
  const mine = [...want, ...[...have].filter(tongue)].filter(f => (tongue(f) || units.map(base).includes(f.split('/').pop().split('_')[0])) && (!f.includes('/') || [race, 'shared'].includes(f.split('/')[0])));
  check(`${side}: only its own lines are preloaded`, files.length === mine.length && files.every(([f, s]) => s === 200 && mine.includes(f)), `${files.length} of ${mine.length}`);
  const said = async (kinds, alien = false) => { // alien: force an alien phrase, otherwise force a spoken line
    const n = await page.evaluate(([ks, a]) => { Math.random = () => (a ? 0 : 0.99); const g = window.__game(), c = g.cam; const n = window.__starts; const ids = ks.map((k, i) => g.world.spawnUnit(k, g.me, c.x + i * 50, c.y).id); g.setSel(ids); return n; }, [kinds, alien]);
    await page.waitForTimeout(80);
    return page.evaluate(n => ({ played: window.__starts - n, text: document.getElementById('voice-sub').textContent, on: document.getElementById('voice-sub').classList.contains('on') }), n);
  };
  let spoke = 0;
  for (const u of units) {
    const r = await said([u]);
    if (r.played === 1 && (base(u) === 'hound' || lines(u, 'select').includes(r.text))) spoke++; else console.log('  silent or wrong:', u, JSON.stringify(r));
    await page.waitForTimeout(2300);
  }
  check(`${side}: every unit speaks its own line when picked`, spoke === units.length, `${spoke} of ${units.length}`);
  const r = await said([units[0], units[0], units[0], boss]);
  check(`${side}: the super unit speaks for a mixed group`, r.played === 1 && lines(boss, 'select').includes(r.text), r.text);
  if (race) {
    await page.waitForTimeout(3500);
    const a = await said([units[0]], true);
    check(`${side}: a unit can answer in the alien language, without a subtitle`, a.played === 1 && !a.on, JSON.stringify(a));
    await page.waitForTimeout(3500);
    const b = await said([boss], true);
    check(`${side}: the super unit keeps its own words`, b.played === 1 && lines(boss, 'select').includes(b.text) && b.on, JSON.stringify(b));
  }
  check(`${side}: no page errors`, !errs.length, errs.join(' | '));
  await page.close();
}
await browser.close(); srv.kill();
process.exit(ok ? 0 : 1);
