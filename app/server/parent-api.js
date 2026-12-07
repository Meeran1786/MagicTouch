// The parent page (student side, phase 5): a parent opens /parent/ on a phone, types the parent code
// from the school's letter, and sees their own child's progress. Mounted by server/api.js. Rules are
// in public/shared/parent.js.
//
// Sign-in: "Authorization: Parent <token>". One sign-in follows one child (a phone can hold a few);
// it lasts 90 days, and ends when the school prints a new letter (new code) or removes the child.
// Until the parent agrees, the page shows only the letter's question and the child's class: nothing
// about the child's practice is kept or shown.
import { chapterId } from "./curriculum-index.js";
import crypto from "node:crypto";
import { normalCode, parentCodeOk, mayKeepData, ROSTER, cleanText } from "../public/shared/roster.js";
import { assignmentStatus } from "../public/shared/classwork.js";
import { mondayOf, shiftWeek } from "../public/shared/schedule.js";
import { tutorLevel } from "../public/shared/tutor.js";
import {
  PARENT,
  parentConsentProblems,
  weekSummary,
  testSummary,
  taughtInClass,
  recentPractice,
} from "../public/shared/parent.js";
import { weekStreak, weekPoints, houseOk } from "../public/shared/rewards.js";
import { eraseChildData, CONSENT_LOG_KEEP, NO_NOTE } from "./roster-api.js";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const DAY = 24 * 60 * 60 * 1000;

