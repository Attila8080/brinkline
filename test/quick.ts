// Quick Match through the real relay code over real WebSockets (waits shortened):
// people pressing Quick Match land in the same public room, the relay counts down, fills empty seats
// with AI and starts the match itself; every screen then plays the identical game.
// Run: npm run quicktest
import './env';
import { startRelay } from '../server/node-relay';
import { QUICK_TIMES } from '../server/quick';
import { RelayClient, NetEvent } from '../src/net';
import { OnlineMatch } from '../src/match';

const PORT = 18790;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
QUICK_TIMES.wait = 2500; QUICK_TIMES.full = 500; QUICK_TIMES.minLeft = 1000;

interface C { c: RelayClient; ev: NetEvent[]; name: string }
function quick(name: string, opts: { create?: boolean; code?: string } = { }): Promise<C> {
  return new Promise((res, rej) => {
    const c = new RelayClient(`ws://localhost:${PORT}`), me: C = { c, ev: [], name };
    c.onEvent = e => { me.ev.push(e); if (e.k === 'welcome') res(me); if (e.k === 'error') rej(new Error(e.msg)); };
    c.open(opts.create || opts.code ? { ...opts, name } : { quick: true, name });
  });
}
const startOf = (x: C) => (x.ev.find(e => e.k === 'msg' && e.d?.k === 'start') as any)?.d.cfg;
const lastQ = (x: C) => [...x.ev].reverse().find(e => e.k === 'q') as any;
async function waitFor(f: () => boolean, ms: number) { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await sleep(20); } return true; }

const results: [string, boolean][] = [];
const ok = (name: string, v: boolean) => { results.push([name, v]); console.log((v ? 'PASS ' : 'FAIL ') + name); };

const relay = await startRelay(PORT, { msgRate: 2000 }); // the test plays faster than real time (20 frames/s)

// 1. three people: same room, countdown, AI fills seat 4, everyone starts the same match
const a = await quick('Wasp'), b = await quick('Phoenix');
const host = await quick('Room host', { create: true }); // a normal private room is never handed out by Quick Match
const c = await quick('Dufus');
ok('three Quick Match players share one room', a.c.code === b.c.code && b.c.code === c.c.code && a.c.quick && c.c.quick);
ok('private rooms stay private', host.c.code !== a.c.code && !host.c.quick);
await sleep(100);
const q = lastQ(a);
ok('lobby shows the three names and a countdown', q && q.names.join() === 'Wasp,Phoenix,Dufus' && q.left > 0 && q.left <= 2600);
// a player tries host powers in the quick room: all ignored
a.c.send({ k: 'kick', id: c.c.you }); b.c.send({ k: 'lobby', l: { slots: [] } }); c.c.send({ k: 'start', cfg: { players: [] } });
await sleep(150);
ok('nobody can kick, edit the lobby or start by hand', !c.ev.some(e => e.k === 'error') && ![a, b, c].some(x => x.ev.some(e => e.k === 'msg' && e.d?.k === 'lobby')) && !startOf(a));
await waitFor(() => [a, b, c].every(x => !!startOf(x)), 4000);
const cfgs = [a, b, c].map(startOf);
ok('relay starts the match on its own', cfgs.every(Boolean));
const cfg = cfgs[0];
ok('4 seats: 3 people + 1 Normal AI, free for all', cfg.players.length === 4 && cfg.players.filter((p: any) => p.peer !== undefined).length === 3 && cfg.players[3].ai === 'normal' && new Set(cfg.players.map((p: any) => p.team)).size === 4);
ok('everyone got the same seed and settings', cfgs.every(x => JSON.stringify(x) === JSON.stringify(cfg)));
// play 300 ticks on every screen and compare
const ms = [a, b, c].map(x => { const m = new OnlineMatch(x.c, startOf(x), () => [0, 'test']); for (const e of x.ev.slice(x.ev.findIndex(e => e.k === 'msg' && e.d?.k === 'start') + 1)) m.handle(e); x.c.onEvent = e => m.handle(e); return m; });
const t0 = Date.now();
while (ms.some(m => m.game.world.tick < 300) && Date.now() - t0 < 30000) { for (const m of ms) for (let k = 0; k < 3 && m.game.world.tick < 300; k++) if (!m.game.tick()) break; await sleep(1); }
const hs = ms.map(m => m.game.world.tick + ':' + m.game.world.hash());
ok('all three screens identical after 300 ticks (' + ms[0].game.world.map.name + ')', hs.every(h => h === hs[0]) && ms[0].game.world.tick === 300);

// 2. the started room is no longer offered; someone alone can choose to play the AI
const solo = await quick('Late');
ok('a started room is never handed out again', solo.c.code !== a.c.code);
await sleep(QUICK_TIMES.wait + 600);
ok('alone: no countdown, nothing starts', !startOf(solo) && lastQ(solo).left === -1);
solo.c.send({ k: 'qgo' });
await waitFor(() => !!startOf(solo), 1000);
const sc = startOf(solo);
ok('alone + "Play the AI now": 1 person vs 3 AI', !!sc && sc.players.length === 4 && sc.players.filter((p: any) => p.ai).length === 3);

// 3. four people: the room fills and starts quickly with no AI; the first one leaving does not close it
const f1 = await quick('F1'), f2 = await quick('F2');
await sleep(50);
f1.c.close(); // first in (the room's host) gives up before the start
await sleep(100);
ok('first player leaving keeps the quick room open', !f2.ev.some(e => e.k === 'error') && lastQ(f2).names.join() === 'F2');
const f3 = await quick('F3'), f4 = await quick('F4'), f5 = await quick('F5');
ok('the room the first player left gets refilled', [f3, f4, f5].every(x => x.c.code === f2.c.code));
const tFull = Date.now();
await waitFor(() => [f2, f3, f4, f5].every(x => !!startOf(x)), 3000);
const fc = startOf(f2);
const took = Date.now() - tFull; // 0.5 s of "get ready", then the relay's next once-a-second check
ok(`full room starts within 1.5 s with 4 people and no AI (${took} ms)`, !!fc && took < 1700 && fc.players.every((p: any) => p.peer !== undefined) && fc.players.length === 4);
const f6 = await quick('F6');
ok('5th person gets a new room', f6.c.code !== f2.c.code);

// 4. the matchmaker forgets closed rooms
for (const x of [a, b, c, host, solo, f2, f3, f4, f5, f6]) x.c.close();
await sleep(300);
ok('matchmaker holds no open rooms once everyone left', relay.mm.open.size === 0);

relay.close();
const bad = results.filter(r => !r[1]);
console.log(`\n${results.length - bad.length}/${results.length} passed`);
process.exit(bad.length ? 1 : 0);
