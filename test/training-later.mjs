// Training missions 4 to 9: each one set up, its script running (waves, guns, night), its objectives completed
// with test shortcuts, its powers opened, and a lost case. Run: node build.mjs && node test/training-later.mjs [folder for screenshots]
import { chromium } from 'playwright-core';
const out = process.argv[2]; let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const url = 'file://' + process.cwd() + '/dist/index.html';
const c = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: out ? 2 : 1 }), p = await c.newPage(), errs = [];
p.on('pageerror', e => errs.push(e.message));
await p.addInitScript(() => { if (!localStorage.getItem('brinkline.training')) localStorage.setItem('brinkline.training', JSON.stringify({ done: { 'us-t01': 'B', 'us-t02': 'B', 'us-t03': 'B' } })); });
const shot = async n => { if (out) { await p.waitForTimeout(250); await p.screenshot({ path: `${out}/${n}.png` }); } };
const run = secs => p.evaluate(s => { const g = window.__game(); for (let i = 0; i < s * g.hz && !g.over; i++) g.tick(); }, secs);
const obj = async () => { await p.waitForTimeout(150); return p.evaluate(() => document.querySelector('#obj-t').textContent + ' | ' + [...document.querySelectorAll('#obj li')].map(l => (l.className ? l.className + ':' : '') + l.textContent).join(' / ')); };
const ev = (f, a) => p.evaluate(f, a);
const over = () => ev(() => ({ show: document.querySelector('#over').classList.contains('show'), h2: document.querySelector('#over h2').textContent, why: document.querySelector('#over .why').textContent, next: !document.querySelector('#b-next').hidden }));
const units = (o, k) => ev(([o, k]) => [...window.__game().world.ents.values()].filter(e => e.type === 'unit' && e.owner === o && e.hp > 0 && (!k || k.includes(e.kind))).length, [o, k]);
async function open(id, diff = 'normal') {
  await p.goto(url); await p.waitForTimeout(300); await p.click('#b-press'); await p.waitForTimeout(150);
  await p.click('#b-training'); await p.waitForTimeout(150); await p.click('#t-all'); await p.waitForTimeout(150);
  await p.click(`.segt[data-d=${diff}]`);
  await p.click(`[data-mission=${id}]`); await p.waitForTimeout(150);
  const t = await ev(() => document.querySelector('#br-title').textContent);
  await p.click('#br-start'); await p.waitForTimeout(400);
  return t;
}
const killAll = o => ev(o => { for (const e of window.__game().world.ents.values()) if (e.type === 'unit' && e.owner === o) e.hp = 0; }, o);

// ---- 4 Dust Watch ----
let t = await open('us-t04');
let s = await ev(() => { const g = window.__game(), w = g.world; return { guns: [...w.ents.values()].filter(e => e.kind === 'drumfire').length, sight: w.wx.sight, lo: w.players[0].loadout.join(), bld: [...w.ents.values()].filter(e => e.type === 'bld' && e.owner === 0).length }; });
ok(t === 'Dust Watch' && s.guns === 3 && s.lo.includes('spy') && s.bld === 5, `M4 set up: ${s.guns} guns, base of ${s.bld}, powers ${s.lo}`);
ok(/left/.test(await obj()), `M4 clock: ${await obj()}`);
const hp0 = await ev(() => [...window.__game().world.ents.values()].filter(e => e.type === 'bld' && e.owner === 0).reduce((a, e) => a + e.hp, 0));
await run(60);
s = await ev(() => { const w = window.__game().world; return { hp: [...w.ents.values()].filter(e => e.type === 'bld' && e.owner === 0).reduce((a, e) => a + e.hp, 0), sight: w.wx.sight }; });
ok(s.hp < hp0, `M4: the hidden guns shell the base (${Math.round(hp0)} -> ${Math.round(s.hp)} building health), storm sight x${s.sight.toFixed(2)}`);
await shot('m4-shelled');
s = await ev(() => { const g = window.__game(); return { ready: g.powerReady('spy'), why: g.powerReason('spy') }; });
ok(s.ready, `M4: Spy drone ready (${s.why})`);
await ev(() => { for (const e of window.__game().world.ents.values()) if (e.kind === 'drumfire') e.hp = 0; }); await run(2); await p.waitForTimeout(1200);
s = await over(); ok(s.show && s.h2 === 'Mission complete' && s.next, `M4 won: ${s.h2}`);
ok(await ev(() => JSON.parse(localStorage.getItem('brinkline.unlocks')).us.includes('spy')), 'M4 opens Spy drone for good');
// lost on time
for (const d of ['normal', 'hard']) { // left alone: the shells take the base apart, or the clock runs out
  await open('us-t04', d);
  const fell = await ev(() => { const g = window.__game(); for (let i = 0; i < 12 * 60 * g.hz + 40 && !g.over; i++) g.tick(); return Math.round(g.world.tick / g.hz); });
  await p.waitForTimeout(1200); s = await over(); ok(s.h2 === 'Mission failed', `M4 ${d} left alone: lost after ${Math.floor(fell / 60)}:${String(fell % 60).padStart(2, '0')} (${s.why})`);
}

