// Sound effects: gunfire, explosions, deaths, ready/built cues and thunder.
// Files: audio/sfx/<key>.m4a (the build lists the ones that exist in __SFX__). Never part of the
// simulation, so online games can't go out of sync. Web Audio buffers when sound runs there
// (cheap enough for big fights on Xbox), otherwise short <audio> elements with a tighter cap.
import { AudioSettings, sharedAudio } from './music';

declare const __SFX__: string[];
const HAVE = new Set<string>(typeof __SFX__ !== 'undefined' ? __SFX__.map(f => f.replace(/\.m4a$/, '')) : []);
const url = (k: string) => 'audio/sfx/' + k + '.m4a';

// units without a recording of their own borrow the closest one
const LIKE: Record<string, string> = { runner: 'rifle', guard: 'rifle', lance: 'rocket', mortar: 'artillery', comet: 'artillery', ox: 'apc', mantis: 'tank', tortoise: 'warden', porcupine: 'rocket', hornet: 'gunship',
  raider: 'rifle', tube: 'rocket', coyote: 'scout', mole: 'apc', rigger: 'rifle', flak: 'scout', drumfire: 'artillery', hauler: 'warden',
  piercer: 'trooper', skiff: 'trooper', manta: 'trooper', strider: 'needle',
  picket: 'trooper', roller: 'scout', mule: 'apc', riveter: 'drifter', anvil: 'drifter', kite: 'trooper', quiver: 'rocket', paragon: 'needle' };
// one generic cue for every unit/building kind
function resolve(key: string): string {
  key = key.replace(/_(elders|shards)_/, '_'); // the alien races share their sounds
  if (HAVE.has(key)) return key;
  if (key.startsWith('ready_')) return 'ready';
  if (key.startsWith('built_')) return 'built';
  if (key.startsWith('shot_') && LIKE[key.slice(5)]) return 'shot_' + LIKE[key.slice(5)];
  return key;
}

const PER_KEY = 3, TOTAL = 14, MEDIA_TOTAL = 5; // at most this many copies of one sound / of all sounds at once
const MIN_GAP = 0.05;                          // seconds between two starts of the same sound
const buffers = new Map<string, AudioBuffer>();
const loading = new Set<string>();
const live = new Map<string, number>();
let total = 0;
const lastAt: Record<string, number> = {};
let out: GainNode | null = null, outCtx: AudioContext | null = null;
const now = () => performance.now() / 1000;

function load(ac: AudioContext, k: string) {
  if (buffers.has(k) || loading.has(k)) return;
  loading.add(k);
  fetch(url(k)).then(r => { if (!r.ok) throw new Error('http'); return r.arrayBuffer(); })
    .then(b => new Promise<AudioBuffer>((res, rej) => ac.decodeAudioData(b, res, rej)))
    .then(buf => { buffers.set(k, buf); })
    .catch(() => { HAVE.delete(k); })
    .finally(() => loading.delete(k));
}

/** decode every effect in the background (match start, after sound is unlocked) */
export function preloadSfx() { const ac = sharedAudio(); if (ac) for (const k of HAVE) load(ac, k); }

export function hasSfx(key: string) { return HAVE.has(resolve(key)); }

/** play an effect; pan -1..1 (left..right of the screen); rate < 1 = deeper and longer (big blasts); delay in s */
export function playSfx(key: string, volume = 1, pan = 0, rate = 1, delay = 0) {
  const k = resolve(key);
  if (!HAVE.has(k) || AudioSettings.muted || AudioSettings.sfx <= 0) return;
  const t = now();
  if (t - (lastAt[k] || -9) < MIN_GAP) return;
  const n = live.get(k) || 0;
  const ac = sharedAudio();
  if (n >= PER_KEY || total >= (ac ? TOTAL : MEDIA_TOTAL)) return;
  const v = Math.min(1, volume * AudioSettings.sfx * (1 - 0.15 * n)); // stacked copies a little quieter
  const done = () => { live.set(k, Math.max(0, (live.get(k) || 1) - 1)); total = Math.max(0, total - 1); };
  if (ac) {
    const buf = buffers.get(k);
    if (!buf) { load(ac, k); return; }
    if (outCtx !== ac) { out = ac.createGain(); out.gain.value = 0.9; out.connect(ac.destination); outCtx = ac; }
    const src = ac.createBufferSource(); src.buffer = buf;
    // small pitch spread so a burst of the same gun doesn't sound like a loop
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = ac.createGain(); g.gain.value = v;
    let node: AudioNode = g;
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)) * 0.7; g.connect(p); node = p; }
    src.connect(g); node.connect(out!);
    src.onended = done; src.start(ac.currentTime + Math.max(0, delay));
  } else {
    try { const a = new Audio(url(k)); a.volume = v; a.onended = done; a.onerror = done; a.play().catch(done); } catch { return; }
  }
  lastAt[k] = t; live.set(k, n + 1); total++;
}

// a deep thump under big explosions: a short falling sine, felt more than heard (made on the fly, no file)
let lastThump = 0;
export function thump(strength = 1, pan = 0, delay = 0) {
  const ac = sharedAudio();
  if (!ac || AudioSettings.muted || AudioSettings.sfx <= 0) return;
  const t = now(); if (t - lastThump < 0.09) return; lastThump = t;
  if (outCtx !== ac) { out = ac.createGain(); out.gain.value = 0.9; out.connect(ac.destination); outCtx = ac; }
  const t0 = ac.currentTime + Math.max(0, delay), len = 0.35 + strength * 0.35;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(90 + strength * 20, t0); o.frequency.exponentialRampToValueAtTime(32, t0 + len);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.min(1, 0.55 * strength * AudioSettings.sfx), t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  let node: AudioNode = g;
  if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)) * 0.5; g.connect(p); node = p; }
  o.connect(g); node.connect(out!); o.start(t0); o.stop(t0 + len + 0.05);
}
