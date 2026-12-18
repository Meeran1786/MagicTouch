// Explore inside lessons: every chapter that /explore/chapters.json maps is a real chapter of its
// pack (CBSE or another board), and every topic it opens is in the Explore library.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chapterTopics } from "../public/shared/explore-schema.js";

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));

test("every mapped chapter exists and opens only library topics", () => {
  const map = read("../public/explore/chapters.json");
  const ids = new Set(read("../public/explore/topics/index.json").topics.map((t) => t.id));
  const used = new Set();
  let n = 0;
  for (const [pack, chapters] of Object.entries(map.packs)) {
    // CBSE packs by file name, every other board as "<board>/<pack>"
    const rel = pack.includes("/") ? pack : "cbse/" + pack;
    const file = new URL(`../public/curriculum/${rel}.json`, import.meta.url);
    assert.ok(fs.existsSync(file), `pack ${pack}`);
    const have = new Set(JSON.parse(fs.readFileSync(file, "utf8")).chapters.map((c) => c.id));
    for (const [ch, topics] of Object.entries(chapters)) {
      assert.ok(have.has(ch), `${pack}: chapter ${ch}`);
      assert.ok(topics.length >= 1, `${pack}/${ch}: topics`);
      for (const t of topics) {
        assert.ok(ids.has(t), `${pack}/${ch}: topic ${t}`);
        used.add(t);
      }
      n++;
    }
  }
  assert.ok(n >= 60, "chapters mapped");
  // every board has its chapters mapped, not CBSE only
  for (const board of ["bse-tg", "bse-ap", "upmsp", "kseab", "dge-tn", "msbshse", "mpbse", "bseb"])
    assert.ok(
      Object.keys(map.packs).some((k) => k.startsWith(board + "/")),
      `board ${board}`,
    );
  // every Class 9 to 12 library topic opens from at least one lesson
  const unused = [...ids].filter((t) => !used.has(t) && !["elephant", "ganga"].includes(t));
  assert.deepEqual(unused, []);
});

test("chapterTopics reads the board's own map first, then the shared one", () => {
  const map = {
    packs: { "class-10-science": { heredity: ["mendel-peas"] }, "x/class-10-science": { heredity: ["dna"] } },
  };
  assert.deepEqual(chapterTopics(map, "cbse", "class-10-science", "heredity"), ["mendel-peas"]);
  assert.deepEqual(chapterTopics(map, "x", "class-10-science", "heredity"), ["dna"]);
  assert.deepEqual(chapterTopics(map, "cbse", "class-10-science", "nope"), []);
  assert.deepEqual(chapterTopics(null, "cbse", "class-10-science", "heredity"), []);
});
