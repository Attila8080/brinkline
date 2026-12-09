import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
// RELAY_URL: address of the online game server (set by the deploy workflow). Empty = online play switched off.
const relay = (process.env.RELAY_URL || '').trim();
const r = await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'iife', target: 'es2020', minify: process.argv.includes('--min'), write: false,
  define: { __RELAY_URL__: JSON.stringify(relay) } });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('index.html', 'utf8');
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html.replace('/*BUNDLE*/', () => '{' + js + '}'));
console.log('built', (js.length / 1024).toFixed(1) + ' KB', relay ? 'relay ' + relay : '(no relay: online play off)');
