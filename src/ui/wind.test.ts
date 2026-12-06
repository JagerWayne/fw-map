import assert from "node:assert/strict";
import { cameraBearing, compass, fromDeg, kmh, roseAngle } from "./wind.ts";

assert.equal(fromDeg(90), 270); assert.equal(fromDeg(270), 90); assert.equal(fromDeg(0), 180);
assert.equal(compass(0), "N"); assert.equal(compass(90), "E"); assert.equal(compass(225), "SW"); assert.equal(compass(359), "N");
assert.equal(cameraBearing(0, -1), 0);   // looking north (-z)
assert.equal(Math.round(cameraBearing(1, 0)), 90); // looking east
assert.equal(roseAngle(90, 90), 0);      // wind toward where the camera looks: arrow points up
assert.equal(roseAngle(90, 0), 90);      // wind east, camera north: arrow points right
assert.equal(roseAngle(0, 90), -90);     // wind north, camera east: arrow points left
assert.equal(roseAngle(350, 10), -20);   // wraps the short way
assert.equal(kmh(10), 36);
console.log("wind ok");
