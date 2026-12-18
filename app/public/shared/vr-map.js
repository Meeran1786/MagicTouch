// MagicTouch map table (2026-12-18): a guided journey (the same data as /shared/journey-engine.js,
// schema in /shared/journey-schema.js) laid out as a big lit table map, so a student in VR can lean
// over the whole river or route while it draws itself stop by stop. The wall keeps the journey
// template; this module only gives the same data a 3D body for the VR library (/vr/).
//
//   import { mountMapTable } from "/shared/vr-map.js";
//   const t = await mountMapTable(holder, { activity: "c09-social-rivers-journey", journey: "ganga" });
//   t.steps            the journey's steps (title { en, hi, te, ur }, narration, facts …)
//   t.go(k, speak)     draw the route up to stop k, light its pins, mark it (and say its narration)
//   t.enterVR({ step, title })   the table in the VR room (MagicVR), A / B move between stops
//   t.stop()           stop the loop and free the renderer
//
// Map: the journey's own code-drawn base map (schematic, no boundaries), never a publisher's.
// Motion: the route draws itself, ≤ 40 beads flow down it (16 with MAGICTOUCH_LOW_SPEC), the
// current stop pulses; prefers-reduced-motion draws at once and keeps the beads still.
import * as THREE from "three";
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { aspectOf, toPct, textIn } from "/shared/journey-schema.js";

const KIND_COLOR = {
  source: "#2FA86A",
  mouth: "#2E7FC4",
  confluence: "#CC3054",
  dam: "#5D5464",
  bridge: "#E96E24",
  fort: "#9A6A1E",
  temple: "#E96E24",
  battle: "#CC2430",
  crown: "#F3A328",
};

