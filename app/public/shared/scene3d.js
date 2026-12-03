// Realistic 3D stage (frozen 2026-12-03 approach: "hybrid"): every chapter picture that names
// a `scene3d` gets a lit, glossy three.js object on the Studio stage, built in code by default
// and upgraded to a licensed or open 3D model when the activity names one.
//
//   import { Scene3D } from "/shared/scene3d.js";
//   const s = Scene3D.mount(holder, spec, { base, fill });   // holder: an empty positioned div
//   s.update(values);   // slider values + formula outputs, every time they change
//   s.show(true|false); // Real 3D ⇄ Diagram (the loop pauses while hidden)
//   s.stop();           // on cleanup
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
    };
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
  key.position.set(-3, 5, 6);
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
  if (mUrl && kit.beat) {
    loadGltf(mUrl).then((sc) => {
      if (!sc || !holder.isConnected) return;
      const bb = new THREE.Box3().setFromObject(sc),
        size = bb.getSize(V(0, 0, 0)),
        mid = bb.getCenter(V(0, 0, 0));
      sc.position.sub(mid);
      const wrap = new THREE.Group();
      wrap.add(sc);
      wrap.scale.setScalar(4.2 / Math.max(size.x, size.y, size.z));
      if (spec.model.rotate) wrap.rotation.set(...spec.model.rotate.map((d) => (d * Math.PI) / 180));
      sc.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      kit.root.clear();
      kit.beat.clear();
      kit.beat.add(wrap);
      kit.root.add(kit.beat);
      kit.flows.length = 0; // a drop-in model brings its own vessels
      pose.rotation.set(0, 0, 0);
      pose.position.y = 0;
      box = null; // refit to the new model
      W = 0;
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
    return { el, part: l.part, at: kit.parts[l.part] || V(...(l.at || [0, 0, 0])) };
  });
  if (kit.ecg && spec.ecg !== false) {
    ecg = document.createElement("canvas");
    ecg.className = "s3d-ecg";
    holder.appendChild(ecg);
  }

  // pen / mouse / touch drag turns the object; let go, it carries on its slow turn
  let yaw = 0,
    pitch = 0,
    dragging = null;
  holder.addEventListener("pointerdown", (e) => {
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

  let W = 0,
    H = 0,
    box = null;
  function size() {
    const w = holder.clientWidth,
      h = holder.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    W = w;
    H = h;
    R.setSize(w, h, false);
    cam.aspect = w / h;
    // Fit the object (its box, measured once) into the free part of the stage: below the top
    // margin, above the ECG strip, left of the read-outs on wide stages, so nothing overlaps (§10).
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
    const tan = Math.tan((cam.fov * Math.PI) / 360),
      bottomPx = ecg ? 64 + 14 + 10 : 12,
      topPx = 12,
      freeH = Math.max(0.3, (h - bottomPx - topPx) / h),
      wide = readEl && cam.aspect > 1.3,
      freeW = wide ? 0.62 : 0.94,
      bh = (box.max.y - box.min.y) * 1.04,
      bw = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 1.04,
      // the near face is closer than the centre, so pull back by the depth too (and 6 % for motion)
      d =
        Math.max((bh * 1.06) / (2 * tan * freeH), bw / (2 * tan * cam.aspect * freeW)) +
        0.5 * Math.max(box.max.z, -box.min.z),
      viewH = 2 * tan * d,
      // world y at the middle of the free band, and the world x at 32 % of the width
      cy = (box.max.y + box.min.y) / 2,
      shiftY = ((bottomPx - topPx) / 2 / h) * viewH;
    turn.position.x = wide ? -(0.5 - 0.33) * viewH * cam.aspect : 0;
    cam.position.set(0, cy - shiftY + 0.1, d);
    cam.lookAt(0, cy - shiftY, 0);
    cam.updateProjectionMatrix();
    if (ecg) {
      ecg.width = ecg.clientWidth * R.getPixelRatio();
      ecg.height = ecg.clientHeight * R.getPixelRatio();
    }
  }

  let lastBeat = null,
    swayT = 0;
  let inputs = {},
    t = 0,
    shown = true,
    stopLoop = null;
  const tmp = V(0, 0, 0),
    toCam = V(0, 0, 0);
  function frame(dt) {
    size();
    if (!W) return;
    t += still ? 0 : dt;
    const m = kit.tick(t, inputs, still ? 0 : dt) || { pulse: 0, speed: 1 };
    // a monitor beep as each R wave is written (the global mute silences it)
    if (ecg && !still) {
      const per = 60 / (inputs.rate || 72),
        n = Math.floor((t - 0.205 * per) / per);
      if (lastBeat !== null && n > lastBeat) MagicAudio.playTheme("ecg-beep", { now: true });
      lastBeat = n;
    }
    if (!dragging) {
      // a slow, full turn every 40 s (or the kit's own pace); "sway" keeps the front in view
      if (!still && kit.spin === "sway") {
        swayT += dt;
        yaw += (Math.sin(swayT * 0.3) * 0.45 - yaw) * Math.min(1, dt * 0.8);
      } else if (!still) yaw += dt * ((Math.PI * 2) / (kit.spin || 40));
      pitch += (0 - pitch) * Math.min(1, dt * 1.5);
    }
    turn.rotation.set(pitch, yaw, 0);
    beads.forEach((b) => {
      const u = b.userData;
      if (!still) u.t = (u.t + dt * (0.12 + 0.5 * m.pulse) * m.speed * (m.dir || 1) + 1) % 1;
      b.position.copy(u.f.curve.getPointAt(u.t));
      b.material.opacity = Math.min(1, Math.sin(u.t * Math.PI) * 2.2);
    });
    R.render(S, cam);
    S.updateMatrixWorld();
    // labels follow their anchors; anchors on the far side fade; a pill that would touch one
    // placed before it slides down just clear of it (zero overlap, §10)
    const placed = [];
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
        if (!l.w) {
          l.w = l.el.offsetWidth;
          l.h = l.el.offsetHeight;
        }
        return { l, facing, x: (tmp.x * 0.5 + 0.5) * W, y: (-tmp.y * 0.5 + 0.5) * H };
      })
      .filter((p) => {
        if (p.gone) p.l.el.style.opacity = 0;
        return !p.gone;
      })
      .sort((a, b) => a.y - b.y)
      .forEach((p) => {
        const { l } = p;
        for (const q of placed)
          if (Math.abs(p.x - q.x) < (l.w + q.l.w) / 2 + 6 && Math.abs(p.y - q.y) < (l.h + q.l.h) / 2 + 4)
            p.y = q.y + (l.h + q.l.h) / 2 + 4;
        placed.push(p);
        l.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
        l.el.style.opacity = p.facing > -0.25 ? 1 : 0;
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
  function start() {
    if (!stopLoop) stopLoop = ME.loop(holder, frame);
  }
  start();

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
  };
}

export const Scene3D = { mount, kits: Object.keys(KITS) };
if (typeof window !== "undefined") window.MagicScene3D = Scene3D;
