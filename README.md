# Malta & Gozo voxel blast simulator

Interactive Three.js voxel map of the Maltese islands (40 m columns, real coastline and elevation) with the 35 registered fireworks-factory sites. Pick a site, set the charge, and watch a simulated detonation with crater carving, ballistic debris, camera shake and blast metrics (Kinney-Graham overpressure, Hopkinson-Cranz scaling).

**Educational visualisation, not a hazard assessment.** Blast numbers are engineering approximations; locality extents are approximate.

```
npm install
npm run dev      # http://localhost:5173
npm test         # physics self-checks
npm run build
```

Shift+click the terrain to place a custom site.

## Weapons & flight
- **Strike panel** (bottom-left): pick a weapon (Mk 82/83/84 bombs, 155 mm shell, Hydra 70, Hellfire, Grand Slam, MOAB)), then click the map to fire. Shells fly a drag-affected ballistic path and detonate with the weapon’s explosive fill and fuze via the same blast model.
- **✈ Fly**: arcade flight sim over the island. Release bombs/rockets with a live impact pipper. Press **H** for the control list and rebinding (keyboard, mouse, gamepad). Esc returns to the map.
- **Quality** button (top-left): Low = 80 m columns (half resolution) for more fps; persisted in localStorage.
- Weapon figures are rounded public values, approximate.

## Data
- Factory sites: Government of Malta fireworks-factories register (data.gov.mt), via SafeZone Malta. Refresh with `npm run extract` (see `scripts/extract.mjs`).
- Terrain: OpenStreetMap coastline (© OpenStreetMap contributors, ODbL) + AWS Terrarium elevation tiles (SRTM-derived). Rebuild with `npm run terrain`; output is committed as `src/data/malta-height.bin`.
