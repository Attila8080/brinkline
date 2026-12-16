# Art

Unit and building sprites rendered from the 3D models in `tools/models/` (see its README).
The build ships every `<key>.png` here; `src/models.ts` draws them (32 directions in the 3D view, turned in top-down).

- `<key>.png` iso sheet, `<key>_turret.png` aiming part, `<key>_top.png` / `<key>_top_turret.png` top-down.
- Bright magenta (#FF00FF) marks team colour; it is repainted per player.
- Sizes and turret pivots live in `src/models-data.ts`.
