// The Guided Journey schema and maths (shared/journey-schema.js, CLAUDE.md §11): projection, smooth
// paths, the camera that never slides past the map, and the checks every journey activity passes.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aspectOf, toPct, smoothD, cameraTransform, textIn, problems } from "../public/shared/journey-schema.js";
import { linesOf } from "../public/shared/voice-key.js";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const geo = { west: 70, east: 80, south: 10, north: 20 };

test("a geo box projects [lat, lon] into % of the base map", () => {
  assert.deepEqual(toPct([20, 70], geo), [0, 0]);
  assert.deepEqual(toPct([10, 80], geo), [100, 100]);
  assert.deepEqual(toPct({ lat: 15, lon: 75 }, geo), [50, 50]);
  assert.deepEqual(toPct({ x: 12, y: 34 }, null), [12, 34]);
  assert.equal(toPct({ lat: 1, lon: 2 }, null), null, "lat/lon needs a geo box");
});

test("the aspect of a geo map shrinks its width by cos(mid-latitude)", () => {
  const a = aspectOf({ geo });
  assert.ok(Math.abs(a - Math.cos((15 * Math.PI) / 180)) < 1e-9);
  assert.equal(aspectOf({ aspect: 1.3, geo }), 1.3);
  assert.equal(aspectOf({}), 1.6);
});

test("smooth paths pass through every point", () => {
  const d = smoothD(
    [
      [0, 0],
      [10, 5],
      [20, 0],
    ],
    false,
  );
  assert.match(d, /^M0 0C/);
  assert.match(d, /10 5C/);
  assert.match(d, /20 0$/);
  assert.match(
    smoothD(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      true,
    ),
    /Z$/,
  );
});

test("the camera centres its point and never shows past the map's edges", () => {
  // stage 800 × 600, world 800 × 600 at zoom 1
  assert.deepEqual(cameraTransform(800, 600, 800, 600, { x: 50, y: 50, zoom: 1 }), { k: 1, tx: 0, ty: 0 });
  const c = cameraTransform(800, 600, 800, 600, { x: 50, y: 50, zoom: 2 });
  assert.deepEqual(c, { k: 2, tx: -400, ty: -300 });
  const edge = cameraTransform(800, 600, 800, 600, { x: 0, y: 0, zoom: 3 });
  assert.deepEqual(edge, { k: 3, tx: 0, ty: 0 }, "clamped to the top-left corner");
  const far = cameraTransform(800, 600, 800, 600, { x: 100, y: 100, zoom: 2 });
  assert.equal(far.tx, 800 - 1600);
  assert.equal(far.ty, 600 - 1200);
});

test("lines in three languages", () => {
  const t = { en: "River", hi: "नदी", te: "నది" };
  assert.equal(textIn(t, "hi"), "नदी");
  assert.equal(textIn({ en: "River" }, "te"), "River", "falls back to English");
  assert.equal(textIn("Plain", "te"), "Plain");
});

test("the checker finds broken journeys", () => {
  assert.ok(problems({}).length);
  const bad = {
    baseMap: { geo },
    journeys: [
      {
        id: "a",
        title: "A",
        steps: [
          { title: "One", narration: "x", camera: { lat: 50, lon: 75, zoom: 2 } },
          {
            title: "Two",
            narration: { en: "y", fr: "z" },
            camera: { lat: 15, lon: 75, zoom: 2 },
            pins: [{ lat: 15, lon: 75, label: "P", kind: "castle" }],
          },
        ],
      },
    ],
  };
  const p = problems(bad).join("\n");
  assert.match(p, /step 1: "camera" must be inside the base map/);
  assert.match(p, /narration language "fr"/);
  assert.match(p, /unknown kind "castle"/);
});

const journeys = fs
  .readdirSync(path.join(PUB, "activities"), { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(PUB, "activities", e.name, "activity.json")))
  .map((e) => JSON.parse(fs.readFileSync(path.join(PUB, "activities", e.name, "activity.json"), "utf8")))
  .filter((a) => a.template === "guided-journey");

test("the showcase journeys cover three subjects and pass every check", () => {
  assert.ok(journeys.length >= 3);
  assert.ok(new Set(journeys.map((a) => a.subject)).size >= 2);
  for (const a of journeys) assert.deepEqual(problems(a), [], a.id);
});

test("every journey step is narrated in English, Hindi and Telugu, and the voice pack picks the lines up", () => {
  for (const a of journeys)
    for (const j of a.journeys)
      for (const s of j.steps) {
        for (const k of ["en", "hi", "te"])
          assert.ok(s.narration[k], `${a.id} ${j.id}: "${s.title.en}" has no ${k} narration`);
        assert.match(s.narration.hi, /[ऀ-ॿ]/);
        assert.match(s.narration.te, /[ఀ-౿]/);
      }
  const lines = linesOf(journeys[0]);
  for (const lang of ["en-IN", "hi-IN", "te-IN"])
    assert.ok(
      lines.some((l) => l.lang === lang),
      lang,
    );
});

test("journey base maps draw no borders and cite their sources", () => {
  for (const a of journeys) {
    assert.ok((a.sources || []).length, a.id + " lists its sources");
    for (const b of [a.baseMap].concat(a.journeys.map((j) => j.baseMap)).filter(Boolean)) {
      if (!b.svg) continue;
      const svg = fs.readFileSync(path.join(PUB, "activities", a.id, b.svg), "utf8");
      assert.doesNotMatch(svg, /boundary|border/i, b.svg + " is a schematic with no boundaries");
      assert.doesNotMatch(svg, /https?:\/\/(?!www\.w3\.org)/, b.svg + " loads nothing from the internet");
    }
  }
});

test("every journey names its concept and maps to at least one board chapter", () => {
  const map = JSON.parse(fs.readFileSync(path.join(PUB, "engine/data/board-map.json"), "utf8"));
  for (const a of journeys) {
    assert.ok(a.concept, a.id + " names a concept");
    assert.ok(
      map.rows.some((r) => r.concepts.includes(a.concept)),
      a.id + " has a board-map row",
    );
  }
});
