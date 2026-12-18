#!/usr/bin/env node
// MagicTouch offline voice generator. Run once on a PC with internet; the clips it writes play
// on the wall with no internet (shared/audio-engine.js, MagicAudio.speak).
//
//   node scripts/generate-voices.js              make every clip that is missing
//   node scripts/generate-voices.js --dry-run    only count lines and characters (no key needed)
//   options: --lang te-IN   only one language
//            --limit 50     at most 50 new clips this run
//            --lines f.json also speak the lines in f.json ([{ text, lang }], e.g. MagicAudio.misses())
//            --force        make clips again even when the file is already there
//            --force-lang=hi,te   make every clip of these languages again (overwrites the .mp3 files)
//            --list-voices  list the Chirp 3: HD, Neural2 and WaveNet voices Google has for en-IN,
//                           hi-IN and te-IN with this key, and stop
// Before it sends anything it prints the voice used for each language, refuses a voice that is not
// for that language (a Hindi line is never sent to an English voice), and refuses a Hindi line that
// is not in Devanagari or a Telugu line that is not in Telugu script.
// A clip on disk that is silent (no speech in it) is made again: see scripts/mp3-voice-check.js.
//
// Reads GOOGLE_TTS_API_KEY from app/.env (or the repository's .env, or the environment) and calls
// Google Cloud Text-to-Speech. Chirp 3: HD voices exist for en-IN, hi-IN and te-IN (Telugu has no
// Neural2 voice), so one Chirp 3: HD voice speaks all three. Free tier (Google's pricing page,
// checked 2026-11-27): the first 1 million Chirp 3: HD characters each month are free, then US$30
// per million. Billing must be enabled on the Google Cloud project.
//
// What it speaks: every line the templates read aloud from the activity JSON files
// (public/activities/*/activity.json, the SPEAK_KEYS in shared/voice-key.js) plus the templates'
// own fixed words in public/assets/voice/phrases.json.
//
// Free-tier safe:
//   - a clip whose .mp3 is already on disk is skipped (its name is a hash of the text, so a changed
//     line gets a new file; a hand-picked clipId whose text changed is made again)
//   - characters sent are counted per calendar month in data/tts-usage.json; the run stops before
//     the month passes TTS_MONTHLY_LIMIT (default 950000) unless --allow-paid is given
//
// Settings in .env (all optional except the key):
//   GOOGLE_TTS_API_KEY=...          the API key (keep it out of git: .env is git-ignored)
//   TTS_VOICE=Kore                  the Chirp 3: HD voice name used in every language
//   TTS_VOICE_EN_IN=en-IN-Chirp3-HD-Kore   or a full voice name per language
//   TTS_VOICE_HI_IN=hi-IN-Wavenet-A         any Google voice (pick one by ear: npm run voices:audition)
//   TTS_VOICE_TE_IN=gemini-2.5-flash-tts:Kore   a Gemini voice: model name, a colon, the voice
//   TTS_PROMPT_TE_IN=...            optional style note for a Gemini voice (a default is used)
//   Changing a language's voice makes that language's clips again (other languages are kept).
//   TTS_SPEAKING_RATE=0.95          optional pace (1 = normal)
//   TTS_MONTHLY_LIMIT=950000
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUB = path.join(APP, "public");
const VOICE_DIR = path.join(PUB, "assets", "voice");
const MANIFEST = path.join(VOICE_DIR, "manifest.json");
const PHRASES = path.join(VOICE_DIR, "phrases.json");
const USAGE = path.join(APP, "data", "tts-usage.json");
const ENDPOINT = process.env.TTS_ENDPOINT || "https://texttospeech.googleapis.com/v1/text:synthesize";

const { isSilent } = await import(pathToFileURL(path.join(APP, "scripts", "mp3-voice-check.js")).href);
const {
  linesOf,
  normalize,
  clipId,
  textHash,
  langCode,
  langOf,
  LANGS,
  SECOND_LANGS,
  VOICES,
  inScript,
  fixedParts,
  isMultilingual,
  pronunciationOf,
  audioHash,
  LETTER_SAY,
} = await import(pathToFileURL(path.join(PUB, "shared", "voice-key.js")).href);

