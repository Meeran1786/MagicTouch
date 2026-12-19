// A rocket ride to the Moon (VR, 2026-12-19). The student sits in the cabin at the top of a
// rocket on the pad at Sriharikota: lift-off (the engines roar, the cabin trembles), up through
// the clouds while the sky turns black, Earth from orbit, the long coast to the Moon, the landing
// near the south pole, and then out of the hatch to walk on the grey dust with Earth in the sky.
//
// A ride: the cabin stays where it is (x, z = 0, floor y = 0) and the world moves past its
// windows, so nothing moves the student's body (calmer for the stomach). Each part of the ride is
// a tour stop marked "ride" (scenes.json); the walk layer calls onStop(i) and the part plays for
// as long as the guide speaks. The last stops are on the Moon, walked as usual.
//
// World axes: metres, x east, y up, z south. Not to scale: Earth, the Moon and the distances are
// shrunk to fit the view; the read-outs on the cabin's screen give the real numbers.
// Pictures: Earth, NASA Blue Marble; the Moon, NASA LRO mosaic (both public domain), in
// /assets/vr/moon/ (credits.json). Everything else is drawn in code.
import * as THREE from "three";
import { MagicAudio } from "/shared/audio-engine.js";
import { Real } from "/shared/vr-real.js";
import { People } from "/shared/vr-people.js";

export const SOURCES = [
  { title: "ISRO: Chandrayaan-3", url: "https://www.isro.gov.in/Chandrayaan3_Details.html" },
  { title: "NASA: Moon facts", url: "https://science.nasa.gov/moon/facts/" },
  { title: "NASA: International Space Station facts", url: "https://www.nasa.gov/international-space-station/" },
];

const ASSET = "/assets/vr/moon/";
const MOON_Y = -12; // the Moon's ground, under the lander's legs
const PAD_Y = -30; // the launch pad's ground, under the whole rocket
const CAB = 2.2; // the cabin's radius

let seed = 3;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function canvasTex(size, draw, repeat = true) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d"), size, c);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// the Moon's dust (regolith): grey speckle and small craters
function regolithTex() {
  return canvasTex(512, (g, s) => {
    g.fillStyle = "#8d8b88";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const v = 110 + rnd() * 70;
      g.fillStyle = `rgba(${v},${v},${v - 4},0.35)`;
      g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 3, 1 + rnd() * 3);
    }
    for (let i = 0; i < 26; i++) {
      const x = rnd() * s,
        y = rnd() * s,
        r = 4 + rnd() * 22;
      const gr = g.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.2, x, y, r);
      gr.addColorStop(0, "rgba(60,60,60,0.55)");
      gr.addColorStop(0.8, "rgba(120,120,118,0.2)");
      gr.addColorStop(1, "rgba(200,200,196,0.5)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  });
}
// the pad: sand, scrub and the sea to the east (Sriharikota is an island on the Bay of Bengal)
function padTex() {
  return canvasTex(
    1024,
    (g, s) => {
      g.fillStyle = "#c9b48a";
      g.fillRect(0, 0, s, s);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = rnd() < 0.6 ? "rgba(90,120,60,0.45)" : "rgba(170,150,110,0.4)";
        g.beginPath();
        g.arc(rnd() * s, rnd() * s, 2 + rnd() * 9, 0, Math.PI * 2);
        g.fill();
      }
      const sea = g.createLinearGradient(s * 0.62, 0, s, 0);
      sea.addColorStop(0, "rgba(40,110,150,0)");
      sea.addColorStop(0.06, "rgba(40,110,150,1)");
      sea.addColorStop(1, "rgba(20,70,120,1)");
      g.fillStyle = sea;
      g.fillRect(s * 0.62, 0, s * 0.38, s);
      // the concrete pad and the roads
      g.fillStyle = "#9a9a96";
      g.fillRect(s * 0.47, s * 0.47, s * 0.06, s * 0.06);
      g.fillRect(s * 0.495, s * 0.53, s * 0.01, s * 0.47);
    },
    false,
  );
}
// the cabin's screen: what the ride is doing now, in real numbers
function screenPanel() {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 300;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.52), new THREE.MeshBasicMaterial({ map: t }));
  let last = "";
  m.userData.show = (title, rows) => {
    const key = title + rows.join("|");
    if (key === last) return;
    last = key;
    const g = c.getContext("2d");
    g.fillStyle = "#14081a";
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "#2FA86A";
    g.lineWidth = 6;
    g.strokeRect(6, 6, c.width - 12, c.height - 12);
    g.fillStyle = "#F3A328";
    g.font = "700 44px Lato, Carlito, Calibri, sans-serif";
    g.fillText(title, 30, 68);
    g.fillStyle = "#ffffff";
    g.font = "700 40px Lato, Carlito, Calibri, sans-serif";
    rows.forEach((r, i) => g.fillText(r, 30, 140 + i * 64));
    t.needsUpdate = true;
  };
  return m;
}

