// Cloudflare Worker + Durable Object: the production relay.
// One Durable Object per room code holds that room's live connections in memory. Nothing is stored.
// One more Durable Object, the friends hub, keeps friend codes and friend links (SQLite) and who is online.
// Deploys from GitHub Actions (see .github/workflows/pages.yml); no secrets live in this repository.

import { Room, ConnLimiter, randomCode, validCode, PROTOCOL, MAX_PEERS } from './room';
import { Matchmaker } from './quick';
import { Hub, HubConn, Att, initSchema, Sql } from './friends';
import { AdminHub } from './admin-hub';
import { Stats } from './stats';
import { Records, recHttp, SOLO_MAX } from './records';
import { STATS_VER } from '../src/stats';

declare const WebSocketPair: any;
declare const WebSocketRequestResponsePair: any;
interface Env { ROOMS: any; FRIENDS: any; MATCH: any; STATS: any; RECORDS: any; ALLOWED_ORIGINS?: string; FOURWAY_ADMIN?: string }

const limiter = new ConnLimiter(20);
const creates = new ConnLimiter(6); // new rooms per address per minute (on top of the connection limit)
const recs = new ConnLimiter(240);  // recordings: the console's reader fetches many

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
    if (url.pathname === '/rec') { // a match against the computer from a player who said yes, or a recording opened with a link from the console
      if (!originOk(req, env)) return new Response('Forbidden', { status: 403 });
      if (!recs.allow(req.headers.get('CF-Connecting-IP') || 'unknown')) return new Response('Slow down', { status: 429 });
      if (Number(req.headers.get('Content-Length') || 0) > SOLO_MAX) return new Response('Too large', { status: 413 });
      const r = await recHttp((op, a) => records(env, op, a), async t => (await ticket(env, t))?.pid || '', req.method, url.searchParams, () => textUpTo(req, SOLO_MAX));
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': req.headers.get('Origin')! } });
    }
    if (url.pathname !== '/ws' && url.pathname !== '/friends') return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!originOk(req, env)) return new Response('Forbidden', { status: 403 });
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!limiter.allow(ip)) return new Response('Slow down', { status: 429 });
    if (url.pathname === '/friends') return hubStub(env).fetch(new Request('https://hub/friends', { headers: req.headers }));

    if (!(Number(url.searchParams.get('v')) >= PROTOCOL)) return refuseSocket('A new version of the game is out: please reload the page');
    // a friends-hub ticket proves the player's friend code (shown as a tick to their friends)
    const t = url.searchParams.get('t'), skip = url.searchParams.get('ns') === '1'; // ns: leave me out of the match statistics
    let fc = '', tag = '', rec = '', name = url.searchParams.get('name') || '';
    if (t) {
      try { const v = await ticket(env, t); if (v && typeof v.fc === 'string') { fc = v.fc; tag = String(v.tag || ''); name = String(v.name || name); rec = await records(env, 'may', { pid: v.pid }).catch(() => false) ? v.pid : ''; } } catch { fc = ''; }
    }
    const build = url.searchParams.get('b') || '';
    if (url.searchParams.get('quick') === '1') {
      // Quick Match: the matchmaker names the fullest open public room (or a new code); a room that has
      // filled or started in the meantime answers 409 and we ask again without it
      if (!creates.allow(ip)) return refuseSocket('Too many tries: wait a minute');
      const full: string[] = [];
      for (let i = 0; i < 5; i++) {
        let pk: any;
        try { pk = await (await mmStub(env).fetch('https://mm/pick?skip=' + full.join(','))).json(); } catch { break; }
        if (!pk || !validCode(pk.code)) break;
        const res = await roomStub(env, pk.code).fetch(innerReq(req, pk.code, name, !!pk.create, fc, tag, skip, rec, build, true));
        if (res.status !== 409) return res;
        full.push(pk.code);
      }
      return refuseSocket('Quick Match is busy: try again in a moment');
    }
    if (url.searchParams.get('create') === '1') {
      if (!creates.allow(ip)) return refuseSocket('Too many new rooms: wait a minute');
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        const res = await roomStub(env, code).fetch(innerReq(req, code, name, true, fc, tag, skip, rec, build));
        if (res.status !== 409) return res;
      }
      return new Response('Busy, try again', { status: 503 });
    }
    const code = (url.searchParams.get('code') || '').toUpperCase();
    if (!validCode(code)) return refuseSocket('That code is not valid');
    return roomStub(env, code).fetch(innerReq(req, code, name, false, fc, tag, skip, rec, build));
  },
};

