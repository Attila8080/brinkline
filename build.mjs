import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, existsSync } from 'fs';
// RELAY_URL: address of the online game server (set by the deploy workflow). Empty = online play switched off.
const relay = (process.env.RELAY_URL || '').trim();
// art/: every <key>.png here ships with the game and is registered as the sprite for <key>
const art = existsSync('art') ? readdirSync('art').filter(f => /^[a-z0-9_]+\.png$/.test(f)).sort() : [];
const r = await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'iife', target: 'es2020', minify: process.argv.includes('--min'), write: false,
  define: { __RELAY_URL__: JSON.stringify(relay), __ART__: JSON.stringify(art) } });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('index.html', 'utf8');
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html.replace('/*BUNDLE*/', () => '{' + js + '}'));
const audio = existsSync('audio') ? readdirSync('audio').filter(f => /^[a-z0-9_-]+\.m4a$/.test(f)) : [];
if (audio.length) { mkdirSync('dist/audio', { recursive: true }); for (const f of audio) copyFileSync('audio/' + f, 'dist/audio/' + f); }
if (art.length) { mkdirSync('dist/art', { recursive: true }); for (const f of art) copyFileSync('art/' + f, 'dist/art/' + f); }
const ui = existsSync('ui') ? readdirSync('ui').filter(f => /^[a-z0-9_-]+\.(jpg|png)$/.test(f)) : [];
if (ui.length) { mkdirSync('dist/ui', { recursive: true }); for (const f of ui) copyFileSync('ui/' + f, 'dist/ui/' + f); }
console.log('built', (js.length / 1024).toFixed(1) + ' KB', relay ? 'relay ' + relay : '(no relay: online play off)', art.length + ' art files', audio.length + ' audio files');
