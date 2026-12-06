// MagicTeacher Learning Path practice sets (shared/practice.js): every chapter has enough questions,
// a set has the right size and mix, choices keep the right answer, hints never remove it, the next
// set brings new questions, and the result follows the mastery rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chapterPool, practiceSet, practiceResult, sayHint, PRACTICE_SIZE } from "../public/shared/practice.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../public/${p}`, import.meta.url), "utf8"));
const SUBJECTS = ["science", "maths", "social"].map((s) => ({
  s,
  pack: read(`curriculum/cbse/class-10-${s}.json`),
  bank: read(`question-bank/cbse/class-10-${s}.json`),
}));

test("every CBSE Class 10 chapter has enough practice questions", () => {
  for (const { s, pack, bank } of SUBJECTS)
    for (const c of pack.chapters) {
      const pool = chapterPool(pack, bank, c.id);
      assert.ok(pool.length >= 3 * PRACTICE_SIZE, `${s} ${c.id}: ${pool.length}`);
      assert.equal(new Set(pool.map((q) => q.key)).size, pool.length, `${s} ${c.id}: keys are unique`);
      for (const q of pool) {
        if (q.kind === "choice") {
          assert.equal(q.options.length, 4, q.q);
          assert.equal(new Set(q.options).size, 4, `${s}: four different choices for ${q.q}`);
          assert.ok(q.answer >= 0 && q.answer < 4);
        } else assert.ok(q.say, q.q);
      }
    }
});

test("without a bank, the plans' homework still makes a pool", () => {
  const { pack } = SUBJECTS[0];
  const pool = chapterPool(pack, null, pack.chapters[0].id);
  assert.ok(pool.length >= 3);
  assert.ok(pool.every((q) => q.kind === "choice"));
});

test("a set has the size asked for, easy first, one hard, at most one say-it question", () => {
  for (const { pack, bank } of SUBJECTS)
    for (const c of pack.chapters.slice(0, 4))
      for (const size of [5, 6, 7])
        for (let seed = 1; seed <= 5; seed++) {
          const set = practiceSet(chapterPool(pack, bank, c.id), { size, seed });
          assert.equal(set.length, size);
          assert.ok(set.filter((q) => q.kind === "say").length <= 1);
          assert.ok(
            set.some((q) => q.level === "hard"),
            `${c.id}: a hard question`,
          );
          const order = set.map((q) => ["easy", "medium", "hard"].indexOf(q.level));
          assert.deepEqual(
            order,
            [...order].sort((a, b) => a - b),
          );
        }
});

test("choices keep the right answer and the second hint never removes it", () => {
  const { pack, bank } = SUBJECTS[1];
  for (const c of pack.chapters) {
    const pool = chapterPool(pack, bank, c.id);
    const byKey = new Map(pool.map((q) => [q.key, q]));
    for (let seed = 1; seed <= 4; seed++)
      for (const q of practiceSet(pool, { seed })) {
        assert.equal(q.hints.length, 2);
        assert.equal(typeof q.hints[0], "string");
        if (q.kind !== "choice") continue;
        const o = byKey.get(q.key);
        assert.equal(q.options[q.answer], o.options[o.answer]);
        assert.equal(q.hints[1].remove.length, 2);
        assert.ok(!q.hints[1].remove.includes(q.answer));
      }
  }
});

test("the next set avoids the last one while there are enough questions", () => {
  const { pack, bank } = SUBJECTS[2];
  const pool = chapterPool(pack, bank, pack.chapters[0].id);
  const a = practiceSet(pool, { seed: 1 });
  const b = practiceSet(pool, { seed: 2, avoid: a.map((q) => q.key) });
  const seen = new Set(a.map((q) => q.key));
  assert.ok(b.every((q) => !seen.has(q.key)));
});

test("practiceResult counts hard-right only without hints", () => {
  const set = [{ level: "easy" }, { level: "hard" }, { level: "hard" }, { level: "medium" }];
  const r = practiceResult(set, [
    { right: true },
    { right: true, hints: 1 },
    { right: true },
    { right: false, skipped: true },
  ]);
  assert.deepEqual(r, { score: 3, total: 4, hard: 1, hardTotal: 2 });
});

test("sayHint gives a first letter and a length", () => {
  assert.equal(sayHint("malleability"), 'Starts with "m" · 12 letters');
  assert.equal(sayHint("Motilal Nehru"), 'Starts with "M" · 2 words');
  assert.equal(sayHint("4"), "It is a number.");
});
