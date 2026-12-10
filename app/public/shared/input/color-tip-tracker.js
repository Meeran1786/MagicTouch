// ═══════════════════════════════════════════════════════════════
//  shared/input/color-tip-tracker.js — a stick with a coloured tip, seen by an
//  ordinary webcam (no IR camera, no IR pen).
//
//  The low-cost wall: a wooden stick with a fluorescent foam ball (green or
//  neon pink), coloured tape, or a small LED on its tip. The camera looks for
//  the one small spot of that colour (or the one small very bright spot, for
//  an LED), and the wall treats it like a fingertip: it hovers, and holding it
//  still for a moment taps (the same dwell tap as hand mode, input/pointer.js).
//
//  Same contract as ir-pen-tracker.js and hand-tracker.js (it extends the IR
//  pen tracker and only changes what counts as "the tip"), so the 9-dot
//  calibration, the homography and every activity work unchanged. Its
//  calibration is kept apart from the others ("wallSharedCalibrationStick").
//
//  Things in the room are not the tip:
//    • a colour patch bigger than maxArea (a shirt, a poster, the projected
//      grass) or smaller than minArea (noise) is skipped;
//    • colour that has not moved for stillSeconds is part of the room or of a
//      still projected picture, and is ignored until it moves.
//
//  Tuning (remembered in localStorage, shared by every activity):
//    Shift+D        live camera preview + tuning panel (also ?tipdebug=1)
//                   click the tip in the preview to teach the wall its colour
//    Shift+↑ / ↓    narrower / wider colour range (LED: less / more sensitive)
//    Shift+C        next camera, then reload
//
//  detectTips() is pure (no browser), so it is unit-tested in Node.
// ═══════════════════════════════════════════════════════════════
import { IRPenTracker } from "./ir-pen-tracker.js";
import { getTipSettings, saveTipSettings, TIP_PRESETS } from "./config.js";

// ── pure detection ──────────────────────────────────────────────
/** RGB (0-255) → [hue 0-360, saturation 0-255, value 0-255]. */
export function rgbToHsv(r, g, b) {
  const max = r > g ? (r > b ? r : b) : g > b ? g : b;
  const min = r < g ? (r < b ? r : b) : g < b ? g : b;
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = (g - b) / d;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? Math.round((255 * d) / max) : 0, max];
}

/** Shortest distance between two hues, in degrees (0-180). */
export function hueDistance(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Finds the coloured (or very bright) tip in an RGBA frame.
 * opts: kind "color" (hue, hueRange, minSat, minVal) or "bright" (threshold),
 *       minArea, maxArea, stillFrames (0 = never ignore still colour), maxBlobs.
 * scratch keeps buffers and the per-pixel "still" counters between frames.
 * @returns {{blobs: {x,y,area,power}[], matched: number, ignored: number, rejected: number[], mask: Uint8Array}}
 *   mask: 0 = no match, 1 = match, 2 = match but ignored because it has not moved.
 */
export function detectTips(data, w, h, opts = {}, scratch = {}) {
  const {
    kind = "color",
    hue = 95,
    hueRange = 32,
    minSat = 90,
    minVal = 70,
    threshold = 245,
    minArea = 12,
    maxArea = 3000,
    stillFrames = 0,
    maxBlobs = 1,
  } = opts;
  const n = w * h;
  const mask = scratch.mask && scratch.mask.length === n ? scratch.mask : (scratch.mask = new Uint8Array(n));
  const still = scratch.still && scratch.still.length === n ? scratch.still : (scratch.still = new Uint16Array(n));
  const bright = kind === "bright";

  let matched = 0,
    ignored = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p],
      g = data[p + 1],
      b = data[p + 2];
    const max = r > g ? (r > b ? r : b) : g > b ? g : b;
    let ok = false;
    if (bright) ok = max >= threshold;
    else if (max >= minVal) {
      const min = r < g ? (r < b ? r : b) : g < b ? g : b;
      const d = max - min;
      if (d && (255 * d) / max >= minSat) {
        let hh;
        if (max === r) hh = (g - b) / d;
        else if (max === g) hh = (b - r) / d + 2;
        else hh = (r - g) / d + 4;
        hh *= 60;
        if (hh < 0) hh += 360;
        let dh = Math.abs(hh - hue) % 360;
        if (dh > 180) dh = 360 - dh;
        ok = dh <= hueRange;
      }
    }
    if (!ok) {
      still[i] = 0;
      mask[i] = 0;
      continue;
    }
    if (still[i] < 65535) still[i]++;
    if (stillFrames > 0 && still[i] > stillFrames) {
      mask[i] = 2;
      ignored++;
    } else {
      mask[i] = 1;
      matched++;
    }
  }

  const blobs = [];
  const rejected = [];
  if (matched >= minArea) {
    const visited =
      scratch.visited && scratch.visited.length === n ? scratch.visited : (scratch.visited = new Uint8Array(n));
    visited.fill(0);
    const stack = scratch.stack && scratch.stack.length === n ? scratch.stack : (scratch.stack = new Int32Array(n));
    for (let i = 0; i < n; i++) {
      if (mask[i] !== 1 || visited[i]) continue;
      let sp = 0;
      stack[sp++] = i;
      visited[i] = 1;
      let area = 0,
        sx = 0,
        sy = 0;
      while (sp > 0) {
        const idx = stack[--sp];
        const y = (idx / w) | 0,
          x = idx - y * w;
        area++;
        sx += x;
        sy += y;
        if (x > 0 && !visited[idx - 1] && mask[idx - 1] === 1) {
          visited[idx - 1] = 1;
          stack[sp++] = idx - 1;
        }
        if (x < w - 1 && !visited[idx + 1] && mask[idx + 1] === 1) {
          visited[idx + 1] = 1;
          stack[sp++] = idx + 1;
        }
        if (y > 0 && !visited[idx - w] && mask[idx - w] === 1) {
          visited[idx - w] = 1;
          stack[sp++] = idx - w;
        }
        if (y < h - 1 && !visited[idx + w] && mask[idx + w] === 1) {
          visited[idx + w] = 1;
          stack[sp++] = idx + w;
        }
      }
      if (area < minArea || area > maxArea) {
        rejected.push(area);
        continue;
      }
      blobs.push({ x: sx / area + 0.5, y: sy / area + 0.5, area, power: area });
    }
  }
  blobs.sort((a, b) => b.power - a.power);
  return { blobs: blobs.slice(0, maxBlobs), matched, ignored, rejected, mask };
}

