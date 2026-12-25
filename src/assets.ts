// Asset hooks. The prototype draws coloured shapes and plays nothing, but every place that will
// show art or make a sound already calls through here. To add art or audio later:
//
//   Assets.sprite('tank', 'tank.png')            // any unit or building key, 'tower', 'crate', 'site'
//   Assets.sound('shot_tank', 'tank_fire.mp3')   // sound effects (Suno / ElevenLabs exports)
//   Assets.sound('vo_ready_tank', 'tank_ready.mp3')
//   Assets.music('main', 'theme.mp3')
//
// Sprites are drawn centred, facing right (+x), scaled to the unit's radius * 2.6.
// Easiest way to add art: drop <key>.png into the art/ folder; the build ships it and registers it.
// Optional <key>_turret.png draws on top and turns on its own (tanks, turrets).
// Magenta (#FF00FF, any shade) in a sprite is team colour: it is repainted per player on load.
// A sprite with no magenta gets a team-colour ring under it instead.
// Sound keys the game already fires (see playEvents in game.ts):
//   shot_<unitKind>, shot_bld, boom, death_inf, death_veh, death_air, death_bld,
//   ready_<unitKind> (voice: unit ready), built_<buildingKind>, tower_captured, tower_lost,
//   under_attack, crate, tier_up, ability_<unitKind>, ui_select, ui_command, ui_radial, ui_error, win, lose,
//   thunder (storm lightning)

import { AudioSettings } from './music';
import { MODELS } from './models-data';
import { playSfx } from './sfx';

const LATER_ART = /^(veil|elders|shards|ash|an|cn)_/; // <race>_<unit> and <look>_<building> (tools/models/gen_jobs.py): the alien races', the Ashen's and the androids' own sheets, fetched only when a match needs them
export const Assets = {
  later: {} as Record<string, string[]>, // look -> its files, not fetched yet
  loadLook(look: string) { for (const f of this.later[look] || []) this.sprite(f.replace(/\.(png|webp)$/, ''), 'art/' + f); delete this.later[look]; },
  sprites: {} as Record<string, HTMLImageElement>,
  sounds: {} as Record<string, string>,
  tracks: {} as Record<string, string>,
  muted: false,
  teamed: {} as Record<string, (HTMLCanvasElement | null)[]>, // per owner (0..3), [4] = neutral
  hasTeam: {} as Record<string, boolean>,
  sprite(key: string, url: string) {
    const img = new Image();
    if (MODELS[key.split('_')[0]] || LATER_ART.test(key) || key === 'props') { img.src = url; this.sprites[key] = img; return; } // model sheets: team colour painted per frame (models.ts)
    img.onload = () => { try { recolour(this, key, img); } catch { /* file:// pages can't read pixels; plain sprite still works */ } };
    img.src = url; this.sprites[key] = img;
  },
  // the sprite for one player: magenta repainted in that player's colour (owner < 0 = neutral grey)
  teamSprite(key: string, owner: number): CanvasImageSource | null {
    const t = this.teamed[key]; if (t) return t[owner >= 0 && owner < 4 ? owner : 4] || null;
    return this.getSprite(key);
  },
  sound(key: string, url: string) { this.sounds[key] = url; },
  music(key: string, url: string) { this.tracks[key] = url; },
  getSprite(key: string): HTMLImageElement | null { const s = this.sprites[key]; return s && s.complete && s.naturalWidth ? s : null; },
};

// Magenta -> team colour. Keeps the light and dark of the original paint (value), swaps the hue.
const TEAM_RGB = [[59, 140, 255], [255, 106, 61], [60, 207, 122], [232, 196, 64], [185, 185, 173]];
function recolour(a: typeof Assets, key: string, img: HTMLImageElement) {
  const w = img.naturalWidth, h = img.naturalHeight;
  const base = document.createElement('canvas'); base.width = w; base.height = h;
  const bx = base.getContext('2d')!; bx.drawImage(img, 0, 0);
  const src = bx.getImageData(0, 0, w, h);
  const d = src.data; const mask = new Float32Array(w * h); let n = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (d[i + 3] < 8 || mx < 40) continue;
    // magenta family: red and blue both high, green clearly lowest
    const sat = (mx - mn) / mx;
    if (g === mn && sat > 0.35 && Math.abs(r - b) < mx * 0.35) { mask[p] = Math.min(1, (sat - 0.35) / 0.25) * (mx / 255); n++; }
  }
  a.hasTeam[key] = n > w * h * 0.002;
  if (!a.hasTeam[key]) { a.teamed[key] = [base, base, base, base, base]; return; }
  a.teamed[key] = TEAM_RGB.map(([tr, tg, tb]) => {
    const out = new ImageData(new Uint8ClampedArray(d), w, h); const o = out.data;
    for (let i = 0, p = 0; i < o.length; i += 4, p++) {
      const m = mask[p]; if (!m) continue;
      const v = Math.max(d[i], d[i + 2]) / 255; // brightness of the original magenta
      const k = Math.min(1, m * 1.6);
      o[i] = d[i] * (1 - k) + tr * v * k; o[i + 1] = d[i + 1] * (1 - k) + tg * v * k; o[i + 2] = d[i + 2] * (1 - k) + tb * v * k;
    }
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.putImageData(out, 0, 0); return c;
  });
}

// sound effects: files in audio/sfx/ play through sfx.ts (Web Audio, capped); Assets.sound() overrides still work
export function sfx(key: string, volume = 1, pan = 0, rate = 1, delay = 0) {
  if (Assets.muted || AudioSettings.muted || AudioSettings.sfx <= 0) return;
  const url = Assets.sounds[key];
  if (!url) { playSfx(key, volume, pan, rate, delay); return; }
  try { const a = new Audio(url); a.volume = Math.min(1, volume * AudioSettings.sfx); a.play().catch(() => {}); } catch { /* audio not available */ }
}

let musicEl: HTMLAudioElement | null = null;
export function playMusic(key: string) {
  const url = Assets.tracks[key]; if (!url) return;
  try { musicEl?.pause(); musicEl = new Audio(url); musicEl.loop = true; musicEl.volume = 0.5 * AudioSettings.music; musicEl.play().catch(() => {}); } catch { /* ignore */ }
}

declare const __ART__: string[];
for (const f of (typeof __ART__ !== 'undefined' ? __ART__ : [])) if (LATER_ART.test(f)) (Assets.later[f.split('_')[0]] ||= []).push(f); else Assets.sprite(f.replace(/\.(png|webp)$/, ''), 'art/' + f);

(window as any).Brinkline = { Assets }; // reachable from the console for quick asset tests
