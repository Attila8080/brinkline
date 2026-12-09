// Abuse checks against a running relay (e.g. wrangler dev --port 8788 in server/): wrong origin, bad codes, oversized messages, connection flood.
import WebSocket from 'ws';
const R = 'ws://127.0.0.1:8788/ws';
const tryOpen = (q, origin) => new Promise(res => {
  const ws = new WebSocket(R + q, origin ? { origin } : {});
  const out = [];
  ws.on('message', d => out.push(String(d)));
  ws.on('unexpected-response', (req, r) => res('HTTP ' + r.statusCode));
  ws.on('close', (c) => res('closed ' + c + ' ' + out.join(' ')));
  ws.on('open', () => setTimeout(() => { res('open ' + out.join(' ')); ws.close(); }, 300));
});
console.log('no origin      :', await tryOpen('?create=1&name=x'));
console.log('evil origin    :', await tryOpen('?create=1&name=x', 'https://evil.example'));
console.log('good, bad code :', await tryOpen('?code=ABC&name=x', 'http://localhost:1'));
console.log('good, no room  :', await tryOpen('?code=AAAAA&name=x', 'http://localhost:1'));
// oversized message -> kicked
const big = await new Promise(res => { const ws = new WebSocket(R + '?create=1&name=<b>hi</b>', { origin: 'http://localhost:1' }); ws.on('message', d => { const m = JSON.parse(d); if (m.k === 'welcome') { console.log('name cleaned to:', m.peers[0].name); ws.send('x'.repeat(20000)); } else console.log('  got', String(d)); }); ws.on('close', c => res('closed ' + c)); });
console.log('oversized msg  :', big);
// flood: 25 connections within a minute from one address
let codes = [];
for (let i = 0; i < 25; i++) codes.push(await tryOpen('?code=QQQQQ&name=x', 'http://localhost:1'));
console.log('flood results  :', codes.map(c => c.startsWith('HTTP 429') ? '429' : c.includes('No room') ? 'no-room' : c).join(','));
process.exit(0);
