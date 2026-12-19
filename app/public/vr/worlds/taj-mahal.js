// The Taj Mahal, Agra, life-size and walkable (VR walk-through, 2026-12-18). Drawn in code from
// its published measurements (see SOURCES): the forecourt, the great gate, the four-part garden
// with its water channels, fountains and cypress rows, the raised marble tank, the red sandstone
// terrace, the marble platform with its steps, the tomb with its four great arches, drum, onion
// dome and chhatris, the four minarets, the main hall inside (eight sides, the marble screen and
// the two cenotaphs), the mosque and its twin the jawab, and the Yamuna behind.
//
// World axes: metres, x east, y up, z south (north is −z). The centre of the garden is (0, 0, 0).
// Returns the picture (merged by material, a few draw calls) and simple invisible proxies that
// the walk layer (/shared/vr-walk.js) uses for floors, walls and water.
//
// Measurements (about): garden 296 m square; gate 41.2 × 34 m, 23 m high; terrace 300 × 112 m;
// tomb 56.9 m square at its base, about 68 m high from its platform, dome about 35 m on a 7 m
// drum; minarets a little over 40 m; mosque 56.6 × 23.4 m. Our own drawing: simplified, not a
// survey, and the inside of the tomb is our reconstruction from published plans and descriptions.
//
// Surfaces (step 2, 2026-12-18): our own AI-made pictures in /assets/vr/taj/ (white marble,
// pietra dura inlay, the black inlay band round the great arches, carved flower dado panels, red
// sandstone with white inlay, paving, lawn, the hall's star floor, the marble jali and the sky),
// listed in credits.json. Each one replaces a drawing made in code as soon as it has loaded, so
// the world works without them. The pools reflect the tomb (a cube map taken once).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Real } from "/shared/vr-real.js";
import { People } from "/shared/vr-people.js";

export const SOURCES = [
  {
    title: "Origins and architecture of the Taj Mahal (Wikipedia)",
    url: "https://en.wikipedia.org/wiki/Origins_and_architecture_of_the_Taj_Mahal",
  },
  { title: "Taj Mahal, UNESCO World Heritage List", url: "https://whc.unesco.org/en/list/252" },
];

// ── where things are (world metres) ─────────────────────────────────────
const G = 148; // half the garden
const TERRACE_Y = 1.5; // the red sandstone terrace, a few steps above the garden
const TERRACE_FRONT = -G - 4.5; // top of the terrace steps
const TERRACE_BACK = -262; // the river wall
const PZ = -212; // centre of the tomb's platform (and of the tomb)
const PH = 6.4; // height of the marble platform above the terrace
const PY = TERRACE_Y + PH; // its top
const PHALF = 47.5; // half its width
const RIVER_Y = -6;
const GATE_Z = G; // the gate stands in the south wall
const MOSQUE_X = 115;
const ASSET = "/assets/vr/taj/";
const CELL = 120; // the blocks the world is merged in (metres), for frustum culling

// ── textures, drawn once on canvases ────────────────────────────────────
function canvasTex(size, draw, repeat = true) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function marbleTex() {
  return canvasTex(512, (g, s) => {
    g.fillStyle = "#f4f1ec";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${200 + rnd() * 40},${196 + rnd() * 40},${190 + rnd() * 40},0.18)`;
      g.fillRect(rnd() * s, rnd() * s, 6 + rnd() * 30, 6 + rnd() * 30);
    }
    g.lineWidth = 1.2;
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = `rgba(150,145,150,${0.12 + rnd() * 0.12})`;
      g.beginPath();
      let x = rnd() * s,
        y = rnd() * s;
      g.moveTo(x, y);
      for (let k = 0; k < 8; k++) {
        x += (rnd() - 0.3) * 90;
        y += (rnd() - 0.5) * 60;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // the joints between the marble blocks (blocks of about 1 × 0.5 m at 4 m a tile)
    g.strokeStyle = "rgba(170,165,160,0.35)";
    g.lineWidth = 1;
    for (let y = 0; y <= s; y += s / 8) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(s, y);
      g.stroke();
      const off = (y / (s / 8)) % 2 ? s / 8 : 0;
      for (let x = off; x <= s; x += s / 4) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + s / 8);
        g.stroke();
      }
    }
  });
}
function sandstoneTex() {
  return canvasTex(512, (g, s) => {
    g.fillStyle = "#a9533a";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = `rgba(${120 + rnd() * 60},${50 + rnd() * 30},${35 + rnd() * 20},0.25)`;
      g.fillRect(rnd() * s, rnd() * s, 3 + rnd() * 18, 2 + rnd() * 8);
    }
    // white marble inlay: panels framed by thin white lines, as on the gate and the mosque
    g.strokeStyle = "rgba(245,238,225,0.85)";
    g.lineWidth = 5;
    g.strokeRect(24, 24, s - 48, s / 2 - 48);
    g.strokeRect(24, s / 2 + 24, s - 48, s / 2 - 48);
    g.lineWidth = 3;
    g.beginPath();
    g.arc(s / 2, s / 4, s / 10, 0, Math.PI * 2);
    g.stroke();
  });
}
function pavingTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = "#b8664a";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(${150 + rnd() * 50},${80 + rnd() * 30},${60 + rnd() * 20},0.3)`;
      g.fillRect(rnd() * s, rnd() * s, 4 + rnd() * 10, 4 + rnd() * 10);
    }
    g.strokeStyle = "rgba(90,40,28,0.45)";
    g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      g.beginPath();
      g.moveTo(0, (i * s) / 4);
      g.lineTo(s, (i * s) / 4);
      g.moveTo((i * s) / 4, 0);
      g.lineTo((i * s) / 4, s);
      g.stroke();
    }
  });
}
function grassTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = "#5f8f3e";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4000; i++) {
      const v = rnd();
      g.fillStyle = v < 0.5 ? "rgba(70,110,40,0.5)" : v < 0.8 ? "rgba(120,160,70,0.45)" : "rgba(160,170,90,0.35)";
      g.fillRect(rnd() * s, rnd() * s, 1.5, 3 + rnd() * 4);
    }
  });
}
function waterTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = "#7fa9bd";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      g.strokeStyle = `rgba(255,255,255,${0.05 + rnd() * 0.12})`;
      g.lineWidth = 1 + rnd() * 2;
      const x = rnd() * s,
        y = rnd() * s,
        w = 10 + rnd() * 30;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + w / 2, y - 3, x + w, y);
      g.stroke();
    }
  });
}
// the marble screen round the cenotaphs: a lattice of eight-pointed stars (alpha cut-outs)
function jaliTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = "#f2eee8";
    g.fillRect(0, 0, s, s);
    g.globalCompositeOperation = "destination-out";
    const n = 6,
      d = s / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const cx = (i + 0.5) * d,
          cy = (j + 0.5) * d;
        g.beginPath();
        for (let k = 0; k < 16; k++) {
          const r = k % 2 ? d * 0.2 : d * 0.38,
            a = (k * Math.PI) / 8;
          g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        }
        g.closePath();
        g.fill();
      }
  });
}
function farBankTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = "#c9b48a";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 800; i++) {
      g.fillStyle = `rgba(${150 + rnd() * 60},${130 + rnd() * 50},${90 + rnd() * 30},0.3)`;
      g.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 8, 2 + rnd() * 5);
    }
  });
}

// ── geometry helpers ────────────────────────────────────────────────────
// world-space UVs (triplanar by face): textures keep one size on every wall, any shape
function worldUV(geo, scale) {
  const p = geo.attributes.position,
    n = geo.attributes.normal,
    uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)),
      ay = Math.abs(n.getY(i)),
      az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) ((u = p.getX(i)), (v = p.getZ(i)));
    else if (ax >= az) ((u = p.getZ(i)), (v = p.getY(i)));
    else ((u = p.getX(i)), (v = p.getY(i)));
    uv[i * 2] = u / scale;
    uv[i * 2 + 1] = v / scale;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

// a pointed (Mughal) arch outline from (−w/2, 0) up to the apex and down to (w/2, 0); spring = the
// height where the curve starts, apex = the top
function archPoints(w, spring, apex, n = 10) {
  const h = apex - spring,
    half = w / 2;
  // two arcs through the springing points meeting at the apex
  const r = (half * half + h * h) / (2 * half),
    cx = -half + r; // left arc centre (x), at y = spring
  const pts = [new THREE.Vector2(-half, 0), new THREE.Vector2(-half, spring)];
  const a0 = Math.PI,
    a1 = Math.atan2(h, -cx);
  for (let i = 1; i <= n; i++) {
    const a = a0 + (a1 - a0) * (i / n);
    pts.push(new THREE.Vector2(cx + r * Math.cos(a), spring + r * Math.sin(a)));
  }
  const right = pts
    .slice(0, -1)
    .reverse()
    .map((p) => new THREE.Vector2(-p.x, p.y));
  return pts.concat(right);
}

