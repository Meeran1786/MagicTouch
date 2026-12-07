// State boards in MagicTeacher: every board has a short name and its own name for Classes 11 and 12,
// and every pack made from a board map (tools/board-maps, tools/board-packs.js) matches its map, so a
// fix to a shared CBSE chapter reaches the state packs that reuse it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARDS, BOARD_SHORT, boardShort, boardLevelName } from "../public/shared/curriculum-schema.js";
import { allMaps, buildPack } from "../tools/board-packs.js";
import fs from "node:fs";

test("every board has a short name", () => {
  for (const b of Object.keys(BOARDS)) assert.ok(BOARD_SHORT[b], b);
  assert.equal(boardShort("kseab"), "Karnataka SSLC");
  assert.equal(boardShort("nope"), "nope");
});

test("boards name the years after Class 10 their own way", () => {
  assert.equal(boardLevelName("cbse", "inter-1"), "Class 11");
  assert.equal(boardLevelName("kseab", "inter-2"), "2nd PUC");
  assert.equal(boardLevelName("bse-tg", "inter-1"), null);
  assert.equal(boardLevelName("cbse", "class-10"), null);
});

test("every board map names a known board, and its packs match the map", () => {
  const maps = allMaps();
  assert.ok(maps.length >= 4);
  const cache = {};
  for (const { map } of maps) {
    assert.ok(BOARDS[map.board], map.board);
    for (const spec of map.packs) {
      const { rel, pack, bank } = buildPack(map.board, spec, cache);
      const disk = JSON.parse(fs.readFileSync(new URL(`../public/curriculum/${rel}.json`, import.meta.url), "utf8"));
      assert.deepEqual(disk, pack, rel);
      if (bank) {
        const b = JSON.parse(fs.readFileSync(new URL(`../public/question-bank/${rel}.json`, import.meta.url), "utf8"));
        assert.deepEqual(b, bank, "bank " + rel);
      }
    }
  }
});

test("shared chapters keep their plans, and a board's own chapters keep theirs", () => {
  const sci = JSON.parse(fs.readFileSync(new URL("../public/curriculum/bseb/class-10-science.json", import.meta.url)));
  const cbse = JSON.parse(fs.readFileSync(new URL("../public/curriculum/cbse/class-10-science.json", import.meta.url)));
  const el = (p) => p.chapters.find((c) => c.id === "electricity");
  assert.deepEqual(el(sci).topics, el(cbse).topics);
  const own = sci.chapters.find((c) => c.id === "sources-of-energy");
  assert.equal(own.topics.length, 1);
});
