// MagicTouch MagicTeacher: the curriculum pack schema and its checks. Pure functions, no DOM.
// Used by the teacher page (public/teacher/), tools/curriculum.js and tests/curriculum.test.js.
//
// A pack is one board + class + subject: public/curriculum/<board>/<level>-<subject>.json
// {
//   "board": "bse-tg", "level": "class-10", "subject": "science", "subjectName": "Physical Science",
//   "status": "draft" | "approved", "copyright": "© Maqsusi EduTech …",
//   "chapters": [{ "id", "title", "book"?: "<textbook>", "topics": [{ "id", "title", "plan": {
//     "minutes": 40,
//     "outcomes": ["…"], "prerequisites": ["…"], "keywords": [{ "term", "meaning" }],
//     "phases": [{ "phase": "engage" | "explore" | "explain" | "elaborate" | "evaluate",
//                  "minutes", "title", "steps": ["…"], "ask": ["…"], "materials": ["…"],
//                  "activity"?: { "id": "<activity id>", "step"?: "<pack step label>" } }],
//     "wall"?: { "diagram"?: { "id", "step"? }, "model3d"?: { "id", "step"? } },   the lesson screen's
//              Diagram and 3D tabs (model3d must be an activity with a "scene3d" picture),
//     "recap": "…",
//     "homework": { "mcq": [{ "level": "easy" | "medium" | "hard", "q", "options": [4], "answer": 0-3, "why"? }],
//                   "short": [{ "q", "answer" }] } } }] }]
// }
// A chapter with "topics": [] is on the syllabus map but its period plans are still being written.

export const PHASES = [
  { key: "engage", label: "Engage", hint: "Spark curiosity" },
  { key: "explore", label: "Explore", hint: "Hands-on discovery" },
  { key: "explain", label: "Explain", hint: "Teach the idea" },
  { key: "elaborate", label: "Elaborate", hint: "Apply it" },
  { key: "evaluate", label: "Evaluate", hint: "Check understanding" },
];
export const PHASE_KEYS = PHASES.map((p) => p.key);
export const MCQ_LEVELS = ["easy", "medium", "hard"];
export const BOARDS = {
  cbse: "Central Board of Secondary Education (CBSE)",
  "bse-tg": "Board of Secondary Education, Telangana",
  "bse-ap": "Board of Secondary Education, Andhra Pradesh",
  kseab: "Karnataka School Examination and Assessment Board",
  "dge-tn": "Tamil Nadu State Board (Directorate of Government Examinations)",
  msbshse: "Maharashtra State Board of Secondary and Higher Secondary Education",
  mpbse: "Board of Secondary Education, Madhya Pradesh",
  bseb: "Bihar School Examination Board",
  upmsp: "Uttar Pradesh Madhyamik Shiksha Parishad (UP Board)",
};
/** Short board names for pickers, lists and paper headers. */
export const BOARD_SHORT = {
  cbse: "CBSE",
  "bse-tg": "Telangana SSC",
  "bse-ap": "Andhra Pradesh SSC",
  kseab: "Karnataka SSLC",
  "dge-tn": "Tamil Nadu SSLC",
  msbshse: "Maharashtra SSC",
  mpbse: "MP Board",
  bseb: "Bihar Board",
  upmsp: "UP Board",
};
export const boardShort = (b) => BOARD_SHORT[b] || b;
// What each board calls the two years after Class 10 (the inter-1 / inter-2 levels); Telangana and
// Andhra Pradesh say "Inter 1st / 2nd year", the default level label.
const SENIOR_NAMES = {
  cbse: ["Class 11", "Class 12"],
  "dge-tn": ["Class 11", "Class 12"],
  msbshse: ["Class 11", "Class 12"],
  mpbse: ["Class 11", "Class 12"],
  kseab: ["1st PUC", "2nd PUC"],
  bseb: ["Class 11", "Class 12"],
  upmsp: ["Class 11", "Class 12"],
};
/** The board's own name for a level ("Class 11", "1st PUC"), or null to use the default label. */
export function boardLevelName(board, level) {
  const i = { "inter-1": 0, "inter-2": 1 }[level];
  return i == null || !SENIOR_NAMES[board] ? null : SENIOR_NAMES[board][i];
}

