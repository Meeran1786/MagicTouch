// Mohenjo-daro, about 2500 BCE, walkable (VR walk-through, 2026-12-19). One of the cities of the
// Indus Valley (Harappan) civilisation, in today's Sindh. A time-travel visit: the lower town's
// grid of streets with baked-brick houses, covered drains, wells and a busy market crossing, then
// up the steps of the citadel mound to the Great Bath and the "granary" (Great Hall), and the
// view back over the city.
//
// World axes: metres, x east, y up, z south. The lower town lies east (x 0…140), the citadel
// west (x −110…−40, its top at y = 8). Drawn in code from published plans and descriptions
// (see SOURCES): a simplified reconstruction, not a survey. Houses, the market and the people
// are our own reconstruction of everyday life; the Great Bath follows its measurements
// (about 12 × 7 m, 2.4 m deep, steps at both ends).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Real } from "/shared/vr-real.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { People } from "/shared/vr-people.js";

export const SOURCES = [
  {
    title: "Archaeological Ruins at Moenjodaro, UNESCO World Heritage List",
    url: "https://whc.unesco.org/en/list/138",
  },
  { title: "Mohenjo-daro (Wikipedia)", url: "https://en.wikipedia.org/wiki/Mohenjo-daro" },
  { title: "Harappa.com: Mohenjo-daro", url: "https://www.harappa.com/category/sites/mohenjo-daro" },
];

const CIT_Y = 8; // the top of the citadel mound
const CIT = { x0: -110, x1: -40, z0: -60, z1: 60 };
const BATH = { x: -72, z: -10 }; // the middle of the Great Bath's pool
const GRAN = { x: -95, z: 25 };
const MAIN_X = 40; // the main north–south street (8 m wide)

let seed = 9;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function canvasTex(size, draw) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
// baked bricks laid in courses (each brick 28 × 7 cm on its long face: the 1 : 2 : 4 ratio),
// one picture = 1 m of wall
function brickTex(base, vary) {
  return canvasTex(512, (g, s) => {
    g.fillStyle = "#8a6a52"; // the mud mortar
    g.fillRect(0, 0, s, s);
    const rows = 12,
      h = s / rows,
      w = s / 3.5;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? w / 2 : 0;
      for (let x = -w; x < s + w; x += w) {
        const v = (rnd() - 0.5) * vary;
        const [cr, cg, cb] = base;
        g.fillStyle = `rgb(${cr + v},${cg + v * 0.7},${cb + v * 0.5})`;
        g.fillRect(x + off + 2, r * h + 2, w - 4, h - 4);
        g.fillStyle = "rgba(0,0,0,0.08)";
        g.fillRect(x + off + 2, r * h + h - 5, w - 4, 3);
      }
    }
  });
}
function groundTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = "#c9a57a";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2500; i++) {
      const v = 160 + rnd() * 60;
      g.fillStyle = `rgba(${v},${v * 0.8},${v * 0.6},0.35)`;
      g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 4, 1 + rnd() * 3);
    }
  });
}
function waterTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = "#6f8f86";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 200; i++) {
      g.strokeStyle = `rgba(255,255,255,${0.05 + rnd() * 0.1})`;
      const x = rnd() * s,
        y = rnd() * s;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 8, y - 3, x + 18, y);
      g.stroke();
    }
  });
}
// cotton awnings over the market stalls: stripes of madder red, indigo and plain cloth
function clothTex() {
  return canvasTex(128, (g, s) => {
    ["#b3472f", "#efe4cf", "#2f4f7f", "#efe4cf"].forEach((c, i) => {
      g.fillStyle = c;
      g.fillRect((i * s) / 4, 0, s / 4, s);
    });
  });
}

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

// pieces collected per material and per 100 m block, merged at the end (few draw calls; the
// headset skips blocks out of view)
class Kit {
  constructor() {
    this.parts = {};
  }
  add(mat, geo, pos = [0, 0, 0], rotY = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...pos),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    if (!g.attributes.uv)
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    (this.parts[mat] = this.parts[mat] || []).push(g);
  }
  // a box standing on y0
  box(mat, x0, x1, z0, z1, y0, h) {
    this.add(mat, new THREE.BoxGeometry(x1 - x0, h, z1 - z0), [(x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2]);
  }
  build(materials, uvScale) {
    const group = new THREE.Group();
    for (const [k, list] of Object.entries(this.parts)) {
      const blocks = {};
      list.forEach((g) => {
        ["color", "uv1", "uv2"].forEach((a) => g.deleteAttribute(a));
        g.computeBoundingBox();
        const c = g.boundingBox.getCenter(new THREE.Vector3());
        const key = Math.floor(c.x / 100) + ":" + Math.floor(c.z / 100);
        (blocks[key] = blocks[key] || []).push(g);
      });
      Object.values(blocks).forEach((parts) => {
        const g = mergeGeometries(parts);
        if (uvScale[k]) worldUV(g, uvScale[k]);
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, materials[k]);
        mesh.castShadow = k !== "water";
        mesh.receiveShadow = true;
        mesh.name = k;
        group.add(mesh);
      });
    }
    return group;
  }
}

