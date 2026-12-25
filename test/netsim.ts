// Simulated online matches: several headless clients play through the real relay code over real
// WebSockets, with random network delay and uneven frame rates. Each "human" is driven by the AI
// (sending its orders over the network). Checks that every client ends in the identical state,
// that a player leaving mid-match is replaced by an AI on every client at the same tick,
// and that a deliberately corrupted client is caught by the desync check.
import { PROTOCOL } from '../src/net';
import './env';
import { startRelay } from '../server/node-relay';
import { RelayClient, emptyLobby, seatPeer, buildMatch, Lobby, NetEvent, applyPreset } from '../src/net';
import { OnlineMatch } from '../src/match';
import { AI } from '../src/ai';

const PORT = 18787;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

interface Bot { client: RelayClient; match?: OnlineMatch; brain?: AI; queue: NetEvent[]; stopAt: number; done: boolean; quitAt?: number; corruptAt?: number; maxLead: number }

function connect(create: boolean, code: string, name: string, latency: [number, number]): Promise<Bot> {
  return new Promise((res, rej) => {
    const client = new RelayClient(`ws://localhost:${PORT}`);
    const bot: Bot = { client, queue: [], stopAt: 0, done: false, maxLead: 0 };
    // simulated network: each incoming message is delivered after a random delay, in order
    // one ordered queue per client, like a real WebSocket (which never reorders)
    const inbox: { due: number; e: NetEvent }[] = [];
    let lastDue = 0, timer: any = null;
    const drain = () => {
      timer = null;
      while (inbox.length && inbox[0].due <= Date.now()) { const { e } = inbox.shift()!; if (bot.match) bot.match.handle(e); else bot.queue.push(e); }
      if (inbox.length) timer = setTimeout(drain, Math.max(0, inbox[0].due - Date.now()));
    };
    client.onEvent = e => {
      const due = Math.max(lastDue, Date.now() + latency[0] + Math.random() * (latency[1] - latency[0])); lastDue = due;
      inbox.push({ due, e }); if (!timer) timer = setTimeout(drain, Math.max(0, inbox[0].due - Date.now()));
      if (e.k === 'welcome') res(bot);
      if (e.k === 'error' && !bot.match) rej(new Error(e.msg));
    };
    client.open({ create, code, name });
  });
}

