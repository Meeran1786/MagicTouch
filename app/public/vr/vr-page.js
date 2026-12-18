// MagicTouch VR library (Meta Quest 3S / Quest 3, 2026-12-08). Lists the scenes in scenes.json;
// a scene opens as a living 2D preview (drag to turn) with a big "View in VR" button. In VR the
// shared layer (/shared/vr.js) shows the same scene life-size, with labels, a read-out panel and
// the scene's value stepped with the A / B buttons (the same value as the − / + buttons here).
import * as THREE from "three";
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { MagicVR } from "/shared/vr.js";
import { mountMapTable } from "/shared/vr-map.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
ME.soundButton($("tools"));

let cur = null; // { scene, stop(), enterVR(), stepTo(i) }

fetch("scenes.json")
  .then((r) => r.json())
  .then((d) => {
    $("age").textContent = d.ageNote;
    d.groups.forEach((g) => {
      const sec = el("section", "vr-group");
      sec.appendChild(el("h2", null, g.title));
      const tiles = el("div", "vr-tiles");
      g.scenes.forEach((s) => {
        const b = el("button", "vr-tile");
        b.type = "button";
        b.appendChild(el("strong", null, s.title));
        b.appendChild(el("span", null, s.about));
        b.appendChild(el("i", null, s.classes));
        b.addEventListener("click", () => {
          ME.squash(b);
          MagicAudio.playSfx("tap");
          open(s);
        });
        tiles.appendChild(b);
      });
      sec.appendChild(tiles);
      $("groups").appendChild(sec);
    });
    const want = new URLSearchParams(location.search).get("scene");
    const s = want && d.groups.flatMap((g) => g.scenes).find((x) => x.id === want);
    if (s) open(s);
  });

MagicVR.supported().then((ok) => {
  $("status").textContent = ok
    ? "This headset is ready for VR. Pick a scene, then press View in VR."
    : "To step inside, open this page in the Meta Quest browser. Here you can preview each scene.";
});

$("back").addEventListener("click", () => {
  MagicAudio.playSfx("tap");
  close();
  history.replaceState(null, "", location.pathname);
});

function close() {
  if (cur) cur.stop();
  cur = null;
  $("stage").innerHTML = "";
  $("stage").classList.remove("vr-stage--space");
  $("step").hidden = true;
  $("go").innerHTML = "";
  $("view").hidden = true;
  $("home").hidden = false;
}

// the value the student changes (heart rate, element, speed …): − / + here, A / B in VR
function stepper(st, apply) {
  if (!st) {
    $("step").hidden = true;
    return null;
  }
  let i = st.start || 0;
  const name = () => (st.names ? st.names[i] : st.values[i] + (st.unit ? " " + st.unit : ""));
  const show = () => {
    $("stepVal").textContent = name();
    apply(st.values[i]);
  };
  $("step").hidden = false;
  $("stepLabel").textContent = st.label;
  const move = (dir) => {
    const j = Math.max(0, Math.min(st.values.length - 1, i + dir));
    if (j === i) return false;
    i = j;
    show();
    return true;
  };
  $("down").onclick = () => move(-1) && MagicAudio.playSfx("tick", { pitch: 0.3 });
  $("down").setAttribute("aria-label", st.tour ? "Previous stop" : "Less");
  $("up").setAttribute("aria-label", st.tour ? "Next stop" : "More");
  $("up").onclick = () => move(1) && MagicAudio.playSfx("tick", { pitch: 0.7 });
  show();
  return { label: st.label, get: name, set: move };
}

// a guided tour: stops the student moves through with − / + here (A / B in VR); each stop turns
// the model to its part (or draws the route to it) and is said by the locked voice
function tourStep(stops, titleOf, onStop) {
  let first = true;
  return stepper(
    {
      tour: true,
      label: "Tour stop",
      values: stops.map((_, i) => i),
      names: stops.map((t, i) => i + 1 + " of " + stops.length + ": " + titleOf(t)),
      start: 0,
    },
    (i) => {
      onStop(i, !first);
      first = false;
    },
  );
}