// a flat wall (in its own x–y plane, thickness along z, front at z = 0) with arched openings
function wallShape(w, h, holes) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h);
  s.lineTo(-w / 2, h);
  s.closePath();
  holes.forEach(({ x, y = 0, w: hw, spring, apex }) => {
    const p = new THREE.Path();
    const pts = archPoints(hw, spring, apex).map((v) => new THREE.Vector2(v.x + x, v.y + y));
    // a hole runs the other way round
    pts.reverse().forEach((v, i) => (i ? p.lineTo(v.x, v.y) : p.moveTo(v.x, v.y)));
    p.closePath();
    s.holes.push(p);
  });
  return s;
}
function extrude(shape, depth, curve = 6) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: curve });
  g.translate(0, 0, -depth); // front face at z = 0, the wall goes back into −z
  return g;
}

// an onion dome: radius r at its base, bulging to r·1.22, then drawn in to a point
function onionGeo(r, h, seg = 32) {
  const pts = [];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      y = t * h;
    let rr;
    if (t < 0.28) rr = r * (1 + 0.22 * Math.sin((t / 0.28) * (Math.PI / 2)));
    else {
      const u = (t - 0.28) / 0.72;
      rr = r * 1.22 * Math.pow(Math.cos(u * (Math.PI / 2)), 0.85);
      if (u > 0.86) rr *= 0.75 + 0.25 * (1 - (u - 0.86) / 0.14); // the little reverse curve at the top
    }
    pts.push(new THREE.Vector2(Math.max(0.02, rr), y));
  }
  return new THREE.LatheGeometry(pts, seg);
}

// collects geometry per material in world space and merges it at the end (few draw calls)
class Kit {
  constructor() {
    this.parts = {};
    this.m = new THREE.Matrix4();
    this.stack = [new THREE.Matrix4()];
  }
  push(pos, rotY = 0, scale = 1) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
      new THREE.Vector3(scale, scale, scale),
    );
    this.stack.push(this.top().clone().multiply(m));
  }
  pop() {
    this.stack.pop();
  }
  top() {
    return this.stack[this.stack.length - 1];
  }
  add(mat, geo, pos = [0, 0, 0], rotY = 0, rotX = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(this.top().clone().multiply(local));
    if (!g.attributes.uv)
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    (this.parts[mat] = this.parts[mat] || []).push(g);
  }
  // which block of the world a piece stands in (pieces are merged per material AND per block, so
  // the headset skips whole blocks behind you or out of view: frustum culling)
  static cell(g) {
    g.computeBoundingBox();
    const c = g.boundingBox.getCenter(new THREE.Vector3());
    return Math.floor(c.x / CELL) + ":" + Math.floor(c.z / CELL);
  }
  box(mat, w, h, d, pos, rotY = 0) {
    this.add(mat, new THREE.BoxGeometry(w, h, d), [pos[0], pos[1] + h / 2, pos[2]], rotY);
  }
  cyl(mat, r0, r1, h, pos, seg = 16) {
    this.add(mat, new THREE.CylinderGeometry(r1, r0, h, seg), [pos[0], pos[1] + h / 2, pos[2]]);
  }
  build(materials, uvScale) {
    const group = new THREE.Group();
    for (const [k, list] of Object.entries(this.parts)) {
      const blocks = {};
      list.forEach((x) => {
        ["color", "uv1", "uv2"].forEach((a) => x.deleteAttribute(a));
        (blocks[Kit.cell(x)] = blocks[Kit.cell(x)] || []).push(x);
      });
      Object.values(blocks).forEach((parts) => {
        const g = mergeGeometries(parts);
        if (uvScale[k]) worldUV(g, uvScale[k]);
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, materials[k]);
        mesh.castShadow = k !== "water" && k !== "river" && k !== "glow";
        mesh.receiveShadow = true;
        mesh.name = k;
        group.add(mesh);
      });
    }
    return group;
  }
}

// ── the collision proxies (never drawn) ─────────────────────────────────
class Proxies {
  constructor() {
    this.walk = [];
    this.noWalk = [];
    this.solid = [];
    this.mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  }
  _box(list, kind, w, h, d, x, y, z, rotY = 0, rotX = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat);
    m.position.set(x, y, z);
    m.rotation.set(rotX, rotY, 0);
    m.userData.kind = kind;
    m.updateMatrixWorld(true);
    list.push(m);
    return m;
  }
  // a floor whose top is at y
  floor(x0, x1, z0, z1, y) {
    return this._box(this.walk, "walk", x1 - x0, 0.2, z1 - z0, (x0 + x1) / 2, y - 0.1, (z0 + z1) / 2);
  }
  // a ramp under a flight of steps: from (z0, y0) to (z1, y1), x0..x1 wide
  ramp(x0, x1, z0, y0, z1, y1) {
    const len = Math.hypot(z1 - z0, y1 - y0),
      ang = Math.atan2(y1 - y0, z0 - z1);
    return this._box(this.walk, "walk", x1 - x0, 0.2, len, (x0 + x1) / 2, (y0 + y1) / 2 - 0.1, (z0 + z1) / 2, 0, ang);
  }
  water(x0, x1, z0, z1, y) {
    return this._box(this.noWalk, "water", x1 - x0, 0.3, z1 - z0, (x0 + x1) / 2, y - 0.05, (z0 + z1) / 2);
  }
  // a wall from (x0, z0) to (x1, z1), t thick, from y0 up h
  wall(x0, z0, x1, z1, y0, h, t = 1) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    return this._box(
      this.solid,
      "solid",
      len,
      h,
      t,
      (x0 + x1) / 2,
      y0 + h / 2,
      (z0 + z1) / 2,
      -Math.atan2(z1 - z0, x1 - x0),
    );
  }
  block(x0, x1, z0, z1, y0, h) {
    return this._box(this.solid, "solid", x1 - x0, h, z1 - z0, (x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2);
  }
}

// ── pieces of the monument ──────────────────────────────────────────────
// a small domed kiosk (chhatri): base, eight pillars, a deep eave, a dome and its finial
function chhatri(k, x, y, z, r, mat = "marble", dome = "marble") {
  k.cyl(mat, r * 1.05, r * 1.05, r * 0.35, [x, y, z], 8);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    k.cyl(mat, r * 0.09, r * 0.09, r * 1.4, [x + Math.cos(a) * r * 0.85, y + r * 0.35, z + Math.sin(a) * r * 0.85], 6);
  }
  k.cyl(mat, r * 1.25, r * 1.05, r * 0.18, [x, y + r * 1.75, z], 8); // eave (chajja)
  k.cyl(mat, r * 0.95, r * 0.95, r * 0.25, [x, y + r * 1.93, z], 8);
  k.add(dome, onionGeo(r * 0.82, r * 1.5, 16), [x, y + r * 2.18, z]);
  k.cyl("gold", r * 0.06, r * 0.02, r * 0.9, [x, y + r * 3.6, z], 6);
}

function finial(k, x, y, z, h) {
  k.cyl("gold", h * 0.05, h * 0.05, h * 0.25, [x, y, z], 8);
  k.add("gold", new THREE.SphereGeometry(h * 0.09, 12, 8), [x, y + h * 0.32, z]);
  k.add("gold", new THREE.SphereGeometry(h * 0.07, 12, 8), [x, y + h * 0.5, z]);
  k.cyl("gold", h * 0.035, h * 0.01, h * 0.45, [x, y + h * 0.55, z], 8);
}

// a box whose picture repeats along its length every `tile` metres (its own UVs, not world ones):
// the inlay band round an arch, a row of carved dado panels. `vertical` runs it up the box.
function stripBox(k, mat, w, h, d, pos, tile, vertical = false) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i);
    if (vertical) uv.setXY(i, (v * h) / tile, u);
    else uv.setXY(i, (u * w) / tile, v);
  }
  k.add(mat, g, [pos[0], pos[1] + h / 2, pos[2]]);
}
const BAND_TILE = 0.9 * (1024 / 440); // the band picture is 1024 × 440, shown 0.9 m high
const DADO_H = 1.1; // the carved flower panels at the foot of the walls (square pictures)

// the black-stone band of Quran verses framing a great arch (shown as black inlay scrollwork)
function callFrame(k, w, h, y0, z, rotY, x0 = 0) {
  const b = 0.9;
  k.push([x0, 0, 0], rotY);
  stripBox(k, "ink", w, b, 0.12, [0, y0 + h - b, z], BAND_TILE);
  stripBox(k, "ink", b, h - b, 0.12, [-w / 2 + b / 2, y0, z], BAND_TILE, true);
  stripBox(k, "ink", b, h - b, 0.12, [w / 2 - b / 2, y0, z], BAND_TILE, true);
  k.pop();
}

