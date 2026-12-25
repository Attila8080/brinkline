// Unit voices: short spoken lines when you select your units and give them orders.
// Only your own units speak, one line at a time, on your screen only (never part of the simulation,
// so online games cannot go out of sync). Files: audio/voice/<unit>_<event>_<n>.m4a; the build lists
// the ones that exist in __VOICE__, so a missing file is skipped and new recordings just drop in.
import { UNITS, baseOf } from './data';
import { AudioSettings, sharedAudio, soundReady, duckMusic } from './music';
import { VOICE_LINES, voiceFile, VoiceEvent, SHARED, RACE_LINES } from './voice-lines';

declare const __VOICE__: string[];
const HAVE = new Set<string>(typeof __VOICE__ !== 'undefined' ? __VOICE__ : []);
// alien units: their race's own folder, or the shared one. Lines and files go by the unit's base name
const dirOf = (unit: string) => { const d = UNITS[unit]; return !d?.race ? '' : SHARED.includes(d.base!) ? 'shared/' : d.race + '/'; };
const url = (f: string) => 'audio/voice/' + f;
// a race's alien-language phrases (lang_*) and creature sounds (call_*): any of its units that speaks may use one instead of a line
const TONGUE = 0.2;
const tongues = (unit: string, ev: string) => (!UNITS[unit]?.race || SHARED.includes(baseOf(unit)) ? [] : [...HAVE].filter(f => f.startsWith(`${UNITS[unit].race}/lang_${ev}_`) || f.startsWith(`${UNITS[unit].race}/call_${ev}_`)));

// super units always speak for a mixed group
const BOSSES = ['carrier', 'warden', 'tortoise', 'hauler', 'strider', 'paragon'];
// minimum seconds between the start of two lines
const GAP: Record<VoiceEvent, number> = { select: 1.2, move: 1.2, attack: 0.8, hurt: 1.2, click: 0, load: 0.8, unload: 0.8 };
const ORDERS: VoiceEvent[] = ['move', 'attack', 'load', 'unload', 'click']; // may cut a line that is still playing
const HURT_EVERY = 20, CLICK_EVERY = 60, CLICKS = 6, CLICK_WINDOW = 4;

const now = () => performance.now() / 1000;
let lastStart = -99, playingUntil = 0, quietUntil = 0;
const lastPick: Record<string, number> = {};
const lastHurt: Record<string, number> = {};
let lastClickLine = -99, clickId = 0, clickCount = 0, clickAt = 0;

// ----- players: Web Audio buffers when sound runs there, otherwise <audio> elements -----
const buffers = new Map<string, AudioBuffer>();
const loading = new Set<string>();
let out: GainNode | null = null, outCtx: AudioContext | null = null;
let current: { stop(): void } | null = null;

function load(ac: AudioContext, f: string) {
  if (buffers.has(f) || loading.has(f)) return;
  loading.add(f);
  fetch(url(f)).then(r => { if (!r.ok) throw new Error('http'); return r.arrayBuffer(); })
    .then(b => new Promise<AudioBuffer>((res, rej) => ac.decodeAudioData(b, res, rej)))
    .then(buf => { buffers.set(f, buf); })
    .catch(() => { HAVE.delete(f); }) // broken or missing: stop asking for it
    .finally(() => loading.delete(f));
}

/** load the lines of these units in the background (call at match start, after sound is unlocked); any other unit's lines load when first needed */
export function preloadVoices(units: string[]) {
  const ac = sharedAudio(); if (!ac) return;
  for (const f of HAVE) if (units.some(u => f.startsWith(dirOf(u) + baseOf(u) + '_'))) load(ac, f);
  for (const u of units) for (const ev of Object.keys(GAP)) for (const f of tongues(u, ev)) load(ac, f);
}

function vol() { return AudioSettings.muted ? 0 : AudioSettings.voice; }

function playFile(f: string): number {
  const ac = sharedAudio();
  if (ac) {
    const buf = buffers.get(f);
    if (!buf) { load(ac, f); return 0; } // not loaded yet: skip this one
    if (outCtx !== ac) { out = ac.createGain(); out.connect(ac.destination); outCtx = ac; }
    out!.gain.value = Math.min(1, vol() * 1.4); // about 3 dB over effects
    const src = ac.createBufferSource(); src.buffer = buf; src.connect(out!); src.start();
    current = { stop: () => { try { src.stop(); } catch { /* done */ } } };
    return buf.duration;
  }
  try {
    const a = new Audio(url(f)); a.volume = Math.min(1, vol()); a.play().catch(() => {});
    current = { stop: () => a.pause() };
    return 1.2;
  } catch { return 0; }
}

