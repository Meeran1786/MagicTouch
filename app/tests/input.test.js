// The camera-to-screen maths behind the IR pen and hand input (shared/input/homography.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyHomography, computeHomography } from "../public/shared/input/homography.js";

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

// a camera that sees the wall as a tilted four-sided shape: maps unit-square corners there
const CORNERS = [
  [
    [112, 64],
    [0, 0],
  ],
  [
    [548, 90],
    [1, 0],
  ],
  [
    [580, 430],
    [1, 1],
  ],
  [
    [70, 400],
    [0, 1],
  ],
];

test("four corners map exactly onto the screen corners", () => {
  const H = computeHomography(CORNERS.map(([cam, scr]) => ({ cam, proj: scr })));
  for (const [cam, [x, y]] of CORNERS) {
    const p = applyHomography(H, cam);
    close(p[0], x);
    close(p[1], y);
  }
});

test("the nine-dot calibration recovers a known perspective", () => {
  // a made-up projector-and-camera perspective, and nine dots seen through it
  const T = [
    [1.6, 0.1, 40],
    [0.05, 1.5, 30],
    [0.0004, 0.0002, 1],
  ];
  const pairs = [];
  for (const sy of [0.1, 0.5, 0.9])
    for (const sx of [0.1, 0.5, 0.9]) {
      const [cx, cy] = applyHomography(T, [sx * 400, sy * 300]);
      pairs.push({ cam: [cx, cy], proj: [sx, sy] });
    }
  const H = computeHomography(pairs);
  for (const { cam, proj: screen } of pairs) {
    const p = applyHomography(H, cam);
    close(p[0], screen[0], 1e-4);
    close(p[1], screen[1], 1e-4);
  }
  // a point between the dots lands where it should too
  const mid = applyHomography(T, [0.3 * 400, 0.7 * 300]);
  const p = applyHomography(H, mid);
  close(p[0], 0.3, 1e-3);
  close(p[1], 0.7, 1e-3);
});

test("no calibration means no point", () => {
  assert.equal(applyHomography(null, [10, 10]), null);
});

// ── colour-tip stick (shared/input/color-tip-tracker.js) ──
import { detectTips, learnTipColour, rgbToHsv, hueDistance } from "../public/shared/input/color-tip-tracker.js";
import { TIP_PRESETS } from "../public/shared/input/config.js";

const W = 160,
  H = 120;
function frame(fill = [235, 235, 230]) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) d.set([...fill, 255], i * 4);
  return d;
}
function disc(d, cx, cy, r, rgb) {
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++)
      if (x >= 0 && y >= 0 && x < W && y < H && (x - cx) ** 2 + (y - cy) ** 2 <= r * r)
        d.set([...rgb, 255], (y * W + x) * 4);
  return d;
}
const GREEN_BALL = [120, 230, 40]; // fluorescent green foam
const PINK_BALL = [245, 60, 160]; // neon pink
const opts = (preset, extra = {}) => ({ ...TIP_PRESETS[preset], minArea: 6, maxArea: 600, ...extra });

test("hue maths: red wraps round 0°", () => {
  close(rgbToHsv(255, 0, 0)[0], 0);
  close(rgbToHsv(0, 255, 0)[0], 120);
  assert.equal(hueDistance(355, 5), 10);
  assert.equal(hueDistance(10, 200), 170);
});

test("a green tip on a white wall is found at its centre", () => {
  const r = detectTips(disc(frame(), 50, 70, 5, GREEN_BALL), W, H, opts("green"));
  assert.equal(r.blobs.length, 1);
  close(r.blobs[0].x, 50.5, 0.6);
  close(r.blobs[0].y, 70.5, 0.6);
});

test("a pink tip is found by the pink preset and not by the green one", () => {
  const f = disc(frame(), 100, 40, 5, PINK_BALL);
  assert.equal(detectTips(f, W, H, opts("pink")).blobs.length, 1);
  assert.equal(detectTips(f, W, H, opts("green")).blobs.length, 0);
});

test("skin, a grey shirt and specks are not the tip", () => {
  const f = disc(disc(frame(), 40, 40, 12, [200, 150, 120]), 120, 60, 14, [120, 120, 125]);
  f.set([...GREEN_BALL, 255], (10 * W + 10) * 4); // one green pixel of noise
  for (const p of ["green", "pink", "blue"]) assert.equal(detectTips(f, W, H, opts(p)).blobs.length, 0, p);
});

test("a big green patch (projected grass, a poster) is skipped, the small tip is kept", () => {
  const f = frame();
  for (let y = 80; y < H; y++) for (let x = 0; x < W; x++) f.set([60, 170, 60, 255], (y * W + x) * 4);
  disc(f, 60, 30, 5, GREEN_BALL);
  const r = detectTips(f, W, H, opts("green"));
  assert.equal(r.blobs.length, 1);
  close(r.blobs[0].y, 30.5, 0.6);
  assert.ok(r.rejected.some((a) => a > 600));
});

test("colour that never moves is ignored, and a moving tip is still seen", () => {
  const scratch = {};
  const o = opts("green", { stillFrames: 5 });
  // a green sticker on the wall that stays put
  const still = () => disc(frame(), 20, 20, 5, GREEN_BALL);
  for (let i = 0; i < 5; i++) assert.equal(detectTips(still(), W, H, o, scratch).blobs.length, 1);
  assert.equal(detectTips(still(), W, H, o, scratch).blobs.length, 0, "still colour ignored after 5 frames");
  // the stick comes in and moves: it is seen while the sticker stays ignored
  for (let i = 0; i < 4; i++) {
    const r = detectTips(disc(still(), 80 + i * 12, 60, 5, GREEN_BALL), W, H, o, scratch);
    assert.equal(r.blobs.length, 1);
    close(r.blobs[0].x, 80 + i * 12 + 0.5, 0.6);
  }
});

test("a bright LED tip is found in bright mode, a dull white wall is not", () => {
  const f = disc(frame([200, 200, 200]), 70, 50, 3, [255, 255, 250]);
  const r = detectTips(f, W, H, { ...TIP_PRESETS.led, minArea: 6, maxArea: 600 });
  assert.equal(r.blobs.length, 1);
  close(r.blobs[0].x, 70.5, 0.6);
  assert.equal(detectTips(frame([200, 200, 200]), W, H, { ...TIP_PRESETS.led, minArea: 6 }).blobs.length, 0);
});

test("clicking the tip teaches its colour, and the learnt colour finds it", () => {
  const patch = new Uint8ClampedArray(81 * 4);
  for (let i = 0; i < 81; i++) patch.set([...PINK_BALL, 255], i * 4);
  const learnt = learnTipColour(patch);
  assert.ok(learnt && hueDistance(learnt.hue, rgbToHsv(...PINK_BALL)[0]) < 2, JSON.stringify(learnt));
  const r = detectTips(disc(frame(), 30, 90, 5, PINK_BALL), W, H, { ...learnt, minArea: 6, maxArea: 600 });
  assert.equal(r.blobs.length, 1);
  // a grey patch has no colour to learn
  const grey = new Uint8ClampedArray(81 * 4).fill(180);
  assert.equal(learnTipColour(grey), null);
});