const str = (v) => typeof v === "string" && v.trim().length > 0;
const strList = (v) => Array.isArray(v) && v.length > 0 && v.every(str);
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** True when an activity (or a step of its lesson pack) draws a realistic 3D picture (scene3d). */
function has3d(a, all) {
  if (a.scene3d) return true;
  return (a.steps || []).some(
    (s) => (s.activity && s.activity.scene3d) || (s.ref && all && all[s.ref] && all[s.ref].scene3d),
  );
}

/**
 * The lesson screen's address: "<board>.<pack>.<chapter>.<topic>[.<phase>]" with 1-based numbers,
 * e.g. "cbse.class-10-science.1.1". The wall opens it as the app id "lesson:" + that.
 */
export const LESSON_RE = /^([a-z0-9-]+)\.([a-z0-9-]+)\.([1-9][0-9]{0,2})\.([1-9][0-9]{0,2})(?:\.([1-5]))?$/;
export function lessonRef(board, file, chapter, topic, phase) {
  const name = String(file)
    .split("/")
    .pop()
    .replace(/\.json$/, "");
  return [board, name, chapter, topic].concat(phase ? [phase] : []).join(".");
}
export function parseLessonRef(ref) {
  const m = LESSON_RE.exec(String(ref || ""));
  if (!m) return null;
  return {
    board: m[1],
    pack: m[2],
    chapter: +m[3],
    topic: +m[4],
    phase: m[5] ? +m[5] : 1,
    file: `/curriculum/${m[1]}/${m[2]}.json`,
  };
}

/** Every activity this plan opens on the wall: [{ id, step, phase }]. */
export function planActivities(plan) {
  return ((plan && plan.phases) || [])
    .filter((p) => p.activity && p.activity.id)
    .map((p) => ({ id: p.activity.id, step: p.activity.step || "", phase: p.phase }));
}

/** Chapters and written period plans in a pack (or its index entry): { chapters, planned, plans }. */
export function packCounts(pack) {
  const chapters = (pack.chapters || []).length;
  const planned = (pack.chapters || []).filter((c) => (c.topics || []).length).length;
  const plans = (pack.chapters || []).reduce((n, c) => n + (c.topics || []).length, 0);
  return { chapters, planned, plans };
}

/** Total minutes of a plan's phases. */
export function phaseMinutes(plan) {
  return ((plan && plan.phases) || []).reduce((n, p) => n + (+p.minutes || 0), 0);
}

/**
 * Problems with one pack, as readable lines (empty = fine).
 * opts.levels: known level keys; opts.activities: { id: activity } to check wall links and step labels.
 */
export function packProblems(pack, opts = {}) {
  const out = [];
  const e = (m) => out.push(m);
  if (!pack || typeof pack !== "object") return ["the pack is not an object"];
  if (!BOARDS[pack.board]) e(`unknown board "${pack.board}"`);
  if (opts.levels && !opts.levels.includes(pack.level)) e(`unknown level "${pack.level}"`);
  if (!str(pack.subject)) e("subject is missing");
  if (!str(pack.subjectName)) e("subjectName is missing");
  if (!["draft", "approved"].includes(pack.status)) e(`status must be draft or approved, not "${pack.status}"`);
  if (!str(pack.copyright) || !pack.copyright.includes("Maqsusi EduTech"))
    e('copyright must name Maqsusi EduTech, e.g. "© 2026 Maqsusi EduTech. All rights reserved."');
  if (!Array.isArray(pack.chapters) || !pack.chapters.length) {
    e("a pack needs at least one chapter");
    return out;
  }
  const chapterIds = new Set();
  pack.chapters.forEach((c, ci) => {
    const cw = `chapter ${ci + 1} (${c.id || "no id"})`;
    if (!ID_RE.test(c.id || "")) e(`${cw}: id must be lower-case words joined by dashes`);
    if (chapterIds.has(c.id)) e(`${cw}: duplicate chapter id`);
    chapterIds.add(c.id);
    if (!str(c.title)) e(`${cw}: title is missing`);
    if (c.book != null && !str(c.book)) e(`${cw}: book must be the textbook's name`);
    if (!Array.isArray(c.topics)) return e(`${cw}: topics must be a list (empty while its plans are being written)`);
    const topicIds = new Set();
    c.topics.forEach((t, ti) => {
      const w = `${cw} › topic ${ti + 1} (${t.id || "no id"})`;
      if (!ID_RE.test(t.id || "")) e(`${w}: id must be lower-case words joined by dashes`);
      if (topicIds.has(t.id)) e(`${w}: duplicate topic id`);
      topicIds.add(t.id);
      if (!str(t.title)) e(`${w}: title is missing`);
      planProblems(t.plan, opts).forEach((m) => e(`${w}: ${m}`));
    });
  });
  return out;
}

