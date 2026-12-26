// Local relay for development and automated tests: same room logic as the Cloudflare Worker.
// Run: npm run relay  (listens on ws://localhost:8787)
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import { DatabaseSync } from 'node:sqlite';
import { Room, ConnLimiter, randomCode, validCode, PROTOCOL, MAX_PEERS } from './room';
import { Matchmaker } from './quick';
import { AdminHub } from './admin-hub';
import { Stats } from './stats';
import { Records, recHttp, SOLO_MAX } from './records';
import { STATS_VER } from '../src/stats';
import { Hub, HubConn, Att, initSchema, Sql } from './friends';

export function startRelay(port = 8787, opts: { limitPerMinute?: number; msgRate?: number; now?: () => number; fwAdmin?: string; geo?: { c: string; p: string } } = {}) {
  const rooms = new Map<string, Room>();
  const limiter = new ConnLimiter(opts.limitPerMinute ?? 1000);
  const mm = new Matchmaker(c => !!rooms.get(c) && !rooms.get(c)!.closed);
  const http = createServer((req, res) => {
    if ((req.url || '').startsWith('/geo')) { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(opts.geo || { c: process.env.GEO_C || '', p: process.env.GEO_P || '' })); return; }
    const u = new URL(req.url || '/', 'http://x');
    if (u.pathname === '/rec') {
      const text = () => new Promise<string>(ok => { let s = ''; req.on('data', d => { s += d; }); req.on('end', () => ok(s.length > SOLO_MAX ? '' : s)); });
      recHttp((op, a) => recs.call(op, a), async t => hub.redeem(t)?.pid || '', req.method || '', u.searchParams, text)
        .then(r => { res.writeHead(r.status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(r.body)); }); return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' }); res.end('Brinkline relay is running.\n');
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const fws = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 });
  http.on('upgrade', (req, sock, head) => {
    const path = new URL(req.url || '/', 'http://x').pathname;
    const to = path === '/ws' ? wss : path === '/friends' ? fws : null;
    if (!to) { sock.destroy(); return; }
    to.handleUpgrade(req, sock, head, ws => to.emit('connection', ws, req));
  });
  // friends hub: the same logic as the Durable Object, on an in-memory SQLite database
  const db = new DatabaseSync(':memory:');
  const sql: Sql = (q, ...a) => (/^\s*select/i.test(q) ? db.prepare(q).all(...a) : (db.prepare(q).run(...a), []));
  initSchema(sql);
  const db2 = new DatabaseSync(':memory:'), sql2: Sql = (q, ...a) => (/^\s*select/i.test(q) ? db2.prepare(q).all(...a) : (db2.prepare(q).run(...a), [])); // the statistics have a store of their own
  const db3 = new DatabaseSync(':memory:'), sql3: Sql = (q, ...a) => (/^\s*select/i.test(q) ? db3.prepare(q).all(...a) : (db3.prepare(q).run(...a), []));
  const recs = new Records(sql3, opts.now); // and so have the recordings
  const hubConns = new Map<any, HubConn>();
  const hub = new Hub(sql, () => [...hubConns.values()], opts.now);
  const admin = new AdminHub(hub, f => { db.exec('BEGIN'); try { f(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } });
  const stats = new Stats(sql2, opts.now); hub.acc.onStats = d => { if (recs.on()) stats.add(STATS_VER, d); }; hub.rec = (op, a) => recs.call(op, a); admin.stats = async (op, a) => (op === 'dump' ? stats.dump() : op === 'load' ? stats.load(a) : stats.view(a));
  hub.acc.tx = admin.tx; hub.closeAccount = pid => admin.softDelete(pid);
  hub.fwAdmin = opts.fwAdmin ?? process.env.FOURWAY_ADMIN ?? '';
  hub.origins = ['http://localhost:*', 'http://127.0.0.1:*'];
  fws.on('connection', ws => {
    let att: Att | null = null;
    const c: HubConn = { raw: ws, send: s => ws.send(s), close: (code, r) => ws.close(code, r), att: () => att, setAtt: a => { att = a; } };
    hubConns.set(ws, c);
    let q = Promise.resolve();
    ws.on('message', (data, bin) => { q = q.then(() => hub.message(c, bin ? new ArrayBuffer(0) : data.toString())); });
    ws.on('close', () => { hub.closed(c); hubConns.delete(ws); });
  });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', 'http://x');
    const sock = { send: (s: string) => ws.send(s), close: (c?: number, r?: string) => ws.close(c, r) };
    if (!limiter.allow(req.socket.remoteAddress || '?')) { Room.refuse(sock, 'Slow down'); return; }
    if (!(Number(url.searchParams.get('v')) >= PROTOCOL)) { Room.refuse(sock, 'A new version of the game is out: please reload the page'); return; }
    const name = url.searchParams.get('name');
    let room: Room | undefined;
    let creating = url.searchParams.get('create') === '1';
    if (url.searchParams.get('quick') === '1') {
      // Quick Match: the matchmaker picks the fullest open public room, or a new code
      const skip: string[] = [];
      for (let i = 0; i < 5 && !room; i++) {
        const pk = mm.pick(skip), ex = rooms.get(pk.code);
        if (ex && !ex.closed) {
          if (ex.quick && !ex.locked && ex.peers.size < MAX_PEERS) room = ex; else skip.push(pk.code);
        } else if (pk.create) {
          const r = new Room(pk.code, opts.msgRate); r.quick = true; r.onSeats = f => mm.report(pk.code, f);
          rooms.set(pk.code, r); room = r; creating = true;
        } else skip.push(pk.code);
      }
      if (!room) { Room.refuse(sock, 'Busy, try again'); return; }
    } else if (creating) {
      let code = randomCode(); while (rooms.get(code) && !rooms.get(code)!.closed) code = randomCode();
      room = new Room(code, opts.msgRate); rooms.set(code, room);
    } else {
      const code = (url.searchParams.get('code') || '').toUpperCase();
      if (!validCode(code)) { Room.refuse(sock, 'That code is not valid'); return; }
      room = rooms.get(code);
      if (!room || room.closed) { Room.refuse(sock, 'No room with that code'); return; }
    }
    const r = room;
    r.onResult = res => hub.result(res);
    r.onTape = t => { void recs.save(t.rec, t.who); };
    const v = hub.redeem(url.searchParams.get('t'));
    const id = r.join(sock, v ? v.name : name, creating, v ? v.fc : '', v ? v.tag : '', url.searchParams.get('ns') === '1', v && recs.may(v.pid) ? v.pid : '', url.searchParams.get('b') || '');
    if (id < 0) return;
    ws.on('message', (data, isBinary) => r.message(id, isBinary ? new ArrayBuffer(0) : data.toString()));
    ws.on('close', () => { r.leave(id); if (r.closed) rooms.delete(r.code); });
  });
  const timer = setInterval(() => { for (const [c, r] of rooms) if (r.expired()) rooms.delete(c); }, 1000); // 1 s: quick rooms count down
  return new Promise<{ close: () => void; rooms: Map<string, Room>; hub: Hub; mm: Matchmaker; admin: AdminHub; stats: Stats; recs: Records }>(res => http.listen(port, () => res({ rooms, hub, mm, admin, stats, recs, close: () => { clearInterval(timer); for (const c of [...wss.clients, ...fws.clients]) c.terminate(); wss.close(); fws.close(); http.close(); } })));
}

if (process.argv[1] && /relay\.(m?js|ts)$/.test(process.argv[1])) startRelay(+(process.env.PORT || 8787)).then(() => console.log('relay on ws://localhost:' + (process.env.PORT || 8787)));
