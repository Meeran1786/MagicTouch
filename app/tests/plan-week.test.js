// MagicTeacher plan editing (shared/plan-edit.js) and the weekly schedule (shared/schedule.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { editOf, applyPlanEdit, linesOf, planEditProblems } from "../public/shared/plan-edit.js";
import {
  mondayOf,
  weekDays,
  shiftWeek,
  fillWeek,
  packPeriods,
  nextAfter,
  scheduleProblems,
} from "../public/shared/schedule.js";

const pack = JSON.parse(
  readFileSync(new URL("../public/curriculum/cbse/class-10-science.json", import.meta.url), "utf8"),
);
const plan = pack.chapters[0].topics[0].plan;

test("an edit changes only the words, and the MagicTouch plan stays as it is", () => {
  const before = JSON.stringify(plan);
  const e = editOf(plan);
  assert.equal(e.phases.length, plan.phases.length);
  assert.deepEqual(planEditProblems(e), []);
  e.phases[1].steps = ["Our own first step.", "Our own second step."];
  e.phases[0].ask = [];
  e.notes = "Bring magnesium ribbon.";
  const p = applyPlanEdit(plan, e);
  assert.equal(JSON.stringify(plan), before);
  assert.deepEqual(p.phases[1].steps, ["Our own first step.", "Our own second step."]);
  assert.equal(p.phases[0].ask, undefined, "questions can be cleared");
  assert.equal(p.phases[1].activity && p.phases[1].activity.id, plan.phases[1].activity && plan.phases[1].activity.id);
  assert.equal(p.notes, "Bring magnesium ribbon.");
  assert.equal(p.edited, true);
  assert.deepEqual(p.homework, plan.homework, "homework and quiz stay the MagicTouch ones");
  assert.equal(applyPlanEdit(plan, null), plan);
  assert.deepEqual(linesOf(" a \n\n  b  c\r\n"), ["a", "b c"]);
  assert.ok(planEditProblems({ phases: [{ steps: [] }] }).length);
  assert.ok(planEditProblems({ phases: [], extra: 1 }).length);
});

test("weeks start on Monday and hold six school days", () => {
  assert.equal(mondayOf("2026-12-06"), "2026-12-07", "a Sunday plans the week ahead");
  assert.equal(mondayOf("2026-12-10"), "2026-12-07");
  assert.deepEqual(weekDays("2026-12-07"), [
    "2026-12-07",
    "2026-12-08",
    "2026-12-09",
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
  ]);
  assert.equal(shiftWeek("2026-12-07", -1), "2026-11-30");
  assert.deepEqual(scheduleProblems("2026-12-07", { "2026-12-07": ["cbse.class-10-science.1.1"] }), []);
  assert.ok(scheduleProblems("2026-12-08", {}).length);
});

test("fill the week with the next periods of a subject", () => {
  const periods = packPeriods("cbse", "class-10-science", pack);
  assert.equal(periods.length, 13);
  const week = "2026-12-07";
  const days = fillWeek(week, {}, periods, "cbse.class-10-science.3.1", [0, 2, 4]);
  assert.deepEqual(days["2026-12-07"], ["cbse.class-10-science.3.1"]);
  assert.deepEqual(days["2026-12-09"], ["cbse.class-10-science.4.1"]);
  assert.deepEqual(days["2026-12-11"], ["cbse.class-10-science.5.1"]);
  assert.deepEqual(days["2026-12-08"], []);
  assert.equal(nextAfter(days, periods), "cbse.class-10-science.6.1");
  assert.equal(nextAfter({}, periods), "cbse.class-10-science.1.1");
  const end = fillWeek(week, {}, periods, periods[12], [0, 1, 2]);
  assert.equal(Object.values(end).flat().length, 1, "stops at the end of the syllabus");
});
