// The parent page (student side, phase 5): pure functions shared by the server
// (server/parent-api.js), the parent page (parent/parent.js) and the tests.
//
// A parent signs in with the 10-letter parent code printed on the school's letter. They see only
// their own child: what was taught in class, homework, practice levels per chapter, this week's
// practice, test marks next to the class average, and the teacher's note. They can also answer the
// consent letter online (agree, say no, or change their mind later).
import { RELATIONS, ROSTER, cleanText } from "./roster.js";
import { markPercent } from "./classwork.js";
import { packFits } from "./tutor.js";

export const PARENT = {
  sessionDays: 90,
  childrenMax: 6, // children one phone can follow
  failsPerIp: 10, // wrong codes per 15 minutes from one network
  failWindowMs: 15 * 60 * 1000,
  inClassDays: 7,
  recentMax: 8,
};

/** Problems with a parent's own answer on the parent page (empty = fine). */
export function parentConsentProblems(c) {
  if (!c || typeof c !== "object") return ["send your answer"];
  const p = [];
  if (!["given", "refused", "withdrawn"].includes(c.status)) p.push("choose I agree or I do not agree");
  if (!cleanText(c.by, ROSTER.parentNameMax)) p.push("type your name");
  if (!RELATIONS[c.relation]) p.push("choose mother, father or guardian");
  return p;
}

/**
 * This week's practice and last week's, over every subject.
 * work: { "<pack>.<chapter>": [{ day, seconds }] }; week, lastWeek: Monday day keys.
 */
export function weekSummary(work, week, lastWeek) {
  const out = { sets: 0, minutes: 0, days: [], lastSets: 0 };
  let secs = 0;
  const days = new Set();
  for (const list of Object.values(work || {}))
    for (const r of list) {
      if (r.day >= week) {
        out.sets++;
        secs += r.seconds || 0;
        days.add(r.day);
      } else if (r.day >= lastWeek) out.lastSets++;
    }
  out.minutes = Math.round(secs / 60);
  out.days = [...days].sort();
  return out;
}

/**
 * The child's marks in the school's tests, newest first, each with the class average (of the
 * students who sat it). Tests the child has no mark in are left out.
 */
export function testSummary(tests, studentId) {
  const out = [];
  for (const t of tests || []) {
    if (!t.marks || !(studentId in t.marks)) continue;
    const sat = Object.values(t.marks).filter((m) => typeof m === "number");
    const avg = sat.length ? sat.reduce((a, b) => a + b, 0) / sat.length : null;
    const m = t.marks[studentId];
    out.push({
      name: t.name,
      date: t.date,
      max: t.max,
      mark: m,
      percent: markPercent(m, t.max),
      classPercent: avg === null ? null : markPercent(avg, t.max),
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Chapters shown on the class's wall in the last days, from the wall's daily usage totals
 * (app "lesson:<board>.<pack>.<chapter>.<period>[.<phase>]"), only for subjects of the child's class.
 * → [{ day, pack, chapter }] newest first, one line per chapter and day.
 */
export function taughtInClass(rows, section, fromDay) {
  const seen = new Set();
  const out = [];
  for (const r of rows || []) {
    if (r.day < fromDay || !String(r.app).startsWith("lesson:")) continue;
    const [board, file, chapter] = String(r.app).slice(7).split(".");
    if (!board || !file || !chapter) continue;
    const pack = `${board}.${file}`;
    if (!packFits(pack, section)) continue;
    const k = `${r.day}|${pack}|${chapter}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ day: r.day, pack, chapter });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day) || a.pack.localeCompare(b.pack));
}

/** The newest practice results over every chapter: [{ pack, chapter, day, score, total, where }]. */
export function recentPractice(work, max = PARENT.recentMax) {
  const all = [];
  for (const [key, list] of Object.entries(work || {})) {
    const i = key.lastIndexOf(".");
    const pack = key.slice(0, i);
    const chapter = key.slice(i + 1);
    list.forEach((r, n) =>
      all.push({ pack, chapter, day: r.day, score: r.score, total: r.total, where: r.where || "app", n }),
    );
  }
  return all
    .sort((a, b) => b.day.localeCompare(a.day) || b.n - a.n)
    .slice(0, max)
    .map(({ n, ...r }) => r);
}
