#!/usr/bin/env node
/* global window, document, requestAnimationFrame -- used inside page.evaluate(), which runs in the browser */
// Marketing videos: records each line's scene from a running MagicTouch wall and lays the
// voice-over line on it (CLAUDE.md §8: the clips come from tools/marketing-voice.js, in the locked voices).
//
//   node tools/marketing-voice.js tools/marketing/overview.json        (make the voice clips first)
//   npm run demo                                                        (the demo school on :8092)
//   node tools/marketing-video.js tools/marketing/overview.json --lang=hi
//        [--base=http://localhost:8092] [--only=hook,wall] [--keep]
//
// Every line of a script may carry a "shot": what the camera shows while that line is spoken.
//   { "card": true }                         a Studio title card (the script's "title" and the line)
//   { "url": "/engine/?a=alphabets&wall=1", "as": "wall" | "school" | "tutor" | "parent",
//     "view": "desktop" | "teacher" | "phone", "keep": true (stay on the page the last line left),
//     "before": [steps, not filmed], "steps": [steps, filmed], "wait": ms to settle, "idle": "scroll" }
//   { "video": "/hologram/01-solar.mp4", "label": "…" }   a video file from the wall, full screen
// Steps: { wait }, { click: sel, frame? }, { tap: [x, y] }, { path: [[x, y]…], ms }, { drag: sel | [x, y],
// by: [dx, dy], ms }, { scroll: dy, ms, sel? }, { fill: sel, text }, { select: sel, value | index },
// { key, times }, { js }, { goto }. A scene lasts as long as its clip (plus a breath): steps that
// run longer are cut, and a scene whose steps end early holds (or slowly scrolls, with "idle": "scroll").
//
// The screen is filmed with Chrome's screencast (sharp 1920×1080 frames), each line's text is shown
// as a caption, and the voice goes on top. Videos go to marketing-video/<script>-<lang>.mp4
// (git-ignored). Needs Google Chrome, ffmpeg and playwright-core (npm i --no-save playwright-core,
// or PLAYWRIGHT_DIR=<folder holding node_modules/playwright-core>).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || "").slice(k.length + 3) || d;
const scriptFile = args.find((a) => !a.startsWith("--"));
if (!scriptFile) {
  console.error("Usage: node tools/marketing-video.js <script.json> [--lang=en|hi|te|ur] [--base=URL] [--only=id,id]");
  process.exit(2);
}
const LANG = opt("lang", "en");
const VOICE_LANG = { en: "en-IN", hi: "hi-IN", te: "te-IN", ur: "ur-IN" }[LANG];
const BASE = opt("base", "http://localhost:8092");
const ONLY = opt("only", "").split(",").filter(Boolean);
const script = JSON.parse(fs.readFileSync(path.resolve(scriptFile), "utf8"));
const NAME = path.basename(scriptFile, ".json");
const CLIPS = path.join(APP, "marketing-voice", NAME, LANG);
const OUT = path.join(APP, "marketing-video");
const WORK = path.join(OUT, ".work", `${NAME}-${LANG}`);
const FPS = 30;
const LEAD = 0.35; // seconds of picture before the voice starts
const TAIL = 0.55; // and after it ends

const LOGINS = {
  wall: {
    url: "/wall/",
    fill: [
      ["#authUsername", "room-10a"],
      ["#authPassword", "demo-classroom"],
    ],
    go: "#authSubmit",
  },
  school: {
    url: "/school/",
    fill: [
      ["#svUser", "office"],
      ["#svPass", "demo-classroom"],
    ],
    go: "#svSubmit",
  },
  tutor: { url: "/tutor/", fill: [["#tuCodeIn", "A65XB7"]], go: "text=Next", then: ["text=Aarav Reddy"], pin: "7477" },
  parent: { url: "/parent/", fill: [["#paCodeIn", "NHZ2HDW6NW"]], go: "text=Open" },
};
const VIEWS = {
  desktop: { width: 1600, height: 900, deviceScaleFactor: 1.2 },
  teacher: { width: 1366, height: 768, deviceScaleFactor: 1920 / 1366 },
};