// ── options and settings ────────────────────────────────────────────────
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => {
  const eq = argv.find((a) => a.startsWith(n + "="));
  if (eq) return eq.slice(n.length + 1);
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : undefined;
};
const DRY = flag("--dry-run");
const FORCE = flag("--force");
const PAID = flag("--allow-paid");
const ONLY = opt("--lang") ? langCode(opt("--lang")) : null;
const FORCE_LANGS = new Set(
  (opt("--force-lang") || "")
    .split(",")
    .filter(Boolean)
    .map((l) => langCode(l)),
);
const LIMIT = opt("--limit") ? Math.max(0, parseInt(opt("--limit"), 10)) : Infinity;

function readEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}
readEnv(path.join(APP, ".env"));
readEnv(path.join(APP, "..", ".env"));
const KEY = process.env.GOOGLE_TTS_API_KEY || "";
const MONTHLY = parseInt(process.env.TTS_MONTHLY_LIMIT || "950000", 10);
const RATE = process.env.TTS_SPEAKING_RATE ? parseFloat(process.env.TTS_SPEAKING_RATE) : null;
// ONE locked voice per language (VOICES in shared/voice-key.js, CLAUDE.md §8 Single-Voice
// Consistency Rule). A different TTS_VOICE / TTS_VOICE_xx_IN in .env is refused, so the whole app
// can never end up with two narrators. (npm run voices:audition still tries other voices by ear.)
function voiceFor(lang) {
  return VOICES[lang];
}
for (const l of LANGS) {
  const env = "TTS_VOICE_" + l.replace("-", "_").toUpperCase();
  // TTS_VOICE (one name for every language) dates from the English-only days: it is checked for English
  const asked =
    process.env[env] || (process.env.TTS_VOICE && l === "en-IN" ? `${l}-Chirp3-HD-${process.env.TTS_VOICE}` : "");
  if (asked && asked !== VOICES[l]) {
    console.error(
      `${process.env[env] ? env : "TTS_VOICE"} in .env asks for "${asked}", but ${l} is locked to ${VOICES[l]} ` +
        "(shared/voice-key.js, CLAUDE.md §8). Remove that line from app/.env, or change the locked voice with Meeran's written approval.",
    );
    process.exit(2);
  }
}

// ── voices: print them, and never send a language to another language's voice ──
const { parseVoice } = await import(pathToFileURL(path.join(APP, "scripts", "tts-voice.js")).href);
console.log("Voices: " + LANGS.map((l) => `${l} = ${voiceFor(l)}`).join(", "));
for (const l of LANGS) {
  const v = parseVoice(voiceFor(l));
  if (!v.model && !v.name.startsWith(l + "-")) {
    console.error(
      `The voice for ${l} is "${v.name}", which is not a ${l} voice. Fix TTS_VOICE_${l.replace("-", "_").toUpperCase()} in .env.`,
    );
    process.exit(2);
  }
}
if (flag("--list-voices")) {
  if (!KEY) {
    console.error("No GOOGLE_TTS_API_KEY in app/.env.");
    process.exit(2);
  }
  for (const l of LANGS) {
    const r = await fetch("https://texttospeech.googleapis.com/v1/voices?languageCode=" + l, {
      headers: { "X-Goog-Api-Key": KEY },
    });
    if (!r.ok) {
      console.error(`voices ${l}: ${r.status} ${(await r.text()).slice(0, 200)}`);
      process.exit(1);
    }
    const names = ((await r.json()).voices || [])
      .filter((v) => v.languageCodes.includes(l) && /Chirp3-HD|Neural2|Wavenet/.test(v.name))
      .map((v) => `${v.name} (${(v.ssmlGender || "").toLowerCase()})`);
    console.log(`\n${l}: ${names.length} voices\n  ` + names.join("\n  "));
  }
  process.exit(0);
}

