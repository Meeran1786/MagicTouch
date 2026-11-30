// MagicTouch Contextual Stage & Living Backdrop System (CLAUDE.md §9, frozen 2026-11-28).
// Every activity stands on a living, age-appropriate habitat instead of an empty white stage.
//
//   import { Backdrops } from "/shared/scene-backdrops.js";       (also window.MagicBackdrops)
//
// Two layers inside any stage (.st-stage, or the left column of the split screen):
//   1. Base     /assets/backdrops/<scene>.webp (or the activity's "backdropImage") when the file is
//               there (object-fit: cover, soft edge vignette); otherwise a layered SVG habitat drawn
//               in code at the stage's own aspect ratio, so it stays crisp on a 16:9 projector.
//   2. Ambient  one canvas of light life over either base: drifting clouds, butterflies, pollen,
//               falling leaves, birds, bubbles and fish, twinkling stars, lab bokeh, dust in a lamp's
//               beam, swaying grass, vines and seaweed. ≤ 24 particles (8 on MAGICTOUCH_LOW_SPEC),
//               still with prefers-reduced-motion, paused while the page is hidden.
// The centre 60 % of the stage stays clean (back-row legibility); depth and framing live in the
// outer 40 %. The scene taxonomy and auto-fallback by class + subject are in scene-themes.js.
//
//   Backdrops.use(activity)            the engine names the open activity (studioFrame reads it)
//   Backdrops.active()                 that activity, or null
//   Backdrops.mount(host, activity, {scene, sketch, eggs})   → controller or null ("backdrop": "none")
//       c.scene                        the theme drawn
//       c.setScene(name)               cross-fades to another theme (a picture card's own "scene")
//       c.wake(x, y)                   Sketch → Colour: colour floods out from the tap (client px)
//       c.sleep()                      back to the quiet sepia sketch (next card)
//       c.alive                        true once woken (always true without the sketch state)
//       c.stop()                       removes the backdrop and stops its loop
//   Backdrops.attach(area, activity)   watches area and puts the backdrop behind every split-screen
//                                      stage column a class template draws; returns stop()
//   Backdrops.fitPicture(box, img, style)   removes the "white-box sticker": a picture on a white
//                                      ground multiplies into the habitat, a photograph sits in a
//                                      rounded storybook window, a cut-out keeps its soft shadow
// Early years and Classes 1–2 also get classroom Easter eggs: tap the sun (it glows and chimes), a
// cloud (it puffs) or a flower (petals float up). All sound goes through MagicAudio (§8).
import { ME, PALETTE } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";
import {
  THEMES,
  THEME_NAMES,
  tierOf,
  sketchLevel,
  wantsSketch,
  resolveScene,
  themeName,
  placementOf,
  backdropModeOf,
} from "./scene-themes.js";

const H = 900; // every scene is drawn 900 units high and as wide as the stage's aspect ratio
const PROPS = "<!--props-->"; // in a framed class stage, middle and senior scenes stop here (props would be cut)
const MAX_PARTICLES = 24;
const MAX_FX = 16;
const P = PALETTE;

// ─── tiny helpers ──────────────────────────────────────────────────────────────────────────────
let seq = 0;
function seeded(name) {
  let h = 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return function () {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f1 = (n) => Math.round(n * 10) / 10;
function stops(list) {
  return list
    .map((s) => `<stop offset="${s[0]}" stop-color="${s[1]}"${s[2] !== undefined ? ` stop-opacity="${s[2]}"` : ""}/>`)
    .join("");
}
const lin = (id, list, x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops(list)}</linearGradient>`;
const rad = (id, list, cx = 0.5, cy = 0.5, r = 0.5) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops(list)}</radialGradient>`;

/** Shared gradients for one drawing (ids carry a unique prefix so two drawings never clash). */
function baseDefs(u) {
  return (
    rad(u + "sh", [
      [0, P.plumDark, 0.22],
      [1, P.plumDark, 0],
    ]) +
    lin(u + "cl", [
      [0, "#FFFFFF"],
      [0.65, "#FFFFFF"],
      [1, "#E9EEF8"],
    ]) +
    rad(
      u + "sun",
      [
        [0, "#FFF6C9"],
        [0.55, P.yellow],
        [1, P.amber],
      ],
      0.4,
      0.38,
      0.62,
    ) +
    rad(u + "glow", [
      [0, P.yellow, 0.55],
      [1, P.yellow, 0],
    ]) +
    lin(u + "leaf", [
      [0, "#62C98A"],
      [1, "#1F8A55"],
    ]) +
    lin(
      u + "trunk",
      [
        [0, "#8A5A3B"],
        [0.5, "#A9744D"],
        [1, "#6E4329"],
      ],
      1,
      0,
    )
  );
}
const shadow = (u, x, y, rx, ry = rx * 0.18) =>
  `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="url(#${u}sh)"/>`;

// Easter-egg pieces: an outer <g> places them, the inner .sb-e is what bounces (WAAPI).
function egg(eggs, k, fx, x, y, r, label, inner) {
  const i = eggs.length;
  eggs.push({ i, k, fx, x, y, r, label });
  return `<g transform="translate(${f1(x)} ${f1(y)})"><g class="sb-e" data-egg="${i}">${inner}</g></g>`;
}
function sun(u, eggs, x, y, r) {
  let rays = "";
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    rays += `<line x1="${f1(Math.cos(a) * r * 1.25)}" y1="${f1(Math.sin(a) * r * 1.25)}" x2="${f1(Math.cos(a) * r * 1.6)}" y2="${f1(Math.sin(a) * r * 1.6)}"/>`;
  }
  return egg(
    eggs,
    "sun",
    "glow",
    x,
    y,
    r * 1.5,
    "Sun",
    `<circle r="${r * 2.4}" fill="url(#${u}glow)"/><g stroke="${P.amber}" stroke-width="${f1(r * 0.12)}" stroke-linecap="round" opacity="0.8">${rays}</g>` +
      `<circle r="${r}" fill="url(#${u}sun)"/><circle cx="${f1(-r * 0.32)}" cy="${f1(-r * 0.34)}" r="${f1(r * 0.22)}" fill="#fff" opacity="0.5"/>`,
  );
}
function cloudShape(u, s) {
  return (
    `<g transform="scale(${s})"><ellipse cx="0" cy="34" rx="118" ry="16" fill="${P.plum}" opacity="0.06"/>` +
    `<path d="M-110 20 C-128 20 -132 -8 -108 -12 C-104 -40 -62 -46 -48 -26 C-38 -62 22 -66 34 -30 C54 -48 96 -36 92 -6 C124 -6 126 22 100 22 Z" fill="url(#${u}cl)"/>` +
    `<path d="M-84 -18 C-70 -34 -52 -30 -46 -20" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity="0.9"/></g>`
  );
}
function cloud(u, eggs, x, y, s, isEgg = true) {
  if (!isEgg) return `<g transform="translate(${f1(x)} ${f1(y)})">${cloudShape(u, s)}</g>`;
  return egg(eggs, "cloud", "puff", x, y, 80 * s, "Cloud", cloudShape(u, s));
}
function flowerShape(col, s) {
  let petals = "";
  for (let k = 0; k < 5; k++) {
    const a = (k * Math.PI * 2) / 5 - Math.PI / 2;
    petals += `<ellipse cx="${f1(Math.cos(a) * 15)}" cy="${f1(Math.sin(a) * 15)}" rx="13" ry="10" transform="rotate(${f1((a * 180) / Math.PI)} ${f1(Math.cos(a) * 15)} ${f1(Math.sin(a) * 15)})" fill="${col}"/>`;
  }
  return (
    `<g transform="scale(${s})"><path d="M0 18 C4 60 -6 90 0 130" stroke="#2F8F57" stroke-width="6" fill="none" stroke-linecap="round"/>` +
    `<path d="M0 80 C18 62 36 66 42 70 C30 84 14 88 0 84Z" fill="#3FAF6C"/><path d="M0 100 C-18 84 -34 88 -40 92 C-28 104 -12 106 0 104Z" fill="#2F9A5C"/>` +
    `${petals}<circle r="10" fill="${P.amber}"/><circle cx="-3" cy="-3" r="4" fill="#FFF3C4"/></g>`
  );
}
function flower(eggs, x, y, s, col, isEgg = true) {
  if (!isEgg) return `<g transform="translate(${f1(x)} ${f1(y)})">${flowerShape(col, s)}</g>`;
  return egg(eggs, "flower", "petals", x, y, 34 * s, "Flower", flowerShape(col, s));
}
function tree(u, x, y, s) {
  return (
    `<g transform="translate(${f1(x)} ${f1(y)}) scale(${s})">${shadow(u, 0, 0, 120)}` +
    `<path d="M-16 0 L-11 -150 L11 -150 L16 0Z" fill="url(#${u}trunk)"/>` +
    `<circle cx="-58" cy="-170" r="70" fill="#2F9A5C"/><circle cx="52" cy="-180" r="74" fill="#2B8E54"/>` +
    `<circle cx="0" cy="-232" r="86" fill="url(#${u}leaf)"/><circle cx="-26" cy="-262" r="34" fill="#7FD6A0" opacity="0.45"/></g>`
  );
}
function hills(W, y, rise, col, op = 1) {
  return `<path d="M0 ${y} C${f1(W * 0.18)} ${y - rise} ${f1(W * 0.34)} ${y - rise * 0.2} ${f1(W * 0.5)} ${y + 10} C${f1(W * 0.66)} ${y - rise * 0.3} ${f1(W * 0.84)} ${y - rise} ${W} ${y - 8} L${W} ${H} L0 ${H}Z" fill="${col}" opacity="${op}"/>`;
}
function tuft(x, y, s, col) {
  return `<path transform="translate(${f1(x)} ${f1(y)}) scale(${s})" d="M-30 0 C-26 -30 -20 -46 -14 -60 C-12 -40 -8 -24 -4 0 C0 -36 4 -60 12 -78 C12 -48 12 -22 14 0 C18 -26 26 -42 34 -50 C30 -30 28 -14 30 0Z" fill="${col}"/>`;
}
function blob(cx, cy, r, amp, rnd, n = 28) {
  const ph1 = rnd() * 6.28,
    ph2 = rnd() * 6.28;
  let d = "";
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2;
    const rr = r * (1 + amp * Math.sin(a * 3 + ph1) * 0.6 + amp * Math.sin(a * 5 + ph2) * 0.4);
    d += (k ? "L" : "M") + f1(cx + Math.cos(a) * rr) + " " + f1(cy + Math.sin(a) * rr * 0.72);
  }
  return d + "Z";
}
function grid(W, step, col, op, bold = 0, boldCol = col) {
  let d = "",
    b = "";
  for (let x = 0; x <= W; x += step)
    bold && Math.round(x / step) % bold === 0 ? (b += `M${f1(x)} 0V${H}`) : (d += `M${f1(x)} 0V${H}`);
  for (let y = 0; y <= H; y += step)
    bold && Math.round(y / step) % bold === 0 ? (b += `M0 ${y}H${f1(W)}`) : (d += `M0 ${y}H${f1(W)}`);
  return (
    `<path d="${d}" stroke="${col}" stroke-width="1" opacity="${op}" fill="none"/>` +
    (b ? `<path d="${b}" stroke="${boldCol}" stroke-width="2" opacity="${op * 1.4}" fill="none"/>` : "")
  );
}
function textAt(x, y, t, size, col, op, rot = 0, weight = 700) {
  return `<text x="${f1(x)}" y="${f1(y)}" font-family="Caladea, Cambria, serif" font-size="${size}" font-weight="${weight}" fill="${col}" opacity="${op}" transform="rotate(${rot} ${f1(x)} ${f1(y)})">${t}</text>`;
}

