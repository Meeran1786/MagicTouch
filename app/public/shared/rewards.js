// Student side, phase 7: chapter tests, weekly streaks and house points. Pure functions, shared by the
// server (student-api.js, roster-api.js, parent-api.js), MagicTutor, the Classes page, the wall and
// the tests.
//
//   Chapter test   10 questions of a chapter (fewer if the bank is small), no hints, one try each.
//                  It counts towards the chapter's level like a practice set, and earns double points.
//   Weekly streak  weeks in a row with at least 3 practice sets (anywhere: wall, lab, home).
//   House points   every set earns its score, plus 2 when every answer was right; a test earns double.
//                  Students are split into the school's four teams (School view → Teams), and the
//                  houses' points of the week are shown on the wall and in the class report.
import { mondayOf, shiftWeek } from "./schedule.js";

export const REWARDS = {
  testSize: 10,
  testMin: 8, // a chapter test has at least this many questions
  testFromLevel: 2, // Familiar or better opens the chapter test
  streakSets: 3,
  houses: 4,
  streakWeeksMax: 52,
};

/** Points for one result: its score, +2 when all right, double for a chapter test. */
export function setPoints(r) {
  if (!r || !r.total) return 0;
  const p = (r.score || 0) + (r.score === r.total ? 2 : 0);
  return r.test ? p * 2 : p;
}

/** Sets per week (Monday day key) over every chapter. work: { "<key>": [{ day }] } */
function setsByWeek(work) {
  const by = {};
  for (const list of Object.values(work || {}))
    for (const r of list) {
      const w = mondayOf(r.day);
      by[w] = (by[w] || 0) + 1;
    }
  return by;
}

/**
 * The weekly streak: { weeks, thisWeek, need } — weeks in a row with at least REWARDS.streakSets sets,
 * counting this week once it has them (until then the streak still stands from last week).
 */
export function weekStreak(work, today) {
  const by = setsByWeek(work);
  const week = mondayOf(today);
  const thisWeek = by[week] || 0;
  let w = thisWeek >= REWARDS.streakSets ? week : shiftWeek(week, -1);
  let weeks = 0;
  while ((by[w] || 0) >= REWARDS.streakSets && weeks < REWARDS.streakWeeksMax) {
    weeks++;
    w = shiftWeek(w, -1);
  }
  return { weeks, thisWeek, need: Math.max(0, REWARDS.streakSets - thisWeek) };
}

/** This week's points of one student. */
export function weekPoints(work, today) {
  const week = mondayOf(today);
  let n = 0;
  for (const list of Object.values(work || {})) for (const r of list) if (r.day >= week) n += setPoints(r);
  return n;
}

/** A house index (0 to 3) or null. */
export const houseOk = (h) => h === null || (Number.isInteger(h) && h >= 0 && h < REWARDS.houses);

/** Splits students into the houses in roll order, round the four: { <student id>: house }. */
export function splitHouses(students) {
  const out = {};
  students.forEach((s, i) => (out[s.id] = i % REWARDS.houses));
  return out;
}

/**
 * The houses' points this week: [{ house, name, mascot, points, members }] in house order.
 * rows: [{ house, points }] (one per student with consent); teams: the school's four teams.
 */
export function houseTable(rows, teams) {
  return teams.slice(0, REWARDS.houses).map((t, i) => {
    const mine = rows.filter((r) => r.house === i);
    return {
      house: i,
      name: t.name,
      mascot: t.mascot || "",
      points: mine.reduce((a, r) => a + r.points, 0),
      members: mine.length,
    };
  });
}

/** Problems with a chapter test result (beyond practiceProblems): empty = fine. */
export function chapterTestProblems(r) {
  if (!r || r.test !== true) return [];
  const p = [];
  if (r.total < REWARDS.testMin) p.push(`a chapter test has at least ${REWARDS.testMin} questions`);
  if (r.hints) p.push("a chapter test has no hints");
  return p;
}
