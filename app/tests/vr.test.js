// MagicTouch VR (Meta Quest 3S / Quest 3): the scene list is valid data, every scene names a
// renderer that exists (a scene3d kit, a space build or a journey's table map), tours name real
// parts of our own models, steps are well formed, and the frozen reference page never loads VR.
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
    assert.equal(
      [s.kit, s.space, s.map, s.world].filter(Boolean).length,
      1,
      s.id + ": one renderer, kit, space, map or world",
    );
    if (s.world) {
      assert.ok(
        fs.existsSync(path.join(PUB, "vr", "worlds", s.world.build + ".js")),
        s.id + ": world " + s.world.build,
      );
      assert.ok(s.tour && s.tour.length >= 2, s.id + ": a walk-through needs a guided tour");
      assert.ok(s.sources && s.sources.length, s.id + ": a walk-through lists its sources");
      s.tour.forEach((t, i) => {
        assert.ok(Array.isArray(t.at) && t.at.length === 2, s.id + " stop " + i + ": at [x, z]");
        assert.ok(Array.isArray(t.look) && t.look.length === 3, s.id + " stop " + i + ": look [x, y, z]");
      });
    }
    if (s.kit) assert.ok(kits.includes(s.kit.kind), s.id + ": unknown kit " + s.kit.kind);
    if (s.space) assert.ok(["solar", "single"].includes(s.space.build), s.id + ": unknown space build");
    if (s.kit && s.kit.model) {
      const f = path.join(PUB, s.kit.model.src);
      assert.ok(fs.existsSync(f), s.id + ": model file " + s.kit.model.src);
      assert.ok(s.kit.model.credit, s.id + ": the model needs its credit");
    }
    if (s.tour) {
      assert.ok(
        (s.kit || s.world) && s.tour.length >= 2 && !s.step,
        s.id + ": a tour is two or more stops on a kit or a world, no step",
      );
      const parts = Object.keys((s.kit && s.kit.model && s.kit.model.parts) || {});
      s.tour.forEach((t, i) => {
        assert.ok(t.title && t.say, s.id + " stop " + i + ": title and say");
        if (t.part) assert.ok(!s.kit || !s.kit.model || parts.includes(t.part), s.id + ": unknown part " + t.part);
      });
    }
    if (s.map) {
      const a = JSON.parse(fs.readFileSync(path.join(PUB, "activities", s.map.activity, "activity.json"), "utf8"));
      const j = (a.journeys || []).find((x) => x.id === s.map.journey);
      assert.ok(j && j.steps.length >= 2, s.id + ": journey " + s.map.journey);
      const bm = j.baseMap || a.baseMap;
      assert.ok(bm && bm.svg && bm.geo, s.id + ": the map needs a code-drawn base map with a geo box");
    }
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

test("a walk-through moves only through the shared walk layer and its sounds through MagicAudio", () => {
  const walk = fs.readFileSync(path.join(PUB, "shared", "vr-walk.js"), "utf8");
  const worlds = fs.readdirSync(path.join(PUB, "vr", "worlds")).filter((f) => f.endsWith(".js"));
  assert.ok(worlds.length >= 1);
  [walk, ...worlds.map((f) => fs.readFileSync(path.join(PUB, "vr", "worlds", f), "utf8"))].forEach((src) => {
    assert.ok(!/speechSynthesis|new Audio\(|createOscillator/.test(src), "sounds go through MagicAudio");
    assert.ok(!/https?:\/\/(?!en\.wikipedia|whc\.unesco)/.test(src.replace(/\/\/.*$/gm, "")), "no remote files");
  });
  worlds.forEach((f) => {
    const src = fs.readFileSync(path.join(PUB, "vr", "worlds", f), "utf8");
    assert.match(src, /export function build\(/, f + " exports build()");
  });
});
