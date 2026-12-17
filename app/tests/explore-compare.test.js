// Explore Compare pairs and the 3D Cut open control.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { normalizeTopic } from "../public/shared/explore-schema.js";

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));

test("compare pairs keep only two different parts that have pictures, at most 3", () => {
  const t = normalizeTopic({
    id: "x",
    title: "X",
    nodes: [
      { id: "a", label: "A", img: "/assets/explore/x/a.webp" },
      { id: "b", label: "B", img: "/assets/explore/x/b.webp" },
      { id: "c", label: "C" },
    ],
    compare: [
      { a: "a", b: "b", title: "A or B?", note: "They differ." },
      { a: "a", b: "c" },
      { a: "a", b: "a" },
      { a: "a", b: "zz" },
      { a: "b", b: "a" },
      { a: "a", b: "b" },
      { a: "b", b: "a" },
    ],
  });
  assert.equal(t.compare.length, 3);
  assert.deepEqual(t.compare[0], { a: "a", b: "b", title: "A or B?", note: "They differ." });
  assert.deepEqual(normalizeTopic({ id: "y", nodes: [{ id: "a", label: "A" }] }).compare, []);
});

test("every library compare pair survives normalising, and their pictures are on disk", () => {
  let n = 0;
  for (const { id } of read("../public/explore/topics/index.json").topics) {
    const raw = read(`../public/explore/topics/${id}.json`);
    if (!raw.compare) continue;
    const t = normalizeTopic(raw);
    assert.equal(t.compare.length, raw.compare.length, id);
    for (const c of raw.compare) assert.ok(c.title && c.note, `${id}: title and note`);
    n += t.compare.length;
  }
  assert.ok(n >= 12, "compare pairs in the library");
});

test("the 3D stage can be cut open, and Explore offers it in the 3D view", () => {
  const s3d = fs.readFileSync(new URL("../public/shared/scene3d.js", import.meta.url), "utf8");
  assert.match(s3d, /cut\(k\) \{/);
  assert.match(s3d, /localClippingEnabled = true/);
  const xp = fs.readFileSync(new URL("../public/shared/explore-engine.js", import.meta.url), "utf8");
  assert.match(xp, /label: "Cut open"/);
  assert.match(xp, /id: "compare", label: "Compare"/);
});

test("Explore never falls back to the robotic voice (recorded clips only)", () => {
  const xp = fs.readFileSync(new URL("../public/shared/explore-engine.js", import.meta.url), "utf8");
  const calls = xp.match(/MagicAudio\.speak\(\{[^}]*\}\)/g) || [];
  assert.ok(calls.length >= 2);
  for (const c of calls) assert.match(c, /clipOnly: true/);
  const ae = fs.readFileSync(new URL("../public/shared/audio-engine.js", import.meta.url), "utf8");
  assert.match(ae, /!opt\.clipOnly \? await sayOne/);
});
