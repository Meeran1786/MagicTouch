// The parent page (server/parent-api.js): a parent types the parent code from the school's letter and
// sees their own child's week, homework, chapters taught in class, levels, test marks and the
// teacher's note, in English, Hindi, Telugu or Urdu. They can answer the letter's question here too.
// A phone can follow a few children (one sign-in each, kept on this phone only).
import { levelLabel } from "/shared/levels.js";
import { MASTERY_LEVELS, boardLevelName } from "/shared/curriculum-schema.js";
import { normalCode, parentCodeOk, showCode } from "/shared/roster.js";
import { PARENT } from "/shared/parent.js";
import { weekDays } from "/shared/schedule.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { ScreenText } from "/shared/screen-text.js";
import { PARENT_TEXT } from "./parent-text.js";
import { showBranding } from "/shared/branding.js";

const KIDS = "mtParentKids";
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
const SCREENS = ["paCode", "paChild"];
const show = (id) => {
  SCREENS.forEach((s) => $(s).classList.toggle("hidden", s !== id));
  $("paLoading").classList.add("hidden");
  window.scrollTo(0, 0);
};
const classLabel = (board, l) => boardLevelName(board, l) || levelLabel(l);

let kids = [];
let current = 0;
let data = null;
let packs = new Map(); // "<board>.<file>" → { name, chapters: Map(id → title), order: [id] }
try {
  kids = (JSON.parse(localStorage.getItem(KIDS) || "[]") || []).filter((k) => /^[a-f0-9]{64}$/.test(k.token));
} catch {
  kids = [];
}
const saveKids = () => localStorage.setItem(KIDS, JSON.stringify(kids.slice(0, PARENT.childrenMax)));

// ── language: the page's own words, through the shared screen-text layer ──
MagicAudio.setTranslations(PARENT_TEXT);
const lang = () => MagicAudio.voiceLang();
function drawLangs() {
  const on = MagicAudio.languages(); // only the languages the school has turned on
  document.querySelectorAll("#paLangs button").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.lang === lang()));
    b.style.display = on.includes(b.dataset.lang) ? "" : "none";
  });
  $("paLangs").style.display = on.length < 2 ? "none" : "";
  document.documentElement.lang = lang().slice(0, 2);
}
$("paLangs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-lang]");
  if (!b) return;
  MagicAudio.setVoiceLang(b.dataset.lang);
});
MagicAudio.onLanguages(drawLangs);
MagicAudio.onVoiceLang(() => {
  drawLangs();
  if (data) drawChild(); // dates are written in the chosen language
});
const dateText = (day, opts = { weekday: "short", day: "numeric", month: "short" }) => {
  try {
    return new Date(day + (day.length === 10 ? "T12:00:00" : "")).toLocaleDateString(lang(), opts);
  } catch {
    return day;
  }
};