/**
 * Learns a tip colour from a patch of pixels (RGBA), for "click the tip to teach it".
 * Returns preset-like settings, or null when the patch has hardly any colour.
 */
export function learnTipColour(data) {
  let vx = 0,
    vy = 0;
  const sats = [],
    vals = [];
  for (let p = 0; p + 3 < data.length; p += 4) {
    const [hh, s, v] = rgbToHsv(data[p], data[p + 1], data[p + 2]);
    sats.push(s);
    vals.push(v);
    const a = (hh * Math.PI) / 180;
    vx += Math.cos(a) * s;
    vy += Math.sin(a) * s;
  }
  if (!sats.length) return null;
  const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const sat = median(sats),
    val = median(vals);
  if (sat < 60) return null;
  let hue = (Math.atan2(vy, vx) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.round(x)));
  return {
    kind: "color",
    hue: Math.round(hue),
    hueRange: 20,
    minSat: clamp(sat * 0.55, 50, 200),
    minVal: clamp(val * 0.5, 40, 200),
    sampled: { sat, val },
  };
}

// ── tracker ─────────────────────────────────────────────────────
const PRESET_LABELS = [
  ["green", "Green", "#2FA86A"],
  ["pink", "Pink", "#E0479E"],
  ["blue", "Blue", "#2F6FD0"],
  ["red", "Red", "#CC3054"],
  ["yellow", "Yellow", "#F3C928"],
  ["led", "LED", "#FFFFFF"],
];

export class ColorTipTracker extends IRPenTracker {
  constructor(opts = {}) {
    super(opts);
    this.inputName = "stick"; // calibration says "stick" and dwells like a finger
    this.cameraKind = "webcam";
    this.settings = getTipSettings();
    this._fps = 30;
    this._lastFrameAt = 0;
    this._view = "camera";
  }

  // An ordinary webcam: the one chosen on this wall, else the default camera.
  async _openStream() {
    const base = { width: { ideal: this.camW }, height: { ideal: this.camH } };
    const open = (extra) => navigator.mediaDevices.getUserMedia({ video: { ...base, ...extra }, audio: false });
    if (this.settings.cameraId) {
      try {
        return await open({ deviceId: { exact: this.settings.cameraId } });
      } catch (e) {
        /* that camera is gone: use the default */
      }
    }
    return open({});
  }

  async _afterOpen() {
    if (this.settings.dimCamera) await this._setDim(true, true);
  }

