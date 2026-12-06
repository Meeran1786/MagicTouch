// MagicTeacher question papers (shared/paper-maker.js): formats add up, the blueprint follows the
// skill and difficulty weights, the same seed gives the same paper, MCQ answers survive the shuffle,
// and a small bank gives a shorter paper with a note.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PRESETS,
  LEVEL_MIXES,
  QTYPE,
  objectivesOf,
  templateMarks,
  templateProblems,
  chapterTopics,
  collectQuestions,
  apportion,
  planBlueprint,
  fillPaper,
  blueprintMarks,
  paperProblems,
} from "../public/shared/paper-maker.js";
import { bankProblems } from "../public/shared/question-bank.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../public/${p}`, import.meta.url), "utf8"));
const science = read("curriculum/cbse/class-10-science.json");
const bank = read("question-bank/cbse/class-10-science.json");
const weights = Object.fromEntries(objectivesOf("cbse").map((o) => [o.key, o.weight]));

function make({
  chapters = science.chapters.map((c) => c.id),
  rows = PRESETS[3].rows,
  levels,
  seed = 5,
  set = 0,
} = {}) {
  const topicKeys = chapters.flatMap((id) => chapterTopics(science, bank, id).map((t) => t.key));
  const questions = collectQuestions(science, bank, chapters);
  const slots = planBlueprint({ questions, rows, weights, levels, topicKeys, seed });
  return { questions, slots, rows, paper: fillPaper({ questions, rows, slots, seed: seed + set * 7919 }) };
}

test("the CBSE Class 10 banks are well formed and fill a Summative paper", () => {
  for (const subject of ["science", "maths", "social"]) {
    const pk = read(`curriculum/cbse/class-10-${subject}.json`);
    const bk = read(`question-bank/cbse/class-10-${subject}.json`);
    assert.deepEqual(bankProblems(bk, pk), [], subject);
    const chapters = pk.chapters.map((c) => c.id);
    assert.equal(bk.chapters.length, chapters.length, `${subject}: a bank chapter for every chapter`);
    const topicKeys = chapters.flatMap((id) => chapterTopics(pk, bk, id).map((t) => t.key));
    const questions = collectQuestions(pk, bk, chapters);
    const rows = PRESETS[3].rows;
    const slots = planBlueprint({ questions, rows, weights, topicKeys, seed: 11 });
    const p = fillPaper({ questions, rows, slots, seed: 11 });
    assert.deepEqual(p.notes, [], subject);
    assert.equal(p.marks, 80, subject);
  }
});

test("every preset adds up to its marks and passes the format check", () => {
  for (const p of PRESETS) {
    assert.equal(templateMarks(p.rows), p.marks, p.key);
    assert.deepEqual(templateProblems(p.rows, p.marks), [], p.key);
  }
  const bad = templateProblems([{ type: "mcq", count: 2, marks: 1, required: 3 }], 10);
  assert.ok(bad.some((m) => m.includes("required")));
  assert.ok(bad.some((m) => m.includes("not 10")));
});

test("apportion always adds up", () => {
  for (let n = 0; n < 40; n++)
    assert.equal(
      apportion(n, [30, 50, 20]).reduce((a, b) => a + b, 0),
      n,
    );
  assert.deepEqual(apportion(10, [30, 50, 20]), [3, 5, 2]);
});

test("the blueprint gives every question a topic, skill and level, close to the weights", () => {
  const { slots, rows } = make();
  assert.equal(
    slots.length,
    rows.reduce((s, r) => s + r.count, 0),
  );
  for (const s of slots) assert.ok(s.topicKey && s.objective && s.level, JSON.stringify(s));
  const m = blueprintMarks(slots, rows);
  const total = Object.values(m.levels).reduce((a, b) => a + b, 0);
  assert.equal(Math.round(total), 80);
  // balanced: 30 / 50 / 20 of the marks, within a few marks (long answers come in fives)
  assert.ok(Math.abs(m.levels.easy - 24) <= 6, `easy ${m.levels.easy}`);
  assert.ok(Math.abs(m.levels.hard - 16) <= 6, `hard ${m.levels.hard}`);
});

test("an easy version has more easy marks than a hard version", () => {
  const easy = make({ levels: LEVEL_MIXES.find((x) => x.key === "easy").mix });
  const hard = make({ levels: LEVEL_MIXES.find((x) => x.key === "hard").mix });
  const lv = (p) => {
    const c = { easy: 0, medium: 0, hard: 0 };
    for (const sec of p.sections) for (const q of sec.items) c[q.level] += sec.marks;
    return c;
  };
  const e = lv(easy.paper);
  const h = lv(hard.paper);
  assert.ok(e.easy > h.easy && h.hard > e.hard, JSON.stringify({ e, h }));
});

test("a full Summative paper fills every slot with no repeats, and the same seed repeats it", () => {
  const a = make();
  assert.deepEqual(a.paper.notes, []);
  assert.equal(a.paper.marks, 80);
  const keys = a.paper.sections.flatMap((s) => s.items.map((q) => q.key));
  assert.equal(new Set(keys).size, keys.length);
  for (const sec of a.paper.sections) {
    assert.equal(sec.items.length, sec.count, sec.label);
    for (const q of sec.items) assert.equal(q.type, sec.type);
  }
  assert.deepEqual(make().paper, a.paper);
  const b = make({ set: 1 });
  assert.notDeepEqual(
    b.paper.sections.flatMap((s) => s.items.map((q) => q.key)),
    keys,
    "set B is another paper",
  );
});

test("shuffled options keep the right answer and match keys point to the right pair", () => {
  const { questions, paper } = make({ set: 3 });
  const byKey = new Map(questions.map((q) => [q.key, q]));
  for (const sec of paper.sections) {
    if (sec.type === "mcq")
      for (const q of sec.items) {
        const orig = byKey.get(q.key);
        assert.equal(q.options[q.answer], orig.options[orig.answer]);
      }
    if (sec.type === "match") sec.items.forEach((q, i) => assert.equal(sec.right[sec.matchKey[i]], q.right));
  }
});

test("one chapter and a big format gives a shorter paper with a note", () => {
  const rows = [{ type: "la", count: 10, marks: 5, required: 10 }];
  const { paper } = make({ chapters: [science.chapters[0].id], rows });
  assert.ok(paper.sections[0].items.length < 10);
  assert.ok(paper.notes.some((n) => n.includes(QTYPE.la.label)));
});

test("internal choice counts only the required questions", () => {
  const rows = [{ type: "la", count: 4, marks: 5, required: 3 }];
  assert.equal(templateMarks(rows), 15);
  const { paper, slots } = make({ rows });
  assert.equal(paper.marks, 15);
  const m = blueprintMarks(slots, rows);
  assert.equal(
    Object.values(m.objectives).reduce((a, b) => a + b, 0),
    15,
  );
});

test("paperProblems checks a saved paper", () => {
  const good = {
    name: "Unit Test 1",
    pack: "cbse.class-10-science",
    chapters: ["x"],
    rows: PRESETS[0].rows,
    slots: [],
    seed: 3,
  };
  assert.deepEqual(paperProblems(good), []);
  assert.ok(paperProblems({ ...good, pack: "../x" }).length);
  assert.ok(paperProblems({ ...good, name: "" }).length);
  assert.ok(paperProblems({ ...good, seed: -1 }).length);
  assert.ok(paperProblems({ ...good, rows: [] }).length);
  assert.ok(paperProblems([]).length);
});
