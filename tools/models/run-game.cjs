// node run-game.cjs jobs-game.json [key ...]   renders every job into outg/<key>/ (art) and outg/<key>/<name>.m.png (team mask)
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const all = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), only = process.argv.slice(3);
  const queue = []; for (const [u, jobs] of Object.entries(all)) { if (only.length && !only.includes(u)) continue; for (let i = 0; i < jobs.length; i += 100) queue.push([u, jobs.slice(i, i + 100)]); }
  const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'];
  await Promise.all([0, 1, 2, 3].map(async () => { const b = await chromium.launch({ args });
    for (let it; (it = queue.shift());) { const [u, jobs] = it, p = await b.newPage(); p.on('pageerror', e => console.log('err', u, e.message)); p.on('console', m => m.type() === 'error' && console.log(u, m.text().slice(0, 600))); const t = Date.now();
      await p.goto('file://' + path.join(__dirname, 'render-game.html') + '?u=' + (jobs[0].u || u) + (jobs[0].n ? '&n=' + jobs[0].n : '') + (jobs[0].clan ? '&clan=' + jobs[0].clan : '')); await p.waitForFunction('window.ready', null, { timeout: 60000 });
      const dir = path.join(__dirname, 'outg', u); fs.mkdirSync(dir, { recursive: true });
      for (const j of jobs) { const r = await p.evaluate(o => window.shot(o), j); r.forEach((d, i) => fs.writeFileSync(path.join(dir, j.name + (i ? '.m' : '') + '.png'), Buffer.from(d.split(',')[1], 'base64'))); }
      await p.close(); console.log('done', u, jobs.length, ((Date.now() - t) / 1000).toFixed(0) + 's'); }
    await b.close(); }));
})();
