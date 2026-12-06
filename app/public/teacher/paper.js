// MagicTeacher question papers: the teacher picks a class, subject and chapters and an exam type,
// and gets a printable paper with sections, marks and an answer key, drawn from the questions in the
// curriculum packs (shared/paper-maker.js). Everything runs offline in the browser; "Print" uses the
// browser's own print dialog, which can also save a PDF.
import { levelLabel, LEVEL_KEYS } from "/shared/levels.js";
import { BOARDS } from "/shared/curriculum-schema.js";
import { EXAM_TYPES, MIXES, bankOf, makePaper, seedOf } from "/shared/paper-maker.js";

const TOKEN_KEY = "wallAuthToken";
const SAVE_KEY = "mtPaperPick";
const BOARD_SHORT = { cbse: "CBSE", "bse-tg": "Telangana SSC" };
const LETTERS = ["A", "B", "C", "D"];
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const levelName = (board, l) =>
  (board === "cbse" ? { "inter-1": "Class 11", "inter-2": "Class 12" }[l] : null) || levelLabel(l);

let packs = [];
const packCache = new Map();
let pick = {};
try {
  pick = JSON.parse(localStorage.getItem(SAVE_KEY) || "{}") || {};
} catch {
  pick = {};
}
pick.set = pick.set || 0;

