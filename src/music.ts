// Music: Suno tracks.
//   menus           -> menu loop
//   in a match      -> calm loop, crossfading to the battle loop while there is fighting near you
//   match over      -> victory or defeat sting, then the theme song on the results screen
// Browsers only allow sound after a tap, click or key press; unlock() is wired to those and to the
// "Press A" start screen. Two players:
//   'webaudio' (gapless loops)            - the normal path
//   'media'    (<audio> elements, simpler) - used when Web Audio stays blocked or can't decode the
//              files; Edge sometimes lets media elements play when it holds Web Audio back.
// Settings (music, effects and voice volume, subtitles, mute) are kept in localStorage.
// Unit voices (voice.ts) share this audio context and duck the music while a line plays.

const FILES = { menu: 'menu', calm: 'calm', battle: 'battle', victory: 'victory', defeat: 'defeat', theme: 'theme-song' } as const;
type Key = keyof typeof FILES;
const LOOPS: Key[] = ['menu', 'calm', 'battle', 'theme'];
const url = (k: Key) => 'audio/' + FILES[k] + '.m4a';

const SKEY = 'brinkline.audio.v1';
export const AudioSettings = { music: 0.7, sfx: 0.8, voice: 0.8, subs: false, muted: false };
try { Object.assign(AudioSettings, JSON.parse(localStorage.getItem(SKEY) || '{}')); } catch { /* defaults */ }
export function saveAudio() { try { localStorage.setItem(SKEY, JSON.stringify(AudioSettings)); } catch { /* private mode */ } apply(); }
let duckUntil = 0, ducked = false; // music dips by 30% while a unit speaks
const musicVol = () => (AudioSettings.muted ? 0 : AudioSettings.music * (ducked ? 0.7 : 1));

let backend: 'none' | 'webaudio' | 'media' = 'none';
let ac: AudioContext | null = null;
let master: GainNode | null = null;
const buffers: Partial<Record<Key, AudioBuffer>> = {};
const loading: Partial<Record<Key, boolean>> = {};
const failed: Partial<Record<Key, boolean>> = {}; // never retry a missing file
let decodeFails = 0;
const voices: Partial<Record<Key, { src: AudioBufferSourceNode; gain: GainNode }>> = {};
// media backend
const els: Partial<Record<Key, HTMLAudioElement>> = {};
const elLevel: Partial<Record<Key, { cur: number; want: number; rate: number }>> = {};
let mediaBlocked = false, mediaPlaying = false;
let unlockTries = 0, firstTry = 0;

type Mode = 'off' | 'menu' | 'match' | 'end';
let mode: Mode = 'off';
let ended: 'victory' | 'defeat' | null = null;
let themeAt = 0; // time when the theme song starts after a sting
let stingDue = 0; // >0: sting still loading, give up waiting at this time
let heat = 0, lastFight = -99, battle = false;
const now = () => performance.now() / 1000;

function apply() {
  if (master && ac) master.gain.setTargetAtTime(musicVol(), ac.currentTime, 0.1);
}

/** for voice.ts: the running Web Audio context, or null (then voices use the backup player) */
export function sharedAudio(): AudioContext | null { return backend === 'webaudio' && ac && ac.state === 'running' ? ac : null; }
/** sound has been unlocked by a press (either player) */
export const soundReady = () => backend !== 'none' && location.protocol !== 'file:';
/** dip the music for this many seconds (a unit is talking) */
export function duckMusic(secs: number) {
  duckUntil = Math.max(duckUntil, now() + secs);
  if (!ducked) { ducked = true; apply(); }
}

