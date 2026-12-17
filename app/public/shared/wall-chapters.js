// The wall's class page, chapter by chapter: which syllabus (board) the wall follows, and for one
// class the subjects in the rail, each with the board's chapters (MagicTeacher period plans, opened on
// the wall as "lesson:<board>.<pack>.<chapter>.<period>") and the interactive activities that belong
// to it. Pure functions over the curriculum index (/curriculum/index.json, written by
// tools/curriculum.js) and the activity catalogue (shared/catalog.js); used by launcher.js and tests.
import { BOARDS, BOARD_SHORT, lessonRef } from "./curriculum-schema.js";

export const BOARD_KEY = "mtWallBoard"; // localStorage: the board picked on this wall
export const DEFAULT_BOARD = "cbse";

// Rail order: the core subjects first, then the senior science and commerce/humanities ones.
const ORDER = [
  "maths",
  "science",
  "evs",
  "physics",
  "chemistry",
  "biology",
  "social",
  "english",
  "hindi",
  "sanskrit",
  "economics",
  "accountancy",
  "business-studies",
  "history",
  "political-science",
  "geography",
  "sociology",
  "psychology",
  "computer-science",
  "informatics-practices",
];
const rank = (s) => (ORDER.includes(s) ? ORDER.indexOf(s) : ORDER.length);

/** The packs of one board and class, in rail order. */
export function packsFor(index, board, level) {
  const packs = ((index && index.packs) || []).filter(
    (p) => p.board === board && p.level === level && p.chapters.some((c) => c.topics.length),
  );
  return packs.sort((a, b) => rank(a.subject) - rank(b.subject));
}

/** The boards that have at least one pack for this class (CBSE first). */
export function boardsFor(index, level) {
  const have = new Set(((index && index.packs) || []).filter((p) => p.level === level).map((p) => p.board));
  return Object.keys(BOARDS).filter((b) => have.has(b));
}

/** The board this wall shows: its own pick, else the licence's board, else CBSE (when it has packs). */
export function pickBoard({ saved, licence } = {}) {
  if (saved && BOARDS[saved]) return saved;
  if (licence && BOARDS[licence]) return licence;
  return DEFAULT_BOARD;
}

export const boardName = (b) => BOARD_SHORT[b] || b;

/** The pack's file name ("class-10-science") from its index entry. */
export const packName = (pack) =>
  String(pack.file)
    .split("/")
    .pop()
    .replace(/\.json$/, "");

/** The app id that opens period `period` (1-based) of chapter `n` (1-based) on the wall. */
export const lessonId = (pack, n, period = 1) => "lesson:" + lessonRef(pack.board, pack.file, n, period);

/** Chapter n of a pack, as a shelf tile: { n, title, periods: [app id, …], activities }. */
export function chapterTile(pack, n) {
  const c = pack.chapters[n - 1];
  return {
    n,
    title: c.title,
    periods: c.topics.map((t, i) => lessonId(pack, n, i + 1)),
    activities: c.activities || [],
  };
}

/**
 * The class page's rail: [{ key, label, pack | null, chapters: [tile], items: [activity] }].
 * A board's subject comes with its chapters and the activities of the same subject, plus any
 * activity one of its plans opens (an Inter "science" simulation lands under Physics, Chemistry or
 * Biology). Activities that no subject took keep a rail entry of their own subject.
 * labelOf(subject): the catalogue's label for an activity subject.
 */
export function railFor({ index, board, level, items, labelOf = (s) => s }) {
  const packs = packsFor(index, board, level);
  const taken = new Set();
  const rail = packs.map((pack) => {
    const linked = new Set(pack.chapters.flatMap((c) => c.activities || []));
    const own = items.filter((i) => !taken.has(i.id) && (i.subject === pack.subject || linked.has(i.id)));
    own.forEach((i) => taken.add(i.id));
    return {
      key: pack.subject,
      label: pack.subjectName,
      pack,
      // a chapter whose plans are still being written is left off the wall until it has one
      chapters: pack.chapters.map((c, i) => chapterTile(pack, i + 1)).filter((c) => c.periods.length),
      items: own,
    };
  });
  // activities whose subject has no pack here, in catalogue order
  items.forEach((i) => {
    if (taken.has(i.id)) return;
    let r = rail.find((x) => !x.pack && x.key === i.subject);
    if (!r) rail.push((r = { key: i.subject, label: labelOf(i.subject), pack: null, chapters: [], items: [] }));
    r.items.push(i);
  });
  return rail;
}

/** Chapter title and period for a lesson app id, or null: { title, n, period, periods, subject }. */
export function lessonInfo(index, ref) {
  if (!ref) return null;
  const pack = ((index && index.packs) || []).find((p) => p.board === ref.board && packName(p) === ref.pack);
  const c = pack && pack.chapters[ref.chapter - 1];
  if (!c) return null;
  return { title: c.title, n: ref.chapter, period: ref.topic, periods: c.topics.length, subject: pack.subject };
}
