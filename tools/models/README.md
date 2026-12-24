# 3D model art pipeline

Each `<unit>.js` builds a low-poly three.js model (from Attila's Leonardo turnaround sheets) and exports
`build() -> { tank, turret }` (`turret` = the part that aims). Infantry modules also export `pose(name, t)`.
Parts in the team material (`C.MAG` in kit.js) come out pale grey, with a separate mask that says where the player's colour goes.
`kit.js` holds the shared materials, wear and dirt shading, lights and helpers; `props.js` holds trees, bushes, stones and cactus.

Re-render everything into `art/` and regenerate `src/models-data.ts`:

    cd tools/models && npm i --no-save three@0.170.0 playwright
    node measure.cjs tank apc scout artillery warden gunship carrier rifle rocket engineer sniper hq barracks garage pad airpad turret outpost gen bunker mast crate cratep cratev \
      pine-0 pine-1 pine-2 pine-3 oak-0 oak-1 oak-2 oak-3 dead-0 dead-1 bush-0 bush-1 bush-2 dry-0 dry-1 dry-2 cactus-0 cactus-1 cactus-2 rockA-0 rockA-1 rockB-0 rockB-1 greyA-0 greyA-1 greyB-0 greyB-1 > measure.json
    python3 gen_jobs.py && node run-game.cjs jobs-game.json && python3 assemble.py
    # one model only: node run-game.cjs jobs-game.json mast && python3 assemble.py (needs the other frames in outg/ too)

Camera: orthographic, 30 degrees down (matches VIEW.tilt 0.5), from azimuth 45; frame d = heading d * 11.25 deg.
Rendered without ground shadow: the game draws shadows from each model's biggest solids, following the sun.

`cn.js` holds every China unit (`render-game.html?u=cn&n=guard`; names: runner, guard, lance, lance-crew, mortar, mortar-crew, sapper,
trench, ox, mantis, porcupine, comet, hornet, tortoise). In the game since December 2026.
Measure them with `node measure.cjs cn:guard cn:ox ...`; `gen_jobs.py` then makes jobs only for the models in `measure.json` and merges
the result into `meta-game.json`, and `assemble.py` skips models that have no frames in `outg/`, so one side can be rendered on its own.

`al.js` holds every alien (Drift) unit (`render-game.html?u=al&n=hound`; names: hound, trooper, piercer, binder, skiff, drifter, aegis, manta, needle,
strider). The hound has its own four-legged skeleton with the same poses as the soldiers. Measure them with `al:hound al:drifter ...`.
The other clans' bodies are in `al-clans.js`: add `&clan=elders|shards`, measure them as `al:hound:elders`; their sheets are `elders_hound`, `shards_hound` ...
Shards crystals are marked `gem`: their facets flash with the job's `gem` time (0..1), which `gen_jobs.py` moves on with the heading.
The strider walks: `WALK` in `gen_jobs.py` renders its hull once per step into a `strider_walk` sheet, which `models.ts` shows while it moves.
`ash.js` holds every unit of the Ashen, the terrorist side (`render-game.html?u=ash&n=raider`; names: raider, tube, tube-crew, rigger, saboteur,
coyote, mole, rattler, flak, crow, drumfire, hauler, trap, rigcrate). Same pipeline: `node measure.cjs ash:raider ash:coyote ...`.
`an.js` holds every android unit (`render-game.html?u=an&n=picket`; names: picket, riveter, mender, cipher, roller, mule, anvil, relay, quiver, kite,
paragon). Same pipeline: `node measure.cjs an:picket an:anvil ...`; the mule and the paragon have a `_walk` sheet like the strider. `pose('broken', t)` shows a unit in pieces (t 0) pulling itself
together (t 1); named groups (head, torso, armL, track, wheel, launcher ...) stay in one piece.
`BREAKS` in `gen_jobs.py` renders that as 8 steps in 8 directions into `<unit>_broken`, which `drawBroken` in `models.ts` plays both ways.

`al-bld.js`, `an-bld.js` and `ash-bld.js` hold the buildings of the Drift, the androids and the Ashen (`?u=al-bld&n=hq&clan=veil|elders|shards`,
`?u=an-bld&n=hq`, `?u=ash-bld&n=hq`; names: hq, barracks, garage, airpad, pad, gen, turret). Same footprints and facing as the US buildings;
the base gun and the turret head are the aiming part. The aliens' sheets of light are see-through materials (`FILM`, `BEAM`).
In the game as `<look>_<building>` (`veil_hq`, `ash_gen`; looks: `LOOKS` in `gen_jobs.py`; an outpost is the look's Command base, smaller). Redo one: `node measure.cjs veil_hq=al-bld:hq:veil > measure.json`, then `gen_jobs.py`, `run-game.cjs`, `assemble.py` as above,
`node bake.cjs veil_hq=al-bld:hq@veil`, and `guide-jobs.py`, `run-game.cjs jobs-guide.json veil_hq`, `guide-pics.py veil_hq` for the unit guide.
The game fetches a look's files only when a match has a side that uses it (`bldModel` in `src/models.ts`).

Cut crystal: a material with `userData.gem` (0..1, strength) gets one tone per facet, and facets flash as `shot({ gem: 0..1 })` runs through one loop
(`FLASH` in `render-game.html`). `window.glints(o)` lists the crystal tips in the frame, for the star glints the game draws on top. Used by the Shards.

## Buildings drawn live in 3D

Buildings, masts and crates are drawn at the exact camera angle by `src/live3d.ts` (WebGL2), so free turning is smooth. `bake.cjs` packs a model:
only the triangles the camera can ever see, plus one texture with this page's own materials and light already in it.

    node bake.cjs hq garage                                    # <key>: the file <key>.js
    node bake.cjs trench=cn:trench ash_hq=ash-bld:hq al_hq=al-bld:hq@veil    # <key>=<file>:<name>@<clan>

It writes `mesh/<key>.bin` + `.webp` (and `<key>_turret.*` for a part that aims), which the build ships by itself. The key must be in
`src/models-data.ts` first. Notes: see-through materials stay see-through; crystals (`material.userData.gem` and the `aG` attribute) flash in the
game; the sun belongs to the world, so a hull is lit once and an aiming part for 8 headings. Keep the sheets in `art/`: the top-down view, file:// pages and
devices without WebGL2 use them. Add `?sprites=1` to the address to compare.
