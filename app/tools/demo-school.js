#!/usr/bin/env node
// Builds a demo school for sales visits: a separate data folder (never the school's own data/)
// with two classrooms, 44 students, four weeks of lessons, class quizzes, practice at home and
// on the wall, homework, unit test marks, houses, teacher notes and parent letters.
// Everything goes through the real API with a clock that walks through the last four weeks,
// so every record passes the same checks as a real school's.
//
//   node tools/demo-school.js            builds ./demo-data (refuses if it is already there)
//   node tools/demo-school.js --force    deletes ./demo-data and builds it again
//   npm run demo                         builds it if missing, then starts the demo wall on port 8092
//                                        (the school's own wall on 8090 and its data/ are not touched)
//
// The logins, class codes, PINs and parent codes are written to demo-data/DEMO-LOGINS.txt.
import fs from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApi, dayKey } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import { mondayOf, weekDays } from "../public/shared/schedule.js";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DAY = 24 * 60 * 60 * 1000;
const TZ = "Asia/Kolkata";
export const DEMO = { password: "demo-classroom", office: "office", weeks: 4 };

// a small seeded random, so every build of the demo is the same
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES_10 = [
  "Aarav Reddy",
  "Fatima Begum",
  "Sai Kiran",
  "Ananya Sharma",
  "Mohammed Irfan",
  "Lakshmi Prasanna",
  "Rohan Varma",
  "Ayesha Siddiqua",
  "Harsha Vardhan",
  "Priya Nair",
  "Arjun Rao",
  "Zoya Khan",
  "Karthik Goud",
  "Sneha Patil",
  "Yusuf Ali",
  "Divya Teja",
  "Nikhil Kumar",
  "Meghana Rani",
  "Abdul Rahman",
  "Keerthi Chowdary",
  "Varun Singh",
  "Sana Fatima",
  "Pranav Joshi",
  "Bhavana Devi",
];
const NAMES_9 = [
  "Aditya Menon",
  "Hiba Noor",
  "Charan Teja",
  "Ishita Gupta",
  "Imran Pasha",
  "Pooja Yadav",
  "Rahul Naidu",
  "Mariam Sultana",
  "Sravan Kumar",
  "Tanvi Kulkarni",
  "Vikram Reddy",
  "Nida Parveen",
  "Manoj Babu",
  "Swathi Lakshmi",
  "Faisal Ahmed",
  "Akhila Rao",
  "Siddharth Jain",
  "Ruksar Banu",
  "Naveen Chandra",
  "Harini Srinivas",
];
const NOTES = [
  "Works steadily and helps classmates. Please keep up the reading at home.",
  "Strong in numericals. Needs to write full answers in theory questions.",
  "Missed a few days this month. Practice on the phone will help to catch up.",
  "Asks good questions in class. Encourage the evening practice sets.",
];