/** Problems with one period plan. */
export function planProblems(plan, opts = {}) {
  const out = [];
  const e = (m) => out.push(m);
  if (!plan || typeof plan !== "object") return ["plan is missing"];
  if (!(plan.minutes >= 20 && plan.minutes <= 90)) e("minutes must be between 20 and 90");
  if (!strList(plan.outcomes)) e("outcomes must be a list of sentences");
  if (!strList(plan.prerequisites)) e("prerequisites must be a list of sentences");
  if (
    !Array.isArray(plan.keywords) ||
    !plan.keywords.length ||
    !plan.keywords.every((k) => str(k.term) && str(k.meaning))
  )
    e("keywords must be a list of { term, meaning }");
  const keys = (plan.phases || []).map((p) => p.phase);
  if (keys.join() !== PHASE_KEYS.join()) e(`phases must be ${PHASE_KEYS.join(", ")} in that order`);
  (plan.phases || []).forEach((p) => {
    const w = `phase ${p.phase}`;
    if (!(p.minutes > 0)) e(`${w}: minutes must be more than 0`);
    if (!str(p.title)) e(`${w}: title is missing`);
    if (!strList(p.steps)) e(`${w}: steps must be a list of sentences`);
    if (p.ask != null && !strList(p.ask)) e(`${w}: ask must be a list of questions`);
    if (p.materials != null && !strList(p.materials)) e(`${w}: materials must be a list`);
    if (p.activity) {
      const a = opts.activities && opts.activities[p.activity.id];
      if (opts.activities && !a) e(`${w}: no activity "${p.activity.id}"`);
      if (a && p.activity.step) {
        const labels = (a.steps || []).map((s) => s.label);
        if (!labels.includes(p.activity.step))
          e(`${w}: activity "${p.activity.id}" has no step "${p.activity.step}" (has: ${labels.join(", ") || "none"})`);
      }
    }
  });
  if (plan.wall != null) {
    if (typeof plan.wall !== "object" || Array.isArray(plan.wall)) e("wall must be { diagram, model3d }");
    else
      Object.keys(plan.wall).forEach((k) => {
        const v = plan.wall[k];
        if (k !== "diagram" && k !== "model3d") return e(`wall: unknown tab "${k}" (use diagram or model3d)`);
        if (!v || !str(v.id)) return e(`wall ${k}: needs an activity id`);
        const a = opts.activities && opts.activities[v.id];
        if (opts.activities && !a) return e(`wall ${k}: no activity "${v.id}"`);
        if (a && v.step && !(a.steps || []).some((s) => s.label === v.step))
          e(`wall ${k}: activity "${v.id}" has no step "${v.step}"`);
        if (a && k === "model3d" && !has3d(a, opts.activities)) e(`wall model3d: activity "${v.id}" has no 3D picture`);
      });
  }
  const total = phaseMinutes(plan);
  if (plan.minutes && total !== plan.minutes) e(`phase minutes add up to ${total}, not ${plan.minutes}`);
  if (!str(plan.recap)) e("recap is missing");
  const hw = plan.homework || {};
  if (!Array.isArray(hw.mcq) || !hw.mcq.length) e("homework needs multiple-choice questions");
  (hw.mcq || []).forEach((q, i) => {
    const w = `homework MCQ ${i + 1}`;
    if (!MCQ_LEVELS.includes(q.level)) e(`${w}: level must be ${MCQ_LEVELS.join(", ")}`);
    if (!str(q.q)) e(`${w}: question is missing`);
    if (!Array.isArray(q.options) || q.options.length !== 4 || !q.options.every(str)) e(`${w}: needs 4 options`);
    else if (new Set(q.options).size !== 4) e(`${w}: options must differ`);
    if (!(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4)) e(`${w}: answer must be 0 to 3`);
  });
  if (!Array.isArray(hw.short) || !hw.short.length) e("homework needs short-answer questions");
  (hw.short || []).forEach((q, i) => {
    if (!str(q.q) || !str(q.answer)) e(`homework short answer ${i + 1}: needs q and answer`);
  });
  return out;
}

