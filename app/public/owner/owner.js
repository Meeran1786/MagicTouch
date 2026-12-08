// The owner console (MagicTouch cloud, /owner/): Maqsusi EduTech signs in once and sees every school:
// when it last synced, how many students and minutes, its address, the languages MagicTouch turned on
// for it (they reach the school at its next sync), plan, validity and a note; it can add a school
// (the key is shown once), rotate a key, change a short name, or turn a school off. A school MagicTouch
// hosts online gets a one-time setup link to send instead of an id and key.
const TOKEN = "mtOwnerToken";
const LANGS = [
  ["hi-IN", "हिंदी", "Hindi"],
  ["te-IN", "తెలుగు", "Telugu"],
  ["ur-IN", "اردو", "Urdu"],
];
const DAY = 24 * 60 * 60 * 1000;
const $ = (id) => document.getElementById(id);
const esc = (t) =>
  String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

let token = sessionStorage.getItem(TOKEN) || "";
let schools = [];
let domain = "";
let filter = "all";
const opened = new Set();

async function api(path, body) {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "/api/owner/login") {
    signedOut();
    throw new Error(d.error || "Sign in again.");
  }
  if (!r.ok) throw new Error(d.error || "Something went wrong.");
  return d;
}

function signedOut() {
  token = "";
  sessionStorage.removeItem(TOKEN);
  $("owMain").hidden = true;
  $("owOut").hidden = true;
  $("owPwOpen").hidden = true;
  $("owWho").textContent = "";
  $("owSignin").hidden = false;
  $("owUser").focus();
}