// ─── the scenes: each returns { svg, eggs, decor, amb } ───────────────────────────────────────
// decor = canvas pieces that sway or turn (positions in drawing units); amb = particle counts
const PAINT = {
  meadow(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${lin(u + "sky", [
      [0, "#DDF1FF"],
      [0.62, "#F3FAFF"],
      [1, "#FFF9EC"],
    ])}${lin(u + "h1", [
      [0, "#BFE7C9"],
      [1, "#9ED8B0"],
    ])}${lin(u + "h2", [
      [0, "#8DD3A4"],
      [1, "#5DBB83"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}sky)"/>`;
    s += sun(u, eggs, 150, 150, 62);
    s += cloud(u, eggs, W * 0.34, 108, 0.75) + cloud(u, eggs, W - 300, 150, 0.95);
    s += hills(W, 760, 120, `url(#${u}h1)`) + hills(W, 830, 60, `url(#${u}h2)`);
    s += tuft(60, 900, 1.6, "#3FAF6C") + tuft(W - 70, 900, 1.8, "#2F9A5C") + tuft(W - 190, 900, 1.2, "#4CBF79");
    const cols = [P.magenta, P.orange, P.amber, "#B04FA0", P.magenta];
    s +=
      flower(eggs, 120, 700, 1.25, cols[0]) +
      flower(eggs, 230, 760, 1, cols[1], false) +
      flower(eggs, W - 150, 690, 1.3, cols[3]);
    s += flower(eggs, W - 270, 770, 0.95, cols[2], false) + flower(eggs, W - 60, 790, 0.8, cols[4], false);
    for (let k = 0; k < 10; k++) {
      const x = rnd() < 0.5 ? rnd() * W * 0.22 : W * (0.78 + rnd() * 0.22);
      s += `<circle cx="${f1(x)}" cy="${f1(820 + rnd() * 70)}" r="${f1(5 + rnd() * 5)}" fill="${cols[k % 5]}" opacity="0.8"/>`;
    }
    return { svg: s, decor: [{ k: "grass", col: "rgba(47,154,92,0.5)" }], amb: { butterfly: 3, pollen: 10, cloud: 2 } };
  },
  canopy(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${lin(u + "sky", [
      [0, "#D9F2E1"],
      [0.55, "#F2FBF4"],
      [1, "#FBF8E8"],
    ])}${lin(u + "fr", [
      [0, "#2F9A5C"],
      [1, "#16673E"],
    ])}${lin(u + "fr2", [
      [0, "#55C281"],
      [1, "#2A8A52"],
    ])}${lin(u + "par", [
      [0, "#5ED17E"],
      [1, "#22964F"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}sky)"/>`;
    // light far trees
    for (let k = 0; k < 6; k++) {
      const x = k < 3 ? 40 + k * 110 : W - 40 - (k - 3) * 110;
      s += `<ellipse cx="${x}" cy="${560 + (k % 2) * 40}" rx="120" ry="200" fill="#BFE5CB" opacity="0.6"/>`;
    }
    s += sun(u, eggs, W * 0.74, 64, 38);
    // trunks at both edges
    s += `<path d="M30 ${H} C46 600 20 300 60 0 L150 0 C120 300 140 620 130 ${H}Z" fill="url(#${u}trunk)"/>`;
    s += `<path d="M${W - 40} ${H} C${W - 60} 620 ${W - 30} 300 ${W - 70} 0 L${W - 170} 0 C${W - 136} 320 ${W - 150} 620 ${W - 140} ${H}Z" fill="url(#${u}trunk)"/>`;
    // a small parrot (our own drawing) on a short branch, high on the right trunk
    s += `<path d="M${W - 150} 250 C${W - 190} 244 ${W - 230} 252 ${W - 262} 246" stroke="#7A4A2E" stroke-width="14" stroke-linecap="round" fill="none"/>`;
    s +=
      `<g transform="translate(${W - 215} 248) scale(0.72)">${shadow(u, 0, 8, 40, 6)}<path d="M-6 -6 L-26 70 L-10 72 L4 -2Z" fill="#1F7FA8"/><path d="M4 -4 L-6 78 L8 78 L14 -2Z" fill="${P.magenta}"/>` +
      `<ellipse cx="0" cy="-40" rx="30" ry="42" fill="url(#${u}par)"/><path d="M-22 -50 C-40 -20 -30 10 -8 6 C-18 -14 -16 -34 -22 -50Z" fill="#1E8A4A"/>` +
      `<circle cx="10" cy="-86" r="24" fill="url(#${u}par)"/><path d="M28 -92 C46 -92 48 -72 34 -66 C36 -76 32 -82 26 -80Z" fill="${P.orange}"/>` +
      `<circle cx="16" cy="-92" r="6" fill="#fff"/><circle cx="17" cy="-92" r="3.4" fill="#242430"/><path d="M-4 -70 C6 -64 18 -64 26 -70" stroke="${P.magenta}" stroke-width="4" fill="none"/></g>`;
    // fronds from the top corners
    const frond = (x, y, rot, sc, g) =>
      `<path transform="translate(${f1(x)} ${f1(y)}) rotate(${rot}) scale(${sc})" d="M0 0 C60 20 140 40 240 30 C180 60 90 70 0 0Z M20 6 C40 -30 70 -50 110 -60 C90 -30 60 -10 20 6Z M60 18 C110 -10 160 -20 220 -14 C170 6 120 20 60 18Z" fill="url(#${u}${g})"/>`;
    s +=
      frond(0, 40, 10, 1.4, "fr") +
      frond(0, 150, 26, 1.1, "fr2") +
      frond(W, 30, 170, 1.4, "fr") +
      frond(W, 170, 150, 1.05, "fr2");
    // bushes and hibiscus at the bottom corners
    s += `<ellipse cx="80" cy="${H}" rx="230" ry="150" fill="#2B8E54"/><ellipse cx="${W - 90}" cy="${H}" rx="250" ry="160" fill="#257F4B"/>`;
    s += `<ellipse cx="260" cy="${H + 20}" rx="160" ry="90" fill="#3FAF6C"/><ellipse cx="${W - 300}" cy="${H + 20}" rx="170" ry="96" fill="#3AA566"/>`;
    s += flower(eggs, 210, 770, 1.3, P.magenta) + flower(eggs, W - 230, 760, 1.25, P.orange);
    s += flower(eggs, 330, 820, 0.9, "#E0457B", false) + flower(eggs, W - 360, 820, 0.85, P.amber, false);
    return {
      svg: s,
      decor: [
        { k: "vines", xs: [175, 235, W - 190, W - 280], col: "#2A8A52" },
        { k: "rays", x: W * 0.68, y: -20, a0: 1.75, a1: 2.45, n: 4, col: "255,246,200" },
      ],
      amb: { leaf: 6, pollen: 8, butterfly: 1 },
    };
  },
  farm(W, u, eggs) {
    let s = `<defs>${baseDefs(u)}${lin(u + "sky", [
      [0, "#D4ECFF"],
      [0.6, "#F2F9FF"],
      [1, "#FFF8E8"],
    ])}${lin(u + "h1", [
      [0, "#C9E8B4"],
      [1, "#A9D88F"],
    ])}${lin(u + "h2", [
      [0, "#9CD27E"],
      [1, "#6EB85A"],
    ])}${lin(
      u + "barn",
      [
        [0, "#D84A4F"],
        [1, "#B23A3F"],
      ],
      1,
      0,
    )}${lin(u + "hay", [
      [0, "#F8D77A"],
      [1, "#E0AE45"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}sky)"/>`;
    s += sun(u, eggs, W - 150, 140, 58);
    s += cloud(u, eggs, 330, 120, 0.85) + cloud(u, eggs, W * 0.62, 90, 0.6);
    s += hills(W, 720, 130, `url(#${u}h1)`) + hills(W, 800, 70, `url(#${u}h2)`);
    // barn on the left (kept to the outer fifth: a ground subject stands in the middle)
    s +=
      `<g transform="translate(14 610) scale(0.72)">${shadow(u, 130, 250, 190)}<path d="M0 80 L130 0 L260 80 L260 250 L0 250Z" fill="url(#${u}barn)"/>` +
      `<path d="M-14 86 L130 -12 L274 86" stroke="#F7F1F5" stroke-width="14" fill="none" stroke-linejoin="round"/>` +
      `<rect x="80" y="130" width="100" height="120" fill="#8E2C33"/><path d="M80 130 L180 250 M180 130 L80 250" stroke="#F7F1F5" stroke-width="8"/>` +
      `<rect x="80" y="130" width="100" height="120" fill="none" stroke="#F7F1F5" stroke-width="8"/><rect x="108" y="54" width="44" height="40" rx="4" fill="#F7F1F5"/></g>`;
    // windmill tower on the right (the blades turn on the canvas)
    s += `<g transform="translate(${W - 78} 560) scale(0.8)"><path d="M-24 300 L-10 0 L10 0 L24 300Z" fill="#EADBE5"/><path d="M-24 300 L-10 0 L0 0 L0 300Z" fill="#D9C6D3"/><circle r="12" fill="${P.plum}"/></g>`;
    // haystacks and the fence
    s += `<g transform="translate(${W - 190} 812) scale(0.72)">${shadow(u, 0, 40, 90)}<path d="M-80 40 C-80 -50 80 -50 80 40Z" fill="url(#${u}hay)"/><path d="M-50 0 L-40 30 M0 -20 L4 30 M40 -4 L46 30" stroke="#C9922F" stroke-width="4"/></g>`;
    let fence = "";
    for (let x = 0; x < W; x += 70) {
      if (x > W * 0.22 && x < W * 0.78) continue;
      fence += `<rect x="${x}" y="800" width="14" height="90" rx="4" fill="#C79563"/>`;
    }
    s +=
      `<path d="M0 826 H${f1(W * 0.22)} M0 860 H${f1(W * 0.22)} M${f1(W * 0.78)} 826 H${W} M${f1(W * 0.78)} 860 H${W}" stroke="#B5814F" stroke-width="10"/>` +
      fence;
    s += flower(eggs, 250, 810, 1.05, P.amber) + flower(eggs, W - 300, 830, 0.95, P.magenta);
    return {
      svg: s,
      decor: [
        { k: "windmill", x: W - 78, y: 560, r: 68 },
        { k: "grass", col: "rgba(63,140,60,0.45)" },
      ],
      amb: { cloud: 2, bird: 3, butterfly: 1 },
    };
  },
  sky(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${lin(u + "sky", [
      [0, "#B9DEFF"],
      [0.55, "#E4F3FF"],
      [1, "#FFF6E6"],
    ])}${lin(
      u + "bal",
      [
        [0, P.magenta],
        [0.5, P.orange],
        [1, P.amber],
      ],
      1,
      0,
    )}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}sky)"/>`;
    s += sun(u, eggs, 140, 130, 56);
    s +=
      cloud(u, eggs, W * 0.3, 90, 0.7) +
      cloud(u, eggs, W - 220, 130, 1) +
      cloud(u, eggs, 160, 560, 0.8) +
      cloud(u, eggs, W - 160, 640, 0.75);
    s +=
      cloud(u, eggs, W * 0.5, 820, 1.5, false) +
      cloud(u, eggs, 90, 860, 1.2, false) +
      cloud(u, eggs, W - 120, 870, 1.3, false);
    // hot-air balloon (bobs gently)
    s +=
      `<g transform="translate(${W - 150} 330)"><g class="sb-bob"><path d="M-70 0 C-70 -100 70 -100 70 0 C70 50 20 80 10 100 L-10 100 C-20 80 -70 50 -70 0Z" fill="url(#${u}bal)"/>` +
      `<path d="M-24 -76 C-34 -20 -18 60 -6 100 M24 -76 C34 -20 18 60 6 100" stroke="#fff" stroke-width="6" fill="none" opacity="0.7"/>` +
      `<path d="M-10 100 L-14 130 M10 100 L14 130" stroke="#7A4A2E" stroke-width="3"/><rect x="-18" y="128" width="36" height="26" rx="5" fill="#A9744D"/></g></g>`;
    // kite on the left
    s +=
      `<g transform="translate(120 330) rotate(-12)"><g class="sb-bob" style="animation-delay:-1.4s"><path d="M0 -70 L50 0 L0 80 L-50 0Z" fill="${P.green}"/><path d="M0 -70 L0 80 M-50 0 L50 0" stroke="#fff" stroke-width="4"/>` +
      `<path d="M0 80 C20 130 -20 170 10 230" stroke="${P.plum}" stroke-width="3" fill="none"/><path d="M8 120 l12 -8 l0 16z M2 170 l12 -8 l0 16z" fill="${P.magenta}"/></g></g>`;
    void rnd;
    return { svg: s, decor: [], amb: { cloud: 3, bird: 4, plane: 1 } };
  },
  ocean(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${lin(u + "sea", [
      [0, "#DDF5FB"],
      [0.45, "#BCE7F3"],
      [1, "#6FC0D8"],
    ])}${lin(u + "sand", [
      [0, "#F7E6C0"],
      [1, "#E9CB8E"],
    ])}${lin(u + "rock", [
      [0, "#8E8496"],
      [1, "#5D5464"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}sea)"/>`;
    s += `<path d="M0 30 Q ${W / 8} 12 ${W / 4} 30 T ${W / 2} 30 T ${(W * 3) / 4} 30 T ${W} 30" stroke="#fff" stroke-width="8" fill="none" opacity="0.6"/>`;
    s += `<path d="M0 800 C${f1(W * 0.25)} 760 ${f1(W * 0.5)} 820 ${f1(W * 0.75)} 780 S ${W} 800 ${W} 800 L${W} ${H} L0 ${H}Z" fill="url(#${u}sand)"/>`;
    s += `<path d="M-20 ${H} C-10 720 120 690 200 760 C260 720 330 760 330 ${H}Z" fill="url(#${u}rock)"/>`;
    s += `<path d="M${W + 20} ${H} C${W + 10} 700 ${W - 150} 690 ${W - 210} 770 C${W - 280} 740 ${W - 330} 780 ${W - 330} ${H}Z" fill="url(#${u}rock)"/>`;
    // coral
    const coral = (x, y, col, sc) =>
      `<path transform="translate(${x} ${y}) scale(${sc})" d="M0 0 C-4 -40 -30 -60 -36 -100 M0 0 C2 -50 10 -90 4 -130 M4 -70 C20 -86 34 -96 40 -120 M-18 -50 C-34 -60 -48 -66 -56 -82" stroke="${col}" stroke-width="12" stroke-linecap="round" fill="none"/>`;
    s +=
      coral(150, 790, P.magenta, 1.1) +
      coral(250, 810, P.orange, 0.8) +
      coral(W - 170, 790, "#E0457B", 1.15) +
      coral(W - 270, 820, P.amber, 0.8);
    // starfish and shell Easter eggs
    let star = "";
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5 - Math.PI / 2,
        r = k % 2 ? 14 : 36;
      star += (k ? "L" : "M") + f1(Math.cos(a) * r) + " " + f1(Math.sin(a) * r);
    }
    s += egg(
      eggs,
      "starfish",
      "glow",
      380,
      850,
      40,
      "Starfish",
      `<path d="${star}Z" fill="${P.orange}" stroke="#C45410" stroke-width="3" stroke-linejoin="round"/><circle r="5" fill="#FBD064"/>`,
    );
    s += egg(
      eggs,
      "shell",
      "bubbles",
      W - 400,
      852,
      40,
      "Shell",
      `<path d="M-36 14 C-36 -30 36 -30 36 14Z" fill="#FBE3D6"/><path d="M0 14 L0 -22 M-12 14 L-22 -14 M12 14 L22 -14 M-24 14 L-34 0 M24 14 L34 0" stroke="#E0A487" stroke-width="3"/>`,
    );
    for (let k = 0; k < 6; k++)
      s += `<circle cx="${f1(rnd() < 0.5 ? rnd() * W * 0.2 : W * (0.8 + rnd() * 0.2))}" cy="${f1(850 + rnd() * 40)}" r="${f1(3 + rnd() * 4)}" fill="#fff" opacity="0.7"/>`;
    return {
      svg: s,
      decor: [
        { k: "seaweed", xs: [40, 100, 300, W - 40, W - 110, W - 300], col: "#2F9A5C" },
        { k: "rays", x: W * 0.3, y: -40, a0: 1.2, a1: 1.95, n: 5, col: "255,255,255" },
      ],
      amb: { bubble: 12, fish: 4 },
    };
  },
  space(W, u, eggs, rnd, tier) {
    let s = `<defs>${baseDefs(u)}${rad(
      u + "bg",
      [
        [0, "#5A1A50"],
        [0.55, P.plumDark],
        [1, "#1A0820"],
      ],
      0.5,
      0.45,
      0.8,
    )}${rad(
      u + "pl",
      [
        [0, "#FFC46B"],
        [0.7, P.orange],
        [1, "#A8461A"],
      ],
      0.35,
      0.35,
      0.7,
    )}${rad(
      u + "pl2",
      [
        [0, "#7FE0FF"],
        [0.7, "#2C8FB8"],
        [1, "#1B5E7A"],
      ],
      0.35,
      0.35,
      0.7,
    )}${rad(
      u + "moon",
      [
        [0, "#FFFFFF"],
        [1, "#CFC4D6"],
      ],
      0.35,
      0.35,
      0.7,
    )}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}bg)"/>`;
    for (let k = 0; k < 70; k++)
      s += `<circle cx="${f1(rnd() * W)}" cy="${f1(rnd() * H)}" r="${f1(0.8 + rnd() * 1.8)}" fill="#fff" opacity="${f1(0.25 + rnd() * 0.5)}"/>`;
    s += egg(
      eggs,
      "planet",
      "glow",
      W - 190,
      170,
      110,
      "Planet",
      `<circle r="96" fill="url(#${u}pl)"/><ellipse rx="170" ry="34" fill="none" stroke="${P.yellow}" stroke-width="10" opacity="0.85" transform="rotate(-16)"/><path d="M-80 -20 C-40 -30 40 -30 86 -6" stroke="#fff" stroke-width="6" opacity="0.25" fill="none"/>`,
    );
    s += egg(
      eggs,
      "moon",
      "glow",
      150,
      150,
      60,
      "Moon",
      `<circle r="56" fill="url(#${u}moon)"/><circle cx="-16" cy="-10" r="10" fill="#B9ABC3" opacity="0.6"/><circle cx="18" cy="16" r="7" fill="#B9ABC3" opacity="0.6"/>`,
    );
    s += `<g transform="translate(170 760)"><circle r="78" fill="url(#${u}pl2)"/><path d="M-60 -20 C-20 -40 30 -36 64 -10" stroke="#fff" stroke-width="5" opacity="0.3" fill="none"/></g>`;
    s += `<circle cx="${W - 130}" cy="780" r="34" fill="${P.magenta}"/><circle cx="${W - 140}" cy="770" r="10" fill="#fff" opacity="0.3"/>`;
    if (tier === "early") {
      const cols = [P.amber, P.magenta, P.green, P.orange, "#7FE0FF", P.yellow];
      const spots = [
        [60, 400],
        [250, 300],
        [80, 590],
        [W - 90, 420],
        [W - 250, 560],
        [W - 60, 640],
        [330, 860],
        [W - 330, 860],
      ];
      spots.forEach((p, k) => (s += textAt(p[0], p[1], String(k + 1), 64, cols[k % cols.length], 0.55, -10 + k * 6)));
    }
    return { svg: s, decor: [], amb: { star: 18, shoot: 1 } };
  },

  garden(W, u, eggs) {
    let s = `<defs>${baseDefs(u)}${lin(u + "sky", [
      [0, "#E2F4FF"],
      [0.6, "#F7FCFF"],
      [1, "#FFF7EA"],
    ])}${lin(u + "soil", [
      [0, "#9C6A45"],
      [1, "#6E4329"],
    ])}${lin(u + "hedge", [
      [0, "#7CCB93"],
      [1, "#4FAE72"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}sky)"/>`;
    s += sun(u, eggs, W - 140, 120, 50) + cloud(u, eggs, 300, 110, 0.7);
    s += `<path d="M0 700 Q 40 650 80 700 T 160 700 T 240 700 T 320 700 T 400 700 L400 ${H} L0 ${H}Z" fill="url(#${u}hedge)" opacity="0.8"/>`;
    s += `<path d="M${W - 400} 700 Q ${W - 360} 650 ${W - 320} 700 T ${W - 240} 700 T ${W - 160} 700 T ${W - 80} 700 T ${W} 700 L${W} ${H} L${W - 400} ${H}Z" fill="url(#${u}hedge)" opacity="0.8"/>`;
    s += `<rect x="0" y="820" width="${W}" height="80" fill="#B9E0A5"/>`;
    s += tree(u, 104, 820, 0.9); // the outer fifth: the subject stands in the clean middle
    // raised bed at the bottom
    s += `<g>${shadow(u, W / 2, 880, W * 0.42, 14)}<rect x="${f1(W * 0.12)}" y="836" width="${f1(W * 0.76)}" height="60" rx="10" fill="url(#${u}soil)"/><rect x="${f1(W * 0.12)}" y="830" width="${f1(W * 0.76)}" height="14" rx="6" fill="#C08A5A"/></g>`;
    for (let k = 0; k < 9; k++) {
      const x = W * 0.16 + (k * W * 0.68) / 8;
      s += `<path d="M${f1(x)} 836 C${f1(x - 4)} 816 ${f1(x - 18)} 808 ${f1(x - 24)} 806 M${f1(x)} 836 C${f1(x + 4)} 816 ${f1(x + 18)} 808 ${f1(x + 24)} 806" stroke="#3FAF6C" stroke-width="6" stroke-linecap="round" fill="none"/>`;
    }
    // sunflowers on the right
    const sunflower = (x, y, sc) => {
      let petals = "";
      for (let k = 0; k < 12; k++)
        petals += `<ellipse cx="0" cy="-26" rx="9" ry="20" fill="${P.amber}" transform="rotate(${k * 30})"/>`;
      return `<g transform="translate(${x} ${y}) scale(${sc})"><path d="M0 0 C6 120 -6 220 0 330" stroke="#2F8F57" stroke-width="9" fill="none"/><path d="M0 160 C30 130 60 140 70 150 C50 170 24 174 0 168Z" fill="#3FAF6C"/>${petals}<circle r="20" fill="#7A4A2E"/></g>`;
    };
    s += sunflower(W - 110, 520, 1) + sunflower(W - 180, 590, 0.8) + sunflower(W - 48, 610, 0.75);
    s += flower(eggs, 330, 790, 1, P.magenta) + flower(eggs, W - 330, 800, 1, P.orange);
    return { svg: s, decor: [{ k: "grass", col: "rgba(47,154,92,0.4)" }], amb: { butterfly: 2, pollen: 8 } };
  },
  market(W, u, eggs) {
    let s = `<defs>${baseDefs(u)}${lin(u + "wall", [
      [0, "#FFF7EC"],
      [0.7, "#FFF1DE"],
      [1, "#F6E2C6"],
    ])}${lin(u + "floor", [
      [0, "#E7CFAE"],
      [1, "#D2B28A"],
    ])}${lin(u + "wood", [
      [0, "#B98654"],
      [1, "#8E5E36"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}wall)"/>`;
    s += `<rect y="790" width="${W}" height="110" fill="url(#${u}floor)"/>`;
    for (let x = 0; x < W; x += 90)
      s += `<path d="M${x} 790 L${x - 40} ${H}" stroke="#C9A77D" stroke-width="2" opacity="0.6"/>`;
    const stall = (x0, x1, col) => {
      const w = x1 - x0;
      let stripes = "";
      const n = 6;
      for (let k = 0; k < n; k++) {
        const sx = x0 + (k * w) / n;
        stripes += `<path d="M${f1(sx)} 330 h${f1(w / n)} v60 q${f1(-w / n / 2)} 26 ${f1(-w / n)} 0Z" fill="${k % 2 ? "#fff" : col}"/>`;
      }
      let fruit = "";
      const cols = [P.orange, P.magenta, P.amber, P.green, "#E0457B"];
      for (let k = 0; k < 14; k++)
        fruit += `<circle cx="${f1(x0 + 26 + ((k * 37) % (w - 50)))}" cy="${f1(690 - (k % 3) * 22)}" r="17" fill="${cols[k % 5]}"/><circle cx="${f1(x0 + 21 + ((k * 37) % (w - 50)))}" cy="${f1(684 - (k % 3) * 22)}" r="5" fill="#fff" opacity="0.45"/>`;
      return (
        `${shadow(u, x0 + w / 2, 800, w * 0.6)}<rect x="${x0 + 10}" y="330" width="12" height="400" fill="url(#${u}wood)"/><rect x="${x1 - 22}" y="330" width="12" height="400" fill="url(#${u}wood)"/>` +
        `${stripes}<rect x="${x0}" y="700" width="${w}" height="100" rx="8" fill="url(#${u}wood)"/><rect x="${x0}" y="700" width="${w}" height="12" rx="6" fill="#D4A26F"/>${fruit}`
      );
    };
    const sw = Math.min(320, W * 0.2);
    s += stall(-20, sw, P.magenta) + stall(W - sw, W + 20, P.orange);
    s += `<g transform="translate(${f1(W - sw - 70)} 760)">${shadow(u, 0, 34, 50)}<ellipse cy="26" rx="44" ry="12" fill="#C9922F"/><ellipse cy="14" rx="44" ry="12" fill="${P.amber}"/><ellipse cy="2" rx="44" ry="12" fill="#F8C960"/>${textAt(-10, 10, "₹", 20, "#8A5A1A", 0.8)}</g>`;
    return { svg: s, decor: [{ k: "bunting", y: 40 }], amb: { sparkle: 6 } };
  },
  "weather-sky"(W, u, eggs) {
    let s = `<defs>${baseDefs(u)}${lin(u + "sky", [
      [0, "#C4E4FF"],
      [0.6, "#EAF5FF"],
      [1, "#F5FBFF"],
    ])}${lin(u + "rain", [
      [0, "#8E9AB5"],
      [1, "#6A7695"],
    ])}${lin(u + "lake", [
      [0, "#8FD0EA"],
      [1, "#3E9FC6"],
    ])}${lin(u + "mt", [
      [0, "#B7A9C4"],
      [1, "#8E7FA0"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}sky)"/>`;
    s += sun(u, eggs, 150, 140, 58);
    s += `<g transform="translate(${W - 230} 150) scale(1.25)"><path d="M-110 20 C-128 20 -132 -8 -108 -12 C-104 -40 -62 -46 -48 -26 C-38 -62 22 -66 34 -30 C54 -48 96 -36 92 -6 C124 -6 126 22 100 22 Z" fill="url(#${u}rain)"/></g>`;
    s += cloud(u, eggs, W * 0.4, 90, 0.6);
    // distant mountains, kept to the outer fifth (nothing behind a subject in the clean middle)
    s += `<path d="M${W - 330} 760 L${W - 250} 620 L${W - 200} 670 L${W - 130} 560 L${W} 760Z" fill="url(#${u}mt)" opacity="0.7"/><path d="M${W - 148} 588 L${W - 130} 560 L${W - 111} 590 L${W - 127} 583Z" fill="#fff"/>`;
    s += `<path d="M0 740 C200 700 ${f1(W * 0.4)} 720 ${f1(W * 0.6)} 740 S ${W} 740 ${W} 740 L${W} ${H} L0 ${H}Z" fill="#9CD27E"/>`;
    s += `<path d="M-20 ${H} C10 790 150 770 330 800 C420 820 420 ${H} 420 ${H}Z" fill="url(#${u}lake)"/>`;
    s += `<path d="M60 840 q20 -8 40 0 t40 0 M180 860 q20 -8 40 0 t40 0" stroke="#fff" stroke-width="4" fill="none" opacity="0.7"/>`;
    s += tree(u, W - 120, 860, 0.85);
    s += flower(eggs, 480, 830, 0.9, P.magenta) + flower(eggs, W - 330, 840, 0.9, P.amber);
    return {
      svg: s,
      decor: [
        { k: "rain", x: W - 340, x1: W - 110, y: 180, y1: 640 },
        { k: "grass", col: "rgba(63,140,60,0.4)" },
      ],
      amb: { cloud: 2, bird: 2, rain: 12 },
    };
  },
  "village-town"(W, u, eggs) {
    let s = `<defs>${baseDefs(u)}${lin(u + "sky", [
      [0, "#CFEAFF"],
      [0.6, "#F1F8FF"],
      [1, "#FFF6E8"],
    ])}${lin(u + "road", [
      [0, "#8E8496"],
      [1, "#6E6478"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}sky)"/>`;
    s += sun(u, eggs, W * 0.5 + W * 0.3, 110, 48) + cloud(u, eggs, 260, 110, 0.8) + cloud(u, eggs, W * 0.5, 70, 0.55);
    s += hills(W, 740, 80, "#BFE3B0");
    const house = (x, y, w, h, wall, roof) =>
      `<g transform="translate(${x} ${y})">${shadow(u, w / 2, h, w * 0.7)}<rect width="${w}" height="${h}" fill="${wall}"/><path d="M-16 4 L${w / 2} ${-h * 0.55} L${w + 16} 4Z" fill="${roof}"/>` +
      `<rect x="${f1(w * 0.38)}" y="${f1(h * 0.5)}" width="${f1(w * 0.24)}" height="${f1(h * 0.5)}" rx="4" fill="#8E5E36"/><rect x="${f1(w * 0.1)}" y="${f1(h * 0.25)}" width="${f1(w * 0.2)}" height="${f1(w * 0.2)}" rx="3" fill="#BFE7FF" stroke="#fff" stroke-width="4"/><rect x="${f1(w * 0.7)}" y="${f1(h * 0.25)}" width="${f1(w * 0.2)}" height="${f1(w * 0.2)}" rx="3" fill="#BFE7FF" stroke="#fff" stroke-width="4"/></g>`;
    // houses and trees keep to the outer fifth on each side: the subject (a car on the road) stands
    // in the clean middle, and nothing shows through a picture that multiplies into the scene
    s += tree(u, 196, 700, 0.42) + tree(u, W - 200, 690, 0.4);
    s += house(150, 655, 96, 100, "#F7F1F5", P.orange) + house(W - 250, 665, 90, 92, "#FFF3C4", P.green);
    s += house(14, 560, 170, 200, "#FFE7C2", P.magenta) + house(W - 184, 540, 170, 220, "#FBE3D6", P.plum);
    s += `<path d="M0 790 H${W} V${H} H0Z" fill="url(#${u}road)"/><path d="M0 845 H${W}" stroke="#fff" stroke-width="8" stroke-dasharray="50 40"/>`;
    s += flower(eggs, 130, 790, 0.8, P.amber) + flower(eggs, W - 120, 790, 0.8, P.magenta);
    return { svg: s, decor: [], amb: { cloud: 2, bird: 3 } };
  },
  "notebook-warm"(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${lin(u + "paper", [
      [0, "#FFFDF6"],
      [1, "#FBF3E2"],
    ])}${lin(u + "pen", [
      [0, P.amber],
      [1, "#D98B12"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}paper)"/>`;
    for (let y = 150; y < H; y += 56) s += `<path d="M0 ${y} H${W}" stroke="#A9C9E8" stroke-width="2" opacity="0.6"/>`;
    s += `<path d="M110 0 V${H}" stroke="${P.magenta}" stroke-width="3" opacity="0.55"/>`;
    for (let y = 120; y < H; y += 230) s += `<circle cx="50" cy="${y}" r="16" fill="#EFE3D0"/>`;
    // pencil at the bottom right, doodles in the corners
    s += `<g transform="translate(${W - 380} 800) rotate(-14)">${shadow(u, 150, 40, 170, 10)}<rect width="280" height="34" rx="4" fill="url(#${u}pen)"/><rect x="-36" width="40" height="34" rx="6" fill="#F4A6B8"/><rect x="-8" width="16" height="34" fill="#C9C1CF"/><path d="M280 0 L330 17 L280 34Z" fill="#F3D9B5"/><path d="M318 13 L330 17 L318 21Z" fill="#3A3340"/></g>`;
    const star = (x, y, r, col) => {
      let d = "";
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI) / 5 - Math.PI / 2,
          rr = k % 2 ? r * 0.45 : r;
        d += (k ? "L" : "M") + f1(x + Math.cos(a) * rr) + " " + f1(y + Math.sin(a) * rr);
      }
      return `<path d="${d}Z" fill="none" stroke="${col}" stroke-width="4" stroke-linejoin="round"/>`;
    };
    s += star(W - 120, 120, 34, P.orange) + star(W - 220, 200, 20, P.magenta) + star(200, 790, 26, P.green);
    s += `<g transform="translate(${W - 130} 300)" stroke="${P.plum}" stroke-width="4" fill="none" opacity="0.6"><circle r="36"/><circle cx="-12" cy="-8" r="3" fill="${P.plum}"/><circle cx="12" cy="-8" r="3" fill="${P.plum}"/><path d="M-16 10 Q0 24 16 10"/></g>`;
    s += textAt(170, 110, "अ  ఆ  A", 40, P.plum, 0.3, -4);
    void rnd;
    return { svg: s, decor: [], amb: { sparkle: 6 } };
  },

  "physics-bench"(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${lin(u + "wall", [
      [0, "#FBF9F7"],
      [0.7, "#F3EEE9"],
      [1, "#E9E1DA"],
    ])}${lin(u + "bench", [
      [0, "#C9965F"],
      [0.12, "#B8834D"],
      [1, "#8A5A31"],
    ])}${lin(u + "shade", [
      [0, "#7A2368"],
      [1, P.plumDark],
    ])}${lin(u + "beam", [
      [0, "#FFF2C8", 0.55],
      [1, "#FFF2C8", 0],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}wall)"/>`;
    for (let y = 40; y < 520; y += 40)
      for (let x = 30; x < W; x += 40)
        if (x < W * 0.2 || x > W * 0.8) s += `<circle cx="${x}" cy="${y}" r="3.5" fill="#DCCFC4"/>`;
    // bench
    s += `<rect y="770" width="${W}" height="130" fill="url(#${u}bench)"/><rect y="764" width="${W}" height="14" fill="#D8AA74"/>`;
    for (let k = 0; k < 8; k++)
      s += `<path d="M${f1(rnd() * W)} ${f1(800 + rnd() * 90)} h${f1(80 + rnd() * 160)}" stroke="#7A4E2A" stroke-width="2" opacity="0.35"/>`;
    s += PROPS;
    // lamp on the right and its warm cone
    s += `<path d="M${W - 260} 230 L${W - 520} 780 L${W - 40} 780 L${W - 180} 230Z" fill="url(#${u}beam)"/>`;
    s += `<path d="M${W - 120} 780 L${W - 120} 560 L${W - 220} 300" stroke="#5D5464" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="${W - 120}" cy="560" r="12" fill="#3A3340"/>`;
    s += `<g transform="translate(${W - 220} 260) rotate(28)"><path d="M-70 0 L-40 -60 L40 -60 L70 0Z" fill="url(#${u}shade)"/><ellipse cy="0" rx="70" ry="12" fill="#FFF2C8"/></g>`;
    // books, a magnet and a meter on the left
    s += `<g transform="translate(40 640)">${shadow(u, 120, 128, 150, 12)}<rect width="230" height="40" rx="5" y="88" fill="${P.plum}"/><rect x="10" width="210" height="36" rx="5" y="54" fill="${P.orange}"/><rect x="24" width="186" height="32" rx="5" y="24" fill="${P.green}"/></g>`;
    s += `<g transform="translate(300 700)">${shadow(u, 50, 68, 70, 10)}<rect width="100" height="68" rx="10" fill="#F7F1F5" stroke="#D9C6D3" stroke-width="4"/><rect x="14" y="12" width="72" height="26" rx="4" fill="#DFF3E8"/><circle cx="34" cy="52" r="6" fill="${P.magenta}"/><circle cx="66" cy="52" r="6" fill="#242430"/></g>`;
    s += `<g transform="translate(${W - 430} 720)">${shadow(u, 0, 48, 70, 10)}<path d="M-50 48 V0 A50 50 0 0 1 50 0 V48 H24 V0 A24 24 0 0 0 -24 0 V48Z" fill="${P.magenta}"/><rect x="-50" y="34" width="26" height="14" fill="#E9E1DA"/><rect x="24" y="34" width="26" height="14" fill="#E9E1DA"/></g>`;
    return { svg: s, decor: [], amb: { mote: 12 } };
  },
  "chem-lab"(W, u) {
    let s = `<defs>${baseDefs(u)}${lin(u + "wall", [
      [0, "#FFFFFF"],
      [1, "#F4F0F5"],
    ])}${lin(u + "top", [
      [0, "#5A4F63"],
      [1, "#3A3340"],
    ])}${lin(
      u + "glass",
      [
        [0, "#FFFFFF", 0.7],
        [1, "#E5EEF6", 0.5],
      ],
      1,
      0,
    )}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}wall)"/>`;
    s += grid(W, 75, "#E4DCE6", 1);
    s += `<rect y="740" width="${W}" height="160" fill="url(#${u}top)"/><rect y="734" width="${W}" height="12" fill="#7A6E85"/>`;
    s += PROPS;
    const flask = (x, liq, sc) =>
      `<g transform="translate(${x} 734) scale(${sc})">${shadow(u, 0, 0, 80, 10)}<path d="M-20 -230 V-150 L-80 -10 Q-84 0 -70 0 H70 Q84 0 80 -10 L20 -150 V-230Z" fill="url(#${u}glass)" stroke="#BFB3C9" stroke-width="4"/>` +
      `<path d="M-60 -50 L60 -50 L78 -10 Q80 -2 70 -2 H-70 Q-80 -2 -78 -10Z" fill="${liq}" opacity="0.85"/><rect x="-26" y="-240" width="52" height="14" rx="5" fill="#BFB3C9"/><path d="M-50 -110 L-30 -150" stroke="#fff" stroke-width="6" opacity="0.8"/></g>`;
    const beaker = (x, liq, sc) =>
      `<g transform="translate(${x} 734) scale(${sc})">${shadow(u, 0, 0, 70, 10)}<path d="M-56 -170 H56 L50 -6 Q48 0 40 0 H-40 Q-48 0 -50 -6Z" fill="url(#${u}glass)" stroke="#BFB3C9" stroke-width="4"/><path d="M-52 -80 H52 L50 -6 Q48 0 40 0 H-40 Q-48 0 -50 -6Z" fill="${liq}" opacity="0.8"/>` +
      `<path d="M-40 -150 H-10 M-40 -120 H-20 M-40 -90 H-10" stroke="#BFB3C9" stroke-width="3"/></g>`;
    const tubes = (x) => {
      let t = `<g transform="translate(${x} 734)">${shadow(u, 70, 0, 100, 10)}<rect x="-10" y="-70" width="160" height="16" rx="4" fill="#C08A5A"/><rect x="-10" y="-14" width="160" height="14" rx="4" fill="#A9744D"/>`;
      [P.magenta, P.green, P.amber, "#5AB4E0"].forEach(
        (c, k) =>
          (t += `<rect x="${10 + k * 36}" y="-170" width="20" height="160" rx="10" fill="url(#${u}glass)" stroke="#BFB3C9" stroke-width="3"/><rect x="${12 + k * 36}" y="-${70 + k * 16}" width="16" height="${60 + k * 16}" rx="8" fill="${c}" opacity="0.85"/>`),
      );
      return t + "</g>";
    };
    s += flask(130, P.magenta, 1.05) + tubes(240) + beaker(W - 130, P.green, 1.05) + flask(W - 290, P.amber, 0.8);
    return {
      svg: s,
      decor: [
        {
          k: "fizz",
          spots: [
            [130, 690, 50],
            [W - 130, 700, 40],
            [W - 290, 700, 36],
          ],
        },
      ],
      amb: { bokeh: 10 },
    };
  },
  "bio-microscope"(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${lin(u + "bg", [
      [0, "#F3FBF6"],
      [1, "#E1F2E8"],
    ])}${rad(u + "cell", [
      [0, "#E6F7EC", 0.9],
      [0.8, "#BFE7CC", 0.8],
      [1, "#7CCB93", 0.9],
    ])}${lin(
      u + "lf",
      [
        [0, "#7CCB93"],
        [1, "#2F9A5C"],
      ],
      1,
      1,
    )}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}bg)"/>`;
    s += PROPS;
    // a big leaf in the top-left corner, cells in the bottom-right, a microscope on the right
    s +=
      `<g transform="translate(-30 -20) rotate(30)"><path d="M0 0 C120 -40 300 0 380 120 C260 170 90 140 0 0Z" fill="url(#${u}lf)" opacity="0.85"/><path d="M0 0 C140 40 260 80 380 120" stroke="#E1F2E8" stroke-width="5" fill="none"/>` +
      [70, 140, 210, 280]
        .map((x) => `<path d="M${x} ${x * 0.3} l40 -50 M${x} ${x * 0.3} l30 46" stroke="#E1F2E8" stroke-width="3"/>`)
        .join("") +
      "</g>";
    for (let k = 0; k < 6; k++) {
      const cx = W - 60 - (k % 3) * 120 - rnd() * 30,
        cy = H - 40 - Math.floor(k / 3) * 110 - rnd() * 20;
      s += `<path d="${blob(cx, cy, 62, 0.12, rnd, 20)}" fill="url(#${u}cell)" stroke="#5DBB83" stroke-width="3"/><circle cx="${f1(cx + 8)}" cy="${f1(cy - 4)}" r="16" fill="#B04FA0" opacity="0.55"/>`;
    }
    s +=
      `<g transform="translate(${W - 150} 420)" opacity="0.9">${shadow(u, 0, 200, 90, 12)}<rect x="-70" y="186" width="140" height="18" rx="8" fill="${P.plum}"/><path d="M40 190 C60 120 60 40 20 -10" stroke="${P.plum}" stroke-width="22" fill="none" stroke-linecap="round"/>` +
      `<rect x="-30" y="-80" width="34" height="140" rx="10" transform="rotate(-24)" fill="#7A2368"/><rect x="-48" y="110" width="96" height="12" rx="5" fill="#D9C6D3"/></g>`;
    s += `<g transform="translate(110 ${H - 110})"><circle r="78" fill="none" stroke="#5DBB83" stroke-width="4" opacity="0.6"/><circle r="60" fill="none" stroke="#5DBB83" stroke-width="2" opacity="0.4" stroke-dasharray="6 8"/></g>`;
    return { svg: s, decor: [], amb: { cell: 10, mote: 4 } };
  },
  "geo-map"(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${lin(u + "bg", [
      [0, "#FCF8EE"],
      [1, "#F4EAD4"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}bg)"/>`;
    for (let y = 100; y < H; y += 150)
      s += `<path d="M0 ${y} H${W}" stroke="#D9C6A5" stroke-width="1.5" stroke-dasharray="6 10" opacity="0.7"/>`;
    for (let x = 100; x < W; x += 150)
      s += `<path d="M${x} 0 V${H}" stroke="#D9C6A5" stroke-width="1.5" stroke-dasharray="6 10" opacity="0.7"/>`;
    const contour = (cx, cy, n, r0, col) => {
      let g = "";
      for (let k = 0; k < n; k++)
        g += `<path d="${blob(cx, cy, r0 + k * 34, 0.18, rnd, 30)}" fill="none" stroke="${col}" stroke-width="${k === n - 1 ? 2 : 2.5}" opacity="${f1(0.75 - k * 0.08)}"/>`;
      return g;
    };
    s +=
      contour(80, 120, 6, 30, "#B8956A") +
      contour(W - 60, H - 80, 7, 26, "#8FB07A") +
      contour(W - 120, 160, 4, 24, "#B8956A") +
      contour(90, H - 60, 4, 30, "#7AA6C2");
    s += `<path d="M0 ${H - 210} C120 ${H - 240} 180 ${H - 150} 300 ${H - 170} S 420 ${H - 60} 470 ${H}" stroke="#5AB4E0" stroke-width="8" fill="none" opacity="0.6" stroke-linecap="round"/>`;
    s += PROPS;
    s += `<g transform="translate(${W - 190} ${H - 300})" opacity="0.85"><circle r="70" fill="#FFFDF6" stroke="${P.plum}" stroke-width="4"/><path d="M0 -60 L14 0 L0 60 L-14 0Z" fill="${P.plum}"/><path d="M0 -60 L14 0 L-14 0Z" fill="${P.magenta}"/><path d="M-60 0 L0 -10 L60 0 L0 10Z" fill="#B9ABC3"/>${textAt(-8, -76, "N", 26, P.plum, 1)}</g>`;
    return { svg: s, decor: [], amb: { mote: 8 } };
  },
  "math-grid"(W, u) {
    let s = `<defs>${baseDefs(u)}${lin(u + "bg", [
      [0, "#FFFFFF"],
      [1, "#F7F1F5"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}bg)"/>` + grid(W, 30, "#EADBE5", 0.9, 5, "#D9C6D3");
    s += PROPS;
    // protractor, ruler, compass arcs, formulas in the corners
    let ticks = "";
    for (let k = 0; k <= 18; k++) {
      const a = Math.PI + (k * Math.PI) / 18;
      ticks += `<path d="M${f1(Math.cos(a) * 130)} ${f1(Math.sin(a) * 130)} L${f1(Math.cos(a) * (k % 3 ? 118 : 106))} ${f1(Math.sin(a) * (k % 3 ? 118 : 106))}"/>`;
    }
    s += `<g transform="translate(170 ${H - 60})">${shadow(u, 0, 10, 150, 10)}<path d="M-140 0 A140 140 0 0 1 140 0Z" fill="#FFFFFF" fill-opacity="0.7" stroke="${P.plum}" stroke-width="3"/><g stroke="${P.plum}" stroke-width="2">${ticks}</g></g>`;
    let rt = "";
    for (let x = 0; x <= 360; x += 18) rt += `<path d="M${x} 0 V${x % 90 ? 14 : 26}"/>`;
    s += `<g transform="translate(${W - 430} ${H - 70}) rotate(-6)"><rect width="380" height="50" rx="6" fill="#FFF6D9" stroke="${P.amber}" stroke-width="3"/><g stroke="#8A5A1A" stroke-width="2" transform="translate(10 0)">${rt}</g></g>`;
    s += `<g stroke="${P.magenta}" stroke-width="3" fill="none" opacity="0.5"><path d="M${W - 260} 70 A160 160 0 0 1 ${W - 60} 260"/><circle cx="${W - 260}" cy="230" r="6" fill="${P.magenta}"/></g>`;
    s += textAt(60, 110, "a² + b² = c²", 34, P.plum, 0.35, -4) + textAt(W - 300, 420, "π r²", 36, P.plum, 0.3, 6);
    return { svg: s, decor: [], amb: { node: 10 } };
  },

  "engineering-grid"(W, u) {
    let s = `<defs>${baseDefs(u)}${lin(u + "bg", [
      [0, "#FAF8FC"],
      [1, "#EFE9F3"],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}bg)"/>` + grid(W, 25, "#E3DAEA", 0.9, 4, "#CDBFD8");
    s += PROPS;
    // a turning gear, dimension lines, a sine curve and an integral sign
    let teeth = "";
    for (let k = 0; k < 12; k++)
      teeth += `<rect x="-10" y="-96" width="20" height="26" rx="4" transform="rotate(${k * 30})"/>`;
    s += `<g transform="translate(${W - 150} 160)"><g class="sb-spin" fill="none" stroke="${P.plum}" stroke-width="3" opacity="0.55"><g fill="#F7F1F5">${teeth}</g><circle r="74" fill="#F7F1F5"/><circle r="22"/><path d="M0 -74 V-22 M0 22 V74 M-74 0 H-22 M22 0 H74"/></g></g>`;
    s += `<g stroke="${P.plum}" stroke-width="2" opacity="0.45" fill="none"><path d="M60 ${H - 90} H360 M60 ${H - 100} V${H - 80} M360 ${H - 100} V${H - 80}"/><path d="M70 ${H - 90} l14 -6 v12z M350 ${H - 90} l-14 -6 v12z" fill="${P.plum}"/></g>`;
    s += textAt(180, H - 102, "300 mm", 20, P.plum, 0.5, 0, 400);
    let wave = "M40 220";
    for (let x = 0; x <= 320; x += 10) wave += ` L${40 + x} ${f1(220 - Math.sin(x / 40) * 50)}`;
    s += `<path d="${wave}" stroke="${P.magenta}" stroke-width="3" fill="none" opacity="0.55"/><path d="M40 150 V290 M40 220 H380" stroke="${P.plum}" stroke-width="2" opacity="0.4"/>`;
    s += textAt(W - 300, H - 120, "∫ f(x) dx", 40, P.plum, 0.3, -3) + textAt(60, 380, "dy/dx", 32, P.plum, 0.28, 4);
    return { svg: s, decor: [{ k: "scan" }], amb: { node: 10 } };
  },
  "optics-dark"(W, u, eggs, rnd) {
    let s = `<defs>${baseDefs(u)}${rad(
      u + "bg",
      [
        [0, "#4A1342"],
        [0.6, P.plumDark],
        [1, "#1A0618"],
      ],
      0.5,
      0.5,
      0.75,
    )}${lin(
      u + "beam",
      [
        [0, "#FFF2C8", 0.0],
        [0.2, "#FFF2C8", 0.55],
        [1, "#FFF2C8", 0.0],
      ],
      1,
      0,
    )}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}bg)"/>` + grid(W, 50, "#7A2368", 0.25);
    for (let k = 0; k < 40; k++)
      s += `<circle cx="${f1(rnd() * W)}" cy="${f1(rnd() * H)}" r="${f1(0.8 + rnd() * 1.4)}" fill="#fff" opacity="${f1(0.15 + rnd() * 0.35)}"/>`;
    s += PROPS;
    // a lens on the left bending three rays, a prism on the bottom right splitting white light
    s +=
      `<g transform="translate(140 ${H / 2})"><path d="M0 -150 Q40 0 0 150 Q-40 0 0 -150Z" fill="#BFE7FF" fill-opacity="0.18" stroke="#BFE7FF" stroke-width="3" opacity="0.8"/>` +
      `<g stroke="#FFF2C8" stroke-width="3" opacity="0.6"><path d="M-160 -90 L0 -90 L220 0"/><path d="M-160 0 L220 0"/><path d="M-160 90 L0 90 L220 0"/></g><circle cx="220" r="6" fill="${P.yellow}"/></g>`;
    s +=
      `<g transform="translate(${W - 230} ${H - 170})"><path d="M0 -110 L95 60 L-95 60Z" fill="#BFE7FF" fill-opacity="0.12" stroke="#E6F4FF" stroke-width="3" opacity="0.85"/><path d="M-260 -40 L-40 -10" stroke="#fff" stroke-width="5" opacity="0.7"/>` +
      [P.magenta, P.orange, P.amber, P.green, "#5AB4E0", "#8A5CD0"]
        .map((c, k) => `<path d="M40 -6 L220 ${-90 + k * 22}" stroke="${c}" stroke-width="5" opacity="0.75"/>`)
        .join("") +
      "</g>";
    s += `<g transform="translate(${W - 160} 150)" fill="none" stroke="#E6F4FF" opacity="0.35" stroke-width="2"><circle r="80"/><circle r="50"/><circle r="20"/></g>`;
    return {
      svg: s,
      decor: [{ k: "rays", x: W / 2, y: -80, a0: 1.25, a1: 1.89, n: 5, col: "255,242,200", dark: true }],
      amb: { star: 14, sparkle: 4 },
    };
  },
  "molecular-lab"(W, u) {
    let s = `<defs>${baseDefs(u)}${lin(u + "bg", [
      [0, "#FFFFFF"],
      [1, "#F4EEF6"],
    ])}${rad(
      u + "c",
      [
        [0, "#7A6E85"],
        [1, "#3A3340"],
      ],
      0.35,
      0.35,
      0.7,
    )}${rad(
      u + "o",
      [
        [0, "#FF8F8F"],
        [1, "#CC3054"],
      ],
      0.35,
      0.35,
      0.7,
    )}${rad(
      u + "h",
      [
        [0, "#FFFFFF"],
        [1, "#D9D2DE"],
      ],
      0.35,
      0.35,
      0.7,
    )}${rad(
      u + "n",
      [
        [0, "#8FD0FF"],
        [1, "#2C7FB8"],
      ],
      0.35,
      0.35,
      0.7,
    )}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}bg)"/>`;
    // faint hexagon pattern
    let hex = "";
    for (let row = 0; row < 12; row++)
      for (let col = 0; col < Math.ceil(W / 104) + 1; col++) {
        const x = col * 104 + (row % 2) * 52,
          y = row * 90;
        if (x > W * 0.2 && x < W * 0.8 && y > 120 && y < 780) continue;
        hex += `M${x} ${y - 52} l45 26 v52 l-45 26 l-45 -26 v-52Z`;
      }
    s += `<path d="${hex}" fill="none" stroke="#E4DCE6" stroke-width="2"/>`;
    s += PROPS;
    const ring = (x, y, sc) => {
      let bonds = "",
        atoms = "";
      const pts = [];
      for (let k = 0; k < 6; k++) pts.push([Math.cos((k * Math.PI) / 3) * 70, Math.sin((k * Math.PI) / 3) * 70]);
      pts.forEach((p, k) => {
        const q = pts[(k + 1) % 6];
        bonds += `<path d="M${f1(p[0])} ${f1(p[1])} L${f1(q[0])} ${f1(q[1])}"/><path d="M${f1(p[0])} ${f1(p[1])} L${f1(p[0] * 1.7)} ${f1(p[1] * 1.7)}"/>`;
        atoms += `<circle cx="${f1(p[0] * 1.7)}" cy="${f1(p[1] * 1.7)}" r="14" fill="url(#${u}${k === 2 ? "o" : "h"})"/><circle cx="${f1(p[0])}" cy="${f1(p[1])}" r="20" fill="url(#${u}${k === 4 ? "n" : "c"})"/>`;
      });
      return `<g transform="translate(${x} ${y}) scale(${sc})"><g class="sb-spin sb-spin--slow"><g stroke="#B9ABC3" stroke-width="8" stroke-linecap="round">${bonds}</g>${atoms}</g></g>`;
    };
    s += ring(150, 170, 1) + ring(W - 160, H - 170, 1.1) + ring(W - 140, 200, 0.6) + ring(130, H - 140, 0.55);
    return { svg: s, decor: [], amb: { bokeh: 9 } };
  },
  "economics-stage"(W, u) {
    let s = `<defs>${baseDefs(u)}${lin(u + "bg", [
      [0, "#FFFFFF"],
      [1, "#F7F1F5"],
    ])}${lin(u + "bar", [
      [0, P.magenta],
      [1, P.plum],
    ])}${lin(u + "bar2", [
      [0, P.amber],
      [1, P.orange],
    ])}</defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${u}bg)"/>`;
    for (let y = 120; y < H; y += 120) s += `<path d="M0 ${y} H${W}" stroke="#EADBE5" stroke-width="2"/>`;
    s += PROPS;
    // bars on the left, a rising line on the right, coins
    [140, 220, 180, 300, 260].forEach(
      (h, k) =>
        (s += `<rect x="${40 + k * 62}" y="${H - 40 - h}" width="44" height="${h}" rx="6" fill="url(#${u}${k % 2 ? "bar2" : "bar"})" opacity="0.55"/>`),
    );
    s += `<path d="M20 ${H - 40} H${380}" stroke="${P.plum}" stroke-width="3" opacity="0.5"/>`;
    const pts = [
      [W - 420, H - 90],
      [W - 340, H - 150],
      [W - 260, H - 130],
      [W - 180, H - 230],
      [W - 100, H - 280],
      [W - 40, H - 360],
    ];
    s += `<path d="M${pts.map((p) => p.join(" ")).join(" L")}" stroke="${P.green}" stroke-width="6" fill="none" opacity="0.7" stroke-linejoin="round"/>`;
    s += pts
      .map(
        (p) =>
          `<circle cx="${p[0]}" cy="${p[1]}" r="9" fill="#fff" stroke="${P.green}" stroke-width="4" opacity="0.8"/>`,
      )
      .join("");
    s += `<g opacity="0.35" fill="none" stroke="${P.plum}" stroke-width="4"><path d="M${W - 360} 90 C${W - 300} 140 ${W - 200} 220 ${W - 80} 250"/><path d="M${W - 360} 250 C${W - 300} 200 ${W - 200} 130 ${W - 80} 90"/></g>`;
    s +=
      textAt(W - 230, 80, "S", 28, P.plum, 0.4) +
      textAt(W - 230, 290, "D", 28, P.plum, 0.4) +
      textAt(70, 110, "₹", 64, P.amber, 0.45);
    return { svg: s, decor: [], amb: { rise: 8, bokeh: 6 } };
  },
};

// ─── styles (linked once from this folder) ──────────────────────────────────────────────────────
function ensureStyle() {
  if (document.querySelector('link[data-style="scene-backdrops"]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("./scene-backdrops.css", import.meta.url).href;
  link.dataset.style = "scene-backdrops";
  document.head.appendChild(link);
}

// ─── plug-and-play .webp base layer ────────────────────────────────────────────────────────────
let listing = null;
function dropped() {
  if (!listing)
    listing = fetch("/assets/backdrops/index.json")
      .then((r) => (r.ok ? r.json() : { files: {} }))
      .then((j) => j.files || {})
      .catch(() => ({}));
  return listing;
}
function imageFor(name, explicit) {
  if (explicit && typeof explicit === "string" && !/^[a-z]+:|^\/\//i.test(explicit)) return Promise.resolve(explicit);
  return dropped().then((files) => (files[name] ? "/assets/backdrops/" + files[name] : null));
}

// ─── the ambient canvas ────────────────────────────────────────────────────────────────────────
const rnd = Math.random;
function edgeX(w) {
  return rnd() < 0.5 ? rnd() * w * 0.2 : w * (0.8 + rnd() * 0.2);
}
const COLS = [P.magenta, P.orange, P.amber, "#B04FA0", P.green];

function spawn(k, w, h, p) {
  p = p || {};
  p.k = k;
  p.ph = rnd() * 6.28;
  p.col = COLS[Math.floor(rnd() * COLS.length)];
  p.life = 1;
  switch (k) {
    case "cloud":
      p.x = rnd() * w;
      p.y = h * (0.03 + rnd() * 0.1);
      p.s = (0.35 + rnd() * 0.3) * (h / 900);
      p.vx = 6 + rnd() * 8;
      break;
    case "butterfly":
      p.hx = edgeX(w);
      p.hy = h * (0.25 + rnd() * 0.5);
      p.s = 10 + rnd() * 6;
      break;
    case "pollen":
    case "sparkle":
    case "mote":
      p.x = edgeX(w);
      p.y = rnd() * h;
      p.r = k === "mote" ? 1.5 + rnd() * 2 : 2 + rnd() * 3;
      p.vy = -(6 + rnd() * 10);
      break;
    case "leaf":
      p.x = edgeX(w);
      p.y = -20 - rnd() * h * 0.5;
      p.vy = 22 + rnd() * 18;
      p.s = 8 + rnd() * 6;
      break;
    case "bird":
      p.x = rnd() * w;
      p.y = h * (0.06 + rnd() * 0.12);
      p.vx = 26 + rnd() * 22;
      p.s = 8 + rnd() * 5;
      break;
    case "plane":
      p.x = -200 - rnd() * w;
      p.y = h * 0.07;
      p.vx = 46;
      break;
    case "bubble":
      p.x = edgeX(w);
      p.y = h + rnd() * h;
      p.r = 4 + rnd() * 9;
      p.vy = -(24 + rnd() * 26);
      break;
    case "fish":
      p.dir = rnd() < 0.5 ? 1 : -1;
      p.x = rnd() * w;
      p.y = rnd() < 0.5 ? h * (0.15 + rnd() * 0.12) : h * (0.72 + rnd() * 0.12);
      p.vx = (24 + rnd() * 20) * p.dir;
      p.s = 12 + rnd() * 8;
      p.col = [P.orange, P.amber, P.magenta, "#5AB4E0"][Math.floor(rnd() * 4)];
      break;
    case "star":
      p.x = rnd() < 0.7 ? edgeX(w) : rnd() * w;
      p.y = rnd() < 0.6 ? rnd() * h : rnd() < 0.5 ? rnd() * h * 0.15 : h * (0.85 + rnd() * 0.15);
      p.r = 2.5 + rnd() * 3.5;
      p.col = rnd() < 0.7 ? "#FFFFFF" : P.yellow;
      break;
    case "shoot":
      p.t = 4 + rnd() * 8;
      break;
    case "bokeh":
      p.x = edgeX(w);
      p.y = rnd() * h;
      p.r = 18 + rnd() * 40;
      p.vy = -(3 + rnd() * 5);
      p.col = [P.magenta, P.amber, "#5AB4E0", P.green][Math.floor(rnd() * 4)];
      break;
    case "cell":
      p.x = edgeX(w);
      p.y = rnd() * h;
      p.r = 8 + rnd() * 12;
      p.vx = (rnd() - 0.5) * 8;
      p.vy = (rnd() - 0.5) * 8;
      break;
    case "node":
      p.x = Math.round(edgeX(w) / 30) * 30;
      p.y = Math.round((rnd() * h) / 30) * 30;
      break;
    case "rise":
      p.x = edgeX(w);
      p.y = h * (0.6 + rnd() * 0.4);
      p.vy = -(10 + rnd() * 10);
      p.r = 3 + rnd() * 3;
      p.col = P.green;
      break;
    case "rain":
      p.vy = 420 + rnd() * 160;
      break;
  }
  return p;
}

function drawStar(c, x, y, r) {
  c.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4,
      rr = k % 2 ? r * 0.36 : r;
    c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
  c.fill();
}

function ambientLayer(cv, getScene, opt) {
  const c = cv.getContext("2d");
  const low = ME.lowSpec(),
    still = ME.calm();
  let w = 0,
    h = 0,
    dpr = 1,
    k = 1,
    parts = [],
    fx = [],
    decor = [],
    spec = null,
    grass = [];

  function build() {
    spec = getScene();
    decor = spec.decor || [];
    parts = [];
    const amb = spec.amb || {};
    let total = 0;
    for (const kind of Object.keys(amb)) {
      let n = amb[kind];
      if (low) n = Math.max(kind === "plane" || kind === "shoot" ? 1 : 0, Math.round(n * 0.35));
      for (let i = 0; i < n && total < MAX_PARTICLES; i++, total++) {
        const p = spawn(kind, w, h);
        if (kind === "rain") {
          const r = decor.find((d) => d.k === "rain");
          if (r) {
            p.x = (r.x + rnd() * (r.x1 - r.x)) * k;
            p.y = (r.y + rnd() * (r.y1 - r.y)) * k;
            p.top = r.y * k;
            p.bot = r.y1 * k;
            p.x0 = r.x * k;
            p.x1 = r.x1 * k;
          }
        }
        parts.push(p);
      }
    }
    grass = [];
    const g = decor.find((d) => d.k === "grass");
    if (g) {
      const nb = low ? 18 : 40;
      for (let i = 0; i < nb; i++) {
        let x = (i + rnd() * 0.8) / nb;
        x = x < 0.5 ? x * 0.44 : 0.56 + (x - 0.5) * 0.88; // the outer bands only
        grass.push({ x, h: 18 + rnd() * 26, ph: rnd() * 6.28 });
      }
    }
  }
  function size(W, Hh) {
    dpr = low ? 1 : Math.min(2, window.devicePixelRatio || 1);
    w = W;
    h = Hh;
    k = h / H;
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    build();
  }

  function draw(t) {
    if (!w || !h) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const dark = !!THEMES[opt.name()].dark;
    // decor under the particles
    for (const d of decor) {
      if (d.k === "rays") {
        for (let i = 0; i < d.n; i++) {
          const a = d.a0 + ((d.a1 - d.a0) * (i + 0.5)) / d.n + Math.sin(t * 0.15 + i) * 0.03;
          const al = (d.dark ? 0.07 : 0.1) + 0.05 * Math.sin(t * 0.5 + i * 1.7);
          const x = d.x * k,
            y = d.y * k,
            len = h * 1.3,
            sp = 0.05;
          const gr = c.createLinearGradient(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len);
          gr.addColorStop(0, `rgba(${d.col},${al})`);
          gr.addColorStop(1, `rgba(${d.col},0)`);
          c.fillStyle = gr;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + Math.cos(a - sp) * len, y + Math.sin(a - sp) * len);
          c.lineTo(x + Math.cos(a + sp) * len, y + Math.sin(a + sp) * len);
          c.fill();
        }
      } else if (d.k === "vines") {
        c.strokeStyle = d.col;
        c.lineWidth = 5;
        c.lineCap = "round";
        d.xs.forEach((vx, i) => {
          const x = vx * k,
            len = h * (0.26 + (i % 3) * 0.08),
            sway = Math.sin(t * 0.9 + i * 1.3) * 14;
          c.beginPath();
          c.moveTo(x, -4);
          c.quadraticCurveTo(x + sway * 0.4, len * 0.5, x + sway, len);
          c.stroke();
          c.fillStyle = i % 2 ? "#3FAF6C" : "#2F9A5C";
          for (let j = 1; j <= 4; j++) {
            const q = j / 4.4,
              lx = x + sway * q * q,
              ly = len * q;
            c.beginPath();
            c.ellipse(lx + (j % 2 ? 9 : -9), ly, 10, 5, j % 2 ? 0.5 : -0.5, 0, 6.28);
            c.fill();
          }
        });
      } else if (d.k === "seaweed") {
        c.lineCap = "round";
        d.xs.forEach((vx, i) => {
          const x = vx * k,
            len = h * (0.16 + (i % 3) * 0.06);
          c.strokeStyle = i % 2 ? "#3FAF6C" : d.col;
          c.lineWidth = 9;
          c.beginPath();
          c.moveTo(x, h + 4);
          for (let j = 1; j <= 6; j++) {
            const q = j / 6;
            c.lineTo(x + Math.sin(t * 1.2 + i + q * 3) * 12 * q, h - len * q);
          }
          c.stroke();
        });
      } else if (d.k === "windmill") {
        const x = d.x * k,
          y = d.y * k,
          r = d.r * k,
          a0 = still ? 0.3 : t * 0.7;
        c.fillStyle = "#FFFFFF";
        c.strokeStyle = P.plum;
        c.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          const a = a0 + (i * Math.PI) / 2;
          c.save();
          c.translate(x, y);
          c.rotate(a);
          c.beginPath();
          c.rect(6, -9, r, 18);
          c.fill();
          c.stroke();
          c.restore();
        }
        c.fillStyle = P.plum;
        c.beginPath();
        c.arc(x, y, 10, 0, 6.28);
        c.fill();
      } else if (d.k === "bunting") {
        const y0 = d.y * k,
          n = Math.max(8, Math.round(w / 70));
        c.strokeStyle = "rgba(99,22,84,0.5)";
        c.lineWidth = 2;
        c.beginPath();
        for (let i = 0; i <= n; i++) {
          const x = (i / n) * w,
            sag = Math.sin((i / n) * Math.PI) * 26;
          i ? c.lineTo(x, y0 + sag) : c.moveTo(x, y0 + sag);
        }
        c.stroke();
        for (let i = 0; i < n; i++) {
          const x = ((i + 0.5) / n) * w,
            sag = Math.sin(((i + 0.5) / n) * Math.PI) * 26,
            sw = Math.sin(t * 1.6 + i) * 3;
          c.fillStyle = COLS[i % COLS.length];
          c.beginPath();
          c.moveTo(x - 16, y0 + sag);
          c.lineTo(x + 16, y0 + sag);
          c.lineTo(x + sw, y0 + sag + 34);
          c.fill();
        }
      } else if (d.k === "fizz") {
        c.strokeStyle = "rgba(255,255,255,0.9)";
        c.lineWidth = 2;
        d.spots.forEach((s, i) => {
          for (let j = 0; j < (low ? 1 : 3); j++) {
            const q = (t * 0.35 + j / 3 + i * 0.13) % 1;
            c.globalAlpha = 1 - q;
            c.beginPath();
            c.arc(s[0] * k + Math.sin(q * 9 + j) * s[2] * k * 0.3, s[1] * k - q * 60 * k, 3 + j, 0, 6.28);
            c.stroke();
          }
        });
        c.globalAlpha = 1;
      } else if (d.k === "scan") {
        const y = ((t * 30) % (h + 120)) - 60;
        const gr = c.createLinearGradient(0, y - 40, 0, y + 40);
        gr.addColorStop(0, "rgba(99,22,84,0)");
        gr.addColorStop(0.5, "rgba(99,22,84,0.05)");
        gr.addColorStop(1, "rgba(99,22,84,0)");
        c.fillStyle = gr;
        c.fillRect(0, y - 40, w, 80);
      }
    }
    // particles
    for (const p of parts) drawPart(p, t, dark);
    for (const p of fx) drawFx(p);
    // grass on top
    if (grass.length) {
      const g = decor.find((d) => d.k === "grass");
      c.strokeStyle = g.col;
      c.lineWidth = 3;
      c.lineCap = "round";
      c.beginPath();
      grass.forEach((b) => {
        const x = b.x * w,
          sway = Math.sin(t * 1.3 + b.ph + b.x * 4) * 6;
        c.moveTo(x, h);
        c.quadraticCurveTo(x + sway * 0.4, h - b.h * 0.6, x + sway, h - b.h);
      });
      c.stroke();
    }
  }

  function drawPart(p, t) {
    switch (p.k) {
      case "cloud": {
        c.globalAlpha = 0.75;
        c.fillStyle = "#FFFFFF";
        const s = p.s;
        c.beginPath();
        c.ellipse(p.x, p.y + 10 * s, 110 * s, 26 * s, 0, 0, 6.28);
        c.ellipse(p.x - 40 * s, p.y, 46 * s, 34 * s, 0, 0, 6.28);
        c.ellipse(p.x + 20 * s, p.y - 12 * s, 56 * s, 44 * s, 0, 0, 6.28);
        c.fill();
        c.globalAlpha = 1;
        break;
      }
      case "butterfly": {
        const x = p.hx + Math.sin(t * 0.6 + p.ph) * 60,
          y = p.hy + Math.sin(t * 1.1 + p.ph * 2) * 40;
        const flap = 0.25 + 0.75 * Math.abs(Math.sin(t * 9 + p.ph));
        c.save();
        c.translate(x, y);
        c.rotate(Math.cos(t * 0.6 + p.ph) * 0.3);
        c.scale(flap, 1);
        c.fillStyle = p.col;
        c.globalAlpha = 0.9;
        c.beginPath();
        c.ellipse(-p.s * 0.6, -p.s * 0.3, p.s * 0.75, p.s * 0.6, -0.5, 0, 6.28);
        c.ellipse(p.s * 0.6, -p.s * 0.3, p.s * 0.75, p.s * 0.6, 0.5, 0, 6.28);
        c.fill();
        c.fillStyle = P.amber;
        c.beginPath();
        c.ellipse(-p.s * 0.45, p.s * 0.45, p.s * 0.45, p.s * 0.35, 0.4, 0, 6.28);
        c.ellipse(p.s * 0.45, p.s * 0.45, p.s * 0.45, p.s * 0.35, -0.4, 0, 6.28);
        c.fill();
        c.restore();
        c.globalAlpha = 1;
        c.strokeStyle = P.plum;
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(x, y - p.s * 0.6);
        c.lineTo(x, y + p.s * 0.7);
        c.stroke();
        break;
      }
      case "pollen":
      case "sparkle":
      case "mote": {
        const tw = 0.35 + 0.35 * Math.sin(t * 2 + p.ph);
        c.globalAlpha = p.k === "mote" ? tw * 0.8 : tw;
        c.fillStyle = p.k === "mote" ? "#E9C77A" : p.k === "pollen" ? P.amber : p.col;
        const x = p.x + Math.sin(t * 0.7 + p.ph) * 10;
        if (p.k === "sparkle") drawStar(c, x, p.y, p.r * 2.2);
        else {
          c.beginPath();
          c.arc(x, p.y, p.r, 0, 6.28);
          c.fill();
        }
        c.globalAlpha = 1;
        break;
      }
      case "leaf": {
        c.save();
        c.translate(p.x + Math.sin(t * 1.4 + p.ph) * 24, p.y);
        c.rotate(Math.sin(t * 1.8 + p.ph) * 0.9);
        c.fillStyle = p.ph > 3 ? "#3FAF6C" : "#7FC96A";
        c.beginPath();
        c.ellipse(0, 0, p.s, p.s * 0.45, 0, 0, 6.28);
        c.fill();
        c.restore();
        break;
      }
      case "bird": {
        const flap = Math.sin(t * 7 + p.ph);
        c.strokeStyle = "rgba(61,14,55,0.55)";
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(p.x - p.s, p.y - p.s * 0.4 * flap);
        c.quadraticCurveTo(p.x - p.s * 0.4, p.y - p.s * 0.2, p.x, p.y + 2);
        c.quadraticCurveTo(p.x + p.s * 0.4, p.y - p.s * 0.2, p.x + p.s, p.y - p.s * 0.4 * flap);
        c.stroke();
        break;
      }
      case "plane": {
        if (p.x < -60 || p.x > w + 60) break;
        c.strokeStyle = "rgba(255,255,255,0.8)";
        c.lineWidth = 3;
        c.setLineDash([10, 10]);
        c.beginPath();
        c.moveTo(Math.max(0, p.x - 260), p.y + 2);
        c.lineTo(p.x - 30, p.y + 2);
        c.stroke();
        c.setLineDash([]);
        c.fillStyle = "#FFFFFF";
        c.strokeStyle = P.plum;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(p.x - 30, p.y);
        c.quadraticCurveTo(p.x, p.y - 8, p.x + 26, p.y);
        c.quadraticCurveTo(p.x, p.y + 8, p.x - 30, p.y);
        c.fill();
        c.stroke();
        c.fillStyle = P.magenta;
        c.beginPath();
        c.moveTo(p.x - 4, p.y);
        c.lineTo(p.x - 18, p.y + 16);
        c.lineTo(p.x - 10, p.y + 16);
        c.lineTo(p.x + 8, p.y);
        c.moveTo(p.x - 28, p.y);
        c.lineTo(p.x - 34, p.y - 12);
        c.lineTo(p.x - 24, p.y - 2);
        c.fill();
        break;
      }
      case "bubble": {
        c.strokeStyle = "rgba(255,255,255,0.85)";
        c.lineWidth = 2;
        c.beginPath();
        c.arc(p.x + Math.sin(t * 2 + p.ph) * 6, p.y, p.r, 0, 6.28);
        c.stroke();
        c.fillStyle = "rgba(255,255,255,0.5)";
        c.beginPath();
        c.arc(p.x + Math.sin(t * 2 + p.ph) * 6 - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.25, 0, 6.28);
        c.fill();
        break;
      }
      case "fish": {
        c.save();
        c.translate(p.x, p.y + Math.sin(t * 1.5 + p.ph) * 6);
        c.scale(p.dir, 1);
        c.fillStyle = p.col;
        c.beginPath();
        c.ellipse(0, 0, p.s, p.s * 0.55, 0, 0, 6.28);
        c.fill();
        const wag = Math.sin(t * 8 + p.ph) * 0.3;
        c.beginPath();
        c.moveTo(-p.s * 0.8, 0);
        c.lineTo(-p.s * 1.6, -p.s * (0.55 + wag));
        c.lineTo(-p.s * 1.6, p.s * (0.55 - wag));
        c.fill();
        c.fillStyle = "#fff";
        c.beginPath();
        c.arc(p.s * 0.45, -p.s * 0.12, p.s * 0.16, 0, 6.28);
        c.fill();
        c.restore();
        break;
      }
      case "star": {
        c.globalAlpha = 0.3 + 0.6 * Math.abs(Math.sin(t * 1.2 + p.ph));
        c.fillStyle = p.col;
        drawStar(c, p.x, p.y, p.r * 2);
        c.globalAlpha = 1;
        break;
      }
      case "shoot": {
        const q = p.t < 0 ? -p.t : -1; // 0…1 while streaking
        if (q >= 0 && q <= 1) {
          const x = w * 0.85 - q * w * 0.5,
            y = h * 0.06 + q * h * 0.12;
          const gr = c.createLinearGradient(x, y, x + 120, y - 30);
          gr.addColorStop(0, "rgba(255,255,255,0.9)");
          gr.addColorStop(1, "rgba(255,255,255,0)");
          c.strokeStyle = gr;
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + 120, y - 30);
          c.stroke();
        }
        break;
      }
      case "bokeh": {
        const gr = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        gr.addColorStop(0, p.col + "2A");
        gr.addColorStop(1, p.col + "00");
        c.fillStyle = gr;
        c.beginPath();
        c.arc(p.x, p.y, p.r, 0, 6.28);
        c.fill();
        break;
      }
      case "cell": {
        c.strokeStyle = "rgba(47,154,92,0.45)";
        c.fillStyle = "rgba(191,231,204,0.35)";
        c.lineWidth = 2;
        c.beginPath();
        c.ellipse(p.x, p.y, p.r, p.r * 0.8, p.ph, 0, 6.28);
        c.fill();
        c.stroke();
        c.fillStyle = "rgba(176,79,160,0.4)";
        c.beginPath();
        c.arc(p.x + p.r * 0.2, p.y, p.r * 0.28, 0, 6.28);
        c.fill();
        break;
      }
      case "node": {
        const a = Math.max(0, Math.sin(t * 0.9 + p.ph));
        c.globalAlpha = a * 0.7;
        c.strokeStyle = P.magenta;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(p.x - 7, p.y);
        c.lineTo(p.x + 7, p.y);
        c.moveTo(p.x, p.y - 7);
        c.lineTo(p.x, p.y + 7);
        c.stroke();
        c.globalAlpha = 1;
        break;
      }
      case "rise": {
        c.globalAlpha = 0.5;
        c.fillStyle = p.col;
        c.beginPath();
        c.arc(p.x, p.y, p.r, 0, 6.28);
        c.fill();
        c.globalAlpha = 1;
        break;
      }
      case "rain": {
        if (p.x0 === undefined) break;
        c.strokeStyle = "rgba(90,140,200,0.55)";
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - 3, p.y + 14);
        c.stroke();
        break;
      }
    }
  }

  function step(dt) {
    for (const p of parts) {
      switch (p.k) {
        case "cloud":
          p.x += p.vx * dt;
          if (p.x > w + 150) p.x = -150;
          break;
        case "pollen":
        case "sparkle":
        case "mote":
        case "bubble":
        case "rise":
          p.y += p.vy * dt;
          if (p.y < -20) {
            spawn(p.k, w, h, p);
            p.y = h + 10;
          }
          break;
        case "leaf":
          p.y += p.vy * dt;
          if (p.y > h + 20) {
            spawn("leaf", w, h, p);
            p.y = -20;
          }
          break;
        case "bird":
          p.x += p.vx * dt;
          if (p.x > w + 40) {
            p.x = -40 - rnd() * 300;
            p.y = h * (0.06 + rnd() * 0.12);
          }
          break;
        case "plane":
          p.x += p.vx * dt;
          if (p.x > w + 300) p.x = -400 - rnd() * w;
          break;
        case "fish":
          p.x += p.vx * dt;
          if (p.x > w + 40 || p.x < -40) {
            p.dir = -p.dir;
            p.vx = -p.vx;
          }
          break;
        case "shoot":
          p.t -= dt;
          if (p.t < -1) p.t = 6 + rnd() * 10;
          break;
        case "bokeh":
          p.y += p.vy * dt;
          if (p.y < -p.r) p.y = h + p.r;
          break;
        case "cell":
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.x < -30 || p.x > w + 30 || p.y < -30 || p.y > h + 30) spawn("cell", w, h, p);
          break;
        case "rain":
          if (p.x0 === undefined) break;
          p.y += p.vy * dt;
          if (p.y > p.bot) {
            p.y = p.top;
            p.x = p.x0 + rnd() * (p.x1 - p.x0);
          }
          break;
      }
    }
    for (const f of fx) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy += (f.g || 0) * dt;
      f.life -= dt / f.ttl;
    }
    fx = fx.filter((f) => f.life > 0);
  }

  function drawFx(f) {
    c.globalAlpha = Math.max(0, Math.min(1, f.life));
    c.fillStyle = f.col;
    if (f.k === "spark") drawStar(c, f.x, f.y, f.r);
    else if (f.k === "puff") {
      const r = f.r * (1.6 - f.life * 0.6);
      c.beginPath();
      c.arc(f.x, f.y, r, 0, 6.28);
      c.fill();
    } else if (f.k === "petal") {
      c.save();
      c.translate(f.x, f.y);
      c.rotate(f.life * 6 + f.ph);
      c.beginPath();
      c.ellipse(0, 0, f.r, f.r * 0.55, 0, 0, 6.28);
      c.fill();
      c.restore();
    } else if (f.k === "bub") {
      c.strokeStyle = "rgba(255,255,255,0.95)";
      c.lineWidth = 2;
      c.beginPath();
      c.arc(f.x, f.y, f.r, 0, 6.28);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  /** Effect particles for an Easter egg at (x, y) in canvas px. */
  function burstAt(kind, x, y, col) {
    const n = Math.min(low ? 5 : 10, MAX_FX - fx.length);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + rnd() * 0.4;
      if (kind === "glow")
        fx.push({
          k: "spark",
          x,
          y,
          vx: Math.cos(a) * 140,
          vy: Math.sin(a) * 140,
          r: 8 + rnd() * 6,
          col: i % 2 ? P.yellow : "#FFFFFF",
          life: 1,
          ttl: 0.9,
        });
      else if (kind === "puff")
        fx.push({
          k: "puff",
          x: x + Math.cos(a) * 40,
          y: y + Math.sin(a) * 20,
          vx: Math.cos(a) * 50,
          vy: Math.sin(a) * 26,
          r: 16 + rnd() * 10,
          col: "#FFFFFF",
          life: 1,
          ttl: 0.8,
        });
      else if (kind === "petals")
        fx.push({
          k: "petal",
          x,
          y,
          vx: (rnd() - 0.5) * 120,
          vy: -90 - rnd() * 90,
          g: 60,
          r: 9 + rnd() * 4,
          col: col || P.magenta,
          ph: rnd() * 6,
          life: 1,
          ttl: 1.6,
        });
      else if (kind === "bubbles")
        fx.push({
          k: "bub",
          x: x + (rnd() - 0.5) * 40,
          y,
          vx: (rnd() - 0.5) * 30,
          vy: -80 - rnd() * 80,
          r: 5 + rnd() * 7,
          col: "#fff",
          life: 1,
          ttl: 1.4,
        });
    }
  }

  return { size, draw, step, burstAt, rebuild: build, still };
}

/**
 * The calm surround for a self-contained activity (one that draws its own sky, ground or sun): the
 * scene's mood only, a soft tint and a faint tier pattern, never a second sun, horizon or hill.
 */
function surround(name, W, u, tier) {
  const dark = !!THEMES[name].dark;
  const top = dark ? "#3D0E37" : "#FFFFFF",
    bot = dark ? "#24081F" : P.tint || "#F7F1F5";
  const ink = dark ? "#FFFFFF" : P.plum || "#631654";
  let pat = "";
  if (tier === "middle" || tier === "senior") pat = grid(W, 60, ink, dark ? 0.05 : 0.045);
  else {
    // soft confetti dots, kept to the outer edges
    const rnd = seeded(name + "-calm");
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? W - rnd() * W * 0.16 : rnd() * W * 0.16;
      const col = [P.magenta, P.orange, P.amber, P.green][i % 4];
      pat += `<circle cx="${f1(side)}" cy="${f1(rnd() * H)}" r="${f1(4 + rnd() * 8)}" fill="${col}" opacity="${dark ? 0.22 : 0.16}"/>`;
    }
  }
  const svg =
    `<defs>${lin(u + "calm", [
      [0, top],
      [1, bot],
    ])}</defs>` +
    `<rect width="${f1(W)}" height="${H}" fill="url(#${u}calm)"/>` +
    pat;
  return { svg, decor: [], amb: dark ? { star: 10 } : { sparkle: 5, mote: 4 } };
}

// ─── mounting ──────────────────────────────────────────────────────────────────────────────────
function render(name, W, tier, frame, calm) {
  const u = "sb" + ++seq + "_";
  const eggs = [];
  const out = calm ? surround(name, W, u, tier) : PAINT[name](W, u, eggs, seeded(name), tier);
  let body = out.svg;
  let decor = out.decor || [];
  // a framed class stage shows only the edges: keep the ground, pattern and light, drop props
  if (frame && body.includes(PROPS)) {
    body = body.slice(0, body.indexOf(PROPS));
    decor = decor.filter((d) => d.k !== "fizz" && d.k !== "windmill");
  }
  const svg = `<svg class="sb-art" viewBox="0 0 ${f1(W)} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${body}</svg>`;
  return { svg, eggs: frame ? [] : eggs, decor, amb: out.amb || {} };
}

let current = null;

/** Mounts the living backdrop at the back of `host`. Returns a controller, or null for "backdrop": "none". */
function mount(host, activity, opt) {
  opt = opt || {};
  const a = activity || {};
  let name = themeName(opt.scene) || resolveScene(a);
  if (!name || !host) return null;
  ensureStyle();
  const tier = tierOf(a.level);
  const sketch = opt.sketch !== undefined ? !!opt.sketch : wantsSketch(a);
  const eggsOn = opt.eggs !== undefined ? !!opt.eggs : sketchLevel(a.level);
  const frame = !!opt.frame;
  // a self-contained activity already draws its own world: only a calm surround, no second sun
  const calm = (opt.mode || backdropModeOf(a)) === "self-contained";
  const low = ME.lowSpec();

  host.classList.add("sb-host");
  if (sketch) host.classList.add("sb-sketchy");
  const root = document.createElement("div");
  root.className = "sb-root" + (sketch ? " sb-sketch-mode" : " is-alive");
  root.setAttribute("aria-hidden", "true");
  const sketchEl = sketch ? document.createElement("div") : null;
  if (sketchEl) sketchEl.className = "sb-sketch";
  const live = document.createElement("div");
  live.className = "sb-live";
  const base = document.createElement("div");
  base.className = "sb-base";
  const cv = document.createElement("canvas");
  cv.className = "sb-amb";
  const veil = document.createElement("div");
  veil.className = "sb-veil";
  live.append(base, cv, veil);
  if (sketchEl) root.append(sketchEl);
  root.append(live);
  host.prepend(root);
  const eggLayer = document.createElement("div");
  eggLayer.className = "sb-eggs";
  if (eggsOn) host.append(eggLayer);

  let drawn = null;
  let photo = null;
  let alive = !sketch;
  let W = 0,
    Hpx = 0;
  const amb = ambientLayer(cv, () => drawn || { decor: [], amb: {} }, { name: () => name });

  function paint() {
    if (!W || !Hpx) return;
    drawn = render(name, (W / Hpx) * H, tier, frame, calm);
    root.dataset.scene = name;
    root.dataset.mode = calm ? "self-contained" : "full";
    root.classList.toggle("sb-dark", !!THEMES[name].dark);
    host.classList.toggle("sb-dark-host", !!THEMES[name].dark);
    const art = photo && !calm ? `<img class="sb-photo" src="${photo}" alt="" draggable="false">` : drawn.svg;
    base.innerHTML = art;
    base.classList.toggle("has-photo", !!photo);
    if (sketchEl) sketchEl.innerHTML = photo && !calm ? art : render(name, (W / Hpx) * H, tier, frame, calm).svg;
    placeEggs();
    amb.size(W, Hpx);
    if (amb.still) amb.draw(0);
  }
  function placeEggs() {
    eggLayer.replaceChildren();
    if (!eggsOn || photo || !drawn) return;
    const k = Hpx / H,
      ox = 0;
    drawn.eggs.forEach((e) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sb-egg";
      const size = Math.max(64, e.r * 2 * k);
      b.style.cssText = `width:${size}px;height:${size}px;transform:translate(${e.x * k + ox - size / 2}px,${e.y * k - size / 2}px)`;
      b.setAttribute("aria-label", e.label);
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        // a card, word or button of the activity drawn over the sun (or cloud, flower) wins the tap:
        // the Easter egg only answers where the habitat itself shows
        const over = contentAt(ev.clientX, ev.clientY);
        if (over) return over.click();
        tapEgg(e);
      });
      eggLayer.appendChild(b);
    });
  }
  function contentAt(x, y) {
    if (!(x || y)) return null; // a keyboard press has no point
    eggLayer.style.visibility = "hidden";
    const hit = document.elementFromPoint(x, y);
    eggLayer.style.visibility = "";
    if (!hit || root.contains(hit) || !host.contains(hit) || hit === host) return null;
    const press = hit.closest("button, a, [role='button'], .st-pick");
    if (press && host.contains(press)) return press;
    // an empty layout box (a full-stage flex column) is see-through: the habitat shows, the egg answers
    for (let n = hit; n && n !== host; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const solid = !/rgba\([^)]*,\s*0\)|transparent/.test(cs.backgroundColor) || cs.backgroundImage !== "none";
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (solid || own || /^(IMG|SVG|VIDEO|CANVAS)$/i.test(n.tagName)) return n;
    }
    return null;
  }
  function tapEgg(e) {
    if (!alive) return;
    const g = base.querySelector(`[data-egg="${e.i}"]`);
    if (g && g.animate && !ME.calm())
      g.animate(
        e.fx === "glow"
          ? [
              { transform: "scale(1)" },
              { transform: "scale(1.22)", filter: "brightness(1.25)" },
              { transform: "scale(1)" },
            ]
          : [
              { transform: "scale(1,1)" },
              { transform: "scale(1.18,0.84)", offset: 0.3 },
              { transform: "scale(0.92,1.1)", offset: 0.6 },
              { transform: "scale(1,1)" },
            ],
        { duration: e.fx === "glow" ? 900 : 520, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
      );
    const k = Hpx / H;
    amb.burstAt(e.fx, e.x * k, e.y * k, e.k === "flower" ? COLS[e.i % COLS.length] : null);
    if (ME.calm()) amb.draw(0);
    if (e.fx === "glow") MagicAudio.playTheme({ name: "magic", now: true, volume: 0.6 });
    else MagicAudio.playSfx("pop");
  }

  function measure() {
    const r = host.getBoundingClientRect();
    const w = Math.round(r.width),
      h = Math.round(r.height);
    if (w === W && h === Hpx) return;
    W = w;
    Hpx = h;
    paint();
  }
  const ro = window.ResizeObserver ? new ResizeObserver(() => measure()) : null;
  if (ro) ro.observe(host);
  measure();

  imageFor(name, a.backdropImage).then((src) => {
    if (!src || calm || !root.isConnected) return;
    const img = new Image();
    img.onload = () => {
      if (!root.isConnected) return;
      photo = src;
      paint();
      base.animate && !ME.calm() && base.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
    };
    img.src = src;
  });

  const stopLoop = amb.still
    ? () => {}
    : ME.loop(cv, (dt, t) => {
        if (!alive) return;
        amb.step(dt);
        amb.draw(t);
      });

  const ctl = {
    el: root,
    get scene() {
      return name;
    },
    get alive() {
      return alive;
    },
    tier,
    sketch,
    mode: calm ? "self-contained" : "full",
    setScene(next) {
      next = themeName(next);
      if (!next || next === name) return;
      name = next;
      photo = null;
      paint();
      imageFor(name, null).then((src) => {
        if (src && !calm && name === next) {
          photo = src;
          paint();
        }
      });
      if (base.animate && !ME.calm())
        base.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 450, easing: "ease-out" });
    },
    wake(x, y) {
      if (alive) return;
      alive = true;
      const r = root.getBoundingClientRect();
      root.style.setProperty("--sb-x", (x !== undefined && x !== null ? x - r.left : r.width / 2) + "px");
      root.style.setProperty("--sb-y", (y !== undefined && y !== null ? y - r.top : r.height / 2) + "px");
      root.classList.add("is-alive");
      eggLayer.classList.add("is-on");
      if (amb.still) amb.draw(0);
    },
    sleep() {
      if (!sketch || !alive) return;
      alive = false;
      root.classList.remove("is-alive");
      eggLayer.classList.remove("is-on");
    },
    stop() {
      stopLoop();
      if (ro) ro.disconnect();
      root.remove();
      eggLayer.remove();
      host.classList.remove("sb-host", "sb-sketchy", "sb-dark-host");
    },
  };
  if (!sketch) eggLayer.classList.add("is-on");
  if (low) root.classList.add("sb-low");
  return ctl;
}

