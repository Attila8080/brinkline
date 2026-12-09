import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
const r = await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'iife', target: 'es2020', minify: process.argv.includes('--min'), write: false });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('index.html', 'utf8');
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html.replace('/*BUNDLE*/', () => '{' + js + '}'));
console.log('built', (js.length / 1024).toFixed(1) + ' KB');
