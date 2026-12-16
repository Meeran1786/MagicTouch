import test from "node:test";
import assert from "node:assert/strict";
import { OneEuroFilter, PointFilter } from "../public/shared/input/one-euro.js";

test("1€ filter: a still but jittery point is smoothed", () => {
  const f = new OneEuroFilter({ minCutoff: 1, beta: 0.02 });
  let maxDev = 0;
  for (let i = 0; i < 120; i++) {
    const noisy = 300 + (i % 2 ? 6 : -6); // ±6 px jitter at 30 fps
    const v = f.filter(noisy, i * 33);
    if (i > 30) maxDev = Math.max(maxDev, Math.abs(v - 300));
  }
  assert.ok(maxDev < 3, "still jitter left: " + maxDev);
});

test("1€ filter: a fast move is followed with little lag", () => {
  const f = new OneEuroFilter({ minCutoff: 1, beta: 0.02 });
  let v = 0;
  for (let i = 0; i < 15; i++) v = f.filter(i * 30, i * 33); // 900 px/s sweep
  assert.ok(420 - v < 60, "lag " + (420 - v));
});

test("PointFilter keeps x and y apart and resets", () => {
  const p = new PointFilter();
  assert.deepEqual(p.filter(10, 20, 0), [10, 20]);
  p.reset();
  assert.deepEqual(p.filter(50, 60, 100), [50, 60]);
});
