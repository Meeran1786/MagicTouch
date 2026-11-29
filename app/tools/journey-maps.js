#!/usr/bin/env node
// Draws the base maps of the Guided Journey showcase activities as layered SVG (CLAUDE.md §11):
//   node tools/journey-maps.js        writes public/activities/<id>/<name>.svg
//
// All art is our own, drawn in code from public latitude/longitude facts (Maqsusi EduTech). The
// geographic maps are SCHEMATIC terrain sketches: sea, mountains, plateaus, faint rivers and region
// names. They draw NO national or state boundaries and no country outline. Under the MagicTouch India
// rule (CODE-STANDARD.md, map.js) a map showing India's borders must use an official Survey of India
// outline; when one is in hand it goes into the activity's "baseMap": { "src": "…webp" } and the
// journey draws on top of it unchanged.
//
// Projection: equirectangular with the width scaled by cos(mid-latitude), the same rule as
// aspectOf() in public/shared/journey-schema.js, so the journeys' [lat, lon] points land exactly.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ACT = path.join(APP, "public", "activities");

// ─── helpers ────────────────────────────────────────────────────────────────────────────────────
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r1 = (v) => Math.round(v * 10) / 10;
function geoMap(geo) {
  const mid = (((geo.north + geo.south) / 2) * Math.PI) / 180;
  const aspect = ((geo.east - geo.west) * Math.cos(mid)) / (geo.north - geo.south);
  const W = 1000,
    H = W / aspect;
  const P = ([lat, lon]) => [
    ((lon - geo.west) / (geo.east - geo.west)) * W,
    ((geo.north - lat) / (geo.north - geo.south)) * H,
  ];
  return { W, H, P, aspect };
}
function smooth(pts, closed) {
  const n = pts.length,
    t = 0.5;
  const at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = at(i - 1),
      p1 = at(i),
      p2 = at(i + 1),
      p3 = at(i + 2);
    const c1 = [p1[0] + ((p2[0] - p0[0]) * t) / 3, p1[1] + ((p2[1] - p0[1]) * t) / 3];
    const c2 = [p2[0] - ((p3[0] - p1[0]) * t) / 3, p2[1] - ((p3[1] - p1[1]) * t) / 3];
    d += `C${r1(c1[0])} ${r1(c1[1])} ${r1(c2[0])} ${r1(c2[1])} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return d + (closed ? "Z" : "");
}
// an area bounded by a smooth line (coast, foothills) and closed by straight edges through the corners
function area(m, line, corners) {
  const d = smooth(line.map(m.P));
  return d + corners.map((c) => "L" + m.P(c).map(r1).join(" ")).join("") + "Z";
}
function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i],
      [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// little lit mountains (light face, shade face, optional snow) scattered inside a polygon
function mountains(poly, opt) {
  const rnd = rng(opt.seed || 7);
  const xs = poly.map((p) => p[0]),
    ys = poly.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = opt.step || 30;
  const out = [];
  for (let y = y0 + step * 0.6; y < y1; y += step * 0.62)
    for (let x = x0 + ((y / step) % 2) * step * 0.5; x < x1; x += step) {
      const p = [x + (rnd() - 0.5) * step * 0.7, y + (rnd() - 0.5) * step * 0.4];
      if (inside(p, poly) && rnd() < (opt.density || 0.85)) out.push(p);
    }
  out.sort((a, b) => a[1] - b[1]);
  return out
    .map(([x, y]) => {
      const s = (opt.size || 22) * (0.7 + rnd() * 0.6);
      const h = s * (opt.tall || 0.9) * (0.85 + rnd() * 0.3);
      const pk = [x + (rnd() - 0.5) * s * 0.2, y - h];
      const snow = opt.snow && opt.snow(y);
      let g =
        `<path d="M${r1(x - s)} ${r1(y)}L${r1(pk[0])} ${r1(pk[1])}L${r1(x + s * 0.9)} ${r1(y)}Z" fill="${opt.light}"/>` +
        `<path d="M${r1(pk[0])} ${r1(pk[1])}L${r1(x + s * 0.9)} ${r1(y)}L${r1(x + s * 0.1)} ${r1(y)}Z" fill="${opt.dark}"/>`;
      if (snow)
        g += `<path d="M${r1(pk[0] - s * 0.32)} ${r1(pk[1] + h * 0.34)}L${r1(pk[0])} ${r1(pk[1])}L${r1(pk[0] + s * 0.3)} ${r1(pk[1] + h * 0.36)}L${r1(pk[0] + s * 0.08)} ${r1(pk[1] + h * 0.26)}L${r1(pk[0] - s * 0.1)} ${r1(pk[1] + h * 0.4)}Z" fill="#fff" opacity=".95"/>`;
      return g;
    })
    .join("");
}
function bumps(poly, opt) {
  const rnd = rng(opt.seed || 3);
  const xs = poly.map((p) => p[0]),
    ys = poly.map((p) => p[1]);
  const step = opt.step || 46;
  let s = "";
  for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step * 0.7)
    for (let x = Math.min(...xs) + ((y / step) % 2) * step * 0.5; x < Math.max(...xs); x += step) {
      const p = [x + (rnd() - 0.5) * step * 0.6, y + (rnd() - 0.5) * step * 0.3];
      if (!inside(p, poly) || rnd() > (opt.density || 0.5)) continue;
      const w = (opt.size || 18) * (0.7 + rnd() * 0.6);
      s += `<path d="M${r1(p[0] - w)} ${r1(p[1])}Q${r1(p[0])} ${r1(p[1] - w * 0.9)} ${r1(p[0] + w)} ${r1(p[1])}" fill="${opt.fill}" stroke="${opt.stroke}" stroke-width="1.4"/>`;
    }
  return s;
}
function trees(poly, opt) {
  const rnd = rng(opt.seed || 11);
  const xs = poly.map((p) => p[0]),
    ys = poly.map((p) => p[1]);
  const step = opt.step || 22;
  let s = "";
  for (let y = Math.min(...ys); y < Math.max(...ys); y += step * 0.7)
    for (let x = Math.min(...xs); x < Math.max(...xs); x += step) {
      const p = [x + (rnd() - 0.5) * step, y + (rnd() - 0.5) * step * 0.5];
      if (!inside(p, poly) || rnd() > (opt.density || 0.6)) continue;
      const r = (opt.size || 6) * (0.8 + rnd() * 0.5);
      s += `<circle cx="${r1(p[0])}" cy="${r1(p[1])}" r="${r1(r)}" fill="${rnd() < 0.5 ? opt.a : opt.b}"/>`;
    }
  return s;
}
function graticule(geo, m, every) {
  let s = "";
  const lab = (x, y, t, a) =>
    `<text class="ml" x="${r1(x)}" y="${r1(y)}" text-anchor="${a}" font-family="Carlito, Calibri, sans-serif" font-size="13" font-weight="700" fill="#631654" fill-opacity=".42">${t}</text>`;
  for (let lon = Math.ceil(geo.west / every) * every; lon <= geo.east; lon += every) {
    const [x] = m.P([geo.north, lon]);
    s += `<path d="M${r1(x)} 0V${r1(m.H)}" stroke="#631654" stroke-opacity=".07" stroke-width="1.2" stroke-dasharray="4 6"/>`;
    s += lab(x + 4, m.H - 8, lon + "°E", "start");
  }
  for (let lat = Math.ceil(geo.south / every) * every; lat <= geo.north; lat += every) {
    const [, y] = m.P([lat, geo.west]);
    s += `<path d="M0 ${r1(y)}H${r1(m.W)}" stroke="#631654" stroke-opacity=".07" stroke-width="1.2" stroke-dasharray="4 6"/>`;
    s += lab(m.W - 8, y - 5, lat + "°N", "end");
  }
  return s;
}
function label(x, y, t, o = {}) {
  return `<text class="ml" x="${r1(x)}" y="${r1(y)}" text-anchor="middle"${o.rot ? ` transform="rotate(${o.rot} ${r1(x)} ${r1(y)})"` : ""} font-family="Caladea, Cambria, Georgia, serif" font-style="italic" font-weight="700" font-size="${o.size || 22}" letter-spacing="${o.ls == null ? 4 : o.ls}" fill="${o.fill || "#631654"}" fill-opacity="${o.op || 0.34}">${t}</text>`;
}
const FILTERS = `<filter id="soft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="6"/></filter>`;
function svgDoc(m, title, defs, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${m.W} ${r1(m.H)}" role="img" aria-label="${title}">
<!-- ${title}. Original MagicTouch art (Maqsusi EduTech), drawn in code by tools/journey-maps.js.
     Schematic, not to scale; no national or state boundaries are drawn. -->
<defs>${FILTERS}${defs}</defs>
${body}
</svg>
`;
}
// a river line on the base map: soft blue, with a pale bank
function river(m, pts, w, op) {
  const d = smooth(pts.map(m.P));
  return (
    `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w + 3}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>` +
    `<path d="${d}" fill="none" stroke="#6FAEDB" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`
  );
}
function sea(m, coast, corners) {
  const d = area(m, coast, corners);
  let s = `<path d="${d}" fill="url(#sea)"/>`;
  // shallow water and a white surf line along the coast
  const c = smooth(coast.map(m.P));
  s += `<path d="${c}" fill="none" stroke="#BFE0F2" stroke-width="22" stroke-linecap="round" opacity=".8"/>`;
  s += `<path d="${c}" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity=".9"/>`;
  return s;
}
function waves(m, area, seed) {
  const rnd = rng(seed);
  const poly = area.map(m.P);
  let s = "";
  for (let k = 0; k < 40; k++) {
    const xs = poly.map((p) => p[0]),
      ys = poly.map((p) => p[1]);
    const p = [
      Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs)),
      Math.min(...ys) + rnd() * (Math.max(...ys) - Math.min(...ys)),
    ];
    if (!inside(p, poly)) continue;
    s += `<path d="M${r1(p[0] - 12)} ${r1(p[1])}q6 -6 12 0t12 0" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".55"/>`;
  }
  return s;
}
const SEA_DEFS = `<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#CFE7F4"/><stop offset="1" stop-color="#9FCCE8"/></linearGradient>`;
const LAND_DEFS = `<linearGradient id="land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F3F5E6"/><stop offset="1" stop-color="#E7EFD4"/></linearGradient>
<radialGradient id="light" cx=".2" cy="0" r="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>`;

