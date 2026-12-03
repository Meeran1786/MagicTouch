// MagicBook AR: a printed MagicBook page seen through a phone camera. A glowing portal opens
// exactly over the page's picture and the 3D model rises out of it. The pages, and where the
// picture sits on them, are data (book.json); the 3D models are the same ones the wall's space
// activities and the hologram page use (engine/js/space). Image tracking is MindAR (MIT,
// vendored in /vendor/mindar), so it runs with no internet.
import * as THREE from "three";
import { MindARThree } from "/vendor/mindar/mindar-image-three.prod.js";
import { buildSolar, buildSingle } from "/engine/js/space/space.js";
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { loadAnimal } from "./animals.js";

const $ = (id) => document.getElementById(id);
const low = ME.lowSpec(),
  calm = ME.calm();

ME.soundButton($("tools"));

// How an animal stands: "face" (default) turns it up toward the phone, so a page seen from straight
// above (or a page on a screen, or a book turned round) still shows the animal's front, upright on
// the phone; "page" stands it straight up out of the paper, as on a table seen from the side.
let view = localStorage.getItem("mbView") === "page" ? "page" : "face";
ME.toggle(
  $("view"),
  [
    { id: "face", label: "Face me" },
    { id: "page", label: "On the page" },
  ],
  view,
  (id) => {
    view = id;
    localStorage.setItem("mbView", id);
    MagicAudio.playSfx("toggle");
  },
);

// The camera opens only on a secure page (https or localhost).
if (!window.isSecureContext) {
  const https = `https://${location.hostname}:8443${location.pathname}`;
  $("note").innerHTML = `The camera needs the secure address:<br /><a href="${https}">${https}</a>`;
}

// Which book: ?book=animals, or the button picked on the start card.
const BOOKS = { space: "book.json", animals: "animals.json" };
let book = null;

// Every book as a list of pages, each with spots: { x, y, r } in pixels of the printed page art
// and what stands there (a space model in a portal, or an animal on a grass patch).
function spotsOf(b) {
  b.pages.forEach((p) => {
    if (!p.spots) {
      const st = b.stage;
      p.spots = [{ id: p.id, x: st.cx, y: st.cy, r: st.r, cover: "portal", space: p.model, word: p.title, say: p.say }];
    }
  });
  b.w = b.w || b.stage.w;
  b.h = b.h || b.stage.h;
  return b;
}

// Half the size of each model as built (largest orbit or ring), so it can be fitted to the portal.
const EXTENT = { solar: 66, earth: 9.2, saturn: 9.3, jupiter: 4.2, sun: 7 };

const ease = (t) => 1 - Math.pow(1 - t, 3);
const springy = (t) => (calm ? 1 : 1 + Math.sin(t * Math.PI * 2.4) * Math.exp(-5 * t) * 0.28);

