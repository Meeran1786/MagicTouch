// MagicTeacher question papers: a teacher makes a paper in four steps (setup, format, blueprint,
// paper), saves it, and prints or downloads the paper, the blueprint, or the paper with its answer
// key. Questions come from the offline question bank and the period plans (shared/paper-maker.js).
import { levelLabel, LEVEL_KEYS } from "/shared/levels.js";
import { BOARDS } from "/shared/curriculum-schema.js";
import {
  PRESETS,
  QTYPES,
  QTYPE,
  objectivesOf,
  templateMarks,
  templateProblems,
  chapterTopics,
  collectQuestions,
  planBlueprint,
  fillPaper,
  blueprintMarks,
  LEVELS,
  LEVEL_MIXES,
  seedOf,
  fmt,
} from "/shared/paper-maker.js";
import { withOwnQuestions } from "/shared/own-questions.js";

const TOKEN_KEY = "wallAuthToken";
const PREF_KEY = "mtPaperPrefs";
const BOARD_SHORT = { cbse: "CBSE", "bse-tg": "Telangana SSC" };
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const levelName = (board, l) =>
  (board === "cbse" ? { "inter-1": "Class 11", "inter-2": "Class 12" }[l] : null) || levelLabel(l);
const letter = (i) => String.fromCharCode(97 + i);

let packs = []; // index entries that have questions (plans or a bank)
const cache = new Map();
let saved = [];
let st = null; // the paper being made
let built = null; // { questions, paper }
let prefs = {};
try {
  prefs = JSON.parse(localStorage.getItem(PREF_KEY) || "{}") || {};
} catch {
  prefs = {};
}

