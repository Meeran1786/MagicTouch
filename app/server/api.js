// MagicTouch wall API: room logins + "which activity is on the wall".
// Framework-free: handle() takes a plain request and returns {status, body}, so the
// same code runs in the classroom server (server/index.js) and in cloud functions.
//
// The wall itself stores NO student data. Class lists for the student side (server/roster-api.js)
// hold only a student's name, roll number, section and the parent's consent. There are two kinds of login:
//   wall   - one classroom wall (for example "room-4b"); its state is the activity
//            on show and whether the teacher has locked it.
//   school - the School view for the principal, HODs and floor in-charges: usage of
//            every wall, and managing the logins. It can also drive a wall itself.
// Usage is counted per wall and per activity (how often, how long), never per child.
import crypto from "node:crypto";
import {
  BOARDS,
  parseLessonRef,
  quizProblems,
  masteryLevel,
  MASTERY_KEEP,
} from "../public/shared/curriculum-schema.js";
import { paperProblems, PAPERS_KEEP } from "../public/shared/paper-maker.js";
import { planEditProblems } from "../public/shared/plan-edit.js";
import { ownQuestionProblems, cleanOwn, chapterIdOk, OWN_KEEP } from "../public/shared/own-questions.js";
import { scheduleProblems, periodRef, weekDays, mondayOf, shiftWeek as nextWeek } from "../public/shared/schedule.js";
import { rosterRoutes } from "./roster-api.js";
import { studentRoutes } from "./student-api.js";
import { parentRoutes } from "./parent-api.js";
import { onlineRoutes } from "./sync.js";
import { aiRoutes } from "./ai-writer.js";
import {
  cleanTeachers,
  isMonth,
  monthOf,
  monthRange,
  shiftMonth,
  REPORTS_KEEP,
} from "../public/shared/monthly-report.js";

export const LIMITS = {
  passwordMin: 8,
  passwordMax: 200,
  sessionDays: 30,
  loginFailsPerWindow: 8,
  loginWindowMs: 15 * 60 * 1000,
  signupsPerHour: 10,
};

