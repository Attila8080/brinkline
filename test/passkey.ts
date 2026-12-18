// Passkey signature checks without a browser: an RS256 key (Windows Hello) and an ES256 key with a DER signature.
import { verifyGet, b64u } from '../server/passkey';
let fails = 0; const ok = (c: unknown, w: string) => { console.log((c ? '  ok   ' : '  FAIL ') + w); if (!c) fails++; };
const enc = (s: string) => new TextEncoder().encode(s);
const sha = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));
const origin = 'https://attila8080.github.io', allowed = [origin];
async function assertion(sign: (d: Uint8Array) => Promise<Uint8Array>, chal: string, o = origin) {
  const cd = enc(JSON.stringify({ type: 'webauthn.get', challenge: chal, origin: o }));
  const ad = new Uint8Array(37); ad.set(await sha(enc(new URL(o).hostname))); ad[32] = 0x05;
  const data = new Uint8Array(ad.length + 32); data.set(ad); data.set(await sha(cd), ad.length);
  return { clientDataJSON: b64u.enc(cd), authenticatorData: b64u.enc(ad), signature: b64u.enc(await sign(data)) };
}
const toDer = (raw: Uint8Array) => { const int = (x: Uint8Array) => { let i = 0; while (i < x.length - 1 && x[i] === 0) i++; let v = x.slice(i); if (v[0] & 0x80) v = new Uint8Array([0, ...v]); return [2, v.length, ...v]; }; const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))]; return new Uint8Array([0x30, body.length, ...body]); };
const rsa = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
const rjwk = await crypto.subtle.exportKey('jwk', rsa.publicKey);
const rkey = { jwk: JSON.stringify({ kty: 'RSA', n: rjwk.n, e: rjwk.e, alg: 'RS256' }), alg: -257 };
const rs = (d: Uint8Array) => crypto.subtle.sign('RSASSA-PKCS1-v1_5', rsa.privateKey, d as BufferSource).then(x => new Uint8Array(x));
await verifyGet(await assertion(rs, 'abc'), rkey, 'abc', allowed).then(() => ok(true, 'RS256 (Windows Hello) signature accepted'), e => ok(false, 'RS256: ' + e.message));
await verifyGet(await assertion(rs, 'abc'), rkey, 'xyz', allowed).then(() => ok(false, 'wrong challenge accepted'), () => ok(true, 'wrong challenge refused'));
await verifyGet(await assertion(rs, 'abc', 'https://evil.example'), rkey, 'abc', allowed).then(() => ok(false, 'other site accepted'), () => ok(true, 'other website refused'));
const ec = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
const ejwk = await crypto.subtle.exportKey('jwk', ec.publicKey);
const ekey = { jwk: JSON.stringify({ kty: 'EC', crv: 'P-256', x: ejwk.x, y: ejwk.y }), alg: -7 };
const es = (d: Uint8Array) => crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, ec.privateKey, d as BufferSource).then(x => toDer(new Uint8Array(x)));
let good = 0; for (let i = 0; i < 20; i++) await verifyGet(await assertion(es, 'c' + i), ekey, 'c' + i, allowed).then(() => good++, () => {});
ok(good === 20, `ES256 (iPhone, Android) DER signatures accepted (${good}/20)`);
const wrongSig = await assertion(es, 'q'); const bad = await assertion(es, 'q'); bad.signature = wrongSig.signature.slice(0, -4) + 'AAAA';
await verifyGet(bad, ekey, 'q', allowed).then(() => ok(false, 'tampered signature accepted'), () => ok(true, 'tampered signature refused'));
console.log(fails ? `${fails} FAILED` : 'all passkey unit checks passed');
process.exit(fails ? 1 : 0);
