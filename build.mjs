import { build } from 'esbuild';
import { execSync } from 'child_process';
import { rmSync, readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, existsSync } from 'fs';
// RELAY_URL: address of the online game server (set by the deploy workflow). Empty = online play switched off.
const relay = (process.env.RELAY_URL || '').trim();
// BUILD: which published version this is, so a recorded match can be played on the version it was made with (tools/keep-versions.mjs)
let version = (process.env.GITHUB_SHA || '').slice(0, 10);
if (!version) try { version = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().slice(0, 10); } catch { /* not a checkout: nothing is recorded */ }
// art/: every <key>.png or <key>.webp here ships with the game and is registered as the sprite for <key>
const art = existsSync('art') ? readdirSync('art').filter(f => /^[a-z0-9_]+\.(png|webp)$/.test(f)).sort() : [];
// audio/voice/: unit voice lines <unit>_<event>_<n>.m4a (the game only asks for the ones listed here)
// terrain/: painted ground textures <biome>-<layer>.jpg (layers: ground, patch, rocktop, cliff)
const terrain = existsSync('terrain') ? readdirSync('terrain').filter(f => /^[a-z]+-(ground|patch|rocktop|cliff)\.jpg$/.test(f)).sort() : [];
// audio/sfx/: sound effects <key>.m4a (shot_<unit>, boom, death_<cls>, ready, built, thunder)
const sfxFiles = existsSync('audio/sfx') ? readdirSync('audio/sfx').filter(f => /^[a-z0-9_]+\.m4a$/.test(f)).sort() : [];
const voice = existsSync('audio/voice') ? readdirSync('audio/voice').filter(f => /^[a-z0-9]+_[a-z]+_[0-9]+\.m4a$/.test(f)).sort() : [];
// mesh/: models drawn live in 3D, <key>.bin + <key>.webp (tools/models/bake.cjs)
const mesh = existsSync('mesh') ? readdirSync('mesh').filter(f => /^[a-z0-9_]+\.bin$/.test(f) && existsSync('mesh/' + f.replace('.bin', '.webp'))).map(f => f.slice(0, -4)).sort() : [];
// audio/voice/<elders|shards|veil|shared>/: the alien clans' lines, listed as <folder>/<file>
const clans = ['elders', 'shards', 'veil', 'shared', 'training'].filter(d => existsSync('audio/voice/' + d));
for (const d of clans) voice.push(...readdirSync('audio/voice/' + d).filter(f => /^[a-z0-9]+_[a-z]+_[0-9]+\.m4a$/.test(f)).sort().map(f => d + '/' + f));
const r = await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'iife', target: 'es2020', minify: process.argv.includes('--min'), write: false,
  define: { __RELAY_URL__: JSON.stringify(relay), __BUILD__: JSON.stringify(version), __ART__: JSON.stringify(art), __MESH__: JSON.stringify(mesh), __VOICE__: JSON.stringify(voice), __SFX__: JSON.stringify(sfxFiles), __TERRAIN__: JSON.stringify(terrain) } });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
// legal/: the privacy page and the player agreement. Shown inside the game and as pages of their own (privacy.html, eula.html)
const law = JSON.parse(readFileSync('legal/legal.json', 'utf8')), seal = existsSync('ui/seal-light.png') ? '<img class="seal" src="ui/seal-light.png" alt="Seal of ' + law.operator + '" width="240" height="240">' : '';
const legal = Object.fromEntries(['privacy', 'eula'].map(k => [k, (law.draft ? '<p class="draft"><b>Draft.</b> A lawyer has not checked this text yet.</p>' : '') + readFileSync(`legal/${k}.html`, 'utf8')
  .replaceAll('{{OPERATOR}}', law.operator).replaceAll('{{DATE}}', law.date).replaceAll('{{CONTACT}}', law.contact || '[contact address to be added]').replaceAll('{{LAW}}', law.law || '[to be decided]') + seal]));
