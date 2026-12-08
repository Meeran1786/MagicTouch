// T-J Guided Journey: step-by-step visual storytelling on a map or diagram, for every subject (a river
// from source to sea, a ruler's forts, blood through the heart, a ray through a lens, a construction).
// The camera flies to each milestone, a glowing path draws itself with beads flowing along it, regions
// flood in and pins pop up, while the narration plays in English, Hindi or Telugu (CLAUDE.md §11).
// The engine is /shared/journey-engine.js; this template lays it out in the Gold Standard split screen:
//   left   the journey picker (when there are two or more), the stage, and the transport bar below it
//          (Play / Pause, Replay, the step scrubber, Slow | Normal | Fast)
//   right  language and sound switches, the yellow goal card, rolling read-outs, the milestone card
//          (English title + Hindi/Telugu, narration, key facts, optional media), layer switches, and a
//          check question when a journey ends.
// Activity data:
//   baseMap   { svg | src, geo: {west, east, south, north}, aspect, bg, note, north }   the base canvas:
//             src = an offline .webp/.png/.jpg, svg = a layered SVG file (or inline "<svg …>"); with a
//             geo box every point is [lat, lon] and pins/cameras are {lat, lon}, else [x, y] / {x, y} in %
//   layers    optional [{ id, name, on }]   switches for pins with that "layer" ("labels" hides labels)
//   journeys  [{ id, title: {en, hi, te}, short, color, goal, baseMap?, overview: {…, zoom},
//                steps: [ step ], check?: { q, options, answer, explain } }]
//   step      { title: {en, hi, te}, short, when, camera: {lat, lon | x, y, zoom},
//               path?: { points, color, width, style: "river" | "route" | "line", flow, reverseFlow },
//               region?: { points, color, label, labelAt: [lat, lon] | [x, y] },
//               pins?: [{ lat, lon | x, y, label, text, kind, layer, side, major, at, sfx }],
//               narration: {en, hi, te}, facts: [..], stat?: { k, v, unit, dp? }, sfx, media, duration }
//   sources   [{ title, url }]   where the facts come from (shown nowhere on the wall; kept for review)
//   goal, doneText               optional texts
import { MT } from "../js/kit.js";
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { Journey, textIn } from "/shared/journey-engine.js";
import { mountMedia } from "../js/media.js";

// Runs inside the engine page's header and instruction line (not full screen).
export const meta = { fullscreen: false };