// ---- 5 Hold the Ford ----
t = await open('us-t05');
s = await ev(() => { const w = window.__game().world; return { bld: [...w.ents.values()].filter(e => e.type === 'bld' && e.owner === 0).map(e => e.kind).join(), cp: w.players[0].cp }; });
ok(t === 'Hold the Ford' && /turret/.test(s.bld) && s.cp >= 20, `M5 set up: ${s.bld}, ${s.cp} stars`);
await run(42); let n1 = await units(1);
await run(90); let n2 = await units(1);
ok(n1 >= 2 && n2 >= 1, `M5: waves cross the river (${n1} after wave 1, ${n2} after wave 2)`);
await shot('m5-wave');
// play it out untouched for the full 10 minutes: does a standing base without orders survive? (just reported)
const fell5 = await ev(() => { const g = window.__game(); for (let i = 0; i < 10 * 60 * g.hz && !g.over; i++) g.tick(); return Math.round(g.world.tick / g.hz); });
await p.waitForTimeout(1200); s = await over();
console.log('info M5 left alone with no orders:', s.h2, '-', s.why, 'at', fell5, 's');
if (s.h2 !== 'Mission complete') { // win by shortcut: keep the base alive
  await open('us-t05');
  await ev(() => { const g = window.__game(), w = g.world; for (let i = 0; i < 601 * g.hz && !g.over; i++) { if (i % 10 === 0) for (const e of w.ents.values()) if (e.owner === 1 && e.type === 'unit') e.hp = 0; g.tick(); } });
  await p.waitForTimeout(1200); s = await over();
}
ok(s.h2 === 'Mission complete', `M5 won by holding out: ${s.h2}`);

// ---- 6 Kestrel Burns ----
t = await open('us-t06');
s = await ev(() => { const w = window.__game().world; const u = k => [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0 && e.kind === k).length; return { apc: u('apc'), eng: u('engineer'), foe: [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 1).length, lo: w.players[0].loadout.join() }; });
ok(t === 'Kestrel Burns' && s.apc === 1 && s.eng === 3 && s.foe >= 5 && /screen/.test(s.lo) && /airlift/.test(s.lo), `M6 set up: APC, 3 engineers, ${s.foe} raiders, powers ${s.lo}`);
await run(60); ok(await units(0, ['engineer']) === 3, 'M6: the engineers are safe while you travel (60 s untouched)');
await shot('m6-start');
await ev(() => { const w = window.__game().world; const apc = [...w.ents.values()].find(e => e.kind === 'apc' && e.owner === 0); const op = [...w.ents.values()].find(e => e.kind === 'outpost' && e.owner === 0); for (const e of w.ents.values()) if (e.owner === 1 && e.type === 'unit') e.hp = 0; apc.x = op.x + 120; apc.y = op.y + 120; apc.path = []; apc.anchorX = apc.x; apc.anchorY = apc.y; });
await run(2); ok(/cur:Load all 3/.test(await obj()), `M6 stage 2: ${await obj()}`);
await ev(() => { const g = window.__game(), w = g.world; const apc = [...w.ents.values()].find(e => e.kind === 'apc' && e.owner === 0); g.issue({ t: 'load', ids: [...w.ents.values()].filter(e => e.kind === 'engineer' && e.owner === 0).map(e => e.id), apc: apc.id }); });
await run(25); ok(/cur:Bring the APC/.test(await obj()), `M6 stage 3 after loading: ${await obj()}`);
await ev(() => { const apc = [...window.__game().world.ents.values()].find(e => e.kind === 'apc' && e.owner === 0); apc.maxHp = apc.hp = 99999; }); // the test leaves it alone, without its escort
await run(36); s = await ev(() => [...window.__game().world.ents.values()].filter(e => e.type === 'unit' && e.owner === 1).length);
ok(s > 0, `M6: raiders chase the APC (${s})`);
await shot('m6-chase');
await ev(() => { const w = window.__game().world; const apc = [...w.ents.values()].find(e => e.kind === 'apc' && e.owner === 0); for (const e of w.ents.values()) if (e.owner === 1 && e.type === 'unit') e.hp = 0; apc.x = 360; apc.y = 2140; apc.path = []; apc.anchorX = apc.x; apc.anchorY = apc.y; });
await run(2); await p.waitForTimeout(1200); s = await over(); ok(s.h2 === 'Mission complete', `M6 won: ${s.h2}`);
ok(await ev(() => ['screen', 'airlift'].every(k => JSON.parse(localStorage.getItem('brinkline.unlocks')).us.includes(k))), 'M6 opens Dust screen and Airlift');
await open('us-t06'); await ev(() => { for (const e of window.__game().world.ents.values()) if (e.kind === 'engineer') e.hp = 0; }); await run(2); await p.waitForTimeout(1200);
s = await over(); ok(s.h2 === 'Mission failed' && /engineer/.test(s.why), `M6 lost when an engineer dies (${s.why})`);

