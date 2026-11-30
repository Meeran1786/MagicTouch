// MagicTouch voice keys: the one rule that turns a spoken line into a clip file name.
// Shared by the browser (shared/audio-engine.js) and the voice generator
// (scripts/generate-voices.js), so both always agree. Plain ES module, no DOM, no libraries.
//
//   import { normalize, clipId, LANGS } from "/shared/voice-key.js";
//   clipId("Yes! The Apple.", "en-IN")  →  "yes-the-apple-1x0k9q2m3a"
//   file: /assets/voice/en-IN/yes-the-apple-1x0k9q2m3a.mp3

/** The voice languages MagicTouch ships. */
export const LANGS = ["en-IN", "hi-IN", "te-IN", "ur-IN"];
/** The languages an English line is translated into (activity translations.json, phrases, ui-text). */
export const SECOND_LANGS = ["hi-IN", "te-IN", "ur-IN"];

/**
 * The ONE locked Google Cloud TTS voice of each language (CLAUDE.md §8, Single-Voice Consistency
 * Rule). Every clip of every activity is made in this voice; a clip made in any other voice is
 * never played (the engine treats it as missing) and the generator makes it again. All three are
 * warm female Chirp 3: HD voices, so English, Hindi and Telugu sound like one narrator.
 * Changing one needs Meeran's written approval.
 */
export const VOICES = Object.freeze({
  "en-IN": "en-IN-Chirp3-HD-Kore",
  "hi-IN": "hi-IN-Chirp3-HD-Achernar",
  "te-IN": "te-IN-Chirp3-HD-Callirrhoe",
  // Urdu (Meeran, 2026-11-30): the same warm voice character as our Hindi narrator
  "ur-IN": "ur-IN-Chirp3-HD-Achernar",
});

/** Levels that teach English words and letters: their voice stays English (no language switch). */
export const ENGLISH_ONLY_LEVELS = ["nursery", "prekg", "lkg", "ukg"];

/** Whether an activity speaks in the teacher's chosen language (English, Hindi or Telugu). */
/**
 * Every activity follows the English | हिंदी | తెలుగు switch (Meeran, 2026-11-30: Nursery to UKG
 * too). Nursery to UKG teach English: there only the instructions, buttons and praise change
 * language, and the English letters and words being taught stay English (see teachesEnglish).
 */
export function isMultilingual(activity) {
  return !!activity;
}
/** Nursery to UKG: the activity's own words (Apple, A for Apple, Lion) are English being taught. */
export function teachesEnglish(activity) {
  return !!activity && ENGLISH_ONLY_LEVELS.includes(String(activity.level || "").toLowerCase());
}

/**
 * A picture word being taught in Nursery to UKG ("Elephant", "Ice cream", "Red"): with Hindi,
 * Telugu or Urdu chosen it is said in English and then in that language ("Elephant… हाथी") and
 * shown in both (Meeran, 2026-11-30: schools that teach a second language from Nursery). Letters
 * ("A"), "A for Apple" and spelling stay English only, because they teach the English alphabet.
 */
export function pictureWord(text) {
  const t = normalize(text).replace(/[!.?]+$/, "");
  if (!/^[A-Za-z][A-Za-z' -]*[A-Za-z]$/.test(t)) return false;
  const words = t.split(/\s+/);
  return words.length <= 3 && !words.some((w) => /^for$/i.test(w));
}

const DEVA = /[\u0900-\u0963\u0966-\u097F]/; // Devanagari letters (the danda । ॥ is shared punctuation)
const TELU = /[\u0C00-\u0C7F]/;
const ARAB = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/; // Urdu (Arabic script)
/**
 * Whether a line is written purely in the script of its language: Hindi in Devanagari, Telugu in
 * Telugu script, with no Latin letters (formulas are written out: "वी बराबर आई आर"). Digits,
 * punctuation and symbols are fine; a line with no letters at all (a number) is fine in any language.
 */
export function inScript(text, lang) {
  // {placeholders} are filled with numbers at run time, so they do not count.
  const t = normalize(text).replace(/\{[^}]*\}/g, " ");
  const l = langCode(lang);
  if (!/\p{L}/u.test(t.replace(/[\u0964\u0965]/g, ""))) return true;
  if (l === "hi-IN") return DEVA.test(t) && !TELU.test(t) && !ARAB.test(t) && !/[A-Za-z]/.test(t);
  if (l === "te-IN") return TELU.test(t) && !DEVA.test(t) && !ARAB.test(t) && !/[A-Za-z]/.test(t);
  if (l === "ur-IN") return ARAB.test(t) && !DEVA.test(t) && !TELU.test(t) && !/[A-Za-z]/.test(t);
  return !DEVA.test(t) && !TELU.test(t) && !ARAB.test(t);
}

/** The key of a line in a translation table (activity translations.json, phrases.json). */
export function trKey(text) {
  return normalize(text);
}

/**
 * A line with {placeholders} (filled in at run time, e.g. "It went from 1 A to {V/R} A.") split into
 * its fixed parts, so each part can have a clip: ["It went from 1 A to", "A."].
 */
export function fixedParts(text) {
  return normalize(text)
    .split(/\{[^}]*\}/)
    .map((x) => x.trim())
    .filter((x) => /[\p{L}]/u.test(x));
}