// the sky: blue over the pad, black in space (space: 0 … 1)
function skyDome() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { space: { value: 0 } },
    vertexShader:
      "varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `varying vec3 vDir; uniform float space;
      void main(){
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 day = mix(vec3(0.86, 0.90, 0.95), vec3(0.32, 0.55, 0.85), smoothstep(0.0, 0.6, h));
        vec3 high = mix(vec3(0.10, 0.16, 0.35), vec3(0.01, 0.01, 0.04), smoothstep(-0.1, 0.5, h));
        vec3 c = mix(day, high, smoothstep(0.0, 0.6, space));
        c = mix(c, vec3(0.0, 0.0, 0.01), smoothstep(0.6, 1.0, space));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 16), mat);
  m.renderOrder = -1;
  m.frustumCulled = false;
  return m;
}
function stars(n) {
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize().multiplyScalar(2200);
    p.set([v.x, v.y, v.z], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  return new THREE.Points(
    g,
    new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2.2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
    }),
  );
}

// simple invisible collision boxes, as the walk layer expects (see /shared/vr-walk.js)
class Proxies {
  constructor() {
    this.walk = [];
    this.noWalk = [];
    this.solid = [];
    this.mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  }
  box(list, kind, w, h, d, x, y, z, rotY = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.userData.kind = kind;
    m.updateMatrixWorld(true);
    list.push(m);
    return m;
  }
}

