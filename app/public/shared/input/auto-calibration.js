// Automatic calibration: the wall finds the projected screen in the camera picture by itself.
//
// The screen goes black, then lights one white dot at a time on a 5 x 5 grid. The camera
// picture of each dot, minus the picture of the black screen, shows exactly where that dot
// falls in the camera, so 25 screen points are matched to camera points with no hand, pen or
// person in the way. One homography is fitted to all of them (least squares), and what is left
// over at each dot (lens bulge, a wall that is not quite flat) is kept as a small correction
// grid that is blended in between the dots, so the mapping is close at every point of the screen.
//
// It needs a camera that sees the projector's light: an ordinary webcam (hand or colour-stick
// mode) does. An IR camera behind an 850 nm filter does not, so it returns null and the wall
// falls back to touching the 9 dots.
//
// findSpot(), fitCalibration() and correctionAt() are pure (no browser), so they are unit-tested in Node.
import { computeHomography, applyHomography } from "./homography.js";

export const AUTO_COLS = 5;
export const AUTO_ROWS = 5;
const MIN_FOUND = 12; // fewer dots seen than this: the camera cannot see the screen well enough
const SETTLE_MS = 700; // black screen: let the camera's exposure settle
const GAP_MS = 120; // black between dots
const STEP_MS = 70; // how often the camera picture is looked at while waiting
const MAX_WAIT_MS = 1500; // longest wait for a dot to show (or the last one to go): camera + projector lag

/** Screen positions (0-1 of the window) of the auto-calibration dots. pad: share of the edge left free. */
// the outer dots sit close to the edges (a dot is 5 % of the height across), so the lens bend is
// measured right out to the corners, where a wide webcam bends the picture most
export function autoGrid(cols = AUTO_COLS, rows = AUTO_ROWS, padX = 0.035, padY = 0.06) {
  const pts = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      pts.push({ c, r, x: padX + (1 - 2 * padX) * (c / (cols - 1)), y: padY + (1 - 2 * padY) * (r / (rows - 1)) });
  return pts;
}

/**
 * The brightest new spot: diff is a Float32Array/Array of (frame - black frame) brightness, w x h.
 * Returns {x, y, strength} (sub-pixel centroid of the pixels above half the peak) or null.
 */
export function findSpot(diff, w, h, { minPeak = 20, maxShare = 0.05 } = {}) {
  let peak = 0,
    pi = 0;
  for (let i = 0; i < diff.length; i++)
    if (diff[i] > peak) {
      peak = diff[i];
      pi = i;
    }
  if (peak < minPeak) return null;
  const t = peak * 0.5;
  const px = (pi % w) + 0.5,
    py = Math.floor(pi / w) + 0.5;
  const win = Math.max(10, w * 0.05); // the dot itself: pixels this close to the brightest one
  let n = 0,
    near = 0,
    far = 0,
    sw = 0,
    sx = 0,
    sy = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = diff[y * w + x];
      if (v < t) continue;
      n++;
      if (Math.hypot(x + 0.5 - px, y + 0.5 - py) > win) {
        far++;
        continue;
      }
      const wgt = v - t;
      near++;
      sw += wgt;
      sx += (x + 0.5) * wgt;
      sy += (y + 0.5) * wgt;
    }
  if (!sw || n > w * h * maxShare) return null; // a big area changed: a person, or the room light
  // somewhere else lit up nearly as much as the dot itself: two reflections, or a person moving
  if (far > near) return null;
  return { x: sx / sw, y: sy / sw, strength: peak };
}

/** Median of an array, from every 7th value (fast; the dot is far too small to move it). */
export function medianOf(arr) {
  const sample = [];
  for (let i = 0; i < arr.length; i += 7) sample.push(arr[i]);
  sample.sort((x, y) => x - y);
  return sample.length ? sample[sample.length >> 1] : 0;
}

/** 3 x 3 box blur, in place of camera noise: a single hot pixel no longer looks like a dot. */
export function blur3(src, w, h) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0,
        n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          s += src[yy * w + xx];
          n++;
        }
      }
      out[y * w + x] = s / n;
    }
  return out;
}

/**
 * Fits the calibration to matched points [{cam:[x,y], proj:[x,y] (0-1)}].
 * Drops points that disagree with the rest (a reflection, a person), then builds the correction
 * grid from what the homography leaves over at each dot.
 * Returns { homography, correction, error } (error: mean leftover, 0-1 of the screen) or null.
 */
