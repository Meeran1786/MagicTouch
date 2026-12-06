// MagicTeacher: Classes and students. Sections (with a class code), the class list (typed or pasted),
// each parent's consent with its history, and printed parent letters with a one-time parent code.
// Server: /api/roster… (server/roster-api.js); rules: shared/roster.js.
import { levelLabel } from "/shared/levels.js";
import { BOARDS } from "/shared/curriculum-schema.js";
import {
  ROSTER_LEVELS,
  CONSENT,
  CONSENT_METHODS,
  RELATIONS,
  parseClassList,
  studentProblems,
  consentProblems,
  consentCounts,
  showCode,
} from "/shared/roster.js";
import { mountClasswork } from "./classwork-ui.js";

const TOKEN_KEY = "wallAuthToken";
const BOARD_SHORT = { cbse: "CBSE", "bse-tg": "Telangana SSC", "bse-ap": "Andhra Pradesh SSC" };
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const classLabel = (board, l) =>
  (board === "cbse" ? { "inter-1": "Class 11", "inter-2": "Class 12" }[l] : null) || levelLabel(l);
const when = (iso) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";

let me = null;
let schoolName = "";
let teams = []; // the school's four teams, also the students' houses
let roster = { sections: [], walls: [], school: false };
let current = null; // the chosen section
let students = [];
let editingSection = null;
let editingStudent = null;
let removing = null;
let consentFor = null;
const selected = new Set();
let work = null; // Homework, Class report and Test marks (classwork-ui.js)