function roomStub(env: Env, code: string) { return env.ROOMS.get(env.ROOMS.idFromName(code)); }
function hubStub(env: Env) { return env.FRIENDS.get(env.FRIENDS.idFromName('hub')); }
function statsStub(env: Env) { return env.STATS.get(env.STATS.idFromName('stats')); }
async function records(env: Env, op: string, a?: any): Promise<any> { // the recordings' own store; a failure is never taken for a yes
  const r = await env.RECORDS.get(env.RECORDS.idFromName('records')).fetch('https://records/' + op, { method: 'POST', body: JSON.stringify(a ?? {}) });
  if (!r.ok) throw new Error('records: ' + r.status);
  return r.json();
}
async function ticket(env: Env, t: string): Promise<{ fc: string; name: string; tag: string; pid: string } | null> { return (await hubStub(env).fetch('https://hub/ticket?t=' + encodeURIComponent(t))).json(); }
/** the body as text, given up once it is longer than it may be, whatever its header says */
async function textUpTo(req: Request, max: number): Promise<string> {
  const rd = req.body?.getReader(), dec = new TextDecoder(); let s = ''; if (!rd) return s;
  for (;;) { const { done, value } = await rd.read(); if (done) return s + dec.decode(); s += dec.decode(value, { stream: true }); if (s.length > max) { await rd.cancel(); return ''; } }
}
function mmStub(env: Env) { return env.MATCH.get(env.MATCH.idFromName('mm')); }
function innerReq(req: Request, code: string, name: string, create: boolean, fc: string, tag: string, skip: boolean, rec: string, build: string, quick = false) {
  const u = new URL('https://room/ws');
  u.searchParams.set('code', code); u.searchParams.set('name', name); if (create) u.searchParams.set('create', '1');
  if (quick) u.searchParams.set('quick', '1');
  if (fc) u.searchParams.set('fc', fc);
  if (tag) u.searchParams.set('tag', tag);
  if (skip) u.searchParams.set('ns', '1');
  if (rec) u.searchParams.set('rec', rec);
  if (build) u.searchParams.set('b', build.slice(0, 40));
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
    const creating = url.searchParams.get('create') === '1', quick = url.searchParams.get('quick') === '1';
    if (creating) {
      if (this.room && !this.room.closed && !this.room.empty) return new Response('taken', { status: 409 });
      this.room = new Room(code);
      if (quick) {
        const r = this.room; r.quick = true;
        r.onSeats = free => { this.state.waitUntil?.(mmStub(this.env).fetch(`https://mm/report?code=${code}&free=${free}`, { method: 'POST' }).catch(() => {})); };
      }
    } else if (quick) {
      const r = this.room; // the matchmaker's idea of this room is out of date: tell the worker to ask again
      if (!r || r.closed || !r.quick || r.locked || r.peers.size >= MAX_PEERS) { r?.seats(0); return new Response('full', { status: 409 }); }
    }
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair) as any[];
    server.accept();
    const room = this.room;
    if (room && !room.closed) room.onResult = r => { this.state.waitUntil?.(hubStub(this.env).fetch('https://hub/result', { method: 'POST', body: JSON.stringify(r) }).catch(() => {})); };
    if (room && !room.closed) room.onTape = t => { this.state.waitUntil?.(records(this.env, 'save', t).catch(() => {})); };
    if (!room || room.closed) { Room.refuse(server, 'No room with that code'); return new Response(null, { status: 101, webSocket: client } as any); }
    const id = room.join(server, url.searchParams.get('name'), creating, url.searchParams.get('fc') || '', url.searchParams.get('tag') || '', url.searchParams.get('ns') === '1', url.searchParams.get('rec') || '', url.searchParams.get('b') || '');
    if (id >= 0) {
      server.addEventListener('message', (ev: any) => room.message(id, ev.data));
      server.addEventListener('close', () => room.leave(id));
      server.addEventListener('error', () => room.leave(id));
      if (!this.timer) this.timer = setInterval(() => { if (this.room?.expired()) { clearInterval(this.timer); this.timer = null; } }, 1000); // 1 s: quick rooms count down
    }
    return new Response(null, { status: 101, webSocket: client } as any);
  }
}

