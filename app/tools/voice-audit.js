#!/usr/bin/env node
// MagicTouch voice audit (CLAUDE.md §8, Single-Voice Consistency Rule). For every activity it checks:
//   1. no activity plays its own voice recording ("audio"/"src" .mp3 narration): one narrator only
//   2. Classes 1 to Inter: every spoken English line has a Hindi and a Telugu line in the
//      activity's translations.json, in pure Devanagari / Telugu script (no Latin letters)
//   3. every Hindi/Telugu line given in place ({ en, hi, te }: journey narration) is in pure script
//   4. every line has a clip in its language's LOCKED voice (manifest.json); a clip in another
//      voice counts as missing
//   node tools/voice-audit.js            prints the summary (missing clips are warnings)
//   node tools/voice-audit.js --check    exits 1 on 1–3 (run by npm run check)
//   node tools/voice-audit.js --strict   also exits 1 on 4 (before a release: every clip present)
//   node tools/voice-audit.js --report file.md   writes a table per activity
//   node tools/voice-audit.js --todo dir  writes dir/<id>.json with the lines still to translate
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUB = path.join(APP, "public");
const {
  linesOf,
  linesToTranslate,
  normalize,
  clipId,
  inScript,
  fixedParts,
  isMultilingual,
  VOICES,
  LANGS,
  SECOND_LANGS,
  trKey,
} = await import(pathToFileURL(path.join(PUB, "shared", "voice-key.js")).href);

const argv = process.argv.slice(2);
const arg = (n) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : undefined;
};
const CHECK = argv.includes("--check") || argv.includes("--strict");
const STRICT = argv.includes("--strict");
// Urdu (added 2026-11-30) is being written chapter by chapter: a missing Urdu line is counted and
// listed (--todo … --lang ur-IN), not an error, until every activity has it. Then add it here.
const REQUIRED = ["hi-IN", "te-IN"];
const read = (f, d) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return d;
  }
};
const manifest = read(path.join(PUB, "assets", "voice", "manifest.json"), { clips: {} });
const phrases = read(path.join(PUB, "assets", "voice", "phrases.json"), {});
const hasClip = (text, lang) => {
  const c = ((manifest.clips || {})[lang] || {})[clipId(text, lang)];
  return !!c && c.v === VOICES[lang];
};
const spoken = (t) => (/[{}]/.test(t) ? fixedParts(t) : [t]);

const errors = [];
const rows = [];
const actDir = path.join(PUB, "activities");
for (const id of fs.readdirSync(actDir).sort()) {
  const f = path.join(actDir, id, "activity.json");
  if (!fs.existsSync(f)) continue;
  const a = read(f, {});
  const multi = isMultilingual(a);
  const row = { id, title: a.title || id, level: a.level || "", multi, recorded: 0, wrongScript: 0 };
  // 1. an activity's own voice recordings (a second narrator)
  (function walk(o, k) {
    if (Array.isArray(o)) return o.forEach((v) => walk(v, k));
    if (o && typeof o === "object") return Object.entries(o).forEach(([kk, v]) => walk(v, kk));
    if ((k === "audio" || k === "src") && typeof o === "string" && /\.(mp3|m4a|wav|ogg)$/i.test(o)) row.recorded++;
  })(a, "");
  if (row.recorded)
    errors.push(`${id}: ${row.recorded} voice recordings of its own ("audio"/"src"); use the voice pack`);
  // 3. Hindi/Telugu given in place
  for (const l of linesOf(a))
    if (l.lang !== "en-IN" && !inScript(l.text, l.lang)) {
      row.wrongScript++;
      errors.push(`${id}: ${l.lang} line not in pure script: "${l.text.slice(0, 80)}"`);
    }
  // 2. translations
  const tr = read(path.join(actDir, id, "translations.json"), {});
  const need = multi ? linesToTranslate(a) : [];
  row.toTranslate = need.length;
  row.missingTr = Object.fromEntries(SECOND_LANGS.map((l) => [l, []]));
  for (const l of SECOND_LANGS)
    for (const t of need) {
      const v = (tr[l] || {})[trKey(t)];
      if (!v) row.missingTr[l].push(t);
      else if (!inScript(v, l)) {
        row.wrongScript++;
        errors.push(`${id}: translations.json ${l} not in pure script: "${normalize(v).slice(0, 80)}"`);
      }
    }
  for (const l of REQUIRED)
    if (row.missingTr[l].length) errors.push(`${id}: ${row.missingTr[l].length} lines without ${l} translation`);
  // 4. clips in the locked voice
  const lines = [];
  for (const l of linesOf(a)) lines.push(l);
  if (multi)
    for (const l of SECOND_LANGS)
      for (const v of Object.values(tr[l] || {})) spoken(normalize(v)).forEach((t) => lines.push({ text: t, lang: l }));
  row.clips = {};
  for (const L of LANGS) row.clips[L] = { lines: 0, missing: 0 };
  for (const l of lines) {
    row.clips[l.lang].lines++;
    if (!hasClip(l.text, l.lang)) row.clips[l.lang].missing++;
  }
  rows.push(row);
}
// the phrases' translations
for (const l of SECOND_LANGS) {
  const t = (phrases.translations || {})[l] || {};
  for (const p of phrases["en-IN"] || [])
    if (/\p{L}{2}/u.test(p) && !t[trKey(p)]) errors.push(`phrases.json: no ${l} translation for "${p}"`);
  for (const v of Object.values(t)) if (!inScript(v, l)) errors.push(`phrases.json: ${l} not in pure script: "${v}"`);
}