function tomb(k, px) {
  const A = 28.45, // half the base
    C = 8.6, // the cut corners
    H = 26, // wall height
    T = 1.4, // skin thickness
    Y = PY;
  const straight = 2 * (A - C);
  const cham = C * Math.SQRT2;
  k.push([0, Y, PZ]);
  // eight faces: the four great faces (with the iwan arch) and the four cut corners
  for (let f = 0; f < 4; f++) {
    const rot = (f * Math.PI) / 2; // 0 = south face (+z), then west, north, east (turning left)
    k.push([0, 0, 0], rot);
    // the pishtaq (frame of the great arch) rises above the wall
    const iw = 14,
      iSpring = 17,
      iApex = 24.5;
    const sideW = (straight - 22) / 2;
    // the side parts: two stacked arched niches each
    const side = wallShape(sideW, H, [
      { x: 0, y: 1.5, w: sideW * 0.62, spring: 7, apex: 10.5 },
      { x: 0, y: 14, w: sideW * 0.62, spring: 7, apex: 10.5 },
    ]);
    [-1, 1].forEach((sx) => {
      k.add("marble", extrude(side, T), [sx * (11 + sideW / 2), 0, A]);
      stripBox(k, "dado", sideW, DADO_H, 0.08, [sx * (11 + sideW / 2), 0.25, A + 0.04], DADO_H);
      stripBox(k, "dado", 4, DADO_H, 0.08, [sx * 9, 0.25, A + 0.64], DADO_H);
      // the niche backs, 1.6 m in
      [1.5, 14].forEach((ny) =>
        k.add("marbleShade", extrude(wallShape(sideW * 0.62, 10.6, []), 0.4), [sx * (11 + sideW / 2), ny, A - T - 1.6]),
      );
      k.box("marbleShade", 0.3, 10.5, 1.6, [sx * (11 + sideW / 2) - sideW * 0.31, 1.5, A - T - 0.8]);
      k.box("marbleShade", 0.3, 10.5, 1.6, [sx * (11 + sideW / 2) + sideW * 0.31, 1.5, A - T - 0.8]);
      k.box("marbleShade", 0.3, 10.5, 1.6, [sx * (11 + sideW / 2) - sideW * 0.31, 14, A - T - 0.8]);
      k.box("marbleShade", 0.3, 10.5, 1.6, [sx * (11 + sideW / 2) + sideW * 0.31, 14, A - T - 0.8]);
    });
    // the great frame with its arch, 22 m wide, rising to 32 m
    k.add("marble", extrude(wallShape(22, 32, [{ x: 0, w: iw, spring: iSpring, apex: iApex }]), T + 0.6), [
      0,
      0,
      A + 0.6,
    ]);
    callFrame(k, 18, 27.6, 0.4, A + 0.62, 0);
    // pinnacles (guldastas) at the frame's corners
    [-1, 1].forEach((sx) => {
      k.cyl("marble", 0.55, 0.45, 6, [sx * 11, 32, A + 0.3], 8);
      k.add("marble", onionGeo(0.5, 1.2, 8), [sx * 11, 38, A + 0.3]);
    });
    // the iwan: a recess 6 m deep behind the arch, with a door (south) or a marble screen
    const D = 6,
      back = A - T - D;
    k.box("marbleShade", 0.8, iApex, D, [-iw / 2 - 0.4, 0, A - T - D / 2]);
    k.box("marbleShade", 0.8, iApex, D, [iw / 2 + 0.4, 0, A - T - D / 2]);
    k.box("marbleShade", iw + 1.6, 0.8, D, [0, iApex, A - T - D / 2]); // its ceiling
    if (f === 0)
      k.add("marbleShade", extrude(wallShape(iw, iApex, [{ x: 0, w: 4, spring: 5.2, apex: 7.5 }]), 0.8), [0, 0, back]);
    else {
      k.add("marbleShade", extrude(wallShape(iw, iApex, [{ x: 0, w: 4, spring: 5.2, apex: 7.5 }]), 0.8), [0, 0, back]);
      k.add("jali", new THREE.PlaneGeometry(4, 7.5), [0, 3.75, back - 0.4]);
    }
    // the cut corner of this face (to its left as seen from outside)
    k.push([-(A - C / 2), 0, A - C / 2], -Math.PI / 4);
    const cs = wallShape(cham, H, [
      { x: 0, y: 1.5, w: cham * 0.6, spring: 7, apex: 10.5 },
      { x: 0, y: 14, w: cham * 0.6, spring: 7, apex: 10.5 },
    ]);
    k.add("marble", extrude(cs, T), [0, 0, 0]);
    stripBox(k, "dado", cham, DADO_H, 0.08, [0, 0.25, 0.04], DADO_H);
    [1.5, 14].forEach((ny) => k.add("marbleShade", extrude(wallShape(cham * 0.6, 10.6, []), 0.4), [0, ny, -T - 1.4]));
    k.pop();
    // a pinnacle on each cut corner
    k.cyl("marble", 0.6, 0.5, 4, [-A + 0.2, H, A - 0.2], 8);
    k.add("marble", onionGeo(0.55, 1.3, 8), [-A + 0.2, H + 4, A - 0.2]);
    k.pop();
  }
  // the inner mass behind the skin (so no window shows empty space) and the roof
  const oct = new THREE.Shape();
  const P = [
    [-A + C, -A],
    [A - C, -A],
    [A, -A + C],
    [A, A - C],
    [A - C, A],
    [-A + C, A],
    [-A, A - C],
    [-A, -A + C],
  ];
  P.forEach(([x, z], i) => (i ? oct.lineTo(x, -z) : oct.moveTo(x, -z)));
  oct.closePath();
  const roof = new THREE.ExtrudeGeometry(oct, { depth: 1.2, bevelEnabled: false });
  roof.rotateX(-Math.PI / 2);
  k.add("marble", roof, [0, H, 0]);
  // parapet
  P.forEach(([x, z], i) => {
    const [x2, z2] = P[(i + 1) % 8];
    const len = Math.hypot(x2 - x, z2 - z);
    k.box("marble", len, 1.4, 0.5, [(x + x2) / 2, H + 1.2, (z + z2) / 2], -Math.atan2(z2 - z, x2 - x));
  });

  // the drum, the onion dome and its finial
  k.cyl("marble", 9.4, 9.4, 1.2, [0, H + 1.2, 0], 40);
  k.cyl("marble", 9, 9, 7, [0, H + 2.4, 0], 40);
  k.cyl("marble", 9.3, 9.3, 0.6, [0, H + 9.2, 0], 40);
  k.add("marble", onionGeo(9, 24, 48), [0, H + 9.4, 0]);
  k.add(
    "marble",
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.01, 0),
        new THREE.Vector2(2.2, 0.3),
        new THREE.Vector2(1.4, 1.4),
        new THREE.Vector2(0.01, 1.8),
      ],
      16,
    ),
    [0, H + 32.6, 0],
  ); // lotus
  finial(k, 0, H + 34.2, 0, 9);
  // four chhatris round the dome
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].forEach(([sx, sz]) => chhatri(k, sx * 16.5, H + 1.2, sz * 16.5, 3.4));

  // ── inside: the corridor and the eight-sided hall ──
  const R = 11, // the hall's apothem
    HH = 20;
  const zBack = A - T - 6 - 0.8;
  k.box("marbleIn", 0.6, 7.5, zBack - R, [-2.3, 0, (zBack + R) / 2]);
  k.box("marbleIn", 0.6, 7.5, zBack - R, [2.3, 0, (zBack + R) / 2]);
  k.box("marbleIn", 5.2, 0.5, zBack - R, [0, 7.5, (zBack + R) / 2]);
  const side8 = 2 * R * Math.tan(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4; // 0 = south
    k.push([Math.sin(a) * R, 0, Math.cos(a) * R], a + Math.PI);
    const holes = [
      { x: 0, y: i === 0 ? 0 : 1, w: i === 0 ? 4 : side8 * 0.6, spring: i === 0 ? 5.2 : 6, apex: i === 0 ? 7.5 : 9 },
    ];
    holes.push({ x: 0, y: 11, w: side8 * 0.55, spring: 4.5, apex: 7 });
    k.add("marbleIn", extrude(wallShape(side8 + 0.1, HH, holes), 0.8).rotateY(Math.PI), [0, 0, 0]);
    // niche backs (and the upper balconies' screens)
    if (i !== 0) k.add("marbleShade", new THREE.PlaneGeometry(side8 * 0.6, 9), [0, 5.5, -1.0]);
    k.add("jali", new THREE.PlaneGeometry(side8 * 0.55, 7), [0, 14.5, -0.6]);
    k.add("marbleShade", new THREE.PlaneGeometry(side8 * 0.55, 7), [0, 14.5, -1.4]);
    // inlaid flower band at the base
    if (i === 0) {
      // the south side has the door: a panel row each side of it
      const dw = (side8 - 4.4) / 2;
      [-1, 1].forEach((sx) => stripBox(k, "dado", dw, DADO_H, 0.06, [sx * (2.2 + dw / 2), 0.3, 0.85], DADO_H));
    } else stripBox(k, "dado", side8, DADO_H, 0.06, [0, 0.3, 0.85], DADO_H);
    k.pop();
  }
  // the hall's false dome (with its sun at the top) and the floor
  const dome = new THREE.SphereGeometry(R / Math.cos(Math.PI / 8), 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 0.32, 1);
  k.add("marbleIn", dome.index ? dome.toNonIndexed() : dome, [0, HH, 0]);
  const flip = k.parts.marbleIn[k.parts.marbleIn.length - 1];
  flipFaces(flip);
  k.add("gold", new THREE.CircleGeometry(1.4, 24), [0, HH + 4.3, 0], 0, Math.PI / 2);
  k.add("floorIn", new THREE.CircleGeometry(R / Math.cos(Math.PI / 8), 8), [0, 0.03, 0], 0, -Math.PI / 2);
  // the octagonal marble screen (eight panels) round the two cenotaphs
  const J = 5.2,
    js = 2 * J * Math.tan(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    k.add("jali", new THREE.PlaneGeometry(js, 1.9), [Math.sin(a) * J, 0.95, Math.cos(a) * J], a);
    k.cyl(
      "marbleIn",
      0.18,
      0.18,
      2.2,
      [Math.sin(a + Math.PI / 8) * J * 1.08, 0, Math.cos(a + Math.PI / 8) * J * 1.08],
      8,
    );
  }
  // the cenotaphs: Mumtaz Mahal's in the exact centre, Shah Jahan's beside it to the west
  k.box("marbleIn", 1.8, 0.5, 3, [0, 0, 0]);
  k.box("inlay", 1.4, 0.35, 2.6, [0, 0.5, 0]);
  k.box("marbleIn", 1.0, 0.45, 2.2, [0, 0.85, 0]);
  k.box("marbleIn", 2.1, 0.55, 3.3, [-3, 0, 0]);
  k.box("inlay", 1.6, 0.4, 2.8, [-3, 0.55, 0]);
  k.box("marbleIn", 1.1, 0.5, 2.4, [-3, 0.95, 0]);
  k.box("marbleIn", 0.4, 0.3, 0.9, [-3, 1.45, 0]); // the pen-box, the sign of a man's grave
  // the hanging lamp
  k.cyl("gold", 0.03, 0.03, 8, [0, HH - 8, 0], 4);
  k.add("glow", new THREE.SphereGeometry(0.45, 16, 10), [0, HH - 8.3, 0]);
  k.pop();

  // proxies: the skin (with its four iwan openings), the recesses, the corridor and the hall
  const wz = PZ;
  for (let f = 0; f < 4; f++) {
    const rot = (f * Math.PI) / 2;
    const w = (x, z) => {
      const c = Math.cos(rot),
        s = Math.sin(rot);
      return [x * c + z * s, -x * s + z * c];
    };
    const seg = (a, b) => {
      const [x0, z0] = w(...a),
        [x1, z1] = w(...b);
      px.wall(x0, wz + z0, x1, wz + z1, Y, 30, 1.4);
    };
    seg([-A + C, A - 0.7], [-7.4, A - 0.7]);
    seg([7.4, A - 0.7], [A - C, A - 0.7]);
    seg([-A + C, A - 0.7], [-A + 0.7, A - C]); // the cut corner
    seg([-7.4, A - 1], [-7.4, A - 7.6]); // recess sides
    seg([7.4, A - 1], [7.4, A - 7.6]);
    if (f === 0) {
      seg([-7.4, A - 7.6], [-2.1, A - 7.6]);
      seg([2.1, A - 7.6], [7.4, A - 7.6]);
    } else seg([-7.4, A - 7.6], [7.4, A - 7.6]);
  }
  px.wall(-2.4, wz + zBack, -2.4, wz + R, Y, 8, 0.6);
  px.wall(2.4, wz + zBack, 2.4, wz + R, Y, 8, 0.6);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      b = ((i + 1) * Math.PI) / 4,
      Rc = R / Math.cos(Math.PI / 8);
    const p0 = [Math.sin(a - Math.PI / 8) * Rc, Math.cos(a - Math.PI / 8) * Rc],
      p1 = [Math.sin(b - Math.PI / 8) * Rc, Math.cos(b - Math.PI / 8) * Rc];
    if (i === 0) {
      // the south wall of the hall, open in the middle for the door
      const q0 = [Math.sin(-Math.PI / 8) * Rc, R],
        q1 = [Math.sin(Math.PI / 8) * Rc, R];
      px.wall(q0[0], wz + q0[1], -2.1, wz + R, Y, 22, 0.8);
      px.wall(2.1, wz + R, q1[0], wz + q1[1], Y, 22, 0.8);
    } else px.wall(p0[0], wz + p0[1], p1[0], wz + p1[1], Y, 22, 0.8);
    const J0 = [
        (Math.sin(a - Math.PI / 8) * J) / Math.cos(Math.PI / 8),
        (Math.cos(a - Math.PI / 8) * J) / Math.cos(Math.PI / 8),
      ],
      J1 = [
        (Math.sin(b - Math.PI / 8) * J) / Math.cos(Math.PI / 8),
        (Math.cos(b - Math.PI / 8) * J) / Math.cos(Math.PI / 8),
      ];
    px.wall(J0[0], wz + J0[1], J1[0], wz + J1[1], Y, 2, 0.3);
  }
}
function flipFaces(geo) {
  const p = geo.attributes.position,
    n = geo.attributes.normal;
  for (let i = 0; i < p.count; i += 3) {
    for (const a of [p, n]) {
      const x = a.getX(i + 1),
        y = a.getY(i + 1),
        z = a.getZ(i + 1);
      a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
      a.setXYZ(i + 2, x, y, z);
    }
  }
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
}

