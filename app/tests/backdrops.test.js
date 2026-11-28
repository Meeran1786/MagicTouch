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

// ─── Pre-freeze QA rules (CLAUDE.md §10) ─────────────────────────────────────────────────────
import { placementOf, backdropModeOf, svgHasWorld } from "../public/shared/scene-themes.js";

test("subjects stand on the ground; only flyers sit in the sky and swimmers in the water", () => {
  for (const w of ["Donkey", "Cow", "Elephant", "Ambulance", "Plant", "Car", "Apple", "Tiger"])
    assert.equal(placementOf({ word: w }), "ground", w);
  for (const w of ["Parrot", "Butterfly", "Airplane", "Aeroplane", "Hot Air Balloon", "Helicopter", "Kite"])
    assert.equal(placementOf({ word: w }), "sky", w);
  for (const w of ["Fish", "Shark", "Whale", "Octopus"]) assert.equal(placementOf({ word: w }), "water", w);
  for (const it of [{ word: "Earth" }, { word: "A", cover: "a.png" }, { swatch: "#f00" }, { number: 3 }])
    assert.equal(placementOf(it), "center", JSON.stringify(it));
  assert.equal(placementOf({ word: "Donkey", placement: "sky" }), "sky", "the file wins");
  assert.equal(placementOf({ word: "Donkey" }, { placement: "center" }), "center", "then the activity");
});

test("activities that draw their own sky, ground or sun are self-contained (no second sun)", () => {
  assert.ok(svgHasWorld('<svg viewBox="0 0 800 500"><rect width="800" height="200" fill="#bde"/></svg>'));
  assert.ok(!svgHasWorld('<svg viewBox="0 0 800 500"><rect width="800" height="500" fill="#fff"/></svg>'));
  assert.equal(backdropModeOf({ template: "simulate" }), "self-contained");
  assert.equal(backdropModeOf({ template: "picture-reveal" }), "full");
  assert.equal(backdropModeOf({ template: "simulate", backdropMode: "full" }), "full", "the file wins");
  const byId = (id) => JSON.parse(fs.readFileSync(path.join(ACT, id, "activity.json"), "utf8"));
  for (const id of ["c05-science-water-cycle", "c04-evs-plant-parts", "s03-reveal-pond"])
    if (fs.existsSync(path.join(ACT, id))) assert.equal(backdropModeOf(byId(id)), "self-contained", id);
});
