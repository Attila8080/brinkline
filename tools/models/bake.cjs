// node bake.cjs hq garage trench=cn:trench al_hq=al-bld:hq@veil ...   (key[=file[:name][@clan]])
// Writes ../../mesh/<key>.bin and .webp (and <key>_turret.*) for the models the game draws live (src/live3d.ts).
// The key must already be in src/models-data.ts: its scale S decides how fine the texture is.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const data = fs.readFileSync(path.join(__dirname, '../../src/models-data.ts'), 'utf8'), out = path.join(__dirname, '../../mesh'); fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] }), queue = process.argv.slice(2);
  await Promise.all([0, 1, 2].map(async () => { for (let it; (it = queue.shift());) {
    const [key, spec = key] = it.split('='), [, u, n, clan] = /^([^:@]+)(?::([^@]+))?(?:@(.+))?$/.exec(spec), sm = new RegExp(`^  ${key}: \\{"S":([\\d.]+)`, 'm').exec(data), S = sm && +sm[1], p = await b.newPage(), t = Date.now();
    if (!S) throw new Error(key + ' is not in src/models-data.ts yet: run measure.cjs, gen_jobs.py and assemble.py first');
    p.on('pageerror', e => console.log('err', key, e.message)); p.on('console', m => m.type() === 'error' && console.log(key, m.text().slice(0, 800)));
    await p.goto('file://' + path.join(__dirname, 'render-game.html') + `?u=${u}` + (n ? `&n=${n}` : '') + (clan ? `&clan=${clan}` : '')); await p.waitForFunction('window.ready', null, { timeout: 60000 });
    await p.addScriptTag({ path: path.join(__dirname, 'bake.js') });
    for (const m of await p.evaluate(o => window.bake(o), { S })) {
      const f = path.join(out, key + (m.tur ? '_turret' : '')), head = Buffer.alloc(32), i16 = a => Buffer.from(new Int16Array(a).buffer), u16 = a => Buffer.from(new Uint16Array(a).buffer);
      if (m.vert.length > 65535) throw new Error(key + ': too many points');
      // header: points, solid indices, see-through indices, line points (uint32), size in metres, line strength (float32), light columns, rows
      [m.vert.length, m.solid.length, m.glass.length, m.lines.length].forEach((v, i) => head.writeUInt32LE(v, i * 4)); head.writeFloatLE(m.ext, 16); head.writeFloatLE(m.line, 20); head.writeUInt32LE(m.cols, 24); head.writeUInt32LE(m.rows, 28);
      const pad = a => (a.length % 2 ? [...a, 0] : a);
      fs.writeFileSync(f + '.bin', Buffer.concat([head, i16(m.vert.flatMap(v => v.slice(0, 4))), u16(m.vert.flatMap(v => v.slice(4))), i16(m.lines.flatMap(v => [...v, 0])), u16(pad([...m.solid, ...m.glass]))]));
      const png = f + '.tmp.png'; fs.writeFileSync(png, Buffer.from(m.img.split(',')[1], 'base64')); execFileSync('python3', ['-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2],quality=84,method=6)', png, f + '.webp']); fs.unlinkSync(png);
      console.log(key + (m.tur ? '_turret' : ''), m.tris, 'triangles', m.vert.length, 'points', m.lines.length / 2, 'lines', `${m.w * m.cols}x${m.h * m.rows}`, m.D + ' px/m', (fs.statSync(f + '.bin').size / 1024).toFixed(0) + ' + ' + (fs.statSync(f + '.webp').size / 1024).toFixed(0) + ' KB', ((Date.now() - t) / 1000).toFixed(0) + 's'); }
    await p.close(); } }));
  await b.close();
})();
