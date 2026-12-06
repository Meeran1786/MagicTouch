// MagicTouch MagicTeacher, Phase 1: pick a class, subject, chapter and topic and read a ready
// 5E period plan written by the MagicTouch team. Each phase that names a wall activity has an
// "Open on the wall" button that sends it to the classroom wall signed in with the same login
// (the phone remote's own POST /api/state). Plans come from public/curriculum/ (tools/curriculum.js).
import { loadCatalog } from "/shared/catalog.js";
import { cardArt } from "/shared/studio/card-art.js";
import { levelLabel, LEVEL_KEYS } from "/shared/levels.js";
import { PHASES, BOARDS, planActivities, packCounts, lessonRef } from "/shared/curriculum-schema.js";

const BOARD_SHORT = { cbse: "CBSE", "bse-tg": "Telangana SSC" };
// Inter 1st and 2nd year are Classes 11 and 12 on CBSE
const levelName = (l) =>
  (pick.board === "cbse" ? { "inter-1": "Class 11", "inter-2": "Class 12" }[l] : null) || levelLabel(l);

const TOKEN_KEY = "wallAuthToken",
  USERNAME_KEY = "wallAuthUsername",
  PICK_KEY = "mtTeacherPick";
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const token = () => localStorage.getItem(TOKEN_KEY);
async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(token() ? { Authorization: "Bearer " + token() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || "The wall server did not answer.");
    e.status = r.status;
    throw e;
  }
  return data;
}
async function getJson(path) {
  const r = await fetch(path, { cache: "no-cache" });
  if (!r.ok) throw new Error(`Could not load ${path}`);
  return r.json();
}

// ── sign in ──
function showAuth(msg) {
  $("tcAuth").classList.remove("hidden");
  $("tcMain").classList.add("hidden");
  $("tcError").textContent = msg || "";
}
$("tcForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("tcError").textContent = "";
  try {
    const d = await api("POST", "/api/auth/login", { username: $("tcUser").value.trim(), password: $("tcPass").value });
    localStorage.setItem(TOKEN_KEY, d.token);
    localStorage.setItem(USERNAME_KEY, d.username);
    $("tcPass").value = "";
    await start();
  } catch (err) {
    $("tcError").textContent = err.message;
  }
});
$("tcLogout").addEventListener("click", () => {
  api("POST", "/api/auth/logout").catch(() => {});
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USERNAME_KEY);
  location.reload();
});

// ── state ──
let CAT = null,
  packs = [],
  pick = {};
const packCache = new Map();
try {
  pick = JSON.parse(localStorage.getItem(PICK_KEY) || "{}") || {};
} catch {
  pick = {};
}

async function start() {
  if (!token()) return showAuth();
  let me, lic;
  try {
    [me, lic] = await Promise.all([api("GET", "/api/auth/me"), api("GET", "/api/licence")]);
  } catch (err) {
    if (err.status === 401) return showAuth();
    return showAuth(err.message);
  }
  $("tcAuth").classList.add("hidden");
  $("tcMain").classList.remove("hidden");
  $("tcWall").textContent = "Wall: " + (me.label || me.username);
  const [cat, index] = await Promise.all([loadCatalog(), getJson("/curriculum/index.json")]);
  CAT = cat;
  // only the classes in the school's licence ("all" on the demo licence)
  const levels = Array.isArray(lic.levels) ? lic.levels : null;
  packs = index.packs.filter((p) => !levels || levels.includes(p.level));
  drawPickers();
}

// ── pickers: board → class → subject → chapter → topic ──
function fill(sel, options, value) {
  let html = "",
    group = null;
  for (const o of options) {
    if (o.group !== group) {
      if (group) html += "</optgroup>";
      group = o.group;
      if (group) html += `<optgroup label="${esc(group)}">`;
    }
    html += `<option value="${esc(o.value)}">${esc(o.label)}</option>`;
  }
  if (group) html += "</optgroup>";
  sel.innerHTML = html;
  sel.value = options.some((o) => o.value === value) ? value : options.length ? options[0].value : "";
  sel.disabled = options.length < 2;
  return sel.value;
}
function currentPack() {
  return packs.find((p) => p.board === pick.board && p.level === pick.level && p.subject === pick.subject);
}
function drawPickers() {
  if (!packs.length) {
    $("tcPlan").innerHTML =
      '<p class="tc-empty">No lesson plans for this school\'s classes yet. Plans are being written class by class.</p>';
    return;
  }
  const order = Object.keys(BOARDS);
  const boards = [...new Set(packs.map((p) => p.board))]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((b) => ({ value: b, label: BOARD_SHORT[b] || b }));
  pick.board = fill($("pkBoard"), boards, pick.board);
  const inBoard = packs.filter((p) => p.board === pick.board);
  const levels = [...new Set(inBoard.map((p) => p.level))]
    .sort((a, b) => LEVEL_KEYS.indexOf(a) - LEVEL_KEYS.indexOf(b))
    .map((l) => ({ value: l, label: levelName(l) }));
  pick.level = fill($("pkLevel"), levels, pick.level);
  const subjects = inBoard
    .filter((p) => p.level === pick.level)
    .map((p) => ({ value: p.subject, label: p.subjectName }));
  pick.subject = fill($("pkSubject"), subjects, pick.subject);
  const pack = currentPack();
  const chapters = pack.chapters.map((c, i) => ({
    value: c.id,
    label: `${i + 1}. ${c.title}${c.topics.length ? "" : " · plan coming"}`,
    group: c.book,
  }));
  pick.chapter = fill($("pkChapter"), chapters, pick.chapter);
  const chapter = pack.chapters.find((c) => c.id === pick.chapter);
  const topics = chapter.topics.map((t, i) => ({ value: t.id, label: `Period ${i + 1}: ${t.title}` }));
  pick.topic = fill($("pkTopic"), topics.length ? topics : [{ value: "", label: "Plans being written" }], pick.topic);
  localStorage.setItem(PICK_KEY, JSON.stringify(pick));
  drawPlan();
}
["pkBoard", "pkLevel", "pkSubject", "pkChapter", "pkTopic"].forEach((id) =>
  $(id).addEventListener("change", (e) => {
    const key = { pkBoard: "board", pkLevel: "level", pkSubject: "subject", pkChapter: "chapter", pkTopic: "topic" }[
      id
    ];
    pick[key] = e.target.value;
    drawPickers();
  }),
);

