// MagicTeacher worksheets and exit tickets: a printable page for one period plan, opened from the plan
// page as /teacher/worksheet.html?l=<board>.<pack>.<chapter>.<period>[&k=exit]. The questions come
// from the plan's homework and the chapter's question bank (shared/worksheet.js). Print / PDF uses the
// browser's print; an exit ticket prints four identical slips on one A4 page.
import { parseLessonRef } from "/shared/curriculum-schema.js";
import { buildWorksheet, buildExitTicket } from "/shared/worksheet.js";
import { loadBankWithOwn } from "/shared/own-questions.js";
import { WS_LANGS, wsText } from "/shared/worksheet-text.js";
import { MagicAudio } from "/shared/audio-engine.js";

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const LETTERS = "ABCDEFGH";
const PREFS = "mtPaperPrefs"; // shared with the question paper maker (school name)

const params = new URLSearchParams(location.search);
const ref = parseLessonRef(params.get("l"));
const st = { kind: params.get("k") === "exit" ? "exit" : "worksheet", key: false, seed: 1, school: "", lang: "en-IN" };
let pack = null;
let bank = null;

try {
  const saved = JSON.parse(localStorage.getItem(PREFS) || "{}") || {};
  st.school = saved.school || "";
  st.lang = WS_LANGS[saved.wsLang] ? saved.wsLang : "en-IN";
} catch {
  st.school = "";
}

main().catch((e) => fail(e.message));

// a line of the sheet in English with the chosen language beside it (Urdu right to left)
function bi(en) {
  const t = wsText(en, st.lang);
  if (!t) return esc(en);
  const ur = st.lang === "ur-IN";
  return `${esc(en)} <span class="ws-tr" lang="${st.lang.slice(0, 2)}"${ur ? ' dir="rtl"' : ""}>${esc(t)}</span>`;
}
function savePref(k, v) {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS) || "{}") || {};
    p[k] = v;
    localStorage.setItem(PREFS, JSON.stringify(p));
  } catch {
    /* private mode: not kept */
  }
}

function fail(text) {
  $("wsSheet").innerHTML = `<p class="tc-empty">This worksheet could not open: ${esc(text)}</p>`;
}

async function main() {
  if (!ref) return fail("the lesson address is missing or not valid.");
  const r = await fetch(ref.file);
  if (!r.ok) return fail("there is no curriculum pack at " + ref.file + ".");
  pack = await r.json();
  const chapter = pack.chapters[ref.chapter - 1];
  if (!chapter || !chapter.topics[ref.topic - 1]) return fail("this chapter has no period plan " + ref.topic + " yet.");
  bank = await loadBankWithOwn(pack, `${ref.board}.${ref.pack}`, localStorage.getItem("wallAuthToken"));
  st.seed = (Date.now() % 100000) + 1;
  $("wsSchool").value = st.school;
  const langsOn = MagicAudio.languages(); // only the languages the school has turned on
  if (!langsOn.includes(st.lang)) st.lang = "en-IN";
  $("wsLang").innerHTML = Object.entries(WS_LANGS)
    .filter(([k]) => langsOn.includes(k))
    .map(
      ([k, v]) =>
        `<option value="${k}"${k === st.lang ? " selected" : ""}>${k === "en-IN" ? esc(v) : "English + " + esc(v)}</option>`,
    )
    .join("");
  $("wsLang").addEventListener("change", (e) => {
    st.lang = e.target.value;
    savePref("wsLang", st.lang);
    draw();
  });
  $("wsBack").href = "/teacher/";
  document.querySelectorAll("[data-kind]").forEach((b) =>
    b.addEventListener("click", () => {
      st.kind = b.dataset.kind;
      draw();
    }),
  );
  $("wsKey").addEventListener("change", (e) => {
    st.key = e.target.checked;
    draw();
  });
  $("wsNew").addEventListener("click", () => {
    st.seed += 7919;
    draw();
  });
  $("wsSchool").addEventListener("input", (e) => {
    st.school = e.target.value;
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) || "{}") || {};
      p.school = st.school;
      localStorage.setItem(PREFS, JSON.stringify(p));
    } catch {
      /* private mode: not kept */
    }
    draw();
  });
  $("wsPrint").addEventListener("click", () => print());
  draw();
}

function header(title) {
  const chapter = pack.chapters[ref.chapter - 1];
  return `<header class="pp-head">
      ${st.school.trim() ? `<p class="pp-school">${esc(st.school.trim())}</p>` : ""}
      <h1>${title}</h1>
      <div class="pp-meta"><span>${bi(pack.subjectName)}</span><span>${esc(chapter.title)}</span><span>${bi("Date:")} ________</span></div>
    </header>
    <div class="pp-student"><span>${bi("Name:")}</span><span>${bi("Roll no:")}</span></div>`;
}
const ans = (text) => (st.key ? `<p class="pp-ans"><span>${bi("Answer:")}</span> ${esc(text)}</p>` : "");
const lines = (n) => `<div class="ws-lines">${"<span></span>".repeat(n)}</div>`;

