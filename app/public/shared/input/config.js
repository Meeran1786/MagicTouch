// ═══════════════════════════════════════════════════════════════
//  shared/input/config.js — which pointing device the wall uses.
//
//    "irpen"           → IR pen seen by an IR webcam (ir-pen-tracker.js)
//    "hand"            → original MediaPipe fingertip tracking
//    "stick"           → a stick with a coloured tip (foam ball, tape) or a small LED,
//                        seen by an ordinary webcam (color-tip-tracker.js); hold still to tap.
//                        ?input=colortip, ?input=tip and ?input=led mean the same;
//                        ?tip=green|pink|blue|red|yellow|led picks the tip preset.
//    "mouse" (default) → no camera: mouse, touch screen or interactive panel
//                        (input/pointer.js then leaves the browser's own events alone)
//
//  Switch any time by opening the wall once with  ?input=hand  or
//  ?input=irpen  (also works on the launcher page — the choice is
//  remembered in localStorage and shared by every app, including the
//  ones running inside the launcher's iframe).
//
//  Each camera mode keeps its OWN calibration, because a calibration is
//  specific to the camera + device it was captured with.
// ═══════════════════════════════════════════════════════════════
const MODE_KEY = "wallInputMode";
const IR_SETTINGS_KEY = "wallIrPenSettings";
const TIP_SETTINGS_KEY = "wallTipSettings";
const MODES = ["hand", "irpen", "stick", "mouse"];
const MODE_ALIASES = {
  colortip: "stick",
  colourtip: "stick",
  tip: "stick",
  color: "stick",
  colour: "stick",
  led: "stick",
};

// Colour-tip stick presets. Hue in degrees (0-360), saturation and brightness 0-255.
// "bright" finds a small spot brighter than everything round it (an LED tip).
export const TIP_PRESETS = {
  green: { kind: "color", hue: 95, hueRange: 32, minSat: 90, minVal: 70 }, // fluorescent green / lime
  pink: { kind: "color", hue: 330, hueRange: 22, minSat: 100, minVal: 110 }, // neon pink
  blue: { kind: "color", hue: 212, hueRange: 24, minSat: 110, minVal: 60 },
  red: { kind: "color", hue: 356, hueRange: 14, minSat: 140, minVal: 90 },
  yellow: { kind: "color", hue: 55, hueRange: 14, minSat: 120, minVal: 130 },
  led: { kind: "bright", threshold: 245 },
};

export const TIP_DEFAULTS = {
  preset: "green",
  ...TIP_PRESETS.green,
  threshold: 245, // "bright" kind: brightness a pixel must reach
  minArea: 12, // px in the 640x480 camera picture: smaller is noise
  maxArea: 3000, // px: bigger is part of the projected picture, a shirt or a poster
  stillSeconds: 5, // colour that has not moved for this long is part of the room (0 = off)
  mirror: false,
  cameraId: "", // "" = the default camera (an ordinary webcam)
  dimCamera: false, // try a short exposure (helps an LED tip stand out)
  debug: false, // live camera preview with the tuning panel
};

export const IR_DEFAULTS = {
  threshold: 220, // pixel brightness (0-255) a pen dot must reach
  minThreshold: 150, // never go below this, even for a dim pen
  minArea: 3, // px — ignore single hot pixels (core + halo)
  maxArea: 2500, // px — ignore lamps / windows / big bright areas
  mirror: false, // true = flip x like a selfie view
  cameraId: "", // "" = auto (prefers a camera named "IR"/"infrared")
  debug: false, // live camera preview with detected dot
};

function readParam(name) {
  const wins = [window];
  try {
    if (window.top && window.top !== window) wins.push(window.top);
  } catch (e) {
    /* cross-origin */
  }
  for (const w of wins) {
    try {
      const v = new URLSearchParams(w.location.search).get(name);
      if (v) return v;
    } catch (e) {
      /* ignore */
    }
  }
  return null;
}

/** Removes ?name= from this page's address (and the top page's, when it is ours) without reloading. */
function dropParam(name) {
  const wins = [window];
  try {
    if (window.top && window.top !== window) wins.push(window.top);
  } catch (e) {
    /* cross-origin */
  }
  for (const w of wins) {
    try {
      const url = new URL(w.location.href);
      if (!url.searchParams.has(name)) continue;
      url.searchParams.delete(name);
      w.history.replaceState(w.history.state, "", url.pathname + url.search + url.hash);
    } catch (e) {
      /* cross-origin or no history */
    }
  }
}

