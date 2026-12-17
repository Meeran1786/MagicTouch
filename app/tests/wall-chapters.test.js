// The wall's class page: the board's chapters and the activities that belong to each subject.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { railFor, boardsFor, pickBoard, packsFor, lessonInfo, lessonId } from "../public/shared/wall-chapters.js";
import { parseLessonRef } from "../public/shared/curriculum-schema.js";

const index = JSON.parse(fs.readFileSync(new URL("../public/curriculum/index.json", import.meta.url)));
const acts = JSON.parse(fs.readFileSync(new URL("../public/activities/index.json", import.meta.url)));
const items = (level) => acts.filter((a) => a.level === level).map((a) => ({ id: a.id, subject: a.subject }));

test("the wall follows its own pick, then the licence, then CBSE", () => {
  assert.equal(pickBoard({}), "cbse");
  assert.equal(pickBoard({ licence: "bse-tg" }), "bse-tg");
  assert.equal(pickBoard({ saved: "kseab", licence: "bse-tg" }), "kseab");
  assert.equal(pickBoard({ saved: "nope", licence: "also-nope" }), "cbse");
});

test("CBSE Class 6 to 12 show every chapter of every subject", () => {
  for (const level of ["class-6", "class-7", "class-8", "class-9", "class-10", "inter-1", "inter-2"]) {
    const rail = railFor({ index, board: "cbse", level, items: items(level) });
    const packs = packsFor(index, "cbse", level);
    assert.ok(packs.length >= 3, level);
    packs.forEach((p) => {
      const r = rail.find((x) => x.pack === p);
      assert.ok(r, `${level} ${p.subject}`);
      assert.equal(r.chapters.length, p.chapters.length);
    });
    // every activity of the class is somewhere on the rail, once
    const shown = rail.flatMap((r) => r.items.map((i) => i.id));
    assert.equal(shown.length, items(level).length, level);
    assert.equal(new Set(shown).size, shown.length, level);
  }
});

test("an Inter science activity a plan opens sits under that plan's subject", () => {
  const rail = railFor({ index, board: "cbse", level: "inter-1", items: items("inter-1") });
  const phys = rail.find((r) => r.key === "physics");
  assert.ok(phys.items.length > 0, "Physics has its simulations");
  const linked = new Set(phys.chapters.flatMap((c) => c.activities));
  phys.items.forEach((i) => assert.ok(i.subject === "physics" || linked.has(i.id), i.id));
});

test("a class with no chapters keeps its activities", () => {
  // Pre-KG has activities but no CBSE chapters: every activity stays on its own subject's rail
  const rail = railFor({ index, board: "cbse", level: "prekg", items: items("prekg") });
  assert.ok(rail.length >= 1);
  rail.forEach((r) => assert.equal(r.pack, null));
  assert.equal(
    rail.reduce((n, r) => n + r.items.length, 0),
    items("prekg").length,
  );
});

test("CBSE Classes 1 to 5 have chapters on the wall, EVS beside Maths from Class 3", () => {
  for (let n = 1; n <= 5; n++) {
    const subjects = packsFor(index, "cbse", `class-${n}`).map((p) => p.subject);
    assert.deepEqual(subjects, n >= 3 ? ["maths", "evs", "english"] : ["maths", "english"], `class-${n}`);
  }
  // Class 1's counting activity sits under its Maths chapters
  const rail = railFor({ index, board: "cbse", level: "class-1", items: items("class-1") });
  assert.equal(rail[0].key, "maths");
  assert.equal(
    rail.reduce((n, r) => n + r.items.length, 0),
    items("class-1").length,
  );
});

test("CBSE Nursery, LKG and UKG have English, Maths and My World on the wall", async () => {
  const { LEVEL_KEYS } = await import("../public/shared/levels.js");
  assert.deepEqual(LEVEL_KEYS.slice(0, 5), ["nursery", "prekg", "lkg", "ukg", "class-1"]);
  for (const level of ["nursery", "lkg", "ukg"]) {
    const packs = packsFor(index, "cbse", level);
    assert.deepEqual(packs.map((p) => p.subject).sort(), ["english", "evs", "maths"], level);
    const rail = railFor({ index, board: "cbse", level, items: items(level) });
    packs.forEach((p) =>
      assert.ok(
        rail.find((r) => r.pack === p),
        `${level} ${p.subject}`,
      ),
    );
    // the early years' own activities all stay on the rail
    const shown = rail.flatMap((r) => r.items.map((i) => i.id));
    assert.equal(shown.length, items(level).length, level);
  }
  // early-years plans are 30-minute periods
  const pack = JSON.parse(fs.readFileSync(new URL("../public/curriculum/cbse/ukg-maths.json", import.meta.url)));
  assert.ok(pack.chapters.every((c) => c.topics[0].plan.minutes === 30));
});

test("chapter tiles open the lesson screen and name their chapter", () => {
  const [pack] = packsFor(index, "cbse", "class-10");
  const id = lessonId(pack, 2);
  const ref = parseLessonRef(id.slice(7));
  assert.ok(ref);
  const info = lessonInfo(index, ref);
  assert.equal(info.title, pack.chapters[1].title);
  assert.equal(info.subject, pack.subject);
  assert.ok(boardsFor(index, "class-10").includes("cbse"));
  assert.equal(boardsFor(index, "prekg").length, 0);
});
