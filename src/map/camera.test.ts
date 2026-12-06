import assert from "node:assert/strict";
import * as THREE from "three";
import { clampDist, ease, MAX_EL, MIN_EL, orbitOffset } from "./camera.ts";

const el = (o: THREE.Vector3) => Math.asin(o.y / o.length());
const o = orbitOffset(new THREE.Vector3(0, 100, 100), 0, 10);
assert.ok(Math.abs(el(o) - MAX_EL) < 1e-9, "tilt clamps at the top");
assert.ok(Math.abs(el(orbitOffset(new THREE.Vector3(0, 100, 100), 0, -10)) - MIN_EL) < 1e-9, "tilt clamps near the horizon");
const a = new THREE.Vector3(0, 100, 100), len = a.length();
assert.ok(Math.abs(orbitOffset(a, 1.3, 0).length() - len) < 1e-9, "yaw keeps the distance");
assert.equal(clampDist(1, 3, 1800), 3); assert.equal(clampDist(5000, 3, 1800), 1800);
assert.equal(ease(0), 0); assert.equal(ease(1), 1); assert.equal(ease(2), 1);
// a ground point under the screen centre stays there when only the distance changes
const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 6000), tgt = new THREE.Vector3(10, 0, 20);
cam.position.copy(tgt).add(new THREE.Vector3(0, 200, 200)); cam.lookAt(tgt); cam.updateMatrixWorld();
const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), cam);
const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())!;
assert.ok(hit.distanceTo(tgt) < 1e-6, "screen centre looks at the target");
console.log("camera ok");
