// MagicTeacher worksheets and exit tickets (shared/worksheet.js): every CBSE Class 10 plan gets a
// full worksheet and exit ticket, answers survive the shuffle, and the same seed gives the same sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildWorksheet, buildExitTicket, periodQuestions, WORKSHEET_PARTS } from "../public/shared/worksheet.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../public/${p}`, import.meta.url), "utf8"));
const SUBJECTS = ["science", "maths", "social"].map((s) => ({
  s,
  pack: read(`curriculum/cbse/class-10-${s}.json`),
  bank: read(`question-bank/cbse/class-10-${s}.json`),
}));

test("every period plan gets a full worksheet and exit ticket", () => {
  for (const { s, pack, bank } of SUBJECTS)
    pack.chapters.forEach((c, ci) =>
      c.topics.forEach((t, ti) => {
        const w = buildWorksheet(pack, bank, ci, ti, { seed: 5 });
        const kinds = w.sections.map((x) => x.kind);
        assert.deepEqual(kinds, ["match", "mcq", "blank", "short"], `${s} ${c.id}`);
        for (const sec of w.sections) {
          const want = {
            match: WORKSHEET_PARTS.keywords,
            mcq: WORKSHEET_PARTS.mcq,
            blank: WORKSHEET_PARTS.blank,
            short: WORKSHEET_PARTS.short,
          }[sec.kind];
          assert.equal(
            sec.items.length,
            Math.min(want, sec.kind === "match" ? t.plan.keywords.length : want),
            `${s} ${c.id} ${sec.kind}`,
          );
        }
        const e = buildExitTicket(pack, bank, ci, ti, { seed: 5 });
        assert.equal(e.items.length, 2, `${s} ${c.id} exit ticket`);
        assert.equal(e.items[0].kind, "mcq");
        assert.equal(e.reflect.length, 2);
      }),
    );
});

test("shuffled choices and the key-word match keep the right answers", () => {
  const { pack, bank } = SUBJECTS[0];
  for (let seed = 1; seed < 6; seed++) {
    const all = periodQuestions(pack, bank, 0, 0).mcq;
    const w = buildWorksheet(pack, bank, 0, 0, { seed });
    const m = w.sections.find((x) => x.kind === "match");
    m.items.forEach((it, i) => assert.equal(m.right[m.key[i]], it.meaning));
    for (const q of w.sections.find((x) => x.kind === "mcq").items) {
      const o = all.find((x) => x.q === q.q);
      assert.equal(q.options[q.answer], o.options[o.answer]);
    }
  }
});

test("the same seed gives the same worksheet, another seed another one", () => {
  const { pack, bank } = SUBJECTS[1];
  assert.deepEqual(buildWorksheet(pack, bank, 3, 0, { seed: 9 }), buildWorksheet(pack, bank, 3, 0, { seed: 9 }));
  assert.notDeepEqual(buildWorksheet(pack, bank, 3, 0, { seed: 9 }), buildWorksheet(pack, bank, 3, 0, { seed: 10 }));
});

test("without a bank, a worksheet still comes from the plan's homework", () => {
  const { pack } = SUBJECTS[2];
  const w = buildWorksheet(pack, null, 0, 0, { seed: 1 });
  assert.ok(w.sections.some((x) => x.kind === "mcq"));
  assert.ok(!w.sections.some((x) => x.kind === "blank"));
});

test("worksheet words in Hindi, Telugu and Urdu: every line, pure script", async () => {
  const { WS_TEXT } = await import("../public/shared/worksheet-text.js");
  const script = { "hi-IN": /[ऀ-ॿ]/, "te-IN": /[ఀ-౿]/, "ur-IN": /[؀-ۿ]/ };
  const keys = Object.keys(WS_TEXT["hi-IN"]).sort();
  const { pack, bank } = SUBJECTS[0];
  const w = buildWorksheet(pack, bank, 0, 0, { seed: 1 });
  const t = buildExitTicket(pack, bank, 0, 0, { seed: 1 });
  for (const line of [...w.sections.flatMap((x) => [x.label, x.ins]), ...t.reflect])
    assert.ok(keys.includes(line), `translated: ${line}`);
  for (const l of Object.keys(script)) {
    assert.deepEqual(Object.keys(WS_TEXT[l]).sort(), keys);
    for (const v of Object.values(WS_TEXT[l])) {
      assert.ok(script[l].test(v), v);
      assert.ok(!/[A-Za-z]/.test(v), `no Latin letters: ${v}`);
    }
  }
});