function minaret(k, px, x, z) {
  const y = PY;
  k.cyl("marble", 3.4, 3.4, 1.5, [x, y, z], 8); // base
  const tiers = [
    [0, 13, 2.9, 2.75],
    [13.6, 12.4, 2.7, 2.55],
    [26.6, 10.4, 2.5, 2.35],
  ];
  tiers.forEach(([y0, h, r0, r1]) => {
    k.cyl("marble", r0, r1, h, [x, y + 1.5 + y0, z], 16);
    k.cyl("ink", r1 + 0.02, r1 + 0.02, 0.18, [x, y + 1.5 + y0 + h * 0.5, z], 16);
    // the balcony on its brackets
    k.cyl("marble", r1 + 0.2, r1 + 1.3, 0.5, [x, y + 1.5 + y0 + h, z], 16);
    k.cyl("marble", r1 + 1.3, r1 + 1.3, 0.25, [x, y + 1.5 + y0 + h + 0.5, z], 16);
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      k.box("marble", 0.12, 0.9, 0.12, [x + Math.cos(a) * (r1 + 1.2), y + 2.25 + y0 + h, z + Math.sin(a) * (r1 + 1.2)]);
    }
  });
  chhatri(k, x, y + 39.8, z, 2.4);
  px.block(x - 3.4, x + 3.4, z - 3.4, z + 3.4, y, 40);
}

// the mosque (west) and its twin the jawab (east), red sandstone with three marble domes
function mosque(k, px, sx) {
  const x = sx * MOSQUE_X,
    z = PZ,
    y = TERRACE_Y;
  const W = 23.4,
    L = 56.6,
    H = 14;
  k.push([x, y, z], sx < 0 ? Math.PI / 2 : -Math.PI / 2); // its front (local +z) faces the tomb
  k.box("paving", L + 6, 1.1, W + 6, [0, 0, 0]);
  // the front: a great arch in the middle and two smaller on each side
  const front = wallShape(L, H, [
    { x: 0, w: 8, spring: 6.5, apex: 11 },
    { x: -15, w: 5.5, spring: 4.5, apex: 7.5 },
    { x: 15, w: 5.5, spring: 4.5, apex: 7.5 },
    { x: -24, w: 4.5, spring: 4, apex: 6.5 },
    { x: 24, w: 4.5, spring: 4, apex: 6.5 },
  ]);
  k.add("sandstone", extrude(front, 1.2), [0, 1.1, W / 2]);
  k.add("sandstone", extrude(wallShape(14, 18, [{ x: 0, w: 8, spring: 6.5, apex: 11 }]), 1.6), [0, 1.1, W / 2 + 0.4]);
  k.box("sandstoneShade", L - 1, H, W - 4, [0, 1.1, -1]);
  k.box("sandstone", L, 0.8, W, [0, H + 1.1, 0]);
  [-1, 0, 1].forEach((i) => {
    const r = i === 0 ? 6.5 : 4.6;
    k.cyl("marble", r, r, 3, [i * 18, H + 1.9, -1], 32);
    k.add("marble", onionGeo(r, r * 2.3, 32), [i * 18, H + 4.9, -1]);
    finial(k, i * 18, H + 4.9 + r * 2.3, -1, 4);
  });
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].forEach(([a, b]) => {
    k.cyl("sandstone", 1.6, 1.4, H + 3, [a * (L / 2), 1.1, b * (W / 2)], 8);
    chhatri(k, a * (L / 2), H + 4.1, b * (W / 2), 1.7, "sandstone", "marble");
  });
  k.pop();
  // proxies (its long axis runs north–south)
  px.block(x - W / 2 - 3, x + W / 2 + 3, z - L / 2 - 3, z + L / 2 + 3, y, 20);
}

