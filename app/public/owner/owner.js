// The owner console (MagicTouch cloud, /owner/). Each person of the Maqsusi EduTech team signs in
// with their own login; the side menu shows only what their role may open (the server checks it
// again on every call): Products & prices (the one price list), Schools & licences, Team & roles.
//
// Schools & licences: every school:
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
let me = null; // { username, name, role, roleName, perms, lastLogin }
const RANK = { view: 1, own: 1, full: 2 };
const may = (area, need = "view") => !!me && (RANK[(me.perms || {})[area]] || 0) >= RANK[need];
const inr = (v) => "₹" + Number(v || 0).toLocaleString("en-IN");
const when = (iso) => {
  if (!iso) return "Never";
  const d = new Date(iso);
  const t = d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / DAY);
  if (days === 0) return `Today ${t}`;
  if (days === 1) return `Yesterday ${t}`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + ", " + t;
};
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
  me = null;
  sessionStorage.removeItem(TOKEN);
  $("owMain").hidden = true;
  $("owOut").hidden = true;
  $("owPwOpen").hidden = true;
  $("owWho").textContent = "";
  $("owSignin").hidden = false;
  $("owLogin").hidden = false;
  $("owInvite").hidden = true;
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
  const ro = !may("schools", "full");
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
    <${ro ? "fieldset disabled" : "div"} class="ow-body">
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
    </${ro ? "fieldset" : "div"}>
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

const PAGES = { products: loadProducts, schools: load, team: loadTeam };

