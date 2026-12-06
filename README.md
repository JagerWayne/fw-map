# Malta & Gozo voxel blast simulator

Interactive Three.js voxel map of the Maltese islands (40 m columns, real coastline and elevation) with the 35 registered fireworks-factory sites. Pick a site, set the charge, and watch a simulated detonation with crater carving, ballistic debris, camera shake and blast metrics (Kinney-Graham overpressure, Hopkinson-Cranz scaling).

**Educational visualisation, not a hazard assessment.** Blast numbers are engineering approximations; locality extents are approximate.

```
npm install
npm run dev      # http://localhost:5173
npm test         # physics self-checks
npm run build
```

## Layout
- **Top bar**: Map · Strike · Fly modes, settings (☰) and sound.
- **Panel** with tabs Target · Weapon · Results · Settings. On phones it is a bottom sheet (drag or tap the handle: peek / half / full) and tucks away on its own when something explodes, so the view stays clear; the summary line shows the headline numbers. On desktop it docks on the left.
- **Floating button**: Detonate (and Abort during the countdown).
- **Camera**: drag to orbit, pinch / wheel to zoom, two fingers / right-drag to pan, double-tap / double-click to zoom in. In flight, drag the screen to look around the aircraft, pinch to change distance, double-tap to recentre.
- Long-press (touch) or Shift+click places a custom site. In Strike mode a tap fires the selected weapon.

## Weapons, ships & flight
- **Weapons panel** (bottom-left): guns & mortars (81/120 mm mortar, 105/155 mm, 127 mm naval), rockets & missiles (Hydra 70, Hellfire, Maverick) and bombs (Mk 81–84, GBU-39, Grand Slam, MOAB). In Strike mode tap anywhere on the map (land or sea) to fire; drag while a round is in flight to orbit the camera around it. Rounds fly a drag-affected ballistic path and detonate through the same blast model.
- **Ships**: five vessels sail around the islands. Blast overpressure damages and sinks them; *Strike ship* fires at the nearest one with target lead.
- **✈ Fly**: arcade flight sim with an impact pipper. **Assist** (G, on by default) levels the wings when you let go, limits bank, adds throttle near stall and pulls up near the ground; turn it off with the ASSIST button (touch) or in the H panel. H shows all controls and rebinding (keyboard, mouse, gamepad).
- **Phones**: on-screen stick + THR/FIRE/WPN/CAM buttons in flight, bottom-sheet panels, long-press for a custom site, Low quality by default.
- **Sound**: synthesized launch, whistle, engine, warning and blast sounds; mute button top-left.
- **Quality**: Low = 80 m columns (half resolution); saved in localStorage.
- Weapon figures are rounded public values; ship damage thresholds are rough guesses. Approximate.

## Look

Pixel-art style: the scene renders at reduced resolution, 1× to 4× chunky pixels (Settings → Pixel size), with toon lighting, dark outlines at depth edges and dithered colour steps. Lush green islands with sand rims, woods and white-walled towns; the sea shades from surf to deep blue with drifting wave flecks; clouds drift with the wind and cast shadows. Flight cameras (C): chase, pixel cockpit with instruments and moving map, overhead, weapon.

## Data
- Factory sites: Government of Malta fireworks-factories register (data.gov.mt), via SafeZone Malta. Refresh with `npm run extract` (see `scripts/extract.mjs`).
- Terrain: OpenStreetMap coastline (© OpenStreetMap contributors, ODbL) + AWS Terrarium elevation tiles (SRTM-derived). Rebuild with `npm run terrain`; output is committed as `src/data/malta-height.bin`.
- Towns and streets: OpenStreetMap residential/commercial/industrial/retail land-use areas and main roads (© OpenStreetMap contributors, ODbL). Rebuild with `npm run towns`, or `npm run towns -- export.json` with a file saved from overpass-turbo.eu; output is `src/data/malta-towns.bin`.
