// MagicTutor: students sign in on a phone or a school computer and practise the chapters of their
// class. Mounted by server/api.js. Rules are in public/shared/tutor.js.
//
// Sign-in: the class code (on the classroom card), the student's own name from the class list, and the
// 4-digit PIN on their sign-in card. Only students whose parent agreed can sign in, and only their
// practice results are kept: per chapter, score, hard questions, hints used, seconds and the day.
import crypto from "node:crypto";
import { TUTOR, pinOk, packFits, practiceProblems, tutorLevel } from "../public/shared/tutor.js";
import { classCodeOk, mayKeepData, byRoll } from "../public/shared/roster.js";
import { mondayOf, weekDays } from "../public/shared/schedule.js";
import { pinMatches } from "./roster-api.js";
import { assignmentStatus } from "../public/shared/classwork.js";
import { chapterExists, chapterId } from "./curriculum-index.js";
import {
  weekStreak,
  weekPoints,
  setPoints,
  houseOk,
  houseTable,
  chapterTestProblems,
} from "../public/shared/rewards.js";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const DAY = 24 * 60 * 60 * 1000;
const PACK_RE = /^[a-z0-9-]{1,20}\.[a-z0-9-]{1,40}$/;
const CHAPTER_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function studentRoutes({
  store,
  now,
  ok,
  err,
  dayKey,
  licence,
  where: appWhere = "app",
  teams = async () => [],
}) {
  // a student's house (one of the school's four teams) and this week's points
  async function houseOf(st) {
    if (!houseOk(st.house ?? null) || st.house === null || st.house === undefined) return null;
    const t = (await teams())[st.house];
    return t ? { index: st.house, name: t.name, mascot: t.mascot || "" } : null;
  }
  const fails = new Map(); // "<student id>" or "ip:<ip>" → [times], memory only
  const blocked = (k, max) => {
    const t = now();
    const list = (fails.get(k) || []).filter((x) => t - x < TUTOR.pinWindowMs);
    fails.set(k, list);
    return list.length >= max;
  };
  const hit = (k) => fails.set(k, [...(fails.get(k) || []), now()]);

  async function sectionByCode(code) {
    const c = String(code || "")
      .toUpperCase()
      .trim();
    if (!classCodeOk(c)) return null;
    const r = await store.getRoster();
    const sec = r.sections.find((s) => s.code === c);
    return sec ? { sec, students: r.students.filter((x) => x.section === sec.id) } : null;
  }

  // The signed-in student from "Authorization: Student <token>", or null.
  async function currentStudent(headers) {
    const m = /^Student\s+([a-f0-9]{64})$/i.exec(headers.authorization || "");
    if (!m) return null;
    const h = sha256(m[1].toLowerCase());
    const s = await store.findStudentSession(h);
    if (!s) return null;
    const st = await store.getStudent(s.studentId);
    // a new sign-in card (new PIN) ends sign-ins made with the old one, here and on the cloud copy
    if (!st || s.expiresAt <= now() || !mayKeepData(st) || (s.pinAt !== undefined && s.pinAt !== (st.pinAt || null))) {
      await store.deleteStudentSession(h);
      return null;
    }
    const sec = await store.getSection(st.section);
    return sec ? { st, sec, tokenHash: h } : null;
  }
  const signin = () => err(401, "Please sign in again.");

  const routes = {
    // POST { code } → the section and its class list for the "Which one is you?" step.
    "POST /api/student/class": async ({ body, ip }) => {
      if (blocked("ip:" + ip, 30)) return err(429, "Too many tries. Wait 15 minutes.");
      const found = await sectionByCode(body.code);
      if (!found) {
        hit("ip:" + ip);
        return err(404, "No class has that code. Check the card and try again.");
      }
      const { sec, students } = found;
      return ok({
        section: { name: sec.name, board: sec.board, level: sec.level },
        students: students
          .slice()
          .sort(byRoll)
          .map((s) => ({ id: s.id, name: s.name, roll: s.roll || "", ready: mayKeepData(s) && !!s.pinHash })),
      });
    },

    // POST { code, student, pin } → { token, student, section }
    "POST /api/student/login": async ({ body, ip }) => {
      if (blocked("ip:" + ip, 30)) return err(429, "Too many tries. Wait 15 minutes.");
      const found = await sectionByCode(body.code);
      const st = found && found.students.find((s) => s.id === body.student);
      if (!st) {
        hit("ip:" + ip);
        return err(404, "Choose your name from the list.");
      }
      if (!mayKeepData(st)) return err(403, "Your teacher needs your parent's answer first.");
      if (!st.pinHash) return err(403, "Ask your teacher for your sign-in card.");
      if (blocked(st.id, TUTOR.pinFails)) return err(429, "Too many wrong PINs. Wait 15 minutes, or ask your teacher.");
      if (!pinOk(body.pin) || !pinMatches(body.pin, st)) {
        hit(st.id);
        hit("ip:" + ip);
        return err(401, "That PIN is not right. Try again.");
      }
      fails.delete(st.id);
      const token = crypto.randomBytes(32).toString("hex");
      await store.createStudentSession({
        tokenHash: sha256(token),
        studentId: st.id,
        pinAt: st.pinAt || null,
        expiresAt: now() + TUTOR.sessionDays * DAY,
      });
      return ok({
        token,
        student: { name: st.name, roll: st.roll || "" },
        section: { name: found.sec.name, board: found.sec.board, level: found.sec.level },
      });
    },

    "POST /api/student/logout": async ({ headers }) => {
      const me = await currentStudent(headers);
      if (me) await store.deleteStudentSession(me.tokenHash);
      return ok({ ok: true });
    },

    // → { student, section, school, planned: [{ pack, chapter }] } (planned = this week's periods on the class's wall)
    "GET /api/student/me": async ({ headers }) => {
      const me = await currentStudent(headers);
      if (!me) return signin();
      const l = typeof licence === "function" ? await licence() : licence;
      const planned = [];
      if (me.sec.wall) {
        const week = mondayOf(dayKey(now()));
        const days = await store.getSchedule(me.sec.wall, week);
        for (const d of weekDays(week))
          for (const ref of days[d] || []) {
            const [board, file, num] = String(ref).split(".");
            const pack = `${board}.${file}`;
            const chapter = chapterId(pack, num);
            if (packFits(pack, me.sec) && !planned.some((p) => p.pack === pack && p.chapter === chapter))
              planned.push({ pack, chapter, day: d });
          }
      }
      return ok({
        student: { name: me.st.name, roll: me.st.roll || "" },
        section: { name: me.sec.name, board: me.sec.board, level: me.sec.level },
        school: (l && !l.demo && l.school) || "",
        levels: l && Array.isArray(l.levels) ? l.levels : "all",
        planned,
        house: await houseOf(me.st),
      });
    },

    // GET → { homework: [{ id, pack, chapter, sets, due, note, status }] }: open ones first, then the last 2 weeks'
    "GET /api/student/homework": async ({ headers }) => {
      const me = await currentStudent(headers);
      if (!me) return signin();
      const today = dayKey(now());
      const since = dayKey(now() - 14 * DAY);
      const all = await store.getStudentWork(me.st.id);
      const list = (await store.getClasswork("assignment", me.sec.id))
        .filter((a) => a.due >= since)
        .map((a) => ({
          id: a.id,
          pack: a.pack,
          chapter: a.chapter,
          sets: a.sets,
          due: a.due,
          note: a.note || "",
          status: assignmentStatus(a, all[`${a.pack}.${a.chapter}`] || [], today),
        }))
        .sort((a, b) => Number(a.status.done) - Number(b.status.done) || a.due.localeCompare(b.due));
      return ok({ homework: list });
    },

    // GET ?pack=<board>.<pack> → { pack, chapters: { <chapter>: { level, results } } }
    "GET /api/student/progress": async ({ headers, query }) => {
      const me = await currentStudent(headers);
      if (!me) return signin();
      const pack = String(query.pack || "");
      if (!PACK_RE.test(pack) || !packFits(pack, me.sec)) return err(400, "That subject is not for your class.");
      const work = await store.getStudentWork(me.st.id, pack + ".");
      const chapters = {};
      for (const [ch, results] of Object.entries(work)) chapters[ch] = { level: tutorLevel(results), results };
      return ok({ pack, chapters });
    },

    // GET → this week's practice: { week, sets, seconds, days: [day] } over every subject
    "GET /api/student/week": async ({ headers }) => {
      const me = await currentStudent(headers);
      if (!me) return signin();
      const week = mondayOf(dayKey(now()));
      const all = await store.getStudentWork(me.st.id);
      let sets = 0;
      let seconds = 0;
      const days = new Set();
      for (const list of Object.values(all))
        for (const r of list)
          if (r.day >= week) {
            sets++;
            seconds += r.seconds || 0;
            days.add(r.day);
          }
      const today = dayKey(now());
      return ok({
        week,
        sets,
        seconds,
        days: [...days].sort(),
        streak: weekStreak(all, today),
        points: weekPoints(all, today),
        house: await houseOf(me.st),
      });
    },

    // ── student turns on the wall: the wall's own login vouches for the student (no PIN in front of
    // the class), only for its own sections and only for students whose parent agreed ──
    // GET ?pack=<board>.<pack> → { students: [{ id, name, roll, section, levels: { <chapter>: level } }] }
    "GET /api/wall/students": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      const pack = String(query.pack || "");
      if (!PACK_RE.test(pack)) return err(400, "Unknown curriculum pack.");
      const r = await store.getRoster();
      const secs = r.sections.filter((s) => s.wall === user.id && packFits(pack, s));
      const out = [];
      for (const st of r.students.filter((x) => secs.some((s) => s.id === x.section) && mayKeepData(x)).sort(byRoll)) {
        const work = await store.getStudentWork(st.id, pack + ".");
        const levels = Object.fromEntries(Object.entries(work).map(([ch, list]) => [ch, tutorLevel(list)]));
        const sec = secs.find((s) => s.id === st.section);
        const all = await store.getStudentWork(st.id);
        out.push({
          id: st.id,
          name: st.name,
          roll: st.roll || "",
          section: sec.name,
          levels,
          house: houseOk(st.house ?? null) ? (st.house ?? null) : null,
          points: weekPoints(all, dayKey(now())),
        });
      }
      const houses = out.some((x) => x.house !== null) ? houseTable(out, await teams()) : [];
      return ok({ pack, students: out, houses });
    },
    // POST { student, pack, chapter, score, total, hard, hardTotal, hints, seconds } → { level, before, results }
    "POST /api/wall/student-practice": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const st = await store.getStudent(String(body.student || ""));
      const sec = st && (await store.getSection(st.section));
      if (!st || !sec || sec.wall !== user.id) return err(404, "That student is not in this classroom's list.");
      if (!mayKeepData(st)) return err(403, "This student's parent has not agreed yet, so nothing is saved.");
      return savePractice({ st, sec }, body, "wall");
    },

    // POST { pack, chapter, score, total, hard, hardTotal, hints, seconds } → { level, before, results }
    "POST /api/student/practice": async ({ headers, body }) => {
      const me = await currentStudent(headers);
      if (!me) return signin();
      return savePractice(me, body, appWhere);
    },
  };
  return routes;

  async function savePractice(me, body, where = "app") {
    const pack = String(body.pack || "");
    if (!PACK_RE.test(pack) || !packFits(pack, me.sec)) return err(400, "That subject is not for your class.");
    if (
      !CHAPTER_RE.test(String(body.chapter || "")) ||
      String(body.chapter).length > 80 ||
      !chapterExists(pack, body.chapter)
    )
      return err(400, "Unknown chapter.");
    const problems = [...practiceProblems(body), ...chapterTestProblems(body)];
    if (problems.length) return err(400, "Result: " + problems.join("; "));
    const key = `${pack}.${body.chapter}`;
    const before = tutorLevel((await store.getStudentWork(me.st.id, key))[""] || []);
    const rec = {
      id: crypto.randomBytes(9).toString("base64url"), // the cloud sync tells results apart by it
      day: dayKey(now()),
      score: body.score,
      total: body.total,
      hard: body.hard,
      hardTotal: body.hardTotal,
      hints: body.hints,
      seconds: body.seconds,
      where,
      ...(body.test === true ? { test: true } : {}),
    };
    const results = await store.addStudentWork(me.st.id, key, rec, TUTOR.keep);
    const all = await store.getStudentWork(me.st.id);
    const today = dayKey(now());
    return ok({
      before,
      level: tutorLevel(results),
      results,
      points: setPoints(rec),
      weekPoints: weekPoints(all, today),
      streak: weekStreak(all, today),
      house: await houseOf(me.st),
    });
  }
}
