// Classwork for a section (student side, phase 4): homework set from a chapter, and marks of the
// school's own tests. Pure functions, shared by the server (server/roster-api.js), the Classes page,
// MagicTutor and the tests.
import { cleanText } from "./roster.js";
import { packFits } from "./tutor.js";

export const CLASSWORK = {
  assignmentsMax: 300, // per section, newest kept
  testsMax: 100,
  noteMax: 200,
  testNameMax: 60,
  setsMax: 5,
  maxMarksMax: 500,
};
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CHAPTER_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PACK_RE = /^[a-z0-9-]{1,20}\.[a-z0-9-]{1,40}$/;

/** Problems with homework a teacher sets (empty = fine). section: the section it is for. */
export function assignmentProblems(a, section) {
  if (!a || typeof a !== "object") return ["send the homework"];
  const p = [];
  if (!PACK_RE.test(String(a.pack || "")) || !packFits(a.pack, section)) p.push("choose a subject of this class");
  if (!CHAPTER_RE.test(String(a.chapter || "")) || String(a.chapter).length > 80) p.push("choose the chapter");
  if (!Number.isInteger(a.sets) || a.sets < 1 || a.sets > CLASSWORK.setsMax)
    p.push(`ask for 1 to ${CLASSWORK.setsMax} practice sets`);
  if (!DAY_RE.test(String(a.due || ""))) p.push("choose the day it is due");
  return p;
}
export const cleanAssignment = (a) => ({
  pack: a.pack,
  chapter: a.chapter,
  sets: a.sets,
  due: a.due,
  note: cleanText(a.note, CLASSWORK.noteMax),
});

/**
 * How far a student is with one homework: { sets: done, need, done: bool, late: bool }.
 * results: the student's practice results for that chapter ({ day }), set from the day it was given.
 */
export function assignmentStatus(a, results, today) {
  const from = String(a.created || "").slice(0, 10);
  const counted = (results || []).filter((r) => r.day >= from);
  const onTime = counted.filter((r) => r.day <= a.due).length;
  const sets = counted.length;
  return {
    sets,
    need: a.sets,
    done: sets >= a.sets,
    late: onTime < a.sets && sets >= a.sets,
    overdue: sets < a.sets && today > a.due,
  };
}

/** Problems with a test's marks (empty = fine). */
export function testProblems(t) {
  if (!t || typeof t !== "object") return ["send the test"];
  const p = [];
  if (!cleanText(t.name, CLASSWORK.testNameMax)) p.push("give the test a name, for example Unit Test 1");
  if (!DAY_RE.test(String(t.date || ""))) p.push("choose the date of the test");
  if (typeof t.max !== "number" || !(t.max > 0) || t.max > CLASSWORK.maxMarksMax)
    p.push(`maximum marks must be 1 to ${CLASSWORK.maxMarksMax}`);
  if (t.marks !== undefined && (typeof t.marks !== "object" || Array.isArray(t.marks) || t.marks === null))
    p.push("marks must be a list per student");
  else
    for (const [id, m] of Object.entries(t.marks || {}))
      if (m !== null && m !== "AB" && !(typeof m === "number" && m >= 0 && m <= t.max && Math.round(m * 2) === m * 2))
        p.push(`a mark for ${id} is out of range (0 to ${t.max}, halves allowed, AB for absent)`);
  return p;
}

/** A pupil's marks as a percentage, or null when absent or not entered. */
export const markPercent = (m, max) => (typeof m === "number" && max > 0 ? Math.round((m / max) * 100) : null);

/**
 * Who needs help first: lower average chapter level, then fewer sets this week. rows: [{ levels: { ch: n }, week }]
 * (chapters with no practice count as 0). Returns a new array.
 */
export function needsHelpFirst(rows, chapterIds) {
  const avg = (r) => chapterIds.reduce((n, id) => n + (r.levels[id] || 0), 0) / Math.max(1, chapterIds.length);
  return rows.slice().sort((a, b) => avg(a) - avg(b) || (a.week || 0) - (b.week || 0));
}

/** CSV text (Excel-friendly, with a BOM) from rows of cells. */
export function toCsv(rows) {
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