async function go(p) {
  const allowed = [...document.querySelectorAll("#owNav a")].filter((a) => !a.hidden).map((a) => a.dataset.page);
  if (!allowed.includes(p)) p = allowed.includes("schools") ? "schools" : allowed[0];

  document.querySelectorAll(".ow-page").forEach((el) => (el.hidden = el.dataset.page !== p));
  document.querySelectorAll("#owNav a").forEach((a) => {
    a.classList.toggle("on", a.dataset.page === p);
    if (a.dataset.page === p) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  if (location.hash !== "#" + p) history.replaceState(null, "", "#" + p);
  await PAGES[p]();
}
addEventListener("hashchange", () => me && go(location.hash.slice(1)));

async function start() {
  try {
    me = await api("/api/owner/me");
  } catch {
    signedOut();
    return;
  }
  $("owWho").textContent = `${me.name} · ${me.roleName}`;
  $("owMeName").textContent = me.name;
  $("owMeRole").textContent = `${me.username} · ${me.roleName}`;
  $("owMeLast").textContent = me.lastLogin ? `Signed in ${when(me.lastLogin)}` : "";
  document.querySelectorAll("#owNav a").forEach((a) => (a.hidden = !may(a.dataset.area)));
  document.querySelectorAll("[data-need]").forEach((b) => (b.hidden = !may(b.dataset.need, "full")));
  $("owOut").hidden = false;
  $("owPwOpen").hidden = false;
  $("owSignin").hidden = true;
  $("owMain").hidden = false;
  go(location.hash.slice(1)).catch((e) => console.warn(e));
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

// ── products & prices ──
let products = [];
let prMeta = { types: [], per: [], gst: [] };
let prFilter = "all";
let prSel = null; // product id, or "new"
const PLURAL = { kit: "Hardware kits", software: "Software", addon: "Add-ons", service: "Services" };
const typeName = (t) => (prMeta.types.find((x) => x[0] === t) || [t, t])[1];
async function loadProducts() {
  const d = await api("/api/owner/products");
  products = d.products;
  prMeta = d;
  $("prType").innerHTML = d.types.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("");
  $("prPer").innerHTML = d.per.map((v) => `<option>${esc(v)}</option>`).join("");
  $("prGst").innerHTML = d.gst
    .map((g) => `<button type="button" role="radio" aria-checked="false" data-gst="${g}">${g}%</button>`)
    .join("");
  drawProducts();
}
function drawProducts() {
  const live = products.filter((p) => !p.retired);
  const tabs = [
    ["all", "All", live.length],
    ...prMeta.types.map(([t]) => [t, PLURAL[t], live.filter((p) => p.type === t).length]),
    ["retired", "Retired", products.length - live.length],
  ];
  $("prTabs").innerHTML = tabs
    .map(
      ([f, n, c]) =>
        `<button type="button" data-pf="${f}" aria-pressed="${f === prFilter}">${esc(n)} <small>${c}</small></button>`,
    )
    .join("");
  const shown = products.filter((p) =>
    prFilter === "all" ? !p.retired : prFilter === "retired" ? p.retired : !p.retired && p.type === prFilter,
  );
  $("prTable").querySelector("tbody").innerHTML =
    shown
      .map(
        (p) => `<tr data-id="${p.id}" tabindex="0" class="${p.id === prSel ? "sel" : ""}">
      <td><b>${esc(p.name)}</b><span class="ow-sub">${esc(p.desc)}</span></td>
      <td><span class="ow-chip t-${p.type}">${esc(typeName(p.type))}</span></td>
      <td>${esc(p.per)}</td>
      <td class="num">${p.price ? `<b>${inr(p.price)}</b>` : `<span class="ow-chip warn">Not set</span>`}</td>
      <td class="num">${p.gst}%</td>
      <td>${p.code ? esc(p.code) : `<span class="ow-hint">to confirm</span>`}</td>
      <td>${p.retired ? `<span class="ow-chip off">Retired</span>` : `<span class="ow-chip ok">On sale</span>`}</td>
    </tr>`,
      )
      .join("") || `<tr><td colspan="7" class="ow-empty">Nothing here.</td></tr>`;
}
function editProduct(id) {
  prSel = id;
  const p =
    id === "new"
      ? { name: "", desc: "", type: "software", per: "classroom / year", price: "", gst: 18, code: "", maxDiscount: 0 }
      : products.find((x) => x.id === id);
  if (!p) return;
  const ro = !may("products", "full");
  $("prEditTitle").textContent = id === "new" ? "Add a product" : p.name;
  $("prEditHint").hidden = true;
  $("prForm").hidden = false;
  $("prName").value = p.name;
  $("prDesc").value = p.desc || "";
  $("prType").value = p.type;
  $("prPer").value = p.per;
  $("prPrice").value = p.price === "" ? "" : p.price || "";
  $("prCode").value = p.code || "";
  $("prDisc").value = p.maxDiscount ?? 0;
  $("prGst")
    .querySelectorAll("button")
    .forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.gst) === p.gst)));
  $("prForm")
    .querySelectorAll("input,select,#prGst button")
    .forEach((el) => (el.disabled = ro));
  $("prRetire").hidden = ro || id === "new";
  $("prRetire").textContent = p.retired ? "Put back on sale" : "Retire";
  $("prMsg").textContent = "";
  $("prHist").innerHTML = (p.history || []).length
    ? `<span class="ow-label">Earlier prices</span><ul>${p.history
        .map(
          (h) =>
            `<li>${inr(h.price)} · GST ${h.gst}% <span class="ow-hint">until ${when(h.at)} · ${esc(h.by)}</span></li>`,
        )
        .join("")}</ul>`
    : "";
  drawProducts();
  $("prEdit").classList.add("open");
}
$("prClose").addEventListener("click", () => {
  $("prEdit").classList.remove("open");
  prSel = null;
  drawProducts();
});
$("prTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pf]");
  if (!b) return;
  prFilter = b.dataset.pf;
  drawProducts();
});
$("prTable").addEventListener("click", (e) => {
  const tr = e.target.closest("tr[data-id]");
  if (tr) editProduct(tr.dataset.id);
});
$("prTable").addEventListener("keydown", (e) => {
  const tr = e.target.closest("tr[data-id]");
  if (tr && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    editProduct(tr.dataset.id);
  }
});
$("prAdd").addEventListener("click", () => {
  editProduct("new");
  $("prName").focus();
});
$("prGst").addEventListener("click", (e) => {
  const b = e.target.closest("[data-gst]");
  if (b)
    $("prGst")
      .querySelectorAll("button")
      .forEach((x) => x.setAttribute("aria-checked", String(x === b)));
});
async function saveProduct(extra = {}) {
  const msg = $("prMsg");
  msg.className = "ow-msg";
  try {
    const g = $("prGst").querySelector('[aria-checked="true"]');
    const body = {
      ...(prSel !== "new" ? { id: prSel } : {}),
      name: $("prName").value,
      desc: $("prDesc").value,
      type: $("prType").value,
      per: $("prPer").value,
      price: $("prPrice").value || 0,
      gst: g ? Number(g.dataset.gst) : 18,
      code: $("prCode").value,
      maxDiscount: $("prDisc").value || 0,
      ...extra,
    };
    const r = await api("/api/owner/products", body);
    await loadProducts();
    editProduct(r.product.id);
    $("prMsg").className = "ow-msg ok";
    $("prMsg").textContent = "Saved.";
  } catch (err) {
    msg.textContent = err.message;
  }
}
$("prForm").addEventListener("submit", (e) => {
  e.preventDefault();
  saveProduct();
});
$("prRetire").addEventListener("click", () => {
  const p = products.find((x) => x.id === prSel);
  if (p) saveProduct({ retired: !p.retired });
});

