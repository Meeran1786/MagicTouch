// MagicTeacher · My week: the wall's teaching schedule, Monday to Saturday. Fill a week with the
// next period plans of a subject, reorder or remove them, open a plan or send it to the wall.
// Kept per wall login on the server (/api/schedule); pure helpers in shared/schedule.js.
import { parseLessonRef } from "/shared/curriculum-schema.js";
import { levelLabel, LEVEL_KEYS } from "/shared/levels.js";
import {
  mondayOf,
  weekDays,
  shiftWeek,
  DAY_NAMES,
  DAY_MAX,
  packPeriods,
  fillWeek,
  nextAfter,
} from "/shared/schedule.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const token = () => localStorage.getItem("wallAuthToken");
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
const getJson = (p) => fetch(p, { cache: "no-cache" }).then((r) => r.json());
const BOARD_SHORT = { cbse: "CBSE", "bse-tg": "Telangana SSC" };
const levelName = (board, l) =>
  (board === "cbse" ? { "inter-1": "Class 11", "inter-2": "Class 12" }[l] : null) || levelLabel(l);
const DATE = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (d) => DATE.format(new Date(d + "T00:00:00Z"));
const todayKey = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
};

let packs = [],
  week = mondayOf(todayKey()),
  days = {};
const pickDays = new Set([0, 1, 2, 3, 4, 5]);
const packCache = new Map();
const loadPack = (file) => {
  if (!packCache.has(file)) packCache.set(file, getJson(file));
  return packCache.get(file);
};
const nameOf = (file) =>
  file
    .split("/")
    .pop()
    .replace(/\.json$/, "");

async function start() {
  if (!token()) return location.replace("/teacher/");
  let me, lic;
  try {
    [me, lic] = await Promise.all([api("GET", "/api/auth/me"), api("GET", "/api/licence")]);
  } catch (e) {
    if (e.status === 401) return location.replace("/teacher/");
    $("wkMsg").textContent = e.message;
    return;
  }
  $("wkWall").textContent = "Wall: " + (me.label || me.username);
  const index = await getJson("/curriculum/index.json");
  const levels = Array.isArray(lic.levels) ? lic.levels : null;
  packs = index.packs
    .filter((p) => (!levels || levels.includes(p.level)) && p.chapters.some((c) => c.topics.length))
    .sort(
      (a, b) => LEVEL_KEYS.indexOf(a.level) - LEVEL_KEYS.indexOf(b.level) || a.subjectName.localeCompare(b.subjectName),
    );
  $("fSubject").innerHTML = packs
    .map(
      (p, i) =>
        `<option value="${i}">${esc(BOARD_SHORT[p.board] || p.board)} · ${esc(levelName(p.board, p.level))} ${esc(p.subjectName)}</option>`,
    )
    .join("");
  const saved = localStorage.getItem("mtWeekSubject");
  if (saved && packs[+saved]) $("fSubject").value = saved;
  drawDayChips();
  await loadWeek();
}

// ── the fill bar ──
function periodsOf(meta) {
  return packPeriods(meta.board, nameOf(meta.file), meta);
}
async function drawFrom() {
  const meta = packs[+$("fSubject").value];
  if (!meta) return;
  const periods = periodsOf(meta);
  const at = nextAfter(days, periods);
  $("fFrom").innerHTML = periods
    .map((r) => {
      const ref = parseLessonRef(r);
      const c = meta.chapters[ref.chapter - 1];
      const t = c.topics[ref.topic - 1];
      const label =
        c.topics.length > 1
          ? `${ref.chapter}. ${c.title}, period ${ref.topic}: ${t.title}`
          : `${ref.chapter}. ${c.title}`;
      return `<option value="${r}"${r === at ? " selected" : ""}>${esc(label)}</option>`;
    })
    .join("");
}
$("fSubject").addEventListener("change", () => {
  localStorage.setItem("mtWeekSubject", $("fSubject").value);
  drawFrom();
});
function drawDayChips() {
  $("fDays").innerHTML = DAY_NAMES.map(
    (n, i) =>
      `<button type="button" class="wk-chip" data-day="${i}" aria-pressed="${pickDays.has(i)}">${n.slice(0, 3)}</button>`,
  ).join("");
}
$("fDays").addEventListener("click", (e) => {
  const b = e.target.closest("[data-day]");
  if (!b) return;
  const i = +b.dataset.day;
  if (pickDays.has(i)) pickDays.delete(i);
  else pickDays.add(i);
  drawDayChips();
});
$("fGo").addEventListener("click", async () => {
  const meta = packs[+$("fSubject").value];
  if (!meta || !pickDays.size) return say("Pick at least one day.");
  const next = fillWeek(week, days, periodsOf(meta), $("fFrom").value, [...pickDays]);
  const added = Object.values(next).flat().length - Object.values(days).flat().length;
  await save(
    next,
    added
      ? `Added ${added} period plan${added === 1 ? "" : "s"}.`
      : "Nothing to add: those days are full or the syllabus is done.",
  );
});
$("wkClear").addEventListener("click", async () => {
  if (!Object.values(days).flat().length) return say("This week is already empty.");
  const before = days;
  await save({}, "Week cleared.");
  undo = before;
  $("wkMsg").innerHTML = 'Week cleared. <button type="button" class="link-btn" id="wkUndo">Undo</button>';
});
let undo = null;
$("wkMsg").addEventListener("click", async (e) => {
  if (e.target.id === "wkUndo" && undo) {
    const u = undo;
    undo = null;
    await save(u, "Week put back.");
  }
});

