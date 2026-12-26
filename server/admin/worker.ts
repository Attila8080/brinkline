// The admin console: its own Cloudflare Worker at its own address, separate from the game and its relay.
// It holds no accounts. It reaches them through a private binding to the relay's accounts hub, which nothing public can use.
import type { Sql } from '../friends';
import { AdminCore, initAdmin } from './core';
import { verifyAccess } from './access';
import PAGE from './page.html';

interface Env { ADMIN: any; FRIENDS: any; ADMIN_EMAIL?: string; ADMIN_SETUP_KEY?: string; ACCESS_TEAM?: string; ACCESS_AUD?: string }
const stub = (env: Env) => env.ADMIN.get(env.ADMIN.idFromName('admin'));
const plain = (msg: string, status: number) => new Response(msg + '\n', { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (!env.ADMIN_EMAIL || !env.ACCESS_TEAM || !env.ACCESS_AUD) return plain('Not set up yet.', 503); // shut until both locks exist
    try { await verifyAccess(req.headers.get('Cf-Access-Jwt-Assertion'), { team: env.ACCESS_TEAM, aud: env.ACCESS_AUD, email: env.ADMIN_EMAIL }); }
    catch (e) { console.warn('refused:', (e as Error).message); return plain('Forbidden.', 403); }
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return stub(env).fetch(req);
    if (url.pathname !== '/' || req.method !== 'GET') return plain('Not found.', 404);
    const b = new Uint8Array(16); crypto.getRandomValues(b); const nonce = btoa(String.fromCharCode(...b));
    return new Response(PAGE.replaceAll('NONCE', nonce), { headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      'strict-transport-security': 'max-age=31536000', 'cross-origin-opener-policy': 'same-origin',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; font-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    } });
  },
  async scheduled(_ev: unknown, env: Env) { const r = await stub(env).fetch('https://admin/nightly', { method: 'POST' }); if (!r.ok) throw new Error('nightly run failed'); },
};

export class AdminDO {
  core: AdminCore;
  constructor(ctx: any, env: Env) {
    const sql: Sql = (q, ...a) => ctx.storage.sql.exec(q, ...a).toArray();
    initAdmin(sql);
    const hub = async (op: string, args: any) => (await env.FRIENDS.get(env.FRIENDS.idFromName('hub')).fetch('https://hub/admin', { method: 'POST', body: JSON.stringify({ op, args }) })).json();
    this.core = new AdminCore(sql, hub, { setupKey: env.ADMIN_SETUP_KEY || '' });
  }
  async fetch(req: Request): Promise<Response> {
    if (new URL(req.url).pathname === '/nightly') { await this.core.nightly(); return new Response('ok'); } // the worker only passes on /api/ from outside
    return this.core.handle(req);
  }
}