/** Puts a backdrop behind every split-screen stage column (class templates) that appears in `area`. */
function attach(area, activity) {
  if (!area || !activity || resolveScene(activity) === null) return () => {};
  const mounted = [];
  function scan() {
    area.querySelectorAll(".st-split-stage").forEach((col) => {
      if (col.classList.contains("sb-host") || col.closest(".ey-studio") || col.querySelector(".ey-live")) return;
      const tier = tierOf(activity.level);
      const c = mount(col, activity, { sketch: false, eggs: false, frame: tier === "middle" || tier === "senior" });
      if (c) mounted.push(c);
    });
  }
  scan();
  const mo = window.MutationObserver ? new MutationObserver(scan) : null;
  if (mo) mo.observe(area, { childList: true, subtree: true });
  return function stop() {
    if (mo) mo.disconnect();
    mounted.forEach((c) => c.stop());
  };
}

// ─── pictures on the habitat: no more white-box stickers ───────────────────────────────────────
const STYLES = ["blend", "window", "cutout"];
/** Looks at a picture's border: transparent → cutout, plain white → blend (multiply), else → window. */
function classify(img) {
  try {
    const n = 48;
    const cv = document.createElement("canvas");
    cv.width = cv.height = n;
    const c = cv.getContext("2d", { willReadFrequently: true });
    c.drawImage(img, 0, 0, n, n);
    const d = c.getImageData(0, 0, n, n).data;
    let clear = 0,
      white = 0,
      all = 0;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        if (x > 1 && x < n - 2 && y > 1 && y < n - 2) continue;
        const i = (y * n + x) * 4;
        all++;
        if (d[i + 3] < 24) clear++;
        else if (
          Math.min(d[i], d[i + 1], d[i + 2]) > 222 &&
          Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 34
        )
          white++;
      }
    if (clear / all > 0.5) return "cutout";
    if ((white + clear) / all > 0.6) return "blend";
    return "window";
  } catch {
    return "blend";
  }
}
/**
 * Sets how a picture sits on the backdrop: box gets .sb-img-blend | .sb-img-window | .sb-img-cutout.
 * style "auto" (default) decides from the picture itself once it has loaded.
 */