// The portal: a disc of deep space with the page's own magenta and plum rings, laid exactly over
// the printed picture so the flat picture never shows through under the 3D model.
function portalTexture(seed) {
  const n = 512,
    c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d"),
    m = n / 2;
  g.fillStyle = "#631654";
  g.beginPath();
  g.arc(m, m, m, 0, 7);
  g.fill();
  g.fillStyle = "#cc3054";
  g.beginPath();
  g.arc(m, m, m * (390 / 402), 0, 7);
  g.fill();
  const sky = g.createRadialGradient(m, m * 0.9, 10, m, m, m * (380 / 402));
  sky.addColorStop(0, "#2a0f45");
  sky.addColorStop(0.7, "#0c0418");
  sky.addColorStop(1, "#05020a");
  g.fillStyle = sky;
  g.beginPath();
  g.arc(m, m, m * (380 / 402), 0, 7);
  g.fill();
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 160; k++) {
    const a = rnd() * 6.283,
      d = Math.sqrt(rnd()) * m * 0.9;
    g.globalAlpha = 0.35 + rnd() * 0.65;
    g.fillStyle = ["#ffffff", "#fbd064", "#ffd6e6"][k % 3];
    g.beginPath();
    g.arc(m + Math.cos(a) * d, m + Math.sin(a) * d, 0.8 + rnd() * 1.6, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d"),
    grad = g.createRadialGradient(128, 128, 96, 128, 128, 128);
  grad.addColorStop(0, "rgba(243,163,40,0)");
  grad.addColorStop(0.15, "rgba(243,163,40,0.75)");
  grad.addColorStop(1, "rgba(204,48,84,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function shadowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d"),
    grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, "rgba(0,0,0,0.6)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function grassTexture(seed, ringOut) {
  const n = 512,
    c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d"),
    m = n / 2,
    inner = m * ringOut;
  // the page's own rings (amber, then white) so the cover meets the paper without a seam
  g.fillStyle = "#f3a328";
  g.beginPath();
  g.arc(m, m, m, 0, 7);
  g.fill();
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.arc(m, m, m * (ringOut + (1 - ringOut) * 0.55), 0, 7);
  g.fill();
  const grd = g.createRadialGradient(m, m * 0.85, 10, m, m, inner);
  grd.addColorStop(0, "#9ed36a");
  grd.addColorStop(0.75, "#5fae46");
  grd.addColorStop(1, "#3f8f3a");
  g.fillStyle = grd;
  g.beginPath();
  g.arc(m, m, inner, 0, 7);
  g.fill();
  g.save();
  g.beginPath();
  g.arc(m, m, inner, 0, 7);
  g.clip();
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 900; k++) {
    const a = rnd() * 6.283,
      d = Math.sqrt(rnd()) * inner,
      x = m + Math.cos(a) * d,
      y = m + Math.sin(a) * d,
      h = 6 + rnd() * 12;
    g.strokeStyle = ["#2f7d32", "#7cc576", "#4c9a3c", "#b6e08a"][k % 4];
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + (rnd() - 0.5) * 6, y - h * 0.6, x + (rnd() - 0.5) * 8, y - h);
    g.stroke();
  }
  for (let k = 0; k < 14; k++) {
    const a = rnd() * 6.283,
      d = (0.35 + rnd() * 0.6) * inner;
    g.fillStyle = k % 2 ? "#fbd064" : "#ffffff";
    g.beginPath();
    g.arc(m + Math.cos(a) * d, m + Math.sin(a) * d, 4, 0, 7);
    g.fill();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A few soft grass tufts round the patch that sway (two crossed blades each).
function tuftTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d");
  for (let k = 0; k < 9; k++) {
    g.strokeStyle = ["#2f7d32", "#5fae46", "#7cc576"][k % 3];
    g.lineWidth = 3;
    g.beginPath();
    const x = 12 + k * 5;
    g.moveTo(x, 64);
    g.quadraticCurveTo(x + (k % 2 ? 6 : -6), 34, x + (k - 4) * 2.5, 6 + (k % 3) * 8);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let TUFT = null;

// One spot on a page: its cover over the printed picture and the live 3D thing standing in it.
function buildSpot(b, q, i) {
  const R = q.r / b.w;
  const spot = new THREE.Group();
  spot.position.set((q.x - b.w / 2) / b.w, -(q.y - b.h / 2) / b.w, 0);
  const it = { q, spot, R, tufts: [], tap: 9 };
  const grass = q.cover === "grass";
  // the cover reaches over the printed rings: portal rings end at r; grass rings at r + 18 px
  const coverR = grass ? (q.r + 19) / b.w : R * 1.005;
  it.portal = new THREE.Mesh(
    new THREE.CircleGeometry(coverR, 96),
    new THREE.MeshBasicMaterial({
      map: grass ? grassTexture(911 + i * 17, q.r / (q.r + 19)) : portalTexture(4242 + i * 31),
      toneMapped: false,
    }),
  );
  it.portal.position.z = 0.001;
  spot.add(it.portal);
  it.glow = new THREE.Mesh(
    new THREE.PlaneGeometry(R * 2.7, R * 2.7),
    new THREE.MeshBasicMaterial({
      map: glowTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    }),
  );
  it.glow.position.z = 0.0005;
  if (!grass) spot.add(it.glow);
  it.shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(R * 1.3, R * 1.3),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }),
  );
  it.shadow.position.z = 0.002;
  spot.add(it.shadow);
  // an invisible box to tap
  const hit = new THREE.Mesh(
    new THREE.BoxGeometry(R * 1.8, R * 1.8, R * 1.8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit.position.z = R * 0.9;
  hit.userData.spot = it;
  it.hit = hit;
  it.model = new THREE.Group();
  spot.add(it.model);
  if (grass) {
    // the animal's own frame (y up, facing +z), turned each frame to face the phone (see the loop);
    // its tap box turns with it
    it.pose = new THREE.Group();
    it.pose.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    it.model.add(it.pose);
    hit.position.set(0, R * 0.75, 0);
    it.pose.add(hit);
  } else spot.add(hit);
  if (grass) {
    TUFT = TUFT || tuftTexture();
    const n = low ? 5 : 10;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + 0.3,
        h = R * (0.16 + 0.08 * ((k * 7) % 3));
      const tuft = new THREE.Group();
      for (const r of [0, Math.PI / 2]) {
        const blade = new THREE.Mesh(
          new THREE.PlaneGeometry(h, h),
          new THREE.MeshBasicMaterial({ map: TUFT, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }),
        );
        blade.position.z = h / 2;
        blade.rotation.x = Math.PI / 2;
        blade.rotation.y = r;
        tuft.add(blade);
      }
      tuft.position.set(Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86, 0.002);
      tuft.userData.phase = k * 1.7;
      spot.add(tuft);
      it.tufts.push(tuft);
    }
    it.lift = 0.003;
    it.ready = loadAnimal(q.animal, R * 1.55).then((a) => {
      it.turn = q.animal.turn ?? 0.6; // a three-quarter view, like the printed sketch
      a.root.rotation.y = it.turn;
      it.spin = a.root; // a sideways drag turns it round
      it.pose.add(a.root);
      it.S = { update: (dt) => a.mixer.update(dt) };
    });
  } else {
    const holder = new THREE.Group(),
      fake = { scene: holder, view: {} };
    const S = q.space === "solar" ? buildSolar(fake, { holo: true }) : buildSingle(fake, q.space);
    if (q.space === "solar") {
      S.root.remove(S.root.children[0]); // no starfield above a page
      // planets drawn bigger than true scale, so they read on a phone (the orbits stay true)
      S.bodies.forEach((x) => x.holder.scale.setScalar(x.p.id === "sun" ? 1.35 : 2.4));
      holder.rotation.x = Math.PI / 2 - 0.35; // orbits nearly flat on the page, tipped to the reader
    } else holder.rotation.x = Math.PI / 2; // the models are y-up; the page's "up" is +z
    holder.scale.setScalar((R * (q.space === "solar" ? 0.98 : 0.9)) / (EXTENT[q.space] || 6));
    it.lift = q.space === "solar" ? R * 0.12 : R * 0.55;
    it.model.add(holder);
    it.S = S;
  }
  return it;
}

