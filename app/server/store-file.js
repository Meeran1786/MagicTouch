// File store: one JSON file on the classroom PC. No database, works offline.
// Writes are atomic (temp file + rename) and serialised, so a power cut mid-write
// leaves the previous good copy in place.
import fs from "node:fs";
import path from "node:path";

const EMPTY = () => ({
  version: 2,
  nextUserId: 1,
  users: [],
  sessions: [],
  usage: {},
  settings: {},
  mastery: {},
  papers: {},
  planEdits: {},
  schedules: {},
  ownQuestions: {},
  roster: { sections: {}, students: {}, assignments: {}, tests: {}, log: [], seq: 0 },
  studentSessions: [],
  studentWork: {},
  parentSessions: [],
  syncSeen: [],
  monthlyReports: {},
});

// Version 1 files had no kinds of login: the first login becomes the school's own.
function migrate(data) {
  if (data.users.length && !data.users.some((u) => u.role))
    data.users.forEach((u, i) => {
      u.role = i === 0 ? "school" : "wall";
    });
  data.usage = data.usage || {};
  data.mastery = data.mastery || {};
  data.papers = data.papers || {};
  data.planEdits = data.planEdits || {};
  data.schedules = data.schedules || {};
  data.ownQuestions = data.ownQuestions || {};
  data.roster = { sections: {}, students: {}, assignments: {}, tests: {}, log: [], seq: 0, ...(data.roster || {}) };
  data.roster.assignments = data.roster.assignments || {};
  data.roster.tests = data.roster.tests || {};
  data.studentSessions = data.studentSessions || [];
  data.studentWork = data.studentWork || {};
  data.parentSessions = data.parentSessions || [];
  data.syncSeen = data.syncSeen || [];
  data.monthlyReports = data.monthlyReports || {};
  data.version = 2;
  return data;
}

// One line per change of a section or student, oldest first; the newest `keep` are kept.
const BOX = { section: "sections", student: "students", assignment: "assignments", test: "tests" };
function logChange(r, kind, id, op, keep) {
  r.seq += 1;
  r.log.push({ seq: r.seq, at: Date.now(), kind, id, op });
  if (r.log.length > keep) r.log.splice(0, r.log.length - keep);
}