/** The index the teacher page loads: one entry per pack, with its chapters and topics (no plans). */
export function indexEntry(pack, file) {
  return {
    file,
    board: pack.board,
    level: pack.level,
    subject: pack.subject,
    subjectName: pack.subjectName,
    status: pack.status,
    chapters: pack.chapters.map((c) => {
      const acts = chapterActivities(c);
      return {
        id: c.id,
        title: c.title,
        topics: c.topics.map((t) => ({ id: t.id, title: t.title })),
        ...(acts.length ? { activities: acts } : {}),
      };
    }),
  };
}

/** Every wall activity a chapter's plans open (phases, Diagram and 3D tabs), each id once. */
export function chapterActivities(chapter) {
  const ids = [];
  (chapter.topics || []).forEach((t) => {
    const plan = t.plan || {};
    const wall = plan.wall || {};
    [...planActivities(plan).map((a) => a.id), wall.diagram && wall.diagram.id, wall.model3d && wall.model3d.id]
      .filter(Boolean)
      .forEach((id) => ids.includes(id) || ids.push(id));
  });
  return ids;
}

// ── Class mastery (the wall's Class mastery tab) ──
// The class answers a period plan's multiple-choice questions together on the wall; each finished quiz
// is kept as { day: "YYYY-MM-DD", score, total, hard, hardTotal } (hard = hard questions right). The
// server keeps the last MASTERY_KEEP quizzes per class and period. Nothing is stored per child.
export const MASTERY_LEVELS = [
  { key: "not-started", label: "Not started", points: 0 },
  { key: "tried", label: "Tried", points: 0 },
  { key: "familiar", label: "Familiar", points: 50 },
  { key: "proficient", label: "Proficient", points: 80 },
  { key: "mastered", label: "Mastered", points: 100 },
];
export const MASTERY_KEEP = 10;
export const MASTERY_STRONG = 0.8; // share right for a strong quiz (with every hard question right)
export const MASTERY_OK = 0.6; // share right for a fair quiz

/**
 * The class's level for one period from its quizzes, oldest first, as an index into MASTERY_LEVELS.
 * A strong quiz (≥ 80 % and every hard question right) makes the class Proficient, and a second strong
 * quiz on a later day while Proficient makes it Mastered. A fair quiz (≥ 60 %) is Familiar (Mastered
 * slips to Proficient). A weak quiz is Tried (Proficient or Mastered slip to Familiar).
 */
export function masteryLevel(quizzes) {
  let level = 0;
  let strongDay = null;
  for (const q of quizzes || []) {
    if (!(q && q.total > 0)) continue;
    const share = q.score / q.total;
    const strong = share >= MASTERY_STRONG && (q.hard || 0) >= (q.hardTotal || 0);
    if (strong) {
      level = level >= 3 && strongDay && q.day > strongDay ? 4 : Math.max(level, 3);
      if (!strongDay || q.day > strongDay) strongDay = q.day;
    } else {
      strongDay = null;
      if (share >= MASTERY_OK) level = level === 4 ? 3 : 2;
      else level = level >= 3 ? 2 : 1;
    }
  }
  return level;
}

/** Mastery of a set of periods: { levels: counts per level, percent: points / (100 × periods) }. */
export function masterySummary(levelIndexes) {
  const levels = MASTERY_LEVELS.map(() => 0);
  let points = 0;
  levelIndexes.forEach((i) => {
    levels[i]++;
    points += MASTERY_LEVELS[i].points;
  });
  return { levels, percent: levelIndexes.length ? Math.round(points / levelIndexes.length) : 0 };
}

/** Problems with a quiz result sent to the server (empty = fine). */
export function quizProblems(q) {
  const n = (v) => Number.isInteger(v) && v >= 0 && v <= 50;
  if (!q || typeof q !== "object") return ["result is missing"];
  const out = [];
  if (!n(q.total) || q.total < 1) out.push("total must be 1 to 50");
  if (!n(q.score) || q.score > q.total) out.push("score must be 0 to total");
  if (!n(q.hardTotal) || q.hardTotal > q.total) out.push("hardTotal must be 0 to total");
  if (!n(q.hard) || q.hard > q.hardTotal || q.hard > q.score) out.push("hard must be 0 to hardTotal");
  return out;
}