function gate(k, px) {
  const W = 41.2,
    D = 34,
    H = 23.07,
    z = GATE_Z;
  const shape = wallShape(W, H, [{ x: 0, w: 10, spring: 12, apex: 17 }]);
  k.add("sandstone", extrude(shape, D), [0, 0, z + D / 2]);
  // the two faces: a white-edged frame, the verses and side niches
  [1, -1].forEach((s) => {
    k.push([0, 0, z + (s * D) / 2], s > 0 ? 0 : Math.PI);
    k.add("sandstone", extrude(wallShape(20, 26, [{ x: 0, w: 10, spring: 12, apex: 17 }]), 0.8), [0, 0, 0.8]);
    k.box("marble", 20.2, 0.5, 0.2, [0, 25.5, 0.85]);
    k.box("marble", 0.5, 26, 0.2, [-10, 0, 0.85]);
    k.box("marble", 0.5, 26, 0.2, [10, 0, 0.85]);
    callFrame(k, 13.2, 19.6, 0.3, 0.86, 0);
    [-1, 1].forEach((sx) => {
      k.cyl("sandstone", 0.6, 0.5, 4, [sx * 10, 26, 0.4], 8);
      k.add("marble", onionGeo(0.55, 1.4, 8), [sx * 10, 30, 0.4]);
    });
    // the row of eleven small chhatris along the top
    for (let i = 0; i < 11; i++) chhatri(k, -15 + i * 3, H, -2.2, 1.05, "marble", "marble");
    k.pop();
  });
  // four corner towers
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].forEach(([a, b]) => {
    k.cyl("sandstone", 2.6, 2.3, H + 3, [a * (W / 2), 0, z + b * (D / 2)], 8);
    chhatri(k, a * (W / 2), H + 3, z + b * (D / 2), 2.2, "sandstone", "marble");
  });
  k.box("paving", 10, 0.05, D + 2, [0, 0, z]);
  px.block(-W / 2 - 3, -5.2, z - D / 2, z + D / 2, 0, 26);
  px.block(5.2, W / 2 + 3, z - D / 2, z + D / 2, 0, 26);
  px.floor(-5, 5, z - D / 2 - 1, z + D / 2 + 1, 0);
}

function garden(k, px, trees, cypress, jets) {
  // grass and the raised walkways
  k.add("grass", new THREE.PlaneGeometry(2 * G, 2 * G), [0, 0, 0], 0, -Math.PI / 2);
  px.floor(-G, G, -G, G, 0);
  const walk = (x0, x1, z0, z1) => {
    k.box("paving", x1 - x0, 0.3, z1 - z0, [(x0 + x1) / 2, 0, (z0 + z1) / 2]);
    px.floor(x0, x1, z0, z1, 0.3);
  };
  // the two great axes, each with a channel down the middle; the central tank where they cross
  const T = 14; // half the tank platform
  // (the channels stop 12 m short of the walls, so the paths round the edge run across them)
  [
    [-G, -T, -G + 12, -T],
    [T, G, T, G - 12],
  ].forEach(([a, b, c0, c1]) => {
    walk(-9, -3.4, a, b);
    walk(3.4, 9, a, b);
    walk(a, b, -9, -3.4);
    walk(a, b, 3.4, 9);
    const e0 = a < 0 ? a + 6 : c1,
      e1 = a < 0 ? c0 : b - 6;
    walk(-3.4, 3.4, e0, e1);
    walk(e0, e1, -3.4, 3.4);
    // the channels: marble kerbs and water
    k.box("marble", 0.5, 0.45, c1 - c0, [-3.15, 0, (c0 + c1) / 2]);
    k.box("marble", 0.5, 0.45, c1 - c0, [3.15, 0, (c0 + c1) / 2]);
    k.add("water", new THREE.PlaneGeometry(5.8, c1 - c0), [0, 0.2, (c0 + c1) / 2], 0, -Math.PI / 2);
    px.water(-3.4, 3.4, c0, c1, 0.25);
    k.box("marble", c1 - c0, 0.45, 0.5, [(c0 + c1) / 2, 0, -3.15]);
    k.box("marble", c1 - c0, 0.45, 0.5, [(c0 + c1) / 2, 0, 3.15]);
    k.add("water", new THREE.PlaneGeometry(c1 - c0, 5.8), [(c0 + c1) / 2, 0.2, 0], 0, -Math.PI / 2);
    px.water(c0, c1, -3.4, 3.4, 0.25);
    // fountains along the north–south channel, cypresses either side of the walkway
    for (let zz = c0 + 5; zz < c1 - 2; zz += 10) jets.push([0, zz]);
    for (let zz = a + 4; zz < b - 2; zz += 8) cypress.push([-10.5, zz], [10.5, zz]);
  });
  // the raised marble tank in the middle
  k.box("marble", 2 * T, 0.6, 2 * T, [0, 0, 0]);
  px.floor(-T, T, -T, T, 0.6);
  k.box("marbleShade", 18.4, 0.42, 18.4, [0, 0, 0]); // the basin floor, under the water
  k.add("water", new THREE.PlaneGeometry(17.4, 17.4), [0, 0.5, 0], 0, -Math.PI / 2);
  px.water(-9, 9, -9, 9, 0.6);
  [
    [-4, -4],
    [4, -4],
    [-4, 4],
    [4, 4],
    [0, 0],
  ].forEach((p) => jets.push(p));
  // paths round the edge and across each quarter (sixteen beds in all)
  walk(-G, G, G - 6, G);
  walk(-G, G, -G, -G + 6);
  walk(-G, -G + 6, -G + 6, G - 6);
  walk(G - 6, G, -G + 6, G - 6);
  [-1, 1].forEach((s) => {
    const m = s * 78.5;
    walk(m - 3, m + 3, -G + 6, -9);
    walk(m - 3, m + 3, 9, G - 6);
    walk(-G + 6, -9, m - 3, m + 3);
    walk(9, G - 6, m - 3, m + 3);
  });
  // trees in the beds, kept off the paths and back from the axes (the view stays open)
  seed = 11;
  for (let i = 0; i < 150; i++) {
    const qx = rnd() < 0.5 ? -1 : 1,
      qz = rnd() < 0.5 ? -1 : 1;
    const x = qx * (16 + rnd() * (G - 24)),
      z = qz * (16 + rnd() * (G - 24));
    if (Math.abs(Math.abs(x) - 78.5) < 6 || Math.abs(Math.abs(z) - 78.5) < 6) continue;
    trees.push([x, z, 0.8 + rnd() * 0.5]);
  }
  // the garden walls, with a pavilion in the middle of the east and west walls
  [-1, 1].forEach((s) => {
    k.box("sandstone", 2, 6, 2 * G + 2, [s * (G + 1), 0, 0]);
    px.block(s * (G + 1) - 1.2, s * (G + 1) + 1.2, -G - 2, G + 2, 0, 8);
    k.box("sandstone", 12, 10, 24, [s * (G - 4), 0, 0]);
    chhatri(k, s * (G - 4), 10, -8, 2.6, "sandstone", "marble");
    chhatri(k, s * (G - 4), 10, 8, 2.6, "sandstone", "marble");
    px.block(s * (G - 4) - 6, s * (G - 4) + 6, -12, 12, 0, 10);
    // the south wall either side of the gate
    k.box("sandstone", G - 20.6, 6, 2, [s * (20.6 + (G - 20.6) / 2), 0, G + 1]);
    px.block(s > 0 ? 20.6 : -G - 2, s > 0 ? G + 2 : -20.6, G, G + 2.4, 0, 8);
    // corner towers
    k.cyl("sandstone", 3, 2.6, 9, [s * (G + 1), 0, G + 1], 8);
    chhatri(k, s * (G + 1), 9, G + 1, 2.6, "sandstone", "marble");
  });
}