async function getJson(path, auth) {
  const token = localStorage.getItem(TOKEN_KEY);
  const r = await fetch(path, {
    cache: "no-cache",
    headers: auth && token ? { Authorization: "Bearer " + token } : {},
  });
  if (!r.ok) {
    const e = new Error(`Could not load ${path}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}

async function start() {
  if (!localStorage.getItem(TOKEN_KEY)) return $("ppSignin").classList.remove("hidden");
  let me, lic, index;
  try {
    [me, lic, index] = await Promise.all([
      getJson("/api/auth/me", true),
      getJson("/api/licence", true),
      getJson("/curriculum/index.json"),
    ]);
  } catch {
    return $("ppSignin").classList.remove("hidden");
  }
  $("ppWall").textContent = "Wall: " + (me.label || me.username);
  const levels = Array.isArray(lic.levels) ? lic.levels : null;
  // only packs with written plans have questions
  packs = index.packs.filter((p) => (!levels || levels.includes(p.level)) && p.chapters.some((c) => c.topics.length));
  $("ppForm").classList.remove("hidden");
  fillStatic();
  drawPickers();
}

function fill(sel, options, value) {
  sel.innerHTML = options.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
  sel.value = options.some((o) => o.value === value) ? value : options.length ? options[0].value : "";
  return sel.value;
}

function fillStatic() {
  fill(
    $("ppExam"),
    EXAM_TYPES.map((t) => ({ value: t.key, label: t.label })),
    pick.exam,
  );
  fill(
    $("ppMix"),
    MIXES.map((m) => ({ value: m.key, label: m.label })),
    pick.mix,
  );
  $("ppSchool").value = pick.school || "";
  $("ppSection").value = pick.section || "";
  $("ppDate").value = pick.date || new Date().toISOString().slice(0, 10);
  if (!pick.nums) applyExam();
  else ["mcq", "mcqMarks", "short", "shortMarks", "minutes"].forEach((k) => (field(k).value = pick.nums[k]));
}
const field = (k) => $("pp" + k[0].toUpperCase() + k.slice(1));
function applyExam() {
  const t = EXAM_TYPES.find((x) => x.key === $("ppExam").value) || EXAM_TYPES[0];
  field("mcq").value = t.mcq;
  field("mcqMarks").value = t.mcqMarks;
  field("short").value = t.short;
  field("shortMarks").value = t.shortMarks;
  field("minutes").value = t.minutes;
}

function drawPickers() {
  if (!packs.length) {
    $("ppPaper").innerHTML = '<p class="tc-empty">No questions yet for this school\'s classes.</p>';
    return;
  }
  const order = Object.keys(BOARDS);
  const boards = [...new Set(packs.map((p) => p.board))]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((b) => ({ value: b, label: BOARD_SHORT[b] || b }));
  pick.board = fill($("ppBoard"), boards, pick.board);
  const inBoard = packs.filter((p) => p.board === pick.board);
  const levels = [...new Set(inBoard.map((p) => p.level))]
    .sort((a, b) => LEVEL_KEYS.indexOf(a) - LEVEL_KEYS.indexOf(b))
    .map((l) => ({ value: l, label: levelName(pick.board, l) }));
  pick.level = fill($("ppLevel"), levels, pick.level);
  const subjects = inBoard
    .filter((p) => p.level === pick.level)
    .map((p) => ({ value: p.subject, label: p.subjectName }));
  pick.subject = fill($("ppSubject"), subjects, pick.subject);
  const meta = currentMeta();
  const chosen = new Set(pick.chapters || []);
  $("ppChapters").innerHTML = meta.chapters
    .map((c, i) => {
      const has = c.topics.length > 0;
      return `<label class="pp-ch${has ? "" : " off"}"><input type="checkbox" value="${esc(c.id)}"${
        has ? "" : " disabled"
      }${has && chosen.has(c.id) ? " checked" : ""} /> ${i + 1}. ${esc(c.title)}${has ? "" : " <small>(questions coming)</small>"}</label>`;
    })
    .join("");
  if (!$("ppChapters").querySelector("input:checked")) {
    const first = $("ppChapters").querySelector("input:not([disabled])");
    if (first) first.checked = true;
  }
  draw();
}
const currentMeta = () =>
  packs.find((p) => p.board === pick.board && p.level === pick.level && p.subject === pick.subject);

async function loadPack(file) {
  if (!packCache.has(file)) packCache.set(file, getJson(file));
  return packCache.get(file);
}

function settings() {
  const n = (k, min, max) => Math.max(min, Math.min(max, parseInt(field(k).value, 10) || 0));
  return {
    exam: $("ppExam").value,
    mix: $("ppMix").value,
    mcq: n("mcq", 0, 30),
    mcqMarks: n("mcqMarks", 1, 5),
    short: n("short", 0, 15),
    shortMarks: n("shortMarks", 1, 10),
    minutes: n("minutes", 10, 240),
  };
}

async function draw() {
  const meta = currentMeta();
  if (!meta) return;
  const pack = await loadPack(meta.file);
  const chapters = [...$("ppChapters").querySelectorAll("input:checked")].map((i) => i.value);
  const s = settings();
  pick = {
    ...pick,
    chapters,
    exam: s.exam,
    mix: s.mix,
    school: $("ppSchool").value.trim(),
    section: $("ppSection").value.trim(),
    date: $("ppDate").value,
    nums: { mcq: s.mcq, mcqMarks: s.mcqMarks, short: s.short, shortMarks: s.shortMarks, minutes: s.minutes },
  };
  localStorage.setItem(SAVE_KEY, JSON.stringify(pick));
  const setName = String.fromCharCode(65 + (pick.set % 26));
  $("ppSetLetter").textContent = setName;
  if (!chapters.length) {
    $("ppPaper").innerHTML = '<p class="tc-empty">Tick at least one chapter.</p>';
    $("ppKey").innerHTML = "";
    $("ppNotes").innerHTML = "";
    return;
  }
  const bank = bankOf(pack, chapters);
  const mix = (MIXES.find((m) => m.key === s.mix) || MIXES[0]).share;
  const seed = seedOf([meta.file, chapters.join(","), s.mix, s.mcq, s.short, setName].join("|"));
  const paper = makePaper(bank, { ...s, mix, seed });
  const exam = EXAM_TYPES.find((t) => t.key === s.exam) || EXAM_TYPES[0];
  const chapterNames = pack.chapters.filter((c) => chapters.includes(c.id)).map((c) => c.title);
  $("ppNotes").innerHTML = paper.notes.map((n) => `<li>${esc(n)}</li>`).join("");

  const head = `
    <header class="pp-head">
      <p class="pp-school">${esc(pick.school || "School name")}</p>
      <h1>${esc(exam.label)} · ${esc(pack.subjectName)}</h1>
      <div class="pp-meta">
        <span>${esc(levelName(pack.board, pack.level))}${pick.section ? " · " + esc(pick.section) : ""}</span>
        <span>Set ${setName}</span>
        <span>${pick.date ? esc(new Date(pick.date + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })) : ""}</span>
      </div>
      <div class="pp-meta"><span>Time: ${s.minutes} minutes</span><span>Maximum marks: ${paper.total}</span></div>
      <p class="pp-chs">Chapters: ${chapterNames.map(esc).join(", ")}</p>
      <p class="pp-student"><span>Name:</span><span>Roll no:</span></p>
    </header>`;
  let no = 0;
  const mcqHtml = paper.mcq.length
    ? `<section class="pp-sec"><h2>Section A · Multiple choice <small>${paper.mcq.length} × ${s.mcqMarks} = ${
        paper.mcq.length * s.mcqMarks
      } marks</small></h2>
      <p class="pp-ins">Choose the correct answer and write its letter.</p>
      <ol class="pp-qs">${paper.mcq
        .map(
          (q) => `<li value="${++no}"><span class="pp-q">${esc(q.q)}</span><span class="pp-m">[${s.mcqMarks}]</span>
            <ol class="pp-opts" type="a">${q.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ol></li>`,
        )
        .join("")}</ol></section>`
    : "";
  const shortHtml = paper.short.length
    ? `<section class="pp-sec"><h2>Section ${paper.mcq.length ? "B" : "A"} · Short answer <small>${paper.short.length} × ${
        s.shortMarks
      } = ${paper.short.length * s.shortMarks} marks</small></h2>
      <p class="pp-ins">Answer in a few sentences. Show working where needed.</p>
      <ol class="pp-qs">${paper.short
        .map(
          (q) =>
            `<li value="${++no}"><span class="pp-q">${esc(q.q)}</span><span class="pp-m">[${s.shortMarks}]</span></li>`,
        )
        .join("")}</ol></section>`
    : "";
  $("ppPaper").innerHTML = `${head}
    <p class="pp-ins pp-general">All questions are compulsory. Marks are shown in brackets.</p>
    ${mcqHtml}${shortHtml}
    <p class="pp-end">*** End of paper ***</p>
    <p class="pp-copy">${esc(pack.copyright || "")}</p>`;

  no = 0;
  $("ppKey").innerHTML = `<header class="pp-head"><p class="pp-school">${esc(pick.school || "School name")}</p>
      <h1>Answer key · ${esc(exam.label)} · ${esc(pack.subjectName)}</h1>
      <div class="pp-meta"><span>${esc(levelName(pack.board, pack.level))}</span><span>Set ${setName}</span><span>For the teacher</span></div></header>
    ${
      paper.mcq.length
        ? `<h2>Multiple choice</h2><ol class="pp-key-mcq">${paper.mcq
            .map(
              (q) =>
                `<li value="${++no}"><b>(${LETTERS[q.answer].toLowerCase()})</b> ${esc(q.options[q.answer])} <small>· ${esc(q.level)} · Ch ${q.chapterNo}</small>${
                  q.why ? `<br /><span class="pp-why">${esc(q.why)}</span>` : ""
                }</li>`,
            )
            .join("")}</ol>`
        : ""
    }
    ${
      paper.short.length
        ? `<h2>Short answer</h2><ol class="pp-key-short">${paper.short
            .map((q) => `<li value="${++no}">${esc(q.answer)} <small>· Ch ${q.chapterNo}</small></li>`)
            .join("")}</ol>`
        : ""
    }`;
}

// ── events ──
$("ppBoard").addEventListener("change", (e) => {
  pick.board = e.target.value;
  pick.chapters = [];
  drawPickers();
});
$("ppLevel").addEventListener("change", (e) => {
  pick.level = e.target.value;
  pick.chapters = [];
  drawPickers();
});
$("ppSubject").addEventListener("change", (e) => {
  pick.subject = e.target.value;
  pick.chapters = [];
  drawPickers();
});
$("ppExam").addEventListener("change", () => {
  applyExam();
  draw();
});
$("ppAll").addEventListener("click", () => {
  $("ppChapters")
    .querySelectorAll("input:not([disabled])")
    .forEach((i) => (i.checked = true));
  draw();
});
$("ppForm").addEventListener("input", (e) => {
  if (e.target.matches("select")) return;
  draw();
});
$("ppMix").addEventListener("change", draw);
$("ppNewSet").addEventListener("click", () => {
  pick.set = (pick.set + 1) % 26;
  draw();
});
$("ppPrint").addEventListener("click", () => {
  document.body.classList.remove("pp-print-key");
  print();
});
$("ppPrintKey").addEventListener("click", () => {
  document.body.classList.add("pp-print-key");
  print();
  setTimeout(() => document.body.classList.remove("pp-print-key"), 500);
});

start();