function loadPlaywright() {
  const from = process.env.PLAYWRIGHT_DIR ? path.join(process.env.PLAYWRIGHT_DIR, "x.js") : import.meta.url;
  try {
    return createRequire(from)("playwright-core");
  } catch {
    console.error("playwright-core is missing: npm i --no-save playwright-core (or set PLAYWRIGHT_DIR).");
    process.exit(2);
  }
}

const seconds = (f) =>
  parseFloat(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString(),
  );
const ff = (a) =>
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...a], { stdio: ["ignore", "ignore", "inherit"] });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// In every page: the IR-pen dot that follows the pointer, and the caption strip.
const PAGE_KIT = `(() => {
  const css = \`#mtPen{position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;
    border:4px solid #F3A328;background:rgba(243,163,40,.25);box-shadow:0 0 18px 4px rgba(243,163,40,.55);
    z-index:2147483646;pointer-events:none;opacity:0;transition:opacity .2s,transform .12s}
  #mtPen.on{opacity:1}#mtPen.down{transform:scale(.7);background:rgba(204,48,84,.45)}
  #mtCap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:78%;padding:12px 26px;
    border-radius:16px;background:rgba(61,14,55,.86);color:#fff;font:600 25px/1.35 Carlito,Calibri,
    "Noto Sans Devanagari","Noto Sans Telugu","Noto Nastaliq Urdu",sans-serif;text-align:center;
    z-index:2147483647;pointer-events:none;box-shadow:0 8px 30px rgba(61,14,55,.35)}
  #mtCap:empty{display:none}\`;
  const add = () => {
    if (document.getElementById("mtPen") || !document.body) return;
    const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
    const p = document.createElement("div"); p.id = "mtPen"; document.body.appendChild(p);
    const c = document.createElement("div"); c.id = "mtCap"; document.body.appendChild(c);
    addEventListener("mousemove", (e) => { p.classList.add("on"); p.style.left = e.clientX + "px"; p.style.top = e.clientY + "px"; }, true);
    addEventListener("mousedown", () => p.classList.add("down"), true);
    addEventListener("mouseup", () => p.classList.remove("down"), true);
  };
  window.__mtCaption = (t, dir) => { add(); const c = document.getElementById("mtCap"); if (c) { c.textContent = t || ""; c.dir = dir || "auto"; } };
  if (window.top === window) document.readyState === "loading" ? addEventListener("DOMContentLoaded", add) : add();
})();`;

const CTA = { en: "Book a free demo", hi: "मुफ़्त डेमो बुक कीजिए", te: "ఉచిత డెమో బుక్ చేయండి", ur: "مفت ڈیمو بک کیجیے" };

