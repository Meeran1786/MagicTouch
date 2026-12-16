// MagicTouch School view · Monthly principal report (pure functions, also used by the server and
// the tests). The server gathers a month's figures (server/api.js "monthData": wall time per day and
// activity, quizzes, practice sets, homework, tests, papers, My week plans, the class's mastery) and
// freezes them when the month is over. This module turns those figures into the report: each
// teacher's teaching hours, every class wall, weeks, and what needs the principal's attention.
//
// Teacher hours: the school lists its teachers (School view → Teachers) with the walls and subjects
// each one teaches. Time a lesson or activity is on a wall goes to the teacher of that wall and
// subject; a teacher listed for "All subjects" on a wall (the class teacher) gets that wall's other
// time. Two teachers listed for the same wall and subject share it equally. Time no teacher is listed
// for shows as "Not linked to a teacher", so the totals always add up. Nothing is about a child.
import { parseLessonRef, masterySummary, MASTERY_LEVELS } from "./curriculum-schema.js";
import { periodRef } from "./schedule.js";

export const TEACHERS_MAX = 150;
export const TEACHES_MAX = 40; // walls × subjects one teacher may be listed for
export const NAME_MAX = 60;
export const REPORTS_KEEP = 24; // frozen months kept
// Subjects a teacher can be listed for on a wall. "all" = class teacher: every subject on that wall
// that no other teacher is listed for.
export const REPORT_SUBJECTS = {
  all: "All subjects (class teacher)",
  maths: "Maths",
  science: "Science",
  physics: "Physics",
  chemistry: "Chemistry",
  biology: "Biology",
  social: "Social Science",
  economics: "Economics",
  english: "English",
  hindi: "Hindi",
  sanskrit: "Sanskrit",
  accountancy: "Accountancy",
  "business-studies": "Business Studies",
  history: "History",
  "political-science": "Political Science",
  geography: "Geography",
  sociology: "Sociology",
  psychology: "Psychology",
  "computer-science": "Computer Science",
  "informatics-practices": "Informatics Practices",
  evs: "EVS",
  early: "Early years",
};
const EARLY = new Set(["letters", "numbers", "colours", "nature", "play", "world", "early"]);
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID_RE = /^t[a-z0-9]{2,16}$/;
const CONTROL = /[^\x20-￿]/g;

