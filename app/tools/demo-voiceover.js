#!/usr/bin/env node
// Voice-over for the demo video, in the locked English voice (CLAUDE.md §8: en-IN-Chirp3-HD-Kore).
//
//   node tools/demo-voiceover.js                       → speaks every line of tools/demo-voiceover.json
//                                                        into demo-voice/NN.mp3 (needs GOOGLE_TTS_API_KEY
//                                                        in app/.env; lines already made are skipped)
//   node tools/demo-voiceover.js --mix in.mp4 out.mp4  → lays the lines on the video at their times (ffmpeg),
//                                                        speeding a line up a little (at most 12 %) when it
//                                                        would run into the next one
//
// demo-voice/ is git-ignored. About 2,300 characters: well inside Google's free tier.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { VOICES } from "../public/shared/voice-key.js";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(APP, "demo-voice");
const { lines } = JSON.parse(fs.readFileSync(path.join(APP, "tools", "demo-voiceover.json"), "utf8"));
const LANG = "en-IN";
const VOICE = VOICES[LANG];
const file = (i) => path.join(OUT, String(i + 1).padStart(2, "0") + ".mp3");
const MAX_SPEEDUP = 1.12;

function readEnv(f) {
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    if (!(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

async function speak() {
  readEnv(path.join(APP, ".env"));
  const key = process.env.GOOGLE_TTS_API_KEY;
  if (!key) {
    console.error("No GOOGLE_TTS_API_KEY in app/.env.");
    process.exit(2);
  }
  const { requestBody } = await import(pathToFileURL(path.join(APP, "scripts", "tts-voice.js")).href);
  fs.mkdirSync(OUT, { recursive: true });
  // the text each clip was made from, so a changed line is made again
  const seenFile = path.join(OUT, "lines.json");
  const seen = fs.existsSync(seenFile) ? JSON.parse(fs.readFileSync(seenFile, "utf8")) : {};
  let made = 0;
  for (const [i, l] of lines.entries()) {
    const f = file(i);
    if (fs.existsSync(f) && seen[path.basename(f)] === VOICE + "|" + l.text) continue;
    const r = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8", "X-Goog-Api-Key": key },
      body: JSON.stringify(requestBody(VOICE, LANG, l.text, null)),
    });
    if (!r.ok) throw new Error(`Google TTS ${r.status}: ${(await r.text()).slice(0, 300)}`);
    fs.writeFileSync(f, Buffer.from((await r.json()).audioContent, "base64"));
    seen[path.basename(f)] = VOICE + "|" + l.text;
    fs.writeFileSync(seenFile, JSON.stringify(seen, null, 2));
    made++;
  }
  console.log(`${made} line(s) made, ${lines.length - made} already there, in ${OUT} (voice ${VOICE}).`);
}

const seconds = (f) =>
  parseFloat(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString(),
  );

function mix(video, out) {
  const total = seconds(video);
  const inputs = ["-y", "-i", video];
  const chains = [];
  const labels = [];
  for (const [i, l] of lines.entries()) {
    const f = file(i);
    if (!fs.existsSync(f)) throw new Error(`Missing ${f}: run without --mix first.`);
    const room = (i + 1 < lines.length ? lines[i + 1].at : total) - l.at - 0.15;
    const len = seconds(f);
    const speed = Math.min(MAX_SPEEDUP, Math.max(1, len / room));
    if (len / speed > room + 0.05)
      console.warn(`Line ${i + 1} is ${len.toFixed(1)} s but has ${room.toFixed(1)} s: shorten it.`);
    inputs.push("-i", f);
    const ms = Math.round(l.at * 1000);
    chains.push(`[${i + 1}:a]${speed > 1 ? `atempo=${speed.toFixed(3)},` : ""}adelay=${ms}|${ms}[v${i}]`);
    labels.push(`[v${i}]`);
  }
  const filter = `${chains.join(";")};${labels.join("")}amix=inputs=${labels.length}:normalize=0,apad[a]`;
  execFileSync(
    "ffmpeg",
    [
      ...inputs,
      "-filter_complex",
      filter,
      "-map",
      "0:v",
      "-map",
      "[a]",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-shortest",
      out,
    ],
    { stdio: "inherit" },
  );
  console.log("Wrote " + out);
}

const args = process.argv.slice(2);
if (args[0] === "--mix") mix(args[1], args[2]);
else await speak();
