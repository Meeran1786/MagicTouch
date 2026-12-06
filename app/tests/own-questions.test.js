import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { withOwnQuestions, ownQuestionProblems, OWN_TOPIC } from "../public/shared/own-questions.js";
import { collectQuestions, chapterTopics } from "../public/shared/paper-maker.js";
import { chapterPool } from "../public/shared/practice.js";
import { buildWorksheet } from "../public/shared/worksheet.js";

const read = (p) => JSON.parse(fs.readFileSync(new URL("../public/" + p, import.meta.url)));
const pack = read("curriculum/cbse/class-10-science.json");
const bank = read("question-bank/cbse/class-10-science.json");
const ch = pack.chapters[0].id;
const mine = {
  id: "qabc123",
  type: "mcq",
  topic: "own",
  objective: "apply",
  level: "hard",
  q: "Which of these is our own test question?",
  options: ["This one", "Not this", "Nor this", "None"],
  answer: 0,
};

test("own questions join the bank as their own topic in papers, worksheets and practice", () => {
  const merged = withOwnQuestions(bank, { [ch]: [mine] }, pack);
  assert.notEqual(merged, bank);
  assert.equal(
    bank.chapters[0].questions.some((q) => q.own),
    false,
    "the bank itself is not changed",
  );
  const topics = chapterTopics(pack, merged, ch);
  assert.equal(topics.at(-1).key, `${ch}/${OWN_TOPIC.id}`);
  const qs = collectQuestions(pack, merged, [ch], [`${ch}/${OWN_TOPIC.id}`]);
  assert.deepEqual(
    qs.map((q) => q.q),
    [mine.q],
  );
  assert.ok(chapterPool(pack, merged, ch).some((q) => q.q === mine.q));
  const keys = collectQuestions(pack, merged, [ch]).map((q) => q.key);
  assert.equal(new Set(keys).size, keys.length, "keys stay unique");
  assert.ok(buildWorksheet(pack, merged, 0, 0, { seed: 1 }).sections.length);
  assert.equal(withOwnQuestions(bank, {}, pack), bank);
});

test("own questions work for a pack without a bank, and bad ones are left out", () => {
  const noBank = withOwnQuestions(null, { [ch]: [mine, { ...mine, id: "qbad000", options: ["x"] }] }, pack);
  const c = noBank.chapters.find((x) => x.id === ch);
  assert.equal(c.topics[0].id, "main", "the plans' homework keeps the chapter's own topic");
  assert.equal(c.questions.length, 1);
  assert.ok(noBank.copyright.includes("teachers"));
});

test("own question checks use the board's skills", () => {
  const sa = { type: "sa", objective: "experiment", level: "easy", q: "Plan a test.", answer: "Steps." };
  assert.deepEqual(ownQuestionProblems(sa, "bse-tg"), []);
  assert.ok(ownQuestionProblems(sa, "cbse").length);
  assert.ok(ownQuestionProblems({ ...sa, id: "../x" }, "bse-tg").length);
  assert.ok(
    ownQuestionProblems({ type: "match", objective: "info", level: "easy", left: "A", right: "" }, "bse-tg").length,
  );
});

test("case-based questions: checked, stored by teachers and filled into a paper section", async () => {
  const { questionProblems } = await import("../public/shared/question-bank.js");
  const { fillPaper, PRESETS, templateMarks } = await import("../public/shared/paper-maker.js");
  const c = {
    type: "case",
    topic: "own",
    objective: "apply",
    level: "medium",
    q: "A shop sells pens at ₹10 each.",
    parts: [
      { q: "Cost of 3 pens?", answer: "₹30" },
      { q: "Pens for ₹50?", answer: "5" },
    ],
  };
  assert.deepEqual(questionProblems(c, ["own"], ["apply"]), []);
  assert.ok(questionProblems({ ...c, parts: [c.parts[0]] }, ["own"], ["apply"]).length, "needs 2 parts");
  assert.ok(
    questionProblems({ ...c, parts: [...c.parts, { q: "x" }] }, ["own"], ["apply"]).length,
    "parts need answers",
  );
  assert.deepEqual(ownQuestionProblems({ ...c, extra: 1 }, "cbse"), []);
  const board = PRESETS.find((p) => p.key === "board-style");
  assert.equal(templateMarks(board.rows), board.marks);
  const sci = collectQuestions(
    pack,
    bank,
    pack.chapters.map((x) => x.id),
  );
  const cases = sci.filter((q) => q.type === "case");
  assert.ok(cases.length >= 13, "the Class 10 science bank has case questions");
  const rows = [{ type: "case", count: 2, marks: 4, required: 2 }];
  const slots = [0, 1].map(() => ({
    row: 0,
    type: "case",
    topicKey: cases[0].topicKey,
    objective: "apply",
    level: "",
  }));
  const paper = fillPaper({ questions: sci, rows, slots, seed: 2 });
  assert.equal(paper.sections[0].items.length, 2);
  assert.ok(paper.sections[0].items.every((q) => q.parts.length >= 2));
  assert.equal(
    chapterPool(pack, bank, ch).some((q) => q.q === cases[0].q),
    false,
    "practice skips cases",
  );
});