// the rocket: the cabin (an eight-sided capsule with big windows) on the upper stage, with legs
// for landing, and the lower stage with two boosters that falls away after lift-off
function rocket(std) {
  const upper = new THREE.Group(),
    lower = new THREE.Group(),
    cabin = new THREE.Group(),
    flame = new THREE.Group();
  const white = std({ color: 0xf2f0ec, roughness: 0.35, metalness: 0.1 });
  const plum = std({ color: 0x631654, roughness: 0.4 });
  const metal = std({ color: 0x8a8f96, roughness: 0.35, metalness: 0.7 });
  const dark = std({ color: 0x2a2630, roughness: 0.6 });
  const gold = std({ color: 0xd9a441, roughness: 0.3, metalness: 0.8 });
  // the cabin: floor, a low wall, eight window posts, the roof, a console with its screen
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(CAB, CAB, 0.2, 8), dark);
  floor.position.y = -0.1;
  cabin.add(floor);
  for (let i = 0; i < 8; i++) {
    // a window straight ahead (and behind, and to each side): posts between them
    const a = (i * Math.PI) / 4;
    const side = 2 * CAB * Math.sin(Math.PI / 8);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(side + 0.05, 0.55, 0.12), white);
    wall.position.set(Math.sin(a) * CAB * 0.93, 0.27, Math.cos(a) * CAB * 0.93);
    wall.rotation.y = a;
    cabin.add(wall);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 0.12), plum);
    const b = (i * Math.PI) / 4 + Math.PI / 8;
    post.position.set(Math.sin(b) * CAB, 1.55, Math.cos(b) * CAB);
    cabin.add(post);
    // a thin glass pane (it barely shows; it keeps the cabin closed)
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(side, 2.0),
      new THREE.MeshBasicMaterial({
        color: 0xcfe8ff,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    glass.position.set(Math.sin(a) * CAB * 0.93, 1.55, Math.cos(a) * CAB * 0.93);
    glass.rotation.y = a;
    cabin.add(glass);
  }
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(CAB + 0.05, CAB + 0.05, 0.25, 8, 1, true), plum);
  ring.position.y = 2.55;
  cabin.add(ring);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(CAB + 0.05, 3.2, 8, 1), white);
  roof.position.y = 2.68 + 1.6;
  cabin.add(roof);
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.35, 16), new THREE.MeshBasicMaterial({ color: 0xfff1d6 }));
  lamp.rotation.x = Math.PI / 2;
  lamp.position.y = 2.66;
  cabin.add(lamp);
  // the console stands to the front-left, turned to you, so the window ahead stays clear
  const desk = new THREE.Group();
  const console_ = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 0.45), dark);
  console_.position.y = 0.4;
  desk.add(console_);
  const screen = screenPanel();
  screen.position.set(0, 1.08, 0.08);
  screen.rotation.x = -0.4;
  desk.add(screen);
  desk.position.set(-1.05, 0, -1.05);
  desk.rotation.y = Math.PI / 4;
  cabin.add(desk);
  upper.add(cabin);
  // the upper stage under the cabin (12 m), and its four landing legs (folded until the landing)
  const body = new THREE.Mesh(new THREE.CylinderGeometry(CAB, CAB * 1.1, 11.6, 24), white);
  body.position.y = -5.9;
  upper.add(body);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(CAB * 1.02, CAB * 1.02, 0.6, 24), plum);
  band.position.y = -1.2;
  upper.add(band);
  const foil = new THREE.Mesh(new THREE.CylinderGeometry(CAB * 1.12, CAB * 1.12, 2.4, 24), gold);
  foil.position.y = -10.4;
  upper.add(foil);
  const legs = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const pivot = new THREE.Group();
    pivot.position.set(Math.sin(a) * CAB, -9.4, Math.cos(a) * CAB);
    pivot.rotation.y = a;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.6, 8), metal);
    leg.position.y = -1.8;
    pivot.add(leg);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.12, 12), metal);
    foot.position.y = -3.6;
    pivot.add(foot);
    upper.add(pivot);
    legs.push(pivot);
  }
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.3, 1.6, 20, 1, true), metal);
  nozzle.position.y = -12.4;
  upper.add(nozzle);
  // the lower stage and its two boosters (18 m)
  const lb = new THREE.Mesh(new THREE.CylinderGeometry(CAB * 1.1, CAB * 1.15, 18, 24), white);
  lb.position.y = -21;
  lower.add(lb);
  [-1, 1].forEach((s) => {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 14, 16), white);
    b.position.set(s * (CAB * 1.15 + 0.9), -22.5, 0);
    lower.add(b);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.2, 16), plum);
    tip.position.set(s * (CAB * 1.15 + 0.9), -14.4, 0);
    lower.add(tip);
  });
  // the flame: glowing cones under the engines (only while they fire)
  const fMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85, depthWrite: false });
  const fCore = new THREE.MeshBasicMaterial({ color: 0xfff4c2, transparent: true, opacity: 0.95, depthWrite: false });
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(1.6, 12, 16, 1, true), fMat);
  f1.rotation.x = Math.PI;
  f1.position.y = -6;
  const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.8, 7, 16, 1, true), fCore);
  f2.rotation.x = Math.PI;
  f2.position.y = -3.5;
  flame.add(f1, f2);
  flame.visible = false;
  return { upper, lower, cabin, legs, flame, screen };
}

// the launch tower beside the rocket: a lattice of thin beams
function tower(std) {
  const g = new THREE.Group();
  const red = std({ color: 0xcc3054, roughness: 0.6 });
  const grey = std({ color: 0x6c6f74, roughness: 0.5, metalness: 0.5 });
  const H = 46;
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].forEach(([sx, sz]) => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.4, H, 0.4), red);
    c.position.set(sx * 2, H / 2, sz * 2);
    g.add(c);
  });
  for (let y = 3; y < H; y += 4) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.25, 4.4), grey);
    r.position.y = y;
    g.add(r);
  }
  const arm = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.5, 1.2), grey);
  arm.position.set(4.2, 30 + 0.5, 0);
  g.add(arm);
  return g;
}