// ─── 1. Ganga: Himalaya to the Bay of Bengal ────────────────────────────────────────────────────
function ganga() {
  const geo = { west: 76.5, east: 90.5, south: 20.8, north: 31.6 };
  const m = geoMap(geo);
  const foot = [
    [31.25, 76.5],
    [30.45, 77.55],
    [29.95, 78.25],
    [29.4, 79.3],
    [28.9, 80.3],
    [28.4, 81.4],
    [27.8, 82.6],
    [27.45, 83.6],
    [27.25, 84.6],
    [27.0, 85.6],
    [26.75, 86.8],
    [26.7, 87.9],
    [26.85, 88.6],
    [26.9, 89.6],
    [26.95, 90.5],
  ];
  const himalaya = foot.concat([
    [31.6, 90.5],
    [31.6, 76.5],
  ]);
  const plateau = [
    [25.7, 76.5],
    [25.25, 78.5],
    [25.05, 80.5],
    [24.95, 81.8],
    [24.65, 83.0],
    [24.75, 84.5],
    [24.9, 85.6],
    [24.7, 86.6],
    [23.8, 87.25],
    [22.9, 86.95],
    [22.0, 86.6],
    [20.8, 86.3],
    [20.8, 76.5],
  ];
  const coast = [
    [20.8, 86.95],
    [21.3, 87.05],
    [21.62, 87.5],
    [21.72, 87.85],
    [21.62, 88.15],
    [21.58, 88.6],
    [21.65, 89.1],
    [21.8, 89.7],
    [22.05, 90.2],
    [22.3, 90.5],
  ];
  const delta = [
    [22.4, 88.2],
    [22.6, 88.9],
    [23.3, 89.4],
    [23.4, 90.3],
    [22.3, 90.45],
    [21.85, 89.7],
    [21.7, 88.9],
    [21.75, 88.3],
  ];
  let body = `<rect width="${m.W}" height="${r1(m.H)}" fill="url(#land)"/>`;
  body += `<path d="${area(m, plateau.slice(0, -1), [[20.8, 76.5]])}" fill="#F1E6CB"/>`;
  body += bumps(plateau.map(m.P), { fill: "#E9D9B4", stroke: "#D9C495", size: 16, density: 0.45, seed: 5 });
  body += `<path d="${smooth(delta.map(m.P), true)}" fill="#D7E8C3"/>`;
  body += trees(delta.map(m.P), { a: "#9CC489", b: "#86B577", size: 5, density: 0.5, seed: 4 });
  body += sea(m, coast, [
    [20.8, 90.5],
    [20.8, 86.95],
  ]);
  body += waves(m, coast.concat([[20.8, 90.5]]), 9);
  body += `<path d="${area(m, foot, [
    [31.6, 90.5],
    [31.6, 76.5],
  ])}" fill="#E4DCE8"/>`;
  body += `<path d="${smooth(foot.map(m.P))}" fill="none" stroke="#CDBFD6" stroke-width="10" opacity=".7" filter="url(#soft)"/>`;
  const snowLine = m.P([29.9, 80])[1];
  body += mountains(himalaya.map(m.P), {
    light: "#DDD2E4",
    dark: "#C2B2CE",
    size: 20,
    step: 40,
    density: 0.6,
    snow: (y) => y < snowLine,
    seed: 21,
  });
  // faint tributaries and the other branches (the journey draws the Ganga itself on top)
  const R = (pts, w = 2.6, op = 0.75) => river(m, pts, w, op);
  body += R([
    [31.01, 78.46],
    [30.45, 77.75],
    [29.6, 77.25],
    [28.62, 77.26],
    [27.5, 77.68],
    [27.18, 78.02],
    [26.78, 79.0],
    [25.95, 80.25],
    [25.42, 81.88],
  ]); // Yamuna
  body += R([
    [30.74, 79.49],
    [30.56, 79.56],
    [30.28, 78.98],
    [30.22, 78.78],
    [30.15, 78.6],
  ]); // Alaknanda
  body += R([
    [28.75, 80.85],
    [27.6, 81.6],
    [26.8, 82.2],
    [26.25, 83.6],
    [25.75, 84.66],
  ]); // Ghaghara
  body += R([
    [27.43, 84.1],
    [26.6, 84.6],
    [26.0, 85.05],
    [25.69, 85.21],
  ]); // Gandak
  body += R([
    [26.85, 87.15],
    [26.2, 86.95],
    [25.42, 87.25],
  ]); // Kosi
  body += R([
    [22.67, 81.75],
    [23.6, 81.6],
    [24.4, 82.2],
    [24.55, 83.1],
    [24.9, 84.18],
    [25.6, 84.95],
  ]); // Son
  body += R(
    [
      [24.8, 87.92],
      [24.37, 88.6],
      [24.0, 89.25],
      [23.8, 89.75],
      [23.25, 90.5],
    ],
    3.4,
    0.8,
  ); // Padma
  body += R([
    [26.0, 89.75],
    [25.0, 89.8],
    [24.3, 89.8],
    [23.8, 89.75],
  ]); // Jamuna (Brahmaputra)
  body += graticule(geo, m, 2);
  const L = (lat, lon, t, o) => {
    const [x, y] = m.P([lat, lon]);
    return label(x, y, t, o);
  };
  body += L(31.15, 85.6, "HIMALAYA", { size: 30, ls: 10, op: 0.4 });
  body += L(27.25, 79.7, "GANGA PLAINS", { size: 24, ls: 6 });
  body += L(23.55, 82.4, "PLATEAU", { size: 22, ls: 6 });
  body += L(21.15, 88.75, "BAY OF BENGAL", { size: 24, ls: 6, fill: "#2F6E9E", op: 0.55 });
  body += L(29.7, 79.6, "Uttarakhand", { size: 17, ls: 1, op: 0.42 });
  body += L(26.5, 80.6, "Uttar Pradesh", { size: 17, ls: 1, op: 0.42 });
  body += L(26.35, 86.2, "Bihar", { size: 17, ls: 1, op: 0.42 });
  body += L(23.55, 85.25, "Jharkhand", { size: 17, ls: 1, op: 0.42 });
  body += L(22.95, 87.1, "West Bengal", { size: 17, ls: 1, op: 0.42 });
  body += L(24.6, 89.55, "Bangladesh", { size: 17, ls: 1, op: 0.42 });
  body += `<rect width="${m.W}" height="${r1(m.H)}" fill="url(#light)"/>`;
  return {
    m,
    svg: svgDoc(m, "The Ganga: from the Himalaya to the Bay of Bengal (schematic)", SEA_DEFS + LAND_DEFS, body),
    geo,
  };
}

