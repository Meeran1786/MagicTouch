// MagicTeacher worksheets and exit tickets. Pure functions, no DOM; used by teacher/worksheet.js
// and the tests.
//
// A worksheet is one printed page for a period plan: the key words to match with their meanings,
// multiple-choice questions, fill in the blanks and short answers, drawn from the plan's homework
// and the chapter's question bank, with an answer key. An exit ticket is a small slip the class fills
// in at the end of the period (one multiple-choice question, one fill-in or one-line answer, and two
// reflection lines); four identical slips print on one A4 page to be cut apart.
// The same seed always gives the same sheet; another seed gives new questions.
import { rng } from "./paper-maker.js";

function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const LEVEL_ORDER = { easy: 0, medium: 1, hard: 2 };
const byLevel = (a, b) => (LEVEL_ORDER[a.level] ?? 1) - (LEVEL_ORDER[b.level] ?? 1);
const shuffleOptions = (q, rand) => {
  const order = shuffle([0, 1, 2, 3], rand);
  return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
};

/** The questions a period can use: { mcq, blank, short } from its homework and the chapter's bank. */
export function periodQuestions(pack, bank, chapterIndex, topicIndex) {
  const chapter = pack.chapters[chapterIndex];
  const topic = chapter && chapter.topics[topicIndex];
  if (!topic) return { mcq: [], blank: [], short: [] };
  const hw = (topic.plan && topic.plan.homework) || {};
  const bc = bank && (bank.chapters || []).find((c) => c.id === chapter.id);
  const bq = (bc && bc.questions) || [];
  const seen = new Set();
  const once = (q) => !seen.has(q.q) && seen.add(q.q);
  const mcq = [
    ...(hw.mcq || []).filter((q) => Array.isArray(q.options) && q.options.length === 4),
    ...bq.filter((q) => q.type === "mcq"),
  ].filter(once);
  const blank = bq.filter((q) => q.type === "blank").filter(once);
  const short = [
    ...(hw.short || []).map((q) => ({ ...q, level: q.level || "medium" })),
    ...bq.filter((q) => q.type === "vsa" || q.type === "sa"),
  ].filter(once);
  return { mcq, blank, short };
}

export const WORKSHEET_PARTS = { keywords: 4, mcq: 3, blank: 3, short: 2 };

/**
 * A worksheet: { title, chapter, outcomes, sections: [{ kind, label, ins, items }], marks? }.
 * kind "match" items: { term, meaning } with `right` (the meanings, shuffled) and `key` (the letter of
 * each term's meaning); "mcq" items: { q, options, answer }; "blank" and "short" items: { q, answer }.
 */
export function buildWorksheet(pack, bank, chapterIndex, topicIndex, { seed = 1, parts = WORKSHEET_PARTS } = {}) {
  const rand = rng(seed);
  const chapter = pack.chapters[chapterIndex];
  const topic = chapter.topics[topicIndex];
  const plan = topic.plan;
  const qs = periodQuestions(pack, bank, chapterIndex, topicIndex);
  const sections = [];
  const words = shuffle(plan.keywords || [], rand).slice(0, parts.keywords);
  if (words.length >= 3) {
    const right = shuffle(
      words.map((w, i) => ({ text: w.meaning, i })),
      rand,
    );
    sections.push({
      kind: "match",
      label: "Key words",
      ins: "Write the letter of the right meaning next to each word.",
      items: words.map((w) => ({ term: w.term, meaning: w.meaning })),
      right: right.map((r) => r.text),
      key: words.map((_, i) => right.findIndex((r) => r.i === i)),
    });
  }
  const take = (list, n) => shuffle(list, rand).slice(0, n).sort(byLevel);
  const mcq = take(qs.mcq, parts.mcq).map((q) => shuffleOptions(q, rand));
  if (mcq.length)
    sections.push({ kind: "mcq", label: "Choose the correct answer", ins: "Tick the right option.", items: mcq });
  const blank = take(qs.blank, parts.blank);
  if (blank.length)
    sections.push({ kind: "blank", label: "Fill in the blanks", ins: "Write the missing word.", items: blank });
  const short = take(qs.short, parts.short);
  if (short.length)
    sections.push({
      kind: "short",
      label: "Answer in a few sentences",
      ins: "Write your answer on the lines.",
      items: short,
    });
  return { title: topic.title, chapter: chapter.title, outcomes: plan.outcomes || [], sections };
}

/**
 * An exit ticket: { title, chapter, items: [{ kind: "mcq" | "blank" | "short", q, … }], reflect: [2 prompts] }.
 * One easy-or-medium multiple-choice question, then a fill-in (or a one-line answer), then reflection.
 */
export function buildExitTicket(pack, bank, chapterIndex, topicIndex, { seed = 1 } = {}) {
  const rand = rng(seed);
  const chapter = pack.chapters[chapterIndex];
  const topic = chapter.topics[topicIndex];
  const qs = periodQuestions(pack, bank, chapterIndex, topicIndex);
  const items = [];
  const plainMcq = qs.mcq.filter((q) => q.level !== "hard");
  const m = shuffle(plainMcq.length ? plainMcq : qs.mcq, rand)[0];
  if (m) items.push({ kind: "mcq", ...shuffleOptions(m, rand) });
  const b = shuffle(qs.blank, rand)[0];
  const s = shuffle(
    qs.short.filter((q) => q.type !== "sa"),
    rand,
  )[0];
  if (b) items.push({ kind: "blank", ...b });
  else if (s) items.push({ kind: "short", ...s });
  return {
    title: topic.title,
    chapter: chapter.title,
    items,
    reflect: ["One thing I learnt today:", "One question I still have:"],
  };
}
