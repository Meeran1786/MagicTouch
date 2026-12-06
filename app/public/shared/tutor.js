// MagicTutor: a student's own practice on a phone or a school computer. Pure functions, shared by the
// server (server/student-api.js), the student app (tutor/tutor.js) and the tests.
//
// A student's level in a chapter uses the same five levels and the same rule as Class mastery
// (masteryLevel in curriculum-schema.js): a strong set (4 of 5 and the hard question right without a
// hint) makes the chapter Proficient, a second strong set on a later day makes it Mastered.
import { masteryLevel, MASTERY_LEVELS } from "./curriculum-schema.js";

export const PIN_LEN = 4;
export const TUTOR = {
  keep: 20, // practice results kept per student and chapter
  pinFails: 5, // wrong PINs before a student waits
  pinWindowMs: 15 * 60 * 1000,
  sessionDays: 30,
  secondsMax: 60 * 60,
};

export const pinOk = (p) => new RegExp(`^\\d{${PIN_LEN}}$`).test(String(p ?? ""));
/** A PIN that isn't too easy to guess: no 1234, 0000 or 2580 style. */
export function makePin(randomInt) {
  for (;;) {
    const p = String(randomInt(0, 10 ** PIN_LEN)).padStart(PIN_LEN, "0");
    if (/^(\d)\1+$/.test(p)) continue;
    if ("0123456789".includes(p) || "9876543210".includes(p)) continue;
    return p;
  }
}

/** "<board>.<level>-<subject>" packs belong to a section of that board and class. */
export const packFits = (packKey, section) =>
  !!section && typeof packKey === "string" && packKey.startsWith(`${section.board}.${section.level}-`);

/** A typed answer to a say-it question, compared leniently: case, spaces, dots and dashes ignored. */
export function sameAnswer(typed, answer) {
  const n = (s) =>
    String(s ?? "")
      .toLowerCase()
      .replace(/\s*\(.*?\)\s*$/, "")
      .replace(/[\s.\-–—'’"]/g, "")
      .replace(/−/g, "-");
  const t = n(typed);
  return (
    !!t &&
    (t === n(answer) ||
      String(answer)
        .split(/\s*\/\s*|\s+or\s+/i)
        .some((a) => n(a) === t))
  );
}

/** The level (index into MASTERY_LEVELS) a list of results gives, oldest first. */
export const tutorLevel = (results) => masteryLevel(results);
export const levelKey = (i) => MASTERY_LEVELS[i].key;
export const levelText = (i) => MASTERY_LEVELS[i].label;

/**
 * Which chapter to practise next: the first chapter the teacher has planned this week (from the
 * wall's week schedule) that is not Mastered yet, else the first chapter not yet Proficient in pack order.
 * chapters: [{ id }], levels: { <chapter id>: level index }, planned: [chapter id] in schedule order.
 * → chapter id or null when everything is Proficient or better.
 */
export function upNext(chapters, levels, planned = []) {
  const lv = (id) => levels[id] || 0;
  const ids = new Set(chapters.map((c) => c.id));
  const week = planned.find((id) => ids.has(id) && lv(id) < 4);
  if (week) return week;
  const next = chapters.find((c) => lv(c.id) < 3);
  return next ? next.id : null;
}

/** Problems with a practice result a student's app sends (empty = fine). */
export function practiceProblems(r) {
  if (!r || typeof r !== "object") return ["result is missing"];
  const out = [];
  const n = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  if (!n(r.total, 10) || r.total < 1) out.push("total must be 1 to 10");
  if (!n(r.score, 10) || r.score > r.total) out.push("score must be 0 to total");
  if (!n(r.hardTotal, 10) || r.hardTotal > r.total) out.push("hardTotal must be 0 to total");
  if (!n(r.hard, 10) || r.hard > r.hardTotal || r.hard > r.score) out.push("hard must be 0 to hardTotal");
  if (!n(r.hints, 30)) out.push("hints must be 0 to 30");
  if (!n(r.seconds, TUTOR.secondsMax)) out.push("seconds out of range");
  return out;
}