// ── the plan ──
async function loadPack(file) {
  if (!packCache.has(file)) packCache.set(file, getJson(file));
  return packCache.get(file);
}
const list = (items, cls = "") => `<ul class="${cls}">${items.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`;

function activityButton(a) {
  const item = CAT.byId[a.id];
  if (!item) return "";
  const where = a.step ? ` · step “${esc(a.step)}”` : "";
  return `<div class="tc-wallact">
      <span class="tc-wallact-icon" aria-hidden="true">${cardArt.img(item.icon)}</span>
      <span class="tc-wallact-text"><b>${esc(item.title)}</b><small>Wall activity${where}</small></span>
      <button type="button" class="btn btn-primary tc-send" data-send="${esc(a.id)}">
        <svg aria-hidden="true"><use href="#i-play" /></svg>Open on the wall
      </button>
      <a class="btn btn-line tc-preview" href="${esc(item.path.replace("&wall=1", ""))}" target="_blank" rel="noopener">Preview</a>
    </div>`;
}

async function drawPlan() {
  const meta = currentPack();
  const pack = await loadPack(meta.file);
  const chapter = pack.chapters.find((c) => c.id === pick.chapter);
  if (!chapter.topics.length) return drawComing(pack, chapter);
  const topicIndex = chapter.topics.findIndex((t) => t.id === pick.topic);
  const topic = chapter.topics[topicIndex];
  const plan = topic.plan;
  const phaseOf = Object.fromEntries(PHASES.map((p) => [p.key, p]));
  const opens = planActivities(plan).length;
  const lesson = (phase) =>
    "lesson:" + lessonRef(pack.board, meta.file, pack.chapters.indexOf(chapter) + 1, topicIndex + 1, phase);

  $("tcPlan").innerHTML = `
    <header class="tc-head tc-card">
      <p class="tc-crumb">${esc(BOARDS[pack.board] || pack.board)} · ${esc(levelName(pack.level))} · ${esc(pack.subjectName)}</p>
      <h1>${esc(topic.title)}</h1>
      <p class="tc-sub">Chapter: ${esc(chapter.title)} · Period ${topicIndex + 1} of ${chapter.topics.length} · ${plan.minutes} minutes · ${opens} wall ${opens === 1 ? "activity" : "activities"}</p>
      <div class="tc-actions">
        <button type="button" class="btn btn-primary tc-send" data-send="${esc(lesson())}" data-title="this lesson">
          <svg aria-hidden="true"><use href="#i-play" /></svg>Show this lesson on the wall
        </button>
        <a class="btn btn-line" href="/teacher/wall.html?l=${esc(encodeURIComponent(lesson().slice(7)))}" target="_blank" rel="noopener">Preview the wall screen</a>
        <button type="button" class="btn btn-line" id="tcPrint"><svg aria-hidden="true"><use href="#i-print" /></svg>Print plan</button>
        <a class="btn btn-line" href="/teacher/worksheet.html?l=${esc(encodeURIComponent(lesson().slice(7)))}" target="_blank" rel="noopener">Worksheet</a>
        <a class="btn btn-line" href="/teacher/worksheet.html?k=exit&amp;l=${esc(encodeURIComponent(lesson().slice(7)))}" target="_blank" rel="noopener">Exit ticket</a>
        ${pack.status !== "approved" ? '<span class="tc-draft">Draft: under review</span>' : ""}
      </div>
      <div class="tc-timeline" aria-label="Lesson timeline">
        ${plan.phases
          .map(
            (p) =>
              `<a href="#ph-${p.phase}" class="tc-tl tc-${p.phase}" style="flex-grow:${p.minutes}"><b>${esc(phaseOf[p.phase].label)}</b><small>${p.minutes} min</small></a>`,
          )
          .join("")}
      </div>
    </header>

    <div class="tc-grid">
      <section class="tc-card tc-box"><h2>Learning outcomes</h2><p class="tc-lead">By the end of the period, students can:</p>${list(plan.outcomes)}</section>
      <section class="tc-card tc-box"><h2>Students should already know</h2>${list(plan.prerequisites)}</section>
    </div>

    <section class="tc-card tc-box">
      <h2>Key words</h2>
      <dl class="tc-keys">${plan.keywords.map((k) => `<div><dt>${esc(k.term)}</dt><dd>${esc(k.meaning)}</dd></div>`).join("")}</dl>
    </section>

    ${plan.phases
      .map(
        (p, i) => `
      <section class="tc-card tc-phase tc-${p.phase}" id="ph-${p.phase}">
        <div class="tc-phase-head">
          <span class="tc-phase-no">${i + 1}</span>
          <div><p class="tc-phase-kind">${esc(phaseOf[p.phase].label)} · ${esc(phaseOf[p.phase].hint)}</p><h2>${esc(p.title)}</h2></div>
          <span class="tc-min">${p.minutes} min</span>
        </div>
        <button type="button" class="btn btn-line tc-send tc-send-phase" data-send="${esc(lesson(i + 1))}" data-title="${esc(phaseOf[p.phase].label)} on the lesson screen">
          <svg aria-hidden="true"><use href="#i-play" /></svg>Show ${esc(phaseOf[p.phase].label)} on the wall
        </button>
        ${p.activity ? activityButton(p.activity) : ""}
        <h3>What to do</h3>
        <ol class="tc-steps">${p.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
        ${p.ask ? `<h3>Ask the class</h3>${list(p.ask, "tc-ask")}` : ""}
        ${p.materials ? `<h3>You will need</h3>${list(p.materials)}` : ""}
      </section>`,
      )
      .join("")}

    <section class="tc-card tc-box"><h2>Recap</h2><p>${esc(plan.recap)}</p></section>

    <section class="tc-card tc-box tc-hw">
      <div class="tc-hw-head"><h2>Homework</h2>
        <label class="tc-switch"><input type="checkbox" id="tcAnswers" /> Show answers</label></div>
      <h3>Multiple choice</h3>
      <ol class="tc-mcq">${plan.homework.mcq
        .map(
          (q) => `<li><span class="tc-lvl tc-lvl-${q.level}">${esc(q.level)}</span> ${esc(q.q)}
            <ol type="a">${q.options.map((o, j) => `<li class="${j === q.answer ? "tc-right" : ""}">${esc(o)}</li>`).join("")}</ol></li>`,
        )
        .join("")}</ol>
      <h3>Short answers</h3>
      <ol class="tc-short">${plan.homework.short
        .map((q) => `<li>${esc(q.q)}<p class="tc-ans">${esc(q.answer)}</p></li>`)
        .join("")}</ol>
    </section>
    ${pack.note ? `<p class="tc-note">${esc(pack.note)}</p>` : ""}
    <p class="tc-note">${esc(pack.copyright || "")}</p>`;

  $("tcPrint").addEventListener("click", () => print());
  $("tcAnswers").addEventListener("change", (e) => $("tcPlan").classList.toggle("answers", e.target.checked));
}

// A chapter on the syllabus map whose period plans are still being written.
function drawComing(pack, chapter) {
  const n = pack.chapters.indexOf(chapter) + 1;
  const c = packCounts(pack);
  $("tcPlan").innerHTML = `
    <header class="tc-head tc-card">
      <p class="tc-crumb">${esc(BOARDS[pack.board] || pack.board)} · ${esc(levelName(pack.level))} · ${esc(pack.subjectName)}</p>
      <h1>${n}. ${esc(chapter.title)}</h1>
      <p class="tc-sub">${chapter.book ? `Textbook: ${esc(chapter.book)}` : ""}</p>
    </header>
    <section class="tc-card tc-box tc-coming">
      <h2>Period plans are being written</h2>
      <p>This chapter is on the MagicTouch syllabus map. Its 5E period plans, wall activities and homework are being written by the MagicTouch team and will appear here.</p>
      <p class="tc-lead">${esc(pack.subjectName)}, ${esc(levelName(pack.level))}: ${c.planned} of ${c.chapters} chapters have plans so far.</p>
    </section>
    <p class="tc-note">${esc(pack.copyright || "")}</p>`;
}

// ── send a step to the wall ──
$("tcPlan").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-send]");
  if (!b) return;
  const id = b.dataset.send;
  const title = b.dataset.title || (CAT.byId[id] || { title: id }).title;
  $("tcStatus").textContent = "Sending to the wall…";
  b.disabled = true;
  try {
    await api("POST", "/api/state", { app: id });
    $("tcStatus").textContent = "On the wall: " + title;
  } catch (err) {
    $("tcStatus").textContent = "Could not reach the wall: " + err.message;
  } finally {
    b.disabled = false;
  }
});

start();