// ── what to speak ───────────────────────────────────────────────────────
function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
const wanted = new Map(); // lang|id → { text, lang, id, from }
const wrongScript = [];
function want(text, lang, from, id) {
  const t = normalize(text);
  if (!t || !/[\p{L}\p{N}]/u.test(t)) return;
  const l = lang ? langCode(lang) : langOf(t, "en-IN");
  if (ONLY && l !== ONLY) return;
  const cid = id || clipId(t, l);
  // a Hindi line must be Devanagari and a Telugu line Telugu script (no English letters; a number is fine)
  if (l !== "en-IN" && !inScript(t, l)) {
    wrongScript.push(`${l} "${t}" (${from})`);
    return;
  }
  if (!wanted.has(l + "|" + cid)) wanted.set(l + "|" + cid, { text: t, lang: l, id: cid, from });
}
const actDir = path.join(PUB, "activities");
let activities = 0;
// --explore: only the Explore lines (a quick run for a new batch of topics)
const EXPLORE_ONLY = flag("--explore");
// --vr: only the VR tour guide's lines (/vr/scenes.json)
const VR_ONLY = flag("--vr");
const QUICK = EXPLORE_ONLY || VR_ONLY;
for (const name of QUICK ? [] : fs.readdirSync(actDir).sort()) {
  const f = path.join(actDir, name, "activity.json");
  if (!fs.existsSync(f)) continue;
  activities++;
  const act = readJson(f, {});
  for (const l of linesOf(act)) want(l.text, l.lang, name);
  // the activity's Hindi, Telugu and Urdu voice lines (translations.json: English line → translation)
  const tr = readJson(path.join(actDir, name, "translations.json"), null);
  if (tr && isMultilingual(act))
    for (const l of SECOND_LANGS)
      for (const v of Object.values(tr[l] || {})) {
        const t = normalize(v);
        if (/[{}]/.test(t)) fixedParts(t).forEach((p) => want(p, l, name + " (translations)"));
        else want(t, l, name + " (translations)");
      }
}
const phrases = QUICK ? {} : readJson(PHRASES, {});
for (const [lang, list] of Object.entries(phrases)) {
  if (Array.isArray(list)) list.forEach((t) => want(t, LANGS.includes(lang) ? lang : null, "phrases"));
}
// the phrases' Hindi and Telugu (the templates' fixed words: "Yes!", "Correct.", "You scored" …)
for (const l of SECOND_LANGS)
  for (const v of Object.values((phrases.translations && phrases.translations[l]) || {})) want(v, l, "phrases");
// numbers said in parts (MagicAudio.speakTemplate: read-outs filled in at run time): 0 to 100 in
// every language (a bigger number is said digit by digit); "point" and "minus" come from the phrases
if (!QUICK) for (const l of LANGS) for (let n = 0; n <= 100; n++) want(String(n), l, "numbers");
// Explore (/explore/topics/*.json): the lines the explorer says, exactly as it builds them: a
// topic's intro, each part's "Label. Fact" (children too) and each compare pair's note, in English
const { normalizeTopic, flatNodes } = await import(pathToFileURL(path.join(PUB, "shared", "explore-schema.js")).href);
const xpDir = path.join(PUB, "explore", "topics");
let exploreTopics = 0;
for (const f of fs.existsSync(xpDir) && !VR_ONLY ? fs.readdirSync(xpDir).sort() : []) {
  if (!f.endsWith(".json") || f === "index.json") continue;
  const t = normalizeTopic(readJson(path.join(xpDir, f), null));
  if (!t) continue;
  exploreTopics++;
  const from = "explore/" + t.id;
  if (t.intro) want(t.intro, "en-IN", from);
  for (const { node } of flatNodes(t)) if (node.fact) want([node.label + ".", node.fact].join(" "), "en-IN", from);
  for (const c of t.compare || []) if (c.note) want(c.note, "en-IN", from);
}
// VR (/vr/scenes.json): each tour stop's line, said by the tour guide, in English
let vrLines = 0;
if (!EXPLORE_ONLY) {
  const vr = readJson(path.join(PUB, "vr", "scenes.json"), { groups: [] });
  for (const g of vr.groups || [])
    for (const sc of g.scenes || [])
      for (const st of sc.tour || [])
        if (st.say) {
          want(st.say, "en-IN", "vr/" + sc.id);
          vrLines++;
        }
}
if (opt("--lines")) {
  const extra = readJson(path.resolve(opt("--lines")), []);
  (Array.isArray(extra) ? extra : []).forEach((x) => x && want(x.text, x.lang, "lines"));
}

// Ways to ask for a line. A very short input (one letter, "Up", "Bat") sometimes comes back as
// silence; the same text with an end mark or in quotes is usually spoken. Each try is checked
// (mp3-voice-check.js) and counted in the month's characters.
const TRIES = 4;
function variants(t) {
  const bare = t.replace(/[.!?।]+$/, "");
  return [...new Set([t, bare + ".", bare + "!", `"${bare}"`])].slice(0, TRIES);
}
const stillSilent = [];

// ── what is already there ───────────────────────────────────────────────
const manifest = readJson(MANIFEST, {});
manifest.voices = manifest.voices || {};
manifest.clips = manifest.clips || {};
for (const l of LANGS) manifest.clips[l] = manifest.clips[l] || {};

const todo = [];
let skippedChars = 0,
  skipped = 0;