export async function mountMapTable(holder, opts) {
  const base = "/activities/" + opts.activity + "/";
  const a = await fetch(base + "activity.json").then((r) => r.json());
  const j = (a.journeys || []).find((x) => x.id === opts.journey) || a.journeys[0];
  const bm = j.baseMap || a.baseMap || {};
  const geo = bm.geo;
  const asp = aspectOf(bm);
  const low = ME.lowSpec(),
    still = ME.calm();
  const MW = 1,
    MD = 1 / asp; // the map is 1 unit wide; VR scales it to the table

  const R = new THREE.WebGLRenderer({ antialias: !low });
  R.setPixelRatio(low ? 1 : Math.min(2, window.devicePixelRatio || 1));
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.domElement.className = "vr-map-canvas";
  holder.appendChild(R.domElement);
  const BG = new THREE.Color("#F7F1F5");
  const S = new THREE.Scene();
  S.background = BG;
  const cam = new THREE.PerspectiveCamera(38, 1, 0.01, 50);
  S.add(new THREE.HemisphereLight(0xffffff, 0xdcccd8, 1.15));
  const sun = new THREE.DirectionalLight(0xffffff, 1.3);
  sun.position.set(0.5, 1.6, 0.9);
  S.add(sun);
  const world = new THREE.Group();
  S.add(world);

  // ── the table top: the journey's base map, sharp enough to lean over ──
  const img = new Image();
  img.src = base + bm.svg;
  await img.decode().catch(() => {});
  const cw = low ? 1536 : 2560,
    ch = Math.round(cw / asp);
  const cv = document.createElement("canvas");
  cv.width = cw;
  cv.height = ch;
  const g = cv.getContext("2d");
  g.fillStyle = bm.bg || "#EEF2E0";
  g.fillRect(0, 0, cw, ch);
  if (img.naturalWidth) g.drawImage(img, 0, 0, cw, ch);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = R.capabilities.getMaxAnisotropy();
  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(MW, MD),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 }),
  );
  top.rotation.x = -Math.PI / 2;
  world.add(top);
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(MW + 0.024, 0.024, MD + 0.024),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }),
  );
  slab.position.y = -0.0125;
  world.add(slab);
  const at = (lat, lon, y) => {
    const p = toPct([lat, lon], geo);
    return new THREE.Vector3((p[0] / 100 - 0.5) * MW, y || 0, (p[1] / 100 - 0.5) * MD);
  };

  // ── the route: one glowing tube through every step's path, drawn up to the current stop ──
  const pts = [],
    stepEnd = [];
  j.steps.forEach((s) => {
    ((s.path && s.path.points) || []).forEach((p) => {
      const v = at(p[0], p[1], 0.004);
      if (!pts.length || pts[pts.length - 1].distanceTo(v) > 1e-4) pts.push(v);
    });
    stepEnd.push(pts.length);
  });
  const color = new THREE.Color(j.color || "#2E7FC4");
  let curve = null,
    tube = null,
    TS = 0;
  const RS = 8;
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = lens[lens.length - 1] || 1;
  const endU = stepEnd.map((n) => (n > 1 ? lens[n - 1] / total : 0));
  if (pts.length > 1) {
    curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    TS = Math.min(1600, Math.max(96, pts.length * 10));
    tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, TS, 0.0042, RS, false),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.3 }),
    );
    tube.geometry.setDrawRange(0, 0);
    world.add(tube);
  }
  // beads flowing down the drawn part
  const NB = low ? 16 : 40;
  const beads = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.0034, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    NB,
  );
  beads.count = curve ? NB : 0;
  world.add(beads);
  const bu = Array.from({ length: NB }, (_, i) => i / NB);

  // ── pins: a stick and a coloured head where the journey names a place ──
  const pins = [];
  j.steps.forEach((s, k) =>
    (s.pins || []).forEach((p) => {
      if (p.lat == null) return;
      const c = new THREE.Color(KIND_COLOR[p.kind] || "#631654");
      const grp = new THREE.Group();
      const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0012, 0.0012, 0.028, 8),
        new THREE.MeshStandardMaterial({ color: 0x5d5464 }),
      );
      stick.position.y = 0.014;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(p.major ? 0.0075 : 0.0055, 16, 12),
        new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.25, roughness: 0.35 }),
      );
      head.position.y = 0.031;
      grp.add(stick, head);
      grp.position.copy(at(p.lat, p.lon, 0));
      grp.visible = false;
      world.add(grp);
      pins.push({ k, p, grp, head });
    }),
  );

  // ── the current stop: an amber ring that pulses, and a soft beam to find it from afar ──
  const amber = new THREE.Color("#F3A328");
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.011, 0.016, 40),
    new THREE.MeshBasicMaterial({ color: amber, transparent: true, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.002;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.003, 0.003, 0.12, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: amber, transparent: true, opacity: 0.3, depthWrite: false }),
  );
  beam.position.y = 0.06;
  const mark = new THREE.Group();
  mark.add(ring, beam);
  mark.visible = false;
  world.add(mark);

  let cur = -1,
    shownU = 0,
    targetU = 0;
  const look = new THREE.Vector3(),
    lookTo = new THREE.Vector3();
  function stopPoint(s) {
    const p = (s.pins || []).find((x) => x.major) || (s.pins || [])[0];
    if (p && p.lat != null) return at(p.lat, p.lon, 0);
    if (s.camera && s.camera.lat != null) return at(s.camera.lat, s.camera.lon, 0);
    return new THREE.Vector3();
  }
  function go(k, speak) {
    k = Math.max(0, Math.min(j.steps.length - 1, k));
    cur = k;
    targetU = endU[k];
    if (still) shownU = targetU;
    pins.forEach((x) => (x.grp.visible = x.k <= k));
    const s = j.steps[k];
    mark.position.copy(stopPoint(s));
    mark.visible = true;
    lookTo.copy(mark.position).multiplyScalar(0.3);
    if (speak) {
      const lang = MagicAudio.voiceLang ? MagicAudio.voiceLang() : "en-IN";
      const line = textIn(s.narration, String(lang).slice(0, 2));
      MagicAudio.stop();
      if (line) MagicAudio.speak({ text: line, lang });
    }
  }

  const tmp = new THREE.Vector3();
  function motion(dt, t) {
    if (!(dt >= 0)) dt = 0;
    if (!Number.isFinite(t)) t = performance.now() / 1000;
    shownU = still ? targetU : shownU + (targetU - shownU) * (1 - Math.exp(-dt * 1.4));
    if (Math.abs(targetU - shownU) < 1e-4) shownU = targetU;
    if (tube) tube.geometry.setDrawRange(0, Math.floor(shownU * TS) * RS * 6);
    if (curve) {
      const m = new THREE.Matrix4();
      for (let i = 0; i < NB; i++) {
        if (!still) bu[i] = (bu[i] + dt * 0.035) % 1;
        const u = bu[i] * shownU;
        if (shownU < 0.002) m.makeScale(0, 0, 0);
        else {
          curve.getPointAt(Math.min(1, u), tmp);
          m.makeTranslation(tmp.x, tmp.y + 0.002, tmp.z);
        }
        beads.setMatrixAt(i, m);
      }
      beads.instanceMatrix.needsUpdate = true;
    }
    const pulse = still ? 1 : 1 + 0.25 * Math.sin(t * 4);
    ring.scale.set(pulse, pulse, 1);
    ring.material.opacity = still ? 0.9 : 0.6 + 0.3 * Math.sin(t * 4);
    pins.forEach((x) => x.head.scale.setScalar(x.k === cur ? pulse : 1));
  }

  // ── the 2D preview: lean over the table, drag to walk round it ──
  let yaw = 0,
    pitch = 0.95,
    drag = null,
    W = 0,
    H = 0;
  const cvs = R.domElement;
  cvs.style.touchAction = "none";
  cvs.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw, pitch };
    cvs.setPointerCapture(e.pointerId);
  });
  cvs.addEventListener("pointermove", (e) => {
    if (!drag) return;
    yaw = drag.yaw - (e.clientX - drag.x) * 0.006;
    pitch = Math.max(0.45, Math.min(1.35, drag.pitch + (e.clientY - drag.y) * 0.004));
  });
  const up = () => (drag = null);
  cvs.addEventListener("pointerup", up);
  cvs.addEventListener("pointercancel", up);

  function frame(dt, t) {
    const w = holder.clientWidth,
      h = holder.clientHeight;
    if (w !== W || h !== H) {
      W = w;
      H = h;
      R.setSize(w, h, false);
      cam.aspect = w / Math.max(1, h);
      cam.updateProjectionMatrix();
    }
    motion(dt, t);
    look.lerp(lookTo, 1 - Math.exp(-dt * 2));
    // far enough that the whole table fits, whatever the stage's shape
    const tf = Math.tan(((cam.fov * Math.PI) / 180) * 0.5);
    const dist = Math.max(MW / (2 * tf * cam.aspect), MD / (2 * tf)) * 1.35;
    cam.position.set(
      look.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      look.y + Math.sin(pitch) * dist,
      look.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    cam.lookAt(look);
    R.render(S, cam);
  }
  let stopLoop = ME.loop(holder, frame);
  let inVR = false;

  async function enterVR(extra) {
    if (inVR) return false;
    const { MagicVR } = await import("/shared/vr.js");
    inVR = true;
    if (stopLoop) stopLoop();
    stopLoop = null;
    const wp = new THREE.Vector3();
    const title = textIn(j.title, "en");
    const ok = await MagicVR.enter(R, {
      scene: S,
      camera: cam,
      content: world,
      // a table about 2.4 m wide at hip height, just in front of the student
      fit: { scale: 2.4, center: new THREE.Vector3(0, 0, 0), half: 0.03 },
      distance: 0.95 + (MD * 2.4) / 2,
      drop: 0.62,
      maxZoom: 2.5,
      tick: (dt, t) => motion(dt, t),
      labels: pins.map((x) => ({
        text: x.p.label,
        color: KIND_COLOR[x.p.kind] || "#631654",
        always: true,
        at: () => (x.grp.visible && (x.k === cur || x.p.major) ? x.head.getWorldPosition(wp).clone() : null),
      })),
      panel: {
        title: (extra && extra.title) || title,
        lines: () => {
          const s = j.steps[Math.max(0, cur)];
          return [{ text: textIn(s.title, "en"), color: "#631654" }]
            .concat((s.facts || []).map((f) => ({ text: f, color: "#5D5464" })))
            .concat(s.stat ? [{ text: s.stat.k + ": " + s.stat.v + " " + (s.stat.unit || ""), color: "#2E7FC4" }] : []);
        },
      },
      step: extra && extra.step,
      onEnd() {
        inVR = false;
        S.background = BG;
        W = 0;
        stopLoop = ME.loop(holder, frame);
      },
    });
    if (!ok) {
      inVR = false;
      S.background = BG;
      stopLoop = ME.loop(holder, frame);
    }
    return ok;
  }

  return {
    title: j.title,
    intro: j.intro,
    steps: j.steps,
    sources: a.sources || [],
    note: bm.note || (a.baseMap && a.baseMap.note) || "",
    go,
    enterVR,
    stop() {
      if (stopLoop) stopLoop();
      stopLoop = null;
      R.dispose();
      tex.dispose();
      cvs.remove();
    },
  };
}
