// The Contextual Stage (CLAUDE.md §9): every activity gets a backdrop, by its file or by class + subject.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { THEMES, THEME_NAMES, tierOf, sketchLevel, wantsSketch, resolveScene } from "../public/shared/scene-themes.js";

const ACT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/activities");

test("the scene taxonomy has the four tiers and twenty scenes", () => {
  assert.equal(THEME_NAMES.length, 20);
  for (const tier of ["early", "primary", "middle", "senior"])
    assert.ok(
      THEME_NAMES.some((n) => THEMES[n].tier === tier),
      tier,
    );
});

test("class levels map to tiers; Nursery to Class 2 get the sketch reveal", () => {
  assert.equal(tierOf("nursery"), "early");
  assert.equal(tierOf("lkg"), "early");
  assert.equal(tierOf("class-3"), "primary");
  assert.equal(tierOf("class-6"), "middle");
  assert.equal(tierOf("inter-2"), "senior");
  assert.ok(sketchLevel("class-2"));
  assert.ok(!sketchLevel("class-3"));
  assert.ok(wantsSketch({ level: "nursery", template: "picture-reveal" }));
  assert.ok(!wantsSketch({ level: "class-5", template: "picture-reveal" }));
  assert.ok(!wantsSketch({ level: "nursery", template: "emoji-quiz" }));
  assert.ok(!wantsSketch({ level: "lkg", template: "picture-reveal", sketch: false }));
});

test("a named scene wins; 'none' turns the backdrop off; the fallback fits class and subject", () => {
  assert.equal(resolveScene({ level: "nursery", scene: "canopy" }), "canopy");
  assert.equal(
    resolveScene({ level: "class-9", template: "explore", scene: "<svg/>", backdrop: "chem-lab" }),
    "chem-lab",
  );
  assert.equal(resolveScene({ level: "class-9", backdrop: "none" }), null);
  assert.equal(resolveScene({ level: "class-5", subject: "science", title: "The water cycle" }), "weather-sky");
  assert.equal(resolveScene({ level: "class-8", subject: "maths" }), "math-grid");
  assert.equal(resolveScene({ level: "inter-2", subject: "social", title: "Supply and demand" }), "economics-stage");
  assert.equal(resolveScene({ level: "class-6", subject: "science", template: "space3d" }), "optics-dark");
});

test("every activity in the app resolves to a scene (no blank stage)", () => {
  for (const id of fs.readdirSync(ACT)) {
    const p = path.join(ACT, id, "activity.json");
    if (!fs.existsSync(p)) continue;
    const a = JSON.parse(fs.readFileSync(p, "utf8"));
    if (a.backdrop === "none") continue;
    assert.ok(THEMES[resolveScene(a)], id);
  }
});
