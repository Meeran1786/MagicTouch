// MagicTouch Explore: real pictures you can zoom into, and a mind map that grows out of them.
// One shared engine for every subject (a heart, a kidney, an elephant, a river on a map …); each
// topic is data only (/shared/explore-schema.js), so a new subject never needs new code.
//
//   import { Explore } from "/shared/explore-engine.js";
//   const x = Explore.mount(host, { library: "/explore/topics/" });   // split screen, Gold Standard
//   x.open("heart");                    // a topic from the library (or a topic object)
//   x.ask("Show me the kidney");        // library first; else the AI add-on builds the mind map
//
// Picture: the real picture stands on the stage with pulsing hotspots. Tap one and the camera zooms
// in on it (with the zoom-in whoosh), the part's own real picture pops up in a window, its name and
// one line are spoken, and the panel shows its facts. Zoom out returns with the zoom-out whoosh.
// Mind map: the picture shrinks to the middle and branches grow to every part, each with its real
// picture; tap a branch to zoom in and open its smaller parts.
// 3D model (a topic with model3d): the live 3D kit (/shared/scene3d.js) fills the stage; drag turns
// it all the way round (it never turns by itself); tap a part's name and the model turns that part
// to the class as the camera moves in (zoom-in whoosh) and its real picture pops up. In the mind
// map the live model is the middle: a branch tapped turns the model to its part and a glowing tie
// runs from the branch to the very spot on the model.
// Cut open (3D view): a slider peels the front of the model away, down to its middle, so the class
// sees inside; the cut follows the view as the model is turned.
// Compare (a topic with compare pairs): two parts' real pictures share the stage and the class
// drags a wipe across from one to the other (a slider tick as it moves); the panel says how they differ.
// Motion is transform and opacity only; prefers-reduced-motion cuts straight to each view; sounds
// and voice go through MagicAudio (CLAUDE.md §8); IR-pen targets are 56 px or more.
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { normalizeTopic, flatNodes, mindLayout, matchTopic, askSubject } from "/shared/explore-schema.js";

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const SVG = "http://www.w3.org/2000/svg";

/** Paints a node's picture into a circle: a cut-out sits whole on a soft tint, a photo fills it,
 *  and a { focus, zoom } picture shows a close-up of one part of a bigger picture. */
function paint(box, img, label) {
  box.replaceChildren();
  box.classList.remove("xp-noimg", "xp-crop", "xp-cover");
  box.style.backgroundImage = "";
  box.style.backgroundSize = "";
  box.style.backgroundPosition = "";
  if (!img) {
    // no picture of ours yet (an AI mind map): the part's name, large, on a plum disc
    box.classList.add("xp-noimg");
    box.appendChild(el("span", "xp-initial", (label || "?").trim()));
    return;
  }
  const src = typeof img === "string" ? img : img.src;
  const fit = typeof img === "object" && img.fit ? img.fit : null;
  if (typeof img === "object" && img.focus) {
    const z = img.zoom || 2;
    box.style.backgroundImage = `url("${src}")`;
    box.style.backgroundSize = `${z * 100}% auto`;
    box.style.backgroundPosition = `${img.focus[0]}% ${img.focus[1]}%`;
    box.classList.add("xp-crop");
    return;
  }
  box.style.backgroundImage = "";
  const i = el("img");
  i.src = src;
  i.alt = "";
  i.draggable = false;
  if (fit === "cover") box.classList.add("xp-cover");
  box.appendChild(i);
}

