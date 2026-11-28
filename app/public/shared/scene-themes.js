// MagicTouch Contextual Stage: the scene taxonomy and how an activity picks its backdrop.
// Pure data and functions (no DOM), so the browser (shared/scene-backdrops.js) and the Node checks
// (tools/activities.js, tests) share one list. CLAUDE.md §9 "Frozen Contextual Stage Standard".
//
// Activity JSON (all optional):
//   "backdrop": "<theme>" | "none"     the stage's living backdrop ("none" keeps the plain stage)
//   "scene": "<theme>"                 the same, for templates whose "scene" is not already their
//                                      own picture (explore, label, reveal and map keep "scene" for
//                                      their SVG, and space3d for its 3D scene; use "backdrop" there)
//   "backdropImage": "/assets/backdrops/<name>.webp"   a painted or photographed base layer
//   "sketch": true | false             force the Sketch → Colour reveal on or off
//   "imageStyle": "auto" | "blend" | "window" | "cutout"   how pictures sit on the backdrop
// Item JSON (picture reveal): "scene" changes the habitat for that card; "imageStyle" as above.

/** Age tiers: early years, primary, middle and high school, senior (Intermediate). */
export const TIERS = ["early", "primary", "middle", "senior"];

/** Every backdrop theme, its tier (where it is designed to be used) and whether it is dark. */
export const THEMES = {
  // Early years (Nursery, LKG, UKG): playful living habitats
  meadow: { tier: "early", label: "Meadow: butterflies and flowers" },
  canopy: { tier: "early", label: "Jungle canopy: parrot and vines" },
  farm: { tier: "early", label: "Farm: barn, fence and windmill" },
  sky: { tier: "early", label: "Sky: aeroplane, birds and balloons" },
  ocean: { tier: "early", label: "Ocean: fish, bubbles and seaweed" },
  space: { tier: "early", label: "Space: planets, stars and numbers", dark: true },
  // Primary (Classes 1–5): warm illustrated real-world stages
  garden: { tier: "primary", label: "Garden: beds, sunflowers and a tree" },
  market: { tier: "primary", label: "Market: stalls, awnings and bunting" },
  "weather-sky": { tier: "primary", label: "Weather sky: sun, rain cloud and lake" },
  "village-town": { tier: "primary", label: "Village and town: houses and a road" },
  "notebook-warm": { tier: "primary", label: "Warm notebook: lined page and pencil" },
  // Middle and high school (Classes 6–10): realistic lab and textbook stages
  "physics-bench": { tier: "middle", label: "Physics bench: wooden workbench and lamp" },
  "chem-lab": { tier: "middle", label: "Chemistry lab: tiled counter, glassware, bokeh" },
  "bio-microscope": { tier: "middle", label: "Biology: botanical and cell stage" },
  "geo-map": { tier: "middle", label: "Geography: topographic contours and compass" },
  "math-grid": { tier: "middle", label: "Maths: precision blueprint grid" },
  // Senior / Intermediate (MPC, BiPC, CEC): studio precision and hologram stages
  "engineering-grid": { tier: "senior", label: "Engineering grid: calculus and mechanics" },
  "optics-dark": { tier: "senior", label: "Optics: deep plum stage for light and 3D", dark: true },
  "molecular-lab": { tier: "senior", label: "Molecular lab: chemistry" },
  "economics-stage": { tier: "senior", label: "Economics: clean data and market stage" },
};

export const THEME_NAMES = Object.keys(THEMES);

/** The tier of a class level key ("nursery", "prekg", "lkg", "class-1" … "class-10", "inter-1", "inter-2"). */
export function tierOf(level) {
  const l = String(level || "").toLowerCase();
  if (l === "nursery" || l === "prekg" || l === "lkg" || l === "ukg") return "early";
  if (l.startsWith("inter") || l === "class-11" || l === "class-12") return "senior";
  const n = parseInt(l.replace(/\D+/g, ""), 10);
  if (n >= 6) return "middle";
  return "primary";
}

