# 3D model art pipeline

Each `<unit>.js` builds a low-poly three.js model (from Attila's Leonardo turnaround sheets) and exports
`build() -> { tank, turret }` (`turret` = the part that aims). Infantry modules also export `pose(name, t)`.
Magenta (#FF00FF) parts are team colour, repainted per player in the game (src/models.ts).

Re-render everything into `art/` and regenerate `src/models-data.ts`:

    cd tools/models && npm i --no-save three@0.170.0 playwright
    node measure.cjs tank apc scout artillery warden gunship carrier rifle rocket engineer sniper hq barracks garage pad airpad turret outpost > measure.json
    python3 gen_jobs.py && node run-game.cjs jobs-game.json && python3 assemble.py
    # then rewrite src/models-data.ts from meta-game.json (see the generator in the PR that added this folder)

Camera: orthographic, 30 degrees down (matches VIEW.tilt 0.5), from azimuth 45; frame d = heading d * 11.25 deg.
Sheets: `<key>.png` iso (8 x 4 grid of 32 directions; infantry 32 rows x 9 poses), `<key>_turret.png`,
`<key>_top.png`, `<key>_top_turret.png` (top-down, turned in the game). Rendered without ground shadow: the game draws shadows.
