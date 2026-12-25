# Terrain textures

Ground per biome. Grassland, rocky and the rock tops were painted in Leonardo (Phoenix 1.0); the desert sand and all
cliff faces are made by `tools/procterrain.py`. Named `<biome>-<layer>.jpg`:

- `ground`: the main surface, repeated across the map and drawn every frame at full resolution
- `patch`: a second surface blended in as big soft patches to hide the repeat
- `rocktop`: the flat tops of rock plateaus (the game draws the shadows)
- `cliff`: the walls of rocks and high ground, repeated sideways

The wasteland set is recoloured from the rocky set by `tools/wasteland-terrain.py` (ash tone, scorch, cracks, rust; seamless).
The five looks of the paid campaigns (salvage, foundry, living, crystal, deepdust) are drawn by `tools/procpacks.py`. A mission lays
one over an existing map (`look` in `src/missions.ts`), so the map itself and its rules never change.
A biome with no `ground` file keeps the code-drawn look. How big one repeat is on the map: `TILE` in `src/terrain.ts`.
Source images are 2048 px, made seamless (half-offset cross-fade), contrast softened a little, saved as JPEG.