/** Maps "English", "hi", "te-IN", "Telugu" … to one of LANGS (default en-IN). */
export function langCode(lang) {
  const l = String(lang || "").toLowerCase();
  if (/^(hi|hindi)/.test(l)) return "hi-IN";
  if (/^(te|telugu)/.test(l)) return "te-IN";
  if (/^(ur|urdu)/.test(l)) return "ur-IN";
  return "en-IN";
}

/** The language a line is written in, from its script; falls back to the given language. */
export function langOf(text, fallback) {
  if (/[ఀ-౿]/.test(text)) return "te-IN";
  if (/[\u0600-\u06FF]/.test(text)) return "ur-IN";
  if (/[ऀ-ॿ]/.test(text)) return "hi-IN";
  return langCode(fallback);
}

/** The text that is actually spoken: no HTML tags or entities, single spaces, NFC. */
export function normalize(text) {
  return String(text == null ? "" : text)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFC");
}

// cyrb53: a fast 53-bit string hash (public domain). Same result in Node and every browser.
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed,
    h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** A short hash of the spoken text, so a changed line is noticed. */
export function textHash(text) {
  return cyrb53(normalize(text)).toString(36);
}

/**
 * English letter names in IPA (Indian English: "zed"). A lone letter sent to text-to-speech is
 * often read as a word ("A" as the article "uh", or "am"/"aim"), so the voice generator asks Google
 * for the letter's name with a custom pronunciation. Used for the A … Z clips of spell().
 */
export const LETTER_IPA = Object.freeze({
  A: "eɪ",
  B: "biː",
  C: "siː",
  D: "diː",
  E: "iː",
  F: "ɛf",
  G: "dʒiː",
  H: "eɪtʃ",
  I: "aɪ",
  J: "dʒeɪ",
  K: "keɪ",
  L: "ɛl",
  M: "ɛm",
  N: "ɛn",
  O: "oʊ",
  P: "piː",
  Q: "kjuː",
  R: "ɑːr",
  S: "ɛs",
  T: "tiː",
  U: "juː",
  V: "viː",
  W: "ˈdʌbəl juː",
  X: "ɛks",
  Y: "waɪ",
  Z: "zɛd",
});

/** The letter names spelled out, sent instead when Google refuses a letter's custom pronunciation. */
export const LETTER_SAY = Object.freeze({
  A: "Ay",
  B: "Bee",
  C: "See",
  D: "Dee",
  E: "Ee",
  F: "Eff",
  G: "Gee",
  H: "Aitch",
  I: "Eye",
  J: "Jay",
  K: "Kay",
  L: "Ell",
  M: "Em",
  N: "En",
  O: "Oh",
  P: "Pee",
  Q: "Cue",
  R: "Ar",
  S: "Ess",
  T: "Tee",
  U: "You",
  V: "Vee",
  W: "Double you",
  X: "Ex",
  Y: "Why",
  Z: "Zed",
});

/** The IPA a line must be said with (a lone English letter), or null for an ordinary line. */
export function pronunciationOf(text, lang) {
  const t = normalize(text).replace(/[.!?]+$/, "");
  return langCode(lang) === "en-IN" && /^[A-Za-z]$/.test(t) ? LETTER_IPA[t.toUpperCase()] : null;
}