function buildPage(b, page, i) {
  const root = new THREE.Group(); // follows the page, smoothed (see the loop)
  root.matrixAutoUpdate = false;
  root.visible = false;
  const spots = page.spots.map((q, k) => buildSpot(b, q, i * 10 + k));
  spots.forEach((s) => root.add(s.spot));
  return { page, root, spots, seen: 0, lost: 99, open: 0 };
}

// The start card: one button per book (or ?book=animals opens that one straight away).
for (const btn of document.querySelectorAll("[data-book]"))
  btn.addEventListener("click", () => start(btn.dataset.book), { once: true });

async function start(id) {
  if (book) return;
  MagicAudio.playSfx("tap");
  document.querySelectorAll("[data-book]").forEach((x) => (x.disabled = true));
  $("note").textContent = "Opening camera…";
  book = spotsOf(await (await fetch(BOOKS[id] || BOOKS.space)).json());
  if (book.translations) {
    // the animals' names in the chosen language ("Lion… शेर"), from the Wild Animals activity
    const act = await (await fetch(book.translations.replace("translations.json", "activity.json"))).json();
    await MagicAudio.useActivity(act);
  }
  const mind = new MindARThree({
    container: $("ar"),
    imageTargetSrc: book.targets,
    maxTrack: 1,
    uiScanning: "no",
    uiLoading: "yes",
    filterMinCF: 0.0005, // steadier when the phone is held still
    filterBeta: 8, // still follows a moving phone
    warmupTolerance: 3,
    missTolerance: 12, // a short blur or shadow does not drop the page
  });
  const { renderer, scene, camera } = mind;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(low ? 1 : 2, window.devicePixelRatio || 1));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445522, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(0.3, 0.6, 1);
  scene.add(sun);

  let shown = null,
    picked = null;
  const pages = book.pages.map((page, i) => {
    const anchor = mind.addAnchor(i);
    const pg = buildPage(book, page, i);
    pg.anchor = anchor;
    scene.add(pg.root);
    anchor.onTargetFound = () => {
      if (pg.lost > 0.6) {
        pg.open = 0; // came back after a real gap: open again
        pg.seen = 0;
        MagicAudio.playSfx("pop");
      }
      pg.lost = 0;
      if (shown !== pg) {
        shown = pg;
        picked = null;
        showLabel(pg);
        // a one-thing page says its line once the model has risen, the first time it is found
        if (!pg.spoken && pg.spots.length === 1 && pg.spots[0].q.say) {
          pg.spoken = true;
          setTimeout(() => shown === pg && say(pg.spots[0]), 900);
        }
      }
    };
    return pg;
  });

  try {
    await mind.start();
  } catch {
    $("note").textContent = /iPhone|iPad/.test(navigator.userAgent)
      ? "The camera was not allowed. Turn it on in Settings › Safari › Camera, then reload."
      : "The camera was not allowed. Allow it in Chrome's site settings, then reload.";
    return;
  }
  $("start").hidden = true;
  $("hint").hidden = false;

  function say(s) {
    s.tap = 0; // squash-and-stretch as it speaks
    const q = s.q;
    if (q.say) MagicAudio.speak({ text: q.say, lang: MagicAudio.voiceLang() });
    else {
      MagicAudio.speak({ text: q.word }); // "Lion", then "शेर" in Hindi mode
      if (q.sfx) MagicAudio.playTheme(q.sfx); // its real call, after its name
    }
  }
  $("say").addEventListener("click", () => {
    MagicAudio.playSfx("tap");
    const s = picked || (shown && shown.spots.length === 1 && shown.spots[0]);
    if (s) say(s);
  });
  // drag sideways to turn the animals round (a short tap still picks one)
  let drag = null,
    dragged = false,
    yaw = 0;
  $("ar").addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, yaw };
    dragged = false;
  });
  $("ar").addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 12) dragged = true;
    if (dragged) yaw = drag.yaw + (dx / Math.max(320, innerWidth)) * Math.PI * 2;
  });
  window.addEventListener("pointerup", () => (drag = null));
  window.addEventListener("pointercancel", () => (drag = null));

  // tap an animal (or a planet) on the page
  const ray = new THREE.Raycaster();
  $("ar").addEventListener("click", (e) => {
    if (!shown || dragged) return;
    const r = $("ar").getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1),
      camera,
    );
    shown.root.updateMatrixWorld(true);
    const hit = ray.intersectObjects(
      shown.spots.map((s) => s.hit),
      false,
    )[0];
    if (!hit) return;
    picked = hit.object.userData.spot;
    MagicAudio.playSfx("tap");
    showLabel(shown, picked);
    say(picked);
  });

  const pos = new THREE.Vector3(),
    quat = new THREE.Quaternion(),
    scl = new THREE.Vector3(),
    pPos = new THREE.Vector3(),
    pQuat = new THREE.Quaternion(),
    pScl = new THREE.Vector3();
  let time = 0;
  // turning each animal to face the phone (all in the page's own frame: x right, y up, z out)
  const Z = new THREE.Vector3(0, 0, 1),
    inv = new THREE.Matrix4(),
    toCam = new THREE.Vector3(),
    camUp = new THREE.Vector3(),
    up = new THREE.Vector3(),
    fwd = new THREE.Vector3(),
    side = new THREE.Vector3(),
    basis = new THREE.Matrix4(),
    want = new THREE.Quaternion();
  function facePose(s, root, k) {
    // where the phone is, seen from this spot on the page
    inv.copy(root.matrix).invert();
    toCam.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv).sub(s.spot.position).normalize();
    // which way is "up" on the phone's screen, laid into the page
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).transformDirection(inv);
    // nearly square-on (under about 25°): stand up the screen; slanting (over about 55°): stand on the paper
    const tilt = Math.acos(Math.min(1, Math.abs(toCam.z))),
      w = view === "face" ? THREE.MathUtils.smoothstep(55 - (tilt * 180) / Math.PI, 0, 30) : 0;
    up.copy(camUp).addScaledVector(toCam, -camUp.dot(toCam)).normalize();
    up.multiplyScalar(w)
      .addScaledVector(Z, 1 - w)
      .normalize();
    // its front toward the phone, kept level with its own "up"
    fwd.copy(toCam).addScaledVector(up, -toCam.dot(up));
    if (view !== "face" || fwd.lengthSq() < 1e-4) fwd.set(0, -1, 0).addScaledVector(up, up.y);
    fwd.normalize();
    side.crossVectors(up, fwd);
    basis.makeBasis(side, up, fwd);
    want.setFromRotationMatrix(basis);
    s.pose.quaternion.slerp(want, k);
  }

  // one render loop; it stops while the page is hidden (ME.loop)
  ME.loop($("ar"), (dt) => {
    dt = Math.min(0.05, dt);
    time += dt;
    for (const pg of pages) {
      const root = pg.root;
      if (pg.anchor.group.visible) {
        // follow the page smoothly instead of jumping with every camera frame
        pg.anchor.group.matrix.decompose(pos, quat, scl);
        if (!root.visible || pg.lost > 0.6) root.matrix.copy(pg.anchor.group.matrix);
        else {
          root.matrix.decompose(pPos, pQuat, pScl);
          const k = 1 - Math.exp(-dt * 16);
          pPos.lerp(pos, k);
          pQuat.slerp(quat, k);
          pScl.lerp(scl, k);
          root.matrix.compose(pPos, pQuat, pScl);
        }
        root.visible = true;
        pg.lost = 0;
      } else if (root.visible) {
        pg.lost += dt; // hold the last pose briefly, then close
        if (pg.lost > 0.6) {
          root.visible = false;
          if (shown === pg) {
            shown = null;
            $("label").hidden = true;
            $("hint").hidden = false;
          }
        }
      }
      if (!root.visible) continue;
      // the cover opens over the printed picture, then each thing rises out of it with a spring
      pg.open = Math.min(1, pg.open + dt / (calm ? 0.01 : 0.45));
      pg.seen = Math.min(4, pg.seen + dt);
      const o = ease(pg.open),
        closing = pg.lost > 0 ? 1 - pg.lost / 0.6 : 1;
      pg.spots.forEach((s, k) => {
        if (s.S) s.S.update(dt);
        s.portal.scale.setScalar(Math.max(0.01, o));
        s.glow.material.opacity = (low ? 0.35 : 0.6) * o * (calm ? 1 : 0.85 + 0.15 * Math.sin(time * 2));
        const r = Math.min(1, Math.max(0, (pg.seen - 0.25 - k * 0.18) / 0.7)); // one after another
        const ready = !!s.S;
        s.tap = Math.min(9, s.tap + dt);
        const sq = calm || s.tap > 0.6 ? 0 : Math.sin(s.tap * Math.PI * 3.3) * Math.exp(-6 * s.tap) * 0.18;
        const g = ready ? Math.max(0.01, ease(r) * springy(r) * closing) : 0.01;
        if (s.pose) {
          // squash and stretch along the animal's own "up"
          s.model.scale.setScalar(g);
          s.pose.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
          facePose(s, root, 1 - Math.exp(-dt * 6));
          if (s.spin) s.spin.rotation.y = s.turn + yaw;
        } else s.model.scale.set(g * (1 - sq * 0.5), g * (1 - sq * 0.5), g * (1 + sq));
        const bob = calm || s.q.cover === "grass" ? 0 : Math.sin(time * 1.6 + k) * s.R * 0.04;
        s.model.position.z = s.lift * ease(r) + bob;
        s.shadow.material.opacity = 0.8 * ease(r) * closing;
        for (const t of s.tufts) {
          t.scale.setScalar(Math.max(0.01, o));
          t.rotation.x = calm ? 0 : Math.sin(time * 1.8 + t.userData.phase) * 0.12;
        }
      });
    }
    renderer.render(scene, camera);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) mind.controller && mind.controller.stopProcessVideo();
    else if (mind.controller) mind.controller.processVideo(mind.video);
  });
}

// The card under the picture: the page title, or the tapped animal with its two facts.
function showLabel(pg, s) {
  $("hint").hidden = true;
  const many = pg.spots.length > 1;
  $("title").textContent = s ? MagicAudio.displayText(s.q.word) || s.q.word : pg.page.title;
  $("facts").innerHTML = "";
  for (const f of (s && s.q.facts) || []) {
    const li = document.createElement("li");
    li.textContent = f;
    $("facts").appendChild(li);
  }
  $("facts").hidden = !(s && s.q.facts);
  $("say").textContent = many && !s ? "Tap an animal" : "Tap to hear";
  $("say").disabled = many && !s;
  $("label").hidden = false;
}

// ?book=animals opens that book straight from a link or QR code
const want = new URLSearchParams(location.search).get("book");
if (want && BOOKS[want] && window.isSecureContext) start(want);