const state = (s) => {
  if (s.off) return ["off", "Turned off"];
  if (s.hosting === "online") {
    if (!s.activated) return ["never", "Waiting for setup"];
    return s.activeDays7 > 0 ? ["active", "Active"] : ["quiet", "Quiet"];
  }
  if (!s.lastSync) return ["never", "Not synced yet"];
  return Date.now() - Date.parse(s.lastSync) < 3 * DAY ? ["active", "Active"] : ["quiet", "Quiet"];
};
function ago(iso) {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

function drawKpis() {
  const on = schools.filter((s) => !s.off);
  $("kSchools").textContent = on.length;
  $("kActive").textContent = on.filter((s) => s.activeDays7 > 0 || state(s)[0] === "active").length;
  $("kStudents").textContent = on.reduce((a, s) => a + s.students, 0).toLocaleString("en-IN");
  $("kMinutes").textContent = on.reduce((a, s) => a + s.minutes7, 0).toLocaleString("en-IN");
  $("kQuiet").textContent = on.filter((s) => state(s)[0] !== "active").length;
}

const CHEV =
  '<svg class="ow-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function schoolHtml(s) {
  const [k, label] = state(s);
  const langs = LANGS.map(
    ([code, name, en]) =>
      `<label class="ow-lang" title="${en}"><input type="checkbox" data-lang="${code}"${s.languages.includes(code) ? " checked" : ""} /> ${name}</label>`,
  ).join("");
  return `<details class="ow-school${s.off ? " is-off" : ""}" data-id="${s.id}"${opened.has(s.id) ? " open" : ""}>
    <summary class="ow-sum">
      <span class="ow-name"><b>${esc(s.name)}</b>${s.home ? `<a href="${esc(s.home)}" target="_blank" rel="noopener">${esc(s.home.replace(/^https:\/\//, ""))}</a>` : `<span class="ow-hint">No short name yet</span>`}</span>
      <span class="ow-stat"><b>${s.students}</b><span>students</span></span>
      <span class="ow-stat"><b>${s.minutes7}</b><span>min, 7 days</span></span>
      ${s.hosting === "online" ? `<span class="ow-stat"><b>Online</b><span>${s.activated ? "set up " + new Date(s.activated).toLocaleDateString("en-IN") : "not set up yet"}</span></span>` : `<span class="ow-stat"><b>${ago(s.lastSync)}</b><span>last sync</span></span>`}
      <span class="ow-stat"><b>${s.languages.length ? s.languages.map((l) => LANGS.find((x) => x[0] === l)[2]).join(", ") : "English"}</b><span>languages</span></span>
      <span class="ow-pill ${k}">${label}</span>
      ${CHEV}
    </summary>
    <div class="ow-body">
      <label>School name <input data-f="name" value="${esc(s.name)}" maxlength="80" /></label>
      <label>Short name <span class="ow-hint">${domain ? `gives the address short.${esc(domain)}` : "needs a domain on the cloud"}</span><input data-f="slug" value="${esc(s.slug || "")}" maxlength="30" /></label>
      <label>Plan <select data-f="plan">${["", "Lite", "Standard", "Trial"].map((p) => `<option${p === s.plan ? " selected" : ""} value="${p}">${p || "Not set"}</option>`).join("")}</select></label>
      <label class="ow-lang" title="MagicTeacher's Write with AI: teachers draft questions with Claude. Works only when the cloud has an Anthropic key."><input type="checkbox" data-ai${s.ai ? " checked" : ""} /> AI question writer (add-on)</label>
      <label>Valid until <input data-f="validUntil" type="date" value="${esc(s.validUntil)}" /></label>
      <label>Runs <select data-f="hosting">${[
        ["online", "Online, hosted by MagicTouch"],
        ["school", "On the school's own computer (offline)"],
      ]
        .map(([v, t]) => `<option value="${v}"${v === s.hosting ? " selected" : ""}>${t}</option>`)
        .join("")}</select></label>
      <label style="grid-column:1/-1">Note <input data-f="note" value="${esc(s.note)}" maxlength="300" placeholder="Contact person, phone, what was promised …" /></label>
      <div style="grid-column:1/-1"><label>Second languages <span class="ow-hint">English is always on. A language turned on here reaches the school at its next sync (within minutes when it is online).</span></label><div class="ow-langs">${langs}</div></div>
      <div class="ow-actions">
        <button class="ow-btn ow-primary" type="button" data-act="save">Save changes</button>
        ${
          s.hosting === "online"
            ? s.activated
              ? ""
              : `<button class="ow-btn" type="button" data-act="setup">${s.setupWaiting ? "New setup link" : "Make the setup link"}</button>`
            : `<button class="ow-btn" type="button" data-act="key">New school key</button>`
        }
        <button class="ow-btn ow-danger" type="button" data-act="off">${s.off ? "Turn the school on" : "Turn the school off"}</button>
        <span class="ow-hint">Id ${esc(s.id)} · added ${s.created ? new Date(s.created).toLocaleDateString("en-IN") : "?"}</span>
        <p class="ow-msg" role="status"></p>
      </div>
    </div>
  </details>`;
}

function drawList() {
  const q = $("owFind").value.trim().toLowerCase();
  const shown = schools.filter(
    (s) =>
      (!q || s.name.toLowerCase().includes(q) || (s.slug || "").includes(q)) &&
      (filter === "all" ||
        (filter === "off"
          ? s.off
          : !s.off && (filter === "active" ? state(s)[0] === "active" : state(s)[0] !== "active"))),
  );
  $("owList").innerHTML = shown.map(schoolHtml).join("");
  $("owEmpty").hidden = shown.length > 0;
  $("owEmpty").textContent = schools.length ? "No schools match." : "No schools yet. Add the first one.";
}

async function load() {
  const d = await api("/api/owner/schools");
  schools = d.schools;
  domain = d.domain || "";
  $("owDomain").textContent = domain
    ? `Schools get their own address on ${domain}.`
    : "Schools are reached at /s/<id>/ on this address.";
  drawKpis();
  drawList();
}

async function start() {
  try {
    const me = await api("/api/owner/me");
    $("owWho").textContent = me.username;
    $("owOut").hidden = false;
    $("owPwOpen").hidden = false;
    $("owSignin").hidden = true;
    $("owMain").hidden = false;
    await load();
  } catch {
    signedOut();
  }
}

$("owLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("owLoginMsg").textContent = "";
  try {
    const d = await api("/api/owner/login", { username: $("owUser").value.trim(), password: $("owPass").value });
    token = d.token;
    sessionStorage.setItem(TOKEN, token);
    $("owPass").value = "";
    start();
  } catch (err) {
    $("owLoginMsg").textContent = err.message;
  }
});
$("owOut").addEventListener("click", async () => {
  await api("/api/owner/logout", {}).catch(() => {});
  signedOut();
});

// change the owner password
$("owPwOpen").addEventListener("click", () => {
  $("owPw").hidden = false;
  $("owPwOld").focus();
});
$("owPwCancel").addEventListener("click", () => ($("owPw").hidden = true));
$("owPwForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("owPwMsg");
  msg.className = "ow-msg";
  if ($("owPwNew").value !== $("owPwNew2").value) {
    msg.textContent = "The two new passwords are not the same.";
    return;
  }
  try {
    const r = await api("/api/owner/password", { old: $("owPwOld").value, password: $("owPwNew").value });
    token = r.token;
    sessionStorage.setItem(TOKEN, token);
    $("owPwForm").reset();
    msg.className = "ow-msg ok";
    msg.textContent = "Saved. Use the new password from now on.";
  } catch (err) {
    msg.textContent = err.message;
  }
});

// add a school
$("owAddOpen").addEventListener("click", () => {
  $("owAdd").hidden = false;
  $("owAddName").focus();
});
$("owAddCancel").addEventListener("click", () => ($("owAdd").hidden = true));
function showKey(id, key) {
  $("owKeyId").textContent = id;
  $("owKeyVal").textContent = key;
  $("owKey").hidden = false;
  $("owKey").scrollIntoView({ behavior: "smooth", block: "center" });
}
let linkSchool = "";
function showLink(name, home, link) {
  linkSchool = name;
  $("owLinkHome").textContent = home;
  $("owLinkVal").textContent = link;
  $("owLink").hidden = false;
  $("owLink").scrollIntoView({ behavior: "smooth", block: "center" });
}
$("owLinkCopy").addEventListener("click", () => {
  const text =
    `Welcome to MagicTouch, ${linkSchool}!\n\n` +
    `1. Open this setup link once and make your school admin login:\n${$("owLinkVal").textContent}\n\n` +
    `2. After that, your school's address is:\n${$("owLinkHome").textContent}\n` +
    `Principal and office, teachers, students and parents all open it and pick their own sign-in. ` +
    `In the School view you add a login for every teacher and classroom wall.`;
  navigator.clipboard?.writeText(text).then(() => ($("owLinkCopy").textContent = "Copied"));
});
$("owLinkDone").addEventListener("click", () => {
  $("owLink").hidden = true;
  $("owLinkVal").textContent = "";
  $("owLinkCopy").textContent = "Copy the message";
});
$("owAddForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("owAddMsg").textContent = "";
  try {
    const name = $("owAddName").value.trim();
    const r = await api("/api/owner/schools", {
      name,
      slug: $("owAddSlug").value.trim(),
      hosting: $("owAddHosting").value,
    });
    $("owAddForm").reset();
    $("owAdd").hidden = true;
    await load();
    if (r.link) showLink(name, r.home, r.link);
    else showKey(r.id, r.key);
  } catch (err) {
    $("owAddMsg").textContent = err.message;
  }
});
$("owKeyCopy").addEventListener("click", () => {
  navigator.clipboard
    ?.writeText(`School id: ${$("owKeyId").textContent}\nSchool key: ${$("owKeyVal").textContent}`)
    .then(() => ($("owKeyCopy").textContent = "Copied"));
});
$("owKeyDone").addEventListener("click", () => {
  $("owKey").hidden = true;
  $("owKeyVal").textContent = "";
  $("owKeyCopy").textContent = "Copy both";
});

// find and filter
$("owFind").addEventListener("input", drawList);
document.querySelectorAll(".ow-filter button").forEach((b) =>
  b.addEventListener("click", () => {
    filter = b.dataset.f;
    document.querySelectorAll(".ow-filter button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    drawList();
  }),
);

// one school: save, new key, off/on
$("owList").addEventListener(
  "toggle",
  (e) => {
    const d = e.target.closest(".ow-school");
    if (d) d.open ? opened.add(d.dataset.id) : opened.delete(d.dataset.id);
  },
  true,
);
$("owList").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const box = b.closest(".ow-school");
  const id = box.dataset.id;
  const s = schools.find((x) => x.id === id);
  const msg = box.querySelector(".ow-msg");
  msg.className = "ow-msg";
  msg.textContent = "";
  try {
    if (b.dataset.act === "key") {
      if (
        !confirm(
          `Make a new key for ${s.name}? The old key stops working; the school must type the new one into School view → Online.`,
        )
      )
        return;
      const r = await api("/api/owner/school/key", { id });
      showKey(r.id, r.key);
      return;
    }
    if (b.dataset.act === "setup") {
      if (s.setupWaiting && !confirm(`Make a new setup link for ${s.name}? The link you sent before stops working.`))
        return;
      const r = await api("/api/owner/school/setup", { id });
      showLink(s.name, s.home, r.link);
      return;
    }
    const body = { id };
    if (b.dataset.act === "off") {
      if (
        !s.off &&
        !confirm(`Turn ${s.name} off? Its phones and sync stop until you turn it on again. Nothing is deleted.`)
      )
        return;
      body.off = !s.off;
    } else {
      for (const el of box.querySelectorAll("[data-f]")) body[el.dataset.f] = el.value;
      body.languages = [...box.querySelectorAll("[data-lang]:checked")].map((i) => i.dataset.lang);
      body.ai = !!box.querySelector("[data-ai]:checked");
    }
    const r = await api("/api/owner/school", body);
    schools = schools.map((x) => (x.id === id ? r.school : x));
    drawKpis();
    drawList();
    const nb = document.querySelector(`.ow-school[data-id="${id}"] .ow-msg`);
    if (nb) {
      nb.className = "ow-msg ok";
      nb.textContent = "Saved.";
    }
  } catch (err) {
    msg.textContent = err.message;
  }
});

start();
