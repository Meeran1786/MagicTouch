// MagicTouch VR walk-through (2026-12-18): stand inside a place, life-size, and walk round it.
// One shared layer for every walkable world (the Taj Mahal first; the Red Fort, Qutub Minar,
// Golconda … later, each a world builder in /vr/worlds/). The world is drawn in code; this layer
// gives every world the same ways to move, the same tour guide and the same comfort settings.
//
//   import { mountWalk } from "/shared/vr-walk.js";
//   const w = mountWalk(holder, world, {
//     stops: [{ title, say, at: [x, z], look: [x, y, z], radius?, ride? }],   the guided tour
//            (world metres; ride: a part of a ride, in a cabin that stays put while the world moves:
//            no guide light, the world's onStop(i) plays it, Next / A / the auto tour moves on)
//     onStop(i),                                            a stop was reached (by jump, walk or A/B)
//   });
//   w.go(i, speak)   jump to stop i (and say it)        w.enterVR()   step inside (Quest browser)
//   w.stop()         end and free everything
//
// world (from a /vr/worlds/<name>.js build()): { root, proxies { walk, noWalk, solid }, spawn,
// fog, tick(dt, t), zones { room: (x, y, z) => inside? } (its echo), ambience [{ name, volume }],
// prepare(renderer, scene)?, onStop(i, stop)? (a stop was reached: a ride plays its part), quality(level)? (1, 2: lighter, when a headset can't keep up),
// dispose() }. Proxies are simple invisible boxes: floors and steps (walk), water (noWalk) and
// walls (solid), so moving is cheap on a headset.
//
// Ways to move (Meeran, 2026-12-18: give them all):
//   Walk  (Walk mode) left thumbstick, or with hands pinch and hold to walk where the hand
//         points · W A S D or the arrow pad (screen) · or really walk
//   Jump  (Jump mode) point and hold the trigger (or pinch, with hands); in either mode push the
//         right stick forward:
//         an arc shows where you land; let go to jump there · click the ground (screen)
//   Turn  right thumbstick (snap 30°, or smooth) · drag (screen)
//   Stand or sit  X: sitting lifts your eyes to a standing person's height
//   Comfort mode (menu, on by default): slower walking that starts and stops gently, a darker
//         edge while moving, a blink on each snap turn, steps eased, snap turning only
//   Auto tour (menu, or the page's button): the guide moves you on by itself after each stop.
//   Tour  the guide's voice (MagicAudio, the locked Kore voice) says each stop; A next, B back;
//         with the guide on, a glowing light waits at the next stop and the voice starts when you
//         get there, however you came
//   Menu  a big panel in front of you (it opens as you enter; Y shows or hides it): Walk or Jump
//         (what the left stick and the trigger do), Standing or Sitting, previous and next stop,
//         guide voice on or off, snap or smooth turn, close, leave VR. Point and pull the trigger
//         (or pinch) on a button
// Design rules: Studio palette and fonts on panels, sounds only through MagicAudio, LOW_SPEC
// draws fewer trees and no shadows, the shadows are drawn once (the sun does not move),
// prefers-reduced-motion keeps the fountains and the guide light still, the loop pauses while
// the page is hidden (ME.loop). VR is for Class 8 and above (13+).
import * as THREE from "three";
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";

const PLUM = "#631654",
  PLUM_DARK = "#3D0E37",
  MAGENTA = "#CC3054",
  GREEN = "#2FA86A",
  MUTE = "#5D5464";
const BODY = 'Carlito, Calibri, "Noto Sans Devanagari", "Noto Sans Telugu", sans-serif';
const HEAD = 'Cambria, Caladea, Georgia, "Noto Sans Devanagari", "Noto Sans Telugu", serif';
const EYE = 1.6; // a standing student's eyes, in metres
const STEP_UP = 0.65,
  STEP_DOWN = 1.3,
  BODY_R = 0.35;
const shown = (t) => {
  const s = String(t == null ? "" : t);
  try {
    return (MagicAudio.displayText && MagicAudio.displayText(s)) || s;
  } catch {
    return s;
  }
};

// ── canvas panels (menu, captions, the guide's label) ───────────────────
function wrapLines(g, text, width) {
  const out = [];
  String(text)
    .split(/\n/)
    .forEach((para) => {
      let line = "";
      para.split(/\s+/).forEach((w) => {
        const t = line ? line + " " + w : w;
        if (g.measureText(t).width > width && line) {
          out.push(line);
          line = w;
        } else line = t;
      });
      if (line) out.push(line);
    });
  return out;
}
function canvasPlane(wPx, hPx, wM) {
  const c = document.createElement("canvas");
  c.width = wPx;
  c.height = hPx;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wM, (wM * hPx) / wPx), mat);
  mesh.renderOrder = 1000;
  return { c, g: c.getContext("2d"), tex, mesh };
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// the caption under the view while the guide speaks (classrooms are noisy)
function makeCaption() {
  const p = canvasPlane(1200, 300, 0.9);
  let text = "";
  p.set = (title, say) => {
    if (title + say === text) return;
    text = title + say;
    const { g, c } = p;
    g.clearRect(0, 0, c.width, c.height);
    if (!say) {
      p.tex.needsUpdate = true;
      return;
    }
    g.font = "600 38px " + BODY;
    const lines = wrapLines(g, shown(say), c.width - 80).slice(0, 4);
    const h = 70 + lines.length * 48;
    roundRect(g, 0, c.height - h, c.width, h, 28);
    g.fillStyle = "rgba(61,14,55,0.86)";
    g.fill();
    g.fillStyle = "#F3A328";
    g.font = "700 34px " + HEAD;
    g.fillText(shown(title), 40, c.height - h + 46);
    g.fillStyle = "#fff";
    g.font = "600 38px " + BODY;
    lines.forEach((l, i) => g.fillText(l, 40, c.height - h + 96 + i * 48));
    p.tex.needsUpdate = true;
  };
  return p;
}