// ─── 2. Godavari: Western Ghats to the Bay of Bengal ────────────────────────────────────────────
function godavari() {
  const geo = { west: 72.8, east: 83.0, south: 14.9, north: 22.2 };
  const m = geoMap(geo);
  const west = [
    [20.7, 72.8],
    [20.4, 72.83],
    [19.85, 72.73],
    [19.0, 72.82],
    [18.6, 72.88],
    [18.0, 73.03],
    [17.0, 73.28],
    [16.0, 73.45],
    [15.4, 73.8],
    [14.9, 74.05],
  ];
  const east = [
    [17.55, 83.0],
    [17.35, 82.62],
    [17.0, 82.3],
    [16.78, 82.36],
    [16.55, 82.18],
    [16.34, 81.75],
    [16.2, 81.2],
    [15.82, 81.12],
    [15.7, 80.75],
    [15.4, 80.25],
    [14.9, 80.1],
  ];
  const ghats = [
    [21.1, 73.55],
    [20.0, 73.4],
    [19.0, 73.4],
    [18.0, 73.5],
    [17.0, 73.65],
    [16.0, 73.8],
    [14.9, 74.25],
    [14.9, 74.75],
    [16.0, 74.3],
    [17.0, 74.1],
    [18.0, 74.0],
    [19.0, 73.98],
    [20.0, 73.98],
    [21.1, 74.05],
  ];
  const egPoly = [
    [19.2, 83.0],
    [18.4, 82.25],
    [17.75, 81.75],
    [17.3, 81.2],
    [16.8, 80.6],
    [16.2, 79.5],
    [15.7, 79.3],
    [15.9, 79.0],
    [16.6, 79.85],
    [17.1, 80.75],
    [17.6, 81.3],
    [18.2, 81.8],
    [19.1, 82.45],
    [19.6, 83.0],
  ];
  const ajanta = [
    [20.55, 74.9],
    [20.85, 76.0],
    [20.75, 77.4],
    [20.5, 77.4],
    [20.55, 76.0],
    [20.35, 74.95],
  ];
  const delta = [
    [17.05, 81.75],
    [16.9, 82.3],
    [16.6, 82.25],
    [16.35, 81.75],
    [16.3, 81.4],
    [16.6, 81.4],
  ];
  const coastal = [
    [17.7, 83.0],
    [17.2, 82.2],
    [16.5, 81.3],
    [16.1, 80.7],
    [15.3, 80.0],
    [14.9, 79.9],
    [14.9, 80.1],
  ].concat(east.slice().reverse().slice(0, -1));
  let body = `<rect width="${m.W}" height="${r1(m.H)}" fill="#F3EAD2"/>`;
  body += bumps(
    [
      [0, 0],
      [m.W, 0],
      [m.W, m.H],
      [0, m.H],
    ],
    { fill: "#EEDFBD", stroke: "#DCC79A", size: 15, density: 0.28, step: 52, seed: 8 },
  );
  body += `<path d="${smooth(coastal.map(m.P), true)}" fill="#E4EED0"/>`;
  body += `<path d="${smooth(delta.map(m.P), true)}" fill="#D3E7BE"/>`;
  body += trees(delta.map(m.P), { a: "#9CC489", b: "#86B577", size: 5, density: 0.55, seed: 6 });
  // Konkan strip between the sea and the Ghats is green
  const konkan = west.concat(ghats.slice(0, 7).reverse());
  body += `<path d="${smooth(konkan.map(m.P), true)}" fill="#E1EDCB"/>`;
  body += sea(m, west, [
    [14.9, 72.8],
    [20.7, 72.8],
  ]);
  body += sea(m, east, [
    [14.9, 83.0],
    [17.55, 83.0],
  ]);
  body += waves(m, east.concat([[14.9, 83.0]]), 12);
  body += `<path d="${smooth(ghats.map(m.P), true)}" fill="#DCE6C8"/>`;
  body += mountains(ghats.map(m.P), { light: "#BFD2A6", dark: "#97B57E", size: 15, step: 20, tall: 1, seed: 31 });
  body += `<path d="${smooth(egPoly.map(m.P), true)}" fill="#DFE5C9"/>`;
  body += mountains(egPoly.map(m.P), { light: "#C7D3A7", dark: "#A3B985", size: 14, step: 22, seed: 33, density: 0.7 });
  body += mountains(ajanta.map(m.P), {
    light: "#E2D1AA",
    dark: "#CDB480",
    size: 12,
    step: 20,
    seed: 35,
    density: 0.75,
  });
  const R = (pts, w = 2.6, op = 0.75) => river(m, pts, w, op);
  body += R([
    [19.62, 73.72],
    [19.6, 74.3],
    [19.58, 74.98],
  ]); // Pravara
  body += R([
    [18.95, 75.65],
    [18.45, 76.5],
    [18.2, 77.6],
    [18.75, 77.9],
  ]); // Manjira
  body += R([
    [21.9, 79.6],
    [20.8, 79.95],
    [19.58, 79.95],
    [18.81, 79.91],
  ]); // Wainganga → Pranahita
  body += R([
    [21.4, 78.4],
    [20.7, 78.6],
    [20.0, 79.35],
    [19.58, 79.95],
  ]); // Wardha
  body += R([
    [19.85, 82.6],
    [19.08, 82.02],
    [19.0, 81.0],
    [18.82, 80.32],
  ]); // Indravati
  body += R([
    [18.65, 82.55],
    [18.1, 81.75],
    [17.57, 81.27],
  ]); // Sabari
  body += R([
    [17.92, 73.66],
    [17.4, 74.5],
    [16.7, 75.6],
    [16.4, 77.0],
    [16.25, 78.2],
    [16.6, 79.3],
    [16.5, 80.6],
    [15.85, 80.95],
  ]); // Krishna (for context)
  body += graticule(geo, m, 2);
  const L = (lat, lon, t, o) => {
    const [x, y] = m.P([lat, lon]);
    return label(x, y, t, o);
  };
  body += L(17.6, 76.2, "DECCAN PLATEAU", { size: 26, ls: 8 });
  body += L(16.5, 73.6, "WESTERN GHATS", { size: 17, ls: 4, rot: -78 });
  body += L(15.35, 81.9, "BAY OF BENGAL", { size: 22, ls: 5, fill: "#2F6E9E", op: 0.55 });
  body += L(17.2, 72.98, "ARABIAN SEA", { size: 14, ls: 3, rot: -90, fill: "#2F6E9E", op: 0.6 });
  body += L(20.25, 75.9, "Maharashtra", { size: 17, ls: 1, op: 0.42 });
  body += L(18.1, 78.95, "Telangana", { size: 17, ls: 1, op: 0.42 });
  body += L(15.9, 79.95, "Andhra Pradesh", { size: 17, ls: 1, op: 0.42 });
  body += L(20.6, 81.6, "Chhattisgarh", { size: 17, ls: 1, op: 0.42 });
  body += `<rect width="${m.W}" height="${r1(m.H)}" fill="url(#light)"/>`;
  return {
    m,
    svg: svgDoc(m, "The Godavari: from the Western Ghats to the Bay of Bengal (schematic)", SEA_DEFS + LAND_DEFS, body),
    geo,
  };
}

