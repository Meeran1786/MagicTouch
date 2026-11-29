// Base maps and diagrams for the Guided Journey subject rollout (CLAUDE.md §11): Maths, Physics,
// Chemistry, Biology, History and Geography. Written by tools/journey-maps.js.
//
// All art is our own (Maqsusi EduTech), drawn in code. The two geographic maps (India, south Gujarat)
// are SCHEMATIC terrain sketches: sea, mountains, plateaus, faint rivers and region names, with NO
// national or state boundaries and no country outline on land. The diagrams use [x, y] in % of the
// picture; GEOM below holds the numbers the journeys are authored from, so a point in an activity file
// lands exactly on the drawing.
import {
  r1,
  geoMap,
  smooth,
  area,
  mountains,
  bumps,
  trees,
  graticule,
  label,
  svgDoc,
  river,
  sea,
  waves,
  SEA_DEFS,
  LAND_DEFS,
} from "./journey-art.js";

// ─── geometry the journeys are authored from (pixels in each diagram's own viewBox) ─────────────
export const GEOM = {
  tangents: { W: 1000, H: 625, O: [380, 330], r: 170, P: [822, 330] },
  parabola: { W: 1000, H: 625, V: [360, 312], s: 32, a: 2 },
  lens: { W: 1000, H: 625, axis: 330, x: 520, cm: 14, f: 10 },
  projectile: { W: 1000, H: 625, O: [110, 560], s: 19 },
  metals: { W: 1000, H: 625, x: [110, 300, 500, 690, 880], y: 400 },
  hydrogen: { W: 1000, H: 625, top: 70, bottom: 510, x0: 140, x1: 600, sy: 575, sx0: 330, sx1: 790 },
  digestion: { W: 1000, H: 770 },
  reflex: { W: 1000, H: 625, cord: [800, 330], R: 120 },
  india: { west: 66.5, east: 93.5, south: 5.5, north: 32.5 },
  gujarat: { west: 70.9, east: 74.4, south: 20.55, north: 23.25 },
};
// energy of the hydrogen atom's level n (Bohr model) in eV, and where that level sits on the diagram
export const hydrogenE = (n) => -13.6 / (n * n);
export const hydrogenY = (E) => GEOM.hydrogen.top + (-E / 13.6) * (GEOM.hydrogen.bottom - GEOM.hydrogen.top);
// a wavelength in nm on the visible strip of the spectrum (400 to 700 nm)
export const spectrumX = (nm) => GEOM.hydrogen.sx0 + ((nm - 400) / 300) * (GEOM.hydrogen.sx1 - GEOM.hydrogen.sx0);

const PAPER_DEFS = `<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="11" cy="11" r="1.6" fill="#631654" fill-opacity=".08"/></pattern>
<radialGradient id="light" cx=".2" cy="0" r="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>
<filter id="drop" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="7" flood-color="#3D0E37" flood-opacity=".16"/></filter>`;
const paper = (W, H, bg = "#FBF7FA") =>
  `<rect width="${W}" height="${H}" fill="${bg}"/><rect width="${W}" height="${H}" fill="url(#dots)"/>`;
// small sans-serif caption that fades back when the camera zooms in (class "ml")
const tag = (x, y, t, o = {}) =>
  `<text class="ml" x="${r1(x)}" y="${r1(y)}" text-anchor="${o.anchor || "middle"}" font-family="Carlito, Calibri, sans-serif" font-weight="700" font-size="${o.size || 18}" fill="${o.fill || "#631654"}" fill-opacity="${o.op || 0.55}">${t}</text>`;
// graph paper: minor and major lines, aligned to an origin
function graph(W, H, ox, oy, s, major) {
  let g = "";
  for (let x = ox % s; x <= W; x += s) {
    const big = Math.round((x - ox) / s) % major === 0;
    g += `<path d="M${r1(x)} 0V${H}" stroke="#631654" stroke-opacity="${big ? 0.1 : 0.045}" stroke-width="${big ? 1.4 : 1}"/>`;
  }
  for (let y = oy % s; y <= H; y += s) {
    const big = Math.round((y - oy) / s) % major === 0;
    g += `<path d="M0 ${r1(y)}H${W}" stroke="#631654" stroke-opacity="${big ? 0.1 : 0.045}" stroke-width="${big ? 1.4 : 1}"/>`;
  }
  return g;
}

// ─── Maths 1. Tangents from an external point (Class 10, Circles) ───────────────────────────────
function tangents() {
  const { W, H, O, r, P } = GEOM.tangents;
  let s = paper(W, H, "#FDFBFC") + graph(W, H, O[0], O[1], 34, 5);
  // a compass and a pencil, in the outer frame
  s += `<g opacity=".55" transform="translate(905 92) rotate(18)"><path d="M0 -60L-26 40M0 -60L22 40" stroke="#8A6E86" stroke-width="7" stroke-linecap="round"/><circle cx="0" cy="-62" r="10" fill="#B59AB0"/><path d="M-26 40l-4 16" stroke="#3D0E37" stroke-width="4" stroke-linecap="round"/><path d="M22 40l2 14" stroke="#8A6E86" stroke-width="3"/></g>`;
  s += `<g opacity=".5" transform="translate(70 560) rotate(-28)"><rect x="-70" y="-9" width="130" height="18" rx="3" fill="#F3A328"/><path d="M60 -9l26 9-26 9z" fill="#F6D6A6"/><path d="M80 -2l6 2-6 2z" fill="#3D0E37"/><rect x="-82" y="-9" width="14" height="18" rx="3" fill="#E7A0B4"/></g>`;
  // the circle and its centre, lightly in pencil (the journey inks over them)
  s += `<circle cx="${O[0]}" cy="${O[1]}" r="${r}" fill="#F7F1F5" fill-opacity=".6" stroke="#631654" stroke-opacity=".28" stroke-width="3"/>`;
  s += `<circle cx="${O[0]}" cy="${O[1]}" r="5" fill="#631654" fill-opacity=".5"/>`;
  s += `<circle cx="${P[0]}" cy="${P[1]}" r="5" fill="#631654" fill-opacity=".5"/>`;
  s += `<rect width="${W}" height="${H}" fill="url(#light)"/>`;
  return { svg: svgDoc({ W, H }, "Tangents to a circle from an outside point (diagram)", PAPER_DEFS, s) };
}