function mount(host, opts) {
  opts = opts || {};
  const library = opts.library || "/explore/topics/";
  const still = ME.calm();
  const ui = ME.split(host, { goal: "" });
  ui.wrap.classList.add("xp");

  // ---------- the stage: a camera over a world (picture layer + mind-map layer) ----------
  const stage = el("div", "st-stage xp-stage");
  ui.holder.appendChild(stage);
  const world = el("div", "xp-world");
  stage.appendChild(world);
  const pic = el("div", "xp-pic");
  world.appendChild(pic);
  const mind = el("div", "xp-mind");
  world.appendChild(mind);
  const links = document.createElementNS(SVG, "svg");
  links.setAttribute("class", "xp-links");
  mind.appendChild(links);
  const inset = el("div", "xp-inset");
  inset.hidden = true;
  const insetPic = el("div", "xp-inset-pic");
  const insetName = el("div", "xp-inset-name");
  inset.append(insetPic, insetName);
  stage.appendChild(inset);
  const back = el("button", "xp-back");
  back.type = "button";
  back.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3H3v6M15 21h6v-6M3 3l7 7M21 21l-7-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Zoom out</span>';
  back.hidden = true;
  stage.appendChild(back);
  const busy = el("div", "xp-busy");
  busy.hidden = true;
  stage.appendChild(busy);
  const credit = el("div", "xp-credit");
  stage.appendChild(credit);
  // the Compare view: picture b is wiped in over picture a from the bar to the right
  const cmp = el("div", "xp-cmp");
  cmp.innerHTML =
    '<div class="xp-cmp-side xp-cmp-a"></div><div class="xp-cmp-side xp-cmp-b"></div>' +
    '<div class="xp-cmp-bar"><span class="xp-cmp-knob" aria-hidden="true">' +
    '<svg viewBox="0 0 24 24"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span></div>' +
    '<span class="xp-cmp-tag xp-cmp-ta"></span><span class="xp-cmp-tag xp-cmp-tb"></span><div class="xp-cmp-pairs"></div>';
  cmp.hidden = true;
  stage.appendChild(cmp);
  const cmpA = cmp.querySelector(".xp-cmp-a"),
    cmpB = cmp.querySelector(".xp-cmp-b"),
    cmpBar = cmp.querySelector(".xp-cmp-bar"),
    cmpTa = cmp.querySelector(".xp-cmp-ta"),
    cmpTb = cmp.querySelector(".xp-cmp-tb"),
    cmpPairs = cmp.querySelector(".xp-cmp-pairs");
  let wipe = 50,
    wipeTick = 50,
    wiping = false,
    pair = 0;
  function setWipe(v, user) {
    wipe = Math.max(0, Math.min(100, v));
    cmpB.style.clipPath = `inset(0 0 0 ${wipe}%)`;
    cmpBar.style.transform = `translateX(${(wipe / 100) * cmp.clientWidth}px)`;
    cmpTa.style.opacity = wipe < 12 ? 0 : 1;
    cmpTb.style.opacity = wipe > 88 ? 0 : 1;
    if (user && Math.abs(wipe - wipeTick) >= 5) {
      wipeTick = wipe;
      MagicAudio.playSfx("tick", { pitch: wipe / 100 });
    }
  }
  const wipeAt = (e) => {
    const r = cmp.getBoundingClientRect();
    setWipe(((e.clientX - r.left) / r.width) * 100, true);
  };
  cmp.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".xp-cmp-pairs")) return;
    wiping = true;
    wipeAt(e);
  });
  document.addEventListener("pointermove", (e) => wiping && wipeAt(e));
  document.addEventListener("pointerup", () => (wiping = false));
  function findNode(id) {
    const f = flatNodes(topic).find((x) => x.node.id === id);
    return f && f.node;
  }
  function buildCompare(i) {
    const list = topic.compare || [];
    if (!list.length) return;
    pair = Math.max(0, Math.min(list.length - 1, i || 0));
    const c = list[pair],
      a = findNode(c.a),
      b = findNode(c.b);
    paint(cmpA, a.img, a.label);
    paint(cmpB, b.img, b.label);
    cmpTa.textContent = a.label;
    cmpTb.textContent = b.label;
    cmpPairs.replaceChildren(
      ...(list.length > 1
        ? list.map((p, k) => {
            const btn = el("button", "xp-chip" + (k === pair ? " xp-on" : ""), p.title || `${k + 1}`);
            btn.type = "button";
            btn.addEventListener("click", () => {
              MagicAudio.playSfx("tap");
              buildCompare(k);
            });
            return btn;
          })
        : []),
    );
    cmpPairs.hidden = list.length < 2;
    // the panel: what to look for
    cardK.textContent = "Compare";
    cardName.textContent = c.title || `${a.label} and ${b.label}`;
    cardFact.textContent = c.note || "";
    cardFacts.replaceChildren();
    paint(cardPic, a.img, a.label);
    setWipe(50);
    if (!still) {
      // a short sweep so the class sees there are two pictures: right, then back to the middle
      const t0 = performance.now();
      const sweep = (t) => {
        if (mode !== "compare" || wiping) return;
        const u = Math.min(1, (t - t0) / 1400);
        setWipe(50 + 30 * Math.sin(u * Math.PI * 2) * (1 - u));
        if (u < 1) requestAnimationFrame(sweep);
      };
      requestAnimationFrame(sweep);
    }
    if (c.note) MagicAudio.speak({ text: c.note, lang: "en-IN", clipOnly: true });
  }

  // ---------- the panel ----------
  const title = el("h1", "xp-title");
  ui.panel.insertBefore(title, ui.goal);
  const view = ME.toggle(
    ui.panel,
    [
      { id: "picture", label: "Real picture" },
      { id: "3d", label: "3D model" },
      { id: "map", label: "Mind map" },
      { id: "compare", label: "Compare" },
    ],
    "picture",
    (id) => setMode(id),
  );
  view.el.classList.add("xp-view");
  // Cut open: shown in the 3D view only
  const cutBox = el("div", "xp-cut");
  ui.panel.appendChild(cutBox);
  const cutSlider = ME.slider(cutBox, { label: "Cut open", min: 0, max: 100, step: 10, value: 0, unit: "%" }, (v) => {
    if (s3d && s3d.cut) s3d.cut(v / 100);
  });
  cutBox.hidden = true;
  const askBox = el("form", "xp-ask");
  askBox.innerHTML =
    '<label class="xp-ask-k" for="xpAsk">Ask the wall</label>' +
    '<div class="xp-ask-row"><input id="xpAsk" autocomplete="off" maxlength="120" placeholder="Show me the kidney" />' +
    '<button type="button" class="xp-mic" aria-label="Speak"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>' +
    '<button type="submit" class="xp-go">Show</button></div><div class="xp-chips"></div><div class="xp-ask-note" aria-live="polite"></div>';
  ui.panel.appendChild(askBox);
  const askInput = askBox.querySelector("input"),
    askNote = askBox.querySelector(".xp-ask-note"),
    chips = askBox.querySelector(".xp-chips"),
    mic = askBox.querySelector(".xp-mic");
  const card = el("div", "st-card xp-card");
  card.innerHTML =
    '<div class="xp-card-pic"></div><div class="xp-card-body"><div class="xp-card-k"></div><h2 class="xp-card-name"></h2><p class="xp-card-fact"></p><ul class="xp-card-facts"></ul></div>';
  ui.panel.appendChild(card);
  const cardPic = card.querySelector(".xp-card-pic"),
    cardK = card.querySelector(".xp-card-k"),
    cardName = card.querySelector(".xp-card-name"),
    cardFact = card.querySelector(".xp-card-fact"),
    cardFacts = card.querySelector(".xp-card-facts");

  // ---------- the live 3D model: the 3D view, and the middle of the mind map ----------
  let h3 = null,
    s3d = null,
    s3dKind = null,
    mid3d = null, // the mind map's middle disc, where the model sits in map mode
    stopTie = null;
  const tieSvg = document.createElementNS(SVG, "svg");
  tieSvg.setAttribute("class", "xp-ties");
  const tiePath = document.createElementNS(SVG, "path");
  tiePath.setAttribute("class", "xp-tie");
  const tieDot = document.createElementNS(SVG, "circle");
  tieDot.setAttribute("class", "xp-tie-dot");
  tieDot.setAttribute("r", "9");
  tieSvg.append(tiePath, tieDot);
  // kits that bring their own labels (the heart); the others take the topic's branch names
  const KIT_LABELS = ["heart", "lungs", "eye", "cell", "atom", "molecule"];
  const TAG_COLORS = ["#631654", "#CC3054", "#E96E24", "#2FA86A", "#4D6FD0", "#9A6A1E"];
  const partOf = (node) => (node && topic && topic.model3d ? topic.model3d.parts[node.id] || node.id : null);
  function ensure3d() {
    const m = topic && topic.model3d;
    if (!m) return Promise.resolve(null);
    if (s3d && s3dKind === m.kind) return Promise.resolve(s3d);
    drop3d();
    s3dKind = m.kind;
    const my = token;
    return import("/shared/scene3d.js")
      .then((mod) => {
        if (my !== token || !topic.model3d || s3dKind !== topic.model3d.kind) return null;
        h3 = el("div", "xp-3d");
        stage.appendChild(h3);
        s3d = mod.Scene3D.mount(
          h3,
          // the heart kit brings the frozen lub-dub heartbeat (the global mute silences it)
          {
            kind: m.kind,
            ...(m.model ? { model: m.model } : {}),
            // our own model names its parts: its labels are the topic's own branch names
            ...(m.model && m.model.parts && !KIT_LABELS.includes(m.kind)
              ? {
                  labels: flatNodes(topic)
                    .filter((f) => m.model.parts[partOf(f.node)])
                    .map((f, i) => ({
                      text: f.node.label,
                      part: partOf(f.node),
                      color: TAG_COLORS[i % TAG_COLORS.length],
                    })),
                }
              : {}),
          },
          {
            onPart: (part) => {
              const f = flatNodes(topic).find((x) => partOf(x.node) === part);
              if (f) focus3d(f.node, f.parent);
            },
          },
        );
        if (!s3d) {
          h3.remove();
          h3 = null;
        } else s3d.show(false);
        return s3d;
      })
      .catch(() => null);
  }
  function drop3d() {
    untie();
    if (s3d) s3d.stop();
    if (h3) h3.remove();
    s3d = h3 = s3dKind = null;
  }
  // where: "full" (the 3D view), "mid" (the middle of the mind map) or null (put away)
  function place3d(where) {
    if (!s3d) return;
    untie();
    s3d.focus(null);
    s3d.show(false);
    if (!where) return;
    h3.classList.toggle("xp-3d-full", where === "full");
    h3.classList.toggle("xp-3d-mid", where === "mid");
    (where === "full" ? stage : mid3d).appendChild(h3);
    s3d.closer(where === "mid" ? 0.74 : 1);
    s3d.show(true);
  }
  function focus3d(node, parentId) {
    const part = partOf(node);
    if (s3d && part) s3d.focus(part);
    MagicAudio.playSfx("zoom-in");
    back.hidden = false;
    stage.classList.add("xp-zoomed");
    paint(insetPic, node.img, node.label);
    insetName.textContent = node.label;
    inset.classList.add("xp-inset-left");
    inset.hidden = false;
    inset.classList.remove("xp-pop");
    void inset.offsetWidth;
    inset.classList.add("xp-pop");
    mark(node.id);
    const parent = parentId && flatNodes(topic).find((f) => f.node.id === parentId);
    tell(node, parent ? parent.node.label : topic.title);
  }
  // the tie: a glowing line from a branch to its part on the turning model, kept on the spot
  function tie(id) {
    untie();
    tieSvg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    tieSvg.setAttribute("width", W);
    tieSvg.setAttribute("height", H);
    mind.appendChild(tieSvg);
    tieSvg.classList.remove("xp-tie-on");
    void tieSvg.offsetWidth;
    tieSvg.classList.add("xp-tie-on");
    const node = flatNodes(topic).find((f) => f.node.id === id).node;
    stopTie = ME.loop(tieSvg, () => {
      const w = s3d && h3 && h3.isConnected && s3d.where(partOf(node));
      const p = layout && (layout.pos[id] || null);
      if (!w || !p) return;
      const wr = world.getBoundingClientRect(),
        hr = h3.getBoundingClientRect(),
        k = wr.width / W || 1;
      const x = (hr.left - wr.left) / k + w.x,
        y = (hr.top - wr.top) / k + w.y;
      const at = open === id && p.open ? p.open : p;
      tiePath.setAttribute("d", curve(at, { x, y }, 0.12));
      tieDot.setAttribute("cx", x);
      tieDot.setAttribute("cy", y);
      tieSvg.style.opacity = w.facing > -0.25 ? 1 : 0.25;
    });
  }
  function untie() {
    if (stopTie) stopTie();
    stopTie = null;
    tieSvg.remove();
  }

  let topic = null,
    mode = "picture",
    W = 0,
    H = 0,
    heroBox = null, // the hero picture's box inside the stage, in px
    nodeEls = {},
    spotEls = {},
    layout = null,
    open = null, // the branch whose small parts are showing
    cam = { x: 0, y: 0, s: 1 },
    stack = [],
    index = [],
    token = 0;

  // ---------- camera: translate + scale of the world, eased by CSS (transform only) ----------
  function apply(instant) {
    world.style.transition = instant || still ? "none" : "";
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`;
    world.style.setProperty("--inv", (1 / cam.s).toFixed(3));
  }
  function look(px, py, s) {
    // the point (px, py) of the world comes to the middle of the stage at scale s, without ever
    // showing past the world's edges
    let x = W / 2 - px * s,
      y = H / 2 - py * s;
    x = Math.min(0, Math.max(W - W * s, x));
    y = Math.min(0, Math.max(H - H * s, y));
    return { x, y, s };
  }
  function zoomTo(px, py, s) {
    stack.push({ ...cam });
    cam = look(px, py, s);
    apply();
    MagicAudio.playSfx("zoom-in");
    back.hidden = false;
    stage.classList.add("xp-zoomed");
  }
  function zoomOut(all) {
    if (mode === "3d") {
      // the model's own camera moves back out; it stays turned as the teacher left it
      if (back.hidden) return;
      if (s3d) s3d.focus(null);
      MagicAudio.playSfx("zoom-out");
      back.hidden = true;
      inset.hidden = true;
      stage.classList.remove("xp-zoomed");
      mark(null);
      return;
    }
    if (!stack.length) return;
    cam = all ? stack[0] : stack.pop();
    if (all) stack = [];
    apply();
    MagicAudio.playSfx("zoom-out");
    back.hidden = !stack.length;
    if (!stack.length) {
      stage.classList.remove("xp-zoomed");
      inset.hidden = true;
      mark(null);
      if (mode === "map") collapse();
      if (s3d && mode === "map") s3d.focus(null);
      untie();
    }
  }
  back.addEventListener("click", () => zoomOut(false));

  // ---------- the panel card and the voice ----------
  function tell(node, parentLabel) {
    cardK.textContent = node ? parentLabel || topic.title : topic.subject || "Explore";
    cardName.textContent = node ? node.label : topic.title;
    cardFact.textContent = node ? node.fact : topic.intro;
    cardFacts.replaceChildren(...((node && node.facts) || []).map((f) => el("li", null, f)));
    paint(cardPic, node ? node.img : topic.hero && { src: topic.hero.src }, node ? node.label : topic.title);
    ME.pop && ME.pop(card);
    const line = node ? [node.label + ".", node.fact].join(" ") : topic.intro;
    if (line) {
      MagicAudio.stop && MagicAudio.stop();
      // recorded Kore clips only: until Explore lines are recorded, no robotic voice (Meeran, 2026-12-17)
      MagicAudio.speak({ text: line, lang: "en-IN", clipOnly: true });
    }
  }
  function mark(id) {
    Object.entries(spotEls).forEach(([k, s]) => s.classList.toggle("xp-on", k === id));
    Object.entries(nodeEls).forEach(([k, n]) => n.classList.toggle("xp-on", k === id));
  }

  // ---------- size: the hero picture's box fitted into the stage ----------
  function size() {
    const r = ui.holder.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const w = Math.round(r.width),
      h = Math.round(r.height);
    if (w === W && h === H) return false;
    W = w;
    H = h;
    stage.style.width = W + "px";
    stage.style.height = H + "px";
    world.style.width = W + "px";
    world.style.height = H + "px";
    return true;
  }
  function placeHero() {
    if (!topic || !topic.hero || !heroBox) return;
    const ar = topic.hero.aspect || heroBox.ar || 1,
      padX = W * 0.08,
      padY = H * 0.07,
      bw = W - padX * 2,
      bh = H - padY * 2,
      w = Math.min(bw, bh * ar),
      h = w / ar;
    Object.assign(heroBox, { x: (W - w) / 2, y: (H - h) / 2, w, h });
    const hb = pic.querySelector(".xp-hero");
    hb.style.transform = `translate(${heroBox.x}px, ${heroBox.y}px)`;
    hb.style.width = w + "px";
    hb.style.height = h + "px";
  }

  // ---------- picture mode ----------
  function buildPicture() {
    pic.replaceChildren();
    spotEls = {};
    if (!topic.hero) return;
    const hb = el("div", "xp-hero xp-" + topic.hero.kind);
    const img = el("img");
    img.alt = topic.hero.alt || topic.title;
    img.draggable = false;
    hb.appendChild(img);
    if (topic.hero.kind === "cutout") hb.appendChild(el("div", "xp-ground"));
    pic.appendChild(hb);
    heroBox = { ar: 1 };
    // a map's own route is drawn over it as a glowing line
    if (topic.hero.route && topic.hero.route.length > 1) {
      const sv = document.createElementNS(SVG, "svg");
      sv.setAttribute("class", "xp-route");
      sv.setAttribute("viewBox", "0 0 100 100");
      sv.setAttribute("preserveAspectRatio", "none");
      const d = "M" + topic.hero.route.map((p) => p.join(" ")).join(" L");
      ["xp-route-case", "xp-route-line"].forEach((c) => {
        const p = document.createElementNS(SVG, "path");
        p.setAttribute("d", d);
        p.setAttribute("class", c);
        p.setAttribute("vector-effect", "non-scaling-stroke");
        sv.appendChild(p);
      });
      hb.appendChild(sv);
    }
    flatNodes(topic).forEach(({ node, parent }) => {
      if (!node.at) return;
      const s = el("button", "xp-spot");
      s.type = "button";
      s.style.left = node.at[0] + "%";
      s.style.top = node.at[1] + "%";
      s.setAttribute("aria-label", node.label);
      s.appendChild(el("i"));
      const tag = el("span", "xp-spot-tag", node.label);
      // labels sit on the outer side of the picture so they never cover the middle (§10)
      if (node.at[0] > 60) s.classList.add("xp-left");
      s.appendChild(tag);
      s.addEventListener("click", (e) => {
        e.stopPropagation();
        focusSpot(node, parent);
      });
      hb.appendChild(s);
      spotEls[node.id] = s;
    });
    img.onload = () => {
      heroBox.ar = img.naturalWidth / img.naturalHeight || 1;
      placeHero();
    };
    img.src = topic.hero.src;
  }
  function focusSpot(node, parentId) {
    if (!heroBox) return;
    const px = heroBox.x + (node.at[0] / 100) * heroBox.w,
      py = heroBox.y + (node.at[1] / 100) * heroBox.h;
    if (stack.length) {
      cam = stack[0];
      stack = [];
    }
    zoomTo(px, py, topic.hero.kind === "map" ? 2.6 : 2.2);
    mark(node.id);
    // the part's own real picture, in a window on the side away from the point
    paint(insetPic, node.img, node.label);
    insetName.textContent = node.label;
    inset.classList.toggle("xp-inset-left", node.at[0] > 50);
    inset.hidden = false;
    inset.classList.remove("xp-pop");
    void inset.offsetWidth;
    inset.classList.add("xp-pop");
    const parent = parentId && flatNodes(topic).find((f) => f.node.id === parentId);
    tell(node, parent ? parent.node.label : topic.title);
  }

  // ---------- mind-map mode ----------
  function buildMind() {
    if (s3d) s3d.show(false); // the model may sit in the old middle: stop it before it goes
    untie();
    [...mind.querySelectorAll(".xp-node")].forEach((n) => n.remove());
    links.replaceChildren();
    nodeEls = {};
    open = null;
    mind.classList.remove("xp-focus");
    layout = mindLayout(topic, W, H);
    links.setAttribute("viewBox", `0 0 ${W} ${H}`);
    links.setAttribute("width", W);
    links.setAttribute("height", H);
    // the middle: the topic's own picture
    const mid = el("div", "xp-node xp-mid");
    mid.style.width = mid.style.height = layout.mid + "px";
    mid.style.transform = `translate(${layout.cx - layout.mid / 2}px, ${layout.cy - layout.mid / 2}px)`;
    const mp = el("div", "xp-disc");
    paint(mp, topic.hero && topic.hero.kind !== "map" ? topic.hero.src : topic.nodes[0].img, topic.title);
    mid.appendChild(mp);
    mid.appendChild(el("div", "xp-name xp-name-mid", topic.title));
    mind.appendChild(mid);
    let down = null;
    mid.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }), true);
    mid.addEventListener("click", (e) => {
      // a drag turned the model: not a tap
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
      zoomOut(true);
      tell(null);
    });
    mid3d = null;
    if (topic.model3d) {
      // the live model takes the middle (the picture stays under it until the model is ready)
      mid.classList.add("xp-3dmid");
      mid3d = mp;
      ensure3d().then(() => {
        if (mode === "map" && mid3d === mp) place3d("mid");
      });
    }
    flatNodes(topic).forEach(({ node, parent }, i) => {
      const p = layout.pos[node.id];
      const n = el("button", "xp-node" + (parent ? " xp-kid" : ""));
      n.type = "button";
      n.style.width = n.style.height = p.d + "px";
      n.style.setProperty("--x", p.x - p.d / 2 + "px");
      n.style.setProperty("--y", p.y - p.d / 2 + "px");
      const src = parent ? layout.pos[parent].open || layout.pos[parent] : { x: layout.cx, y: layout.cy };
      n.style.setProperty("--fx", src.x - p.d / 2 + "px");
      n.style.setProperty("--fy", src.y - p.d / 2 + "px");
      n.addEventListener("animationend", () => (n.style.animation = "none"));
      n.style.animationDelay = still ? "0s" : (parent ? 0 : 0.25 + i * 0.12) + "s";
      const disc = el("div", "xp-disc");
      paint(disc, node.img, node.label);
      n.appendChild(disc);
      n.appendChild(el("div", "xp-name", node.label));
      if (node.children) n.appendChild(el("b", "xp-more", "+" + node.children.length));
      n.setAttribute("aria-label", node.label);
      n.addEventListener("click", () => focusNode(node, parent));
      mind.appendChild(n);
      nodeEls[node.id] = n;
      // its link: a gentle curve from its parent (or the middle), drawn as the branch grows
      const from = parent ? layout.pos[parent].open || layout.pos[parent] : { x: layout.cx, y: layout.cy };
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", curve(from, p, parent ? 0 : 0.18));
      path.setAttribute("class", "xp-link" + (parent ? " xp-kid-link" : ""));
      path.dataset.id = node.id;
      if (parent) path.dataset.parent = parent;
      path.style.animationDelay = n.style.animationDelay;
      links.appendChild(path);
      if (parent) {
        n.classList.add("xp-hide");
        path.classList.add("xp-hide");
        n.dataset.parent = parent;
      }
    });
    links.querySelectorAll("path").forEach((p) => {
      const L = p.getTotalLength();
      p.style.setProperty("--len", L);
    });
  }
  function curve(from, to, bend) {
    const mx = (from.x + to.x) / 2,
      my = (from.y + to.y) / 2,
      qx = mx - (to.y - from.y) * bend,
      qy = my + (to.x - from.x) * bend;
    return `M${from.x} ${from.y} Q${qx} ${qy} ${to.x} ${to.y}`;
  }
  // a branch slides to its open place (or back home), its link following it
  function moveBranch(id, to) {
    const p = layout.pos[id],
      n = nodeEls[id],
      at = to || p;
    n.style.setProperty("--x", at.x - p.d / 2 + "px");
    n.style.setProperty("--y", at.y - p.d / 2 + "px");
    const link = links.querySelector(`path[data-id="${id}"]`);
    if (link) {
      link.setAttribute("d", curve({ x: layout.cx, y: layout.cy }, at, 0.18));
      link.classList.toggle("xp-open-link", !!to);
    }
  }
  function collapse() {
    if (open && layout.pos[open]) moveBranch(open);
    Object.values(nodeEls).forEach((n) => n.classList.remove("xp-open"));
    open = null;
    mind.querySelectorAll("[data-parent]").forEach((n) => n.classList.add("xp-hide"));
    links.querySelectorAll("[data-parent]").forEach((n) => n.classList.add("xp-hide"));
    mind.classList.remove("xp-focus");
  }
  function focusNode(node, parentId) {
    const p = layout.pos[node.id];
    if (open === node.id && node.children) {
      // tapping the open branch again: speak it, stay where we are
      mark(node.id);
      tell(node, topic.title);
      return;
    }
    if (node.children) {
      collapse();
      inset.hidden = true;
      open = node.id;
      if (p.open) moveBranch(node.id, p.open);
      mind.querySelectorAll(`[data-parent="${node.id}"]`).forEach((n, i) => {
        n.classList.remove("xp-hide");
        n.style.animationDelay = still ? "0s" : 0.35 + i * 0.1 + "s";
      });
      links.querySelectorAll(`[data-parent="${node.id}"]`).forEach((n) => n.classList.remove("xp-hide"));
      mind.classList.add("xp-focus");
      nodeEls[node.id].classList.add("xp-open");
      if (stack.length) {
        cam = stack[0];
        stack = [];
      }
      const o = p.open || p;
      zoomTo(o.x, o.y, 1.5);
    } else {
      if (!parentId) {
        inset.hidden = true;
        collapse();
        if (stack.length) {
          cam = stack[0];
          stack = [];
        }
      }
      if (parentId) {
        // a small part of an open branch: the camera stays on the branch; its own picture pops
        // up large in the window
        MagicAudio.playSfx("pop");
        paint(insetPic, node.img, node.label);
        insetName.textContent = node.label;
        inset.classList.toggle("xp-inset-left", p.x > layout.pos[parentId].x);
        inset.hidden = false;
        inset.classList.remove("xp-pop");
        void inset.offsetWidth;
        inset.classList.add("xp-pop");
      } else if (s3d && mid3d && s3d.where(partOf(node))) {
        // a part the model has: the camera takes in both the branch and the model's middle
        zoomTo((p.x + layout.cx) / 2, (p.y + layout.cy) / 2, 1.3);
      } else zoomTo(p.x, p.y, 1.9);
    }
    if (s3d && mid3d) {
      const part = partOf(node);
      if (s3d.where(part)) {
        s3d.focus(part);
        tie(node.id);
      } else if (!parentId) {
        s3d.focus(null);
        untie();
      }
    }
    mark(node.id);
    const parent = parentId && flatNodes(topic).find((f) => f.node.id === parentId);
    tell(node, parent ? parent.node.label : topic.title);
  }

  // ---------- modes and topics ----------
  function setMode(m) {
    if (m === "3d" && !(topic && topic.model3d)) m = "picture";
    if (m === "compare" && !(topic && topic.compare && topic.compare.length)) m = "picture";
    const from = mode;
    mode = m;
    view.set(m);
    untie();
    stage.classList.toggle("xp-3dmode", m === "3d");
    stage.classList.toggle("xp-cmpmode", m === "compare");
    cmp.hidden = m !== "compare";
    cutBox.hidden = m !== "3d";
    if (m !== "3d") {
      cutSlider.set(0);
      if (s3d && s3d.cut) s3d.cut(0);
    }
    if (m === "compare") {
      place3d(null);
      buildCompare(pair);
    }
    if (m === "3d") {
      if (from === "picture") MagicAudio.playSfx("zoom-in"); // the picture flies into the model
      ensure3d().then(() => mode === "3d" && place3d("full"));
    } else if (m === "picture") place3d(null);
    stack = [];
    cam = { x: 0, y: 0, s: 1 };
    apply(true);
    back.hidden = true;
    inset.hidden = true;
    stage.classList.remove("xp-zoomed");
    mark(null);
    stage.classList.toggle("xp-mapmode", m === "map");
    if (m === "map") buildMind();
    ui.goal.textContent =
      m === "map"
        ? topic.model3d
          ? "Tap a branch: the model turns to that part. Drag the model to turn it all the way round."
          : "Tap a branch to zoom in. A branch with + opens into smaller parts."
        : m === "3d"
          ? "Drag to turn it all the way round. Tap a name to zoom in on that part. Slide Cut open to see inside."
          : m === "compare"
            ? "Drag the line across to compare the two. What is the same, and what is different?"
            : topic.goal || "Tap a part to zoom in.";
  }
  function show(t) {
    topic = normalizeTopic(t);
    if (!topic) throw new Error("This topic could not be read.");
    stage.classList.add("xp-swap");
    setTimeout(() => stage.classList.remove("xp-swap"), 500);
    title.textContent = topic.title;
    credit.textContent = [topic.credit, topic.model3d && topic.model3d.model && topic.model3d.model.credit]
      .filter(Boolean)
      .join(" ");
    ui.goal.hidden = false;
    size();
    buildPicture();
    if (index.length) {
      chipSubject = topic.subject || chipSubject;
      drawChips();
    }
    const hasPicture = !!topic.hero && flatNodes(topic).some((f) => f.node.at);
    if (!topic.model3d || (s3dKind && s3dKind !== topic.model3d.kind)) drop3d();
    view.el.querySelector('[data-id="picture"]').hidden = !hasPicture;
    view.el.querySelector('[data-id="3d"]').hidden = !topic.model3d;
    view.el.querySelector('[data-id="compare"]').hidden = !(topic.compare && topic.compare.length);
    pair = 0;
    view.el.style.display = hasPicture || topic.model3d || (topic.compare && topic.compare.length) ? "" : "none";
    setMode(hasPicture ? "picture" : "map");
    tell(null);
  }
  // the library grows chapter by chapter, so its chips come one subject at a time: a row of
  // subjects, then that subject's topics (the open topic's subject first)
  const chip = (label, cls, on, fn) => {
    const b = el("button", "xp-chip" + cls + (on ? " xp-on" : ""), label);
    b.type = "button";
    b.addEventListener("click", () => {
      MagicAudio.playSfx("tap");
      fn();
    });
    return b;
  };
  const row = (kids, cls) => {
    const r = el("div", "xp-chip-row" + cls);
    r.replaceChildren(...kids);
    return r;
  };
  // opts.only (a lesson chapter's topics): just those chips, in that order, and no subject row;
  // "Ask the wall" still searches the whole library
  let chipSubject = null;
  const only = Array.isArray(opts.only) && opts.only.length ? opts.only : null;
  function drawChips() {
    if (only) {
      const mine = only.map((id) => index.find((t) => t.id === id)).filter(Boolean);
      chips.style.display = mine.length < 2 ? "none" : ""; // one topic: no chip row
      chips.replaceChildren(
        row(
          mine.map((t) => chip(t.short || t.title, "", topic && topic.id === t.id, () => openTopic(t.id))),
          "",
        ),
      );
      return;
    }
    const subjects = [...new Set(index.map((t) => t.subject || "More"))];
    if (!subjects.includes(chipSubject)) chipSubject = (topic && topic.subject) || subjects[0];
    chips.replaceChildren(
      ...(subjects.length > 1
        ? [
            row(
              subjects.map((sj) =>
                chip(sj, " xp-subject", sj === chipSubject, () => {
                  chipSubject = sj;
                  drawChips();
                }),
              ),
              " xp-subjects",
            ),
          ]
        : []),
      row(
        index
          .filter((t) => (t.subject || "More") === chipSubject)
          .map((t) => chip(t.short || t.title, "", topic && topic.id === t.id, () => openTopic(t.id))),
        "",
      ),
    );
  }
  async function loadIndex() {
    if (index.length) return index;
    try {
      const r = await fetch(library + "index.json", { cache: "no-cache" });
      index = (await r.json()).topics || [];
    } catch {
      index = [];
    }
    drawChips();
    return index;
  }
  async function openTopic(id) {
    const my = ++token;
    const r = await fetch(library + encodeURIComponent(id) + ".json", { cache: "no-cache" });
    if (!r.ok) throw new Error("No topic " + id);
    const t = await r.json();
    if (my === token) show(t);
  }

  // "Show me the kidney": our own library first (works offline), else the AI add-on (online)
  async function ask(text) {
    const q = String(text || "").trim();
    if (!q) return;
    askNote.textContent = "";
    await loadIndex();
    const id = matchTopic(q, index);
    if (id) {
      MagicAudio.playSfx("zoom-in");
      await openTopic(id);
      if (opts.mapFirst !== false) setTimeout(() => setMode("map"), still ? 0 : 900);
      return;
    }
    const subject = askSubject(q);
    busy.hidden = false;
    busy.textContent = `Building a mind map of “${subject}”…`;
    try {
      const token_ = localStorage.getItem("wallAuthToken");
      const r = await fetch("/api/ai/explore", {
        method: "POST",
        headers: { "content-type": "application/json", ...(token_ ? { authorization: "Bearer " + token_ } : {}) },
        body: JSON.stringify({ q, level: opts.level || "" }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || "The AI is not available on this wall.");
      show(body.topic);
      askNote.textContent = "Written by AI: check it before you teach from it.";
    } catch (e) {
      askNote.textContent =
        (e && e.message) +
        " Topics ready on this wall: " +
        index.map((t) => t.title.replace(/^The /, "")).join(", ") +
        ".";
    } finally {
      busy.hidden = true;
    }
  }
  askBox.addEventListener("submit", (e) => {
    e.preventDefault();
    MagicAudio.playSfx("tap");
    ask(askInput.value);
  });
  // speech to text where the browser has it (online Chrome / Edge); typing always works
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) mic.hidden = true;
  else
    mic.addEventListener("click", () => {
      const r = new Rec();
      r.lang = "en-IN";
      r.interimResults = false;
      mic.classList.add("xp-listening");
      r.onresult = (e) => {
        askInput.value = e.results[0][0].transcript;
        ask(askInput.value);
      };
      r.onend = () => mic.classList.remove("xp-listening");
      r.onerror = () => {
        mic.classList.remove("xp-listening");
        askNote.textContent = "The microphone did not hear that. Type it instead.";
      };
      r.start();
    });

  // refit on resize: the hero box and the mind map are laid out in stage px
  const ro = new ResizeObserver(() => {
    if (!size() || !topic) return;
    placeHero();
    if (mode === "map") buildMind();
    cam = { x: 0, y: 0, s: 1 };
    stack = [];
    apply(true);
    back.hidden = true;
    inset.hidden = true;
  });
  ro.observe(ui.holder);
  loadIndex();

  return {
    open: (t) => (typeof t === "string" ? openTopic(t) : show(t)),
    ask,
    mode: setMode,
    zoomOut: () => zoomOut(false),
    tapPart: (id) => {
      const f = flatNodes(topic).find((x) => x.node.id === id);
      if (!f) return;
      if (mode === "map") focusNode(f.node, f.parent);
      else if (f.node.at) focusSpot(f.node, f.parent);
    },
    stop: () => ro.disconnect(),
  };
}

export const Explore = { mount };
if (typeof window !== "undefined") window.MagicExplore = Explore;