// ─── 3. The Sahyadri forts: Shivneri to Raigad ──────────────────────────────────────────────────
function sahyadri() {
  const geo = { west: 72.5, east: 75.1, south: 17.55, north: 19.5 };
  const m = geoMap(geo);
  const coast = [
    [19.5, 72.74],
    [19.25, 72.78],
    [19.0, 72.82],
    [18.9, 72.93],
    [18.75, 72.88],
    [18.6, 72.87],
    [18.35, 72.95],
    [18.05, 73.02],
    [17.8, 73.1],
    [17.55, 73.17],
  ];
  const ridge = [
    [19.5, 73.72],
    [19.3, 73.7],
    [19.05, 73.55],
    [18.75, 73.42],
    [18.45, 73.43],
    [18.2, 73.55],
    [17.92, 73.66],
    [17.55, 73.74],
  ];
  const range = ridge
    .map(([a, b]) => [a, b - 0.17])
    .concat(
      ridge
        .slice()
        .reverse()
        .map(([a, b]) => [a, b + 0.24]),
    );
  const spur = [
    [18.42, 73.55],
    [18.36, 73.8],
    [18.31, 74.15],
    [18.25, 74.15],
    [18.28, 73.8],
    [18.32, 73.55],
  ];
  const junnar = [
    [19.35, 73.75],
    [19.25, 74.05],
    [19.1, 74.05],
    [19.15, 73.75],
  ];
  const konkan = coast.concat(
    ridge
      .slice()
      .reverse()
      .map(([a, b]) => [a, b - 0.1]),
  );
  let body = `<rect width="${m.W}" height="${r1(m.H)}" fill="#F3EAD2"/>`;
  body += bumps(
    [
      [0, 0],
      [m.W, 0],
      [m.W, m.H],
      [0, m.H],
    ],
    { fill: "#EEDFBD", stroke: "#DCC79A", size: 15, density: 0.25, step: 56, seed: 18 },
  );
  body += `<path d="${smooth(konkan.map(m.P), true)}" fill="#E1EDCB"/>`;
  body += trees(konkan.map(m.P), { a: "#AFCF98", b: "#97BF82", size: 5, density: 0.35, step: 26, seed: 14 });
  body += sea(m, coast, [
    [17.55, 72.5],
    [19.5, 72.5],
  ]);
  body += waves(
    m,
    coast.concat([
      [17.55, 72.5],
      [19.5, 72.5],
    ]),
    15,
  );
  body += `<path d="${smooth(range.map(m.P), true)}" fill="#D9E3C2"/>`;
  body += mountains(range.map(m.P), { light: "#BBCF9F", dark: "#92AF78", size: 20, step: 25, tall: 1.05, seed: 41 });
  body += mountains(spur.map(m.P), { light: "#C9D5A8", dark: "#A6B985", size: 15, step: 22, seed: 42, density: 0.9 });
  body += mountains(junnar.map(m.P), { light: "#C9D5A8", dark: "#A6B985", size: 15, step: 22, seed: 43, density: 0.9 });
  const R = (pts, w = 2.6, op = 0.75) => river(m, pts, w, op);
  body += R([
    [19.07, 73.55],
    [18.9, 73.9],
    [18.65, 74.3],
    [18.5, 74.9],
    [18.4, 75.1],
  ]); // Bhima
  body += R([
    [18.4, 73.58],
    [18.44, 73.77],
    [18.53, 73.87],
    [18.6, 74.35],
  ]); // Mutha
  body += R([
    [18.12, 73.7],
    [18.1, 74.2],
    [17.95, 74.6],
    [17.85, 75.1],
  ]); // Nira
  body += R([
    [17.92, 73.66],
    [17.95, 73.89],
    [17.68, 74.0],
    [17.55, 74.08],
  ]); // Krishna
  body += R([
    [17.93, 73.62],
    [18.08, 73.42],
    [17.98, 73.05],
  ]); // Savitri
  body += R([
    [18.5, 73.38],
    [18.43, 73.12],
    [18.55, 72.93],
  ]); // Kundalika
  body += R([
    [18.8, 73.4],
    [19.24, 73.13],
    [19.2, 72.96],
  ]); // Ulhas
  body += graticule(geo, m, 0.5);
  const L = (lat, lon, t, o) => {
    const [x, y] = m.P([lat, lon]);
    return label(x, y, t, o);
  };
  body += L(18.95, 73.42, "SAHYADRI", { size: 22, ls: 8, rot: -62, op: 0.4 });
  body += L(17.75, 73.42, "KONKAN", { size: 18, ls: 6, rot: -70 });
  body += L(19.2, 74.65, "DESH", { size: 24, ls: 10 });
  body += L(18.2, 72.72, "ARABIAN SEA", { size: 17, ls: 4, rot: -90, fill: "#2F6E9E", op: 0.55 });
  const [mx, my] = m.P([18.95, 72.84]);
  body += `<circle cx="${r1(mx)}" cy="${r1(my)}" r="4" fill="#631654" fill-opacity=".35"/>`;
  body += `<text x="${r1(mx + 8)}" y="${r1(my - 8)}" font-family="Carlito, Calibri, sans-serif" font-size="14" font-weight="700" fill="#631654" fill-opacity=".45">Mumbai (today)</text>`;
  body += `<rect width="${m.W}" height="${r1(m.H)}" fill="url(#light)"/>`;
  return { m, svg: svgDoc(m, "The Sahyadri hills and the Konkan coast (schematic)", SEA_DEFS + LAND_DEFS, body), geo };
}