// a pill that floats over the next stop
function makePill(text, color) {
  const p = canvasPlane(900, 130, 1);
  const { g, c } = p;
  g.font = "700 60px " + BODY;
  const w = Math.min(c.width, g.measureText(text).width + 120);
  roundRect(g, (c.width - w) / 2, 10, w, 110, 55);
  g.fillStyle = "rgba(255,255,255,0.95)";
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.arc((c.width - w) / 2 + 52, 65, 16, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = PLUM_DARK;
  g.fillText(text, (c.width - w) / 2 + 84, 86);
  p.tex.needsUpdate = true;
  p.mesh.material.depthTest = true;
  return p;
}

// the menu: a big panel that floats in front of the student, with buttons for a laser pointer
// (controller or hand). Meeran's first headset test (2026-12-18): the ways to move must be
// choices you can see and press: Walk or Jump, Standing or Sitting.
function makeMenu() {
  const p = canvasPlane(1200, 1444, 0.95);
  p.buttons = [];
  const button = (g, b, label, { on = false, hover = false, color = PLUM, big = false } = {}) => {
    roundRect(g, b.x, b.y, b.w, b.h, b.h / 2);
    g.fillStyle = on ? color : hover ? "#F7F1F5" : "#fff";
    g.fill();
    g.lineWidth = hover ? 9 : 5;
    g.strokeStyle = color;
    g.stroke();
    g.fillStyle = on ? "#fff" : color === PLUM ? PLUM_DARK : color;
    g.font = "700 " + (big ? 52 : 46) + "px " + BODY;
    const w = g.measureText(label).width;
    g.fillText(label, b.x + (b.w - w) / 2, b.y + b.h / 2 + 16);
  };
  p.draw = (st) => {
    const { g, c } = p;
    g.clearRect(0, 0, c.width, c.height);
    roundRect(g, 0, 0, c.width, c.height, 48);
    g.fillStyle = "rgba(255,255,255,0.97)";
    g.fill();
    g.fillStyle = PLUM;
    g.font = "700 58px " + HEAD;
    g.fillText(shown(st.title), 56, 90);
    g.fillStyle = MUTE;
    g.font = "600 38px " + BODY;
    g.fillText(shown(st.where), 56, 146);
    const L = 56,
      W = (c.width - 2 * L - 30) / 2,
      R2 = L + W + 30,
      H = 112;
    const rows = [];
    const label = (y, t) => {
      g.fillStyle = PLUM_DARK;
      g.font = "700 40px " + BODY;
      g.fillText(shown(t), L, y);
    };
    label(222, "How do you want to move?");
    rows.push(["walk", L, 246, shown("Walk"), st.move === "walk"]);
    rows.push(["jump", R2, 246, shown("Jump"), st.move === "jump"]);
    label(436, "Your body");
    rows.push(["stand", L, 460, shown("Standing"), !st.seated]);
    rows.push(["sit", R2, 460, shown("Sitting"), st.seated]);
    label(650, "Tour");
    rows.push(["prev", L, 674, "◀ " + shown("Previous stop")]);
    rows.push(["next", R2, 674, shown("Next stop") + " ▶"]);
    rows.push(["guide", L, 806, shown("Guide voice") + ": " + shown(st.guide ? "On" : "Off"), st.guide]);
    rows.push(["turn", R2, 806, shown("Turn") + ": " + shown(st.smooth && !st.comfort ? "Smooth" : "Snap")]);
    rows.push(["auto", L, 938, shown("Auto tour") + ": " + shown(st.auto ? "On" : "Off"), st.auto]);
    rows.push(["restart", R2, 938, shown("Start again")]);
    rows.push(["comfort", L, 1070, shown("Comfort mode") + ": " + shown(st.comfort ? "On" : "Off"), st.comfort, true]);
    p.buttons = [];
    rows.forEach(([id, x, y, t, on, wide]) => {
      const bx = { x, y, w: wide ? 2 * W + 30 : W, h: H };
      button(g, bx, t, { on: !!on, hover: st.hover === id });
      p.buttons.push({ id, ...bx });
    });
    const close = { x: L, y: 1224, w: W, h: 150 };
    button(g, close, shown("Close menu"), { on: true, hover: st.hover === "close", color: GREEN, big: true });
    p.buttons.push({ id: "close", ...close });
    const ex = { x: R2, y: 1224, w: W, h: 150 };
    button(g, ex, shown("Leave VR"), { hover: st.hover === "exit", color: MAGENTA, big: true });
    p.buttons.push({ id: "exit", ...ex });
    p.tex.needsUpdate = true;
  };
  p.hit = (uv) => {
    const x = uv.x * p.c.width,
      y = (1 - uv.y) * p.c.height;
    const b = p.buttons.find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
    return b && b.id;
  };
  p.mesh.material.depthTest = false;
  return p;
}

// a soft glowing light (the tour guide waits there)
function glowSprite() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,250,230,1)");
  gr.addColorStop(0.25, "rgba(243,163,40,0.9)");
  gr.addColorStop(1, "rgba(243,163,40,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true, fog: false }));
  s.scale.set(1.1, 1.1, 1);
  return s;
}

// the dark edge that softens movement (comfort view) and the fade for jumps
function vignette() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const gr = g.createRadialGradient(128, 128, 40, 128, 128, 128);
  gr.addColorStop(0, "rgba(0,0,0,0)");
  gr.addColorStop(0.55, "rgba(0,0,0,0)");
  gr.addColorStop(1, "rgba(0,0,0,1)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({
      map: t,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false,
    }),
  );
  m.position.z = -0.3;
  m.renderOrder = 998;
  return m;
}
function fader() {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 16, 8),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false,
    }),
  );
  m.renderOrder = 999;
  return m;
}