/** Nursery to Class 2 open bring-me-to-life activities as a sepia sketch that floods into colour. */
export function sketchLevel(level) {
  const l = String(level || "").toLowerCase();
  return tierOf(l) === "early" || l === "class-1" || l === "class-2";
}

const REVEALS = new Set(["picture-reveal"]);

/** True when this activity opens dormant (sketch) and comes alive on the first tap. */
export function wantsSketch(activity) {
  if (!activity) return false;
  if (activity.sketch === true || activity.sketch === false) return activity.sketch && sketchLevel(activity.level);
  return sketchLevel(activity.level) && REVEALS.has(activity.template);
}

/** A theme name if `name` is one, else null. */
export function themeName(name) {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(THEMES, name) ? name : null;
}

function words(a) {
  return [a.id, a.title, a.topic, a.concept, a.subject, a.model]
    .filter((x) => typeof x === "string")
    .join(" ")
    .toLowerCase();
}
const has = (text, re) => re.test(text);

/**
 * The backdrop for an activity: "backdrop" or a theme-named "scene" when the file gives one, otherwise
 * the best fit for its class and subject, so no screen is ever left on an empty white stage.
 * Returns null only for "backdrop": "none".
 */
export function resolveScene(activity) {
  const a = activity || {};
  if (a.backdrop === "none") return null;
  const named = themeName(a.backdrop) || themeName(a.scene);
  if (named) return named;
  const tier = tierOf(a.level);
  const subject = String(a.subject || "").toLowerCase();
  const w = words(a);
  if (a.template === "space3d" || has(w, /\b(space|planet|solar|satellite|orbit|cosmic|galaxy)/))
    return tier === "early" || tier === "primary" ? "space" : "optics-dark";
  if (tier === "early") {
    if (has(w, /jungle|parrot|safari|forest|monkey|tiger|lion/)) return "canopy";
    if (has(w, /farm|cow|donkey|goat|hen|harvest|village|vegetable/)) return "farm";
    if (has(w, /\b(sea|ocean|fish|water|pond|beach|shell)/)) return "ocean";
    if (has(w, /sky|bird|plane|vehicle|transport|kite|balloon|weather/)) return "sky";
    if (has(w, /bug|butterfl|flower|garden|insect|fruit|bloom/)) return "meadow";
    if (subject === "numbers" || subject === "colours") return "space";
    if (subject === "play" || subject === "world") return "sky";
    return "meadow";
  }
  if (tier === "primary") {
    if (has(w, /water|weather|rain|cloud|season|cycle/)) return "weather-sky";
    if (subject === "maths") return "market";
    if (subject === "social" || has(w, /town|map|helper|community|village/)) return "village-town";
    if (subject === "english" || subject === "hindi" || subject === "telugu" || subject === "letters")
      return "notebook-warm";
    return "garden";
  }
  if (tier === "middle") {
    if (subject === "maths") return "math-grid";
    if (subject === "social") return "geo-map";
    if (has(w, /chem|acid|base|salt|reaction|metal|carbon|electroly|atom|element|compound/)) return "chem-lab";
    if (has(w, /cell|plant|food|life|health|disease|organ|tissue|body|animal|bio|germ/)) return "bio-microscope";
    if (subject === "english" || subject === "hindi" || subject === "telugu") return "notebook-warm";
    return "physics-bench";
  }
  // senior: MPC, BiPC, CEC
  if (subject === "maths") return "engineering-grid";
  if (subject === "social" || has(w, /econom|market|supply|demand|commerce|account|price/)) return "economics-stage";
  if (has(w, /light|optic|wave|lens|mirror|ray|holo/)) return "optics-dark";
  if (has(w, /chem|acid|reaction|electro|molec|organic|bond|solution/)) return "molecular-lab";
  if (has(w, /cell|plant|health|disease|germ|bio|genetic|organ|body/)) return "bio-microscope";
  return "engineering-grid";
}