function forecourt(k, px) {
  const z0 = GATE_Z + 17,
    z1 = GATE_Z + 140,
    X = 82;
  k.box("paving", 2 * X, 0.05, z1 - z0, [0, -0.05, (z0 + z1) / 2]);
  px.floor(-X, X, z0 - 1, z1, 0);
  [-1, 1].forEach((s) => {
    k.box("sandstone", 2, 6, z1 - z0, [s * (X + 1), 0, (z0 + z1) / 2]);
    px.block(s * (X + 1) - 1.2, s * (X + 1) + 1.2, z0, z1 + 2, 0, 8);
  });
  k.box("sandstone", 2 * X + 4, 6, 2, [0, 0, z1 + 1]);
  px.block(-X - 2, X + 2, z1, z1 + 2.4, 0, 8);
  // the side walls of the forecourt join the gate's wall line
  [-1, 1].forEach((s) => {
    k.box("sandstone", X - 20.6, 6, 2, [s * (20.6 + (X - 20.6) / 2), 0, z0 - 1]);
  });
  // a few trees and lawns
  [-1, 1].forEach((s) =>
    k.add("grass", new THREE.PlaneGeometry(40, 70), [s * 50, 0.01, (z0 + z1) / 2], 0, -Math.PI / 2),
  );
}

function terrace(k, px) {
  // five steps up from the garden to the red sandstone terrace
  for (let i = 0; i < 5; i++) k.box("paving", 300, TERRACE_Y - i * 0.3, 0.9, [0, 0, TERRACE_FRONT + i * 0.9 + 0.45]);
  px.ramp(-150, 150, -G, 0, TERRACE_FRONT, TERRACE_Y);
  k.box("paving", 300, TERRACE_Y - RIVER_Y, TERRACE_FRONT - TERRACE_BACK, [
    0,
    RIVER_Y,
    (TERRACE_FRONT + TERRACE_BACK) / 2,
  ]);
  px.floor(-150, 150, TERRACE_BACK, TERRACE_FRONT, TERRACE_Y);
  // a low wall along the river and both ends, so nobody walks off the edge
  k.box("sandstone", 300, 1.1, 0.8, [0, TERRACE_Y, TERRACE_BACK + 0.4]);
  px.block(-150, 150, TERRACE_BACK - 1, TERRACE_BACK + 0.8, TERRACE_Y, 3);
  [-1, 1].forEach((s) => {
    k.box("sandstone", 0.8, 1.1, TERRACE_FRONT - TERRACE_BACK, [
      s * 149.6,
      TERRACE_Y,
      (TERRACE_FRONT + TERRACE_BACK) / 2,
    ]);
    px.block(s * 149.6 - 0.6, s * 149.6 + 0.6, TERRACE_BACK, TERRACE_FRONT, TERRACE_Y, 3);
    // octagonal towers at the river corners
    k.cyl("sandstone", 5, 4.4, 14, [s * 146, RIVER_Y, TERRACE_BACK + 3], 8);
    chhatri(k, s * 146, RIVER_Y + 14, TERRACE_BACK + 3, 3.2, "sandstone", "marble");
  });
  // the marble platform and its steps (two flights side by side in the middle of the south face)
  k.box("marble", 2 * PHALF, PH, 2 * PHALF, [0, TERRACE_Y, PZ]);
  // the arcade of blind arches round the platform
  for (let f = 0; f < 4; f++) {
    k.push([0, TERRACE_Y, PZ], (f * Math.PI) / 2);
    for (let i = -6; i <= 6; i++) {
      if (f === 0 && Math.abs(i) < 1) continue;
      k.add("marbleShade", extrude(wallShape(4.6, 4.2, []), 0.05), [i * 7, 0.6, PHALF + 0.03]);
    }
    k.pop();
  }
  px.floor(-PHALF, PHALF, PZ - PHALF, PZ + PHALF, PY);
  const run = 0.33,
    steps = Math.round(PH / 0.2),
    z0 = PZ + PHALF;
  for (let i = 0; i < steps; i++) {
    const h = PH - i * (PH / steps);
    k.box("marble", 9, h, run, [0, TERRACE_Y, z0 + i * run + run / 2]);
  }
  k.box("marble", 0.6, PH + 1, steps * run, [-4.8, TERRACE_Y, z0 + (steps * run) / 2]);
  k.box("marble", 0.6, PH + 1, steps * run, [4.8, TERRACE_Y, z0 + (steps * run) / 2]);
  px.ramp(-4.4, 4.4, z0 + steps * run, TERRACE_Y, z0, PY);
  px.block(-5.1, -4.5, z0, z0 + steps * run, TERRACE_Y, 9);
  px.block(4.5, 5.1, z0, z0 + steps * run, TERRACE_Y, 9);
}

function river(k) {
  k.add("river", new THREE.PlaneGeometry(1600, 330), [0, RIVER_Y, TERRACE_BACK - 165], 0, -Math.PI / 2);
  // the far bank (the Mehtab Bagh side): sand, then trees
  k.add("bank", new THREE.PlaneGeometry(1600, 900), [0, RIVER_Y + 0.6, TERRACE_BACK - 330 - 450], 0, -Math.PI / 2);
  // the ground outside the walls, out to the horizon
  k.add("bank", new THREE.PlaneGeometry(1600, 1300), [0, -0.08, TERRACE_BACK + 650], 0, -Math.PI / 2);
}

// trees: a cypress (a dark flame shape) and a round shade tree, instanced
function treeMeshes(trees, cypress, extra, mats) {
  const out = [];
  const cy = new THREE.Group();
  // a cypress: a slim flame of dense foliage, its outline a little uneven
  const cone = new THREE.LatheGeometry(
    [
      [0.01, 0],
      [0.9, 0.6],
      [1.35, 2.6],
      [1.3, 4.6],
      [1.05, 6.6],
      [0.6, 8.3],
      [0.05, 9.4],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    14,
  );
  {
    const p = cone.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const k = 1 + 0.12 * Math.sin(y * 3.1 + Math.atan2(z, x) * 5) + 0.06 * Math.sin(y * 7.3);
      p.setXYZ(i, x * k, y, z * k);
    }
    cone.computeVertexNormals();
    const uv = cone.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 3);
  }
  cone.translate(0, 1.0, 0);
  const trunk = new THREE.CylinderGeometry(0.2, 0.3, 1.5, 6);
  trunk.translate(0, 0.75, 0);
  const m4 = new THREE.Matrix4();
  const ci = new THREE.InstancedMesh(cone, mats.cypress, cypress.length);
  const ct = new THREE.InstancedMesh(trunk, mats.trunk, cypress.length);
  cypress.forEach(([x, z], i) => {
    m4.makeTranslation(x, 0.3, z);
    ci.setMatrixAt(i, m4);
    ct.setMatrixAt(i, m4);
  });
  cy.add(ci, ct);
  out.push(cy);
  // shade trees: a trunk with boughs and a crown of leaf cards (our own neem-leaf picture)
  const all = trees.concat(extra);
  const leafy = Real.trees(
    all.map(([x, z, s, y = 0]) => [x, y, z, s]),
    { shape: { height: 8.5, crown: 3.8, cards: 30, trunk: 0.3 }, tint: 0xd8e6c8 },
  );
  const ti = leafy.crown,
    tt = leafy.wood;
  [ci, ct, ti, tt].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
  });
  out.push(ti, tt);
  return out;
}

