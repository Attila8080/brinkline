// Ways into an account: each attack from the December 2026 review, tried again. Real hub, real signatures.
// Run: npm run waystest
import { DatabaseSync } from 'node:sqlite';
import { Hub, HubConn, Att, initSchema, Sql, randomLetters, KEY_LEN } from '../server/friends';
import { AdminHub } from '../server/admin-hub';
import { b64u } from '../server/passkey';

let fails = 0; const ok = (c: unknown, w: string) => { console.log((c ? '  ok   ' : '  FAIL ') + w); if (!c) fails++; };
const enc = (s: string) => new TextEncoder().encode(s), sha = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));
const O = 'https://attila8080.github.io', DAY = 864e5; let clock = Date.parse('2026-12-26T12:00:00Z');
const site = () => {
  const db = new DatabaseSync(':memory:'), sql: Sql = (q, ...a) => (/^\s*select|returning/i.test(q) ? db.prepare(q).all(...a) as any[] : (db.prepare(q).run(...a), []));
  initSchema(sql); const conns = new Map<object, HubConn>(), hub = new Hub(sql, () => [...conns.values()], () => clock); hub.origins = [O];
  const adm = new AdminHub(hub); hub.closeAccount = pid => adm.softDelete(pid); return { sql, conns, hub, adm };
};
let S = site();
class P { // one browser
  got: any[] = []; at: Att | null = null; shut = false; c: HubConn; S = S;
  constructor(public key = randomLetters(KEY_LEN)) { const raw = {}; this.c = { raw, send: s => { this.got.push(JSON.parse(s)); }, close: () => { this.shut = true; this.S.conns.delete(raw); }, att: () => this.at, setAtt: a => { this.at = a; } }; S.conns.set(raw, this.c); }
  send(m: any) { clock += 1000; return this.S.hub.message(this.c, JSON.stringify(m)); }
  async hello(o = {}) { await this.send({ k: 'hello', key: this.key, name: 'Ann', ...o }); return this; }
  last(k: string) { return [...this.got].reverse().find(m => m.k === k); }
  async ask(m: any) { const n = this.got.length; await this.send(m); return this.got.slice(n); }
  async chal() { await this.send({ k: 'pkchal' }); return this.last('pkchal'); }
  async save(k: Key) { const c = await this.chal(); return (await this.ask({ k: 'pkreg', cred: await k.create(c.chal) })).some(m => m.k === 'pksaved'); }
  async check(k: Key) { const c = await this.chal(); return (await this.ask({ k: 'pkcheck', cred: await k.get(c.chal) })).some(m => m.k === 'checked'); }
  async out() { const key = randomLetters(KEY_LEN), r = await this.ask({ k: 'signout', key }); if (r.some(m => m.k === 'rekeyed')) { this.key = key; return true; } return false; }
  async remove(id: string) { return (await this.ask({ k: 'unway', id })).some(m => m.k === 'unwayed'); }
  /** a new browser signed in with a code from this one */
  async link(dev = 'PC') { await this.send({ k: 'linkcode' }); return new P().hello({ link: this.last('linkcode').code, dev }); }
  async login(k: Key) { const c = await this.chal(); await this.send({ k: 'pklogin', cred: await k.get(c.chal) }); const l = this.last('pkin')?.link; return l ? new P().hello({ link: l, dev: 'Phone' }) : null; }
  get in() { return !!this.at; } get pid() { return this.at!.pid; }
}
class Key { // a pretend phone with one passkey
  id = b64u.enc(crypto.getRandomValues(new Uint8Array(16))); uv = true; pair!: CryptoKeyPair;
  async make() { this.pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair; return this; }
  async ad(at = new Uint8Array()) { const a = new Uint8Array(37 + at.length); a.set(await sha(enc(new URL(O).hostname))); a[32] = (this.uv ? 5 : 1) | (at.length ? 0x40 : 0); a.set(at, 37); return a; }
  async create(chal: string) {
    const j = await crypto.subtle.exportKey('jwk', this.pair.publicKey), id = b64u.dec(this.id), cose = [0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32, ...b64u.dec(j.x!), 0x22, 0x58, 32, ...b64u.dec(j.y!)];
    const ad = await this.ad(new Uint8Array([...new Uint8Array(16), 0, id.length, ...id, ...cose]));
    return { id: this.id, clientDataJSON: b64u.enc(enc(JSON.stringify({ type: 'webauthn.create', challenge: chal, origin: O }))), attestationObject: b64u.enc(new Uint8Array([0xa1, 0x68, ...enc('authData'), 0x58, ad.length, ...ad])) };
  }
  async get(chal: string) {
    const cd = enc(JSON.stringify({ type: 'webauthn.get', challenge: chal, origin: O })), ad = await this.ad(), raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.pair.privateKey, new Uint8Array([...ad, ...await sha(cd)])));
    const int = (x: Uint8Array) => { let i = 0; while (i < 31 && !x[i]) i++; let v = [...x.slice(i)]; if (v[0] & 0x80) v = [0, ...v]; return [2, v.length, ...v]; }, body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
    return { id: this.id, clientDataJSON: b64u.enc(cd), authenticatorData: b64u.enc(ad), signature: b64u.enc(new Uint8Array([0x30, body.length, ...body])) };
  }
}
const key = () => new Key().make();

