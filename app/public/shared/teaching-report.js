// MagicTeacher · School view "Teaching" report (pure functions, also used by the tests).
// From the server's /api/school/teaching answer and the curriculum index it works out, per
// classroom wall and curriculum pack: chapters and periods taught on the wall's lesson screen,
// lessons shown and minutes, and the class's mastery. Everything is per wall, nothing per child.
import { parseLessonRef, masterySummary, MASTERY_LEVELS } from "./curriculum-schema.js";

const SHORT_BOARD = { cbse: "CBSE", "bse-tg": "Telangana SSC", "bse-ap": "AP SSC" };

/** "class-10" → "Class 10", "inter-1" → "Inter 1st year". */
export function levelName(level) {
  const m = /^class-(\d+)$/.exec(level);
  if (m) return "Class " + m[1];
  const i = /^inter-([12])$/.exec(level);
  if (i) return `Inter ${i[1] === "1" ? "1st" : "2nd"} year`;
  return String(level || "");
}

/** "<board>.<pack name>" for an index entry, e.g. "cbse.class-10-science". */
export function packKeyOf(entry) {
  const name = String(entry.file)
    .split("/")
    .pop()
    .replace(/\.json$/, "");
  return `${entry.board}.${name}`;
}

/** Periods of each chapter (a chapter with no written periods yet counts as one). */
function periodsOf(entry) {
  return entry.chapters.map((c) => Math.max(1, (c.topics || []).length));
}

/**
 * One row per wall and pack that the wall taught in the period or has mastery for:
 * { wall, pack, title, board, chapters, chaptersTaught, periods, periodsTaught, lessons, seconds,
 *   lastDay, mastery: { levels, percent, checked } }.
 * Mastery covers every period of the pack (a period with no quiz is Not started); `checked` counts
 * the periods that have a quiz. Rows come sorted by wall, then class, then subject.
 */
export function teachingRows(report, index) {
  const packs = new Map((index.packs || []).map((p) => [packKeyOf(p), p]));
  const rows = new Map();
  const row = (wall, key) => {
    const entry = packs.get(key);
    if (!entry) return null;
    const id = `${wall}|${key}`;
    if (!rows.has(id))
      rows.set(id, { wall, key, entry, taught: new Map(), lessons: 0, seconds: 0, lastDay: "", levels: {} });
    return rows.get(id);
  };
  for (const l of report.lessons || []) {
    const ref = parseLessonRef(String(l.app).replace(/^lesson:/, ""));
    if (!ref) continue;
    const r = row(l.wall, `${ref.board}.${ref.pack}`);
    if (!r) continue;
    const ch = r.taught.get(ref.chapter) || new Set();
    ch.add(ref.topic);
    r.taught.set(ref.chapter, ch);
    r.lessons += l.sessions || 0;
    r.seconds += l.seconds || 0;
    if (l.day > r.lastDay) r.lastDay = l.day;
  }
  for (const [wall, levels] of Object.entries(report.mastery || {})) {
    for (const [lesson, level] of Object.entries(levels)) {
      const ref = parseLessonRef(lesson);
      if (!ref) continue;
      const r = row(+wall, `${ref.board}.${ref.pack}`);
      if (r) r.levels[`${ref.chapter}.${ref.topic}`] = level;
    }
  }
  const out = [];
  for (const r of rows.values()) {
    const per = periodsOf(r.entry);
    const all = [];
    let checked = 0;
    per.forEach((n, ci) => {
      for (let ti = 1; ti <= n; ti++) {
        const lv = r.levels[`${ci + 1}.${ti}`];
        if (lv !== undefined) checked++;
        all.push(Math.min(MASTERY_LEVELS.length - 1, Math.max(0, lv || 0)));
      }
    });
    let periodsTaught = 0;
    for (const [ci, topics] of r.taught) periodsTaught += [...topics].filter((t) => t <= (per[ci - 1] || 0)).length;
    out.push({
      wall: r.wall,
      pack: r.key,
      title: `${levelName(r.entry.level)} ${r.entry.subjectName}`,
      board: SHORT_BOARD[r.entry.board] || r.entry.board,
      level: r.entry.level,
      chapters: per.length,
      chaptersTaught: [...r.taught.keys()].filter((c) => c <= per.length).length,
      periods: all.length,
      periodsTaught,
      lessons: r.lessons,
      seconds: r.seconds,
      lastDay: r.lastDay,
      mastery: { ...masterySummary(all), checked },
    });
  }
  const levelNum = (l) => (/^inter-(\d)/.test(l) ? 10 + +l.slice(6) : parseInt(l.replace(/\D+/g, ""), 10) || 0);
  return out.sort((a, b) => a.wall - b.wall || levelNum(a.level) - levelNum(b.level) || a.title.localeCompare(b.title));
}

/** School totals for the KPI cards. */
export function teachingTotals(rows, report) {
  const walls = new Set(rows.filter((r) => r.lessons > 0).map((r) => r.wall));
  const checked = rows.reduce((a, r) => a + r.mastery.checked, 0);
  const strong = rows.reduce((a, r) => a + r.mastery.levels[3] + r.mastery.levels[4], 0);
  return {
    lessons: rows.reduce((a, r) => a + r.lessons, 0),
    seconds: rows.reduce((a, r) => a + r.seconds, 0),
    walls: walls.size,
    chaptersTaught: rows.reduce((a, r) => a + r.chaptersTaught, 0),
    checked,
    strong,
    papers: Object.values(report.papers || {}).reduce((a, n) => a + n, 0),
  };
}
