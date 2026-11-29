// Shared drawing helpers for the Guided Journey base maps (CLAUDE.md §11): schematic terrain, sea,
// rivers, mountains, labels and the SVG wrapper. Used by tools/journey-maps.js and
// tools/journey-maps-subjects.js. All art is our own (Maqsusi EduTech), drawn in code; no boundaries.
// ─── helpers ────────────────────────────────────────────────────────────────────────────────────
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const r1 = (v) => Math.round(v * 10) / 10;
export function geoMap(geo) {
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
export function smooth(pts, closed) {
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
export function area(m, line, corners) {
  const d = smooth(line.map(m.P));
  return d + corners.map((c) => "L" + m.P(c).map(r1).join(" ")).join("") + "Z";
}
export function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i],
      [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// little lit mountains (light face, shade face, optional snow) scattered inside a polygon
export function mountains(poly, opt) {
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
export function bumps(poly, opt) {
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
export function trees(poly, opt) {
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
export function graticule(geo, m, every) {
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
export function label(x, y, t, o = {}) {
  return `<text class="ml" x="${r1(x)}" y="${r1(y)}" text-anchor="middle"${o.rot ? ` transform="rotate(${o.rot} ${r1(x)} ${r1(y)})"` : ""} font-family="Caladea, Cambria, Georgia, serif" font-style="italic" font-weight="700" font-size="${o.size || 22}" letter-spacing="${o.ls == null ? 4 : o.ls}" fill="${o.fill || "#631654"}" fill-opacity="${o.op || 0.34}">${t}</text>`;
}
export const FILTERS = `<filter id="soft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="6"/></filter>`;
export function svgDoc(m, title, defs, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${m.W} ${r1(m.H)}" role="img" aria-label="${title}">
<!-- ${title}. Original MagicTouch art (Maqsusi EduTech), drawn in code by tools/journey-maps.js.
     Schematic, not to scale; no national or state boundaries are drawn. -->
<defs>${FILTERS}${defs}</defs>
${body}
</svg>
`;
}
// a river line on the base map: soft blue, with a pale bank
export function river(m, pts, w, op) {
  const d = smooth(pts.map(m.P));
  return (
    `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w + 3}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>` +
    `<path d="${d}" fill="none" stroke="#6FAEDB" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`
  );
}
export function sea(m, coast, corners) {
  const d = area(m, coast, corners);
  let s = `<path d="${d}" fill="url(#sea)"/>`;
  // shallow water and a white surf line along the coast
  const c = smooth(coast.map(m.P));
  s += `<path d="${c}" fill="none" stroke="#BFE0F2" stroke-width="22" stroke-linecap="round" opacity=".8"/>`;
  s += `<path d="${c}" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity=".9"/>`;
  return s;
}
export function waves(m, area, seed) {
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
export const SEA_DEFS = `<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#CFE7F4"/><stop offset="1" stop-color="#9FCCE8"/></linearGradient>`;
export const LAND_DEFS = `<linearGradient id="land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F3F5E6"/><stop offset="1" stop-color="#E7EFD4"/></linearGradient>
<radialGradient id="light" cx=".2" cy="0" r="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