async function getJson(path, opts = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const r = await fetch(path, {
    cache: "no-cache",
    method: opts.method || "GET",
    headers: {
      ...(opts.auth && token ? { Authorization: "Bearer " + token } : {}),
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || `Could not load ${path}`);
    e.status = r.status;
    throw e;
  }
  return data;
}
const load = (file) => {
  if (!cache.has(file)) cache.set(file, getJson(file));
  return cache.get(file);
};
const packKey = (m) =>
  `${m.board}.${m.file
    .split("/")
    .pop()
    .replace(/\.json$/, "")}`;
// The MagicTouch bank of a pack with this login's own questions added (once per visit).
const banks = new Map();
function bankOf(meta) {
  const key = packKey(meta);
  if (!banks.has(key))
    banks.set(
      key,
      (async () => {
        const pack = await load(meta.file);
        const bank = meta.bank ? await load(meta.bank).catch(() => null) : null;
        let own = {};
        try {
          own = (await getJson(`/api/my-questions?pack=${encodeURIComponent(key)}`, { auth: true })).chapters;
        } catch {
          own = {};
        }
        return withOwnQuestions(bank, own, pack);
      })(),
    );
  return banks.get(key);
}
const metaOf = (s) => packs.find((p) => p.board === s.board && p.level === s.level && p.subject === s.subject);

// ── start ──
async function start() {
  if (!localStorage.getItem(TOKEN_KEY)) return $("ppSignin").classList.remove("hidden");
  let me, lic, index;
  try {
    [me, lic, index] = await Promise.all([
      getJson("/api/auth/me", { auth: true }),
      getJson("/api/licence", { auth: true }),
      getJson("/curriculum/index.json"),
    ]);
  } catch {
    return $("ppSignin").classList.remove("hidden");
  }
  $("ppWall").textContent = "Wall: " + (me.label || me.username);
  const levels = Array.isArray(lic.levels) ? lic.levels : null;
  const order = Object.keys(BOARDS);
  packs = index.packs
    .filter((p) => (!levels || levels.includes(p.level)) && (p.bank || p.chapters.some((c) => c.topics.length)))
    .sort(
      (a, b) =>
        order.indexOf(a.board) - order.indexOf(b.board) ||
        LEVEL_KEYS.indexOf(a.level) - LEVEL_KEYS.indexOf(b.level) ||
        a.subjectName.localeCompare(b.subjectName),
    );
  await refreshList();
  showList();
}

// ── saved papers ──
async function refreshList() {
  try {
    saved = (await getJson("/api/papers", { auth: true })).papers || [];
  } catch {
    saved = [];
  }
  const fill = (sel, opts, value) => {
    sel.innerHTML = opts.map((o) => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join("");
    sel.value = opts.some((o) => o.v === value) ? value : "";
  };
  const lv = $("ppListLevel").value;
  const sj = $("ppListSubject").value;
  const levels = [...new Set(saved.map((p) => p.level))].sort((a, b) => LEVEL_KEYS.indexOf(a) - LEVEL_KEYS.indexOf(b));
  fill($("ppListLevel"), [{ v: "", l: "All classes" }, ...levels.map((l) => ({ v: l, l: levelName("cbse", l) }))], lv);
  const subjects = [...new Set(saved.map((p) => p.subjectName))].sort();
  fill($("ppListSubject"), [{ v: "", l: "All subjects" }, ...subjects.map((s) => ({ v: s, l: s }))], sj);
  drawList();
}
function drawList() {
  const lv = $("ppListLevel").value;
  const sj = $("ppListSubject").value;
  const list = saved.filter((p) => (!lv || p.level === lv) && (!sj || p.subjectName === sj));
  $("ppListCount").textContent = saved.length
    ? `${list.length} question paper${list.length === 1 ? "" : "s"} found.`
    : "No papers yet. Tap “New question paper” to make your first one.";
  $("ppCards").innerHTML = list
    .map(
      (p) => `<article class="pp-paper-card">
        <p class="pp-when">Made on ${esc(new Date(p.savedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }))}</p>
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.subjectName)} · ${esc(levelName(p.board, p.level))} · ${esc(fmt(templateMarks(p.rows)))} marks</p>
        <p class="pp-chs">${esc((p.chapterTitles || []).join(", "))}</p>
        <div class="pp-card-actions">
          <button type="button" class="btn btn-primary" data-open="${esc(p.id)}">Open</button>
          <button type="button" class="btn btn-line" data-copy="${esc(p.id)}">Edit a copy</button>
          <button type="button" class="link-btn pp-del" data-del="${esc(p.id)}">Delete</button>
        </div>
      </article>`,
    )
    .join("");
}
function showList() {
  $("ppWizard").classList.add("hidden");
  $("ppList").classList.remove("hidden");
}

// ── the wizard ──
function newPaper(from) {
  const first =
    packs.find((p) => p.board === prefs.board && p.level === prefs.level && p.subject === prefs.subject) || packs[0];
  if (!first) return;
  const objs = objectivesOf(first.board);
  st = from
    ? JSON.parse(JSON.stringify(from))
    : {
        board: first.board,
        level: first.level,
        subject: first.subject,
        name: "",
        marks: 20,
        minutes: 45,
        school: prefs.school || "",
        section: "",
        date: new Date().toISOString().slice(0, 10),
        scope: "single",
        chapters: [],
        topics: [],
        weights: Object.fromEntries(objs.map((o) => [o.key, o.weight])),
        levels: { ...LEVEL_MIXES[0].mix },
        rows: PRESETS[0].rows.map((r) => ({ ...r })),
        slots: [],
        seed: 0,
        set: 0,
      };
  delete st.id;
  $("ppList").classList.add("hidden");
  $("ppWizard").classList.remove("hidden");
  drawStep1();
  go(1);
}
async function openPaper(p) {
  st = JSON.parse(JSON.stringify(p));
  $("ppList").classList.add("hidden");
  $("ppWizard").classList.remove("hidden");
  await drawStep1();
  await build();
  go(4);
}

let step = 1;
function go(n) {
  step = n;
  document.querySelectorAll(".pp-step").forEach((el) => el.classList.toggle("hidden", +el.dataset.step !== n));
  document.querySelectorAll("#ppSteps li").forEach((li) => {
    li.classList.toggle("on", +li.dataset.step === n);
    li.classList.toggle("done", +li.dataset.step < n);
  });
  $("ppPreview").classList.toggle("hidden", n !== 4);
  scrollTo({ top: 0, behavior: "smooth" });
}

// step 1 ─ setup
function fillSel(sel, opts, value) {
  sel.innerHTML = opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
  sel.value = opts.some((o) => o.value === value) ? value : opts.length ? opts[0].value : "";
  return sel.value;
}
async function drawStep1() {
  const order = Object.keys(BOARDS);
  const boards = [...new Set(packs.map((p) => p.board))]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((b) => ({ value: b, label: BOARD_SHORT[b] || b }));
  st.board = fillSel($("ppBoard"), boards, st.board);
  const inBoard = packs.filter((p) => p.board === st.board);
  const levels = [...new Set(inBoard.map((p) => p.level))].map((l) => ({ value: l, label: levelName(st.board, l) }));
  st.level = fillSel($("ppLevel"), levels, st.level);
  const subjects = inBoard.filter((p) => p.level === st.level).map((p) => ({ value: p.subject, label: p.subjectName }));
  st.subject = fillSel($("ppSubject"), subjects, st.subject);
  $("ppName").value = st.name;
  $("ppMarks").value = st.marks;
  $("ppMinutes").value = st.minutes;
  $("ppSchool").value = st.school;
  $("ppSection").value = st.section;
  $("ppDate").value = st.date;
  document.querySelectorAll('input[name="ppScope"]').forEach((r) => (r.checked = r.value === st.scope));
  // weights follow the board's skills
  const objs = objectivesOf(st.board);
  if (!objs.every((o) => o.key in st.weights)) st.weights = Object.fromEntries(objs.map((o) => [o.key, o.weight]));
  if (!st.levels) st.levels = { ...LEVEL_MIXES[0].mix };
  drawWeights();
  drawLevels();
  await drawChapters();
}
async function drawChapters() {
  const meta = metaOf(st);
  if (!meta) return;
  const [pack, bank] = await Promise.all([load(meta.file), bankOf(meta)]);
  const usable = (c) => c.topics.length > 0 || (bank && bank.chapters.some((b) => b.id === c.id));
  st.chapters = st.chapters.filter((id) => pack.chapters.some((c) => c.id === id && usable(c)));
  if (st.scope === "single") st.chapters = st.chapters.slice(0, 1);
  if (!st.chapters.length) {
    const first = pack.chapters.find(usable);
    if (first) st.chapters = [first.id];
  }
  const type = st.scope === "single" ? "radio" : "checkbox";
  $("ppChapters").innerHTML = pack.chapters
    .map((c, i) => {
      const ok = usable(c);
      return `<label class="${ok ? "" : "off"}"><input type="${type}" name="ppCh" value="${esc(c.id)}"${ok ? "" : " disabled"}${
        st.chapters.includes(c.id) ? " checked" : ""
      } /> ${i + 1}. ${esc(c.title)}${ok ? "" : " <small>(questions coming)</small>"}</label>`;
    })
    .join("");
  drawTopics(pack, bank);
}
function drawTopics(pack, bank) {
  const all = st.chapters.flatMap((id) => {
    const no = pack.chapters.findIndex((c) => c.id === id) + 1;
    return chapterTopics(pack, bank, id).map((t) => ({ ...t, no }));
  });
  const keys = all.map((t) => t.key);
  st.topics = st.topics.filter((k) => keys.includes(k));
  if (!st.topics.length) st.topics = keys.slice();
  $("ppTopics").innerHTML = all
    .map(
      (t) =>
        `<label><input type="checkbox" name="ppTp" value="${esc(t.key)}"${st.topics.includes(t.key) ? " checked" : ""} /> ${
          st.chapters.length > 1 ? `<small>Ch ${t.no}</small> ` : ""
        }${esc(t.title)}</label>`,
    )
    .join("");
  bankInfo(pack, bank);
}
function bankInfo(pack, bank) {
  const qs = collectQuestions(pack, bank, st.chapters, st.topics);
  const by = Object.fromEntries(QTYPES.map((t) => [t.key, 0]));
  qs.forEach((q) => (by[q.type] = (by[q.type] || 0) + 1));
  $("ppBankInfo").textContent = qs.length
    ? `${qs.length} questions to choose from: ` +
      QTYPES.filter((t) => by[t.key])
        .map((t) => `${by[t.key]} ${t.label.toLowerCase()}`)
        .join(", ") +
      "."
    : "No questions yet for these chapters.";
}
function drawWeights() {
  const objs = objectivesOf(st.board);
  $("ppWeights").querySelector("tbody").innerHTML = objs
    .map(
      (o) => `<tr><td>${esc(o.label)}<small>${esc(o.hint)}</small></td><td class="pp-num"><div class="pp-stepper">
        <button type="button" data-w="${o.key}" data-d="-5" aria-label="Less ${esc(o.label)}">−</button>
        <input type="number" min="0" max="100" step="5" data-wi="${o.key}" value="${st.weights[o.key] || 0}" aria-label="${esc(o.label)} %" />
        <button type="button" data-w="${o.key}" data-d="5" aria-label="More ${esc(o.label)}">+</button></div></td></tr>`,
    )
    .join("");
  weightTotal();
}
const LEVEL_NAME = { easy: "Easy", medium: "Medium", hard: "Hard" };
function drawLevels() {
  $("ppMixes").innerHTML = LEVEL_MIXES.map(
    (m) =>
      `<button type="button" class="pp-chip" data-mix="${m.key}">${esc(m.label)} <small>${m.mix.easy} / ${m.mix.medium} / ${m.mix.hard}</small></button>`,
  ).join("");
  $("ppLevels").querySelector("tbody").innerHTML = LEVELS.map(
    (l) => `<tr><td>${LEVEL_NAME[l]}</td><td class="pp-num"><div class="pp-stepper">
        <button type="button" data-l="${l}" data-d="-5" aria-label="Less ${l}">−</button>
        <input type="number" min="0" max="100" step="5" data-li="${l}" value="${st.levels[l] || 0}" aria-label="${LEVEL_NAME[l]} %" />
        <button type="button" data-l="${l}" data-d="5" aria-label="More ${l}">+</button></div></td></tr>`,
  ).join("");
  levelTotal();
}
function levelTotal() {
  const t = LEVELS.reduce((a, l) => a + (Number(st.levels[l]) || 0), 0);
  const el = $("ppLevelTotal");
  el.textContent = t === 100 ? "✓ 100%" : `${t}% (must be 100%)`;
  el.classList.toggle("bad", t !== 100);
  document.querySelectorAll("#ppMixes [data-mix]").forEach((b) => {
    const m = LEVEL_MIXES.find((x) => x.key === b.dataset.mix).mix;
    b.classList.toggle(
      "on",
      LEVELS.every((l) => m[l] === st.levels[l]),
    );
  });
  return t;
}
function weightTotal() {
  const t = Object.values(st.weights).reduce((a, b) => a + (Number(b) || 0), 0);
  const el = $("ppWeightTotal");
  el.textContent = t === 100 ? "✓ 100%" : `${t}% (must be 100%)`;
  el.classList.toggle("bad", t !== 100);
  return t;
}
function readStep1() {
  st.name = $("ppName").value.trim();
  st.marks = Number($("ppMarks").value) || 0;
  st.minutes = Number($("ppMinutes").value) || 0;
  st.school = $("ppSchool").value.trim();
  st.section = $("ppSection").value.trim();
  st.date = $("ppDate").value;
  prefs = { ...prefs, board: st.board, level: st.level, subject: st.subject, school: st.school };
  localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
}
function step1Problems() {
  const out = [];
  if (!st.name) out.push("Give the examination a name.");
  if (!(st.marks > 0)) out.push("Enter the total marks.");
  if (!st.chapters.length) out.push("Choose at least one chapter.");
  if (!st.topics.length) out.push("Choose at least one topic.");
  if (weightTotal() !== 100) out.push("The skills weightage must add up to 100%.");
  if (levelTotal() !== 100) out.push("The difficulty mix must add up to 100%.");
  return out;
}
const showErr = (id, list) => ($(id).innerHTML = list.map((m) => `<li>${esc(m)}</li>`).join(""));

// step 2 ─ format
function drawRows(counts) {
  const tb = $("ppRows").querySelector("tbody");
  tb.innerHTML = st.rows
    .map(
      (r, i) => `<tr data-row="${i}">
        <td><select data-f="type" aria-label="Question type, row ${i + 1}">${QTYPES.map(
          (t) => `<option value="${t.key}"${t.key === r.type ? " selected" : ""}>${esc(t.label)}</option>`,
        ).join("")}</select></td>
        <td class="pp-num"><input type="number" data-f="count" min="1" max="60" value="${r.count}" aria-label="Questions" /></td>
        <td class="pp-num"><input type="number" data-f="marks" min="0.5" max="20" step="0.5" value="${r.marks}" aria-label="Marks each" /></td>
        <td class="pp-num"><input type="number" data-f="required" min="1" max="${r.count}" value="${r.required}" aria-label="Answer" /></td>
        <td class="pp-num pp-avail${counts && counts[r.type] < sameType(r.type) ? " bad" : ""}">${counts ? counts[r.type] || 0 : ""}</td>
        <td><button type="button" class="pp-x" data-del-row="${i}" aria-label="Remove row ${i + 1}">✕</button></td>
      </tr>`,
    )
    .join("");
  formatTotal();
}
const sameType = (type) => st.rows.filter((r) => r.type === type).reduce((s, r) => s + (Number(r.count) || 0), 0);
function formatTotal() {
  const got = templateMarks(st.rows);
  const el = $("ppFormatTotal");
  el.textContent = `Format marks / total marks: ${fmt(got)} / ${fmt(st.marks)}`;
  el.classList.toggle("bad", Math.abs(got - st.marks) > 1e-9);
}
async function questionsNow() {
  const meta = metaOf(st);
  const [pack, bank] = await Promise.all([load(meta.file), bankOf(meta)]);
  return { meta, pack, bank, questions: collectQuestions(pack, bank, st.chapters, st.topics) };
}
async function enterStep2() {
  const { questions } = await questionsNow();
  const counts = {};
  questions.forEach((q) => (counts[q.type] = (counts[q.type] || 0) + 1));
  st._counts = counts;
  fillSel(
    $("ppPreset"),
    PRESETS.map((p) => ({ value: p.key, label: `${p.label} (${p.marks} marks)` })),
    $("ppPreset").value,
  );
  drawRows(counts);
  go(2);
}

// step 3 ─ blueprint
async function plan() {
  const { questions } = await questionsNow();
  const seed = seedOf(
    [st.board, st.level, st.subject, st.chapters, st.topics, JSON.stringify(st.rows), st.name, Date.now()].join("|"),
  );
  st.slots = planBlueprint({
    questions,
    rows: st.rows,
    weights: st.weights,
    levels: st.levels,
    topicKeys: st.topics,
    seed,
  });
  st.seed = seed % 1000000007;
  st.set = 0;
}
async function drawStep3() {
  const { pack, bank } = await questionsNow();
  const topics = st.chapters.flatMap((id) => chapterTopics(pack, bank, id)).filter((t) => st.topics.includes(t.key));
  const objs = objectivesOf(st.board);
  const sums = blueprintMarks(st.slots, st.rows);
  const total = templateMarks(st.rows) || 1;
  $("ppSumLvl").querySelector("tbody").innerHTML = LEVELS.map(
    (l) =>
      `<tr><td>${LEVEL_NAME[l]}</td><td class="pp-num">${st.levels[l] || 0}%</td><td class="pp-num">${Math.round(
        ((sums.levels[l] || 0) / total) * 100,
      )}%</td></tr>`,
  ).join("");
  $("ppSumObj").querySelector("tbody").innerHTML = objs
    .map(
      (o) =>
        `<tr><td>${esc(o.label)}</td><td class="pp-num">${st.weights[o.key] || 0}%</td><td class="pp-num">${Math.round(
          ((sums.objectives[o.key] || 0) / total) * 100,
        )}%</td></tr>`,
    )
    .join("");
  $("ppSumTopic").querySelector("tbody").innerHTML = topics
    .map(
      (t) =>
        `<tr><td>${esc(t.title)}</td><td class="pp-num">${fmt(+(sums.topics[t.key] || 0).toFixed(1))}</td><td class="pp-num">${Math.round(
          ((sums.topics[t.key] || 0) / total) * 100,
        )}%</td></tr>`,
    )
    .join("");
  const topicOpts = (sel) =>
    topics
      .map((t) => `<option value="${esc(t.key)}"${t.key === sel ? " selected" : ""}>${esc(t.title)}</option>`)
      .join("");
  const objOpts = (sel) =>
    objs.map((o) => `<option value="${o.key}"${o.key === sel ? " selected" : ""}>${esc(o.label)}</option>`).join("");
  $("ppSlots").innerHTML = st.rows
    .map((r, ri) => {
      const slots = st.slots.map((s, i) => ({ ...s, i })).filter((s) => s.row === ri);
      return `<div class="pp-slot-sec"><h3>${ri + 1}. ${esc(QTYPE[r.type].label)}<span>${r.count} × ${fmt(r.marks)} = ${fmt(
        r.count * r.marks,
      )}${r.required < r.count ? ` (answer ${r.required})` : ""}</span></h3>
        ${slots
          .map(
            (s, n) => `<div class="pp-slot"><span class="pp-slot-no">${n + 1}.</span>
              <select data-slot="${s.i}" data-k="topicKey" aria-label="Topic of question ${n + 1}">${topicOpts(s.topicKey)}</select>
              <select data-slot="${s.i}" data-k="objective" aria-label="Skill of question ${n + 1}">${objOpts(s.objective)}</select>
              <select data-slot="${s.i}" data-k="level" class="pp-lvl lvl-${s.level}" aria-label="Difficulty of question ${n + 1}">${LEVELS.map(
                (l) => `<option value="${l}"${l === s.level ? " selected" : ""}>${LEVEL_NAME[l]}</option>`,
              ).join("")}</select></div>`,
          )
          .join("")}</div>`;
    })
    .join("");
}

// step 4 ─ paper
async function build() {
  const { pack, bank, questions } = await questionsNow();
  const paper = fillPaper({ questions, rows: st.rows, slots: st.slots, seed: st.seed + st.set * 7919 });
  const topics = st.chapters.flatMap((id) => chapterTopics(pack, bank, id));
  built = { pack, bank, paper, tName: Object.fromEntries(topics.map((t) => [t.key, t.title])) };
  $("ppSetLetter").textContent = String.fromCharCode(65 + (st.set % 26));
  $("ppNotes").innerHTML = paper.notes.map((n) => `<li>${esc(n)}</li>`).join("");
  $("ppPaper").innerHTML = paperHtml({ key: $("ppShowKey").checked });
  markVersion();
}
function headHtml(title) {
  const { pack } = built;
  const date = st.date
    ? new Date(st.date + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
    : "";
  const chapters = pack.chapters.filter((c) => st.chapters.includes(c.id)).map((c) => c.title);
  return `<header class="pp-head">
    <p class="pp-school">${esc(st.school || "School name")}</p>
    <h1>${esc(title || st.name)}</h1>
    <div class="pp-meta"><span>Subject: ${esc(pack.subjectName)}</span><span>${esc(levelName(pack.board, pack.level))}${
      st.section ? " · " + esc(st.section) : ""
    }</span><span>Set ${String.fromCharCode(65 + (st.set % 26))}</span></div>
    <div class="pp-meta"><span>Time: ${esc(st.minutes)} minutes</span><span>${esc(date)}</span><span>Maximum marks: ${esc(
      fmt(built.paper.marks),
    )}</span></div>
    <p class="pp-chs">Chapters: ${chapters.map(esc).join(", ")}</p>
  </header>`;
}
function paperHtml({ key = false, title = "" } = {}) {
  const { paper } = built;
  const optional = paper.sections.some((s) => s.required < s.count);
  let html = headHtml(title);
  html += `<p class="pp-student"><span>Name:</span><span>Roll no:</span></p>
    <p class="pp-ins pp-general">${optional ? "Answer as directed in each section." : "All questions are compulsory."} Marks are shown against each section.</p>`;
  let sec = 0;
  for (const s of paper.sections) {
    if (!s.items.length) continue;
    const choice = s.required < s.items.length ? ` Answer any ${s.required}.` : "";
    html += `<section class="pp-sec"><h2>${ROMAN[sec++] || sec}. ${esc(s.label)}<small>${s.items.length} × ${fmt(s.marks)} = ${fmt(
      s.items.length * s.marks,
    )}${choice ? ` · answer ${s.required}` : ""}</small></h2><p class="pp-ins">${esc(s.ins)}${choice}</p>`;
    if (s.type === "match") {
      html += `<table class="pp-match"><thead><tr><th>Column A</th><th>Column B</th>${key ? "<th>Answer</th>" : ""}</tr></thead><tbody>${s.items
        .map(
          (q, i) =>
            `<tr><td>${i + 1}. ${esc(q.left)}</td><td>(${letter(i)}) ${esc(s.right[i])}</td>${
              key ? `<td class="pp-ans">${i + 1} → (${letter(s.matchKey[i])})</td>` : ""
            }</tr>`,
        )
        .join("")}</tbody></table>`;
    } else if (s.type === "case") {
      html += `<ol class="pp-qs pp-cases">${s.items
        .map((q) => {
          const each = q.parts.length ? fmt(s.marks / q.parts.length) : "";
          return `<li><p class="pp-case">${esc(q.q)}</p><ol class="pp-parts" type="i">${q.parts
            .map(
              (p) =>
                `<li><span class="pp-q">${esc(p.q)}</span> <small class="pp-pm">(${each})</small>${
                  key ? `<p class="pp-ans"><b>Answer:</b> ${esc(p.answer)}</p>` : ""
                }</li>`,
            )
            .join("")}</ol></li>`;
        })
        .join("")}</ol>`;
    } else {
      html += `<ol class="pp-qs">${s.items
        .map((q) => {
          let body = `<span class="pp-q">${esc(q.q)}</span>`;
          if (q.type === "mcq")
            body += `<ol class="pp-opts" type="a">${q.options
              .map((o, i) => `<li${key && i === q.answer ? ' class="pp-right"' : ""}>${esc(o)}</li>`)
              .join("")}</ol>`;
          if (key) {
            const ans = q.type === "mcq" ? `(${letter(q.answer)}) ${q.options[q.answer]}` : q.answer;
            body += `<p class="pp-ans"><b>Answer:</b> ${esc(ans)}${q.why ? ` <span>${esc(q.why)}</span>` : ""}</p>`;
          }
          return `<li>${body}</li>`;
        })
        .join("")}</ol>`;
    }
    html += `</section>`;
  }
  html += `<p class="pp-end">*** End of paper ***</p><p class="pp-copy">${esc(built.bank ? built.bank.copyright : built.pack.copyright || "")}</p>`;
  return html;
}
function blueprintHtml() {
  const objs = objectivesOf(st.board);
  const { paper, tName } = built;
  const sums = blueprintMarks(st.slots, st.rows);
  const total = templateMarks(st.rows) || 1;
  let html = headHtml(`Blueprint · ${st.name}`);
  html += `<h2>Skills</h2><table class="pp-bp"><thead><tr><th>Skill</th><th>Wanted</th><th>Marks</th><th>Share</th></tr></thead><tbody>${objs
    .map(
      (o) =>
        `<tr><td>${esc(o.label)}</td><td>${st.weights[o.key] || 0}%</td><td>${fmt(+(sums.objectives[o.key] || 0).toFixed(1))}</td><td>${Math.round(
          ((sums.objectives[o.key] || 0) / total) * 100,
        )}%</td></tr>`,
    )
    .join("")}</tbody></table>`;
  html += `<h2>Difficulty</h2><table class="pp-bp"><thead><tr><th>Difficulty</th><th>Wanted</th><th>Marks</th><th>Share</th></tr></thead><tbody>${LEVELS.map(
    (l) =>
      `<tr><td>${LEVEL_NAME[l]}</td><td>${st.levels[l] || 0}%</td><td>${fmt(+(sums.levels[l] || 0).toFixed(1))}</td><td>${Math.round(
        ((sums.levels[l] || 0) / total) * 100,
      )}%</td></tr>`,
  ).join("")}</tbody></table>`;
  html += `<h2>Topics</h2><table class="pp-bp"><thead><tr><th>Topic</th><th>Marks</th><th>Share</th></tr></thead><tbody>${Object.entries(
    sums.topics,
  )
    .map(
      ([k, m]) =>
        `<tr><td>${esc(tName[k] || k)}</td><td>${fmt(+m.toFixed(1))}</td><td>${Math.round((m / total) * 100)}%</td></tr>`,
    )
    .join("")}</tbody></table>`;
  html += `<h2>Question by question</h2><table class="pp-bp"><thead><tr><th>Section</th><th>No.</th><th>Type</th><th>Marks</th><th>Topic</th><th>Skill</th><th>Level</th></tr></thead><tbody>`;
  let sec = 0;
  for (const s of paper.sections) {
    if (!s.items.length) continue;
    const r = ROMAN[sec++];
    s.items.forEach((q, i) => {
      const o = objs.find((x) => x.key === q.objective);
      html += `<tr><td>${r}</td><td>${i + 1}</td><td>${esc(QTYPE[s.type].label)}</td><td>${fmt(s.marks)}</td><td>${esc(
        tName[q.topicKey] || q.chapter,
      )}</td><td>${esc(o ? o.label : q.objective)}</td><td>${esc(LEVEL_NAME[q.level] || q.level)}</td></tr>`;
    });
  }
  return html + `</tbody></table>`;
}

// printing and Word downloads
function sheetFor(kind) {
  if (kind === "blueprint") return blueprintHtml();
  if (kind === "key") return paperHtml({ key: true, title: `${st.name} · with answer key` });
  return paperHtml();
}
function printIt(kind) {
  $("ppPrintSheet").innerHTML = sheetFor(kind);
  document.body.classList.add("pp-printing");
  print();
  setTimeout(() => document.body.classList.remove("pp-printing"), 300);
}
const WORD_CSS = `body{font-family:Calibri,Carlito,Arial,sans-serif;font-size:11pt;color:#000}
h1{font-family:Cambria,Caladea,serif;font-size:16pt;text-align:center;margin:4pt 0}
h2{font-family:Cambria,Caladea,serif;font-size:12pt;margin:12pt 0 4pt}
h2 small{font-weight:normal;margin-left:12pt}
.pp-school{text-align:center;font-weight:bold;font-size:13pt;text-transform:uppercase;margin:0}
.pp-meta span{margin-right:24pt}.pp-chs,.pp-ins{font-size:10pt}.pp-ins{font-style:italic}
.pp-ans{color:#1b6b3a}.pp-right{font-weight:bold}.pp-end,.pp-copy{text-align:center;font-size:9pt}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #888;padding:3pt 5pt;text-align:left;font-size:10pt}`;
function wordIt(kind) {
  const body = sheetFor(kind);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(st.name)}</title><style>${WORD_CSS}</style></head><body>${body}</body></html>`;
  const blob = new Blob(["﻿", html], { type: "application/msword" });
  const a = document.createElement("a");
  const suffix = kind === "blueprint" ? " - blueprint" : kind === "key" ? " - with answers" : "";
  a.download = `${(st.name || "question paper").replace(/[\\/:*?"<>|]+/g, " ")}${suffix} - Set ${String.fromCharCode(65 + (st.set % 26))}.doc`;
  a.href = URL.createObjectURL(blob);
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

async function savePaper() {
  const meta = metaOf(st);
  const pack = await load(meta.file);
  const rec = {
    ...Object.fromEntries(Object.entries(st).filter(([k]) => !k.startsWith("_") && k !== "id" && k !== "savedAt")),
    pack: packKey(meta),
    subjectName: meta.subjectName,
    chapterTitles: pack.chapters.filter((c) => st.chapters.includes(c.id)).map((c) => c.title),
  };
  const btn = $("ppSave");
  btn.disabled = true;
  try {
    const { paper } = await getJson("/api/papers", { auth: true, method: "POST", body: { paper: rec } });
    st.id = paper.id;
    btn.textContent = "Saved ✓";
    await refreshList();
  } catch (e) {
    $("ppNotes").insertAdjacentHTML("beforeend", `<li class="bad">Could not save: ${esc(e.message)}</li>`);
  } finally {
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = "Save paper";
    }, 1500);
  }
}

// ── events ──
$("ppNew").addEventListener("click", () => newPaper());
$("ppBack").addEventListener("click", showList);
$("ppListLevel").addEventListener("change", drawList);
$("ppListSubject").addEventListener("change", drawList);
$("ppCards").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const find = (id) => saved.find((p) => p.id === id);
  if (b.dataset.open) openPaper(find(b.dataset.open));
  if (b.dataset.copy) {
    const p = find(b.dataset.copy);
    newPaper({ ...p, name: p.name + " (copy)", set: 0 });
  }
  if (b.dataset.del) {
    if (b.dataset.sure !== "1") {
      b.dataset.sure = "1";
      b.textContent = "Tap again to delete";
      setTimeout(() => {
        b.dataset.sure = "";
        b.textContent = "Delete";
      }, 3000);
      return;
    }
    await getJson("/api/papers/delete", { auth: true, method: "POST", body: { id: b.dataset.del } }).catch(() => {});
    refreshList();
  }
});

$("ppBoard").addEventListener("change", (e) => {
  st.board = e.target.value;
  st.chapters = [];
  st.topics = [];
  drawStep1();
});
$("ppLevel").addEventListener("change", (e) => {
  st.level = e.target.value;
  st.chapters = [];
  st.topics = [];
  drawStep1();
});
$("ppSubject").addEventListener("change", (e) => {
  st.subject = e.target.value;
  st.chapters = [];
  st.topics = [];
  drawStep1();
});
document.querySelectorAll('input[name="ppScope"]').forEach((r) =>
  r.addEventListener("change", () => {
    st.scope = r.value;
    drawChapters();
  }),
);
$("ppChapters").addEventListener("change", () => {
  st.chapters = [...$("ppChapters").querySelectorAll("input:checked")].map((i) => i.value);
  st.topics = [];
  drawChapters();
});
$("ppTopics").addEventListener("change", async () => {
  st.topics = [...$("ppTopics").querySelectorAll("input:checked")].map((i) => i.value);
  const meta = metaOf(st);
  bankInfo(await load(meta.file), await bankOf(meta));
});
$("ppAllTopics").addEventListener("click", async () => {
  $("ppTopics")
    .querySelectorAll("input")
    .forEach((i) => (i.checked = true));
  $("ppTopics").dispatchEvent(new Event("change"));
});
$("ppWeights").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-w]");
  if (!b) return;
  const k = b.dataset.w;
  st.weights[k] = Math.max(0, Math.min(100, (Number(st.weights[k]) || 0) + Number(b.dataset.d)));
  $("ppWeights").querySelector(`[data-wi="${k}"]`).value = st.weights[k];
  weightTotal();
});
$("ppWeights").addEventListener("input", (e) => {
  const k = e.target.dataset.wi;
  if (!k) return;
  st.weights[k] = Math.max(0, Math.min(100, Number(e.target.value) || 0));
  weightTotal();
});
$("ppLevels").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-l]");
  if (!b) return;
  const l = b.dataset.l;
  st.levels[l] = Math.max(0, Math.min(100, (Number(st.levels[l]) || 0) + Number(b.dataset.d)));
  $("ppLevels").querySelector(`[data-li="${l}"]`).value = st.levels[l];
  levelTotal();
});
$("ppLevels").addEventListener("input", (e) => {
  const l = e.target.dataset.li;
  if (!l) return;
  st.levels[l] = Math.max(0, Math.min(100, Number(e.target.value) || 0));
  levelTotal();
});
$("ppMixes").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mix]");
  if (!b) return;
  st.levels = { ...LEVEL_MIXES.find((m) => m.key === b.dataset.mix).mix };
  drawLevels();
});
$("ppStep1").addEventListener("submit", (e) => {
  e.preventDefault();
  readStep1();
  const p = step1Problems();
  showErr("ppErr1", p);
  if (!p.length) enterStep2();
});

