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
    return { el, at: kit.parts[l.part] || V(...(l.at || [0, 0, 0])) };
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
    }
    const tan = Math.tan((cam.fov * Math.PI) / 360),
      bottomPx = ecg ? 64 + 14 + 10 : 12,
      topPx = 12,
      freeH = Math.max(0.3, (h - bottomPx - topPx) / h),
      wide = readEl && cam.aspect > 1.3,
      freeW = wide ? 0.62 : 0.94,
      bh = (box.max.y - box.min.y) * 1.04,
      bw = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 1.04,
      d = Math.max(bh / (2 * tan * freeH), bw / (2 * tan * cam.aspect * freeW)) + 0.6,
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

  let lastBeat = null;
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
    const m = kit.tick(t, inputs) || { pulse: 0, speed: 1 };
    // a monitor beep as each R wave is written (the global mute silences it)
    if (ecg && !still) {
      const per = 60 / (inputs.rate || 72),
        n = Math.floor((t - 0.205 * per) / per);
      if (lastBeat !== null && n > lastBeat) MagicAudio.playTheme("ecg-beep", { now: true });
      lastBeat = n;
    }
    if (!dragging) {
      if (!still) yaw += dt * ((Math.PI * 2) / 40); // a slow, full turn every 40 s
      pitch += (0 - pitch) * Math.min(1, dt * 1.5);
    }
    turn.rotation.set(pitch, yaw, 0);
    beads.forEach((b) => {
      const u = b.userData;
      if (!still) u.t = (u.t + dt * (0.12 + 0.5 * m.pulse) * m.speed) % 1;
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
        tmp.copy(l.at);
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