function open(s) {
  close();
  $("home").hidden = true;
  $("view").hidden = false;
  $("title").textContent = s.title;
  $("classes").textContent = s.classes;
  $("about").textContent = s.about;
  $("help").textContent = s.world
    ? "In VR a menu opens in front of you: choose Walk or Jump, Standing or Sitting (point and pull the trigger, or pinch). Walk: left stick, or pinch and hold with hands. Jump: point and hold the trigger, let go to land. Right stick turns. A next stop, B back, Y opens the menu again. Here: drag to look, click the ground to jump, W A S D or the arrows to walk."
    : "In VR: pull the trigger and move your hand to turn it. Thumbstick: turn and zoom. Press the thumbstick to bring it back in front of you." +
      (s.step ? " A and B change the " + s.step.label.toLowerCase() + "." : "") +
      (s.tour || s.map ? " A goes to the next stop, B goes back." : "") +
      (s.space && s.space.build === "solar" ? " Point at a planet and pull the trigger to meet it." : "");
  history.replaceState(null, "", "?scene=" + s.id);
  cur = s.world ? openWorld(s) : s.space ? openSpace(s) : s.map ? openMap(s) : openKit(s);
  const go = MagicVR.button($("go"), () => cur && cur.enterVR(), { label: "View in VR" });
  MagicVR.supported().then((ok) => {
    if (!ok) $("go").appendChild(el("p", "vr-note", "Open this page in the Meta Quest browser to step inside."));
  });
  return go;
}

// ── a code-built 3D kit (heart, lungs, atom, molecule, cell) ─────────────
function openKit(s) {
  const holder = el("div");
  $("stage").appendChild(holder);
  let mounted = null,
    step = null;
  const ready = import("/shared/scene3d.js").then(({ Scene3D }) => {
    const spec = { kind: s.kit.kind, title: s.title };
    // our own real model (the same file the wall's Explore page shows), with its part names
    if (s.kit.model) spec.model = s.kit.model;
    if (s.kit.labels) spec.labels = s.kit.labels;
    mounted = Scene3D.mount(holder, spec, { noVrButton: true });
    Object.entries(s.kit.inputs || {}).forEach(([k, v]) => mounted.set(k, v));
    if (s.tour)
      step = tourStep(
        s.tour,
        (t) => t.title,
        (i, speak) => {
          const t = s.tour[i];
          mounted.focus(t.part || null);
          if (mounted.closer) mounted.closer(t.closer || 1);
          $("about").textContent = t.say;
          if (speak) {
            MagicAudio.stop();
            MagicAudio.speak({ text: t.say });
          }
        },
      );
    else
      step = stepper(s.step, (v) => {
        const keys = [].concat(s.step.input),
          vals = [].concat(v);
        keys.forEach((k, j) => mounted.set(k, vals[j]));
      });
  });
  return {
    stop: () => ready.then(() => mounted && mounted.stop()),
    enterVR: () =>
      ready.then(() =>
        mounted.enterVR({
          title: s.title,
          height: s.vrHeight,
          step,
          lines: () => [{ text: s.tour ? $("about").textContent : s.about, color: "#5D5464" }],
        }),
      ),
  };
}

// ── a space scene (solar system, one planet) from the space template's builders ─────────
function openSpace(s) {
  $("stage").classList.add("vr-stage--space");
  let stage = null,
    S = null,
    step = null,
    bodies = [];
  const ready = import("/engine/js/space/space.js").then((sp) => {
    stage = sp.createStage($("stage"), { bloom: 0.9, autoRotate: 0.06 });
    if (s.space.build === "solar") {
      S = sp.buildSolar(stage, { overview: 95 });
      bodies = S.bodies;
      step = stepper(s.step, (v) => (S.speed = v));
    } else {
      S = sp.buildSingle(stage, s.space.planet);
      step = stepper(s.step, () => {});
    }
    stage.tick = (dt) => S.update(dt);
  });
  async function enterVR() {
    await ready;
    const scene = stage.scene,
      world = new THREE.Group();
    // the whole scene moves into one group, so VR can scale and place it in front of the student
    [...scene.children].forEach((c) => world.add(c));
    scene.add(world);
    stage.paused = true;
    const solar = s.space.build === "solar";
    const tmp = new THREE.Vector3();
    const pinOf = (b) => () => {
      b.holder.getWorldPosition(tmp);
      return tmp.clone().add(new THREE.Vector3(0, b.p.r * 0.06 + 0.05, 0));
    };
    const ok = await MagicVR.enter(stage.renderer, {
      scene,
      camera: stage.camera,
      content: world,
      // solar: Neptune's orbit about 3.8 m across the room, the Sun at chest height ahead
      fit: solar ? { scale: 0.06, center: new THREE.Vector3(0, 0, 0), half: 0.4 } : { height: 0.6 },
      distance: solar ? 1.7 : 1.0,
      drop: solar ? 0.25 : 0.1,
      backdrop: "space",
      stars: !solar,
      maxZoom: solar ? 2 : 3,
      panelAt: solar ? { side: -0.95, back: -0.75, up: 0.2 } : undefined,
      tick: (dt) => S.update(dt),
      labels: solar
        ? bodies
            .filter((b) => b.p.r >= 0.5)
            .map((b) => ({ text: b.p.name, color: "#F3A328", at: pinOf(b), always: true }))
        : [],
      panel: { title: s.title, lines: () => [{ text: s.about, color: "#5D5464" }] },
      step,
      pick: solar
        ? {
            targets: bodies.map((b) => b.hit),
            onPick(hit) {
              const b = bodies.find((x) => x.hit === hit);
              if (!b) return null;
              if (b.p.say) MagicAudio.speak(b.p.say);
              return { text: b.p.name, title: b.p.name, lines: b.p.facts || [], color: "#CC3054", at: pinOf(b) };
            },
          }
        : null,
      onEnd() {
        [...world.children].forEach((c) => scene.add(c));
        scene.remove(world);
        stage.paused = false;
      },
    });
    if (!ok) {
      [...world.children].forEach((c) => scene.add(c));
      scene.remove(world);
      stage.paused = false;
    }
  }
  return { stop: () => ready.then(() => stage && stage.dispose()), enterVR };
}