// ─── Maths 2. The parabola as a locus (Inter 1st year, Conic sections) ──────────────────────────
function parabola() {
  const { W, H, V, s: u, a } = GEOM.parabola;
  let s = paper(W, H, "#FDFBFC") + graph(W, H, V[0], V[1], u, 2);
  // axes with numbers every 2 units
  s += `<path d="M40 ${V[1]}H965M${V[0]} 20V605" stroke="#631654" stroke-opacity=".55" stroke-width="2.5"/>`;
  s += `<path d="M965 ${V[1]}l-14 -7v14zM${V[0]} 20l-7 14h14z" fill="#631654" fill-opacity=".55"/>`;
  for (let k = -8; k <= 18; k += 2) {
    if (!k) continue;
    const x = V[0] + k * u;
    if (x < 50 || x > 940) continue;
    s += `<path d="M${x} ${V[1] - 6}v12" stroke="#631654" stroke-opacity=".5" stroke-width="2"/>`;
    s += tag(x, V[1] + 26, String(k).replace("-", "−"), { size: 15, op: 0.5 });
  }
  for (let k = -8; k <= 8; k += 2) {
    if (!k) continue;
    const y = V[1] - k * u;
    s += `<path d="M${V[0] - 6} ${y}h12" stroke="#631654" stroke-opacity=".5" stroke-width="2"/>`;
    s += tag(V[0] - 12, y + 5, String(k).replace("-", "−"), { size: 15, op: 0.5, anchor: "end" });
  }
  s += tag(952, V[1] - 14, "x", { size: 20, op: 0.6 });
  s += tag(V[0] + 16, 36, "y", { size: 20, op: 0.6, anchor: "start" });
  // the directrix x = −a and the focus (a, 0)
  const dx = V[0] - a * u;
  s += `<path d="M${dx} 24V601" stroke="#E96E24" stroke-width="4" stroke-dasharray="12 9" stroke-linecap="round" opacity=".8"/>`;
  s += tag(dx - 10, 46, "directrix  x = −2", { size: 17, op: 0.75, anchor: "end", fill: "#B4521A" });
  s += `<circle cx="${V[0] + a * u}" cy="${V[1]}" r="9" fill="#CC3054" opacity=".85"/>`;
  s += tag(V[0] + a * u, V[1] + 54, "F (2, 0)", { size: 17, op: 0.75, fill: "#A3203F" });
  s += `<rect width="${W}" height="${H}" fill="url(#light)"/>`;
  return { svg: svgDoc({ W, H }, "The parabola y squared = 8x: focus and directrix (diagram)", PAPER_DEFS, s) };
}

// ─── Physics 1. Image by a convex lens (Class 10, Light) ────────────────────────────────────────
function lens() {
  const { W, H, axis, x, cm, f } = GEOM.lens;
  const defs =
    PAPER_DEFS +
    `<linearGradient id="glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#CFE7F4" stop-opacity=".55"/><stop offset=".45" stop-color="#EEF8FD" stop-opacity=".95"/><stop offset="1" stop-color="#A9D3EC" stop-opacity=".6"/></linearGradient>
<linearGradient id="bench" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D9B58E"/><stop offset="1" stop-color="#B88B62"/></linearGradient>`;
  let s = paper(W, H);
  // the optical bench, with a ruler edge
  s += `<rect x="30" y="566" width="940" height="34" rx="8" fill="url(#bench)" filter="url(#drop)"/>`;
  for (let k = 0; k <= 66; k++) {
    const tx = 40 + k * cm;
    s += `<path d="M${tx} 566v${k % 5 ? 7 : 14}" stroke="#6B4A2E" stroke-opacity=".55" stroke-width="1.5"/>`;
  }
  // the principal axis
  s += `<path d="M30 ${axis}H970" stroke="#631654" stroke-opacity=".5" stroke-width="2.2" stroke-dasharray="14 7"/>`;
  s += tag(962, axis - 12, "principal axis", { size: 15, op: 0.45, anchor: "end" });
  // the lens: a lit biconvex glass on a stand
  const hh = 165;
  s += `<path d="M${x} ${axis - hh}Q${x + 46} ${axis} ${x} ${axis + hh}Q${x - 46} ${axis} ${x} ${axis - hh}Z" fill="url(#glass)" stroke="#5FA4CF" stroke-width="3" filter="url(#drop)"/>`;
  s += `<path d="M${x - 8} ${axis - 120}q-10 50 -4 96" stroke="#fff" stroke-width="6" stroke-linecap="round" fill="none" opacity=".8"/>`;
  s += `<path d="M${x} ${axis + hh}V566" stroke="#8A6E86" stroke-width="8"/><rect x="${x - 34}" y="554" width="68" height="14" rx="5" fill="#8A6E86"/>`;
  // focus marks: F and 2F on each side
  const marks = [
    [x - 2 * f * cm, "2F₁"],
    [x - f * cm, "F₁"],
    [x, "O"],
    [x + f * cm, "F₂"],
    [x + 2 * f * cm, "2F₂"],
  ];
  for (const [mx, t] of marks) {
    s += `<circle cx="${mx}" cy="${axis}" r="5.5" fill="#631654" opacity=".6"/>`;
    s += tag(mx + (t === "O" ? 20 : 0), axis + 30, t, { size: 18, op: 0.6 });
  }
  s += `<rect width="${W}" height="${H}" fill="url(#light)"/>`;
  return { svg: svgDoc({ W, H }, "A convex lens on an optical bench with its foci (diagram)", defs, s) };
}

