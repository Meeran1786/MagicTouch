// MagicTouch School view: one page for the principal, HODs and floor in-charges.
// Shows how every classroom wall is used (time and openings per wall, class, subject
// and activity) and manages the logins. Counts are per wall; nothing about a child.
import { loadCatalog } from "/shared/catalog.js";
import { cardArt } from "/shared/studio/card-art.js";
import { teachingRows, teachingTotals } from "/shared/teaching-report.js";
import { MASTERY_LEVELS } from "/shared/curriculum-schema.js";
import { showBranding } from "/shared/branding.js";
import { MagicAudio } from "/shared/audio-engine.js";
import { buildMonthlyReport, reportCsv, monthLabel, REPORT_SUBJECTS, NAME_MAX } from "/shared/monthly-report.js";
// the school's own logo and name on the sign-in page
showBranding({
  logo: document.getElementById("brandLogo"),
  name: document.getElementById("brandName"),
  box: document.getElementById("brandBox"),
});
const TOKEN_KEY = "wallAuthToken",
  USERNAME_KEY = "wallAuthUsername",
  DAYS_KEY = "mtSchoolDays";
const REFRESH_MS = 30000;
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

// ── formatting ──
function dur(sec) {
  const m = Math.round(sec / 60);
  if (m < 1) return sec > 0 ? "under 1 min" : "0 min";
  if (m < 60) return m + " min";
  const h = Math.floor(m / 60),
    r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
const hours = (sec) => (sec / 3600).toFixed(sec >= 36000 ? 0 : 1);
const DAY_FMT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "UTC" });
const dayDate = (d) => new Date(d + "T00:00:00Z");
const fmtDay = (d) => DAY_FMT.format(dayDate(d));
function daysBetween(from, to) {
  const out = [];
  for (let t = dayDate(from).getTime(); t <= dayDate(to).getTime(); t += 864e5)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
const plural = (n, one, many = one + "s") => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

// ── state ──
let CAT = null,
  LIC = null,
  data = null,
  accounts = [],
  me = null,
  timer = null;
let days = [1, 7, 30, 90].includes(+localStorage.getItem(DAYS_KEY)) ? +localStorage.getItem(DAYS_KEY) : 7;
const wallName = (w) => (w ? w.label || w.username : "Removed login");
// MagicTeacher lesson screens are "lesson:<board>.<level>-<subject>.<chapter>.<period>"
const lessonOf = (id) => {
  const m = /^lesson:[a-z0-9-]+\.(nursery|prekg|lkg|ukg|class-\d+|inter-[12])-([a-z]+)\.(\d+)\./.exec(id);
  return m && { level: m[1], subject: m[2], chapter: +m[3] };
};
const item = (id) => (CAT && CAT.byId[id]) || lessonOf(id);
const levelOf = (id) => (item(id) || {}).level || "other";
const levelLabel = (k) => (k === "other" ? "Other" : (CAT.levels.find((l) => l.key === k) || { label: k }).label);
const subjectOf = (id) => {
  const i = item(id);
  if (!i) return "other";
  return i.early ? "early" : i.subject;
};
const SUBJECT = {
  early: "Early years",
  maths: "Maths",
  science: "Science",
  social: "Social",
  evs: "EVS",
  physics: "Physics",
  chemistry: "Chemistry",
  biology: "Biology",
  economics: "Economics",
  other: "Other",
};
const actTitle = (id) => {
  const l = lessonOf(id);
  if (l) return `Lesson: ${levelLabel(l.level)} ${SUBJECT[l.subject] || l.subject}, chapter ${l.chapter}`;
  return (item(id) || {}).title || id.replace(/^engine:/, ""); // old records: "engine:<id>"
};

// ══ sign in ══
function showAuth(msg) {
  $("svAuth").classList.remove("hidden");
  $("svMain").classList.add("hidden");
  $("svError").textContent = msg || "";
}
$("svForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("svError").textContent = "";
  $("svSubmit").disabled = true;
  try {
    const d = await api("POST", "/api/auth/login", { username: $("svUser").value.trim(), password: $("svPass").value });
    if (d.role !== "school") {
      await fetch("/api/auth/logout", { method: "POST", headers: { Authorization: "Bearer " + d.token } });
      throw new Error("This is a classroom wall login. The School view needs a school login.");
    }
    localStorage.setItem(TOKEN_KEY, d.token);
    localStorage.setItem(USERNAME_KEY, d.username);
    $("svPass").value = "";
    await start();
  } catch (err) {
    $("svError").textContent = err.message;
  } finally {
    $("svSubmit").disabled = false;
  }
});
$("svLogout").addEventListener("click", () => {
  api("POST", "/api/auth/logout").catch(() => {});
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USERNAME_KEY);
  location.reload();
});

// ══ tabs ══
const TABS = ["today", "usage", "teaching", "report", "teachers", "logins", "teams", "online"];
const tabEl = (t) => $("tab" + t[0].toUpperCase() + t.slice(1));
function showTab(tab) {
  document
    .querySelectorAll(".sv-tabs [data-tab]")
    .forEach((x) => x.setAttribute("aria-selected", String(x.dataset.tab === tab)));
  TABS.forEach((t) => tabEl(t).classList.toggle("hidden", t !== tab));
  if (tab === "today") loadToday();
  if (tab === "usage") loadUsage();
  if (tab === "online") loadOnline();
  if (tab === "teaching") loadTeaching();
  if (tab === "report") loadReports();
  if (tab === "teachers") loadTeachers();
  if (tab === "logins") loadAccounts();
  if (tab === "teams") loadTeams();
  window.scrollTo(0, 0);
}
$("svMain")
  .querySelector(".sv-tabs")
  .addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) showTab(b.dataset.tab);
  });
$("tabToday").addEventListener("click", (e) => {
  const b = e.target.closest("[data-go]");
  if (b) showTab(b.dataset.go);
});

