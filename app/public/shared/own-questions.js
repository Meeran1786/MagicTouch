// MagicTeacher: a teacher's own questions. Each wall login can add questions to any chapter of a
// curriculum pack; they are kept on the classroom server (/api/my-questions) and join the MagicTouch
// question bank wherever it is used: the paper maker, worksheets, exit tickets and the Learning Path.
// Pure checks and merging, plus one small loader for the browser. Used by server/api.js too.
//
// Stored per login and pack ("<board>.<pack>"): { "<chapter id>": [question, …] }, where a question
// has the bank's shape (shared/question-bank.js) with topic "own", plus an id and savedAt.
import { questionProblems, objectivesOf, QTYPE, LEVELS } from "./question-bank.js";

export const OWN_TOPIC = { id: "own", title: "Our own questions" };
export const OWN_KEEP = 400; // questions per login and pack
export const OWN_TEXT_MAX = 2500; // characters in a question or an answer
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const QID_RE = /^q[a-z0-9]{4,20}$/;

/** The fields a question of this type keeps; anything else is dropped. */
export function cleanOwn(q) {
  const base = { type: q.type, topic: OWN_TOPIC.id, objective: q.objective, level: q.level };
  const t = (s) => String(s ?? "").trim();
  if (q.type === "match") return { ...base, left: t(q.left), right: t(q.right) };
  if (q.type === "mcq") return { ...base, q: t(q.q), options: (q.options || []).map(t), answer: Number(q.answer) };
  if (q.type === "case")
    return {
      ...base,
      q: t(q.q),
      parts: (Array.isArray(q.parts) ? q.parts : []).map((p) => ({ q: t(p && p.q), answer: t(p && p.answer) })),
    };
  return { ...base, q: t(q.q), answer: t(q.answer) };
}

/** Problems with one of a teacher's questions for a board (empty list when it is fine). */
export function ownQuestionProblems(q, board) {
  if (!q || typeof q !== "object") return ["not a question"];
  if (!QTYPE[q.type]) return [`unknown type "${q.type}"`];
  if (q.id != null && !QID_RE.test(String(q.id))) return ["unknown question id"];
  const c = cleanOwn(q);
  const out = questionProblems(
    c,
    [OWN_TOPIC.id],
    objectivesOf(board).map((o) => o.key),
  );
  const texts =
    c.type === "match"
      ? [c.left, c.right]
      : [c.q, ...(c.options || []), c.answer, ...(c.parts || []).flatMap((p) => [p.q, p.answer])];
  if (texts.some((s) => typeof s === "string" && s.length > OWN_TEXT_MAX))
    out.push(`keep each part under ${OWN_TEXT_MAX} characters`);
  return out;
}

export const chapterIdOk = (id) => typeof id === "string" && id.length <= 80 && ID_RE.test(id);

/** How many questions a stored pack holds. */
export const ownCount = (own) => Object.values(own || {}).reduce((n, l) => n + l.length, 0);

/**
 * The bank with the teacher's questions added: each chapter that has some gets the "Our own
 * questions" topic. A chapter with no MagicTouch bank questions gets its chapter title as its first
 * topic, so the plans' homework keeps its own topic. Own questions carry own: true.
 * bank may be null (a pack without a bank); pack is the curriculum pack.
 */
export function withOwnQuestions(bank, own, pack) {
  if (!own || !ownCount(own)) return bank;
  const out = bank
    ? { ...bank, chapters: bank.chapters.map((c) => ({ ...c })) }
    : { board: pack.board, level: pack.level, subject: pack.subject, copyright: pack.copyright || "", chapters: [] };
  out.copyright = `${out.copyright} Some questions were written by the school's own teachers.`.trim();
  pack.chapters.forEach((pc) => {
    const list = (own[pc.id] || []).filter((q) => !ownQuestionProblems(q, pack.board).length);
    if (!list.length) return;
    let c = out.chapters.find((x) => x.id === pc.id);
    if (!c) {
      c = { id: pc.id, topics: [{ id: "main", title: pc.title }], questions: [] };
      out.chapters.push(c);
    }
    c.topics = [...(c.topics || []).filter((t) => t.id !== OWN_TOPIC.id), OWN_TOPIC];
    c.questions = [...(c.questions || []), ...list.map((q) => ({ ...cleanOwn(q), id: q.id, own: true }))];
  });
  return out;
}

/** A short line naming a question, for lists. */
export function ownLabel(q) {
  return q.type === "match" ? `${q.left} → ${q.right}` : q.q;
}

/** A level's name. */
export const levelName = (l) => ({ easy: "Easy", medium: "Medium", hard: "Hard" })[l] || l;
export { LEVELS };

/**
 * Browser: the MagicTouch bank of a pack merged with this login's own questions. Works without a
 * login or a server (then it is just the bank). packKey is "<board>.<pack file name>".
 */
export async function loadBankWithOwn(pack, packKey, token) {
  const [board, name] = packKey.split(".");
  let bank = null;
  try {
    const r = await fetch(`/question-bank/${board}/${name}.json`);
    bank = r.ok ? await r.json() : null;
  } catch {
    bank = null;
  }
  if (!token) return bank;
  try {
    const r = await fetch(`/api/my-questions?pack=${encodeURIComponent(packKey)}`, {
      cache: "no-cache",
      headers: { Authorization: "Bearer " + token },
    });
    if (!r.ok) return bank;
    return withOwnQuestions(bank, (await r.json()).chapters, pack);
  } catch {
    return bank;
  }
}
