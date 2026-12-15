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

  // ---------- the panel ----------
  const title = el("h1", "xp-title");
  ui.panel.insertBefore(title, ui.goal);
  const view = ME.toggle(
    ui.panel,
    [
      { id: "picture", label: "Real picture" },
      { id: "map", label: "Mind map" },
    ],
    "picture",
    (id) => setMode(id),
  );
  view.el.classList.add("xp-view");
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
      MagicAudio.speak({ text: line, lang: "en-IN" });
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
    mid.addEventListener("click", () => {
      zoomOut(true);
      tell(null);
    });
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
      } else zoomTo(p.x, p.y, 1.9);
    }
    mark(node.id);
    const parent = parentId && flatNodes(topic).find((f) => f.node.id === parentId);
    tell(node, parent ? parent.node.label : topic.title);
  }

  // ---------- modes and topics ----------
  function setMode(m) {
    mode = m;
    view.set(m);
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
        ? "Tap a branch to zoom in. A branch with + opens into smaller parts."
        : topic.goal || "Tap a part to zoom in.";
  }
  function show(t) {
    topic = normalizeTopic(t);
    if (!topic) throw new Error("This topic could not be read.");
    stage.classList.add("xp-swap");
    setTimeout(() => stage.classList.remove("xp-swap"), 500);
    title.textContent = topic.title;
    credit.textContent = topic.credit || "";
    ui.goal.hidden = false;
    size();
    buildPicture();
    const hasPicture = !!topic.hero && flatNodes(topic).some((f) => f.node.at);
    view.el.style.display = hasPicture ? "" : "none";
    setMode(hasPicture ? "picture" : "map");
    tell(null);
  }
  async function loadIndex() {
    if (index.length) return index;
    try {
      const r = await fetch(library + "index.json", { cache: "no-cache" });
      index = (await r.json()).topics || [];
    } catch {
      index = [];
    }
    chips.replaceChildren(
      ...index.map((t) => {
        const b = el("button", "xp-chip", t.short || t.title);
        b.type = "button";
        b.addEventListener("click", () => {
          MagicAudio.playSfx("tap");
          openTopic(t.id);
        });
        return b;
      }),
    );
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
