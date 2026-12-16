// MagicTouch input: the one place where the camera becomes taps and drags.
//
// Every activity page calls startInput() once. Activities never read the camera,
// the calibration or the tracker themselves: they listen to ordinary pointer and
// click events, so the same code works with the IR pen, a hand, a mouse or a touch
// screen.
//
//   IR pen  the pen tip lights up only while it is pressed on the wall, so a lit tip
//           is a press: pointerdown, pointermove while it moves, pointerup when it
//           lifts, and a click when it lifts close to where it went down.
//   Hand    a fingertip hovers (pointermove with no button) and a tap is made by
//           holding still for DWELL_MS (pointerdown, pointerup, click).
//   Stick   a stick with a coloured or LED tip, seen by an ordinary webcam
//           (color-tip-tracker.js): it hovers and taps exactly like a hand.
//   Mouse   nothing to do: the browser's own events are used.
//
// Games that follow several pens or both hands at once also call onPoints(), which
// hands them every point the camera sees on each frame, in screen pixels.
//
// A page that shows another activity page inside itself (the MagicTeacher lesson screen) marks
// that frame <iframe data-mt-input="forward">: this page keeps the one camera tracker and sends
// taps inside the frame to the element under the pen there, in the frame's own coordinates, and
// the page in the frame starts no tracker of its own.
import { mapPoint } from "./auto-calibration.js";
import { calStorageKey, createTracker, getInputMode } from "./config.js";

const CAM_W = 640;
const CAM_H = 480;
const PEN_DOWN_FRAMES = 2; // a lit tip must be seen this many frames in a row to count as a press
const PEN_UP_FRAMES = 6; // and missed this many in a row to count as lifted (pens flicker)
const CLICK_MOVE_PX = 40; // a press that moves less than this before lifting is also a click
const DWELL_MS = 700; // hand and stick modes: hold still this long to tap
const DWELL_RADIUS = 0.04; // ... within this share of the screen width
const EDGE = 0.15; // points this far outside the screen are held at its edge (so corners can be reached)
const POINTER_ID = 7;

let mode = "mouse";
let tracker = null;
let homography = null;
let cursor = null;
let started = false;
let run = 0; // bumped by every start and stop, so an old camera loop knows to end
let keysInstalled = false;
let paused = false;
let largeSpot = false;
let normalMaxArea = 2500;
const LARGE_SPOT_AREA = 80000;
const pointListeners = new Set();

/** The active input device: "irpen", "hand", "stick" or "mouse". */
export function inputMode() {
  return mode;
}

/** Calls fn(points, mode) on every camera frame; points = [{x, y}] in screen pixels. Returns an unsubscribe function. */
export function onPoints(fn) {
  pointListeners.add(fn);
  return () => pointListeners.delete(fn);
}

/** Stops turning camera points into events (for example while a video plays); the cursor still shows. */
export function pauseInput(value) {
  paused = !!value;
}

/**
 * Torch activities: let the IR camera follow a large bright spot (a torch beam), not only
 * a small pen tip. Turn it off again when the activity ends.
 */
export function setLargeSpot(on) {
  largeSpot = !!on;
  if (tracker && tracker.settings) tracker.settings.maxArea = largeSpot ? LARGE_SPOT_AREA : normalMaxArea;
}

/** Asks the wall to run the 9-dot calibration (the launcher does it), or opens it directly. */
export function requestCalibration() {
  try {
    localStorage.removeItem(calStorageKey());
  } catch {
    /* storage blocked */
  }
  if (window.parent !== window) {
    window.parent.postMessage({ type: "mt-calibrate" }, location.origin);
  } else {
    location.href = "/calibrate/?return=" + encodeURIComponent(location.pathname + location.search);
  }
}

/**
 * Starts the camera input for this page. Safe to call more than once.
 * @param {object} [options]
 * @param {number} [options.maxPoints=1] how many pens or hands to follow at once
 * @returns {Promise<string>} the input mode in use
 */
