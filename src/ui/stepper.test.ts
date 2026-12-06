import assert from "node:assert/strict";
import { nextValue } from "./stepper.ts";

assert.equal(nextValue(5, 1, 10, 0, 100, false), 15);
assert.equal(nextValue(95, 1, 10, 0, 100, false), 100); // clamps at max
assert.equal(nextValue(3, -1, 10, 1, 100, false), 1);   // clamps at min
assert.equal(nextValue(355, 1, 10, 0, 359, true), 5);   // heading wraps forward
assert.equal(nextValue(3, -1, 10, 0, 359, true), 353);  // and backward
assert.equal(nextValue(0, -1, 1, 0, 4, true), 4);       // list wraps to the last item
console.log("stepper ok");