// ─── Physics 2. A projectile (Inter 1st year, Motion in a plane) ────────────────────────────────
function projectile() {
  const { W, H, O, s: k } = GEOM.projectile;
  const defs =
    PAPER_DEFS +
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E6F2FA"/><stop offset="1" stop-color="#FBF7FA"/></linearGradient>
<linearGradient id="grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9FD08A"/><stop offset="1" stop-color="#6FB46A"/></linearGradient>
<radialGradient id="ball" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#F06A78"/><stop offset="1" stop-color="#A3203F"/></radialGradient>`;
  let s = `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
  // soft clouds in the outer frame
  const cloud = (cx, cy, sc) =>
    `<g opacity=".8" transform="translate(${cx} ${cy}) scale(${sc})"><ellipse cx="0" cy="0" rx="46" ry="20" fill="#fff"/><ellipse cx="-26" cy="4" rx="28" ry="16" fill="#fff"/><ellipse cx="22" cy="-10" rx="30" ry="20" fill="#fff"/></g>`;
  s += cloud(120, 90, 1) + cloud(880, 70, 0.8);
  // height scale on the left, every 5 m
  for (let m = 0; m <= 15; m += 5) {
    const y = O[1] - m * k;
    s += `<path d="M${O[0] - 10} ${y}H${W - 40}" stroke="#631654" stroke-opacity="${m ? 0.07 : 0}" stroke-width="1.4" stroke-dasharray="5 7"/>`;
    if (m) s += tag(O[0] - 16, y + 6, m + " m", { size: 15, op: 0.5, anchor: "end" });
  }
  // the ground
  s += `<rect x="0" y="${O[1]}" width="${W}" height="${H - O[1]}" fill="url(#grass)"/>`;
  s += `<path d="M0 ${O[1]}H${W}" stroke="#4E9A53" stroke-width="3"/>`;
  for (let m = 5; m <= 45; m += 5) {
    const x = O[0] + m * k;
    if (x > W - 30) break;
    s += `<path d="M${x} ${O[1]}v10" stroke="#2F6B34" stroke-width="2.4"/>`;
    s += tag(x, O[1] + 34, m + " m", { size: 15, op: 0.65, fill: "#1F4D23" });
  }
  // the ball at the start, with its contact shadow
  s += `<ellipse cx="${O[0]}" cy="${O[1] + 4}" rx="18" ry="5" fill="#2F6B34" opacity=".35"/>`;
  s += `<circle cx="${O[0]}" cy="${O[1] - 11}" r="11" fill="url(#ball)"/><path d="M${O[0] - 7} ${O[1] - 18}q7 7 0 14" stroke="#fff" stroke-width="1.5" fill="none" opacity=".7"/>`;
  return { svg: svgDoc({ W, H }, "A ball thrown across a field: projectile motion (diagram)", defs, s) };
}

// ─── Chemistry 1. Getting a metal from its ore (Class 10, Metals and non-metals) ────────────────
function metals() {
  const { W, H, x, y } = GEOM.metals;
  const defs =
    PAPER_DEFS +
    `<linearGradient id="brick" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E9A27C"/><stop offset="1" stop-color="#C76D4B"/></linearGradient>
<linearGradient id="steel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9AA6B5"/><stop offset=".5" stop-color="#D8DEE6"/><stop offset="1" stop-color="#8994A3"/></linearGradient>
<linearGradient id="liquid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7FC4E8"/><stop offset="1" stop-color="#3F8FC4"/></linearGradient>
<radialGradient id="fire" cx=".5" cy=".8" r=".8"><stop offset="0" stop-color="#FBD064"/><stop offset=".5" stop-color="#F3A328"/><stop offset="1" stop-color="#E96E24" stop-opacity="0"/></radialGradient>`;
  let s = paper(W, H);
  // the floor
  s += `<rect x="0" y="${y + 80}" width="${W}" height="${H - y - 80}" fill="#EFE6EC"/><path d="M0 ${y + 80}H${W}" stroke="#D9C8D4" stroke-width="3"/>`;
  // the activity series across the top
  const chips = [
    ["K", 0],
    ["Na", 0],
    ["Ca", 0],
    ["Mg", 0],
    ["Al", 0],
    ["Zn", 1],
    ["Fe", 1],
    ["Pb", 1],
    ["Cu", 1],
    ["Hg", 2],
    ["Ag", 2],
    ["Au", 2],
  ];
  const cc = ["#CC3054", "#E96E24", "#2FA86A"];
  chips.forEach(([t, g], i) => {
    const cx = 150 + i * 62 + g * 26;
    s += `<rect x="${cx - 25}" y="40" width="50" height="40" rx="10" fill="${cc[g]}" fill-opacity=".16" stroke="${cc[g]}" stroke-opacity=".5" stroke-width="2"/>`;
    s += tag(cx, 67, t, { size: 19, op: 0.8, fill: "#3D0E37" });
  });
  s += tag(274, 110, "high reactivity: electrolysis", { size: 15, op: 0.6, fill: "#A3203F" });
  s += tag(589, 110, "middle: heat, then carbon", { size: 15, op: 0.6, fill: "#B4521A" });
  s += tag(845, 110, "low: found free or easy", { size: 15, op: 0.6, fill: "#1F7A4B" });
  s += tag(80, 67, "Activity series", { size: 15, op: 0.5, anchor: "middle" });
  // the conveyor that joins the stations
  s += `<path d="M${x[0]} ${y + 40}H${x[4]}" stroke="#CDBFD6" stroke-width="16" stroke-linecap="round"/>`;
  s += `<path d="M${x[0]} ${y + 40}H${x[4]}" stroke="#fff" stroke-width="3" stroke-dasharray="4 14" opacity=".8"/>`;
  // 1 mine: a hill with a tunnel and ore rocks
  s += `<path d="M${x[0] - 100} ${y + 80}Q${x[0] - 40} ${y - 120} ${x[0] + 60} ${y + 80}Z" fill="#C9B79A" filter="url(#drop)"/>`;
  s += `<path d="M${x[0] - 28} ${y + 80}v-46a24 24 0 0 1 48 0v46z" fill="#4A3B47"/><path d="M${x[0] - 34} ${y + 34}h60" stroke="#8A6A4A" stroke-width="7"/>`;
  for (const [dx, dy, rr, c] of [
    [-62, 60, 12, "#8E7A8A"],
    [-44, 66, 9, "#B07A3A"],
    [40, 64, 11, "#7E8A96"],
    [52, 52, 8, "#B07A3A"],
  ])
    s += `<circle cx="${x[0] + dx}" cy="${y + dy}" r="${rr}" fill="${c}"/>`;
  // 2 concentration: a froth flotation tank
  s += `<rect x="${x[1] - 62}" y="${y - 50}" width="124" height="118" rx="12" fill="url(#steel)" filter="url(#drop)"/>`;
  s += `<rect x="${x[1] - 52}" y="${y - 30}" width="104" height="88" rx="8" fill="url(#liquid)"/>`;
  for (let k = 0; k < 9; k++)
    s += `<circle cx="${x[1] - 44 + k * 11}" cy="${y - 34 + (k % 2) * 6}" r="${7 + (k % 3)}" fill="#fff" stroke="#BFD9EA" stroke-width="1.5"/>`;
  s += `<path d="M${x[1] - 20} ${y + 50}q20 -16 40 0" stroke="#6B5A66" stroke-width="5" fill="none"/>`;
  // 3 roasting / calcination: a brick kiln with fire and fumes
  s += `<path d="M${x[2] - 70} ${y + 80}V${y - 30}Q${x[2]} ${y - 96} ${x[2] + 70} ${y - 30}V${y + 80}Z" fill="url(#brick)" filter="url(#drop)"/>`;
  for (let k = 0; k < 4; k++)
    s += `<path d="M${x[2] - 70} ${y - 6 + k * 22}H${x[2] + 70}" stroke="#A9573A" stroke-width="2" opacity=".5"/>`;
  s += `<path d="M${x[2] - 34} ${y + 80}v-38a34 34 0 0 1 68 0v38z" fill="#3D0E37"/><ellipse cx="${x[2]}" cy="${y + 52}" rx="30" ry="30" fill="url(#fire)"/>`;
  s += `<rect x="${x[2] + 30}" y="${y - 120}" width="22" height="70" fill="#A9573A"/>`;
  s += `<path d="M${x[2] + 41} ${y - 126}q-14 -18 4 -34t0 -36" stroke="#B9AEB6" stroke-width="10" fill="none" stroke-linecap="round" opacity=".7"/>`;
  // 4 reduction: a tall furnace fed with coke (carbon)
  s += `<path d="M${x[3] - 50} ${y + 80}L${x[3] - 38} ${y - 140}H${x[3] + 38}L${x[3] + 50} ${y + 80}Z" fill="url(#steel)" filter="url(#drop)"/>`;
  s += `<path d="M${x[3] - 38} ${y - 140}H${x[3] + 38}" stroke="#6B7584" stroke-width="6"/>`;
  s += `<rect x="${x[3] - 26}" y="${y - 6}" width="52" height="64" rx="6" fill="#3D0E37"/><ellipse cx="${x[3]}" cy="${y + 40}" rx="22" ry="22" fill="url(#fire)"/>`;
  for (let k = 0; k < 5; k++)
    s += `<circle cx="${x[3] - 18 + k * 9}" cy="${y - 150 - (k % 2) * 7}" r="6" fill="#2E2A30"/>`;
  s += `<path d="M${x[3] + 40} ${y + 66}h34v8h-30" fill="#F3A328" stroke="#E96E24" stroke-width="2"/>`;
  // 5 refining: an electrolytic tank with two plates and a cell
  s += `<rect x="${x[4] - 70}" y="${y - 40}" width="140" height="110" rx="10" fill="#E8F3FA" stroke="#9FB6C6" stroke-width="3" filter="url(#drop)"/>`;
  s += `<rect x="${x[4] - 66}" y="${y - 14}" width="132" height="80" rx="6" fill="#6FB7E0" opacity=".75"/>`;
  s += `<rect x="${x[4] - 46}" y="${y - 70}" width="18" height="120" rx="3" fill="#B87333"/><rect x="${x[4] + 28}" y="${y - 70}" width="14" height="120" rx="3" fill="#D9824A"/>`;
  s += `<path d="M${x[4] - 37} ${y - 70}V${y - 110}H${x[4] - 14}M${x[4] + 14} ${y - 110}H${x[4] + 35}V${y - 70}" stroke="#3D0E37" stroke-width="3" fill="none"/>`;
  s += `<rect x="${x[4] - 14}" y="${y - 124}" width="28" height="28" rx="4" fill="#631654"/><path d="M${x[4] - 6} ${y - 110}h12M${x[4]} ${y - 116}v12" stroke="#fff" stroke-width="2.5"/>`;
  // station captions
  ["Mine", "Concentrate", "Heat", "Reduce", "Refine"].forEach((t, i) => {
    s += tag(x[i], y + 118, t, { size: 18, op: 0.6 });
  });
  s += `<rect width="${W}" height="${H}" fill="url(#light)"/>`;
  return {
    svg: svgDoc(
      { W, H },
      "From ore to pure metal: mine, concentration, heating, reduction, refining (diagram)",
      defs,
      s,
    ),
  };
}

// ─── Chemistry 2. Energy levels and the hydrogen spectrum (Inter 1st year, Structure of atom) ────
function hydrogen() {
  const { W, H, x0, x1, sy, sx0, sx1 } = GEOM.hydrogen;
  const defs =
    PAPER_DEFS +
    `<linearGradient id="vis" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7A3FB0"/><stop offset=".2" stop-color="#3F66C9"/><stop offset=".38" stop-color="#2FA8C9"/><stop offset=".5" stop-color="#2FA86A"/><stop offset=".64" stop-color="#E5D33A"/><stop offset=".8" stop-color="#E96E24"/><stop offset="1" stop-color="#CC2430"/></linearGradient>
<radialGradient id="nuc" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#F06A78"/><stop offset="1" stop-color="#A3203F"/></radialGradient>`;
  let s = paper(W, H);
  // energy axis
  s += `<path d="M${x0 - 40} ${GEOM.hydrogen.bottom + 20}V50" stroke="#631654" stroke-opacity=".5" stroke-width="2.5"/><path d="M${x0 - 40} 44l-7 14h14z" fill="#631654" fill-opacity=".5"/>`;
  s += tag(x0 - 52, 300, "Energy (eV)", { size: 16, op: 0.55, anchor: "middle" }).replace(
    "<text ",
    `<text transform="rotate(-90 ${x0 - 52} 300)" `,
  );
  // the levels n = 1 … 6 and the edge of the atom (n = ∞, E = 0)
  for (let n = 1; n <= 6; n++) {
    const E = hydrogenE(n),
      y = hydrogenY(E);
    s += `<path d="M${x0} ${r1(y)}H${x1}" stroke="#631654" stroke-opacity="${n === 1 ? 0.7 : 0.45}" stroke-width="${n === 1 ? 4 : 2.5}" stroke-linecap="round"/>`;
    if (n <= 4) {
      s += tag(x1 + 12, y + 6, "n = " + n, { size: 16, op: 0.65, anchor: "start" });
      s += tag(x0 - 48, y + 5, E.toFixed(2).replace("-", "−"), { size: 13, op: 0.55, anchor: "end" });
    }
  }
  s += `<path d="M${x0} ${GEOM.hydrogen.top}H${x1}" stroke="#631654" stroke-opacity=".3" stroke-width="2" stroke-dasharray="8 6"/>`;
  s += tag(x1 + 12, GEOM.hydrogen.top - 2, "n = ∞  (0 eV)", { size: 14, op: 0.5, anchor: "start" });
  // the visible spectrum strip with the four Balmer lines
  s += `<rect x="${sx0}" y="${sy - 18}" width="${sx1 - sx0}" height="36" rx="6" fill="#241A2A"/>`;
  s += `<rect x="${sx0}" y="${sy - 18}" width="${sx1 - sx0}" height="36" rx="6" fill="url(#vis)" opacity=".18"/>`;
  for (const [nm, c] of [
    [656, "#E2302F"],
    [486, "#2FB5D6"],
    [434, "#4E5BE0"],
    [410, "#8A4CD0"],
  ]) {
    const lx = spectrumX(nm);
    s += `<rect x="${r1(lx - 2.5)}" y="${sy - 16}" width="5" height="32" fill="${c}"/>`;
  }
  s += tag(sx0 - 8, sy + 6, "UV", { size: 14, op: 0.5, anchor: "end" });
  s += tag(sx1 + 8, sy + 6, "IR", { size: 14, op: 0.5, anchor: "start" });
  s += tag((sx0 + sx1) / 2, sy - 26, "Visible light (nm)", { size: 14, op: 0.5 });
  // a Bohr-model atom on the right (schematic, orbits not to scale)
  const [ax, ay] = [770, 290];
  for (let n = 1; n <= 4; n++)
    s += `<circle cx="${ax}" cy="${ay}" r="${26 * n + 4}" fill="none" stroke="#631654" stroke-opacity="${0.3 - n * 0.04}" stroke-width="2" stroke-dasharray="${n === 1 ? "0" : "6 6"}"/>`;
  s += `<circle cx="${ax}" cy="${ay}" r="12" fill="url(#nuc)"/>`;
  s += `<circle cx="${ax + 34}" cy="${ay}" r="7" fill="#3F66C9"/>`;
  s += tag(ax, ay + 140, "Bohr model · not to scale", { size: 14, op: 0.45 });
  s += `<rect width="${W}" height="${H}" fill="url(#light)"/>`;
  return { svg: svgDoc({ W, H }, "Energy levels of the hydrogen atom and its spectrum (diagram)", defs, s) };
}