export async function startInput({ maxPoints = 1 } = {}) {
  if (started) return mode;
  started = true;
  const myRun = ++run;
  if (forwardedHere()) return "mouse"; // the page around this frame turns the pen into events here
  mode = getInputMode();
  document.documentElement.dataset.input = mode;
  if (!keysInstalled) {
    keysInstalled = true;
    installKeys();
    window.addEventListener("storage", (e) => {
      if (e.key === calStorageKey()) homography = loadHomography();
    });
    window.addEventListener("pagehide", releaseTracker);
  }
  if (mode === "mouse") return mode;

  homography = loadHomography();
  if (!cursor) cursor = createCursor();
  if (!homography) showNotice("This wall is not calibrated yet.", "Calibrate now", requestCalibration);

  let t;
  try {
    t = await createTracker({ camW: CAM_W, camH: CAM_H, maxHands: maxPoints });
    await t.init(() => {});
  } catch (e) {
    if (myRun === run)
      showNotice("The camera did not start, so use the mouse or touch screen. " + ((e && e.message) || ""));
    return mode;
  }
  if (myRun !== run) {
    // stopInput() was called while the camera was starting
    try {
      t.release();
    } catch {
      /* already released */
    }
    return mode;
  }
  tracker = t;
  if (tracker.settings) normalMaxArea = tracker.settings.maxArea;
  setLargeSpot(largeSpot);
  requestAnimationFrame(() => frame(myRun));
  return mode;
}

/**
 * Stops the camera input and frees the camera, so another page (an activity or the calibration in the
 * wall's frame) can use it. startInput() starts it again, reading the input mode and calibration afresh.
 */
export function stopInput() {
  if (!started) return;
  started = false;
  run++;
  releaseTracker();
  tracker = null;
  if (cursor) cursor.hide();
  pen.down = false;
  pen.seen = pen.miss = 0;
  dwell.anchor = null;
}

function releaseTracker() {
  try {
    if (tracker) tracker.release();
  } catch {
    /* already released */
  }
}

function loadHomography() {
  try {
    const saved = JSON.parse(localStorage.getItem(calStorageKey()) || "null");
    // { homography, correction }: the correction grid comes from the automatic calibration
    return saved && saved.screen && saved.homography
      ? { homography: saved.homography, correction: saved.correction }
      : null;
  } catch {
    return null;
  }
}

function toScreen(camX, camY) {
  if (!homography || camX < 0) return null;
  const p = mapPoint(homography, [camX, camY]);
  if (!p || p[0] < -EDGE || p[0] > 1 + EDGE || p[1] < -EDGE || p[1] > 1 + EDGE) return null;
  const clamp = (v, max) => Math.max(0, Math.min(max - 1, v));
  return { x: clamp(p[0] * innerWidth, innerWidth), y: clamp(p[1] * innerHeight, innerHeight) };
}

function frame(myRun) {
  if (myRun !== run || !tracker) return; // stopped, or started again with a new loop
  tracker.update();
  const points = (tracker.fingers || []).map((f) => toScreen(f.x, f.y)).filter(Boolean);
  pointListeners.forEach((fn) => fn(points, mode));
  if (mode === "irpen") penSample(points[0] || null);
  else handSample(toScreen(tracker.finger_x, tracker.finger_y));
  requestAnimationFrame(() => frame(myRun));
}

// ── events ──────────────────────────────────────────────────────
/** True when this page sits in a same-origin frame whose parent forwards the pen into it. */
function forwardedHere() {
  try {
    const f = window.frameElement;
    return !!(f && f.dataset && f.dataset.mtInput === "forward");
  } catch {
    return false;
  }
}
function targetAt(x, y) {
  let doc = document;
  for (let depth = 0; depth < 4; depth++) {
    const el = doc.elementFromPoint(x, y);
    if (!el || el === doc.documentElement) return doc.body;
    let inner = null;
    if (el.tagName === "IFRAME" && el.dataset.mtInput === "forward") {
      try {
        inner = el.contentDocument;
      } catch {
        inner = null; // another origin: the frame itself gets the event
      }
    }
    if (!inner || !inner.body) return el;
    const r = el.getBoundingClientRect();
    x -= r.left + el.clientLeft;
    y -= r.top + el.clientTop;
    doc = inner;
  }
  return doc.body;
}
/** Screen point (x, y) in the coordinates of el's own window (el may be in a forwarded frame). */
function localPoint(el, x, y) {
  let w = el.ownerDocument.defaultView;
  while (w && w !== window && w.frameElement) {
    const f = w.frameElement;
    const r = f.getBoundingClientRect();
    x -= r.left + f.clientLeft;
    y -= r.top + f.clientTop;
    w = w.parent;
  }
  return { x, y, view: el.ownerDocument.defaultView || window };
}