export function build(opts = {}) {
  const low = !!opts.low;
  seed = 3;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const root = new THREE.Group();
  const px = new Proxies();
  const texs = [];

  const sky = skyDome();
  root.add(sky);
  const starField = stars(low ? 600 : 1500);
  root.add(starField);

  // the rocket (its cabin at the origin)
  const R = rocket(std);
  root.add(R.upper, R.lower);
  R.upper.add(R.flame);
  R.flame.position.y = -13.2;
  // the cabin's walls keep you inside while it flies; its floor carries you
  px.box(px.walk, "walk", 2.8, 0.2, 2.8, 0, -0.1, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    px.box(px.solid, "solid", 3.6, 2.6, 0.3, Math.sin(a) * 1.7, 1.3, Math.cos(a) * 1.7, a);
  }

  // ── the launch site ──
  const site = new THREE.Group();
  const pt = padTex();
  texs.push(pt);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), std({ map: pt, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  site.add(ground);
  const tw = tower(std);
  tw.position.set(-7.5, 0, 0);
  site.add(tw);
  // scrub and palms round the pad (instanced)
  const bush = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(2.4, 0),
    std({ color: 0x5d7f3e, flatShading: true, roughness: 1 }),
    low ? 80 : 200,
  );
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < bush.count; i++) {
    const a = rnd() * Math.PI * 2,
      r = 60 + rnd() * 500;
    const x = Math.cos(a) * r;
    if (x > 300) {
      m4.makeScale(0, 0, 0);
    } else
      m4.compose(
        new THREE.Vector3(x, 1, Math.sin(a) * r),
        new THREE.Quaternion(),
        new THREE.Vector3(1, 0.7 + rnd(), 1),
      );
    bush.setMatrixAt(i, m4);
  }
  site.add(bush);
  root.add(site);

  // ── clouds: flat soft discs at about 300 m (shrunk), passed on the way up ──
  const cloudTex = canvasTex(
    128,
    (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
      gr.addColorStop(0, "rgba(255,255,255,0.95)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    },
    false,
  );
  texs.push(cloudTex);
  const clouds = new THREE.Group();
  const cMat = new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false });
  for (let i = 0; i < (low ? 40 : 90); i++) {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cMat);
    const s = 40 + rnd() * 90;
    c.scale.set(s, s * 0.6, 1);
    c.rotation.x = -Math.PI / 2;
    const a = rnd() * Math.PI * 2,
      r = 8 + rnd() * 420;
    c.position.set(Math.cos(a) * r, rnd() * 18, Math.sin(a) * r);
    clouds.add(c);
  }
  root.add(clouds);

  // ── Earth and the Moon (pictures, loaded; plain colours until then) ──
  const earthMat = std({ color: 0x3a6fb0, roughness: 0.8, emissive: 0x0a1424 });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), earthMat);
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(1.025, 48, 24),
    new THREE.MeshBasicMaterial({
      color: 0x7fb6ff,
      transparent: true,
      opacity: 0.22,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  earth.add(atmo);
  earth.visible = false;
  // India (about 78° E, 22° N) on the sphere's picture, so it can be turned to face the cabin
  const u = (78 + 180) / 360,
    v = (90 - 22) / 180;
  const india = new THREE.Vector3(
    -Math.cos(u * 2 * Math.PI) * Math.sin(v * Math.PI),
    Math.cos(v * Math.PI),
    Math.sin(u * 2 * Math.PI) * Math.sin(v * Math.PI),
  ).normalize();
  const toUs = new THREE.Vector3();
  root.add(earth);
  const moonMat = std({ color: 0x9a9894, roughness: 1 });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), moonMat);
  moon.visible = false;
  root.add(moon);
  const loader = new THREE.TextureLoader();
  [
    ["earth", earthMat, 0xffffff],
    ["moon", moonMat, 0xffffff],
  ].forEach(([n, mat, col]) =>
    loader.load(ASSET + n + ".webp", (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      texs.push(t);
      mat.map = t;
      mat.color.set(col);
      mat.needsUpdate = true;
    }),
  );

  // ── the Moon's ground at the landing site: dust, craters, rocks, a far rim ──
  const lunar = new THREE.Group();
  const rt = regolithTex();
  rt.repeat.set(60, 60);
  texs.push(rt);
  const groundMat = std({ map: rt, roughness: 1, color: 0xd8d6d2 });
  // our own photographic Moon dust with relief (assets/vr/moon/regolith), when it has loaded
  Real.surface(groundMat, "/assets/vr/moon/regolith", { normalScale: 1.6 });
  rt.repeat.set(330, 330);
  const lg = new THREE.Mesh(new THREE.CircleGeometry(1400, 64), groundMat);
  lg.rotation.x = -Math.PI / 2;
  lunar.add(lg);
  // craters: a bowl with a raised rim (planar picture coordinates, so the dust runs on)
  const crater = new THREE.LatheGeometry(
    [
      [0, -0.2],
      [0.35, -0.18],
      [0.7, -0.08],
      [0.92, 0.04],
      [1.0, 0.07],
      [1.15, 0.03],
      [1.5, 0],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    36,
  );
  {
    const p = crater.attributes.position,
      uv = crater.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.003, p.getZ(i) * 0.003);
  }
  const craterMat = std({ map: rt, color: 0xc4c2be, roughness: 1 });
  Real.surface(craterMat, "/assets/vr/moon/regolith", { normalScale: 1.6 });
  for (let i = 0; i < (low ? 18 : 40); i++) {
    const r = 3 + rnd() * rnd() * 30;
    const c = new THREE.Mesh(crater, craterMat);
    c.scale.set(r, r, r);
    const a = rnd() * Math.PI * 2,
      d = 26 + rnd() * 360;
    c.position.set(Math.cos(a) * d, 0.01, Math.sin(a) * d);
    c.receiveShadow = true;
    lunar.add(c);
  }
  // a few small fresh craters near the lander (kept off the walking stops)
  [
    [-9, 18, 2.2],
    [10, 12, 1.4],
    [-14, 4, 3],
    [6, 30, 2.6],
  ].forEach(([x, z, r]) => {
    const c = new THREE.Mesh(crater, craterMat);
    c.scale.set(r, r * 0.8, r);
    c.position.set(x, 0.01, z);
    lunar.add(c);
  });
  // boulders: lumpy rocks with our own basalt picture
  const rockGeo = new THREE.IcosahedronGeometry(0.5, 2);
  {
    const p = rockGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
      const k = 1 + 0.22 * Math.sin(v.x * 9 + v.y * 4) * Math.cos(v.z * 7) + 0.1 * Math.sin(v.y * 17);
      v.multiplyScalar(k);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    rockGeo.computeVertexNormals();
  }
  const rockMat = std({ color: 0x9a9894, roughness: 1 });
  Real.surface(rockMat, "/assets/vr/moon/rock", { normalScale: 1.8 });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, low ? 60 : 160);
  for (let i = 0; i < rocks.count; i++) {
    const a = rnd() * Math.PI * 2,
      d = 5 + rnd() * 120,
      s = 0.3 + rnd() * rnd() * 2.2;
    m4.compose(
      new THREE.Vector3(Math.cos(a) * d, s * 0.12, Math.sin(a) * d),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, 0)),
      new THREE.Vector3(s, s * 0.7, s),
    );
    rocks.setMatrixAt(i, m4);
  }
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  lunar.add(rocks);
  // the far rim of a big crater, low hills on the horizon
  const hills = new THREE.Mesh(
    new THREE.CylinderGeometry(1300, 1350, 60, 64, 1, true),
    std({ map: rt, color: 0xb9b7b3, side: THREE.BackSide, roughness: 1 }),
  );
  hills.position.y = 20;
  lunar.add(hills);
  // two astronauts at work near the lander (our own model, rigged and walking)
  let crew = null;
  People.crowd({
    kinds: { astro: "/assets/vr/moon/astronaut.glb" },
    walkSpeed: 1.1,
    people: [
      {
        kind: "astro",
        path: [
          [-8, 6],
          [-9, 30],
          [-16, 36],
        ],
        start: 0.2,
        speed: 0.6,
      },
      {
        kind: "astro",
        path: [
          [13, 3],
          [18, 24],
        ],
        start: 0.7,
        speed: 0.55,
      },
    ],
  }).then((c) => {
    crew = c;
    lunar.add(c.group);
  });
  lunar.visible = false;
  root.add(lunar);
  // the walkable Moon: one floor, moved under the lander only once it has landed
  const moonFloor = px.box(px.walk, "walk", 400, 0.2, 400, 0, -5000, 0);
  // the lander's body, from the ground up to the cabin (you walk round it, not through it)
  px.box(px.solid, "solid", 5, 11.5, 5, 0, MOON_Y + 5.75, 0);

  // light: the Sun (white, hard in space), a sky fill that fades out above the air
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(300, 420, 260);
  root.add(sun);
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x8a7a5a, 1.1);
  root.add(hemi);
  const cabinLight = new THREE.PointLight(0xfff1d6, 6, 6, 1.5);
  cabinLight.position.set(0, 2.4, 0);
  root.add(cabinLight);

  // ── the ride: which part is playing, and for how long ──
  let part = 0,
    pt0 = 0,
    clock = 0,
    roar = null;
  const sounds = (p) => {
    if (roar) {
      roar.stop();
      roar = null;
    }
    if (p === 1) {
      MagicAudio.playTheme({ name: "rocket", now: true });
      roar = MagicAudio.playTheme({ name: "rumble", loop: true, volume: 0.35 });
    } else if (p === 2) roar = MagicAudio.playTheme({ name: "rumble", loop: true, volume: 0.18 });
    else if (p === 4 || p === 5) MagicAudio.playTheme({ name: "rocket", now: true, volume: 0.6 });
  };
  const fmt = (n) => Math.round(n).toLocaleString("en-IN");

  function show(p, tp) {
    // defaults: on the pad
    let alt = 0, // how far the ground has dropped below us (shrunk metres)
      space = 0,
      shake = 0;
    R.flame.visible = false;
    R.lower.visible = true;
    R.lower.position.set(0, 0, 0);
    R.lower.rotation.set(0, 0, 0);
    site.visible = true;
    clouds.visible = true;
    earth.visible = false;
    moon.visible = false;
    lunar.visible = false;
    R.legs.forEach((l) => (l.rotation.x = 0));
    let screenTitle = "ON THE PAD",
      rows = ["Altitude  0 km", "Speed  0 km/h", "T minus 10 s"];
    if (p === 1) {
      // lift-off: slow at first, then faster and faster
      const t = Math.max(0, tp - 9); // the countdown takes about 9 s
      alt = 0.5 * 2.2 * t * t;
      R.flame.visible = tp > 8.4;
      shake = tp > 8.4 ? 0.03 : tp > 6 ? 0.008 : 0;
      space = smooth(200, 900, alt);
      screenTitle = t > 0 ? "LIFT-OFF" : "COUNTDOWN";
      rows = [
        "Altitude  " + fmt((alt / 900) * 40) + " km",
        "Speed  " + fmt(t * 180) + " km/h",
        t > 0 ? "Engines: full power" : "T minus " + Math.max(0, Math.ceil(9 - tp)) + " s",
      ];
    } else if (p === 2) {
      // through the clouds; the lower stage falls away; the sky turns black
      alt = 900 + tp * 60;
      space = smooth(0, 14, tp) * 0.7 + 0.3;
      R.flame.visible = true;
      shake = 0.012;
      const fall = Math.max(0, tp - 4);
      R.lower.position.set(fall * 0.4, -fall * fall * 1.4, fall * 0.3);
      R.lower.rotation.z = fall * 0.08;
      R.lower.visible = fall < 30;
      screenTitle = fall > 0 ? "STAGE SEPARATION" : "CLIMBING";
      rows = [
        "Altitude  " + fmt(40 + tp * 4.5) + " km",
        "Speed  " + fmt(6000 + tp * 600) + " km/h",
        "Air outside: thinner",
      ];
      earth.visible = tp > 10;
    } else if (p === 3) {
      alt = 99999;
      space = 1;
      R.lower.visible = false;
      earth.visible = true;
      screenTitle = "IN ORBIT";
      rows = ["Altitude  400 km", "Speed  27,600 km/h", "Round Earth: 92 min"];
    } else if (p === 4) {
      alt = 99999;
      space = 1;
      R.lower.visible = false;
      earth.visible = true;
      moon.visible = true;
      R.flame.visible = tp < 4;
      const k = smooth(0, 40, tp);
      screenTitle = "TO THE MOON";
      rows = [
        "Distance  " + fmt(400 + k * 384000) + " km",
        "Speed  " + fmt(39000 - k * 35000) + " km/h",
        "Trip: about 3 days",
      ];
    } else if (p >= 5) {
      alt = 99999;
      space = 1;
      R.lower.visible = false;
      lunar.visible = true;
      earth.visible = true;
      const k = p === 5 ? smooth(0, 16, tp) : 1;
      R.flame.visible = p === 5 && k < 0.99;
      R.legs.forEach((l) => (l.rotation.x = -0.45 * smooth(0, 0.5, k)));
      screenTitle = k < 0.99 ? "LANDING" : "ON THE MOON";
      rows = [
        "Height  " + fmt((1 - k) * 2000) + " m",
        "Speed  " + fmt((1 - k) * 600) + " km/h",
        k < 0.99 ? "Engines: slowing us" : "Gravity: one sixth",
      ];
      // the ground rises to meet the legs (the cabin stays put)
      lunar.position.y = MOON_Y - (1 - k) * (1 - k) * 600;
    }
    // the launch site and the clouds drop away below
    site.position.y = PAD_Y - alt;
    site.visible = alt < 2000;
    clouds.position.y = 320 - alt;
    clouds.visible = alt < 1400 && alt > -1;
    sky.material.uniforms.space.value = space;
    starField.material.opacity = smooth(0.6, 1, space);
    hemi.intensity = 1.1 * (1 - space * 0.75);
    // Earth: under us in orbit, behind and smaller on the way, small in the Moon's sky
    if (earth.visible) {
      if (p === 2) {
        earth.scale.setScalar(1800);
        earth.position.set(0, -1800 - 260 + Math.min(tp - 10, 8) * 10, -500);
      } else if (p === 3) {
        // its curve fills the lower half of the window ahead
        earth.scale.setScalar(1500);
        earth.position.set(0, -1500 - 40, -650);
      } else if (p === 4) {
        const k = smooth(0, 40, tp);
        earth.scale.setScalar(1500 - k * 1400);
        earth.position.set(k * 300, -1540 + k * 1400, -650 + k * 2350);
      } else {
        earth.scale.setScalar(85);
        earth.position.set(-500, 700, -1200);
      }
    }
    if (earth.visible) earth.quaternion.setFromUnitVectors(india, toUs.copy(earth.position).negate().normalize());
    if (moon.visible) {
      const k = smooth(0, 40, tp);
      moon.scale.setScalar(30 + k * 520);
      moon.position.set(0, 200 - k * 450, -2000 + k * 900);
    }
    R.cabin.position.set((rnd() - 0.5) * shake, (rnd() - 0.5) * shake, (rnd() - 0.5) * shake);
    R.flame.scale.set(1, 0.9 + rnd() * 0.25, 1);
    R.screen.userData.show(screenTitle, rows);
  }

  return {
    root,
    proxies: px,
    spawn: { x: 0, z: 0.4, look: [0, 1.6, -10] },
    sources: SOURCES,
    ambience: [], // space is silent (the engines are heard while they fire)
    // the part of the ride for this stop (stops 0 to 5 are the ride, 6 on are on the Moon)
    onStop(i) {
      part = i;
      pt0 = clock;
      sounds(i);
      // once landed, the Moon's ground is under the legs and can be walked on
      moonFloor.position.y = i >= 5 ? MOON_Y - 0.1 : -5000;
      moonFloor.updateMatrixWorld(true);
      show(part, 0);
    },
    quality(level) {
      if (level >= 2) {
        rocks.count = Math.floor(rocks.count / 2);
        bush.visible = false;
      }
    },
    tick(dt, t, viewer) {
      clock += dt;
      if (crew && lunar.visible) crew.tick(dt, viewer);
      show(part, clock - pt0);
      moon.rotation.y += dt * 0.01;
    },
    dispose() {
      if (roar) roar.stop();
      texs.forEach((t) => t.dispose());
      root.traverse((x) => {
        if (x.geometry) x.geometry.dispose();
        if (x.material) x.material.dispose();
      });
    },
  };
}
