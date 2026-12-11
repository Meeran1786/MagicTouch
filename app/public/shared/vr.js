// MagicTouch VR (Meta Quest 3S / Quest 3, chosen 2026-12-08): step inside any three.js scene we
// already draw, through the headset browser's WebXR. One shared layer, so every 3D kit
// (shared/scene3d.js) and the space scenes (engine/js/space/space.js) get the same VR room,
// controls, labels and panel. Nothing here runs on the wall: the "View in VR" button only
// appears where the browser can start an immersive-vr session.
//
//   import { MagicVR } from "/shared/vr.js";
//   MagicVR.supported()                       Promise<boolean>
//   MagicVR.button(parent, onClick, opts)     big Studio "View in VR" pill, shown only when supported
//   MagicVR.enter(renderer, {
//     scene, camera,                          the scene to step into (its own lights stay)
//     content,                                the Object3D the student holds and turns
//     fit: { height: 0.62 } | { scale: 0.06 },  metres tall, or a fixed scale
//     distance: 1.1, drop: 0.12,             how far in front of the eyes, and how far below them
//     backdrop: "studio" | "space",          a soft Studio room (with a plinth) or keep the scene's sky
//     stars: true,                            with "space": add a starry sky
//     hide: [Object3D],                       hidden while in VR (the 2D stage's shadow floor …)
//     tick(dt, t),                            the scene's own motion, every XR frame
//     labels: [{ text, color, at(), always }], pills that follow a part (at() → world Vector3 or null)
//     panel: { title, lines() },              the read-out card beside the object
//     step: { label, get(), set(dir) },       A/X steps the value up, B/Y down (PhET-style control)
//     pick: { targets: [Object3D], onPick(obj) },  point and pull the trigger at a part
//     onEnd() })                              back on the wall page: restore and resume
//
// Controls: pull the trigger (or pinch, with hands) and move to turn the object; thumbstick left
// and right turns it, up and down makes it bigger or smaller; press the thumbstick to bring it back
// in front of you. Design system: Studio palette, Carlito/Cambria text, sounds through MagicAudio
// (tap, toggle, tick, pop), LOW_SPEC renders fewer pixels, prefers-reduced-motion keeps the room
// still. Age rule (2026-12-08): VR content is for Class 8 and above (13+).
import * as THREE from "three";
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";

const XR = typeof navigator !== "undefined" ? navigator.xr : null;
let supportP = null;
function supported() {
  if (!supportP)
    supportP =
      XR && XR.isSessionSupported ? XR.isSessionSupported("immersive-vr").catch(() => false) : Promise.resolve(false);
  return supportP;
}

const PLUM = "#631654",
  PLUM_DARK = "#3D0E37",
  TINT = "#F7F1F5",
  MUTE = "#5D5464";
const BODY = 'Carlito, Calibri, "Noto Sans Devanagari", "Noto Sans Telugu", "Noto Nastaliq Urdu", sans-serif';
const HEAD = 'Cambria, Caladea, Georgia, "Noto Sans Devanagari", "Noto Sans Telugu", serif';
const shown = (t) => {
  const s = String(t == null ? "" : t);
  try {
    return (MagicAudio.displayText && MagicAudio.displayText(s)) || s;
  } catch {
    return s;
  }
};

const GOGGLES =
  '<svg viewBox="0 0 48 28" width="34" height="20" aria-hidden="true"><path fill="currentColor" d="M6 2h36a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H32l-4-6a5 5 0 0 0-8 0l-4 6H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Zm8 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm20 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"/></svg>';

// The pill: hidden until the browser says it can start VR (so the wall never shows it).
function button(parent, onClick, opts = {}) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "st-vr" + (opts.className ? " " + opts.className : "");
  b.innerHTML = GOGGLES + "<span>" + (opts.label || "View in VR") + "</span>";
  b.hidden = true;
  b.addEventListener("pointerdown", (e) => e.stopPropagation()); // never starts a drag on the stage
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    ME.squash && ME.squash(b);
    onClick();
  });
  parent.appendChild(b);
  supported().then((ok) => (b.hidden = !ok && !opts.always));
  return b;
}

