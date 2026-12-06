import assert from "node:assert/strict";
import { simulate, solveDrop, solveElevation, weaponById, WEAPONS } from "./weapons.ts";

const flat = () => 0;
const vac = { ...weaponById("mk82"), cd: 0 }; // no drag => closed form

// Free fall from 1000 m: t = sqrt(2h/g) = 14.28 s; range = v * t
const drop = simulate(vac, { x: 0, y: 1000, z: 0, vx: 200, vy: 0, vz: 0 }, flat, { dt: 0.01 })!;
assert.ok(Math.abs(drop.t - 14.28) < 0.1, `fall time ${drop.t}`);
assert.ok(Math.abs(drop.x - 200 * drop.t) < 5, `range ${drop.x}`);

// Drag shortens a real bomb's range
const real = simulate(weaponById("mk82"), { x: 0, y: 1000, z: 0, vx: 200, vy: 0, vz: 0 }, flat, { dt: 0.01 })!;
assert.ok(real.x < drop.x, "drag must shorten range");

// Shell elevation for 10 km in vacuum: sin(2*el) = R g / v^2
const shell = { ...weaponById("shell155"), cd: 0, muzzleMs: 500 };
const el = solveElevation(shell, { x: 0, z: 0 }, [1, 0], 10000, flat)!;
const expected = 0.5 * Math.asin((10000 * 9.81) / 500 ** 2);
assert.ok(Math.abs(el - expected) < 0.01, `elevation ${el} vs ${expected}`);

// A rocket with a motor reaches a far target that a coasting body couldn't; unreachable range gives null
assert.equal(solveElevation(weaponById("shell155"), { x: 0, z: 0 }, [1, 0], 200000, flat), null);

// solveDrop puts a Mk 84 on the target
const rel = solveDrop(weaponById("mk84"), { x: 5000, z: 3000 }, [1, 0], 3000, 180, flat)!;
const hit = simulate(weaponById("mk84"), { x: rel.x, y: 3000, z: rel.z, vx: 180, vy: 0, vz: 0 }, flat, { dt: 0.1 })!;
assert.ok(Math.hypot(hit.x - 5000, hit.z - 3000) < 5, `miss ${Math.hypot(hit.x - 5000, hit.z - 3000)} m`);

// every gun/mortar must have a firing solution at 2 km on flat ground
for (const w of WEAPONS.filter((x) => x.kind === "shell")) assert.ok(solveElevation(w, { x: 0, z: 0 }, [1, 0], 2000, flat) !== null, w.id + " 2 km");
assert.ok(WEAPONS.every((w) => w.explosiveKg > 0 && w.massKg > w.explosiveKg));
console.log("weapons OK");
