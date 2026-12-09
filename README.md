# Brinkline

Prototype online RTS for 2 to 4 players, built for Edge on Xbox (controller), PC (keyboard + mouse) and phones (touch).
Placeholder shapes only for now. Single player against an AI.

- `src/data.ts`: every unit, building and rule number (tune here)
- `src/sim.ts`: deterministic command-based simulation (lockstep-ready; only + - * / sqrt floor in the sim)
- `src/ai.ts`: AI opponent with human-pace limits (`AI_PROFILES`)
- `src/game.ts`: command session, camera, selection, radial menus, shared Action layer
- `src/input.ts`: touch, mouse + keyboard and gamepad adapters, all mapped to the same Actions
- `src/report.ts`: end-of-match report and grades (`TARGETS`)
- `src/render.ts`, `src/main.ts`, `index.html`: drawing, HUD and menus
- `src/assets.ts`: hooks for sprites, sound effects, voice and music

Build: `npm ci && npm run build` writes `dist/index.html` (one self-contained file).
Every push to `main` builds and deploys to GitHub Pages.