class Proxies {
  constructor() {
    this.walk = [];
    this.noWalk = [];
    this.solid = [];
    this.mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  }
  _box(list, kind, w, h, d, x, y, z, rotX = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat);
    m.position.set(x, y, z);
    m.rotation.x = rotX;
    m.userData.kind = kind;
    m.updateMatrixWorld(true);
    list.push(m);
  }
  floor(x0, x1, z0, z1, y) {
    this._box(this.walk, "walk", x1 - x0, 0.2, z1 - z0, (x0 + x1) / 2, y - 0.1, (z0 + z1) / 2);
  }
  // a ramp along x: from (x0, y0) to (x1, y1), z0..z1 wide
  rampX(x0, y0, x1, y1, z0, z1) {
    const len = Math.hypot(x1 - x0, y1 - y0),
      ang = Math.atan2(y1 - y0, x1 - x0);
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.2, z1 - z0), this.mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2 - 0.1, (z0 + z1) / 2);
    m.rotation.z = ang;
    m.userData.kind = "walk";
    m.updateMatrixWorld(true);
    this.walk.push(m);
  }
  water(x0, x1, z0, z1, y) {
    this._box(this.noWalk, "water", x1 - x0, 0.3, z1 - z0, (x0 + x1) / 2, y - 0.05, (z0 + z1) / 2);
  }
  block(x0, x1, z0, z1, y0, h) {
    this._box(this.solid, "solid", x1 - x0, h, z1 - z0, (x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2);
  }
}

// ── the lower town ──
// streets: the main one north–south at x = 40 (8 m), another at x = 100 (6 m), and east–west
// ones at z = 0 (6 m) and z = ±60 (5 m); in each block, houses in rows along narrow lanes
const MARKET = { x0: 25, x1: 55, z0: -16, z1: 16 }; // an open square at the main crossing
const OPEN_HOUSE = { x0: 47, x1: 59, z0: 17.5, z1: 30 }; // the house you can go into
function lowerTown(k, px) {
  const xs = [
    [2, 36],
    [44, 97],
    [103, 140],
  ];
  const zs = [
    [-108, -62.5],
    [-57.5, -3],
    [3, 57.5],
    [62.5, 108],
  ];
  xs.forEach(([bx0, bx1]) =>
    zs.forEach(([bz0, bz1]) => {
      // rows of houses 12.5 m deep, with 2.5 m lanes between them
      for (let z = bz0; z < bz1 - 4; z += 15) {
        const z0 = z,
          z1 = Math.min(z + 12.5, bz1);
        let x = bx0;
        while (x < bx1 - 3) {
          const w = Math.min(8 + rnd() * 6, bx1 - x);
          const x0 = x,
            x1 = x + w - 0.25;
          x += w;
          const open = x0 < OPEN_HOUSE.x1 && x1 > OPEN_HOUSE.x0 && z0 < OPEN_HOUSE.z1 && z1 > OPEN_HOUSE.z0;
          const square = x0 < MARKET.x1 && x1 > MARKET.x0 && z0 < MARKET.z1 && z1 > MARKET.z0;
          if (open || square) continue;
          const h = rnd() < 0.3 ? 6.5 + rnd() : 3.4 + rnd() * 1.2; // some houses had an upper floor
          k.box(rnd() < 0.5 ? "brick" : "brickB", x0, x1, z0, z1, 0, h);
          // a flat roof of beams and mud, just over the walls
          k.box("roof", x0 + 0.1, x1 - 0.1, z0 + 0.1, z1 - 0.1, h, 0.2);
          // a door on the lane side (doors open onto lanes, never onto the main street)
          if (z1 < bz1 - 1) k.box("door", x0 + w * 0.4, x0 + w * 0.4 + 1.1, z1 - 0.05, z1 + 0.06, 0, 2.1);
          px.block(x0, x1, z0, z1, 0, h);
        }
      }
    }),
  );
  // the open house: walls round a courtyard, rooms on two sides, a well and a bathing floor
  const { x0, x1, z0, z1 } = OPEN_HOUSE,
    H = 3.8,
    T = 0.6;
  k.box("brick", x0, x1, z0, z0 + T, 0, H); // north
  k.box("brick", x0, x0 + T, z0, z1, 0, H); // west
  k.box("brick", x1 - T, x1, z0, z1, 0, H); // east
  k.box("brick", x0, x0 + 4.5, z1 - T, z1, 0, H); // south, with the door
  k.box("brick", x0 + 6, x1, z1 - T, z1, 0, H);
  k.box("brick", x0 + 4.5, x0 + 6, z1 - T, z1, 2.4, H - 2.4);
  // rooms along the north and the west, open to the courtyard
  k.box("brick", x0, x1, z0 + 4, z0 + 4.4, 0, H);
  k.box("roof", x0, x1, z0, z0 + 4.4, H, 0.2);
  k.box("brickB", x0 + 2.5, x0 + 4, z0 + 4, z0 + 4.4, 0, 2.2); // its doorway (darker, set back)
  // the well: a round brick shaft with a raised lip
  const well = new THREE.CylinderGeometry(0.85, 0.85, 0.75, 20, 1, true);
  k.add("brick", well, [x0 + 3, 0.37, z0 + 7.5]);
  k.add("water", new THREE.CircleGeometry(0.8, 20).rotateX(-Math.PI / 2), [x0 + 3, 0.25, z0 + 7.5]);
  // the bathing floor of bricks, sloping to a drain that runs under the wall to the street
  k.box("paving", x1 - 4, x1 - T, z0 + 5, z0 + 8.5, 0, 0.12);
  k.box("brickB", x1 - T - 0.05, x1 + 0.4, z0 + 6.6, z0 + 6.9, 0, 0.15);
  px.block(x0, x1, z0, z0 + T, 0, H);
  px.block(x0, x0 + T, z0, z1, 0, H);
  px.block(x1 - T, x1, z0, z1, 0, H);
  px.block(x0, x0 + 4.5, z1 - T, z1, 0, H);
  px.block(x0 + 6, x1, z1 - T, z1, 0, H);
  px.block(x0, x1, z0 + 4, z0 + 4.4, 0, H);
  px.block(x0 + 2.2, x0 + 3.8, z0 + 6.7, z0 + 8.3, 0, 1); // the well

  // covered drains along both sides of the main street: brick channels under slabs, with
  // openings (manholes) for cleaning; one stretch left open so you can see the water run
  [MAIN_X - 3.6, MAIN_X + 3.6].forEach((dx, side) => {
    for (let z = -106; z < 106; z += 3) {
      const open = side === 1 && z >= 18 && z < 30;
      const man = Math.abs(((z + 106) % 15) - 0) < 1;
      k.box("brickB", dx - 0.55, dx + 0.55, z, z + 2.9, 0, 0.25);
      if (!open && !man) k.box("slab", dx - 0.5, dx + 0.5, z + 0.05, z + 2.85, 0.25, 0.12);
      if (open || man) k.add("water", new THREE.PlaneGeometry(0.6, 2.9).rotateX(-Math.PI / 2), [dx, 0.2, z + 1.45]);
    }
  });
  // public wells at street corners
  [
    [MAIN_X + 6, -8],
    [MAIN_X - 6, 66],
    [100, 7],
  ].forEach(([x, z]) => {
    k.add("brick", new THREE.CylinderGeometry(1, 1, 0.8, 20, 1, true), [x, 0.4, z]);
    k.add("water", new THREE.CircleGeometry(0.95, 20).rotateX(-Math.PI / 2), [x, 0.3, z]);
    px.block(x - 1, x + 1, z - 1, z + 1, 0, 1);
  });
}

