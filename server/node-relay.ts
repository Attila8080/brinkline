// Local relay for development and automated tests: same room logic as the Cloudflare Worker.
// Run: npm run relay  (listens on ws://localhost:8787)
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import { Room, ConnLimiter, randomCode, validCode } from './room';

export function startRelay(port = 8787, opts: { limitPerMinute?: number; msgRate?: number } = {}) {
  const rooms = new Map<string, Room>();
  const limiter = new ConnLimiter(opts.limitPerMinute ?? 1000);
  const http = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('Brinkline relay is running.\n'); });
  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 64 * 1024 });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', 'http://x');
    const sock = { send: (s: string) => ws.send(s), close: (c?: number, r?: string) => ws.close(c, r) };
    if (!limiter.allow(req.socket.remoteAddress || '?')) { Room.refuse(sock, 'Slow down'); return; }
    const name = url.searchParams.get('name');
    let room: Room | undefined;
    const creating = url.searchParams.get('create') === '1';
    if (creating) {
      let code = randomCode(); while (rooms.get(code) && !rooms.get(code)!.closed) code = randomCode();
      room = new Room(code, opts.msgRate); rooms.set(code, room);
    } else {
      const code = (url.searchParams.get('code') || '').toUpperCase();
      if (!validCode(code)) { Room.refuse(sock, 'That code is not valid'); return; }
      room = rooms.get(code);
      if (!room || room.closed) { Room.refuse(sock, 'No room with that code'); return; }
    }
    const r = room;
    const id = r.join(sock, name, creating);
    if (id < 0) return;
    ws.on('message', (data, isBinary) => r.message(id, isBinary ? new ArrayBuffer(0) : data.toString()));
    ws.on('close', () => { r.leave(id); if (r.closed) rooms.delete(r.code); });
  });
  const timer = setInterval(() => { for (const [c, r] of rooms) if (r.expired()) rooms.delete(c); }, 30000);
  return new Promise<{ close: () => void; rooms: Map<string, Room> }>(res => http.listen(port, () => res({ rooms, close: () => { clearInterval(timer); for (const c of wss.clients) c.terminate(); wss.close(); http.close(); } })));
}

if (process.argv[1] && /relay\.(m?js|ts)$/.test(process.argv[1])) startRelay(+(process.env.PORT || 8787)).then(() => console.log('relay on ws://localhost:' + (process.env.PORT || 8787)));