async function api(path, body, token) {
  const r = await fetch(BASE + path, {
    cache: "no-cache",
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: "Parent " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(out.error || "The school server did not answer. Try again in a little while.");
    e.status = r.status;
    throw e;
  }
  return out;
}

async function loadIndex() {
  try {
    const idx = await (await fetch("/curriculum/index.json", { cache: "no-cache" })).json();
    for (const p of idx.packs || []) {
      const key = `${p.board}.${p.file
        .split("/")
        .pop()
        .replace(/\.json$/, "")}`;
      packs.set(key, {
        name: p.subjectName || p.subject,
        chapters: new Map((p.chapters || []).map((c) => [c.id, c.title])),
        order: (p.chapters || []).map((c) => c.id),
      });
    }
  } catch {
    packs = new Map();
  }
}
const packName = (k) => (packs.get(k) || {}).name || k.split(".").pop();
// a chapter id ("electricity"), or its number in the book ("12") as the wall's lesson screens record it
const chapterTitle = (k, ch) => {
  const p = packs.get(k) || {};
  const id = /^\d+$/.test(ch) && p.order ? p.order[+ch - 1] || ch : ch;
  return (p.chapters || new Map()).get(id) || String(id).replace(/-/g, " ");
};

// ── the parent code ──
function askCode() {
  $("paCodeIn").value = "";
  $("paCodeMsg").textContent = "";
  $("paCodeBack").classList.toggle("hidden", !kids.length);
  show("paCode");
  $("paCodeIn").focus();
}
$("paCodeIn").addEventListener("input", (e) => {
  const c = normalCode(e.target.value).slice(0, 10);
  e.target.value = c.length > 5 ? showCode(c) : c;
});
$("paCodeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = normalCode($("paCodeIn").value);
  const msg = $("paCodeMsg");
  if (!parentCodeOk(code)) {
    msg.textContent = "A parent code has 10 letters and numbers. Check the letter and try again.";
    return;
  }
  msg.textContent = "Opening…";
  try {
    const r = await api("/api/parent/login", { code });
    kids = kids.filter((k) => k.name !== r.child.name || k.cls !== r.child.section.name);
    kids.push({ token: r.token, name: r.child.name, cls: r.child.section.name });
    kids = kids.slice(-PARENT.childrenMax);
    saveKids();
    current = kids.length - 1;
    await openChild();
  } catch (err) {
    msg.textContent = err.message;
  }
});
$("paCodeBack").addEventListener("click", () => openChild());

// ── one child ──
async function openChild() {
  if (!kids.length) return askCode();
  current = Math.min(current, kids.length - 1);
  try {
    data = await api("/api/parent/child", null, kids[current].token);
  } catch (err) {
    if (err.status === 401) {
      // a new letter replaced the code, or the school removed the child: forget this sign-in
      kids.splice(current, 1);
      saveKids();
      current = 0;
      if (!kids.length) {
        askCode();
        $("paCodeMsg").textContent = "Your sign-in has ended. Type the code from the newest letter.";
        return;
      }
      return openChild();
    }
    $("paLoading").textContent = err.message;
    $("paLoading").classList.remove("hidden");
    return;
  }
  kids[current].name = data.child.name;
  saveKids();
  drawChild();
  show("paChild");
}

function drawKids() {
  const box = $("paKids");
  box.classList.toggle("hidden", kids.length < 2);
  box.innerHTML = kids
    .map(
      (k, i) =>
        `<button type="button" role="tab" data-i="${i}" aria-selected="${i === current}" data-no-translate>${esc(k.name)}</button>`,
    )
    .join("");
}
$("paKids").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-i]");
  if (!b || Number(b.dataset.i) === current) return;
  current = Number(b.dataset.i);
  openChild();
});