// ── the citadel mound, its steps, the Great Bath and the Great Hall ──
function citadel(k, px) {
  const { x0, x1, z0, z1 } = CIT,
    Y = CIT_Y;
  // the mound, with a hole cut for the Great Bath's pool
  const hx0 = BATH.x - 4.1,
    hx1 = BATH.x + 4.1,
    hz0 = BATH.z - 6.6,
    hz1 = BATH.z + 6.6,
    under = Y - 2.6;
  const ring = (mat, y0, h) => {
    k.box(mat, x0, hx0, z0, z1, y0, h);
    k.box(mat, hx1, x1, z0, z1, y0, h);
    k.box(mat, hx0, hx1, z0, hz0, y0, h);
    k.box(mat, hx0, hx1, hz1, z1, y0, h);
  };
  k.box("mud", x0, x1, z0, z1, 0, under);
  ring("mud", under, Y - 0.2 - under);
  ring("paving", Y - 0.2, 0.2);
  px.floor(x0, x1, z0, z1, Y);
  // a low wall round its edge (except at the top of the steps)
  [
    [x0, x1, z0, z0 + 0.6],
    [x0, x1, z1 - 0.6, z1],
    [x0, x0 + 0.6, z0, z1],
    [x1 - 0.6, x1, z0, -3],
    [x1 - 0.6, x1, 3, z1],
  ].forEach(([a, b, c, d]) => {
    k.box("brick", a, b, c, d, Y, 1);
    px.block(a, b, c, d, Y, 1.2);
  });
  // the steps up the east side (z −3…3): 20 steps of 0.4 m
  for (let i = 0; i < 20; i++) {
    const x = x1 + 16 - i * 0.8;
    k.box("brickB", x - 0.8, x, -3, 3, 0, (i + 1) * 0.4);
  }
  [-3.4, 3.4].forEach((z) => k.box("brick", x1, x1 + 16, z - 0.4, z + 0.4, 0, 1.2));
  px.rampX(x1 + 16, 0, x1, Y, -3, 3);

  // the Great Bath: the pool (7 × 12 m, 2.4 m deep, its long side north–south), steps down at
  // both ends, a brick colonnade round it, and an outer wall with rooms
  const { x: bx, z: bz } = BATH;
  const pw = 3.5,
    pl = 6,
    D = 2.4;
  // the pool's sides and floor (a sunken box of brick, sealed: we show the brick)
  k.box("brickB", bx - pw - 0.6, bx - pw, bz - pl, bz + pl, Y - D, D);
  k.box("brickB", bx + pw, bx + pw + 0.6, bz - pl, bz + pl, Y - D, D);
  k.box("brickB", bx - pw, bx + pw, bz - pl - 0.6, bz - pl, Y - D, D);
  k.box("brickB", bx - pw, bx + pw, bz + pl, bz + pl + 0.6, Y - D, D);
  k.box("paving", bx - pw, bx + pw, bz - pl, bz + pl, Y - D - 0.1, 0.1);
  // steps at the north and south ends, 2.4 m wide
  for (let i = 0; i < 8; i++) {
    const h = D - (i + 1) * 0.3;
    k.box("brick", bx - 1.2, bx + 1.2, bz - pl, bz - pl + 0.35 * (8 - i), Y - D, h + 0.3);
    k.box("brick", bx - 1.2, bx + 1.2, bz + pl - 0.35 * (8 - i), bz + pl, Y - D, h + 0.3);
  }
  k.add("water", new THREE.PlaneGeometry(2 * pw, 2 * pl).rotateX(-Math.PI / 2), [bx, Y - 0.5, bz]);
  px.water(bx - pw - 0.3, bx + pw + 0.3, bz - pl - 0.3, bz + pl + 0.3, Y);
  // the brick paving round the pool, a little raised, and the colonnade
  for (let i = 0; i <= 6; i++) {
    const z = bz - 9 + i * 3;
    [bx - pw - 2.6, bx + pw + 2.6].forEach((x) => {
      k.box("brick", x - 0.45, x + 0.45, z - 0.45, z + 0.45, Y, 3);
      px.block(x - 0.45, x + 0.45, z - 0.45, z + 0.45, Y, 3);
    });
  }
  [bz - 9.6, bz + 9.6].forEach((z) =>
    [-1, 0, 1].forEach((j) => {
      const x = bx + j * 3;
      k.box("brick", x - 0.45, x + 0.45, z - 0.45, z + 0.45, Y, 3);
    }),
  );
  k.box("roof", bx - pw - 3.2, bx - pw - 2, bz - 10, bz + 10, Y + 3, 0.25);
  k.box("roof", bx + pw + 2, bx + pw + 3.2, bz - 10, bz + 10, Y + 3, 0.25);
  // the outer wall (30 × 40 m) with doorways east and south; small rooms along the east side
  const ox0 = bx - 15,
    ox1 = bx + 15,
    oz0 = bz - 20,
    oz1 = bz + 20,
    WH = 4;
  const wall = (a, b, c, d) => {
    k.box("brick", a, b, c, d, Y, WH);
    px.block(a, b, c, d, Y, WH);
  };
  wall(ox0, ox1, oz0, oz0 + 0.8);
  wall(ox0, ox0 + 0.8, oz0, oz1);
  wall(ox1 - 0.8, ox1, oz0, bz - 2);
  wall(ox1 - 0.8, ox1, bz + 2, oz1);
  wall(ox0, bx - 2, oz1 - 0.8, oz1);
  wall(bx + 2, ox1, oz1 - 0.8, oz1);
  for (let z = oz0 + 0.8; z < oz1 - 6; z += 6) {
    if (z < bz + 2 && z + 6 > bz - 2) continue;
    wall(ox1 - 5, ox1 - 4.4, z, z + 5); // the rooms' inner walls
  }

  // the Great Hall ("granary"): 27 brick blocks in three rows, with air passages between them
  const { x: gx, z: gz } = GRAN;
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 9; c++) {
      const x = gx - 6 + r * 4.5,
        z = gz - 18 + c * 4.5;
      k.box("brickB", x - 1.8, x + 1.8, z - 1.8, z + 1.8, Y, 1.2);
      px.block(x - 1.8, x + 1.8, z - 1.8, z + 1.8, Y, 1.2);
    }
}

