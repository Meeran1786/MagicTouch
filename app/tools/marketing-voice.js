#!/usr/bin/env node
// Voice-over lines for the marketing videos, in the locked voices (CLAUDE.md §8).
//
//   node tools/marketing-voice.js tools/marketing/overview.json        → clips in every language
//   node tools/marketing-voice.js tools/marketing/overview.json --lang=te
//
// Each script is { lines: [{ id, en, hi, te, ur }] }. Clips go to marketing-voice/<script>/<lang>/NN-<id>.mp3
// (git-ignored), with durations.json beside them. Needs GOOGLE_TTS_API_KEY in app/.env; a clip whose
// text and voice have not changed is skipped, so re-running costs nothing.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { VOICES } from "../public/shared/voice-key.js";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LANGS = { en: "en-IN", hi: "hi-IN", te: "te-IN", ur: "ur-IN" };

function readEnv(f) {
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    if (!(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const seconds = (f) =>
  parseFloat(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString(),
  );

const args = process.argv.slice(2);
const scriptFile = args.find((a) => !a.startsWith("--"));
if (!scriptFile) {
  console.error("Usage: node tools/marketing-voice.js <script.json> [--lang=en|hi|te|ur]");
  process.exit(2);
}
const only = (args.find((a) => a.startsWith("--lang=")) || "").slice(7);
const { lines } = JSON.parse(fs.readFileSync(path.resolve(scriptFile), "utf8"));
const name = path.basename(scriptFile, ".json");

readEnv(path.join(APP, ".env"));
const key = process.env.GOOGLE_TTS_API_KEY;
if (!key) {
  console.error("No GOOGLE_TTS_API_KEY in app/.env.");
  process.exit(2);
}
const { requestBody } = await import(pathToFileURL(path.join(APP, "scripts", "tts-voice.js")).href);

for (const [short, lang] of Object.entries(LANGS)) {
  if (only && only !== short) continue;
  const voice = VOICES[lang];
  const out = path.join(APP, "marketing-voice", name, short);
  fs.mkdirSync(out, { recursive: true });
  const seenFile = path.join(out, "lines.json");
  const seen = fs.existsSync(seenFile) ? JSON.parse(fs.readFileSync(seenFile, "utf8")) : {};
  const durations = {};
  let made = 0;
  for (const [i, l] of lines.entries()) {
    const text = l[short];
    if (!text) throw new Error(`Line ${l.id} has no ${short} text.`);
    const f = path.join(out, `${String(i + 1).padStart(2, "0")}-${l.id}.mp3`);
    if (!(fs.existsSync(f) && seen[path.basename(f)] === voice + "|" + text)) {
      const r = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8", "X-Goog-Api-Key": key },
        body: JSON.stringify(requestBody(voice, lang, text, null)),
      });
      if (!r.ok) throw new Error(`Google TTS ${r.status}: ${(await r.text()).slice(0, 300)}`);
      fs.writeFileSync(f, Buffer.from((await r.json()).audioContent, "base64"));
      seen[path.basename(f)] = voice + "|" + text;
      fs.writeFileSync(seenFile, JSON.stringify(seen, null, 2));
      made++;
    }
    durations[l.id] = Math.round(seconds(f) * 100) / 100;
  }
  fs.writeFileSync(path.join(out, "durations.json"), JSON.stringify(durations, null, 2));
  console.log(`${short}: ${made} made, ${lines.length - made} kept, in ${out} (voice ${voice}).`);
}
