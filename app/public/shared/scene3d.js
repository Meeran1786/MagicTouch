// Realistic 3D stage (frozen 2026-12-03 approach: "hybrid"): every chapter picture that names
// a `scene3d` gets a lit, glossy three.js object on the Studio stage, built in code by default
// and upgraded to a licensed or open 3D model when the activity names one.
//
//   import { Scene3D } from "/shared/scene3d.js";
//   const s = Scene3D.mount(holder, spec, { base, fill });   // holder: an empty positioned div
//   s.update(values);   // slider values + formula outputs, every time they change
//   s.show(true|false); // Real 3D ⇄ Diagram (the loop pauses while hidden)
//   s.stop();           // on cleanup
//   s.focus("aorta");   // turn that part to the class and move the camera in on it (null: back)
//   s.closer(0.75);     // the camera this much nearer than the whole-object fit (1 = the fit)
//   s.where("aorta");   // where that part is on screen now: { x, y, facing } in holder px
// opts.onPart(part): the label pills become large IR-pen buttons that call it (Explore uses it).
//
// spec (activity JSON, decoupled from the renderer):
//   { "kind": "heart",                         code-built kit (see KITS below)
//     "bind": { "rate": "HR", "stroke": "SV" },   kit inputs ← activity values
//     "readouts": [{ "show": "Cardiac output = {CO:2} L a minute", "color": "#CC3054" }],  shown, not spoken
//     "labels": [{ "name": "Aorta", "part": "aorta" }],   optional, else the kit's own
//     "model": { "src": "/assets/models3d/heart.glb", "credit": "…" } }   optional drop-in
// Without `model` (or when the file is missing) the kit draws the object in code: the page is
// always complete offline. With it, the GLB replaces the code mesh and the kit still drives the
// motion (beat, breath …) and the labels.
//
// Design system: Studio palette, soft ground shadow, ≤ 40 flow beads (16 with LOW_SPEC, which
// also drops shadows and the pixel ratio), still with prefers-reduced-motion (ME.calm), the
// loop pauses while hidden (ME.loop). Drag (pen, mouse or touch) turns the object.
import * as THREE from "three";
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";

let GLTF = null;
function loadGltf(url) {
  const p = GLTF
    ? Promise.resolve(GLTF)
    : import("/vendor/three/jsm/loaders/GLTFLoader.js").then((m) => (GLTF = m.GLTFLoader));
  return p.then(
    (L) =>
      new Promise((ok) => {
        new L().load(
          url,
          (g) => ok(g.scene),
          undefined,
          () => ok(null),
        );
      }),
  );
}
function localUrl(src, base) {
  if (!src || /^[a-z]+:|^\/\//i.test(src)) return null; // local files only
  return src.startsWith("/") ? src : (base || "") + src;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- shared look: studio light, wet-tissue materials, procedural textures ----------
function studioEnv(R) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0xf3e9ef);
  const pl = (c, w, h, x, y, z) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  pl(0xffffff, 6, 3, 0, 6, 3);
  pl(0xfff4e8, 4, 4, -6, 2, 4);
  pl(0xf0e6ff, 4, 4, 6, 1, 2);
  pl(0x2a0a24, 20, 4, 0, -6, 0);
  const pm = new THREE.PMREMGenerator(R);
  const t = pm.fromScene(env, 0.04).texture;
  pm.dispose();
  return t;
}
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function rng(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
// cardiac muscle: fibres, fat in the grooves, tiny surface vessels
function muscleMaterial(low) {
  const rnd = rng(7),
    size = low ? 512 : 1024;
  const map = canvasTex(size, size, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#b2424e");
    gr.addColorStop(0.5, "#9c2c3b");
    gr.addColorStop(1, "#86202f");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * w,
        y = rnd() * h,
        l = 20 + rnd() * 60;
      g.strokeStyle = `rgba(${rnd() < 0.5 ? 60 : 190},${20 + rnd() * 30},${40 + rnd() * 20},${0.06 + rnd() * 0.08})`;
      g.lineWidth = 1 + rnd() * 2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + l * 0.35, y + l);
      g.stroke();
    }
    for (let i = 0; i < 70; i++) {
      const x = rnd() * w,
        y = rnd() * h * 0.22,
        r = 18 + rnd() * 46;
      const f = g.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, "rgba(246,214,150,.85)");
      f.addColorStop(1, "rgba(246,214,150,0)");
      g.fillStyle = f;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 160; i++) {
      let x = rnd() * w,
        y = rnd() * h;
      g.strokeStyle = `rgba(90,10,30,${0.18 + rnd() * 0.15})`;
      g.lineWidth = 0.8 + rnd();
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (rnd() - 0.5) * 30;
        y += 8 + rnd() * 18;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  });
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = canvasTex(size, size, (g, w, h) => {
    g.fillStyle = "#808080";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      const x = rnd() * w,
        y = rnd() * h,
        l = 10 + rnd() * 40,
        c = rnd() < 0.5 ? 40 : 220;
      g.strokeStyle = `rgba(${c},${c},${c},.12)`;
      g.lineWidth = 1 + rnd() * 2.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + l * 0.35, y + l);
      g.stroke();
    }
  });
  return new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: 2.2,
    roughness: 0.42,
    clearcoat: 0.85,
    clearcoatRoughness: 0.22,
    sheen: 0.6,
    sheenColor: new THREE.Color(0xff9aa8),
    sheenRoughness: 0.5,
  });
}
// lung tissue: soft pink sponge, mottled, with fine capillaries and tiny air-sac pores
function lungMaterial(low) {
  const rnd = rng(23),
    size = low ? 512 : 1024;
  const map = canvasTex(size, size, (g, w, h) => {
    g.fillStyle = "#d98596";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const x = rnd() * w,
        y = rnd() * h,
        r = 6 + rnd() * 26;
      const f = g.createRadialGradient(x, y, 0, x, y, r);
      const c = rnd() < 0.5 ? "214,120,140" : "246,190,198";
      f.addColorStop(0, `rgba(${c},.45)`);
      f.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = f;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 260; i++) {
      let x = rnd() * w,
        y = rnd() * h;
      g.strokeStyle = `rgba(160,60,90,${0.12 + rnd() * 0.12})`;
      g.lineWidth = 0.7 + rnd();
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - 0.5) * 26;
        y += (rnd() - 0.5) * 26;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  });
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = canvasTex(size, size, (g, w, h) => {
    g.fillStyle = "#808080";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const x = rnd() * w,
        y = rnd() * h;
      g.fillStyle = rnd() < 0.5 ? "rgba(40,40,40,.25)" : "rgba(220,220,220,.2)";
      g.beginPath();
      g.arc(x, y, 1 + rnd() * 3, 0, 7);
      g.fill();
    }
  });
  return new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: 1.6,
    roughness: 0.55,
    clearcoat: 0.5,
    clearcoatRoughness: 0.35,
    sheen: 0.3,
    sheenColor: new THREE.Color(0xffd0da),
    sheenRoughness: 0.6,
  });
}

const gloss = (color, rough = 0.3) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: rough, clearcoat: 1, clearcoatRoughness: 0.18 });

// A smooth organic body from an SDF (a union of soft ellipsoids): a dense sphere whose every
// vertex is pushed out along its ray to the surface. Star-shaped bodies only (organs are).
function ellipsoid(p, c, r) {
  const q = p.clone().sub(c).divide(r);
  const k0 = q.length(),
    k1 = q.divide(r).length();
  return (k0 * (k0 - 1)) / k1;
}
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
function surfaceAlong(sdf, C, dir, pad = 0) {
  let lo = 0.1,
    hi = 3.5;
  for (let k = 0; k < 32; k++) {
    const m = (lo + hi) / 2;
    if (sdf(C.clone().addScaledVector(dir, m)) < 0) lo = m;
    else hi = m;
  }
  return C.clone().addScaledVector(dir, lo + pad);
}
function sdfBody(sdf, C, seg) {
  const g = new THREE.SphereGeometry(1, seg, seg),
    pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const p = surfaceAlong(sdf, C, V(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize());
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}

// ---------- kits: one per subject, each a code-built object with its own motion ----------
// A kit returns { root, parts: {name: Vector3 anchor}, labels: [{text, part}], tick(t, dt, inputs),
//                 flows: [{curve, dir, color}], fit: {y, scale} }
// ---------- small helpers for the chapter kits ----------
// a glossy Studio material
const glossy = (color, o) =>
  new THREE.MeshPhysicalMaterial(Object.assign({ color, roughness: 0.35, clearcoat: 0.8 }, o || {}));
// a thin cylinder that can be stretched between two points every frame: rod(mat).between(a, b)
function rod(mat, r = 0.03) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10), mat),
    up = V(0, 1, 0),
    d = V(0, 0, 0);
  m.between = (a, b) => {
    d.subVectors(b, a);
    const L = d.length();
    m.visible = L > 1e-4;
    if (!m.visible) return m;
    m.position.copy(a).addScaledVector(d, 0.5);
    m.scale.set(1, L, 1);
    m.quaternion.setFromUnitVectors(up, d.divideScalar(L));
    return m;
  };
  return m;
}
// a path of straight pieces whose points a kit may move every frame (light rays, lines of sight);
// flow beads run along it at an even speed
class Path3 extends THREE.Curve {
  constructor(pts) {
    super();
    this.pts = pts || [V(0, 0, 0), V(0, 0, 0)];
  }
  getPoint(u, out = new THREE.Vector3()) {
    const p = this.pts;
    let L = 0;
    for (let i = 1; i < p.length; i++) L += p[i].distanceTo(p[i - 1]);
    let left = u * L;
    for (let i = 1; i < p.length; i++) {
      const s = p[i].distanceTo(p[i - 1]);
      if (left <= s || i === p.length - 1) return out.copy(p[i - 1]).lerp(p[i], s ? Math.min(1, left / s) : 0);
      left -= s;
    }
    return out.copy(p[0]);
  }
  getPointAt(u, out) {
    return this.getPoint(u, out);
  }
}
// an invisible box that fixes the space a kit's moving scene may use, so the camera fits it once
function bounds(root, lo, hi) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z), new THREE.MeshBasicMaterial());
  b.position.set((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2);
  b.visible = false;
  root.add(b);
}

/** A kit whose picture is a drop-in model: a still group (kit.beat) the model replaces, a plain
 *  code shape for when the file is missing, and the topic's own parts and labels. */
function specimen(low, draw, parts) {
  const root = new THREE.Group(),
    beat = new THREE.Group();
  root.add(beat);
  draw(beat);
  return {
    root,
    beat,
    fit: { y: 0, scale: 1 },
    tilt: [0, 0, 0],
    parts: { ...parts },
    labels: [],
    flows: [],
    tick: () => ({ pulse: 0, speed: 1 }),
  };
}

