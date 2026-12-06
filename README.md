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
- **Top bar**: Map · Fly modes, settings (☰) and sound.
- **Attack menu**: tap anywhere on the map, land or sea, or a red beacon, and a floating menu opens beside the spot. Pick *Explode* or *Weapon*. Explode: type (scrollable list, incl. LPG gas cylinder), quantity (− / + or slider), countdown 0 / 3 / 5 / 10 s. Weapon: munition from a scrollable list. *Extra* holds the less-used settings, ‹ goes back a screen, the red ✕ closes the menu. *Next* closes it and shows the floating Detonate / Fire button; a new tap opens the menu again.
- **Panel** with tabs Results · Settings (wind lives in Settings). On phones it is a bottom sheet (drag or tap the handle: peek / half / full) and tucks away on its own when something explodes, so the view stays clear; the summary line shows the headline numbers. On desktop it docks on the left.
- **Floating button**: Detonate or Fire (and Abort during the countdown).
- **Camera**: drag to orbit, pinch / wheel to zoom, two fingers / right-drag to pan, double-tap / double-click to zoom in. In flight, drag the screen to look around the aircraft, pinch to change distance, double-tap to recentre.

## Weapons, ships & flight
- **Weapons**: bombs (Mk 81–84, GBU-39, FAB-500, BLU-82, Grand Slam, MOAB), missiles (Hydra 70, Hellfire, Brimstone, Maverick, Harpoon, Tomahawk, Storm Shadow, Iskander, Scud), nuclear (Little Boy, Fat Man, B61-class, B83-class; blast and crater only, no fallout or radiation) and guns & mortars. Each class has its own low-poly model. Drag while a round is in flight to orbit the camera around it. Rounds fly a drag-affected ballistic path and detonate through the same blast model.
- **Ships**: five vessels sail around the islands. Blast overpressure damages and sinks them; *Strike nearest ship* (under Extra) fires at the nearest one with target lead.
- **✈ Fly**: arcade flight sim with an impact pipper. **Assist** (G, on by default) levels the wings when you let go, limits bank, adds throttle near stall and pulls up near the ground; turn it off with the ASSIST button (touch) or in the H panel. H shows all controls and rebinding (keyboard, mouse, gamepad).
- **Phones**: on-screen stick + THR/FIRE/WPN/CAM buttons in flight, bottom-sheet panels, long-press for a custom site, Low quality by default.
- **Sound**: synthesized launch, whistle, engine, warning and blast sounds; mute button top-left.
- **Quality**: Low = 80 m columns (half resolution); saved in localStorage.
- Weapon figures are rounded public values; ship damage thresholds are rough guesses. Approximate.

## Look

Pixel-art style: the scene renders at reduced resolution, 1× to 4× chunky pixels (Settings → Pixel size), with toon lighting, dark outlines at depth edges and dithered colour steps. Lush green islands with sand rims, woods and white-walled towns; the sea shades from surf to deep blue with drifting wave flecks; clouds drift with the wind and cast shadows. Flight cameras (C): chase, pixel cockpit with instruments and moving map, overhead, weapon.

## Install (PWA)
Open the page and use **Install app** (Chrome, Edge, Android) from the title menu or Settings. On iPhone / iPad: Share, then *Add to Home Screen*. After the first visit it works offline; **Check for updates** in Settings downloads a new release with a progress bar. **Share game** shows the link and a QR code.

## Releasing
1. Change files.
2. `npm run build` (generates the offline file list `dist/js/boot/files.js` and `sizes.js` from the build); `node tools/check-deps.mjs` to see if libraries are behind.
3. Bump `APP_VERSION` in `public/js/boot/version.js` (the only version number; it names the cache).
4. Push: Pages builds and deploys in about a minute. Never rename a cache by hand.

Icons: `npm run icons` redraws `public/icons/` (needs Python + Pillow).

## Data
- Factory sites: Government of Malta fireworks-factories register (data.gov.mt), via SafeZone Malta. Refresh with `npm run extract` (see `scripts/extract.mjs`).
- Terrain: OpenStreetMap coastline (© OpenStreetMap contributors, ODbL) + AWS Terrarium elevation tiles (SRTM-derived). Rebuild with `npm run terrain`; output is committed as `src/data/malta-height.bin`.
- Towns and streets: OpenStreetMap residential/commercial/industrial/retail land-use areas and main roads (© OpenStreetMap contributors, ODbL). Rebuild with `npm run towns`, or `npm run towns -- export.json` with a file saved from overpass-turbo.eu; output is `src/data/malta-towns.bin`.
