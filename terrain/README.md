# Terrain textures

Painted ground per biome, made in Leonardo (Phoenix 1.0). Named `<biome>-<layer>.jpg`:

- `ground`: the main surface, repeated across the map and drawn every frame at full resolution
- `patch`: a second surface blended in as big soft patches to hide the repeat
- `rocktop`: the flat tops of rock plateaus (the game draws the cliff faces and shadows)

A biome with no `ground` file keeps the code-drawn look. How big one repeat is on the map: `TILE` in `src/terrain.ts`.
Source images are 2048 px, made seamless (half-offset cross-fade), contrast softened a little, saved as JPEG.