if (!law.contact || !law.law || law.draft) console.warn('legal/legal.json: ' + [!law.contact && 'no contact address', !law.law && 'no governing law', law.draft && 'still marked as a draft'].filter(Boolean).join(', '));
const page = (title, body) => `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>:root{color-scheme:dark}body{margin:0;background:#14170f;color:#e8eadf;font:17px/1.6 system-ui,sans-serif}main{max-width:70ch;margin:0 auto;padding:24px 18px 60px}h1{font-size:28px;line-height:1.2}h2{font-size:20px;margin:28px 0 6px}a{color:#ffd166}.draft{border:1px solid #ffd166;border-radius:6px;padding:8px 12px;color:#ffd166}.seal{display:block;width:240px;height:240px;margin:36px auto 0}</style></head>
<body><main><p><a href="./">Brinkline</a> · <a href="privacy.html">Privacy</a> · <a href="eula.html">Player agreement</a></p>\n${body}</main></body></html>\n`;
const html = readFileSync('index.html', 'utf8').replace('<!--LEGAL-->', () => Object.entries(legal).map(([k, t]) => `<article data-text="${k}" hidden>${t}</article>`).join('\n'));
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html.replace('/*BUNDLE*/', () => '{' + js + '}'));
writeFileSync('dist/privacy.html', page('Brinkline privacy', legal.privacy)); writeFileSync('dist/eula.html', page('Brinkline player agreement', legal.eula));
const audio = existsSync('audio') ? readdirSync('audio').filter(f => /^[a-z0-9_-]+\.m4a$/.test(f)) : [];
if (audio.length) { mkdirSync('dist/audio', { recursive: true }); for (const f of audio) copyFileSync('audio/' + f, 'dist/audio/' + f); }
if (voice.length) { for (const d of ['', ...clans]) mkdirSync('dist/audio/voice/' + d, { recursive: true }); for (const f of voice) copyFileSync('audio/voice/' + f, 'dist/audio/voice/' + f); }
if (sfxFiles.length) { mkdirSync('dist/audio/sfx', { recursive: true }); for (const f of sfxFiles) copyFileSync('audio/sfx/' + f, 'dist/audio/sfx/' + f); }
if (art.length) { mkdirSync('dist/art', { recursive: true }); for (const f of art) copyFileSync('art/' + f, 'dist/art/' + f); }
if (mesh.length) { mkdirSync('dist/mesh', { recursive: true }); for (const k of mesh) for (const e of ['.bin', '.webp']) copyFileSync('mesh/' + k + e, 'dist/mesh/' + k + e); }
if (terrain.length) { mkdirSync('dist/terrain', { recursive: true }); for (const f of terrain) copyFileSync('terrain/' + f, 'dist/terrain/' + f); }
const ui = existsSync('ui') ? readdirSync('ui').filter(f => /^[a-z0-9_-]+\.(jpg|png|svg|woff2)$/.test(f)) : [];
if (ui.length) { mkdirSync('dist/ui', { recursive: true }); for (const f of ui) copyFileSync('ui/' + f, 'dist/ui/' + f); }
// guide/: pictures for the unit guide, <unit or building>.webp
const guide = existsSync('guide') ? readdirSync('guide').filter(f => /^[a-z0-9_]+\.webp$/.test(f)) : [];
if (guide.length) { mkdirSync('dist/guide', { recursive: true }); for (const f of guide) copyFileSync('guide/' + f, 'dist/guide/' + f); }
console.log('built', (js.length / 1024).toFixed(1) + ' KB', relay ? 'relay ' + relay : '(no relay: online play off)', art.length + ' art files', audio.length + ' audio files', voice.length + ' voice lines', sfxFiles.length + ' sound effects', terrain.length + ' terrain textures');
// v/<version>/index.html: the same page in a place of its own, using the pictures and sounds of the main one
rmSync('dist/v', { recursive: true, force: true }); // only this one: older versions come from the live site
if (version) { mkdirSync('dist/v/' + version, { recursive: true }); writeFileSync(`dist/v/${version}/index.html`, readFileSync('dist/index.html', 'utf8').replace('<head>', '<head><base href="../../">')); }
