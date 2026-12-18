// Cloudflare Worker + Durable Object: the production relay.
// One Durable Object per room code holds that room's live connections in memory. Nothing is stored.
// One more Durable Object, the friends hub, keeps friend codes and friend links (SQLite) and who is online.
// Deploys from GitHub Actions (see .github/workflows/pages.yml); no secrets live in this repository.

import { Room, ConnLimiter, randomCode, validCode, PROTOCOL } from './room';
import { Hub, HubConn, Att, initSchema, Sql } from './friends';

declare const WebSocketPair: any;
declare const WebSocketRequestResponsePair: any;
interface Env { ROOMS: any; FRIENDS: any; ALLOWED_ORIGINS?: string; FOURWAY_ADMIN?: string }

const limiter = new ConnLimiter(20);
const creates = new ConnLimiter(6); // new rooms per address per minute (on top of the connection limit)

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
    if (url.pathname === '/geo') { // country (and postcode area) for the 4-way profile hint: read, never stored
      const o = req.headers.get('Origin') || '', cf: any = (req as any).cf || {};
      const h: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store' };
      if (originOk(req, env)) h['access-control-allow-origin'] = o;
      return new Response(JSON.stringify({ c: cf.country || '', p: String(cf.postalCode || '').toUpperCase().slice(0, 4) }), { headers: h });
    }
    if (url.pathname !== '/ws' && url.pathname !== '/friends') return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!originOk(req, env)) return new Response('Forbidden', { status: 403 });
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!limiter.allow(ip)) return new Response('Slow down', { status: 429 });
    if (url.pathname === '/friends') return hubStub(env).fetch(new Request('https://hub/friends', { headers: req.headers }));

    if (!(Number(url.searchParams.get('v')) >= PROTOCOL)) return refuseSocket('A new version of the game is out: please reload the page');
    // a friends-hub ticket proves the player's friend code (shown as a tick to their friends)
    const t = url.searchParams.get('t');
    let fc = '', name = url.searchParams.get('name') || '';
    if (t) {
      try { const v = await (await hubStub(env).fetch('https://hub/ticket?t=' + encodeURIComponent(t))).json() as any; if (v && typeof v.fc === 'string') { fc = v.fc; name = String(v.name || name); } } catch { fc = ''; }
    }
    if (url.searchParams.get('create') === '1') {
      if (!creates.allow(ip)) return refuseSocket('Too many new rooms: wait a minute');
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        const res = await roomStub(env, code).fetch(innerReq(req, code, name, true, fc));
        if (res.status !== 409) return res;
      }
      return new Response('Busy, try again', { status: 503 });
    }
    const code = (url.searchParams.get('code') || '').toUpperCase();
    if (!validCode(code)) return refuseSocket('That code is not valid');
    return roomStub(env, code).fetch(innerReq(req, code, name, false, fc));
  },
};

function roomStub(env: Env, code: string) { return env.ROOMS.get(env.ROOMS.idFromName(code)); }
function hubStub(env: Env) { return env.FRIENDS.get(env.FRIENDS.idFromName('hub')); }
function innerReq(req: Request, code: string, name: string, create: boolean, fc: string) {
  const u = new URL('https://room/ws');
  u.searchParams.set('code', code); u.searchParams.set('name', name); if (create) u.searchParams.set('create', '1');
  if (fc) u.searchParams.set('fc', fc);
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
    if (room && !room.closed) room.onResult = r => { this.state.waitUntil?.(hubStub(this.env).fetch('https://hub/result', { method: 'POST', body: JSON.stringify(r) }).catch(() => {})); };
    if (!room || room.closed) { Room.refuse(server, 'No room with that code'); return new Response(null, { status: 101, webSocket: client } as any); }
    const id = room.join(server, url.searchParams.get('name'), creating, url.searchParams.get('fc') || '');
    if (id >= 0) {
      server.addEventListener('message', (ev: any) => room.message(id, ev.data));
      server.addEventListener('close', () => room.leave(id));
      server.addEventListener('error', () => room.leave(id));
      if (!this.timer) this.timer = setInterval(() => { if (this.room?.expired()) { clearInterval(this.timer); this.timer = null; } }, 5000);
    }
    return new Response(null, { status: 101, webSocket: client } as any);
  }
}

// The friends hub. Uses WebSocket hibernation: between messages it sleeps and is not billed, even with
// every player's connection open. Heartbeats ("ping" -> "pong") are answered by Cloudflare without waking it.
export class FriendsDO {
  hub: Hub;
  constructor(public ctx: any, public env: Env) {
    const sql: Sql = (q, ...a) => ctx.storage.sql.exec(q, ...a).toArray();
    initSchema(sql);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.hub = new Hub(sql, () => ctx.getWebSockets().map((ws: any) => this.wrap(ws)));
    this.hub.fwAdmin = String(env.FOURWAY_ADMIN || '').toUpperCase().replace(/[^A-Z]/g, '');
    this.hub.origins = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  }
  wrap(ws: any): HubConn {
    return {
      raw: ws,
      send: s => ws.send(s),
      close: (c, r) => ws.close(c, r),
      att: () => (ws.deserializeAttachment() as Att) || null,
      setAtt: a => ws.serializeAttachment(a),
      seen: () => { const d = this.ctx.getWebSocketAutoResponseTimestamp(ws); return d ? d.getTime() : 0; },
    };
  }
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ticket') return Response.json(this.hub.redeem(url.searchParams.get('t')));
    if (url.pathname === '/result') { try { this.hub.result(await req.json()); } catch { /* ignore */ } return new Response('ok'); }
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair) as any[];
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client } as any);
  }
  async webSocketMessage(ws: any, msg: string | ArrayBuffer) { await this.hub.message(this.wrap(ws), msg); }
  async webSocketClose(ws: any) { this.hub.closed(this.wrap(ws)); try { ws.close(1000); } catch { /* already closed */ } }
  async webSocketError(ws: any) { this.hub.closed(this.wrap(ws)); }
}