// ----- subtitles -----
let subEl: HTMLElement | null = null, subTimer = 0;
function subtitle(text: string, secs: number, always = false) {
  if ((!AudioSettings.subs && !always) || typeof document === 'undefined') return;
  subEl = subEl || document.getElementById('voice-sub');
  if (!subEl) return;
  subEl.textContent = text; subEl.classList.add('on');
  clearTimeout(subTimer);
  subTimer = window.setTimeout(() => subEl!.classList.remove('on'), Math.max(1.2, secs + 0.6) * 1000);
}

/** a story line (Training radio, briefings): plays even if unit voices are busy, waits for the file once if needed */
export function sayLine(f: string, text: string, tries = 0) {
  const ac = sharedAudio();
  if (ac && HAVE.has(f) && !buffers.has(f) && tries < 20) { load(ac, f); setTimeout(() => sayLine(f, text, tries + 1), 250); return; }
  current?.stop();
  const d = soundReady() && HAVE.has(f) && vol() > 0 ? playFile(f) : 0;
  const t = now(); lastStart = t; playingUntil = t + (d || 2); quietUntil = Math.max(quietUntil, t + (d || 0));
  if (d > 0) duckMusic(d + 0.4);
  subtitle(text, d || Math.max(3, text.length * 0.065), true); // story lines always show their words
}

/** pick a line for this unit + event (random, never the same one twice running) and play it */
export function say(unit: string, ev: VoiceEvent): boolean {
  const lines = VOICE_LINES[baseOf(unit)]?.[ev];
  if (!lines?.length || vol() <= 0) return false;
  const t = now();
  if (t < quietUntil && ev !== 'click') return false;
  if (t - lastStart < GAP[ev]) return false;
  const busy = t < playingUntil;
  if (busy && !ORDERS.includes(ev)) return false;
  const key = unit + ':' + ev;
  let n = Math.floor(Math.random() * lines.length);
  if (lines.length > 1 && n === lastPick[key]) n = (n + 1 + Math.floor(Math.random() * (lines.length - 1))) % lines.length;
  let f = dirOf(unit) + voiceFile(baseOf(unit), ev, n + 1), text = (UNITS[unit]?.race && RACE_LINES[UNITS[unit].race!]?.[`${baseOf(unit)}_${ev}_${n + 1}`]) || lines[n];
  const alien = Math.random() < TONGUE ? tongues(unit, ev) : [];
  if (alien.length) { f = alien[Math.floor(Math.random() * alien.length)]; text = ''; } // no words to show
  let d = 0;
  if (soundReady() && HAVE.has(f)) {
    if (busy) current?.stop();
    d = playFile(f);
  }
  if (d <= 0 && !AudioSettings.subs) return false;
  lastPick[key] = n; lastStart = t; playingUntil = t + (d || 1);
  if (d > 0) duckMusic(d + 0.3);
  if (text) subtitle(text, d || 1.2); else subEl?.classList.remove('on');
  return true;
}

/** which unit type speaks for a group: a super unit if there is one, else the type you have most of */
export function speakerOf(kinds: string[]): string | null {
  if (!kinds.length) return null;
  for (const b of BOSSES) { const k = kinds.find(x => baseOf(x) === b); if (k) return k; }
  const count = new Map<string, number>();
  for (const k of kinds) count.set(k, (count.get(k) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

export function sayGroup(kinds: string[], ev: VoiceEvent) { const k = speakerOf(kinds); if (k) say(k, ev); }

/** a single unit was clicked: the 6th click in a row on it gets its joke line */
export function clickedUnit(id: number, kind: string): boolean {
  const t = now();
  if (id !== clickId || t - clickAt > CLICK_WINDOW) { clickId = id; clickCount = 0; }
  clickCount++; clickAt = t;
  if (clickCount >= CLICKS && t - lastClickLine > CLICK_EVERY) {
    clickCount = 0;
    if (say(kind, 'click')) { lastClickLine = t; return true; }
  }
  return false;
}

/** one of my units on screen is being hit */
export function unitHurt(kind: string) {
  const t = now();
  if (t - (lastHurt[kind] || -99) < HURT_EVERY) return;
  if (say(kind, 'hurt')) lastHurt[kind] = t;
}

/** keep quiet for a moment (a base alarm is playing) */
export function hush(secs: number) { quietUntil = Math.max(quietUntil, now() + secs); }

/** tests */
export function voiceDebug() { return { files: HAVE.size, loaded: buffers.size, lastStart, playingUntil }; }
