# Painted backdrops (optional)

Every activity stands on a living backdrop (CLAUDE.md §9). Each scene is drawn in code by
`/shared/scene-backdrops.js`, so nothing is needed here.

To use a painted or photographed backdrop instead, drop `<scene>.webp` (or `.jpg` / `.png`) into this
folder, for example `canopy.webp` or `chem-lab.webp`. The server lists the folder, so it is used at
once by every activity with that scene. The ambient life (clouds, leaves, bubbles, stars …) still
moves over it. An activity can also name its own file with `"backdropImage": "/assets/backdrops/x.webp"`.

Rules: 16:9, at least 1920×1080, under 400 KB as .webp; keep the centre 60 % calm and light (the
activity sits there); our own art or CC0 / public domain only, logged in content/credits-log.csv.

Scene names: meadow, canopy, farm, sky, ocean, space, garden, market, weather-sky, village-town,
notebook-warm, physics-bench, chem-lab, bio-microscope, geo-map, math-grid, engineering-grid,
optics-dark, molecular-lab, economics-stage.