async function runMatch(title: string, opts: { humans: number; ais: ('easy' | 'normal' | 'hard')[]; mode: 'ffa' | '2v2'; ticks: number; quit?: { who: number; at: number }; corrupt?: { who: number; at: number }; latency?: [number, number] }) {
  const lat = opts.latency || [5, 60];
  const host = await connect(true, '', 'Host', lat);
  const bots = [host];
  for (let i = 1; i < opts.humans; i++) bots.push(await connect(false, host.client.code, 'P' + (i + 1), lat));
  await sleep(150);
  const lobby: Lobby = emptyLobby({ id: host.client.you, name: 'Host' });
  lobby.slots = [{ s: 'human', peer: host.client.you, name: 'Host' }, { s: 'open' }, { s: 'open' }, { s: 'open' }];
  for (const b of bots.slice(1)) seatPeer(lobby, { id: b.client.you, name: 'x' });
  for (const lvl of opts.ais) { const i = lobby.slots.findIndex(s => s.s === 'open'); lobby.slots[i] = { s: 'ai', level: lvl }; }
  applyPreset(lobby, opts.mode);
  const cfg = buildMatch(lobby, 0, 5);
  host.client.send({ k: 'start', cfg });
  // everyone, the host too, starts on the start message the relay sends back (with the relay's seed)
  const begin = (b: Bot, c: typeof cfg) => {
    b.match = new OnlineMatch(b.client, c, () => [0, 'ai']);
    b.brain = new AI(b.match.game.me, 'hard', 99 + b.match.game.me);
    for (const e of b.queue.splice(0)) b.match.handle(e);
  };
  for (const b of bots) {
    const st = b.queue.findIndex(e => e.k === 'msg' && e.d.k === 'start');
    if (st >= 0) { const e = b.queue.splice(st, 1)[0] as any; begin(b, e.d.cfg); }
    else { await new Promise<void>(r => { const iv = setInterval(() => { const i = b.queue.findIndex(e => e.k === 'msg' && e.d.k === 'start'); if (i >= 0) { clearInterval(iv); const e = b.queue.splice(i, 1)[0] as any; begin(b, e.d.cfg); r(); } }, 5); }); }
  }
  bots.forEach((b, i) => { if (opts.quit?.who === i) b.quitAt = opts.quit.at; if (opts.corrupt?.who === i) b.corruptAt = opts.corrupt.at; });

  // run each client in its own loop with uneven speed until it reaches the target tick
  const t0 = Date.now();
  let stalls = 0;
  await Promise.all(bots.map(async (b, i) => {
    const g = b.match!.game; let brainTick = -1;
    while (g.world.tick < opts.ticks && !g.over) {
      if (b.quitAt !== undefined && g.world.tick >= b.quitAt) { b.client.close(); b.done = true; return; }
      if (b.match!.lost) { b.done = true; return; } // removed by the relay (out of sync)
      if (b.corruptAt !== undefined && g.world.tick >= b.corruptAt) { g.world.players[g.me].supply += 1; b.corruptAt = undefined; }
      // the "human": the AI decides, orders go through game.issue -> network
      const steps = 1 + Math.floor(Math.random() * 3);
      for (let k = 0; k < steps && g.world.tick < opts.ticks; k++) {
        if (b.brain && g.pl.alive && brainTick !== g.world.tick) { brainTick = g.world.tick; for (const c of b.brain.update(g.world)) g.issue(c); }
        if (!g.tick()) { stalls++; break; }
      }
      b.maxLead = Math.max(b.maxLead, g.session.lead());
      await sleep(i === 0 ? 0 : Math.random() < 0.05 ? 20 : 1);
      if (Date.now() - t0 > 120000) throw new Error('timeout at tick ' + g.world.tick);
    }
  }));
  // let any stragglers reach the end tick
  const live = bots.filter(b => !b.done);
  const ticks = live.map(b => b.match!.game.world.tick);
  const endTick = Math.min(...ticks);
  const hashes = live.map(b => b.match!.game.world.tick === endTick ? b.match!.game.world.hash() : -1);
  const same = live.every(b => b.match!.game.world.tick === live[0].match!.game.world.tick) && hashes.every(h => h === hashes[0]);
  const desyncs = live.map(b => b.match!.game.session.desync);
  const g0 = live[0].match!.game;
  const takeovers = live.map(b => b.match!.game.ais.map(a => a.me).join(','));
  const dropTicks = live.map(b => [...b.match!.game.session.dropAt.entries()].map(([p, t]) => p + '@' + t).join(','));
  console.log(`\n[${title}] ${opts.humans} humans + ${opts.ais.length} AI, ${opts.mode}, ${((Date.now() - t0) / 1000).toFixed(1)}s wall, ${stalls} waits`);
  console.log(`  end ticks ${ticks.join('/')}  winner team ${g0.world.winTeam} ${g0.world.winReason}`);
  console.log(`  hashes ${hashes.map(h => h.toString(16)).join(' ')}  identical: ${same}`);
  console.log(`  alive ${g0.world.players.map(p => p.name + (p.alive ? '' : '(out)')).join(', ')}  masts ${g0.world.players.map(p => p.towers).join('/')}`);
  console.log(`  AI seats per client: ${takeovers.join(' | ')}  drops: ${dropTicks.join(' | ')}`);
  console.log(`  desync reports: ${desyncs.map(d => (d ? `tick ${d.tick} vs player ${d.player}` : 'none')).join(' | ')}`);
  for (const b of bots) b.client.close();
  await sleep(100);
  const seeds = bots.map(b => b.match!.cfg.seed);
  console.log(`  seeds ${seeds.join('/')}  removed by relay: ${bots.map(b => b.match!.lost).join('/')}`);
  return { same, desyncs, takeovers, dropTicks, seeds, lost: bots.map(b => b.match!.lost), live: live.length };
}

