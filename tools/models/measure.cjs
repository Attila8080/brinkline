const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] });
  const out = {};
  // cn:guard, ash:raider = model n of cn.js, ash.js; al:hound:elders = the same unit of another alien clan; veil_hq=al-bld:hq:veil = under a key of its own
  for (const arg of process.argv.slice(2)) { const [own, u] = arg.includes('=') ? arg.split('=') : ['', arg], [file, cn, clan] = u.includes(':') ? u.split(':') : ['', ''];
    const p = await b.newPage(); p.on('pageerror', e => console.log('err', u, e.message));
    await p.goto('file://' + path.join(__dirname, 'render-game.html') + '?u=' + (cn ? file + '&n=' + cn + (clan ? '&clan=' + clan : '') : u.includes('-') ? 'props&n=' + u : u)); await p.waitForFunction('window.ready', null, { timeout: 20000 });
    out[own || (clan ? clan + '_' : '') + (cn ? cn.replace('-', '_') : u)] = await p.evaluate(() => window.measure()); await p.close(); }
  console.log(JSON.stringify(out)); await b.close();
})();