/** A short hash of a clip's audio bytes (the voice generator stores it; the wall adds it to the URL). */
export function audioHash(bytes) {
  let s = "";
  const step = Math.max(1, Math.floor(bytes.length / 4096));
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode(bytes[i]);
  return cyrb53(s + ":" + bytes.length).toString(36);
}

/**
 * The clip id of a line: a readable English slug (when there is one) plus a hash of the
 * line. Case does not matter ("Apple" and "apple" share a clip); punctuation does.
 */
export function clipId(text, lang) {
  const t = normalize(text);
  const slug = t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
  const h = cyrb53(langCode(lang) + "|" + t.toLowerCase()).toString(36);
  return slug ? slug + "-" + h : "x-" + h;
}

// The activity JSON fields that templates read aloud (or speak as part of a line).
export const SPEAK_KEYS = new Set([
  "word",
  "text",
  "say",
  "label",
  "explain",
  "intro",
  "instruction",
  "doneText",
  "q",
  "assertion",
  "reason",
  "hintWrong",
  "exploreText",
  "one",
  "many",
  "narration",
]);

/**
 * Every line an activity can speak, from its JSON: [{ text, lang }]. A `code` or `lang` field on
 * an object ("hi-IN", "Telugu") sets the language of the lines inside it; the script of the
 * text (Telugu, Devanagari) wins over that. Lines with {placeholders} are filled in at run
 * time, so they are left out.
 */
export function linesOf(activity, opt = {}) {
  const out = new Map();
  function add(raw, lang) {
    if (typeof raw !== "string" && typeof raw !== "number") return;
    const text = normalize(raw);
    if (!text || text.length > 600 || !/[\p{L}\p{N}]/u.test(text)) return;
    // a line filled in at run time is spoken in parts: its fixed parts get clips, the numbers too
    if (/[{}]/.test(text) && !opt.templates) return fixedParts(text).forEach((p) => add(p, lang));
    const l = langOf(text, lang);
    out.set(l + "|" + clipId(text, l), { text, lang: l });
  }
  function walk(o, lang) {
    if (Array.isArray(o)) return o.forEach((v) => walk(v, lang));
    if (!o || typeof o !== "object") return;
    const here = /^[a-z]{2}(-[A-Z]{2})?$|^(english|hindi|telugu|urdu)$/i.test(o.code || o.lang || "")
      ? langCode(o.code || o.lang)
      : lang;
    for (const [k, v] of Object.entries(o)) {
      if (SPEAK_KEYS.has(k)) {
        if (Array.isArray(v)) v.forEach((x) => (typeof x === "object" ? walk(x, here) : add(x, here)));
        else if (v && typeof v === "object") Object.values(v).forEach((x) => add(x, here));
        else add(v, here);
      }
      // match pairs: [left, right, "A bird lives in a nest."] — the third part is said when matched
      if (k === "pairs" && Array.isArray(v))
        v.forEach((p) => Array.isArray(p) && typeof p[2] === "string" && add(p[2], here));
      if (v && typeof v === "object") walk(v, here);
    }
  }
  walk(activity, "en-IN");
  return [...out.values()];
}

/**
 * The English lines of an activity that need a Hindi and a Telugu translation (translations.json):
 * every spoken line with letters in it, except those already given in place as { en, hi, te }
 * (journey narration and titles) and lines with {placeholders} as whole templates.
 */
export function linesToTranslate(activity) {
  // Nursery to UKG: every line of the activity is the English being taught; their instructions and
  // praise come from the templates (phrases.json, ui-text.js), which are translated there
  if (teachesEnglish(activity))
    return [
      ...new Set(
        linesOf(activity)
          .filter((l) => l.lang === "en-IN" && pictureWord(l.text))
          .map((l) => normalize(l.text)),
      ),
    ];
  const own = new Set();
  (function walk(o) {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== "object") return;
    if (typeof o.en === "string" && typeof o.hi === "string" && typeof o.te === "string") own.add(normalize(o.en));
    Object.values(o).forEach(walk);
  })(activity);
  return linesOf(activity, { templates: true })
    .filter((l) => l.lang === "en-IN" && /\p{L}/u.test(l.text) && !own.has(l.text))
    .map((l) => l.text);
}

/** A clip id that is safe as a file name (for hand-picked ids in activity JSON). */
export function safeId(id) {
  const s = String(id || "");
  return /^[a-z0-9][a-z0-9_-]{0,80}$/i.test(s) ? s : "";
}
