# 3D model art pipeline

Each `<unit>.js` builds a low-poly three.js model (from Attila's Leonardo turnaround sheets) and exports
`build() -> { tank, turret }` (`turret` = the part that aims). Infantry modules also export `pose(name, t)`.
Parts in the team material (`C.MAG` in kit.js) come out pale grey, with a separate mask that says where the player's colour goes.
`kit.js` holds the shared materials, wear and dirt shading, lights and helpers; `props.js` holds trees, bushes, stones and cactus.

Re-render everything into `art/` and regenerate `src/models-data.ts`:

    cd tools/models && npm i --no-save three@0.170.0 playwright
    node measure.cjs tank apc scout artillery warden gunship carrier rifle rocket engineer sniper hq barracks garage pad airpad turret outpost gen bunker mast crate cratep cratev > measure.json
    python3 gen_jobs.py && node run-game.cjs jobs-game.json && python3 assemble.py
    # one model only: node run-game.cjs jobs-game.json mast && python3 assemble.py (needs the other frames in outg/ too)

Camera: orthographic, 30 degrees down (matches VIEW.tilt 0.5), from azimuth 45; frame d = heading d * 11.25 deg.
Rendered without ground shadow: the game draws shadows from each model's biggest solids, following the sun.
