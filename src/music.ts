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

const FILES: Record<string, string> = { menu: 'menu', victory: 'victory', defeat: 'defeat', theme: 'theme-song' };
type Key = string;
const LOOPS: Key[] = ['menu', 'theme'];
const url = (k: Key) => 'audio/' + (FILES[k] || k) + '.m4a';

// In-match playlists: each mood shuffles through its ticked tracks (never the same one twice running).
// File = audio/<key>.m4a. Players pick which tracks play under Settings > Music tracks (saved per device).
export type Mood = 'calm' | 'battle';
export const TRACKS: Record<Mood, { key: string; name: string }[]> = {
  calm: [{ key: 'calm', name: 'Scouts Moving Out' }, { key: 'calm-2', name: 'Dust and Drums' }, { key: 'calm-3', name: 'Tactical Pause' }, { key: 'calm-4', name: 'Dawn at the Outpost' }],
  battle: [{ key: 'battle', name: 'Hold the Line' }, { key: 'battle-2', name: 'Steel and Ash' }, { key: 'battle-3', name: "Desiron's Last Stand" }, { key: 'battle-4', name: 'Final Push' }],
};
const TKEY = 'brinkline.music.off';
const offSet = new Set<string>((() => { try { return JSON.parse(localStorage.getItem(TKEY) || '[]') as string[]; } catch { return []; } })());
export const trackOn = (k: string) => !offSet.has(k);
/** tick or untick a track; the last ticked track of a mood stays on (returns the new state) */
export function setTrackOn(k: string, on: boolean): boolean {
  const mood = (Object.keys(TRACKS) as Mood[]).find(m => TRACKS[m].some(t => t.key === k)); if (!mood) return true;
  if (!on && TRACKS[mood].filter(t => trackOn(t.key)).length <= 1 && trackOn(k)) return true;
  if (on) offSet.delete(k); else offSet.add(k);
  try { localStorage.setItem(TKEY, JSON.stringify([...offSet])); } catch { /* private mode */ }
  return on;
}
const cur: Record<Mood, string> = { calm: 'calm', battle: 'battle' };
const nextUp: Record<Mood, string> = { calm: 'calm', battle: 'battle' };
function pickNext(m: Mood, not: string): string {
  const on = TRACKS[m].map(t => t.key).filter(k => trackOn(k) && !failed[k]);
  const pool = on.filter(k => k !== not);
  const list = pool.length ? pool : on.length ? on : [TRACKS[m][0].key];
  return list[Math.floor(Math.random() * list.length)];
}
/** start a mood afresh on a random ticked track, with the one after it loading */
function freshMood(m: Mood) { cur[m] = pickNext(m, cur[m]); nextUp[m] = pickNext(m, cur[m]); load(cur[m]); load(nextUp[m]); }
/** seconds left on a playing track (Infinity if unknown) */
function remaining(k: Key): number {
  if (backend === 'webaudio' && ac) { const v = voices[k]; if (!v || !v.src.buffer) return Infinity; return v.start + v.src.buffer.duration - ac.currentTime; }
  if (backend === 'media') { const e = els[k]; if (!e || e.paused) return e?.ended ? 0 : Infinity; return isFinite(e.duration) ? e.duration - e.currentTime : Infinity; }
  return Infinity;
}
const isPlaying = (k: Key) => backend === 'webaudio' ? !!voices[k] : backend === 'media' ? !!els[k] && !els[k]!.paused : false;
let preview: string | null = null;
/** Settings: play one track on its own (null stops); returns the track now previewing */
export function previewTrack(k: string | null): string | null {
  if (preview && preview !== k) level(preview, 0, 0.4);
  preview = k && preview !== k ? k : null;
  if (preview) { load(preview); if (backend === 'media') { const e = mediaEl(preview); e.loop = false; e.currentTime = 0; } }
  return preview;
}
export const previewing = () => preview;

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
const voices: Partial<Record<Key, { src: AudioBufferSourceNode; gain: GainNode; start: number }>> = {};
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
let heat = 0, lastFight = -99, battle = false, moodWas: Mood = 'calm';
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
        try { ac = new C() as AudioContext; master = ac.createGain(); master.connect(ac.destination); apply(); backend = 'webaudio'; load('menu'); freshMood('calm'); freshMood('battle'); }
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
    v = voices[k] = { src, gain, start: ac.currentTime };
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

export function matchStart() { mode = 'match'; ended = null; heat = 0; battle = false; lastFight = -99; moodWas = 'calm'; previewTrack(null); freshMood('calm'); nextUp.battle = pickNext('battle', ''); cur.battle = nextUp.battle; load(cur.battle); load('victory'); load('defeat'); load('theme'); }
export function toMenu() { mode = 'menu'; ended = null; }

export function matchEnd(won: boolean) {
  if (ended) return;
  ended = won ? 'victory' : 'defeat';
  mode = 'end';
  load('theme');
  for (const k of ['menu', cur.calm, cur.battle]) level(k, 0, 0.8);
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
  if (preview && isPlaying(preview) && remaining(preview) < 0.3) preview = null; // preview ran to its end
  if (preview) { // Settings preview: the chosen track alone, over menus or a paused match
    level(preview, 1, 0.4);
    for (const k of ['menu', 'theme', cur.calm, cur.battle]) if (k !== preview) level(k, 0, 0.4);
  } else if (mode === 'menu') { level('menu', 1, 1.2); level(cur.calm, 0); level(cur.battle, 0); level('theme', 0, 1.5); }
  else if (mode === 'match') {
    // into battle after a few hits close together; back to calm after ~8 quiet seconds
    if (!battle && heat >= 3) battle = true;
    if (battle && t - lastFight > 8) battle = false;
    level('menu', 0, 1); level('theme', 0, 1);
    const on: Mood = battle ? 'battle' : 'calm';
    if (moodWas !== on && !isPlaying(cur[on])) freshMood(on); // a new mood starts on a fresh track
    moodWas = on;
    // end of a track: crossfade into the next one in the shuffle
    if (isPlaying(cur[on]) && remaining(cur[on]) < 2.5) { const old = cur[on]; level(old, 0, 2.2); cur[on] = nextUp[on]; nextUp[on] = pickNext(on, cur[on]); load(nextUp[on]); if (backend === 'media') { const e = mediaEl(cur[on]); e.loop = false; e.currentTime = 0; } }
    for (const m of ['calm', 'battle'] as Mood[]) for (const t of TRACKS[m]) if (t.key !== cur[m]) level(t.key, 0, 2);
    level(cur.calm, battle ? 0 : 1, 2); level(cur.battle, battle ? 1 : 0, battle ? 2 : 3);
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
