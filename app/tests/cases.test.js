// Case-based questions: the classes that have them have at least one case in every chapter, each with
// a passage and 2 to 5 parts that all have answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const WITH_CASES = ["class-6", "class-7", "class-8", "class-9", "class-10"]
  .flatMap((l) => ["science", "maths", "social"].map((s) => `cbse/${l}-${s}`))
  .concat(
    ["inter-1", "inter-2"].flatMap((l) =>
      ["physics", "chemistry", "maths", "biology", "economics"].map((s) => `cbse/${l}-${s}`),
    ),
  )
  .concat(["science", "biology", "maths", "social"].map((s) => `bse-tg/class-10-${s}`));

test("every chapter of the classes with cases has a complete case", () => {
  for (const f of WITH_CASES) {
    const bank = JSON.parse(readFileSync(new URL(`../public/question-bank/${f}.json`, import.meta.url), "utf8"));
    for (const c of bank.chapters) {
      const cases = c.questions.filter((q) => q.type === "case");
      assert.ok(cases.length >= 1, `${f} ${c.id} has a case`);
      for (const q of cases) {
        assert.ok(q.q.length > 60, `${f} ${c.id}: a real passage`);
        assert.ok(q.parts.length >= 2 && q.parts.length <= 5);
        for (const p of q.parts) assert.ok(p.q && p.answer, `${f} ${c.id}: part with answer`);
        assert.ok(c.topics.some((t) => t.id === q.topic));
      }
    }
  }
});