// a bullock cart (like the toy carts found at Indus sites): two bullocks, a yoke, two solid wheels
function cart(std) {
  const g = new THREE.Group();
  const wood = std({ color: 0x7a5232, roughness: 0.9 });
  const ox = std({ color: 0xd8cdb8, roughness: 0.9 });
  const bed = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.15, 2), wood);
  bed.position.y = 0.95;
  g.add(bed);
  [-0.8, 0.8].forEach((x) => {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 18), wood);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.62, 0.2);
    g.add(w);
  });
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 2.4), wood);
  pole.position.set(0, 0.95, -2);
  g.add(pole);
  [-0.55, 0.55].forEach((x) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.75, 1.7), ox);
    b.position.set(x, 1.05, -3.2);
    g.add(b);
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.5), ox);
    hd.position.set(x, 1.3, -4.2);
    g.add(hd);
    const hump = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), ox);
    hump.position.set(x, 1.5, -3.75);
    g.add(hump);
    [-0.2, 0.2].forEach((dx) =>
      [-3.8, -2.6].forEach((dz) => {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.7, 0.12), ox);
        l.position.set(x + dx, 0.35, dz);
        g.add(l);
      }),
    );
  });
  // a load of pots on the cart
  for (let i = 0; i < 4; i++) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), std({ color: 0xa4482a, roughness: 0.8 }));
    p.position.set(-0.35 + (i % 2) * 0.7, 1.25, -0.45 + Math.floor(i / 2) * 0.9);
    g.add(p);
  }
  return g;
}