// the floor under a point (the visitors stand on it)
function groundAt(px, x, z) {
  const rc = new THREE.Raycaster(new THREE.Vector3(x, 80, z), new THREE.Vector3(0, -1, 0), 0, 140);
  const hit = rc.intersectObjects(px.walk.concat(px.noWalk, px.solid), false)[0];
  return hit && hit.object.userData.kind === "walk" ? hit.point.y : null;
}
// birds wheeling round the great dome, flapping
function birds(n) {
  const g = new THREE.BufferGeometry();
  // a body and two wings (triangles), 0.7 m across
  g.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([0, 0, -0.2, -0.35, 0.05, 0.05, 0, 0, 0.12, 0, 0, -0.2, 0, 0, 0.12, 0.35, 0.05, 0.05]),
      3,
    ),
  );
  g.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x3a3438, side: THREE.DoubleSide }), n);
  mesh.frustumCulled = false;
  const m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    e = new THREE.Euler(),
    pos = new THREE.Vector3(),
    sc = new THREE.Vector3();
  seed = 57;
  const list = Array.from({ length: n }, () => ({
    r: 28 + rnd() * 40,
    h: PY + 48 + rnd() * 30,
    a: rnd() * Math.PI * 2,
    w: (0.12 + rnd() * 0.08) * (rnd() < 0.5 ? -1 : 1),
    f: rnd() * 6,
  }));
  const tick = (dt, t) => {
    list.forEach((b, i) => {
      b.a += b.w * dt;
      pos.set(Math.cos(b.a) * b.r, b.h + Math.sin(t * 0.4 + i) * 3, PZ + Math.sin(b.a) * b.r);
      e.set(0, -b.a + (b.w > 0 ? 0 : Math.PI), Math.sin(t * 0.8 + i) * 0.25);
      q.setFromEuler(e);
      sc.set(1, Math.sin(t * 9 + b.f) * 1.6, 1); // the wings beat
      m4.compose(pos, q, sc);
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  tick(0, 0);
  return { mesh, tick };
}

// ── the sky: a gradient dome with a soft sun, and the light that matches it ──
function sky(sunDir) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      sun: { value: sunDir.clone().normalize() },
      map: { value: null },
      has: { value: 0 },
      turn: { value: 0.78 }, // puts the picture's warm side under the sun (south-west)
    },
    vertexShader:
      "varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `varying vec3 vDir; uniform vec3 sun; uniform sampler2D map; uniform float has, turn;
      void main(){
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y, -0.1, 1.0);
        vec3 top = vec3(0.30, 0.52, 0.80), mid = vec3(0.62, 0.77, 0.92), hor = vec3(0.93, 0.88, 0.80);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, h));
        c = mix(c, top, smoothstep(0.18, 0.75, h));
        if (has > 0.5) {
          // the painted sky (clouds) over the upper half; the haze at the horizon stays drawn
          float u = fract(atan(dir.x, -dir.z) / 6.2831853 + 0.5 + turn);
          float v = clamp(asin(clamp(dir.y, 0.0, 1.0)) / 1.5707963, 0.0, 0.999);
          vec3 p = pow(texture2D(map, vec2(u, v)).rgb, vec3(0.4545));
          c = mix(c, p, smoothstep(0.02, 0.12, h) * 0.9);
        }
        float d = max(dot(dir, sun), 0.0);
        c += vec3(1.0, 0.85, 0.6) * (pow(d, 600.0) * 4.0 + pow(d, 12.0) * 0.25);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), mat);
  m.renderOrder = -1;
  m.frustumCulled = false;
  return m;
}

