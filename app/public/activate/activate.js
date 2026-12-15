// A hosted school's one-time setup link (/activate/?code=…), sent by MagicTouch from the owner console:
// the school admin makes the school's first login here, then lands in the School view.
import { loadBranding } from "/shared/branding.js";

const TOKEN_KEY = "wallAuthToken",
  USERNAME_KEY = "wallAuthUsername";
const $ = (id) => document.getElementById(id);
const code = new URLSearchParams(location.search).get("code") || "";

async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || "Something went wrong. Try again."), { status: r.status });
  return d;
}

function show(id) {
  for (const s of ["acSetup", "acDone", "acUsed"]) $(s).hidden = s !== id;
}

loadBranding().then((b) => {
  if (b.name) $("acTitle").textContent = `Set up ${b.name}`;
});

let min = 8;
api("GET", "/api/auth/config")
  .then((c) => {
    min = c.passwordMin || 8;
    $("acMinHint").textContent = `at least ${min} characters`;
    if (c.activate && code) return show("acSetup");
    if (!code && c.activate)
      $("acUsedText").textContent =
        "Open the full setup link from MagicTouch's message; this address has no code in it.";
    show("acUsed");
  })
  .catch(() => show("acUsed"));

$("acForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("acMsg");
  msg.textContent = "";
  if ($("acPass").value.length < min) return (msg.textContent = `Use a password of at least ${min} characters.`);
  if ($("acPass").value !== $("acPass2").value) return (msg.textContent = "The two passwords are not the same.");
  $("acSubmit").disabled = true;
  try {
    const d = await api("POST", "/api/auth/activate", {
      code,
      username: $("acUser").value.trim(),
      password: $("acPass").value,
    });
    localStorage.setItem(TOKEN_KEY, d.token);
    localStorage.setItem(USERNAME_KEY, d.username);
    $("acHome").textContent = location.host;
    $("acHome").href = "/";
    history.replaceState(null, "", "/activate/");
    show("acDone");
  } catch (err) {
    msg.textContent = err.message;
    if (err.status === 409) show("acUsed");
  } finally {
    $("acSubmit").disabled = false;
  }
});