function sky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader:
      "varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    uniforms: { map: { value: null }, has: { value: 0 } },
    fragmentShader: `varying vec3 vDir; uniform sampler2D map; uniform float has;
      void main(){
        float h = clamp(vDir.y, -0.1, 1.0);
        vec3 c = mix(vec3(0.95, 0.86, 0.72), vec3(0.55, 0.72, 0.90), smoothstep(0.0, 0.25, h));
        c = mix(c, vec3(0.33, 0.52, 0.80), smoothstep(0.25, 0.8, h));
        // the painted sky (haze at the horizon, thin clouds) round the lower half of the dome
        float u = atan(vDir.z, vDir.x) / 6.2831853 + 0.5;
        vec3 p = texture2D(map, vec2(u, clamp(h / 0.6, 0.0, 1.0))).rgb;
        c = mix(c, p, has * (1.0 - smoothstep(0.45, 0.75, h)));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  new THREE.TextureLoader().load("/assets/vr/harappa/sky.webp", (t) => {
    t.wrapS = THREE.RepeatWrapping;
    mat.uniforms.map.value = t;
    mat.uniforms.has.value = 1;
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), mat);
  m.renderOrder = -1;
  m.frustumCulled = false;
  return m;
}

export function build(opts = {}) {
  const low = !!opts.low;
  seed = 9;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const tex = {
    brick: brickTex([168, 96, 62], 40),
    brickB: brickTex([150, 84, 56], 34),
    mud: brickTex([176, 140, 104], 30),
    ground: groundTex(),
    water: waterTex(),
    cloth: clothTex(),
  };
  const materials = {
    brick: std({ map: tex.brick, roughness: 0.95 }),
    brickB: std({ map: tex.brickB, roughness: 0.95 }),
    mud: std({ map: tex.mud, roughness: 1 }),
    roof: std({ color: 0x8e6f4e, roughness: 1 }),
    door: std({ color: 0x3a2a1c, roughness: 1 }),
    slab: std({ map: tex.brickB, color: 0xc9b6a0, roughness: 1 }),
    paving: std({ map: tex.brick, color: 0xd9c0a6, roughness: 0.9 }),
    ground: std({ map: tex.ground, roughness: 1 }),
    water: std({ map: tex.water, roughness: 0.1, metalness: 0.2, color: 0xb9cfc8 }),
  };
  // photographic surfaces with relief (our own pictures, assets/vr/harappa/), and dust where the
  // walls meet the streets and the citadel's top; the code-drawn pictures stay as the fallback
  const H = "/assets/vr/harappa/";
  Real.surface(materials.brick, H + "brick", { normalScale: 1.4 });
  Real.surface(materials.brickB, H + "brick", { normalScale: 1.4 });
  materials.brickB.color.set(0xd2b6a2);
  Real.surface(materials.mud, H + "mud", { normalScale: 1.6 });
  Real.surface(materials.paving, H + "floor", { normalScale: 1.2 });
  materials.paving.color.set(0xffffff);
  Real.surface(materials.slab, H + "floor", { normalScale: 1.2 });
  Real.surface(materials.ground, H + "street", { normalScale: 1.2 });
  materials.ground.color.set(0xdcc3a0);
  Real.surface(materials.roof, H + "roof", { normalScale: 1.2 });
  materials.roof.color.set(0xffffff);
  // the time machine: the city starts as today's ruins (walls cut down to a metre or so) and
  // rises as the years roll back (see intro below)
  const ruin = { value: 1.0 };
  const f = (v) => v.toFixed(2);
  const onCitadel = `(vWP.x < ${f(CIT.x1 + 0.5)} && vWP.x > ${f(CIT.x0 - 0.5)} && abs(vWP.z) < ${f(CIT.z1 + 0.5)} ? ${f(CIT_Y - 1.5)} : 0.0)`;
  ["brick", "brickB", "mud"].forEach((m) => Real.dirt(materials[m], [0, CIT_Y], 0.9, 0.42, ruin, onCitadel));
  // metres per picture
  const uvScale = { brick: 1.2, brickB: 1.2, mud: 2.2, slab: 1.4, paving: 1.6, ground: 3.5, water: 4, roof: 2 };

  const k = new Kit(),
    px = new Proxies();
  // the ground (the plain of the Indus all round)
  k.add("ground", new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), [0, 0, 0]);
  px.floor(-140, 150, -115, 115, 0);
  lowerTown(k, px);
  citadel(k, px);
  const root = new THREE.Group();
  root.add(k.build(materials, uvScale));
  root.add(sky());

  // the market at the main crossing: stalls under striped awnings, pots and baskets
  const market = new THREE.Group();
  const clothMat = std({ map: tex.cloth, side: THREE.DoubleSide, roughness: 0.9 });
  const poleMat = std({ color: 0x6b4a2e, roughness: 1 });
  const potMat = std({ color: 0xa4482a, roughness: 0.8 });
  const pot = new THREE.LatheGeometry(
    [
      [0.01, 0],
      [0.18, 0.02],
      [0.3, 0.25],
      [0.26, 0.5],
      [0.14, 0.62],
      [0.17, 0.68],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    14,
  );
  const pots = new THREE.InstancedMesh(pot, potMat, 48);
  const m4 = new THREE.Matrix4();
  let pi = 0;
  [
    [MAIN_X - 6.5, -9],
    [MAIN_X - 6.5, 8],
    [MAIN_X + 6.5, -9],
    [MAIN_X + 6.5, 8],
    [MAIN_X - 12, 5.2],
    [MAIN_X + 12, -5.2],
  ].forEach(([x, z]) => {
    const s = new THREE.Group();
    [
      [-1.4, -1],
      [1.4, -1],
      [-1.4, 1],
      [1.4, 1],
    ].forEach(([dx, dz]) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), poleMat);
      p.position.set(dx, 1.2, dz);
      s.add(p);
    });
    const aw = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.4), clothMat);
    aw.rotation.x = -Math.PI / 2 + 0.12;
    aw.position.y = 2.45;
    s.add(aw);
    const table = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, 1.4), poleMat);
    table.position.y = 0.35;
    s.add(table);
    s.position.set(x, 0, z);
    market.add(s);
    px.block(x - 1.5, x + 1.5, z - 1.1, z + 1.1, 0, 2.4);
    for (let i = 0; i < 8 && pi < pots.count; i++, pi++) {
      const sc = 0.6 + rnd() * 0.7;
      m4.compose(
        new THREE.Vector3(x - 1.1 + (i % 4) * 0.7, 0.7, z - 0.4 + Math.floor(i / 4) * 0.8),
        new THREE.Quaternion(),
        new THREE.Vector3(sc, sc, sc),
      );
      pots.setMatrixAt(pi, m4);
    }
  });
  market.add(pots);
  root.add(market);

  // carts going up and down the main street
  const carts = [0, 1].map((i) => {
    const c = cart(std);
    c.position.set(MAIN_X + (i ? 1.6 : -1.6), 0, i ? -40 : 30);
    c.rotation.y = i ? Math.PI : 0;
    root.add(c);
    return { c, dir: i ? 1 : -1 };
  });

  // real 3D props made for us (assets/vr/harappa/*.glb): bullock carts standing in the streets and
  // painted storage jars at the stalls and in the house. When the carts arrive, the code-drawn
  // ones (which move) make way for them.
  const gl = new GLTFLoader();
  const prop = (file, places, then) =>
    gl.load(
      H + file,
      (g) => {
        g.scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            if (o.material) o.material.roughness = Math.max(o.material.roughness || 0.8, 0.8);
          }
        });
        places.forEach(([x, y, z, sc, yaw]) => {
          const o = g.scene.clone();
          o.position.set(x, y, z);
          o.scale.setScalar(sc);
          o.rotation.y = yaw;
          o.userData.prop = true;
          o.visible = intro >= 99 || intro > 6.6;
          root.add(o);
        });
        if (then) then();
      },
      undefined,
      () => null,
    );
  prop(
    "cart.glb",
    [
      [MAIN_X + 2.2, 0, -24, 4.2, 0],
      [72, 0, 1.6, 4.2, Math.PI / 2],
      [MAIN_X - 2.4, 0, 44, 4.2, Math.PI],
    ],
    () =>
      carts.forEach((o) => {
        o.c.visible = false;
        o.parked = true;
      }),
  );
  prop("jars.glb", [
    [31.6, 0, -11.2, 1.1, 0.4],
    [49, 0, 10.4, 1.1, 2.2],
    [29.4, 0, 7, 1.0, 1.2],
    [57.6, 0, 20.4, 1.0, 0.6],
    [-80, CIT_Y, 22, 1.2, 0.3],
  ]);

  // trees (neem) round the edges, by the wells and at the corners of the market; dry grass
  const treeSpots = [
    [27, -14, 1],
    [53, 14, 1.1],
    [27, 14, 0.9],
    [MAIN_X - 6, 70, 1],
    [104, 10, 1],
  ];
  for (let i = 0; i < (low ? 14 : 30); i++) {
    const a = rnd() * Math.PI * 2,
      r = 150 + rnd() * 90;
    treeSpots.push([20 + Math.cos(a) * r, Math.sin(a) * r * 0.8, 0.8 + rnd() * 0.6]);
  }
  const grove = Real.trees(
    treeSpots.map(([x, z, s]) => [x, 0, z, s]),
    { shape: { height: 8, crown: 3.4, cards: 28 } },
  );
  grove.meshes.forEach((m) => root.add(m));
  const tuftSpots = [];
  for (let i = 0; i < (low ? 150 : 420); i++) {
    const a = rnd() * Math.PI * 2,
      r = 125 + rnd() * 150;
    tuftSpots.push([20 + Math.cos(a) * r, 0, Math.sin(a) * r * 0.85, 0.7 + rnd() * 0.8]);
  }
  // along the foot of the citadel mound
  for (let i = 0; i < 60; i++) {
    const side = i % 3;
    const x = side === 0 ? CIT.x1 + 0.6 + rnd() * 2 : CIT.x0 + rnd() * (CIT.x1 - CIT.x0),
      z =
        side === 0
          ? CIT.z0 + rnd() * (CIT.z1 - CIT.z0)
          : side === 1
            ? CIT.z0 - 0.6 - rnd() * 2
            : CIT.z1 + 0.6 + rnd() * 2;
    if (Math.abs(z) < 5 && side === 0) continue;
    tuftSpots.push([x, 0, z, 0.6 + rnd() * 0.6]);
  }
  const grass = Real.tufts(tuftSpots);
  root.add(grass);

  // the townsfolk: real-looking people (assets/vr/people/), loaded after the city is up
  const ground = (x, z) => (x > CIT.x0 && x < CIT.x1 && z > CIT.z0 && z < CIT.z1 ? CIT_Y : 0);
  const P = "/assets/vr/people/";
  const R = Math.PI / 2;
  let folk = null;
  People.crowd({
    kinds: {
      man: P + "harappa-man.glb",
      elder: P + "harappa-elder.glb",
      woman: P + "harappa-woman.glb",
      woman2: P + "harappa-woman2.glb",
      boy: P + "harappa-boy.glb",
    },
    groundAt: ground,
    people: [
      // at the market: vendors behind their stalls, talking with buyers
      { kind: "elder", at: [31.8, -9], yaw: R, clip: "talk_gestures" },
      { kind: "woman2", at: [48.2, 8], yaw: -R, clip: "talk_gestures" },
      { kind: "man", at: [48.2, -9], yaw: -R },
      { kind: "woman", at: [35.6, -8.6], yaw: -R },
      { kind: "boy", at: [44.6, 8.4], yaw: R },
      // walking along the main street and the cross street
      {
        kind: "man",
        path: [
          [39, 96],
          [39, -96],
        ],
        start: 0.25,
        speed: 1.25,
      },
      {
        kind: "woman",
        path: [
          [41.6, -92],
          [41.6, 92],
        ],
        start: 0.55,
        speed: 1.0,
        clip: "head_load_walk",
      },
      {
        kind: "boy",
        path: [
          [38.2, 18],
          [38.2, 60],
        ],
        start: 0.1,
        speed: 1.5,
      },
      {
        kind: "elder",
        path: [
          [60, 1.2],
          [96, 1.2],
        ],
        start: 0.4,
        speed: 0.9,
      },
      {
        kind: "woman2",
        path: [
          [6, -1.2],
          [30, -1.2],
        ],
        start: 0.7,
        speed: 1.05,
      },
      {
        kind: "man",
        path: [
          [42, -30],
          [42, -80],
        ],
        start: 0.8,
        speed: 1.3,
      },
      // at the wells
      { kind: "woman", at: [47.6, -8], yaw: -R },
      { kind: "woman2", at: [51.4, 25], yaw: -R },
      // on the citadel: by the Great Bath, and walking past the Great Hall
      { kind: "elder", at: [-72, -18.6], yaw: 0, clip: "talk_gestures" },
      {
        kind: "man",
        path: [
          [-60, 16],
          [-60, -26],
        ],
        start: 0.3,
        speed: 1.1,
      },
      {
        kind: "woman2",
        path: [
          [-52, 34],
          [-86, 34],
        ],
        start: 0.6,
        speed: 1.0,
      },
    ],
  }).then((c) => {
    folk = c;
    if (quality > 0) folk.thin(0.5);
    c.group.visible = intro > 6.6;
    root.add(c.group);
  });
  let quality = 0;

  // light: a warm, high sun (the Indus plain is hot and bright)
  root.add(new THREE.HemisphereLight(0xe8eefa, 0xb48a5e, 0.9));
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.0);
  sun.position.set(-120, 220, 140);
  sun.target.position.set(0, 0, 0);
  root.add(sun, sun.target);
  if (!low && opts.shadows !== false) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -170, right: 170, top: 140, bottom: -140, near: 20, far: 600 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.4;
  }

  // ── the time machine ──
  // A panel before the student counts the years back from today to about 2500 BCE while the
  // ruins rise into the living city; roofs, doors, carts, jars and people appear at the end.
  const panelCanvas = document.createElement("canvas");
  panelCanvas.width = 1024;
  panelCanvas.height = 300;
  const panelTex = new THREE.CanvasTexture(panelCanvas);
  panelTex.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 1.52),
    new THREE.MeshBasicMaterial({ map: panelTex, transparent: true, depthWrite: false, fog: false }),
  );
  panel.position.set(MAIN_X, 2.7, 63);
  panel.renderOrder = 10;
  root.add(panel);
  const drawYear = (year, note) => {
    const g = panelCanvas.getContext("2d");
    g.clearRect(0, 0, 1024, 300);
    g.fillStyle = "rgba(61,14,55,0.78)";
    g.beginPath();
    g.roundRect(8, 8, 1008, 284, 40);
    g.fill();
    g.fillStyle = "#F3A328";
    g.font = "bold 64px Carlito, Calibri, sans-serif";
    g.textAlign = "center";
    g.fillText(note, 512, 92);
    g.fillStyle = "#ffffff";
    g.font = "bold 128px Carlito, Calibri, sans-serif";
    const y = Math.round(year);
    g.fillText(y > 0 ? `${y} CE` : `${Math.max(1, -y)} BCE`, 512, 240);
    panelTex.needsUpdate = true;
  };
  const late = []; // what only the living city has
  root.traverse((o) => {
    if (o.name === "roof" || o.name === "door") late.push(o);
  });
  let intro = -1; // seconds since the time machine started; -1 not yet; 99 done
  const living = (on) => {
    late.forEach((o) => (o.visible = on));
    if (folk) folk.group.visible = on;
    root.children.forEach((o) => {
      if (o.userData.prop) o.visible = on;
    });
  };
  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const startIntro = () => {
    intro = 0;
    ruin.value = 1.0;
    living(false);
    panel.visible = true;
    drawYear(2026, "Today: the ruins of Mohenjo-daro");
    MagicAudio.playTheme({ name: "whoosh", now: true, volume: 0.7 });
  };
  const endIntro = () => {
    intro = 99;
    ruin.value = 99;
    living(true);
    panel.visible = false;
  };
  const runIntro = (dt) => {
    if (intro < 0 || intro >= 99) return;
    intro += dt;
    const k = Math.min(1, Math.max(0, (intro - 1.6) / 5));
    const e = ease(k);
    ruin.value = 1.0 + e * 13;
    if (intro > 1.6 && intro < 6.6) drawYear(2026 - e * 4526, "Travelling back in time …");
    if (k >= 1 && intro < 6.7) {
      drawYear(-2500, "About 4,500 years ago");
      living(true);
      MagicAudio.playTheme({ name: "magic", now: true, volume: 0.6 });
    }
    if (intro > 9.5) endIntro();
  };
  drawYear(2026, "Today: the ruins of Mohenjo-daro");
  living(false);

  return {
    root,
    proxies: px,
    fog: { color: 0xeadcc4, near: 120, far: 700 },
    spawn: { x: MAIN_X, z: 70, look: [MAIN_X, 3, 0] },
    sources: SOURCES,
    ambience: [
      { name: "bird", volume: 0.08 },
      { name: "wind", volume: 0.05 },
    ],
    quality(level) {
      quality = level;
      if (level >= 1 && folk) folk.thin(0.5);
      if (level >= 2) grass.visible = false;
    },
    // the time machine plays when the tour begins (stop 1); any other stop finds the city alive
    onStop(i) {
      if (i === 0 && (intro < 0 || intro >= 99)) startIntro();
      else if (intro < 99) endIntro();
    },
    tick(dt, t, viewer) {
      if (intro < 0 && t > 4) startIntro(); // nobody started the tour: play it anyway
      runIntro(dt);
      if (folk) {
        folk.group.visible = intro >= 99 || intro > 6.6;
        if (folk.group.visible) folk.tick(dt, viewer);
      }
      carts.forEach((o) => {
        if (o.parked) return;
        o.c.position.z += o.dir * dt * 0.9;
        if (o.c.position.z < -95 || o.c.position.z > 95) {
          o.dir = -o.dir;
          o.c.rotation.y += Math.PI;
        }
      });
      tex.water.offset.set(t * 0.02, t * 0.01);
    },
    dispose() {
      Object.values(tex).forEach((x) => x.dispose());
      root.traverse((x) => {
        if (x.geometry) x.geometry.dispose();
        if (x.material) x.material.dispose();
      });
    },
  };
}