// the box of what can be seen (a kit keeps spare parts hidden: more shells, more atoms …)
function visibleBox(root) {
  const box = new THREE.Box3(),
    b = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    box.union(b);
  });
  return box.isEmpty() ? new THREE.Box3().setFromObject(root) : box;
}

// ── canvas textures: labels, the panel, the room ───────────────────────────
function pillTexture(text, color) {
  const c = document.createElement("canvas"),
    g = c.getContext("2d"),
    font = "700 46px " + BODY;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 104,
    h = 76;
  c.width = w;
  c.height = h;
  g.font = font;
  g.fillStyle = "rgba(255,255,255,0.94)";
  g.beginPath();
  g.roundRect(2, 2, w - 4, h - 4, (h - 4) / 2);
  g.fill();
  g.strokeStyle = "rgba(99,22,84,0.18)";
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = color || PLUM;
  g.beginPath();
  g.arc(40, h / 2, 12, 0, 7);
  g.fill();
  g.fillStyle = PLUM_DARK;
  g.textBaseline = "middle";
  g.fillText(text, 64, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, aspect: w / h };
}

function makeLabel(text, color) {
  const { tex, aspect } = pillTexture(shown(text), color);
  const m = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const s = new THREE.Sprite(m);
  s.renderOrder = 10;
  s.userData.aspect = aspect;
  return s;
}

function wrap(g, text, width) {
  const rows = [];
  let row = "";
  String(text)
    .split(/\s+/)
    .forEach((w) => {
      const tryRow = row ? row + " " + w : w;
      if (g.measureText(tryRow).width > width && row) {
        rows.push(row);
        row = w;
      } else row = tryRow;
    });
  if (row) rows.push(row);
  return rows;
}

function makePanel() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 600;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.363),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }),
  );
  mesh.renderOrder = 5;
  let last = "";
  function draw(title, lines, step, help) {
    const key = JSON.stringify([title, lines, step, help]);
    if (key === last) return;
    last = key;
    const g = c.getContext("2d"),
      W = c.width,
      H = c.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = "#FFFFFF";
    g.beginPath();
    g.roundRect(6, 6, W - 12, H - 12, 36);
    g.fill();
    g.strokeStyle = "rgba(99,22,84,0.16)";
    g.lineWidth = 4;
    g.stroke();
    // plum to amber stripe, as on the Studio goal card
    const st = g.createLinearGradient(0, 0, 0, H);
    st.addColorStop(0, PLUM);
    st.addColorStop(1, "#F3A328");
    g.fillStyle = st;
    g.beginPath();
    g.roundRect(6, 6, 18, H - 12, [36, 0, 0, 36]);
    g.fill();
    g.fillStyle = PLUM_DARK;
    g.font = "700 60px " + HEAD;
    g.textBaseline = "top";
    g.fillText(title, 60, 44, W - 110);
    let y = 136;
    g.font = "700 40px " + BODY;
    const maxY = step ? H - 230 : H - 130;
    (lines || []).forEach((l) => {
      g.fillStyle = l.color || PLUM;
      wrap(g, l.text, W - 110).forEach((row) => {
        if (y > maxY) return;
        g.fillText(row, 60, y);
        y += 54;
      });
      y += 8;
    });
    if (step) {
      g.fillStyle = TINT;
      g.beginPath();
      g.roundRect(54, H - 172, W - 108, 76, 38);
      g.fill();
      g.fillStyle = PLUM_DARK;
      g.font = "700 40px " + BODY;
      g.fillText(step, 84, H - 154, W - 170);
    }
    g.fillStyle = MUTE;
    g.font = "400 32px " + BODY;
    g.fillText(help, 60, H - 74, W - 110);
    tex.needsUpdate = true;
  }
  return { mesh, draw };
}