export function getInputMode() {
  try {
    const raw = (readParam("input") || "").toLowerCase();
    const p = MODE_ALIASES[raw] || raw;
    if (MODES.includes(p)) {
      localStorage.setItem(MODE_KEY, p);
      if (raw === "led") saveTipSettings({ preset: "led", ...TIP_PRESETS.led });
      // The choice is saved now. Take ?input= out of the address bar, so a reload does not undo a
      // later change in Wall settings by switching back to the mode in the old link.
      dropParam("input");
      return p;
    }
    const saved = localStorage.getItem(MODE_KEY);
    if (MODES.includes(saved)) return saved;
  } catch (e) {
    /* ignore */
  }
  return "mouse";
}

/** localStorage key for the camera→screen calibration of the active device. */
export function calStorageKey() {
  const m = getInputMode();
  return m === "hand"
    ? "wallSharedCalibration"
    : m === "mouse"
      ? "wallSharedCalibrationMouse"
      : m === "stick"
        ? "wallSharedCalibrationStick"
        : "wallSharedCalibrationIR";
}

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") || {};
  } catch (e) {
    return {};
  }
}

/** Colour-tip settings: defaults, then what was tuned on this wall, then ?tip= / ?tipdebug=. */
export function getTipSettings() {
  const tip = (readParam("tip") || "").toLowerCase();
  if (TIP_PRESETS[tip]) {
    saveTipSettings({ preset: tip, ...TIP_PRESETS[tip] });
    dropParam("tip"); // saved: a reload must not undo colour tuning done later (Shift+D)
  }
  const s = { ...TIP_DEFAULTS, ...readJson(TIP_SETTINGS_KEY) };
  const dbg = readParam("tipdebug");
  if (dbg !== null) s.debug = dbg === "1" || dbg === "true";
  const mirror = readParam("mirror");
  if (mirror !== null) s.mirror = mirror === "1" || mirror === "true";
  return s;
}

export function saveTipSettings(patch) {
  try {
    localStorage.setItem(TIP_SETTINGS_KEY, JSON.stringify({ ...readJson(TIP_SETTINGS_KEY), ...patch }));
  } catch (e) {
    /* ignore */
  }
}

export function getIrSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(IR_SETTINGS_KEY) || "{}") || {};
  } catch (e) {
    /* ignore */
  }
  const s = { ...IR_DEFAULTS, ...saved };
  const mirror = readParam("mirror");
  if (mirror !== null) s.mirror = mirror === "1" || mirror === "true";
  return s;
}

export function saveIrSettings(patch) {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(IR_SETTINGS_KEY) || "{}") || {};
  } catch (e) {
    /* ignore */
  }
  try {
    localStorage.setItem(IR_SETTINGS_KEY, JSON.stringify({ ...saved, ...patch }));
  } catch (e) {
    /* ignore */
  }
}

/**
 * Builds the tracker for the active mode. Every tracker exposes the same contract:
 * init(statusCb), update(), release(), finger_x, finger_y, finger_conf (camera pixels,
 * camW x camH) and fingers[] (every point seen this frame). Imports are dynamic so
 * IR pen mode never downloads MediaPipe.
 */
export async function createTracker({ camW = 640, camH = 480, maxHands = 1 } = {}) {
  // A test or a recorded demo can stand in for the camera with an object that keeps the
  // same contract (tests/browser/input.cjs does this).
  if (window.MAGICTOUCH_FAKE_TRACKER) return window.MAGICTOUCH_FAKE_TRACKER;
  if (getInputMode() === "hand") {
    const { HandTracker } = await import("./hand-tracker.js");
    return new HandTracker({ camW, camH, maxHands });
  }
  if (getInputMode() === "stick") {
    const { ColorTipTracker } = await import("./color-tip-tracker.js");
    return new ColorTipTracker({ camW, camH, maxHands });
  }
  const { IRPenTracker } = await import("./ir-pen-tracker.js");
  return new IRPenTracker({ camW, camH, maxHands });
}
