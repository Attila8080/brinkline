// Music: Suno tracks played through Web Audio so loops have no gap.
//   menus           -> menu loop
//   in a match      -> calm loop, crossfading to the battle loop while there is fighting near you
//   match over      -> victory or defeat sting, then the theme song on the results screen
// Browsers only allow sound after a tap, click or key press; unlock() is wired to those.
// Settings (music volume, effects volume, mute) are kept in localStorage.

const FILES = { menu: 'menu', calm: 'calm', battle: 'battle', victory: 'victory', defeat: 'defeat', theme: 'theme-song' } as const;
type Key = keyof typeof FILES;
const LOOPS: Key[] = ['menu', 'calm', 'battle', 'theme'];

const SKEY = 'brinkline.audio.v1';
export const AudioSettings = { music: 0.7, sfx: 0.8, muted: false };
try { Object.assign(AudioSettings, JSON.parse(localStorage.getItem(SKEY) || '{}')); } catch { /* defaults */ }
export function saveAudio() { try { localStorage.setItem(SKEY, JSON.stringify(AudioSettings)); } catch { /* private mode */ } apply(); }

let ac: AudioContext | null = null;
let master: GainNode | null = null;
const buffers: Partial<Record<Key, AudioBuffer>> = {};
const loading: Partial<Record<Key, boolean>> = {};
const failed: Partial<Record<Key, boolean>> = {}; // never retry a missing file
const voices: Partial<Record<Key, { src: AudioBufferSourceNode; gain: GainNode }>> = {};

type Mode = 'off' | 'menu' | 'match' | 'end';
let mode: Mode = 'off';
let ended: 'victory' | 'defeat' | null = null;
let themeAt = 0; // context time when the theme song starts after a sting
let stingDue = 0; // >0: sting still loading, give up waiting at this time
let heat = 0, lastFight = -99, battle = false;

function apply() {
  if (master && ac) master.gain.setTargetAtTime(AudioSettings.muted ? 0 : AudioSettings.music, ac.currentTime, 0.1);
}

export function unlock() {
  if (!ac) {
    const C = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!C) return;
    ac = new C() as AudioContext;
    master = ac.createGain(); master.connect(ac.destination); apply();
    load('menu'); load('calm'); load('battle');
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
}

function load(k: Key) {
  if (!ac || buffers[k] || loading[k] || failed[k] || location.protocol === 'file:') return;
  loading[k] = true;
  fetch('audio/' + FILES[k] + '.m4a').then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
    .then(b => new Promise<AudioBuffer>((res, rej) => ac!.decodeAudioData(b, res, rej)))
    .then(buf => { buffers[k] = buf; })
    .catch(() => { failed[k] = true; /* no file (e.g. the single-file build): stay silent */ })
    .finally(() => { loading[k] = false; });
}

// start a track (if loaded and not already playing) and fade it to the wanted level
function level(k: Key, want: number, fade = 0.6) {
  if (!ac || !master) return;
  let v = voices[k];
  if (!v && want > 0.001) {
    const buf = buffers[k]; if (!buf) { load(k); return; }
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = LOOPS.includes(k);
    const gain = ac.createGain(); gain.gain.value = 0;
    src.connect(gain); gain.connect(master); src.start();
    src.onended = () => { if (voices[k]?.src === src) delete voices[k]; };
    v = voices[k] = { src, gain };
  }
  if (!v) return;
  v.gain.gain.setTargetAtTime(want, ac.currentTime, fade / 3);
  if (want <= 0.001) { const s = v.src; setTimeout(() => { if (voices[k]?.src === s && voices[k]!.gain.gain.value < 0.01) { try { s.stop(); } catch { /* done */ } delete voices[k]; } }, fade * 1000 + 400); }
}

function oneShot(k: Key) {
  if (!ac || !master) return;
  const buf = buffers[k]; if (!buf) return;
  const src = ac.createBufferSource(); src.buffer = buf;
  const gain = ac.createGain(); gain.gain.value = 1;
  src.connect(gain); gain.connect(master); src.start();
}

// ----- called by the game -----

/** fighting involving you (your shots, or shots landing on your things) */
export function combatPing() {
  if (!ac) return;
  heat = Math.min(10, heat + 1); lastFight = ac.currentTime;
}

export function matchStart() { mode = 'match'; ended = null; heat = 0; battle = false; lastFight = -99; load('victory'); load('defeat'); load('theme'); }
export function toMenu() { mode = 'menu'; ended = null; }

export function matchEnd(won: boolean) {
  if (ended) return;
  ended = won ? 'victory' : 'defeat';
  mode = 'end';
  load('theme');
  for (const k of ['menu', 'calm', 'battle'] as Key[]) level(k, 0, 0.8);
  const buf = buffers[ended];
  if (ac && buf) { oneShot(ended); themeAt = ac.currentTime + buf.duration + 0.8; stingDue = 0; }
  else { load(ended); stingDue = (ac?.currentTime || 0) + 4; themeAt = Infinity; }
}

/** once per frame */
export function updateMusic(dt: number, wantMode: 'menu' | 'match') {
  if (!ac) return;
  if (mode !== 'end' && mode !== wantMode) { if (wantMode === 'match') matchStart(); else toMenu(); }
  if (mode === 'end' && wantMode === 'menu') toMenu();
  heat = Math.max(0, heat - dt * 0.6);
  const t = ac.currentTime;
  if (mode === 'menu') { level('menu', 1, 1.2); level('calm', 0); level('battle', 0); level('theme', 0, 1.5); }
  else if (mode === 'match') {
    // into battle after a few hits close together; back to calm after ~8 quiet seconds
    if (!battle && heat >= 3) battle = true;
    if (battle && t - lastFight > 8) battle = false;
    level('menu', 0, 1); level('theme', 0, 1);
    level('calm', battle ? 0 : 1, 2); level('battle', battle ? 1 : 0, battle ? 2 : 3);
  } else if (mode === 'end') {
    if (stingDue && ended) { // sting was still loading when the match ended
      const buf = buffers[ended];
      if (buf) { oneShot(ended); themeAt = t + buf.duration + 0.8; stingDue = 0; }
      else if (t > stingDue) { themeAt = t; stingDue = 0; }
    }
    if (t >= themeAt) level('theme', 0.85, 2);
  }
}

export function musicDebug() { return { mode, battle, heat: +heat.toFixed(2), state: ac?.state, loaded: Object.keys(buffers), playing: Object.keys(voices) }; }
