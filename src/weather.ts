// Weather on screen: rain, storms (rain or blowing dust, lightning, vehicle shudder) and bright sun (warm light,
// glints off vehicles). Draw-only: what the weather DOES (slower units, shorter sight) lives in the sim (World.wx),
// so these settings can never change the match or cause a desync. Settings are kept per device.

import type { World } from './sim';
import { WEATHER, WeatherKind } from './data';
import { sfx } from './assets';

export type WfxLevel = 'full' | 'light' | 'off';
const SKEY = 'brinkline.weatherfx';
export const WFX = { level: 'full' as WfxLevel, flash: true, shake: true };
try { const v = JSON.parse(localStorage.getItem(SKEY) || '{}'); if (['full', 'light', 'off'].includes(v.level)) WFX.level = v.level; if (typeof v.flash === 'boolean') WFX.flash = v.flash; if (typeof v.shake === 'boolean') WFX.shake = v.shake; } catch { /* defaults */ }
export function saveWfx() { try { localStorage.setItem(SKEY, JSON.stringify(WFX)); } catch { /* private mode */ } }

// how much of each kind is on now (0..1), blending across a change
export interface Mix { sun: number; rain: number; storm: number; dust: boolean }
export function weatherMix(w: World, tick = w.tick): Mix {
  const m: Mix = { sun: 0, rain: 0, storm: 0, dust: (w.map.biome || 'desert') === 'desert' };
  const n = w.weatherNow(tick); if (!n) return m;
  const add = (k: WeatherKind, v: number) => { if (k !== 'clear') m[k] += v; };
  add(n.cur, n.k); add(n.prev, 1 - n.k);
  return m;
}

// HUD line: icon + name, and a forecast in the last 30 s before a change
const ICON: Record<WeatherKind, string> = { clear: '⛅', sun: '☀', rain: '☂', storm: '⚡' };
export function weatherLabel(w: World, hz: number): { icon: string; text: string; tip: string } | null {
  const n = w.weatherNow(); if (!n) return null;
  const dust = (w.map.biome || 'desert') === 'desert';
  const name = (k: WeatherKind) => (k === 'storm' && dust ? 'Dust storm' : WEATHER[k].name);
  let text = name(n.cur);
  if (n.next && n.nextIn <= n.warn) { const s = Math.ceil(n.nextIn / hz); text = `${name(n.next)} in 0:${String(s).padStart(2, '0')}`; }
  return { icon: ICON[n.next && n.nextIn <= n.warn ? n.next : n.cur], text, tip: `${name(n.cur)}: ${WEATHER[n.cur].info}` };
}

// storm shudder: a small jitter, on screen only, each vehicle at its own rhythm (world px)
export function shake(id: number, t: number, storm: number) {
  if (!WFX.shake || storm <= 0) return { x: 0, y: 0 };
  const a = 2.2 * storm, gust = 0.6 + 0.4 * Math.sin(t * 0.9 + id * 0.37);
  return { x: Math.sin(t * 53 + id * 1.3) * a * gust, y: Math.cos(t * 47 + id * 2.1) * a * 0.8 * gust };
}

// sun glint strength for a vehicle (0..1): flashes when its side swings toward the sun, never all at once
const SUN_ANG = Math.atan2(-1, -0.85); // toward the sun (upper left of the world)
export function glint(id: number, ang: number, t: number) {
  const face = Math.abs(Math.sin(ang - SUN_ANG)); // side-on to the sun
  if (face < 0.6) return 0;
  const p = Math.sin(t * 0.9 + id * 2.399) * 0.5 + 0.5; // slow per-unit cycle
  return Math.pow(p, 14) * Math.min(1, (face - 0.6) * 3);
}
export function star(c: CanvasRenderingContext2D, x: number, y: number, s: number, a: number) {
  c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, a);
  const g = c.createRadialGradient(x, y, 0, x, y, s * 0.6);
  g.addColorStop(0, 'rgba(255,250,225,0.9)'); g.addColorStop(1, 'rgba(255,240,200,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, s * 0.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(255,252,235,0.95)'; c.beginPath();
  for (let i = 0; i < 8; i++) { const r = i % 2 ? s * 0.12 : s * (i % 4 ? 0.7 : 1); const q = (i * Math.PI) / 4 - Math.PI / 4; i ? c.lineTo(x + Math.cos(q) * r, y + Math.sin(q) * r) : c.moveTo(x + Math.cos(q) * r, y + Math.sin(q) * r); }
  c.closePath(); c.fill(); c.restore();
}

