// MagicTeacher question papers. Pure functions, no DOM; used by teacher/paper.js and the tests.
//
// A teacher builds a paper in four steps:
//   1. setup      board, class, subject, exam name, total marks, chapters and topics, and how much of
//                 the paper tests each objective (weights, adding up to 100)
//   2. format     rows of { type, count, marks, required }: e.g. 6 multiple-choice questions of 1 mark
//                 each, all required; or 3 long answers of 5 marks, answer any 2
//   3. blueprint  one slot per question with its topic and objective (planBlueprint), which the
//                 teacher can change
//   4. paper      the questions that fit each slot (fillPaper), drawn from the question bank
//                 (public/question-bank/…) and the period plans' homework, with an answer key
// The same blueprint and seed always give the same paper; another seed gives another set.
import { QTYPE, QTYPES, LEVELS, objectivesOf } from "./question-bank.js";

export { QTYPES, QTYPE, LEVELS, objectivesOf };

/** Ready-made formats. Marks counted = required × marks per row. */
export const PRESETS = [
  {
    key: "unit-test",
    label: "Unit Test",
    marks: 20,
    minutes: 45,
    rows: [
      { type: "mcq", count: 5, marks: 1, required: 5 },
      { type: "blank", count: 3, marks: 1, required: 3 },
      { type: "vsa", count: 3, marks: 1, required: 3 },
      { type: "sa", count: 2, marks: 2, required: 2 },
      { type: "la", count: 1, marks: 5, required: 1 },
    ],
  },
  {
    key: "formative",
    label: "Formative Assessment",
    marks: 20,
    minutes: 40,
    rows: [
      { type: "mcq", count: 6, marks: 1, required: 6 },
      { type: "blank", count: 2, marks: 1, required: 2 },
      { type: "match", count: 4, marks: 1, required: 4 },
      { type: "vsa", count: 2, marks: 1, required: 2 },
      { type: "sa", count: 3, marks: 2, required: 3 },
    ],
  },
  {
    key: "class-test",
    label: "Class Test",
    marks: 10,
    minutes: 20,
    rows: [
      { type: "mcq", count: 4, marks: 1, required: 4 },
      { type: "blank", count: 2, marks: 1, required: 2 },
      { type: "sa", count: 2, marks: 2, required: 2 },
    ],
  },
  {
    key: "summative",
    label: "Summative / Term exam",
    marks: 80,
    minutes: 180,
    rows: [
      { type: "mcq", count: 16, marks: 1, required: 16 },
      { type: "blank", count: 4, marks: 1, required: 4 },
      { type: "match", count: 4, marks: 1, required: 4 },
      { type: "vsa", count: 6, marks: 2, required: 6 },
      { type: "sa", count: 8, marks: 3, required: 8 },
      { type: "la", count: 5, marks: 5, required: 4 },
    ],
  },
  {
    key: "board-style",
    label: "Board-style paper with case studies",
    marks: 80,
    minutes: 180,
    rows: [
      { type: "mcq", count: 20, marks: 1, required: 20 },
      { type: "vsa", count: 6, marks: 2, required: 6 },
      { type: "sa", count: 7, marks: 3, required: 7 },
      { type: "la", count: 4, marks: 5, required: 3 },
      { type: "case", count: 3, marks: 4, required: 3 },
    ],
  },
];

/** Marks a format is worth (each row: required × marks). */
export const templateMarks = (rows) =>
  (rows || []).reduce((s, r) => s + (Number(r.required) || 0) * (Number(r.marks) || 0), 0);

/** Problems with a format (empty list when it can be used). */
export function templateProblems(rows, totalMarks) {
  const out = [];
  if (!rows || !rows.length) out.push("Add at least one row.");
  (rows || []).forEach((r, i) => {
    const w = `Row ${i + 1}`;
    if (!QTYPE[r.type]) out.push(`${w}: choose a question type.`);
    if (!(r.count >= 1)) out.push(`${w}: needs at least 1 question.`);
    if (!(r.marks > 0)) out.push(`${w}: marks per question must be more than 0.`);
    if (!(r.required >= 1) || r.required > r.count) out.push(`${w}: required must be 1 to ${r.count || 1}.`);
  });
  const got = templateMarks(rows);
  if (totalMarks && Math.abs(got - totalMarks) > 1e-9)
    out.push(`The format adds up to ${fmt(got)} marks, not ${fmt(totalMarks)}.`);
  return out;
}
export const fmt = (n) => (Number.isInteger(n) ? String(n) : n === 0.5 ? "½" : String(+n.toFixed(2)));