let missClips = 0;
const tot = Object.fromEntries(LANGS.map((l) => [l, [0, 0]]));
for (const r of rows)
  for (const L of LANGS) {
    tot[L][0] += r.clips[L].lines;
    tot[L][1] += r.clips[L].missing;
    missClips += r.clips[L].missing;
  }
console.log(`Voice audit: ${rows.length} activities, locked voices ${LANGS.map((l) => VOICES[l]).join(", ")}.`);
for (const L of LANGS) console.log(`  ${L}: ${tot[L][0]} lines, ${tot[L][1]} without a clip in the locked voice`);
const trMiss = rows.reduce((n, r) => n + REQUIRED.reduce((k, l) => k + r.missingTr[l].length, 0), 0);
const urMiss = rows.reduce((n, r) => n + r.missingTr["ur-IN"].length, 0);
console.log(`  Hindi/Telugu translations missing: ${trMiss}. Problems: ${errors.length}.`);
console.log(`  Urdu translations still to write: ${urMiss} lines (not yet required).`);
errors.slice(0, 40).forEach((e) => console.log("  ✗ " + e));
if (errors.length > 40) console.log(`  … and ${errors.length - 40} more`);

if (arg("--report")) {
  const out = [
    "| Activity | Level | Hindi/Telugu | Lines to translate | Missing hi / te | Clips missing en / hi / te | Own recordings | Wrong script |",
    "|---|---|---|---|---|---|---|---|",
  ];
  for (const r of rows)
    out.push(
      `| ${r.title} (\`${r.id}\`) | ${r.level} | ${r.multi ? "yes" : "English only"} | ${r.toTranslate} | ${r.missingTr["hi-IN"].length} / ${r.missingTr["te-IN"].length} | ${r.clips["en-IN"].missing} / ${r.clips["hi-IN"].missing} / ${r.clips["te-IN"].missing} | ${r.recorded} | ${r.wrongScript} |`,
    );
  fs.writeFileSync(arg("--report"), out.join("\n") + "\n");
}
if (arg("--todo")) {
  fs.mkdirSync(arg("--todo"), { recursive: true });
  for (const r of rows) {
    const langs = arg("--lang") ? [arg("--lang")] : REQUIRED;
    const miss = [...new Set(langs.flatMap((l) => r.missingTr[l] || []))];
    if (miss.length) fs.writeFileSync(path.join(arg("--todo"), r.id + ".json"), JSON.stringify(miss, null, 1));
  }
}
if (CHECK && errors.length) process.exit(1);
if (STRICT && missClips) {
  console.log(`  ✗ ${missClips} lines have no clip in the locked voice: run npm run voices.`);
  process.exit(1);
}
