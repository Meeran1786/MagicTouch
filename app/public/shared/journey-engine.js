// MagicTouch Guided Journey Engine: step-by-step visual storytelling on a map or diagram, for every
// subject (a river from source to sea, a ruler's forts, blood through the heart, a light ray through
// a lens, a geometric construction). One shared module; the guided-journey template
// (engine/templates/guided-journey.js) and any future page build on it.
//
//   import { Journey } from "/shared/journey-engine.js";      (also window.MagicJourney)
//   const j = Journey.create(stageEl, { base, onStep, onEnd, onPin });
//   await j.load(journey, baseMap);  j.play(); j.pause(); j.seek(i); j.replay(); j.speed(1.6);
//   j.layer("dams", false); j.stop();
//
// The picture (CLAUDE.md §3, §5, §11):
//   base map      an offline .webp/.png/.jpg (`baseMap.src`) or crisp layered SVG (`baseMap.svg`), drawn
//                 at the stage's aspect ratio; with neither, a soft Studio drawing grid.
//   camera        the world (base + ink) moves only by `transform` (translate + scale), so pan and zoom
//                 run on the GPU; the camera eases between steps with a smooth in-out curve.
//   paths         glowing vector paths (`stroke-dashoffset` draw) plus flowing beads on a canvas
//                 (≤ 40, 16 with MAGICTOUCH_LOW_SPEC, still with prefers-reduced-motion).
//   regions       shaded areas (kingdoms, basins, organ zones, geometric areas) that flood in.
//   pins          IR-pen buttons (≥ 56 px) that stay the same size at every zoom; their labels never
//                 overlap (lower-priority labels go quiet), and they can be tapped to hear their story.
//
// Coordinates: with `baseMap.geo: { west, east, south, north }` every point is [lat, lon] and every
// pin or camera is { lat, lon }; otherwise points are [x, y] in % of the base map and pins/cameras
// are { x, y } in %. Camera zoom 1 shows the whole base map.
//
// Playback: each step flies the camera, then draws its path and region while the narration plays
// (MagicAudio, the Frozen Audio Standard); the next step starts when the drawing is done AND the
// voice has finished (or, muted, after a reading pause). Slow / Normal / Fast scale every duration.
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";

import { SPEEDS, KINDS, aspectOf, toPct, smoothD, cameraTransform, textIn, problems } from "/shared/journey-schema.js";
export { SPEEDS, KINDS, aspectOf, toPct, smoothD, cameraTransform, textIn, problems };
const LANG_KEYS = ["en", "hi", "te", "ur"];
function f(v) {
  return String(Math.round(v * 10) / 10);
}

// ─── pin glyphs: small layered icons drawn in code (24 × 24) ───────────────────────────────────
const GLYPH = {
  city: '<circle cx="12" cy="12" r="5" fill="currentColor"/>',
  point: '<circle cx="12" cy="12" r="4" fill="currentColor"/>',
  source:
    '<path d="M12 3c3.5 4.6 6 7.8 6 11a6 6 0 0 1-12 0c0-3.2 2.5-6.4 6-11z" fill="currentColor"/><path d="M9.5 14.5a2.6 2.6 0 0 0 2.5 2.4" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
  mouth:
    '<path d="M3 10q3-3 6 0t6 0 6 0M3 15q3-3 6 0t6 0 6 0" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
  dam: '<path d="M4 6h16l-3 13H7z" fill="currentColor"/><path d="M8 10h8M8.6 14h6.8" stroke="#fff" stroke-width="1.5"/>',
  bridge:
    '<path d="M2 15h20M4 15v4M20 15v4M12 15v4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M3 15q9-11 18 0" stroke="currentColor" stroke-width="2.2" fill="none"/>',
  fort: '<path d="M4 20V9h3V6h2v3h2V6h2v3h2V6h2v3h3v11z" fill="currentColor"/><path d="M10.5 20v-4a1.5 1.5 0 0 1 3 0v4" fill="#fff"/>',
  temple:
    '<path d="M12 2l3 6H9zM7 9h10v2H7zM8 11h8v9H8z" fill="currentColor"/><path d="M11 20v-4h2v4" fill="#fff"/><path d="M12 0v3" stroke="currentColor" stroke-width="1.5"/>',
  confluence:
    '<path d="M4 4q5 6 8 9M20 4q-5 6-8 9M12 13v8" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round"/>',
  battle:
    '<path d="M5 4l14 14M19 4L5 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M4 16l4 4M20 16l-4 4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  crown:
    '<path d="M3 18l1.5-10 4.5 4 3-7 3 7 4.5-4L21 18z" fill="currentColor"/><path d="M4 20h16" stroke="currentColor" stroke-width="2"/>',
  organ: '<path d="M12 20s-8-5-8-10.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 8 3.5C20 15 12 20 12 20z" fill="currentColor"/>',
  valve:
    '<path d="M4 6l8 7 8-7M4 13l8 7 8-7" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linejoin="round"/>',
  lab: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" stroke="currentColor" stroke-width="2" fill="none"/><path d="M7 16h10l1.5 3H5.5z" fill="currentColor"/>',
  star: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z" fill="currentColor"/>',
};