const silentOnDisk = [];
for (const w of wanted.values()) {
  const file = path.join(VOICE_DIR, w.lang, w.id + ".mp3");
  const known = manifest.clips[w.lang][w.id];
  const same = !known || !known.h || known.h === textHash(w.text);
  // a clip that is not in the language's locked voice (an old voice, a recording, a file of unknown
  // voice) is made again in the locked voice: one narrator per language, everywhere
  const oldVoice = !known || known.v !== voiceFor(w.lang);
  // a lone letter must be said by its name (custom pronunciation): an older clip without it is made again
  const ipa = pronunciationOf(w.text, w.lang);
  const oldSay = !!ipa && (!known || known.p !== ipa);
  // a clip that came back silent (Google sometimes does this for one letter or a short word) is made again
  const silent = fs.existsSync(file) && isSilent(fs.readFileSync(file));
  if (silent) silentOnDisk.push(w);
  if (!FORCE && !FORCE_LANGS.has(w.lang) && fs.existsSync(file) && same && !silent && !oldVoice && !oldSay) {
    skipped++;
    skippedChars += w.text.length;
    continue;
  }
  todo.push(w);
}
// any other clip file on disk is listed with an unknown voice: the wall never plays it (only the
// locked voice plays) and the next run makes it again when a line needs it
for (const l of LANGS) {
  const dir = path.join(VOICE_DIR, l);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    const id = f.replace(/\.mp3$/, "");
    if (f.endsWith(".mp3") && !manifest.clips[l][id]) manifest.clips[l][id] = { t: "", h: "", v: "unknown" };
  }
  for (const id of Object.keys(manifest.clips[l]))
    if (!fs.existsSync(path.join(dir, id + ".mp3"))) delete manifest.clips[l][id];
}

const usage = readJson(USAGE, {});
const month = new Date().toISOString().slice(0, 7);
let usedThisMonth = usage[month] || 0;
const batch = todo.slice(0, LIMIT);
const batchChars = batch.reduce((n, w) => n + w.text.length, 0);

function summary(made, madeChars, failed) {
  const per = {};
  for (const w of wanted.values()) {
    per[w.lang] = per[w.lang] || { lines: 0, chars: 0 };
    per[w.lang].lines++;
    per[w.lang].chars += w.text.length;
  }
  console.log(
    `\nActivities scanned: ${activities}, Explore topics: ${exploreTopics}, VR lines: ${vrLines}. Lines found: ${wanted.size}.`,
  );
  for (const [l, p] of Object.entries(per))
    console.log(`  ${l}: ${p.lines} lines, ${p.chars} characters (voice ${voiceFor(l)})`);
  console.log(`Skipped (clip already on disk): ${skipped} clips, ${skippedChars} characters.`);
  if (FORCE_LANGS.size) console.log(`Made again on purpose (--force-lang): ${[...FORCE_LANGS].join(", ")}.`);
  console.log(
    wrongScript.length
      ? `Not sent, wrong script for the language (${wrongScript.length}): ${wrongScript.join(", ")}`
      : "Script check: every Hindi line is Devanagari and every Telugu line is Telugu script.",
  );
  if (silentOnDisk.length)
    console.log(
      `Silent clips on disk, made again: ${silentOnDisk.length} (${silentOnDisk
        .slice(0, 20)
        .map((w) => w.text)
        .join(", ")}${silentOnDisk.length > 20 ? ", …" : ""}).`,
    );
  if (stillSilent.length)
    console.log(
      `Still silent after ${TRIES} tries, not written (the wall says these with the computer voice): ` +
        stillSilent.map((w) => `${w.lang} "${w.text}"`).join(", ") +
        ".",
    );
  if (DRY) console.log(`Would generate: ${batch.length} clips, ${batchChars} characters.`);
  else
    console.log(
      `Generated: ${made} clips, ${madeChars} characters sent to Google.${failed ? ` Failed: ${failed}.` : ""}`,
    );
  console.log(`Characters used this month (${month}): ${usedThisMonth} of the ${MONTHLY} limit set here.`);
}

function writeManifest() {
  for (const l of LANGS)
    manifest.clips[l] = Object.fromEntries(Object.entries(manifest.clips[l]).sort(([a], [b]) => a.localeCompare(b)));
  manifest.about = "Pre-generated voice clips, written by app/scripts/generate-voices.js. Do not edit by hand.";
  const tmp = MANIFEST + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 1) + "\n");
  fs.renameSync(tmp, MANIFEST);
}