// ── the walk layer ──────────────────────────────────────────────────────
export function mountWalk(holder, world, opts = {}) {
  const low = ME.lowSpec(),
    still = ME.calm(),
    // a Meta Quest (or another standalone headset): a phone's GPU drawing two eyes at 72 Hz
    quest = /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent || "");
  const stops = opts.stops || [];
  const R = new THREE.WebGLRenderer({ antialias: !low, powerPreference: "high-performance" });
  R.setPixelRatio(low ? 1 : Math.min(2, window.devicePixelRatio || 1));
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.toneMapping = THREE.ACESFilmicToneMapping;
  R.toneMappingExposure = 0.9;
  R.shadowMap.enabled = !low;
  R.shadowMap.type = quest ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap; // soft shadows cost too much there
  R.shadowMap.autoUpdate = false; // the sun stands still: draw the shadows once
  R.shadowMap.needsUpdate = true;
  holder.classList.add("vw-stage");
  holder.appendChild(R.domElement);

  const scene = new THREE.Scene();
  scene.add(world.root);
  if (world.fog) scene.fog = new THREE.Fog(world.fog.color, world.fog.near, world.fog.far);
  // reflections for the marble and the water, from the world's own sky
  const sky = world.root.children.find((c) => c.material && c.material.isShaderMaterial);
  if (sky) {
    const pm = new THREE.PMREMGenerator(R);
    const env = new THREE.Scene();
    env.add(sky.clone());
    scene.environment = pm.fromScene(env, 0.02, 0.1, 2000).texture;
    pm.dispose();
  }
  // a world may finish itself with the renderer (its water's reflection, made once)
  if (world.prepare) world.prepare(R, scene);

  const player = new THREE.Group(); // its position is the feet; the camera (eyes) is inside it
  scene.add(player);
  const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 2600);
  camera.position.y = EYE;
  player.add(camera);
  const fade = fader();
  camera.add(fade);
  const vig = vignette();
  vig.scale.setScalar(0.8); // Comfort mode starts on: a tighter edge
  camera.add(vig);
  const caption = makeCaption();
  caption.mesh.visible = false;
  scene.add(caption.mesh);

  // the guide's light and its label
  const guide = new THREE.Group();
  const orb = glowSprite();
  guide.add(orb);
  let guidePill = null;
  scene.add(guide);

  // ── moving through the proxies ──
  const P = world.proxies;
  const floorList = P.walk.concat(P.noWalk);
  const rc = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  function floorAt(x, z, fromY) {
    rc.set(new THREE.Vector3(x, fromY, z), down);
    rc.far = fromY + 60; // down to well below the river
    const h = rc.intersectObjects(floorList, false)[0];
    return h ? { y: h.point.y, water: h.object.userData.kind === "water" } : null;
  }
  const nrm = new THREE.Vector3();
  function wallHit(x, y, z, dx, dz, len) {
    rc.set(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, 0, dz).normalize());
    rc.far = len + BODY_R;
    const h = rc.intersectObjects(P.solid, false)[0];
    if (!h) return null;
    nrm.copy(h.face.normal).transformDirection(h.object.matrixWorld);
    nrm.y = 0;
    nrm.normalize();
    return nrm;
  }
  let floorY = 0;
  // move the body (at x, z) by dx, dz: slide along walls, climb steps, never into water or off an edge
  function tryMove(x, z, dx, dz) {
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) return null;
    const n = wallHit(x, floorY + 0.7, z, dx, dz, len) || wallHit(x, floorY + 1.5, z, dx, dz, len);
    if (n) {
      const d = dx * n.x + dz * n.z;
      dx -= n.x * d;
      dz -= n.z * d;
      if (Math.hypot(dx, dz) < 1e-4 || wallHit(x, floorY + 0.7, z, dx, dz, Math.hypot(dx, dz))) return null;
    }
    const f = floorAt(x + dx, z + dz, floorY + STEP_UP + 0.05);
    if (!f || f.water || f.y - floorY > STEP_UP || floorY - f.y > STEP_DOWN) return null;
    return { dx, dz, y: f.y };
  }

  // ── where the eyes are, and turning ──
  const xr = R.xr;
  const head = new THREE.Vector3();
  // in VR the headset's pose is written into the camera (local to the player) every frame
  function eyes() {
    player.updateMatrixWorld(true);
    return player.localToWorld(head.copy(camera.position));
  }
  function headYaw() {
    const q = new THREE.Quaternion();
    player.updateMatrixWorld(true);
    camera.getWorldQuaternion(q);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    return Math.atan2(-f.x, -f.z);
  }
  // turn the player round the eyes (so turning never slides you sideways)
  function turnBy(a) {
    const e = eyes().clone();
    player.rotation.y += a;
    player.updateMatrixWorld(true);
    const e2 = eyes();
    player.position.x += e.x - e2.x;
    player.position.z += e.z - e2.z;
  }
  let pitch = 0;
  function faceTo(look) {
    const e = eyes();
    const want = Math.atan2(-(look[0] - e.x), -(look[2] - e.z));
    turnBy(want - headYaw());
    if (!xr.isPresenting) {
      pitch = Math.max(-0.6, Math.min(0.6, Math.atan2(look[1] - e.y, Math.hypot(look[0] - e.x, look[2] - e.z)) * 0.6));
      camera.rotation.x = pitch;
    }
  }
  let seat = 0; // extra height while sitting (VR)
  // smooth: ease up and down steps instead of popping (Comfort mode)
  let easeFeet = false;
  function setFeet(y, smooth = false) {
    floorY = y;
    easeFeet = smooth;
    if (!smooth) player.position.y = y + seat;
  }
  // put the eyes over (x, z) on the floor there
  function placeAt(x, z) {
    const e = eyes();
    player.position.x += x - e.x;
    player.position.z += z - e.z;
    const f = floorAt(x, z, 200);
    setFeet(f ? f.y : 0);
  }

  // a jump: fade out, move, fade in (quick; reduced motion: at once)
  let fading = null;
  function jump(x, z, look, then) {
    MagicAudio.playSfx("toggle");
    if (still) {
      placeAt(x, z);
      if (look) faceTo(look);
      if (then) then();
      return;
    }
    fading = { t: 0, x, z, look, then, moved: false };
  }

  // ── the tour ──
  let cur = -1,
    guideOn = true,
    speakingTitle = "",
    speakingSay = "",
    captionUntil = 0;
  const visited = new Set();
  // Auto tour (for students who would rather not steer): when the guide has finished a stop,
  // a short pause, then on to the next one, to the end of the tour
  let autoOn = false,
    autoTimer = 0;
  function autoNext(i, wait, tries = 0) {
    clearTimeout(autoTimer);
    if (!autoOn) return;
    autoTimer = setTimeout(() => {
      if (!autoOn || cur !== i) return;
      if (MagicAudio.speaking() && tries < 60) return autoNext(i, 1000, tries + 1); // let the guide finish
      if (i + 1 < stops.length) go(i + 1);
      else setAuto(false);
    }, wait);
  }
  function setAuto(on) {
    autoOn = !!on;
    clearTimeout(autoTimer);
    // from the start (or again from the start at the end); else on from here once the guide is done
    if (autoOn) {
      if (cur < 0 || cur >= stops.length - 1) go(0);
      else autoNext(cur, 1500);
    }
    if (opts.onAuto) opts.onAuto(autoOn);
    if (menu) drawMenu();
  }
  function sayStop(i) {
    const s = stops[i];
    if (!s) return;
    speakingTitle = s.title;
    speakingSay = s.say;
    captionUntil = Infinity;
    MagicAudio.stop();
    MagicAudio.speak({ text: s.say }).then(() => {
      if (speakingSay !== s.say) return;
      captionUntil = performance.now() + 2500;
      if (cur === i) autoNext(i, 2500); // (a stop said on the way past is not where you are)
    });
  }
  function arrive(i, speak) {
    cur = i;
    visited.add(i);
    if (speak && guideOn) sayStop(i);
    // with the voice off, a reading pause instead
    else if (autoOn) autoNext(i, 4000 + (stops[i].say || "").length * 45);
    showGuide();
    if (world.onStop) world.onStop(i, stops[i]);
    if (opts.onStop) opts.onStop(i);
    if (menu) drawMenu();
  }
  function go(i, speak = true) {
    const s = stops[i];
    if (!s) return;
    // a ride (a rocket's cabin): the next part of the ride starts where you sit, no jump
    if (s.ride && cur >= 0 && stops[cur] && stops[cur].ride) {
      MagicAudio.playSfx("toggle");
      return arrive(i, speak);
    }
    jump(s.at[0], s.at[1], s.look, () => arrive(i, speak));
  }
  function nextIndex() {
    return cur + 1 < stops.length ? cur + 1 : -1;
  }
  function showGuide() {
    const n = nextIndex();
    // no light for the parts of a ride (they start with Next, A or the auto tour)
    guide.visible = guideOn && n >= 0 && !stops[n].ride;
    if (!guide.visible) return;
    const s = stops[n];
    const f = floorAt(s.at[0], s.at[1], 200);
    guide.position.set(s.at[0], (f ? f.y : 0) + 1.5, s.at[1]);
    if (guidePill) {
      guide.remove(guidePill.mesh);
      guidePill.mesh.geometry.dispose();
      guidePill.mesh.material.map.dispose();
    }
    guidePill = makePill(shown("Next") + ": " + shown(s.title), "#F3A328");
    guidePill.mesh.position.y = 0.9;
    guide.add(guidePill.mesh);
  }

  // ── sounds of the place: birds and a light wind, quiet, under the voice ──
  const amb = [];
  function ambience(on) {
    amb.splice(0).forEach((h) => h && h.stop && h.stop());
    if (!on) return;
    (
      world.ambience || [
        { name: "bird", volume: 0.12 },
        { name: "wind", volume: 0.07 },
      ]
    ).forEach((a) => amb.push(MagicAudio.playTheme({ name: a.name, loop: true, volume: a.volume })));
  }

  // ── on the screen (preview, the wall): drag to look, click to jump, keys or the pad to walk ──
  const keys = new Set();
  const pad = document.createElement("div");
  pad.className = "vw-pad";
  const padState = { f: 0, t: 0 };
  [
    ["vw-up", "▲", "Walk forward", { f: 1 }],
    ["vw-left", "◀", "Turn left", { t: 1 }],
    ["vw-right", "▶", "Turn right", { t: -1 }],
    ["vw-down", "▼", "Walk back", { f: -1 }],
  ].forEach(([cls, sym, label, v]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "vw-pad-b " + cls;
    b.textContent = sym;
    b.setAttribute("aria-label", label);
    const on = (e) => {
      e.preventDefault();
      e.stopPropagation();
      Object.assign(padState, v);
    };
    const off = () => Object.assign(padState, { f: v.f ? 0 : padState.f, t: v.t ? 0 : padState.t });
    b.addEventListener("pointerdown", on);
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => b.addEventListener(ev, off));
    pad.appendChild(b);
  });
  holder.appendChild(pad);
  const hint = document.createElement("div");
  hint.className = "vw-hint";
  hint.textContent = shown("Drag to look · click the ground to jump there · W A S D or the arrows to walk");
  holder.appendChild(hint);

  const dom = R.domElement;
  dom.tabIndex = 0;
  let drag = null;
  dom.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0, yaw: player.rotation.y, pitch };
    dom.setPointerCapture(e.pointerId);
    dom.focus();
  });
  dom.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
    if (drag.moved > 6) {
      turnBy(drag.yaw + dx * 0.005 - player.rotation.y);
      pitch = Math.max(-1.2, Math.min(1.2, drag.pitch + dy * 0.004));
      camera.rotation.x = pitch;
    }
  });
  const ndc = new THREE.Vector2();
  dom.addEventListener("pointerup", (e) => {
    const d = drag;
    drag = null;
    if (!d || d.moved > 6) return;
    const r = dom.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    rc.setFromCamera(ndc, camera);
    rc.far = 400;
    const h = rc.intersectObjects(floorList.concat(P.solid), false)[0];
    if (h && h.object.userData.kind === "walk" && h.face && Math.abs(h.face.normal.y) > 0.5) jump(h.point.x, h.point.z);
    else MagicAudio.playSfx("wrong");
  });
  const kd = (e) => {
    if (!document.activeElement || document.activeElement === document.body || document.activeElement === dom) {
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        keys.add(k);
        e.preventDefault();
      }
    }
  };
  const ku = (e) => keys.delete(e.key.toLowerCase());
  window.addEventListener("keydown", kd);
  window.addEventListener("keyup", ku);

  function size() {
    const w = holder.clientWidth || 800,
      h = holder.clientHeight || 450;
    R.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(size);
  ro.observe(holder);
  size();

  // ── each frame (screen and VR) ──
  let t = 0;
  const fwd = new THREE.Vector3();
  function common(dt) {
    t += still ? 0 : dt;
    if (world.tick) world.tick(still ? 0 : dt, t, player.position);
    if (easeFeet) {
      const want = floorY + seat,
        py = player.position.y;
      player.position.y = Math.abs(want - py) < 0.005 ? want : py + (want - py) * Math.min(1, dt * 9);
    }
    // the room the visitor stands in: its echo (the domed hall rings for seconds)
    if (world.zones) {
      const ey = player.position.y + (camera.position.y || EYE);
      const room = Object.keys(world.zones).find((n) => world.zones[n](player.position.x, ey, player.position.z));
      MagicAudio.setRoom(room || null);
    }
    // the fade of a jump
    if (fading) {
      fading.t += dt;
      const k = fading.t / 0.18;
      if (!fading.moved && k >= 1) {
        placeAt(fading.x, fading.z);
        if (fading.look) faceTo(fading.look);
        fading.moved = true;
        fading.t = 0;
      }
      fade.material.opacity = fading.moved ? Math.max(0, 1 - fading.t / 0.22) : Math.min(1, k);
      if (fading.moved && fading.t >= 0.22) {
        const then = fading.then;
        fading = null;
        fade.material.opacity = 0;
        if (then) then();
      }
    }
    // the guide light bobs; get close and the guide speaks (however you came)
    if (guide.visible) {
      orb.position.y = still ? 0 : Math.sin(t * 2) * 0.12;
      if (guidePill) guidePill.mesh.quaternion.copy(camera.getWorldQuaternion(new THREE.Quaternion()));
      const e = eyes(),
        n = nextIndex();
      if (n >= 0 && !fading && Math.hypot(e.x - stops[n].at[0], e.z - stops[n].at[1]) < (stops[n].radius || 5)) {
        MagicAudio.playSfx("pop");
        arrive(n, true);
      }
    }
    // keep the feet on the floor (steps, the platform) as the eyes move about (room-scale too)
    const e = eyes();
    const f = floorAt(e.x, e.z, floorY + STEP_UP + 0.05);
    if (f && !f.water && Math.abs(f.y - floorY) < STEP_DOWN) setFeet(floorY + (f.y - floorY) * Math.min(1, dt * 12));
    // the caption follows the voice
    if (xr.isPresenting) {
      const showCap = performance.now() < captionUntil && speakingSay;
      caption.mesh.visible = !!showCap;
      if (showCap) {
        caption.set(speakingTitle, speakingSay);
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        fwd.normalize();
        const want = e.clone().addScaledVector(fwd, 1.25);
        want.y = e.y - 0.42;
        caption.mesh.position.lerp(want, caption.mesh.userData.placed ? Math.min(1, dt * 2.5) : 1);
        caption.mesh.userData.placed = true;
        caption.mesh.lookAt(e.x, caption.mesh.position.y + 0.15, e.z);
      }
    }
  }
  // walk by dx, dz from where the eyes are
  function walk(dx, dz) {
    const e = eyes();
    const m = tryMove(e.x, e.z, dx, dz);
    if (!m) return false;
    player.position.x += m.dx;
    player.position.z += m.dz;
    setFeet(m.y, state.comfort);
    return true;
  }

  function screenFrame(dt) {
    let f = padState.f,
      tt = padState.t,
      s = 0;
    if (keys.has("w") || keys.has("arrowup")) f = 1;
    if (keys.has("s") || keys.has("arrowdown")) f = -1;
    if (keys.has("arrowleft")) tt = 1;
    if (keys.has("arrowright")) tt = -1;
    if (keys.has("a")) s = -1;
    if (keys.has("d")) s = 1;
    if (tt) turnBy(tt * dt * 1.4);
    if (f || s) {
      const y = player.rotation.y,
        sp = 3.2 * dt;
      walk((-Math.sin(y) * f + Math.cos(y) * s) * sp, (-Math.cos(y) * f - Math.sin(y) * s) * sp);
    }
    common(dt);
    if (R.shadowMap.enabled && frames++ < 3) R.shadowMap.needsUpdate = true;
    R.render(scene, camera);
  }
  let frames = 0;
  let stopLoop = ME.loop(holder, screenFrame);

  // ── VR ──
  let session = null,
    menu = null,
    ctrls = [];
  const state = { move: "walk", seated: false, smooth: false, comfort: true, hover: null };
  function drawMenu() {
    if (!menu) return;
    menu.draw({
      title: opts.title || "",
      where: cur >= 0 ? cur + 1 + " / " + stops.length + ": " + stops[cur].title : "",
      guide: guideOn,
      auto: autoOn,
      move: state.move,
      seated: state.seated,
      smooth: state.smooth,
      comfort: state.comfort,
      hover: state.hover,
    });
  }
  // Comfort mode (Meeran, 2026-12-19: some people feel a little sick walking with the stick):
  // slower walking that starts and stops gently, a tighter, darker edge while moving, a short blink
  // on each snap turn, steps eased, and snap turning only. On by default.
  function setComfort(on) {
    state.comfort = !!on;
    if (on) state.smooth = false;
    vig.scale.setScalar(on ? 0.8 : 1);
    drawMenu();
  }
  function setSeated(on) {
    state.seated = on;
    if (on) {
      const local = camera.position.y; // eye height above the real floor
      seat = Math.max(0, Math.min(0.9, EYE - local));
    } else seat = 0;
    setFeet(floorY);
    MagicAudio.playSfx("toggle");
    drawMenu();
  }
  // the menu floats 1.1 m in front of the eyes, a little low, facing you; it moves with you
  function openMenu(on) {
    if (!menu) return;
    menu.mesh.visible = on;
    if (!on) return;
    player.updateMatrixWorld(true);
    const e = camera.position,
      q = new THREE.Quaternion();
    camera.getWorldQuaternion(q);
    const yaw = headYaw() - player.rotation.y;
    menu.mesh.position.set(e.x - Math.sin(yaw) * 1.1, e.y - 0.2, e.z - Math.cos(yaw) * 1.1);
    menu.mesh.rotation.set(-0.12, yaw, 0, "YXZ");
    drawMenu();
  }
  function press(id) {
    MagicAudio.playSfx("tap");
    if (id === "walk" || id === "jump") state.move = id;
    else if (id === "stand") state.seated && setSeated(false);
    else if (id === "sit") !state.seated && setSeated(true);
    else if (id === "guide") {
      guideOn = !guideOn;
      if (!guideOn) MagicAudio.stop();
      showGuide();
    } else if (id === "auto") setAuto(!autoOn);
    else if (id === "restart") {
      autoOn = false;
      clearTimeout(autoTimer);
      go(0);
    } else if (id === "next") go(Math.min(stops.length - 1, cur + 1));
    else if (id === "prev") go(Math.max(0, cur - 1));
    else if (id === "turn") {
      // smooth turning is the hardest on the stomach: choosing it leaves Comfort mode
      state.smooth = state.comfort ? true : !state.smooth;
      if (state.smooth) setComfort(false);
    } else if (id === "comfort") setComfort(!state.comfort);
    else if (id === "close") openMenu(false);
    else if (id === "exit") session && session.end();
    drawMenu();
  }

  // the jump arc: a throw from the hand, the first proxy it meets is where you land
  const ARC_N = 32;
  const arcGeo = new THREE.BufferGeometry().setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(ARC_N * 3), 3),
  );
  const arcLine = new THREE.Line(
    arcGeo,
    new THREE.LineBasicMaterial({ color: 0x2fa86a, transparent: true, opacity: 0.9, fog: false }),
  );
  arcLine.frustumCulled = false;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.4, 32),
    new THREE.MeshBasicMaterial({ color: 0x2fa86a, fog: false, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  const arc = new THREE.Group();
  arc.add(arcLine, ring);
  arc.visible = false;
  scene.add(arc);
  const o = new THREE.Vector3(),
    v = new THREE.Vector3(),
    p0 = new THREE.Vector3(),
    p1 = new THREE.Vector3();
  function aimArc(c) {
    c.getWorldPosition(o);
    v.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(9);
    const pos = arcGeo.attributes.position;
    let hit = null,
      n = ARC_N;
    p0.copy(o);
    const all = floorList.concat(P.solid);
    for (let i = 1; i < ARC_N; i++) {
      const tt = i * 0.07;
      p1.set(o.x + v.x * tt, o.y + v.y * tt - 4.9 * tt * tt, o.z + v.z * tt);
      const seg = p1.clone().sub(p0);
      rc.set(p0, seg.clone().normalize());
      rc.far = seg.length();
      const h = rc.intersectObjects(all, false)[0];
      pos.setXYZ(i - 1, p0.x, p0.y, p0.z);
      if (h) {
        hit = h;
        pos.setXYZ(i, h.point.x, h.point.y, h.point.z);
        n = i + 1;
        break;
      }
      p0.copy(p1);
      pos.setXYZ(i, p1.x, p1.y, p1.z);
    }
    for (let i = n; i < ARC_N; i++) pos.setXYZ(i, pos.getX(n - 1), pos.getY(n - 1), pos.getZ(n - 1));
    pos.needsUpdate = true;
    arcGeo.setDrawRange(0, n);
    const ok = !!hit && hit.object.userData.kind === "walk" && hit.face && Math.abs(hit.face.normal.y) > 0.5;
    const col = ok ? 0x2fa86a : 0xcc3054;
    arcLine.material.color.setHex(col);
    ring.material.color.setHex(col);
    ring.visible = !!hit;
    if (hit) ring.position.copy(hit.point).add(new THREE.Vector3(0, 0.03, 0));
    arc.visible = true;
    return ok ? hit.point.clone() : null;
  }

  function pointer() {
    const g = new THREE.Group();
    const line = new THREE.Mesh(
      new THREE.CylinderGeometry(0.003, 0.003, 1, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }),
    );
    line.rotation.x = Math.PI / 2;
    line.position.z = -0.5;
    g.add(line);
    g.userData.line = line;
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xcc3054, depthTest: false }),
    );
    dot.renderOrder = 1001;
    dot.visible = false;
    g.add(dot);
    g.userData.dot = dot;
    return g;
  }

  async function enterVR() {
    if (session || !navigator.xr) return false;
    try {
      session = await navigator.xr.requestSession("immersive-vr", {
        optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
      });
    } catch {
      session = null;
      return false;
    }
    stopLoop();
    xr.enabled = true;
    xr.setReferenceSpaceType("local-floor");
    if (xr.setFramebufferScaleFactor) xr.setFramebufferScaleFactor(low ? 0.75 : 1);
    if (xr.setFoveation) xr.setFoveation(1);
    // a steady 72 Hz (the Quest may offer 90 or 120, which halves the time for each frame)
    try {
      const rates = session.supportedFrameRates;
      if (session.updateTargetFrameRate && rates && [...rates].includes(72)) session.updateTargetFrameRate(72);
    } catch {
      /* not offered */
    }
    qSlow = 0;
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
    menu = makeMenu();
    menu.mesh.visible = false;
    player.add(menu.mesh);
    ctrls = [0, 1].map((i) => {
      const c = xr.getController(i);
      const p = pointer();
      c.add(p);
      player.add(c);
      const st = { c, p, src: null, hand: "", aiming: false, was: {} };
      c.addEventListener("connected", (e) => {
        st.src = e.data;
        st.hand = e.data.handedness;
      });
      c.addEventListener("disconnected", () => (st.src = null));
      c.addEventListener("selectstart", () => {
        const id = menuHit(st);
        if (id) {
          press(id);
          st.menuPress = true;
          return;
        }
        if (menu && menu.mesh.visible && st.onMenu) return (st.menuPress = true); // between buttons
        // hands have no stick: in Walk mode, pinch and hold to walk where the hand points
        if (state.move === "walk" && st.src && st.src.hand) st.handWalk = true;
        else st.aiming = state.move === "jump" || !st.src || !st.src.gamepad;
      });
      c.addEventListener("selectend", () => {
        if (st.menuPress) return (st.menuPress = false);
        st.handWalk = false;
        st.aiming = false;
        const to = st.target;
        arc.visible = false;
        if (to) jump(to.x, to.z);
      });
      return st;
    });
    session.addEventListener("end", leave);
    try {
      await xr.setSession(session);
    } catch {
      leave();
      return false;
    }
    ambience(true);
    R.shadowMap.needsUpdate = true;
    MagicAudio.playSfx("toggle");
    if (cur < 0 && stops.length) arrive(0, true);
    else showGuide();
    R.setAnimationLoop(vrFrame);
    // the menu greets you once the headset has placed your eyes
    setTimeout(() => session && openMenu(true), 600);
    return true;
  }
  // ── keeping up on the headset: if frames take too long for a few seconds, step the quality
  // down (shadows off, then a shorter view distance through the world's own quality(level)),
  // never back up in the same visit, so the picture does not flicker between the two
  let qLevel = 0,
    qSlow = 0,
    qAvg = 1 / 72;
  function keepPace(raw) {
    if (raw <= 0 || raw > 0.5) return; // a pause (the menu of the headset), not a slow frame
    qAvg += (raw - qAvg) * 0.05;
    qSlow = qAvg > 1 / 58 ? qSlow + raw : Math.max(0, qSlow - raw);
    if (qSlow < 3 || qLevel >= 2) return;
    qSlow = 0;
    qLevel++;
    if (qLevel === 1 && R.shadowMap.enabled) {
      R.shadowMap.enabled = false;
      scene.traverse((o) => o.material && (o.material.needsUpdate = true));
    }
    if (world.quality) world.quality(qLevel);
  }
  const uv = new THREE.Vector2();
  function menuHit(st) {
    st.onMenu = null;
    if (!menu || !menu.mesh.visible) return null;
    const c = st.c;
    const q = c.getWorldQuaternion(new THREE.Quaternion());
    rc.set(c.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, -1).applyQuaternion(q));
    rc.far = 4;
    const h = rc.intersectObject(menu.mesh, false)[0];
    if (!h) return null;
    st.onMenu = h.distance;
    uv.copy(h.uv);
    return menu.hit(uv);
  }
  function stickJump(st, ay) {
    if (ay < -0.7) {
      st.stickAim = true;
      st.target = aimArc(st.c);
    } else if (st.stickAim && ay > -0.3) {
      st.stickAim = false;
      arc.visible = false;
      if (st.target) jump(st.target.x, st.target.z);
      st.target = null;
    }
  }
  let last = 0;
  const snapReady = { l: true, r: true };
  let blink = 0;
  function vrFrame(now) {
    const raw = last ? (now - last) / 1000 : 1 / 72;
    const dt = Math.min(0.05, raw);
    last = now;
    keepPace(raw);
    let moving = 0;
    state.hover = null;
    ctrls.forEach((st) => {
      const gp = st.src && st.src.gamepad;
      // pointing at the menu lights its button; aiming shows the arc
      const hov = menuHit(st);
      if (hov) state.hover = hov;
      // the laser stops on the menu, with a dot where it points
      const d = st.onMenu || 1;
      st.p.userData.line.scale.y = d;
      st.p.userData.line.position.z = -d / 2;
      st.p.userData.dot.visible = !!st.onMenu;
      st.p.userData.dot.position.z = -d;
      if (st.aiming && !st.onMenu) st.target = aimArc(st.c);
      if (st.handWalk) {
        const f = new THREE.Vector3(0, 0, -1).applyQuaternion(st.c.getWorldQuaternion(new THREE.Quaternion()));
        f.y = 0;
        if (f.lengthSq() > 1e-4) {
          f.normalize().multiplyScalar((state.comfort ? 1 : 1.4) * dt);
          if (walk(f.x, f.z)) moving = 1;
        }
      }
      if (!gp) return;
      const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] || 0,
        ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;
      const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const pressed = (i) => btn(i) && !st.was[i];
      if (st.hand === "left") {
        // walk where you look (Walk), or push forward to aim a jump (Jump)
        if (state.move === "jump") stickJump(st, ay);
        else {
          // Comfort mode: slower, no running, and the pace builds up and dies away gently
          const on = Math.hypot(ax, ay) > 0.15;
          const top = state.comfort ? 1.1 : btn(1) ? 3 : 1.6; // hold the grip to walk faster
          st.pace = state.comfort ? (st.pace || 0) + ((on ? 1 : 0) - (st.pace || 0)) * Math.min(1, dt * 4) : on ? 1 : 0;
          if (on) st.dir = [ax, ay];
          if (st.pace > 0.02 && st.dir) {
            const [dx, dy] = st.dir,
              y = headYaw(),
              sp = top * st.pace * dt;
            if (walk((-Math.sin(y) * -dy + Math.cos(y) * dx) * sp, (-Math.cos(y) * -dy - Math.sin(y) * dx) * sp))
              moving = Math.hypot(dx, dy) * st.pace;
          }
        }
        if (pressed(4)) setSeated(!state.seated); // X
        if (pressed(5)) {
          openMenu(!menu.mesh.visible); // Y
          MagicAudio.playSfx("tap");
        }
      } else {
        // turn: snap 30° or smooth
        if (state.smooth && !state.comfort) {
          if (Math.abs(ax) > 0.2) {
            turnBy(-ax * dt * 1.8);
            moving = Math.max(moving, Math.abs(ax) * 0.8);
          }
        } else if (Math.abs(ax) > 0.7 && snapReady.r) {
          turnBy(ax > 0 ? -Math.PI / 6 : Math.PI / 6);
          if (state.comfort) blink = 0.12; // a blink hides the turn
          snapReady.r = false;
          MagicAudio.playSfx("tick", { pitch: 0.5 });
        } else if (Math.abs(ax) < 0.3) snapReady.r = true;
        // push the stick forward to aim a jump, let go to land (in either mode)
        stickJump(st, ay);
        if (pressed(4)) go(Math.min(stops.length - 1, cur + 1)); // A
        if (pressed(5)) go(Math.max(0, cur - 1)); // B
      }
      st.was = { 1: btn(1), 4: btn(4), 5: btn(5) };
    });
    if (!ctrls.some((s) => s.aiming || s.stickAim)) arc.visible = false;
    // the dark edge while moving: always a little, stronger and tighter in Comfort mode
    const edge = state.comfort ? 0.95 : 0.6;
    vig.material.opacity = Math.min(
      edge,
      vig.material.opacity +
        (Math.min(1, moving) * edge - vig.material.opacity) * Math.min(1, dt * (state.comfort ? 10 : 6)),
    );
    if (blink > 0) {
      blink -= dt;
      if (!fading) fade.material.opacity = Math.max(0, blink / 0.12) * 0.9;
    }
    if (menu && state.hover !== menu.lastHover) {
      menu.lastHover = state.hover;
      drawMenu();
    }
    common(dt);
    R.render(scene, camera);
  }
  function leave() {
    R.setAnimationLoop(null);
    ctrls.forEach((s) => player.remove(s.c));
    ctrls = [];
    if (menu) {
      menu.mesh.removeFromParent();
      menu.mesh.geometry.dispose();
      menu.tex.dispose();
      menu = null;
    }
    arc.visible = false;
    caption.mesh.visible = false;
    vig.material.opacity = 0;
    seat = 0;
    state.seated = false;
    session = null;
    xr.enabled = false;
    ambience(false);
    camera.position.set(0, EYE, 0);
    camera.rotation.set(pitch, 0, 0);
    setFeet(floorY);
    size();
    last = 0;
    stopLoop = ME.loop(holder, screenFrame);
  }

  // start at the world's spawn, facing its view
  const sp = world.spawn || { x: 0, z: 0, look: [0, EYE, -10] };
  placeAt(sp.x, sp.z);
  faceTo(sp.look);
  showGuide();

  return {
    go,
    enterVR,
    get index() {
      return cur;
    },
    set guide(on) {
      guideOn = !!on;
      showGuide();
    },
    get auto() {
      return autoOn;
    },
    set auto(on) {
      setAuto(on);
    },
    // the quality step the headset has settled on (0 = full; see vrFrame)
    get quality() {
      return qLevel;
    },
    renderer: R,
    // stand somewhere and look at a point (for the authoring view and tests)
    view(x, z, look) {
      placeAt(x, z);
      if (look) faceTo(look);
    },
    // where the student is (for the authoring view and tests)
    where() {
      const e = eyes();
      return { x: e.x, y: e.y, z: e.z, floor: floorY, yaw: player.rotation.y };
    },
    stop() {
      clearTimeout(autoTimer);
      autoOn = false;
      if (session) session.end().catch(() => {});
      stopLoop();
      ro.disconnect();
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      MagicAudio.stop();
      MagicAudio.setRoom(null);
      ambience(false);
      world.dispose && world.dispose();
      if (scene.environment) scene.environment.dispose();
      R.dispose();
      holder.innerHTML = "";
      holder.classList.remove("vw-stage");
    },
  };
}

// the VR menu panel, for its own check (tests and the authoring view)
export { makeMenu as menuPanel };