// ---- 7 Breach ----
t = await open('us-t07');
s = await ev(() => { const w = window.__game().world; const hq = w.get(w.players[1].hq); return { hp: hq.maxHp, foe: [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 1).length }; });
ok(t === 'Breach' && s.hp > 3000 && s.foe >= 5, `M7 set up: enemy base ${s.hp} hp, ${s.foe} defenders`);
await run(90); await shot('m7-start');
ok((await ev(() => window.__game().world.players[0].alive)), 'M7: your base stands after 90 s untouched');
await ev(() => { const w = window.__game().world, hq = w.get(w.players[0].hq); w.spawnUnit('engineer', 0, hq.x + 200, hq.y); w.spawnUnit('engineer', 0, hq.x + 220, hq.y); });
await run(2); ok(/cur:Capture/.test(await obj()), `M7 stage 2: ${await obj()}`);
await ev(() => { const g = window.__game(), w = g.world, hq = w.get(w.players[1].hq); for (const e of w.ents.values()) if (e.owner === 1 && (e.type === 'unit' || e.kind === 'turret')) e.hp = 0;
  const eng = [...w.ents.values()].filter(e => e.kind === 'engineer' && e.owner === 0); eng.forEach((e, i) => { e.x = hq.x + 90 + i * 30; e.y = hq.y + 90; e.path = []; e.anchorX = e.x; e.anchorY = e.y; });
  g.issue({ t: 'attack', ids: [eng[0].id], target: hq.id }); });
await run(6); s = await obj(); ok(/breached/.test(s), `M7: first engineer breaches (${s})`);
await ev(() => { const g = window.__game(), w = g.world, hq = w.get(w.players[1].hq); const eng = [...w.ents.values()].filter(e => e.kind === 'engineer' && e.owner === 0 && e.hp > 0); g.issue({ t: 'attack', ids: eng.map(e => e.id), target: hq.id }); });
await run(8); await p.waitForTimeout(1200); s = await over(); ok(s.h2 === 'Mission complete', `M7 won by capture: ${s.h2} ${s.why}`);
await open('us-t07'); await ev(() => { const w = window.__game().world; w.get(w.players[1].hq).hp = 0; }); await run(2); await p.waitForTimeout(1200);
s = await over(); ok(s.h2 === 'Mission failed' && /not captured/.test(s.why), `M7 lost if the base is destroyed (${s.why})`);