function gradientTexture(stops, w = 4, h = 256, radial = false) {
  const c = document.createElement("canvas");
  c.width = radial ? 256 : w;
  c.height = h;
  const g = c.getContext("2d");
  const gr = radial ? g.createRadialGradient(128, 128, 0, 128, 128, 128) : g.createLinearGradient(0, 0, 0, h);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr;
  g.fillRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The Studio room: a soft white-to-plum dome, a tinted floor pool and a round white plinth.
function studioRoom() {
  const room = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(40, 48, 24),
    new THREE.MeshBasicMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      map: gradientTexture([
        [0, "#FFFFFF"],
        [0.46, "#FBF7FA"],
        [0.5, "#F1E6EE"],
        [0.56, "#E7DBE3"],
        [1, "#D9C6D3"],
      ]),
    }),
  );
  dome.renderOrder = -10;
  room.add(dome);
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(3.2, 64),
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      map: gradientTexture(
        [
          [0, "rgba(99,22,84,0.20)"],
          [0.55, "rgba(99,22,84,0.08)"],
          [1, "rgba(99,22,84,0)"],
        ],
        256,
        256,
        true,
      ),
    }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.002;
  room.add(pool);
  const plinth = new THREE.Group();
  const col = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.26, 1, 48),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0 }),
  );
  col.position.y = 0.5;
  col.receiveShadow = true;
  plinth.add(col);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.205, 0.008, 8, 64),
    new THREE.MeshStandardMaterial({ color: 0x631654, roughness: 0.4 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 1;
  plinth.add(ring);
  room.add(plinth);
  return { room, plinth };
}

// A still sky of stars around the student (space scenes that bring no sky of their own).
function starfield(n) {
  const pos = new Float32Array(n * 3),
    v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).setLength(25 + Math.random() * 10);
    v.toArray(pos, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(
    g,
    new THREE.PointsMaterial({ color: 0xfff4e0, size: 0.06, sizeAttenuation: true, toneMapped: false }),
  );
}

// A slim ray from each controller (or hand), with a bright tip where it points.
function pointer() {
  const g = new THREE.Group();
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: 0xf3a328, transparent: true, opacity: 0.85 }),
  );
  line.scale.z = 2.5;
  g.add(line);
  const tip = new THREE.Mesh(
    new THREE.SphereGeometry(0.012, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xcc3054, toneMapped: false }),
  );
  tip.visible = false;
  g.add(tip);
  g.userData = { line, tip };
  return g;
}

let active = null;