/** call from any tap, click, key or controller press */
export function unlock() {
  unlockTries++; if (!firstTry) firstTry = now();
  if (location.protocol === 'file:') return;
  if (backend === 'none' || backend === 'webaudio') {
    if (!ac) {
      const C = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (C) {
        try { ac = new C() as AudioContext; master = ac.createGain(); master.connect(ac.destination); apply(); backend = 'webaudio'; load('menu'); load('calm'); load('battle'); }
        catch { ac = null; }
      }
      if (!ac) useMedia();
    }
    if (ac && ac.state !== 'running') ac.resume().catch(() => {});
    // a silent one-sample buffer: some browsers only unlock once something actually plays inside the gesture
    if (ac) { try { const b = ac.createBuffer(1, 1, 22050); const s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0); } catch { /* ignore */ } }
  }
  if (backend === 'media') for (const k of Object.keys(els) as Key[]) { const e = els[k]!; if (e.paused && (elLevel[k]?.want || 0) > 0) e.play().then(() => { mediaBlocked = false; mediaPlaying = true; }).catch(() => { mediaBlocked = true; }); }
}

function useMedia() {
  if (backend === 'media') return;
  for (const k of Object.keys(voices) as Key[]) { try { voices[k]!.src.stop(); } catch { /* done */ } delete voices[k]; }
  try { ac?.close(); } catch { /* ignore */ }
  ac = null; master = null; backend = 'media';
}

function load(k: Key) {
  if (!ac || buffers[k] || loading[k] || failed[k]) return;
  loading[k] = true;
  fetch(url(k)).then(r => { if (!r.ok) throw new Error('http'); return r.arrayBuffer(); })
    .then(b => new Promise<AudioBuffer>((res, rej) => ac!.decodeAudioData(b, res, rej)).catch(e => { decodeFails++; throw e; }))
    .then(buf => { buffers[k] = buf; })
    .catch(() => { failed[k] = true; })
    .finally(() => { loading[k] = false; });
}

// ----- level control (both backends) -----
function level(k: Key, want: number, fade = 0.6) {
  if (backend === 'webaudio') return levelWA(k, want, fade);
  if (backend === 'media') return levelMedia(k, want, fade);
}

