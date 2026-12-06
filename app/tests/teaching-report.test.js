// School view "Teaching" report (shared/teaching-report.js): chapters and periods taught per wall
// and pack, minutes, and whole-class mastery over every period of the pack.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { teachingRows, teachingTotals, levelName, packKeyOf } from "../public/shared/teaching-report.js";

const index = JSON.parse(readFileSync(new URL("../public/curriculum/index.json", import.meta.url), "utf8"));

test("level names and pack keys", () => {
  assert.equal(levelName("class-10"), "Class 10");
  assert.equal(levelName("inter-2"), "Inter 2nd year");
  assert.equal(packKeyOf({ board: "cbse", file: "/curriculum/cbse/class-10-maths.json" }), "cbse.class-10-maths");
});

test("rows count chapters and periods taught, lessons, minutes and mastery", () => {
  const report = {
    lessons: [
      { day: "2026-12-01", wall: 2, app: "lesson:cbse.class-10-science.1.1", sessions: 2, seconds: 1800 },
      { day: "2026-12-03", wall: 2, app: "lesson:cbse.class-10-science.1.1.3", sessions: 1, seconds: 600 },
      { day: "2026-12-02", wall: 2, app: "lesson:cbse.class-10-science.4.1", sessions: 1, seconds: 900 },
      { day: "2026-12-02", wall: 3, app: "lesson:cbse.class-10-maths.2.1", sessions: 1, seconds: 2400 },
      { day: "2026-12-02", wall: 3, app: "lesson:nope", sessions: 1, seconds: 60 },
      { day: "2026-12-02", wall: 3, app: "lesson:cbse.class-99-x.1.1", sessions: 1, seconds: 60 },
    ],
    mastery: { 2: { "cbse.class-10-science.1.1": 4, "cbse.class-10-science.4.1": 3, "cbse.class-10-science.5.1": 1 } },
    papers: { 2: 3, 3: 1 },
  };
  const rows = teachingRows(report, index);
  assert.deepEqual(
    rows.map((r) => [r.wall, r.pack]),
    [
      [2, "cbse.class-10-science"],
      [3, "cbse.class-10-maths"],
    ],
  );
  const sci = rows[0];
  assert.equal(sci.title, "Class 10 Science");
  assert.equal(sci.board, "CBSE");
  assert.equal(sci.chapters, 13);
  assert.equal(sci.chaptersTaught, 2);
  assert.equal(sci.periodsTaught, 2, "the same period in two phases counts once");
  assert.equal(sci.lessons, 4);
  assert.equal(sci.seconds, 3300);
  assert.equal(sci.lastDay, "2026-12-03");
  assert.equal(sci.mastery.checked, 3);
  assert.deepEqual(sci.mastery.levels, [10, 1, 0, 1, 1]);
  assert.equal(sci.mastery.percent, Math.round(180 / 13));
  const t = teachingTotals(rows, report);
  assert.deepEqual(t, { lessons: 5, seconds: 5700, walls: 2, chaptersTaught: 3, checked: 3, strong: 2, papers: 4 });
});

test("a wall with mastery but no lessons in the period still shows, and nothing gives an empty report", () => {
  const rows = teachingRows({ lessons: [], mastery: { 5: { "cbse.class-10-social.3.1": 2 } } }, index);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].chaptersTaught, 0);
  assert.equal(rows[0].mastery.levels[2], 1);
  assert.deepEqual(teachingRows({}, index), []);
});
