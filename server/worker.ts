// Cloudflare Worker + Durable Object: the production relay.
// One Durable Object per room code holds that room's live connections in memory. Nothing is stored.
// Deploys from GitHub Actions (see .github/workflows/pages.yml); no secrets live in this repository.

import { Room, ConnLimiter, randomCode, validCode } from './room';

declare const WebSocketPair: any;
interface Env { ROOMS: any; ALLOWED_ORIGINS?: string }

const limiter = new ConnLimiter(20);

function originOk(req: Request, env: Env) {
  const o = req.headers.get('Origin');
  if (!o) return false; // browsers always send one for WebSockets
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return allowed.some(a => o === a || (a.endsWith(':*') && o.startsWith(a.slice(0, -1))));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('Brinkline relay is running.\n', { headers: { 'content-type': 'text/plain' } });
    if (url.pathname !== '/ws') return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!originOk(req, env)) return new Response('Forbidden', { status: 403 });
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!limiter.allow(ip)) return new Response('Slow down', { status: 429 });

    const name = url.searchParams.get('name') || '';
    if (url.searchParams.get('create') === '1') {
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        const res = await roomStub(env, code).fetch(innerReq(req, code, name, true));
        if (res.status !== 409) return res;
      }
      return new Response('Busy, try again', { status: 503 });
    }
    const code = (url.searchParams.get('code') || '').toUpperCase();
    if (!validCode(code)) return refuseSocket('That code is not valid');
    return roomStub(env, code).fetch(innerReq(req, code, name, false));
  },
};

function roomStub(env: Env, code: string) { return env.ROOMS.get(env.ROOMS.idFromName(code)); }
function innerReq(req: Request, code: string, name: string, create: boolean) {
  const u = new URL('https://room/ws');
  u.searchParams.set('code', code); u.searchParams.set('name', name); if (create) u.searchParams.set('create', '1');
  return new Request(u.toString(), { headers: req.headers });
}
function refuseSocket(msg: string) {
  const pair = new WebSocketPair(); const [client, server] = Object.values(pair) as any[];
  server.accept(); Room.refuse(server, msg);
  return new Response(null, { status: 101, webSocket: client } as any);
}

export class RoomDO {
  room: Room | null = null;
  timer: any = null;
  constructor(public state: any, public env: Env) {}

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const code = url.searchParams.get('code') || '';
    const creating = url.searchParams.get('create') === '1';
    if (creating) {
      if (this.room && !this.room.closed && !this.room.empty) return new Response('taken', { status: 409 });
      this.room = new Room(code);
    }
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair) as any[];
    server.accept();
    const room = this.room;
    if (!room || room.closed) { Room.refuse(server, 'No room with that code'); return new Response(null, { status: 101, webSocket: client } as any); }
    const id = room.join(server, url.searchParams.get('name'), creating);
    if (id >= 0) {
      server.addEventListener('message', (ev: any) => room.message(id, ev.data));
      server.addEventListener('close', () => room.leave(id));
      server.addEventListener('error', () => room.leave(id));
      if (!this.timer) this.timer = setInterval(() => { if (this.room?.expired()) { clearInterval(this.timer); this.timer = null; } }, 30000);
    }
    return new Response(null, { status: 101, webSocket: client } as any);
  }
}
