// MagicTeacher question papers: build a Unit Test or Formative Assessment paper from the questions
// in the curriculum packs. Pure functions, no DOM; used by teacher/paper.js and tests/paper.test.js.
//
// The question bank of a pack is every period plan's homework: multiple-choice questions (1 mark
// each) and short-answer questions. A paper is drawn with a seed, so the same settings and set
// letter always give the same paper (Set A, Set B … are different seeds).

export const EXAM_TYPES = [
  { key: "unit-test", label: "Unit Test", minutes: 45, mcq: 10, mcqMarks: 1, short: 5, shortMarks: 3 },
  { key: "formative", label: "Formative Assessment", minutes: 40, mcq: 10, mcqMarks: 1, short: 5, shortMarks: 2 },
  { key: "class-test", label: "Class Test", minutes: 30, mcq: 8, mcqMarks: 1, short: 3, shortMarks: 2 },
  { key: "custom", label: "Custom", minutes: 60, mcq: 10, mcqMarks: 1, short: 5, shortMarks: 2 },
];
export const MIXES = [
  { key: "balanced", label: "Balanced (40% easy, 40% medium, 20% hard)", share: { easy: 0.4, medium: 0.4, hard: 0.2 } },
  { key: "easier", label: "Easier (60% easy, 30% medium, 10% hard)", share: { easy: 0.6, medium: 0.3, hard: 0.1 } },
  { key: "harder", label: "Harder (20% easy, 50% medium, 30% hard)", share: { easy: 0.2, medium: 0.5, hard: 0.3 } },
];
const LEVELS = ["easy", "medium", "hard"];

/** A small seeded random number generator (mulberry32): the same seed gives the same paper. */
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A seed from any text (the settings and the set letter). */
export function seedOf(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}
function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Every question in the chosen chapters of a pack: { mcq: [...], short: [...] }.
 * chapterIds: the chapter ids to include (all when empty).
 */
export function bankOf(pack, chapterIds = []) {
  const want = new Set(chapterIds);
  const mcq = [];
  const short = [];
  (pack.chapters || []).forEach((c, ci) => {
    if (want.size && !want.has(c.id)) return;
    (c.topics || []).forEach((t) => {
      const hw = (t.plan && t.plan.homework) || {};
      (hw.mcq || []).forEach((q, i) =>
        mcq.push({ ...q, chapter: c.title, chapterNo: ci + 1, key: `${c.id}/${t.id}/m${i}` }),
      );
      (hw.short || []).forEach((q, i) =>
        short.push({ ...q, chapter: c.title, chapterNo: ci + 1, key: `${c.id}/${t.id}/s${i}` }),
      );
    });
  });
  return { mcq, short };
}

/** How many questions of each level to draw for n questions with a mix's shares (adds up to n). */
export function levelCounts(n, share) {
  const raw = LEVELS.map((l) => n * (share[l] || 0));
  const out = raw.map(Math.floor);
  let left = n - out.reduce((a, b) => a + b, 0);
  // hand out the remainder to the largest fractional parts
  LEVELS.map((l, i) => i)
    .sort((a, b) => raw[b] - out[b] - (raw[a] - out[a]))
    .forEach((i) => {
      if (left > 0) {
        out[i]++;
        left--;
      }
    });
  return Object.fromEntries(LEVELS.map((l, i) => [l, out[i]]));
}

/**
 * Draws a paper. settings: { mcq, mcqMarks, short, shortMarks, mix: share object, seed }.
 * Returns { mcq: [...], short: [...], total, notes: [...] }. MCQ options are shuffled with the seed
 * and `answer` points into the shuffled list. When a level runs short, other levels fill the gap
 * and a note says so; when the bank itself is too small, the paper is shorter and a note says so.
 */
export function makePaper(bank, settings) {
  const rand = rng(settings.seed || 1);
  const notes = [];
  const want = levelCounts(settings.mcq || 0, settings.mix || MIXES[0].share);
  const pools = Object.fromEntries(
    LEVELS.map((l) => [
      l,
      shuffle(
        bank.mcq.filter((q) => q.level === l),
        rand,
      ),
    ]),
  );
  let mcq = [];
  LEVELS.forEach((l) => {
    const got = pools[l].splice(0, want[l]);
    if (got.length < want[l]) notes.push(`Only ${got.length} ${l} multiple-choice questions in these chapters.`);
    mcq.push(...got);
  });
  // fill any gap from what is left, easiest first
  const rest = LEVELS.flatMap((l) => pools[l]);
  while (mcq.length < (settings.mcq || 0) && rest.length) mcq.push(rest.shift());
  if (mcq.length < (settings.mcq || 0))
    notes.push(`These chapters have only ${mcq.length} multiple-choice questions so far.`);
  // easy questions first, then medium, then hard; each with its options shuffled
  mcq = mcq
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level))
    .map((q) => {
      const order = shuffle([0, 1, 2, 3], rand);
      return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
    });
  const short = shuffle(bank.short, rand).slice(0, settings.short || 0);
  if (short.length < (settings.short || 0))
    notes.push(`These chapters have only ${short.length} short-answer questions so far.`);
  const total = mcq.length * (settings.mcqMarks || 1) + short.length * (settings.shortMarks || 2);
  return { mcq, short, total, notes };
}