// ─── Biology 1. The digestive system (Class 10, Life processes) ──────────────────────────────────
// the food's path, in pixels of the 1000 × 770 diagram (the journey steps use the same points in %)
export const GUT = {
  mouth: [
    [500, 112],
    [500, 140],
    [500, 172],
  ],
  gullet: [
    [500, 172],
    [501, 250],
    [504, 300],
    [508, 338],
  ],
  stomach: [
    [508, 338],
    [545, 340],
    [580, 360],
    [592, 396],
    [572, 424],
    [530, 430],
    [496, 424],
  ],
  small: [
    [496, 424],
    [470, 440],
    [474, 472],
    [540, 476],
    [566, 494],
    [540, 508],
    [456, 508],
    [446, 530],
    [554, 536],
    [566, 558],
    [540, 572],
    [446, 574],
    [418, 590],
  ],
  large: [
    [418, 590],
    [406, 540],
    [406, 470],
    [440, 452],
    [560, 452],
    [596, 470],
    [598, 540],
    [588, 600],
    [548, 626],
    [516, 638],
  ],
  end: [
    [516, 638],
    [506, 660],
    [500, 680],
  ],
};
function digestion() {
  const { W, H } = GEOM.digestion;
  const defs =
    PAPER_DEFS +
    `<radialGradient id="skin" cx=".45" cy=".3" r=".8"><stop offset="0" stop-color="#FFF6F2"/><stop offset="1" stop-color="#F4E3E6"/></radialGradient>
<radialGradient id="liver" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#C98370"/><stop offset="1" stop-color="#A65E4C"/></radialGradient>
<radialGradient id="stom" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#F7C3BD"/><stop offset="1" stop-color="#E39A94"/></radialGradient>`;
  let s = paper(W, H);
  s += `<ellipse cx="500" cy="752" rx="170" ry="12" fill="#3D0E37" opacity=".08"/>`;
  // the figure: head, neck, torso, arms (front view)
  const torso =
    "M392 206Q500 186 608 206Q640 216 642 258L628 560Q620 660 560 712Q500 740 440 712Q380 660 372 560L358 258Q360 216 392 206Z";
  const fig = (c, add) =>
    `<path d="M372 230L330 360L320 560M628 230L670 360L680 560" fill="none" stroke="${c}" stroke-width="${48 + add}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M500 140V210" stroke="${c}" stroke-width="${54 + add}" stroke-linecap="round"/>` +
    `<path d="${torso}" fill="${c}" stroke="${c}" stroke-width="${add}"/>` +
    `<ellipse cx="500" cy="92" rx="${58 + add / 2}" ry="${64 + add / 2}" fill="${c}"/>`;
  s += `<g>${fig("#E2C6CF", 6)}${fig("#FBEDEE", 0)}</g>`;
  s += `<path d="${torso}" fill="url(#skin)"/>`;
  // face: eyes and the mouth with teeth
  s += `<circle cx="478" cy="80" r="5" fill="#6B5A66"/><circle cx="522" cy="80" r="5" fill="#6B5A66"/>`;
  s += `<path d="M478 112q22 18 44 0q-22 6-44 0z" fill="#C94F64"/><path d="M484 113h32" stroke="#fff" stroke-width="3"/>`;
  // salivary glands (faint)
  s += `<ellipse cx="452" cy="122" rx="12" ry="9" fill="#F3C9A8" opacity=".9"/><ellipse cx="548" cy="122" rx="12" ry="9" fill="#F3C9A8" opacity=".9"/>`;
  // the canal as a pale tube (the journey draws the food over it)
  const tube = (pts, w) => {
    const d = smooth(pts);
    return (
      `<path d="${d}" fill="none" stroke="#E7B3B8" stroke-width="${w + 6}" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="${d}" fill="none" stroke="#F8D7D6" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  };
  // liver and gall bladder (on the person's right, our left), above the stomach
  s += `<path d="M396 318c40-24 120-26 148-8 10 18-6 46-40 56-40 12-92 10-110-4-10-12-8-34 2-44z" fill="url(#liver)" opacity=".85"/>`;
  s += `<ellipse cx="478" cy="372" rx="12" ry="9" fill="#7FB069"/>`;
  s += tube(GUT.large, 30);
  s += tube(GUT.small, 16);
  s += tube(GUT.gullet, 14);
  // stomach: a J-shaped bag
  s += `<path d="M506 332c36-12 78 4 90 38 12 34-6 64-46 66-26 2-44-4-56-14-8-10 6-18 22-16 24 2 40-8 40-28 0-22-22-30-46-28z" fill="url(#stom)" stroke="#D28780" stroke-width="3"/>`;
  // pancreas under the stomach
  s += `<path d="M512 444c26-8 60-8 82 2-4 10-30 14-54 12-16-2-26-6-28-14z" fill="#F3D08A" stroke="#D8AE5C" stroke-width="2"/>`;
  s += tube(GUT.end, 14);
  s += `<rect width="${W}" height="${H}" fill="url(#light)"/>`;
  return { svg: svgDoc({ W, H }, "The human digestive system: mouth to anus (diagram)", defs, s) };
}

// ─── Biology 2. The reflex arc (Class 10, Control and coordination) ─────────────────────────────
export const NERVE = {
  sensory: [
    [118, 404],
    [200, 384],
    [330, 368],
    [470, 352],
    [600, 318],
    [690, 262],
    [752, 280],
    [776, 304],
  ],
  relay: [
    [776, 304],
    [796, 326],
    [812, 350],
    [826, 366],
  ],
  motor: [
    [826, 366],
    [800, 400],
    [742, 430],
    [640, 432],
    [560, 418],
    [520, 404],
  ],
  brain: [
    [800, 300],
    [800, 200],
    [804, 120],
    [820, 80],
  ],
};
function reflex() {
  const { W, H, cord, R } = GEOM.reflex;
  const defs =
    PAPER_DEFS +
    `<linearGradient id="arm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FBE3DA"/><stop offset="1" stop-color="#EFC6BA"/></linearGradient>
<radialGradient id="flame" cx=".5" cy=".75" r=".7"><stop offset="0" stop-color="#FFF4C2"/><stop offset=".45" stop-color="#FBD064"/><stop offset="1" stop-color="#E96E24"/></radialGradient>
<radialGradient id="cordg" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#EDE2EA"/></radialGradient>
<radialGradient id="musc" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#E98A8F"/><stop offset="1" stop-color="#C45A64"/></radialGradient>`;
  let s = paper(W, H);
  // the candle under the fingertip
  s += `<rect x="96" y="508" width="44" height="80" rx="6" fill="#F7F1F5" stroke="#D9C8D4" stroke-width="2" filter="url(#drop)"/>`;
  s += `<path d="M118 508v-12" stroke="#3D0E37" stroke-width="3"/><path d="M118 432c18 22 22 44 6 62-6 6-18 6-24-2-12-16-4-38 18-60z" fill="url(#flame)"/>`;
  s += `<ellipse cx="118" cy="590" rx="44" ry="7" fill="#3D0E37" opacity=".1"/>`;
  // the arm: hand on the left, the elbow, the upper arm going to the shoulder
  s += `<path d="M86 398c10-22 40-30 70-24l130 -6 150 -18 140 -30 40 30 -10 60 -150 30 -160 4 -130 8c-30 2-74-14-80-54z" fill="url(#arm)" stroke="#DDB0A4" stroke-width="3" filter="url(#drop)"/>`;
  s += `<path d="M92 400c-12 -6 -20 4 -14 12 6 8 16 6 22 2" fill="#FBE3DA" stroke="#DDB0A4" stroke-width="2"/>`;
  // the biceps (the effector muscle)
  s += `<path d="M440 368c30-24 100-30 130-12 10 20-14 40-60 46-40 4-64-8-70-34z" fill="url(#musc)" opacity=".9"/>`;
  // receptors in the fingertip skin
  for (const [rx, ry] of [
    [104, 396],
    [118, 408],
    [132, 400],
  ])
    s += `<circle cx="${rx}" cy="${ry}" r="4.5" fill="#E96E24" opacity=".75"/>`;
  // the spinal cord in cross-section, with its grey matter
  s += `<circle cx="${cord[0]}" cy="${cord[1]}" r="${R}" fill="url(#cordg)" stroke="#B59AB0" stroke-width="4" filter="url(#drop)"/>`;
  s += `<path d="M${cord[0] - 60} ${cord[1] - 70}c30 10 40 40 60 50 20-10 30-40 60-50 -6 40 -26 60 -40 70 14 10 40 30 44 74 -30 -8 -50 -36 -64 -54 -14 18 -34 46 -64 54 4 -44 30 -64 44 -74 -14 -10 -34 -30 -40 -70z" fill="#D9C2D3" stroke="#B59AB0" stroke-width="2"/>`;
  s += `<circle cx="${cord[0]}" cy="${cord[1]}" r="6" fill="#B59AB0"/>`;
  // the dorsal root ganglion (where sensory cell bodies sit)
  s += `<ellipse cx="690" cy="262" rx="20" ry="14" fill="#E9C6DD" stroke="#B59AB0" stroke-width="2"/>`;
  // the nerve tracks, faint (the journey draws the impulse along them)
  const track = (pts) =>
    `<path d="${smooth(pts)}" fill="none" stroke="#B59AB0" stroke-width="5" stroke-linecap="round" stroke-dasharray="2 8" opacity=".7"/>`;
  s += track(NERVE.sensory) + track(NERVE.relay) + track(NERVE.motor);
  s += `<path d="${smooth(NERVE.brain)}" fill="none" stroke="#B59AB0" stroke-width="4" stroke-dasharray="2 10" opacity=".5"/>`;
  // the brain, small, top right
  s += `<g transform="translate(850 70)" opacity=".85"><path d="M-40 10c-8-26 10-46 34-44 10-14 40-14 50 2 24 0 34 26 22 44 6 16-8 32-28 28-10 12-38 12-48 0-20 4-36-12-30-30z" fill="#EBC3D6" stroke="#C792A8" stroke-width="3"/><path d="M-20 -6q14 10 4 24M8 -16q-6 18 8 30M30 0q-10 10 0 22" stroke="#C792A8" stroke-width="2.5" fill="none"/></g>`;
  s += tag(cord[0], cord[1] + R + 34, "Spinal cord (cross-section)", { size: 16, op: 0.55 });
  s += tag(260, 470, "Arm", { size: 16, op: 0.5 });
  s += `<rect width="${W}" height="${H}" fill="url(#light)"/>`;
  return { svg: svgDoc({ W, H }, "The reflex arc: fingertip, spinal cord and arm muscle (diagram)", defs, s) };
}

// ─── Geography / History. India, schematic: monsoon winds and Gandhi's journeys ─────────────────
function india() {
  const geo = GEOM.india;
  const m = geoMap(geo);
  const coast = [
    [25.35, 66.5],
    [24.85, 67.0],
    [24.1, 67.4],
    [23.7, 68.2],
    [23.35, 68.55],
    [22.85, 69.3],
    [22.95, 70.1],
    [22.5, 70.05],
    [22.35, 69.2],
    [22.2, 68.97],
    [21.65, 69.6],
    [20.9, 70.35],
    [20.72, 71.0],
    [21.1, 71.8],
    [21.75, 72.2],
    [22.25, 72.55],
    [21.7, 72.65],
    [21.1, 72.68],
    [20.4, 72.83],
    [19.0, 72.82],
    [17.0, 73.28],
    [15.4, 73.8],
    [14.8, 74.1],
    [12.9, 74.83],
    [11.25, 75.77],
    [9.95, 76.25],
    [8.5, 76.95],
    [8.08, 77.55],
    [8.8, 78.15],
    [9.28, 79.15],
    [10.3, 79.85],
    [11.93, 79.83],
    [13.08, 80.29],
    [14.4, 80.15],
    [15.8, 80.9],
    [16.2, 81.25],
    [16.6, 82.3],
    [17.0, 82.35],
    [17.69, 83.3],
    [18.33, 84.1],
    [19.26, 84.9],
    [19.8, 85.83],
    [20.26, 86.67],
    [21.0, 86.95],
    [21.62, 87.5],
    [21.62, 88.15],
    [21.6, 89.0],
    [22.0, 90.0],
    [22.4, 90.8],
    [22.3, 91.8],
    [21.4, 91.98],
    [20.8, 92.3],
    [20.0, 92.95],
    [19.6, 93.5],
  ];
  const lanka = [
    [9.82, 80.05],
    [9.3, 80.6],
    [8.57, 81.23],
    [7.72, 81.7],
    [6.9, 81.86],
    [6.12, 81.15],
    [5.93, 80.6],
    [6.03, 80.22],
    [6.93, 79.85],
    [8.0, 79.8],
    [8.9, 79.9],
  ];
  const foot = [
    [32.5, 74.6],
    [32.0, 75.6],
    [31.0, 76.8],
    [30.3, 77.9],
    [29.3, 79.6],
    [28.6, 80.9],
    [27.6, 83.2],
    [27.1, 85.2],
    [26.7, 87.5],
    [26.75, 89.0],
    [26.8, 91.5],
    [27.3, 93.5],
  ];
  const deccan = [
    [22.5, 73.8],
    [23.2, 80],
    [22.5, 84.5],
    [19.2, 84.0],
    [16.4, 80.6],
    [12.8, 78.8],
    [11.2, 77.0],
    [13.0, 75.8],
    [16.0, 74.5],
    [19.5, 73.9],
  ];
  const thar = [
    [29.5, 70.0],
    [29.0, 73.0],
    [27.0, 74.0],
    [25.3, 72.6],
    [24.8, 70.5],
    [26.5, 69.6],
  ];
  const ghats = [
    [21.0, 73.2],
    [19.0, 73.25],
    [17.0, 73.6],
    [15.3, 74.1],
    [13.0, 75.2],
    [11.4, 76.2],
    [10.0, 77.0],
    [8.6, 77.25],
    [8.6, 76.95],
    [10.0, 76.6],
    [11.4, 75.9],
    [13.0, 74.95],
    [15.3, 73.95],
    [17.0, 73.4],
    [19.0, 73.0],
    [21.0, 72.95],
  ];
  let body = `<rect width="${m.W}" height="${r1(m.H)}" fill="url(#land)"/>`;
  body += `<path d="${smooth(deccan.map(m.P), true)}" fill="#F1E6CB"/>`;
  body += bumps(deccan.map(m.P), { fill: "#E9D9B4", stroke: "#D9C495", size: 14, density: 0.4, seed: 5, step: 50 });
  body += `<path d="${smooth(thar.map(m.P), true)}" fill="#F6E7C4"/>`;
  body += bumps(thar.map(m.P), { fill: "#F2DDAF", stroke: "#E2C58C", size: 10, density: 0.5, seed: 8, step: 34 });
  body += sea(m, coast, [
    [5.5, 93.5],
    [5.5, 66.5],
  ]);
  body += waves(
    m,
    coast.concat([
      [5.5, 93.5],
      [5.5, 66.5],
    ]),
    9,
  );
  body += `<path d="${smooth(lanka.map(m.P), true)}" fill="url(#land)" stroke="#fff" stroke-width="3"/>`;
  body += trees(lanka.map(m.P), { a: "#9CC489", b: "#86B577", size: 5, density: 0.5, seed: 4 });
  body += mountains(ghats.map(m.P), { light: "#CFE0BC", dark: "#A9C793", size: 9, step: 16, density: 0.8, seed: 13 });
  body += `<path d="${area(m, foot, [
    [32.5, 93.5],
    [32.5, 66.5],
  ])}" fill="#E4DCE8" opacity=".9"/>`;
  body += mountains(
    foot
      .concat([
        [32.5, 93.5],
        [32.5, 74.6],
      ])
      .map(m.P),
    {
      light: "#DDD2E4",
      dark: "#C2B2CE",
      size: 16,
      step: 34,
      density: 0.6,
      snow: (y) => y < m.P([30.5, 80])[1],
      seed: 21,
    },
  );
  const R = (pts, w = 2.4, op = 0.7) => river(m, pts, w, op);
  body += R([
    [30.0, 78.2],
    [27.4, 79.6],
    [25.42, 81.88],
    [25.3, 83.0],
    [25.6, 85.1],
    [25.2, 87.0],
    [24.8, 87.92],
    [23.9, 88.3],
    [22.57, 88.36],
    [21.7, 88.1],
  ]); // Ganga
  body += R([
    [30.5, 78.0],
    [28.6, 77.25],
    [27.2, 78.0],
    [25.42, 81.88],
  ]); // Yamuna
  body += R([
    [27.9, 93.5],
    [27.0, 93.0],
    [26.18, 91.75],
    [26.0, 89.8],
    [24.3, 89.8],
    [23.8, 89.75],
  ]); // Brahmaputra
  body += R([
    [32.5, 71.6],
    [29.0, 70.6],
    [26.0, 68.4],
    [24.4, 67.4],
  ]); // Indus
  body += R([
    [22.67, 81.75],
    [23.1, 79.9],
    [22.8, 77.7],
    [22.0, 75.0],
    [21.7, 72.98],
  ]); // Narmada
  body += R([
    [19.93, 73.53],
    [19.1, 76.0],
    [18.9, 79.0],
    [18.0, 80.9],
    [17.0, 81.8],
    [16.6, 82.25],
  ]); // Godavari
  body += R([
    [17.9, 73.65],
    [16.8, 74.6],
    [16.5, 77.0],
    [16.3, 78.3],
    [16.6, 79.6],
    [16.0, 81.0],
    [15.8, 81.1],
  ]); // Krishna
  body += R([
    [12.4, 75.5],
    [12.3, 76.6],
    [12.1, 77.6],
    [11.3, 78.8],
    [11.0, 79.6],
    [11.1, 79.85],
  ]); // Kaveri
  body += graticule(geo, m, 5);
  const L = (lat, lon, t, o) => {
    const [x, y] = m.P([lat, lon]);
    return label(x, y, t, o);
  };
  body += L(31.2, 86.0, "HIMALAYA", { size: 30, ls: 10, op: 0.4 });
  body += L(26.6, 82.2, "GANGA PLAINS", { size: 22, ls: 5 });
  body += L(27.4, 71.4, "THAR DESERT", { size: 20, ls: 4, fill: "#8A6A2A", op: 0.45 });
  body += L(18.0, 77.6, "DECCAN PLATEAU", { size: 22, ls: 5 });
  body += L(14.5, 70.2, "ARABIAN SEA", { size: 26, ls: 6, fill: "#2F6E9E", op: 0.55 });
  body += L(15.0, 88.0, "BAY OF BENGAL", { size: 26, ls: 6, fill: "#2F6E9E", op: 0.55 });
  body += L(7.0, 72.5, "INDIAN OCEAN", { size: 24, ls: 6, fill: "#2F6E9E", op: 0.5 });
  body += L(13.6, 75.0, "Western Ghats", { size: 16, ls: 1, op: 0.42, rot: -68 });
  body += L(7.6, 82.9, "Sri Lanka", { size: 16, ls: 1, op: 0.42 });
  body += `<rect width="${m.W}" height="${r1(m.H)}" fill="url(#light)"/>`;
  return {
    m,
    svg: svgDoc(
      m,
      "India and its seas: mountains, plateaus and rivers (schematic, no boundaries)",
      SEA_DEFS + LAND_DEFS,
      body,
    ),
    geo,
  };
}

// ─── History. South Gujarat, schematic: the Salt March from Sabarmati to Dandi ──────────────────
function gujarat() {
  const geo = GEOM.gujarat;
  const m = geoMap(geo);
  const gulf = [
    [22.32, 72.55],
    [22.15, 72.7],
    [21.9, 72.6],
    [21.7, 72.56],
    [21.6, 72.62],
    [21.35, 72.66],
    [21.1, 72.64],
    [20.89, 72.8],
    [20.7, 72.86],
    [20.55, 72.9],
    [20.55, 70.9],
    [20.75, 70.9],
    [20.87, 71.37],
    [21.08, 71.8],
    [21.2, 72.1],
    [21.77, 72.18],
    [22.1, 72.36],
  ];
  let body = `<rect width="${m.W}" height="${r1(m.H)}" fill="url(#land)"/>`;
  // the Saurashtra uplands and the hills to the east (soft bumps)
  const saur = [
    [23.0, 70.9],
    [22.6, 71.6],
    [21.8, 71.75],
    [21.2, 71.5],
    [20.95, 70.9],
  ];
  body += `<path d="${smooth(saur.map(m.P), true)}" fill="#EFE4C6"/>`;
  body += bumps(saur.map(m.P), { fill: "#E6D6AE", stroke: "#D6C190", size: 16, density: 0.45, seed: 6 });
  const east = [
    [23.25, 73.9],
    [23.25, 74.4],
    [20.55, 74.4],
    [20.55, 73.6],
    [21.5, 73.7],
    [22.4, 73.95],
  ];
  body += `<path d="${smooth(east.map(m.P), true)}" fill="#E3EDCF"/>`;
  body += trees(east.map(m.P), { a: "#9CC489", b: "#86B577", size: 6, density: 0.22, seed: 4 });
  const gp = gulf.map(m.P);
  body += `<path d="${smooth(gp, true)}" fill="url(#sea)"/>`;
  body += `<path d="${smooth(gp, true)}" fill="none" stroke="#fff" stroke-width="3.5" opacity=".9"/>`;
  body += waves(m, gulf, 12);
  const R = (pts, w = 3.2, op = 0.8) => river(m, pts, w, op);
  body += R([
    [23.25, 72.75],
    [23.03, 72.58],
    [22.7, 72.5],
    [22.36, 72.5],
  ]); // Sabarmati
  body += R([
    [23.25, 73.95],
    [22.9, 73.4],
    [22.6, 73.1],
    [22.3, 72.9],
    [22.17, 72.7],
  ]); // Mahi
  body += R([
    [21.95, 74.4],
    [21.85, 73.8],
    [21.75, 73.3],
    [21.7, 72.98],
    [21.64, 72.64],
  ]); // Narmada
  body += R([
    [21.25, 74.4],
    [21.2, 73.6],
    [21.25, 73.1],
    [21.17, 72.83],
    [21.1, 72.66],
  ]); // Tapi
  body += graticule(geo, m, 1);
  const L = (lat, lon, t, o) => {
    const [x, y] = m.P([lat, lon]);
    return label(x, y, t, o);
  };
  body += L(21.35, 71.95, "GULF OF KHAMBHAT", { size: 17, ls: 3, fill: "#2F6E9E", op: 0.55, rot: -60 });
  body += L(20.72, 71.8, "ARABIAN SEA", { size: 22, ls: 6, fill: "#2F6E9E", op: 0.55 });
  body += L(22.2, 71.3, "SAURASHTRA", { size: 20, ls: 5 });
  body += L(22.55, 73.55, "Mahi", { size: 15, ls: 1, fill: "#2F6E9E", op: 0.5 });
  body += L(21.9, 73.65, "Narmada", { size: 15, ls: 1, fill: "#2F6E9E", op: 0.5 });
  body += L(21.33, 73.65, "Tapi", { size: 15, ls: 1, fill: "#2F6E9E", op: 0.5 });
  body += L(22.85, 72.3, "Sabarmati", { size: 15, ls: 1, fill: "#2F6E9E", op: 0.5, rot: 70 });
  body += `<rect width="${m.W}" height="${r1(m.H)}" fill="url(#light)"/>`;
  return {
    m,
    svg: svgDoc(m, "South Gujarat: Sabarmati to Dandi (schematic, no boundaries)", SEA_DEFS + LAND_DEFS, body),
    geo,
  };
}

// ─── what tools/journey-maps.js writes ──────────────────────────────────────────────────────────
export const subjectJobs = () => {
  const ind = india();
  return [
    ["c10-maths-tangents-journey", "tangents.svg", tangents()],
    ["c11-maths-parabola-journey", "parabola.svg", parabola()],
    ["c10-science-lens-journey", "lens.svg", lens()],
    ["c11-physics-projectile-journey", "projectile.svg", projectile()],
    ["c10-science-metals-journey", "metals.svg", metals()],
    ["c11-chemistry-hydrogen-journey", "hydrogen.svg", hydrogen()],
    ["c10-science-digestion-journey", "digestion.svg", digestion()],
    ["c10-science-reflex-journey", "reflex.svg", reflex()],
    ["c10-social-nationalism-journey", "india.svg", ind],
    ["c10-social-nationalism-journey", "gujarat.svg", gujarat()],
    ["c09-social-monsoon-journey", "india.svg", ind],
  ];
};