// ── build it all ────────────────────────────────────────────────────────
export function build(opts = {}) {
  const low = !!opts.low;
  seed = 7;
  const tex = {
    marble: marbleTex(),
    sandstone: sandstoneTex(),
    paving: pavingTex(),
    grass: grassTex(),
    water: waterTex(),
    jali: jaliTex(),
    bank: farBankTex(),
  };
  tex.jali.wrapS = tex.jali.wrapT = THREE.RepeatWrapping;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const materials = {
    marble: std({ map: tex.marble, roughness: 0.45, metalness: 0, color: 0xf1ede6, envMapIntensity: 0.6 }),
    marbleShade: std({ map: tex.marble, roughness: 0.5, color: 0xd9d1c7, envMapIntensity: 0.5 }),
    marbleIn: std({ map: tex.marble, roughness: 0.35, color: 0xb9ae9e, envMapIntensity: 0.25 }),
    floorIn: std({ map: tex.marble, roughness: 0.25, color: 0xa99d8c, envMapIntensity: 0.3 }),
    inlay: std({ color: 0x8a4a3a, roughness: 0.4, emissive: 0x220a06 }),
    ink: std({ color: 0x1d1a1c, roughness: 0.35 }),
    dado: std({ map: tex.marble, roughness: 0.4, color: 0xe8e2d8, envMapIntensity: 0.5 }),
    gold: std({ color: 0xc8a050, roughness: 0.3, metalness: 0.85 }),
    sandstone: std({ map: tex.sandstone, roughness: 0.85 }),
    sandstoneShade: std({ map: tex.sandstone, roughness: 0.9, color: 0xb8a39a }),
    paving: std({ map: tex.paving, roughness: 0.9 }),
    grass: std({ map: tex.grass, roughness: 1 }),
    water: std({ map: tex.water, roughness: 0.08, metalness: 0.2, color: 0xbcd8e6, transparent: true, opacity: 0.92 }),
    // the Yamuna keeps the sky's reflection only (the pools' cube map sees the garden)
    river: std({ map: tex.water, roughness: 0.1, metalness: 0.2, color: 0xa9c6d2 }),
    jali: std({ map: tex.jali, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.4, color: 0xd9d0c2 }),
    bank: std({ map: tex.bank, roughness: 1 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffd58a }),
  };
  const uvScale = {
    marble: 4,
    marbleShade: 4,
    marbleIn: 4,
    floorIn: 2.4,
    sandstone: 16,
    sandstoneShade: 16,
    paving: 2,
    grass: 5,
    water: 10,
    river: 10,
    bank: 40,
    jali: 0,
  };

  let reflect = null;
  const k = new Kit(),
    px = new Proxies();
  const trees = [],
    cypress = [],
    jets = [];
  garden(k, px, trees, cypress, jets);
  forecourt(k, px);
  gate(k, px);
  terrace(k, px);
  tomb(k, px);
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].forEach(([a, b]) => minaret(k, px, a * (PHALF - 3.6), PZ + b * (PHALF - 3.6)));
  mosque(k, px, -1);
  mosque(k, px, 1);
  river(k);
  // the jali panels need 0–1 UVs per panel (the cut-out stars), not world UVs: keep theirs
  const root = new THREE.Group();
  root.add(k.build(materials, uvScale));
  tex.jali.repeat.set(2, 1);

  // the pictures: each replaces its drawing (and the plain colours) once it has loaded
  const loader = new THREE.TextureLoader();
  const pic = (name, then) =>
    new Promise((done) =>
      loader.load(
        ASSET + name + ".webp",
        (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = low ? 2 : 8;
          extraTex.push(t);
          then(t);
          done(true);
        },
        undefined,
        () => done(false),
      ),
    );
  const extraTex = [];
  const useMap = (mats, t, color) =>
    mats.forEach((m) => {
      m.map = t;
      if (color !== undefined) m.color.set(color);
      m.needsUpdate = true;
    });
  // relief (normal) pictures made from the surfaces themselves: carved joints, worn paving
  const relief = (name, mats, k) => {
    const t = Real.load(ASSET + name + "-n.webp", false);
    mats.forEach((m) => {
      m.normalMap = t;
      m.normalScale.set(k, k);
      m.needsUpdate = true;
    });
  };
  relief("marble", [materials.marble, materials.marbleShade, materials.marbleIn], 0.6);
  relief("sandstone", [materials.sandstone, materials.sandstoneShade], 1.0);
  relief("paving", [materials.paving], 1.2);
  relief("dado", [materials.dado], 1.6);
  relief("grass", [materials.grass], 0.8);
  const skyMesh = sky(new THREE.Vector3(-0.45, 0.62, 0.64));
  const loaded = Promise.all([
    pic("marble", (t) => {
      useMap([materials.marble], t, 0xe4ded5);
      useMap([materials.marbleShade], t, 0xcbc2b6);
      useMap([materials.marbleIn], t, 0xb3a898);
    }),
    pic("hall-floor", (t) => useMap([materials.floorIn], t, 0x9d9284)),
    pic("pietra-dura", (t) => useMap([materials.inlay], t, 0xffffff)),
    pic("calligraphy-band", (t) => useMap([materials.ink], t, 0xf0ece6)),
    pic("dado", (t) => useMap([materials.dado], t, 0xe2dbd0)),
    pic("sandstone", (t) => {
      useMap([materials.sandstone], t, 0xf0e4dc);
      useMap([materials.sandstoneShade], t, 0xb8a49a);
    }),
    pic("paving", (t) => useMap([materials.paving], t, 0xffffff)),
    pic("grass", (t) => useMap([materials.grass], t, 0xffffff)),
    pic("jali", (t) => {
      t.repeat.set(2, 3);
      useMap([materials.jali], t, 0xe6ddd0);
    }),
    pic("sky", (t) => {
      t.generateMipmaps = false; // no seam where the picture's two ends meet
      t.minFilter = THREE.LinearFilter;
      skyMesh.material.uniforms.map.value = t;
      skyMesh.material.uniforms.has.value = 1;
    }),
  ]);

  // trees: the garden's, the forecourt's, the far bank's (the Mehtab Bagh) and outside the walls
  seed = 23;
  const extra = [];
  for (let i = 0; i < 70; i++)
    extra.push([-700 + rnd() * 1400, TERRACE_BACK - 340 - rnd() * 120, 1.2 + rnd() * 0.8, RIVER_Y + 0.6]);
  for (let i = 0; i < 60; i++) {
    const s = rnd() < 0.5 ? -1 : 1;
    extra.push([s * (170 + rnd() * 300), -200 + rnd() * 600, 1.2 + rnd() * 0.8]);
  }
  for (let i = 0; i < 10; i++) extra.push([(i < 5 ? -1 : 1) * (40 + (i % 5) * 8), GATE_Z + 40 + (i % 3) * 25, 0.9]);
  const treeMats = {
    cypress: Real.surface(std({ color: 0xb4c4aa, roughness: 0.95 }), "/assets/vr/common/cypress", { normalScale: 1.5 }),
    leaf: std({ color: 0x4f7d35, roughness: 0.9, flatShading: true }),
    trunk: std({ color: 0x5a4030, roughness: 1 }),
  };
  const treeParts = treeMeshes(low ? trees.slice(0, 80) : trees, cypress, low ? extra.slice(0, 60) : extra, treeMats);
  treeParts.forEach((m) => root.add(m));
  const gardenTrees = low ? Math.min(80, trees.length) : trees.length;

  // visitors for scale (standing, strolling along the walkways) and birds round the dome
  // visitors: real-looking people (assets/vr/people/) who stroll, look about and take photos
  const P = "/assets/vr/people/";
  let people = null,
    qLevel = 0;
  const at = (x, z) => groundAt(px, x, z) ?? 0;
  People.crowd({
    kinds: {
      man: P + "taj-man.glb",
      elder: P + "taj-elder.glb",
      woman: P + "taj-woman.glb",
      woman2: P + "taj-woman2.glb",
      boy: P + "taj-boy.glb",
      girl: P + "taj-girl.glb",
    },
    groundAt: at,
    far: 110,
    people: [
      // a family in the forecourt, taking a photo of the gate
      { kind: "man", at: [9, 198], yaw: Math.PI, clip: "take_picture" },
      { kind: "woman", at: [7.4, 199.4], yaw: Math.PI },
      { kind: "girl", at: [8.2, 200.6], yaw: Math.PI + 0.3 },
      {
        kind: "elder",
        path: [
          [-20, 225],
          [-4, 170],
        ],
        start: 0.3,
        speed: 0.9,
      },
      // strolling along the walkways beside the water channel
      {
        kind: "elder",
        path: [
          [-7.5, 135],
          [-7.5, 24],
        ],
        start: 0.2,
        speed: 0.95,
      },
      {
        kind: "woman2",
        path: [
          [8, 24],
          [8, 135],
        ],
        start: 0.6,
        speed: 1.0,
      },
      {
        kind: "boy",
        path: [
          [-7, -24],
          [-7, -138],
        ],
        start: 0.4,
        speed: 1.3,
      },
      {
        kind: "girl",
        path: [
          [7.5, -138],
          [7.5, -24],
        ],
        start: 0.1,
        speed: 1.2,
      },
      {
        kind: "woman",
        path: [
          [-8, 60],
          [-8, 100],
        ],
        start: 0.8,
        speed: 1.0,
      },
      // round the marble tank, looking at the tomb
      { kind: "man", at: [8.5, -11], yaw: Math.PI + 0.4 },
      { kind: "elder", at: [-9.5, -12.5], yaw: Math.PI - 0.3, clip: "look_around" },
      // on the platform and the terrace
      { kind: "woman2", at: [-13, -171], yaw: Math.PI, clip: "look_around" },
      {
        kind: "boy",
        path: [
          [15, -170],
          [-15, -170],
        ],
        start: 0.5,
        speed: 1.2,
      },
      {
        kind: "man",
        path: [
          [-100, -148],
          [-22, -148],
        ],
        start: 0.5,
        speed: 1.2,
      },
      {
        kind: "woman",
        path: [
          [22, -148],
          [100, -148],
        ],
        start: 0.2,
        speed: 1.0,
      },
    ],
  }).then((c) => {
    people = c;
    if (qLevel >= 1) c.thin(0.5);
    root.add(c.group);
  });
  const flock = birds(low ? 6 : 14);
  root.add(flock.mesh);
  const movers = [flock.mesh];

  // fountain jets: thin water plumes that rise and fall (no particles)
  const jetGeo = new THREE.ConeGeometry(0.22, 1, 8, 1, true);
  jetGeo.translate(0, 0.5, 0);
  const jetMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x9fb8c4,
    transparent: true,
    opacity: 0.42,
    roughness: 0.1,
    depthWrite: false,
  });
  const jetMesh = new THREE.InstancedMesh(jetGeo, jetMat, jets.length);
  root.add(jetMesh);
  const m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    sc = new THREE.Vector3(),
    pos = new THREE.Vector3();

  // light: an afternoon sun from the south-west, a warm sky fill, the hall's lamp
  const sunDir = skyMesh.material.uniforms.sun.value;
  root.add(skyMesh);
  const hemi = new THREE.HemisphereLight(0xd8e8f8, 0xb79f7c, 0.75);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
  sun.position.copy(sunDir).multiplyScalar(300);
  sun.target.position.set(0, 0, -60);
  root.add(sun, sun.target);
  if (!low && opts.shadows !== false) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc2 = sun.shadow.camera;
    sc2.left = -220;
    sc2.right = 220;
    sc2.top = 260;
    sc2.bottom = -260;
    sc2.near = 50;
    sc2.far = 700;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.6;
  }
  const lamp = new THREE.PointLight(0xffc77a, 60, 26, 1.6);
  lamp.position.set(0, PY + 11.4, PZ);
  root.add(lamp);

  return {
    root,
    proxies: px,
    fog: { color: 0xe6e0d4, near: 300, far: 1500 },
    spawn: { x: 0, z: GATE_Z + 70, look: [0, 12, GATE_Z] },
    sources: SOURCES,
    // where a sound lives: the fountains, the inside of the hall (echo) and the river
    zones: {
      hall(x, y, z) {
        return Math.hypot(x, z - PZ) < 12 && y > PY - 1 && y < PY + 22;
      },
    },
    // the pools' reflection: a cube map of the world taken once from the middle tank (again when
    // the pictures have come), with the water and the jets hidden while it is taken
    prepare(renderer, scene) {
      const rt = new THREE.WebGLCubeRenderTarget(low ? 128 : 512);
      const cam = new THREE.CubeCamera(0.5, 2200, rt);
      cam.position.set(0, 0.45, 0);
      reflect = rt;
      const water = [];
      root.traverse((o) => o.name === "water" && water.push(o));
      const take = () => {
        if (renderer.xr.isPresenting) return; // never mid-headset: the first one stays
        const hide = [...water, jetMesh, ...movers];
        hide.forEach((o) => (o.visible = false));
        cam.update(renderer, scene);
        hide.forEach((o) => (o.visible = true));
        renderer.shadowMap.needsUpdate = true;
      };
      take();
      Object.assign(materials.water, {
        envMap: rt.texture,
        envMapIntensity: 1.1,
        roughness: 0.05,
        metalness: 0.55,
        opacity: 0.96,
      });
      materials.water.color.set(0x9fbfcc);
      materials.water.needsUpdate = true;
      loaded.then(take);
    },
    // the sounds of the place, quiet under the guide's voice (played by the walk layer in VR)
    ambience: [
      { name: "bird", volume: 0.1 },
      { name: "wind", volume: 0.05 },
      { name: "fountain", volume: 0.05 },
    ],
    // a headset that can't keep up: 1 (the walk layer has turned the shadows off) fewer visitors;
    // 2 no trees outside the walls, no birds
    quality(level) {
      qLevel = level;
      if (level >= 1 && people) people.thin(0.5);
      if (level >= 2) {
        treeParts[1].count = treeParts[2].count = gardenTrees;
        flock.mesh.visible = false;
      }
    },
    tick(dt, t, viewer) {
      if (people) people.tick(dt, viewer);
      flock.tick(dt, t);
      jets.forEach(([x, z], i) => {
        const big = Math.abs(x) < 5 && Math.abs(z) < 5;
        const h = (big ? 2.6 : 1.4) * (0.85 + 0.15 * Math.sin(t * 3 + i * 1.3));
        pos.set(x, big ? 0.5 : 0.2, z);
        sc.set(1, h, 1);
        m4.compose(pos, q, sc);
        jetMesh.setMatrixAt(i, m4);
      });
      jetMesh.instanceMatrix.needsUpdate = true;
      tex.water.offset.set(t * 0.01, t * 0.006);
    },
    dispose() {
      Object.values(tex).forEach((x) => x.dispose());
      extraTex.forEach((x) => x.dispose());
      if (reflect) reflect.dispose();
      root.traverse((x) => {
        if (x.geometry) x.geometry.dispose();
        if (x.material) x.material.dispose();
      });
    },
  };
}