const ROLES = new Set(["wall", "school"]);
const LABEL_MAX = 60;
// Activity time: a session ends when the wall changes activity. A wall that is switched
// off mid-activity stops polling, so time is cut at the last poll (+ a short grace)
// and never counts more than one long period.
export const USAGE = { capMs: 60 * 60 * 1000, graceMs: 2 * 60 * 1000, minMs: 5 * 1000, keepDays: 400, maxDays: 120 };
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;
const APP_ID_RE = /^[a-zA-Z0-9:_.-]{1,80}$/;
const PACK_RE = /^[a-z0-9-]{1,20}\.[a-z0-9-]{1,40}$/;
const DAY = 24 * 60 * 60 * 1000;
const CONTROL = /[^\x20-\uffff]/g; // control characters (anything below a space)

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return { hash: crypto.scryptSync(password, salt, 64).toString("hex"), salt };
}
export function verifyPassword(password, salt, expected) {
  const a = Buffer.from(hashPassword(password, salt).hash, "hex");
  const b = Buffer.from(String(expected || ""), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Counts failures in a sliding window, per key. In memory: resets on restart,
// which is fine for a classroom PC; a cloud deployment should add a shared limiter.
function createLimiter(max, windowMs, now) {
  const hits = new Map();
  return {
    blocked(key) {
      const t = now(),
        arr = (hits.get(key) || []).filter((x) => t - x < windowMs);
      hits.set(key, arr);
      return arr.length >= max;
    },
    hit(key) {
      const arr = hits.get(key) || [];
      arr.push(now());
      hits.set(key, arr);
    },
    clear(key) {
      hits.delete(key);
    },
  };
}

// What the school has bought. Without a licence file the wall runs as a demo with every class.
export const DEMO_LICENCE = { school: "Demo school", levels: "all", demo: true };
const COMMANDS = new Set(["calibrate"]);
const LANGUAGES = ["en-IN", "hi-IN", "te-IN", "ur-IN"];
// The second languages a page may offer. Only MagicTouch turns them on, when a school asks (Meeran,
// 8 Dec 2026): in the owner console (they come with the cloud sync: ownerLanguages) or in the
// school's licence ("languages": [...], or its morning "language"). The school admin only sees them.
const cleanLanguages = (a) => LANGUAGES.slice(1).filter((l) => Array.isArray(a) && a.includes(l));
function languagesOn(settings, lic) {
  const l = lic || {};
  const s = settings || {};
  const want = [...(s.ownerLanguages || []), ...(l.languages || []), l.language];
  return ["en-IN", ...cleanLanguages(want)];
}

// Team play: default teams every school gets, which the school can rename and give its own mascot.
// Mascot = one of our gallery pictures (emoji key) or a small picture the school uploads.
export const MASCOTS = ["🦚", "🐅", "🐘", "🦜", "🦁", "🐬", "🦋", "🐼", "🦅", "🐢", "🦒", "🐝", "🌻", "🪷", "⭐", "🚀"];
export const DEFAULT_TEAMS = [
  { name: "Peacocks", mascot: "🦚" },
  { name: "Tigers", mascot: "🐅" },
  { name: "Elephants", mascot: "🐘" },
  { name: "Parrots", mascot: "🦜" },
];
const IMAGE_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const IMAGE_MAX = 200 * 1024; // characters of base64, about 150 KB of picture
// The school's own logo and name, shown on the wall sign-in, MagicTutor and the parent page.
const LOGO_MAX = 300 * 1024; // characters of base64, about 220 KB of picture
export function cleanBranding(b) {
  if (!b || typeof b !== "object") return null;
  const name = String(b.name || "")
    .replace(/[<>]/g, "")
    .replace(CONTROL, "")
    .trim()
    .slice(0, 80);
  const out = {};
  if (name) out.name = name;
  if (b.logo) {
    if (typeof b.logo !== "string" || b.logo.length > LOGO_MAX || !IMAGE_RE.test(b.logo)) return null;
    out.logo = b.logo;
  }
  return out;
}
function cleanTeams(list) {
  if (!Array.isArray(list) || list.length !== 4) return null;
  const out = [];
  for (const t of list) {
    const name = String((t && t.name) || "")
      .replace(/[<>]/g, "")
      .replace(CONTROL, "")
      .trim()
      .slice(0, 24);
    if (!name) return null;
    const team = { name };
    if (t.image) {
      if (typeof t.image !== "string" || t.image.length > IMAGE_MAX || !IMAGE_RE.test(t.image)) return null;
      team.image = t.image;
    }
    team.mascot = MASCOTS.includes(t.mascot) ? t.mascot : DEFAULT_TEAMS[out.length].mascot;
    out.push(team);
  }
  return out;
}
// A game on one wall: how many teams play, their stars, whose turn it is.
function cleanGame(g) {
  if (!g || typeof g !== "object") return null;
  if (!g.on) return { on: false };
  const n = Math.min(4, Math.max(2, parseInt(g.n, 10) || 2));
  const scores = Array.from({ length: n }, (_, i) =>
    Math.min(999, Math.max(0, parseInt((g.scores || [])[i], 10) || 0)),
  );
  const turn = Math.min(n - 1, Math.max(0, parseInt(g.turn, 10) || 0));
  return { on: true, n, scores, turn, ended: !!g.ended };
}

// Calendar day in the school's time zone (default India), e.g. "2026-11-26".
export function dayKey(ms, timeZone = "Asia/Kolkata") {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(ms),
  );
}

export function createApi({
  store,
  allowSignup = "first",
  licence = DEMO_LICENCE,
  now = () => Date.now(),
  timeZone = "Asia/Kolkata",
  log = console,
  practiceWhere = "app", // "home" on the MagicTouch cloud copy
  sync = null, // the cloud sync of this school server (server/sync.js), when there is one
  ai = null, // the AI question writer (server/ai-writer.js), when this server has one
  about = null, // the classroom server only: { version, lan(), port, httpsPort } for GET /api/health
  // a school MagicTouch hosts online (server/cloud.js): its first login is made only with the setup
  // link the owner console gives, never from the open sign-in screen.
  //   { pending() → is a setup code waiting, check(code) → right code?, used() → called once it is used }
  activation = null,
} = {}) {
  const lastSeen = new Map(); // wall id -> last time that wall polled (memory only, never written)
  const loginFails = createLimiter(LIMITS.loginFailsPerWindow, LIMITS.loginWindowMs, now);
  const signups = createLimiter(LIMITS.signupsPerHour, 60 * 60 * 1000, now);
  const ok = (body) => ({ status: 200, body });
  const err = (status, error) => ({ status, body: { error } });

  function bearer(headers) {
    const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(headers.authorization || "");
    return m ? m[1].toLowerCase() : null;
  }

  async function newSession(user) {
    const token = crypto.randomBytes(32).toString("hex");
    await store.createSession({
      tokenHash: sha256(token),
      userId: user.id,
      expiresAt: now() + LIMITS.sessionDays * DAY,
    });
    return { token, username: user.username, role: user.role || "wall", label: user.label || "" };
  }

  async function currentUser(headers) {
    const token = bearer(headers);
    if (!token) return null;
    const h = sha256(token);
    const s = await store.findSession(h);
    if (!s) return null;
    if (s.expiresAt <= now() || s.disabled) {
      await store.deleteSession(h);
      return null;
    }
    // Sliding expiry, refreshed at most once a day so polling doesn't rewrite the store.
    if (s.expiresAt - now() < (LIMITS.sessionDays - 1) * DAY)
      await store.extendSession(h, now() + LIMITS.sessionDays * DAY);
    return { id: s.userId, username: s.username, role: s.role || "wall", label: s.label || "", tokenHash: h };
  }

  async function signupAllowed() {
    if (allowSignup === true || allowSignup === "always") return true;
    if (allowSignup === "first") return (await store.countUsers()) === 0;
    return false;
  }

  // Close the activity a wall was showing and add its time to that day's totals.
  async function closeUsage(userId, prev, t) {
    if (!prev || !prev.app || prev.app === "menu" || !prev.since) return;
    const seen = lastSeen.get(userId);
    const end = Math.min(t, prev.since + USAGE.capMs, seen && seen >= prev.since ? seen + USAGE.graceMs : t);
    const ms = end - prev.since;
    if (ms < USAGE.minMs) return;
    await store.addUsage({
      day: dayKey(prev.since, timeZone),
      userId,
      app: prev.app,
      sessions: 1,
      seconds: Math.round(ms / 1000),
    });
  }

  const school = (user) => user && user.role === "school";
  const cleanLabel = (v) =>
    String(v ?? "")
      .replace(/[<>]/g, "")
      .replace(CONTROL, "")
      .trim()
      .slice(0, LABEL_MAX);
  const pubAccount = (u) => ({
    id: u.id,
    username: u.username,
    label: u.label || "",
    role: u.role || "wall",
    disabled: !!u.disabled,
    createdAt: u.createdAt || null,
    lastLoginAt: u.lastLoginAt || null,
  });

  const routes = {
    // Is the wall up? Used by the Windows start script (it waits for this before opening the
    // browser) and by the first-day check page (/setup-check/). Needs no login. On the classroom
    // server it also says what the installer and the staff need on day one: the licence, whether the
    // school's first login is made yet, and the address phones use. The cloud copy says only "ok".
    "GET /api/health": async () => {
      if (!about) return ok({ ok: true });
      const l = typeof licence === "function" ? await licence() : licence;
      const until = l.validUntil ? Date.parse(l.validUntil + "T23:59:59+05:30") : NaN;
      const daysLeft = Number.isFinite(until) ? Math.ceil((until - now()) / DAY) : null;
      return ok({
        ok: true,
        version: about.version || "",
        firstLogin: (await store.countUsers()) === 0,
        licence: {
          school: l.school || "",
          demo: !!l.demo,
          classes: l.levels === "all" ? "all" : Array.isArray(l.levels) ? l.levels.length : 0,
          validUntil: l.validUntil || null,
          daysLeft,
          expired: daysLeft !== null && daysLeft < 0,
        },
        port: about.port || null,
        httpsPort: about.httpsPort || null,
        lan: typeof about.lan === "function" ? about.lan() : [],
      });
    },

    "GET /api/auth/config": async () =>
      ok({
        signup: await signupAllowed(),
        passwordMin: LIMITS.passwordMin,
        ...(activation ? { activate: (await store.countUsers()) === 0 && !!(await activation.pending()) } : {}),
      }),

    // A hosted school's setup link (/activate/?code=…): makes the school's first login, the school
    // admin, once. The code is used up with it.
    "POST /api/auth/activate": async ({ body, ip }) => {
      if (!activation) return err(404, "Not found.");
      if ((await store.countUsers()) > 0)
        return err(409, "This school is already set up. Sign in with the school admin login.");
      if (signups.blocked(ip)) return err(429, "Too many tries from this device. Try again in an hour.");
      if (!(await activation.pending()) || !(await activation.check(String(body.code || "")))) {
        signups.hit(ip);
        return err(403, "This setup link is not valid any more. Ask MagicTouch for a new one.");
      }
      const username = String(body.username || "").trim(),
        password = String(body.password || "");
      if (!USERNAME_RE.test(username))
        return err(400, "Use 3 to 32 letters, numbers, dots, dashes or underscores for the login name.");
      if (password.length < LIMITS.passwordMin || password.length > LIMITS.passwordMax)
        return err(400, `Use a password of at least ${LIMITS.passwordMin} characters.`);
      const user = await store.createUser({
        username,
        role: "school",
        label: "School office",
        ...hashPassword(password),
      });
      await activation.used();
      return ok(await newSession(user));
    },

    "POST /api/auth/signup": async ({ body, ip }) => {
      if (!(await signupAllowed()))
        return err(403, "New wall accounts are created by the school admin. Ask them for this room's login.");
      if (signups.blocked(ip)) return err(429, "Too many new accounts from this device. Try again in an hour.");
      const username = String(body.username || "").trim(),
        password = String(body.password || "");
      if (!USERNAME_RE.test(username))
        return err(400, "Use 3 to 32 letters, numbers, dots, dashes or underscores for the wall name.");
      if (password.length < LIMITS.passwordMin || password.length > LIMITS.passwordMax)
        return err(400, `Use a password of at least ${LIMITS.passwordMin} characters.`);
      if (await store.findUserByName(username)) return err(409, "That wall name is already taken.");
      signups.hit(ip);
      // The first login on a new server is the school's own: it opens the School view and
      // can add a login for every classroom wall. It also works as a wall, so a one-room
      // school needs nothing else.
      const role = (await store.countUsers()) === 0 ? "school" : "wall";
      const user = await store.createUser({
        username,
        role,
        label: role === "school" ? "School office" : "",
        ...hashPassword(password),
      });
      return ok(await newSession(user));
    },

    "POST /api/auth/login": async ({ body, ip }) => {
      const username = String(body.username || "").trim(),
        password = String(body.password || "");
      if (!username || !password) return err(400, "Enter the wall name and password.");
      const keys = [`ip:${ip}`, `user:${username.toLowerCase()}`];
      if (keys.some((k) => loginFails.blocked(k)))
        return err(429, "Too many wrong tries. Wait 15 minutes, then try again.");
      const user = await store.findUserByName(username);
      if (!user || user.disabled || !verifyPassword(password, user.salt, user.hash)) {
        keys.forEach((k) => loginFails.hit(k));
        return err(401, "Wrong wall name or password.");
      }
      keys.forEach((k) => loginFails.clear(k));
      return ok(await newSession(user));
    },

    "POST /api/auth/logout": async ({ headers }) => {
      const t = bearer(headers);
      if (t) await store.deleteSession(sha256(t));
      return ok({ ok: true });
    },

    // The school's logo and name for sign-in pages: no login needed, nothing private in it.
    // Also which languages MagicTouch turned on for the school, so every page shows only those
    // (English alone until the owner adds one).
    "GET /api/branding": async () => {
      const st = (await store.getSettings()) || {};
      const b = st.branding || {};
      const l = typeof licence === "function" ? await licence() : licence;
      return ok({
        name: b.name || (l && !l.demo && l.school) || "",
        logo: b.logo || null,
        languages: languagesOn(st, l),
      });
    },

    "GET /api/auth/me": async ({ user }) =>
      user ? ok({ username: user.username, role: user.role, label: user.label }) : err(401, "Not logged in."),

    // Which classes the school's licence covers; the wall and the phone only show those.
    "GET /api/licence": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      const l = typeof licence === "function" ? await licence() : licence;
      // the school's second language (Hindi, Telugu or Urdu): the wall opens in it each morning
      const language = LANGUAGES.includes(l.language) ? l.language : null;
      return ok({
        school: l.school || "",
        levels: l.levels || [],
        demo: !!l.demo,
        validUntil: l.validUntil || null,
        language,
        // the syllabus the wall's class pages show chapters from (licence "board", e.g. "cbse")
        board: BOARDS[l.board] ? l.board : null,
      });
    },

    "GET /api/state": async ({ user, headers }) => {
      if (!user) return err(401, "Not logged in.");
      if (headers["x-mt-client"] === "wall") lastSeen.set(user.id, now());
      const { since, ...state } = await store.getState(user.id);
      return ok(state);
    },

    "POST /api/state": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const patch = {};
      let prev = null;
      if (body.app !== undefined) {
        if (typeof body.app !== "string" || !APP_ID_RE.test(body.app)) return err(400, "Unknown activity.");
        prev = await store.getState(user.id);
        patch.app = body.app;
        patch.ts = now();
        if (prev.app !== body.app) patch.since = body.app === "menu" ? 0 : now();
      }
      if (body.locked !== undefined) {
        patch.locked = !!body.locked;
        patch.ts = patch.ts || now();
      }
      // One-shot commands from the teacher's phone (e.g. start the pen calibration on the wall).
      if (body.command !== undefined) {
        if (!COMMANDS.has(body.command)) return err(400, "Unknown command.");
        patch.cmd = body.command;
        patch.cmdTs = now();
      }
      if (body.game !== undefined) {
        const g = cleanGame(body.game);
        if (!g) return err(400, "Unknown team game.");
        patch.game = g;
        patch.gameTs = now();
      }
      if (!Object.keys(patch).length) return err(400, "Nothing to change.");
      if (prev && prev.app !== patch.app) await closeUsage(user.id, prev, now());
      const { since, ...state } = await store.setState(user.id, patch);
      return ok(state);
    },

    // Class mastery (MagicTeacher): the wall's whole-class quiz results for one curriculum pack.
    // GET ?pack=<board>.<pack> → { periods: { "<chapter>.<period>": [quiz, …] } }
    "GET /api/mastery": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      const pack = String(query.pack || "");
      if (!PACK_RE.test(pack)) return err(400, "Unknown curriculum pack.");
      const found = await store.getQuizzes(user.id, pack + ".");
      return ok({ pack, periods: found });
    },
    // POST { lesson: "<board>.<pack>.<chapter>.<period>", score, total, hard, hardTotal }
    "POST /api/mastery": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const ref = parseLessonRef(body.lesson);
      if (!ref || String(body.lesson).split(".").length !== 4) return err(400, "Unknown lesson.");
      const problems = quizProblems(body);
      if (problems.length) return err(400, "Quiz result: " + problems.join("; "));
      const quiz = {
        day: dayKey(now(), timeZone),
        score: body.score,
        total: body.total,
        hard: body.hard,
        hardTotal: body.hardTotal,
      };
      const quizzes = await store.addQuiz(user.id, body.lesson, quiz, MASTERY_KEEP);
      return ok({ lesson: body.lesson, quizzes, level: masteryLevel(quizzes) });
    },

    // A teacher's own edits to period plans (MagicTeacher), per wall login.
    // GET ?ref=<board>.<pack>.<chapter>.<period> → { edit | null }; GET ?pack=<board>.<pack> → { edits: { "<ch>.<period>": edit } }
    "GET /api/plan-edits": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      if (query.pack !== undefined) {
        const pack = String(query.pack);
        if (!PACK_RE.test(pack)) return err(400, "Unknown curriculum pack.");
        return ok({ pack, edits: await store.getPlanEdits(user.id, pack + ".") });
      }
      const ref = periodRef(query.ref);
      if (!ref || ref !== query.ref) return err(400, "Unknown lesson.");
      const found = await store.getPlanEdits(user.id, ref);
      return ok({ ref, edit: found[""] || null });
    },
    // POST { ref, edit } saves the edit; POST { ref, edit: null } goes back to the MagicTouch plan.
    "POST /api/plan-edits": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const ref = periodRef(body && body.ref);
      if (!ref || ref !== body.ref) return err(400, "Unknown lesson.");
      if (body.edit === null) return ok({ ref, edit: await store.setPlanEdit(user.id, ref, null) });
      const problems = planEditProblems(body.edit);
      if (problems.length) return err(400, "Plan edit: " + problems.join("; "));
      const { outcomes, phases, recap, notes } = body.edit;
      return ok({ ref, edit: await store.setPlanEdit(user.id, ref, { outcomes, phases, recap, notes }) });
    },

    // The weekly schedule (MagicTeacher), per wall login. GET ?week=<Monday> → { week, days }
    "GET /api/schedule": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      const week = String(query.week || "");
      const problems = scheduleProblems(week, {});
      if (problems.length) return err(400, problems[0]);
      return ok({ week, days: await store.getSchedule(user.id, week) });
    },
    // POST { week: <Monday>, days: { "<day>": [period refs] } } replaces that week.
    "POST /api/schedule": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const problems = scheduleProblems(body && body.week, body && body.days);
      if (problems.length) return err(400, "Schedule: " + problems.join("; "));
      const days = Object.fromEntries(weekDays(body.week).map((d) => [d, (body.days[d] || []).slice()]));
      return ok({ week: body.week, days: await store.setSchedule(user.id, body.week, days) });
    },

    // A teacher's own questions (MagicTeacher), per wall login and pack ("<board>.<pack>").
    // GET ?pack= → { pack, chapters: { "<chapter id>": [question] } }
    "GET /api/my-questions": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      const pack = String(query.pack || "");
      if (!PACK_RE.test(pack)) return err(400, "Unknown curriculum pack.");
      return ok({ pack, chapters: await store.getOwnQuestions(user.id, pack) });
    },
    // POST { pack, chapter, question } adds a question; with question.id it replaces that one.
    "POST /api/my-questions": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const pack = String(body.pack || "");
      if (!PACK_RE.test(pack)) return err(400, "Unknown curriculum pack.");
      if (!chapterIdOk(body.chapter)) return err(400, "Unknown chapter.");
      const q = body.question;
      const problems = ownQuestionProblems(q, pack.split(".")[0]);
      if (problems.length) return err(400, "Question: " + problems.join("; "));
      const rec = await store.saveOwnQuestion(
        user.id,
        pack,
        body.chapter,
        { ...cleanOwn(q), ...(q.id ? { id: String(q.id) } : {}) },
        OWN_KEEP,
      );
      if (rec === undefined) return err(404, "No such question.");
      if (rec === null) return err(409, `This subject already has ${OWN_KEEP} of your own questions.`);
      return ok({ question: rec });
    },
    // POST { pack, id } removes one of them.
    "POST /api/my-questions/delete": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const pack = String(body.pack || "");
      if (!PACK_RE.test(pack)) return err(400, "Unknown curriculum pack.");
      const done = await store.deleteOwnQuestion(user.id, pack, String(body.id || ""));
      return done ? ok({ deleted: true }) : err(404, "No such question.");
    },

    // Question papers (MagicTeacher paper maker): saved per wall login.
    "GET /api/papers": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      return ok({ papers: await store.getPapers(user.id) });
    },
    // POST { paper: { name, pack, rows, slots, seed, … } } → the saved paper with its id
    "POST /api/papers": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const p = body && body.paper;
      const problems = paperProblems(p);
      if (problems.length) return err(400, "Paper: " + problems.join("; "));
      return ok({ paper: await store.addPaper(user.id, p, PAPERS_KEEP) });
    },
    // POST { id } → removes one saved paper
    "POST /api/papers/delete": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      const done = await store.deletePaper(user.id, String((body && body.id) || ""));
      return done ? ok({ deleted: true }) : err(404, "No such paper.");
    },

    // Team names and mascots: every login reads them (the wall and the phone show them);
    // only a school login changes them.
    "GET /api/school/settings": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      const st = (await store.getSettings()) || {};
      return ok({
        teams: st.teams || DEFAULT_TEAMS,
        mascots: MASCOTS,
        defaults: DEFAULT_TEAMS,
        simLook: st.simLook || "real",
        branding: st.branding || {},
        languages: languagesOn(st, typeof licence === "function" ? await licence() : licence),
      });
    },
    "POST /api/school/settings": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "Only a school login can change these settings.");
      const st = { ...((await store.getSettings()) || {}) };
      // How simulations look by default: "real" (lab bench, mandi stall…) or the plain "diagram".
      if (body.simLook !== undefined) {
        if (body.simLook !== "real" && body.simLook !== "diagram") return err(400, "Unknown look.");
        st.simLook = body.simLook;
      }
      if (body.reset || body.teams !== undefined) {
        const teams = body.reset ? DEFAULT_TEAMS : cleanTeams(body.teams);
        if (!teams)
          return err(
            400,
            "Give each of the four teams a name (up to 24 letters). Pictures must be PNG, JPG or WebP under 150 KB.",
          );
        st.teams = teams;
      }
      if (body.branding !== undefined) {
        const b = cleanBranding(body.branding);
        if (!b)
          return err(400, "The logo must be a PNG, JPG or WebP picture under 220 KB, and the name up to 80 letters.");
        st.branding = b;
      }
      // Hindi, Telugu, Urdu: only MagicTouch turns them on (owner console or licence)
      if (body.languages !== undefined)
        return err(403, "Languages are turned on by MagicTouch. Ask us and we will turn one on for your school.");
      await store.setSettings(st);
      return ok({
        teams: st.teams || DEFAULT_TEAMS,
        simLook: st.simLook || "real",
        branding: st.branding || {},
        languages: languagesOn(st, typeof licence === "function" ? await licence() : licence),
      });
    },

    // ── School view: principal, HODs, floor in-charges ──
    "GET /api/school/usage": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "The School view needs a school login.");
      const days = Math.min(USAGE.maxDays, Math.max(1, parseInt(query.days, 10) || 7));
      const t = now(),
        to = dayKey(t, timeZone),
        from = dayKey(t - (days - 1) * 864e5, timeZone);
      const [accounts, rows] = await Promise.all([store.listUsers(), store.getUsage(from, to)]);
      const walls = [];
      for (const u of accounts) {
        const st = await store.getState(u.id);
        const seen = lastSeen.get(u.id) || 0;
        const live = st.app && st.app !== "menu" && st.since && seen > t - USAGE.graceMs;
        // Time of the activity still on show counts in the totals too.
        if (live)
          rows.push({
            day: dayKey(st.since, timeZone),
            userId: u.id,
            app: st.app,
            sessions: 1,
            seconds: Math.round(Math.min(t - st.since, USAGE.capMs) / 1000),
            live: true,
          });
        walls.push({
          ...pubAccount(u),
          online: seen > t - USAGE.graceMs,
          showing: live ? st.app : null,
          locked: !!st.locked,
        });
      }
      return ok({
        from,
        to,
        days,
        timeZone,
        walls,
        rows: rows
          .filter((r) => r.day >= from && r.day <= to)
          .map(({ day, userId, app, sessions, seconds }) => ({ day, wall: userId, app, sessions, seconds })),
      });
    },

    // MagicTeacher reports for the School view: for every wall, the period plans shown on it (from
    // the daily usage totals), the class's mastery level for every period with quizzes or practice,
    // and how many question papers it has saved. Per wall only; nothing about a child.
    // GET ?days=N → { from, to, days, walls, lessons: [{ wall, app, day, sessions, seconds }],
    //                 mastery: { <wall id>: { "<board>.<pack>.<chapter>.<period>": level } }, papers: { <wall id>: n } }
    "GET /api/school/teaching": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "The School view needs a school login.");
      const days = Math.min(USAGE.maxDays, Math.max(1, parseInt(query.days, 10) || 30));
      const t = now(),
        to = dayKey(t, timeZone),
        from = dayKey(t - (days - 1) * 864e5, timeZone);
      const [accounts, rows] = await Promise.all([store.listUsers(), store.getUsage(from, to)]);
      const mastery = {};
      const papers = {};
      for (const u of accounts) {
        const quizzes = await store.getQuizzes(u.id, "");
        const levels = {};
        for (const [k, list] of Object.entries(quizzes)) levels[k] = masteryLevel(list);
        if (Object.keys(levels).length) mastery[u.id] = levels;
        const n = (await store.getPapers(u.id)).length;
        if (n) papers[u.id] = n;
      }
      return ok({
        from,
        to,
        days,
        walls: accounts.map(pubAccount),
        lessons: rows
          .filter((r) => String(r.app).startsWith("lesson:"))
          .map(({ day, userId, app, sessions, seconds }) => ({ day, wall: userId, app, sessions, seconds })),
        mastery,
        papers,
      });
    },

    // ── Monthly principal reports: teachers, and each month's teaching hours ──
    // The school's teachers and the walls and subjects each one teaches (teacher hours come from them).
    "GET /api/school/teachers": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "The School view needs a school login.");
      const st = (await store.getSettings()) || {};
      return ok({ teachers: st.teachers || [], walls: (await store.listUsers()).map(pubAccount) });
    },
    // POST { teachers: [{ id?, name, teaches: [{ wall, subject }] }] } replaces the list.
    "POST /api/school/teachers": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "Only a school login can change the teachers.");
      const wallIds = (await store.listUsers()).filter((u) => (u.role || "wall") === "wall").map((u) => u.id);
      const teachers = cleanTeachers(body.teachers, wallIds);
      if (!teachers)
        return err(400, "Give every teacher a name (up to 60 letters) and choose a classroom wall and subject.");
      const st = { ...((await store.getSettings()) || {}), teachers };
      await store.setSettings(st);
      return ok({ teachers });
    },
    // The months with a report: finished months are frozen on the first look after they end.
    // → { current: "YYYY-MM", months: [{ month, madeAt }] } (newest first)
    "GET /api/school/reports": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "The School view needs a school login.");
      await freezeMonths();
      const list = await store.listMonthlyReports();
      return ok({ current: monthOf(dayKey(now(), timeZone)), months: list.reverse() });
    },
    // GET ?month=YYYY-MM → that month's figures (frozen once the month is over; this month: so far)
    "GET /api/school/report": async ({ user, query }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "The School view needs a school login.");
      const month = String(query.month || "");
      const current = monthOf(dayKey(now(), timeZone));
      if (!isMonth(month) || month > current) return err(400, "Choose a month.");
      const frozen = month < current ? await store.getMonthlyReport(month) : null;
      return ok({ report: frozen || (await monthData(month)) });
    },

    "GET /api/school/accounts": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "The School view needs a school login.");
      return ok({ accounts: (await store.listUsers()).map(pubAccount), me: user.id });
    },

    "POST /api/school/accounts": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "Only a school login can add logins.");
      const username = String(body.username || "").trim(),
        password = String(body.password || "");
      const role = ROLES.has(body.role) ? body.role : "wall";
      if (!USERNAME_RE.test(username))
        return err(400, "Use 3 to 32 letters, numbers, dots, dashes or underscores for the login.");
      if (password.length < LIMITS.passwordMin || password.length > LIMITS.passwordMax)
        return err(400, `Use a password of at least ${LIMITS.passwordMin} characters.`);
      if (await store.findUserByName(username)) return err(409, "That login is already taken.");
      // the licence may say how many classroom walls the school has bought (online schools: the owner console)
      if (role === "wall") {
        const l = typeof licence === "function" ? await licence() : licence;
        const max = Number(l && l.walls) || 0;
        const walls = (await store.listUsers()).filter((x) => (x.role || "wall") === "wall").length;
        if (max && walls >= max)
          return err(
            403,
            `Your licence covers ${max} classroom wall${max === 1 ? "" : "s"}, and all are in use. Ask MagicTouch to add walls.`,
          );
      }
      const u = await store.createUser({ username, role, label: cleanLabel(body.label), ...hashPassword(password) });
      return ok({ account: pubAccount({ ...u, role, label: cleanLabel(body.label) }) });
    },

    "POST /api/school/accounts/update": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      if (!school(user)) return err(403, "Only a school login can change logins.");
      const id = Number(body.id);
      const target = (await store.listUsers()).find((u) => u.id === id);
      if (!target) return err(404, "No such login.");
      const patch = {};
      if (body.label !== undefined) patch.label = cleanLabel(body.label);
      if (body.role !== undefined) {
        if (!ROLES.has(body.role)) return err(400, "Unknown kind of login.");
        if (id === user.id && body.role !== "school")
          return err(400, "You can't remove the School view from your own login.");
        patch.role = body.role;
      }
      if (body.disabled !== undefined) {
        if (id === user.id && body.disabled) return err(400, "You can't turn off your own login.");
        patch.disabled = !!body.disabled;
      }
      if (body.password !== undefined) {
        const pw = String(body.password);
        if (pw.length < LIMITS.passwordMin || pw.length > LIMITS.passwordMax)
          return err(400, `Use a password of at least ${LIMITS.passwordMin} characters.`);
        Object.assign(patch, hashPassword(pw));
      }
      if (!Object.keys(patch).length) return err(400, "Nothing to change.");
      await store.updateUser(id, patch);
      // A new password or a turned-off login signs that login out everywhere (but not you).
      if (patch.hash || patch.disabled) await store.deleteSessionsFor(id, id === user.id ? user.tokenHash : null);
      return ok({ account: pubAccount((await store.listUsers()).find((u) => u.id === id)) });
    },
  };

  // ── Monthly principal reports ──
  // Everything the report needs for one month, per wall (never per child): wall time per day and
  // activity, class quizzes, practice sets, homework, tests, papers, My week plans, the class's
  // mastery today, the school's teachers, and last month's totals for the comparison.
  async function monthData(month) {
    const [from, to] = monthRange(month);
    const today = dayKey(now(), timeZone);
    const accounts = await store.listUsers();
    const st = (await store.getSettings()) || {};
    const lic = (typeof licence === "function" ? await licence() : licence) || {};
    const inMonth = (d) => typeof d === "string" && d >= from && d <= to;
    const usage = (await store.getUsage(from, to)).map(({ day, userId, app, sessions, seconds }) => ({
      day,
      wall: userId,
      app,
      sessions,
      seconds,
    }));
    const [pf, pt] = monthRange(shiftMonth(month, -1));
    const prevRows = await store.getUsage(pf, pt);
    const prev = {
      month: shiftMonth(month, -1),
      seconds: prevRows.reduce((a, r) => a + r.seconds, 0),
      lessonSeconds: prevRows.filter((r) => String(r.app).startsWith("lesson:")).reduce((a, r) => a + r.seconds, 0),
      schoolDays: new Set(prevRows.map((r) => r.day)).size,
    };
    const quizzes = [],
      papers = [],
      planned = [],
      mastery = {};
    for (const u of accounts) {
      if ((u.role || "wall") !== "wall") continue;
      const all = await store.getQuizzes(u.id, "");
      const levels = {};
      for (const [lesson, list] of Object.entries(all)) {
        levels[lesson] = masteryLevel(list);
        for (const q of list) if (inMonth(q.day)) quizzes.push({ wall: u.id, lesson, day: q.day });
      }
      if (Object.keys(levels).length) mastery[u.id] = levels;
      for (const p of await store.getPapers(u.id)) {
        const day = p.savedAt ? dayKey(Date.parse(p.savedAt), timeZone) : "";
        if (inMonth(day)) papers.push({ wall: u.id, pack: p.pack, day });
      }
      for (let wk = mondayOf(from); wk <= to; wk = nextWeek(wk, 1)) {
        const days = await store.getSchedule(u.id, wk);
        for (const [day, refs] of Object.entries(days || {}))
          if (inMonth(day) && day <= today) for (const ref of refs) planned.push({ wall: u.id, day, ref });
      }
    }
    const roster = await store.getRoster();
    const wallOf = new Map(roster.sections.map((x) => [x.id, x.wall]));
    const homework = [],
      tests = [],
      practice = [];
    for (const sec of roster.sections) {
      if (sec.wall === null || sec.wall === undefined) continue;
      for (const a of await store.getClasswork("assignment", sec.id)) {
        const day = a.created ? dayKey(Date.parse(a.created), timeZone) : "";
        if (inMonth(day)) homework.push({ wall: sec.wall, pack: a.pack, day });
      }
      for (const t of await store.getClasswork("test", sec.id))
        if (inMonth(t.date)) tests.push({ wall: sec.wall, day: t.date, marked: Object.keys(t.marks || {}).length });
    }
    for (const stu of roster.students) {
      const wall = wallOf.get(stu.section);
      if (wall === null || wall === undefined) continue;
      for (const [key, list] of Object.entries(await store.getStudentWork(stu.id))) {
        const pack = key.split(".").slice(0, 2).join(".");
        for (const r of list) if (inMonth(r.day)) practice.push({ wall, pack, day: r.day, where: r.where || "app" });
      }
    }
    return {
      month,
      from,
      to,
      final: month < monthOf(today),
      madeAt: new Date(now()).toISOString(),
      school: (st.branding && st.branding.name) || lic.school || "",
      walls: accounts.map(pubAccount),
      teachers: st.teachers || [],
      usage,
      quizzes,
      papers,
      planned,
      mastery,
      homework,
      tests,
      practice,
      prev,
    };
  }
  // Freeze every finished month that had wall time and has no report yet (up to a year back).
  let frozenUpTo = "";
  async function freezeMonths() {
    const last = shiftMonth(monthOf(dayKey(now(), timeZone)), -1);
    if (frozenUpTo === last) return;
    const have = new Set((await store.listMonthlyReports()).map((x) => x.month));
    for (let m = shiftMonth(last, -11); m <= last; m = shiftMonth(m, 1)) {
      if (have.has(m)) continue;
      const [f, t] = monthRange(m);
      if (!(await store.getUsage(f, t)).length) continue;
      await store.saveMonthlyReport(m, await monthData(m), REPORTS_KEEP);
    }
    frozenUpTo = last;
  }

  // the school's four teams are also the students' houses (phase 7)
  const teams = async () => ((await store.getSettings()) || {}).teams || DEFAULT_TEAMS;
  Object.assign(routes, rosterRoutes({ store, now, ok, err, dayKey: (ms) => dayKey(ms, timeZone), teams }));
  Object.assign(
    routes,
    studentRoutes({ store, now, ok, err, dayKey: (ms) => dayKey(ms, timeZone), licence, where: practiceWhere, teams }),
  );
  Object.assign(routes, onlineRoutes({ store, ok, err, sync, isSchool: school }));
  Object.assign(routes, aiRoutes({ ai, licence, ok, err }));
  Object.assign(routes, parentRoutes({ store, now, ok, err, dayKey: (ms) => dayKey(ms, timeZone), licence, teams }));

  return {
    // The signed-in user behind a session token (the wall's cookie: server/index.js), or null.
    userOfToken: (token) =>
      /^[a-f0-9]{64}$/i.test(String(token || "")) ? currentUser({ authorization: "Bearer " + token }) : null,
    async handle({ method, path, headers = {}, body = {}, query = {}, ip = "local" }) {
      const route = routes[`${method} ${path}`];
      if (!route)
        return Object.keys(routes).some((k) => k.endsWith(" " + path))
          ? err(405, "Method not allowed.")
          : err(404, "Not found.");
      try {
        const user = await currentUser(headers);
        return await route({
          headers,
          body: body && typeof body === "object" ? body : {},
          query: query || {},
          ip,
          user,
        });
      } catch (e) {
        log.error("[api]", method, path, e);
        return err(500, "Something went wrong on the wall server. Try again.");
      }
    },
  };
}
