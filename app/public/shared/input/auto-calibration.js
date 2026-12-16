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
const DOT_MS = 320; // per dot: projector + camera delay before the picture shows it

/** Screen positions (0-1 of the window) of the auto-calibration dots. pad: share of the edge left free. */
export function autoGrid(cols = AUTO_COLS, rows = AUTO_ROWS, padX = 0.06, padY = 0.08) {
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
export function findSpot(diff, w, h, { minPeak = 35, maxShare = 0.05 } = {}) {
  let peak = 0;
  for (let i = 0; i < diff.length; i++) if (diff[i] > peak) peak = diff[i];
  if (peak < minPeak) return null;
  const t = peak * 0.5;
  let n = 0,
    sw = 0,
    sx = 0,
    sy = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = diff[y * w + x];
      if (v < t) continue;
      const wgt = v - t;
      n++;
      sw += wgt;
      sx += (x + 0.5) * wgt;
      sy += (y + 0.5) * wgt;
    }
  if (!sw || n > w * h * maxShare) return null; // a big area changed: a person, or the room light
  const cx = sx / sw,
    cy = sy / sw;
  // the lit pixels must sit together round the centroid (one dot, not two reflections)
  let far = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (diff[y * w + x] >= t && Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > 40) far++;
  if (far > n * 0.1) return null;
  return { x: cx, y: cy, strength: peak };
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

/** The correction (0-1 of the screen) at screen point (x, y): bilinear between the grid dots, held at the edges. */
export function correctionAt(cor, x, y) {
  if (!cor || !cor.xs) return [0, 0];
  const cell = (arr, v) => {
    if (v <= arr[0]) return [0, 0];
    const n = arr.length - 1;
    if (v >= arr[n]) return [n - 1, 1];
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
 * Returns the fitted calibration ({homography, correction, error, used, pairs}) or null.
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
  const R = Math.max(18, Math.round(Math.min(w, h) * 0.025));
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
  for (let i = 0; i < grid.length; i++) {
    const dot = grid[i];
    if (dot.c === 0) {
      // a fresh black picture at the start of every row, in case the camera's exposure drifts
      paint(null, "Finding the screen automatically. Please stand clear of the wall.");
      await wait(i === 0 ? SETTLE_MS : 260);
      black = await average(3);
    }
    const note = `Finding the screen automatically. Please stand clear of the wall.  ${i + 1} / ${grid.length}`;
    onStatus(note);
    paint(dot, note);
    await wait(DOT_MS);
    const f = gray();
    const diff = new Float32Array(f.length);
    for (let k = 0; k < f.length; k++) diff[k] = Math.max(0, f[k] - black[k]);
    const spot = findSpot(diff, W, Hh);
    if (!spot) continue;
    let x = (spot.x / W) * camW;
    const y = (spot.y / Hh) * camH;
    if (mirror) x = camW - x;
    pairs.push({ c: dot.c, r: dot.r, cam: [x, y], proj: [dot.x, dot.y] });
  }
  paint(null, "");
  const fit = fitCalibration(pairs);
  if (!fit) return null;
  return { ...fit, pairs };
}
