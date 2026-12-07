// MagicTutor: a student's own practice on a phone or a school computer (server/student-api.js).
// Sign in with the class code, your name and your PIN; pick a subject; practise a chapter in sets of 5
// with hints, Check and Skip; your level per chapter uses the same five levels as Class mastery.
import { levelLabel } from "/shared/levels.js";
import { MASTERY_LEVELS } from "/shared/curriculum-schema.js";
import { chapterPool, practiceSet, practiceResult } from "/shared/practice.js";
import { sameAnswer, upNext, levelKey, levelText, PIN_LEN } from "/shared/tutor.js";
import { REWARDS } from "/shared/rewards.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { showBranding } from "/shared/branding.js";

const KEY = "mtStudentToken";
const PREF = "mtTutorPrefs";
const $ = (id) => document.getElementById(id);
// on the MagicTouch cloud copy (home), the page lives at /s/<school>/…, and so does its API
const BASE = (/^\/s\/[a-z0-9]+(?=\/)/.exec(location.pathname) || [""])[0];
// the school's own logo and name in the top bar
showBranding({ base: BASE, logo: document.getElementById("brandLogo"), name: document.getElementById("brandName") });
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const SCREENS = ["tuCode", "tuPick", "tuPin", "tuHome", "tuPractice", "tuDone"];
const show = (id) => {
  SCREENS.forEach((s) => $(s).classList.toggle("hidden", s !== id));
  $("tuLoading").classList.add("hidden");
  window.scrollTo(0, 0);
};
const sfx = (name) => {
  try {
    MagicAudio.playSfx(name);
  } catch {
    /* sound is optional */
  }
};
const classLabel = (board, l) =>
  (board === "cbse" ? { "inter-1": "Class 11", "inter-2": "Class 12" }[l] : null) || levelLabel(l);

let token = sessionStorage.getItem(KEY) || localStorage.getItem(KEY);
let signin = { code: "", section: null, students: [], student: null, pin: "" };
let me = null;
let packs = [];
let pack = null; // index entry of the chosen subject
let packData = null;
let bank = null;
let progress = {};
let prefs = {};
let run = null; // the practice set in progress
try {
  prefs = JSON.parse(localStorage.getItem(PREF) || "{}") || {};
} catch {
  prefs = {};
}

