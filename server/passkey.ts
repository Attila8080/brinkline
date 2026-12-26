// Passkeys (WebAuthn) for the friends hub: a player saves their Brinkline account as a passkey once
// (Face ID, Windows Hello, a password manager), and signs in with it on any browser or after clearing one.
// Only what verification needs is here: a small CBOR reader, the COSE public key, and the signature check.
// No attestation (we do not need to know which authenticator made the key).

export const b64u = {
  enc(b: Uint8Array) { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec(s: string) { const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; },
};

// Minimal CBOR decoder: integers, byte and text strings, arrays, maps, true/false/null.
export function cbor(buf: Uint8Array, at = 0): { v: any; end: number } {
  const ib = buf[at], mt = ib >> 5, ai = ib & 31;
  let p = at + 1, n = 0;
  if (ai < 24) n = ai;
  else if (ai === 24) n = buf[p++];
  else if (ai === 25) { n = (buf[p] << 8) | buf[p + 1]; p += 2; }
  else if (ai === 26) { n = ((buf[p] << 24) >>> 0) + (buf[p + 1] << 16) + (buf[p + 2] << 8) + buf[p + 3]; p += 4; }
  else throw new Error('cbor: unsupported length');
  switch (mt) {
    case 0: return { v: n, end: p };
    case 1: return { v: -1 - n, end: p };
    case 2: return { v: buf.slice(p, p + n), end: p + n };
    case 3: return { v: new TextDecoder().decode(buf.slice(p, p + n)), end: p + n };
    case 4: { const a: any[] = []; for (let i = 0; i < n; i++) { const r = cbor(buf, p); a.push(r.v); p = r.end; } return { v: a, end: p }; }
    case 5: { const m = new Map<any, any>(); for (let i = 0; i < n; i++) { const k = cbor(buf, p); const v = cbor(buf, k.end); m.set(k.v, v.v); p = v.end; } return { v: m, end: p }; }
    case 7: return { v: ai === 20 ? false : ai === 21 ? true : null, end: p };
  }
  throw new Error('cbor: unsupported type');
}

const sha256 = async (b: Uint8Array | string) => new Uint8Array(await crypto.subtle.digest("SHA-256", (typeof b === "string" ? new TextEncoder().encode(b) : b) as BufferSource));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

// The browser page that may use passkeys: same check as the relay's origin rule ("http://localhost:*" style)
export function originAllowed(origin: string, allowed: string[]) {
  return allowed.some(a => origin === a || (a.endsWith(':*') && origin.startsWith(a.slice(0, -1))));
}

interface ClientData { type: string; challenge: string; origin: string }
function clientData(raw: Uint8Array): ClientData { return JSON.parse(new TextDecoder().decode(raw)); }

// COSE key -> JWK (ES256 or RS256)
function coseToJwk(m: Map<number, any>): { jwk: JsonWebKey; alg: number } {
  const kty = m.get(1), alg = m.get(3);
  if (kty === 2 && alg === -7 && m.get(-1) === 1) return { jwk: { kty: 'EC', crv: 'P-256', x: b64u.enc(m.get(-2)), y: b64u.enc(m.get(-3)) }, alg };
  if (kty === 3 && alg === -257) return { jwk: { kty: 'RSA', n: b64u.enc(m.get(-1)), e: b64u.enc(m.get(-2)), alg: 'RS256' }, alg };
  throw new Error('unsupported key type');
}

// ECDSA signatures come DER-encoded; WebCrypto wants r and s as 32 bytes each
function derToRaw(der: Uint8Array) {
  let p = 2; if (der[1] & 0x80) p += der[1] & 0x7f;
  const part = () => { p++; const len = der[p++]; let v = der.slice(p, p + len); p += len; while (v.length > 32 && v[0] === 0) v = v.slice(1); const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
  const r = part(), s = part(); const out = new Uint8Array(64); out.set(r); out.set(s, 32); return out;
}

function checkClient(cd: ClientData, type: string, challenge: string, allowed: string[]) {
  if (cd.type !== type) throw new Error('wrong type');
  if (cd.challenge !== challenge) throw new Error('wrong challenge');
  if (!originAllowed(cd.origin, allowed)) throw new Error('wrong origin');
  return new URL(cd.origin).hostname; // the passkey's site (RP ID)
}

// Registration ("Save a passkey"): returns the credential id and its public key to store
export async function verifyCreate(cred: { id: string; clientDataJSON: string; attestationObject: string }, challenge: string, allowed: string[], uv = false) {
  const cdRaw = b64u.dec(cred.clientDataJSON);
  const rpId = checkClient(clientData(cdRaw), 'webauthn.create', challenge, allowed);
  const att = cbor(b64u.dec(cred.attestationObject)).v as Map<string, any>;
  const ad: Uint8Array = att.get('authData');
  if (!same(ad.slice(0, 32), await sha256(rpId))) throw new Error('wrong site');
  const flags = ad[32];
  if (!(flags & 0x01) || !(flags & 0x40)) throw new Error('no user presence or no key');
  if (uv && !(flags & 0x04)) throw new Error('no Face ID, fingerprint or PIN'); // the admin console insists on it
  const idLen = (ad[53] << 8) | ad[54];
  const cid = ad.slice(55, 55 + idLen);
  if (b64u.enc(cid) !== cred.id) throw new Error('id mismatch');
  const { jwk, alg } = coseToJwk(cbor(ad, 55 + idLen).v);
  return { cid: cred.id, jwk: JSON.stringify(jwk), alg };
}

// Sign-in ("Sign in with passkey"): checks the signature with the stored key
export async function verifyGet(cred: { clientDataJSON: string; authenticatorData: string; signature: string }, key: { jwk: string; alg: number }, challenge: string, allowed: string[], uv = false) {
  const cdRaw = b64u.dec(cred.clientDataJSON);
  const rpId = checkClient(clientData(cdRaw), 'webauthn.get', challenge, allowed);
  const ad = b64u.dec(cred.authenticatorData);
  if (!same(ad.slice(0, 32), await sha256(rpId))) throw new Error('wrong site');
  if (!(ad[32] & 0x01)) throw new Error('no user presence');
  if (uv && !(ad[32] & 0x04)) throw new Error('no Face ID, fingerprint or PIN');
  const data = new Uint8Array(ad.length + 32); data.set(ad); data.set(await sha256(cdRaw), ad.length);
  const sig = b64u.dec(cred.signature), jwk = JSON.parse(key.jwk);
  const ok = key.alg === -7
    ? await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), derToRaw(sig), data)
    : await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']), sig, data);
  if (!ok) throw new Error('bad signature');
}
