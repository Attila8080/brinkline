const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] });
  const all = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  await Promise.all(Object.entries(all).map(async ([u, jobs]) => {
    const p = await b.newPage(); p.on('pageerror', e => console.log('err', u, e.message));
    await p.goto('file://' + path.join(__dirname, 'render-game.html') + '?u=' + u); await p.waitForFunction('window.ready', null, { timeout: 30000 });
    const dir = path.join(__dirname, 'outg', u); fs.mkdirSync(dir, { recursive: true });
    for (const j of jobs) { const d = await p.evaluate(o => window.shot(o), j); fs.writeFileSync(path.join(dir, j.name + '.png'), Buffer.from(d.split(',')[1], 'base64')); }
    await p.close(); console.log('done', u, jobs.length);
  }));
  await b.close();
})();