$("ppUsePreset").addEventListener("click", () => {
  const p = PRESETS.find((x) => x.key === $("ppPreset").value) || PRESETS[0];
  st.rows = p.rows.map((r) => ({ ...r }));
  st.marks = p.marks;
  st.minutes = p.minutes;
  $("ppMarks").value = st.marks;
  $("ppMinutes").value = st.minutes;
  if (!st.name) st.name = p.label;
  drawRows(st._counts);
});
$("ppAddRow").addEventListener("click", () => {
  const used = new Set(st.rows.map((r) => r.type));
  const t = QTYPES.find((x) => !used.has(x.key)) || QTYPES[0];
  st.rows.push({ type: t.key, count: 1, marks: t.marks, required: 1 });
  drawRows(st._counts);
});
$("ppRows").addEventListener("click", (e) => {
  const b = e.target.closest("[data-del-row]");
  if (!b) return;
  st.rows.splice(+b.dataset.delRow, 1);
  drawRows(st._counts);
});
$("ppRows").addEventListener("change", (e) => {
  const tr = e.target.closest("tr[data-row]");
  const f = e.target.dataset.f;
  if (!tr || !f) return;
  const r = st.rows[+tr.dataset.row];
  if (f === "type") {
    r.type = e.target.value;
    r.marks = QTYPE[r.type].marks;
  } else r[f] = Number(e.target.value) || 0;
  if (f === "count" && r.required > r.count) r.required = r.count;
  if (f === "count" && r.required < r.count && r.required === r.count - 1) r.required = r.count;
  drawRows(st._counts);
});
$("ppStep2").addEventListener("submit", async (e) => {
  e.preventDefault();
  const p = templateProblems(st.rows, st.marks);
  showErr("ppErr2", p);
  if (p.length) return;
  await plan();
  await drawStep3();
  go(3);
});