  _detect(data) {
    const t = performance.now();
    if (this._lastFrameAt) {
      const dt = t - this._lastFrameAt;
      if (dt > 5 && dt < 500) this._fps = this._fps * 0.9 + (1000 / dt) * 0.1;
    }
    this._lastFrameAt = t;
    const s = this.settings;
    const stillFrames = s.stillSeconds > 0 ? Math.round(s.stillSeconds * this._fps) : 0;
    return detectTips(data, this.camW, this.camH, { ...s, stillFrames, maxBlobs: this.maxPoints + 2 }, this._scratch);
  }

  _save(patch) {
    Object.assign(this.settings, patch);
    saveTipSettings(patch);
    this._scratch.still && this._scratch.still.fill(0); // a new colour starts fresh
    this._syncPanel();
  }

  usePreset(name) {
    const p = TIP_PRESETS[name];
    if (!p) return;
    this._save({ preset: name, ...p });
    this._toast("Tip: " + (PRESET_LABELS.find((l) => l[0] === name) || [name, name])[1]);
  }

  /** Short exposure, so an LED tip stands out from the projected picture. Best effort. */
  async _setDim(on, quiet) {
    const track = this._stream && this._stream.getVideoTracks()[0];
    const caps = (track && track.getCapabilities && track.getCapabilities()) || {};
    try {
      if (on && caps.exposureMode && caps.exposureMode.includes("manual") && caps.exposureTime) {
        const { min, max } = caps.exposureTime;
        await track.applyConstraints({
          advanced: [{ exposureMode: "manual", exposureTime: min + (max - min) * 0.05 }],
        });
      } else if (on && caps.exposureCompensation) {
        await track.applyConstraints({ advanced: [{ exposureCompensation: caps.exposureCompensation.min }] });
      } else if (!on && caps.exposureMode && caps.exposureMode.includes("continuous")) {
        await track.applyConstraints({ advanced: [{ exposureMode: "continuous" }] });
      } else if (!on && caps.exposureCompensation) {
        await track.applyConstraints({ advanced: [{ exposureCompensation: 0 }] });
      } else if (on) {
        if (!quiet) this._toast("This camera does not let the browser change its exposure");
        return false;
      }
      if (!quiet) this._toast(on ? "Camera dimmed" : "Camera exposure back to automatic");
      return true;
    } catch (e) {
      if (!quiet) this._toast("Could not change the camera exposure");
      return false;
    }
  }

