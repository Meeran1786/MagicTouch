// MagicTeacher on the wall: the lesson screen the class sees while a period plan is taught.
// Opened by the wall launcher for the app id "lesson:<board>.<pack>.<chapter>.<topic>[.<phase>]"
// as /teacher/wall.html?l=<that ref> (see parseLessonRef in shared/curriculum-schema.js).
//
// Four tabs: Lesson (the current 5E phase, its step and the questions to ask, in big projector
// text, with the key words and a phase timer beside it), Diagram (the phase's wall activity, or the
// plan's "wall.diagram") and 3D (the plan's "wall.model3d", a realistic 3D activity). Diagram and
// 3D are the real activity pages in a frame; Real pictures (when /explore/chapters.json maps this
// chapter to Explore topics) opens Explore with the chapter's real pictures, mind maps and real 3D
// models. Every frame is emptied when its tab is hidden, so its
// loops, sounds and camera stop. This page keeps the one pen tracker and forwards taps into the
// frame (data-mt-input="forward", shared/input/pointer.js). Class mastery (mastery-wall.js) runs the
// class quiz and shows the class's level for every period of the subject.
// Gold Standard (CLAUDE.md §7): ME.split, ME.toggle, .st-steps chips, ME.reads, ME.sound, ME.solved.
import { ME } from "/shared/motion-engine.js";
import { Backdrops } from "/shared/scene-backdrops.js";
import { startInput } from "/shared/input/pointer.js";
import { levelLabel } from "/shared/levels.js";
import { PHASES, parseLessonRef, boardLevelName } from "/shared/curriculum-schema.js";
import { applyPlanEdit } from "/shared/plan-edit.js";
import { mountMastery } from "./mastery-wall.js";
import { chapterTopics } from "/shared/explore-schema.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const PHASE = Object.fromEntries(PHASES.map((p) => [p.key, p]));
const levelName = (board, l) => boardLevelName(board, l) || levelLabel(l);

const ref = parseLessonRef(new URLSearchParams(location.search).get("l"));
startInput();
main().catch((e) => fail("This lesson could not open: " + e.message));

// The teacher's own version of this plan, when they saved one with this wall's login.
async function teacherEdit() {
  const token = localStorage.getItem("wallAuthToken");
  if (!token) return null;
  try {
    const r = await fetch(`/api/plan-edits?ref=${ref.board}.${ref.pack}.${ref.chapter}.${ref.topic}`, {
      cache: "no-store",
      headers: { Authorization: "Bearer " + token },
    });
    return r.ok ? (await r.json()).edit : null;
  } catch {
    return null;
  }
}