function drawChild() {
  const { child, school, consent, progress } = data;
  drawKids();
  $("paName").textContent = child.name;
  $("paClass").innerHTML = [
    `<span>${esc(classLabel(child.section.board, child.section.level))}</span>`,
    `<span>${esc("Section")}</span> <span data-no-translate>${esc(child.section.name)}</span>`,
    child.roll ? `<span>${esc("Roll")}</span> <span data-no-translate>${esc(child.roll)}</span>` : "",
    school ? `<span data-no-translate>${esc(school)}</span>` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const given = consent.status === "given";
  $("paConsent").classList.toggle("hidden", given);
  $("paProgress").classList.toggle("hidden", !given);
  if (!given) {
    const said = $("paSaid");
    said.classList.toggle("hidden", consent.status === "pending");
    said.innerHTML =
      consent.status === "pending"
        ? ""
        : `<strong>${esc(consent.status === "withdrawn" ? "You stopped it on" : "You said no on")}</strong> ${esc(dateText(consent.at, { day: "numeric", month: "long", year: "numeric" }))}. <span>${esc("Nothing about your child's practice is kept.")}</span>`;
    if (consent.by && !$("paBy").value) $("paBy").value = consent.by;
    if (consent.relation) $("paRel").value = consent.relation;
    return;
  }
  drawProgress(progress);
}

function drawProgress(p) {
  // the teacher's note
  $("paNote").classList.toggle("hidden", !p.note);
  if (p.note) {
    $("paNoteText").textContent = p.note.text;
    $("paNoteAt").textContent = dateText(p.note.at, { day: "numeric", month: "long" });
  }

  // this week
  $("paSets").textContent = p.week.sets;
  $("paMins").textContent = p.week.minutes;
  $("paDays").textContent = p.week.days.length;
  $("paWeek").innerHTML = weekDays(p.week.start)
    .map((d) => {
      const done = p.week.days.includes(d);
      const cls = done ? "done" : d > p.today ? "later" : "";
      return `<span class="${cls}" title="${esc(done ? "Practised" : "No practice")}"><b>${esc(dateText(d, { weekday: "narrow" }))}</b><i aria-hidden="true">${done ? "✓" : ""}</i></span>`;
    })
    .join("");
  $("paLast").textContent = `Last week: ${p.week.lastSets} sets`;
  // streak and house points (phase 7)
  const bits = [];
  if (p.streak && p.streak.weeks) bits.push(`<span>${esc(`🔥 ${p.streak.weeks}-week streak`)}</span>`);
  if (p.house)
    bits.push(
      `<span>${esc(p.house.mascot)} <b>${esc(p.house.name)}</b></span>`,
      `<span>${esc(`${p.points} points this week`)}</span>`,
    );
  $("paRewards").classList.toggle("hidden", !bits.length);
  $("paRewards").innerHTML = bits.join("");

  // homework
  $("paHomework").innerHTML = p.homework.length
    ? p.homework
        .map((h) => {
          const s = h.status;
          const [cls, label] = s.done
            ? [s.late ? "late" : "done", s.late ? "Done late" : "Done"]
            : s.overdue
              ? ["overdue", "Not done"]
              : ["open", `${s.sets} of ${s.need} sets`];
          return `<li><div><strong data-no-translate>${esc(chapterTitle(h.pack, h.chapter))}</strong>
            <small><span>${esc(packName(h.pack))}</span> · <span>${esc("Due")}</span> <span>${esc(dateText(h.due))}</span></small>
            ${h.note ? `<small class="pa-hw-note" data-no-translate>${esc(h.note)}</small>` : ""}</div>
            <span class="pa-chip ${cls}">${esc(label)}</span></li>`;
        })
        .join("")
    : `<li class="pa-empty">${esc("No homework in the last two weeks.")}</li>`;

  // taught in class
  $("paTaught").innerHTML = p.inClass.length
    ? p.inClass
        .map(
          (x) => `<li><div><strong data-no-translate>${esc(chapterTitle(x.pack, x.chapter))}</strong>
            <small>${esc(packName(x.pack))}</small></div><span class="pa-day">${esc(dateText(x.day))}</span></li>`,
        )
        .join("")
    : `<li class="pa-empty">${esc("Nothing shown on the class wall this week yet.")}</li>`;

  // levels per subject: only chapters practised, in book order
  const subjects = Object.entries(p.subjects);
  $("paSubjects").innerHTML = subjects.length
    ? subjects
        .sort((a, b) => packName(a[0]).localeCompare(packName(b[0])))
        .map(([pk, chs]) => {
          const order = (packs.get(pk) || {}).order || Object.keys(chs);
          const ids = Object.keys(chs).sort((a, b) => order.indexOf(a) - order.indexOf(b));
          const total = order.length;
          return `<section class="pa-subject"><h3>${esc(packName(pk))}</h3>
            <ul>${ids
              .map((ch) => {
                const lv = MASTERY_LEVELS[chs[ch].level] || MASTERY_LEVELS[0];
                return `<li><span data-no-translate>${esc(chapterTitle(pk, ch))}</span>
                  <span class="pa-level lv-${esc(lv.key)}"><i style="--n:${chs[ch].level}"></i><b>${esc(lv.label)}</b></span></li>`;
              })
              .join("")}</ul>
            ${total > ids.length ? `<p class="pa-small">${esc(`${total - ids.length} chapters not practised yet`)}</p>` : ""}</section>`;
        })
        .join("")
    : `<p class="pa-empty">${esc("No practice yet. Levels appear here after the first practice set.")}</p>`;

  // test marks
  $("paTests").innerHTML = p.tests.length
    ? p.tests
        .map((t) => {
          const absent = t.mark === "AB";
          return `<li class="pa-test"><div><strong data-no-translate>${esc(t.name)}</strong><small>${esc(dateText(t.date))}</small></div>
            <div class="pa-mark">${
              absent
                ? `<span class="pa-chip overdue">${esc("Absent")}</span>`
                : `<strong>${esc(t.mark)} / ${esc(t.max)}</strong> <span>${esc(t.percent)}%</span>`
            }
            ${t.classPercent === null ? "" : `<small>${esc(`Class average ${t.classPercent}%`)}</small>`}</div>
            ${
              absent || t.classPercent === null
                ? ""
                : `<div class="pa-bars" aria-hidden="true"><i class="me" style="--w:${t.percent / 100}"></i><i class="avg" style="--w:${t.classPercent / 100}"></i></div>`
            }</li>`;
        })
        .join("")
    : `<li class="pa-empty">${esc("No test marks yet.")}</li>`;

  // latest practice
  $("paRecent").innerHTML = p.recent.length
    ? p.recent
        .map(
          (r) => `<li><div><strong data-no-translate>${esc(chapterTitle(r.pack, r.chapter))}</strong>
            <small><span>${esc(r.where === "wall" ? "On the class wall" : "In MagicTutor")}</span> · <span>${esc(dateText(r.day))}</span></small></div>
            <span class="pa-chip ${r.score / r.total >= 0.8 ? "done" : "open"}">${esc(`${r.score} of ${r.total} right`)}</span></li>`,
        )
        .join("")
    : `<li class="pa-empty">${esc("No practice yet.")}</li>`;
}

// ── the letter's question ──
$("paConsentForm").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-answer]");
  if (!b) return;
  await answer(b.dataset.answer, "paConsentMsg");
});
async function answer(status, msgId) {
  const msg = $(msgId);
  const by = $("paBy").value.trim() || (data.consent && data.consent.by) || "";
  if (!by) {
    msg.textContent = "Please type your name.";
    $("paBy").focus();
    return;
  }
  msg.textContent = "Saving…";
  try {
    await api("/api/parent/consent", { status, by, relation: $("paRel").value }, kids[current].token);
    msg.textContent = "";
    await openChild();
  } catch (err) {
    msg.textContent = err.message;
  }
}
$("paStop").addEventListener("click", () => {
  $("paSure").classList.remove("hidden");
  $("paStop").classList.add("hidden");
});
$("paStopNo").addEventListener("click", () => {
  $("paSure").classList.add("hidden");
  $("paStop").classList.remove("hidden");
});
$("paStopYes").addEventListener("click", async () => {
  if (data.consent.relation) $("paRel").value = data.consent.relation;
  await answer("withdrawn", "paStopMsg");
  $("paSure").classList.add("hidden");
  $("paStop").classList.remove("hidden");
});

// ── more children, sign out ──
$("paAdd").addEventListener("click", askCode);
$("paOut").addEventListener("click", async () => {
  const k = kids[current];
  try {
    await api("/api/parent/logout", {}, k.token);
  } catch {
    /* forget it here anyway */
  }
  kids.splice(current, 1);
  saveKids();
  current = 0;
  data = null;
  if (kids.length) openChild();
  else askCode();
});

drawLangs();
ScreenText.watch(document.body);
await loadIndex();
openChild();
