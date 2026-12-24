const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] });
  const out = {};
  for (const u of process.argv.slice(2)) { const cn = u.startsWith('cn:') ? u.slice(3) : ''; const p = await b.newPage(); p.on('pageerror', e => console.log('err', u, e.message));
    await p.goto('file://' + path.join(__dirname, 'render-game.html') + '?u=' + (cn ? 'cn&n=' + cn : u.includes('-') ? 'props&n=' + u : u)); await p.waitForFunction('window.ready', null, { timeout: 20000 });
    out[cn ? cn.replace('-', '_') : u] = await p.evaluate(() => window.measure()); await p.close(); }
  console.log(JSON.stringify(out)); await b.close();
})();