export default function guidedJourney(area, d, ctx) {
  const journeys = d.journeys || [];
  const ui = ME.split(area, { goal: "Press ▶ Play to start the journey." });
  ui.wrap.classList.add("jr-wrap");
  const col = el("div", "jr-col", ui.holder);
  const split = el("div", "jr-split", col);
  const rail = el("div", "jr-rail", split);
  rail.hidden = journeys.length < 2;
  const stageEl = el("div", "", split);
  let transport = null;

  // ── the panel ──
  // the voice language is the wall's one choice (MagicAudio.voiceLang, the English | हिंदी | తెలుగు
  // switch ME.split puts beside the speaker): the card, the narration and every spoken line follow it
  // the journey's own { en, hi, te } words feed the screen-text layer, so every card, pin and
  // button follows the switch too (lines that are only English come from translations.json)
  const own = { "hi-IN": {}, "te-IN": {}, "ur-IN": {} };
  (function learn(o) {
    if (!o || typeof o !== "object") return;
    if (typeof o.en === "string") {
      if (typeof o.hi === "string") own["hi-IN"][o.en] = o.hi;
      if (typeof o.te === "string") own["te-IN"][o.en] = o.te;
      if (typeof o.ur === "string") own["ur-IN"][o.en] = o.ur;
    }
    Object.values(o).forEach(learn);
  })(d);
  MagicAudio.addTranslations(own);
  const shortOf = (l) => (l === "hi-IN" ? "hi" : l === "te-IN" ? "te" : l === "ur-IN" ? "ur" : "en");
  let lang = shortOf(MagicAudio.speakingLang());
  const offLang = MagicAudio.onVoiceLang(function () {
    lang = shortOf(MagicAudio.speakingLang());
    player.lang(lang);
    if (player.index >= 0) showStep(cur.steps[player.index], player.index, cur.steps.length, true);
  });
  const reads = ME.reads(ui.panel, [
    { id: "s", k: "Milestone" },
    { id: "v", k: " ", accent: true },
  ]);
  const statBox = reads.el.children[1];
  const statK = statBox.querySelector(".k"),
    statU = statBox.querySelector(".u");
  const info = ME.info(ui.panel, { tag: "Journey", title: "", body: "" });
  const slot = el("div", "sim-media", ui.panel);
  slot.style.display = "none";
  if (d.layers && d.layers.length)
    ME.chips(ui.panel, d.layers, function (id, on) {
      player.layer(id, on);
    });
  const extra = el("div", "jr-extra", ui.panel);

  // ── the engine ──
  let cur = null,
    curIx = 0,
    media = null,
    ask = 0,
    speedK = 1,
    speedId = "normal";
  const done = new Set();
  const player = Journey.create(stageEl, {
    base: ctx.base,
    onStep: function (s, k, n) {
      showStep(s, k, n, false);
      if (transport) transport.set(k, 0);
    },
    onFrame: function (k, p) {
      if (transport) transport.set(k, p);
    },
    onState: function (on) {
      if (transport) transport.playing(on);
    },
    onEnd: finished,
    onPin: function (p) {
      if (player.playing) player.pause();
      const label = textIn(p.label, lang),
        text = textIn(p.text, lang);
      info.set({ tag: "On the map", title: textIn(p.label, "en"), body: text });
      MT.speak([label, text].filter(Boolean));
      if (p.sfx) MT.theme(p.sfx);
    },
  });

  function subtitle(t) {
    if (!t || typeof t !== "object") return "";
    // in Hindi or Telugu the title itself is shown in that language, so the line under it is English
    if (lang !== "en") return t.en || "";
    const on = MagicAudio.languages(); // only the languages the school has turned on
    return ["hi", "te", "ur"]
      .filter((k) => on.includes(k + "-IN"))
      .map((k) => t[k])
      .filter(Boolean)
      .join("  ·  ");
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
  }
  function showStep(s, k, n, quiet) {
    const sub = subtitle(s.title);
    const facts = (s.facts || []).map((x) => "<li>" + esc(textIn(x, lang)) + "</li>").join("");
    info.set({
      tag: "Step " + (k + 1) + " of " + n + (s.when ? "  ·  " + s.when : ""),
      title: textIn(s.title, "en"),
      html: true,
      body:
        (sub
          ? '<div class="jr-sub" data-no-translate lang="' + (lang === "en" ? "hi" : "en") + '">' + esc(sub) + "</div>"
          : "") +
        '<p class="jr-say">' +
        esc(textIn(s.narration, lang)) +
        "</p>" +
        (facts ? '<ul class="jr-facts">' + facts + "</ul>" : ""),
    });
    reads.set("s", k + 1, n);
    if (s.stat) {
      statBox.hidden = false;
      statK.textContent = textIn(s.stat.k, "en");
      statU.textContent = s.stat.unit || "";
      // decimals: "dp" on the stat, else as many as the value is written with (10.2 m, −13.6 eV)
      const dp = s.stat.dp != null ? +s.stat.dp : (String(s.stat.v).split(".")[1] || "").length;
      reads.set("v", +s.stat.v || 0, undefined, Math.min(dp, 3));
    } else statBox.hidden = true;
    MT.score(k + 1 + " / " + n);
    if (!quiet) showMedia(s.media);
  }
  function showMedia(m) {
    const my = ++ask;
    if (media) media.stop();
    media = null;
    slot.innerHTML = "";
    slot.style.display = "none";
    if (!m) return;
    mountMedia(slot, m, ctx.base).then(function (r) {
      if (my !== ask) {
        if (r) r.stop();
        return;
      }
      media = r;
      slot.style.display = r ? "" : "none"; // no file: the code-drawn journey is complete on its own
    });
  }
  function finished() {
    done.add(cur.id);
    picks.forEach((p, k) => p.classList.toggle("done", done.has(journeys[k].id)));
    if (transport) transport.set(cur.steps.length - 1, 1);
    ui.goal.textContent = textIn(cur.doneText, "en") || "Journey complete: " + textIn(cur.title, "en") + "!";
    ME.solved(ui.goal);
    extra.innerHTML = "";
    if (cur.check) showCheck(cur.check);
    else nextButton();
  }
  function nextButton() {
    const nx = journeys.findIndex((j) => !done.has(j.id));
    if (nx < 0) {
      if (journeys.length > 1) MT.good(d.doneText || "You finished every journey!");
      return;
    }
    const b = el("button", "st-btn", extra);
    b.type = "button";
    b.style.width = "100%";
    b.textContent = "";
    b.append("Next", ": ", textIn(journeys[nx].title, "en"), " →");
    b.addEventListener("click", () => pick(nx, true));
  }
  function showCheck(c) {
    const box = el("div", "st-opts one", extra);
    const q = el("div", "st-goal", null);
    q.textContent = textIn(c.q, "en");
    extra.insertBefore(q, box);
    MT.speak(textIn(c.q, lang));
    let over = false;
    c.options.forEach(function (o, k) {
      const b = el("button", "st-opt", box);
      b.type = "button";
      b.innerHTML = '<span class="st-opt-l"></span><span></span>';
      b.firstChild.textContent = "ABCD"[k];
      b.lastChild.textContent = textIn(o, "en");
      b.addEventListener("click", function () {
        if (over) return;
        if (k === c.answer) {
          over = true;
          b.classList.add("right");
          ME.solved(q);
          MT.good("Yes!", textIn(c.explain, "en") || "Yes!");
          q.textContent = textIn(c.explain, "en") || "Correct!";
          [].forEach.call(box.children, (x) => (x.disabled = true));
          MT.later(nextButton, 600);
        } else {
          b.classList.add("wrong");
          b.disabled = true;
          ME.nudge(b);
          MT.bad("Not quite. Try again");
        }
      });
    });
  }

  // ── journeys: the picker on the left ──
  const picks = journeys.map(function (j, k) {
    const b = el("button", "jr-pick", rail);
    b.type = "button";
    b.style.setProperty("--jr-c", j.color || "#631654");
    b.innerHTML = "<span></span><small></small>";
    b.firstChild.textContent = textIn(j.short || j.title, "en");
    b.lastChild.textContent = (j.steps || []).length + " steps";
    b.addEventListener("click", function () {
      if (k !== curIx || !cur) {
        ME.sound.toggle();
        pick(k, false);
      }
    });
    return b;
  });
  async function pick(k, autoplay) {
    curIx = k;
    cur = journeys[k];
    picks.forEach((p, j) => p.setAttribute("aria-pressed", String(j === k)));
    if (player.playing) player.pause();
    MT.stopSpeech();
    extra.innerHTML = "";
    showMedia(null);
    if (transport) transport.el.remove();
    transport = ME.transport(col, {
      steps: cur.steps.map((s) => ({ short: textIn(s.short || s.title, "en") })),
      speed: speedId,
      onPlay: () => player.play(),
      onPause: () => player.pause(),
      onReplay: () => {
        extra.innerHTML = "";
        ui.goal.textContent = textIn(cur.goal, "en") || "Follow the journey, step by step.";
        player.replay();
      },
      onSeek: (i) => {
        extra.innerHTML = "";
        player.seek(i);
      },
      onSpeed: (kk, id) => {
        speedK = kk;
        speedId = id;
        player.speed(kk);
      },
    });
    ui.goal.textContent = textIn(cur.goal, "en") || "Follow the journey, step by step.";
    info.set({
      tag: journeys.length > 1 ? "Journey " + (k + 1) + " of " + journeys.length : "Journey",
      title: textIn(cur.title, "en"),
      html: true,
      body:
        (subtitle(cur.title) ? '<div class="jr-sub" data-no-translate>' + esc(subtitle(cur.title)) + "</div>" : "") +
        '<p class="jr-say">' +
        esc(textIn(cur.intro, lang) || "Press Play, or tap a step below.") +
        "</p>",
    });
    reads.set("s", 0, cur.steps.length);
    statBox.hidden = true;
    MT.score("0 / " + cur.steps.length);
    await player.load(cur, cur.baseMap || d.baseMap);
    player.speed(speedK);
    if (autoplay) player.play();
    else if (spoken && cur.intro) MT.speak(textIn(cur.intro, lang));
    spoken = true;
  }
  let spoken = false; // the engine says the activity's intro as it opens; later picks say the journey's
  player.lang(lang);
  pick(0, false);

  return function () {
    offLang();
    player.stop();
    if (media) media.stop();
  };
}

function el(tag, cls, parent) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (parent) parent.appendChild(n);
  return n;
}
