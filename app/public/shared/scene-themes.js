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

/** The tier of a class level key ("nursery", "prekg", "lkg", "ukg", "class-1" … "class-10", "inter-1", "inter-2"). */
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

// ─── Pre-freeze QA rules (CLAUDE.md §10) ───────────────────────────────────────────────────────

/** Where a subject stands on its habitat. */
export const PLACEMENTS = ["ground", "sky", "water", "center"];

const FLY =
  /\b(parrot|butterfl\w*|aero ?plane|airplane|aircraft|jet|helicopter|hot air balloon|balloon|kite|rocket|bird|birds|eagle|hawk|falcon|crow|raven|pigeon|dove|sparrow|owl|cockatoo|macaw|hummingbird|kingfisher|swallow|bat|bee|honeybee|wasp|dragonfly|fly|mosquito|ladybug|ladybird|firefly|moth|cloud|rainbow|drone|satellite|ufo|angel|fairy)\b/;
const SWIM =
  /\b(fish|goldfish|shark|whale|dolphin|octopus|squid|jellyfish|seahorse|starfish|sea star|turtle|tortoise of the sea|crab|lobster|prawn|shrimp|eel|seal|walrus|penguin swimming|coral|submarine|boat|ship|yacht|sailboat|canoe|ferry|duck swimming|swan|frog in water|clownfish|stingray)\b/;
const CENTER =
  /\b(earth|globe|moon|sun|planet|star|letter|number|shape|colou?r|circle|square|triangle|heart|diamond|oval)\b/;

/**
 * The placement of a picture: "placement" on the item, then on the activity, then from its word.
 * Walking animals, vehicles, plants and objects stand on the ground; flyers sit in the sky; swimmers
 * in the water; letters, numbers, shapes, swatches and planets in the centre.
 */
export function placementOf(item, activity) {
  const it = item || {};
  if (PLACEMENTS.includes(it.placement)) return it.placement;
  if (activity && PLACEMENTS.includes(activity.placement)) return activity.placement;
  if (it.cover || it.swatch || it.shape || it.number !== undefined) return "center";
  const w = String(it.word || it.label || "").toLowerCase();
  if (!w) return "center";
  if (FLY.test(w)) return "sky";
  if (SWIM.test(w)) return "water";
  if (CENTER.test(w)) return "center";
  return "ground";
}

/** "full" (a living habitat) or "self-contained" (the activity draws its own world). */
export const BACKDROP_MODES = ["full", "self-contained"];
// templates that always draw a complete world of their own: simulations, 3D, lesson packs, games,
// guided journeys (their base map is the world)
const OWN_WORLD = new Set([
  "simulate",
  "space3d",
  "pack",
  "ball",
  "reveal",
  "sound-poster",
  "animal-3d",
  "guided-journey",
]);

/** True when an SVG scene paints its own sky, sun or ground (a full-width background or ground band). */
export function svgHasWorld(svg) {
  const s = String(svg || "");
  if (!s.includes("<svg")) return false;
  const vb = /viewBox="\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)"/.exec(s);
  const W = vb ? +vb[1] : 0,
    Hh = vb ? +vb[2] : 0;
  if (/id="sky"|sky|<radialGradient[^>]*sun/i.test(s)) return true;
  // a sun: a yellow circle with rays or a glow
  if (/<circle[^>]*r="(\d{2,})"[^>]*fill="#(FBD064|F3A328|FFD|FFE|FFC)/i.test(s)) return true;
  // a full-width rect (background or ground band) at least a fifth of the height
  const rects = s.match(/<rect[^>]*>/g) || [];
  return rects.some((r) => {
    const w = /width="([\d.]+)"/.exec(r),
      h = /height="([\d.]+)"/.exec(r),
      f = /fill="([^"]+)"/.exec(r);
    if (!w || !h || !W) return false;
    const white = f && /^(#fff(fff)?|white|none)$/i.test(f[1]);
    return +w[1] >= W * 0.95 && +h[1] >= Hh * 0.2 && !white;
  });
}

/** The backdrop mode: "backdropMode" in the file, else self-contained when the activity has its own world. */
export function backdropModeOf(activity) {
  const a = activity || {};
  if (BACKDROP_MODES.includes(a.backdropMode)) return a.backdropMode;
  if (OWN_WORLD.has(a.template)) return "self-contained";
  if (svgHasWorld(a.scene)) return "self-contained";
  return "full";
}
