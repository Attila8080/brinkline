# Art

Sprites rendered from the 3D models in `tools/models/` (see its README). The build ships every `.webp` here;
`src/models.ts` draws them (32 directions in the 3D view, turned in top-down).

- `<key>.webp` iso sheet, `<key>_turret.webp` aiming part, `<key>_top.webp` / `<key>_top_turret.webp` top-down.
- `*_team.webp`: where the team colour goes. The art is pale grey there; the game multiplies the player's colour in.
- `props.webp`: trees, bushes, stones and cactus, 3D view and top-down (`PROPS` in `src/models-data.ts`).
- Frame sizes, heights, turret pivots and shadow solids live in `src/models-data.ts` (generated, do not edit).
