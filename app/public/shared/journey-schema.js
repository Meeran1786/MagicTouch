// MagicTouch Guided Journey schema and maths: pure functions, no DOM. Used by the journey engine
// (shared/journey-engine.js), the activity checker (tools/activities.js) and tests/journey.test.js.
export const SPEEDS = { slow: 0.6, normal: 1, fast: 1.7 };
export const KINDS = [
  "city",
  "source",
  "mouth",
  "dam",
  "bridge",
  "fort",
  "temple",
  "confluence",
  "battle",
  "crown",
  "organ",
  "valve",
  "lab",
  "point",
  "star",
];
const LANG_KEYS = ["en", "hi", "te", "ur"]; // ur (Urdu) optional

/** Width ÷ height of a base map: `aspect`, else from its geo box (equirectangular, cos of mid latitude). */
export function aspectOf(baseMap) {
  const b = baseMap || {};
  if (b.aspect > 0) return b.aspect;
  const g = b.geo;
  if (g && g.east > g.west && g.north > g.south) {
    const mid = ((g.north + g.south) / 2) * (Math.PI / 180);
    return ((g.east - g.west) * Math.cos(mid)) / (g.north - g.south);
  }
  return 16 / 10;
}

/** A point in % of the base map: [x, y]. Accepts [a, b] arrays (lat/lon with a geo box) or {x,y}/{lat,lon}. */
export function toPct(p, geo) {
  if (p == null) return null;
  let a, b;
  if (Array.isArray(p)) [a, b] = p;
  else if (p.lat != null && p.lon != null) {
    if (!geo) return null;
    a = p.lat;
    b = p.lon;
  } else if (p.x != null && p.y != null) return [+p.x, +p.y];
  else return null;
  if (geo) return [((b - geo.west) / (geo.east - geo.west)) * 100, ((geo.north - a) / (geo.north - geo.south)) * 100];
  return [+a, +b];
}

/** A smooth SVG path through points (Catmull-Rom → cubic Béziers). closed for regions. */
export function smoothD(pts, closed, tension) {
  const n = pts.length;
  if (!n) return "";
  if (n === 1) return "M" + f(pts[0][0]) + " " + f(pts[0][1]);
  const t = tension == null ? 0.5 : tension;
  const at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = "M" + f(pts[0][0]) + " " + f(pts[0][1]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1),
      p1 = at(i),
      p2 = at(i + 1),
      p3 = at(i + 2);
    const c1 = [p1[0] + ((p2[0] - p0[0]) * t) / 3, p1[1] + ((p2[1] - p0[1]) * t) / 3];
    const c2 = [p2[0] - ((p3[0] - p1[0]) * t) / 3, p2[1] - ((p3[1] - p1[1]) * t) / 3];
    d += "C" + [c1, c2, p2].map((p) => f(p[0]) + " " + f(p[1])).join(" ");
  }
  return d + (closed ? "Z" : "");
}
function f(v) {
  return String(Math.round(v * 10) / 10);
}

/**
 * Where the world sits on the stage for a camera: { k, tx, ty } so a point (u, v) in world pixels at
 * zoom 1 lands on screen at (tx + u·k, ty + v·k). The world is `w0 × h0` (the base map fitted inside
 * the stage); cx, cy are the camera centre in %. The view never slides past the map's edges.
 */
export function cameraTransform(W, H, w0, h0, cam) {
  const z = Math.max(1, cam.zoom || 1);
  const ww = w0 * z,
    hh = h0 * z;
  let tx = W / 2 - (cam.x / 100) * ww,
    ty = H / 2 - (cam.y / 100) * hh;
  tx = ww <= W ? (W - ww) / 2 : Math.min(0, Math.max(W - ww, tx));
  ty = hh <= H ? (H - hh) / 2 : Math.min(0, Math.max(H - hh, ty));
  return { k: z, tx: tx, ty: ty };
}

/** A line in the language asked for, from "text" or { en, hi, te }. */
export function textIn(v, lang) {
  if (v == null) return "";
  if (typeof v !== "object") return String(v);
  return v[lang] || v.en || "";
}

/** Problems with a guided-journey activity, as readable strings (empty when it is fine). */
export function problems(a) {
  const out = [];
  const js = (a && a.journeys) || [];
  if (!Array.isArray(js) || !js.length) return ['needs "journeys": [{ title, steps: [...] }]'];
  const ids = new Set();
  js.forEach((j, ji) => {
    const w = "journey " + (ji + 1);
    if (!j.id) out.push(w + ' needs an "id"');
    else if (ids.has(j.id)) out.push(w + ': id "' + j.id + '" is used twice');
    ids.add(j.id);
    if (!j.title) out.push(w + ' needs a "title"');
    const base = j.baseMap || a.baseMap;
    if (!base) out.push(w + ' needs a "baseMap" (on the journey or the activity)');
    const geo = base && base.geo;
    if (geo && !(geo.east > geo.west && geo.north > geo.south))
      out.push(w + ": baseMap.geo needs west < east, south < north");
    if (!Array.isArray(j.steps) || !j.steps.length) return out.push(w + ' needs "steps"');
    const inMap = (p) => {
      const q = toPct(p, geo);
      return q && q[0] >= -2 && q[0] <= 102 && q[1] >= -2 && q[1] <= 102;
    };
    j.steps.forEach((s, si) => {
      const ws = w + " step " + (si + 1);
      if (!s.title) out.push(ws + ' needs a "title"');
      if (!s.narration) out.push(ws + ' needs "narration"');
      if (!s.camera || !inMap(s.camera)) out.push(ws + ': "camera" must be inside the base map');
      else if (!(s.camera.zoom >= 1 && s.camera.zoom <= 8)) out.push(ws + ": camera zoom must be 1 to 8");
      [s.path, s.region].forEach((g, gi) => {
        if (!g) return;
        const nm = gi ? "region" : "path";
        if (!Array.isArray(g.points) || g.points.length < (gi ? 3 : 2))
          out.push(ws + ": " + nm + " needs at least " + (gi ? 3 : 2) + " points");
        else if (!g.points.every(inMap)) out.push(ws + ": a " + nm + " point is outside the base map");
      });
      (s.pins || []).forEach((p, pi) => {
        if (!p.label) out.push(ws + " pin " + (pi + 1) + ' needs a "label"');
        if (!inMap(p)) out.push(ws + " pin " + (pi + 1) + " is outside the base map");
        if (p.kind && !KINDS.includes(p.kind)) out.push(ws + " pin " + (pi + 1) + ': unknown kind "' + p.kind + '"');
      });
      if (s.narration && typeof s.narration === "object")
        Object.keys(s.narration).forEach((k) => {
          if (!LANG_KEYS.includes(k)) out.push(ws + ': narration language "' + k + '" is not en, hi, te or ur');
        });
    });
    if (j.check) {
      const c = j.check;
      if (!c.q || !Array.isArray(c.options) || !(c.answer >= 0 && c.answer < c.options.length))
        out.push(w + ": check needs q, options and an answer index inside them");
    }
  });
  return out;
}