export function parentRoutes({ store, now, ok, err, dayKey, licence, teams = async () => [] }) {
  const fails = new Map(); // "ip:<ip>" → [times], memory only
  const blocked = (k) => {
    const t = now();
    const list = (fails.get(k) || []).filter((x) => t - x < PARENT.failWindowMs);
    fails.set(k, list);
    return list.length >= PARENT.failsPerIp;
  };
  const hit = (k) => fails.set(k, [...(fails.get(k) || []), now()]);
  const iso = () => new Date(now()).toISOString();

  // The parent's child from "Authorization: Parent <token>", or null.
  async function currentChild(headers) {
    const m = /^Parent\s+([a-f0-9]{64})$/i.exec(headers.authorization || "");
    if (!m) return null;
    const h = sha256(m[1].toLowerCase());
    const s = await store.findParentSession(h);
    if (!s) return null;
    const st = await store.getStudent(s.studentId);
    if (!st || s.expiresAt <= now() || !st.parentCodeHash || st.parentCodeHash !== s.codeHash) {
      await store.deleteParentSession(h);
      return null;
    }
    const sec = await store.getSection(st.section);
    return sec ? { st, sec, tokenHash: h } : null;
  }
  const signin = () => err(401, "Please type your parent code again.");
  const childInfo = (st, sec) => ({
    name: st.name,
    roll: st.roll || "",
    section: { name: sec.name, board: sec.board, level: sec.level },
  });
  const consentInfo = (st) => {
    const c = st.consent || { status: "pending" };
    return { status: c.status, by: c.by || "", relation: c.relation || "", at: c.at || null };
  };

  return {
    // POST { code } → { token, child }
    "POST /api/parent/login": async ({ body, ip }) => {
      const k = "ip:" + ip;
      if (blocked(k)) return err(429, "Too many tries. Wait 15 minutes.");
      const code = normalCode(body.code);
      if (!parentCodeOk(code)) {
        hit(k);
        return err(400, "A parent code has 10 letters and numbers. Check the letter and try again.");
      }
      const h = sha256(code);
      const st = (await store.getRoster()).students.find((x) => x.parentCodeHash === h);
      const sec = st && (await store.getSection(st.section));
      if (!st || !sec) {
        hit(k);
        return err(404, "That code is not right, or a newer letter replaced it. Ask the class teacher.");
      }
      const token = crypto.randomBytes(32).toString("hex");
      await store.createParentSession({
        tokenHash: sha256(token),
        studentId: st.id,
        codeHash: h,
        expiresAt: now() + PARENT.sessionDays * DAY,
      });
      return ok({ token, child: childInfo(st, sec) });
    },

    "POST /api/parent/logout": async ({ headers }) => {
      const me = await currentChild(headers);
      if (me) await store.deleteParentSession(me.tokenHash);
      return ok({ ok: true });
    },

    // → { child, school, consent, progress? } (progress only once the parent has agreed)
    "GET /api/parent/child": async ({ headers }) => {
      const me = await currentChild(headers);
      if (!me) return signin();
      const { st, sec } = me;
      const l = typeof licence === "function" ? await licence() : licence;
      const out = {
        child: childInfo(st, sec),
        school: (l && !l.demo && l.school) || "",
        consent: consentInfo(st),
      };
      if (!mayKeepData(st)) return ok(out);

      const today = dayKey(now());
      const week = mondayOf(today);
      const work = await store.getStudentWork(st.id);
      const subjects = {};
      for (const [k, list] of Object.entries(work)) {
        const i = k.lastIndexOf(".");
        const pack = k.slice(0, i);
        (subjects[pack] = subjects[pack] || {})[k.slice(i + 1)] = { level: tutorLevel(list), sets: list.length };
      }
      const since = dayKey(now() - 14 * DAY);
      const homework = (await store.getClasswork("assignment", sec.id))
        .filter((a) => a.due >= since)
        .map((a) => ({
          pack: a.pack,
          chapter: a.chapter,
          sets: a.sets,
          due: a.due,
          note: a.note || "",
          status: assignmentStatus(a, work[`${a.pack}.${a.chapter}`] || [], today),
        }))
        .sort((a, b) => Number(a.status.done) - Number(b.status.done) || a.due.localeCompare(b.due));
      let inClass = [];
      if (sec.wall) {
        const from = dayKey(now() - (PARENT.inClassDays - 1) * DAY);
        const rows = (await store.getUsage(from, today)).filter((r) => r.userId === sec.wall);
        inClass = taughtInClass(rows, sec, from).map((x) => ({ ...x, chapter: chapterId(x.pack, x.chapter) }));
      }
      out.progress = {
        today,
        week: { start: week, ...weekSummary(work, week, shiftWeek(week, -1)) },
        homework,
        subjects,
        recent: recentPractice(work),
        tests: testSummary(await store.getClasswork("test", sec.id), st.id),
        inClass,
        note: st.note ? { text: st.note, at: st.noteAt } : null,
        streak: weekStreak(work, today),
        points: weekPoints(work, today),
        house: null,
      };
      if (houseOk(st.house ?? null) && st.house !== null && st.house !== undefined) {
        const t = (await teams())[st.house];
        if (t) out.progress.house = { name: t.name, mascot: t.mascot || "" };
      }
      return ok(out);
    },

    // POST { status: given|refused|withdrawn, by, relation } → { consent }: the letter's question,
    // answered on the parent page. Saying no (or changing their mind) erases the child's practice.
    "POST /api/parent/consent": async ({ headers, body }) => {
      const me = await currentChild(headers);
      if (!me) return signin();
      const problems = parentConsentProblems(body);
      if (problems.length) return err(400, problems.join("; "));
      const { st } = me;
      const was = (st.consent && st.consent.status) || "pending";
      if (body.status === "withdrawn" && was !== "given") return err(400, "There is nothing to withdraw.");
      const rec = {
        status: body.status,
        by: cleanText(body.by, ROSTER.parentNameMax),
        relation: body.relation,
        method: "parent-link",
        note: "",
        at: iso(),
        recordedBy: "parent page",
      };
      const consentLog = [...(st.consentLog || []), rec].slice(-CONSENT_LOG_KEEP);
      const saved = await store.putRoster(
        "student",
        { ...st, consent: rec, consentLog, updated: iso(), ...(rec.status === "given" ? {} : NO_NOTE) },
        ROSTER.logKeep,
      );
      if (rec.status !== "given") await eraseChildData(store, st, iso());
      return ok({ consent: consentInfo(saved) });
    },
  };
}
