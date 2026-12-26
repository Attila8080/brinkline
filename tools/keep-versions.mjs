// Recorded matches (src/recording.ts) only play back on the version of the game they were made with. A publish replaces
// the whole site, so this brings over the versions of the last 90 days from the live one. Run after build.mjs:
//   node tools/keep-versions.mjs https://example.com/game/
// A version that can't be fetched is left out with a warning: it can be built again from the repository.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs';

const live = process.argv[2], DAYS = 92, MOST = 100, now = Date.now(); // recordings go after 90 days. MOST: about 200 MB
if (!live) { console.error('Which site?'); process.exit(1); }
const get = async path => {
  for (let i = 0; ; i++) {
    try { const r = await fetch(new URL(path, live)); if (r.ok) return await r.text(); if (r.status === 404) return null; throw new Error(String(r.status)); }
    catch (e) { if (i === 3) throw e; await new Promise(ok => setTimeout(ok, 2000 * 2 ** i)); }
  }
};
const mine = existsSync('dist/v') ? readdirSync('dist/v').filter(b => /^[0-9a-f]{7,40}$/.test(b)) : [];
const save = list => writeFileSync('dist/v/list.json', JSON.stringify(list));
mkdirSync('dist/v', { recursive: true });
const list = mine.map(b => ({ b, at: now, cur: true })); // cur: the version on the site. at: the last day it was, because matches are recorded on it until then
 save(list); // so the list is there even if the rest fails
const old = JSON.parse(await get('v/list.json') || '[]').map(x => (x?.cur ? { b: x.b, at: now } : x)).filter(x => x && /^[0-9a-f]{7,40}$/.test(x.b) && Number.isFinite(x.at) && now - x.at < DAYS * 864e5 && !mine.includes(x.b)).sort((a, b) => b.at - a.at).slice(0, MOST - mine.length);
for (const x of old) {
  const html = await get(`v/${x.b}/index.html`).catch(() => null);
  if (!html || !html.startsWith('<!DOCTYPE html>')) { console.warn(`version ${x.b} could not be fetched`); continue; }
  mkdirSync('dist/v/' + x.b, { recursive: true }); writeFileSync(`dist/v/${x.b}/index.html`, html); list.push(x);
}
save(list); console.log(`${list.length} versions kept`);
