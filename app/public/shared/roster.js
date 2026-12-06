// Class lists for the student side of MagicTouch (MagicTutor, parent page): sections, students and
// parent consent. Pure functions only, shared by the server (server/api.js), the Classes page
// (teacher/classes.js) and the tests.
//
// Privacy (India's DPDP Act 2023): a student record holds only what the features need: name,
// roll number and section. Nothing about a child (practice, results) is kept until a parent's
// consent is recorded, and removing a student removes everything about them.
//
// Every record has a random id and an "updated" time, and every change is written to a change log,
// so the school server can later sync with the MagicTouch cloud copy without clashes.
import { LEVEL_KEYS } from "./levels.js";
import { BOARDS } from "./curriculum-schema.js";

export const ROSTER = {
  sectionsMax: 200,
  studentsPerSection: 80,
  nameMax: 60,
  sectionNameMax: 24,
  rollMax: 12,
  parentNameMax: 60,
  noteMax: 200,
  logKeep: 5000,
};

// Classes 6 to 12 use the student side first; earlier classes can be added later.
export const ROSTER_LEVELS = LEVEL_KEYS.filter((k) => /^class-([6-9]|10)$/.test(k) || /^inter-/.test(k));

export const CONSENT = {
  pending: "Waiting for a parent",
  given: "Parent agreed",
  refused: "Parent said no",
  withdrawn: "Parent withdrew",
};
export const CONSENT_METHODS = {
  paper: "Signed paper form",
  "in-person": "In person at school",
  phone: "Phone call",
  "parent-link": "Parent link",
};
export const RELATIONS = { mother: "Mother", father: "Father", guardian: "Guardian" };

// Class codes and parent codes avoid letters that look alike on a printed card (0/O, 1/I/L).
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CLASS_CODE_LEN = 6;
export const PARENT_CODE_LEN = 10;
const CODE_RE = (n) => new RegExp(`^[${CODE_ALPHABET}]{${n}}$`);

export function makeCode(n, randomBytes) {
  const bytes = randomBytes(n * 2);
  let out = "";
  for (let i = 0; out.length < n && i < bytes.length; i++) {
    const b = bytes[i];
    if (b < 248) out += CODE_ALPHABET[b % CODE_ALPHABET.length]; // 248 = 8 × 31: no bias
  }
  return out.length === n ? out : makeCode(n, randomBytes);
}
export const classCodeOk = (s) => CODE_RE(CLASS_CODE_LEN).test(String(s || ""));
export const parentCodeOk = (s) => CODE_RE(PARENT_CODE_LEN).test(normalCode(s));
/** "abcd-efgh 23" → "ABCDEFGH23": what a parent types, cleaned. */
export const normalCode = (s) =>
  String(s || "")
    .toUpperCase()
    .replace(/[\s-]/g, "");
/** "ABCDEFGH23" → "ABCDE-FGH23" for printing. */
export const showCode = (s) => (s && s.length > 6 ? `${s.slice(0, 5)}-${s.slice(5)}` : s || "");

export function makeId(prefix, randomBytes) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  return prefix + Array.from(randomBytes(12), (b) => A[b & 63]).join("");
}
export const ID_RE = /^(sec|stu)_[A-Za-z0-9_-]{12}$/;

const CONTROL = /[^\x20-￿]/g;
/** Trims, removes control characters and angle brackets, squeezes spaces. */
export const cleanText = (v, max) =>
  String(v ?? "")
    .replace(CONTROL, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export function sectionProblems(s) {
  const p = [];
  if (!s || typeof s !== "object") return ["send a section"];
  if (!cleanText(s.name, ROSTER.sectionNameMax)) p.push("give the section a name, for example 10-A");
  if (!BOARDS[s.board]) p.push("choose the board");
  if (!ROSTER_LEVELS.includes(s.level)) p.push("choose a class from 6 to 12");
  if (s.wall !== undefined && s.wall !== null && !Number.isInteger(s.wall)) p.push("unknown wall");
  return p;
}

export function studentProblems(s) {
  const p = [];
  if (!s || typeof s !== "object") return ["send a student"];
  if (!/\p{L}/u.test(cleanText(s.name, ROSTER.nameMax))) p.push("type the student's name");
  if (String(s.name || "").length > ROSTER.nameMax) p.push(`keep the name under ${ROSTER.nameMax} letters`);
  const roll = cleanText(s.roll, ROSTER.rollMax);
  if (s.roll !== undefined && s.roll !== "" && !/^[A-Za-z0-9/-]+$/.test(roll))
    p.push("use letters, numbers, / or - for the roll number");
  return p;
}

export function consentProblems(c) {
  const p = [];
  if (!c || typeof c !== "object") return ["send the parent's answer"];
  if (!CONSENT[c.status] || c.status === "pending") p.push("choose agreed, said no or withdrew");
  if (c.status === "given" || c.status === "refused") {
    if (!cleanText(c.by, ROSTER.parentNameMax)) p.push("type the parent's name");
    if (!RELATIONS[c.relation]) p.push("choose mother, father or guardian");
    if (!CONSENT_METHODS[c.method]) p.push("choose how the parent answered");
  }
  return p;
}

/**
 * A pasted class list, one student a line: "12, Aarav Sharma", "12 Aarav Sharma", "Aarav Sharma, 12",
 * "Aarav Sharma" (or tab-separated, as copied from a spreadsheet). → { students: [{ roll, name }], skipped: [line] }
 */
export function parseClassList(text) {
  const students = [];
  const skipped = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(roll|s\.?\s?no|sl\.?\s?no|name)\b/i.test(line)) continue; // a heading row
    const parts = line
      .split(/\t|,|;/)
      .map((x) => x.trim())
      .filter(Boolean);
    let roll = "";
    let name = "";
    if (parts.length >= 2) {
      const num = parts.findIndex((x) => /^[A-Za-z]?\d+[A-Za-z0-9/-]*$/.test(x));
      if (num >= 0) {
        roll = parts[num];
        name = parts.filter((_, i) => i !== num).join(" ");
      } else name = parts.join(" ");
    } else {
      const m = /^(\d+[A-Za-z0-9/-]*)[.)\s]+(.+)$/.exec(line);
      if (m) [, roll, name] = m;
      else name = line;
    }
    const s = { roll: cleanText(roll, ROSTER.rollMax), name: cleanText(name, ROSTER.nameMax) };
    if (studentProblems(s).length || /\d/.test(s.name)) skipped.push(raw);
    else students.push(s);
  }
  return { students, skipped };
}

/** Students in roll order (numbers by value), then by name. */
export function byRoll(a, b) {
  const na = parseInt(a.roll, 10),
    nb = parseInt(b.roll, 10);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  if (Number.isNaN(na) !== Number.isNaN(nb)) return Number.isNaN(na) ? 1 : -1;
  return String(a.roll).localeCompare(String(b.roll)) || a.name.localeCompare(b.name);
}

/** Can this student's practice and results be kept? Only once a parent has agreed. */
export const mayKeepData = (student) => !!student && student.consent && student.consent.status === "given";

/** Counts for a section's header: { total, given, pending, refused, withdrawn }. */
export function consentCounts(students) {
  const out = { total: students.length, given: 0, pending: 0, refused: 0, withdrawn: 0 };
  for (const s of students) out[(s.consent && s.consent.status) || "pending"]++;
  return out;
}