function levelWA(k: Key, want: number, fade: number) {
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

function mediaEl(k: Key) {
  let e = els[k];
  if (!e) { e = new Audio(url(k)); e.loop = LOOPS.includes(k); e.preload = 'auto'; e.volume = 0; els[k] = e; e.addEventListener('error', () => { failed[k] = true; }); }
  return e;
}
function levelMedia(k: Key, want: number, fade: number) {
  const st = elLevel[k] || (elLevel[k] = { cur: 0, want: 0, rate: 1 });
  st.want = want; st.rate = 1 / Math.max(0.05, fade);
  if (want > 0.001) {
    const e = mediaEl(k);
    if (e.paused && !failed[k] && !(e as any).__trying) {
      (e as any).__trying = true;
      e.play().then(() => { mediaBlocked = false; mediaPlaying = true; }).catch(() => { mediaBlocked = true; }).finally(() => { (e as any).__trying = false; });
    }
  }
}
function stepMedia(dt: number) {
  for (const k of Object.keys(elLevel) as Key[]) {
    const st = elLevel[k]!, e = els[k]; if (!e) continue;
    const d = st.want - st.cur; st.cur += Math.sign(d) * Math.min(Math.abs(d), dt * st.rate);
    e.volume = Math.max(0, Math.min(1, st.cur * musicVol()));
    if (st.want <= 0.001 && st.cur <= 0.001 && !e.paused) { e.pause(); if (e.loop) e.currentTime = 0; }
  }
}

function oneShot(k: Key): number {
  if (backend === 'webaudio' && ac && master) {
    const buf = buffers[k]; if (!buf) return 0;
    const src = ac.createBufferSource(); src.buffer = buf; src.connect(master); src.start(); return buf.duration;
  }
  if (backend === 'media') {
    const e = mediaEl(k); e.loop = false; e.currentTime = 0; e.play().catch(() => {});
    elLevel[k] = { cur: 1, want: 1, rate: 1 };
    const d = isFinite(e.duration) && e.duration > 0 ? e.duration : 8;
    setTimeout(() => { if (elLevel[k]) elLevel[k]!.want = 0; }, d * 1000 + 500);
    return d;
  }
  return 0;
}
const hasSting = (k: Key) => (backend === 'webaudio' ? !!buffers[k] : backend === 'media');

// ----- called by the game -----

/** fighting involving you (your shots, or shots landing on your things) */
export function combatPing() { heat = Math.min(10, heat + 1); lastFight = now(); }

export function matchStart() { mode = 'match'; ended = null; heat = 0; battle = false; lastFight = -99; load('victory'); load('defeat'); load('theme'); }
export function toMenu() { mode = 'menu'; ended = null; }

export function matchEnd(won: boolean) {
  if (ended) return;
  ended = won ? 'victory' : 'defeat';
  mode = 'end';
  load('theme');
  for (const k of ['menu', 'calm', 'battle'] as Key[]) level(k, 0, 0.8);
  if (hasSting(ended)) { const d = oneShot(ended); themeAt = now() + (d || 6) + 0.8; stingDue = 0; }
  else { load(ended); stingDue = now() + 4; themeAt = Infinity; }
}

/** once per frame */
export function updateMusic(dt: number, wantMode: 'menu' | 'match') {
  // Web Audio still not running well after the player pressed something: switch to the simpler player
  if (backend === 'webaudio' && ac && firstTry && now() - firstTry > 1.5 && (ac.state !== 'running' || decodeFails >= 2)) useMedia();
  if (backend === 'none') return;
  if (mode !== 'end' && mode !== wantMode) { if (wantMode === 'match') matchStart(); else toMenu(); }
  if (mode === 'end' && wantMode === 'menu') toMenu();
  heat = Math.max(0, heat - dt * 0.6);
  const t = now();
  if (ducked && t > duckUntil) { ducked = false; apply(); }
  if (mode === 'menu') { level('menu', 1, 1.2); level('calm', 0); level('battle', 0); level('theme', 0, 1.5); }
  else if (mode === 'match') {
    // into battle after a few hits close together; back to calm after ~8 quiet seconds
    if (!battle && heat >= 3) battle = true;
    if (battle && t - lastFight > 8) battle = false;
    level('menu', 0, 1); level('theme', 0, 1);
    level('calm', battle ? 0 : 1, 2); level('battle', battle ? 1 : 0, battle ? 2 : 3);
  } else if (mode === 'end') {
    if (stingDue && ended) { // sting was still loading when the match ended
      if (hasSting(ended)) { const d = oneShot(ended); themeAt = t + (d || 6) + 0.8; stingDue = 0; }
      else if (t > stingDue) { themeAt = t; stingDue = 0; }
    }
    if (t >= themeAt) level('theme', 0.85, 2);
  }
  if (backend === 'media') stepMedia(dt);
}

/** one line for the start screen, so a player can tell us what their device does */
export function soundStatus(): { text: string; bad: boolean } {
  if (location.protocol === 'file:') return { text: 'Sound: not available in this copy', bad: false };
  if (AudioSettings.muted) return { text: 'Sound: off (turn on with the Sound button)', bad: false };
  if (backend === 'none') return { text: 'Sound: waiting for your first press', bad: false };
  const hint = 'Sound is blocked by the browser. In Edge: Settings › Cookies and site permissions › Media autoplay › Allow, then reload.';
  if (backend === 'webaudio') {
    if (!ac) return { text: 'Sound: starting…', bad: false };
    if (ac.state !== 'running') return { text: 'Sound: starting…', bad: false };
    if (Object.keys(failed).length >= 3 && !Object.keys(buffers).length) return { text: 'Sound: music files did not load', bad: true };
    return { text: Object.keys(voices).length ? 'Sound: on' : 'Sound: loading music…', bad: false };
  }
  if (mediaPlaying && !mediaBlocked) return { text: 'Sound: on (backup player)', bad: false };
  if (mediaBlocked) return { text: hint, bad: true };
  if (Object.keys(failed).length >= 3) return { text: 'Sound: music files did not load', bad: true };
  return { text: 'Sound: loading music (backup player)…', bad: false };
}

export function musicDebug() { return { backend, mode, battle, heat: +heat.toFixed(2), state: ac?.state, loaded: Object.keys(buffers), playing: backend === 'media' ? (Object.keys(els) as Key[]).filter(k => !els[k]!.paused) : Object.keys(voices), mediaBlocked, failed: Object.keys(failed), tries: unlockTries }; }
/** tests: force the backup player */
export function forceMedia() { useMedia(); }
