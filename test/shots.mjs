// node shot.mjs <distdir> <outprefix> [scene,...]  deterministic staged screenshots
import { createRequire } from 'module';
const require = createRequire('/home/user/brinkline/test/x.mjs');
const { chromium } = require('playwright-core');
import http from 'http'; import fs from 'fs'; import path from 'path';
const [dist, out, only] = process.argv.slice(2);
const T = { '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.m4a': 'audio/mp4' };
const srv = http.createServer((q, r) => { const f = path.join(dist, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0);
await new Promise(r => srv.on('listening', r)); const base = 'http://127.0.0.1:' + srv.address().port + '/';
const lineup = `
 for (const e of [...w.ents.values()]) if (e.type==='unit') w.ents.delete(e.id);
 const K=['rifle','rocket','engineer','sniper','scout','apc','tank','artillery','warden','gunship','carrier'];
 const right=[Math.SQRT1_2,-Math.SQRT1_2], down=[Math.SQRT1_2,Math.SQRT1_2];
 let i=0; for(const k of K){ for(const o of [0]){ const col=(i%6)-2.5,row=o*2+(i/6|0); const u=w.spawnUnit(k,o,cx+right[0]*col*95+down[0]*(row-.5)*95,cy+right[1]*col*95+down[1]*(row-.5)*95); u.fx=o?-1:1;u.fy=0; } i++; }
 L(cx,cy,1.55);`;
const baseS = `const hq=w.get(g.pl.hq); const KB=['barracks','garage','pad','airpad','turret','gen']; const wsup=hq; KB.forEach((k,i)=>{const p=w.slotPos(hq,i); const b=w.spawnBld(k,0,p.x,p.y,hq.id,i,true); hq.slots[i]=b.id;});`;
const spots = `const bx=(kind)=>{const l=[...w.map.rocks.filter(r=>(r.kind||'rock')===kind).map(r=>({x:r.x+r.w/2,y:r.y+r.h/2})),...(w.map.blobs||[]).filter(b=>(b.kind||'rock')===kind)];l.sort((a,b)=>Math.hypot(a.x-cx,a.y-cy)-Math.hypot(b.x-cx,b.y-cy));return l[0];};`;
const S = {
  base: { map: 'fault-line', js: baseS + `L(hq.x,hq.y,1.5);` },
  baserot: { map: 'fault-line', js: baseS + `window.__view.rot=window.__view.rotGoal=Math.PI/2; L(hq.x,hq.y,1.5);` },
  site: { map: 'fault-line', js: baseS + `const p=w.slotPos(hq,1); for(const id of [hq.slots[0],hq.slots[1],hq.slots[2]]){const b=w.get(id);b.built=false;b.prog=b.kind==='garage'?300:120;} const bk=w.spawnBld('bunker',0,hq.x+230,hq.y,0,-1,true); L(hq.x+60,hq.y,1.7);` },
  lineup: { map: 'fault-line', run: 40, js: lineup },
  fight: { map: 'fault-line', run: 60, js: `const s=1; for(const [k,dx,dy] of [['tank',-60,-60],['tank',-60,0],['tank',-60,60],['rocket',-110,-30],['rocket',-110,30],['rifle',-100,90],['artillery',-170,0]]) w.spawnUnit(k,0,cx+dx,cy+dy); for(const [k,dx,dy] of [['tank',60,-50],['tank',60,10],['scout',70,70],['rifle',90,-100],['rifle',100,100],['gunship',40,-10]]) w.spawnUnit(k,1,cx+dx,cy+dy); L(cx,cy,1.9);` },
  wreck: { map: 'fault-line', run: 20, js: `let i=0; for (const k of ['tank','apc','scout','artillery','warden','gunship']) { const u=w.spawnUnit(k,i%2,cx-220+i*85,cy+80-i*50); u.fx=.8;u.fy=.6; i++; } window.__kill=()=>{}; g.world.stepK=1; L(cx,cy,1.6);`, mid: `for (const u of [...w.ents.values()]) if(u.type==='unit'&&Math.abs(u.x-cx)<260&&Math.abs(u.y-cy)<260) { u.hp=0; ; }` },
  mast: { map: 'fault-line', js: `const ts=[...w.ents.values()].filter(e=>e.type==='tower'); ts[0].owner=0; ts[0].laser=2; ts[0].gen=1; w.spawnUnit('rifle',0,ts[0].x-40,ts[0].y+20); w.spawnUnit('tank',0,ts[0].x+50,ts[0].y+40); L(ts[0].x,ts[0].y,2.2);` },
  over: { map: 'fault-line', js: baseS + `L(cx,cy,0.55);` },
  grass: { map: 'G', js: spots + `const t=bx('trees')||{x:cx,y:cy}; w.spawnUnit('tank',0,t.x+130,t.y+130); w.spawnUnit('rifle',0,t.x+60,t.y+190); L(t.x,t.y,1.1);` },
  water: { map: 'G', js: spots + `const t=bx('water')||{x:cx,y:cy}; L(t.x,t.y,1.0);` },
  rocky: { map: 'R', js: spots + `const t=bx('rock')||{x:cx,y:cy}; w.spawnUnit('tank',0,t.x+150,t.y+150); w.spawnUnit('tank',1,t.x-130,t.y-130); L(t.x,t.y,1.1);` },
  elev: { map: 'mesa-divide', elev: 1, js: `const G=w.grid; let best=null; for(let i=0;i<G.hgt.length;i++){ if(G.hgt[i]!==16||G.blocked[i])continue; const x=(i%G.cols)*50+25,y=Math.floor(i/G.cols)*50+25; const d=(x-cx)**2+(y-cy)**2; if(!best||d<best.d)best={x,y,d};} for(let k=0;k<4;k++){w.spawnUnit('tank',0,best.x+k*40-60,best.y);} const beh=[]; for(let i=0;i<G.hgt.length;i++){ const x=i%G.cols,y=Math.floor(i/G.cols); if(x<2||y<2)continue; if(G.hgt[i]===0&&!G.blocked[i]&&G.hgt[i+G.cols+1]===16) beh.push([x*50+25,y*50+25]); } beh.sort((a,b)=>Math.hypot(a[0]-best.x,a[1]-best.y)-Math.hypot(b[0]-best.x,b[1]-best.y)); beh.slice(0,8).forEach(([x,y],i)=>w.spawnUnit(i%2?'rifle':'tank',i%3?0:1,x,y)); L(best.x,best.y,0.95);` },
  spires: { map: 'the-spires', elev: 1, js: `L(cx,cy,0.7);` },
  highmoor: { map: 'highmoor', elev: 1, js: `L(cx,cy,0.7);` },
  night: { map: 'fault-line', tod: 'night', js: baseS + `for(const [k,dx,dy] of [['tank',190,40],['scout',200,-60],['rifle',160,90]]) w.spawnUnit(k,0,hq.x+dx,hq.y+dy); L(hq.x+40,hq.y,1.4);` },
  dusk: { map: 'fault-line', tod: 'dusk', js: baseS + `L(hq.x+40,hq.y,1.2);` },
  top: { map: 'fault-line', view: 'top', js: baseS + `L(hq.x,hq.y,1.3);` },
};
export const PL = JSON.parse(fs.readFileSync('/tmp/g/maps.json'));
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const Q = Object.entries(S).filter(([n]) => !only || only.split(',').includes(n));
await Promise.all([0, 1, 2].map(async () => { for (let it; (it = Q.shift());) { const [name, s] = it;
  const mid = PL.alias[s.map] || s.map, n = PL.players[mid] || 2;
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: +(process.env.DSF || 1) }); const p = await ctx.newPage();
  p.on('pageerror', e => console.log(name, 'ERR', e.message));
  await p.addInitScript(([n, mid, elev]) => {
    let s = 7; Math.random = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    localStorage.setItem('brinkline.mapset', elev ? 'elev' : 'flat'); localStorage.setItem('brinkline.map' + n + (elev ? 'e' : ''), mid); localStorage.setItem('brinkline.players', String(n)); localStorage.setItem('brinkline.weather', 'off'); localStorage.setItem('brinkline.muted', '1');
    window.__now = 1000; performance.now = () => window.__now; const q = []; window.requestAnimationFrame = f => q.push(f);
    window.__step = (k = 1) => { for (let i = 0; i < k; i++) { if (window.__clear) { const w = window.__game().world; for (const a of w.vis) a.fill(1); } window.__now += 1000 / 60; const l = q.splice(0); for (const f of l) f(window.__now); } };
  }, [n, mid, s.elev]);
  await p.goto(base + `?view=${s.view || 'iso'}&tod=${s.tod || '0.18'}`); await p.waitForTimeout(700);
  await p.evaluate(() => { __step(2); document.querySelector('#b-press').click(); __step(2); document.querySelector('#b-go').click(); __step(4); });
  const id = await p.evaluate(([js, CL]) => { const g = window.__game(), w = g.world, cx = w.map.w / 2, cy = w.map.h / 2; for (const a of (g.ais || [])) a.update = () => []; const L = (x, y, z) => { g.lookAt(x, y); g.cam.zoom = z; g.clampCam(); g.lookAt(x, y); }; window.__L = L; window.__clear = CL; (new Function('g', 'w', 'cx', 'cy', 'L', js))(g, w, cx, cy, L); if (g.reveal !== undefined) g.reveal = true; return w.map.id; }, [s.js, !s.fog]);
  await p.evaluate(() => __step(2)); await p.waitForTimeout(400);
  await p.evaluate(k => { __step(k); }, s.run || 20);
  if (s.mid) { await p.evaluate(js => { const g = window.__game(), w = g.world; (new Function('g', 'w', 'cx', 'cy', js))(g, w, w.map.w / 2, w.map.h / 2); __step(230); }, s.mid); }
  await p.screenshot({ path: `${out}-${name}.jpg`, quality: 88, type: 'jpeg' });
  const ms = !process.env.PERF ? '-' : await p.evaluate(() => { const t = Date.now(); let c = 0; __step(1); const cv = document.querySelector('canvas'); const x = cv.getContext('2d'); while (Date.now() - t < 1200) { __step(1); x.getImageData(0, 0, 1, 1); c++; } return ((Date.now() - t) / c).toFixed(1); });
  console.log(name, id, ms + ' ms/frame'); await ctx.close();
} }));
await b.close(); srv.close();