// ─── the player ─────────────────────────────────────────────────────────────────────────────────
function create(host, opt) {
  opt = opt || {};
  const low = ME.lowSpec();
  const reduce = () => ME.calm();
  const SVGNS = "http://www.w3.org/2000/svg";

  host.classList.add("jr-stage");
  const view = el("div", "jr-view", host); // clips the world
  const world = el("div", "jr-world", view);
  const base = el("div", "jr-base", world);
  const ink = document.createElementNS(SVGNS, "svg");
  ink.setAttribute("class", "jr-ink");
  world.appendChild(ink);
  const gRegions = svg("g", { class: "jr-regions" }, ink);
  const gPaths = svg("g", { class: "jr-paths" }, ink);
  const flow = el("canvas", "jr-flow", view);
  const fc = flow.getContext("2d");
  const pinsEl = el("div", "jr-pins", view);
  const note = el("div", "jr-note", host);
  const north = el("div", "jr-north", host);
  north.innerHTML =
    '<svg viewBox="0 0 40 52" aria-hidden="true"><path d="M20 4l10 30-10-7-10 7z" fill="#631654"/><path d="M20 4l10 30-10-7z" fill="#CC3054"/><text x="20" y="50" text-anchor="middle">N</text></svg>';

  let W = 0,
    H = 0,
    w0 = 0,
    h0 = 0,
    dpr = 1,
    aspect = 1.6,
    geo = null,
    U = 1000,
    V = 625;
  let journey = null,
    steps = [],
    built = []; // per step: { path, glow, len, region, pins: [] }
  let i = -1,
    playing = false,
    speedK = 1,
    dead = false;
  // camera: from → to over dur seconds
  const cam = { x: 50, y: 50, zoom: 1 };
  let camFrom = null,
    camTo = null,
    camT = 0,
    camDur = 1;
  // the step in progress
  let drawP = 0,
    drawDur = 3,
    phase = "idle", // idle | fly | draw | hold | end
    holdLeft = 0,
    voiceDone = true,
    voiceTok = 0,
    lastK = -1,
    settled = false,
    settleT = 0;
  const layersOff = new Set();
  let beads = [];
  let lang = "en";

  // ── sizing ──
  function size() {
    const r = view.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = r.width;
    H = r.height;
    const s = Math.min(W / aspect, H);
    w0 = s * aspect;
    h0 = s;
    // fill the stage a little more than "contain" when the aspect is close, so there is no thin band
    if (W / H > aspect && W / H < aspect * 1.12) {
      w0 = W;
      h0 = W / aspect;
    } else if (W / H < aspect && W / H > aspect / 1.12) {
      h0 = H;
      w0 = H * aspect;
    }
    world.style.width = w0 + "px";
    world.style.height = h0 + "px";
    dpr = low ? 1 : Math.min(2, window.devicePixelRatio || 1);
    flow.width = Math.round(W * dpr);
    flow.height = Math.round(H * dpr);
    lastK = -1;
    settled = false;
    apply();
  }
  const ro = window.ResizeObserver ? new ResizeObserver(size) : null;
  if (ro) ro.observe(view);

  // ── loading a journey and its base map ──
  async function load(j, baseMap) {
    journey = j;
    steps = j.steps || [];
    geo = (baseMap && baseMap.geo) || null;
    aspect = aspectOf(baseMap);
    U = 1000;
    V = 1000 / aspect;
    ink.setAttribute("viewBox", "0 0 " + U + " " + f(V));
    ink.setAttribute("preserveAspectRatio", "none");
    note.textContent = (baseMap && baseMap.note) || "";
    note.hidden = !note.textContent;
    north.hidden = !geo || (baseMap && baseMap.north === false);
    host.style.setProperty("--jr-bg", (baseMap && baseMap.bg) || "#F7F1F5");
    await paintBase(baseMap || {});
    build();
    size();
    const ov = overview();
    Object.assign(cam, ov);
    camFrom = camTo = null;
    i = -1;
    phase = "idle";
    apply();
  }
  async function paintBase(b) {
    base.innerHTML = "";
    const url = (s) => (!s || /^[a-z]+:|^\/\//i.test(s) ? null : s.startsWith("/") ? s : (opt.base || "") + s);
    // 1. a painted map (webp/png/jpg) when the file is there
    if (b.src && url(b.src)) {
      const ok = await new Promise((res) => {
        const img = new Image();
        img.decoding = "async";
        img.alt = "";
        img.onload = () => {
          base.appendChild(img);
          res(true);
        };
        img.onerror = () => res(false);
        img.src = url(b.src);
      });
      if (ok) return;
    }
    // 2. a layered SVG (inline, so it stays crisp at every zoom)
    if (b.svg) {
      const text = /^\s*<svg/i.test(b.svg)
        ? b.svg
        : await fetch(url(b.svg))
            .then((r) => (r.ok ? r.text() : ""))
            .catch(() => "");
      if (/^\s*(<\?xml[^>]*>\s*)?<svg/i.test(text)) {
        const doc = new DOMParser().parseFromString(text, "image/svg+xml");
        const s = doc.documentElement;
        if (s && s.nodeName.toLowerCase() === "svg" && !doc.querySelector("parsererror")) {
          s.querySelectorAll("script,foreignObject").forEach((n) => n.remove());
          s.removeAttribute("width");
          s.removeAttribute("height");
          s.setAttribute("preserveAspectRatio", "none");
          base.appendChild(document.importNode(s, true));
          return;
        }
      }
    }
    // 3. pure code: a soft drawing grid
    base.innerHTML =
      '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><defs><pattern id="jrg" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="#631654" stroke-opacity=".08" stroke-width=".15"/></pattern></defs><rect width="100" height="100" fill="#fff"/><rect width="100" height="100" fill="url(#jrg)"/></svg>';
  }
  function pt(p) {
    const q = toPct(p, geo);
    return q ? [(q[0] / 100) * U, (q[1] / 100) * V] : null;
  }
  function build() {
    gRegions.innerHTML = "";
    gPaths.innerHTML = "";
    pinsEl.innerHTML = "";
    built = steps.map(function (s, si) {
      const b = { pins: [], len: 0 };
      if (s.region && s.region.points) {
        const r = s.region;
        const d = smoothD(r.points.map(pt), true, r.smooth === false ? 0 : 0.35);
        const g = svg("g", { class: "jr-region" }, gRegions);
        b.region = svg("path", { d: d, fill: r.color || "#F3A328", class: "jr-region-fill" }, g);
        b.region.style.fill = r.color || "#F3A328"; // inline, so the ".jr-ink path { fill: none }" rule cannot hide it
        b.edge = svg("path", { d: d, stroke: r.color || "#F3A328", class: "jr-region-edge" }, g);
        b.regionG = g;
        b.edgeLen = b.edge.getTotalLength ? b.edge.getTotalLength() : 0;
        if (r.label) {
          const c = (r.labelAt && toPct(r.labelAt, geo)) || centroid(r.points);
          b.pins.push(makePin({ ...r, x: c[0], y: c[1], kind: "region" }, si, true));
        }
      }
      if (s.path && s.path.points) {
        const p = s.path;
        const d = smoothD(p.points.map(pt), false, p.smooth === false ? 0 : 0.5);
        const color = p.color || journey.color || "#CC3054";
        const g = svg("g", { class: "jr-route jr-" + (p.style || "line") }, gPaths);
        if (!low) b.glow = svg("path", { d: d, stroke: color, class: "jr-glow" }, g);
        b.casing = svg("path", { d: d, class: "jr-casing" }, g);
        b.path = svg("path", { d: d, stroke: color, class: "jr-line" }, g);
        b.len = b.path.getTotalLength ? b.path.getTotalLength() : 0;
        b.width = p.width || 6;
        b.color = color;
        b.flow = p.flow !== false;
        b.dir = p.reverseFlow ? -1 : 1;
        b.dashed = p.style === "route" || p.style === "dashed";
      }
      (s.pins || []).forEach((p) => b.pins.push(makePin(p, si, false)));
      return b;
    });
    showUpTo(-1, 0);
  }
  function centroid(points) {
    const q = points.map((p) => toPct(p, geo));
    const x = q.reduce((a, p) => a + p[0], 0) / q.length,
      y = q.reduce((a, p) => a + p[1], 0) / q.length;
    return [x, y];
  }
  function makePin(p, si, isRegion) {
    const q = isRegion ? [p.x, p.y] : toPct(p, geo);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "jr-pin" + (isRegion ? " jr-pin--region" : " kind-" + (p.kind || "city")) + (p.major ? " major" : "");
    b.dataset.side = p.side || "right";
    if (p.layer) b.dataset.layer = p.layer;
    const color = isRegion ? p.color || "#F3A328" : p.color || "";
    if (color) b.style.setProperty("--jr-pin", color);
    if (!isRegion) {
      const dot = el("span", "jr-pin-dot", b);
      dot.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true">' + (GLYPH[p.kind || "city"] || GLYPH.city) + "</svg>";
    }
    const lab = el("span", "jr-pin-label", b);
    lab.textContent = textIn(p.label, "en");
    b.setAttribute("aria-label", textIn(p.label, "en"));
    pinsEl.appendChild(b);
    const pin = {
      el: b,
      lab: lab,
      x: q[0],
      y: q[1],
      step: si,
      at: p.at == null ? 1 : p.at,
      data: p,
      region: isRegion,
      shown: false,
    };
    b.addEventListener("click", function () {
      ME.pop(b);
      if (opt.onPin) opt.onPin(pin.data, pin.step);
    });
    return pin;
  }
  function svg(tag, attrs, parent) {
    const n = document.createElementNS(SVGNS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  // ── what is drawn: steps before `upto` are complete, step `upto` is drawn to p ──
  function setDraw(b, p) {
    if (b.path) {
      const L = b.len;
      [b.glow, b.casing, b.path].forEach(function (n) {
        if (!n) return;
        if (b.dashed && p >= 1) {
          // a finished route becomes a dashed march (the line itself; glow and casing stay whole)
          n.style.strokeDasharray = n === b.path ? dash(b) : "";
          n.style.strokeDashoffset = "";
          return;
        }
        n.style.strokeDasharray = L + " " + (L + 2);
        n.style.strokeDashoffset = String(L * (1 - p));
      });
      b.p = p;
    }
    if (b.region) {
      const e = p <= 0 ? 0 : p >= 1 ? 1 : p * p * (3 - 2 * p);
      b.region.style.opacity = String(e * 0.36);
      b.edge.style.strokeDasharray = b.edgeLen + " " + (b.edgeLen + 2);
      b.edge.style.strokeDashoffset = String(b.edgeLen * (1 - Math.min(1, p * 1.25)));
      b.edge.style.opacity = p > 0 ? "1" : "0";
    }
    b.pins.forEach(function (pin) {
      const on = p > 0 && p >= Math.min(pin.at, 0.999);
      if (on !== pin.shown) {
        pin.shown = on;
        pin.el.classList.toggle("on", on);
        if (on && !reduce() && phase === "draw") {
          // a region's name fades in with its flood; only badges pop (a pop would also move the
          // centred label while the declutter measures it)
          if (!pin.region) ME.pop(pin.el.firstChild);
          ME.sound.pop();
        }
        settled = false;
      }
    });
  }
  function dash(b) {
    const upx = w0 ? U / (w0 * (T.k || 1)) : 1;
    return 2.2 * b.width * upx + " " + 1.6 * b.width * upx;
  }
  function showUpTo(upto, p) {
    built.forEach(function (b, k) {
      setDraw(b, k < upto ? 1 : k === upto ? p : 0);
      b.pins.forEach((pin) => pin.el.classList.toggle("now", k === upto));
    });
  }

  // ── camera ──
  function camOf(s) {
    const c = s && s.camera;
    const q = c ? toPct(c, geo) : null;
    return q ? { x: q[0], y: q[1], zoom: c.zoom || 1 } : { x: 50, y: 50, zoom: 1 };
  }
  function overview() {
    const o = journey && journey.overview;
    const q = o ? toPct(o, geo) : null;
    return q ? { x: q[0], y: q[1], zoom: o.zoom || 1 } : { x: 50, y: 50, zoom: 1 };
  }
  function flyTo(c, secs) {
    if (reduce() || secs <= 0) {
      Object.assign(cam, c);
      camFrom = camTo = null;
      return;
    }
    camFrom = { x: cam.x, y: cam.y, zoom: cam.zoom };
    camTo = c;
    camT = 0;
    // a longer flight for a longer hop
    const hop = Math.hypot(c.x - cam.x, c.y - cam.y) / 100 + Math.abs(Math.log(c.zoom / cam.zoom)) / 2;
    camDur = Math.max(0.7, Math.min(2.2, secs * (0.6 + hop)));
    world.classList.add("moving");
  }
  function stepCamera(dt) {
    if (!camTo) return false;
    camT += dt / camDur;
    const t = Math.min(1, camT);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    // zoom in log space, with a gentle pull-back in the middle of a long hop (a "fly" feel)
    const lz = Math.log(camFrom.zoom) + (Math.log(camTo.zoom) - Math.log(camFrom.zoom)) * e;
    const hop = Math.hypot(camTo.x - camFrom.x, camTo.y - camFrom.y) / 100;
    const dip = Math.min(0.35, hop * 0.6) * Math.sin(Math.PI * e);
    cam.zoom = Math.max(1, Math.exp(lz - dip));
    cam.x = camFrom.x + (camTo.x - camFrom.x) * e;
    cam.y = camFrom.y + (camTo.y - camFrom.y) * e;
    if (t >= 1) {
      camTo = null;
      world.classList.remove("moving");
      settled = false;
      settleT = 0;
    }
    return true;
  }
  let T = { k: 1, tx: 0, ty: 0 };
  function apply() {
    if (!w0) return;
    T = cameraTransform(W, H, w0, h0, cam);
    world.style.transform =
      "translate(" + T.tx.toFixed(2) + "px," + T.ty.toFixed(2) + "px) scale(" + T.k.toFixed(4) + ")";
    if (Math.abs(T.k - lastK) > 0.002) {
      lastK = T.k;
      // close up, the base map's own big region names step back so pins and paths read first
      host.classList.toggle("jr-zoomed", T.k > 1.8);
      // strokes keep their screen width at every zoom (CSS px ÷ world units per px)
      const upx = U / (w0 * T.k);
      built.forEach(function (b) {
        if (!b.path) return;
        if (b.glow) b.glow.style.strokeWidth = String(b.width * 3.2 * upx);
        b.casing.style.strokeWidth = String((b.width + 4) * upx);
        b.path.style.strokeWidth = String(b.width * upx);
        if (b.dashed && b.p >= 1) b.path.style.strokeDasharray = dash(b);
        if (b.edge) b.edge.style.strokeWidth = String(3 * upx);
      });
      built.forEach((b) => b.edge && (b.edge.style.strokeWidth = String(3 * upx)));
    }
    for (const b of built)
      for (const pin of b.pins) {
        const sx = T.tx + (pin.x / 100) * w0 * T.k,
          sy = T.ty + (pin.y / 100) * h0 * T.k;
        pin.sx = sx;
        pin.sy = sy;
        pin.el.style.transform = "translate(" + sx.toFixed(1) + "px," + sy.toFixed(1) + "px)";
        const out = sx < 8 || sy < 8 || sx > W - 8 || sy > H - 8;
        pin.el.classList.toggle("off", out);
      }
  }
  // badges and labels never overlap: once the camera rests, louder pins (this step's, then major ones,
  // then the latest) keep their badge and label; a quieter badge that would touch one shrinks to a
  // small dot and its label goes quiet
  function declutter() {
    const all = [];
    built.forEach(function (b, k) {
      b.pins.forEach(function (pin) {
        pin.el.classList.remove("quiet", "mini", "tuck");
        if (!pin.shown || pin.el.classList.contains("off") || pin.el.classList.contains("hide")) return;
        const pr = (k === i ? 1000 : 0) + (pin.data.major ? 400 : 0) + (pin.region ? -50 : 0) + k;
        all.push({ pin: pin, pr: pr });
      });
    });
    all.sort((a, b) => b.pr - a.pr);
    const host = view.getBoundingClientRect();
    const dots = [],
      labels = [];
    // the note pill and the north arrow are obstacles too: a badge of this step that needs their
    // place tucks them away for the step; any other badge there steps back instead
    const marks = [note, north].filter((n) => !n.hidden);
    marks.forEach((n) => n.classList.remove("tuck"));
    const markR = marks.map((n) => rel(n.getBoundingClientRect(), host));
    all.forEach(function (o) {
      const dotEl = !o.pin.region && o.pin.el.firstChild;
      if (!dotEl) return;
      // measured from the badge's own resting box, not its (popping or shrinking) transform
      const g = o.pin.el.classList.contains("now") ? 7 : 0;
      const r = {
        l: o.pin.sx + dotEl.offsetLeft - g,
        t: o.pin.sy + dotEl.offsetTop - g,
        r: o.pin.sx + dotEl.offsetLeft + dotEl.offsetWidth + g,
        b: o.pin.sy + dotEl.offsetTop + dotEl.offsetHeight + g,
      };
      const hit = markR.findIndex((m) => over(m, r));
      if (hit >= 0 && o.pr < 1000) {
        o.pin.el.classList.add("tuck");
        o.mini = true;
        return;
      }
      if (hit >= 0) marks[hit].classList.add("tuck");
      if (dots.some((d) => over(d, r))) {
        o.pin.el.classList.add("mini", "quiet");
        o.mini = true;
      } else dots.push((o.dotR = r));
    });
    marks.forEach((n, k) => !n.classList.contains("tuck") && dots.push(markR[k]));
    const SIDES = {
      right: ["right", "left", "top", "bottom"],
      left: ["left", "right", "top", "bottom"],
      top: ["top", "bottom", "right", "left"],
      bottom: ["bottom", "top", "right", "left"],
    };
    all.forEach(function (o) {
      const el = o.pin.el;
      // a shrunken badge of this step still names itself when its label finds a free side
      if (o.mini && (o.pr < 1000 || el.classList.contains("tuck"))) return;
      if (layersOff.has("labels") && o.pr < 1000) return el.classList.add("quiet");
      const want = o.pin.data.side || (o.pin.region ? "top" : "right");
      // the label tries its own side first, then the others, and goes quiet only if none is free
      const tries = o.pin.region ? [want, want === "top" ? "bottom" : "top"] : SIDES[want] || SIDES.right;
      for (const side of tries) {
        el.dataset.side = side;
        const r = rel(o.pin.lab.getBoundingClientRect(), host);
        const inside = r.l >= 4 && r.t >= 4 && r.r <= W - 4 && r.b <= H - 4;
        // (its own badge is the anchor, never an obstacle)
        if (inside && !labels.some((k) => over(k, r)) && !dots.some((d) => d !== o.dotR && over(d, r))) {
          labels.push(r);
          el.classList.remove("quiet");
          return;
        }
      }
      el.dataset.side = want;
      el.classList.add("quiet");
    });
  }
  function rel(r, h) {
    return { l: r.left - h.left, t: r.top - h.top, r: r.right - h.left, b: r.bottom - h.top };
  }
  function over(a, b) {
    return a.l < b.r + 4 && b.l < a.r + 4 && a.t < b.b + 2 && b.t < a.b + 2;
  }

  // ── flowing beads along the drawn paths ──
  function seedBeads() {
    const routes = built.filter((b) => b.path && b.flow && b.len > 0);
    const max = low ? 16 : 40;
    beads = [];
    if (!routes.length) return;
    const total = routes.reduce((a, b) => a + b.len, 0);
    routes.forEach(function (b) {
      const n = Math.max(2, Math.round((max * b.len) / total));
      for (let k = 0; k < n && beads.length < max; k++) beads.push({ b: b, s: k / n + Math.random() * 0.02 });
    });
  }
  function drawBeads(dt) {
    fc.setTransform(dpr, 0, 0, dpr, 0, 0);
    fc.clearRect(0, 0, W, H);
    if (!beads.length) return;
    const pxPerUnit = (w0 * T.k) / U;
    const v = reduce() ? 0 : (70 * speedK) / pxPerUnit; // ~70 px a second on screen
    fc.globalCompositeOperation = "source-over";
    for (const bd of beads) {
      const b = bd.b;
      if (!b.p) continue;
      bd.s = (bd.s + (b.dir * v * dt) / b.len + 1) % 1;
      const s = bd.s * b.p; // only on the drawn part
      const P = b.path.getPointAtLength(s * b.len);
      const x = T.tx + (P.x / U) * w0 * T.k,
        y = T.ty + (P.y / V) * h0 * T.k;
      if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue;
      const r = Math.max(2.6, b.width * 0.55);
      if (!low) {
        fc.globalAlpha = 0.35;
        fc.fillStyle = "#fff";
        fc.beginPath();
        fc.arc(x, y, r * 2, 0, Math.PI * 2);
        fc.fill();
      }
      fc.globalAlpha = 0.95;
      fc.fillStyle = "#fff";
      fc.beginPath();
      fc.arc(x, y, r, 0, Math.PI * 2);
      fc.fill();
      fc.globalAlpha = 1;
      fc.fillStyle = b.color;
      fc.beginPath();
      fc.arc(x, y, r * 0.55, 0, Math.PI * 2);
      fc.fill();
    }
    // the travelling head of the path being drawn: a soft glowing comet
    const cur = built[i];
    if (cur && cur.path && phase === "draw" && cur.p > 0 && cur.p < 1) {
      const P = cur.path.getPointAtLength(cur.p * cur.len);
      const x = T.tx + (P.x / U) * w0 * T.k,
        y = T.ty + (P.y / V) * h0 * T.k;
      const g = fc.createRadialGradient(x, y, 0, x, y, low ? 14 : 26);
      g.addColorStop(0, "rgba(255,255,255,0.95)");
      g.addColorStop(0.35, hexA(cur.color, 0.55));
      g.addColorStop(1, hexA(cur.color, 0));
      fc.fillStyle = g;
      fc.beginPath();
      fc.arc(x, y, low ? 14 : 26, 0, Math.PI * 2);
      fc.fill();
    }
  }
  function hexA(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return "rgba(204,48,84," + a + ")";
    const n = parseInt(m[1], 16);
    return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }

  // ── playback ──
  function enter(k, opts) {
    opts = opts || {};
    if (!steps.length) return;
    k = Math.max(0, Math.min(steps.length - 1, k));
    i = k;
    const s = steps[k];
    showUpTo(k, 0);
    drawP = 0;
    drawDur = (s.duration || (s.path || s.region ? 3200 : 1200)) / 1000 / speedK;
    flyTo(camOf(s), 1.3 / speedK);
    phase = camTo ? "fly" : "draw";
    seedBeads();
    // narration (MagicAudio) and the step's theme sound, which waits for the voice
    const tok = ++voiceTok;
    voiceDone = false;
    const line = textIn(s.narration, lang);
    holdLeft = 0;
    if (opts.silent || !line) voiceDone = true;
    else {
      MagicAudio.stop();
      const said = MagicAudio.speak({ text: line, lang: langTag(lang) });
      const started = performance.now();
      Promise.resolve(said).then(function () {
        if (tok !== voiceTok) return;
        voiceDone = true;
        // muted or no voice at all: leave time to read the card
        const spent = (performance.now() - started) / 1000;
        const read = Math.min(9, 1.2 + line.length * 0.045) / speedK;
        holdLeft = Math.max(0, read - spent);
      });
    }
    if (s.sfx) MagicAudio.playTheme(s.sfx);
    if (opt.onStep) opt.onStep(s, k, steps.length);
  }
  function langTag(l) {
    return l === "hi" ? "hi-IN" : l === "te" ? "te-IN" : l === "ur" ? "ur-IN" : "en-IN";
  }
  function tick(dt) {
    if (dead) return;
    const moved = stepCamera(dt);
    if (phase === "fly" && !camTo) phase = "draw";
    if (phase === "fly" && camT > 0.55) phase = "draw"; // start drawing as the camera lands
    if (phase === "draw") {
      drawP = reduce() ? 1 : Math.min(1, drawP + dt / drawDur);
      setDraw(built[i], drawP);
      if (drawP >= 1) phase = "hold";
    } else if (phase === "hold" && playing && voiceDone) {
      holdLeft -= dt;
      if (holdLeft <= -0.7 / speedK) {
        if (i < steps.length - 1) enter(i + 1);
        else finish();
      }
    }
    apply();
    if (!camTo && !settled) {
      settleT += dt;
      if (settleT > 0.12) {
        settled = true;
        declutter();
      }
    } else if (moved) settleT = 0;
    drawBeads(dt);
    if (opt.onFrame) opt.onFrame(i, phase === "fly" || phase === "idle" ? 0 : phase === "end" ? 1 : drawP);
  }
  function finish() {
    phase = "end";
    playing = false;
    showUpTo(steps.length, 0);
    flyTo(overview(), 1.6 / speedK);
    if (opt.onEnd) opt.onEnd();
  }
  const stopLoop = ME.loop(host, tick);
  // a hidden page pauses the journey too (the loop already sleeps)
  function onVis() {
    if (document.hidden && playing) api.pause();
  }
  document.addEventListener("visibilitychange", onVis);

  const api = {
    load: load,
    get index() {
      return i;
    },
    get playing() {
      return playing;
    },
    get count() {
      return steps.length;
    },
    play: function () {
      if (!steps.length) return;
      playing = true;
      if (phase === "idle" || phase === "end") enter(0);
      else if (!voiceDone) {
        // speak the step again from the start after a pause
        enter(i, {});
        drawP = 0;
      }
      if (opt.onState) opt.onState(true);
    },
    pause: function () {
      playing = false;
      voiceTok++;
      voiceDone = false;
      MagicAudio.stop();
      if (opt.onState) opt.onState(false);
    },
    seek: function (k, keepPlaying) {
      MagicAudio.stop();
      enter(k);
      if (!keepPlaying && opt.onState) opt.onState(playing);
    },
    replay: function () {
      MagicAudio.stop();
      Object.assign(cam, overview());
      playing = true;
      enter(0);
      if (opt.onState) opt.onState(true);
    },
    speed: function (k) {
      const old = speedK;
      speedK = k > 0 ? k : 1;
      drawDur = (drawDur * old) / speedK;
    },
    lang: function (l) {
      lang = LANG_KEYS.includes(l) ? l : "en";
    },
    layer: function (id, on) {
      if (on) layersOff.delete(id);
      else layersOff.add(id);
      built.forEach((b) =>
        b.pins.forEach((pin) => {
          const ly = pin.data.layer;
          pin.el.classList.toggle("hide", !!ly && layersOff.has(ly));
        }),
      );
      host.classList.toggle("jr-nolabels", layersOff.has("labels"));
      settled = false;
    },
    /** screen position of a map point (for tests and authoring) */
    screenOf: function (p) {
      const q = toPct(p, geo);
      return q ? [T.tx + (q[0] / 100) * w0 * T.k, T.ty + (q[1] / 100) * h0 * T.k] : null;
    },
    /** map point under a screen position: { x, y } in % and, with a geo box, { lat, lon } */
    pointAt: function (sx, sy) {
      const x = ((sx - T.tx) / (w0 * T.k)) * 100,
        y = ((sy - T.ty) / (h0 * T.k)) * 100;
      const o = { x: +x.toFixed(1), y: +y.toFixed(1) };
      if (geo) {
        o.lat = +(geo.north - (y / 100) * (geo.north - geo.south)).toFixed(3);
        o.lon = +(geo.west + (x / 100) * (geo.east - geo.west)).toFixed(3);
      }
      return o;
    },
    stop: function () {
      dead = true;
      stopLoop();
      if (ro) ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      voiceTok++;
    },
  };
  host.__journey = api; // for the authoring page (guided-journey.html?author=1) and tests
  return api;
}

function el(tag, cls, parent) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (parent) parent.appendChild(n);
  return n;
}

export const Journey = { create, aspectOf, toPct, smoothD, cameraTransform, textIn, problems, SPEEDS, KINDS };
if (typeof window !== "undefined") window.MagicJourney = Journey;
