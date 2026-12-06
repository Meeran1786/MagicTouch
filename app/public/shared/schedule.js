// MagicTeacher: a wall's weekly teaching schedule (pure functions, also used by the server and
// the tests). A week starts on Monday and has six school days; each day holds up to 8 period
// plans as lesson refs "<board>.<pack>.<chapter>.<period>". Kept per wall login, one wall = one class.
import { parseLessonRef } from "./curriculum-schema.js";

export const SCHOOL_DAYS = 6;
export const DAY_MAX = 8;
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const at = (key) => new Date(key + "T00:00:00Z");
const keyOf = (d) => d.toISOString().slice(0, 10);

/** The Monday of the week that holds this day ("YYYY-MM-DD"); a Sunday belongs to the week after. */
export function mondayOf(day) {
  const d = at(day);
  const dow = d.getUTCDay(); // 0 Sunday … 6 Saturday
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? 1 : 1 - dow));
  return keyOf(d);
}
/** The six school days of the week that starts on this Monday. */
export function weekDays(monday) {
  return Array.from({ length: SCHOOL_DAYS }, (_, i) => {
    const d = at(monday);
    d.setUTCDate(d.getUTCDate() + i);
    return keyOf(d);
  });
}
/** Another week, `n` weeks on (or back with a negative n). */
export function shiftWeek(monday, n) {
  const d = at(monday);
  d.setUTCDate(d.getUTCDate() + 7 * n);
  return keyOf(d);
}

/** A period ref without its phase: "<board>.<pack>.<chapter>.<period>", or null. */
export function periodRef(ref) {
  const r = parseLessonRef(ref);
  return r ? `${r.board}.${r.pack}.${r.chapter}.${r.topic}` : null;
}

/** Problems with a week sent to the server (empty = fine). */
export function scheduleProblems(week, days) {
  if (typeof week !== "string" || !DAY_RE.test(week) || mondayOf(week) !== week) return ["week must be a Monday"];
  if (!days || typeof days !== "object" || Array.isArray(days)) return ["days are missing"];
  const ok = new Set(weekDays(week));
  const out = [];
  for (const [day, list] of Object.entries(days)) {
    if (!ok.has(day)) out.push(`${day} is not a school day of this week`);
    else if (!Array.isArray(list) || list.length > DAY_MAX) out.push(`${day}: up to ${DAY_MAX} periods`);
    else if (!list.every((r) => typeof r === "string" && periodRef(r) === r)) out.push(`${day}: unknown lesson`);
  }
  return out;
}

/** Every period plan of a pack in syllabus order, as refs (chapters still being written are left out). */
export function packPeriods(board, packName, pack) {
  const out = [];
  pack.chapters.forEach((c, ci) =>
    (c.topics || []).forEach((_, ti) => out.push(`${board}.${packName}.${ci + 1}.${ti + 1}`)),
  );
  return out;
}

/**
 * Fills the chosen days of a week with the next periods of one subject, one per day, starting at
 * `from` (a ref in `periods`). Days already holding that period keep it; full days are skipped.
 * Returns the new days object (the old one is left as it is).
 */
export function fillWeek(monday, days, periods, from, dayIndexes) {
  const out = Object.fromEntries(weekDays(monday).map((d) => [d, (days[d] || []).slice()]));
  let i = Math.max(0, periods.indexOf(from));
  for (const di of [...dayIndexes].sort((a, b) => a - b)) {
    if (i >= periods.length) break;
    const day = weekDays(monday)[di];
    if (!day || out[day].length >= DAY_MAX) continue;
    if (!out[day].includes(periods[i])) out[day].push(periods[i]);
    i++;
  }
  return out;
}

/** The period after the last one of this subject planned in the week (where "Fill" should go on). */
export function nextAfter(days, periods) {
  let last = -1;
  for (const list of Object.values(days || {})) for (const r of list) last = Math.max(last, periods.indexOf(r));
  return last >= 0 && last + 1 < periods.length ? periods[last + 1] : periods[last >= 0 ? last : 0];
}
