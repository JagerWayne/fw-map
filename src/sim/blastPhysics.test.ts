import assert from "node:assert/strict";
import { computeBlast, overpressurePa, PSI, raycastHeightfield, radiusForPsi } from "./blastPhysics.ts";

// Kinney-Graham sanity: Z=10 m/kg^(1/3) is roughly 1-2 psi for TNT.
const psi10 = overpressurePa(10) / PSI;
assert.ok(psi10 > 1 && psi10 < 2, `Z=10 gave ${psi10} psi`);

const g = { neqKg: 1000, explosive: "tnt", burstHeightM: 0 } as const;
const r = computeBlast(g);
const radii = r.rings.map((x) => x.radiusM);
assert.ok(radii.every((v, k) => k === 0 || v > radii[k - 1]), "rings must widen as psi falls");
assert.ok(r.rings.every((x, k) => k === 0 || x.arrivalS > r.rings[k - 1].arrivalS), "arrival grows with range");
assert.ok(r.crater.diameterM > 0);

// ground burst reaches farther than a high airburst of the same charge, and kills the crater
const air = { ...g, burstHeightM: 200 };
assert.ok(radiusForPsi(air, 1) < radiusForPsi(g, 1));
assert.equal(computeBlast(air).crater.diameterM, 0);
assert.equal(radiusForPsi(air, 20), 0);

// heightfield ray: flat ground at 10 m, ray descending from 100 m hits at y=10
const hit = raycastHeightfield([0, 100, 0], [0.6, -0.8, 0], () => 10);
assert.ok(hit && Math.abs(hit[1] - 10) < 0.5);
console.log("blastPhysics OK");