// Fires a pointer event and, like a real browser, the matching mouse event after it,
// so code that listens to either works.
const MOUSE_FOR = { pointerdown: "mousedown", pointermove: "mousemove", pointerup: "mouseup" };
function fire(type, el, x, y, pressed) {
  if (!el || paused) return;
  const at = localPoint(el, x, y);
  const init = {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: at.x,
    clientY: at.y,
    pointerId: POINTER_ID,
    pointerType: mode === "irpen" ? "pen" : "touch",
    isPrimary: true,
    button: type === "pointermove" ? -1 : 0,
    buttons: pressed ? 1 : 0,
    view: at.view,
  };
  if (type === "click") {
    // browsers send click as a PointerEvent too, so pointerType says pen or touch
    el.dispatchEvent(new PointerEvent("click", { ...init, button: 0 }));
    return;
  }
  el.dispatchEvent(new PointerEvent(type, init));
  if (MOUSE_FOR[type]) el.dispatchEvent(new MouseEvent(MOUSE_FOR[type], { ...init, button: Math.max(0, init.button) }));
}

// IR pen: press, move, lift.
const pen = { down: false, seen: 0, miss: 0, el: null, start: null, last: null };
function penSample(p) {
  if (p) {
    pen.miss = 0;
    pen.seen++;
    if (!pen.down && pen.seen >= PEN_DOWN_FRAMES) {
      pen.down = true;
      pen.start = pen.last = p;
      pen.el = targetAt(p.x, p.y);
      fire("pointerdown", pen.el, p.x, p.y, true);
      cursor.pulse(p);
    } else if (pen.down) {
      pen.last = p;
      fire("pointermove", targetAt(p.x, p.y) || pen.el, p.x, p.y, true);
    }
    cursor.show(p, pen.down);
    return;
  }
  if (++pen.miss >= PEN_UP_FRAMES) pen.seen = 0;
  if (pen.down && pen.miss >= PEN_UP_FRAMES) {
    const l = pen.last;
    const el = targetAt(l.x, l.y) || pen.el;
    fire("pointerup", el, l.x, l.y, false);
    if (Math.hypot(l.x - pen.start.x, l.y - pen.start.y) < CLICK_MOVE_PX) fire("click", el, l.x, l.y, false);
    pen.down = false;
    pen.el = null;
  }
  if (!pen.down) cursor.hide();
}

// Hand and stick: hover, and hold still to tap.
const dwell = { anchor: null, since: 0, fired: false };
function handSample(p) {
  if (!p) {
    dwell.anchor = null;
    cursor.hide();
    return;
  }
  const el = targetAt(p.x, p.y);
  fire("pointermove", el, p.x, p.y, false);
  const now = performance.now();
  if (!dwell.anchor || Math.hypot(p.x - dwell.anchor.x, p.y - dwell.anchor.y) > DWELL_RADIUS * innerWidth) {
    dwell.anchor = p;
    dwell.since = now;
    dwell.fired = false;
  }
  const progress = dwell.fired ? 0 : Math.min(1, (now - dwell.since) / DWELL_MS);
  cursor.show(p, false, progress);
  if (!dwell.fired && progress >= 1) {
    dwell.fired = true;
    const a = dwell.anchor;
    const target = targetAt(a.x, a.y);
    fire("pointerdown", target, a.x, a.y, true);
    fire("pointerup", target, a.x, a.y, false);
    fire("click", target, a.x, a.y, false);
    cursor.pulse(a);
  }
}