/** A small seeded random number generator (mulberry32). */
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
/** A seed from any text. */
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

/** Every topic a teacher can pick for a chapter: the bank's topics, else one topic for the chapter. */
export function chapterTopics(pack, bank, chapterId) {
  const bc = bank && (bank.chapters || []).find((c) => c.id === chapterId);
  if (bc && bc.topics && bc.topics.length)
    return bc.topics.map((t) => ({ key: `${chapterId}/${t.id}`, title: t.title }));
  const c = pack.chapters.find((x) => x.id === chapterId);
  return [{ key: `${chapterId}/all`, title: c ? c.title : chapterId }];
}

/**
 * All questions for the chosen chapters: the bank's own questions and the period plans' homework.
 * topicKeys ("<chapter>/<topic>") narrow it further when given. Each question gets a unique key, its
 * chapter number and title, and topicKey.
 */
export function collectQuestions(pack, bank, chapterIds, topicKeys = null) {
  const board = pack.board;
  const objs = objectivesOf(board).map((o) => o.key);
  const want = topicKeys && topicKeys.length ? new Set(topicKeys) : null;
  const out = [];
  pack.chapters.forEach((c, ci) => {
    if (!chapterIds.includes(c.id)) return;
    const topics = chapterTopics(pack, bank, c.id);
    const base = { chapter: c.title, chapterNo: ci + 1, chapterId: c.id };
    const bc = bank && (bank.chapters || []).find((x) => x.id === c.id);
    const known = new Set();
    if (bc)
      bc.questions.forEach((q, i) => {
        const topicKey = `${c.id}/${q.topic}`;
        known.add(q.type === "match" ? q.left : q.q);
        out.push({ ...q, ...base, topicKey, key: `${c.id}/b${i}` });
      });
    // the plans' homework counts too: multiple choice as mcq, short answers as sa. Its level maps
    // to the first three objectives (easy → recall, medium → understanding, hard → applying).
    (c.topics || []).forEach((t) => {
      const hw = (t.plan && t.plan.homework) || {};
      const topicKey = topics[0].key;
      (hw.mcq || []).forEach((q, i) => {
        if (known.has(q.q)) return;
        const objective = objs[Math.min(LEVELS.indexOf(q.level), objs.length - 1)] || objs[0];
        out.push({
          type: "mcq",
          q: q.q,
          options: q.options,
          answer: q.answer,
          why: q.why,
          level: q.level,
          objective,
          ...base,
          topicKey,
          key: `${c.id}/${t.id}/m${i}`,
        });
      });
      (hw.short || []).forEach((q, i) => {
        if (known.has(q.q)) return;
        out.push({
          type: "sa",
          q: q.q,
          answer: q.answer,
          level: "medium",
          objective: objs[1] || objs[0],
          ...base,
          topicKey,
          key: `${c.id}/${t.id}/s${i}`,
        });
      });
    });
  });
  return want ? out.filter((q) => want.has(q.topicKey)) : out;
}