function cardHtml(title, line, kind) {
  const dir = LANG === "ur" ? "rtl" : "ltr";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/vendor/fonts/fonts.css">
<style>html,body{margin:0;height:100%;overflow:hidden}
body{display:grid;place-items:center;background:radial-gradient(120% 90% at 80% 10%,#8a2a5f 0%,#631654 38%,#3D0E37 100%);color:#fff}
.box{width:78%;text-align:center;animation:rise 1.1s cubic-bezier(.34,1.56,.64,1) both}
.logo{width:120px;height:120px;margin:0 auto 26px;border-radius:50%;background:radial-gradient(circle,#F3A328 0 22%,transparent 23% 40%,#E96E24 41% 56%,#631654 57% 64%,#F7F1F5 65%);
 box-shadow:0 0 60px rgba(243,163,40,.5);animation:glow 3s ease-in-out infinite}
h1{font:700 92px/1.05 Caladea,Cambria,serif;margin:0 0 22px;letter-spacing:.5px}
p{font:600 44px/1.4 Carlito,Calibri,"Noto Sans Devanagari","Noto Sans Telugu","Noto Nastaliq Urdu",sans-serif;margin:0;color:#FCE9D2}
.cta{display:inline-block;margin-top:34px;padding:18px 44px;border-radius:999px;background:#F3A328;color:#3D0E37;font:700 34px Carlito,Calibri,sans-serif;animation:pulse 1.6s ease-in-out infinite}
.by{margin-top:26px;font:600 26px Carlito,Calibri,sans-serif;color:#E7C9DA;letter-spacing:2px;text-transform:uppercase}
.dots i{position:fixed;width:10px;height:10px;border-radius:50%;background:#F3A328;opacity:.35;animation:float 7s linear infinite}
@keyframes rise{from{opacity:0;transform:translateY(40px) scale(.96)}to{opacity:1;transform:none}}
@keyframes glow{50%{box-shadow:0 0 90px rgba(243,163,40,.8)}}
@keyframes pulse{50%{transform:scale(1.05)}}
@keyframes float{from{transform:translateY(0)}to{transform:translateY(-1100px)}}</style></head>
<body><div class="dots">${Array.from({ length: 14 }, (_, i) => `<i style="left:${(i * 7.3 + 3) % 100}%;top:${100 + ((i * 37) % 60)}%;animation-delay:${-i * 0.5}s"></i>`).join("")}</div>
<div class="box" dir="${dir}"><div class="logo"></div><h1>${esc(title)}</h1><p>${esc(line)}</p>
${kind === "end" ? `<div class="cta">${esc(CTA[LANG] || CTA.en)}</div><div class="by">Maqsusi EduTech</div>` : ""}</div></body></html>`;
}

function videoHtml(src, label) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/vendor/fonts/fonts.css">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}video{width:100%;height:100%;object-fit:contain}
.l{position:fixed;left:28px;top:22px;color:#F3A328;font:700 24px Carlito,Calibri,sans-serif;letter-spacing:1px}</style></head>
<body><video src="${esc(src)}" autoplay muted loop playsinline></video>${label ? `<div class="l">${esc(label)}</div>` : ""}</body></html>`;
}

function phoneHtml(url) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/vendor/fonts/fonts.css">
<style>html,body{margin:0;height:100%;overflow:hidden;background:radial-gradient(90% 90% at 50% 30%,#FFFFFF,#F7F1F5 60%,#EBDDE6)}
.ph{position:absolute;left:50%;top:16px;transform:translateX(-50%);width:360px;height:720px;border-radius:46px;background:#1d0b1a;padding:12px;
 box-shadow:0 30px 70px rgba(61,14,55,.35),0 0 0 2px #3D0E37}
iframe{width:360px;height:720px;border:0;border-radius:36px;background:#fff}</style></head>
<body><div class="ph"><iframe id="app" src="${esc(url)}"></iframe></div></body></html>`;
}

async function main() {
  const { chromium } = loadPlaywright();
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(WORK, { recursive: true });
  const durations = JSON.parse(fs.readFileSync(path.join(CLIPS, "durations.json"), "utf8"));
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-gl=angle", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
  });

  // one signed-in browser state per role
  const states = {};
  async function stateFor(role) {
    if (!role) return undefined;
    if (states[role]) return states[role];
    const l = LOGINS[role];
    const c = await browser.newContext({ viewport: VIEWS.desktop });
    const p = await c.newPage();
    await p.goto(BASE + l.url);
    for (const [s, v] of l.fill) await p.fill(s, v);
    await p.click(l.go);
    await p.waitForTimeout(1500);
    for (const s of l.then || []) {
      await p.click(s);
      await p.waitForTimeout(700);
    }
    if (l.pin) await p.keyboard.type(l.pin, { delay: 80 });
    await p.waitForTimeout(2000);
    states[role] = await c.storageState();
    await c.close();
    return states[role];
  }

  const lines = script.lines.filter((l) => !ONLY.length || ONLY.includes(l.id));
  let ctx = null,
    page = null,
    ctxKey = "";
  const segs = [];

  for (const [i, line] of lines.entries()) {
    const shot = line.shot || { card: true };
    const text = line[LANG];
    const clip = path.join(CLIPS, `${String(script.lines.indexOf(line) + 1).padStart(2, "0")}-${line.id}.mp3`);
    if (!fs.existsSync(clip)) throw new Error(`No clip ${clip}: run tools/marketing-voice.js first.`);
    const dur = durations[line.id] ?? seconds(clip);
    const total = LEAD + dur + TAIL;
    const view = shot.view === "teacher" ? VIEWS.teacher : VIEWS.desktop;
    const role = shot.card || shot.video ? null : shot.as || (shot.view === "phone" ? null : "wall");
    const key = `${role}|${view.width}`;
    if (!shot.keep && key !== ctxKey) {
      if (ctx) await ctx.close();
      ctx = await browser.newContext({
        viewport: view,
        deviceScaleFactor: view.deviceScaleFactor,
        storageState: await stateFor(role),
      });
      await ctx.addInitScript(
        `try{localStorage.setItem("mtVoiceLang",${JSON.stringify(VOICE_LANG)});localStorage.setItem("mtLanguages",'["en-IN","hi-IN","te-IN","ur-IN"]');localStorage.setItem("mtSfxOn","0")}catch(e){}`,
      );
      await ctx.addInitScript(PAGE_KIT);
      // the demo school shows every language the videos speak
      await ctx.route("**/api/branding", async (route) => {
        const r = await route.fetch();
        let j = {};
        try {
          j = await r.json();
        } catch {
          /* keep {} */
        }
        await route.fulfill({ response: r, json: { ...j, languages: ["en-IN", "hi-IN", "te-IN", "ur-IN"] } });
      });
      page = await ctx.newPage();
      ctxKey = key;
    }
    const app = () =>
      shot.view === "phone" ? page.frame({ url: /\/(tutor|parent)\// }) || page.mainFrame() : page.mainFrame();

    // set the stage (not filmed)
    if (shot.card) {
      await page.goto(BASE + "/vendor/fonts/fonts.css");
      await page.setContent(
        cardHtml(shot.title || script.title || "MagicTouch", text, shot.kind || (line.id === "end" ? "end" : "")),
        { waitUntil: "load" },
      );
    } else if (shot.video) {
      await page.goto(BASE + "/vendor/fonts/fonts.css");
      await page.setContent(videoHtml(shot.video, shot.label || ""), { waitUntil: "load" });
    } else if (shot.view === "phone") {
      if (!shot.keep) {
        await page.goto(BASE + "/vendor/fonts/fonts.css");
        await page.setContent(phoneHtml(shot.url), { waitUntil: "load" });
        if (shot.as) await phoneLogin(page, shot.as);
      }
    } else if (!shot.keep && shot.url) {
      await page.goto(BASE + shot.url, { waitUntil: "load" });
    }
    await page.waitForTimeout(shot.wait ?? (shot.card ? 50 : 1800));
    for (const s of shot.before || [])
      await step(page, app, s, Infinity).catch((e) =>
        console.warn(`  ${line.id}: before ${JSON.stringify(s).slice(0, 60)} failed: ${e.message.split("\n")[0]}`),
      );
    if (!shot.card)
      await page.evaluate(
        ([t, d]) => window.__mtCaption && window.__mtCaption(t, d),
        [text, LANG === "ur" ? "rtl" : "ltr"],
      );
    else await page.evaluate(() => window.__mtCaption && window.__mtCaption(""));

    // film
    const frames = path.join(WORK, String(i).padStart(2, "0"));
    fs.mkdirSync(frames);
    const list = await film(page, frames, total, async (deadline) => {
      for (const s of shot.steps || []) {
        if (Date.now() > deadline) break;
        await step(page, app, s, deadline).catch((e) =>
          console.warn(`  ${line.id}: step ${JSON.stringify(s).slice(0, 60)} failed: ${e.message.split("\n")[0]}`),
        );
      }
      if (shot.idle === "scroll" && Date.now() < deadline)
        await smoothScroll(app(), 99999, deadline - Date.now() - 200, shot.scrollSel, 90);
    });
    const seg = path.join(WORK, `seg-${String(i).padStart(2, "0")}.mp4`);
    encode(list, clip, total, seg);
    segs.push(seg);
    console.log(`${line.id}: ${total.toFixed(1)} s, ${list.length} frames`);
  }
  await browser.close();

  const concat = path.join(WORK, "list.txt");
  fs.writeFileSync(concat, segs.map((s) => `file '${s}'`).join("\n"));
  const out = path.join(OUT, `${NAME}-${LANG}${ONLY.length ? "-part" : ""}.mp4`);
  ff(["-f", "concat", "-safe", "0", "-i", concat, "-c", "copy", "-movflags", "+faststart", out]);
  if (!args.includes("--keep")) fs.rmSync(WORK, { recursive: true, force: true });
  console.log(`${out}: ${seconds(out).toFixed(1)} s`);

  // the phone pages keep their sign-in for the tab only: sign in inside the phone, unfilmed
  async function phoneLogin(p, role) {
    const l = LOGINS[role];
    await p.waitForTimeout(1500);
    const f = p.frame({ url: /\/(tutor|parent)\// });
    if (
      !f ||
      !(await f
        .locator(l.fill[0][0])
        .isVisible()
        .catch(() => false))
    )
      return;
    for (const [sel, v] of l.fill) await f.fill(sel, v);
    await f.click(l.go);
    await p.waitForTimeout(1500);
    for (const sel of l.then || []) {
      await f.click(sel);
      await p.waitForTimeout(700);
    }
    for (const d of l.pin || "") {
      await f.locator(`button:text-is("${d}")`).first().click();
      await p.waitForTimeout(120);
    }
    await p.waitForTimeout(2000);
  }
}

// Chrome's screencast: a frame whenever the picture changes, each with its own time.
async function film(page, dir, total, act) {
  const cdp = await page.context().newCDPSession(page);
  const shots = [];
  const t0 = Date.now();
  // a first frame, so a still scene is filmed too
  const first = path.join(dir, "f00000.jpg");
  fs.writeFileSync(first, await page.screenshot({ type: "jpeg", quality: 92 }));
  shots.push({ f: first, t: 0 });
  cdp.on("Page.screencastFrame", async (e) => {
    const f = path.join(dir, `f${String(shots.length).padStart(5, "0")}.jpg`);
    fs.writeFileSync(f, Buffer.from(e.data, "base64"));
    shots.push({ f, t: (Date.now() - t0) / 1000 });
    cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 90,
    maxWidth: 1920,
    maxHeight: 1080,
    everyNthFrame: 1,
  });
  const deadline = t0 + total * 1000;
  await act(deadline);
  const left = deadline - Date.now();
  if (left > 0) await sleep(left);
  await cdp.send("Page.stopScreencast").catch(() => {});
  await cdp.detach().catch(() => {});
  return shots.filter((s) => s.t < total).map((s, k, a) => ({ ...s, d: (a[k + 1] ? a[k + 1].t : total) - s.t }));
}

function encode(list, clip, total, out) {
  const cc = path.join(path.dirname(list[0].f), "frames.txt");
  fs.writeFileSync(
    cc,
    "ffconcat version 1.0\n" +
      list.map((s) => `file '${s.f}'\nduration ${Math.max(s.d, 0.001).toFixed(3)}`).join("\n") +
      `\nfile '${list.at(-1).f}'\n`,
  );
  ff([
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    cc,
    "-i",
    clip,
    "-filter_complex",
    `[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0xF7F1F5,fps=${FPS},format=yuv420p,trim=duration=${total.toFixed(3)}[v];` +
      `[1:a]adelay=${Math.round(LEAD * 1000)}:all=1,apad,atrim=duration=${total.toFixed(3)},aformat=sample_rates=48000:channel_layouts=stereo[a]`,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "18",
    "-r",
    String(FPS),
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    out,
  ]);
}

async function center(frame, sel) {
  const el = frame.locator(sel).first();
  await el.scrollIntoViewIfNeeded({ timeout: 4000 });
  const b = await el.boundingBox();
  if (!b) throw new Error(`no box for ${sel}`);
  return [b.x + b.width / 2, b.y + b.height / 2];
}

let pen = [800, 450];
async function moveTo(page, [x, y], ms = 450) {
  const n = Math.max(2, Math.round(ms / 16));
  const [x0, y0] = pen;
  for (let k = 1; k <= n; k++) {
    const e = 0.5 - Math.cos((Math.PI * k) / n) / 2;
    await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
    await sleep(ms / n / 2);
  }
  pen = [x, y];
}

async function smoothScroll(frame, dy, ms, sel, speed) {
  await frame.evaluate(
    ([dy, ms, sel, speed]) =>
      new Promise((done) => {
        const el = sel ? document.querySelector(sel) : document.scrollingElement;
        if (!el) return done();
        const from = el.scrollTop,
          max = el.scrollHeight - el.clientHeight;
        const to = Math.min(max, Math.max(0, from + dy));
        const t0 = performance.now();
        const ease = (t) => 0.5 - Math.cos(Math.PI * t) / 2;
        (function tick(now) {
          const t = Math.min(1, (now - t0) / ms);
          el.scrollTop = speed ? Math.min(to, from + ((now - t0) / 1000) * speed) : from + (to - from) * ease(t);
          if (t < 1) requestAnimationFrame(tick);
          else done();
        })(t0);
      }),
    [dy, Math.max(50, ms), sel || null, speed || 0],
  );
}

async function step(page, app, s, deadline) {
  const frame = s.frame === false ? page.mainFrame() : app();
  const offset = async () => {
    if (frame === page.mainFrame()) return [0, 0];
    const b = await page.locator("iframe#app").boundingBox();
    return [b.x, b.y];
  };
  const cap = (ms) => Math.max(0, Math.min(ms, deadline - Date.now()));
  if (s.wait) return sleep(cap(s.wait));
  if (s.goto) return void (await page.goto(new URL(s.goto, page.url()).href, { waitUntil: "load" }));
  if (s.js) return void (await frame.evaluate(s.js));
  if (s.click || s.tap) {
    let xy = s.tap;
    if (s.click) {
      const [ox, oy] = await offset();
      const [cx, cy] = await center(frame, s.click);
      xy = [cx + ox, cy + oy];
    }
    await moveTo(page, xy, s.ms || 500);
    await page.mouse.down();
    await sleep(90);
    await page.mouse.up();
    return sleep(cap(s.after ?? 700));
  }
  if (s.path) {
    const each = (s.ms || 2000) / s.path.length;
    for (const p of s.path) {
      if (Date.now() > deadline) return;
      await moveTo(page, p, each);
    }
    return;
  }
  if (s.drag) {
    const from = Array.isArray(s.drag) ? s.drag : await center(frame, s.drag);
    await moveTo(page, from, 400);
    await page.mouse.down();
    await moveTo(page, [from[0] + s.by[0], from[1] + s.by[1]], s.ms || 1200);
    if (s.back) await moveTo(page, from, s.ms || 1200);
    await page.mouse.up();
    return sleep(cap(s.after ?? 400));
  }
  if (s.scroll) return smoothScroll(frame, s.scroll, cap(s.ms || 1500), s.sel);
  if (s.fill) {
    const [ox, oy] = await offset();
    const [cx, cy] = await center(frame, s.fill);
    await moveTo(page, [cx + ox, cy + oy], 450);
    await frame.locator(s.fill).first().click();
    await frame.locator(s.fill).first().fill("");
    await frame
      .locator(s.fill)
      .first()
      .pressSequentially(s.text, { delay: s.delay || 55 });
    return sleep(cap(s.after ?? 300));
  }
  if (s.select) {
    const [ox, oy] = await offset();
    const [cx, cy] = await center(frame, s.select);
    await moveTo(page, [cx + ox, cy + oy], 450);
    const o = s.value != null ? { label: s.value } : { index: s.index };
    await frame.locator(s.select).first().selectOption(o);
    return sleep(cap(s.after ?? 600));
  }
  if (s.key) {
    for (let k = 0; k < (s.times || 1); k++) {
      await page.keyboard.press(s.key);
      await sleep(cap(s.gap || 250));
    }
    return;
  }
  throw new Error(`Unknown step ${JSON.stringify(s)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
