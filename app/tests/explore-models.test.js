// Explore real 3D models: every library topic that brings its own model has the file,
// and every part the model names is a branch of that topic's mind map.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { normalizeTopic, flatNodes } from "../public/shared/explore-schema.js";

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));

test("every real 3D model is on disk and names only the topic's own parts", () => {
  const index = read("../public/explore/topics/index.json").topics;
  let n = 0;
  for (const { id } of index) {
    const t = normalizeTopic(read(`../public/explore/topics/${id}.json`));
    const m = t.model3d && t.model3d.model;
    if (!m) continue;
    n++;
    assert.ok(fs.existsSync(new URL("../public" + m.src, import.meta.url)), `${id}: ${m.src}`);
    assert.ok(m.credit, `${id}: model credit`);
    if (id === "heart") continue; // the heart kit names its own parts
    const ids = new Set(flatNodes(t).map((f) => f.node.id));
    for (const k of Object.keys(m.parts || {})) assert.ok(ids.has(k), `${id}: ${k}`);
  }
  assert.ok(n >= 6, "the real models are found");
});

test("Class 9 Science has its 12 Explore chapters, with the cell and the ear in real 3D", () => {
  const index = read("../public/explore/topics/index.json").topics;
  const c9 = [
    "cell-life",
    "tissues",
    "motion",
    "mixtures",
    "forces",
    "work-energy",
    "atom-inside",
    "matter-atoms",
    "sound",
    "reproduction",
    "diversity",
    "earth-system",
  ];
  for (const id of c9) {
    assert.ok(
      index.some((t) => t.id === id),
      id,
    );
    assert.equal(read(`../public/explore/topics/${id}.json`).level, "Class 9", id);
  }
  for (const id of ["cell-life", "sound"])
    assert.equal(read(`../public/explore/topics/${id}.json`).model3d.kind, "real", id);
});
