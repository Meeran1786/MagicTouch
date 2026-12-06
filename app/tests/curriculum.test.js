// MagicTeacher curriculum packs (shared/curriculum-schema.js, tools/curriculum.js): the schema
// catches broken plans, every shipped pack passes, and every wall link names a real activity.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PHASE_KEYS,
  packProblems,
  planProblems,
  planActivities,
  phaseMinutes,
  packCounts,
  lessonRef,
  parseLessonRef,
  LESSON_RE,
  masteryLevel,
  masterySummary,
  quizProblems,
} from "../public/shared/curriculum-schema.js";
import { LEVEL_KEYS } from "../public/shared/levels.js";
import { buildIndex } from "../tools/curriculum.js";

const phase = (key, minutes, extra = {}) => ({ phase: key, minutes, title: key, steps: ["Do it."], ...extra });
const goodPlan = () => ({
  minutes: 40,
  outcomes: ["Balance an equation."],
  prerequisites: ["Symbols."],
  keywords: [{ term: "Reactant", meaning: "What we start with." }],
  phases: [
    phase("engage", 5, { activity: { id: "act-a", step: "One" } }),
    phase("explore", 10),
    phase("explain", 12),
    phase("elaborate", 8),
    phase("evaluate", 5),
  ],
  recap: "We balanced.",
  homework: {
    mcq: [{ level: "easy", q: "Which?", options: ["a", "b", "c", "d"], answer: 1 }],
    short: [{ q: "Why?", answer: "Because." }],
  },
});
const acts = { "act-a": { steps: [{ label: "One" }, { label: "Two" }] } };

test("a complete 5E plan has no problems", () => {
  assert.deepEqual(planProblems(goodPlan(), { activities: acts }), []);
  assert.equal(phaseMinutes(goodPlan()), 40);
  assert.deepEqual(planActivities(goodPlan()), [{ id: "act-a", step: "One", phase: "engage" }]);
});

test("phases must be the five 5E phases in order and add up to the period", () => {
  const p = goodPlan();
  p.phases.reverse();
  assert.ok(planProblems(p).some((m) => m.includes(PHASE_KEYS.join(", "))));
  const q = goodPlan();
  q.phases[1].minutes = 20;
  assert.ok(planProblems(q).some((m) => m.includes("add up to 50")));
});

test("wall links must name a real activity and step", () => {
  const p = goodPlan();
  p.phases[0].activity = { id: "missing" };
  assert.ok(planProblems(p, { activities: acts }).some((m) => m.includes('no activity "missing"')));
  const q = goodPlan();
  q.phases[0].activity.step = "Three";
  assert.ok(planProblems(q, { activities: acts }).some((m) => m.includes('no step "Three"')));
});

test("multiple-choice questions need four different options and an answer in range", () => {
  const p = goodPlan();
  p.homework.mcq[0].options = ["a", "a", "c", "d"];
  p.homework.mcq[0].answer = 4;
  const msgs = planProblems(p);
  assert.ok(msgs.some((m) => m.includes("options must differ")));
  assert.ok(msgs.some((m) => m.includes("answer must be 0 to 3")));
});

test("a pack checks its board, level and ids", () => {
  const pack = {
    board: "nowhere",
    level: "class-99",
    subject: "science",
    subjectName: "Science",
    status: "draft",
    chapters: [{ id: "Bad Id", title: "X", topics: [{ id: "t", title: "T", plan: goodPlan() }] }],
  };
  const msgs = packProblems(pack, { levels: LEVEL_KEYS, activities: acts });
  assert.ok(msgs.some((m) => m.includes('unknown board "nowhere"')));
  assert.ok(msgs.some((m) => m.includes('unknown level "class-99"')));
  assert.ok(msgs.some((m) => m.includes("lower-case words")));
});

test("every shipped curriculum pack passes and opens only real wall activities", () => {
  const { problems, index } = buildIndex();
  assert.deepEqual(problems, []);
  assert.ok(index.packs.length >= 1);
});