// Which Explore topics each chapter opens (pack -> chapter -> topic ids); none when it is missing.
async function exploreChapters() {
  try {
    const r = await fetch("/explore/chapters.json");
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

function fail(text) {
  const box = el("div", "lw-fail st-card");
  box.append(el("b", null, "Lesson not found"), el("p", null, text));
  $("lwLesson").replaceChildren(box);
}

async function main() {
  if (!ref) return fail("The lesson address is missing or not valid.");
  const r = await fetch(ref.file);
  if (!r.ok) return fail("There is no curriculum pack at " + ref.file + ".");
  const pack = await r.json();
  const chapter = pack.chapters[ref.chapter - 1];
  const topic = chapter && chapter.topics[ref.topic - 1];
  if (!topic) return fail("This chapter has no period plan " + ref.topic + " yet.");
  const [edit, exploreMap] = await Promise.all([teacherEdit(), exploreChapters()]);
  const plan = applyPlanEdit(topic.plan, edit);
  const explore = chapterTopics(exploreMap, ref.board, ref.pack, chapter.id);
  const wall = plan.wall || {};
  const stageInfo = { level: pack.level, subject: pack.subject, title: chapter.title + " " + topic.title };

  document.title = topic.title + " · MagicTeacher";
  $("lwChapter").textContent = chapter.title;
  $("lwCrumb").textContent =
    `${levelName(pack.board, pack.level)} · ${pack.subjectName} · Period ${ref.topic} of ${chapter.topics.length}`;
  $("lwCopy").textContent = pack.copyright || "";

  // ── the Lesson tab ──
  const lessonView = $("lwLesson");
  const s = ME.split(lessonView, { goal: "" });
  s.goal.hidden = false;
  s.goal.classList.add("lw-goal");
  s.goal.textContent = topic.title;
  Backdrops.use(stageInfo);
  Backdrops.attach(lessonView, Object.assign({ backdropMode: "full" }, stageInfo));

  const board = el("article", "lw-board st-card");
  const head = el("div", "lw-head");
  const tag = el("span", "st-info-tag lw-tag");
  const count = el("span", "lw-count");
  head.append(tag, count);
  const title = el("h1", "lw-title");
  const step = el("p", "lw-step");
  const dots = el("div", "lw-dots");
  const ask = el("div", "lw-ask");
  const kit = el("p", "lw-kit");
  const nav = el("div", "lw-nav");
  const prev = el("button", "st-btn lw-prev", "← Back");
  const next = el("button", "st-btn lw-next", "Next →");
  prev.type = next.type = "button";
  nav.append(prev, next);
  board.append(head, title, step, dots, ask, kit, nav);
  s.holder.append(board);

  // right panel: the five phases, the phase clock and the key words
  const phaseBox = el("div", "st-card lw-phases-card");
  phaseBox.append(el("div", "st-info-tag", "Lesson phases"));
  const chips = el("div", "st-steps lw-phases");
  plan.phases.forEach((p, i) => {
    const c = el("button", "st-step-chip");
    c.type = "button";
    c.innerHTML = '<span class="n"></span><span class="t"></span>';
    c.querySelector(".n").textContent = i + 1;
    c.querySelector(".t").textContent = PHASE[p.phase].label;
    c.addEventListener("click", () => goPhase(i, 0));
    chips.append(c);
  });
  phaseBox.append(chips);
  s.panel.append(phaseBox);
  const reads = ME.reads(s.panel, [
    { id: "left", k: "Phase time left", unit: "min", accent: true },
    { id: "period", k: "Period", unit: "min" },
  ]);
  const words = el("div", "st-info lw-words");
  const wordTag = el("div", "st-info-tag", "Key words");
  const wordRow = el("div", "lw-word-row");
  const meaning = el("div", "st-info-b lw-meaning", "Tap a word to show its meaning.");
  words.append(wordTag, wordRow, meaning);
  plan.keywords.forEach((k) => {
    const b = el("button", "lw-word", k.term);
    b.type = "button";
    b.addEventListener("click", () => {
      ME.sound.tap();
      wordRow.querySelectorAll(".lw-word").forEach((w) => w.classList.toggle("on", w === b));
      meaning.replaceChildren(el("b", null, k.term + ": "), document.createTextNode(k.meaning));
      ME.pop(b);
    });
    wordRow.append(b);
  });
  s.panel.append(words);

  // ── state ──
  let ph = Math.min(ref.phase, plan.phases.length) - 1;
  let st = 0;
  const seen = new Set();
  let phaseStart = performance.now();
  const periodStart = performance.now();
  let tab = "lesson";

  function draw(animate) {
    const p = plan.phases[ph];
    const info = PHASE[p.phase];
    seen.add(ph);
    tag.textContent = `${info.label} · ${p.minutes} min`;
    tag.dataset.phase = p.phase;
    title.textContent = p.title;
    count.textContent = `Step ${st + 1} of ${p.steps.length}`;
    const html = esc(p.steps[st]);
    if (animate) ME.swap(step, html);
    else step.innerHTML = html;
    dots.replaceChildren(
      ...p.steps.map((_, i) => {
        const d = el("button", "lw-dot" + (i === st ? " on" : i < st ? " done" : ""));
        d.type = "button";
        d.setAttribute("aria-label", "Step " + (i + 1));
        d.addEventListener("click", () => goStep(i));
        return d;
      }),
    );
    ask.replaceChildren();
    if (p.ask && p.ask.length) {
      ask.append(el("b", "lw-ask-k", "Ask the class"));
      const ul = el("ul");
      p.ask.forEach((q) => ul.append(el("li", null, q)));
      ask.append(ul);
    }
    ask.hidden = !(p.ask && p.ask.length);
    kit.textContent = p.materials && p.materials.length ? "You need: " + p.materials.join(" · ") : "";
    kit.hidden = !kit.textContent;
    const last = ph === plan.phases.length - 1 && st === p.steps.length - 1;
    prev.disabled = ph === 0 && st === 0;
    next.textContent = last
      ? "Finish ✓"
      : st === p.steps.length - 1
        ? `Next: ${PHASE[plan.phases[ph + 1].phase].label} →`
        : "Next →";
    [...chips.children].forEach((c, i) => {
      const was = c.classList.contains("on");
      c.classList.toggle("on", i === ph);
      c.classList.toggle("done", seen.has(i) && i !== ph);
      if (i === ph && !was) ME.pop(c);
    });
    drawTabs();
    if (tab === "diagram") showFrame("diagram");
  }
  function goPhase(i, stepIndex) {
    if (i === ph && stepIndex === st) return;
    ME.sound.tap();
    if (i !== ph) phaseStart = performance.now();
    ph = i;
    st = stepIndex;
    draw(true);
  }
  function goStep(i) {
    if (i === st) return;
    ME.sound.tap();
    st = i;
    draw(true);
  }
  function forward() {
    const p = plan.phases[ph];
    if (st < p.steps.length - 1) return goStep(st + 1);
    if (ph < plan.phases.length - 1) return goPhase(ph + 1, 0);
    seen.add(ph);
    [...chips.children].forEach((c) => c.classList.add("done"));
    ME.sound.win();
    ME.solved(s.goal);
    count.textContent = "Lesson complete";
  }
  function backward() {
    if (st > 0) return goStep(st - 1);
    if (ph > 0) goPhase(ph - 1, plan.phases[ph - 1].steps.length - 1);
  }
  next.addEventListener("click", forward);
  prev.addEventListener("click", backward);
  document.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === "PageDown") forward();
    if (e.key === "ArrowLeft" || e.key === "PageUp") backward();
  });

  // the phase clock: whole minutes left roll down; it turns amber once the phase runs over
  let shown = null;
  ME.loop(lessonView, () => {
    const p = plan.phases[ph];
    const left = Math.ceil(p.minutes - (performance.now() - phaseStart) / 60000);
    const used = Math.floor((performance.now() - periodStart) / 60000);
    const key = left + "/" + used;
    if (key === shown) return;
    shown = key;
    reads.set("left", Math.max(0, left));
    reads.set("period", used, plan.minutes);
    reads.el.firstChild.classList.toggle("lw-over", left <= 0);
  });

  // ── the tabs ──
  const diagramOf = () => {
    const a = plan.phases[ph].activity;
    return a && a.id ? a : wall.diagram || null;
  };
  const tabs = [{ id: "lesson", label: "Lesson" }];
  if (diagramOf() || plan.phases.some((p) => p.activity)) tabs.push({ id: "diagram", label: "Diagram" });
  if (wall.model3d) tabs.push({ id: "model3d", label: "3D model" });
  if (explore.length) tabs.push({ id: "explore", label: "Real pictures" });
  tabs.push({ id: "mastery", label: "Class mastery" });
  const toggle = ME.toggle($("lwTabs"), tabs, "lesson", (id) => show(id));
  toggle.el.classList.add("lw-tab-row");
  function drawTabs() {
    const b = toggle.el.querySelector('[data-id="diagram"]');
    if (b) b.disabled = !diagramOf();
  }
  const views = {
    lesson: $("lwLesson"),
    diagram: $("lwDiagram"),
    model3d: $("lw3d"),
    explore: $("lwExplore"),
    mastery: $("lwMastery"),
  };
  let mastery = null;
  function show(id) {
    tab = id;
    document.body.dataset.tab = id;
    Object.entries(views).forEach(([k, v]) => v.classList.toggle("on", k === id));
    if (id === "lesson" || id === "mastery") emptyFrames();
    else showFrame(id);
    if (id === "mastery") {
      if (!mastery) {
        mastery = mountMastery(views.mastery, { pack, ref, chapter, topic });
        Backdrops.attach(views.mastery, Object.assign({ backdropMode: "full" }, stageInfo));
      }
      mastery.refresh();
    }
  }
  function emptyFrames() {
    [views.diagram, views.model3d, views.explore].forEach((v) => v.replaceChildren());
  }
  function showFrame(id) {
    const view = views[id];
    ["diagram", "model3d", "explore"].forEach((k) => k !== id && views[k].replaceChildren());
    if (id === "explore") return frame(view, exploreSrc(), "Real pictures");
    const a = id === "diagram" ? diagramOf() : wall.model3d;
    if (!a) return view.replaceChildren(el("p", "lw-none", "This phase has no wall activity."));
    const src =
      `/engine/?a=${encodeURIComponent(a.id)}&wall=1` +
      (a.step ? "&step=" + encodeURIComponent(a.step) : "") +
      (id === "model3d" ? "&look=real" : "") +
      // the same simulation on both tabs: Diagram shows its drawing, 3D its model
      (id === "diagram" && wall.model3d && wall.model3d.id === a.id && wall.model3d.step === a.step
        ? "&look=diagram"
        : "");
    frame(view, src, id === "diagram" ? "Diagram" : "3D model");
  }
  // the chapter's Explore topics: the first opens, the others are chips beside it
  function exploreSrc() {
    return `/explore/?t=${encodeURIComponent(explore[0])}&only=${explore.map(encodeURIComponent).join(",")}&wall=1`;
  }
  function frame(view, src, name) {
    const old = view.querySelector("iframe");
    if (old && old.dataset.src === src) return;
    const f = el("iframe", "lw-frame");
    f.title = name;
    f.dataset.mtInput = "forward";
    f.dataset.src = src;
    f.allow = "autoplay; fullscreen";
    f.src = src;
    view.replaceChildren(f);
  }
  // the activity's own "home" (wall mode) brings the class back to the lesson
  window.addEventListener("message", (e) => {
    if (e.origin === location.origin && e.data && e.data.type === "mt-home" && e.source !== window.parent) {
      toggle.set("lesson");
      show("lesson");
    }
  });

  draw(false);
}