export function fitCalibration(pairs, cols = AUTO_COLS, rows = AUTO_ROWS, grid = autoGrid(cols, rows)) {
  if (pairs.length < MIN_FOUND) return null;
  let use = pairs;
  let H = computeHomography(use);
  if (!H) return null;
  const err = (p, M) => {
    const q = applyHomography(M, p.cam);
    return Math.hypot(q[0] - p.proj[0], q[1] - p.proj[1]);
  };
  const errs = use.map((p) => err(p, H)).sort((a, b) => a - b);
  const median = errs[Math.floor(errs.length / 2)];
  const limit = Math.max(0.02, median * 4);
  const kept = use.filter((p) => err(p, H) <= limit);
  if (kept.length < MIN_FOUND) return null;
  if (kept.length < use.length) {
    use = kept;
    H = computeHomography(use);
    if (!H) return null;
  }
  // correction grid: leftover at each dot; dots not found get the average of their neighbours, else 0
  const dx = Array.from({ length: rows }, () => Array(cols).fill(null));
  const dy = Array.from({ length: rows }, () => Array(cols).fill(null));
  for (const p of use) {
    if (p.c === undefined || p.r === undefined) continue;
    const q = applyHomography(H, p.cam);
    dx[p.r][p.c] = p.proj[0] - q[0];
    dy[p.r][p.c] = p.proj[1] - q[1];
  }
  for (const m of [dx, dy])
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        if (m[r][c] !== null) continue;
        const nb = [m[r - 1]?.[c], m[r + 1]?.[c], m[r]?.[c - 1], m[r]?.[c + 1]].filter((v) => typeof v === "number");
        m[r][c] = nb.length ? nb.reduce((a, b) => a + b, 0) / nb.length : 0;
      }
  const xs = Array.from({ length: cols }, (_, c) => grid[c].x);
  const ys = Array.from({ length: rows }, (_, r) => grid[r * cols].y);
  const correction = { xs, ys, dx, dy };
  const error = use.reduce((s, p) => s + err(p, H), 0) / use.length;
  return { homography: H, correction, error, used: use.length };
}

/**
 * The correction (0-1 of the screen) at screen point (x, y): bilinear between the grid dots, and carried on
 * in a straight line past the outer dots to the screen's edges (at most 60 % of a grid step out).
 */
export function correctionAt(cor, x, y) {
  if (!cor || !cor.xs) return [0, 0];
  const cell = (arr, v) => {
    const n = arr.length - 1;
    if (v <= arr[0]) return [0, Math.max(-0.6, (v - arr[0]) / (arr[1] - arr[0]))];
    if (v >= arr[n]) return [n - 1, Math.min(1.6, 1 + (v - arr[n]) / (arr[n] - arr[n - 1]))];
    let i = 0;
    while (i < n - 1 && v > arr[i + 1]) i++;
    return [i, (v - arr[i]) / (arr[i + 1] - arr[i])];
  };
  const [c, fx] = cell(cor.xs, x);
  const [r, fy] = cell(cor.ys, y);
  const lerp = (m) => {
    const a = m[r][c] * (1 - fx) + m[r][c + 1] * fx;
    const b = m[r + 1][c] * (1 - fx) + m[r + 1][c + 1] * fx;
    return a * (1 - fy) + b * fy;
  };
  return [lerp(cor.dx), lerp(cor.dy)];
}

/** Camera point → screen (0-1): the homography, then the correction grid. */
export function mapPoint(cal, camPt) {
  const p = applyHomography(cal.homography, camPt);
  if (!p) return null;
  const [cx, cy] = correctionAt(cal.correction, p[0], p[1]);
  return [p[0] + cx, p[1] + cy];
}

// ── browser part ────────────────────────────────────────────────
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs the automatic calibration on a full-window canvas with a running tracker.
 * tracker must expose its <video> as _video; camW/camH and mirroring follow the tracker, so the camera
 * points match what the tracker reports for a finger or pen.
 * Returns the fitted calibration ({homography, correction, error, used, pairs}), or
 * { failed: true, found, total } when the camera saw too few dots, or null with no camera picture.
 */
