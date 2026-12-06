// MagicTeacher question papers (shared/paper-maker.js): papers are drawn from the plans' homework
// questions, follow the difficulty mix, are the same for the same seed, and keep answers right
// after the options are shuffled.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXAM_TYPES, MIXES, bankOf, levelCounts, makePaper, seedOf } from "../public/shared/paper-maker.js";

const pack = (file) => JSON.parse(readFileSync(new URL(`../public/curriculum/${file}`, import.meta.url), "utf8"));
const science = pack("cbse/class-10-science.json");

test("levelCounts always adds up to the number asked for", () => {
  for (const m of MIXES)
    for (let n = 0; n <= 30; n++) {
      const c = levelCounts(n, m.share);
      assert.equal(c.easy + c.medium + c.hard, n, `${m.key} ${n}`);
    }
  assert.deepEqual(levelCounts(10, MIXES[0].share), { easy: 4, medium: 4, hard: 2 });
});

test("bankOf takes only the chosen chapters", () => {
  const all = bankOf(science);
  const ids = science.chapters.slice(0, 2).map((c) => c.id);
  const two = bankOf(science, ids);
  assert.ok(all.mcq.length > two.mcq.length);
  assert.ok(two.mcq.every((q) => q.chapterNo <= 2));
  assert.ok(two.short.length > 0);
  assert.equal(new Set(all.mcq.map((q) => q.key)).size, all.mcq.length, "question keys are unique");
});

test("the same seed gives the same paper, another set gives a different one", () => {
  const bank = bankOf(science);
  const s = { mcq: 10, short: 5, mcqMarks: 1, shortMarks: 3, mix: MIXES[0].share };
  const a = makePaper(bank, { ...s, seed: seedOf("x|A") });
  const a2 = makePaper(bank, { ...s, seed: seedOf("x|A") });
  const b = makePaper(bank, { ...s, seed: seedOf("x|B") });
  assert.deepEqual(a, a2);
  assert.notDeepEqual(
    a.mcq.map((q) => q.key),
    b.mcq.map((q) => q.key),
  );
  assert.equal(a.total, 10 * 1 + 5 * 3);
  assert.deepEqual(a.notes, []);
});

test("shuffled options keep the right answer, and no question repeats", () => {
  const bank = bankOf(science);
  const byKey = new Map(bank.mcq.map((q) => [q.key, q]));
  for (const set of "ABCDEF") {
    const p = makePaper(bank, { mcq: 20, short: 5, mix: MIXES[2].share, seed: seedOf(set) });
    assert.equal(new Set(p.mcq.map((q) => q.key)).size, p.mcq.length);
    for (const q of p.mcq) {
      const orig = byKey.get(q.key);
      assert.equal(q.options[q.answer], orig.options[orig.answer]);
      assert.deepEqual([...q.options].sort(), [...orig.options].sort());
    }
    const order = p.mcq.map((q) => ["easy", "medium", "hard"].indexOf(q.level));
    assert.deepEqual(
      order,
      [...order].sort((x, y) => x - y),
      "easy first, hard last",
    );
  }
});

test("a small bank gives a shorter paper with a note", () => {
  const one = bankOf(science, [science.chapters[0].id]);
  const p = makePaper(one, { mcq: 30, short: 15, mix: MIXES[0].share, seed: 7 });
  assert.equal(p.mcq.length, one.mcq.length);
  assert.equal(p.short.length, one.short.length);
  assert.ok(p.notes.some((n) => n.includes("multiple-choice")));
  assert.ok(p.notes.some((n) => n.includes("short-answer")));
});

test("every exam type has sensible defaults", () => {
  for (const t of EXAM_TYPES) {
    assert.ok(t.minutes > 0 && t.mcq >= 0 && t.short >= 0 && t.mcqMarks > 0 && t.shortMarks > 0, t.key);
  }
});