const KITS = {
  heart(low) {
    const root = new THREE.Group(),
      beating = new THREE.Group();
    root.add(beating);
    const C = V(0, 0.15, 0);
    const sdf = (p) => {
      let d = ellipsoid(p, V(0.35, -0.35, 0), V(1.05, 1.45, 1.0)); // left ventricle (apex)
      d = smin(d, ellipsoid(p, V(-0.45, -0.1, 0.25), V(1.0, 1.2, 0.85)), 0.6); // right ventricle
      d = smin(d, ellipsoid(p, V(0.55, 0.95, -0.3), V(0.75, 0.55, 0.7)), 0.45); // left atrium
      d = smin(d, ellipsoid(p, V(-0.85, 0.9, 0), V(0.7, 0.65, 0.7)), 0.45); // right atrium
      return d;
    };
    const body = new THREE.Mesh(sdfBody(sdf, C, low ? 110 : 200), muscleMaterial(low));
    body.castShadow = true;
    beating.add(body);
    const red = gloss(0xc0283c),
      blue = gloss(0x5a3f86, 0.35),
      fat = new THREE.MeshPhysicalMaterial({ color: 0xf1cf8a, roughness: 0.55, clearcoat: 0.6, sheen: 0.4 });
    const onSurf = (pts) => pts.map((p) => surfaceAlong(sdf, C, p.clone().sub(C).normalize(), 0.03));
    function tube(pts, r, mat, surf, into) {
      const c = new THREE.CatmullRomCurve3(surf ? onSurf(pts) : pts);
      const m = new THREE.Mesh(new THREE.TubeGeometry(c, low ? 48 : 120, r, low ? 10 : 18, false), mat);
      m.castShadow = true;
      (into || beating).add(m);
      return c;
    }
    // grooves (fat) and coronary vessels on the surface
    tube(
      [V(0.1, 0.75, 1), V(0.05, 0.3, 1.2), V(0.05, -0.3, 1.2), V(0.15, -0.9, 1), V(0.3, -1.45, 0.6)],
      0.05,
      fat,
      true,
    );
    tube(
      [V(0.12, 0.75, 1), V(0.06, 0.3, 1.25), V(0.07, -0.3, 1.25), V(0.17, -0.9, 1.05), V(0.32, -1.5, 0.6)],
      0.042,
      red,
      true,
    );
    tube([V(0.23, 0.77, 1), V(0.17, 0.32, 1.25), V(0.18, -0.28, 1.25), V(0.28, -0.88, 1.05)], 0.03, blue, true);
    [
      [V(0.1, 0.1, 1.2), V(0.8, -0.4, 0.9)],
      [V(0.1, -0.4, 1.2), V(0.85, -0.9, 0.6)],
      [V(0.08, 0.3, 1.2), V(-0.7, -0.3, 1)],
      [V(0.1, -0.7, 1.1), V(-0.5, -1.1, 0.8)],
    ].forEach(([a, b]) =>
      tube(
        [
          a,
          a
            .clone()
            .lerp(b, 0.5)
            .add(V(0, -0.1, 0.1)),
          b,
        ],
        0.022,
        red,
        true,
      ),
    );
    tube([V(-1.2, 0.45, 0.6), V(-0.6, 0.55, 1), V(0, 0.6, 1.1), V(0.6, 0.55, 0.9), V(1.1, 0.4, 0.4)], 0.045, fat, true);
    tube([V(-1.2, 0.47, 0.62), V(-0.6, 0.58, 1.02), V(0, 0.62, 1.12)], 0.04, red, true);
    // great vessels (they do not beat with the muscle)
    const aorta = tube(
      [
        V(0.15, 0.9, 0.2),
        V(0.2, 1.6, 0.15),
        V(0.1, 2.25, 0),
        V(-0.35, 2.55, -0.2),
        V(-0.85, 2.35, -0.35),
        V(-1.05, 1.7, -0.5),
        V(-1.1, 1.0, -0.6),
      ],
      0.36,
      red,
      false,
      root,
    );
    [
      [-0.05, 0.05],
      [-0.4, -0.15],
      [-0.75, -0.3],
    ].forEach(([x, z]) => tube([V(x, 2.45, z), V(x - 0.05, 2.95, z), V(x - 0.1, 3.25, z)], 0.13, red, false, root));
    const pulm = tube(
      [V(-0.2, 0.95, 0.75), V(-0.05, 1.6, 0.75), V(0.45, 2.0, 0.45), V(0.95, 1.95, 0.1), V(1.35, 1.75, -0.2)],
      0.3,
      blue,
      false,
      root,
    );
    tube([V(0.5, 1.98, 0.45), V(0.2, 2.05, -0.3), V(-0.4, 2.0, -0.8)], 0.2, blue, false, root);
    const svc = tube([V(-1.15, 1.2, 0.05), V(-1.2, 1.9, 0.05), V(-1.2, 2.8, 0.05)], 0.27, blue, false, root);
    // blood leaves through the arch branches and returns through the vena cava (beads ride just
    // outside the open ends, so the flow is seen, not hidden inside the tubes)
    const out = new THREE.CatmullRomCurve3([V(-0.05, 3.2, 0.05), V(-0.1, 3.7, 0.1), V(0, 3.9, 0.2)]);
    const back = new THREE.CatmullRomCurve3([V(-1.2, 3.9, 0.3), V(-1.2, 3.4, 0.3), V(-1.2, 2.85, 0.33)]);
    const toLung = new THREE.CatmullRomCurve3([V(1.35, 1.75, -0.2), V(1.9, 1.6, -0.4), V(2.6, 1.5, -0.6)]);
    return {
      root,
      fit: { y: -0.35, scale: 1.0, cam: 11.6 },
      tilt: [0.12, -0.35, -0.42],
      parts: {
        aorta: V(0.1, 2.5, 0),
        "vena-cava": V(-1.2, 2.3, 0.3),
        "pulmonary-artery": V(1.0, 1.95, 0.15),
        "left-ventricle": V(0.9, -0.6, 0.6),
        "right-ventricle": V(-1.0, -0.4, 0.7),
        "coronary-artery": V(0.15, -0.5, 1.25),
      },
      labels: [
        { text: "Aorta", part: "aorta", color: "#CC3054" },
        { text: "Vena cava", part: "vena-cava", color: "#4D6FD0" },
        { text: "Pulmonary artery", part: "pulmonary-artery", color: "#4D6FD0" },
        { text: "Left ventricle", part: "left-ventricle", color: "#9A2F3C" },
        { text: "Right ventricle", part: "right-ventricle", color: "#9A2F3C" },
      ],
      flows: [
        { curve: out, color: 0xff5a6e },
        { curve: back, color: 0x8fb0ff },
        { curve: toLung, color: 0x8fb0ff },
        { curve: aorta, color: 0xff5a6e, hidden: true },
        { curve: pulm, color: 0x8fb0ff, hidden: true },
        { curve: svc, color: 0x8fb0ff, hidden: true },
      ],
      beat: beating,
      // one beat: atria squeeze (0–12 %), then the ventricles (16–36 %); a bigger stroke squeezes harder
      tick(t, inp) {
        const rate = inp.rate || 72,
          per = 60 / rate,
          ph = (t % per) / per,
          sq = 0.05 + 0.05 * Math.min(1, Math.max(0, ((inp.stroke || 70) - 40) / 60));
        const a = ph < 0.12 ? Math.sin((ph / 0.12) * Math.PI) : 0,
          v = ph > 0.16 && ph < 0.36 ? Math.sin(((ph - 0.16) / 0.2) * Math.PI) : 0;
        beating.scale.set(1 - sq * 1.3 * v + 0.02 * a, 1 - sq * v + 0.025 * a, 1 - sq * 1.3 * v + 0.02 * a);
        return { pulse: v, speed: (rate * (inp.stroke || 70)) / 5040 }; // 1 at rest (72 × 70 mL)
      },
      ecg: true,
      // the frozen heartbeat (Meeran, 2026-12-15): a real-sounding lub-dub on every beat
      beatSound: "heart-lubdub",
    };
  },

  // Real organs and objects for Explore: our own AI-made 3D model ("model": { src }) is the picture;
  // the code shape below shows only if the file is missing. The topic names the parts (model.parts)
  // and its labels, so a tapped name turns and zooms the model to it. Nothing turns by itself.
  brain(low) {
    return specimen(
      low,
      (root) => {
        const m = glossy(0xe8a3a3, { roughness: 0.55 });
        const left = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), m);
        left.scale.set(1.5, 1.1, 0.62);
        left.position.set(0, 0.25, 0.33);
        const right = left.clone();
        right.position.z = -0.33;
        const cb = new THREE.Mesh(new THREE.SphereGeometry(0.55, 32, 24), glossy(0xd98f93));
        cb.scale.set(1, 0.6, 1.4);
        cb.position.set(-0.95, -0.65, 0);
        const stem = rod(glossy(0xf0dcc0), 0.2).between(V(-0.35, -0.4, 0), V(-0.25, -1.6, 0));
        root.add(left, right, cb, stem);
      },
      { cerebrum: V(0.2, 1.1, 0.6), cerebellum: V(-1.1, -0.7, 0.5), medulla: V(-0.3, -1.3, 0.25) },
    );
  },
  // any other real object of ours (a flower, the digestive organs, a motor): its own model is the
  // picture, and a soft plum pebble only holds its place if the file is missing
  real(low) {
    return specimen(
      low,
      (root) => {
        const pebble = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), glossy(0xf7f1f5, { roughness: 0.6 }));
        pebble.scale.set(1.4, 1, 1);
        root.add(pebble);
      },
      {},
    );
  },
  eyeball(low) {
    return specimen(
      low,
      (root) => {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(1.2, 48, 32), glossy(0xfbf7f2));
        const iris = new THREE.Mesh(new THREE.CircleGeometry(0.5, 40), glossy(0x5b7fa6));
        iris.position.set(-1.19, 0, 0);
        iris.rotation.y = -Math.PI / 2;
        const nerve = rod(glossy(0xf1cf8a), 0.17).between(V(1.1, 0, 0), V(1.9, 0, 0));
        root.add(ball, iris, nerve);
      },
      { cornea: V(-1.3, 0, 0.3), iris: V(-1.2, 0.35, 0.2), lens: V(-0.8, -0.3, 0.3), retina: V(0.9, 0.5, 0.6) },
    );
  },

  // Lungs: two spongy lobes (the left one notched for the heart), trachea with cartilage rings,
  // bronchi and the domed diaphragm. Each breath (rate f a minute) the diaphragm flattens and
  // the lungs swell in proportion to the tidal volume; air beads flow in, then out.
  lungs(low) {
    const root = new THREE.Group(),
      swell = new THREE.Group();
    swell.position.y = 1.2; // the lungs swell from the hilum, so the apex rises a little
    root.add(swell);
    const tissue = lungMaterial(low);
    function lobe(side) {
      const sx = side; // -1 right lung (viewer's left), +1 left lung
      const C = V(1.15 * sx, -1.35, 0);
      const sdf = (p) => {
        let d = ellipsoid(p, V(1.15 * sx, -1.45, 0), V(1.08, 1.6, 1.0));
        d = smin(d, ellipsoid(p, V(1.0 * sx, -0.45, -0.05), V(0.78, 1.05, 0.78)), 0.6); // apex
        d = smin(d, ellipsoid(p, V(1.25 * sx, -2.45, 0.05), V(1.15, 0.55, 1.0)), 0.45); // base on the diaphragm
        if (sx > 0) d = Math.max(d, -ellipsoid(p, V(0.15, -2.0, 0.75), V(0.8, 0.85, 0.8))); // cardiac notch
        return d;
      };
      const m = new THREE.Mesh(sdfBody(sdf, C, low ? 90 : 160), tissue);
      m.castShadow = true;
      m.position.y = -1.2;
      swell.add(m);
    }
    lobe(-1);
    lobe(1);
    // airways: see-through so the air can be seen moving; cartilage rings round the trachea
    const airway = new THREE.MeshPhysicalMaterial({
      color: 0xf4dfe3,
      roughness: 0.25,
      clearcoat: 1,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    const ring = new THREE.MeshPhysicalMaterial({ color: 0xf3ece2, roughness: 0.35, clearcoat: 0.8 });
    const trachea = new THREE.CatmullRomCurve3([V(0, 3.3, 0.2), V(0, 2.4, 0.2), V(0, 1.45, 0.2)]);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(trachea, 30, 0.26, 20), airway));
    for (let y = 1.6; y < 3.25; y += 0.17) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.045, 8, 32), ring);
      r.rotation.x = Math.PI / 2;
      r.position.set(0, y, 0.2);
      r.castShadow = true;
      root.add(r);
    }
    const bronchus = (sx) =>
      new THREE.CatmullRomCurve3([
        V(0, 1.45, 0.2),
        V(0.35 * sx, 1.15, 0.2),
        V(0.8 * sx, 0.75, 0.15),
        V(1.05 * sx, 0.3, 0.1),
      ]);
    const bR = bronchus(-1),
      bL = bronchus(1);
    [bR, bL].forEach((c) => root.add(new THREE.Mesh(new THREE.TubeGeometry(c, 30, 0.17, 16), airway)));
    // the air's whole path, mouth side first: trachea, then each bronchus, then into the lung
    const path = (sx) =>
      new THREE.CatmullRomCurve3([
        V(0, 3.9, 0.2),
        V(0, 2.6, 0.2),
        V(0, 1.5, 0.2),
        V(0.4 * sx, 1.1, 0.2),
        V(0.85 * sx, 0.6, 0.15),
        V(1.15 * sx, -0.3, 0.3),
      ]);
    // diaphragm: a dome of muscle under the lungs with a paler central tendon
    const dome = new THREE.Group();
    const dm = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, Math.PI * 0.42),
      new THREE.MeshPhysicalMaterial({ color: 0xc0505a, roughness: 0.45, clearcoat: 0.6, side: THREE.DoubleSide }),
    );
    dm.scale.set(2.45, 1.0, 1.35);
    dm.castShadow = true;
    const tendon = new THREE.Mesh(
      new THREE.SphereGeometry(1.004, 48, 12, 0, Math.PI * 2, 0, Math.PI * 0.16),
      new THREE.MeshPhysicalMaterial({ color: 0xf0d9c8, roughness: 0.4, clearcoat: 0.7 }),
    );
    tendon.scale.copy(dm.scale);
    dome.add(dm, tendon);
    dome.position.y = -3.35;
    root.add(dome);
    let b = 0;
    return {
      root,
      fit: { y: -0.1, scale: 0.95, cam: 12 },
      tilt: [0.1, 0, 0],
      spin: "sway",
      parts: {
        trachea: V(0, 2.7, 0.5),
        bronchus: V(0.75, 0.85, 0.4),
        "right-lung": V(-1.9, -1.0, 0.6),
        "left-lung": V(2.0, -1.4, 0.5),
        diaphragm: V(0, -2.75, 1.4),
      },
      labels: [
        { text: "Trachea", part: "trachea", color: "#631654" },
        { text: "Bronchus", part: "bronchus", color: "#631654" },
        { text: "Right lung", part: "right-lung", color: "#CC3054" },
        { text: "Left lung", part: "left-lung", color: "#CC3054" },
        { text: "Diaphragm", part: "diaphragm", color: "#E96E24" },
      ],
      flows: [
        { curve: path(-1), color: 0x5fb8ff },
        { curve: path(1), color: 0x5fb8ff },
      ],
      // one breath: in (40 %), out (60 %); a bigger tidal volume swells the lungs further
      tick(t, inp) {
        const per = 60 / (inp.rate || 16),
          ph = (t % per) / per,
          amp = Math.min(1.2, (inp.volume || 400) / 600),
          nb =
            ph < 0.4 ? 0.5 - 0.5 * Math.cos((ph / 0.4) * Math.PI) : 0.5 + 0.5 * Math.cos(((ph - 0.4) / 0.6) * Math.PI),
          db = nb - b;
        b = nb;
        const k = 0.09 * amp * b;
        swell.scale.set(1 + k, 1 + k * 1.15, 1 + k);
        dome.position.y = -3.35 - 0.42 * amp * b;
        dome.scale.set(1, 1 - 0.35 * amp * b, 1);
        return { pulse: 0, speed: Math.min(3, Math.abs(db) * 60 * 2.2 + 0.05), dir: db >= 0 ? 1 : -1 };
      },
    };
  },

  // A cell through its 24-hour cycle (slider t, hours): it grows in G1, copies every chromosome
  // in S (the copies fade in alongside), grows on in G2, then in M the chromosomes condense,
  // line up on the spindle, are pulled apart and the cell pinches into two daughter cells.
  cell(low) {
    const root = new THREE.Group(),
      body = new THREE.Group();
    root.add(body);
    const rnd = rng(11);
    const glass = (color, opacity, extra = {}) =>
      new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.15,
        clearcoat: 1,
        clearcoatRoughness: 0.1,
        transparent: true,
        opacity,
        depthWrite: false,
        sheen: 0.6,
        sheenColor: new THREE.Color(0xffffff),
        ...extra,
      });
    const membrane = new THREE.Mesh(new THREE.SphereGeometry(1.6, 96, 64), glass(0xf3b6c8, low ? 0.3 : 0.34));
    membrane.renderOrder = 3; // see-through: no heavy shadow, the organelles cast their own
    body.add(membrane);
    const nucleus = new THREE.Mesh(new THREE.SphereGeometry(0.66, 64, 48), glass(0x8a4fb0, 0.38));
    nucleus.renderOrder = 2;
    body.add(nucleus);
    const nucleolus = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 24, 16),
      new THREE.MeshPhysicalMaterial({ color: 0x4a1d5e, roughness: 0.4, clearcoat: 0.6, transparent: true }),
    );
    nucleolus.position.set(0.2, 0.15, 0.1);
    body.add(nucleolus);
    // cytoplasm: mitochondria (orange capsules) and small vesicles drifting slowly
    const orgs = [];
    const mito = new THREE.MeshPhysicalMaterial({ color: 0x2fa86a, roughness: 0.35, clearcoat: 0.8 });
    const ves = new THREE.MeshPhysicalMaterial({ color: 0xf3a328, roughness: 0.3, clearcoat: 0.8 });
    for (let i = 0; i < (low ? 10 : 22); i++) {
      const isM = i % 2 === 0;
      const m = new THREE.Mesh(
        isM ? new THREE.CapsuleGeometry(0.06, 0.18, 6, 12) : new THREE.SphereGeometry(0.045 + rnd() * 0.03, 12, 10),
        isM ? mito : ves,
      );
      const dir = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(),
        r = 0.85 + rnd() * 0.55;
      m.userData = { home: dir.multiplyScalar(r), ph: rnd() * 6.3, spin: V(rnd(), rnd(), rnd()) };
      m.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      body.add(m);
      orgs.push(m);
    }
    // chromosomes: two pairs (magenta and amber), long and short
    const kinds = [
      { col: 0xcc3054, len: 0.42 },
      { col: 0xcc3054, len: 0.26 },
      { col: 0x7a2a8a, len: 0.42 },
      { col: 0x7a2a8a, len: 0.26 },
    ];
    const chrom = kinds.map((k, i) => {
      const mat = new THREE.MeshPhysicalMaterial({ color: k.col, roughness: 0.3, clearcoat: 0.9, transparent: true });
      // loose chromatin thread (interphase) and its copy made in S
      const pts = [];
      let p = V((rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.5);
      for (let j = 0; j < 9; j++) {
        pts.push(p.clone());
        p = p.add(V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.22));
        if (p.length() > 0.5) p.multiplyScalar(0.5 / p.length());
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const thread = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.022, 6), mat);
      const copy = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.022, 6), mat.clone());
      copy.position.set(0.035, 0.03, 0.02);
      body.add(thread, copy);
      // condensed form (mitosis): two sister chromatids joined at the centromere, an X
      const sis = [0, 1].map((s) => {
        const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, k.len, 6, 12), mat.clone());
        c.castShadow = true;
        body.add(c);
        return c;
      });
      return {
        thread,
        copy,
        sis,
        k,
        start: V((rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.4),
        plateY: -0.45 + i * 0.3,
      };
    });
    // spindle fibres from the two poles to each centromere
    const fiberMat = new THREE.LineBasicMaterial({ color: 0x631654, transparent: true, opacity: 0 });
    const fibers = chrom.flatMap(() =>
      [0, 1].map(() => {
        const g = new THREE.BufferGeometry().setFromPoints([V(0, 0, 0), V(0, 0, 0)]);
        const l = new THREE.Line(g, fiberMat);
        body.add(l);
        return l;
      }),
    );
    // the two daughter cells (shown as the parent pinches apart)
    const daughters = [-1, 1].map((sx) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(1.15, 64, 48), glass(0xf3b6c8, 0)));
      const n = new THREE.Mesh(new THREE.SphereGeometry(0.42, 40, 30), glass(0x8a4fb0, 0));
      g.add(n);
      g.userData.sx = sx;
      body.add(g);
      return g;
    });
    let shown = 4,
      mt = 0;
    const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    const seg = (x, a, b) => ease((x - a) / (b - a));
    const partPos = {};
    return {
      root,
      fit: { y: 0, scale: 1.25, cam: 11 },
      tilt: [0.15, 0, 0],
      spin: 60,
      parts: {
        membrane: () => partPos.membrane,
        nucleus: () => partPos.nucleus,
        chromosome: () => partPos.chromosome,
        spindle: () => partPos.spindle,
        mitochondrion: () => partPos.mito,
      },
      labels: [
        { text: "Cell membrane", part: "membrane", color: "#CC3054" },
        { text: "Nucleus", part: "nucleus", color: "#631654" },
        { text: "Chromosomes", part: "chromosome", color: "#CC3054" },
        { text: "Spindle", part: "spindle", color: "#631654" },
        { text: "Mitochondrion", part: "mitochondrion", color: "#2FA86A" },
      ],
      flows: [],
      tick(t, inp, dt) {
        const target = inp.time == null ? 4 : inp.time;
        shown += (target - shown) * Math.min(1, (dt || 0.016) * 3);
        const h = shown;
        // growth through G1 and G2; S copies the DNA (11 → 19 h)
        const grow = 0.86 + 0.14 * Math.min(1, h / 22);
        const copied = Math.min(1, Math.max(0, (h - 11) / 8));
        // mitosis plays on a 7-second loop while the slider is in M (23 h); at 24 h it rests divided
        let m = 0;
        if (h >= 22.5 && h < 23.5) {
          mt = (mt + (dt || 0.016) / 7) % 1.15;
          m = Math.min(1, mt);
        } else if (h >= 23.5) m = 1;
        else mt = 0;
        const condense = seg(m, 0, 0.18),
          align = seg(m, 0.15, 0.42),
          apart = seg(m, 0.45, 0.72),
          pinch = seg(m, 0.7, 0.95);
        body.scale.setScalar(grow);
        membrane.scale.set(1 + 0.35 * pinch, 1 - 0.12 * pinch, 1 - 0.12 * pinch);
        membrane.material.opacity = (low ? 0.3 : 0.34) * (1 - pinch);
        nucleus.material.opacity = 0.38 * (1 - condense);
        nucleolus.material.opacity = 1 - condense;
        nucleus.visible = nucleolus.visible = condense < 0.99;
        daughters.forEach((d) => {
          d.position.x = d.userData.sx * (0.35 + 0.65 * pinch);
          d.children[0].material.opacity = 0.34 * pinch;
          d.children[1].material.opacity = 0.38 * seg(m, 0.85, 1);
        });
        fiberMat.opacity = 0.55 * align * (1 - pinch);
        chrom.forEach((c, i) => {
          c.thread.material.opacity = 1 - condense;
          c.copy.material.opacity = copied * (1 - condense);
          c.thread.visible = c.copy.visible = condense < 0.99;
          c.copy.visible = c.copy.visible && copied > 0.01;
          const plate = V(0, c.plateY, 0.1);
          const centre = c.start.clone().lerp(plate, align);
          c.sis.forEach((s, j) => {
            const sx = j ? 1 : -1;
            // the two sisters cross as an X on the plate, are pulled to the poles, then loosen
            // into the daughter nuclei
            const loosen = seg(m, 0.85, 1);
            s.visible = condense > 0.01 && loosen < 0.99;
            s.material.opacity = condense * (1 - loosen);
            s.position.copy(centre).add(V(sx * (0.04 + 1.0 * apart), 0, 0));
            s.rotation.set(0, 0, Math.PI / 2 + sx * (0.55 - 0.35 * apart));
            s.scale.setScalar((0.6 + 0.4 * condense) * 0.85);
            const f = fibers[i * 2 + j];
            const pole = V(sx * 1.45, 0, 0.1);
            f.geometry.setFromPoints([pole, s.position]);
            f.visible = s.visible;
          });
        });
        orgs.forEach((o, k) => {
          const u = o.userData;
          const wob = Math.sin(t * 0.6 + u.ph) * 0.06;
          o.position.copy(u.home).multiplyScalar(1 + wob);
          o.position.x *= 1 + 0.3 * pinch;
          o.rotation.x += 0.003 * u.spin.x;
          o.rotation.y += 0.004 * u.spin.y;
          if (k === 0) partPos.mito = o.position.clone().multiplyScalar(grow);
        });
        partPos.membrane = pinch < 0.5 ? V(0, 1.6, 0.4).multiplyScalar(grow) : V(-0.9, 1.2, 0.4).multiplyScalar(grow);
        partPos.nucleus =
          condense < 0.5
            ? V(0.0, -0.45, 0.55).multiplyScalar(grow)
            : m > 0.9
              ? daughters[1].position
                  .clone()
                  .add(V(0, -0.35, 0.45))
                  .multiplyScalar(grow)
              : null;
        partPos.chromosome =
          m > 0.85
            ? null
            : copied > 0.05 || condense > 0.05
              ? chrom[0].sis[0].position
                  .clone()
                  .add(V(0, 0.25, 0.1))
                  .multiplyScalar(grow)
              : V(-0.25, 0.3, 0.45).multiplyScalar(grow);
        partPos.spindle = align > 0.5 && pinch < 0.5 ? V(1.1, 0.55, 0.1).multiplyScalar(grow) : null;
        return { pulse: 0, speed: 0 };
      },
    };
  },
  // VSEPR shapes: bond pairs and lone pairs push apart; the molecule glides from one shape to the next
  molecule(low) {
    const root = new THREE.Group(),
      mol = new THREE.Group();
    root.add(mol);
    const centre = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 64, 48),
      new THREE.MeshPhysicalMaterial({ color: 0x7a2266, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15 }),
    );
    centre.castShadow = true;
    mol.add(centre);
    const LEN = 1.75;
    const up = V(0, 1, 0);
    const atomMat = new THREE.MeshPhysicalMaterial({
      color: 0xf3a328,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.15,
      sheen: 0.4,
      sheenColor: new THREE.Color(0xfff1c9),
    });
    const bondMat = new THREE.MeshPhysicalMaterial({
      color: 0x8a7d8c,
      roughness: 0.35,
      metalness: 0.3,
      clearcoat: 0.6,
    });
    const bondGeo = new THREE.CylinderGeometry(0.1, 0.1, 1, 20);
    bondGeo.translate(0, 0.5, 0);
    const bonds = [0, 1, 2, 3].map(() => {
      const g = new THREE.Group();
      const stick = new THREE.Mesh(bondGeo, bondMat);
      stick.scale.y = LEN;
      stick.castShadow = true;
      const atom = new THREE.Mesh(new THREE.SphereGeometry(0.4, 48, 36), atomMat);
      atom.position.y = LEN;
      atom.castShadow = true;
      g.add(stick, atom);
      mol.add(g);
      return { g, atom, dir: V(1, 0, 0), s: 0 };
    });
    const lobeMat = new THREE.MeshPhysicalMaterial({
      color: 0xf29ab4,
      roughness: 0.2,
      clearcoat: 1,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      sheen: 0.8,
      sheenColor: new THREE.Color(0xffffff),
    });
    const dotMat = new THREE.MeshPhysicalMaterial({ color: 0xcc3054, roughness: 0.3, clearcoat: 1 });
    const lps = [0, 1].map(() => {
      const g = new THREE.Group();
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), lobeMat);
      lobe.scale.set(0.38, 0.66, 0.38);
      lobe.position.y = 0.95;
      lobe.renderOrder = 2;
      g.add(lobe);
      [-1, 1].forEach((sx) => {
        const d = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), dotMat);
        d.position.set(sx * 0.12, 1.05, 0);
        g.add(d);
      });
      mol.add(g);
      return { g, dir: V(0, 1, 0), s: 0 };
    });
    // the bond angle: a dotted amber arc between the first two bonds
    const arcDots = [];
    const arcMat = new THREE.MeshBasicMaterial({ color: 0xe96e24 });
    for (let i = 0; i < 16; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), arcMat);
      mol.add(d);
      arcDots.push(d);
    }
    // the frame the camera fits to: every shape stays inside it
    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.9, 4.1, 1), new THREE.MeshBasicMaterial());
    frame.visible = false;
    root.add(frame);

    const rad = (d) => (d * Math.PI) / 180;
    const polar = (th, az) => V(Math.sin(th) * Math.cos(az), Math.cos(th), Math.sin(th) * Math.sin(az));
    // bond-bond angle a for three bonds round an axis: cos a = 1 − 1.5 sin² θ
    const thFor3 = (a) => Math.PI - Math.asin(Math.sqrt((1 - Math.cos(rad(a))) / 1.5));
    const SHAPES = {
      "2,0": { b: [V(1, 0, 0), V(-1, 0, 0)], l: [] },
      "3,0": { b: [polar(rad(120), rad(90)), polar(rad(120), rad(-90)), up.clone()], l: [] },
      "2,1": { b: [polar(rad(119.5), rad(90)), polar(rad(119.5), rad(-90))], l: [up.clone()] },
      "4,0": {
        b: [polar(thFor3(109.5), rad(30)), polar(thFor3(109.5), rad(150)), polar(thFor3(109.5), rad(270)), up.clone()],
        l: [],
      },
      "3,1": {
        b: [polar(thFor3(107), rad(30)), polar(thFor3(107), rad(150)), polar(thFor3(107), rad(270))],
        l: [up.clone()],
      },
      "2,2": {
        b: [polar(rad(180 - 52.25), rad(90)), polar(rad(180 - 52.25), rad(-90))],
        l: [polar(rad(56), 0), polar(rad(56), Math.PI)],
      },
      "4,1": {
        b: [
          polar(rad(90), rad(90 + 51)),
          polar(rad(90), rad(-90 - 51)),
          polar(rad(4), Math.PI),
          polar(rad(176), Math.PI),
        ],
        l: [V(1, 0, 0)],
      },
      "3,2": {
        b: [polar(rad(2.5), Math.PI), polar(rad(90), Math.PI), polar(rad(177.5), Math.PI)],
        l: [polar(rad(90), rad(60)), polar(rad(90), rad(-60))],
      },
      "4,2": { b: [V(1, 0, 0), V(0, 0, 1), V(-1, 0, 0), V(0, 0, -1)], l: [V(0, 1, 0), V(0, -1, 0)] },
    };
    let last = "";
    const q = new THREE.Quaternion();
    const place = (o) => {
      o.g.quaternion.copy(q.setFromUnitVectors(up, o.dir));
      o.g.scale.setScalar(Math.max(0.001, o.s));
      o.g.visible = o.s > 0.01;
    };
    const partPos = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.32, 0, 0],
      spin: 40,
      parts: {
        centre: () => partPos.centre,
        atom: () => partPos.atom,
        lone: () => partPos.lone,
        angle: () => partPos.angle,
      },
      labels: [
        { text: "Central atom", part: "centre", color: "#631654" },
        { text: "Bonded atom", part: "atom", color: "#E96E24" },
        { text: "Lone pair", part: "lone", color: "#CC3054" },
        { text: "Bond angle", part: "angle", color: "#E96E24" },
      ],
      flows: [],
      tick(t, inp, dt) {
        const bp = Math.round(Math.max(2, Math.min(4, inp.bonds == null ? 2 : inp.bonds))),
          lp = Math.round(Math.max(0, Math.min(2, inp.lone == null ? 0 : inp.lone))),
          key = bp + "," + lp,
          sh = SHAPES[key] || SHAPES["2,0"],
          k = Math.min(1, (dt || 0.016) * 4);
        if (key !== last) last = key;
        bonds.forEach((b, i) => {
          const to = sh.b[i];
          if (to) b.dir.lerp(to, k).normalize();
          b.s += ((to ? 1 : 0) - b.s) * k;
          place(b);
        });
        lps.forEach((l, i) => {
          const to = sh.l[i];
          if (to) l.dir.lerp(to, k).normalize();
          l.s += ((to ? 1 : 0) - l.s) * k;
          place(l);
        });
        // a lone pair's lobe breathes gently: the electrons are never still
        lps.forEach((l, i) => (l.g.children[0].scale.y = 0.66 + 0.04 * Math.sin(t * 2 + i * 1.7)));
        const a = bonds[0].dir,
          b = bonds[1].dir,
          ang = a.angleTo(b),
          ax = V(0, 0, 0).crossVectors(a, b);
        if (ax.lengthSq() < 1e-6) ax.set(0, 0, 1);
        ax.normalize();
        arcDots.forEach((d, i) => {
          d.position
            .copy(a)
            .applyAxisAngle(ax, (ang * (i + 0.5)) / arcDots.length)
            .multiplyScalar(0.9);
          d.visible = bonds[1].s > 0.5;
        });
        partPos.centre = V(0, -0.6, 0.3);
        partPos.atom = bonds[0].dir.clone().multiplyScalar(LEN + 0.42);
        partPos.lone = lps[0].s > 0.5 ? lps[0].dir.clone().multiplyScalar(1.55) : null;
        partPos.angle = a
          .clone()
          .applyAxisAngle(ax, ang / 2)
          .multiplyScalar(1.0);
        return { pulse: 0, speed: 0 };
      },
    };
  },
  // Bohr model: protons and neutrons in the nucleus, electrons orbiting in K, L, M, N shells
  atom(low) {
    const root = new THREE.Group(),
      atom = new THREE.Group();
    root.add(atom);
    const RADII = [1.0, 1.55, 2.1, 2.65];
    // neutrons in the most common isotope of H … Ca (¹H, ⁴He, ⁷Li, ⁹Be, ¹¹B, ¹²C … ⁴⁰Ar, ³⁹K, ⁴⁰Ca)
    const NEUTRONS = [0, 2, 4, 5, 6, 6, 7, 8, 10, 10, 12, 12, 14, 14, 16, 16, 18, 22, 20, 20];
    const frame = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.9, 5.0), new THREE.MeshBasicMaterial());
    frame.visible = false;
    root.add(frame);
    // nucleus: up to 20 protons and 20 neutrons, packed in a ball
    const nuc = new THREE.Group();
    atom.add(nuc);
    const pMat = new THREE.MeshPhysicalMaterial({ color: 0xcc3054, roughness: 0.3, clearcoat: 1 });
    const nMat = new THREE.MeshPhysicalMaterial({ color: 0xcdbfca, roughness: 0.35, clearcoat: 0.8 });
    const nGeo = new THREE.SphereGeometry(0.14, 20, 14);
    const nucleons = [];
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(nGeo, pMat);
      m.castShadow = true;
      nuc.add(m);
      nucleons.push(m);
    }
    // the shells: thin rings, the outer (valence) one glows orange
    const shells = RADII.map((r) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, 0.014, 8, 160),
        new THREE.MeshBasicMaterial({ color: 0x631654, transparent: true, opacity: 0 }),
      );
      ring.rotation.x = Math.PI / 2;
      atom.add(ring);
      return ring;
    });
    // electrons, each with a soft glow
    const glowTex = canvasTex(64, 64, (g) => {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, "rgba(243,163,40,.5)");
      r.addColorStop(1, "rgba(243,163,40,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
    });
    const eMat = new THREE.MeshPhysicalMaterial({
      color: 0xf3a328,
      emissive: 0xe96e24,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      clearcoat: 1,
    });
    const eGeo = new THREE.SphereGeometry(0.12, 20, 14);
    const electrons = [];
    const CAP = [2, 8, 8, 2];
    CAP.forEach((n, s) => {
      for (let i = 0; i < n; i++) {
        const e = new THREE.Mesh(eGeo, eMat);
        if (!low) {
          const sp = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: glowTex,
              transparent: true,
              depthWrite: false,
            }),
          );
          sp.scale.setScalar(0.55);
          e.add(sp);
        }
        e.userData = { s, i, k: 0 };
        atom.add(e);
        electrons.push(e);
      }
    });
    let lastZ = 0,
      scale = 1.4;
    const ang = [0, 0, 0, 0];
    const partPos = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.42, 0, 0.08],
      spin: 50,
      parts: {
        nucleus: () => partPos.nucleus,
        shell: () => partPos.shell,
        valence: () => partPos.valence,
      },
      labels: [
        { text: "Nucleus", part: "nucleus", color: "#CC3054" },
        { text: "Electron shell", part: "shell", color: "#631654" },
        { text: "Valence electron", part: "valence", color: "#E96E24" },
      ],
      flows: [],
      tick(t, inp, dt) {
        dt = dt || 0;
        const Z = Math.round(Math.max(1, Math.min(20, inp.z == null ? 1 : inp.z)));
        const fill = [
          Math.min(Z, 2),
          Math.min(Math.max(Z - 2, 0), 8),
          Math.min(Math.max(Z - 10, 0), 8),
          Math.max(Z - 18, 0),
        ];
        const outer = fill.reduce((o, n, i) => (n ? i : o), 0);
        if (Z !== lastZ) {
          // rebuild the nucleus: Z protons and the neutrons of the commonest isotope
          const N = NEUTRONS[Z - 1],
            n = Z + N,
            R = 0.14 * 1.2 * Math.cbrt(n);
          nucleons.forEach((m, i) => {
            m.visible = i < n;
            if (i >= n) return;
            const y = n === 1 ? 0 : 1 - (2 * (i + 0.5)) / n,
              rr = Math.sqrt(1 - y * y),
              a = i * 2.39996,
              depth = n === 1 ? 0 : R * (0.55 + (0.45 * ((i * 7) % 5)) / 4);
            m.position.set(Math.cos(a) * rr * depth, y * depth, Math.sin(a) * rr * depth);
            m.material = i < 2 * Math.min(Z, N) ? (i % 2 ? nMat : pMat) : Z > N ? pMat : nMat;
          });
          lastZ = Z;
        }
        nuc.rotation.y += dt * 0.25;
        nuc.scale.setScalar(1 + 0.015 * Math.sin(t * 3));
        // the atom zooms so its outer shell fills the stage
        const want = Math.min(1.9, 2.55 / (RADII[outer] + 0.12));
        scale += (want - scale) * Math.min(1, dt * 3);
        atom.scale.setScalar(scale);
        shells.forEach((ring, s) => {
          const on = fill[s] > 0 ? 1 : 0;
          ring.material.color.setHex(s === outer ? 0xe96e24 : 0x631654);
          ring.material.opacity += ((on ? (s === outer ? 0.8 : 0.4) : 0) - ring.material.opacity) * Math.min(1, dt * 4);
          // inner electrons go round faster (Bohr: v ∝ 1/n)
          ang[s] += dt * (1.3 / (s + 1));
        });
        electrons.forEach((e) => {
          const u = e.userData,
            n = fill[u.s],
            on = u.i < n ? 1 : 0;
          u.k += (on - u.k) * Math.min(1, dt * 5);
          e.visible = u.k > 0.02;
          e.scale.setScalar(Math.max(0.001, u.k));
          const a = ang[u.s] + (u.i / Math.max(1, n)) * Math.PI * 2;
          e.position.set(Math.cos(a) * RADII[u.s], 0, Math.sin(a) * RADII[u.s]);
        });
        partPos.nucleus = V(0, 0.5, 0).multiplyScalar(scale);
        partPos.shell =
          outer > 0 ? V(-RADII[outer - 1] * 0.72, 0, RADII[outer - 1] * 0.72).multiplyScalar(scale) : null;
        const ve = electrons.find((e) => e.userData.s === outer && e.userData.i === 0);
        partPos.valence = ve
          ? ve.position
              .clone()
              .add(V(0, 0.28, 0))
              .multiplyScalar(scale)
          : null;
        return { pulse: 0, speed: 0 };
      },
    };
  },
  // a simple pendulum on a lab stand: it swings with the real period T = 2π√(L/g)
  pendulum(low) {
    const root = new THREE.Group();
    const steel = new THREE.MeshPhysicalMaterial({ color: 0xc9c4ce, metalness: 0.85, roughness: 0.28, clearcoat: 0.5 });
    const plum = new THREE.MeshPhysicalMaterial({ color: 0x3d0e37, roughness: 0.4, clearcoat: 0.8 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.2, 1.4), plum);
    base.position.set(-0.4, -2.35, 0);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 4.7, 24), steel);
    pole.position.set(-1.6, 0, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 20), steel);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(-0.7, 2.25, 0);
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), plum);
    clamp.position.set(-1.6, 2.25, 0);
    const pivot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 20, 14), steel);
    pivot.position.set(0.2, 2.25, 0);
    [base, pole, arm, clamp, pivot].forEach((m) => {
      m.castShadow = true;
      root.add(m);
    });
    const swing = new THREE.Group();
    swing.position.copy(pivot.position);
    root.add(swing);
    const string = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 1, 8),
      new THREE.MeshStandardMaterial({ color: 0x631654 }),
    );
    string.geometry.translate(0, -0.5, 0);
    const bob = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 36),
      new THREE.MeshPhysicalMaterial({ color: 0xd8a03c, metalness: 0.9, roughness: 0.22, clearcoat: 1 }),
    );
    bob.castShadow = true;
    swing.add(string, bob);
    // the path of the swing (faint amber dots) and the mean position (a dashed plum line)
    const AMP = 0.36;
    const pathDots = [],
      meanDots = [];
    const pathMat = new THREE.MeshBasicMaterial({ color: 0xf3a328, transparent: true, opacity: 0.7 });
    const meanMat = new THREE.MeshBasicMaterial({ color: 0x631654, transparent: true, opacity: 0.45 });
    for (let i = 0; i < 17; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), pathMat);
      root.add(d);
      pathDots.push(d);
    }
    for (let i = 0; i < 14; i++) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.02), meanMat);
      root.add(d);
      meanDots.push(d);
    }
    let lv = 2,
      br = 0.3,
      phase = 0;
    const partPos = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.1, 0, 0],
      spin: "sway",
      parts: {
        pivot: pivot.position.clone().add(V(0.6, 0.3, 0.3)),
        string: () => partPos.string,
        bob: () => partPos.bob,
        mean: () => partPos.mean,
      },
      labels: [
        { text: "Pivot", part: "pivot", color: "#631654" },
        { text: "String", part: "string", color: "#631654" },
        { text: "Bob", part: "bob", color: "#E96E24" },
        { text: "Mean position", part: "mean", color: "#CC3054" },
      ],
      flows: [],
      tick(t, inp, dt) {
        dt = dt || 0;
        const L = Math.max(0.25, Math.min(4, inp.length == null ? 1 : inp.length)),
          m = Math.max(0.1, Math.min(1, inp.mass == null ? 0.2 : inp.mass)),
          T = 2 * Math.PI * Math.sqrt(L / 9.8);
        // the string is not to scale (0.25 m to 4 m fits one stand), the period is real
        const wantL = 1.15 + 2.65 * Math.pow((L - 0.25) / 3.75, 0.75),
          wantR = 0.15 + 0.17 * Math.cbrt(m),
          k = Math.min(1, dt * 4);
        lv += (wantL - lv) * k;
        br += (wantR - br) * k;
        phase += (dt * 2 * Math.PI) / T;
        const th = AMP * Math.sin(phase);
        swing.rotation.z = th;
        string.scale.y = lv - br;
        bob.scale.setScalar(br);
        bob.position.y = -lv;
        pathDots.forEach((d, i) => {
          const a = -AMP + (2 * AMP * i) / (pathDots.length - 1);
          d.position.set(pivot.position.x + Math.sin(a) * lv, pivot.position.y - Math.cos(a) * lv, -0.02);
        });
        meanDots.forEach((d, i) => {
          d.position.set(pivot.position.x, pivot.position.y - 0.25 - (i * (lv + br + 0.1)) / meanDots.length, -0.05);
        });
        const bobAt = V(Math.sin(th) * lv, -Math.cos(th) * lv, 0).add(pivot.position);
        partPos.bob = bobAt.clone().add(V(br + 0.85, -0.05, 0.4));
        partPos.string =
          lv > 1.4 ? V(Math.sin(th) * lv * 0.45 - 0.6, -Math.cos(th) * lv * 0.45, 0.3).add(pivot.position) : null;
        partPos.mean = lv > 1.9 ? V(pivot.position.x + 0.75, pivot.position.y - lv * 0.55, 0.4) : null;
        return { pulse: 0, speed: 0 };
      },
    };
  },

  // ---------- chapter kits (2026-12-07): Class 10 first, reused by Classes 9, 11 and 12 ----------

  // Convex lens on an optical bench (Light; Ray optics). Inputs: object distance u and focal
  // length f, in cm. The object is a candle; rays from its flame (parallel → through F, through
  // the optical centre, through F → parallel) meet at the image, real and inverted beyond F,
  // virtual and upright inside F. Light beads run along two rays.
  lens(low) {
    const root = new THREE.Group(),
      S = 0.07; // world units per cm
    bounds(root, V(-4.7, -2.35, -0.9), V(4.7, 2.0, 0.9));
    const plum = glossy(0x3d0e37),
      steel = glossy(0xc9c4ce, { metalness: 0.8, roughness: 0.3 });
    const rail = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.14, 0.6), plum);
    rail.position.y = -2.25;
    const axis = rod(new THREE.MeshBasicMaterial({ color: 0x631654, transparent: true, opacity: 0.35 }), 0.012);
    axis.between(V(-4.6, 0, 0), V(4.6, 0, 0));
    const lensMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 32),
      new THREE.MeshPhysicalMaterial({
        color: 0xbfe3f5,
        transparent: true,
        opacity: 0.5,
        roughness: 0.05,
        clearcoat: 1,
        depthWrite: false,
      }),
    );
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.05, 12, 64), plum);
    rim.rotation.y = Math.PI / 2;
    const post = rod(steel, 0.05).between(V(0, -1.55, 0), V(0, -2.2, 0));
    root.add(rail, axis, lensMesh, rim, post);
    // the candle: wax, wick and a glowing flame; its top (y = 1) is the tip of the object
    const candle = () => {
      const g = new THREE.Group();
      const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.78, 24), glossy(0xfff4e0));
      wax.position.y = 0.39;
      const flame = new THREE.Mesh(
        new THREE.SphereGeometry(1, 20, 14),
        new THREE.MeshStandardMaterial({ color: 0xffc04d, emissive: 0xf3a328, emissiveIntensity: 1.2 }),
      );
      flame.scale.set(0.07, 0.12, 0.07);
      flame.position.y = 0.88;
      g.add(wax, flame);
      g.traverse((m) => m.isMesh && (m.castShadow = true));
      return g;
    };
    const obj = candle(),
      img = candle();
    img.traverse((m) => {
      if (m.isMesh) {
        m.material = m.material.clone();
        m.material.transparent = true;
      }
    });
    const objPost = rod(steel, 0.04),
      imgPost = rod(steel, 0.04);
    root.add(obj, img, objPost, imgPost);
    const dot = (c, r) =>
      new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: c }));
    const F = [dot(0xe96e24, 0.07), dot(0xe96e24, 0.07)],
      F2 = [dot(0x631654, 0.05), dot(0x631654, 0.05)];
    root.add(...F, ...F2);
    const rayMat = new THREE.MeshBasicMaterial({ color: 0xf3a328 }),
      ghostMat = new THREE.MeshBasicMaterial({ color: 0xf3a328, transparent: true, opacity: 0.35 });
    const rays = [0, 1, 2, 3, 4, 5, 6].map(() => rod(rayMat, 0.022)),
      ghosts = [0, 1].map(() => rod(ghostMat, 0.014));
    root.add(...rays, ...ghosts);
    const p1 = new Path3(),
      p2 = new Path3();
    // from a through b, on until the edge of the bench's frame
    const out = (a, b) => {
      const d = V(0, 0, 0).subVectors(b, a);
      let k = Infinity;
      if (d.x > 1e-6) k = Math.min(k, (4.6 - a.x) / d.x);
      if (d.y > 1e-6) k = Math.min(k, (1.9 - a.y) / d.y);
      if (d.y < -1e-6) k = Math.min(k, (-2.1 - a.y) / d.y);
      return a.clone().addScaledVector(d, Math.max(0, k));
    };
    let su = 30,
      sf = 10;
    const where = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.12, 0, 0],
      spin: "sway",
      sway: 0.12,
      parts: {
        lens: V(0, 1.75, 0),
        object: () => where.obj,
        image: () => where.img,
        focus: () => where.f,
      },
      labels: [
        { text: "Object", part: "object", color: "#E96E24" },
        { text: "Convex lens", part: "lens", color: "#631654" },
        { text: "Principal focus", part: "focus", color: "#E96E24" },
        { text: "Image", part: "image", color: "#CC3054" },
      ],
      flows: [
        { curve: p1, color: 0xffc04d },
        { curve: p2, color: 0xffc04d },
      ],
      tick(t, inp, dt) {
        const k = Math.min(1, (dt || 0) * 5);
        su += ((inp.u || 30) - su) * k;
        sf += ((inp.f || 10) - sf) * k;
        const u = su,
          f = sf,
          x0 = -u * S,
          fx = f * S;
        lensMesh.scale.set(0.08 + 1.6 / f, 1.48, 1.48);
        F[0].position.set(-fx, 0, 0);
        F[1].position.set(fx, 0, 0);
        F2[0].position.set(-2 * fx, 0, 0);
        F2[1].position.set(2 * fx, 0, 0);
        F2.forEach((m) => (m.visible = 2 * fx < 4.6));
        obj.position.set(x0, 0, 0);
        objPost.between(V(x0, 0, 0), V(x0, -2.2, 0));
        const tip = V(x0, 1, 0),
          hit = V(0, 1, 0),
          o = V(0, 0, 0);
        rays.forEach((r) => (r.visible = false));
        ghosts.forEach((r) => (r.visible = false));
        let n = 0;
        const seg = (a, b) => rays[n++].between(a, b);
        const near = Math.abs(u - f) < 0.6,
          v = near ? Infinity : (u * f) / (u - f),
          m = near ? 0 : v / u; // v < 0: a virtual image on the object's side
        // ray 1: parallel to the axis, then through F
        const r1 = out(hit, V(fx, 0, 0));
        seg(tip, hit);
        seg(hit, r1);
        p1.pts = [tip, hit, r1];
        // ray 2: through the optical centre, straight on
        const r2 = out(o, V(-x0, -1, 0));
        seg(tip, r2);
        p2.pts = [tip, r2];
        img.visible = imgPost.visible = false;
        where.img = null;
        if (!near && v > 0) {
          // ray 3: through F on the object's side, then parallel
          const low3 = V(0, -m, 0);
          if (m < 2.1) {
            seg(tip, low3);
            seg(low3, out(low3, V(1, -m, 0)));
          }
          const ix = v * S;
          if (ix < 4.6 && m < 2.05) {
            img.visible = imgPost.visible = true;
            img.position.set(ix, 0, 0);
            img.rotation.z = Math.PI;
            img.scale.setScalar(m);
            img.traverse((q) => q.isMesh && (q.material.opacity = 0.92));
            imgPost.between(V(ix, -m, 0), V(ix, -2.2, 0));
            where.img = V(ix + 0.75, -m * 0.55, 1.2);
          }
        } else if (!near && v < 0) {
          // a virtual image: the rays spread out, their dashed backward lines meet behind the object
          const ix = v * S,
            vt = V(ix, -m, 0);
          if (ix > -4.6 && -m < 1.95) {
            img.visible = true;
            img.position.set(ix, 0, 0);
            img.rotation.z = 0;
            img.scale.setScalar(-m);
            img.traverse((q) => q.isMesh && (q.material.opacity = 0.38));
            ghosts[0].between(hit, vt);
            ghosts[1].between(tip, vt);
            where.img = V(ix - 0.7, -m * 0.6, 1.2);
          }
        }
        where.obj = V(x0 + 0.1, 1.45, 1.2); // forward, so the pill is never taken for a far side
        where.f = fx < 4.2 ? V(fx, -0.4, 0.3) : null;
        return { pulse: 0.4, speed: 1 };
      },
    };
  },

  // A short-sighted eye corrected by a concave lens (Human eye). Input: P, the power of the lens in
  // dioptres (negative). A cut-away eyeball (cornea, iris, eye lens, retina, optic nerve) with
  // parallel light that the concave lens spreads just enough to focus on the retina.
  eye(low) {
    const root = new THREE.Group();
    bounds(root, V(-3.7, -1.4, -1.4), V(2.9, 1.4, 1.4));
    const C = V(0.6, 0, 0),
      R = 1.3;
    // sclera with a wedge cut away towards the class, lined with the pink retina
    const wedge = [Math.PI * 0.8, Math.PI * 1.4];
    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(R, 64, 40, wedge[0], wedge[1]),
      new THREE.MeshPhysicalMaterial({ color: 0xfbf7f2, roughness: 0.45, clearcoat: 0.6 }),
    );
    const retina = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.96, 64, 40, wedge[0], wedge[1]),
      new THREE.MeshStandardMaterial({ color: 0xd9667a, roughness: 0.7, side: THREE.BackSide }),
    );
    sclera.position.copy(C);
    retina.position.copy(C);
    sclera.castShadow = true;
    const cornea = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 40, 20, 0, Math.PI * 2, 0, 0.95),
      new THREE.MeshPhysicalMaterial({
        color: 0xd6eef9,
        transparent: true,
        opacity: 0.45,
        clearcoat: 1,
        roughness: 0.05,
        depthWrite: false,
      }),
    );
    cornea.rotation.z = Math.PI / 2;
    cornea.position.set(-0.22, 0, 0);
    const iris = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.55, 48),
      new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.6, side: THREE.DoubleSide }),
    );
    iris.rotation.y = Math.PI / 2;
    iris.position.set(-0.5, 0, 0);
    const eyeLens = new THREE.Mesh(
      new THREE.SphereGeometry(1, 40, 24),
      new THREE.MeshPhysicalMaterial({ color: 0xf4ecd0, transparent: true, opacity: 0.75, clearcoat: 1 }),
    );
    eyeLens.scale.set(0.22, 0.48, 0.48);
    eyeLens.position.set(-0.3, 0, 0);
    const nerve = rod(glossy(0xf1cf8a), 0.17).between(V(1.85, -0.05, 0), V(2.8, -0.35, 0));
    root.add(sclera, retina, cornea, iris, eyeLens, nerve);
    // the spectacle lens: thin in the middle, thick at the rim (rebuilt as its power changes)
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xbfe3f5,
      transparent: true,
      opacity: 0.55,
      roughness: 0.05,
      clearcoat: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const spec = new THREE.Mesh(new THREE.BufferGeometry(), glass);
    spec.rotation.z = Math.PI / 2;
    spec.position.x = -2.0;
    const frameRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.045, 10, 64), glossy(0x3d0e37));
    frameRing.rotation.y = Math.PI / 2;
    frameRing.position.x = -2.0;
    root.add(spec, frameRing);
    let builtP = null;
    const buildSpec = (p) => {
      const c = 0.035,
        e = c + 0.07 * Math.abs(p);
      spec.geometry.dispose();
      spec.geometry = new THREE.LatheGeometry(
        [
          V(0.001, -c, 0),
          V(0.5, -(c + (e - c) * 0.3), 0),
          V(0.92, -e, 0),
          V(0.92, e, 0),
          V(0.5, c + (e - c) * 0.3, 0),
          V(0.001, c, 0),
        ],
        48,
      );
      builtP = p;
    };
    const rayMat = new THREE.MeshBasicMaterial({ color: 0xf3a328 });
    const ys = [0.42, 0, -0.42];
    const rays = ys.map(() => [0, 1, 2].map(() => rod(rayMat, 0.02)));
    rays.flat().forEach((r) => root.add(r));
    const paths = ys.map(() => new Path3());
    const focus = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x2fa86a }),
    );
    focus.position.set(C.x + R * 0.94, 0, 0);
    root.add(focus);
    let sp = -1;
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.1, 0.3, 0],
      spin: "sway",
      sway: 0.3,
      parts: {
        cornea: V(-0.75, 0.75, 0.2),
        lens: V(-0.3, -0.75, 0.3),
        retina: V(1.5, 1.05, 0.7),
        nerve: V(2.45, -0.75, 0.4),
        glasses: V(-2.0, 1.2, 0),
      },
      labels: [
        { text: "Concave lens", part: "glasses", color: "#631654" },
        { text: "Cornea", part: "cornea", color: "#4D6FD0" },
        { text: "Eye lens", part: "lens", color: "#E96E24" },
        { text: "Retina", part: "retina", color: "#CC3054" },
        { text: "Optic nerve", part: "nerve", color: "#9A6A1E" },
      ],
      flows: paths.map((c) => ({ curve: c, color: 0xffc04d })),
      tick(t, inp, dt) {
        sp += ((inp.power == null ? -1 : inp.power) - sp) * Math.min(1, (dt || 0) * 5);
        if (builtP === null || Math.abs(sp - builtP) > 0.02) buildSpec(sp);
        const spread = 1 + 0.18 * Math.abs(sp);
        ys.forEach((y, i) => {
          const a = V(-3.6, y, 0),
            b = V(-2.0, y, 0),
            c = V(-0.3, Math.max(-0.46, Math.min(0.46, y * spread)), 0),
            d = focus.position.clone();
          rays[i][0].between(a, b);
          rays[i][1].between(b, c);
          rays[i][2].between(c, d);
          paths[i].pts = [a, b, c, d];
        });
        return { pulse: 0.4, speed: 1 };
      },
    };
  },

  // The magnetic field of a straight wire carrying a current (Magnetic effects of current).
  // Inputs: current I (A) and the compass's distance r (cm). Field lines are circles round the
  // wire, brighter where the field is strong; magenta beads run round them (anticlockwise seen
  // from above, for a current going up: the right-hand thumb rule) faster for a bigger current.
  fieldwire(low) {
    const root = new THREE.Group();
    bounds(root, V(-2.4, -1.35, -1.75), V(2.4, 1.75, 1.75));
    const card = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 0.06, 3.4),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.6, clearcoat: 0.3 }),
    );
    card.receiveShadow = true;
    const copper = new THREE.MeshPhysicalMaterial({ color: 0xd08a4a, metalness: 0.9, roughness: 0.25, clearcoat: 0.6 });
    const wire = rod(copper, 0.07).between(V(0, -1.3, 0), V(0, 1.45, 0));
    wire.castShadow = true;
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 24), glossy(0xf3a328));
    arrow.position.y = 1.55;
    root.add(card, wire, arrow);
    const RAD = [0.45, 0.85, 1.3, 1.8];
    const ringMats = RAD.map(() => new THREE.MeshBasicMaterial({ color: 0xcc3054, transparent: true, opacity: 0.5 }));
    RAD.forEach((r, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.018, 8, 96), ringMats[i]);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.04;
      root.add(ring);
    });
    // anticlockwise from above: angle a goes from +x towards −z
    const circle = (r) =>
      new THREE.CatmullRomCurve3(
        Array.from({ length: 32 }, (_, i) => {
          const a = (i / 32) * Math.PI * 2;
          return V(r * Math.cos(a), 0.06, -r * Math.sin(a));
        }),
        true,
      );
    // the compass on the card, and a bright ring through it
    const compass = new THREE.Group();
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 32), glossy(0xffffff));
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 8, 40), glossy(0x3d0e37));
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = 0.035;
    const needle = new THREE.Group();
    const north = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.19, 12), glossy(0xcc3054));
    north.rotation.z = -Math.PI / 2;
    north.position.x = 0.095;
    const south = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.19, 12), glossy(0xe8e0e6));
    south.rotation.z = Math.PI / 2;
    south.position.x = -0.095;
    needle.add(north, south);
    needle.position.y = 0.07;
    compass.add(dial, bezel, needle);
    compass.position.y = 0.06;
    compass.traverse((m) => m.isMesh && (m.castShadow = true));
    const hi = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.03, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0xf3a328, transparent: true, opacity: 0.85 }),
    );
    hi.rotation.x = Math.PI / 2;
    hi.position.y = 0.05;
    root.add(compass, hi);
    const A = (-40 * Math.PI) / 180; // the compass sits towards the class
    let sr = 1,
      si = 2,
      hiR = 0;
    const where = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.5, 0, 0],
      spin: "sway",
      parts: {
        current: V(0.45, 1.2, 0),
        field: () => where.field,
        compass: () => where.compass,
      },
      labels: [
        { text: "Current", part: "current", color: "#E96E24" },
        { text: "Magnetic field line", part: "field", color: "#CC3054" },
        { text: "Compass", part: "compass", color: "#631654" },
      ],
      flows: [{ curve: new THREE.LineCurve3(V(0, -1.25, 0.08), V(0, 1.4, 0.08)), color: 0xffc04d }].concat(
        RAD.slice(0, 3).map((r) => ({ curve: circle(r), color: 0xff5a6e })),
      ),
      tick(t, inp, dt) {
        const k = Math.min(1, (dt || 0) * 5);
        si += ((inp.current == null ? 2 : inp.current) - si) * k;
        sr += ((inp.distance == null ? 3 : inp.distance) - sr) * k;
        // r from 1 to 10 cm is drawn from 0.35 to 1.95 on the card (not to scale)
        const R = 0.35 + ((Math.max(1, Math.min(10, sr)) - 1) / 9) * 1.6;
        if (Math.abs(R - hiR) > 0.01) {
          hi.scale.set(R, R, 1);
          hiR = R;
        }
        RAD.forEach((r, i) => {
          const cm = 1 + ((r - 0.35) / 1.6) * 9;
          ringMats[i].opacity = Math.min(0.95, 0.12 + (0.22 * si) / cm);
        });
        compass.position.set(R * Math.cos(A), 0.06, -R * Math.sin(A));
        // the needle's north end follows the field line (tangent, anticlockwise), with a small wobble
        needle.rotation.y = A + Math.PI / 2 + (0.06 * Math.sin(t * 3)) / Math.max(1, si);
        where.compass = V(R * Math.cos(A) + 0.3, -0.45, -R * Math.sin(A) + 0.2);
        where.field = V(-RAD[2] * 0.9, 0.35, -0.6);
        return { pulse: 0.2, speed: 0.25 + si / 6 };
      },
    };
  },

  // A capsule: a cylinder with a hemisphere at each end (Surface areas and volumes). Inputs:
  // radius r and cylinder length h, in cm. The parts are two colours so the class sees what the
  // solid is made of; the radius and the total length are drawn on it. Scaled to fit, true in shape.
  capsule(low) {
    const root = new THREE.Group();
    bounds(root, V(-2.4, -1.6, -1.0), V(2.4, 1.1, 1.0));
    const body = new THREE.Group();
    root.add(body);
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 64, 1, true),
      glossy(0xcc3054, { side: THREE.DoubleSide }),
    );
    cyl.rotation.z = Math.PI / 2;
    const hemi = () => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2), glossy(0xe96e24));
      m.castShadow = true;
      return m;
    };
    const left = hemi(),
      right = hemi();
    left.rotation.z = Math.PI / 2;
    right.rotation.z = -Math.PI / 2;
    cyl.castShadow = true;
    const seamMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const seams = [0, 1].map(() => {
      const s = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 80), seamMat);
      s.rotation.y = Math.PI / 2;
      return s;
    });
    body.add(cyl, left, right, ...seams);
    const radius = rod(new THREE.MeshBasicMaterial({ color: 0x2fa86a }), 0.025);
    const dimMat = new THREE.MeshBasicMaterial({ color: 0x631654 });
    const dim = rod(dimMat, 0.02),
      ticks = [rod(dimMat, 0.02), rod(dimMat, 0.02)];
    root.add(radius, dim, ...ticks);
    let sr = 3,
      sh = 8,
      S = 0.25;
    const where = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.25, 0, 0],
      spin: "sway",
      parts: {
        hemi: () => where.hemi,
        cyl: () => where.cyl,
        radius: () => where.radius,
        length: () => where.length,
      },
      labels: [
        { text: "Hemisphere", part: "hemi", color: "#E96E24" },
        { text: "Cylinder", part: "cyl", color: "#CC3054" },
        { text: "Radius", part: "radius", color: "#2FA86A" },
        { text: "Total length", part: "length", color: "#631654" },
      ],
      flows: [],
      tick(t, inp, dt) {
        const k = Math.min(1, (dt || 0) * 5);
        sr += ((inp.r == null ? 3 : inp.r) - sr) * k;
        sh += ((inp.h == null ? 8 : inp.h) - sh) * k;
        // drawn as large as fits (world units per cm), so a small capsule is as clear as a big one
        S += (Math.min(0.3, 4.4 / (Math.max(0, sh) + 2 * sr), 1.25 / sr) - S) * k;
        const r = sr * S,
          h = Math.max(0, sh) * S,
          y = -1.45 + r;
        body.position.y = y;
        cyl.visible = h > 0.01;
        cyl.scale.set(r, Math.max(h, 0.001), r);
        left.scale.setScalar(r);
        right.scale.setScalar(r);
        left.position.x = -h / 2;
        right.position.x = h / 2;
        seams.forEach((s, i) => {
          s.scale.set(r, r, r);
          s.position.x = i ? h / 2 : -h / 2;
          s.visible = h > 0.01;
        });
        radius.between(V(h / 2, y, 0), V(h / 2, y + r, 0));
        const L = h / 2 + r,
          dy = -1.52;
        dim.between(V(-L, dy, 0.9), V(L, dy, 0.9));
        ticks[0].between(V(-L, dy - 0.08, 0.9), V(-L, dy + 0.08, 0.9));
        ticks[1].between(V(L, dy - 0.08, 0.9), V(L, dy + 0.08, 0.9));
        where.hemi = V(-h / 2 - r * 0.5, y + r + 0.3, 0.3);
        where.cyl = h > 0.5 ? V(0, y + r + 0.3, 0) : null;
        where.radius = V(h / 2 + 0.75, y + r * 0.5, 0.3);
        where.length = V(0, dy - 0.28, 0.9);
        return { pulse: 0, speed: 0 };
      },
    };
  },

  // Heights and distances: an observer's instrument on level ground looks up at the top of a
  // tower (Applications of trigonometry). Inputs: distance d (m) and angle of elevation θ (°).
  // h = d tan θ; the whole scene is scaled to fit, so the shape of the triangle is always true.
  tower(low) {
    const root = new THREE.Group(),
      G = -1.75; // the ground
    bounds(root, V(-2.7, -1.95, -1.1), V(2.7, 1.8, 1.1));
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.16, 2.2),
      new THREE.MeshPhysicalMaterial({ color: 0x9fd6a8, roughness: 0.8 }),
    );
    ground.position.y = G - 0.08;
    ground.receiveShadow = true;
    const towerGeo = new THREE.BoxGeometry(0.5, 1, 0.5);
    towerGeo.translate(0, 0.5, 0);
    const tower = new THREE.Mesh(towerGeo, glossy(0x631654));
    tower.castShadow = true;
    const XT = 2.2;
    tower.position.set(XT, G, 0);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xf3a328, emissive: 0xe96e24, emissiveIntensity: 0.9 }),
    );
    root.add(ground, tower, beacon);
    // the observer and the instrument (a small telescope on a tripod) at ground level
    const person = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 6, 16), glossy(0x2fa86a));
    torso.position.y = 0.38;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), glossy(0xc98d62));
    head.position.y = 0.72;
    person.add(torso, head);
    person.traverse((m) => m.isMesh && (m.castShadow = true));
    const scope = rod(glossy(0x3d0e37), 0.045);
    const legs = [0, 1, 2].map(() => rod(glossy(0xc9c4ce, { metalness: 0.7 }), 0.015));
    root.add(person, scope, ...legs);
    const sight = rod(new THREE.MeshBasicMaterial({ color: 0xf3a328 }), 0.022),
      level = rod(new THREE.MeshBasicMaterial({ color: 0x631654, transparent: true, opacity: 0.5 }), 0.014),
      height = rod(new THREE.MeshBasicMaterial({ color: 0xcc3054 }), 0.018);
    root.add(sight, level, height);
    const arc = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xe96e24 }));
    root.add(arc);
    let sd = 30,
      st = 45,
      sk = 0.05,
      arcT = null;
    const sightPath = new Path3();
    const where = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.12, 0, 0],
      spin: "sway",
      parts: {
        tower: () => where.tower,
        observer: () => where.observer,
        sight: () => where.sight,
        angle: () => where.angle,
      },
      labels: [
        { text: "Tower", part: "tower", color: "#631654" },
        { text: "Line of sight", part: "sight", color: "#E96E24" },
        { text: "Angle of elevation", part: "angle", color: "#E96E24" },
        { text: "Observer", part: "observer", color: "#2FA86A" },
      ],
      flows: [{ curve: sightPath, color: 0xffc04d }],
      tick(t, inp, dt) {
        const k = Math.min(1, (dt || 0) * 5);
        sd += ((inp.d == null ? 30 : inp.d) - sd) * k;
        st += ((inp.angle == null ? 45 : inp.angle) - st) * k;
        const th = (Math.max(1, Math.min(85, st)) * Math.PI) / 180,
          h = sd * Math.tan(th);
        sk += (Math.min(4.3 / sd, 3.35 / h) - sk) * k;
        const H = h * sk,
          xo = XT - sd * sk,
          top = V(XT, G + H, 0),
          eye = V(xo, G, 0);
        tower.scale.y = H;
        beacon.position.set(XT, G + H + 0.06, 0);
        person.position.set(xo - 0.3, G, -0.25);
        const dir = V(Math.cos(th), Math.sin(th), 0);
        scope.between(eye.clone().addScaledVector(dir, -0.15), eye.clone().addScaledVector(dir, 0.3));
        legs.forEach((l, i) => {
          const a = (i * Math.PI * 2) / 3;
          l.between(eye, V(xo + 0.16 * Math.cos(a), G - 0.02, 0.16 * Math.sin(a)));
        });
        sight.between(eye, top);
        sightPath.pts = [eye, top];
        level.between(eye, V(XT, G + 0.01, 0));
        height.between(V(XT - 0.3, G, 0.3), V(XT - 0.3, G + H, 0.3));
        if (arcT === null || Math.abs(th - arcT) > 0.005) {
          arc.geometry.dispose();
          arc.geometry = new THREE.TorusGeometry(0.55, 0.025, 8, 40, th);
          arcT = th;
        }
        arc.position.copy(eye);
        where.tower = V(XT, G + H + 0.4, 1.0);
        where.observer = V(xo - 0.3, G + 1.1, 1.0);
        where.sight = V(xo + (XT - xo) * 0.45 - 0.5, G + H * 0.45 + 0.3, 0);
        where.angle = V(xo + 0.85, G + 0.25, 0.4);
        return { pulse: 0.3, speed: 1 };
      },
    };
  },

  // Mendel's cross with pea plants (Heredity). Inputs: how many "tall" (T) factors each parent
  // has, 0 (tt), 1 (Tt) or 2 (TT). Two parent plants stand behind; the four offspring in front are
  // the four boxes of the cross, each tall when it gets at least one T. Heights glide as they change.
  peas(low) {
    const root = new THREE.Group(),
      BASE = -1.6;
    bounds(root, V(-2.6, -1.65, -1.4), V(2.6, 1.45, 1.2));
    const pot = glossy(0xc4683a, { roughness: 0.6, clearcoat: 0.2 }),
      soil = new THREE.MeshStandardMaterial({ color: 0x5a3a24, roughness: 1 }),
      stemMat = glossy(0x2fa86a, { roughness: 0.5 }),
      leafMat = glossy(0x48b973, { roughness: 0.45, side: THREE.DoubleSide }),
      petal = glossy(0x9b4fb5),
      podMat = glossy(0x7cc46b);
    const plant = (x, z, s) => {
      const g = new THREE.Group();
      g.position.set(x, BASE, z);
      g.scale.setScalar(s);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.22, 0.4, 28), pot);
      p.position.y = 0.2;
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 28), soil);
      d.position.y = 0.39;
      const stemGeo = new THREE.CylinderGeometry(0.035, 0.045, 1, 10);
      stemGeo.translate(0, 0.5, 0);
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = 0.4;
      const top = new THREE.Group();
      [0, 1, 2, 3, 4].forEach((i) => {
        const pe = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), petal);
        pe.position.set(0.07 * Math.cos(i * 1.26), 0.03, 0.07 * Math.sin(i * 1.26));
        pe.scale.set(1, 0.6, 1);
        top.add(pe);
      });
      const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.16, 4, 10), podMat);
      pod.rotation.z = 0.9;
      pod.position.set(0.1, -0.12, 0);
      top.add(pod);
      const leaves = [0, 1, 2, 3, 4, 5].map((i) => {
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 8), leafMat);
        l.scale.set(1, 0.18, 0.55);
        l.rotation.y = i % 2 ? Math.PI : 0;
        return l;
      });
      g.add(p, d, stem, top, ...leaves);
      g.traverse((m) => m.isMesh && (m.castShadow = true));
      root.add(g);
      return { g, stem, top, leaves, H: 1.6 };
    };
    const parents = [plant(-0.95, -0.95, 0.82), plant(0.95, -0.95, 0.82)];
    const kids = [-1.95, -0.65, 0.65, 1.95].map((x) => plant(x, 0.55, 1));
    const cross = new THREE.Mesh(
      new THREE.TorusGeometry(0.13, 0.03, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x631654 }),
    );
    const bar = rod(new THREE.MeshBasicMaterial({ color: 0x631654 }), 0.03).between(V(-0.12, 0, 0), V(0.12, 0, 0));
    const bar2 = rod(new THREE.MeshBasicMaterial({ color: 0x631654 }), 0.03).between(V(0, -0.12, 0), V(0, 0.12, 0));
    const mark = new THREE.Group();
    mark.add(bar, bar2);
    mark.rotation.z = Math.PI / 4;
    mark.position.set(0, BASE + 0.9, -0.95);
    cross.visible = false;
    root.add(mark, cross);
    const TALL = 1.75,
      SHORT = 0.55;
    const grow = (p, want, k) => {
      p.H += (want - p.H) * k;
      p.stem.scale.y = p.H;
      p.top.position.y = 0.4 + p.H + 0.02;
      p.leaves.forEach((l, i) => {
        const f = 0.25 + 0.68 * (Math.floor(i / 2) / 2);
        l.position.set(i % 2 ? -0.13 : 0.13, 0.4 + p.H * f, 0);
      });
    };
    let lastTall = null,
      lastShort = null;
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.18, 0, 0],
      spin: "sway",
      parts: {
        parents: () => V(-0.95, BASE + 0.82 * (0.45 + parents[0].H) + 0.45, 0.2),
        offspring: () => V(0, BASE - 0.05, 1.25),
        tall: () => lastTall,
        short: () => lastShort,
      },
      labels: [
        { text: "Parents", part: "parents", color: "#631654" },
        { text: "Tall plant", part: "tall", color: "#2FA86A" },
        { text: "Short plant", part: "short", color: "#E96E24" },
        { text: "Offspring", part: "offspring", color: "#CC3054" },
      ],
      flows: [],
      tick(t, inp, dt) {
        const k = Math.min(1, (dt || 0) * 3);
        const a = Math.round(inp.a == null ? 2 : inp.a),
          b = Math.round(inp.b == null ? 0 : inp.b);
        const g1 = [a >= 1, a >= 2],
          g2 = [b >= 1, b >= 2];
        grow(parents[0], a >= 1 ? TALL : SHORT, k);
        grow(parents[1], b >= 1 ? TALL : SHORT, k);
        lastTall = lastShort = null;
        kids.forEach((p, i) => {
          const tall = g1[i >> 1] || g2[i & 1];
          grow(p, tall ? TALL : SHORT, k);
          p.g.rotation.z = Math.sin(t * 1.3 + i) * 0.025;
          const at = V(p.g.position.x, BASE + 0.4 + p.H + 0.35, 0.55);
          if (tall && !lastTall) lastTall = at;
          if (!tall && !lastShort) lastShort = at;
        });
        parents.forEach((p, i) => (p.g.rotation.z = Math.sin(t * 1.1 + 5 + i) * 0.02));
        return { pulse: 0, speed: 0 };
      },
    };
  },

  // A pyramid of energy (Our environment). Input: E, the energy the producers capture (kJ). The
  // Sun feeds the producers; at each step up only about a tenth goes on (amber beads, fewer and
  // fewer), the rest is lost as heat (red beads drifting off). Not to scale.
  pyramid(low) {
    const root = new THREE.Group(),
      B = -1.6,
      HT = 0.6;
    bounds(root, V(-3.1, -1.7, -2.3), V(2.6, 1.95, 2.3));
    const W = [4.4, 3.2, 2.1, 1.1],
      COL = [0x2fa86a, 0xf3a328, 0xe96e24, 0xcc3054];
    const slabs = W.map((w, i) => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, HT * 0.96, w * 0.9),
        glossy(COL[i], { emissive: COL[i], emissiveIntensity: 0.05 }),
      );
      m.position.y = B + HT * (i + 0.5);
      m.castShadow = true;
      root.add(m);
      return m;
    });
    // grass on the producers
    const grass = glossy(0x1f8a52);
    for (let i = 0; i < (low ? 8 : 16); i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 6), grass);
      const a = (i / 16) * Math.PI * 2;
      c.position.set(1.85 * Math.cos(a) * (i % 2 ? 1 : 0.92), B + HT + 0.1, 1.7 * Math.sin(a) * (i % 2 ? 1 : 0.92));
      root.add(c);
    }
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(0.38, 32, 20),
      new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xf3a328, emissiveIntensity: 1 }),
    );
    sun.position.set(-2.6, 1.5, 0);
    root.add(sun);
    // own beads: sun → producers, then up each level (10 : 3 : 1), and heat lost at each level
    const top = (i) => V(0, B + HT * (i + 1), 0);
    const lanes = [
      { a: sun.position.clone(), b: V(-1.2, B + HT + 0.05, 0.2), n: 10, c: 0xffc04d },
      { a: V(-0.9, B + HT * 0.6, 0.6), b: top(1).add(V(-0.3, 0.05, 0.3)), n: 7, c: 0xffc04d },
      { a: V(-0.6, B + HT * 1.6, 0.5), b: top(2).add(V(-0.2, 0.05, 0.2)), n: 3, c: 0xffc04d },
      { a: V(-0.3, B + HT * 2.6, 0.3), b: top(3).add(V(0, 0.05, 0.1)), n: 1, c: 0xffc04d },
    ];
    [0, 1, 2, 3].forEach((i) =>
      lanes.push({
        a: V(W[i] * 0.45, B + HT * (i + 0.5), 0),
        b: V(W[i] * 0.45 + 0.9, B + HT * (i + 0.5) + 0.7, 0.2),
        n: low ? 1 : 3,
        c: 0xff6a4d,
        heat: true,
      }),
    );
    const geo = new THREE.SphereGeometry(0.07, 10, 8);
    const beads = [];
    lanes.forEach((l, li) => {
      const n = low ? Math.min(l.n, li === 0 ? 4 : 2) : l.n;
      for (let j = 0; j < n; j++) {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: l.c, transparent: true }));
        m.userData = { l, u: j / n };
        root.add(m);
        beads.push(m);
      }
    });
    let se = 10000;
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.32, 0.5, 0],
      spin: "sway",
      parts: {
        sun: V(-2.6, 2.05, 0),
        p0: V(0, B + HT * 0.5, W[0] * 0.45 + 0.1),
        p1: V(0, B + HT * 1.5, W[1] * 0.45 + 0.1),
        p2: V(0, B + HT * 2.5, W[2] * 0.45 + 0.1),
        p3: V(0, B + HT * 3.5, W[3] * 0.45 + 0.1),
        heat: V(W[1] * 0.45 + 1.1, B + HT * 1.5 + 0.9, 0.2),
      },
      labels: [
        { text: "Sun", part: "sun", color: "#E96E24" },
        { text: "Top carnivores", part: "p3", color: "#CC3054" },
        { text: "Carnivores", part: "p2", color: "#E96E24" },
        { text: "Herbivores", part: "p1", color: "#9A6A1E" },
        { text: "Producers", part: "p0", color: "#2FA86A" },
        { text: "Heat lost", part: "heat", color: "#CC3054" },
      ],
      flows: [],
      tick(t, inp, dt) {
        se += ((inp.energy == null ? 10000 : inp.energy) - se) * Math.min(1, (dt || 0) * 4);
        const f = Math.max(0, Math.min(1, (Math.log10(Math.max(1000, se)) - 3) / 1.3)); // 1 000 → 20 000 kJ
        slabs.forEach((s, i) => (s.material.emissiveIntensity = 0.04 + 0.22 * f * Math.pow(0.55, i)));
        sun.scale.setScalar(0.85 + 0.3 * f);
        const sp = 0.18 + 0.25 * f;
        beads.forEach((m) => {
          const d = m.userData;
          d.u = (d.u + (dt || 0) * sp) % 1;
          m.position.lerpVectors(d.l.a, d.l.b, d.u);
          if (!d.l.heat) m.position.y += Math.sin(d.u * Math.PI) * 0.25;
          m.material.opacity = d.l.heat ? 1 - d.u : Math.min(1, Math.sin(d.u * Math.PI) * 2.2);
        });
        return { pulse: 0, speed: 0 };
      },
    };
  },

  // An alkane chain, ball and stick (Carbon and its compounds; Hydrocarbons). Input: n, the
  // number of carbon atoms (1–8): CH₄, C₂H₆ … C₈H₁₈. Carbons zig-zag at the tetrahedral angle,
  // each with its hydrogens, so the class sees the real shape of the chain.
  alkane(low) {
    const root = new THREE.Group();
    bounds(root, V(-2.5, -1.25, -1.1), V(2.5, 1.25, 1.1));
    const chain = new THREE.Group();
    root.add(chain);
    const cMat = glossy(0x3a3a44, { roughness: 0.3, clearcoat: 1 }),
      hMat = glossy(0xf4f1f4, { roughness: 0.3, clearcoat: 1 }),
      bMat = glossy(0xc9bfc6, { roughness: 0.4 });
    const cGeo = new THREE.SphereGeometry(0.26, 32, 20),
      hGeo = new THREE.SphereGeometry(0.16, 24, 16);
    let built = 0,
      scale = 1;
    const where = {};
    const build = (n) => {
      chain.children.slice().forEach((c) => {
        chain.remove(c);
        if (c.geometry !== cGeo && c.geometry !== hGeo) c.geometry.dispose();
      });
      const half = Math.acos(-1 / 3) / 2; // half the tetrahedral angle, 54.7°
      const C = [];
      for (let i = 0; i < n; i++) C.push(V(i * 0.95 * Math.sin(half), (i % 2) * 0.95 * Math.cos(half), 0));
      const mid = C.reduce((s, p) => s.add(p), V(0, 0, 0)).multiplyScalar(1 / n);
      C.forEach((p) => p.sub(mid));
      const H = [];
      const ch = 0.72;
      C.forEach((p, i) => {
        const nb = [C[i - 1], C[i + 1]].filter(Boolean).map((q) => q.clone().sub(p).normalize());
        let dirs = [];
        if (nb.length === 0) {
          const s = 1 / Math.sqrt(3);
          dirs = [V(s, s, s), V(s, -s, -s), V(-s, s, -s), V(-s, -s, s)];
        } else if (nb.length === 2) {
          const m = nb[0].clone().add(nb[1]).negate().normalize(),
            q = V(0, 0, 1);
          dirs = [1, -1].map((sg) =>
            m
              .clone()
              .multiplyScalar(Math.cos(half))
              .addScaledVector(q, sg * Math.sin(half)),
          );
        } else {
          const a = nb[0],
            back = a.clone().negate(),
            up = V(0, (i % 2 ? 1 : -1) * 1, 0),
            u = up
              .sub(a.clone().multiplyScalar(up.dot(a)))
              .normalize()
              .negate(),
            w = V(0, 0, 0).crossVectors(a, u).normalize(),
            ang = Math.PI - Math.acos(-1 / 3);
          dirs = [0, 1, 2].map((j) => {
            const ph = (j * Math.PI * 2) / 3;
            return back
              .clone()
              .multiplyScalar(Math.cos(ang))
              .addScaledVector(u, Math.sin(ang) * Math.cos(ph))
              .addScaledVector(w, Math.sin(ang) * Math.sin(ph));
          });
        }
        dirs.forEach((d) => H.push([p, p.clone().addScaledVector(d, ch)]));
      });
      C.forEach((p, i) => {
        const m = new THREE.Mesh(cGeo, cMat);
        m.position.copy(p);
        m.castShadow = true;
        chain.add(m);
        if (i) chain.add(rod(bMat, 0.07).between(C[i - 1], p));
      });
      H.forEach(([c, h]) => {
        const m = new THREE.Mesh(hGeo, hMat);
        m.position.copy(h);
        m.castShadow = true;
        chain.add(m, rod(bMat, 0.05).between(c, h));
      });
      const box = new THREE.Box3().setFromObject(chain),
        size = box.getSize(V(0, 0, 0));
      scale = Math.min(1.7, 4.6 / Math.max(size.x, 0.1), 2.3 / Math.max(size.y, 0.1));
      where.c = C[0].clone();
      where.h = H[0][1].clone();
      where.bond = n > 1 ? C[0].clone().lerp(C[1], 0.5) : H[1][0].clone().lerp(H[1][1], 0.5);
      built = n;
    };
    const at = (p, dx, dy) =>
      p
        ? p
            .clone()
            .multiplyScalar(chain.scale.x)
            .add(V(dx, dy, 0.3))
        : null;
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.15, 0, 0],
      spin: 36,
      parts: {
        carbon: () => at(where.c, 0, 0.55),
        hydrogen: () => at(where.h, -0.2, -0.45),
        bond: () => at(where.bond, 0.1, 0.5),
      },
      labels: [
        { text: "Carbon atom", part: "carbon", color: "#3D0E37" },
        { text: "Single bond", part: "bond", color: "#631654" },
        { text: "Hydrogen atom", part: "hydrogen", color: "#6E6170" },
      ],
      flows: [],
      tick(t, inp, dt) {
        const n = Math.max(1, Math.min(8, Math.round(inp.n == null ? 3 : inp.n)));
        if (n !== built) build(n);
        chain.scale.setScalar(chain.scale.x + (scale - chain.scale.x) * Math.min(1, (dt || 0) * 5));
        return { pulse: 0, speed: 0 };
      },
    };
  },

  // A beaker of universal indicator (Acids, bases and salts; Equilibrium). Input: pH (0–14). The
  // liquid takes the indicator's colour; hydrogen ions (red) crowd an acid, hydroxide ions (blue)
  // a base, and a pH colour chart in front shows where the solution sits.
  beaker(low) {
    const root = new THREE.Group(),
      B = -1.45;
    bounds(root, V(-2.4, -1.75, -1.3), V(2.4, 1.3, 1.6));
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xeef6fa,
      transparent: true,
      opacity: 0.28,
      roughness: 0.05,
      clearcoat: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cup = new THREE.Mesh(
      new THREE.LatheGeometry([V(0.001, 0, 0), V(1.05, 0, 0), V(1.1, 0.05, 0), V(1.1, 2.4, 0), V(1.17, 2.48, 0)], 64),
      glass,
    );
    cup.position.y = B;
    const liquid = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06, 1.06, 1.5, 64),
      new THREE.MeshPhysicalMaterial({
        color: 0x3fbf5f,
        transparent: true,
        opacity: 0.82,
        roughness: 0.15,
        clearcoat: 1,
      }),
    );
    liquid.position.y = B + 0.06 + 0.75;
    liquid.castShadow = true;
    root.add(liquid, cup);
    // the indicator's colours, pH 0 → 14
    const STOPS = [
      [0, 0xd7191c],
      [3, 0xf46d43],
      [5, 0xf6d02f],
      [7, 0x3fbf5f],
      [9, 0x2c7bb6],
      [11, 0x3f3fa6],
      [14, 0x6a1b9a],
    ];
    const colourAt = (p) => {
      const c = new THREE.Color();
      for (let i = 1; i < STOPS.length; i++)
        if (p <= STOPS[i][0]) {
          const [p0, c0] = STOPS[i - 1],
            [p1, c1] = STOPS[i];
          return c.set(c0).lerp(new THREE.Color(c1), (p - p0) / (p1 - p0));
        }
      return c.set(STOPS[STOPS.length - 1][1]);
    };
    // the colour chart: fifteen tiles in front, with a ring round the current pH
    for (let p = 0; p <= 14; p++) {
      const tile = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.06, 0.3), glossy(colourAt(p).getHex()));
      tile.position.set(-2.03 + p * 0.29, B - 0.2, 1.35);
      root.add(tile);
    }
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.03, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0x3d0e37 }),
    );
    ring.rotation.x = Math.PI / 2;
    root.add(ring);
    // ions: up to 14 of each (7 on low-spec hardware)
    const N = low ? 7 : 14;
    const ion = (c) => {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 16, 12),
        glossy(c, { emissive: c, emissiveIntensity: 0.25 }),
      );
      m.userData = {
        a: Math.random() * 6.28,
        r: 0.25 + Math.random() * 0.65,
        y: Math.random(),
        s: 0.3 + Math.random() * 0.5,
      };
      root.add(m);
      return m;
    };
    const hIons = Array.from({ length: N }, () => ion(0xe0313e)),
      ohIons = Array.from({ length: N }, () => ion(0x2c6fd6));
    let sp = 7;
    const firstOf = (list) => {
      const m = list.find((q) => q.visible);
      return m ? m.position.clone().add(V(0.25, 0.32, 0.4)) : null;
    };
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.28, 0, 0],
      spin: "sway",
      parts: {
        liquid: V(-0.95, B + 1.85, 0.6),
        hions: () => firstOf(hIons),
        ohions: () => firstOf(ohIons),
        chart: V(1.6, B - 0.5, 1.35),
      },
      labels: [
        { text: "Universal indicator", part: "liquid", color: "#631654" },
        { text: "Hydrogen ions", part: "hions", color: "#CC3054" },
        { text: "Hydroxide ions", part: "ohions", color: "#4D6FD0" },
        { text: "Colour chart", part: "chart", color: "#631654" },
      ],
      flows: [],
      tick(t, inp, dt) {
        sp += ((inp.pH == null ? 7 : inp.pH) - sp) * Math.min(1, (dt || 0) * 4);
        liquid.material.color.copy(colourAt(Math.max(0, Math.min(14, sp))));
        ring.position.set(-2.03 + sp * 0.29, B - 0.15, 1.35);
        const nh = Math.round((Math.max(0, 7 - sp) / 7) * N),
          no = Math.round((Math.max(0, sp - 7) / 7) * N);
        const move = (list, n) =>
          list.forEach((m, i) => {
            m.visible = i < n;
            const u = m.userData;
            u.a += (dt || 0) * u.s;
            m.position.set(
              u.r * Math.cos(u.a),
              B + 0.25 + 1.1 * (0.5 + 0.45 * Math.sin(u.a * 0.7 + u.y * 6)),
              u.r * Math.sin(u.a),
            );
          });
        move(hIons, nh);
        move(ohIons, no);
        return { pulse: 0, speed: 0 };
      },
    };
  },
  // ---------- Class 9 kits (2026-12-08): sound, simple machines, motion ----------

  // Sound in air (Class 9 Sound; Inter Waves). Inputs: frequency in Hz (100 to 1000) and amplitude
  // (1 to 5). A loudspeaker cone pushes a column of air particles in a clear tube: they swing back
  // and forth along the tube (a longitudinal wave), bunching into compressions and spreading into
  // rarefactions. A pressure curve above the tube and a wavelength bracket follow v = f λ with
  // v = 340 m/s (the tube shows a λ scaled to fit; the motion is slowed so the eye can follow it).
  wave(low) {
    const root = new THREE.Group(),
      X0 = -2.1,
      X1 = 2.7;
    bounds(root, V(-2.9, -1.35, -0.8), V(2.9, 1.55, 0.8));
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xeef6fa,
      transparent: true,
      opacity: 0.22,
      roughness: 0.05,
      clearcoat: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, X1 - X0, 48, 1, true), glass);
    tube.rotation.z = Math.PI / 2;
    tube.position.x = (X0 + X1) / 2;
    // the loudspeaker: a plum box with a cone that moves with the wave
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.5, 1.5), glossy(0x3d0e37));
    box.position.set(X0 - 0.4, 0, 0);
    box.castShadow = true;
    const coneGeo = new THREE.ConeGeometry(0.58, 0.32, 40, 1, true);
    coneGeo.rotateZ(-Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, glossy(0x9a8aa0, { side: THREE.DoubleSide }));
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), glossy(0xe96e24));
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(5.8, 0.12, 1.5),
      new THREE.MeshPhysicalMaterial({ color: 0xf7f1f5, roughness: 0.7 }),
    );
    base.position.set(0.3, -0.82, 0);
    base.receiveShadow = true;
    root.add(tube, box, cone, cap, base);
    // air particles: rows across the tube, columns along it (an instanced mesh: one draw call)
    const COLS = low ? 26 : 38,
      RINGS = low ? 4 : 6;
    const air = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      glossy(0x4d6fd0, { roughness: 0.3 }),
      COLS * RINGS,
    );
    const home = [];
    const rnd = rng(9);
    for (let c = 0; c < COLS; c++)
      for (let r = 0; r < RINGS; r++) {
        const a = (r / RINGS) * Math.PI * 2 + rnd() * 0.6,
          rr = 0.15 + 0.38 * rnd();
        home.push(V(X0 + 0.25 + ((X1 - X0 - 0.4) * (c + rnd() * 0.4)) / COLS, rr * Math.cos(a), rr * Math.sin(a)));
      }
    root.add(air);
    // the pressure curve above the tube and the wavelength bracket
    const CURVE_N = 90;
    const curveGeo = new THREE.BufferGeometry();
    curveGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(CURVE_N * 3), 3));
    const curve = new THREE.Line(curveGeo, new THREE.LineBasicMaterial({ color: 0xcc3054 }));
    root.add(curve);
    const brMat = new THREE.MeshBasicMaterial({ color: 0xe96e24 });
    const bar = rod(brMat, 0.02),
      tickA = rod(brMat, 0.02),
      tickB = rod(brMat, 0.02);
    root.add(bar, tickA, tickB);
    const m4 = new THREE.Matrix4();
    let f = 300,
      amp = 3,
      ph = 0;
    const where = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.18, -0.2, 0],
      spin: "sway",
      parts: {
        speaker: V(X0 - 0.4, 0.95, 0.4),
        compression: () => where.comp,
        rarefaction: () => where.rare,
        wavelength: () => where.lambda,
      },
      labels: [
        { text: "Loudspeaker", part: "speaker", color: "#631654" },
        { text: "Compression", part: "compression", color: "#CC3054" },
        { text: "Rarefaction", part: "rarefaction", color: "#4D6FD0" },
        { text: "Wavelength", part: "wavelength", color: "#E96E24" },
      ],
      flows: [],
      tick(t, inp, dt) {
        dt = dt || 0;
        const k1 = Math.min(1, dt * 3);
        f += ((inp.frequency == null ? 300 : inp.frequency) - f) * k1;
        amp += ((inp.amplitude == null ? 3 : inp.amplitude) - amp) * k1;
        const F = Math.max(50, Math.min(2000, f)),
          lam = Math.max(0.55, Math.min(3.4, (340 / F) * 1.0)), // on-screen wavelength
          k = (2 * Math.PI) / lam,
          A = 0.03 + 0.03 * Math.max(0, Math.min(6, amp)),
          w = 2 * Math.PI * (0.35 + F / 900); // slowed so the eye can follow it
        ph += w * dt;
        // u(x) = A sin(k (x − X0) − ph): the cone moves with u(X0)
        const u0 = A * Math.sin(-ph);
        cone.position.set(X0 - 0.05 + u0 * 1.6, 0, 0);
        cap.position.set(X0 + 0.12 + u0 * 1.6, 0, 0);
        home.forEach((h, i) => {
          const u = A * Math.sin(k * (h.x - X0) - ph);
          m4.makeTranslation(h.x + u, h.y, h.z);
          air.setMatrixAt(i, m4);
        });
        air.instanceMatrix.needsUpdate = true;
        // pressure (density) ∝ −du/dx = −A k cos(k(x − X0) − ph)
        const pos = curveGeo.attributes.position;
        for (let i = 0; i < CURVE_N; i++) {
          const x = X0 + ((X1 - X0) * i) / (CURVE_N - 1);
          pos.setXYZ(i, x, 1.0 - 0.32 * (A / 0.18) * Math.cos(k * (x - X0) - ph), 0);
        }
        pos.needsUpdate = true;
        // compressions where k(x − X0) − ph = π (mod 2π)
        let xc = X0 + (((Math.PI + ph) % (2 * Math.PI)) / (2 * Math.PI)) * lam;
        while (xc < X0 + 0.4) xc += lam;
        while (xc + lam > X1 - 0.1 && xc - lam > X0 + 0.4) xc -= lam;
        const xr = xc + lam / 2 <= X1 - 0.2 ? xc + lam / 2 : xc - lam / 2;
        where.comp = V(xc, -1.15, 0.5);
        where.rare = xr > X0 + 0.3 ? V(xr, 0.95, 0.6) : null;
        const xb = xc + lam <= X1 ? xc : xc - lam;
        if (xb > X0) {
          bar.between(V(xb, 0.72, 0.66), V(xb + lam, 0.72, 0.66));
          tickA.between(V(xb, 0.62, 0.66), V(xb, 0.82, 0.66));
          tickB.between(V(xb + lam, 0.62, 0.66), V(xb + lam, 0.82, 0.66));
          where.lambda = V(xb + lam / 2, 1.45, 0.4);
        } else {
          bar.visible = tickA.visible = tickB.visible = false;
          where.lambda = null;
        }
        return { pulse: 0, speed: 0 };
      },
    };
  },

  // A lever (Class 9 Work, energy and simple machines). Inputs: load in newtons, load arm and
  // effort arm in cm. A plank rests on a fulcrum; a load box sits on one side and a hand pushes
  // down on the other. The effort arrow's length is the effort needed, load × load arm ÷ effort
  // arm, and the plank gently lifts the load and lets it down again.
  lever(low) {
    const root = new THREE.Group(),
      Y = -0.35;
    bounds(root, V(-2.9, -1.6, -1), V(2.9, 1.7, 1));
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(6, 0.12, 2),
      new THREE.MeshPhysicalMaterial({ color: 0xf7f1f5, roughness: 0.7 }),
    );
    floor.position.y = -1.42;
    floor.receiveShadow = true;
    const fulcrum = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.0, 3), glossy(0xe96e24));
    fulcrum.rotation.y = Math.PI / 6;
    fulcrum.position.set(0, -0.86, 0);
    fulcrum.castShadow = true;
    root.add(floor, fulcrum);
    const arm = new THREE.Group();
    arm.position.set(0, Y, 0);
    root.add(arm);
    const wood = new THREE.Mesh(
      new THREE.BoxGeometry(5.4, 0.14, 0.7),
      new THREE.MeshPhysicalMaterial({
        roughness: 0.55,
        map: canvasTex(512, 64, (g, w, h) => {
          g.fillStyle = "#C98D52";
          g.fillRect(0, 0, w, h);
          for (let i = 0; i < 26; i++) {
            g.strokeStyle = i % 2 ? "rgba(120,70,30,.25)" : "rgba(255,230,190,.25)";
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(0, (i * h) / 26 + Math.sin(i) * 3);
            g.bezierCurveTo(w / 3, (i * h) / 26 + 6, (2 * w) / 3, (i * h) / 26 - 6, w, (i * h) / 26);
            g.stroke();
          }
          // centimetre marks
          g.fillStyle = "rgba(61,14,55,.55)";
          for (let x = 0; x <= 100; x += 5) g.fillRect((x / 100) * w - 1, 0, 2, x % 10 ? 10 : 18);
        }),
      }),
    );
    wood.castShadow = true;
    arm.add(wood);
    const load = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), glossy(0x631654));
    load.castShadow = true;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), glossy(0xc98d62));
    hand.scale.set(1.2, 0.7, 1);
    hand.castShadow = true;
    arm.add(load, hand);
    // the effort arrow (a rod and a cone, pointing down onto the hand)
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x2fa86a });
    const shaft = rod(arrowMat, 0.05);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.28, 20), arrowMat);
    head.rotation.z = Math.PI;
    const loadArrow = rod(new THREE.MeshBasicMaterial({ color: 0xcc3054 }), 0.05);
    const loadHead = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.28, 20), loadArrow.material);
    loadHead.rotation.z = Math.PI;
    root.add(shaft, head, loadArrow, loadHead);
    const S = 2.6 / 100; // metres of plank per cm of arm (100 cm reaches the end)
    let L = 100,
      la = 40,
      ea = 80,
      ph = 0;
    const where = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.16, 0, 0],
      spin: "sway",
      parts: {
        fulcrum: V(0.55, -1.0, 0.6),
        load: () => where.load,
        effort: () => where.effort,
      },
      labels: [
        { text: "Fulcrum", part: "fulcrum", color: "#E96E24" },
        { text: "Load", part: "load", color: "#CC3054" },
        { text: "Effort", part: "effort", color: "#2FA86A" },
      ],
      flows: [],
      tick(t, inp, dt) {
        dt = dt || 0;
        const kk = Math.min(1, dt * 4);
        L += ((inp.load == null ? 100 : inp.load) - L) * kk;
        la += ((inp.loadArm == null ? 40 : inp.loadArm) - la) * kk;
        ea += ((inp.effortArm == null ? 80 : inp.effortArm) - ea) * kk;
        const lx = -Math.max(5, Math.min(100, la)) * S,
          ex = Math.max(5, Math.min(100, ea)) * S,
          E = (L * la) / Math.max(1, ea);
        ph += dt * 1.4;
        const tiltA = 0.07 * Math.sin(ph); // + : the effort side goes down, the load rises
        arm.rotation.z = tiltA;
        load.position.set(lx, 0.37, 0);
        load.scale.setScalar(0.7 + 0.6 * Math.min(1, L / 200));
        hand.position.set(ex, 0.2, 0);
        // arrows in world space: rotate the arm points by the tilt
        const c = Math.cos(tiltA),
          s = Math.sin(tiltA);
        const toW = (x, y) => V(x * c - y * s, Y + x * s + y * c, 0);
        const hp = toW(ex, 0.34),
          eLen = 0.25 + Math.min(1.6, E / 120);
        shaft.between(V(hp.x, hp.y + 0.28 + eLen, 0), V(hp.x, hp.y + 0.28, 0));
        head.position.set(hp.x, hp.y + 0.14, 0);
        const lp = toW(lx, 0.37 + 0.35 * load.scale.y);
        const lLen = 0.25 + Math.min(1.2, L / 160);
        loadArrow.between(V(lp.x - 0.45, lp.y + lLen, 0), V(lp.x - 0.45, lp.y, 0));
        loadHead.position.set(lp.x - 0.45, lp.y - 0.14, 0);
        where.load = V(lp.x, lp.y + 0.75, 0.4);
        where.effort = V(hp.x + 0.25, hp.y + 0.5 + eLen, 0.3);
        return { pulse: 0, speed: 0 };
      },
    };
  },

  // A trolley on a track (Class 9 Motion; Force and laws of motion). Inputs: starting speed u in
  // m/s, acceleration a in m/s², mass in kg. The trolley runs 0 → 10 s again and again, leaving
  // ticker-tape dots one second apart: equal gaps for uniform motion, growing gaps when it speeds
  // up, shrinking gaps when it slows down. The load on the trolley grows with its mass.
  cart(low) {
    const root = new THREE.Group(),
      X0 = -2.6,
      X1 = 2.6,
      G = -0.9;
    bounds(root, V(-2.9, -1.3, -0.8), V(2.9, 1.0, 0.8));
    const track = new THREE.Mesh(
      new THREE.BoxGeometry(X1 - X0 + 0.4, 0.1, 1.5),
      new THREE.MeshPhysicalMaterial({
        roughness: 0.6,
        map: canvasTex(1024, 64, (g, w, h) => {
          g.fillStyle = "#F7F1F5";
          g.fillRect(0, 0, w, h);
          g.fillStyle = "rgba(99,22,84,.45)";
          for (let i = 0; i <= 20; i++) g.fillRect(((i + 0.8) / 21.6) * w - 1, 0, 3, i % 5 ? 14 : 30);
        }),
      }),
    );
    track.position.set(0, G - 0.05, 0);
    track.receiveShadow = true;
    root.add(track);
    const trolley = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.26, 0.5), glossy(0xcc3054));
    body.position.y = 0.25;
    const wheels = [];
    [-0.24, 0.24].forEach((x) =>
      [-0.22, 0.22].forEach((z) => {
        const wGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.06, 20);
        wGeo.rotateX(Math.PI / 2);
        const wh = new THREE.Mesh(wGeo, glossy(0x3d0e37));
        wh.position.set(x, 0.1, z);
        wheels.push(wh);
        trolley.add(wh);
      }),
    );
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.34), glossy(0xf3a328));
    trolley.add(body, cargo);
    trolley.traverse((m) => m.isMesh && (m.castShadow = true));
    trolley.scale.setScalar(1.7);
    root.add(trolley);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0x631654 });
    const dots = [];
    for (let i = 0; i <= 10; i++) {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 14), dotMat);
      d.position.set(0, G + 0.01, 0.58);
      root.add(d);
      dots.push(d);
    }
    let u = 2,
      a = 0,
      m = 2,
      tt = 0,
      roll = 0;
    const where = {};
    const at = (time) => u * time + 0.5 * a * time * time;
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.28, -0.12, 0],
      spin: "sway",
      parts: {
        trolley: () => where.trolley,
        dots: () => where.dots,
        start: V(X0 + 0.1, G + 0.55, 0.4),
      },
      labels: [
        { text: "Trolley", part: "trolley", color: "#CC3054" },
        { text: "One dot every second", part: "dots", color: "#631654" },
        { text: "Start", part: "start", color: "#2FA86A" },
      ],
      flows: [],
      tick(t, inp, dt) {
        dt = dt || 0;
        const kk = Math.min(1, dt * 4);
        u += ((inp.u == null ? 2 : inp.u) - u) * kk;
        a += ((inp.a == null ? 0 : inp.a) - a) * kk;
        m += ((inp.mass == null ? 2 : inp.mass) - m) * kk;
        // the run lasts 10 s of model time (or until the trolley stops), shown in about 5 s
        let tStop = 10;
        if (a < -1e-6 && u > 0) tStop = Math.min(10, -u / a);
        let maxS = 0;
        for (let i = 0; i <= 20; i++) maxS = Math.max(maxS, at((i / 20) * tStop));
        const scale = (X1 - X0 - 0.6) / Math.max(10, maxS);
        tt += dt * 2;
        if (tt > tStop + 1.5) tt = 0;
        const now = Math.min(tt, tStop),
          s = Math.max(0, at(now));
        const x = X0 + 0.3 + s * scale;
        trolley.position.set(x, G, 0);
        const v = u + a * now;
        roll += (v * scale * dt * 2) / 0.1;
        wheels.forEach((w) => (w.rotation.z = -roll));
        cargo.scale.setScalar(0.4 + 0.6 * Math.min(1, m / 10));
        cargo.position.y = 0.38 + 0.2 * cargo.scale.y;
        dots.forEach((d, i) => {
          d.visible = i <= now + 1e-6 && i <= tStop + 1e-6;
          d.position.x = X0 + 0.3 + Math.max(0, at(i)) * scale;
        });
        where.trolley = V(x, G + 1.6, 0.2);
        const mid = Math.max(1, Math.min(Math.floor(now), 10));
        where.dots = now >= 2 ? V(X0 + 0.3 + Math.max(0, at(mid / 2)) * scale, G - 0.35, 0.6) : null;
        return { pulse: 0, speed: 0 };
      },
    };
  },
  // Cone, cylinder and sphere of the same radius (Surface areas and volumes). Inputs: radius r and
  // height h (cm) of the cone and the cylinder; the sphere has radius r. The cylinder is glass, and
  // water rises in it to show how many cones (and how much sphere) it holds. Scaled to fit, true in shape.
  solids(low) {
    const root = new THREE.Group();
    bounds(root, V(-3.4, -1.5, -1.0), V(3.4, 1.3, 1.0));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 64), glossy(0xf3a328));
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 64, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: 0xd8eef7,
        transparent: true,
        opacity: 0.35,
        roughness: 0.05,
        side: THREE.DoubleSide,
      }),
    );
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.015, 8, 80),
      new THREE.MeshBasicMaterial({ color: 0x8e8a99 }),
    );
    rim.rotation.x = Math.PI / 2;
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(0.97, 0.97, 1, 64),
      glossy(0x4d9cc8, { transparent: true, opacity: 0.8 }),
    );
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), glossy(0x2fa86a));
    [cone, ball, water].forEach((m) => (m.castShadow = !low));
    root.add(cone, glass, rim, water, ball);
    let sr = 3,
      sh = 6,
      S = 0.2,
      fill = 0;
    const where = {};
    return {
      root,
      fit: { y: 0, scale: 1 },
      tilt: [0.22, 0, 0],
      spin: "sway",
      parts: { cone: () => where.cone, cyl: () => where.cyl, ball: () => where.ball },
      labels: [
        { text: "Cone", part: "cone", color: "#E96E24" },
        { text: "Cylinder", part: "cyl", color: "#4D9CC8" },
        { text: "Sphere", part: "ball", color: "#2FA86A" },
      ],
      flows: [],
      tick(t, inp, dt) {
        const k = Math.min(1, (dt || 0) * 5);
        sr += ((inp.r == null ? 3 : inp.r) - sr) * k;
        sh += ((inp.h == null ? 6 : inp.h) - sh) * k;
        S += (Math.min(0.32, 2.5 / Math.max(sh, 2 * sr), 0.9 / sr) - S) * k;
        const r = sr * S,
          h = sh * S,
          base = -1.4,
          gap = 2 * r + 0.45;
        cone.scale.set(r, h, r);
        cone.position.set(-gap, base + h / 2, 0);
        glass.scale.set(r, h, r);
        glass.position.set(0, base + h / 2, 0);
        rim.scale.setScalar(r);
        rim.position.set(0, base + h, 0);
        // the water slowly fills a third (one cone), then back: the cone is a third of the cylinder
        fill = (t * 0.12) % 1;
        const lv = Math.max(0.001, Math.min(1, fill * 3) / 3) * h;
        water.scale.set(r, lv, r);
        water.position.set(0, base + lv / 2, 0);
        ball.scale.setScalar(r);
        ball.position.set(gap, base + r, 0);
        where.cone = V(-gap, base + h + 0.3, 0.2);
        where.cyl = V(0, base + h + 0.3, 0.2);
        where.ball = V(gap, base + 2 * r + 0.3, 0.2);
        return { pulse: 0, speed: 0 };
      },
    };
  },
};