async function enter(R, o) {
  if (active || !XR) return false;
  const low = ME.lowSpec(),
    still = ME.calm();
  let session;
  try {
    session = await XR.requestSession("immersive-vr", {
      optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
    });
  } catch {
    return false;
  }
  const floorSpace = !session.enabledFeatures || session.enabledFeatures.includes("local-floor");
  const { scene, content } = o;
  const save = {
    parent: content.parent,
    pos: content.position.clone(),
    quat: content.quaternion.clone(),
    scale: content.scale.clone(),
    bg: scene.background,
    hidden: (o.hide || []).map((h) => [h, h.visible]),
    xrOn: R.xr.enabled,
  };
  (o.hide || []).forEach((h) => (h.visible = false));

  const rig = new THREE.Group(); // everything we add lives here, so leaving is one remove
  scene.add(rig);
  const hold = new THREE.Group(); // the student turns and sizes this
  rig.add(hold);
  const spinner = new THREE.Group();
  hold.add(spinner);

  // put the content at the centre of `spinner`, fitted to its size in metres
  spinner.add(content);
  content.position.set(0, 0, 0);
  content.quaternion.identity();
  content.scale.set(1, 1, 1);
  content.updateMatrixWorld(true);
  let k = 1,
    half = 0.3;
  if (o.fit && o.fit.scale) {
    k = o.fit.scale;
    half = o.fit.half || 0.3;
    if (o.fit.center) content.position.copy(o.fit.center).multiplyScalar(-k);
  } else {
    const box = visibleBox(content),
      size = box.getSize(new THREE.Vector3()),
      mid = box.getCenter(new THREE.Vector3()),
      want = (o.fit && o.fit.height) || 0.62;
    k = Math.min(want / Math.max(1e-3, size.y), (want * 1.6) / Math.max(1e-3, size.x, size.z));
    content.position.copy(mid).multiplyScalar(-k);
    // the object turns, so keep the plinth clear of its widest reach, not only its height
    half = Math.max(size.y / 2, 0.3 * Math.hypot(size.x, size.z)) * k;
  }
  content.scale.setScalar(k);

  let plinth = null;
  if (o.backdrop === "space" && o.stars) rig.add(starfield(low ? 600 : 1500));
  if (o.backdrop !== "space") {
    const r = studioRoom();
    rig.add(r.room);
    plinth = r.plinth;
    scene.background = null;
  }

  const panel = o.panel ? makePanel() : null;
  if (panel) rig.add(panel.mesh);
  const labels = (o.labels || []).map((l) => {
    const s = makeLabel(l.text, l.color);
    rig.add(s);
    return { ...l, s };
  });
  let pickLabel = null;

  const ctrls = [0, 1].map((i) => {
    const c = R.xr.getController(i);
    const p = pointer();
    c.add(p);
    rig.add(c);
    const st = { c, p, held: null, src: null };
    c.addEventListener("connected", (e) => {
      st.src = e.data;
      p.visible = e.data.targetRayMode !== "gaze";
    });
    c.addEventListener("disconnected", () => (st.src = null));
    c.addEventListener("selectstart", () => {
      st.held = {
        from: c.position.clone(),
        yaw: hold.rotation.y,
        pitch: spinner.rotation.x,
        moved: 0,
      };
      MagicAudio.playSfx("tap");
    });
    c.addEventListener("selectend", () => {
      const h = st.held;
      st.held = null;
      if (h && h.moved < 0.03 && o.pick) pickAt(c);
    });
    return st;
  });

  const rc = new THREE.Raycaster();
  const m4 = new THREE.Matrix4();
  function aim(c) {
    m4.identity().extractRotation(c.matrixWorld);
    rc.ray.origin.setFromMatrixPosition(c.matrixWorld);
    rc.ray.direction.set(0, 0, -1).applyMatrix4(m4);
  }
  function pickAt(c) {
    aim(c);
    const hit = rc.intersectObjects(o.pick.targets, false)[0];
    if (!hit) return;
    const info = o.pick.onPick(hit.object);
    if (!info) return;
    MagicAudio.playSfx("pop");
    if (pickLabel) rig.remove(pickLabel.s);
    pickLabel = { ...info, s: makeLabel(info.text, info.color) };
    rig.add(pickLabel.s);
  }

  const help =
    o.help ||
    (o.step
      ? "Trigger: turn it · Stick: turn and zoom · A / B: change it"
      : "Trigger: turn it · Stick: turn and zoom · Press stick: bring it back");

  // place the object in front of the student's eyes (seated or standing)
  const head = new THREE.Vector3(),
    fwd = new THREE.Vector3();
  function place() {
    const xc = R.xr.getCamera();
    xc.getWorldPosition(head);
    xc.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const eye = floorSpace ? Math.max(0.9, head.y) : head.y;
    const dist = o.distance || 1.1;
    hold.position.set(head.x + fwd.x * dist, eye - (o.drop == null ? 0.12 : o.drop), head.z + fwd.z * dist);
    const face = Math.atan2(-fwd.x, -fwd.z);
    rig.userData.face = face;
    if (panel) {
      // to the left of the object, turned towards the student
      const side = new THREE.Vector3(-fwd.z, 0, fwd.x); // right of the view
      const pd = o.panelAt || { side: -0.62, back: -0.18, up: 0.1 };
      panel.mesh.position
        .copy(hold.position)
        .addScaledVector(side, pd.side)
        .addScaledVector(fwd, pd.back)
        .setY(hold.position.y + pd.up);
      panel.mesh.lookAt(head.x, panel.mesh.position.y, head.z);
    }
    if (plinth) {
      const top = Math.max(0.2, hold.position.y - half * zoom - 0.04);
      plinth.position.set(hold.position.x, 0, hold.position.z);
      plinth.scale.set(1, top, 1);
      plinth.children[1].scale.set(1, 1, 1 / top); // keep the ring round (its local z is up)
      plinth.visible = floorSpace;
    }
  }

  let zoom = 1,
    t = 0,
    placed = false,
    last = 0,
    stepCool = 0,
    stickCool = 0;
  const prevBtn = new Map();
  const tmp = new THREE.Vector3(),
    toHead = new THREE.Vector3(),
    wp = new THREE.Vector3();

  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 72;
    last = now;
    if (!placed) {
      place();
      placed = true;
    }
    t += still ? 0 : dt;
    if (o.tick) o.tick(still ? 0 : dt, t);

    // controllers: drag to turn, thumbstick to turn and zoom, buttons to step
    let grabbed = false;
    ctrls.forEach((st) => {
      const { c, p, held, src } = st;
      if (held) {
        grabbed = true;
        const dx = c.position.x - held.from.x,
          dy = c.position.y - held.from.y,
          dz = c.position.z - held.from.z;
        held.moved = Math.max(held.moved, Math.hypot(dx, dy, dz));
        // sideways movement in the student's view turns the object, up and down tilts it
        const face = rig.userData.face || 0;
        const side = dx * Math.cos(face) - dz * Math.sin(face);
        hold.rotation.y = held.yaw + side * 5;
        spinner.rotation.x = Math.max(-1.2, Math.min(1.2, held.pitch - dy * 4));
      }
      // ray length and tip on what it points at
      if (o.pick && p.visible) {
        aim(c);
        const hit = rc.intersectObjects(o.pick.targets, false)[0];
        p.userData.tip.visible = !!hit;
        if (hit) p.userData.tip.position.set(0, 0, -hit.distance);
        p.userData.line.scale.z = hit ? hit.distance : 2.5;
      }
      const gp = src && src.gamepad;
      if (!gp) return;
      const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] || 0,
        ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;
      if (Math.abs(ax) > 0.2) hold.rotation.y += ax * dt * 2.2;
      if (Math.abs(ay) > 0.25) {
        zoom = Math.max(0.5, Math.min(o.maxZoom || 3, zoom * (1 - ay * dt * 1.2)));
        stickCool = 0.4;
      }
      const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const was = prevBtn.get(st) || [];
      const now4 = btn(4),
        now5 = btn(5),
        now3 = btn(3);
      if (o.step && stepCool <= 0) {
        if (now4 && !was[4]) {
          o.step.set(1);
          MagicAudio.playSfx("tick", { pitch: 0.7 });
          stepCool = 0.15;
        } else if (now5 && !was[5]) {
          o.step.set(-1);
          MagicAudio.playSfx("tick", { pitch: 0.3 });
          stepCool = 0.15;
        }
      }
      if (now3 && !was[3]) {
        zoom = 1;
        hold.rotation.set(0, 0, 0);
        spinner.rotation.set(0, 0, 0);
        place();
        MagicAudio.playSfx("toggle");
      }
      prevBtn.set(st, { 3: now3, 4: now4, 5: now5 });
    });
    stepCool -= dt;
    stickCool -= dt;
    hold.scale.setScalar(zoom);
    if (!grabbed && !still && o.autoTurn) hold.rotation.y += dt * ((Math.PI * 2) / o.autoTurn);
    if (stickCool > 0 && plinth) place(); // the plinth follows the new size

    // labels follow their parts, a little towards the student; a part turned away fades its pill
    const xc = R.xr.getCamera();
    xc.getWorldPosition(head);
    rig.updateMatrixWorld(true);
    hold.getWorldPosition(wp);
    const all = pickLabel ? labels.concat([pickLabel]) : labels;
    all.forEach((l) => {
      const at = l.at && l.at();
      if (!at) {
        l.s.visible = false;
        return;
      }
      tmp.copy(at);
      toHead.copy(head).sub(tmp);
      const dist = toHead.length();
      toHead.normalize();
      const facing = toHead.dot(tmp.clone().sub(wp).normalize());
      tmp.addScaledVector(toHead, 0.04);
      l.s.position.copy(tmp);
      const hgt = 0.04 * Math.max(0.8, Math.min(2.2, dist / 0.9));
      l.s.scale.set(hgt * l.s.userData.aspect, hgt, 1);
      l.s.visible = true;
      l.s.material.opacity = l.always || facing > -0.3 || l === pickLabel ? 1 : 0.15;
    });
    // nudge pills that would touch one placed before them (zero overlap)
    const placedL = [];
    all
      .filter((l) => l.s.visible)
      .sort((a, b) => b.s.position.y - a.s.position.y)
      .forEach((l) => {
        for (const q of placedL) {
          const dy = Math.abs(l.s.position.y - q.s.position.y),
            dxz = Math.hypot(l.s.position.x - q.s.position.x, l.s.position.z - q.s.position.z),
            needY = (l.s.scale.y + q.s.scale.y) / 2 + 0.006;
          if (dy < needY && dxz < (l.s.scale.x + q.s.scale.x) / 2) l.s.position.y = q.s.position.y - needY;
        }
        placedL.push(l);
      });

    if (panel) {
      const lines = (o.panel.lines ? o.panel.lines() : []).map((l) =>
        typeof l === "string" ? { text: shown(l) } : { ...l, text: shown(l.text) },
      );
      if (pickLabel && pickLabel.lines) pickLabel.lines.forEach((x) => lines.push({ text: shown(x), color: MUTE }));
      panel.draw(
        shown(pickLabel && pickLabel.title ? pickLabel.title : o.panel.title || ""),
        lines,
        o.step ? shown(o.step.label) + ":  " + shown(o.step.get()) : "",
        shown(help),
      );
    }
    R.render(scene, o.camera);
  }

  function leave() {
    R.setAnimationLoop(null);
    save.parent ? save.parent.add(content) : scene.remove(content);
    content.position.copy(save.pos);
    content.quaternion.copy(save.quat);
    content.scale.copy(save.scale);
    scene.remove(rig);
    rig.traverse((x) => {
      if (x.geometry) x.geometry.dispose();
      if (x.material) {
        if (x.material.map) x.material.map.dispose();
        x.material.dispose();
      }
    });
    scene.background = save.bg;
    save.hidden.forEach(([h, v]) => (h.visible = v));
    R.xr.enabled = save.xrOn;
    active = null;
    if (o.onEnd) o.onEnd();
  }

  R.xr.enabled = true;
  R.xr.setReferenceSpaceType(floorSpace ? "local-floor" : "local");
  if (R.xr.setFramebufferScaleFactor) R.xr.setFramebufferScaleFactor(low ? 0.75 : 1);
  if (R.xr.setFoveation) R.xr.setFoveation(low ? 1 : 0.5);
  session.addEventListener("end", leave);
  active = { session };
  try {
    await R.xr.setSession(session);
  } catch {
    session.end().catch(() => {});
    return false;
  }
  MagicAudio.playSfx("toggle");
  R.setAnimationLoop(frame);
  return true;
}

function exit() {
  if (active && active.session) active.session.end().catch(() => {});
}

export const MagicVR = {
  supported,
  button,
  enter,
  exit,
  get active() {
    return !!active;
  },
};
if (typeof window !== "undefined") window.MagicVR = MagicVR;
