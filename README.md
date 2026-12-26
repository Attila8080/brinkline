# Brinkline

Prototype online RTS for 2 to 4 players, built for Edge on Xbox (controller), PC (keyboard + mouse) and phones (touch).
Placeholder shapes only for now. Play online with 2-4 players (free-for-all or 2v2, AI fills empty seats) or against an AI.

- `src/data.ts`: every unit, building and rule number (tune here)
- `src/sim.ts`: deterministic command-based simulation (lockstep-ready; only + - * / sqrt floor in the sim)
- `src/ai.ts`: AI opponent with human-pace limits (`AI_PROFILES`)
- `src/game.ts`: game setup (players, teams, AI seats), camera, selection, radial menus, shared Action layer
- `src/lockstep.ts`: lockstep command session (frames per tick, desync checksums, players leaving)
- `src/net.ts`, `src/match.ts`, `src/online-ui.ts`: relay client, lobby rules, online screens
- `src/map.ts`: "Fault Line" (1v1) and "Crossroads" (3-4 players, mirrored on both axes)
- `server/`: the relay (`room.ts` shared logic, `worker.ts` Cloudflare Worker, `node-relay.ts` for local tests)
- `src/input.ts`: touch, mouse + keyboard and gamepad adapters, all mapped to the same Actions
- `src/report.ts`: end-of-match report and grades (`TARGETS`)
- `src/render.ts`, `src/main.ts`, `index.html`: drawing, HUD and menus
- `src/assets.ts`: hooks for sprites and sound effects; `src/music.ts`: music
- `src/voice.ts`, `src/voice-lines.ts`: unit voice lines (select, move, attack, under fire, repeat-click)

Unit voices: files are `audio/voice/<unit>_<event>_<n>.m4a` (AAC mono, about -18 LUFS, under 1.5 s),
the line text is in `src/voice-lines.ts`. The US units are Suno recordings; China and the Ashen are
Kokoro text-to-speech (Apache 2.0 weights) with accented voices. The aliens'
lines sit in a folder per alien race (`shared/` for the Hounds and Strider); `lang_*` (alien-language phrases) and
`call_*` (creature sounds) there replace about one line in five. `npm run voices` makes robot placeholders
for missing files only (needs espeak-ng + ffmpeg). To replace a line, overwrite its file and rebuild.
A match preloads only the lines of the player's own side.

Build: `npm ci && npm run build` writes `dist/index.html` (one self-contained file).
Every push to `main` builds and deploys to GitHub Pages, and deploys the relay to Cloudflare once
the two Cloudflare secrets exist (see `ONLINE-SETUP.md`). Security notes: `SECURITY.md`.

Tests: `npm run nettest` (simulated online clients over a real relay), `npm run saytest` and `node test/say-ui.mjs` (quick messages), `node test/wheel-ui.mjs` (the wheel and on-screen messages), `node test/powers-find.mjs` (the powers button and wheel on seven screen sizes), `npm run simtest` (AI matches),
`npm run voicetest` (unit voices in a browser; `test/voice-sides.mjs` covers the other three sides),
`npm run relay` then `node test/online.mjs` / `node test/pad-online.mjs` (browsers; build with `RELAY_URL=ws://localhost:8787`).