// ---- 8 Iron Weather ----
t = await open('us-t08');
s = await ev(() => { const w = window.__game().world; return { night: w.night, sight: w.wx.sight, hq: w.players[0].hq, mine: [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0).map(e => e.kind).join(), gen: [...w.ents.values()].some(e => e.kind === 'gen' && e.owner === 1), lo: w.players[0].loadout.join() }; });
ok(t === 'Iron Weather' && s.night === 1 && !s.hq && s.gen && /promote/.test(s.lo) && /aircover/.test(s.lo), `M8 set up: night ${s.night}, no base, ${s.mine}, generator, powers ${s.lo}`);
await run(185); s = await ev(() => window.__game().world.night); ok(s === 1, `M8: still night after 3 minutes (${s})`);
ok(await units(1) > 0, 'M8: the 3:00 raid comes');
await shot('m8-night');
s = await ev(() => { const g = window.__game(), w = g.world, me = [...w.ents.values()].filter(e => e.type === 'unit' && e.owner === 0 && e.hp > 0); const c = me[0]; const before = me.map(e => e.vet).join(); g.issue({ t: 'power', kind: 'promote', x: c.x, y: c.y, dir: 0 }); for (let i = 0; i < 5; i++) g.tick(); return { before, after: me.map(e => e.vet).join(), n: me.length }; });
ok(s.before !== s.after, `M8: Promote works at night with no base (${s.before} -> ${s.after})`);
await ev(() => { for (const e of window.__game().world.ents.values()) if (e.kind === 'gen' && e.owner === 1) e.hp = 0; }); await run(2); await p.waitForTimeout(1200);
s = await over(); ok(s.h2 === 'Mission complete', `M8 won: ${s.h2}`);

// ---- 9 Brinkline ----
t = await open('us-t09');
s = await ev(() => { const w = window.__game().world; return { n: w.players.length, sides: w.players.map(p => p.side).join(), teams: w.teams.join(), lo: w.players[0].loadout.join(), ais: (window.__game().ais || []).length }; });
ok(t === 'Brinkline' && s.n === 4 && s.sides === 'us,ashen,china,ashen' && s.teams === '0,1,0,1' && /cruise/.test(s.lo), `M9 set up: ${s.sides}, teams ${s.teams}, powers ${s.lo}`);
await run(240); await shot('m9-4min');
s = await ev(() => { const w = window.__game().world; return w.players.map(p => p.name + ':' + [...w.ents.values()].filter(e => e.owner === p.id && e.type !== 'unit').length + 'b/' + [...w.ents.values()].filter(e => e.owner === p.id && e.type === 'unit').length + 'u'); });
ok(true, `M9 after 4 min of AI play: ${s.join(', ')}`);
await ev(() => { const w = window.__game().world; w.get(w.players[1].hq).hp = 0; }); await run(3); await p.waitForTimeout(1200);
s = await over(); ok(s.h2 === 'Mission complete' && !s.next, `M9 won when Ashwell's base falls, no Next: ${s.h2}`);
ok(await ev(() => ['tankdrop', 'gunship', 'cruise'].every(k => JSON.parse(localStorage.getItem('brinkline.unlocks')).us.includes(k))), 'M9 opens Tank drop, Gunship run and Cruise missile');
await shot('m9-won');
await p.click('#b-trainmenu'); await p.waitForTimeout(200);
s = await ev(() => [...document.querySelectorAll('#t-list .tcard')].map(b => b.querySelector('.ts').textContent));
ok(s.length === 9 && s.every(x => /^Done/.test(x)), `all nine missions done: ${s.join(' | ')}`);
await shot('menu-all-done');
// the longer briefings fit on a phone, sideways and on a TV
for (const [name, w, h, touch] of [['phone', 390, 844, 1], ['phone-side', 844, 390, 1], ['tv', 1920, 1080, 0]]) {
  const c2 = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch }), q = await c2.newPage();
  await q.addInitScript(() => localStorage.setItem('brinkline.training', JSON.stringify({ done: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map(i => ['us-t0' + i, 'B'])) })));
  await q.goto(url); await q.waitForTimeout(300); await q.click('#b-press'); await q.waitForTimeout(150); await q.click('#b-training'); await q.waitForTimeout(150); await q.click('#t-all'); await q.waitForTimeout(150);
  for (const id of ['us-t04', 'us-t05', 'us-t06', 'us-t07', 'us-t08', 'us-t09']) {
    await q.click(`[data-mission=${id}]`); await q.waitForTimeout(120);
    const r = await q.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth, cut: [...document.querySelectorAll('.overlay.show button,.overlay.show p,.overlay.show li')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).length }));
    ok(!r.wide && !r.cut, `${name}: ${id} briefing fits`);
    if (out && id === 'us-t09') await q.screenshot({ path: `${out}/${name}-brief9.png` });
    await q.click('#br-back'); await q.waitForTimeout(120);
  }
  await c2.close();
}
if (errs.length) ok(false, `errors: ${errs.join(' | ')}`);
await b.close();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