/** How many of n items each share should get (largest remainder), for weights adding up to any total. */
export function apportion(n, weights) {
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map((w) => (n * w) / total);
  const out = raw.map(Math.floor);
  let left = n - out.reduce((a, b) => a + b, 0);
  raw
    .map((r, i) => [r - out[i], i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .forEach(([, i]) => {
      if (left > 0) {
        out[i]++;
        left--;
      }
    });
  return out;
}

/** Difficulty mixes a teacher can start from (% easy, medium, hard). */
export const LEVEL_MIXES = [
  { key: "balanced", label: "Balanced", mix: { easy: 30, medium: 50, hard: 20 } },
  { key: "easy", label: "Easy paper", mix: { easy: 60, medium: 30, hard: 10 } },
  { key: "hard", label: "Hard paper", mix: { easy: 10, medium: 40, hard: 50 } },
];

/**
 * The blueprint: one slot per question in the format, each with a topic, an objective and a level.
 * Objectives and levels follow their weights by marks; topics are spread evenly by marks. A slot
 * prefers a combination that still has a question of its type left, so the paper can be filled.
 * Returns [{ row, n, type, marks, topicKey, objective, level }].
 */
export function planBlueprint({ questions, rows, weights, levels, topicKeys, seed = 1 }) {
  const rand = rng(seed);
  const objKeys = Object.keys(weights).filter((k) => weights[k] > 0);
  const lvlW = levels || LEVEL_MIXES[0].mix;
  const lvlKeys = LEVELS.filter((l) => (lvlW[l] || 0) > 0);
  if (!lvlKeys.length) lvlKeys.push("medium");
  const slots = [];
  rows.forEach((r, ri) => {
    for (let n = 0; n < r.count; n++) slots.push({ row: ri, n, type: r.type, marks: Number(r.marks) || 0 });
  });
  const totalMarks = slots.reduce((s, x) => s + x.marks, 0) || 1;
  const wSum = objKeys.reduce((s, k) => s + weights[k], 0) || 1;
  const lSum = lvlKeys.reduce((s, k) => s + (lvlW[k] || 0), 0) || 1;
  const objGot = Object.fromEntries(objKeys.map((k) => [k, 0]));
  const lvlGot = Object.fromEntries(lvlKeys.map((k) => [k, 0]));
  const topicGot = Object.fromEntries(topicKeys.map((k) => [k, 0]));
  const left = new Map(); // `${type}|${topic}|${objective}|${level}` → questions not yet planned
  const bump = (k, d) => left.set(k, (left.get(k) || 0) + d);
  for (const q of questions) bump(`${q.type}|${q.topicKey}|${q.objective}|${q.level}`, 1);
  const order = shuffle(slots, rand).sort((a, b) => b.marks - a.marks);
  for (const s of order) {
    let best = null;
    for (const t of shuffle(topicKeys, rand))
      for (const o of objKeys)
        for (const l of lvlKeys) {
          const have = left.get(`${s.type}|${t}|${o}|${l}`) || 0;
          const objNeed = (weights[o] / wSum) * totalMarks - objGot[o];
          const lvlNeed = ((lvlW[l] || 0) / lSum) * totalMarks - lvlGot[l];
          const topicNeed = totalMarks / topicKeys.length - topicGot[t];
          const score = (have > 0 ? 1000 : 0) + objNeed * 2 + lvlNeed * 2 + topicNeed;
          if (!best || score > best.score) best = { score, t, o, l };
        }
    if (!best) best = { t: topicKeys[0], o: objKeys[0] || "", l: lvlKeys[0] };
    s.topicKey = best.t;
    s.objective = best.o;
    s.level = best.l;
    objGot[best.o] = (objGot[best.o] || 0) + s.marks;
    lvlGot[best.l] = (lvlGot[best.l] || 0) + s.marks;
    topicGot[best.t] = (topicGot[best.t] || 0) + s.marks;
    const k = `${s.type}|${best.t}|${best.o}|${best.l}`;
    if (left.get(k)) bump(k, -1);
  }
  return slots;
}

/**
 * The paper: for each slot, an unused question of the slot's type with its topic and objective; if
 * there is none, the same topic with any objective, then any chosen topic. Returns
 * { sections: [{ row, type, label, ins, count, marks, required, items: [{ slot, q, … }] }], notes }.
 * MCQ options are shuffled (answer points into the new order). Match pairs are listed with the right
 * column shuffled, and matchKey gives each left item's letter.
 */
export function fillPaper({ questions, rows, slots, seed = 1 }) {
  const rand = rng(seed);
  const pool = shuffle(questions, rand);
  const used = new Set();
  const notes = [];
  const take = (test) => {
    const q = pool.find((x) => !used.has(x.key) && test(x));
    if (q) used.add(q.key);
    return q;
  };
  const sections = rows.map((r, ri) => ({
    row: ri,
    type: r.type,
    label: QTYPE[r.type] ? QTYPE[r.type].label : r.type,
    ins: QTYPE[r.type] ? QTYPE[r.type].ins : "",
    count: r.count,
    marks: Number(r.marks) || 0,
    required: r.required,
    items: [],
  }));
  let relaxed = 0;
  let levelMiss = 0;
  for (const s of slots) {
    const sec = sections[s.row];
    if (!sec) continue;
    const lv = (x) => !s.level || x.level === s.level;
    let q =
      take((x) => x.type === s.type && x.topicKey === s.topicKey && x.objective === s.objective && lv(x)) ||
      take((x) => x.type === s.type && x.topicKey === s.topicKey && lv(x)) ||
      take((x) => x.type === s.type && x.topicKey === s.topicKey && x.objective === s.objective) ||
      take((x) => x.type === s.type && x.topicKey === s.topicKey);
    if (!q) {
      q = take((x) => x.type === s.type && lv(x)) || take((x) => x.type === s.type);
      if (q) relaxed++;
    }
    if (q && s.level && q.level !== s.level) levelMiss++;
    if (!q) continue;
    if (q.type === "mcq") {
      const order = shuffle([0, 1, 2, 3], rand);
      q = { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
    }
    sec.items.push({ slot: s, ...q });
  }
  for (const sec of sections) {
    if (sec.items.length < sec.count)
      notes.push(
        `${sec.label}: only ${sec.items.length} of ${sec.count} found in these chapters. Pick more chapters or topics, or change the format.`,
      );
    if (sec.type === "match" && sec.items.length) {
      const right = shuffle(
        sec.items.map((x, i) => ({ text: x.right, i })),
        rand,
      );
      sec.right = right.map((x) => x.text);
      sec.matchKey = sec.items.map((x, i) => right.findIndex((y) => y.i === i));
    }
  }
  if (levelMiss)
    notes.push(
      `${levelMiss} question(s) are at a different difficulty than the blueprint asked for (not enough in the bank).`,
    );
  if (relaxed) notes.push(`${relaxed} question(s) come from a different topic than the blueprint asked for.`);
  const marks = sections.reduce((s, x) => s + Math.min(x.required, x.items.length) * x.marks, 0);
  return { sections, notes, marks };
}

/** Marks by objective, topic and level in a blueprint: { objectives, topics, levels } of key → marks. */
export function blueprintMarks(slots, rows) {
  const objectives = {};
  const topics = {};
  const levels = {};
  for (const s of slots) {
    const r = rows[s.row];
    // a row with internal choice counts required/count of each question's marks
    const m = r ? (s.marks * r.required) / r.count : s.marks;
    objectives[s.objective] = (objectives[s.objective] || 0) + m;
    topics[s.topicKey] = (topics[s.topicKey] || 0) + m;
    if (s.level) levels[s.level] = (levels[s.level] || 0) + m;
  }
  return { objectives, topics, levels };
}

// ── saved papers (POST /api/papers) ──
export const PAPERS_KEEP = 100;
const PACK_KEY = /^[a-z0-9-]+\.[a-z0-9-]+$/;
/** Problems with a paper record before it is saved (empty list when it is fine). */
export function paperProblems(p) {
  const out = [];
  if (!p || typeof p !== "object" || Array.isArray(p)) return ["not an object"];
  if (JSON.stringify(p).length > 60000) out.push("too large");
  if (typeof p.name !== "string" || !p.name.trim() || p.name.length > 120) out.push("name must be 1 to 120 letters");
  if (typeof p.pack !== "string" || !PACK_KEY.test(p.pack)) out.push("unknown pack");
  if (!Array.isArray(p.chapters) || !p.chapters.length || !p.chapters.every((c) => typeof c === "string"))
    out.push("chapters must be a list");
  if (!Array.isArray(p.rows) || !p.rows.length || p.rows.length > 20) out.push("rows must be a list of 1 to 20");
  else out.push(...templateProblems(p.rows).map((m) => m.replace(/\.$/, "")));
  if (!Array.isArray(p.slots) || p.slots.length > 200) out.push("slots must be a list of at most 200");
  if (!Number.isInteger(p.seed) || p.seed < 0) out.push("seed must be a whole number");
  return out;
}