// ── team & roles (owner only) ──
let team = [];
async function loadTeam() {
  const d = await api("/api/owner/team");
  team = d.team;
  const ownerRow = `<tr><td><b>${esc(me.name)}</b><span class="ow-sub">${esc(d.owner.username)}</span></td><td><span class="ow-chip r-owner">Owner</span></td><td></td><td>${when(d.owner.lastLogin)}</td><td></td></tr>`;
  $("tmTable").querySelector("tbody").innerHTML =
    ownerRow +
    team
      .map(
        (m) => `<tr data-u="${esc(m.username)}" class="${m.off ? "is-off" : ""}">
      <td><b>${esc(m.name)}</b><span class="ow-sub">${esc(m.username)}</span></td>
      <td><select data-role aria-label="Role of ${esc(m.name)}">${["sales", "accounts", "support"]
        .map((r) => `<option value="${r}"${r === m.role ? " selected" : ""}>${d.roles[r]}</option>`)
        .join("")}</select></td>
      <td>${esc(m.email) || ""}${m.email && m.phone ? "<br>" : ""}${esc(m.phone) || ""}${!m.email && !m.phone ? '<span class="ow-hint">—</span>' : ""}</td>
      <td>${m.off ? '<span class="ow-chip off">Turned off</span>' : m.waiting ? `<span class="ow-chip warn">Link sent, not used yet</span>` : when(m.lastLogin)}</td>
      <td><div class="ow-row-acts">
        <button class="ow-btn ow-small" type="button" data-tm="link"${m.off ? " disabled" : ""}>New sign-in link</button>
        <button class="ow-btn ow-small ow-danger" type="button" data-tm="off">${m.off ? "Turn on" : "Turn off"}</button>
      </div></td>
    </tr>`,
      )
      .join("");
  const cell = (v) =>
    v === "full"
      ? '<span class="ow-chip ok">Full</span>'
      : v === "view"
        ? '<span class="ow-chip">View</span>'
        : v === "own"
          ? '<span class="ow-chip own">Own only</span>'
          : '<span class="ow-hint">—</span>';
  const roles = ["owner", "sales", "accounts", "support"];
  $("tmPerm").innerHTML =
    `<thead><tr><th>Area</th>${roles.map((r) => `<th>${d.roles[r]}</th>`).join("")}</tr></thead><tbody>` +
    d.areas
      .map(([a, n]) => `<tr><td>${esc(n)}</td>${roles.map((r) => `<td>${cell(d.perms[r][a])}</td>`).join("")}</tr>`)
      .join("") +
    "</tbody>";
  $("tmLog").innerHTML =
    d.log
      .map((l) => `<li><span class="ow-hint">${when(l.at)}</span><span><b>${esc(l.by)}</b> ${esc(l.text)}</span></li>`)
      .join("") || '<li class="ow-hint">Nothing yet.</li>';
}
let tmLinkName = "";
function showTeamLink(name, link) {
  tmLinkName = name;
  $("tmLinkName").textContent = name;
  $("tmLinkVal").textContent = link;
  $("tmLink").hidden = false;
  $("tmLinkCopy").textContent = "Copy the message";
  $("tmLink").scrollIntoView({ behavior: "smooth", block: "center" });
}
$("tmAddOpen").addEventListener("click", () => {
  $("tmAdd").hidden = false;
  $("tmName").focus();
});
$("tmAddCancel").addEventListener("click", () => ($("tmAdd").hidden = true));
$("tmAddForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("tmAddMsg").textContent = "";
  try {
    const r = await api("/api/owner/team", {
      name: $("tmName").value,
      username: $("tmUser").value,
      role: $("tmRole").value,
      email: $("tmEmail").value,
      phone: $("tmPhone").value,
    });
    $("tmAddForm").reset();
    $("tmAdd").hidden = true;
    await loadTeam();
    showTeamLink(r.member.name, r.link);
  } catch (err) {
    $("tmAddMsg").textContent = err.message;
  }
});
$("tmLinkCopy").addEventListener("click", () => {
  const text =
    `Hello ${tmLinkName}, welcome to the MagicTouch team!\n\n` +
    `Open this link once to make your password for the MagicTouch owner console (it works for 7 days):\n${$("tmLinkVal").textContent}\n\n` +
    `After that, sign in at ${location.origin}/owner/ with your login name.`;
  navigator.clipboard?.writeText(text).then(() => ($("tmLinkCopy").textContent = "Copied"));
});
$("tmLinkDone").addEventListener("click", () => {
  $("tmLink").hidden = true;
  $("tmLinkVal").textContent = "";
});
$("tmTable").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-role]");
  if (!sel) return;
  const u = sel.closest("tr").dataset.u;
  try {
    await api("/api/owner/team/update", { username: u, role: sel.value });
  } catch (err) {
    alert(err.message);
  }
  loadTeam();
});
$("tmTable").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-tm]");
  if (!b) return;
  const m = team.find((x) => x.username === b.closest("tr").dataset.u);
  try {
    if (b.dataset.tm === "link") {
      if (!m.waiting && !confirm(`Make a new sign-in link for ${m.name}? Their present password stops working.`))
        return;
      const r = await api("/api/owner/team/link", { username: m.username });
      await loadTeam();
      showTeamLink(m.name, r.link);
    } else {
      if (!m.off && !confirm(`Turn off ${m.name}'s login? They are signed out at once. Nothing is deleted.`)) return;
      await api("/api/owner/team/update", { username: m.username, off: !m.off });
      await loadTeam();
    }
  } catch (err) {
    alert(err.message);
  }
});

