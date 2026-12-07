// The curriculum index (public/curriculum/index.json), read once, so the server can check that a
// pack and chapter a client sends really exist.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "curriculum", "index.json");
let chapters = null; // "<board>.<pack>" → Set of chapter ids

function load() {
  if (chapters) return chapters;
  chapters = new Map();
  try {
    for (const p of JSON.parse(fs.readFileSync(FILE, "utf8")).packs || []) {
      const key = `${p.board}.${path.basename(p.file, ".json")}`;
      chapters.set(key, new Set((p.chapters || []).map((c) => c.id)));
    }
  } catch {
    chapters = null; // no index (a bare test install): accept every chapter
    return null;
  }
  return chapters;
}

/** Is this chapter part of this pack? true when the index can't be read. */
export function chapterExists(pack, chapter) {
  const all = load();
  if (!all) return true;
  const set = all.get(pack);
  return !!set && set.has(chapter);
}

/**
 * The wall's lesson refs and week plans name a chapter by its number in the book
 * ("cbse.class-10-science.12.1"); practice and levels use its id. "12" → "magnetic-effects-…";
 * an id, or a number the index can't place, comes back as it was.
 */
export function chapterId(pack, chapter) {
  const c = String(chapter);
  if (!/^\d+$/.test(c)) return c;
  const all = load();
  const set = all && all.get(pack);
  return (set && [...set][+c - 1]) || c;
}
