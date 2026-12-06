// MagicTeacher question banks (public/question-bank/<board>/<level>-<subject>.json): the questions
// the paper maker draws from, written by us, offline. Pure data and checks; no DOM. Used by
// shared/paper-maker.js, teacher/paper.js, tools/curriculum.js and the tests.
//
// A bank file:
// { "board", "level", "subject", "copyright",
//   "chapters": [{ "id": "<chapter id in the curriculum pack>",
//                  "topics": [{ "id", "title" }],
//                  "questions": [{ "type", "topic", "objective", "level", "q", … }] }] }
//
// Question types:
//   mcq    { q, options: [4], answer: 0-3 }
//   blank  { q (with ____ where the word goes), answer }
//   vsa    { q, answer }            very short answer
//   sa     { q, answer }            short answer
//   la     { q, answer }            long answer
//   match  { left, right }          one pair; the paper puts pairs together in one table
//   case   { q (the passage: a short real-life situation, data or a source), parts: [{ q, answer }] }
//          2 to 5 parts; the case's marks are shared by its parts
// level: easy | medium | hard. objective: one of the board's objectives (OBJECTIVES below).

export const QTYPES = [
  { key: "mcq", label: "Multiple choice questions", marks: 1, ins: "Choose the correct answer." },
  { key: "blank", label: "Fill in the blanks", marks: 1, ins: "Fill in each blank." },
  { key: "vsa", label: "Very short answer questions", marks: 1, ins: "Answer in one word or one sentence." },
  { key: "sa", label: "Short answer questions", marks: 2, ins: "Answer in a few sentences." },
  { key: "la", label: "Long answer questions", marks: 5, ins: "Answer in detail. Draw diagrams where needed." },
  { key: "match", label: "Match the following", marks: 1, ins: "Match each item in column A with one in column B." },
  {
    key: "case",
    label: "Case-based questions",
    marks: 4,
    ins: "Read each passage carefully and answer the questions that follow it.",
  },
];
export const CASE_PARTS = { min: 2, max: 5 };
export const QTYPE = Object.fromEntries(QTYPES.map((t) => [t.key, t]));
export const LEVELS = ["easy", "medium", "hard"];

// What each question tests. CBSE uses the thinking skills of its competency-based papers; Telangana
// SSC uses the State's academic standards. Default weightages add up to 100.
export const OBJECTIVES = {
  cbse: [
    { key: "remember", label: "Remembering", hint: "Recall facts, terms and definitions.", weight: 20 },
    { key: "understand", label: "Understanding", hint: "Explain ideas in one's own words.", weight: 35 },
    { key: "apply", label: "Applying", hint: "Use ideas to solve problems in new situations.", weight: 30 },
    { key: "analyse", label: "Analysing", hint: "Reason, compare, evaluate and justify.", weight: 15 },
  ],
  "bse-tg": [
    { key: "understand", label: "Conceptual understanding", hint: "Explain concepts and give reasons.", weight: 40 },
    { key: "question", label: "Asking questions", hint: "Ask questions and make hypotheses.", weight: 15 },
    { key: "experiment", label: "Experimentation", hint: "Plan and explain experiments.", weight: 20 },
    { key: "info", label: "Information skills", hint: "Collect, read and use information.", weight: 15 },
    { key: "draw", label: "Drawing and models", hint: "Communicate through diagrams and models.", weight: 10 },
  ],
};
export const objectivesOf = (board) => OBJECTIVES[board] || OBJECTIVES.cbse;

const str = (v) => typeof v === "string" && v.trim().length > 0;

/** Problems with one question (empty list when it is fine). */
export function questionProblems(q, topicIds, objectiveKeys) {
  const out = [];
  if (!QTYPE[q.type]) return [`unknown type "${q.type}"`];
  if (!topicIds.includes(q.topic)) out.push(`unknown topic "${q.topic}"`);
  if (!objectiveKeys.includes(q.objective)) out.push(`unknown objective "${q.objective}"`);
  if (!LEVELS.includes(q.level)) out.push(`level must be easy, medium or hard`);
  if (q.type === "match") {
    if (!str(q.left) || !str(q.right)) out.push("a match pair needs left and right");
    return out;
  }
  if (!str(q.q)) out.push("q is missing");
  if (q.type === "case") {
    const parts = q.parts;
    if (!Array.isArray(parts) || parts.length < CASE_PARTS.min || parts.length > CASE_PARTS.max)
      out.push(`a case needs ${CASE_PARTS.min} to ${CASE_PARTS.max} parts`);
    else if (!parts.every((p) => p && str(p.q) && str(p.answer))) out.push("each part needs q and answer");
    return out;
  }
  if (q.type === "mcq") {
    if (!Array.isArray(q.options) || q.options.length !== 4 || !q.options.every(str)) out.push("needs 4 options");
    else if (new Set(q.options).size !== 4) out.push("options must differ");
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) out.push("answer must be 0 to 3");
  } else {
    if (!str(q.answer)) out.push("answer is missing");
    if (q.type === "blank" && !/_{3,}/.test(q.q || "")) out.push("a blank needs ____ in q");
  }
  return out;
}

/** Problems with a whole bank, checked against its curriculum pack. */
export function bankProblems(bank, pack) {
  const out = [];
  if (!bank || typeof bank !== "object") return ["not an object"];
  for (const k of ["board", "level", "subject"])
    if (pack && bank[k] !== pack[k]) out.push(`${k} "${bank[k]}" does not match the pack's "${pack[k]}"`);
  if (!str(bank.copyright)) out.push("copyright is missing");
  const objectiveKeys = objectivesOf(bank.board).map((o) => o.key);
  const chapterIds = pack ? pack.chapters.map((c) => c.id) : null;
  const seenCh = new Set();
  (bank.chapters || []).forEach((c, ci) => {
    const w = `chapter ${c.id || ci + 1}`;
    if (chapterIds && !chapterIds.includes(c.id)) out.push(`${w}: not a chapter of the pack`);
    if (seenCh.has(c.id)) out.push(`${w}: listed twice`);
    seenCh.add(c.id);
    if (!Array.isArray(c.topics) || !c.topics.length || !c.topics.every((t) => str(t.id) && str(t.title)))
      out.push(`${w}: topics must be a list of { id, title }`);
    const topicIds = (c.topics || []).map((t) => t.id);
    if (new Set(topicIds).size !== topicIds.length) out.push(`${w}: topic ids must differ`);
    const texts = new Set();
    (c.questions || []).forEach((q, qi) => {
      questionProblems(q, topicIds, objectiveKeys).forEach((m) => out.push(`${w} question ${qi + 1}: ${m}`));
      const t = q.type === "match" ? q.left : q.q;
      if (texts.has(t)) out.push(`${w} question ${qi + 1}: repeats an earlier question`);
      texts.add(t);
    });
    if (!(c.questions || []).length) out.push(`${w}: has no questions`);
  });
  return out;
}

/** Question counts by type for one bank: { mcq: n, … , total }. */
export function bankCounts(bank) {
  const out = Object.fromEntries(QTYPES.map((t) => [t.key, 0]));
  let total = 0;
  for (const c of bank.chapters || [])
    for (const q of c.questions || []) {
      out[q.type] = (out[q.type] || 0) + 1;
      total++;
    }
  return { ...out, total };
}