export async function runAutoCalibration({ canvas, tracker, onStatus = () => {} }) {
  const video = tracker && tracker._video;
  if (!video || !video.videoWidth) return null;
  const camW = tracker.camW || 640,
    camH = tracker.camH || 480;
  const mirror = tracker.inputName ? !!(tracker.settings && tracker.settings.mirror) : true; // hand tracker mirrors
  const W = 320,
    Hh = 240; // work at half size: plenty for a 20 px dot, and fast
  const grab = document.createElement("canvas");
  grab.width = W;
  grab.height = Hh;
  const g = grab.getContext("2d", { willReadFrequently: true });
  const gray = () => {
    g.drawImage(video, 0, 0, W, Hh);
    const d = g.getImageData(0, 0, W, Hh).data;
    const out = new Float32Array(W * Hh);
    for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = 0.3 * d[p] + 0.59 * d[p + 1] + 0.11 * d[p + 2];
    return out;
  };
  const average = async (n) => {
    const acc = new Float32Array(W * Hh);
    for (let k = 0; k < n; k++) {
      const f = gray();
      for (let i = 0; i < acc.length; i++) acc[i] += f[i] / n;
      await wait(40);
    }
    return acc;
  };

  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const w = innerWidth,
    h = innerHeight;
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const R = Math.max(24, Math.round(Math.min(w, h) * 0.05)); // big enough to show on a far wall
  const paint = (dot, note) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    if (dot) {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(dot.x * w, dot.y * h, R, 0, Math.PI * 2);
      ctx.fill();
    }
    if (note) {
      // a small note at the very bottom centre, outside every dot
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.font = "15px Arial";
      ctx.textAlign = "center";
      ctx.fillText(note, w / 2, h - 10);
    }
  };

  const grid = autoGrid();
  const pairs = [];
  let black = null;
  let bestPeak = 0; // the strongest change seen for any dot (for the "why" note when it fails)
  const view = document.createElement("canvas"); // one camera picture with a dot lit, kept for the note
  view.width = W;
  view.height = Hh;
  // the new spot in a camera picture, against the black picture (null: none)
  const spotIn = (f) => {
    const raw = new Float32Array(f.length);
    for (let k = 0; k < f.length; k++) raw[k] = f[k] - black[k];
    // webcams change their exposure on their own: take away the change of the whole picture
    const off = medianOf(raw);
    for (let k = 0; k < raw.length; k++) raw[k] = Math.max(0, raw[k] - off);
    const b = blur3(raw, W, Hh);
    for (let k = 0; k < b.length; k++) if (b[k] > bestPeak) bestPeak = b[k];
    return findSpot(b, W, Hh);
  };
  // wait (up to MAX_WAIT_MS) until the camera no longer shows the last dot: cameras and
  // projectors lag, and measuring the last dot again would silently shift the whole mapping
  const waitDark = async () => {
    if (!black) return;
    for (let t = 0; t < MAX_WAIT_MS && spotIn(gray()); t += STEP_MS) await wait(STEP_MS);
  };
  const intro = "Finding the screen automatically. Please stand clear of the wall.";
  for (let i = 0; i < grid.length; i++) {
    const dot = grid[i];
    const note = `${intro}  ${i + 1} / ${grid.length}`;
    onStatus(note);
    paint(null, note);
    await wait(GAP_MS);
    await waitDark();
    if (dot.c === 0) {
      // a fresh black picture at the start of every row, in case the camera's exposure drifts
      await wait(i === 0 ? SETTLE_MS : 200);
      black = await average(3);
    }
    paint(dot, note);
    // wait until the camera shows the dot in the same place in two pictures running
    let prev = null,
      spot = null;
    for (let t = 0; t < MAX_WAIT_MS; t += STEP_MS) {
      await wait(STEP_MS);
      const s2 = spotIn(gray());
      if (s2 && prev && Math.hypot(s2.x - prev.x, s2.y - prev.y) < 1.5) {
        spot = { x: (s2.x + prev.x) / 2, y: (s2.y + prev.y) / 2 };
        break;
      }
      prev = s2;
    }
    if (i === 12) view.getContext("2d").drawImage(grab, 0, 0); // the middle dot
    if (!spot) continue;
    let x = (spot.x / W) * camW;
    const y = (spot.y / Hh) * camH;
    if (mirror) x = camW - x;
    pairs.push({ c: dot.c, r: dot.r, cam: [x, y], proj: [dot.x, dot.y] });
  }
  paint(null, "");
  const fit = fitCalibration(pairs);
  console.info(`[calibration] automatic: camera saw ${pairs.length} of ${grid.length} dots`);
  const track = video.srcObject && video.srcObject.getVideoTracks && video.srcObject.getVideoTracks()[0];
  const camera = (track && track.label) || "";
  if (!fit)
    return {
      failed: true,
      found: pairs.length,
      total: grid.length,
      camera,
      bestPeak: Math.round(bestPeak),
      view,
      live: track ? `${track.readyState}${track.muted ? ", muted" : ""}` : "no track",
    };
  return { ...fit, pairs };
}