if (DRY) {
  summary(0, 0, 0);
  process.exit(0);
}
if (!KEY) {
  summary(0, 0, 0);
  console.error(
    "\nNo GOOGLE_TTS_API_KEY. Copy app/.env.example to app/.env, put your key in it, and run this again.\n" +
      "Nothing was sent to Google.",
  );
  writeManifest();
  process.exit(batch.length ? 2 : 0);
}
if (!PAID && usedThisMonth + batchChars > MONTHLY) {
  summary(0, 0, 0);
  console.error(
    `\nThis run needs ${batchChars} characters, which would pass this month's limit (${MONTHLY}).` +
      " Use --limit, wait for next month, or pass --allow-paid.",
  );
  process.exit(3);
}

// ── Google Cloud Text-to-Speech ─────────────────────────────────────────
const { requestBody } = await import(pathToFileURL(path.join(APP, "scripts", "tts-voice.js")).href);
// Google sometimes refuses a letter's custom pronunciation ("invalid phrase: D"): that letter is then
// asked for by its spelled-out name ("Dee") instead
const noIpa = new Set();
async function synthesize(w, text = w.text) {
  const ipa = noIpa.has(w.id) ? null : pronunciationOf(w.text, w.lang);
  if (noIpa.has(w.id)) text = text.replace(/[A-Za-z]/, (ch) => LETTER_SAY[ch.toUpperCase()] || ch);
  const body = requestBody(voiceFor(w.lang), w.lang, text, RATE, ipa);
  for (let attempt = 0; ; attempt++) {
    let r;
    try {
      r = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8", "X-Goog-Api-Key": KEY },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (attempt < 2) {
        await new Promise((res) => setTimeout(res, 1500));
        continue;
      }
      const err = new Error("cannot reach Google Text-to-Speech (is this PC online?): " + e.message);
      err.fatal = true;
      throw err;
    }
    if (r.ok) {
      const j = await r.json();
      if (!j.audioContent) throw new Error("no audio in the reply");
      return Buffer.from(j.audioContent, "base64");
    }
    const msg = (await r.text()).slice(0, 300);
    if (r.status === 400 && ipa && /custom pronunciation/i.test(msg)) {
      noIpa.add(w.id);
      return synthesize(w, text);
    }
    if ((r.status === 429 || r.status >= 500) && attempt < 4) {
      await new Promise((res) => setTimeout(res, 1000 * 2 ** attempt));
      continue;
    }
    const e = new Error(`Google TTS ${r.status}: ${msg}`);
    e.fatal = r.status === 400 || r.status === 401 || r.status === 403;
    throw e;
  }
}

let made = 0,
  madeChars = 0,
  failed = 0,
  fatal = null,
  next = 0;
fs.mkdirSync(path.dirname(USAGE), { recursive: true });
async function worker() {
  while (!fatal && next < batch.length) {
    const w = batch[next++];
    try {
      let mp3 = null;
      for (const text of variants(w.text)) {
        const got = await synthesize(w, text);
        madeChars += text.length;
        usedThisMonth += text.length;
        usage[month] = usedThisMonth;
        if (!isSilent(got)) {
          mp3 = got;
          break;
        }
      }
      if (!mp3) {
        stillSilent.push(w);
        continue;
      }
      fs.mkdirSync(path.join(VOICE_DIR, w.lang), { recursive: true });
      fs.writeFileSync(path.join(VOICE_DIR, w.lang, w.id + ".mp3"), mp3);
      const ipa = pronunciationOf(w.text, w.lang);
      manifest.clips[w.lang][w.id] = {
        t: w.text,
        h: textHash(w.text),
        v: voiceFor(w.lang),
        a: audioHash(mp3),
        ...(ipa ? { p: ipa } : {}),
      };
      manifest.voices[w.lang] = voiceFor(w.lang);
      made++;
      if (made % 25 === 0) {
        fs.writeFileSync(USAGE, JSON.stringify(usage, null, 1));
        writeManifest();
        console.log(`  … ${made} of ${batch.length}`);
      }
    } catch (e) {
      failed++;
      if (e.fatal) fatal = e;
      else console.warn(`  ! ${w.lang} "${w.text.slice(0, 40)}": ${e.message}`);
    }
  }
}
await Promise.all([1, 2, 3, 4].map(worker));
fs.writeFileSync(USAGE, JSON.stringify(usage, null, 1));
writeManifest();
summary(made, madeChars, failed);
if (fatal) {
  console.error("\nStopped: " + fatal.message);
  process.exit(1);
}