// ---------- screen layer: tint, rain or dust streaks, splashes, lightning ----------
interface Drop { x: number; y: number; z: number }
let drops: Drop[] = [], splashes: { x: number; y: number; t: number }[] = [];
let flash = 0, nextBolt = 6, thunderAt = -1, clock = 0, lastW = 0, lastH = 0;
export function resetWeatherFx() { drops = []; splashes = []; flash = 0; nextBolt = 6; thunderAt = -1; }

export function drawWeather(c: CanvasRenderingContext2D, m: Mix, w: number, h: number, dt: number) {
  clock += dt;
  const lvl = WFX.level;
  // tint: cool grey for rain, darker for storms, sandy brown for dust storms, warm for bright sun
  if (lvl === 'off') { drops.length = 0; splashes.length = 0; return; } // the HUD icon still says what is going on
  {
    const k = 1;
    if (m.sun > 0) { c.fillStyle = `rgba(255,214,140,${(0.08 * m.sun * k).toFixed(3)})`; c.fillRect(0, 0, w, h); }
    if (m.rain > 0) { c.fillStyle = `rgba(70,84,100,${(0.14 * m.rain * k).toFixed(3)})`; c.fillRect(0, 0, w, h); }
    if (m.storm > 0) { c.fillStyle = m.dust ? `rgba(150,100,55,${(0.22 * m.storm * k).toFixed(3)})` : `rgba(38,46,60,${(0.26 * m.storm * k).toFixed(3)})`; c.fillRect(0, 0, w, h); }
  }
  // streaks: one pool, one batched stroke per layer
  const dustOnly = m.dust && m.rain < 0.05; // desert storm = blowing sand, not rain
  const cap = lvl === 'light' ? 100 : 250;
  const want = Math.round(cap * Math.min(1, m.rain * 0.6 + m.storm));
  if (w !== lastW || h !== lastH) { drops.length = 0; lastW = w; lastH = h; }
  while (drops.length < want) drops.push({ x: Math.random() * w, y: Math.random() * h, z: 0.5 + Math.random() * 0.5 });
  if (drops.length > want) drops.length = want;
  if (drops.length) {
    const wind = dustOnly ? 1 : 0.18 + 0.45 * m.storm; // sideways drift per unit of fall
    const fall = dustOnly ? 260 : 900; // px/s
    const len = dustOnly ? 22 : 16 + 14 * m.storm;
    c.lineCap = 'round';
    c.strokeStyle = dustOnly ? 'rgba(214,180,128,0.35)' : 'rgba(205,218,232,0.42)'; c.lineWidth = dustOnly ? 2 : 1.3;
    c.beginPath();
    for (const d of drops) {
      const v = fall * d.z * dt;
      if (dustOnly) { d.x += v * 3; d.y += v * 0.35; } else { d.y += v; d.x -= v * wind; }
      if (d.y > h + 20) { d.y -= h + 40; d.x = Math.random() * (w + 200); if (!dustOnly && Math.random() < 0.25 && lvl === 'full') splashes.push({ x: Math.random() * w, y: Math.random() * h, t: 0 }); }
      if (d.x < -40) d.x += w + 80; else if (d.x > w + 40) d.x -= w + 80;
      const l = len * d.z;
      if (dustOnly) { c.moveTo(d.x, d.y); c.lineTo(d.x - l, d.y - l * 0.12); } else { c.moveTo(d.x, d.y); c.lineTo(d.x + l * wind, d.y - l); }
    }
    c.stroke();
  }
  // splashes on the ground: tiny rings that fade
  if (splashes.length) {
    c.strokeStyle = 'rgba(220,230,240,0.5)'; c.lineWidth = 1; c.beginPath();
    for (const s of splashes) { s.t += dt; const r = 1.5 + s.t * 14; c.moveTo(s.x + r, s.y); c.ellipse(s.x, s.y, r, r * 0.45, 0, 0, Math.PI * 2); }
    c.stroke();
    splashes = splashes.filter(s => s.t < 0.28).slice(-60);
  }
  // lightning (storms with rain only): a soft double flash at most every 10 s, thunder a moment later
  if (m.storm > 0.6 && !m.dust) {
    nextBolt -= dt;
    if (nextBolt <= 0) { nextBolt = 10 + Math.random() * 18; if (WFX.flash) flash = 1; thunderAt = clock + 0.4 + Math.random() * 1.4; }
  }
  if (thunderAt > 0 && clock >= thunderAt) { thunderAt = -1; sfx('thunder', 0.7); }
  if (flash > 0) {
    const a = flash > 0.75 ? 0.32 : flash > 0.55 ? 0.08 : flash > 0.35 ? 0.24 : 0.24 * flash / 0.35;
    c.fillStyle = `rgba(235,240,255,${a.toFixed(3)})`; c.fillRect(0, 0, w, h);
    flash = Math.max(0, flash - dt * 3.2);
  }
}
