// Quick messages through the real relay code over real WebSockets: who gets what, the limit, and that nothing else gets through.
// Run: npm run saytest
import './env';
import { startRelay } from '../server/node-relay';
import { SAY_KEYS as RELAY_KEYS, SAY_BURST } from '../server/room';
import { RelayClient, NetEvent, emptyLobby, seatPeer, buildMatch, applyPreset } from '../src/net';
import { OnlineMatch } from '../src/match';
import { SAY_KEYS, SAY_BURST as MY_BURST } from '../src/say';

const PORT = 18793, sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let bad = 0; const ok = (name: string, v: boolean) => { if (!v) bad++; console.log((v ? 'PASS  ' : 'FAIL  ') + name); };
interface P { c: RelayClient; m?: OnlineMatch; says: any[] }
const join = (code: string, name: string) => new Promise<P>((res, rej) => {
  const p: P = { c: new RelayClient(`ws://localhost:${PORT}`), says: [] };
  p.c.onEvent = (e: NetEvent) => {
    if (e.k === 'welcome') res(p); if (e.k === 'error') rej(new Error(e.msg));
    if (e.k === 'msg' && e.d.k === 'start') p.m = new OnlineMatch(p.c, e.d.cfg, () => [0, 'ai']);
    else if (e.k === 'msg' && e.d.k === 'say') { p.says.push(e.d); p.m!.handle(e); } else p.m?.handle(e);
  };
  p.c.open(code ? { code, name } : { create: true, name });
});

const relay = await startRelay(PORT);
ok('the relay and the game know the same messages', RELAY_KEYS.join() === SAY_KEYS.join());
ok('the game limits a little sooner than the relay', MY_BURST < SAY_BURST);
const a = await join('', 'Ann'), b = await join(a.c.code, 'Bob'), c = await join(a.c.code, 'Cy');
b.c.send({ k: 'say', m: 'yes', all: true }); await sleep(60);
ok('nothing before the match starts', !a.says.length && !c.says.length);
const l = emptyLobby({ id: a.c.you, name: 'Ann' }); l.slots[2] = { s: 'open' }; seatPeer(l, { id: b.c.you, name: 'Bob' }); seatPeer(l, { id: c.c.you, name: 'Cy' }); l.slots[3] = { s: 'ai', level: 'easy' };
applyPreset(l, '2v2'); a.c.send({ k: 'start', cfg: buildMatch(l, 0, 5) }); await sleep(400);
const [ga, gb, gc] = [a, b, c].map(p => p.m!.game), hash = ga.world.hash();
ok('everyone can send', [ga, gb, gc].every(g => g.canSay()));

ga.act({ a: 'messages' });
ok('with a teammate the wheel opens on team lines', ga.radial!.title === 'To your team' && ga.radial!.items[0].label === 'Attack here');
ga.cam.x = 900; ga.cam.y = 700; ga.act({ a: 'messages' }); ok('pressing again closes it', !ga.radial);
ga.act({ a: 'messages' }); ga.act({ a: 'radialPick', index: 0 }); await sleep(60);
ok('team line reaches the teammate, with the place', gb.heard.length === 1 && gb.heard[0].key === 'attack' && gb.heard[0].x === 900 && gb.heard[0].y === 700 && gb.lastAlert?.x === 900);
ok('the other side is never sent it', c.says.length === 0);
ok('the sender sees it too', ga.heard.length === 1 && ga.heard[0].pid === ga.me && !ga.radial);

gc.act({ a: 'messages' });
ok('without a teammate online the wheel is for everyone', gc.radial!.title === 'To everyone');
gc.act({ a: 'radialPick', index: 0 }); await sleep(60);
ok('a line for everyone reaches both', gb.heard.length === 2 && ga.heard.length === 2 && ga.heard[1].all && ga.heard[1].x === undefined);

// mute: Ann (team wheel > To everyone > Mute > Cy)
ga.act({ a: 'messages' }); const pick = (t: string) => ga.act({ a: 'radialPick', index: ga.radial!.items.findIndex(i => i.label === t) });
pick('To everyone'); pick('Mute'); pick('Cy'); ok('mute wheel shows who is muted', ga.radial!.items.find(i => i.label === 'Cy')!.sub === 'muted');
ga.closeRadial(); const had = ga.heard.length;
gc.say('truce', true, { x: 0, y: 0 }); await sleep(60);
ok('a muted player is not shown, others still see them', ga.heard.length === had && gb.heard.at(-1)!.key === 'truce');

// a tampered client
const n = b.says.length;
for (const d of [{ m: 'buy gold', all: true }, { m: 'toString', all: true }, { m: 7 }, { all: true }]) c.c.send({ k: 'say', ...d });
await sleep(60); ok('unknown lines are dropped', b.says.length === n);
c.c.send({ k: 'say', m: 'yes', all: true, x: 5, y: 5, text: 'free text', from: 1 }); await sleep(60);
ok('nothing can ride along', JSON.stringify(b.says.at(-1)) === '{"k":"say","m":"yes","all":true}');
const before = b.says.length; for (let i = 0; i < 40; i++) c.c.send({ k: 'say', m: 'gg', all: true }); await sleep(80);
ok('spam is dropped quietly, the player stays in', b.says.length - before <= 2 && c.c.ws !== null);
const fake = { k: 'say', m: 'help', all: false, x: 1, y: 1 }; gb.hearSay(gc.me, fake);
ok('an enemy cannot mark a place on my map', gb.heard.at(-1)!.x === undefined);
gb.heard = []; for (let i = 0; i < 5; i++) gb.say('yes', false, { x: 0, y: 0 }); ok('my own spam is stopped with a note', gb.heard.length === 3 && gb.toasts.some(t => /Wait a moment/.test(t.text)));
ok('messages never touch the game world', ga.world.hash() === hash && gb.world.hash() === hash);

a.c.close(); c.c.close(); await sleep(80);
ok('nobody left to read: no more messages', !gb.canSay());
for (const p of [a, b, c]) p.c.close(); relay.close();
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