// ── the week ──
const say = (t) => {
  $("wkMsg").textContent = t;
};
async function loadWeek() {
  try {
    days = (await api("GET", "/api/schedule?week=" + week)).days || {};
  } catch (e) {
    days = {};
    say("Could not load the week: " + e.message);
  }
  await drawWeek();
  drawFrom();
}
async function save(next, done) {
  try {
    days = (await api("POST", "/api/schedule", { week, days: next })).days || {};
    say(done);
  } catch (e) {
    say("Could not save: " + e.message);
  }
  await drawWeek();
  drawFrom();
}
async function card(r, i, list, day) {
  const ref = parseLessonRef(r);
  const meta = packs.find((p) => p.file === ref.file);
  const pack = meta && (await loadPack(meta.file));
  const c = pack && pack.chapters[ref.chapter - 1];
  const t = c && c.topics[ref.topic - 1];
  if (!t)
    return `<li class="wk-card wk-gone"><span>A plan that is no longer available</span><button type="button" class="wk-ico" data-act="del" data-day="${day}" data-i="${i}" aria-label="Remove">✕</button></li>`;
  return `<li class="wk-card wk-${esc(meta.subject)}">
    <small title="${esc(levelName(meta.board, meta.level))}">${i + 1}. ${esc(meta.subjectName)} · Ch ${ref.chapter}${c.topics.length > 1 ? ` · P${ref.topic}` : ""}</small>
    <a href="/teacher/?l=${esc(r)}" class="wk-title">${esc(t.title)}</a>
    <span class="wk-acts">
      <button type="button" class="btn btn-line wk-wall" data-act="wall" data-ref="${esc(r)}" data-title="${esc(t.title)}"><svg aria-hidden="true"><use href="#i-play" /></svg>Wall</button>
      <span class="sp"></span>
      <button type="button" class="wk-ico" data-act="up" data-day="${day}" data-i="${i}" aria-label="Move earlier"${i === 0 ? " disabled" : ""}>↑</button>
      <button type="button" class="wk-ico" data-act="down" data-day="${day}" data-i="${i}" aria-label="Move later"${i === list.length - 1 ? " disabled" : ""}>↓</button>
      <button type="button" class="wk-ico" data-act="del" data-day="${day}" data-i="${i}" aria-label="Remove">✕</button>
    </span>
  </li>`;
}
async function drawWeek() {
  const list = weekDays(week);
  const today = todayKey();
  $("wkTitle").textContent = `Week of ${fmt(list[0])} to ${fmt(list[5])}`;
  document.title = `My week, ${fmt(list[0])} · MagicTeacher`;
  const cols = await Promise.all(
    list.map(async (d, di) => {
      const items = days[d] || [];
      const cards = await Promise.all(items.map((r, i) => card(r, i, items, d)));
      return `<div class="wk-day${d === today ? " wk-today" : ""}">
        <h2>${DAY_NAMES[di]}<small>${fmt(d)}${d === today ? " · Today" : ""}</small></h2>
        ${items.length ? `<ol>${cards.join("")}</ol>` : '<p class="wk-empty">Nothing planned</p>'}
        ${items.length >= DAY_MAX ? `<p class="wk-empty">Full (${DAY_MAX} periods)</p>` : ""}
      </div>`;
    }),
  );
  $("wkGrid").innerHTML = cols.join("");
}
$("wkGrid").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  if (b.dataset.act === "wall") {
    b.disabled = true;
    try {
      await api("POST", "/api/state", { app: "lesson:" + b.dataset.ref });
      say("On the wall: " + b.dataset.title);
    } catch (err) {
      say("Could not reach the wall: " + err.message);
    } finally {
      b.disabled = false;
    }
    return;
  }
  const day = b.dataset.day,
    i = +b.dataset.i;
  const next = Object.fromEntries(Object.entries(days).map(([k, v]) => [k, v.slice()]));
  const l = next[day] || [];
  if (b.dataset.act === "del") l.splice(i, 1);
  if (b.dataset.act === "up" && i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]];
  if (b.dataset.act === "down" && i < l.length - 1) [l[i + 1], l[i]] = [l[i], l[i + 1]];
  next[day] = l;
  await save(next, b.dataset.act === "del" ? "Removed." : "Moved.");
});
$("wkPrev").addEventListener("click", () => {
  week = shiftWeek(week, -1);
  loadWeek();
});
$("wkNext").addEventListener("click", () => {
  week = shiftWeek(week, 1);
  loadWeek();
});
$("wkThis").addEventListener("click", () => {
  week = mondayOf(todayKey());
  loadWeek();
});
$("wkPrint").addEventListener("click", () => print());

start();
