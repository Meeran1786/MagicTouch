// MagicTeacher: a teacher's own questions. Pick a chapter, add, edit or delete questions of any type;
// they are saved with this wall's login (/api/my-questions) and join the MagicTouch bank in papers,
// worksheets, exit tickets and Learning Path practice (shared/own-questions.js).
import { levelLabel, LEVEL_KEYS } from "/shared/levels.js";
import { BOARDS } from "/shared/curriculum-schema.js";
import { QTYPES, QTYPE, objectivesOf, LEVELS } from "/shared/question-bank.js";
import { ownQuestionProblems, levelName } from "/shared/own-questions.js";

const TOKEN_KEY = "wallAuthToken";
const PREF_KEY = "mtOwnQPrefs";
const BOARD_SHORT = { cbse: "CBSE", "bse-tg": "Telangana SSC" };
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const classLabel = (board, l) =>
  (board === "cbse" ? { "inter-1": "Class 11", "inter-2": "Class 12" }[l] : null) || levelLabel(l);
const HINTS = {
  mcq: "Write the question and four options, and tick the right one.",
  blank: "Write ____ (four underscores) where the missing word goes.",
  vsa: "A one-word or one-sentence answer.",
  sa: "A short answer of a few sentences.",
  la: "A long answer. Put the main points the key should look for.",
  match: "One pair: the paper puts the pairs of a chapter together in one table and mixes column B.",
  case: "A short real-life situation, data or a source, then 2 to 4 questions on it. The case's marks are shared by its questions.",
};
const ROMAN_PARTS = ["i", "ii", "iii", "iv"];

let packs = [];
let st = { board: "", level: "", subject: "", chapter: "" };
const packCache = new Map();
let own = {}; // chapter id → questions, for the chosen pack
let editing = null; // id of the question being edited

try {
  st = { ...st, ...(JSON.parse(localStorage.getItem(PREF_KEY) || "{}") || {}) };
} catch {
  /* keep the defaults */
}