  // ── keys ──────────────────────────────────────────────────────
  _installKeys() {
    if (this._keyHandler) return;
    this._keyHandler = (e) => {
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "D") {
        const on = !this._dbg;
        this._save({ debug: on });
        this._showDebug(on);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const up = e.key === "ArrowUp";
        if (this.settings.kind === "bright") {
          const t = Math.max(150, Math.min(255, this.settings.threshold + (up ? 3 : -3)));
          this._save({ threshold: t });
          this._toast("LED brightness " + t + (up ? "  (less sensitive)" : "  (more sensitive)"));
        } else {
          const r = Math.max(4, Math.min(70, this.settings.hueRange + (up ? -3 : 3)));
          this._save({ hueRange: r });
          this._toast("Colour range ±" + r + "°" + (up ? "  (stricter)" : "  (looser)"));
        }
      } else if (e.key === "C") {
        this._cycleCamera();
      }
    };
    window.addEventListener("keydown", this._keyHandler);
  }

  async _cycleCamera() {
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
      if (devs.length < 2) {
        this._toast("Only one camera found");
        return;
      }
      const cur = (this._stream.getVideoTracks()[0].getSettings() || {}).deviceId;
      const i = devs.findIndex((d) => d.deviceId === cur);
      const next = devs[(i + 1) % devs.length];
      saveTipSettings({ cameraId: next.deviceId });
      this._toast("Switching to: " + (next.label || "next camera"));
      setTimeout(() => location.reload(), 600);
    } catch (e) {
      this._toast("Could not switch camera");
    }
  }

  // ── preview + tuning panel ────────────────────────────────────
  _showDebug(on) {
    if (!on) {
      if (this._dbg) {
        this._dbg.wrap.remove();
        this._dbg = null;
      }
      return;
    }
    if (this._dbg) return;
    const W = 320,
      H = 240;
    const wrap = document.createElement("div");
    wrap.className = "mt-tip-panel";
    wrap.setAttribute("data-no-translate", "");
    wrap.innerHTML = `
<style>
.mt-tip-panel{position:fixed;left:12px;bottom:12px;z-index:2147483602;width:${W + 20}px;background:rgba(61,14,55,.96);color:#fff;
  border-radius:14px;padding:10px;max-height:calc(100vh - 24px);overflow-y:auto;box-shadow:0 10px 32px rgba(0,0,0,.45);font:14px/1.35 Carlito,Calibri,system-ui,sans-serif;pointer-events:auto}
.mt-tip-panel *{box-sizing:border-box}
.mt-tip-panel header{display:flex;align-items:center;justify-content:space-between;margin:0 0 8px;font-weight:700;font-size:16px}
.mt-tip-panel button{font:inherit;color:#3D0E37;background:#F7F1F5;border:0;border-radius:9px;min-height:34px;padding:3px 8px;cursor:pointer}
.mt-tip-panel button[aria-pressed=true]{background:#F3A328;font-weight:700}
.mt-tip-panel canvas{display:block;width:${W}px;height:${H}px;border-radius:8px;cursor:crosshair;background:#000}
.mt-tip-panel .row{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}
.mt-tip-panel .sw{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:middle;border:1px solid #3D0E37}
.mt-tip-panel label{display:grid;grid-template-columns:118px 1fr 40px;align-items:center;gap:6px;margin:4px 0 0;font-size:13px}
.mt-tip-panel label.ck{display:flex;gap:6px}
.mt-tip-panel input[type=range]{width:100%;accent-color:#F3A328}
.mt-tip-panel .hint{font-size:12px;opacity:.85;margin:6px 0 0}
.mt-tip-panel .stat{font:12px/1.4 ui-monospace,monospace;white-space:pre;margin:6px 0 0;color:#ffe6b8}
</style>
<header><span>Colour stick · tuning</span><button type="button" data-act="hide">Hide</button></header>
<canvas width="${W}" height="${H}"></canvas>
<div class="row" data-views>
  <button type="button" data-view="camera">Camera</button>
  <button type="button" data-view="mask">What it sees</button>
  <button type="button" data-act="camera">Next camera</button>
</div>
<p class="hint">Hold the stick in front of the wall and click its tip in the picture to teach the colour, or pick one:</p>
<div class="row" data-presets>${PRESET_LABELS.map(
      ([id, name, c]) =>
        `<button type="button" data-preset="${id}"><span class="sw" style="background:${c}"></span>${name}</button>`,
    ).join("")}</div>
<div data-sliders></div>
<div class="row">
  <label class="ck"><input type="checkbox" data-ck="dimCamera"> Dim the camera (LED)</label>
  <label class="ck"><input type="checkbox" data-ck="mirror"> Mirror</label>
</div>
<div class="stat"></div>
<p class="hint">Shift+D hides this · Shift+↑↓ colour range · Shift+C camera</p>`;
    document.body.appendChild(wrap);
    const cv = wrap.querySelector("canvas");
    const overlay = document.createElement("canvas");
    overlay.width = this.camW / 2;
    overlay.height = this.camH / 2;
    this._dbg = {
      wrap,
      cv,
      ctx: cv.getContext("2d"),
      txt: wrap.querySelector(".stat"),
      W,
      H,
      overlay,
      octx: overlay.getContext("2d"),
      oimg: null,
    };

    wrap.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      e.stopPropagation();
      if (b.dataset.act === "hide") {
        this._save({ debug: false });
        this._showDebug(false);
      } else if (b.dataset.act === "camera") this._cycleCamera();
      else if (b.dataset.view) {
        this._view = b.dataset.view;
        this._syncPanel();
      } else if (b.dataset.preset) this.usePreset(b.dataset.preset);
    });
    wrap.addEventListener("change", async (e) => {
      const k = e.target.dataset.ck;
      if (k === "mirror") this._save({ mirror: e.target.checked });
      if (k === "dimCamera") {
        const ok = await this._setDim(e.target.checked);
        this._save({ dimCamera: e.target.checked && ok });
      }
    });
    cv.addEventListener("click", (e) => {
      e.stopPropagation();
      const r = cv.getBoundingClientRect();
      const cx = Math.round(((e.clientX - r.left) / r.width) * this.camW);
      const cy = Math.round(((e.clientY - r.top) / r.height) * this.camH);
      const R = 4;
      const x0 = Math.max(0, cx - R),
        y0 = Math.max(0, cy - R);
      const patch = this._ctx.getImageData(
        x0,
        y0,
        Math.min(2 * R + 1, this.camW - x0),
        Math.min(2 * R + 1, this.camH - y0),
      );
      const learnt = learnTipColour(patch.data);
      if (!learnt) {
        this._toast("That spot has almost no colour. Click right on the tip (or choose LED).");
        return;
      }
      const { sampled, ...set } = learnt;
      this._save({ preset: "custom", ...set });
      this._toast(`Learnt the tip colour: hue ${set.hue}°, strength ${sampled.sat}, brightness ${sampled.val}`);
    });
    ["mousedown", "pointerdown", "pointerup"].forEach((t) => wrap.addEventListener(t, (e) => e.stopPropagation()));
    this._syncPanel();
  }

  _syncPanel() {
    if (!this._dbg) return;
    const { wrap } = this._dbg;
    const s = this.settings;
    wrap
      .querySelectorAll("[data-view]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === this._view)));
    wrap
      .querySelectorAll("[data-preset]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.preset === s.preset)));
    wrap.querySelectorAll("[data-ck]").forEach((c) => (c.checked = !!s[c.dataset.ck]));
    const sliders =
      s.kind === "bright"
        ? [["threshold", "LED brightness", 150, 255, 1]]
        : [
            ["hue", "Colour (hue °)", 0, 359, 1],
            ["hueRange", "Colour range ±", 4, 70, 1],
            ["minSat", "Colour strength", 20, 250, 5],
            ["minVal", "Brightness", 20, 250, 5],
          ];
    sliders.push(["minArea", "Smallest tip (px)", 2, 200, 1], ["stillSeconds", "Ignore still after (s)", 0, 15, 1]);
    const box = wrap.querySelector("[data-sliders]");
    const sig = sliders.map((x) => x[0]).join();
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      box.innerHTML = sliders
        .map(
          ([k, name, lo, hi, st]) =>
            `<label>${name}<input type="range" min="${lo}" max="${hi}" step="${st}" data-k="${k}"><output></output></label>`,
        )
        .join("");
      box.querySelectorAll("input").forEach((inp) =>
        inp.addEventListener("input", () => {
          this._save({ [inp.dataset.k]: +inp.value });
        }),
      );
    }
    box.querySelectorAll("input").forEach((inp) => {
      if (document.activeElement !== inp) inp.value = s[inp.dataset.k];
      inp.nextElementSibling.textContent = s[inp.dataset.k];
    });
  }

  _drawDebug() {
    const d = this._dbg;
    const { ctx, W, H } = d;
    const r = this._lastResult || {};
    if (this._view === "mask" && r.mask) {
      // darkened camera, the matching colour in white, still (ignored) colour in grey
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 0.35;
      ctx.drawImage(this._canvas, 0, 0, W, H);
      ctx.globalAlpha = 1;
      const ow = d.overlay.width,
        oh = d.overlay.height;
      if (!d.oimg) d.oimg = d.octx.createImageData(ow, oh);
      const o = d.oimg.data,
        m = r.mask,
        cw = this.camW;
      for (let y = 0, q = 0; y < oh; y++)
        for (let x = 0; x < ow; x++, q += 4) {
          const v = m[y * 2 * cw + x * 2] | m[y * 2 * cw + x * 2 + 1] | m[(y * 2 + 1) * cw + x * 2];
          const a = v & 1 ? 255 : v & 2 ? 140 : 0;
          o[q] = o[q + 1] = o[q + 2] = v & 1 ? 255 : 150;
          o[q + 3] = a;
        }
      d.octx.putImageData(d.oimg, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(d.overlay, 0, 0, W, H);
      ctx.imageSmoothingEnabled = true;
    } else {
      ctx.drawImage(this._canvas, 0, 0, W, H);
    }
    const sx = W / this.camW,
      sy = H / this.camH;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#F3A328";
    this.fingers.forEach((f) => {
      const x = this.settings.mirror ? this.camW - f.x : f.x;
      ctx.beginPath();
      ctx.arc(x * sx, f.y * sy, 13, 0, Math.PI * 2);
      ctx.stroke();
    });
    const s = this.settings;
    d.txt.textContent =
      (this.cameraLabel || "camera").slice(0, 44) +
      "\n" +
      (s.kind === "bright"
        ? `LED ≥ ${s.threshold}`
        : `${s.preset} hue ${s.hue}±${s.hueRange}° sat≥${s.minSat} val≥${s.minVal}`) +
      `\nmatch ${r.matched ?? 0}px  still ${r.ignored ?? 0}px  tips ${this.fingers.length}  ${Math.round(this._fps)} fps` +
      (r.rejected && r.rejected.length ? `\nskipped patches (px): ${r.rejected.slice(0, 5).join(", ")}` : "");
  }
}
