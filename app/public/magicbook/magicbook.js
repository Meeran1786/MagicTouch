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

const $ = (id) => document.getElementById(id);
const low = ME.lowSpec(),
  calm = ME.calm();

ME.soundButton($("tools"));

// The camera opens only on a secure page (https or localhost).
if (!window.isSecureContext) {
  const https = `https://${location.hostname}:8443${location.pathname}`;
  $("note").innerHTML = `The camera needs the secure address:<br /><a href="${https}">${https}</a>`;
}

const book = await (await fetch("book.json")).json();

// Where the printed picture is, in page units (1 = page width, y up, origin = page centre).
const st = book.stage;
const STAGE = { x: (st.cx - st.w / 2) / st.w, y: -(st.cy - st.h / 2) / st.w, r: st.r / st.w };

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

function buildPage(page, i) {
  const R = STAGE.r;
  const root = new THREE.Group(); // follows the page, smoothed (see the loop)
  root.matrixAutoUpdate = false;
  root.visible = false;
  const spot = new THREE.Group(); // the picture's place on the page
  spot.position.set(STAGE.x, STAGE.y, 0);
  root.add(spot);

  const portal = new THREE.Mesh(
    new THREE.CircleGeometry(R * 1.005, 96),
    new THREE.MeshBasicMaterial({ map: portalTexture(4242 + i * 31), toneMapped: false }),
  );
  portal.position.z = 0.001;
  spot.add(portal);
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(R * 2.7, R * 2.7),
    new THREE.MeshBasicMaterial({
      map: glowTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: low ? 0.35 : 0.6,
    }),
  );
  glow.position.z = 0.0005;
  spot.add(glow);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(R * 1.3, R * 1.3),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }),
  );
  shadow.position.z = 0.002;
  spot.add(shadow);

  // the 3D model: the space builders only need a scene to add to and a view to set
  const holder = new THREE.Group(),
    fake = { scene: holder, view: {} };
  const S = page.model === "solar" ? buildSolar(fake, { holo: true }) : buildSingle(fake, page.model);
  if (page.model === "solar") {
    S.root.remove(S.root.children[0]); // no starfield above a page
    // planets drawn bigger than true scale, so they read on a phone (the orbits stay true)
    S.bodies.forEach((b) => b.holder.scale.setScalar(b.p.id === "sun" ? 1.35 : 2.4));
    holder.rotation.x = Math.PI / 2 - 0.35; // orbits nearly flat on the page, tipped to the reader
  } else holder.rotation.x = Math.PI / 2; // the models are y-up; the page's "up" is +z
  const fit = (R * (page.model === "solar" ? 0.98 : 0.9)) / (EXTENT[page.model] || 6);
  holder.scale.setScalar(fit);
  const lift = page.model === "solar" ? R * 0.12 : R * 0.55;
  const model = new THREE.Group();
  model.add(holder);
  spot.add(model);
  return { page, root, spot, portal, glow, shadow, model, S, lift, seen: 0, lost: 99, open: 0 };
}

$("go").addEventListener("click", start, { once: true });

async function start() {
  MagicAudio.playSfx("tap");
  $("go").textContent = "Opening camera…";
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
  scene.add(new THREE.HemisphereLight(0xffffff, 0x442244, 0.6));

  let shown = null;
  const items = book.pages.map((page, i) => {
    const anchor = mind.addAnchor(i);
    const it = buildPage(page, i);
    it.anchor = anchor;
    scene.add(it.root);
    anchor.onTargetFound = () => {
      const fresh = it.lost > 0.6; // came back after a real gap: open again
      if (fresh) {
        it.open = 0;
        it.seen = 0;
        MagicAudio.playSfx("pop");
      }
      it.lost = 0;
      if (shown !== it) {
        shown = it;
        showLabel(page);
        // say the line once the model has risen, the first time this page is found
        if (!it.spoken) {
          it.spoken = true;
          setTimeout(() => shown === it && speak(), 900);
        }
      }
    };
    anchor.onTargetLost = () => {};
    return it;
  });

  try {
    await mind.start();
  } catch {
    $("go").textContent = "Camera not allowed";
    return;
  }
  $("start").hidden = true;
  $("hint").hidden = false;

  const speak = () => {
    if (!shown) return;
    shown.seen = Math.min(shown.seen, 0.2); // a little bounce as it speaks
    MagicAudio.speak({ text: shown.page.say, lang: MagicAudio.voiceLang() });
  };
  $("say").addEventListener("click", () => {
    MagicAudio.playSfx("tap");
    speak();
  });

  const pos = new THREE.Vector3(),
    quat = new THREE.Quaternion(),
    scl = new THREE.Vector3(),
    pPos = new THREE.Vector3(),
    pQuat = new THREE.Quaternion(),
    pScl = new THREE.Vector3();
  let time = 0;

  // one render loop; it stops while the page is hidden (ME.loop)
  ME.loop($("ar"), (dt) => {
    dt = Math.min(0.05, dt);
    time += dt;
    for (const it of items) {
      const tracked = it.anchor.group.visible;
      if (tracked) {
        // follow the page smoothly instead of jumping with every camera frame
        it.anchor.group.matrix.decompose(pos, quat, scl);
        if (!it.root.visible || it.lost > 0.6) {
          it.root.matrix.copy(it.anchor.group.matrix);
        } else {
          it.root.matrix.decompose(pPos, pQuat, pScl);
          const k = 1 - Math.exp(-dt * 16);
          pPos.lerp(pos, k);
          pQuat.slerp(quat, k);
          pScl.lerp(scl, k);
          it.root.matrix.compose(pPos, pQuat, pScl);
        }
        it.root.visible = true;
        it.lost = 0;
      } else if (it.root.visible) {
        it.lost += dt; // hold the last pose briefly, then close
        if (it.lost > 0.6) {
          it.root.visible = false;
          if (shown === it) {
            shown = null;
            $("label").hidden = true;
            $("hint").hidden = false;
          }
        }
      }
      if (!it.root.visible) continue;
      it.S.update(dt);
      // the portal irises open, then the model rises out of it with a spring
      it.open = Math.min(1, it.open + dt / (calm ? 0.01 : 0.45));
      it.seen = Math.min(3, it.seen + dt);
      const o = ease(it.open),
        closing = it.lost > 0 ? 1 - it.lost / 0.6 : 1;
      it.portal.scale.setScalar(Math.max(0.01, o));
      it.glow.material.opacity = (low ? 0.35 : 0.6) * o * (calm ? 1 : 0.85 + 0.15 * Math.sin(time * 2));
      const r = Math.min(1, Math.max(0, (it.seen - 0.25) / 0.7));
      const s = Math.max(0.01, ease(r) * springy(r) * closing);
      it.model.scale.setScalar(s);
      const bob = calm ? 0 : Math.sin(time * 1.6) * STAGE.r * 0.04;
      it.model.position.z = it.lift * ease(r) + bob;
      it.shadow.material.opacity = 0.8 * ease(r) * closing;
      it.shadow.scale.setScalar(1 - bob / (STAGE.r * 0.4));
    }
    renderer.render(scene, camera);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) mind.controller && mind.controller.stopProcessVideo();
    else if (mind.controller) mind.controller.processVideo(mind.video);
  });
}

function showLabel(page) {
  $("hint").hidden = true;
  $("title").textContent = page.title; // the facts are printed on the page itself
  $("label").hidden = false;
}