// ══ today: the admin's first screen ══
const TODAY_FMT = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" });
let tdTeach = null; // the teaching rows change slowly: loaded once a visit
let tdReports = null; // the months with a frozen report (the first look after a month ends makes it)
async function loadToday() {
  try {
    if (!tdReports) tdReports = await api("GET", "/api/school/reports").catch(() => ({ months: [] }));
    const [u] = await Promise.all([
      api("GET", "/api/school/usage?days=14"),
      tdTeach
        ? null
        : (async () => {
            if (!tcIndex) tcIndex = await fetch("/curriculum/index.json").then((r) => r.json());
            tdTeach = teachingRows(await api("GET", "/api/school/teaching?days=120"), tcIndex);
          })().catch(() => {
            tdTeach = tdTeach || [];
          }),
    ]);
    renderToday(u);
  } catch (e) {
    if (e.status === 401 || e.status === 403) return showAuth(e.status === 403 ? e.message : "");
    $("tdAttention").innerHTML = `<p class="empty">Could not load today's view: ${esc(e.message)}</p>`;
  }
}
function renderToday({ walls, rows, to }) {
  const h = new Date().getHours();
  const name = LIC.demo ? "" : LIC.school;
  $("tdDate").textContent = TODAY_FMT.format(new Date());
  $("tdHello").textContent =
    (h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening") + (name ? ", " + name : "");

  const weekFrom = dayKey(to, -6),
    prevFrom = dayKey(to, -13);
  const week = rows.filter((r) => r.day >= weekFrom),
    prev = rows.filter((r) => r.day >= prevFrom && r.day < weekFrom),
    today = rows.filter((r) => r.day === to);
  const secs = (list) => list.reduce((a, r) => a + r.seconds, 0);
  const lastDay = new Map();
  rows.forEach((r) => r.day > (lastDay.get(r.wall) || "") && lastDay.set(r.wall, r.day));
  // classroom walls: wall logins, and a school login only if it has run a wall
  const classWalls = walls.filter((w) => !w.disabled && (w.role === "wall" || w.online || lastDay.has(w.id)));
  const on = classWalls.filter((w) => w.online);
  const usedWeek = new Set(week.map((r) => r.wall));
  const wallLogins = walls.filter((w) => !w.disabled && w.role === "wall");
  const never = walls.filter((w) => !w.disabled && !w.lastLoginAt);
  const taught = (tdTeach || []).filter((r) => r.lessons > 0);
  const chap = taught.reduce((a, r) => a + r.chapters, 0),
    chapDone = taught.reduce((a, r) => a + r.chaptersTaught, 0);
  const tw = secs(week),
    pw = secs(prev);
  const trend =
    !pw && !tw
      ? "no class time yet"
      : !pw
        ? "the first week of use"
        : tw >= pw
          ? `<em class="up">${dur(tw - pw)} more</em> than last week`
          : `${dur(pw - tw)} less than last week`;

  $("tdKpis").innerHTML = [
    [
      "Walls on right now",
      `${on.length}<small> of ${classWalls.length}</small>`,
      on.length ? esc(on.map(wallName).join(", ")) : "no wall is switched on",
      on.length ? "good" : "",
    ],
    ["Class time this week", tw ? dur(tw) : "0 min", trend, ""],
    [
      "Syllabus taught",
      chap ? pct(chapDone, chap) + "%" : "—",
      chap ? `${chapDone} of ${plural(chap, "chapter")} on the walls` : "no lesson plan opened yet",
      chap ? "warm" : "",
    ],
    [
      "Walls used this week",
      `${[...usedWeek].filter((id) => classWalls.some((w) => w.id === id)).length}<small> of ${classWalls.length}</small>`,
      never.length ? plural(never.length, "login") + " never signed in" : "every login has signed in",
      "",
    ],
  ]
    .map(
      ([k, v, sub, tone]) => `<div class="kpi td-kpi ${tone}"><small>${k}</small><b>${v}</b><span>${sub}</span></div>`,
    )
    .join("");

  // classrooms right now
  const todayBy = sum(today, (r) => r.wall);
  const order = [...classWalls].sort((a, b) => b.online - a.online || wallName(a).localeCompare(wallName(b)));
  $("tdNow").innerHTML = order.length
    ? `<table class="t td-now"><thead><tr><th>Wall</th><th>Status</th><th>On the wall</th><th class="num">Today</th></tr></thead><tbody>${order
        .map((w) => {
          const st = w.online ? (w.showing ? "live" : "idle") : "off";
          const what = w.online
            ? w.showing
              ? esc(actTitle(w.showing))
              : "<small>Home screen</small>"
            : `<small>${lastDay.has(w.id) ? "Last used " + (lastDay.get(w.id) === to ? "today" : fmtDay(lastDay.get(w.id))) : "Not used in 2 weeks"}</small>`;
          return `<tr><td><b>${esc(wallName(w))}</b></td><td><span class="td-st ${st}"><i></i>${st === "live" ? "In class" : st === "idle" ? "On" : "Off"}</span></td><td>${what}${w.locked && w.online ? " <small>· locked</small>" : ""}</td><td class="num">${todayBy.has(w.id) ? dur(todayBy.get(w.id).seconds) : "—"}</td></tr>`;
        })
        .join("")}</tbody></table>`
    : '<p class="empty">No classroom wall yet. Add a login for each classroom under Logins.</p>';

  // syllabus by class: one bar per wall and syllabus
  $("tdSyllabus").innerHTML = taught.length
    ? `<div class="td-bars">${taught
        .slice()
        .sort((a, b) => pct(b.chaptersTaught, b.chapters) - pct(a.chaptersTaught, a.chapters))
        .slice(0, 8)
        .map((r) => {
          const p = pct(r.chaptersTaught, r.chapters);
          const w = walls.find((x) => x.id === r.wall);
          return `<div class="td-bar-row"><span class="td-bar-name"><b>${esc(wallName(w))}</b><small>${esc(r.title)}</small></span><span class="td-bar"><span style="transform:scaleX(${p / 100})"></span></span><b class="td-bar-v">${p}%</b></div>`;
        })
        .join("")}</div>`
    : '<p class="empty">No lesson plan has been opened on a wall yet. Teachers open plans from MagicTeacher on the classroom wall.</p>';

  // needs your attention
  const alerts = [];
  const quiet = wallLogins.filter((w) => !w.online && (!lastDay.has(w.id) || lastDay.get(w.id) < dayKey(to, -2)));
  if (!wallLogins.length)
    alerts.push(["warn", "No classroom wall login yet.", "Add one for each classroom.", "logins", "Add a login"]);
  quiet
    .slice(0, 4)
    .forEach((w) =>
      alerts.push([
        "bad",
        `${wallName(w)} has not been used ${lastDay.has(w.id) ? "since " + fmtDay(lastDay.get(w.id)) : "in the last 2 weeks"}.`,
        "Check the projector and the computer in that room.",
      ]),
    );
  if (quiet.length > 4) alerts.push(["bad", `${quiet.length - 4} more walls have not been used for 3 days.`, ""]);
  if (never.length)
    alerts.push([
      "warn",
      `${plural(never.length, "login")} never signed in: ${never.map(wallName).slice(0, 4).join(", ")}${never.length > 4 ? " …" : ""}.`,
      "Give the teachers their login, or make a new password.",
      "logins",
      "Open Logins",
    ]);
  if (LIC.validUntil && !LIC.demo) {
    const left = Math.ceil((new Date(LIC.validUntil + "T23:59:59") - Date.now()) / 864e5);
    if (left <= 45)
      alerts.push([
        left < 0 ? "bad" : "warn",
        left < 0 ? "The MagicTouch licence has ended." : `The MagicTouch licence ends in ${plural(left, "day")}.`,
        `Valid until ${fmtDay(LIC.validUntil)}. Ask MagicTouch to renew it.`,
      ]);
  }
  // last month's report, until it has been opened
  const lastReport = tdReports && tdReports.months[0];
  if (lastReport && localStorage.getItem(REPORT_SEEN_KEY) !== lastReport.month)
    alerts.unshift([
      "ok",
      `The ${monthLabel(lastReport.month)} report is ready.`,
      "Every teacher's hours on the walls, classes, syllabus and practice. Print it or save it as a PDF.",
      "report",
      "Open the report",
    ]);
  $("tdAttention").innerHTML = alerts.length
    ? alerts
        .map(
          ([tone, head, sub, go, label]) =>
            `<div class="td-alert ${tone}"><b>${esc(head)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}${go ? `<button type="button" class="btn btn-line" data-go="${go}">${esc(label)}</button>` : ""}</div>`,
        )
        .join("")
    : '<div class="td-alert ok"><b>Nothing needs you today.</b><span>Every wall has been used in the last 3 days and every login has signed in.</span></div>';

  // most used this week
  const top = [...sum(week, (r) => r.app).entries()].sort((a, b) => b[1].seconds - a[1].seconds).slice(0, 5);
  $("tdTop").innerHTML = top.length
    ? `<ol class="td-top">${top.map(([id, v]) => `<li><span>${esc(actTitle(id))}<small>${esc(levelLabel(levelOf(id)))}</small></span><b>${dur(v.seconds)}</b></li>`).join("")}</ol>`
    : '<p class="empty">No activity used this week yet.</p>';
}
// "2026-12-09", -6 → "2026-12-03" (days as the server counts them)
function dayKey(d, add) {
  const t = dayDate(d);
  t.setUTCDate(t.getUTCDate() + add);
  return t.toISOString().slice(0, 10);
}

// ══ usage ══
function drawPeriod() {
  $("svPeriod")
    .querySelectorAll("button")
    .forEach((b) => b.setAttribute("aria-checked", String(+b.dataset.days === days)));
}
$("svPeriod").addEventListener("click", (e) => {
  const b = e.target.closest("[data-days]");
  if (!b) return;
  days = +b.dataset.days;
  localStorage.setItem(DAYS_KEY, days);
  drawPeriod();
  loadUsage();
});

async function loadUsage() {
  try {
    data = await api("GET", "/api/school/usage?days=" + days);
    render();
  } catch (e) {
    if (e.status === 401 || e.status === 403) return showAuth(e.status === 403 ? e.message : "");
    $("svRange").textContent = "Could not load usage: " + e.message;
  }
}

function sum(rows, key) {
  const m = new Map();
  for (const r of rows) {
    const k = key(r),
      v = m.get(k) || { sessions: 0, seconds: 0 };
    v.sessions += r.sessions;
    v.seconds += r.seconds;
    m.set(k, v);
  }
  return m;
}

function render() {
  const { rows, walls, from, to } = data;
  const byWall = sum(rows, (r) => r.wall),
    byApp = sum(rows, (r) => r.app),
    byDay = sum(rows, (r) => r.day);
  const byLevel = sum(rows, (r) => levelOf(r.app)),
    bySubject = sum(rows, (r) => subjectOf(r.app));
  const total = rows.reduce((a, r) => a + r.seconds, 0),
    opens = rows.reduce((a, r) => a + r.sessions, 0);
  const wallsById = Object.fromEntries(walls.map((w) => [w.id, w]));
  // School view logins count as walls only if they were used to run one.
  const activeWalls = walls.filter((w) => !w.disabled && (w.role === "wall" || byWall.has(w.id) || w.online));
  const used = [...byWall.keys()].filter((id) => wallsById[id]).length;
  const busiest = [...byWall.entries()].sort((a, b) => b[1].seconds - a[1].seconds)[0];

  $("svRange").textContent = from === to ? fmtDay(to) : `${fmtDay(from)} to ${fmtDay(to)}`;

  $("svKpis").innerHTML = [
    [
      "Walls in use",
      `${used} of ${activeWalls.length}`,
      used === activeWalls.length ? "every wall was used" : `${activeWalls.length - used} not used`,
    ],
    ["Class time on the walls", hours(total) + " h", dur(total)],
    [
      "Activities opened",
      opens.toLocaleString("en-IN"),
      byApp.size ? plural(byApp.size, "different activity", "different activities") : "none yet",
    ],
    [
      "Busiest wall",
      busiest ? esc(wallName(wallsById[busiest[0]])) : "—",
      busiest ? dur(busiest[1].seconds) : "no use yet",
    ],
  ]
    .map(([k, v, s]) => `<div class="kpi"><small>${k}</small><b>${v}</b><span>${s}</span></div>`)
    .join("");

  // walls right now
  const online = activeWalls.filter((w) => w.online);
  $("svLive").innerHTML =
    `<b>Right now</b>` +
    (activeWalls.length
      ? activeWalls
          .map(
            (w) =>
              `<span class="live-chip${w.online ? "" : " off"}"><i></i>${esc(wallName(w))}: ${w.online ? (w.showing ? esc(actTitle(w.showing)) : "menu") : "off"}${w.locked && w.online ? " · locked" : ""}</span>`,
          )
          .join("")
      : '<span class="empty">No walls yet.</span>') +
    (online.length ? "" : '<span class="empty">No wall is switched on.</span>');

  drawDaily(daysBetween(from, to), byDay);
  hbars(
    $("svByLevel"),
    [...byLevel.entries()].sort((a, b) => b[1].seconds - a[1].seconds).map(([k, v]) => [levelLabel(k), v]),
  );
  hbars(
    $("svBySubject"),
    [...bySubject.entries()].sort((a, b) => b[1].seconds - a[1].seconds).map(([k, v]) => [SUBJECT[k] || k, v]),
  );

  // walls table: every wall login, used or not
  const lastDay = new Map();
  rows.forEach((r) => {
    if (!lastDay.get(r.wall) || r.day > lastDay.get(r.wall)) lastDay.set(r.wall, r.day);
  });
  const topFor = (id) => {
    const m = sum(
      rows.filter((r) => r.wall === id),
      (r) => r.app,
    );
    const t = [...m.entries()].sort((a, b) => b[1].seconds - a[1].seconds)[0];
    return t ? actTitle(t[0]) : "—";
  };
  const wallIds = [...new Set([...activeWalls.map((w) => w.id), ...byWall.keys()])];
  wallIds.sort((a, b) => ((byWall.get(b) || {}).seconds || 0) - ((byWall.get(a) || {}).seconds || 0));
  $("svWalls").innerHTML = wallIds.length
    ? `<table class="t"><thead><tr><th>Wall</th><th class="num">Time</th><th class="num">Openings</th><th>Last used</th><th>Most used</th></tr></thead><tbody>${wallIds
        .map((id) => {
          const w = wallsById[id],
            v = byWall.get(id) || { sessions: 0, seconds: 0 },
            ld = lastDay.get(id);
          return `<tr><td><b>${esc(wallName(w))}</b>${w && w.label ? `<br><small>${esc(w.username)}</small>` : ""}</td><td class="num">${dur(v.seconds)}</td><td class="num">${v.sessions}</td><td>${ld ? (ld === to ? "Today" : fmtDay(ld)) : "<small>Not in this period</small>"}</td><td>${esc(topFor(id))}</td></tr>`;
        })
        .join("")}</tbody></table>`
    : '<p class="empty">Add a login for each classroom wall under Logins.</p>';

  const top = [...byApp.entries()].sort((a, b) => b[1].seconds - a[1].seconds).slice(0, 12);
  $("svTop").innerHTML = top.length
    ? `<table class="t"><thead><tr><th>Activity</th><th>Class</th><th>Subject</th><th class="num">Time</th><th class="num">Openings</th></tr></thead><tbody>${top
        .map(
          ([id, v]) =>
            `<tr><td><b>${esc(actTitle(id))}</b></td><td>${esc(levelLabel(levelOf(id)))}</td><td>${esc(SUBJECT[subjectOf(id)] || subjectOf(id))}</td><td class="num">${dur(v.seconds)}</td><td class="num">${v.sessions}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : '<p class="empty">No activity has been used in this period yet.</p>';
}

// Minutes per day, one series (plum), hover for the exact value.
function drawDaily(dayList, byDay) {
  // Drawn at the box's real width so labels stay readable on a phone.
  const W = Math.max(300, Math.round($("svDaily").clientWidth || 1000)),
    H = W < 600 ? 200 : 220,
    L = 44,
    B = 26,
    T = 10;
  const vals = dayList.map((d) => ((byDay.get(d) || {}).seconds || 0) / 60);
  const max = Math.max(...vals, 0);
  if (!max) {
    $("svDaily").innerHTML = '<p class="empty">Nothing to show for this period yet.</p>';
    return;
  }
  const step = niceStep(max),
    top = Math.ceil(max / step) * step;
  const n = dayList.length,
    slot = (W - L) / n,
    bw = Math.max(2, Math.min(36, slot - 2));
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  const every = Math.ceil(n / Math.max(3, Math.floor(W / 90)));
  const bars = dayList
    .map((d, i) => {
      const v = vals[i],
        x = L + i * slot + (slot - bw) / 2,
        yy = y(v),
        h = H - B - yy;
      const s = byDay.get(d) || { sessions: 0, seconds: 0 };
      const tip = `<b>${WEEKDAY.format(dayDate(d))} ${fmtDay(d)}</b>${dur(s.seconds)} · ${plural(s.sessions, "opening")}`;
      const r = Math.min(4, bw / 2, h);
      const path = h > 0 ? `M${x},${H - B}V${yy + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${H - B}z` : "";
      return `<g data-tip="${esc(tip)}"><rect class="hit" x="${L + i * slot}" y="${T}" width="${slot}" height="${H - T - B}"/>${path ? `<path class="bar" d="${path}"/>` : ""}${
        i % every === 0
          ? `<text class="axis" x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${n <= 7 ? WEEKDAY.format(dayDate(d)) : fmtDay(d)}</text>`
          : ""
      }</g>`;
    })
    .join("");
  $("svDaily").innerHTML =
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Minutes of class time on the walls for each day">
      ${ticks.map((v) => `<line class="grid" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v === 0 ? "0" : v >= 60 && v % 60 === 0 ? v / 60 + " h" : v + " min"}</text>`).join("")}
      ${bars}</svg>`;
}
function niceStep(max) {
  const raw = max / 4,
    mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const s = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw) || 10 * mag;
  return max > 120 ? Math.max(30, Math.ceil(s / 30) * 30) : s;
}

function hbars(el, list) {
  if (!list.length) {
    el.innerHTML = '<p class="empty">Nothing to show for this period yet.</p>';
    return;
  }
  const max = Math.max(...list.map(([, v]) => v.seconds), 1);
  el.innerHTML = `<div class="hbars">${list
    .map(
      ([name, v]) =>
        `<div class="hb" data-tip="${esc(`<b>${esc(name)}</b>${dur(v.seconds)} · ${plural(v.sessions, "opening")}`)}"><span>${esc(name)}</span><span class="track"><span class="fill" style="width:${((v.seconds / max) * 100).toFixed(1)}%"></span></span><span class="v">${dur(v.seconds)}</span></div>`,
    )
    .join("")}</div>`;
}

// one tooltip for every chart
const tip = $("tip");
document.addEventListener("mousemove", (e) => {
  const t = e.target.closest && e.target.closest("[data-tip]");
  if (!t) {
    tip.classList.add("hidden");
    return;
  }
  tip.innerHTML = t.getAttribute("data-tip");
  tip.classList.remove("hidden");
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.min(innerWidth - r.width - 8, e.clientX + 14) + "px";
  tip.style.top = Math.max(8, e.clientY - r.height - 12) + "px";
});

let resizeT = 0;
addEventListener("resize", () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    if (data) render();
  }, 150);
});

// CSV: one row per day, wall and activity (what the server keeps), for Excel.
$("svCsv").addEventListener("click", () => {
  if (!data) return;
  const wallsById = Object.fromEntries(data.walls.map((w) => [w.id, w]));
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [["Date", "Wall", "Login", "Class", "Subject", "Activity", "Openings", "Minutes"].join(",")];
  [...data.rows]
    .sort((a, b) => a.day.localeCompare(b.day) || a.wall - b.wall)
    .forEach((r) => {
      const w = wallsById[r.wall];
      lines.push(
        [
          r.day,
          q(wallName(w)),
          q(w ? w.username : ""),
          q(levelLabel(levelOf(r.app))),
          q(SUBJECT[subjectOf(r.app)] || ""),
          q(actTitle(r.app)),
          r.sessions,
          (r.seconds / 60).toFixed(1),
        ].join(","),
      );
    });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv" }));
  a.download = `magictouch-usage-${data.from}-to-${data.to}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

// ══ teaching (MagicTeacher) ══
// Per wall and syllabus: chapters taught on the lesson screen, lessons, time, and class mastery.
const TC_DAYS_KEY = "mtSchoolTeachDays";
let tcDays = [7, 30, 90, 120].includes(+localStorage.getItem(TC_DAYS_KEY)) ? +localStorage.getItem(TC_DAYS_KEY) : 30;
let tcData = null,
  tcRows = [],
  tcIndex = null;
function drawTcPeriod() {
  $("tcPeriod")
    .querySelectorAll("button")
    .forEach((b) => b.setAttribute("aria-checked", String(+b.dataset.days === tcDays)));
}
$("tcPeriod").addEventListener("click", (e) => {
  const b = e.target.closest("[data-days]");
  if (!b) return;
  tcDays = +b.dataset.days;
  localStorage.setItem(TC_DAYS_KEY, tcDays);
  drawTcPeriod();
  loadTeaching();
});
async function loadTeaching() {
  drawTcPeriod();
  try {
    if (!tcIndex) tcIndex = await fetch("/curriculum/index.json", { cache: "no-store" }).then((r) => r.json());
    tcData = await api("GET", "/api/school/teaching?days=" + tcDays);
    tcRows = teachingRows(tcData, tcIndex);
    renderTeaching();
  } catch (e) {
    if (e.status === 401 || e.status === 403) return showAuth(e.status === 403 ? e.message : "");
    $("tcRange").textContent = "Could not load the teaching report: " + e.message;
  }
}
const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);
function renderTeaching() {
  const { from, to, walls } = tcData;
  const wallsById = Object.fromEntries(walls.map((w) => [w.id, w]));
  const t = teachingTotals(tcRows, tcData);
  $("tcRange").textContent = from === to ? fmtDay(to) : `${fmtDay(from)} to ${fmtDay(to)}`;
  $("tcKpis").innerHTML = [
    ["Lessons shown", t.lessons.toLocaleString("en-IN"), t.lessons ? dur(t.seconds) + " of teaching" : "none yet"],
    ["Walls teaching", String(t.walls), t.walls ? plural(t.chaptersTaught, "chapter") + " taught" : "no lesson yet"],
    [
      "Periods checked",
      t.checked.toLocaleString("en-IN"),
      t.checked ? `${t.strong} at Proficient or above` : "no class quiz yet",
    ],
    ["Question papers", t.papers.toLocaleString("en-IN"), t.papers ? "saved by teachers" : "none saved yet"],
  ]
    .map(([k, v, s]) => `<div class="kpi"><small>${k}</small><b>${v}</b><span>${s}</span></div>`)
    .join("");

  const name = (id) => {
    const w = wallsById[id];
    return `<b>${esc(wallName(w))}</b>${w && w.label ? `<br><small>${esc(w.username)}</small>` : ""}`;
  };
  const taught = tcRows.filter((r) => r.lessons > 0);
  $("tcCover").innerHTML = taught.length
    ? `<table class="t"><thead><tr><th>Wall</th><th>Syllabus</th><th>Chapters taught</th><th class="num">Periods</th><th class="num">Lessons</th><th class="num">Time</th><th>Last taught</th></tr></thead><tbody>${taught
        .map(
          (r) =>
            `<tr><td>${name(r.wall)}</td><td><b>${esc(r.title)}</b><br><small>${esc(r.board)}</small></td><td class="tc-cov"><span class="tc-bar" data-tip="${esc(`<b>${esc(r.title)}</b>${r.chaptersTaught} of ${r.chapters} chapters`)}"><span style="width:${pct(r.chaptersTaught, r.chapters)}%"></span></span><span class="v">${r.chaptersTaught} of ${r.chapters}</span></td><td class="num">${r.periodsTaught} of ${r.periods}</td><td class="num">${r.lessons}</td><td class="num">${dur(r.seconds)}</td><td>${r.lastDay === to ? "Today" : fmtDay(r.lastDay)}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : '<p class="empty">No period plan was opened on a wall in this period. Teachers open plans from MagicTeacher on the wall.</p>';

  $("tcKey").innerHTML = MASTERY_LEVELS.map((l, i) => `<span><i class="tc-l${i}"></i>${esc(l.label)}</span>`).join("");
  const checked = tcRows.filter((r) => r.mastery.checked > 0);
  $("tcMastery").innerHTML = checked.length
    ? `<table class="t"><thead><tr><th>Wall</th><th>Syllabus</th><th class="tc-mcol">Periods by level</th><th class="num">Mastery</th></tr></thead><tbody>${checked
        .map((r) => {
          const segs = r.mastery.levels
            .map((n, i) =>
              n
                ? `<span class="tc-l${i}" style="flex:${n}" data-tip="${esc(`<b>${esc(MASTERY_LEVELS[i].label)}</b>${plural(n, "period")}`)}"></span>`
                : "",
            )
            .join("");
          return `<tr><td>${name(r.wall)}</td><td><b>${esc(r.title)}</b><br><small>${plural(r.mastery.checked, "period")} checked of ${r.periods}</small></td><td><span class="tc-stack">${segs}</span></td><td class="num"><b class="tc-pct">${r.mastery.percent}%</b></td></tr>`;
        })
        .join("")}</tbody></table>`
    : '<p class="empty">No class has taken a quiz or practice set yet. They start from the Class mastery tab on the wall.</p>';
}

// CSV: one row per wall and syllabus.
$("tcCsv").addEventListener("click", () => {
  if (!tcData) return;
  const wallsById = Object.fromEntries(tcData.walls.map((w) => [w.id, w]));
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ["Wall", "Login", "Board", "Syllabus", "Chapters taught", "Chapters", "Periods taught", "Periods"];
  head.push("Lessons", "Minutes", "Last taught", "Periods checked", ...MASTERY_LEVELS.map((l) => l.label), "Mastery %");
  const lines = [head.join(",")];
  tcRows.forEach((r) => {
    const w = wallsById[r.wall];
    lines.push(
      [
        q(wallName(w)),
        q(w ? w.username : ""),
        q(r.board),
        q(r.title),
        r.chaptersTaught,
        r.chapters,
        r.periodsTaught,
        r.periods,
        r.lessons,
        (r.seconds / 60).toFixed(1),
        r.lastDay,
        r.mastery.checked,
        ...r.mastery.levels,
        r.mastery.percent,
      ].join(","),
    );
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv" }));
  a.download = `magictouch-teaching-${tcData.from}-to-${tcData.to}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

// ══ logins ══
async function loadAccounts() {
  try {
    const d = await api("GET", "/api/school/accounts");
    accounts = d.accounts;
    me = d.me;
    drawAccounts();
  } catch (e) {
    $("svAccounts").innerHTML = `<p class="empty">Could not load logins: ${esc(e.message)}</p>`;
  }
}
function drawAccounts() {
  $("svAccounts").innerHTML =
    `<table class="t"><thead><tr><th>Name in reports</th><th>Login</th><th>Kind</th><th>Status</th><th></th></tr></thead><tbody>${accounts
      .map(
        (a) => `<tr data-id="${a.id}">
        <td><input class="lbl-in" value="${esc(a.label)}" maxlength="60" placeholder="Add a name" aria-label="Name for ${esc(a.username)}" /></td>
        <td>${esc(a.username)}${a.id === me ? " <small>(you)</small>" : ""}</td>
        <td><span class="pill${a.role === "school" ? " school" : ""}">${a.role === "school" ? "School view" : "Classroom wall"}</span></td>
        <td>${a.disabled ? '<span class="pill off">Turned off</span>' : '<span class="pill">On</span>'}</td>
        <td><div class="acts"><button type="button" data-act="pw">New password</button>${a.id === me ? "" : `<button type="button" data-act="toggle">${a.disabled ? "Turn on" : "Turn off"}</button>`}</div></td>
      </tr>`,
      )
      .join("")}</tbody></table>`;
}
async function update(id, patch, okMsg) {
  try {
    await api("POST", "/api/school/accounts/update", { id, ...patch });
    msg(okMsg);
    await loadAccounts();
  } catch (e) {
    msg(e.message, true);
  }
}
function msg(text, err) {
  $("addMsg").textContent = text;
  $("addMsg").classList.toggle("err", !!err);
}
$("svAccounts").addEventListener("change", (e) => {
  const inp = e.target.closest(".lbl-in");
  if (!inp) return;
  const id = +inp.closest("tr").dataset.id;
  update(id, { label: inp.value }, "Name saved.");
});
$("svAccounts").addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const id = +b.closest("tr").dataset.id,
    a = accounts.find((x) => x.id === id);
  if (b.dataset.act === "toggle")
    return update(
      id,
      { disabled: !a.disabled },
      a.disabled ? `${a.username} can sign in again.` : `${a.username} is turned off and signed out everywhere.`,
    );
  const pw = genPassword();
  update(
    id,
    { password: pw },
    `New password for ${a.username}: ${pw}  (write it down; it is shown only now). Their other devices are signed out.`,
  );
});

function genPassword() {
  const words = [
    "mango",
    "peacock",
    "tiger",
    "lotus",
    "kite",
    "neem",
    "river",
    "monsoon",
    "banyan",
    "parrot",
    "jasmine",
    "comet",
  ];
  const r = new Uint32Array(3);
  crypto.getRandomValues(r);
  return `${words[r[0] % words.length]}-${words[r[1] % words.length]}-${100 + (r[2] % 900)}`;
}
$("addGen").addEventListener("click", () => {
  $("addPass").value = genPassword();
});
$("addRole").addEventListener("change", () => {
  const school = $("addRole").value === "school";
  $("addLabel").placeholder = school ? "Principal, or Science HOD" : "Class 4 B";
  $("addUser").placeholder = school ? "hod-science" : "room-4b";
});
$("addForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = {
    role: $("addRole").value,
    label: $("addLabel").value,
    username: $("addUser").value.trim(),
    password: $("addPass").value,
  };
  try {
    await api("POST", "/api/school/accounts", body);
    msg(`Added ${body.username}. Password: ${body.password}  (write it down; it is shown only now).`);
    $("addLabel").value = "";
    $("addUser").value = "";
    $("addPass").value = genPassword();
    await loadAccounts();
    loadUsage();
  } catch (err) {
    msg(err.message, true);
  }
});

// ══ teams ══
const TEAM_COLORS = ["#631654", "#E96E24", "#2fa86a", "#2f7fc4"];
let teams = [],
  mascots = [];
const tmsg = (t, e) => {
  $("teamMsg").textContent = t;
  $("teamMsg").classList.toggle("err", !!e);
};
const mascotImg = (t) => (t.image ? `<img src="${esc(t.image)}" alt="">` : cardArt.img(t.mascot));
async function loadTeams() {
  try {
    const d = await api("GET", "/api/school/settings");
    teams = d.teams.map((t) => ({ ...t }));
    mascots = d.mascots;
    drawTeams();
    drawLook(d.simLook || "real");
    drawLangs(d);
    brand = { ...(d.branding || {}) };
    drawBrand();
  } catch (e) {
    tmsg("Could not load teams: " + e.message, true);
  }
}
function drawTeams() {
  $("teamEdit").innerHTML = teams
    .map(
      (t, i) => `<div class="te" data-i="${i}" style="--c:${TEAM_COLORS[i]}">
        <div class="te-pic">${mascotImg(t)}</div>
        <label>Team ${i + 1}<input class="te-name" value="${esc(t.name)}" maxlength="24" /></label>
        <div class="te-gallery" role="radiogroup" aria-label="Mascot for team ${i + 1}">${mascots.map((m) => `<button type="button" data-m="${m}" aria-checked="${!t.image && t.mascot === m}">${cardArt.img(m)}</button>`).join("")}</div>
        <label class="te-up">Upload a picture<input type="file" accept="image/png,image/jpeg,image/webp" /></label>
        ${t.image ? '<button type="button" class="link-btn te-clear">Remove uploaded picture</button>' : ""}
      </div>`,
    )
    .join("");
}
$("teamEdit").addEventListener("input", (e) => {
  const inp = e.target.closest(".te-name");
  if (inp) teams[+inp.closest(".te").dataset.i].name = inp.value;
});
$("teamEdit").addEventListener("click", (e) => {
  const i = +((e.target.closest(".te") || {}).dataset || {}).i;
  const m = e.target.closest("[data-m]");
  if (m) {
    teams[i].mascot = m.dataset.m;
    delete teams[i].image;
    drawTeams();
  }
  if (e.target.closest(".te-clear")) {
    delete teams[i].image;
    drawTeams();
  }
});
// Uploaded pictures are shrunk to 240 px in the browser, so they stay small on the wall server.
$("teamEdit").addEventListener("change", async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const i = +e.target.closest(".te").dataset.i;
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 240 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    let url = c.toDataURL("image/webp", 0.85);
    if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/png");
    if (url.length > 200 * 1024) url = c.toDataURL("image/jpeg", 0.8);
    if (url.length > 200 * 1024) throw new Error("That picture is too big. Try a smaller one.");
    teams[i].image = url;
    drawTeams();
    tmsg("Picture added. Save teams to use it on the walls.");
  } catch (err) {
    tmsg(err.message || "Could not read that picture.", true);
  }
});
$("teamSave").addEventListener("click", async () => {
  try {
    const d = await api("POST", "/api/school/settings", { teams });
    teams = d.teams.map((t) => ({ ...t }));
    drawTeams();
    tmsg("Saved. Walls show the new teams the next time team play starts.");
  } catch (e) {
    tmsg(e.message, true);
  }
});
$("teamReset").addEventListener("click", async () => {
  try {
    const d = await api("POST", "/api/school/settings", { reset: true });
    teams = d.teams.map((t) => ({ ...t }));
    drawTeams();
    tmsg("Back to the default teams.");
  } catch (e) {
    tmsg(e.message, true);
  }
});

// ══ School logo ══
let brand = {};
const bmsg = (t, e) => {
  $("brandMsg").textContent = t;
  $("brandMsg").classList.toggle("err", !!e);
};
function drawBrand() {
  $("brandPreview").innerHTML = brand.logo
    ? `<img src="${esc(brand.logo)}" alt="School logo">`
    : "<span>No logo yet</span>";
  $("brandNameIn").value = brand.name || "";
  $("brandClear").hidden = !brand.logo;
}
// The logo is shrunk to 320 px in the browser; WebP keeps a clear background.
$("brandFile").addEventListener("change", async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    let url = c.toDataURL("image/webp", 0.9);
    if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/png");
    if (url.length > 300 * 1024) url = c.toDataURL("image/jpeg", 0.85);
    if (url.length > 300 * 1024) throw new Error("That picture is too big. Try a smaller one.");
    brand.logo = url;
    drawBrand();
    bmsg("Logo added. Save to show it on the sign-in pages.");
  } catch (err) {
    bmsg(err.message || "Could not read that picture.", true);
  } finally {
    e.target.value = "";
  }
});
async function saveBrand(msg) {
  try {
    const d = await api("POST", "/api/school/settings", { branding: { ...brand, name: $("brandNameIn").value } });
    brand = { ...(d.branding || {}) };
    drawBrand();
    bmsg(msg);
  } catch (err) {
    bmsg(err.message, true);
  }
}
$("brandSave").addEventListener("click", () =>
  saveBrand("Saved. Sign-in pages show it now; phones at home get it with the next sync."),
);
$("brandClear").addEventListener("click", () => {
  delete brand.logo;
  saveBrand("Logo removed.");
});

function drawLook(v) {
  $("simLook")
    .querySelectorAll("[data-look]")
    .forEach((b) => b.setAttribute("aria-checked", String(b.dataset.look === v)));
}
$("simLook").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-look]");
  if (!b) return;
  try {
    const d = await api("POST", "/api/school/settings", { simLook: b.dataset.look });
    drawLook(d.simLook);
    $("lookMsg").textContent = "Saved. Walls use this look from their next sign-in or team game.";
    $("lookMsg").classList.remove("err");
  } catch (err) {
    $("lookMsg").textContent = err.message;
    $("lookMsg").classList.add("err");
  }
});

// languages: English always; Hindi, Telugu and Urdu once MagicTouch turns them on for the school
// (owner console or licence). The school admin sees them here but cannot change them.
function drawLangs(d) {
  const on = d.languages || ["en-IN"];
  $("langsOn")
    .querySelectorAll("input[data-lang]")
    .forEach((i) => {
      i.checked = on.includes(i.dataset.lang);
      i.disabled = true;
    });
  MagicAudio.setLanguages(on);
}

// ══ boot ══
async function start() {
  const meInfo = await api("GET", "/api/auth/me");
  if (meInfo.role !== "school")
    return showAuth("This is a classroom wall login. Sign in with a school login to see the School view.");
  [LIC, CAT] = await Promise.all([api("GET", "/api/licence"), loadCatalog()]);
  $("svAuth").classList.add("hidden");
  $("svMain").classList.remove("hidden");
  $("svSchool").textContent = LIC.demo ? "Demo licence" : LIC.school;
  $("addPass").value = genPassword();
  drawPeriod();
  showTab("today");
  clearInterval(timer);
  timer = setInterval(() => {
    if (document.hidden) return;
    if (!$("tabToday").classList.contains("hidden")) loadToday();
    if (!$("tabUsage").classList.contains("hidden")) loadUsage();
  }, REFRESH_MS);
}
(async () => {
  if (!token()) return showAuth();
  try {
    await start();
  } catch (e) {
    if (e.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      showAuth();
    } else showAuth(e.message);
  }
})();

// ══ monthly principal report ══
const REPORT_SEEN_KEY = "mtReportSeen";
let rpList = null,
  rpRep = null,
  rpMonth = "";
const hrs = (sec) => {
  const h = sec / 3600;
  return (h >= 100 ? Math.round(h) : Math.round(h * 10) / 10).toLocaleString("en-IN") + " h";
};
async function loadReports() {
  try {
    rpList = await api("GET", "/api/school/reports");
    rpBrand = await api("GET", "/api/branding").catch(() => ({}));
    rpBrand = rpBrand.branding || rpBrand || {};
    rpLogo = rpBrand.logo || "";
    tdReports = rpList;
    const months = [rpList.current, ...rpList.months.map((m) => m.month).filter((m) => m !== rpList.current)];
    if (!months.includes(rpMonth)) rpMonth = rpList.months.length ? rpList.months[0].month : rpList.current;
    $("rpMonth").innerHTML = months
      .map(
        (m) =>
          `<option value="${m}"${m === rpMonth ? " selected" : ""}>${esc(monthLabel(m))}${m === rpList.current ? " (so far)" : ""}</option>`,
      )
      .join("");
    await loadReport();
  } catch (e) {
    if (e.status === 401 || e.status === 403) return showAuth(e.status === 403 ? e.message : "");
    $("rpState").textContent = "Could not load the monthly report: " + e.message;
  }
}
$("rpMonth").addEventListener("change", () => {
  rpMonth = $("rpMonth").value;
  loadReport();
});
async function loadReport() {
  $("rpState").textContent = "Loading…";
  const { report } = await api("GET", "/api/school/report?month=" + rpMonth);
  rpRep = buildMonthlyReport(report, subjectOf);
  if (rpRep.final) localStorage.setItem(REPORT_SEEN_KEY, rpRep.month);
  renderReport();
}
function renderReport() {
  const r = rpRep,
    t = r.totals;
  const made = r.madeAt ? new Date(r.madeAt) : new Date();
  const madeTxt = made.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  $("rpState").textContent = r.final ? `Final · made on ${madeTxt}` : `So far · ${fmtDay(r.from)} to today`;
  $("rpTitle").textContent = `Monthly report · ${r.label}`;
  $("rpSchool").textContent = rpBrand.name || r.school || (LIC && !LIC.demo ? LIC.school : "");
  const logo = $("rpLogo");
  logo.hidden = !rpLogo;
  if (rpLogo) logo.src = rpLogo;
  $("rpMade").innerHTML = r.final
    ? `<b>Final</b><span>Made on ${esc(madeTxt)}</span>`
    : `<b>This month so far</b><span>${esc(fmtDay(r.from))} to ${esc(fmtDay(new Date().toISOString().slice(0, 10)))}</span>`;

  const change = (now, before) => {
    if (!r.prev || !before) return "";
    const d = Math.round(((now - before) / before) * 100);
    return d >= 0
      ? `<em class="up">▲ ${d}%</em> on ${esc(monthLabel(r.prev.month))}`
      : `▼ ${-d}% on ${esc(monthLabel(r.prev.month))}`;
  };
  const pw = t.practiceWhere;
  $("rpKpis").innerHTML = [
    [
      "Teaching hours on the walls",
      hrs(t.seconds),
      change(t.seconds, r.prev && r.prev.seconds) || `${plural(t.schoolDays, "school day")} with class time`,
    ],
    [
      "Lesson-plan hours",
      hrs(t.lessonSeconds),
      `${plural(t.periodsTaught, "period")} · ${plural(t.chaptersTaught, "chapter")} taught`,
    ],
    [
      "Teachers teaching",
      `${t.teachersActive}<small> of ${t.teachers}</small>`,
      t.teachers ? `${hrs(t.teacherSeconds)} linked to teachers` : "list them under Teachers",
    ],
    ["Walls used", `${t.wallsUsed}<small> of ${t.walls}</small>`, `on ${plural(t.schoolDays, "school day")}`],
    [
      "Plan followed",
      t.planned ? pct(t.plannedTaught, t.planned) + "%" : "—",
      t.planned
        ? `${t.plannedTaught} of ${plural(t.planned, "period")} planned in My week`
        : "no week planned in My week",
    ],
    [
      "Student practice",
      t.practice.toLocaleString("en-IN"),
      t.practice ? `sets: ${pw.wall} on the wall, ${pw.app} in school, ${pw.home} at home` : "no practice set yet",
    ],
    [
      "Class quizzes",
      t.quizzes.toLocaleString("en-IN"),
      `${t.homework.toLocaleString("en-IN")} homework set · ${plural(t.tests, "test")} marked`,
    ],
    [
      "Class mastery",
      t.mastery.checked ? t.mastery.strongPct + "%" : "—",
      t.mastery.checked
        ? `Proficient or better in ${t.mastery.strong} of ${plural(t.mastery.checked, "period")}`
        : "no class quiz yet",
    ],
  ]
    .map(([k, v, sub]) => `<div class="kpi"><small>${k}</small><b>${v}</b><span>${sub}</span></div>`)
    .join("");

  // teacher hours
  const rows = [...r.teachers, ...(r.unlinked.seconds || r.unlinked.planned ? [r.unlinked] : [])];
  const maxS = Math.max(1, ...rows.map((x) => x.seconds));
  $("rpTeachers").innerHTML = rows.length
    ? `<table class="t rp-t"><thead><tr><th>Teacher</th><th>Teaching hours</th><th class="num">Lessons</th><th class="num">Activities</th><th class="num">Days</th><th>Classes</th><th class="num">Periods</th><th class="num">Plan followed</th><th class="num">Quizzes</th><th class="num">Homework</th><th class="num">Papers</th><th class="num">Mastery</th></tr></thead><tbody>${rows
        .map(
          (x) =>
            `<tr${x.id ? "" : ' class="rp-unlinked"'}><td><b>${esc(x.name)}</b>${x.subjects.length ? `<br><small>${esc(x.subjects.map((k) => REPORT_SUBJECTS[k] || k).join(", "))}</small>` : ""}</td><td class="rp-hcell"><span class="rp-hbar"><span style="transform:scaleX(${(x.seconds / maxS).toFixed(3)})"></span></span><b>${hrs(x.seconds)}</b></td><td class="num">${hrs(x.lessonSeconds)}</td><td class="num">${hrs(x.activitySeconds)}</td><td class="num">${x.days}</td><td>${esc((x.classes.length ? x.classes : x.listed).join(", ")) || "<small>—</small>"}</td><td class="num">${x.periodsTaught}</td><td class="num">${x.planned ? `${x.plannedPct}%<br><small>${x.plannedTaught} of ${x.planned}</small>` : "<small>—</small>"}</td><td class="num">${fmtN(x.quizzes)}</td><td class="num">${fmtN(x.homework)}</td><td class="num">${fmtN(x.papers)}</td><td class="num">${x.mastery.checked ? `${x.mastery.strongPct}%<br><small>${x.mastery.strong} of ${x.mastery.checked}</small>` : "<small>—</small>"}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : `<p class="empty">No teachers are listed yet. <button type="button" class="link-btn" data-go-tab="teachers">Add your teachers</button> to see each one's hours.</p>`;

  // weeks
  const maxW = Math.max(1, ...r.weeks.map((w) => w.seconds));
  $("rpWeeks").innerHTML = `<div class="hbars">${r.weeks
    .map(
      (w) =>
        `<div class="hb" data-tip="${esc(`<b>${esc(w.label)}</b>${hrs(w.seconds)} on the walls · ${hrs(w.lessonSeconds)} of lesson plans`)}"><span>${esc(w.label)}</span><span class="track"><span class="fill" style="width:${((w.seconds / maxW) * 100).toFixed(1)}%"></span></span><span class="v">${hrs(w.seconds)}</span></div>`,
    )
    .join("")}</div>`;

  $("rpAttention").innerHTML = r.attention.length
    ? r.attention
        .slice(0, 10)
        .map((a) => `<div class="td-alert ${a.level === "warn" ? "warn" : "info"}"><b>${esc(a.text)}</b></div>`)
        .join("")
    : '<div class="td-alert ok"><b>Nothing to flag this month.</b><span>Every wall was used and every teacher taught on the walls.</span></div>';

  $("rpClasses").innerHTML = r.classes.length
    ? `<table class="t"><thead><tr><th>Class wall</th><th class="num">Hours</th><th class="num">Lesson plans</th><th class="num">Days used</th><th>Teachers</th><th class="num">Chapters</th><th class="num">Practice sets</th><th class="num">Homework</th><th class="num">Tests</th><th class="num">Mastery</th></tr></thead><tbody>${r.classes
        .map(
          (c) =>
            `<tr><td><b>${esc(c.name)}</b></td><td class="num">${hrs(c.seconds)}</td><td class="num">${hrs(c.lessonSeconds)}</td><td class="num">${c.days}</td><td>${esc(c.teachers.join(", ")) || "<small>—</small>"}</td><td class="num">${c.chaptersTaught}</td><td class="num">${c.practice}</td><td class="num">${c.homework}</td><td class="num">${c.tests}</td><td class="num">${c.mastery.checked ? c.mastery.strongPct + "%" : "<small>—</small>"}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : '<p class="empty">No classroom wall login yet. Add one for each classroom under Logins.</p>';
}
const fmtN = (n) => (Number.isInteger(n) ? n : n.toFixed(1)).toLocaleString("en-IN");
let rpLogo = "",
  rpBrand = {};
$("tabReport").addEventListener("click", (e) => {
  const b = e.target.closest("[data-go-tab]");
  if (b) showTab(b.dataset.goTab);
});
$("rpPrint").addEventListener("click", () => {
  if (rpRep) window.print();
});
$("rpCsv").addEventListener("click", () => {
  if (!rpRep) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + reportCsv(rpRep).replace(/\n/g, "\r\n")], { type: "text/csv" }));
  a.download = `magictouch-monthly-report-${rpRep.month}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

// ══ teachers: who teaches which wall and subject (teacher hours) ══
let tchList = [],
  tchWalls = [];
async function loadTeachers() {
  try {
    const d = await api("GET", "/api/school/teachers");
    tchList = d.teachers.map((t) => ({ ...t, teaches: t.teaches.map((x) => ({ ...x })) }));
    tchWalls = d.walls.filter((w) => w.role === "wall" && !w.disabled);
    drawTeachers();
  } catch (e) {
    if (e.status === 401 || e.status === 403) return showAuth(e.status === 403 ? e.message : "");
    tchMsg("Could not load the teachers: " + e.message, true);
  }
}
const tchMsg = (text, bad) => {
  $("tchMsg").textContent = text;
  $("tchMsg").classList.toggle("err", !!bad);
};
function drawTeachers() {
  const wallOpts = (sel) =>
    `<option value="">Choose a classroom wall</option>` +
    tchWalls
      .map((w) => `<option value="${w.id}"${w.id === sel ? " selected" : ""}>${esc(wallName(w))}</option>`)
      .join("");
  const subjOpts = (sel) =>
    Object.entries(REPORT_SUBJECTS)
      .map(([k, v]) => `<option value="${k}"${k === sel ? " selected" : ""}>${esc(v)}</option>`)
      .join("");
  // Without classroom wall logins, teachers can still be listed by name; their classes are added later.
  const noWalls = tchWalls.length
    ? ""
    : `<div class="tch-note"><p>No classroom walls yet. You can list your teachers now and choose their classes once each classroom wall has a login.</p><button type="button" class="btn btn-line" data-go="logins">Add a wall login</button></div>`;
  $("tchList").innerHTML =
    noWalls +
    (tchList.length
      ? tchList
          .map(
            (t, i) => `<div class="tch" data-i="${i}">
        <div class="tch-head"><label>Teacher's name<input data-f="name" maxlength="${NAME_MAX}" value="${esc(t.name)}" placeholder="Mrs. Farah Khan" /></label><button type="button" class="link-btn" data-act="del">Remove teacher</button></div>
        <div class="tch-rows">${(tchWalls.length ? t.teaches : [])
          .map(
            (x, j) =>
              `<div class="tch-row" data-j="${j}"><select data-f="wall" aria-label="Classroom wall">${wallOpts(x.wall)}</select><select data-f="subject" aria-label="Subject">${subjOpts(x.subject)}</select><button type="button" class="btn btn-line tch-x" data-act="drop" aria-label="Remove this class">✕</button></div>`,
          )
          .join("")}</div>
        ${tchWalls.length ? '<button type="button" class="link-btn" data-act="row">+ Add a class and subject</button>' : ""}
      </div>`,
          )
          .join("")
      : '<p class="empty">No teachers listed yet. Add each teacher and the classes they teach.</p>');
}
$("tchList").addEventListener("input", (e) => {
  const box = e.target.closest(".tch");
  if (!box) return;
  const t = tchList[+box.dataset.i];
  const f = e.target.dataset.f;
  if (f === "name") t.name = e.target.value;
  const row = e.target.closest(".tch-row");
  if (row) {
    const x = t.teaches[+row.dataset.j];
    if (f === "wall") x.wall = e.target.value ? +e.target.value : null;
    if (f === "subject") x.subject = e.target.value;
  }
});
$("tchList").addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go) return showTab(go.dataset.go);
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const box = b.closest(".tch");
  const t = tchList[+box.dataset.i];
  if (b.dataset.act === "del") tchList.splice(+box.dataset.i, 1);
  if (b.dataset.act === "row") t.teaches.push({ wall: null, subject: "maths" });
  if (b.dataset.act === "drop") t.teaches.splice(+b.closest(".tch-row").dataset.j, 1);
  drawTeachers();
});
$("tchAdd").addEventListener("click", () => {
  const teaches = tchWalls.length ? [{ wall: tchWalls.length === 1 ? tchWalls[0].id : null, subject: "all" }] : [];
  tchList.push({ name: "", teaches });
  tchMsg("");
  drawTeachers();
  const last = $("tchList").querySelector(".tch:last-child input");
  if (last) last.focus();
});
$("tchSave").addEventListener("click", async () => {
  const list = tchList
    .filter((t) => t.name.trim() || t.teaches.some((x) => x.wall))
    .map((t) => ({
      ...(t.id ? { id: t.id } : {}),
      name: t.name.trim(),
      // only walls that still have a login (a removed wall would make the whole save fail)
      teaches: t.teaches.filter((x) => x.wall && tchWalls.some((w) => w.id === x.wall)),
    }));
  if (list.some((t) => !t.name)) return tchMsg("Give every teacher a name.", true);
  try {
    const d = await api("POST", "/api/school/teachers", { teachers: list });
    tchList = d.teachers;
    drawTeachers();
    tchMsg(`Saved ${plural(d.teachers.length, "teacher")}. The monthly report uses them from now on.`);
  } catch (e) {
    tchMsg(e.message, true);
  }
});

// ══ online features (student side, phase 6) ══
const when = (iso) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "never";
function drawOnline(o) {
  $("onUrl").value = o.url;
  $("onSchool").value = o.school;
  $("onKey").placeholder = o.keySet ? "Saved (type again only to change it)" : "From MagicTouch";
  $("onSave").textContent = o.on ? "Save" : "Turn online features on";
  $("onNow").classList.toggle("hidden", !o.on);
  $("onOff").classList.toggle("hidden", !o.on);
  const st = o.status || {};
  $("onState").className = "sv-online-state " + (o.on ? (st.error ? "bad" : "good") : "");
  $("onState").textContent = !o.on
    ? "Online features are off. Nothing leaves this computer."
    : st.error
      ? `On, but the last sync did not work: ${st.error} Last good sync: ${when(st.lastOk)}.`
      : `On. Last sync: ${when(st.lastOk)}. Changes from home taken in: ${st.received || 0}.`;
  $("onHome").classList.toggle("hidden", !o.home);
  $("onHome").innerHTML = o.home
    ? `<p><b>Students at home:</b> <span>${esc(o.home.tutor)}</span></p><p><b>Parents:</b> <span>${esc(o.home.parent)}</span></p>
       <p class="sv-help">New sign-in cards and parent letters print these addresses too.</p>`
    : "";
}
async function loadOnline() {
  try {
    drawOnline(await api("GET", "/api/school/online"));
  } catch (e) {
    $("onMsg").textContent = e.message;
  }
}
$("onForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("onMsg").textContent = "Connecting…";
  try {
    const body = { on: true, url: $("onUrl").value.trim(), school: $("onSchool").value.trim() };
    if ($("onKey").value.trim()) body.key = $("onKey").value.trim();
    const o = await api("POST", "/api/school/online", body);
    $("onKey").value = "";
    $("onMsg").textContent = o.status && o.status.error ? "" : "Saved.";
    drawOnline(o);
  } catch (err) {
    $("onMsg").textContent = err.message;
  }
});
$("onNow").addEventListener("click", async () => {
  $("onMsg").textContent = "Syncing…";
  try {
    drawOnline(await api("POST", "/api/school/online/now"));
    $("onMsg").textContent = "";
  } catch (err) {
    $("onMsg").textContent = err.message;
  }
});
$("onOff").addEventListener("click", async () => {
  try {
    drawOnline(await api("POST", "/api/school/online", { on: false }));
    $("onMsg").textContent = "Online features are off. The cloud copy stays as it was until you turn them on again.";
  } catch (err) {
    $("onMsg").textContent = err.message;
  }
});