// ── a team member's one-time link ──
const inviteCode = new URLSearchParams(location.search).get("invite");
async function openInvite() {
  $("owSignin").hidden = false;
  $("owLogin").hidden = true;
  $("owInvite").hidden = false;
  try {
    const i = await api("/api/owner/invite?code=" + encodeURIComponent(inviteCode));
    $("owInviteWho").textContent = `${i.name}, make your password for the owner console. Your role: ${i.roleName}.`;
    $("owInviteUser").value = i.username;
    $("owInvitePass").focus();
  } catch (err) {
    $("owInviteWho").textContent = err.message + " Ask the owner for a new one.";
    $("owInvite")
      .querySelectorAll("input,button")
      .forEach((el) => (el.disabled = true));
  }
}
$("owInvite").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("owInviteMsg").textContent = "";
  if ($("owInvitePass").value !== $("owInvitePass2").value) {
    $("owInviteMsg").textContent = "The two passwords are not the same.";
    return;
  }
  try {
    const d = await api("/api/owner/invite", { code: inviteCode, password: $("owInvitePass").value });
    token = d.token;
    sessionStorage.setItem(TOKEN, token);
    history.replaceState(null, "", "/owner/");
    $("owInvite").hidden = true;
    start();
  } catch (err) {
    $("owInviteMsg").textContent = err.message;
  }
});

if (inviteCode) openInvite();
else start();