/** Builds the demo school into `dir`. Returns what DEMO-LOGINS.txt lists. */
export async function buildDemo(dir, { today = Date.now(), log = () => {} } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const store = createFileStore(path.join(dir, "store.json"));
  const day0 = Date.parse(dayKey(today, TZ) + "T09:00:00+05:30") - DEMO.weeks * 7 * DAY;
  let t = day0;
  const api = createApi({ store, now: () => t, timeZone: TZ, log: { error: (...a) => log(...a) } });
  const call = async (method, p, body, auth) => {
    const [pathname, qs] = p.split("?");
    const r = await api.handle({
      method,
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs || "")),
      body,
      headers: auth ? { authorization: auth } : {},
      ip: "demo",
    });
    if (r.status !== 200) throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const rand = rng(2026);
  const pick = (a) => a[Math.floor(rand() * a.length)];

  // the school office and two classroom walls
  const T =
    "Bearer " + (await call("POST", "/api/auth/signup", { username: DEMO.office, password: DEMO.password })).token;
  const office = (await call("GET", "/api/roster", null, T)).me;
  const rooms = [
    { user: "room-10a", label: "Class 10 A", level: "class-10", section: "10-A", names: NAMES_10 },
    { user: "room-9b", label: "Class 9 B", level: "class-9", section: "9-B", names: NAMES_9 },
  ];
  for (const r of rooms) {
    await call("POST", "/api/school/accounts", { username: r.user, password: DEMO.password, label: r.label }, T);
    r.W = "Bearer " + (await call("POST", "/api/auth/login", { username: r.user, password: DEMO.password })).token;
  }
  const walls = (await call("GET", "/api/roster", null, T)).walls;

  for (const r of rooms) {
    const wall = walls.find((w) => w.username === r.user).id;
    r.sec = (
      await call(
        "POST",
        "/api/roster/sections",
        { section: { name: r.section, board: "cbse", level: r.level, wall } },
        T,
      )
    ).section;
    r.students = (
      await call(
        "POST",
        "/api/roster/students",
        { section: r.sec.id, students: r.names.map((name, i) => ({ roll: String(i + 1), name })) },
        T,
      )
    ).students;
    // every family but two has said yes (two letters are still waiting)
    r.students.forEach((s, i) => (s.ability = 0.45 + (0.5 * ((i * 7919) % 97)) / 97));
    for (const s of r.students.slice(0, -2))
      await call(
        "POST",
        "/api/roster/consent",
        {
          student: s.id,
          consent: {
            status: "given",
            by: "Parent of " + s.name.split(" ")[0],
            relation: pick(["mother", "father"]),
            method: "paper",
          },
        },
        T,
      );
    await call("POST", "/api/roster/houses", { section: r.sec.id }, T);
    r.pins = (await call("POST", "/api/roster/pins", { students: r.students.map((s) => s.id) }, T)).pins;
    r.packs = ["science", "maths", "social"].map((s) => {
      const name = `${r.level}-${s}`;
      const pack = JSON.parse(fs.readFileSync(path.join(APP, "public/curriculum/cbse", name + ".json"), "utf8"));
      return { key: "cbse." + name, name, chapters: pack.chapters.map((c, i) => ({ id: c.id, n: i + 1 })) };
    });
    r.next = r.packs.map(() => 0); // next chapter to teach in each subject
    r.taught = [];
  }
  void office;
  // the school's teachers: who teaches which subject on each wall (monthly report: teacher hours)
  const wallId = (u) => walls.find((w) => w.username === u).id;
  await call(
    "POST",
    "/api/school/teachers",
    {
      teachers: [
        {
          name: "Mrs. Farah Khan",
          teaches: [
            { wall: wallId("room-10a"), subject: "science" },
            { wall: wallId("room-9b"), subject: "science" },
          ],
        },
        {
          name: "Mr. Ravi Kumar",
          teaches: [
            { wall: wallId("room-10a"), subject: "maths" },
            { wall: wallId("room-9b"), subject: "maths" },
          ],
        },
        {
          name: "Ms. Lakshmi Rao",
          teaches: [
            { wall: wallId("room-10a"), subject: "social" },
            { wall: wallId("room-10a"), subject: "all" },
          ],
        },
        {
          name: "Mr. Imran Ali",
          teaches: [
            { wall: wallId("room-9b"), subject: "social" },
            { wall: wallId("room-9b"), subject: "all" },
          ],
        },
      ],
    },
    T,
  );

  // four weeks of school days (Monday to Saturday)
  const tokens = new Map();
  const studentLogin = async (r, s) => {
    if (!tokens.has(s.id))
      tokens.set(
        s.id,
        "Student " +
          (await call("POST", "/api/student/login", { code: r.sec.code, student: s.id, pin: r.pins[s.id] })).token,
      );
    return tokens.get(s.id);
  };
  const result = (s, total = 5, extra = {}) => {
    const score = Math.max(0, Math.min(total, Math.round(total * (s.ability + (rand() - 0.5) * 0.3))));
    const hardTotal = total >= 8 ? 3 : 1;
    return {
      score,
      total,
      hard: score >= total - 1 ? hardTotal : 0,
      hardTotal,
      seconds: 60 + Math.round(rand() * 240),
      ...extra,
    };
  };
  let days = 0;
  for (let d = 0; d <= DEMO.weeks * 7; d++) {
    t = day0 + d * DAY;
    const dow = new Date(t + 5.5 * 3600 * 1000).getUTCDay(); // 0 = Sunday
    if (dow === 0) continue;
    days++;
    for (const r of rooms) {
      // two periods a day: the subjects take turns, a new chapter every third lesson of it
      for (const period of [0, 1]) {
        const si = (days * 2 + period) % 3;
        const p = r.packs[si];
        const ch = p.chapters[Math.min(r.next[si] >> 1, p.chapters.length - 1)];
        r.next[si]++;
        t = day0 + d * DAY + period * 50 * 60 * 1000;
        if (t + 40 * 60 * 1000 > today) continue;
        await call("POST", "/api/state", { app: `lesson:${p.key}.${ch.n}.1` }, r.W);
        t += 40 * 60 * 1000;
        await call("POST", "/api/state", { app: "menu" }, r.W);
        if (!r.taught.some((x) => x.p === p && x.ch === ch)) r.taught.push({ p, ch });
        // the class quiz at the end of the period (Class mastery)
        const avg = 0.55 + rand() * 0.4;
        await call(
          "POST",
          "/api/mastery",
          {
            lesson: `${p.key}.${ch.n}.1`,
            score: Math.round(5 * avg),
            total: 5,
            hard: avg > 0.75 ? 1 : 0,
            hardTotal: 1,
          },
          r.W,
        );
      }
      // practice: a few students on the wall in class, more at home in the evening
      const recent = r.taught.slice(-8);
      if (!recent.length) continue;
      const consented = r.students.slice(0, -2);
      t = day0 + d * DAY + 3 * 3600 * 1000;
      if (t > today) continue;
      for (const s of [pick(consented), pick(consented), pick(consented)]) {
        const { p, ch } = pick(recent);
        await call(
          "POST",
          "/api/wall/student-practice",
          { student: s.id, pack: p.key, chapter: ch.id, hints: 0, ...result(s) },
          r.W,
        );
      }
      t = day0 + d * DAY + 10 * 3600 * 1000; // 7 PM at home
      if (t > today) continue;
      for (const s of consented) {
        if (rand() > 0.35 + s.ability * 0.4) continue;
        const S = await studentLogin(r, s);
        const { p, ch } = pick(recent);
        const key = `${p.key}.${ch.id}`;
        s.sets = s.sets || {};
        s.sets[key] = (s.sets[key] || 0) + 1;
        // a chapter test once a student has practised a chapter three times
        const test = s.sets[key] === 4 && s.ability > 0.6;
        await call(
          "POST",
          "/api/student/practice",
          {
            pack: p.key,
            chapter: ch.id,
            hints: test ? 0 : Math.round(rand() * 2),
            ...result(s, test ? 10 : 5, test ? { test: true } : {}),
          },
          S,
        );
      }
    }
  }

  // homework, a unit test, teacher notes and parent letters, as of today
  t = today;
  for (const r of rooms) {
    const last = r.taught[r.taught.length - 1];
    await call(
      "POST",
      "/api/class/homework",
      {
        section: r.sec.id,
        homework: {
          pack: last.p.key,
          chapter: last.ch.id,
          sets: 2,
          due: dayKey(today + 3 * DAY, TZ),
          note: "Two sets before the weekend",
        },
      },
      r.W,
    );
    const ut = r.taught[Math.max(0, r.taught.length - 6)];
    await call(
      "POST",
      "/api/class/homework",
      { section: r.sec.id, homework: { pack: ut.p.key, chapter: ut.ch.id, sets: 1, due: dayKey(today - 2 * DAY, TZ) } },
      r.W,
    );
    const marks = {};
    for (const s of r.students)
      marks[s.id] =
        rand() < 0.05 ? "AB" : Math.max(4, Math.min(25, Math.round(25 * (s.ability + (rand() - 0.5) * 0.2))));
    await call(
      "POST",
      "/api/class/tests",
      { section: r.sec.id, test: { name: "Unit Test 1", date: dayKey(today - 9 * DAY, TZ), max: 25, marks } },
      r.W,
    );
    // the parent letters and teacher notes go to a few students with a good month, for the parent page
    r.featured = r.students
      .slice(0, -2)
      .sort((x, y) => y.ability - x.ability)
      .slice(2, 6);
    for (const [i, s] of r.featured.entries())
      await call(
        "POST",
        "/api/roster/students",
        {
          section: r.sec.id,
          students: [{ id: s.id, name: s.name, roll: String(r.students.indexOf(s) + 1), note: NOTES[i] }],
        },
        r.W,
      );
    r.parentCodes = (
      await call("POST", "/api/roster/parent-codes", { students: r.featured.map((s) => s.id) }, T)
    ).codes;
    // this week's timetable on the wall (My week)
    const monday = mondayOf(dayKey(today, TZ));
    const daysOfWeek = {};
    weekDays(monday).forEach((day, i) => {
      daysOfWeek[day] = [0, 1].map((k) => {
        const p = r.packs[(i * 2 + k) % 3];
        const c = p.chapters[Math.min((r.next[(i * 2 + k) % 3] >> 1) + 1, p.chapters.length - 1)];
        return `${p.key}.${c.n}.1`;
      });
    });
    await call("POST", "/api/schedule", { week: monday, days: daysOfWeek }, r.W);
  }
  await store.flush?.();

  const lines = [
    "MagicTouch demo school (made-up names and results, for showing the product only)",
    "",
    `School view login: ${DEMO.office} / ${DEMO.password}`,
    ...rooms.map((r) => `Wall login for ${r.label}: ${r.user} / ${DEMO.password}`),
    "",
  ];
  for (const r of rooms) {
    lines.push(`${r.label}: class code ${r.sec.code} (MagicTutor at /tutor/)`);
    r.students.forEach((s, i) =>
      lines.push(`  ${String(i + 1).padStart(2)}. ${s.name.padEnd(20)} PIN ${r.pins[s.id]}`),
    );
    lines.push("  Parent codes (parent page at /parent/):");
    for (const s of r.featured) lines.push(`    ${s.name.padEnd(20)} ${r.parentCodes[s.id]}`);
    lines.push("");
  }
  fs.writeFileSync(path.join(dir, "DEMO-LOGINS.txt"), lines.join("\n"));
  return { lines, rooms };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = path.join(APP, "demo-data");
  const force = process.argv.includes("--force");
  const serve = process.argv.includes("--serve");
  const have = fs.existsSync(path.join(dir, "store.json"));
  if (have && force) fs.rmSync(dir, { recursive: true, force: true });
  if (have && !force && !serve) {
    console.error("demo-data/ is already there. Use --force to build it again.");
    process.exit(1);
  }
  if (!have || force) {
    const { lines } = await buildDemo(dir, { log: console.error });
    console.log(lines.join("\n"));
    console.log("Saved in demo-data/DEMO-LOGINS.txt.");
  }
  if (serve) {
    const port = process.env.DEMO_PORT || "8092";
    console.log(`Demo school: http://localhost:${port}/  (logins in demo-data/DEMO-LOGINS.txt)`);
    spawn(process.execPath, [path.join(APP, "server/index.js")], {
      stdio: "inherit",
      env: { ...process.env, MT_DATA_DIR: dir, PORT: port, HTTPS_PORT: "0", MT_SIGNUP: "never" },
    }).on("exit", (code) => process.exit(code ?? 0));
  }
}