// ── cursor, notices, keys ───────────────────────────────────────
function createCursor() {
  const style = document.createElement("style");
  style.textContent = `
.mt-cursor{position:fixed;left:0;top:0;width:44px;height:44px;margin:-22px 0 0 -22px;pointer-events:none;z-index:2147483600;display:none}
.mt-cursor svg{width:100%;height:100%;overflow:visible}
.mt-cursor .dot{fill:rgba(243,163,40,.55);stroke:#F3A328;stroke-width:3}
.mt-cursor.down .dot{fill:rgba(204,48,84,.6);stroke:#CC3054}
.mt-cursor .ring{fill:none;stroke:#631654;stroke-width:4;stroke-linecap:round}
.mt-pulse{position:fixed;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:3px solid #F3A328;pointer-events:none;
  z-index:2147483599;animation:mt-pulse .4s ease-out forwards}
@keyframes mt-pulse{to{transform:scale(2.6);opacity:0}}
.mt-notice{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483601;display:flex;gap:14px;align-items:center;
  background:#3D0E37;color:#fff;font:600 17px var(--mt-body,Carlito,Calibri,"Noto Sans Telugu","Noto Sans Devanagari","Noto Nastaliq Urdu",sans-serif);padding:12px 18px;border-radius:14px;
  box-shadow:0 8px 28px rgba(36,36,48,.35)}
.mt-notice button{font:inherit;background:#F3A328;color:#3D0E37;border:0;border-radius:10px;padding:8px 14px;cursor:pointer}`;
  document.head.appendChild(style);
  const el = document.createElement("div");
  el.className = "mt-cursor";
  el.innerHTML =
    '<svg viewBox="0 0 44 44"><circle class="dot" cx="22" cy="22" r="12"/>' +
    '<circle class="ring" cx="22" cy="22" r="19" transform="rotate(-90 22 22)" stroke-dasharray="119.4" stroke-dashoffset="119.4"/></svg>';
  document.body.appendChild(el);
  const ring = el.querySelector(".ring");
  // The camera gives a new point 15-30 times a second; the cursor glides to it every screen frame
  // (60 a second), so it moves smoothly instead of hopping. Reduced motion: no glide.
  const GLIDE_MS = 35;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let shown = false,
    tx = 0,
    ty = 0,
    cx = 0,
    cy = 0,
    last = 0,
    raf = 0;
  const draw = () => {
    el.style.transform = `translate(${cx}px, ${cy}px)`;
  };
  const glide = (t) => {
    raf = 0;
    if (!shown) return;
    const k = 1 - Math.exp(-Math.max(0, Math.min(64, t - last)) / GLIDE_MS);
    last = t;
    cx += (tx - cx) * k;
    cy += (ty - cy) * k;
    draw();
    if (Math.abs(tx - cx) > 0.3 || Math.abs(ty - cy) > 0.3) raf = requestAnimationFrame(glide);
  };
  return {
    show(p, down, progress = 0) {
      el.style.display = "block";
      tx = p.x;
      ty = p.y;
      // first sight, or a jump across the screen: go straight there
      if (!shown || still || Math.hypot(tx - cx, ty - cy) > 400) {
        cx = tx;
        cy = ty;
        draw();
      } else if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(glide);
      }
      shown = true;
      el.classList.toggle("down", !!down);
      ring.style.strokeDashoffset = String(119.4 * (1 - progress));
    },
    hide() {
      shown = false;
      el.style.display = "none";
    },
    pulse(p) {
      const r = document.createElement("div");
      r.className = "mt-pulse";
      r.style.left = p.x + "px";
      r.style.top = p.y + "px";
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 450);
    },
  };
}

function showNotice(text, action, onAction) {
  const box = document.createElement("div");
  box.className = "mt-notice";
  box.setAttribute("role", "status");
  box.textContent = text;
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action;
    b.addEventListener("click", onAction);
    box.appendChild(b);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 12000);
}

function installKeys() {
  window.addEventListener("keydown", (e) => {
    // Hand mode: Shift+D shows how fast the camera runs (the IR pen and stick have their own Shift+D panel)
    if (e.shiftKey && e.key === "D" && mode === "hand" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      toggleStats();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (
      (e.key === "r" || e.key === "R") &&
      mode !== "mouse" &&
      !/INPUT|TEXTAREA/.test(document.activeElement.tagName)
    ) {
      requestCalibration();
    }
  });
}

let statsBox = null;
function toggleStats() {
  if (statsBox) {
    clearInterval(statsBox._timer);
    statsBox.remove();
    statsBox = null;
    return;
  }
  statsBox = document.createElement("div");
  statsBox.setAttribute("data-no-translate", "");
  statsBox.style.cssText =
    "position:fixed;left:12px;top:12px;z-index:2147483601;background:rgba(61,14,55,.92);color:#fff;" +
    "font:600 16px/1.5 Carlito,Calibri,sans-serif;padding:10px 14px;border-radius:12px;white-space:pre;pointer-events:none";
  let cal = {};
  try {
    cal = JSON.parse(localStorage.getItem(calStorageKey()) || "{}") || {};
  } catch {
    /* ignore */
  }
  const calLine = cal.auto
    ? `calibration: automatic, ${cal.pairs ? cal.pairs.length : "?"} points, ±${Math.round((cal.error || 0) * innerWidth)} px`
    : cal.homography
      ? `calibration: by hand, ${cal.pairs ? cal.pairs.length : "?"} points`
      : "calibration: none";
  const draw = () => {
    const t = tracker || {};
    statsBox.textContent =
      `hand camera: ${t.fps ? Math.round(t.fps) : "-"} frames/s   (aim: 25 or more)\n` +
      `hand model: ${t.detectMs ? Math.round(t.detectMs) : "-"} ms a frame\n` +
      `${calLine}\nShift+D hides this`;
  };
  draw();
  statsBox._timer = setInterval(draw, 500);
  document.body.appendChild(statsBox);
}