test("a pack must carry the Maqsusi EduTech copyright, and a chapter may wait for its plans", () => {
  const pack = {
    board: "cbse",
    level: "class-6",
    subject: "maths",
    subjectName: "Mathematics",
    status: "draft",
    chapters: [{ id: "fractions", title: "Fractions", book: "Ganita Prakash", topics: [] }],
  };
  assert.ok(packProblems(pack).some((m) => m.includes("copyright")));
  pack.copyright = "© 2026 Maqsusi EduTech. All rights reserved.";
  assert.deepEqual(packProblems(pack, { levels: LEVEL_KEYS }), []);
  assert.deepEqual(packCounts(pack), { chapters: 1, planned: 0, plans: 0 });
});

test("a plan's wall tabs name real activities, and the 3D tab needs a 3D picture", () => {
  const activities = {
    "act-a": { steps: [{ label: "One" }] },
    flat: { steps: [{ label: "Draw" }] },
    solid: { steps: [{ label: "Turn it", activity: { template: "simulate", scene3d: { kind: "molecule" } } }] },
  };
  const plan = goodPlan();
  plan.wall = { diagram: { id: "flat", step: "Draw" }, model3d: { id: "solid", step: "Turn it" } };
  assert.deepEqual(planProblems(plan, { activities }), []);
  plan.wall = { model3d: { id: "flat" }, board: { id: "act-a" } };
  const problems = planProblems(plan, { activities });
  assert.ok(problems.some((m) => m.includes("no 3D picture")));
  assert.ok(problems.some((m) => m.includes('unknown tab "board"')));
  plan.wall = { diagram: { id: "flat", step: "Paint" } };
  assert.ok(planProblems(plan, { activities }).some((m) => m.includes('no step "Paint"')));
});

test("a lesson address round-trips and fits the wall's app id rule", () => {
  const ref = lessonRef("cbse", "/curriculum/cbse/class-10-science.json", 1, 2, 3);
  assert.equal(ref, "cbse.class-10-science.1.2.3");
  assert.deepEqual(parseLessonRef(ref), {
    board: "cbse",
    pack: "class-10-science",
    chapter: 1,
    topic: 2,
    phase: 3,
    file: "/curriculum/cbse/class-10-science.json",
  });
  assert.equal(parseLessonRef("cbse.class-10-science.1.1").phase, 1);
  for (const bad of ["", "cbse.class-10-science.0.1", "cbse/../x.class-10.1.1", "cbse.class-10-science.1.1.6"])
    assert.equal(parseLessonRef(bad), null, bad);
  // server/api.js APP_ID_RE: the longest pack name still fits in 80 characters
  const id = "lesson:" + lessonRef("bse-tg", "inter-2-economics.json", 999, 999, 5);
  assert.match(id, /^[a-zA-Z0-9:_.-]{1,80}$/);
  assert.ok(LESSON_RE.test(id.slice(7)));
});

test("class mastery levels follow the class's quizzes, up and down", () => {
  const q = (day, score, hard = 1) => ({ day, score, total: 5, hard, hardTotal: 1 });
  const level = (...qs) => masteryLevel(qs);
  assert.equal(level(), 0, "not started");
  assert.equal(level(q("2026-12-01", 2)), 1, "tried");
  assert.equal(level(q("2026-12-01", 3)), 2, "familiar at 60%");
  assert.equal(level(q("2026-12-01", 4)), 3, "proficient at 80% with the hard question right");
  assert.equal(level(q("2026-12-01", 5, 0)), 2, "a hard question wrong keeps it familiar");
  assert.equal(level(q("2026-12-01", 5), q("2026-12-01", 5)), 3, "mastered needs a later day");
  assert.equal(level(q("2026-12-01", 5), q("2026-12-02", 5)), 4, "mastered");
  assert.equal(level(q("2026-12-01", 5), q("2026-12-02", 5), q("2026-12-03", 3)), 3, "mastered slips to proficient");
  assert.equal(level(q("2026-12-01", 5), q("2026-12-03", 1)), 2, "proficient slips to familiar");
  assert.deepEqual(masterySummary([0, 3, 4, 4]), { levels: [1, 0, 0, 1, 2], percent: 70 });
  assert.deepEqual(quizProblems({ score: 3, total: 5, hard: 1, hardTotal: 1 }), []);
  assert.ok(quizProblems({ score: 6, total: 5, hard: 0, hardTotal: 0 }).length);
});
