// Class lists for the student side (MagicTutor, the parent page): sections, students and parent
// consent. Mounted by server/api.js. Rules, checks and the class-list parser are in
// public/shared/roster.js.
//
// Who may do what:
//   school login - every section: add, rename, link to a wall, remove an empty one.
//   wall login   - the sections linked to its own wall: add one for itself, add, edit and remove
//                  students, record a parent's answer, make parent codes.
// Practice and results are kept only for students whose parent has agreed (phase 2 onwards).
import crypto from "node:crypto";
import { makePin, PIN_LEN } from "../public/shared/tutor.js";
import {
  ROSTER,
  CLASS_CODE_LEN,
  PARENT_CODE_LEN,
  ID_RE,
  makeCode,
  makeId,
  cleanText,
  sectionProblems,
  studentProblems,
  consentProblems,
  byRoll,
} from "../public/shared/roster.js";

// A PIN is only 4 digits, so the real guard is the wrong-PIN limit; the salted hash keeps it off disk.
export function pinHash(pin, salt = crypto.randomBytes(16).toString("hex")) {
  return { pinHash: crypto.scryptSync(String(pin), salt, 32).toString("hex"), pinSalt: salt };
}
export function pinMatches(pin, st) {
  if (!st.pinHash || !st.pinSalt) return false;
  const a = Buffer.from(pinHash(pin, st.pinSalt).pinHash, "hex");
  const b = Buffer.from(st.pinHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const CONSENT_LOG_KEEP = 20;

export function rosterRoutes({ store, now, ok, err }) {
  const isSchool = (u) => u && u.role === "school";
  const mayUse = (user, section) => !!section && (isSchool(user) || section.wall === user.id);
  const iso = () => new Date(now()).toISOString();

  const pubStudent = (s) => ({
    id: s.id,
    section: s.section,
    name: s.name,
    roll: s.roll || "",
    consent: s.consent || { status: "pending" },
    parentCode: !!s.parentCodeHash,
    parentCodeAt: s.parentCodeAt || null,
    pin: !!s.pinHash,
    pinAt: s.pinAt || null,
    created: s.created,
    updated: s.updated,
  });
  const pubSection = (s, students) => ({ ...s, students: students.filter((x) => x.section === s.id).length });

  async function uniqueClassCode(sections) {
    const used = new Set(sections.map((s) => s.code));
    for (;;) {
      const c = makeCode(CLASS_CODE_LEN, crypto.randomBytes);
      if (!used.has(c)) return c;
    }
  }
  async function sectionFor(user, id) {
    if (!ID_RE.test(String(id || "")) || !String(id).startsWith("sec_")) return { e: err(404, "No such section.") };
    const s = await store.getSection(id);
    if (!s) return { e: err(404, "No such section.") };
    if (!mayUse(user, s)) return { e: err(403, "This section belongs to another classroom.") };
    return { s };
  }
  async function studentFor(user, id) {
    if (!ID_RE.test(String(id || "")) || !String(id).startsWith("stu_")) return { e: err(404, "No such student.") };
    const st = await store.getStudent(id);
    if (!st) return { e: err(404, "No such student.") };
    const sec = await store.getSection(st.section);
    if (!mayUse(user, sec)) return { e: err(403, "This student is in another classroom.") };
    return { st, sec };
  }

  return {
    // → { sections: [section + student count], walls: [{ id, label, username }] (school only), me, school }
    "GET /api/roster": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      const r = await store.getRoster();
      const sections = r.sections
        .filter((s) => mayUse(user, s))
        .map((s) => pubSection(s, r.students))
        .sort((a, b) => a.level.localeCompare(b.level, "en", { numeric: true }) || a.name.localeCompare(b.name));
      const walls = isSchool(user)
        ? (await store.listUsers()).map((u) => ({ id: u.id, username: u.username, label: u.label || "" }))
        : [];
      return ok({ sections, walls, me: user.id, school: isSchool(user) });
    },

    // POST { section: { id?, name, board, level, wall? } } adds a section, or changes the one with that id.
    // A wall login's new section is always its own.
    "POST /api/roster/sections": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const b = (body && body.section) || {};
      const problems = sectionProblems(b);
      if (problems.length) return err(400, "Section: " + problems.join("; "));
      const r = await store.getRoster();
      let wall = isSchool(user) ? (b.wall ?? null) : user.id;
      if (wall !== null && !(await store.listUsers()).some((u) => u.id === wall)) return err(400, "Unknown wall.");
      const name = cleanText(b.name, ROSTER.sectionNameMax);
      let rec;
      if (b.id) {
        const { s, e } = await sectionFor(user, b.id);
        if (e) return e;
        if (!isSchool(user)) wall = s.wall;
        rec = { ...s, name, board: b.board, level: b.level, wall, updated: iso() };
      } else {
        if (r.sections.length >= ROSTER.sectionsMax)
          return err(409, `The school already has ${ROSTER.sectionsMax} sections.`);
        rec = {
          id: makeId("sec_", crypto.randomBytes),
          name,
          board: b.board,
          level: b.level,
          wall,
          code: await uniqueClassCode(r.sections),
          created: iso(),
          updated: iso(),
        };
      }
      const clash = r.sections.find(
        (s) => s.id !== rec.id && s.level === rec.level && s.name.toLowerCase() === name.toLowerCase(),
      );
      if (clash) return err(409, `There is already a section called ${name} in this class.`);
      const saved = await store.putRoster("section", rec, ROSTER.logKeep);
      return ok({ section: pubSection(saved, r.students) });
    },

    // POST { id } removes an empty section (school login only). Students must be moved or removed first.
    "POST /api/roster/sections/delete": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      if (!isSchool(user)) return err(403, "Only a school login can remove a section.");
      const { s, e } = await sectionFor(user, body.id);
      if (e) return e;
      const r = await store.getRoster();
      if (r.students.some((x) => x.section === s.id))
        return err(409, "Remove this section's students first, so nobody is removed by mistake.");
      await store.deleteRoster("section", s.id, ROSTER.logKeep);
      return ok({ deleted: true });
    },

    // POST { id } gives the section a new class code (the old one stops working).
    "POST /api/roster/sections/code": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const { s, e } = await sectionFor(user, body.id);
      if (e) return e;
      const r = await store.getRoster();
      const saved = await store.putRoster(
        "section",
        { ...s, code: await uniqueClassCode(r.sections), updated: iso() },
        ROSTER.logKeep,
      );
      return ok({ section: pubSection(saved, r.students) });
    },

    // GET ?section=<id> → { section, students } in roll order
    "GET /api/roster/students": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      const { s, e } = await sectionFor(user, query.section);
      if (e) return e;
      const r = await store.getRoster();
      const students = r.students
        .filter((x) => x.section === s.id)
        .map(pubStudent)
        .sort(byRoll);
      return ok({ section: pubSection(s, r.students), students });
    },

    // POST { section, students: [{ id?, name, roll }] } adds students (or changes those with an id).
    // A student with an id may move to another section the login can use.
    "POST /api/roster/students": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const { s, e } = await sectionFor(user, body.section);
      if (e) return e;
      const list = body.students;
      if (!Array.isArray(list) || !list.length) return err(400, "Send at least one student.");
      if (list.length > ROSTER.studentsPerSection)
        return err(400, `Send at most ${ROSTER.studentsPerSection} students at once.`);
      const r = await store.getRoster();
      const inSection = r.students.filter((x) => x.section === s.id);
      const recs = [];
      for (const [i, b] of list.entries()) {
        const problems = studentProblems(b);
        if (problems.length) return err(400, `Student ${i + 1}: ${problems.join("; ")}`);
        const name = cleanText(b.name, ROSTER.nameMax);
        const roll = cleanText(b.roll, ROSTER.rollMax);
        if (b.id) {
          const { st, e: e2 } = await studentFor(user, b.id);
          if (e2) return e2;
          recs.push({ ...st, section: s.id, name, roll, updated: iso() });
        } else
          recs.push({
            id: makeId("stu_", crypto.randomBytes),
            section: s.id,
            name,
            roll,
            consent: { status: "pending" },
            consentLog: [],
            created: iso(),
            updated: iso(),
          });
      }
      const after = [...inSection.filter((x) => !recs.some((y) => y.id === x.id)), ...recs];
      if (after.length > ROSTER.studentsPerSection)
        return err(409, `A section can have at most ${ROSTER.studentsPerSection} students.`);
      const rolls = after.filter((x) => x.roll).map((x) => x.roll.toLowerCase());
      const twice = rolls.find((x, i) => rolls.indexOf(x) !== i);
      if (twice) return err(409, `Roll number ${twice.toUpperCase()} is used twice in this section.`);
      const saved = await store.putStudents(recs, ROSTER.logKeep);
      return ok({ students: saved.map(pubStudent) });
    },

    // POST { id } removes a student and everything kept about them (the parent's right to erasure).
    "POST /api/roster/students/delete": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const { st, e } = await studentFor(user, body.id);
      if (e) return e;
      await store.deleteRoster("student", st.id, ROSTER.logKeep);
      return ok({ deleted: true });
    },

    // POST { student, consent: { status: given|refused|withdrawn, by, relation, method, note? } }
    // records a parent's answer. Every answer is kept in the student's consent history.
    "POST /api/roster/consent": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const { st, e } = await studentFor(user, body.student);
      if (e) return e;
      const c = body.consent;
      const problems = consentProblems(c);
      if (problems.length) return err(400, "Consent: " + problems.join("; "));
      const rec = {
        status: c.status,
        by: cleanText(c.by, ROSTER.parentNameMax),
        relation: c.relation || "",
        method: c.method || "",
        note: cleanText(c.note, ROSTER.noteMax),
        at: iso(),
        recordedBy: user.username,
      };
      const consentLog = [...(st.consentLog || []), rec].slice(-CONSENT_LOG_KEEP);
      const saved = await store.putRoster(
        "student",
        { ...st, consent: rec, consentLog, updated: iso() },
        ROSTER.logKeep,
      );
      return ok({ student: pubStudent(saved), history: consentLog });
    },

    // GET ?student=<id> → the consent history, oldest first
    "GET /api/roster/consent": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      const { st, e } = await studentFor(user, query.student);
      if (e) return e;
      return ok({ student: pubStudent(st), history: st.consentLog || [] });
    },

    // POST { students: [id] } makes new parent codes. Each code is shown once, for the parent letter;
    // the server keeps only its hash, and a new code replaces the old one.
    "POST /api/roster/parent-codes": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const ids = body.students;
      if (!Array.isArray(ids) || !ids.length || ids.length > ROSTER.studentsPerSection)
        return err(400, "Choose the students.");
      const recs = [];
      const codes = {};
      for (const id of ids) {
        const { st, e } = await studentFor(user, id);
        if (e) return e;
        const code = makeCode(PARENT_CODE_LEN, crypto.randomBytes);
        codes[st.id] = code;
        recs.push({ ...st, parentCodeHash: sha256(code), parentCodeAt: iso(), updated: iso() });
      }
      await store.putStudents(recs, ROSTER.logKeep);
      return ok({ codes });
    },

    // POST { students: [id] } makes new MagicTutor PINs for the sign-in cards. Each PIN is shown once;
    // the server keeps only a salted hash, and a new PIN signs the student out everywhere.
    "POST /api/roster/pins": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const ids = body.students;
      if (!Array.isArray(ids) || !ids.length || ids.length > ROSTER.studentsPerSection)
        return err(400, "Choose the students.");
      const recs = [];
      const pins = {};
      for (const id of ids) {
        const { st, e } = await studentFor(user, id);
        if (e) return e;
        const pin = makePin(crypto.randomInt);
        pins[st.id] = pin;
        recs.push({ ...st, ...pinHash(pin), pinAt: iso(), updated: iso() });
      }
      await store.putStudents(recs, ROSTER.logKeep);
      for (const id of Object.keys(pins)) await store.deleteStudentSessionsFor(id);
      return ok({ pins, length: PIN_LEN });
    },

    // For the MagicTouch cloud sync (school login): changes after `after`, oldest first, each with
    // the record as it is now (null once removed). Parent-code hashes never leave the school here.
    // → { seq, oldest, changes: [{ seq, at, kind, id, op, record }] }; when `after` < oldest - 1 the
    // log has been trimmed past it, and the cloud copy should copy the whole class list again.
    "GET /api/roster/changes": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      if (!isSchool(user)) return err(403, "The sync needs a school login.");
      const after = Math.max(0, parseInt(query.after, 10) || 0);
      const limit = Math.min(500, Math.max(1, parseInt(query.limit, 10) || 200));
      const out = await store.rosterChanges(after, limit);
      for (const c of out.changes)
        if (c.record && c.kind === "student") {
          const { parentCodeHash, pinHash, pinSalt, ...rest } = c.record;
          c.record = rest;
        }
      return ok(out);
    },
  };
}
