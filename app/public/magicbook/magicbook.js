// MagicBook AR: a printed MagicBook page seen through a phone camera, with its 3D model
// standing on the page. The pages and what stands on them are data (book.json); the 3D models
// are the same ones the wall's space activities and the hologram page use (engine/js/space).
// Image tracking is MindAR (MIT, vendored in /vendor/mindar), so it runs with no internet.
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

// Each model is built at its own size; this fits it onto the page (1 = page width).
const FIT = { solar: 0.0062, earth: 0.03, saturn: 0.028, jupiter: 0.05, sun: 0.05 };
const LIFT = { solar: 0.03, earth: 0.14, saturn: 0.13, jupiter: 0.12, sun: 0.12 };

function shadowDisc(r) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d"),
    grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, "rgba(40,10,40,0.55)");
  grad.addColorStop(1, "rgba(40,10,40,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(r * 2, r * 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  m.position.z = 0.002;
  return m;
}

function buildModel(page) {
  // the space builders only need a scene to add to and a view to set
  const holder = new THREE.Group(),
    fake = { scene: holder, view: {} };
  const S = page.model === "solar" ? buildSolar(fake, { holo: true }) : buildSingle(fake, page.model);
  if (page.model === "solar") S.root.remove(S.root.children[0]); // no starfield on a page
  const model = new THREE.Group();
  model.add(holder);
  holder.scale.setScalar(FIT[page.model] || 0.05);
  holder.rotation.x = Math.PI / 2; // the models are y-up; the page's "up" is +z
  model.position.z = LIFT[page.model] ?? 0.2;
  return { model, S };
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
    filterMinCF: 0.0001,
    filterBeta: 0.001,
  });
  const { renderer, scene, camera } = mind;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(low ? 1 : 2, window.devicePixelRatio || 1));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x442244, 0.6));

  let shown = null; // { page, item }
  const items = book.pages.map((page, i) => {
    const anchor = mind.addAnchor(i);
    const { model, S } = buildModel(page);
    anchor.group.add(shadowDisc(page.model === "solar" ? 0.45 : 0.22));
    anchor.group.add(model);
    const item = { page, anchor, model, S, pop: 0 };
    anchor.onTargetFound = () => {
      shown = item;
      item.pop = 0;
      MagicAudio.playSfx("pop");
      showLabel(page);
    };
    anchor.onTargetLost = () => {
      if (shown === item) {
        shown = null;
        $("label").hidden = true;
        $("hint").hidden = false;
      }
    };
    return item;
  });

  try {
    await mind.start();
  } catch {
    $("go").textContent = "Camera not allowed";
    return;
  }
  $("start").hidden = true;
  $("hint").hidden = false;

  const say = () => {
    if (!shown) return;
    MagicAudio.playSfx("tap");
    shown.pop = 0; // squash-and-stretch on tap
    MagicAudio.speak({ text: shown.page.say, lang: MagicAudio.voiceLang() });
  };
  $("say").addEventListener("click", say);
  $("ar").addEventListener("click", say);

  // one render loop; it stops while the page is hidden (ME.loop)
  ME.loop($("ar"), (dt) => {
    for (const it of items) {
      if (!it.anchor.visible) continue;
      it.S.update(Math.min(0.05, dt));
      // spring pop-in: grows from the page with a little overshoot
      it.pop = Math.min(1, it.pop + dt / (calm ? 0.01 : 0.6));
      const t = it.pop,
        k = calm ? 1 : 1 + Math.sin(t * Math.PI * 2.2) * Math.exp(-4 * t) * 0.35;
      const s = t < 1 ? Math.max(0.01, (1 - Math.pow(1 - t, 3)) * k) : 1;
      it.model.scale.set(s, s, s);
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
  $("title").textContent = page.title;
  $("facts").innerHTML = "";
  for (const f of page.facts) {
    const li = document.createElement("li");
    li.textContent = f;
    $("facts").appendChild(li);
  }
  $("label").hidden = false;
}