export function createFileStore(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let data = EMPTY();
  if (fs.existsSync(file)) {
    try {
      data = migrate({ ...EMPTY(), ...JSON.parse(fs.readFileSync(file, "utf8")) });
    } catch (e) {
      throw new Error(`Could not read ${file}: ${e.message}. Fix or move the file, then restart.`);
    }
  }
  let writing = Promise.resolve();
  function save() {
    const snapshot = JSON.stringify(data, null, 1);
    writing = writing.then(async () => {
      const tmp = file + ".tmp";
      await fs.promises.writeFile(tmp, snapshot, { mode: 0o600 });
      await fs.promises.rename(tmp, file);
    });
    return writing;
  }
  const lc = (s) => String(s).toLowerCase();
  const pub = (u) =>
    u && {
      id: u.id,
      username: u.username,
      role: u.role || "wall",
      label: u.label || "",
      disabled: !!u.disabled,
      createdAt: u.createdAt,
      // when the login last signed in (older stores: its newest session)
      lastLoginAt:
        u.lastLoginAt ||
        data.sessions.reduce((m, x) => (x.userId === u.id && x.createdAt > m ? x.createdAt : m), 0) ||
        null,
    };
  const view = (u) => ({
    app: u.app,
    ts: u.ts,
    locked: !!u.locked,
    cmd: u.cmd || null,
    cmdTs: u.cmdTs || 0,
    game: u.game || { on: false },
    gameTs: u.gameTs || 0,
    since: u.since || 0,
  });
  const EDITABLE = ["label", "role", "disabled", "hash", "salt"];

  return {
    kind: "file",
    async countUsers() {
      return data.users.length;
    },
    async findUserByName(username) {
      return data.users.find((u) => lc(u.username) === lc(username)) || null;
    },
    async createUser({ username, hash, salt, role = "wall", label = "" }) {
      const u = {
        id: data.nextUserId++,
        username,
        hash,
        salt,
        role,
        label,
        disabled: false,
        app: "menu",
        ts: 0,
        locked: false,
        createdAt: Date.now(),
      };
      data.users.push(u);
      await save();
      return pub(u);
    },
    async createSession({ tokenHash, userId, expiresAt }) {
      data.sessions.push({ tokenHash, userId, expiresAt, createdAt: Date.now() });
      const u = data.users.find((x) => x.id === userId);
      if (u) u.lastLoginAt = Date.now();
      await save();
    },
    async findSession(tokenHash) {
      const s = data.sessions.find((x) => x.tokenHash === tokenHash);
      if (!s) return null;
      const u = data.users.find((x) => x.id === s.userId);
      return u
        ? {
            userId: u.id,
            username: u.username,
            role: u.role || "wall",
            label: u.label || "",
            disabled: !!u.disabled,
            expiresAt: s.expiresAt,
          }
        : null;
    },
    async extendSession(tokenHash, expiresAt) {
      const s = data.sessions.find((x) => x.tokenHash === tokenHash);
      if (s) {
        s.expiresAt = expiresAt;
        await save();
      }
    },
    async deleteSession(tokenHash) {
      const n = data.sessions.length;
      data.sessions = data.sessions.filter((x) => x.tokenHash !== tokenHash);
      if (data.sessions.length !== n) await save();
    },
    async deleteSessionsFor(userId, keepTokenHash = null) {
      const n = data.sessions.length;
      data.sessions = data.sessions.filter((x) => x.userId !== userId || x.tokenHash === keepTokenHash);
      if (data.sessions.length !== n) await save();
    },
    async purgeExpired(now, oldestDay = null) {
      const n = data.sessions.length,
        m = Object.keys(data.usage).length;
      data.sessions = data.sessions.filter((x) => x.expiresAt > now);
      if (oldestDay) for (const k of Object.keys(data.usage)) if (k.slice(0, 10) < oldestDay) delete data.usage[k];
      if (data.sessions.length !== n || Object.keys(data.usage).length !== m) await save();
    },
    async listUsers() {
      return data.users.map(pub);
    },
    async updateUser(id, patch) {
      const u = data.users.find((x) => x.id === id);
      if (!u) return null;
      for (const k of EDITABLE) if (patch[k] !== undefined) u[k] = patch[k];
      await save();
      return pub(u);
    },
    // Usage is kept as daily totals per wall and activity: no event log, nothing per child.
    async addUsage({ day, userId, app, sessions, seconds }) {
      const k = `${day}|${userId}|${app}`;
      const r = data.usage[k] || (data.usage[k] = { sessions: 0, seconds: 0 });
      r.sessions += sessions;
      r.seconds += seconds;
      await save();
    },
    async getUsage(fromDay, toDay) {
      const out = [];
      for (const [k, v] of Object.entries(data.usage)) {
        const [day, uid, ...rest] = k.split("|");
        if (day >= fromDay && day <= toDay)
          out.push({ day, userId: Number(uid), app: rest.join("|"), sessions: v.sessions, seconds: v.seconds });
      }
      return out;
    },
    async getState(userId) {
      const u = data.users.find((x) => x.id === userId);
      return u
        ? view(u)
        : { app: "menu", ts: 0, locked: false, cmd: null, cmdTs: 0, game: { on: false }, gameTs: 0, since: 0 };
    },
    async setState(userId, patch) {
      const u = data.users.find((x) => x.id === userId);
      if (!u) return null;
      for (const k of ["app", "ts", "locked", "cmd", "cmdTs", "game", "gameTs", "since"])
        if (patch[k] !== undefined) u[k] = patch[k];
      await save();
      return view(u);
    },
    // Class mastery (MagicTeacher): the last `keep` whole-class quiz results per wall and period plan,
    // keyed "<userId>|<board>.<pack>.<chapter>.<period>". Nothing per child.
    async addQuiz(userId, lesson, quiz, keep) {
      const k = `${userId}|${lesson}`;
      const list = (data.mastery[k] = data.mastery[k] || []);
      list.push(quiz);
      if (list.length > keep) list.splice(0, list.length - keep);
      await save();
      return list.slice();
    },
    async getQuizzes(userId, prefix) {
      const out = {};
      const head = `${userId}|${prefix}`;
      for (const [k, v] of Object.entries(data.mastery)) if (k.startsWith(head)) out[k.slice(head.length)] = v.slice();
      return out;
    },
    // Question papers (MagicTeacher): each wall login's saved papers, newest first, at most `keep`.
    // A paper is its settings, format, blueprint and seed; the questions are drawn again from the bank.
    async addPaper(userId, paper, keep) {
      const k = String(userId);
      const list = (data.papers[k] = data.papers[k] || []);
      const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const rec = { ...paper, id, savedAt: new Date().toISOString() };
      list.unshift(rec);
      if (list.length > keep) list.length = keep;
      await save();
      return rec;
    },
    // A teacher's own edits to period plans (MagicTeacher), per wall login and period ref.
    async setPlanEdit(userId, ref, edit) {
      const k = `${userId}|${ref}`;
      if (edit) data.planEdits[k] = { ...edit, savedAt: new Date().toISOString() };
      else delete data.planEdits[k];
      await save();
      return edit ? data.planEdits[k] : null;
    },
    async getPlanEdits(userId, prefix) {
      const out = {};
      const head = `${userId}|${prefix}`;
      for (const [k, v] of Object.entries(data.planEdits)) if (k.startsWith(head)) out[k.slice(head.length)] = v;
      return out;
    },
    // The weekly schedule (MagicTeacher): per wall login and week (its Monday), { "<day>": [period refs] }.
    async setSchedule(userId, week, days) {
      const k = `${userId}|${week}`;
      if (Object.values(days).some((l) => l.length)) data.schedules[k] = days;
      else delete data.schedules[k];
      await save();
      return data.schedules[k] || {};
    },
    async getSchedule(userId, week) {
      return data.schedules[`${userId}|${week}`] || {};
    },
    // A teacher's own questions (MagicTeacher), per wall login and pack: { "<chapter>": [question] }.
    async getOwnQuestions(userId, pack) {
      const v = data.ownQuestions[`${userId}|${pack}`] || {};
      return Object.fromEntries(Object.entries(v).map(([k, l]) => [k, l.slice()]));
    },
    // Adds the question, or replaces the one with the same id (in any chapter). Returns it, or null
    // when the pack already holds `keep` questions.
    async saveOwnQuestion(userId, pack, chapter, q, keep) {
      const k = `${userId}|${pack}`;
      const all = (data.ownQuestions[k] = data.ownQuestions[k] || {});
      let at = -1;
      let from = null;
      if (q.id)
        for (const [ch, l] of Object.entries(all)) {
          const i = l.findIndex((x) => x.id === q.id);
          if (i >= 0) [from, at] = [ch, i];
        }
      if (q.id && at < 0) return undefined;
      const n = Object.values(all).reduce((m, l) => m + l.length, 0);
      if (at < 0 && n >= keep) return null;
      const rec = {
        ...q,
        id: q.id || `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        savedAt: new Date().toISOString(),
      };
      if (from && from !== chapter) {
        all[from].splice(at, 1);
        if (!all[from].length) delete all[from];
        at = -1;
      }
      const list = (all[chapter] = all[chapter] || []);
      if (at >= 0) list[at] = rec;
      else list.push(rec);
      await save();
      return rec;
    },
    async deleteOwnQuestion(userId, pack, id) {
      const all = data.ownQuestions[`${userId}|${pack}`] || {};
      for (const [ch, l] of Object.entries(all)) {
        const i = l.findIndex((x) => x.id === id);
        if (i < 0) continue;
        l.splice(i, 1);
        if (!l.length) delete all[ch];
        await save();
        return true;
      }
      return false;
    },
    async getPapers(userId) {
      return (data.papers[String(userId)] || []).slice();
    },
    async deletePaper(userId, id) {
      const list = data.papers[String(userId)] || [];
      const i = list.findIndex((p) => p.id === id);
      if (i < 0) return false;
      list.splice(i, 1);
      await save();
      return true;
    },
    // Class lists (student side): sections and students by id, and a change log for the cloud sync.
    // The store only keeps records; server/api.js checks them and decides who may change what.
    async getRoster() {
      const r = data.roster;
      return {
        sections: Object.values(r.sections).map((x) => structuredClone(x)),
        students: Object.values(r.students).map((x) => structuredClone(x)),
        seq: r.seq,
      };
    },
    async getClasswork(kind, sectionId) {
      return Object.values(data.roster[BOX[kind]])
        .filter((x) => x.section === sectionId)
        .map((x) => structuredClone(x));
    },
    async getSection(id) {
      const x = data.roster.sections[id];
      return x ? structuredClone(x) : null;
    },
    async getStudent(id) {
      const x = data.roster.students[id];
      return x ? structuredClone(x) : null;
    },
    async putRoster(kind, rec, keepLog) {
      const r = data.roster;
      r[BOX[kind]][rec.id] = structuredClone(rec);
      logChange(r, kind, rec.id, "put", keepLog);
      await save();
      return structuredClone(rec);
    },
    async putStudents(recs, keepLog) {
      const r = data.roster;
      for (const rec of recs) {
        r.students[rec.id] = structuredClone(rec);
        logChange(r, "student", rec.id, "put", keepLog);
      }
      await save();
      return recs.map((x) => structuredClone(x));
    },
    // Removes the record itself: the log keeps only that it was removed, nothing about who it was.
    async deleteRoster(kind, id, keepLog) {
      const r = data.roster;
      const box = r[BOX[kind]];
      if (!box[id]) return false;
      delete box[id];
      if (kind === "student") {
        // everything kept about the child goes with the record
        delete data.studentWork[id];
        data.studentSessions = data.studentSessions.filter((x) => x.studentId !== id);
        data.parentSessions = data.parentSessions.filter((x) => x.studentId !== id);
        for (const t of Object.values(r.tests))
          if (t.marks && id in t.marks) {
            delete t.marks[id];
            logChange(r, "test", t.id, "put", keepLog);
          }
      }
      if (kind === "section")
        for (const k of ["assignments", "tests"])
          for (const x of Object.values(r[k]))
            if (x.section === id) {
              delete r[k][x.id];
              logChange(r, k === "tests" ? "test" : "assignment", x.id, "delete", keepLog);
            }
      logChange(r, kind, id, "delete", keepLog);
      await save();
      return true;
    },
    async rosterChanges(after, limit) {
      const r = data.roster;
      const out = [];
      for (const c of r.log) {
        if (c.seq <= after) continue;
        const box = r[BOX[c.kind]];
        out.push({ ...c, record: c.op === "put" && box[c.id] ? structuredClone(box[c.id]) : null });
        if (out.length >= limit) break;
      }
      return { seq: r.seq, oldest: r.log.length ? r.log[0].seq : r.seq + 1, changes: out };
    },
    // MagicTutor: students' own sign-ins and practice results.
    async createStudentSession({ tokenHash, studentId, pinAt, expiresAt }) {
      data.studentSessions.push({ tokenHash, studentId, pinAt, expiresAt });
      await save();
    },
    async findStudentSession(tokenHash) {
      const s = data.studentSessions.find((x) => x.tokenHash === tokenHash);
      return s ? { ...s } : null;
    },
    async deleteStudentSession(tokenHash) {
      const n = data.studentSessions.length;
      data.studentSessions = data.studentSessions.filter((x) => x.tokenHash !== tokenHash);
      if (n !== data.studentSessions.length) await save();
    },
    async deleteStudentSessionsFor(studentId) {
      const n = data.studentSessions.length;
      data.studentSessions = data.studentSessions.filter((x) => x.studentId !== studentId);
      if (n !== data.studentSessions.length) await save();
    },
    // Parent page: a parent's sign-in follows one child; a new parent letter (code) ends it.
    async createParentSession({ tokenHash, studentId, codeHash, expiresAt }) {
      const t = Date.now();
      data.parentSessions = data.parentSessions.filter((x) => x.expiresAt > t);
      data.parentSessions.push({ tokenHash, studentId, codeHash, expiresAt });
      await save();
    },
    async findParentSession(tokenHash) {
      const s = data.parentSessions.find((x) => x.tokenHash === tokenHash);
      return s ? { ...s } : null;
    },
    async deleteParentSession(tokenHash) {
      const n = data.parentSessions.length;
      data.parentSessions = data.parentSessions.filter((x) => x.tokenHash !== tokenHash);
      if (n !== data.parentSessions.length) await save();
    },
    // Results per student and "<board>.<pack>.<chapter>", oldest first, the newest `keep` kept.
    async addStudentWork(studentId, key, rec, keep) {
      const all = (data.studentWork[studentId] = data.studentWork[studentId] || {});
      const list = (all[key] = all[key] || []);
      list.push(rec);
      if (list.length > keep) list.splice(0, list.length - keep);
      await save();
      return list.slice();
    },
    async getStudentWork(studentId, prefix = "") {
      const all = data.studentWork[studentId] || {};
      const out = {};
      for (const [k, v] of Object.entries(all)) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v.slice();
      return out;
    },
    async clearStudentWork(studentId) {
      if (!data.studentWork[studentId]) return;
      delete data.studentWork[studentId];
      await save();
    },
    // MagicTouch cloud copy (student side, phase 6). The school's part that home practice and the
    // parent page need: class lists (with the PIN and parent-code hashes, so sign-in works at home),
    // homework, tests, practice, the class walls' plans of this and next week, and their lesson usage
    // of the last 7 days. Never the wall logins, papers, own questions or anything else.
    async exportSnapshot(weeks, fromDay) {
      const r = data.roster;
      const walls = new Set(
        Object.values(r.sections)
          .map((s) => s.wall)
          .filter((w) => w !== null && w !== undefined),
      );
      const schedules = {};
      for (const w of walls)
        for (const wk of weeks) {
          const k = `${w}|${wk}`;
          if (data.schedules[k]) schedules[k] = data.schedules[k];
        }
      const usage = {};
      for (const [k, v] of Object.entries(data.usage)) {
        const [day, uid, app] = k.split("|");
        if (day >= fromDay && walls.has(Number(uid)) && String(app).startsWith("lesson:")) usage[k] = v;
      }
      return structuredClone({
        roster: { sections: r.sections, students: r.students, assignments: r.assignments, tests: r.tests },
        studentWork: data.studentWork,
        schedules,
        usage,
        // the school's logo and name, so MagicTutor and the parent page at home show them too
        branding: (data.settings && data.settings.branding) || {},
      });
    },
    // The cloud copy takes the school's snapshot as it is (sign-ins made at home are kept).
    async importSnapshot(snap) {
      const r = data.roster;
      for (const k of ["sections", "students", "assignments", "tests"]) r[k] = structuredClone(snap.roster[k] || {});
      data.studentWork = structuredClone(snap.studentWork || {});
      data.schedules = structuredClone(snap.schedules || {});
      data.usage = structuredClone(snap.usage || {});
      data.settings = {
        ...(data.settings || {}),
        branding: structuredClone(snap.branding || {}),
      };
      const ids = new Set(Object.keys(r.students));
      data.studentSessions = data.studentSessions.filter((x) => ids.has(x.studentId));
      data.parentSessions = data.parentSessions.filter((x) => ids.has(x.studentId));
      await save();
    },
    async getSnapshotParts() {
      return structuredClone({ students: data.roster.students, studentWork: data.studentWork });
    },
    // A result practised at home (from the cloud copy), added once: false when it was already taken.
    async addHomeWork(studentId, key, rec, keep, seenKeep) {
      if (data.syncSeen.includes(rec.id)) return false;
      const list = (data.studentWork[studentId] || {})[key] || [];
      data.syncSeen.push(rec.id);
      if (data.syncSeen.length > seenKeep) data.syncSeen.splice(0, data.syncSeen.length - seenKeep);
      if (list.some((x) => x.id === rec.id)) {
        await save();
        return false;
      }
      await this.addStudentWork(studentId, key, rec, keep);
      return true;
    },
    // Monthly principal reports (School view): each finished month's figures, frozen once ("YYYY-MM").
    async listMonthlyReports() {
      return Object.keys(data.monthlyReports)
        .sort()
        .map((month) => ({ month, madeAt: data.monthlyReports[month].madeAt || null }));
    },
    async getMonthlyReport(month) {
      const r = data.monthlyReports[month];
      return r ? structuredClone(r) : null;
    },
    async saveMonthlyReport(month, rec, keep) {
      data.monthlyReports[month] = structuredClone(rec);
      const months = Object.keys(data.monthlyReports).sort();
      for (const m of months.slice(0, Math.max(0, months.length - keep))) delete data.monthlyReports[m];
      await save();
    },
    async getSettings() {
      return data.settings || {};
    },
    async setSettings(v) {
      data.settings = v;
      await save();
    },
    flush() {
      return writing;
    },
  };
}