async function api(path, body) {
  const r = await fetch(BASE + path, {
    cache: "no-cache",
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: "Student " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && token && !path.endsWith("/login")) {
    forget();
    location.reload();
  }
  if (!r.ok)
    throw new Error(
      data.error ||
        (BASE
          ? "MagicTouch did not answer. Check the internet and try again."
          : "The school server did not answer. Are you on the school Wi-Fi?"),
    );
  return data;
}
function forget() {
  token = null;
  sessionStorage.removeItem(KEY);
  localStorage.removeItem(KEY);
}

// ── sign in ──
function startSignin() {
  $("tuWho").textContent = "";
  $("tuOut").classList.add("hidden");
  const code = new URLSearchParams(location.search).get("c") || prefs.code || "";
  $("tuCodeIn").value = code;
  show("tuCode");
  $("tuCodeIn").focus();
}
async function sendCode(e) {
  e.preventDefault();
  const code = $("tuCodeIn").value.trim().toUpperCase();
  $("tuCodeMsg").textContent = "";
  try {
    const d = await api("/api/student/class", { code });
    signin = { code, section: d.section, students: d.students, student: null, pin: "" };
    prefs.code = code;
    localStorage.setItem(PREF, JSON.stringify(prefs));
    $("tuPickSub").textContent = `${classLabel(d.section.board, d.section.level)} · ${d.section.name}`;
    $("tuNames").innerHTML = d.students
      .map(
        (s) =>
          `<li><button type="button" class="tu-name" data-id="${esc(s.id)}"${s.ready ? "" : " disabled"}>
            <span>${esc(s.name)}</span><small>${s.roll ? "Roll " + esc(s.roll) : ""}${s.ready ? "" : " · ask your teacher for your card"}</small></button></li>`,
      )
      .join("");
    show("tuPick");
  } catch (err) {
    $("tuCodeMsg").textContent = err.message;
  }
}
function pickName(e) {
  const b = e.target.closest(".tu-name");
  if (!b || b.disabled) return;
  signin.student = signin.students.find((s) => s.id === b.dataset.id);
  signin.pin = "";
  $("tuPinWho").textContent = signin.student.name;
  $("tuPinMsg").textContent = "";
  drawDots();
  show("tuPin");
}
function drawDots() {
  [...$("tuDots").children].forEach((d, i) => d.classList.toggle("on", i < signin.pin.length));
}
async function padPress(e) {
  const b = e.target.closest("button");
  if (!b) return;
  sfx("tap");
  const k = b.dataset.k;
  if (k === "del") signin.pin = signin.pin.slice(0, -1);
  else if (signin.pin.length < PIN_LEN) signin.pin += k;
  drawDots();
  if (signin.pin.length < PIN_LEN) return;
  try {
    const d = await api("/api/student/login", { code: signin.code, student: signin.student.id, pin: signin.pin });
    token = d.token;
    ($("tuRemember").checked ? localStorage : sessionStorage).setItem(KEY, token);
    await startHome();
  } catch (err) {
    signin.pin = "";
    drawDots();
    $("tuPinMsg").textContent = err.message;
    sfx("wrong");
  }
}

// ── home ──
async function startHome() {
  me = await api("/api/student/me");
  $("tuWho").textContent = `${me.student.name} · ${me.section.name}`;
  $("tuOut").classList.remove("hidden");
  $("tuHomeTitle").textContent = `Hi ${me.student.name.split(" ")[0]}!`;
  const index = await fetch("/curriculum/index.json", { cache: "no-cache" }).then((r) => r.json());
  packs = index.packs.filter(
    (p) =>
      p.board === me.section.board &&
      p.level === me.section.level &&
      p.bank &&
      (me.levels === "all" || me.levels.includes(p.level)),
  );
  const planned = me.planned[0];
  const first =
    packs.find((p) => planned && keyOf(p) === planned.pack) || packs.find((p) => keyOf(p) === prefs.pack) || packs[0];
  $("tuSubjects").innerHTML = packs
    .map(
      (p) =>
        `<button type="button" role="tab" class="tu-subject" data-key="${esc(keyOf(p))}">${esc(p.subjectName)}</button>`,
    )
    .join("");
  $("tuLegend").innerHTML = MASTERY_LEVELS.map(
    (l, i) => `<span class="tu-lv ${l.key}"><i></i>${esc(levelText(i))}</span>`,
  ).join("");
  drawWeek();
  drawHomework();
  if (!packs.length) {
    $("tuChapters").innerHTML = `<li class="tu-empty">No subjects for your class yet.</li>`;
    return show("tuHome");
  }
  await choosePack(first);
}
const keyOf = (p) =>
  `${p.board}.${p.file
    .split("/")
    .pop()
    .replace(/\.json$/, "")}`;
async function drawWeek() {
  try {
    const w = await api("/api/student/week");
    const mins = Math.round(w.seconds / 60);
    $("tuWeek").textContent = w.sets
      ? `This week: ${w.sets} ${w.sets === 1 ? "set" : "sets"}, ${mins} ${mins === 1 ? "minute" : "minutes"}, on ${w.days.length} ${w.days.length === 1 ? "day" : "days"}.`
      : "No practice yet this week. Five questions is all it takes.";
    drawRewards(w);
  } catch {
    $("tuWeek").textContent = "";
  }
}
// streak and house points (phase 7)
function rewardsLine(r) {
  const parts = [];
  if (r.streak)
    parts.push(
      r.streak.weeks
        ? `🔥 ${r.streak.weeks}-week streak${r.streak.need ? ` · ${r.streak.need} more ${r.streak.need === 1 ? "set" : "sets"} this week keeps it` : ""}`
        : r.streak.need
          ? `Practise ${r.streak.need} more ${r.streak.need === 1 ? "set" : "sets"} this week to start a streak`
          : "",
    );
  if (r.house) parts.push(`${r.house.mascot} ${r.house.name}: you earned ${r.weekPoints ?? r.points} points this week`);
  return parts.filter(Boolean);
}
function drawRewards(w) {
  const lines = rewardsLine(w);
  $("tuRewards").classList.toggle("hidden", !lines.length);
  $("tuRewards").innerHTML = lines.map((l) => `<span>${esc(l)}</span>`).join("");
}
async function drawHomework() {
  let list = [];
  try {
    list = (await api("/api/student/homework")).homework;
  } catch {
    list = [];
  }
  const open = list.filter((h) => !h.status.done);
  $("tuHomework").classList.toggle("hidden", !list.length);
  if (!list.length) return;
  const index = await fetch("/curriculum/index.json", { cache: "force-cache" }).then((r) => r.json());
  const title = (h) => {
    const p = index.packs.find((x) => keyOf(x) === h.pack);
    const c = p && p.chapters.find((x) => x.id === h.chapter);
    return { chapter: c ? c.title : h.chapter, subject: p ? p.subjectName : "" };
  };
  const due = (d) =>
    new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  $("tuHomework").innerHTML =
    `<h2>Homework${open.length ? ` <span class="tu-count">${open.length}</span>` : ""}</h2><ul>` +
    list
      .map((h) => {
        const t = title(h);
        const s = h.status;
        return `<li class="${s.done ? "done" : s.overdue ? "late" : ""}"><div><strong>${esc(t.chapter)}</strong>
          <small>${esc(t.subject)} · due ${esc(due(h.due))} · ${Math.min(s.sets, s.need)} of ${s.need} ${s.need === 1 ? "set" : "sets"}${h.note ? " · " + esc(h.note) : ""}</small></div>
          ${s.done ? '<span class="tu-done">Done ✓</span>' : `<button type="button" class="tu-btn tu-primary" data-hw-pack="${esc(h.pack)}" data-hw-ch="${esc(h.chapter)}">Practise</button>`}</li>`;
      })
      .join("") +
    "</ul>";
}

async function choosePack(p) {
  pack = p;
  prefs.pack = keyOf(p);
  localStorage.setItem(PREF, JSON.stringify(prefs));
  [...$("tuSubjects").children].forEach((b) => b.setAttribute("aria-selected", String(b.dataset.key === keyOf(p))));
  $("tuChapters").innerHTML = `<li class="tu-empty">Loading…</li>`;
  show("tuHome");
  const [pd, bk, pr] = await Promise.all([
    fetch(p.file, { cache: "no-cache" }).then((r) => r.json()),
    fetch(p.bank, { cache: "no-cache" }).then((r) => r.json()),
    api(`/api/student/progress?pack=${encodeURIComponent(keyOf(p))}`),
  ]);
  packData = pd;
  bank = bk;
  progress = pr.chapters;
  drawChapters();
}
function drawChapters() {
  const levels = Object.fromEntries(Object.entries(progress).map(([k, v]) => [k, v.level]));
  const planned = me.planned.filter((x) => x.pack === keyOf(pack)).map((x) => x.chapter);
  const next = upNext(packData.chapters, levels, planned);
  const nextCh = packData.chapters.find((c) => c.id === next);
  $("tuNext").classList.toggle("hidden", !nextCh);
  if (nextCh)
    $("tuNext").innerHTML = `<div><span class="tu-tag">Up next</span><strong>${esc(nextCh.title)}</strong>
      <small>${planned.includes(next) ? "Your class is learning this chapter this week." : "Keep going from where you are."}</small></div>
      <button type="button" class="tu-btn tu-primary" data-ch="${esc(next)}">Practise</button>`;
  $("tuChapters").innerHTML = packData.chapters
    .map((c, i) => {
      const lv = levels[c.id] || 0;
      const n = (progress[c.id] && progress[c.id].results.length) || 0;
      const testable = lv >= REWARDS.testFromLevel && chapterPool(packData, bank, c.id).length >= REWARDS.testMin;
      return `<li class="${testable ? "tu-has-test" : ""}"><button type="button" class="tu-chapter" data-ch="${esc(c.id)}">
        <span class="tu-num">${i + 1}</span>
        <span class="tu-ctitle">${esc(c.title)}${planned.includes(c.id) ? ' <em class="tu-week">this week</em>' : ""}</span>
        <span class="tu-lv ${levelKey(lv)}"><i></i>${esc(levelText(lv))}</span>
        <span class="tu-bar5">${[1, 2, 3, 4].map((k) => `<b class="${lv >= k ? "on" : ""}"></b>`).join("")}</span>
        <small>${n ? n + (n === 1 ? " set" : " sets") : ""}</small></button>${
          testable
            ? `<button type="button" class="tu-btn tu-line tu-test-btn" data-test="${esc(c.id)}" aria-label="Chapter test: ${esc(c.title)}">Test</button>`
            : ""
        }</li>`;
    })
    .join("");
}

// ── practice ──
function startPractice(chapterId, test = false) {
  const ch = packData.chapters.find((c) => c.id === chapterId);
  const pool = chapterPool(packData, bank, chapterId);
  if (pool.length < 3 || (test && pool.length < REWARDS.testMin)) return;
  const lastKey = `mtTutorLast:${keyOf(pack)}.${chapterId}`;
  let avoid = [];
  try {
    avoid = JSON.parse(sessionStorage.getItem(lastKey) || "[]");
  } catch {
    avoid = [];
  }
  const size = test ? Math.min(REWARDS.testSize, pool.length) : undefined;
  const set = practiceSet(pool, { seed: Date.now() % 100000, avoid: test ? [] : avoid, board: pack.board, size });
  sessionStorage.setItem(lastKey, JSON.stringify(set.map((q) => q.key)));
  run = { ch, set, i: 0, answers: [], started: Date.now(), hintsUsed: 0, test };
  $("tuPChap").textContent = test ? `Chapter test · ${ch.title}` : ch.title;
  $("tuHint").classList.toggle("hidden", test);
  show("tuPractice");
  drawQuestion();
}
function drawQuestion() {
  const q = run.set[run.i];
  run.q = { tries: 0, hints: 0, chosen: null, done: false, removed: [] };
  $("tuProgress").innerHTML = run.set
    .map((_, i) => {
      const a = run.answers[i];
      return `<i class="${a ? (a.right ? "right" : "wrong") : i === run.i ? "now" : ""}"></i>`;
    })
    .join("");
  $("tuQLevel").textContent = run.test
    ? `Question ${run.i + 1} of ${run.set.length} · one try, no hints`
    : `Question ${run.i + 1} of ${run.set.length} · ${q.level === "hard" ? "Challenge" : q.level === "easy" ? "Warm-up" : "Practice"}`;
  $("tuQTitle").textContent = q.q;
  $("tuHints").innerHTML = "";
  $("tuFeedback").textContent = "";
  $("tuFeedback").className = "tu-feedback";
  $("tuHint").disabled = false;
  $("tuSkip").disabled = false;
  $("tuCheck").textContent = "Check";
  if (q.kind === "say") {
    $("tuOptions").innerHTML = "";
    $("tuSay").classList.remove("hidden");
    $("tuSayIn").value = "";
    $("tuSayIn").disabled = false;
    $("tuCheck").disabled = true;
    $("tuSayIn").focus();
  } else {
    $("tuSay").classList.add("hidden");
    $("tuOptions").innerHTML = q.options
      .map(
        (o, i) =>
          `<button type="button" class="tu-opt" data-i="${i}"><span>${String.fromCharCode(65 + i)}</span>${esc(o)}</button>`,
      )
      .join("");
    $("tuCheck").disabled = true;
  }
}
function chooseOption(e) {
  const b = e.target.closest(".tu-opt");
  if (!b || run.q.done || b.disabled) return;
  sfx("tap");
  run.q.chosen = Number(b.dataset.i);
  [...$("tuOptions").children].forEach((x) => x.classList.toggle("chosen", x === b));
  $("tuCheck").disabled = false;
}
function showHint() {
  const q = run.set[run.i];
  if (run.q.done || run.q.hints >= q.hints.length) return;
  const h = q.hints[run.q.hints++];
  run.hintsUsed++;
  if (typeof h === "string") $("tuHints").insertAdjacentHTML("beforeend", `<li>${esc(h)}</li>`);
  else if (h && h.remove) {
    h.remove.forEach((i) => {
      const b = $("tuOptions").children[i];
      b.disabled = true;
      b.classList.add("out");
      b.classList.remove("chosen");
      if (run.q.chosen === i) run.q.chosen = null;
    });
    $("tuHints").insertAdjacentHTML("beforeend", "<li>Two wrong answers are gone.</li>");
    $("tuCheck").disabled = run.q.chosen === null;
  }
  if (run.q.hints >= q.hints.length) $("tuHint").disabled = true;
}
function check() {
  const q = run.set[run.i];
  if (run.q.done) return nextQuestion();
  const right =
    q.kind === "say" ? sameAnswer($("tuSayIn").value, q.say) : run.q.chosen !== null && run.q.chosen === q.answer;
  run.q.tries++;
  if (right) {
    sfx("success");
    finishQuestion(run.q.tries === 1, "Yes! That's right.");
  } else if (run.q.tries === 1 && !run.test) {
    sfx("wrong");
    $("tuFeedback").textContent = "Not quite. Try again, or take a hint.";
    $("tuFeedback").className = "tu-feedback bad";
    if (q.kind !== "say") {
      const b = $("tuOptions").children[run.q.chosen];
      b.disabled = true;
      b.classList.add("out");
      b.classList.remove("chosen");
      run.q.chosen = null;
      $("tuCheck").disabled = true;
    }
  } else {
    sfx("wrong");
    finishQuestion(false, "Here is the answer.");
  }
}
function finishQuestion(right, text) {
  const q = run.set[run.i];
  run.q.done = true;
  run.answers[run.i] = { right, hints: run.q.hints };
  const answer = q.kind === "say" ? q.say : q.options[q.answer];
  $("tuFeedback").innerHTML =
    `<strong>${esc(text)}</strong>` +
    (right && run.q.tries === 1 ? "" : `<br>Answer: <b>${esc(answer)}</b>`) +
    (q.why ? `<br><span class="tu-why">Why: ${esc(q.why)}</span>` : "");
  $("tuFeedback").className = "tu-feedback " + (right ? "good" : "shown");
  if (q.kind === "say") $("tuSayIn").disabled = true;
  else
    [...$("tuOptions").children].forEach((b, i) => {
      b.disabled = true;
      if (i === q.answer) b.classList.add("right");
    });
  $("tuHint").disabled = true;
  $("tuSkip").disabled = true;
  $("tuCheck").disabled = false;
  $("tuCheck").textContent = run.i === run.set.length - 1 ? "See my result" : "Next";
  $("tuCheck").focus();
}
function skip() {
  if (run.q.done) return;
  finishQuestion(false, "Skipped.");
}
async function nextQuestion() {
  if (run.i < run.set.length - 1) {
    run.i++;
    return drawQuestion();
  }
  const res = practiceResult(run.set, run.answers);
  const seconds = Math.min(3600, Math.round((Date.now() - run.started) / 1000));
  let out = null;
  try {
    out = await api("/api/student/practice", {
      pack: keyOf(pack),
      chapter: run.ch.id,
      ...res,
      hints: run.test ? 0 : run.hintsUsed,
      seconds,
      ...(run.test ? { test: true } : {}),
    });
  } catch (err) {
    $("tuDoneTip").textContent = err.message;
  }
  $("tuDoneTitle").textContent = run.test
    ? res.score / res.total >= 0.8
      ? "Chapter test passed!"
      : "Chapter test done"
    : res.score === res.total
      ? "Perfect!"
      : res.score >= res.total - 1
        ? "Great work!"
        : "Good practice!";
  $("tuScore").textContent = run.test
    ? `${res.score} of ${res.total} right`
    : `${res.score} of ${res.total} right first time`;
  $("tuPoints").textContent = "";
  if (out) {
    progress[run.ch.id] = { level: out.level, results: out.results };
    const up = out.level > out.before;
    $("tuLevel").innerHTML = up
      ? `Level up! <span class="tu-lv ${levelKey(out.before)}"><i></i>${esc(levelText(out.before))}</span> → <span class="tu-lv ${levelKey(out.level)}"><i></i>${esc(levelText(out.level))}</span>`
      : `Your level: <span class="tu-lv ${levelKey(out.level)}"><i></i>${esc(levelText(out.level))}</span>`;
    $("tuStar").classList.toggle("go", up);
    const won = [`+${out.points} points${out.house ? ` for ${out.house.mascot} ${out.house.name}` : ""}`];
    if (out.streak && out.streak.weeks) won.push(`🔥 ${out.streak.weeks}-week streak`);
    $("tuPoints").textContent = won.join(" · ");
    if (up) sfx("success");
    $("tuDoneTip").textContent =
      out.level === 4
        ? "You have mastered this chapter. Try another one!"
        : out.level === 3
          ? "Proficient! Get 4 of 5 again on another day to master it."
          : res.hardTotal && res.hard < res.hardTotal
            ? "Get 4 of 5 with the challenge question right, without a hint, to reach Proficient."
            : "Get 4 of 5 right to reach Proficient.";
  }
  show("tuDone");
  drawWeek();
  drawHomework();
}

// ── start ──
async function start() {
  $("tuPad").innerHTML = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"]
    .map((k) =>
      k
        ? `<button type="button" data-k="${k}" ${k === "del" ? 'aria-label="Delete"' : ""}>${k === "del" ? "⌫" : k}</button>`
        : "<span></span>",
    )
    .join("");
  $("tuCodeForm").addEventListener("submit", sendCode);
  $("tuNames").addEventListener("click", pickName);
  $("tuPickBack").addEventListener("click", startSignin);
  $("tuPinBack").addEventListener("click", () => show("tuPick"));
  $("tuPad").addEventListener("click", padPress);
  $("tuOut").addEventListener("click", async () => {
    await api("/api/student/logout", {}).catch(() => {});
    forget();
    startSignin();
  });
  $("tuSubjects").addEventListener("click", (e) => {
    const b = e.target.closest(".tu-subject");
    if (b) choosePack(packs.find((p) => keyOf(p) === b.dataset.key));
  });
  const goChapter = (e) => {
    const b = e.target.closest("[data-ch]");
    const t = e.target.closest("[data-test]");
    if (t) return startPractice(t.dataset.test, true);
    if (b) startPractice(b.dataset.ch);
  };
  $("tuChapters").addEventListener("click", goChapter);
  $("tuNext").addEventListener("click", goChapter);
  $("tuHomework").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-hw-pack]");
    if (!b) return;
    const p = packs.find((x) => keyOf(x) === b.dataset.hwPack);
    if (!p) return;
    if (!pack || keyOf(pack) !== keyOf(p)) await choosePack(p);
    startPractice(b.dataset.hwCh);
  });
  $("tuOptions").addEventListener("click", chooseOption);
  $("tuSayIn").addEventListener("input", () => ($("tuCheck").disabled = !$("tuSayIn").value.trim()));
  $("tuSay").addEventListener("submit", (e) => {
    e.preventDefault();
    if ($("tuSayIn").value.trim()) check();
  });
  $("tuCheck").addEventListener("click", check);
  $("tuHint").addEventListener("click", showHint);
  $("tuSkip").addEventListener("click", skip);
  $("tuQuit").addEventListener("click", () => {
    drawChapters();
    show("tuHome");
  });
  $("tuAgain").addEventListener("click", () => startPractice(run.ch.id));
  $("tuBack").addEventListener("click", () => {
    drawChapters();
    show("tuHome");
  });
  if (!token) return startSignin();
  try {
    await startHome();
  } catch {
    forget();
    startSignin();
  }
}

start();