function fitPicture(box, img, style) {
  if (!box || !img) return;
  const set = (s) => {
    STYLES.forEach((k) => box.classList.toggle("sb-img-" + k, k === s));
    box.dataset.imageStyle = s;
  };
  if (STYLES.includes(style)) return set(style);
  const go = () => set(classify(img));
  if (img.complete && img.naturalWidth) go();
  else img.addEventListener("load", go, { once: true });
}

// ─── placement: ground, sky, water or centre (CLAUDE.md §10) ──────────────────────────────────
const PLACE = ["ground", "sky", "water", "center"];
/**
 * Puts a picture on its own part of the habitat: walking animals, vehicles, plants and objects stand
 * on the ground with a contact shadow; flyers sit in the sky; swimmers in the water; letters,
 * numbers, shapes and planets in the centre. Returns the placement it chose.
 */
function place(el, item, activity) {
  if (!el) return "center";
  const p = placementOf(item, activity || current);
  PLACE.forEach((k) => el.classList.toggle("sb-place-" + k, k === p));
  el.dataset.placement = p;
  // a ground picture stands on its feet: the empty margin under the subject is trimmed away, so
  // the subject itself (not its picture's white border) meets the contact shadow on the horizon
  queueMicrotask(() =>
    el.querySelectorAll("img").forEach((img) => (p === "ground" ? standOnGround(img) : unTrim(img))),
  );
  return p;
}
const trimmed = new WeakMap();
/** The empty fraction (white or transparent) under the subject of a picture, 0 … 0.4. */
function emptyBelow(img) {
  try {
    const n = 64;
    const cv = document.createElement("canvas");
    cv.width = cv.height = n;
    const c = cv.getContext("2d", { willReadFrequently: true });
    c.drawImage(img, 0, 0, n, n);
    const d = c.getImageData(0, 0, n, n).data;
    for (let y = n - 1; y > n * 0.6; y--) {
      let ink = 0;
      for (let x = 0; x < n; x++) {
        const i = (y * n + x) * 4;
        const lo = Math.min(d[i], d[i + 1], d[i + 2]);
        if (d[i + 3] > 40 && lo < 226) ink++;
      }
      if (ink > n * 0.04) return Math.min(0.4, (n - 1 - y) / n);
    }
    return 0.4;
  } catch {
    return 0;
  }
}
function unTrim(img) {
  const t = trimmed.get(img);
  if (t) t.disconnect();
  trimmed.delete(img);
  img.style.translate = "";
}
function standOnGround(img) {
  if (trimmed.has(img)) return;
  const go = () => {
    const frac = emptyBelow(img);
    const fit = () => {
      if (!frac || !img.naturalWidth) return (img.style.translate = "");
      const r = img.getBoundingClientRect();
      // object-fit: contain, anchored at the bottom: the drawn picture's height inside the element
      const h = Math.min(r.height, (r.width * img.naturalHeight) / img.naturalWidth);
      img.style.translate = `0 ${Math.round(frac * h)}px`;
    };
    fit();
    const ro = window.ResizeObserver ? new ResizeObserver(fit) : { disconnect() {} };
    if (ro.observe) ro.observe(img);
    trimmed.set(img, ro);
  };
  trimmed.set(img, { disconnect() {} });
  if (img.complete && img.naturalWidth) go();
  else img.addEventListener("load", go, { once: true });
}

export const Backdrops = {
  THEMES,
  THEME_NAMES,
  tierOf,
  sketchLevel,
  wantsSketch,
  resolve: resolveScene,
  use(activity) {
    current = activity || null;
  },
  active() {
    return current;
  },
  mount,
  attach,
  fitPicture,
  classify,
  place,
  placementOf,
  modeOf: backdropModeOf,
};
if (typeof window !== "undefined") window.MagicBackdrops = Backdrops;