// ── a journey on a table map (rivers, routes): /shared/vr-map.js ─────────
function openMap(s) {
  let t = null,
    step = null,
    dead = false;
  const ready = mountMapTable($("stage"), s.map).then((m) => {
    t = m;
    if (dead) return m.stop();
    step = tourStep(
      m.steps,
      (x) => (x.title && x.title.en) || x.short || "",
      (i, speak) => {
        m.go(i, speak);
        const st = m.steps[i];
        $("about").textContent = (st.narration && st.narration.en) || s.about;
      },
    );
  });
  return {
    stop: () => {
      dead = true;
      return ready.then(() => t && t.stop());
    },
    enterVR: () => ready.then(() => t && t.enterVR({ step, title: s.title })),
  };
}

// ── a life-size place to walk through (Taj Mahal …): /shared/vr-walk.js + /vr/worlds/<build>.js ──
function openWorld(s) {
  const holder = el("div", "vw-holder");
  $("stage").appendChild(holder);
  const stops = s.tour || [];
  let w = null,
    dead = false,
    at = -1;
  const show = (i) => {
    at = i;
    $("stepVal").textContent = i < 0 ? "Start here" : i + 1 + " of " + stops.length + ": " + stops[i].title;
    $("about").textContent = i < 0 ? s.about : stops[i].say;
  };
  $("step").hidden = !stops.length;
  $("stepLabel").textContent = "Tour stop";
  $("down").setAttribute("aria-label", "Previous stop");
  $("up").setAttribute("aria-label", "Next stop");
  $("down").onclick = () => w && at > 0 && (MagicAudio.playSfx("tick", { pitch: 0.3 }), w.go(at - 1));
  $("up").onclick = () => w && at < stops.length - 1 && (MagicAudio.playSfx("tick", { pitch: 0.7 }), w.go(at + 1));
  show(-1);
  // Auto tour: the guide takes the class from stop to stop by itself
  const auto = el("button", "vr-auto", "▶ Auto tour");
  auto.type = "button";
  auto.setAttribute("aria-pressed", "false");
  auto.onclick = () => w && (MagicAudio.playSfx("toggle"), (w.auto = !w.auto));
  const onAuto = (on) => {
    auto.textContent = on ? "❚❚ Stop the auto tour" : "▶ Auto tour";
    auto.setAttribute("aria-pressed", on ? "true" : "false");
  };
  $("step").appendChild(auto);
  const ready = Promise.all([import("/shared/vr-walk.js"), import("/vr/worlds/" + s.world.build + ".js")]).then(
    ([{ mountWalk }, W]) => {
      if (dead) return;
      w = mountWalk(holder, W.build({ low: ME.lowSpec() }), { stops, title: s.title, onStop: show, onAuto });
      window.MagicWalk = w; // for authoring stops in the console: MagicWalk.where()
    },
  );
  return {
    stop: () => {
      dead = true;
      auto.remove();
      return ready.then(() => w && w.stop());
    },
    enterVR: () => ready.then(() => w && w.enterVR()),
  };
}