$("ppSlots").addEventListener("change", async (e) => {
  const i = e.target.dataset.slot;
  if (i == null) return;
  st.slots[+i][e.target.dataset.k] = e.target.value;
  await drawStep3();
});
$("ppReplan").addEventListener("click", async () => {
  await plan();
  drawStep3();
});
$("ppStep3").addEventListener("submit", async (e) => {
  e.preventDefault();
  await build();
  go(4);
});

$("ppShowKey").addEventListener("change", () => ($("ppPaper").innerHTML = paperHtml({ key: $("ppShowKey").checked })));
$("ppNewSet").addEventListener("click", () => {
  st.set = (st.set + 1) % 26;
  build();
});
$("ppSave").addEventListener("click", savePaper);
// the same format as an easier or harder paper: a new blueprint with that difficulty mix
document.querySelectorAll("[data-version]").forEach((b) =>
  b.addEventListener("click", async () => {
    st.levels = { ...LEVEL_MIXES.find((m) => m.key === b.dataset.version).mix };
    await plan();
    await build();
    markVersion();
  }),
);
function markVersion() {
  document.querySelectorAll("[data-version]").forEach((b) => {
    const m = LEVEL_MIXES.find((x) => x.key === b.dataset.version).mix;
    b.classList.toggle(
      "on",
      LEVELS.every((l) => m[l] === st.levels[l]),
    );
  });
}
document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => go(+b.dataset.go)));
document.querySelectorAll("[data-print]").forEach((b) => b.addEventListener("click", () => printIt(b.dataset.print)));
document.querySelectorAll("[data-word]").forEach((b) => b.addEventListener("click", () => wordIt(b.dataset.word)));
$("ppSteps").addEventListener("click", (e) => {
  const li = e.target.closest("li");
  if (li && +li.dataset.step < step) go(+li.dataset.step);
});

start();