// ─── 4. The human body: heart, lungs and the two circuits (diagram, x/y in %) ───────────────────
function body() {
  const W = 1000,
    H = 770;
  const m = { W, H };
  const defs = `<radialGradient id="skin" cx=".45" cy=".3" r=".8"><stop offset="0" stop-color="#FFF6F2"/><stop offset="1" stop-color="#F4E3E6"/></radialGradient>
<radialGradient id="lung" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#FBD9E0"/><stop offset="1" stop-color="#EDB3C1"/></radialGradient>
<radialGradient id="heart" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="#F06A78"/><stop offset="1" stop-color="#B8283D"/></radialGradient>
<radialGradient id="liver" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#E9B7A8"/><stop offset="1" stop-color="#D49884"/></radialGradient>
<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="11" cy="11" r="1.6" fill="#631654" fill-opacity=".08"/></pattern>`;
  let s = `<rect width="${W}" height="${H}" fill="#FBF7FA"/><rect width="${W}" height="${H}" fill="url(#dots)"/>`;
  // soft floor shadow and the figure
  s += `<ellipse cx="500" cy="752" rx="150" ry="12" fill="#3D0E37" opacity=".08"/>`;
  const limbs = [
    ["M395 215L356 330L346 470", 46],
    ["M605 215L644 330L654 470", 46],
    ["M456 500L451 620L453 738", 66],
    ["M544 500L549 620L547 738", 66],
    ["M500 140V200", 46],
  ];
  const torso =
    "M405 198Q500 178 595 198Q627 208 630 250L614 470Q602 522 500 526Q398 522 386 470L370 250Q373 208 405 198Z";
  const fig = (c, add) =>
    limbs
      .map(
        ([d, w]) =>
          `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w + add}" stroke-linecap="round" stroke-linejoin="round"/>`,
      )
      .join("") +
    `<path d="${torso}" fill="${c}" stroke="${c}" stroke-width="${add}"/>` +
    `<circle cx="500" cy="98" r="${52 + add / 2}" fill="${c}"/>`;
  s += `<g>${fig("#E2C6CF", 6)}${fig("#FBEDEE", 0)}</g>`;
  s += `<path d="${torso}" fill="url(#skin)"/>`;
  // body organs (faint, for place): liver, stomach, intestines, kidneys
  s += `<path d="M430 400c30-14 80-14 100-4 8 14-2 30-30 34-30 4-62 0-74-10-6-8-4-16 4-20z" fill="url(#liver)" opacity=".75"/>`;
  s += `<path d="M548 396c22-6 44 4 46 22s-18 34-40 30c-14-2-18-14-14-26 2-10 0-22 8-26z" fill="#F0C9B8" opacity=".8"/>`;
  s += `<path d="M450 450c40-10 80-10 104 0 10 30 6 62-10 76-30 14-66 14-90 0-14-18-16-50-4-76z" fill="#F3D4C8" opacity=".75"/>`;
  s += `<path d="M462 470c20 8 40-8 60 0s30 8 30 8M460 496c26 8 44-8 64 0s26 6 26 6" fill="none" stroke="#E2B4A4" stroke-width="5" stroke-linecap="round" opacity=".7"/>`;
  // capillary beds (the body's cells): head, arms, legs
  const cap = (d) =>
    `<path d="${d}" fill="none" stroke="#C792A8" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round" opacity=".7"/>`;
  s += cap("M470 70q30 -14 60 0M462 100q38 -14 76 0M470 128q30 -10 60 0");
  s += cap("M440 640q-6 30 0 60M460 640q0 34 0 70M540 640q0 34 0 70M560 640q6 30 0 60");
  s += cap("M372 380q-8 40-14 80M628 380q8 40 14 80");
  // lungs behind the heart (the person's right lung is on our left)
  s += `<path d="M470 222c-30-10-62 4-74 40-14 44-16 96-6 130 8 22 34 26 58 18 22-8 30-30 30-60z" fill="url(#lung)" stroke="#D88EA2" stroke-width="3"/>`;
  s += `<path d="M534 222c30-10 62 4 74 40 14 44 16 96 6 130-8 22-34 26-58 18-12-4-18-16-20-30 16 0 24-10 22-24-2-16-14-24-26-26z" fill="url(#lung)" stroke="#D88EA2" stroke-width="3"/>`;
  // airways
  s += `<path d="M500 168v52M500 220l-28 18M500 220l30 16" stroke="#E7B9C6" stroke-width="9" stroke-linecap="round" fill="none"/>`;
  s += `<path d="M430 270q-14 20-16 48M440 300q-10 24-6 56M574 270q14 20 18 48M566 300q10 24 6 56" stroke="#E2A3B4" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>`;
  // great vessels behind the heart (pale, the journey draws the blood itself)
  const v = (d, c, w = 14) =>
    `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity=".5"/>`;
  s += v("M478 186V262", "#8FA5E6"); // superior vena cava
  s += v("M452 700C455 560 465 470 463 350L472 300", "#8FA5E6"); // inferior vena cava
  s += v("M548 700C550 560 560 470 575 400L578 280", "#F09AA6"); // descending aorta
  s += v("M540 300C530 240 535 215 556 210C574 207 580 232 578 280", "#F09AA6", 16); // aortic arch
  s += v("M505 328L509 262C512 240 540 228 575 238C598 246 610 262 612 282", "#8FA5E6", 13); // pulmonary artery
  s += v("M509 262C500 244 470 238 446 250", "#8FA5E6", 10);
  s += v("M590 300C575 292 566 284 556 280", "#F09AA6", 9); // pulmonary vein
  // the heart: four chambers (the person's right side is on our left)
  s += `<path d="M452 270c4-26 30-34 52-26 14-16 50-20 70-4 26 20 26 56 10 88-14 30-42 54-70 70-30-22-56-50-64-82-4-16-2-32 2-46z" fill="url(#heart)" stroke="#8E1F33" stroke-width="3"/>`;
  s += `<path d="M512 250c6 40 14 90 22 148" stroke="#8E1F33" stroke-width="4" fill="none" opacity=".55"/>`; // septum
  s += `<path d="M456 306c30 6 70 4 132-6" stroke="#8E1F33" stroke-width="3" fill="none" stroke-dasharray="6 5" opacity=".55"/>`; // AV line
  const ch = (cx, cy, rx, ry, c) =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${c}" stroke="#fff" stroke-width="2.5" opacity=".9"/>`;
  s += ch(478, 284, 22, 18, "#7E94DC"); // right atrium (blue: oxygen-poor)
  s += ch(498, 338, 26, 28, "#6D84D2"); // right ventricle
  s += ch(552, 280, 20, 16, "#F27E8C"); // left atrium (red: oxygen-rich)
  s += ch(546, 342, 26, 32, "#E2556A"); // left ventricle (thick wall)
  s += `<path d="M528 316c-4 30 0 56 16 72M566 318c6 30 2 52-12 70" stroke="#7D1A2C" stroke-width="5" fill="none" opacity=".35"/>`;
  s += `<ellipse cx="510" cy="330" rx="92" ry="22" fill="#fff" opacity=".07"/>`;
  return { m, svg: svgDoc({ W, H }, "The human body: heart, lungs and blood vessels (diagram)", defs, s) };
}

// ─── write ──────────────────────────────────────────────────────────────────────────────────────
const jobs = [
  ["c09-social-rivers-journey", "ganga.svg", ganga()],
  ["c09-social-rivers-journey", "godavari.svg", godavari()],
  ["c07-social-shivaji-journey", "sahyadri.svg", sahyadri()],
  ["c10-science-blood-circulation", "body.svg", body()],
];
for (const [id, name, out] of jobs) {
  fs.mkdirSync(path.join(ACT, id), { recursive: true });
  fs.writeFileSync(path.join(ACT, id, name), out.svg);
  console.log(
    `${id}/${name}  ${(out.svg.length / 1024).toFixed(0)} KB` +
      (out.geo ? `  geo ${JSON.stringify(out.geo)}  aspect ${out.m.aspect.toFixed(3)}` : ""),
  );
}