async function api(path, body) {
  const token = localStorage.getItem(TOKEN_KEY);
  const r = await fetch(path, {
    cache: "no-cache",
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "The wall server did not answer.");
  return data;
}
function say(id, text, bad = false) {
  const el = $(id);
  el.textContent = text;
  el.classList.toggle("bad", bad);
}

// ── sections ──
async function loadRoster(pick) {
  roster = await api("/api/roster");
  drawSections();
  const id = pick || (current && current.id);
  const found = roster.sections.find((s) => s.id === id) || (roster.sections.length === 1 ? roster.sections[0] : null);
  if (found) await openSection(found.id);
  else showSection(null);
}
function drawSections() {
  $("clNoSections").classList.toggle("hidden", roster.sections.length > 0);
  $("clSections").innerHTML = roster.sections
    .map(
      (
        s,
      ) => `<li><button type="button" class="cl-sec${current && current.id === s.id ? " on" : ""}" data-id="${esc(s.id)}">
        <strong>${esc(s.name)}</strong>
        <span>${esc(classLabel(s.board, s.level))} · ${esc(BOARD_SHORT[s.board] || s.board)}</span>
        <span class="cl-sec-n">${s.students} ${s.students === 1 ? "student" : "students"}${roster.school ? " · " + esc(wallName(s.wall)) : ""}</span>
      </button></li>`,
    )
    .join("");
}
const wallName = (id) => {
  const w = roster.walls.find((x) => x.id === id);
  return w ? w.label || w.username : "no wall";
};
function fillSectionForm(s) {
  editingSection = s ? s.id : null;
  $("clSecFormTitle").textContent = s ? `Edit ${s.name}` : "Add a section";
  $("clSecSave").textContent = s ? "Save section" : "Add section";
  $("clSecCancel").classList.toggle("hidden", !s);
  $("clSecName").value = s ? s.name : "";
  $("clSecBoard").value = s ? s.board : $("clSecBoard").value || "cbse";
  $("clSecLevel").value = s ? s.level : $("clSecLevel").value || "class-10";
  if (roster.school) $("clSecWall").value = s && s.wall ? String(s.wall) : "";
  say("clSecMsg", "");
}
async function saveSection(e) {
  e.preventDefault();
  const section = {
    name: $("clSecName").value,
    board: $("clSecBoard").value,
    level: $("clSecLevel").value,
  };
  if (editingSection) section.id = editingSection;
  if (roster.school) section.wall = $("clSecWall").value ? Number($("clSecWall").value) : null;
  try {
    const { section: saved } = await api("/api/roster/sections", { section });
    fillSectionForm(null);
    say("clSecMsg", `Saved ${saved.name}.`);
    await loadRoster(saved.id);
  } catch (err) {
    say("clSecMsg", err.message, true);
  }
}

// ── one section ──
function showSection(s) {
  current = s;
  $("clPick").classList.toggle("hidden", !!s);
  $("clSection").classList.toggle("hidden", !s);
  drawSections();
  if (!s) return;
  $("clSecHead").textContent = `${s.name} · ${classLabel(s.board, s.level)}`;
  $("clSecSub").textContent = `${BOARDS[s.board] || s.board}` + (roster.school ? ` · Wall: ${wallName(s.wall)}` : "");
  $("clCode").textContent = s.code;
  $("clDelSec").classList.toggle("hidden", !roster.school);
}
async function openSection(id) {
  const data = await api(`/api/roster/students?section=${encodeURIComponent(id)}`);
  students = data.students;
  selected.clear();
  editingStudent = removing = null;
  showSection(data.section);
  drawStudents();
  if (!work) work = mountClasswork(api);
  work.show(current, students).catch(() => {});
}
function drawStudents() {
  const c = consentCounts(students);
  $("clCounts").innerHTML = c.total
    ? [
        `<span class="cl-pill">${c.total} students</span>`,
        `<span class="cl-pill given">${c.given} agreed</span>`,
        `<span class="cl-pill pending">${c.pending} waiting</span>`,
        c.refused ? `<span class="cl-pill refused">${c.refused} said no</span>` : "",
        c.withdrawn ? `<span class="cl-pill withdrawn">${c.withdrawn} withdrew</span>` : "",
      ].join("")
    : "";
  $("clNoStudents").classList.toggle("hidden", students.length > 0);
  $("clRows").innerHTML = students.map(rowHtml).join("");
  $("clAll").checked = students.length > 0 && students.every((s) => selected.has(s.id));
  $("clLetters").disabled = selected.size === 0;
  $("clCards").disabled = ![...selected].some((id) => {
    const s = students.find((x) => x.id === id);
    return s && s.consent && s.consent.status === "given";
  });
  $("clLetters").textContent = selected.size ? `Print parent letters (${selected.size})` : "Print parent letters";
}
function rowHtml(s) {
  const status = (s.consent && s.consent.status) || "pending";
  const sel = `<td class="cl-c-sel"><input type="checkbox" class="cl-pick" data-id="${esc(s.id)}" aria-label="Select ${esc(s.name)}"${selected.has(s.id) ? " checked" : ""} /></td>`;
  if (editingStudent === s.id)
    return `<tr class="editing" data-id="${esc(s.id)}">${sel}
      <td><input type="text" class="cl-e-roll" maxlength="12" value="${esc(s.roll)}" aria-label="Roll number" /></td>
      <td><input type="text" class="cl-e-name" maxlength="60" value="${esc(s.name)}" aria-label="Name" />${
        status === "given"
          ? `<input type="text" class="cl-e-note" maxlength="200" value="${esc(s.note)}" placeholder="Note for the parent page (optional)" aria-label="Note for the parent page" />`
          : ""
      }${
        teams.length
          ? `<select class="cl-e-house" aria-label="House"><option value="">No house</option>${teams
              .map(
                (t, i) =>
                  `<option value="${i}"${s.house === i ? " selected" : ""}>${esc(t.mascot)} ${esc(t.name)}</option>`,
              )
              .join("")}</select>`
          : ""
      }</td>
      <td>${consentChip(s)}</td>
      <td class="cl-c-act"><button type="button" class="btn btn-primary cl-small" data-act="save">Save</button>
        <button type="button" class="btn btn-line cl-small" data-act="cancel">Cancel</button></td></tr>`;
  const sure = removing === s.id;
  return `<tr data-id="${esc(s.id)}" class="${status}">${sel}
    <td class="cl-c-roll">${esc(s.roll)}</td>
    <td>${esc(s.name)}${s.parentCode ? ` <small class="cl-letter" title="Parent letter printed ${esc(when(s.parentCodeAt))}">letter sent</small>` : ""}${s.pin ? ` <small class="cl-letter" title="Sign-in card printed ${esc(when(s.pinAt))}">card</small>` : ""}${houseChip(s)}${s.note ? `<small class="cl-note">${esc(s.note)}</small>` : ""}</td>
    <td>${consentChip(s)}</td>
    <td class="cl-c-act">
      <button type="button" class="btn btn-line cl-small" data-act="consent">Consent</button>
      <button type="button" class="btn btn-line cl-small" data-act="edit">Edit</button>
      <button type="button" class="btn ${sure ? "btn-danger" : "btn-line"} cl-small" data-act="${sure ? "remove-sure" : "remove"}">${sure ? "Remove for good" : "Remove"}</button>
    </td></tr>`;
}
function houseChip(s) {
  const t = s.house !== null && s.house !== undefined && teams[s.house];
  return t ? ` <small class="cl-house" title="House">${esc(t.mascot)} ${esc(t.name)}</small>` : "";
}
async function splitHouses() {
  const done = students.filter((s) => s.house !== null && s.house !== undefined).length;
  const b = $("clHouses");
  if (done && !b.dataset.sure) {
    b.dataset.sure = "1";
    b.textContent = `${done} have a house: split again?`;
    return;
  }
  delete b.dataset.sure;
  b.textContent = "Split into houses";
  try {
    await api("/api/roster/houses", { section: current.id });
    say("clAddMsg", `Split into ${teams.map((t) => t.name).join(", ")}.`);
    await refresh();
  } catch (err) {
    say("clAddMsg", err.message, true);
  }
}
function consentChip(s) {
  const c = s.consent || { status: "pending" };
  const detail = c.status === "pending" ? "" : ` <small>${esc(c.by ? c.by + ", " : "")}${esc(when(c.at))}</small>`;
  return `<span class="cl-chip ${esc(c.status)}">${esc(CONSENT[c.status] || c.status)}</span>${detail}`;
}

async function addOne(e) {
  e.preventDefault();
  const s = { roll: $("clRoll").value.trim(), name: $("clName").value.trim() };
  const problems = studentProblems(s);
  if (problems.length) return say("clAddMsg", problems.join("; "), true);
  try {
    await api("/api/roster/students", { section: current.id, students: [s] });
    $("clRoll").value = $("clName").value = "";
    say("clAddMsg", `Added ${s.name}.`);
    await refresh();
    $("clRoll").focus();
  } catch (err) {
    say("clAddMsg", err.message, true);
  }
}
function pastePreview() {
  const { students: list, skipped } = parseClassList($("clPasteText").value);
  $("clPasteSave").disabled = !list.length;
  $("clPasteInfo").textContent = list.length
    ? `${list.length} students found` + (skipped.length ? `. Not understood: ${skipped.slice(0, 3).join(" | ")}` : ".")
    : skipped.length
      ? "No names found yet."
      : "";
}
async function addPasted() {
  const { students: list } = parseClassList($("clPasteText").value);
  if (!list.length) return;
  try {
    await api("/api/roster/students", { section: current.id, students: list });
    $("clPasteText").value = "";
    pastePreview();
    $("clPaste").open = false;
    say("clAddMsg", `Added ${list.length} students.`);
    await refresh();
  } catch (err) {
    say("clAddMsg", err.message, true);
  }
}
async function refresh() {
  await loadRoster(current.id);
}

async function rowAction(e) {
  const pick = e.target.closest(".cl-pick");
  if (pick) {
    if (pick.checked) selected.add(pick.dataset.id);
    else selected.delete(pick.dataset.id);
    return drawStudents();
  }
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const tr = btn.closest("tr");
  const s = students.find((x) => x.id === tr.dataset.id);
  const act = btn.dataset.act;
  if (act === "edit") editingStudent = s.id;
  else if (act === "cancel") editingStudent = null;
  else if (act === "remove") removing = s.id;
  else if (act === "consent") return openConsent(s);
  else if (act === "save") {
    const patch = { id: s.id, roll: tr.querySelector(".cl-e-roll").value, name: tr.querySelector(".cl-e-name").value };
    const note = tr.querySelector(".cl-e-note");
    if (note) patch.note = note.value;
    const house = tr.querySelector(".cl-e-house");
    if (house) patch.house = house.value === "" ? null : Number(house.value);
    try {
      await api("/api/roster/students", { section: current.id, students: [patch] });
      editingStudent = null;
      return refresh();
    } catch (err) {
      return say("clAddMsg", err.message, true);
    }
  } else if (act === "remove-sure") {
    try {
      await api("/api/roster/students/delete", { id: s.id });
      selected.delete(s.id);
      removing = null;
      say("clAddMsg", `Removed ${s.name} and everything kept about them.`);
      return refresh();
    } catch (err) {
      return say("clAddMsg", err.message, true);
    }
  }
  if (act !== "remove") removing = null;
  drawStudents();
}

// ── consent ──
async function openConsent(s) {
  consentFor = s;
  $("clConsentWho").textContent = `${s.name}${s.roll ? ", roll " + s.roll : ""} · ${current.name}`;
  const c = s.consent || { status: "pending" };
  $("clConsentStatus")
    .querySelectorAll("input")
    .forEach((r) => (r.checked = r.value === c.status));
  $("clBy").value = c.by || "";
  $("clRelation").value = c.relation || "mother";
  $("clMethod").value = c.method || "paper";
  $("clNote").value = "";
  say("clConsentMsg", "");
  toggleParentFields();
  $("clHistory").innerHTML = "<li>Loading…</li>";
  $("clConsent").showModal();
  try {
    const { history } = await api(`/api/roster/consent?student=${encodeURIComponent(s.id)}`);
    $("clHistory").innerHTML = history.length
      ? history
          .slice()
          .reverse()
          .map(
            (h) =>
              `<li><strong>${esc(CONSENT[h.status])}</strong> · ${esc(when(h.at))}${h.by ? ` · ${esc(h.by)} (${esc(RELATIONS[h.relation] || "")})` : ""}${h.method ? ` · ${esc(CONSENT_METHODS[h.method])}` : ""} · recorded by ${esc(h.recordedBy)}${h.note ? `<br><small>${esc(h.note)}</small>` : ""}</li>`,
          )
          .join("")
      : "<li>No answer recorded yet.</li>";
  } catch (err) {
    $("clHistory").innerHTML = `<li class="bad">${esc(err.message)}</li>`;
  }
}
function toggleParentFields() {
  const v = ($("clConsentStatus").querySelector("input:checked") || {}).value;
  $("clConsentForm").classList.toggle("no-parent", v === "withdrawn");
}
async function saveConsent(e) {
  if (e.submitter && e.submitter.value === "cancel") return;
  e.preventDefault();
  const consent = {
    status: ($("clConsentStatus").querySelector("input:checked") || {}).value,
    by: $("clBy").value,
    relation: $("clRelation").value,
    method: $("clMethod").value,
    note: $("clNote").value,
  };
  const problems = consentProblems(consent);
  if (problems.length) return say("clConsentMsg", problems.join("; "), true);
  try {
    await api("/api/roster/consent", { student: consentFor.id, consent });
    $("clConsent").close();
    await refresh();
  } catch (err) {
    say("clConsentMsg", err.message, true);
  }
}

// ── parent letters ──
async function printLetters() {
  const list = students.filter((s) => selected.has(s.id));
  if (!list.length) return;
  const again = list.filter((s) => s.parentCode).length;
  if (again && !$("clLetters").dataset.sure) {
    $("clLetters").dataset.sure = "1";
    $("clLetters").textContent = `New codes for ${again} already sent: print anyway`;
    $("clLetters").classList.add("btn-danger");
    return;
  }
  delete $("clLetters").dataset.sure;
  $("clLetters").classList.remove("btn-danger");
  try {
    const { codes } = await api("/api/roster/parent-codes", { students: list.map((s) => s.id) });
    $("clPrint").innerHTML = list.map((s) => letterHtml(s, codes[s.id])).join("");
    document.body.classList.add("cl-printing");
    window.print();
    document.body.classList.remove("cl-printing");
    $("clPrint").innerHTML = ""; // the codes are not kept on screen
    await refresh();
  } catch (err) {
    say("clAddMsg", err.message, true);
  }
}
// ── MagicTutor sign-in cards: only for students whose parent agreed; 8 to an A4 page ──
async function printCards() {
  const list = students.filter((s) => selected.has(s.id) && s.consent && s.consent.status === "given");
  if (!list.length) return;
  try {
    const { pins } = await api("/api/roster/pins", { students: list.map((s) => s.id) });
    const url = location.origin + "/tutor/";
    $("clPrint").innerHTML = `<div class="cl-cards">${list.map((s) => cardHtml(s, pins[s.id], url)).join("")}</div>`;
    document.body.classList.add("cl-printing");
    window.print();
    document.body.classList.remove("cl-printing");
    $("clPrint").innerHTML = "";
    const skipped = [...selected].length - list.length;
    say("clAddMsg", `Printed ${list.length} cards.` + (skipped ? ` ${skipped} skipped: no parent consent yet.` : ""));
    await refresh();
  } catch (err) {
    say("clAddMsg", err.message, true);
  }
}
function cardHtml(s, pin, url) {
  return `<article class="cl-card">
    <header><strong>MagicTutor</strong><span>${esc(schoolName || "")}</span></header>
    <p class="cl-card-name">${esc(s.name)}</p>
    <p class="cl-card-class">${esc(classLabel(current.board, current.level))} · ${esc(current.name)}${s.roll ? " · roll " + esc(s.roll) : ""}</p>
    <dl><dt>At school</dt><dd>${esc(url)}</dd>${roster.home ? `<dt>At home</dt><dd>${esc(roster.home.tutor)}</dd>` : ""}<dt>Class code</dt><dd class="cl-mono">${esc(current.code)}</dd><dt>Your PIN</dt><dd class="cl-mono">${esc(pin)}</dd></dl>
    <footer>Keep your PIN secret. A new card makes the old PIN stop working.</footer>
  </article>`;
}

function letterHtml(s, code) {
  const cls = `${classLabel(current.board, current.level)}, section ${current.name}`;
  return `<article class="cl-letter-page">
    <header><strong>${esc(schoolName || "Our school")}</strong><span>MagicTouch learning at home</span></header>
    <p>Dear parent or guardian of <strong>${esc(s.name)}</strong>${s.roll ? ` (roll ${esc(s.roll)})` : ""}, ${esc(cls)},</p>
    <p>Our school uses MagicTouch in class. With your permission, your child can also practise the chapters taught in class
      on a phone or the school computers, and you can see their progress on a parent page.</p>
    <h3>What is kept</h3>
    <ul>
      <li>Your child's name, roll number, class and section.</li>
      <li>Their practice: which questions they answered, right or wrong, and their level in each chapter.</li>
      <li>Marks of tests set by the school in MagicTouch, and short notes from the teacher.</li>
    </ul>
    <h3>What is never done</h3>
    <ul>
      <li>No photos of your child, no advertising, and nothing is sold or shared with anyone outside the school and MagicTouch.</li>
      <li>Other parents never see your child's work.</li>
    </ul>
    <p>You can change your mind at any time. Tell the class teacher, and your child's practice stops being kept. You can also
      ask the school to remove everything kept about your child.</p>
    <div class="cl-letter-code"><span>Your parent code</span><strong>${esc(showCode(code))}</strong>
      <small>Keep this safe. Open <b>${esc(roster.home ? roster.home.parent : location.origin + "/parent/")}</b> and type this code to answer this letter
        online and see your child's progress. A new letter makes the old code stop working.</small></div>
    <div class="cl-letter-form">
      <p><strong>Please tick one, sign and return this part to the class teacher.</strong></p>
      <p>☐ I agree that MagicTouch keeps my child's practice and shows me their progress.</p>
      <p>☐ I do not agree.</p>
      <p class="cl-lines"><span>Parent's name</span><span>Relation to child</span></p>
      <p class="cl-lines"><span>Signature</span><span>Date</span></p>
      <p class="cl-letter-child">${esc(s.name)} · ${esc(cls)}</p>
    </div>
    <footer>MagicTouch © ${new Date().getFullYear()} Maqsusi EduTech</footer>
  </article>`;
}

async function start() {
  if (!localStorage.getItem(TOKEN_KEY)) return $("clSignin").classList.remove("hidden");
  try {
    const [m, lic, set] = await Promise.all([api("/api/auth/me"), api("/api/licence"), api("/api/school/settings")]);
    me = m;
    teams = set.teams || [];
    schoolName = lic.school && !lic.demo ? lic.school : "";
  } catch {
    return $("clSignin").classList.remove("hidden");
  }
  $("clWall").textContent = (me.role === "school" ? "School: " : "Wall: ") + (me.label || me.username);
  $("clBody").classList.remove("hidden");

  $("clSecBoard").innerHTML = Object.keys(BOARDS)
    .map((b) => `<option value="${b}">${esc(BOARD_SHORT[b] || b)}</option>`)
    .join("");
  $("clSecLevel").innerHTML = ROSTER_LEVELS.map((l) => `<option value="${l}">${esc(levelLabel(l))}</option>`).join("");
  $("clConsentStatus").insertAdjacentHTML(
    "beforeend",
    ["given", "refused", "withdrawn"]
      .map(
        (k) =>
          `<label class="cl-radio ${k}"><input type="radio" name="clStatus" value="${k}" /> ${esc(CONSENT[k])}</label>`,
      )
      .join(""),
  );
  $("clRelation").innerHTML = Object.entries(RELATIONS)
    .map(([k, v]) => `<option value="${k}">${esc(v)}</option>`)
    .join("");
  $("clMethod").innerHTML = Object.entries(CONSENT_METHODS)
    .map(([k, v]) => `<option value="${k}">${esc(v)}</option>`)
    .join("");

  await loadRoster();
  if (roster.school) {
    $("clSecWallWrap").classList.remove("hidden");
    $("clSecWall").innerHTML =
      `<option value="">No wall yet</option>` +
      roster.walls.map((w) => `<option value="${w.id}">${esc(w.label || w.username)}</option>`).join("");
  }
  fillSectionForm(null);

  $("clSections").addEventListener("click", (e) => {
    const b = e.target.closest(".cl-sec");
    if (b) openSection(b.dataset.id).catch((err) => say("clSecMsg", err.message, true));
  });
  $("clSecForm").addEventListener("submit", saveSection);
  $("clSecCancel").addEventListener("click", () => fillSectionForm(null));
  $("clEditSec").addEventListener("click", () => {
    fillSectionForm(current);
    $("clSecName").focus();
  });
  $("clDelSec").addEventListener("click", async () => {
    try {
      await api("/api/roster/sections/delete", { id: current.id });
      current = null;
      await loadRoster();
    } catch (err) {
      say("clAddMsg", err.message, true);
    }
  });
  $("clNewCode").addEventListener("click", async () => {
    const { section } = await api("/api/roster/sections/code", { id: current.id });
    $("clCode").textContent = section.code;
  });
  $("clOneForm").addEventListener("submit", addOne);
  $("clPasteText").addEventListener("input", pastePreview);
  $("clPasteSave").addEventListener("click", addPasted);
  $("clRows").addEventListener("click", rowAction);
  $("clAll").addEventListener("change", () => {
    students.forEach((s) => ($("clAll").checked ? selected.add(s.id) : selected.delete(s.id)));
    drawStudents();
  });
  $("clSelPending").addEventListener("click", () => {
    selected.clear();
    students.filter((s) => !s.consent || s.consent.status === "pending").forEach((s) => selected.add(s.id));
    drawStudents();
  });
  $("clLetters").addEventListener("click", printLetters);
  $("clCards").addEventListener("click", printCards);
  $("clHouses").addEventListener("click", splitHouses);
  $("clConsentForm").addEventListener("submit", saveConsent);
  $("clConsentStatus").addEventListener("change", toggleParentFields);
}

start();
