// Lock 1: Cloudflare Access. It asks for the admin's email before anything reaches this worker, and adds a signed
// note to each request. The note is checked here too, so the console stays shut if Access is ever switched off.
import { b64u } from '../passkey';

export interface AccessCfg { team: string; aud: string; email: string }
export const teamUrl = (team: string) => (/^https?:\/\//.test(team) ? team.replace(/\/+$/, '') : `https://${team.replace(/\.cloudflareaccess\.com$/, '')}.cloudflareaccess.com`);
let cache: { url: string; at: number; keys: any[] } | null = null;

/** the signed-in email, or throws */
export async function verifyAccess(jwt: string | null, cfg: AccessCfg, getKeys: (url: string) => Promise<any[]> = fetchKeys, now = Date.now()): Promise<string> {
  if (!jwt) throw new Error('no Access note');
  const [h, p, s, extra] = jwt.split('.');
  if (!h || !p || !s || extra !== undefined) throw new Error('bad Access note');
  const text = (x: string) => JSON.parse(new TextDecoder().decode(b64u.dec(x)));
  const head = text(h), body = text(p), iss = teamUrl(cfg.team);
  if (head.alg !== 'RS256') throw new Error('wrong algorithm');
  const url = iss + '/cdn-cgi/access/certs';
  const find = (ks: any[]) => ks.find(k => k.kid === head.kid && k.kty === 'RSA');
  let jwk = cache && cache.url === url && now - cache.at < 3600e3 ? find(cache.keys) : null;
  if (!jwk) { const keys = await getKeys(url); cache = { url, at: now, keys }; jwk = find(keys); }
  if (!jwk) throw new Error('unknown Access key');
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256' }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u.dec(s), new TextEncoder().encode(h + '.' + p))) throw new Error('bad Access signature');
  if (body.iss !== iss) throw new Error('wrong Access team');
  if (!(Array.isArray(body.aud) ? body.aud : [body.aud]).includes(cfg.aud)) throw new Error('wrong Access application');
  if (!(typeof body.exp === 'number' && body.exp * 1000 > now) || (typeof body.nbf === 'number' && body.nbf * 1000 > now + 60e3)) throw new Error('Access note out of date');
  const email = String(body.email || '').trim().toLowerCase();
  if (!email || email !== cfg.email.trim().toLowerCase()) throw new Error('not the admin email');
  return email;
}
async function fetchKeys(url: string) { const r = await fetch(url); if (!r.ok) throw new Error('Access keys not reachable'); return ((await r.json()) as any).keys || []; }
