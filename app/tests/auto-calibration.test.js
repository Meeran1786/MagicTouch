import test from "node:test";
import assert from "node:assert/strict";
import { autoGrid, findSpot, fitCalibration, mapPoint } from "../public/shared/input/auto-calibration.js";
import { applyHomography } from "../public/shared/input/homography.js";

test("findSpot: finds a dot's centre to under a pixel", () => {
  const w = 320,
    h = 240,
    d = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      d[y * w + x] = Math.max(0, 120 - 25 * Math.hypot(x + 0.5 - 101.3, y + 0.5 - 77.8)) + (x % 7) * 0.5;
  const s = findSpot(d, w, h);
  assert.ok(s, "spot found");
  assert.ok(Math.hypot(s.x - 101.3, s.y - 77.8) < 0.8, JSON.stringify(s));
});

test("findSpot: nothing new, or a whole area lighting up, is not a dot", () => {
  const w = 160,
    h = 120;
  assert.equal(findSpot(new Float32Array(w * h).fill(5), w, h), null);
  const big = new Float32Array(w * h);
  for (let i = 0; i < big.length / 3; i++) big[i] = 90; // a third of the picture changed: a person
  assert.equal(findSpot(big, w, h), null);
});

// a camera that looks at the screen at an angle, through a slightly bulging lens
const Htrue = [
  [430, 60, 90],
  [-30, 300, 80],
  [0.05, 0.12, 1],
];
function camOf(x, y) {
  const [u, v] = applyHomography(Htrue, [x, y]);
  const cx = 320,
    cy = 240,
    r2 = ((u - cx) ** 2 + (v - cy) ** 2) / 320 ** 2;
  return [cx + (u - cx) * (1 + 0.06 * r2), cy + (v - cy) * (1 + 0.06 * r2)];
}

test("fitCalibration: 25 dots map back to the screen; the correction grid takes out the lens bulge", () => {
  const pairs = autoGrid().map((g) => ({ c: g.c, r: g.r, cam: camOf(g.x, g.y), proj: [g.x, g.y] }));
  const fit = fitCalibration(pairs);
  assert.ok(fit, "fitted");
  // check points between the dots
  let withGrid = 0,
    without = 0,
    n = 0;
  for (let y = 0.12; y < 0.9; y += 0.07)
    for (let x = 0.1; x < 0.92; x += 0.07) {
      const cam = camOf(x, y);
      const a = mapPoint(fit, cam);
      const b = mapPoint({ homography: fit.homography }, cam);
      withGrid += Math.hypot(a[0] - x, a[1] - y);
      without += Math.hypot(b[0] - x, b[1] - y);
      n++;
    }
  withGrid /= n;
  without /= n;
  assert.ok(withGrid < without * 0.6, `grid ${withGrid} vs plain ${without}`);
  assert.ok(withGrid * 1600 < 6, "mean error on a 1600 px screen: " + withGrid * 1600);
});

test("fitCalibration: a wrong dot (a reflection) is dropped; too few dots is no calibration", () => {
  const pairs = autoGrid().map((g) => ({ c: g.c, r: g.r, cam: camOf(g.x, g.y), proj: [g.x, g.y] }));
  pairs[7].cam = [600, 20];
  const fit = fitCalibration(pairs);
  assert.ok(fit && fit.used === 24, "used " + (fit && fit.used));
  assert.equal(fitCalibration(pairs.slice(0, 8)), null);
});

test("findSpot: a dim dot on a noisy, brighter picture (webcam raised its exposure) is still found", async () => {
  const { blur3, medianOf } = await import("../public/shared/input/auto-calibration.js");
  const w = 320,
    h = 240,
    raw = new Float32Array(w * h);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      raw[y * w + x] = 30 + 12 * rnd() + Math.max(0, 40 - 14 * Math.hypot(x + 0.5 - 210.4, y + 0.5 - 60.2));
  const off = medianOf(raw);
  const diff = raw.map((v) => Math.max(0, v - off));
  const s = findSpot(blur3(diff, w, h), w, h);
  assert.ok(s, "spot found");
  assert.ok(Math.hypot(s.x - 210.4, s.y - 60.2) < 1.5, JSON.stringify(s));
});

test("fitCalibration: the corners, outside the outer dots, are corrected too", () => {
  const pairs = autoGrid().map((g) => ({ c: g.c, r: g.r, cam: camOf(g.x, g.y), proj: [g.x, g.y] }));
  const fit = fitCalibration(pairs);
  let worst = 0;
  for (const [x, y] of [
    [0.01, 0.01],
    [0.99, 0.01],
    [0.01, 0.99],
    [0.99, 0.99],
    [0.5, 0.01],
    [0.01, 0.5],
  ]) {
    const a = mapPoint(fit, camOf(x, y));
    worst = Math.max(worst, Math.hypot((a[0] - x) * 1600, (a[1] - y) * 900));
  }
  assert.ok(worst < 4, `worst corner error ${worst.toFixed(1)} px on 1600 x 900`);
});