// ---------- the stage ----------
function mount(holder, spec, opts) {
  opts = opts || {};
  const kitFn = KITS[spec.kind];
  if (!kitFn) return null;
  const low = ME.lowSpec(),
    still = ME.calm();
  holder.classList.add("s3d");
  const canvas = document.createElement("canvas");
  canvas.className = "s3d-canvas";
  holder.appendChild(canvas);
  const tags = document.createElement("div");
  tags.className = "s3d-tags";
  holder.appendChild(tags);
  const hint = document.createElement("div");
  hint.className = "s3d-hint";
  hint.textContent = "Drag to turn";
  holder.appendChild(hint);
  setTimeout(() => hint.classList.add("s3d-gone"), 8000); // a hint, not a fixture
  let readEl = null;
  if (spec.readouts && spec.readouts.length) {
    readEl = document.createElement("div");
    readEl.className = "s3d-reads";
    holder.appendChild(readEl);
  }
  let ecg = null;

  const R = new THREE.WebGLRenderer({ canvas, antialias: !low, alpha: true });
  R.setPixelRatio(low ? 1 : Math.min(2, window.devicePixelRatio || 1));
  R.toneMapping = THREE.ACESFilmicToneMapping;
  R.toneMappingExposure = 1.05;
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.shadowMap.enabled = !low;
  R.shadowMap.type = THREE.PCFSoftShadowMap;
  const S = new THREE.Scene();
  S.environment = studioEnv(R);
  S.environmentIntensity = 0.55;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const key = new THREE.DirectionalLight(0xfff3ea, 2.6);
  // high and a little forward: the shadow falls under the object, not far behind it
  key.position.set(-1.6, 8, 3.2);
  key.castShadow = !low;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 8;
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
  S.add(key);
  const rim = new THREE.DirectionalLight(0xffd6e6, 1.6);
  rim.position.set(4, 2, -5);
  S.add(rim);
  S.add(new THREE.HemisphereLight(0xffffff, 0x6b2a55, 0.5));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.18 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.45;
  floor.receiveShadow = true;
  S.add(floor);

  const kit = kitFn(low);
  const turn = new THREE.Group(); // the pen turns this one
  const pose = new THREE.Group();
  pose.rotation.set(kit.tilt[0], kit.tilt[1], kit.tilt[2]);
  pose.position.y = kit.fit.y;
  pose.scale.setScalar(kit.fit.scale);
  pose.add(kit.root);
  turn.add(pose);
  S.add(turn);

  // optional drop-in model: replaces the code-built body, keeps the motion and labels
  const mUrl = spec.model && localUrl(spec.model.src, opts.base);
  let intro = 1; // 0 → 1 while a loaded model makes its entrance
  if (mUrl && kit.beat) {
    // the code drawing never shows first: the stage waits (a soft glow) for the real model, and
    // only a missing or broken file brings the drawing back
    kit.root.visible = false;
    holder.classList.add("s3d-loading");
    const reveal = () => {
      kit.root.visible = true;
      holder.classList.remove("s3d-loading");
    };
    loadGltf(mUrl).then((sc) => {
      if (!holder.isConnected) return;
      if (!sc) return reveal();
      const bb = new THREE.Box3().setFromObject(sc),
        size = bb.getSize(V(0, 0, 0)),
        mid = bb.getCenter(V(0, 0, 0));
      sc.position.sub(mid);
      const wrap = new THREE.Group();
      wrap.add(sc);
      wrap.scale.setScalar(4.2 / Math.max(size.x, size.y, size.z));
      if (spec.model.rotate) wrap.rotation.set(...spec.model.rotate.map((d) => (d * Math.PI) / 180));
      sc.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        // a scanned or AI-made model comes matte: give it the same wet, living sheen as the kit
        if (spec.model.gloss && o.material && o.material.map) {
          const m = new THREE.MeshPhysicalMaterial({
            map: o.material.map,
            normalMap: o.material.normalMap || null,
            roughness: 0.42,
            metalness: 0,
            clearcoat: spec.model.gloss,
            clearcoatRoughness: 0.28,
            sheen: 0.25,
            sheenColor: new THREE.Color(0xffd0d8),
          });
          m.map.colorSpace = THREE.SRGBColorSpace;
          o.material = m;
        }
      });
      // the model's own spots for the labels (in the fitted model's units), moved in place so
      // every pill and focus that holds them follows
      if (spec.model.parts)
        Object.entries(spec.model.parts).forEach(([k, v]) => {
          if (kit.parts[k] && kit.parts[k].isVector3) kit.parts[k].set(...v);
          else kit.parts[k] = V(...v);
        });
      kit.root.clear();
      kit.beat.clear();
      kit.beat.add(wrap);
      kit.root.add(kit.beat);
      kit.flows.length = 0; // a drop-in model brings its own vessels
      if (cutArmed) armCut();
      pose.rotation.set(0, 0, 0);
      pose.position.y = 0;
      box = null; // refit to the new model
      W = 0;
      reveal();
      intro = still ? 1 : 0; // a cinematic entrance: it rises into the light and settles
    });
  }

  // flow beads (≤ 40; 16 on low-spec hardware)
  const beadGeo = new THREE.SphereGeometry(0.075, 12, 12);
  const visible = kit.flows.filter((f) => !f.hidden);
  const per = Math.max(2, Math.floor((low ? 16 : 40) / Math.max(1, visible.length)));
  const beads = [];
  visible.forEach((f) => {
    for (let i = 0; i < per; i++) {
      const m = new THREE.Mesh(beadGeo, new THREE.MeshBasicMaterial({ color: f.color, transparent: true }));
      m.userData = { t: i / per, f };
      kit.root.add(m);
      beads.push(m);
    }
  });

  // labels: pills that follow their part as the object turns; a part turned away fades its pill
  const labels = (spec.labels || kit.labels).map((l) => {
    const el = document.createElement("div");
    el.className = "s3d-tag";
    const dot = document.createElement("i");
    dot.style.background = l.color || "#631654";
    el.appendChild(dot);
    el.appendChild(document.createTextNode(l.name || l.text));
    tags.appendChild(el);
    if (opts.onPart) {
      // a pen target of its own: a tap names the part, it does not start a drag
      el.classList.add("s3d-tap");
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        opts.onPart(l.part);
      });
    }
    // the pill sits beside its part, away from the object's middle; a small pin marks the part
    const pin = document.createElement("b");
    pin.className = "s3d-pin";
    pin.style.background = l.color || "#631654";
    tags.appendChild(pin);
    // a part the kit does not know yet gets its spot now, so a drop-in model can move it in place
    if (!kit.parts[l.part]) kit.parts[l.part] = V(...(l.at || [0, 0, 0]));
    return { el, pin, part: l.part, at: kit.parts[l.part] };
  });
  if (kit.ecg && spec.ecg !== false) {
    ecg = document.createElement("canvas");
    ecg.className = "s3d-ecg";
    holder.appendChild(ecg);
  }

  // pen / mouse / touch drag turns the object (all the way round); let go, it stays there
  let yaw = 0,
    pitch = 0,
    dragging = null;
  holder.addEventListener("pointerdown", (e) => {
    aim = null; // the teacher's hand wins over a focus turn still on its way
    dragging = { x: e.clientX, y: e.clientY, yaw, pitch };
    holder.setPointerCapture(e.pointerId);
    hint.classList.add("s3d-gone");
  });
  holder.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    yaw = dragging.yaw + (e.clientX - dragging.x) / 160;
    pitch = Math.max(-0.6, Math.min(0.6, dragging.pitch + (e.clientY - dragging.y) / 260));
  });
  const up = () => {
    dragging = null;
  };
  holder.addEventListener("pointerup", up);
  holder.addEventListener("pointercancel", up);

  // focus: a tapped part turns to the class and the camera moves in on it (only when asked:
  // nothing turns by itself)
  let aim = null, // { yaw, pitch } the turn is easing to
    focusPart = null,
    fz = 0, // 0 = the whole object, 1 = close on the part
    zk = 1; // the host's own closeness (Explore's round mind-map middle sits closer)
  // Cut open (peel away the front): a clipping plane that faces the camera, moved from in front
  // of the object to its middle by cut(k), k 0 → 1. The inside of the cut shell is shaded darker
  // so the class reads it as the inside. Off (and the materials untouched) until first used.
  const cutPlane = new THREE.Plane(V(0, 0, -1), 1e6);
  let cutK = 0,
    cutArmed = false;
  function armCut() {
    R.localClippingEnabled = true;
    kit.root.traverse((o) => {
      if (!o.isMesh || !o.material || o.userData.cutArmed) return;
      o.userData.cutArmed = true;
      [].concat(o.material).forEach((m) => {
        m.clippingPlanes = [cutPlane];
        m.clipShadows = true;
        m.side = THREE.DoubleSide;
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          if (prev) prev(sh, r);
          sh.fragmentShader = sh.fragmentShader.replace(
            "#include <dithering_fragment>",
            "#include <dithering_fragment>\n  if (!gl_FrontFacing) gl_FragColor.rgb *= 0.5;",
          );
        };
        m.needsUpdate = true;
      });
    });
    cutArmed = true;
  }
  const camBase = { pos: V(0, 0, 10), look: V(0, 0, 0) };
  const anchorOf = (part) => {
    const a = kit.parts[part];
    return typeof a === "function" ? a() : a || null;
  };
  let W = 0,
    H = 0,
    RW = -1,
    box = null;
  // the read-out stack's footprint (it fills in after mount, so the fit is redone when it changes)
  const readBox = () => (readEl && readEl.childElementCount ? { w: readEl.offsetWidth, h: readEl.offsetHeight } : null);
  function size() {
    const w = holder.clientWidth,
      h = holder.clientHeight,
      rb = readBox(),
      rw = rb ? rb.w : 0;
    if (!w || !h || (w === W && h === H && rw === RW)) return;
    W = w;
    H = h;
    RW = rw;
    R.setSize(w, h, false);
    cam.aspect = w / h;
    // Fit the object (its box, measured once) into the free part of the stage: below the top
    // margin, above the ECG strip, beside the read-outs on wide stages (below them on narrow
    // ones), centred in what is left, so nothing overlaps (§10) and the object is as large as
    // the room allows.
    if (!box) {
      box = new THREE.Box3().setFromObject(pose);
      // the flow beads run along their curves, which may reach past the meshes
      pose.updateMatrixWorld(true);
      kit.flows.forEach((f) => {
        if (f.hidden || !f.curve) return;
        for (let i = 0; i <= 24; i++) box.expandByPoint(kit.root.localToWorld(f.curve.getPointAt(i / 24)));
      });
      floor.position.y = box.min.y - 0.04; // the shadow lies right under the object
    }
    // read-outs sit top right: the object goes beside them or below them, whichever lets it
    // be larger
    const tan = Math.tan((cam.fov * Math.PI) / 360),
      bottomPx = ecg ? 64 + 14 + 10 : 14,
      readPx = rb ? rb.w + 18 + 12 : 0,
      bh = (box.max.y - box.min.y) * 1.04,
      bw = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 1.04,
      // camera distance that fits the box into a free band (the near face is closer than the
      // centre, so pull back by the depth too, and 6 % for motion)
      fit = (topPx, sidePx) => {
        const freeH = Math.max(0.2, (h - bottomPx - topPx) / h),
          freeW = Math.max(0.3, (w - sidePx - 24) / w);
        return (
          Math.max((bh * 1.06) / (2 * tan * freeH), bw / (2 * tan * cam.aspect * freeW)) +
          0.5 * Math.max(box.max.z, -box.min.z)
        );
      },
      dSide = fit(14, readPx),
      dBelow = rb ? fit(rb.h + 16 + 8, 0) : dSide,
      side = !!rb && dSide <= dBelow,
      topPx = rb && !side ? rb.h + 16 + 8 : 14,
      d = side || !rb ? dSide : dBelow,
      viewH = 2 * tan * d,
      // world y at the middle of the free band, and the world x at the middle of the free width
      cy = (box.max.y + box.min.y) / 2,
      shiftY = ((bottomPx - topPx) / 2 / h) * viewH;
    turn.position.x = side ? -(readPx / 2 / w) * viewH * cam.aspect : 0;
    cam.position.set(0, cy - shiftY + 0.1, d);
    cam.lookAt(0, cy - shiftY, 0);
    camBase.pos.copy(cam.position);
    camBase.look.set(0, cy - shiftY, 0);
    cam.updateProjectionMatrix();
    labels.forEach((l) => (l.w = 0)); // re-measure the pills (they may have been hidden)
    if (ecg) {
      ecg.width = ecg.clientWidth * R.getPixelRatio();
      ecg.height = ecg.clientHeight * R.getPixelRatio();
    }
  }

  let lastBeat = null;
  let inputs = {},
    t = 0,
    shown = true,
    stopLoop = null;
  const tmp = V(0, 0, 0),
    toCam = V(0, 0, 0);
  // the kit's own motion (beat, breath, orbits, beads, slow turn): the stage and VR share it
  function motion(dt) {
    t += still ? 0 : dt;
    const m = kit.tick(t, inputs, still ? 0 : dt) || { pulse: 0, speed: 1 };
    // a monitor beep as each R wave is written (the global mute silences it)
    if (ecg && !still) {
      const per = 60 / (inputs.rate || 72),
        n = Math.floor((t - 0.205 * per) / per);
      if (lastBeat !== null && n > lastBeat)
        MagicAudio.playTheme(spec.beatSound || kit.beatSound || "ecg-beep", { now: true });
      lastBeat = n;
    }
    // no turning by itself (Meeran, 2026-12-15): the object stays as the teacher left it, and a
    // drag turns it all the way round (360°)
    if (aim) {
      const k = still ? 1 : Math.min(1, dt * 3.2);
      yaw += (aim.yaw - yaw) * k;
      pitch += (aim.pitch - pitch) * k;
      if (Math.abs(aim.yaw - yaw) < 0.002 && Math.abs(aim.pitch - pitch) < 0.002) aim = null;
    }
    turn.rotation.set(pitch, yaw, 0);
    if (intro < 1) {
      intro = Math.min(1, intro + dt / 1.6);
      const e = 1 - Math.pow(1 - intro, 3);
      pose.scale.setScalar(kit.fit.scale * (0.82 + 0.18 * e));
      pose.position.y = -0.6 * (1 - e);
      turn.rotation.y = yaw + 0.5 * (1 - e); // a last quarter-turn into place
    }
    // the camera moves in on the focused part (and back out), keeping its viewing direction
    const ft = focusPart ? 1 : 0;
    fz += (ft - fz) * (still ? 1 : Math.min(1, dt * 2.6));
    if (Math.abs(ft - fz) < 0.001) fz = ft;
    {
      const look = camBase.look.clone();
      const a = focusPart && anchorOf(focusPart);
      if (a && fz > 0) {
        turn.updateMatrixWorld(true);
        const wp = kit.root.localToWorld(a.clone());
        look.lerp(wp, fz);
      }
      const back = camBase.pos
        .clone()
        .sub(camBase.look)
        .multiplyScalar((1 - 0.5 * fz) * zk);
      cam.position.copy(look).add(back);
      cam.lookAt(look);
    }
    beads.forEach((b) => {
      const u = b.userData;
      if (!still) u.t = (u.t + dt * (0.12 + 0.5 * m.pulse) * m.speed * (m.dir || 1) + 1) % 1;
      b.position.copy(u.f.curve.getPointAt(u.t));
      b.material.opacity = Math.min(1, Math.sin(u.t * Math.PI) * 2.2);
    });
    return m;
  }
  function frame(dt) {
    size();
    if (!W) return;
    const m = motion(dt);
    if (cutArmed && box) {
      const c = box.getCenter(V(0, 0, 0)),
        d = cam.position.clone().sub(c).normalize(),
        sz = box.getSize(V(0, 0, 0)),
        // the object's half-depth along the view, so the cut starts at its nearest face
        r = (Math.abs(d.x) * sz.x + Math.abs(d.y) * sz.y + Math.abs(d.z) * sz.z) / 2;
      // points nearer the camera than the plane are cut away: d·p > d·c + r(1 − k)
      cutPlane.normal.copy(d).negate();
      cutPlane.constant = cutK > 0 ? d.dot(c) + r * (1 - cutK) : 1e6;
    }
    R.render(S, cam);
    S.updateMatrixWorld();
    // labels follow their anchors; anchors on the far side fade; a pill that would touch one
    // placed before it slides down just clear of it (zero overlap, §10)
    // the hint and the read-outs are fixed boxes no pill may cover
    const placed = [];
    const hr = holder.getBoundingClientRect();
    const block = (el) => {
      if (!el || el.classList.contains("s3d-gone") || !el.offsetWidth) return;
      const r = el.getBoundingClientRect();
      placed.push({
        x: r.left - hr.left + r.width / 2,
        y: r.top - hr.top + r.height / 2,
        l: { w: r.width, h: r.height },
      });
    };
    block(hint);
    block(ecg); // the heartbeat strip along the bottom
    if (readEl && readEl.childElementCount) block(readEl);
    // the object's middle on screen: pills move outwards from it
    tmp.set(0, 0, 0);
    pose.localToWorld(tmp);
    tmp.project(cam);
    const midX = (tmp.x * 0.5 + 0.5) * W;
    labels
      .map((l) => {
        // a part may move (a function) or be gone for now (null: its pill hides)
        const at = typeof l.at === "function" ? l.at() : l.at;
        if (!at) return { l, gone: true, facing: -1, x: -999, y: -999 };
        tmp.copy(at);
        kit.root.localToWorld(tmp);
        toCam.copy(cam.position).sub(tmp);
        const facing = toCam.normalize().dot(tmp.clone().sub(turn.position).normalize());
        tmp.project(cam);
        // measured while shown: a pill measured inside a hidden stage reads 0 wide
        if (!l.w) {
          l.w = l.el.offsetWidth;
          l.h = l.el.offsetHeight;
        }
        const ax = (tmp.x * 0.5 + 0.5) * W,
          ay = (-tmp.y * 0.5 + 0.5) * H,
          out = ax < midX ? -1 : 1;
        let x = ax + out * (l.w / 2 + 12);
        // no room on the outer side (the stage edge would push the pill over its pin): go inside
        if (x - l.w / 2 < 8 || x + l.w / 2 > W - 8) x = ax - out * (l.w / 2 + 12);
        return { l, facing, ax, ay, x, y: ay };
      })
      .filter((p) => {
        if (p.gone) p.l.el.style.opacity = p.l.pin.style.opacity = 0;
        return !p.gone;
      })
      .sort((a, b) => a.y - b.y)
      .forEach((p) => {
        const { l } = p;
        const clamp = () => {
          // never cut off by the edge of the stage (§10)
          p.x = Math.max(l.w / 2 + 8, Math.min(W - l.w / 2 - 8, p.x));
          p.y = Math.max(l.h / 2 + 8, Math.min(H - l.h / 2 - 8, p.y));
        };
        clamp();
        // a pill that touches one placed before it (or the hint or read-outs) slides just clear
        // of it: down first, then up when the stage ends, until it touches nothing
        for (let n = 0, hit = true; hit && n < 12; n++) {
          hit = false;
          for (const q of placed) {
            if (Math.abs(p.x - q.x) < (l.w + q.l.w) / 2 + 6 && Math.abs(p.y - q.y) < (l.h + q.l.h) / 2 + 4) {
              const down = q.y + (l.h + q.l.h) / 2 + 4;
              p.y = down + l.h / 2 + 8 <= H ? down : q.y - (l.h + q.l.h) / 2 - 4;
              clamp();
              hit = true;
            }
          }
        }
        placed.push(p);
        l.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
        l.el.style.opacity = p.facing > -0.25 ? 1 : 0;
        l.pin.style.transform = `translate(${Math.round(p.ax)}px, ${Math.round(p.ay)}px) translate(-50%, -50%)`;
        l.pin.style.opacity = p.facing > -0.25 ? 1 : 0;
      });
    if (ecg) drawEcg(m);
  }
  // ECG strip: one spike per beat, scrolling at the live heart rate (6 seconds wide)
  // ECG monitor: a bright trace sweeps left to right over 6 seconds, writing each beat as it
  // happens (in step with the heart's squeeze), with a glowing pen point and a gap that wipes
  // the oldest trace just ahead of it, as on a hospital monitor
  const ecgWave = (q) =>
    q < 0.16
      ? 0.12 * Math.exp(-(((q - 0.09) / 0.03) ** 2)) // P: the atria squeeze
      : q < 0.195
        ? -0.1 * Math.exp(-(((q - 0.185) / 0.006) ** 2)) // Q
        : q < 0.215
          ? 1 - Math.abs(q - 0.205) / 0.01 // R
          : q < 0.24
            ? -0.28 * Math.exp(-(((q - 0.225) / 0.007) ** 2)) // S
            : 0.24 * Math.exp(-(((q - 0.42) / 0.06) ** 2)); // T
  function drawEcg() {
    const g = ecg.getContext("2d"),
      w = ecg.width,
      h = ecg.height,
      pr = R.getPixelRatio(),
      per = 60 / (inputs.rate || 72),
      span = 6,
      head = ((t % span) / span) * w,
      gap = 18 * pr,
      base = h * 0.66,
      amp = h * 0.52;
    g.clearRect(0, 0, w, h);
    // faint monitor grid
    g.strokeStyle = "rgba(204,48,84,.08)";
    g.lineWidth = 1;
    for (let x = 0; x < w; x += 20 * pr) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    const yAt = (x) => {
      const back = (((head - x) % w) + w) % w,
        tx = t - (back / w) * span;
      return base - ecgWave((((tx % per) + per) % per) / per) * amp;
    };
    g.lineJoin = "round";
    g.lineCap = "round";
    g.lineWidth = 2.6 * pr;
    // older trace fades towards the wipe gap
    for (let x0 = 0; x0 < w; x0 += 24 * pr) {
      const x1 = Math.min(w, x0 + 24 * pr),
        back = (((head - x0) % w) + w) % w;
      if (back < 2 || w - back < gap) continue;
      g.strokeStyle = `rgba(204,48,84,${0.35 + 0.65 * (1 - back / w)})`;
      g.beginPath();
      for (let x = x0; x <= x1; x += pr) {
        const bx = (((head - x) % w) + w) % w;
        if (w - bx < gap || bx < 0.5) {
          g.stroke();
          g.beginPath();
          continue;
        }
        g.lineTo(x, yAt(x));
      }
      g.stroke();
    }
    // the pen point
    const py = yAt(head - 1);
    if (!low) {
      g.fillStyle = "rgba(204,48,84,.25)";
      g.beginPath();
      g.arc(head, py, 9 * pr, 0, 7);
      g.fill();
    }
    g.fillStyle = "#CC3054";
    g.beginPath();
    g.arc(head, py, 3.6 * pr, 0, 7);
    g.fill();
  }
  let inVR = false;
  function start() {
    if (!stopLoop && !inVR) stopLoop = ME.loop(holder, frame);
  }
  start();

  // VR (Meta Quest browser, shared/vr.js): the same object, labels and read-outs, life-size in
  // front of the student. The button only shows where the browser can start VR, never on the wall.
  const label3d = labels.map((l) => {
    const src = (spec.labels || kit.labels).find((x) => (x.name || x.text) === l.el.textContent) || {};
    return {
      text: l.el.textContent,
      color: src.color || "#631654",
      at: () => {
        const at = typeof l.at === "function" ? l.at() : l.at;
        return at ? kit.root.localToWorld(at.clone()) : null;
      },
    };
  });
  async function enterVR(extra) {
    if (inVR) return false;
    const { MagicVR } = await import("/shared/vr.js");
    inVR = true;
    if (stopLoop) stopLoop();
    stopLoop = null;
    const ok = await MagicVR.enter(R, {
      scene: S,
      camera: cam,
      content: turn,
      fit: { height: (extra && extra.height) || 0.62 },
      hide: [floor],
      tick: (dt) => motion(dt),
      labels: label3d,
      panel: {
        title: (extra && extra.title) || spec.title || "",
        lines: () =>
          (extra && extra.lines ? extra.lines(inputs) : []).concat(
            readEl ? [...readEl.children].map((d) => ({ text: d.textContent, color: d.style.color })) : [],
          ),
      },
      step: extra && extra.step,
      onEnd() {
        inVR = false;
        W = 0; // refit the stage
        if (shown) start();
        if (extra && extra.onEnd) extra.onEnd();
      },
    });
    if (!ok) {
      inVR = false;
      if (shown) start();
    }
    return ok;
  }
  if (spec.vr !== false && !opts.noVrButton)
    import("/shared/vr.js").then(({ MagicVR }) => {
      const b = MagicVR.button(holder, () => enterVR(), { className: "s3d-vr" });
      if (ecg) b.classList.add("s3d-vr--ecg");
    });

  return {
    update(values) {
      const b = spec.bind || {};
      inputs = {};
      Object.keys(b).forEach((k) => (inputs[k] = Number(values[b[k]])));
      if (readEl && opts.fill) {
        readEl.innerHTML = "";
        spec.readouts.forEach((r) => {
          const d = document.createElement("div");
          d.className = "s3d-read";
          if (r.color) d.style.color = r.color;
          d.textContent = opts.fill(r.show, values);
          readEl.appendChild(d);
        });
      }
    },
    show(on) {
      shown = !!on;
      holder.hidden = !shown;
      if (shown) start();
      else if (stopLoop) {
        stopLoop();
        stopLoop = null;
      }
    },
    stop() {
      if (stopLoop) stopLoop();
      stopLoop = null;
      R.dispose();
    },
    get shown() {
      return shown;
    },
    enterVR,
    // a kit input set from outside (the VR library steps it with the A/B buttons)
    set(name, v) {
      inputs[name] = v;
    },
    get inputs() {
      return inputs;
    },
    focus(part) {
      const a = part && anchorOf(part);
      if (!a) {
        focusPart = null;
        labels.forEach((l) => l.el.classList.remove("s3d-on"));
        return;
      }
      focusPart = part;
      labels.forEach((l) => l.el.classList.toggle("s3d-on", l.part === part));
      // the turn that brings the part to the front: yaw first (the Euler order is X then Y on
      // the object, so Y acts first), then a little pitch towards it; the shortest way round
      pose.updateMatrixWorld(true);
      const p = turn.worldToLocal(kit.root.localToWorld(a.clone()));
      let ty = Math.atan2(-p.x, p.z);
      while (ty - yaw > Math.PI) ty -= 2 * Math.PI;
      while (ty - yaw < -Math.PI) ty += 2 * Math.PI;
      const zf = Math.hypot(p.x, p.z) || 1;
      const tp = Math.max(-0.5, Math.min(0.5, Math.atan2(p.y - (camBase.look.y || 0), zf) * 0.6));
      aim = { yaw: ty, pitch: tp };
    },
    closer(k) {
      zk = Math.max(0.4, Math.min(1.5, Number(k) || 1));
    },
    // cut the object open from the front: 0 whole, 1 cut to its middle
    cut(k) {
      cutK = Math.max(0, Math.min(1, Number(k) || 0));
      if (cutK > 0 && !cutArmed) armCut();
    },
    where(part) {
      const a = anchorOf(part);
      if (!a || !W) return null;
      const w = kit.root.localToWorld(a.clone());
      const f = cam.position.clone().sub(w).normalize().dot(w.clone().sub(turn.position).normalize());
      w.project(cam);
      return { x: (w.x * 0.5 + 0.5) * W, y: (-w.y * 0.5 + 0.5) * H, facing: f };
    },
  };
}

export const Scene3D = { mount, kits: Object.keys(KITS) };
if (typeof window !== "undefined") window.MagicScene3D = Scene3D;