// The friends hub. Uses WebSocket hibernation: between messages it sleeps and is not billed, even with
// every player's connection open. Heartbeats ("ping" -> "pong") are answered by Cloudflare without waking it.
export class FriendsDO {
  hub: Hub;
  admin: AdminHub;
  constructor(public ctx: any, public env: Env) {
    const sql: Sql = (q, ...a) => ctx.storage.sql.exec(q, ...a).toArray();
    initSchema(sql);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.hub = new Hub(sql, () => ctx.getWebSockets().map((ws: any) => this.wrap(ws)));
    this.admin = new AdminHub(this.hub, f => ctx.storage.transactionSync(f));
    const stats = (path: string, body: unknown) => statsStub(env).fetch('https://stats/' + path, { method: 'POST', body: JSON.stringify(body ?? null) });
    this.hub.rec = (op, a) => { const p = records(env, op, a); ctx.waitUntil(p.catch(() => {})); return p; };
    this.hub.acc.onStats = d => ctx.waitUntil(records(env, 'on').then(on => on === true ? stats('add', d) : null).catch(() => {})); // the console's switch stops the totals too
    this.admin.stats = async (op, a) => (await stats(op, a)).json();
    this.hub.acc.tx = this.admin.tx; this.hub.closeAccount = pid => this.admin.softDelete(pid);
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
    // Only the admin console's own worker (server/admin) can send this: the public worker above never forwards a caller's path here
    if (url.pathname === '/admin') { const m: any = await req.json(); return Response.json(await this.admin.run(m.op, m.args || {})); }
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

// Match statistics: totals only, in a database of its own (server/stats.ts). Reached only from the hub, which says
// what to add and never who played.
export class StatsDO {
  stats: Stats;
  constructor(ctx: any, _env: Env) { this.stats = new Stats((q, ...a) => ctx.storage.sql.exec(q, ...a).toArray()); }
  async fetch(req: Request): Promise<Response> {
    const op = new URL(req.url).pathname, a: any = await req.json();
    if (op === '/add') { this.stats.add(STATS_VER, a); return Response.json(null); }
    if (op === '/load') { this.stats.load(a); return Response.json(null); }
    return Response.json(op === '/dump' ? this.stats.dump() : this.stats.view(a));
  }
}

// Match recordings (server/records.ts), apart from the accounts and never in a backup. Reached from the rooms, the hub and /rec.
export class RecordsDO {
  recs: Records;
  constructor(ctx: any, _env: Env) { this.recs = new Records((q, ...a) => ctx.storage.sql.exec(q, ...a).toArray()); }
  async fetch(req: Request): Promise<Response> { return Response.json(await this.recs.call(new URL(req.url).pathname.slice(1), await req.json()) ?? null); }
}

// The Quick Match matchmaker: one per relay. Holds only which public rooms have free seats, in memory.
// Rooms remind it every 15 s, so if Cloudflare restarts it, it is back up to date within seconds.
export class MatchDO {
  mm = new Matchmaker();
  constructor(public state: any, public env: Env) {}
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/pick') return Response.json(this.mm.pick((url.searchParams.get('skip') || '').split(',').filter(validCode)));
    if (url.pathname === '/report') {
      const code = url.searchParams.get('code') || '', free = Number(url.searchParams.get('free'));
      if (validCode(code) && Number.isInteger(free) && free >= 0 && free <= MAX_PEERS) this.mm.report(code, free);
      return new Response('ok');
    }
    return new Response('Not found', { status: 404 });
  }
}