// Relay rules: old clients, bad or foreign start messages, messages the game never sends.
async function relayChecks(): Promise<[string, boolean][]> {
  const out: [string, boolean][] = [];
  const raw = (q: string) => new Promise<{ ws: WebSocket; got: any[] }>(res => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws?${q}`); const got: any[] = [];
    ws.onmessage = ev => { const m = JSON.parse(String(ev.data)); got.push(m); if (m.k === 'welcome' || m.k === 'error') res({ ws, got }); };
  });
  const old = await raw('create=1&name=Old');
  out.push(['old game version asked to reload', old.got[0].k === 'error' && /reload/.test(old.got[0].msg)]);
  const h = await raw('create=1&name=H&v=' + PROTOCOL), code = h.got[0].code, hid = h.got[0].you;
  const g = await raw(`code=${code}&name=G&v=${PROTOCOL}`), gid = g.got[0].you;
  await sleep(50);
  const mk = (ai: string) => ({ delay: 5, mode: 'ffa', map: 'random', players: [{ pid: 0, name: 'H', peer: hid, team: 0, color: 0 }, { pid: 1, name: 'G', peer: gid, team: 1, color: 1 }, { pid: 2, name: 'AI', ai, team: 2, color: 2 }] });
  g.ws.send(JSON.stringify({ k: 'start', cfg: mk('easy') }));      // a guest cannot start
  g.ws.send(JSON.stringify({ k: 'lobby', l: { slots: [] } }));      // or speak for the lobby
  g.ws.send(JSON.stringify({ k: 'chat', text: 'spam' }));           // unknown kinds go nowhere
  h.ws.send(JSON.stringify({ k: 'start', cfg: mk('godmode') }));   // bad AI level refused
  await sleep(100);
  out.push(['guest start/lobby/unknown messages dropped', !h.got.some(m => m.k === 'm')]);
  out.push(['bad start refused with a reason', h.got.some(m => m.k === 'nostart') && !g.got.some(m => m.k === 'm')]);
  const evil = mk('hard'); (evil as any).seed = 42; (evil as any).extra = 'x'; evil.players[0].name = '<b>Hi</b>';
  h.ws.send(JSON.stringify({ k: 'start', cfg: evil }));
  await sleep(100);
  const st = g.got.find(m => m.k === 'm' && m.d.k === 'start'), mine = h.got.find(m => m.k === 'm' && m.d.k === 'start');
  out.push(['start: relay seed, unknown fields dropped, names cleaned, host gets it too', !!st && !!mine && st.d.cfg.seed !== 42 && st.d.cfg.seed === mine.d.cfg.seed && !('extra' in st.d.cfg) && st.d.cfg.players[0].name === 'bHib']);
  const n = g.got.length;
  h.ws.send(JSON.stringify({ k: 'lobby', l: { slots: [] } }));     // after the start only frames pass
  h.ws.send(JSON.stringify({ k: 'f', t: 5, c: new Array(51).fill({ t: 'stop', ids: [] }) })); // too many orders
  h.ws.send(JSON.stringify({ k: 'f', t: 5, c: [] }));
  await sleep(100);
  out.push(['after start: only valid frames pass', g.got.length === n + 1 && g.got[n].d.k === 'f']);
  h.ws.close(); g.ws.close(); await sleep(50);
  return out;
}

const relay = await startRelay(PORT, { msgRate: 100000 }); // tests run faster than real time
const results: [string, boolean][] = [];
try {
  let r: Awaited<ReturnType<typeof runMatch>>;
  if (process.env.ONLY_DROP) { r = await runMatch('3 humans + 1 AI, one quits', { humans: 3, ais: ['easy'], mode: 'ffa', ticks: 1700, quit: { who: 2, at: 1500 } }); console.log(r.dropTicks); process.exit(0); }
  r = await runMatch('1v1 humans', { humans: 2, ais: [], mode: 'ffa', ticks: 3600 });
  results.push(['1v1 identical', r.same && r.desyncs.every(d => !d)]);
  results.push(['relay picked one seed for everyone', r.seeds[0] !== 0 && r.seeds.every(x => x === r.seeds[0])]);
  r = await runMatch('4 humans FFA', { humans: 4, ais: [], mode: 'ffa', ticks: 4800, latency: [10, 120] });
  results.push(['4p FFA identical', r.same && r.desyncs.every(d => !d)]);
  r = await runMatch('2 humans + 2 AI, 2v2', { humans: 2, ais: ['normal', 'hard'], mode: '2v2', ticks: 6000 });
  results.push(['2v2 with AI identical', r.same && r.desyncs.every(d => !d)]);
  r = await runMatch('3 humans + 1 AI, one quits', { humans: 3, ais: ['easy'], mode: 'ffa', ticks: 4000, quit: { who: 2, at: 1500 } });
  results.push(['drop: survivors identical', r.same && r.desyncs.every(d => !d)]);
  if (process.env.ONLY_DROP) { console.log(results); process.exit(0); }
  results.push(['drop: AI took over same tick everywhere', new Set(r.dropTicks).size === 1 && r.takeovers.every(t => t.split(',').length === 2)]);
  r = await runMatch('desync: majority vote', { humans: 3, ais: [], mode: 'ffa', ticks: 800, corrupt: { who: 1, at: 300 } });
  results.push(['desync: odd one out removed, AI took over', r.lost.join() === 'false,true,false' && r.live === 2 && r.same && new Set(r.dropTicks).size === 1 && r.takeovers.every(t => t === '1')]);
  r = await runMatch('desync: 1v1, no majority', { humans: 2, ais: [], mode: 'ffa', ticks: 800, corrupt: { who: 1, at: 300 } });
  results.push(['desync 1v1: caught, nobody removed', r.desyncs.every(d => !!d) && r.lost.every(x => !x)]);
  for (const [k, v] of await relayChecks()) results.push([k, v]);
} finally { relay.close(); }
console.log('\n' + results.map(([k, v]) => `${v ? 'PASS' : 'FAIL'}  ${k}`).join('\n'));
process.exit(results.every(([, v]) => v) ? 0 : 1);
