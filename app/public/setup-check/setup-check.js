// Wall check (/setup-check/): the first-day list for whoever installs the wall. Every check is
// read from the wall itself (GET /api/health, the browser, the camera list, the saved calibration),
// so the same page also answers "why is the wall not working?" on any later day.
import { MagicAudio } from "/shared/audio-engine.js";
import { getInputMode, getIrSettings, calStorageKey } from "/shared/input/config.js";

const $ = (s) => document.querySelector(s);
const item = (name) => document.querySelector(`[data-check="${name}"]`);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Marks one row ok | warn | bad and writes its note (HTML from our own strings; outside values go through esc). */
function mark(name, state, html) {
  const li = item(name);
  li.dataset.state = state;
  li.querySelector(".sc-note").innerHTML = html;
  score();
}
function score() {
  const rows = [...document.querySelectorAll(".sc-item")];
  const done = rows.filter((r) => r.dataset.state === "ok").length;
  $("#scScore").textContent = `${done} of ${rows.length} ready`;
}

async function health() {
  try {
    const r = await fetch("/api/health", { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } catch {
    return null;
  }
}

async function checkServer() {
  const h = await health();
  if (!h || !h.ok) {
    mark("server", "bad", "The wall program is not answering. Restart the PC, or double-click <b>MagicTouch Wall</b>.");
    return null;
  }
  mark("server", "ok", `Running${h.version ? `, version <b>${esc(h.version)}</b>` : ""}.`);
  $("#scFoot").textContent = `MagicTouch ${h.version || ""} · checked ${new Date().toLocaleString("en-IN")}`;
  return h;
}

function checkLicence(h) {
  const l = h.licence || {};
  const classes = l.classes === "all" ? "every class" : `${l.classes} class${l.classes === 1 ? "" : "es"}`;
  if (l.demo)
    return mark(
      "licence",
      "warn",
      "Demo licence: every class is shown. Copy the school's <code>licence.json</code> into the MagicTouch data folder (the installer does this when the file is next to it).",
    );
  if (l.expired)
    return mark(
      "licence",
      "bad",
      `${esc(l.school)}: the licence ended on <b>${esc(l.validUntil)}</b>. Ask MagicTouch for a new licence file.`,
    );
  const left =
    l.daysLeft === null
      ? ""
      : l.daysLeft <= 30
        ? ` <b>Ends in ${l.daysLeft} day${l.daysLeft === 1 ? "" : "s"}</b>: ask MagicTouch for the new file.`
        : ` Valid until ${esc(l.validUntil)}.`;
  mark(
    "licence",
    l.daysLeft !== null && l.daysLeft <= 30 ? "warn" : "ok",
    `<b>${esc(l.school)}</b>, ${classes}.${left}`,
  );
}

function checkLogin(h) {
  if (h.firstLogin) {
    $("#scOpenWall").classList.remove("hidden");
    return mark(
      "login",
      "warn",
      "Not made yet. Open the wall and make the school office login (for example <code>office</code>, a password of 8 or more letters). Keep the password safe.",
    );
  }
  $("#scOpenWall").classList.add("hidden");
  mark("login", "ok", "Made. Add a login for each classroom wall in the School view, under Logins.");
}

function checkPhone(h) {
  const lan = (h.lan || []).filter(Boolean);
  if (!lan.length)
    return mark(
      "phone",
      "warn",
      "This PC is not on a Wi-Fi or school network, so phones cannot reach it. The wall itself works without one.",
    );
  const urls = lan.map((a) => `<code>http://${esc(a)}:${h.port || 8090}/wall/</code>`).join(" or ");
  mark(
    "phone",
    "ok",
    `On a phone on the same Wi-Fi, open ${urls} and sign in with the wall's login.<br><small>If it does not open, allow MagicTouch through the Windows firewall (the installer does this).</small>`,
  );
}

function checkScreen() {
  const w = Math.round(screen.width * devicePixelRatio),
    hgt = Math.round(screen.height * devicePixelRatio);
  const ratio = w / hgt;
  const wide = Math.abs(ratio - 16 / 9) < 0.06;
  const big = screen.width >= 1366 && screen.height >= 760;
  const size = `${w} × ${hgt}`;
  if (wide && big) return mark("screen", "ok", `${size}, wide 16:9. Good for the projector.`);
  mark(
    "screen",
    "warn",
    `${size}${wide ? "" : " is not 16:9"}${big ? "" : " is small"}. In Windows Display settings, choose 1920 × 1080 (or 1366 × 768) and Duplicate on the projector.`,
  );
}

function checkBrowser() {
  const ua = navigator.userAgent;
  const edge = /Edg\/(\d+)/.exec(ua),
    chrome = /Chrome\/(\d+)/.exec(ua);
  const name = edge ? "Microsoft Edge" : chrome ? "Google Chrome" : "";
  const v = +(edge || chrome || [])[1] || 0;
  if (!name) return mark("browser", "bad", "Use Google Chrome or Microsoft Edge for the wall.");
  if (v < 110) return mark("browser", "warn", `${name} ${v} is old. Update it when the PC is next online.`);
  mark("browser", "ok", `${name} ${v}.`);
}

function soundRow() {
  const row = item("sound");
  if (MagicAudio.muted()) {
    row.dataset.state = "warn";
    row.querySelector(".sc-note").innerHTML =
      "MagicTouch's sound is switched off. Press Play to switch it on and test it.";
  }
  $("#scPlay").addEventListener("click", async () => {
    if (MagicAudio.muted()) MagicAudio.setMuted(false);
    MagicAudio.playSfx("success");
    setTimeout(() => MagicAudio.speak({ text: "Well done!", lang: "en-IN" }), 900);
    $("#scHeard").classList.remove("hidden");
    $("#scNotHeard").classList.remove("hidden");
    $("#scPlay").textContent = "Play again";
  });
  $("#scHeard").addEventListener("click", () => {
    MagicAudio.playSfx("tap");
    mark("sound", "ok", "The room can hear the wall.");
  });
  $("#scNotHeard").addEventListener("click", () =>
    mark(
      "sound",
      "bad",
      "Check the speaker cable and power, the Windows volume (bottom right of the taskbar) and that the right speaker is chosen there. Then press Play again.",
    ),
  );
}

function penRows() {
  const mode = getInputMode();
  if (mode === "mouse") {
    mark("camera", "ok", "The wall is set to <b>mouse or touch screen</b>, so no camera is needed.");
    mark("pen", "ok", "Not needed with a mouse or touch screen.");
    $("#scCams").classList.add("hidden");
    return;
  }
  let calibrated = false;
  try {
    calibrated = !!localStorage.getItem(calStorageKey());
  } catch {
    /* private window: treat as not calibrated */
  }
  if (calibrated) mark("pen", "ok", "Calibrated. Do it again whenever the projector or camera is moved.");
  $("#scCams").addEventListener("click", findCameras);
}

async function findCameras() {
  const wantIr = getInputMode() === "irpen";
  try {
    // the camera names are only shown after the camera is allowed once
    const s = await navigator.mediaDevices.getUserMedia({ video: true });
    s.getTracks().forEach((t) => t.stop());
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    if (!cams.length)
      return mark("camera", "bad", "No camera found. Plug the camera into a USB port on the PC itself.");
    const chosen = getIrSettings().cameraId;
    const ir = cams.filter((c) => /\bir\b|infra/i.test(c.label));
    const list = cams.map((c) => esc(c.label || "Camera")).join(", ");
    if (!wantIr)
      return mark("camera", "ok", `${getInputMode() === "stick" ? "Colour stick" : "Hand"} mode. Cameras: ${list}.`);
    if (ir.length || chosen)
      return mark("camera", "ok", `Found: ${list}. ${ir.length ? "The IR camera is picked by itself." : ""}`);
    mark(
      "camera",
      "warn",
      `Found: ${list}, but none is named IR. If the pen is not seen, press <b>Shift + C</b> on the wall to try the next camera.`,
    );
  } catch (e) {
    mark(
      "camera",
      "bad",
      e && e.name === "NotAllowedError"
        ? "The camera was blocked. Click the camera sign in the address bar, choose Allow, then press Find cameras again."
        : "No camera found. Plug the camera into a USB port on the PC itself.",
    );
  }
}

async function main() {
  score();
  checkScreen();
  checkBrowser();
  soundRow();
  penRows();
  const h = await checkServer();
  if (!h) {
    ["licence", "login", "phone"].forEach((n) => mark(n, "bad", "Needs the wall program (above)."));
    return;
  }
  checkLicence(h);
  checkLogin(h);
  checkPhone(h);
}
main();