// ── months ──
export const isMonth = (m) => typeof m === "string" && MONTH_RE.test(m);
export const monthOf = (day) => String(day).slice(0, 7);
/** First and last day of a month: ["2026-11-01", "2026-11-30"]. */
export function monthRange(month) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, "0")}`];
}
export function shiftMonth(month, n) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const MONTH_FMT = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const SHORT_MONTH = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
export const monthLabel = (month) => MONTH_FMT.format(new Date(month + "-01T00:00:00Z"));
/** Every day of a month as "YYYY-MM-DD". */
export function monthDays(month) {
  const [from, to] = monthRange(month);
  const out = [];
  for (let t = Date.parse(from + "T00:00:00Z"); t <= Date.parse(to + "T00:00:00Z"); t += 864e5)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

// ── the school's teachers ──
/** The teachers list sent by the School view, cleaned; null when something is wrong. */
export function cleanTeachers(list, wallIds) {
  if (!Array.isArray(list) || list.length > TEACHERS_MAX) return null;
  const walls = new Set((wallIds || []).map(Number));
  const ids = new Set();
  const out = [];
  for (const t of list) {
    if (!t || typeof t !== "object") return null;
    const name = String(t.name || "")
      .replace(/[<>]/g, "")
      .replace(CONTROL, "")
      .trim()
      .slice(0, NAME_MAX);
    if (!name) return null;
    let id = String(t.id || "");
    if (!ID_RE.test(id) || ids.has(id)) id = newTeacherId(ids);
    ids.add(id);
    const teaches = [];
    const seen = new Set();
    for (const x of Array.isArray(t.teaches) ? t.teaches : []) {
      const wall = Number(x && x.wall);
      const subject = String((x && x.subject) || "");
      if (!walls.has(wall) || !REPORT_SUBJECTS[subject]) return null;
      const k = `${wall}|${subject}`;
      if (seen.has(k)) continue;
      seen.add(k);
      teaches.push({ wall, subject });
    }
    if (teaches.length > TEACHES_MAX) return null;
    out.push({ id, name, teaches });
  }
  return out;
}
function newTeacherId(taken) {
  for (;;) {
    const id = "t" + Math.random().toString(36).slice(2, 9);
    if (!taken.has(id)) return id;
  }
}

/** The subject of a wall activity: a lesson's pack subject, else the activity catalogue's. */
export function subjectOfApp(app, catalogSubject) {
  const a = String(app || "");
  if (a.startsWith("lesson:")) {
    const r = parseLessonRef(a.slice(7));
    return r ? packSubject(r.pack) : "other";
  }
  const s = (catalogSubject && catalogSubject(a)) || "other";
  return EARLY.has(s) ? "early" : s;
}
/** "class-10-science" → "science". */
export const packSubject = (pack) => {
  const m = /^(?:class-\d+|inter-[12]|[a-z]+)-([a-z]+)$/.exec(String(pack || ""));
  return m ? m[1] : "other";
};
/** "<board>.<pack>" or "<board>.<pack>.<chapter>…" → subject. */
const subjectOfPackKey = (key) => packSubject(String(key || "").split(".")[1]);

/** Who teaches `subject` on `wall`: teacher ids (a subject teacher first, else the class teacher). */
export function teachersFor(teachers, wall, subject) {
  const direct = [],
    whole = [];
  for (const t of teachers || [])
    for (const x of t.teaches || [])
      if (x.wall === wall) {
        if (x.subject === subject) direct.push(t.id);
        else if (x.subject === "all") whole.push(t.id);
      }
  return [...new Set(direct.length ? direct : whole)];
}

// ── the report ──
const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);
const strongOf = (levels) => levels.filter((l) => l >= 3).length;

/**
 * The monthly report from a month's figures (see server/api.js monthData):
 * { month, label, from, to, final, madeAt, totals, prev, teachers[], unlinked, classes[], weeks[],
 *   attention[] }. `catalogSubject(app)` gives an activity's subject (the School view's catalogue).
 */
export function buildMonthlyReport(snap, catalogSubject = () => "other") {
  const s = snap || {};
  const teachers = s.teachers || [];
  const walls = (s.walls || []).filter((w) => (w.role || "wall") === "wall");
  const wallName = new Map(walls.map((w) => [w.id, w.label || w.username]));
  const NONE = "";
  // per teacher id ("" = not linked to a teacher)
  const T = new Map();
  const tRow = (id) => {
    if (!T.has(id))
      T.set(id, {
        seconds: 0,
        lessonSeconds: 0,
        sessions: 0,
        days: new Set(),
        walls: new Set(),
        subjects: new Set(),
        periods: new Set(),
        chapters: new Set(),
        quizzes: 0,
        practice: 0,
        homework: 0,
        papers: 0,
        planned: 0,
        plannedTaught: 0,
        levels: [],
      });
    return T.get(id);
  };
  teachers.forEach((t) => tRow(t.id));
  const owners = (wall, subject) => {
    const ids = teachersFor(teachers, wall, subject);
    return ids.length ? ids : [NONE];
  };
  // per wall
  const W = new Map();
  const wRow = (id) => {
    if (!W.has(id))
      W.set(id, {
        seconds: 0,
        lessonSeconds: 0,
        days: new Set(),
        teachers: new Set(),
        chapters: new Set(),
        periods: new Set(),
        quizzes: 0,
        practice: 0,
        homework: 0,
        tests: 0,
        papers: 0,
        levels: [],
      });
    return W.get(id);
  };
  walls.forEach((w) => wRow(w.id));
  const schoolDays = new Set();
  const weekSecs = new Map(),
    weekLesson = new Map();
  const taughtOn = new Set(); // "<wall>|<day>|<period ref>"
  let lessons = 0;

  for (const r of s.usage || []) {
    if (!wallName.has(r.wall)) continue;
    const subject = subjectOfApp(r.app, catalogSubject);
    const isLesson = String(r.app).startsWith("lesson:");
    const ref = isLesson ? parseLessonRef(String(r.app).slice(7)) : null;
    const ids = owners(r.wall, subject);
    const share = r.seconds / ids.length;
    for (const id of ids) {
      const t = tRow(id);
      t.seconds += share;
      t.sessions += (r.sessions || 0) / ids.length;
      t.days.add(r.day);
      t.walls.add(r.wall);
      if (subject !== "other") t.subjects.add(subject);
      if (isLesson) {
        t.lessonSeconds += share;
        if (ref) {
          t.periods.add(`${r.wall}|${ref.board}.${ref.pack}.${ref.chapter}.${ref.topic}`);
          t.chapters.add(`${r.wall}|${ref.board}.${ref.pack}.${ref.chapter}`);
        }
      }
      if (id !== NONE) wRow(r.wall).teachers.add(id);
    }
    const w = wRow(r.wall);
    w.seconds += r.seconds;
    w.days.add(r.day);
    schoolDays.add(r.day);
    const wk = weekOf(r.day, s.month);
    add(weekSecs, wk, r.seconds);
    if (isLesson) {
      lessons += r.sessions || 0;
      w.lessonSeconds += r.seconds;
      add(weekLesson, wk, r.seconds);
      if (ref) {
        w.periods.add(`${ref.board}.${ref.pack}.${ref.chapter}.${ref.topic}`);
        w.chapters.add(`${ref.board}.${ref.pack}.${ref.chapter}`);
        taughtOn.add(`${r.wall}|${r.day}|${ref.board}.${ref.pack}.${ref.chapter}.${ref.topic}`);
      }
    }
  }
  // work that belongs to a wall and a subject: quizzes, practice, homework, papers
  const count = (list, key, field) => {
    for (const x of list || []) {
      if (!wallName.has(x.wall)) continue;
      const ids = owners(x.wall, subjectOfPackKey(x[key]));
      for (const id of ids) tRow(id)[field] += 1 / ids.length;
      wRow(x.wall)[field] += 1;
    }
  };
  count(s.quizzes, "lesson", "quizzes");
  count(s.practice, "pack", "practice");
  count(s.homework, "pack", "homework");
  count(s.papers, "pack", "papers");
  for (const x of s.tests || []) if (wallName.has(x.wall)) wRow(x.wall).tests += 1;
  // My week: periods planned on school days of this month, and which were opened that day
  for (const p of s.planned || []) {
    if (!wallName.has(p.wall)) continue;
    const ref = periodRef(p.ref);
    if (!ref) continue;
    const done = taughtOn.has(`${p.wall}|${p.day}|${ref}`);
    for (const id of owners(p.wall, subjectOfPackKey(ref))) {
      const t = tRow(id);
      t.planned++;
      if (done) t.plannedTaught++;
    }
  }
  // the class's mastery (as on the day the report was made), per period with a quiz or practice
  for (const [wallKey, levels] of Object.entries(s.mastery || {})) {
    const wall = Number(wallKey);
    if (!wallName.has(wall)) continue;
    for (const [lesson, lv] of Object.entries(levels)) {
      const level = Math.min(MASTERY_LEVELS.length - 1, Math.max(0, lv | 0));
      wRow(wall).levels.push(level);
      for (const id of owners(wall, subjectOfPackKey(lesson))) tRow(id).levels.push(level);
    }
  }

  const masteryOf = (levels) => ({
    ...masterySummary(levels),
    checked: levels.length,
    strong: strongOf(levels),
    strongPct: pct(strongOf(levels), levels.length),
  });
  const round = (n) => Math.round(n * 10) / 10;
  const teacherRow = (t, id, name) => ({
    id,
    name,
    seconds: Math.round(t.seconds),
    lessonSeconds: Math.round(t.lessonSeconds),
    activitySeconds: Math.round(t.seconds - t.lessonSeconds),
    sessions: round(t.sessions),
    days: t.days.size,
    classes: [...t.walls].map((w) => wallName.get(w)).sort(),
    listed: id
      ? [...new Set((teachers.find((x) => x.id === id) || { teaches: [] }).teaches.map((x) => wallName.get(x.wall)))]
          .filter(Boolean)
          .sort()
      : [],
    subjects: [...t.subjects].sort(),
    periodsTaught: t.periods.size,
    chaptersTaught: t.chapters.size,
    quizzes: round(t.quizzes),
    practice: round(t.practice),
    homework: round(t.homework),
    papers: round(t.papers),
    planned: t.planned,
    plannedTaught: t.plannedTaught,
    plannedPct: t.planned ? pct(t.plannedTaught, t.planned) : null,
    mastery: masteryOf(t.levels),
  });
  const teacherRows = teachers
    .map((t) => teacherRow(tRow(t.id), t.id, t.name))
    .sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name));
  const unlinked = teacherRow(tRow(NONE), "", "Not linked to a teacher");

  const tName = new Map(teachers.map((t) => [t.id, t.name]));
  const classes = walls
    .map((wl) => {
      const w = wRow(wl.id);
      return {
        wall: wl.id,
        name: wallName.get(wl.id),
        seconds: w.seconds,
        lessonSeconds: w.lessonSeconds,
        days: w.days.size,
        teachers: [...w.teachers].map((id) => tName.get(id)).filter(Boolean),
        chaptersTaught: w.chapters.size,
        periodsTaught: w.periods.size,
        quizzes: w.quizzes,
        practice: w.practice,
        homework: w.homework,
        tests: w.tests,
        papers: w.papers,
        mastery: masteryOf(w.levels),
      };
    })
    .sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name, "en", { numeric: true }));

  const weeks = [...new Set(monthDays(s.month || "2026-01").map((d) => weekOf(d, s.month)))].map((wk) => ({
    week: wk,
    label: weekLabel(wk, s.month),
    seconds: weekSecs.get(wk) || 0,
    lessonSeconds: weekLesson.get(wk) || 0,
  }));

  const allLevels = [...W.values()].flatMap((w) => w.levels);
  const practiceWhere = { wall: 0, app: 0, home: 0 }; // app = MagicTutor in school (lab)
  for (const x of s.practice || [])
    if (wallName.has(x.wall)) practiceWhere[x.where in practiceWhere ? x.where : "app"]++;
  const totals = {
    seconds: classes.reduce((a, c) => a + c.seconds, 0),
    lessonSeconds: classes.reduce((a, c) => a + c.lessonSeconds, 0),
    teacherSeconds: teacherRows.reduce((a, t) => a + t.seconds, 0),
    schoolDays: schoolDays.size,
    walls: walls.length,
    wallsUsed: classes.filter((c) => c.seconds > 0).length,
    teachers: teachers.length,
    teachersActive: teacherRows.filter((t) => t.seconds > 0).length,
    lessons,
    periodsTaught: classes.reduce((a, c) => a + c.periodsTaught, 0),
    chaptersTaught: classes.reduce((a, c) => a + c.chaptersTaught, 0),
    quizzes: classes.reduce((a, c) => a + c.quizzes, 0),
    practice: classes.reduce((a, c) => a + c.practice, 0),
    practiceWhere,
    homework: classes.reduce((a, c) => a + c.homework, 0),
    tests: classes.reduce((a, c) => a + c.tests, 0),
    papers: classes.reduce((a, c) => a + c.papers, 0),
    planned: teacherRows.reduce((a, t) => a + t.planned, 0) + unlinked.planned,
    plannedTaught: teacherRows.reduce((a, t) => a + t.plannedTaught, 0) + unlinked.plannedTaught,
    mastery: masteryOf(allLevels),
  };

  return {
    month: s.month,
    label: s.month ? monthLabel(s.month) : "",
    from: s.from,
    to: s.to,
    final: !!s.final,
    madeAt: s.madeAt || null,
    school: s.school || "",
    totals,
    prev: s.prev || null,
    teachers: teacherRows,
    unlinked,
    classes,
    weeks,
    attention: attention({ totals, teacherRows, unlinked, classes, teachers }),
  };
}

// Weeks of the month: week 1 holds the 1st, a new week starts each Monday.
function weekOf(day, month) {
  const first = Date.parse((month || monthOf(day)) + "-01T00:00:00Z");
  const dow1 = (new Date(first).getUTCDay() + 6) % 7; // Monday 0
  const n = Math.round((Date.parse(day + "T00:00:00Z") - first) / 864e5);
  return 1 + Math.floor((n + dow1) / 7);
}
function weekLabel(wk, month) {
  const days = monthDays(month).filter((d) => weekOf(d, month) === wk);
  const f = (d) => String(+d.slice(8));
  const mon = SHORT_MONTH.format(new Date(month + "-01T00:00:00Z"));
  const a = f(days[0]),
    b = f(days[days.length - 1]);
  return `Week ${wk} (${a === b ? a : `${a}–${b}`} ${mon})`;
}

/** What the principal should look at, most important first: [{ level: "warn" | "info", text }]. */
function attention({ totals, teacherRows, unlinked, classes, teachers }) {
  const out = [];
  const h = (sec) => (sec / 3600).toFixed(1);
  if (!teachers.length)
    out.push({
      level: "warn",
      text: "No teachers are listed yet. Add them under Teachers so wall time counts as each teacher's hours.",
    });
  else if (unlinked.seconds >= 1800)
    out.push({
      level: "warn",
      text: `${h(unlinked.seconds)} h of wall time is not linked to a teacher. List who teaches each wall and subject under Teachers.`,
    });
  for (const c of classes)
    if (c.seconds === 0) out.push({ level: "warn", text: `${c.name}: the wall was not used this month.` });
    else if (totals.schoolDays >= 5 && c.days < totals.schoolDays * 0.4)
      out.push({
        level: "info",
        text: `${c.name}: used on ${c.days} of ${totals.schoolDays} school days.`,
      });
  for (const t of teacherRows) {
    if (t.seconds === 0 && totals.seconds > 0)
      out.push({ level: "info", text: `${t.name}: no teaching time on the walls this month.` });
    else if (t.planned >= 5 && t.plannedPct < 60)
      out.push({
        level: "info",
        text: `${t.name}: ${t.plannedTaught} of ${t.planned} periods planned in My week were taught on the wall.`,
      });
  }
  for (const c of classes)
    if (c.mastery.checked >= 3 && c.mastery.strongPct < 25)
      out.push({
        level: "info",
        text: `${c.name}: the class is Proficient or better in ${c.mastery.strong} of ${c.mastery.checked} periods checked.`,
      });
  return out;
}

/** The teacher hours as CSV (one row per teacher, then the classes). */
export function reportCsv(rep) {
  const q = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const hrs = (sec) => (sec / 3600).toFixed(2);
  const lines = [
    [`MagicTouch monthly report`, rep.label, rep.school].map(q).join(","),
    "",
    [
      "Teacher",
      "Teaching hours",
      "Lesson hours",
      "Activity hours",
      "Days",
      "Classes",
      "Periods taught",
      "Chapters taught",
      "Planned periods",
      "Planned periods taught",
      "Class quizzes",
      "Practice sets",
      "Homework set",
      "Papers made",
      "Mastery (Proficient or better, %)",
    ].join(","),
  ];
  for (const t of [...rep.teachers, ...(rep.unlinked.seconds ? [rep.unlinked] : [])])
    lines.push(
      [
        t.name,
        hrs(t.seconds),
        hrs(t.lessonSeconds),
        hrs(t.activitySeconds),
        t.days,
        t.classes.join("; "),
        t.periodsTaught,
        t.chaptersTaught,
        t.planned,
        t.plannedTaught,
        t.quizzes,
        t.practice,
        t.homework,
        t.papers,
        t.mastery.checked ? t.mastery.strongPct : "",
      ]
        .map(q)
        .join(","),
    );
  lines.push(
    "",
    [
      "Class wall",
      "Hours",
      "Lesson hours",
      "Days used",
      "Teachers",
      "Chapters taught",
      "Practice sets",
      "Homework",
      "Tests",
    ].join(","),
  );
  for (const c of rep.classes)
    lines.push(
      [
        c.name,
        hrs(c.seconds),
        hrs(c.lessonSeconds),
        c.days,
        c.teachers.join("; "),
        c.chaptersTaught,
        c.practice,
        c.homework,
        c.tests,
      ]
        .map(q)
        .join(","),
    );
  return lines.join("\n") + "\n";
}