console.log('someone on a borrowed device, account with no passkey');
{
  const ann = await new P().hello(), bad = await ann.link(), k = await key();
  ok(bad.pid === ann.pid && ann.last('signs')?.l.at(-1)?.what === 'join' && ann.last('signs').l.at(-1).way !== ann.last('signs').way, 'the owner is told that a device joined');
  k.uv = false; ok(!await bad.save(k), 'a passkey that asks for nothing is refused'); k.uv = true;
  ok(await bad.save(k) && ann.last('signs').l.at(-1).what === 'key', 'it can save a passkey, and the owner is told');
  ok(!await bad.out() && ann.in, 'it cannot sign the owner out');
  ok(await bad.check(k) && !await bad.out() && ann.in, 'not with its own new passkey either');
  ok(!await bad.remove('main') && ann.in, 'or remove the owner\'s browser');
  await bad.send({ k: 'forget' }); ok(ann.in && S.hub.state(ann.pid) === '', 'or close the account');
  await bad.send({ k: 'rekey', key: randomLetters(KEY_LEN) }); ok((await new P(ann.key).hello({ restore: true })).in, 'or replace the backup code');
  ok(await ann.out() && bad.shut && bad.last('signedout'), 'the owner signs everything else out');
  ok(!await (await new P().hello()).login(k), 'and that passkey no longer gets in');
  const again = await new P(bad.key).hello(); ok(!again.in && again.last('signedout'), 'nor does the device');
  ok((await new P(ann.key).hello({ restore: true })).pid === ann.pid, 'the owner still gets in');
}
console.log('account with a passkey a week old');
{
  const ann = await new P().hello(), k = await key(); await ann.save(k); clock += 8 * DAY;
  const mate = await ann.link('Mac'), k2 = await key(), other = await key();
  for (const [what, m] of [['sign everything else out', { k: 'signout', key: randomLetters(KEY_LEN) }], ['remove a device', { k: 'unway', id: mate.at!.way }], ['close the account', { k: 'forget' }]] as [string, any][]) ok((await ann.ask(m)).some(x => x.check), 'needs the passkey: ' + what);
  ok(!await ann.save(k2), 'needs the passkey: saving another one');
  const tv = await new P().hello(); await tv.send({ k: 'pair', dev: 'Xbox' }); const code = tv.last('pair').code;
  ok((await ann.ask({ k: 'approve', code })).some(x => x.check) && !tv.last('paired'), 'needs the passkey: approving a QR code');
  await (await new P().hello()).save(other); ok(!await ann.check(other), 'somebody else\'s passkey does not count');
  k.uv = false; ok(!await ann.check(k), 'nor does one without Face ID, fingerprint or PIN'); k.uv = true;
  const c = await ann.chal(), cred = await k.get(c.chal); await ann.send({ k: 'pkcheck', cred }); const n = ann.got.filter(m => m.k === 'checked').length; await ann.send({ k: 'pkcheck', cred });
  ok(n === 1 && ann.got.filter(m => m.k === 'checked').length === 1, 'an answer works once'); ok(!ann.last('pkchal').need || !(await ann.chal()).need, 'then nothing more is asked');
  await ann.send({ k: 'approve', code }); ok(tv.last('paired'), 'after the check the QR code is approved');
  ok(await ann.save(k2), 'and another passkey is saved');
  ok(await ann.remove(mate.at!.way!) && mate.shut && !(await new P(mate.key).hello()).in, 'one device removed, at once and for good');
  ok(!await ann.remove(ann.at!.way!), 'not the device in your hand');
  clock += 6 * 60e3; ok((await ann.chal()).need && !await ann.out(), 'five minutes later the check is needed again');
  const phone = (await (await new P().hello()).login(k))!; ok(phone.in && !await phone.out(), 'a new phone signs in with the old passkey');
  ok(await phone.check(k) && await phone.out() && ann.shut, 'and after a check with it may sign out the lost one');
  ok(await (await new P().hello()).login(k) && !await (await new P().hello()).login(k2), 'the passkey it used stays, the others go');
}
console.log('lost everything');
{
  const ann = await new P().hello(), pid = ann.pid; const r = await S.adm.run('recover', { pid }); const back = await new P().hello({ link: r.code });
  ok(back.pid === pid && back.last('signs').l.at(-1).what === 'code' && await back.out() && ann.shut, 'a recovery code from the admin may sign out the lost devices');
}
console.log('restoring');
{
  const ann = await new P().hello(), lost = await ann.link('Phone'), k = await key(), bob = await new P().hello(), pid = ann.pid, bobPid = bob.pid; await ann.save(k);
  const d = JSON.parse(JSON.stringify(S.adm.dump())); await ann.out(); const later = await ann.link('Xbox');
  await S.adm.run('restoreAll', { dump: d });
  ok(!(await new P(lost.key).hello({ restore: true })).in && !await (await new P().hello()).login(k), 'everyone restored: a signed-out phone and passkey stay out');
  ok((await new P(ann.key).hello()).pid === pid && (await new P(later.key).hello()).pid === pid, 'and the owner\'s own devices still work');
  const gone = await new P().hello(); S.adm.purge(gone.pid);
  const d2 = JSON.parse(JSON.stringify(S.adm.dump())), old = { ...d, tables: { ...d.tables, players: [...d.tables.players, { ...d.tables.players[0], id: gone.pid, khash: 'a'.repeat(64), code: 'AAAAAA', name: 'Gone', norm: 'gone' }] } };
  S = site(); await S.adm.run('restoreAll', { dump: d2 });
  ok((await new P(ann.key).hello()).pid === pid && (await new P(later.key).hello()).pid === pid && (await new P(bob.key).hello()).pid === bobPid, 'a new empty server: everyone gets in');
  ok(!(await new P(lost.key).hello({ restore: true })).in, 'but not the signed-out phone');
  await S.adm.run('restoreAll', { dump: old });
  ok(!S.hub.player(gone.pid) && !!S.hub.player(pid), 'and an erased player stays erased, even from an older copy');
  ok(!(await new P(lost.key).hello({ restore: true })).in && (await new P(ann.key).hello()).pid === pid, 'the older copy lets no signed-out phone in either');
  // a brand-new server again: the newest copy first brings the lists, so an account lost and found only in an old copy is checked too
  S = site(); await S.adm.run('restoreAll', { dump: { ...d2, tables: { ...d2.tables, players: d2.tables.players.filter((p: any) => p.id !== pid) } } }); await S.adm.run('restoreAll', { dump: d });
  ok(S.hub.player(pid) && !(await new P(lost.key).hello({ restore: true })).in, 'an account found only in the older copy comes back without its cancelled ways in');
}
console.log('older databases and size');
{
  const s = S.sql; s('DROP TABLE signlog'); s('DROP TABLE dead'); for (const t of ['devices', 'passkeys']) s(`ALTER TABLE ${t} DROP COLUMN at`); initSchema(s); initSchema(s);
  ok(s("SELECT * FROM pragma_table_info('devices')").some(r => r.name === 'at') && s('SELECT * FROM signlog').length === 0, 'a database from before this is brought up to date');
  const ann = await new P().hello(); for (let i = 0; i < 20; i++) S.hub.ways.note(ann.pid, 'join', 'Phone', '0123456789abcdef'); const d = s('SELECT d FROM signlog WHERE pid = ?', ann.pid)[0].d; ok(ann.last('signs').l.length === 8 && d.length < 320, `only the last eight changes are kept (${d.length} bytes)`);
  S.adm.purge(ann.pid); ok(!s('SELECT 1 FROM signlog WHERE pid = ?', ann.pid).length, 'and go with the account');
}
console.log(fails ? `${fails} FAILED` : 'all ways-in tests passed'); process.exit(fails ? 1 : 0);