function worksheetHtml() {
  const w = buildWorksheet(pack, bank, ref.chapter - 1, ref.topic - 1, { seed: st.seed });
  let n = 0;
  const sec = w.sections
    .map((s, si) => {
      let body = "";
      if (s.kind === "match")
        body = `<table class="pp-match ws-match"><thead><tr><th>${bi("Word")}</th><th>${bi("Letter")}</th><th>${bi("Meaning")}</th></tr></thead><tbody>${s.items
          .map(
            (it, i) =>
              `<tr><td>${esc(it.term)}</td><td class="ws-slot">${st.key ? `<b class="pp-right">${LETTERS[s.key[i]]}</b>` : ""}</td><td><b>${LETTERS[i]}.</b> ${esc(s.right[i])}</td></tr>`,
          )
          .join("")}</tbody></table>`;
      else
        body = `<ol class="pp-qs" start="${n + 1}">${s.items
          .map((q) => {
            n++;
            if (s.kind === "mcq")
              return `<li>${esc(q.q)}<ol class="pp-opts" type="a">${q.options
                .map((o, k) => `<li${st.key && k === q.answer ? ' class="pp-right"' : ""}>${esc(o)}</li>`)
                .join("")}</ol></li>`;
            if (s.kind === "blank") return `<li>${esc(q.q)}${ans(q.answer)}</li>`;
            return `<li>${esc(q.q)}${st.key ? ans(q.answer) : lines(q.type === "vsa" ? 1 : 3)}</li>`;
          })
          .join("")}</ol>`;
      return `<section class="pp-sec"><h2>${["I", "II", "III", "IV", "V"][si]}. ${bi(s.label)}</h2><p class="pp-ins">${bi(s.ins)}</p>${body}</section>`;
    })
    .join("");
  const goals = w.outcomes.length
    ? `<p class="ws-goals"><b>${bi("Today I can:")}</b> ${w.outcomes.slice(0, 2).map(esc).join(" · ")}</p>`
    : "";
  return `${header(`${bi("Worksheet")}: ${esc(w.title)}${st.key ? ` · ${bi("Answer key")}` : ""}`)}${goals}${sec}
    <p class="pp-copy">${esc(pack.copyright || "© Maqsusi EduTech")}</p>`;
}

function slipHtml(t) {
  const items = t.items
    .map((q, i) => {
      if (q.kind === "mcq")
        return `<li>${esc(q.q)}<ol class="pp-opts" type="a">${q.options
          .map((o, k) => `<li${st.key && k === q.answer ? ' class="pp-right"' : ""}>${esc(o)}</li>`)
          .join("")}</ol></li>`;
      return `<li>${esc(q.q)}${st.key ? ans(q.answer) : i === t.items.length - 1 && q.kind === "short" ? lines(1) : ""}</li>`;
    })
    .join("");
  return `<div class="ws-slip">
      <p class="ws-slip-head"><b>${bi("Exit ticket")}</b></p>
      <p class="ws-slip-title">${esc(t.title)}</p>
      <div class="pp-student"><span>${bi("Name:")}</span><span>${bi("Roll no:")}</span></div>
      <ol class="pp-qs">${items}</ol>
      ${t.reflect.map((r) => `<p class="ws-reflect">${bi(r)}</p>${lines(1)}`).join("")}
    </div>`;
}

function exitHtml() {
  const t = buildExitTicket(pack, bank, ref.chapter - 1, ref.topic - 1, { seed: st.seed });
  const slip = slipHtml(t);
  return `<div class="ws-slips">${slip}${slip}${slip}${slip}</div>`;
}

function draw() {
  document.querySelectorAll("[data-kind]").forEach((b) => {
    const on = b.dataset.kind === st.kind;
    b.classList.toggle("btn-primary", on);
    b.classList.toggle("btn-line", !on);
    b.setAttribute("aria-pressed", String(on));
  });
  document.body.classList.toggle("ws-exit", st.kind === "exit");
  const chapter = pack.chapters[ref.chapter - 1];
  const topic = chapter.topics[ref.topic - 1];
  document.title = `${st.kind === "exit" ? "Exit ticket" : "Worksheet"}: ${topic.title} · MagicTeacher`;
  $("wsSheet").innerHTML = st.kind === "exit" ? exitHtml() : worksheetHtml();
  $("wsNote").textContent =
    st.kind === "exit"
      ? "Four copies print on one A4 page. Cut along the dotted lines."
      : "Usually fits one A4 page. Tap New questions for a different set.";
}