async function api(path, body) {
  const token = localStorage.getItem(TOKEN_KEY);
  const r = await fetch(path, {
    cache: "no-cache",
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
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
const meta = () => packs.find((p) => p.board === st.board && p.level === st.level && p.subject === st.subject);
const packKey = (m) =>
  `${m.board}.${m.file
    .split("/")
    .pop()
    .replace(/\.json$/, "")}`;
async function packOf(m) {
  if (!packCache.has(m.file))
    packCache.set(
      m.file,
      fetch(m.file, { cache: "no-cache" }).then((r) => r.json()),
    );
  return packCache.get(m.file);
}

function fillSel(sel, opts, value) {
  sel.innerHTML = opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
  sel.value = opts.some((o) => o.value === value) ? value : opts.length ? opts[0].value : "";
  return sel.value;
}

async function start() {
  if (!localStorage.getItem(TOKEN_KEY)) return $("oqSignin").classList.remove("hidden");
  let me, lic, index;
  try {
    [me, lic, index] = await Promise.all([
      api("/api/auth/me"),
      api("/api/licence"),
      fetch("/curriculum/index.json", { cache: "no-cache" }).then((r) => r.json()),
    ]);
  } catch {
    return $("oqSignin").classList.remove("hidden");
  }
  $("oqWall").textContent = "Wall: " + (me.label || me.username);
  const levels = Array.isArray(lic.levels) ? lic.levels : null;
  const order = Object.keys(BOARDS);
  packs = index.packs
    .filter((p) => !levels || levels.includes(p.level))
    .sort(
      (a, b) =>
        order.indexOf(a.board) - order.indexOf(b.board) ||
        LEVEL_KEYS.indexOf(a.level) - LEVEL_KEYS.indexOf(b.level) ||
        a.subjectName.localeCompare(b.subjectName),
    );
  $("oqType").innerHTML = QTYPES.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join("");
  $("oqLevelQ").innerHTML = LEVELS.map((l) => `<option value="${l}">${levelName(l)}</option>`).join("");
  $("oqOptions").insertAdjacentHTML(
    "beforeend",
    [0, 1, 2, 3]
      .map(
        (i) =>
          `<label class="oq-opt"><input type="radio" name="oqRight" value="${i}" aria-label="Option ${
            "abcd"[i]
          } is right" /><span>(${"abcd"[i]})</span><input type="text" id="oqOpt${i}" maxlength="300" /></label>`,
      )
      .join(""),
  );
  $("oqParts").insertAdjacentHTML(
    "beforeend",
    ROMAN_PARTS.map(
      (r, i) =>
        `<div class="oq-part"><span>(${r})</span><input type="text" id="oqPartQ${i}" maxlength="600" aria-label="Question ${r}" placeholder="Question (${r})" /><input type="text" id="oqPartA${i}" maxlength="900" aria-label="Answer ${r}" placeholder="Its answer" /></div>`,
    ).join(""),
  );
  $("oqBody").classList.remove("hidden");
  await drawPickers();
  aiStart();
}

async function drawPickers() {
  const order = Object.keys(BOARDS);
  const boards = [...new Set(packs.map((p) => p.board))]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((b) => ({ value: b, label: BOARD_SHORT[b] || b }));
  st.board = fillSel($("oqBoard"), boards, st.board);
  const inBoard = packs.filter((p) => p.board === st.board);
  const levels = [...new Set(inBoard.map((p) => p.level))].map((l) => ({ value: l, label: classLabel(st.board, l) }));
  st.level = fillSel($("oqLevel"), levels, st.level);
  const subjects = inBoard.filter((p) => p.level === st.level).map((p) => ({ value: p.subject, label: p.subjectName }));
  st.subject = fillSel($("oqSubject"), subjects, st.subject);
  const m = meta();
  if (!m) return;
  const pack = await packOf(m);
  st.chapter = fillSel(
    $("oqChapter"),
    pack.chapters.map((c, i) => ({ value: c.id, label: `${i + 1}. ${c.title}` })),
    st.chapter,
  );
  const objs = objectivesOf(st.board);
  const keepObj = $("oqObjective").value;
  $("oqObjective").innerHTML = objs.map((o) => `<option value="${o.key}">${esc(o.label)}</option>`).join("");
  if (objs.some((o) => o.key === keepObj)) $("oqObjective").value = keepObj;
  localStorage.setItem(PREF_KEY, JSON.stringify(st));
  aiPickers();
  try {
    own = (await api(`/api/my-questions?pack=${encodeURIComponent(packKey(m))}`)).chapters || {};
  } catch (e) {
    own = {};
    say(e.message, true);
  }
  resetForm();
  drawList();
}

// A question's tags and text, as the list and the AI drafts show it.
function qCard(q) {
  const objs = Object.fromEntries(objectivesOf(st.board).map((o) => [o.key, o.label]));
  const tags = `<div class="oq-tags"><span class="oq-tag">${esc(QTYPE[q.type].label)}</span><span class="oq-tag ${
    q.level
  }">${levelName(q.level)}</span><span class="oq-tag">${esc(objs[q.objective] || q.objective)}</span></div>`;
  let body;
  if (q.type === "match")
    body = `<p class="oq-q">${esc(q.left)}</p><p class="oq-ans"><b>Match:</b> ${esc(q.right)}</p>`;
  else if (q.type === "case")
    body = `<p class="oq-case">${esc(q.q)}</p><ol class="oq-opts" type="i">${q.parts
      .map((p) => `<li>${esc(p.q)}<br /><span class="right">${esc(p.answer)}</span></li>`)
      .join("")}</ol>`;
  else if (q.type === "mcq")
    body = `<p class="oq-q">${esc(q.q)}</p><ol class="oq-opts" type="a">${q.options
      .map((o, i) => `<li${i === q.answer ? ' class="right"' : ""}>${esc(o)}${i === q.answer ? " ✓" : ""}</li>`)
      .join("")}</ol>`;
  else body = `<p class="oq-q">${esc(q.q)}</p><p class="oq-ans"><b>Answer:</b> ${esc(q.answer)}</p>`;
  return tags + body;
}

function drawList() {
  const list = own[st.chapter] || [];
  const total = Object.values(own).reduce((n, l) => n + l.length, 0);
  $("oqCount").textContent =
    `${list.length} of your own question${list.length === 1 ? "" : "s"} in this chapter` +
    (total > list.length ? `, ${total} in this subject.` : ".");
  $("oqList").innerHTML = list.length
    ? list
        .map((q) => {
          return `<li class="oq-item${editing === q.id ? " editing" : ""}">${qCard(q)}<div class="pp-card-actions">
            <button type="button" class="btn btn-line" data-edit="${esc(q.id)}">Edit</button>
            <button type="button" class="link-btn pp-del" data-del="${esc(q.id)}">Delete</button></div></li>`;
        })
        .join("")
    : `<li class="tc-empty">No questions of your own here yet. Add one above.</li>`;
}

function showType() {
  const t = $("oqType").value;
  $("oqQWrap").classList.toggle("hidden", t === "match");
  $("oqOptions").classList.toggle("hidden", t !== "mcq");
  $("oqMatch").classList.toggle("hidden", t !== "match");
  $("oqAnsWrap").classList.toggle("hidden", t === "mcq" || t === "match" || t === "case");
  $("oqParts").classList.toggle("hidden", t !== "case");
  $("oqQLabel").textContent = t === "case" ? "Passage" : "Question";
  $("oqQ").placeholder = t === "case" ? "The situation, data or source the questions are about" : "Type the question";
  $("oqQ").rows = t === "case" ? 6 : 3;
  $("oqHint").textContent = HINTS[t] || "";
}

function resetForm() {
  editing = null;
  $("oqFormTitle").textContent = "Add a question";
  $("oqSave").textContent = "Save question";
  $("oqCancel").classList.add("hidden");
  for (const id of ["oqQ", "oqAnswer", "oqLeft", "oqRight", "oqOpt0", "oqOpt1", "oqOpt2", "oqOpt3"]) $(id).value = "";
  ROMAN_PARTS.forEach((_, i) => {
    $("oqPartQ" + i).value = "";
    $("oqPartA" + i).value = "";
  });
  document.querySelectorAll('input[name="oqRight"]').forEach((r) => (r.checked = false));
  showType();
}

function readForm() {
  const q = {
    type: $("oqType").value,
    objective: $("oqObjective").value,
    level: $("oqLevelQ").value,
  };
  if (q.type === "match") Object.assign(q, { left: $("oqLeft").value, right: $("oqRight").value });
  else if (q.type === "mcq") {
    const right = document.querySelector('input[name="oqRight"]:checked');
    Object.assign(q, {
      q: $("oqQ").value,
      options: [0, 1, 2, 3].map((i) => $("oqOpt" + i).value.trim()),
      answer: right ? Number(right.value) : -1,
    });
  } else if (q.type === "case")
    Object.assign(q, {
      q: $("oqQ").value,
      parts: ROMAN_PARTS.map((_, i) => ({ q: $("oqPartQ" + i).value.trim(), answer: $("oqPartA" + i).value.trim() })),
    });
  else Object.assign(q, { q: $("oqQ").value, answer: $("oqAnswer").value });
  if (editing) q.id = editing;
  return q;
}

// Plain words for what is missing, before the server is asked.
function formProblem(q) {
  if (q.type === "match") return !q.left.trim() || !q.right.trim() ? "Fill in both columns." : "";
  if (!q.q.trim()) return "Type the question.";
  if (q.type === "mcq") {
    if (q.options.some((o) => !o)) return "Fill in all four options.";
    if (new Set(q.options).size < 4) return "The four options must be different.";
    if (q.answer < 0) return "Tick the right option.";
    return "";
  }
  if (q.type === "case") {
    if (q.parts.some((p) => !p.q !== !p.answer)) return "Give each question on the passage its answer.";
    q.parts = q.parts.filter((p) => p.q);
    if (q.parts.length < 2) return "Write at least two questions on the passage.";
    return ownQuestionProblems(q, st.board)[0] || "";
  }
  if (q.type === "blank" && !/_{3,}/.test(q.q)) return "Put ____ where the missing word goes.";
  if (!q.answer.trim()) return "Type the answer for the key.";
  return ownQuestionProblems(q, st.board)[0] || "";
}

function say(text, bad = false) {
  $("oqMsg").textContent = text;
  $("oqMsg").classList.toggle("bad", bad);
}

$("oqForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = readForm();
  const problem = formProblem(q);
  if (problem) return say(problem, true);
  const m = meta();
  try {
    const saved = (await api("/api/my-questions", { pack: packKey(m), chapter: st.chapter, question: q })).question;
    const list = (own[st.chapter] = own[st.chapter] || []);
    const i = list.findIndex((x) => x.id === saved.id);
    if (i >= 0) list[i] = saved;
    else list.push(saved);
    say(editing ? "Saved your changes." : "Question added.");
    const keep = { type: q.type, objective: q.objective, level: q.level };
    resetForm();
    $("oqType").value = keep.type;
    $("oqObjective").value = keep.objective;
    $("oqLevelQ").value = keep.level;
    showType();
    drawList();
    (q.type === "match" ? $("oqLeft") : $("oqQ")).focus();
  } catch (err) {
    say(err.message, true);
  }
});
$("oqCancel").addEventListener("click", () => {
  resetForm();
  drawList();
  say("");
});
$("oqType").addEventListener("change", showType);
// Fills the form with a question: one of the teacher's own (id: edited in place) or an AI draft (a new one).
function loadForm(q, id = null) {
  resetForm();
  editing = id;
  $("oqType").value = q.type;
  $("oqObjective").value = q.objective;
  $("oqLevelQ").value = q.level;
  if (q.type === "match") {
    $("oqLeft").value = q.left;
    $("oqRight").value = q.right;
  } else {
    $("oqQ").value = q.q;
    if (q.type === "case")
      q.parts.slice(0, ROMAN_PARTS.length).forEach((p, i) => {
        $("oqPartQ" + i).value = p.q;
        $("oqPartA" + i).value = p.answer;
      });
    else if (q.type === "mcq") {
      q.options.forEach((o, i) => ($("oqOpt" + i).value = o));
      document.querySelector(`input[name="oqRight"][value="${q.answer}"]`).checked = true;
    } else $("oqAnswer").value = q.answer;
  }
  $("oqFormTitle").textContent = id ? "Edit your question" : "Check the AI draft, then save it";
  $("oqSave").textContent = id ? "Save changes" : "Save question";
  $("oqCancel").classList.remove("hidden");
  showType();
  drawList();
  say("");
  $("oqForm").scrollIntoView({ behavior: "smooth", block: "start" });
}

$("oqList").addEventListener("click", async (e) => {
  const ed = e.target.closest("[data-edit]");
  const del = e.target.closest("[data-del]");
  const list = own[st.chapter] || [];
  if (ed) {
    const q = list.find((x) => x.id === ed.dataset.edit);
    if (!q) return;
    loadForm(q, q.id);
  }
  if (del) {
    const id = del.dataset.del;
    if (del.dataset.sure !== "1") {
      del.dataset.sure = "1";
      del.textContent = "Tap again to delete";
      setTimeout(() => {
        del.dataset.sure = "";
        del.textContent = "Delete";
      }, 4000);
      return;
    }
    try {
      await api("/api/my-questions/delete", { pack: packKey(meta()), id });
      own[st.chapter] = list.filter((x) => x.id !== id);
      if (editing === id) resetForm();
      say("Question deleted.");
      drawList();
    } catch (err) {
      say(err.message, true);
    }
  }
});
for (const [id, key] of [
  ["oqBoard", "board"],
  ["oqLevel", "level"],
  ["oqSubject", "subject"],
  ["oqChapter", "chapter"],
])
  $(id).addEventListener("change", (e) => {
    st[key] = e.target.value;
    if (key !== "chapter") st.chapter = "";
    say("");
    drawPickers();
  });

// ---- Write with AI (a paid add-on: shown only when the wall server has it, server/ai-writer.js) ----
let ai = null; // { limits, left } once the server says the writer is available
let drafts = []; // AI drafts not yet kept or dropped, for the chapter in draftsFor
let draftsFor = "";

async function aiStart() {
  try {
    const s = await api("/api/ai/status");
    if (!s.available) return;
    ai = s;
  } catch {
    return; // an older server, or no network: the page works as before
  }
  $("oqAiType").innerHTML = QTYPES.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join("");
  $("oqAiCount").innerHTML = [1, 3, 5, 8, 10]
    .filter((n) => n <= ai.limits.maxCount)
    .map((n) => `<option value="${n}"${n === 5 ? " selected" : ""}>${n}</option>`)
    .join("");
  $("oqAiLevel").innerHTML = ["mix", ...LEVELS]
    .map((l) => `<option value="${l}">${l === "mix" ? "A mix" : levelName(l)}</option>`)
    .join("");
  aiPickers();
  aiLeft();
  $("oqAi").classList.remove("hidden");
}

function aiPickers() {
  if (!ai) return;
  const keep = $("oqAiObjective").value;
  const objs = objectivesOf(st.board);
  $("oqAiObjective").innerHTML = [`<option value="mix">A mix</option>`]
    .concat(objs.map((o) => `<option value="${o.key}">${esc(o.label)}</option>`))
    .join("");
  if (objs.some((o) => o.key === keep)) $("oqAiObjective").value = keep;
  const key = `${st.board}|${st.level}|${st.subject}|${st.chapter}`;
  if (draftsFor !== key) {
    drafts = [];
    draftsFor = key;
    drawDrafts();
  }
}

function aiLeft() {
  $("oqAiGo").disabled = !ai || ai.left <= 0;
  if (ai && ai.left <= 0) aiSay("No AI drafts are left for today.", true);
}

function aiSay(text, bad = false) {
  $("oqAiMsg").textContent = text;
  $("oqAiMsg").classList.toggle("bad", bad);
}

function drawDrafts() {
  $("oqAiList").innerHTML = drafts
    .map(
      (q, i) => `<li class="oq-item oq-draft">${qCard(q)}<div class="pp-card-actions">
        <button type="button" class="btn btn-primary" data-keep="${i}">Keep</button>
        <button type="button" class="btn btn-line" data-change="${i}">Change first</button>
        <button type="button" class="link-btn pp-del" data-drop="${i}">Drop</button></div></li>`,
    )
    .join("");
  $("oqAiKeepAll").classList.toggle("hidden", drafts.length < 2);
}

async function keepDraft(q) {
  const saved = (await api("/api/my-questions", { pack: packKey(meta()), chapter: st.chapter, question: q })).question;
  (own[st.chapter] = own[st.chapter] || []).push(saved);
}

$("oqAiGo").addEventListener("click", async () => {
  const m = meta();
  if (!m || !st.chapter) return;
  const btn = $("oqAiGo");
  btn.disabled = true;
  btn.textContent = "Writing…";
  aiSay("The AI writer is drafting questions. This takes up to a minute.");
  try {
    const r = await api("/api/ai/write-questions", {
      pack: packKey(m),
      chapter: st.chapter,
      type: $("oqAiType").value,
      count: Number($("oqAiCount").value),
      level: $("oqAiLevel").value,
      objective: $("oqAiObjective").value,
      focus: $("oqAiFocus").value.trim(),
    });
    ai.left = Math.max(0, ai.left - 1);
    drafts = [...r.questions, ...drafts];
    drawDrafts();
    aiSay(
      r.questions.length
        ? `${r.questions.length} draft${r.questions.length === 1 ? "" : "s"} below. Check each one before you keep it.`
        : "No usable drafts came back. Try again or change the focus.",
      !r.questions.length,
    );
  } catch (e) {
    aiSay(e.message, true);
  } finally {
    btn.textContent = "Write drafts";
    aiLeft();
    if (ai && ai.left > 0) btn.disabled = false;
  }
});

$("oqAiList").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-keep],[data-change],[data-drop]");
  if (!b) return;
  const i = Number(b.dataset.keep ?? b.dataset.change ?? b.dataset.drop);
  const q = drafts[i];
  if (!q) return;
  if (b.dataset.keep != null) {
    try {
      await keepDraft(q);
      drafts.splice(i, 1);
      aiSay("Kept. It is now one of your own questions.");
      drawList();
    } catch (err) {
      return aiSay(err.message, true);
    }
  } else if (b.dataset.change != null) {
    drafts.splice(i, 1);
    loadForm(q);
    say("Change what you like, then save it.");
  } else {
    drafts.splice(i, 1);
    aiSay("Draft dropped.");
  }
  drawDrafts();
});

$("oqAiKeepAll").addEventListener("click", async () => {
  let kept = 0;
  while (drafts.length) {
    try {
      await keepDraft(drafts[0]);
      drafts.shift();
      kept++;
    } catch (err) {
      aiSay(err.message, true);
      break;
    }
  }
  if (!drafts.length) aiSay(`Kept ${kept} draft${kept === 1 ? "" : "s"} as your own questions.`);
  drawDrafts();
  drawList();
});

start();
