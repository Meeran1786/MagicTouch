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
