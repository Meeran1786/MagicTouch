// MagicTeacher Learning Path: practice sets for the wall. Pure functions, no DOM; used by
// teacher/path.js and the tests.
//
// A practice set is 5 to 7 questions for one chapter that the whole class answers on the wall.
// Two kinds of question:
//   choice  four choices the class answers with the IR pen: the bank's and the plans' multiple-choice
//           questions as written, and the bank's match pairs as "Which goes with …?" with the other
//           right-hand items of the same chapter as choices
//   say     the bank's fill-in-the-blanks: the class says the word together, the teacher shows the
//           answer and taps whether the class got it
// Each question carries two hints (Khan-style, step by step): the first names the topic and the kind
// of thinking it needs; the second takes away two wrong choices, or gives the first letter and the
// length of the word. A hard question answered after a hint counts as right, but not as hard-right
// for mastery (see practiceResult).
import { LEVELS, objectivesOf } from "./question-bank.js";
import { rng } from "./paper-maker.js";

export const PRACTICE_SIZE = 5;
export const PRACTICE_SIZES = [5, 6, 7];

function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
// "2 and −2" or "a + (n − 1)d": long or formula-like answers make poor choices beside one-word ones
/** The second hint of a say-it question: "Starts with m · 11 letters" (or "2 words", or digits). */
export function sayHint(answer) {
  const a = String(answer)
    .replace(/\s*\(.*?\)\s*$/, "")
    .trim();
  if (/^[−-]?[\d.,/]+$/.test(a)) return "It is a number.";
  const parts = a.split(/\s+/);
  const letters = a.replace(/[^\p{L}]/gu, "").length;
  return `Starts with "${a[0]}" · ${parts.length > 1 ? parts.length + " words" : letters + " letters"}`;
}

/**
 * Every question of a chapter that can be asked on the wall:
 * [{ key, kind: "choice" | "say", q, options[4] + answer | say, level, objective, topic, topicTitle, why? }]
 * bank and its chapter may be missing (then only the plans' homework counts).
 */
export function chapterPool(pack, bank, chapterId) {
  const chapter = pack.chapters.find((c) => c.id === chapterId);
  if (!chapter) return [];
  const bc = bank && (bank.chapters || []).find((c) => c.id === chapterId);
  const topics = Object.fromEntries(((bc && bc.topics) || []).map((t) => [t.id, t.title]));
  const objs = objectivesOf(pack.board).map((o) => o.key);
  const out = [];
  const seen = new Set();
  const add = (q) => {
    if (seen.has(q.q)) return;
    seen.add(q.q);
    out.push(q);
  };
  const rand = rng(chapterId.length * 7919 + 1);
  if (bc) {
    const rights = bc.questions.filter((q) => q.type === "match").map((q) => q.right);
    bc.questions.forEach((q, i) => {
      const base = {
        key: `${chapterId}/b${i}`,
        level: q.level,
        objective: q.objective,
        topic: q.topic,
        topicTitle: topics[q.topic] || chapter.title,
      };
      if (q.type === "mcq") add({ ...base, kind: "choice", q: q.q, options: q.options.slice(), answer: q.answer });
      else if (q.type === "blank") add({ ...base, kind: "say", q: q.q, say: q.answer });
      else if (q.type === "match") {
        const others = shuffle([...new Set(rights.filter((r) => !same(r, q.right)))], rand).slice(0, 3);
        if (others.length === 3)
          add({ ...base, kind: "choice", q: `Which goes with "${q.left}"?`, options: [q.right, ...others], answer: 0 });
      }
    });
  }
  (chapter.topics || []).forEach((t) => {
    const hw = (t.plan && t.plan.homework) || {};
    (hw.mcq || []).forEach((q, i) => {
      if (!Array.isArray(q.options) || q.options.length !== 4) return;
      const objective = objs[Math.min(Math.max(LEVELS.indexOf(q.level), 0), objs.length - 1)] || objs[0];
      add({
        key: `${chapterId}/${t.id}/m${i}`,
        kind: "choice",
        q: q.q,
        options: q.options.slice(),
        answer: q.answer,
        why: q.why,
        level: q.level || "medium",
        objective,
        topic: "",
        topicTitle: t.title,
      });
    });
  });
  return out;
}

/**
 * A practice set: `size` questions from the pool, easy first and at least one hard question when the
 * pool has one, not repeating the keys in `avoid` (the last set) while there are enough others.
 * Choices are shuffled; each question gets hints: [topic hint, { remove: [two wrong choices] }] for a
 * choice question, [topic hint, letter hint] for a say-it question.
 */
export function practiceSet(pool, { size = PRACTICE_SIZE, seed = 1, avoid = [], board = "cbse" } = {}) {
  const rand = rng(seed);
  const skip = new Set(avoid);
  let fresh = pool.filter((q) => !skip.has(q.key));
  if (fresh.length < size) fresh = pool.slice();
  // at most one say-it question in a set, so most answers come from the IR pen
  const say = shuffle(
    fresh.filter((q) => q.kind === "say"),
    rand,
  )[0];
  const n = say ? size - 1 : size;
  const choices = fresh.filter((q) => q.kind !== "say");
  const by = Object.fromEntries(
    LEVELS.map((l) => [
      l,
      shuffle(
        choices.filter((q) => q.level === l),
        rand,
      ),
    ]),
  );
  // aim for about 2 easy, 2 medium and 1 hard in five (more medium in six or seven)
  const want = { easy: Math.round(n * 0.35), hard: Math.max(1, Math.round(n * 0.2)) };
  want.medium = n - want.easy - want.hard;
  const picked = [];
  for (const l of LEVELS) picked.push(...by[l].splice(0, want[l]));
  const rest = shuffle(
    LEVELS.flatMap((l) => by[l]),
    rand,
  );
  while (picked.length < n && rest.length) picked.push(rest.shift());
  if (say) picked.push(say);
  const objLabel = Object.fromEntries(objectivesOf(board).map((o) => [o.key, o.label]));
  return picked
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level))
    .map((q) => {
      const skill = objLabel[q.objective] ? objLabel[q.objective].toLowerCase() : "";
      const first = `This is about ${q.topicTitle}.${skill ? ` It asks for ${skill}.` : ""}`;
      if (q.kind === "say") return { ...q, hints: [first, sayHint(q.say)] };
      const order = shuffle([0, 1, 2, 3], rand);
      const options = order.map((i) => q.options[i]);
      const answer = order.indexOf(q.answer);
      const wrong = shuffle(
        [0, 1, 2, 3].filter((i) => i !== answer),
        rand,
      ).slice(0, 2);
      return { ...q, options, answer, hints: [first, { remove: wrong.sort((a, b) => a - b) }] };
    });
}

/**
 * The result of a finished set, ready for POST /api/mastery: { score, total, hard, hardTotal }.
 * answers: [{ right: bool, hints: number }]. A hard question only counts as hard-right without hints.
 */
export function practiceResult(set, answers) {
  let score = 0;
  let hard = 0;
  let hardTotal = 0;
  set.forEach((q, i) => {
    const a = answers[i] || {};
    if (q.level === "hard") hardTotal++;
    if (a.right) {
      score++;
      if (q.level === "hard" && !a.hints) hard++;
    }
  });
  return { score, total: set.length, hard, hardTotal };
}
