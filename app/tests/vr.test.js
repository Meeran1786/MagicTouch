// MagicTouch VR (Meta Quest 3S / Quest 3): the scene list is valid data, every scene names a
// renderer that exists, steps are well formed, and the frozen reference page never loads VR.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const data = JSON.parse(fs.readFileSync(path.join(PUB, "vr", "scenes.json"), "utf8"));
const scene3d = fs.readFileSync(path.join(PUB, "shared", "scene3d.js"), "utf8");
const kits = [...scene3d.matchAll(/^ {2}([a-z]+)\(low\) \{/gm)].map((m) => m[1]);

test("VR scenes are complete and point at real renderers", () => {
  const ids = new Set();
  const scenes = data.groups.flatMap((g) => g.scenes);
  assert.ok(scenes.length >= 6);
  scenes.forEach((s) => {
    assert.ok(s.id && !ids.has(s.id), "unique id " + s.id);
    ids.add(s.id);
    ["title", "classes", "about"].forEach((k) => assert.ok(s[k], s.id + " needs " + k));
    assert.ok(!!s.kit !== !!s.space, s.id + ": one renderer, kit or space");
    if (s.kit) assert.ok(kits.includes(s.kit.kind), s.id + ": unknown kit " + s.kit.kind);
    if (s.space) assert.ok(["solar", "single"].includes(s.space.build), s.id + ": unknown space build");
    if (s.step) {
      const n = s.step.values.length;
      assert.ok(n >= 2 && s.step.label, s.id + ": step needs a label and two values");
      if (s.step.names) assert.equal(s.step.names.length, n, s.id + ": one name per value");
      assert.ok((s.step.start || 0) < n, s.id + ": start inside the values");
    }
  });
});

test("VR follows the makers' age rule (Class 8 and above, 13+)", () => {
  assert.match(data.ageNote, /Class 8 and above/);
  assert.match(data.ageNote, /13\+/);
});

test("the frozen reference page never loads the VR layer", () => {
  const ref = fs.readFileSync(path.join(PUB, "engine", "templates", "reference-ohms-law.html"), "utf8");
  assert.ok(!/vr\.js|MagicVR/.test(ref));
});
