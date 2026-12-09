// Asset hooks. The prototype draws coloured shapes and plays nothing, but every place that will
// show art or make a sound already calls through here. To add art or audio later:
//
//   Assets.sprite('tank', 'tank.png')            // any unit or building key, 'tower', 'crate', 'site'
//   Assets.sound('shot_tank', 'tank_fire.mp3')   // sound effects (Suno / ElevenLabs exports)
//   Assets.sound('vo_ready_tank', 'tank_ready.mp3')
//   Assets.music('main', 'theme.mp3')
//
// Sprites are drawn centred, facing right (+x), scaled to the unit's radius * 2.6.
// Sound keys the game already fires (see playEvents in game.ts):
//   shot_<unitKind>, shot_bld, boom, death_inf, death_veh, death_air, death_bld,
//   ready_<unitKind> (voice: unit ready), built_<buildingKind>, tower_captured, tower_lost,
//   under_attack, crate, tier_up, ability_<unitKind>, ui_select, ui_command, ui_radial, ui_error, win, lose

export const Assets = {
  sprites: {} as Record<string, HTMLImageElement>,
  sounds: {} as Record<string, string>,
  tracks: {} as Record<string, string>,
  muted: false,
  sprite(key: string, url: string) { const img = new Image(); img.src = url; this.sprites[key] = img; },
  sound(key: string, url: string) { this.sounds[key] = url; },
  music(key: string, url: string) { this.tracks[key] = url; },
  getSprite(key: string): HTMLImageElement | null { const s = this.sprites[key]; return s && s.complete && s.naturalWidth ? s : null; },
};

const lastPlayed: Record<string, number> = {};
export function sfx(key: string, volume = 1) {
  const url = Assets.sounds[key];
  if (!url || Assets.muted) return;
  const now = performance.now();
  if (now - (lastPlayed[key] || 0) < 60) return; // don't stack the same sound
  lastPlayed[key] = now;
  try { const a = new Audio(url); a.volume = volume; a.play().catch(() => {}); } catch { /* audio not available */ }
}

let musicEl: HTMLAudioElement | null = null;
export function playMusic(key: string) {
  const url = Assets.tracks[key]; if (!url) return;
  try { musicEl?.pause(); musicEl = new Audio(url); musicEl.loop = true; musicEl.volume = 0.5; musicEl.play().catch(() => {}); } catch { /* ignore */ }
}

(window as any).Brinkline = { Assets }; // reachable from the console for quick asset tests
