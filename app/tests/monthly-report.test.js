// Monthly principal report (School view): teacher hours from the school's Teachers list, classes,
// weeks and attention (shared/monthly-report.js), and the server side: the Teachers list, a month's
// figures, and finished months frozen on the first look after they end (server/api.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildMonthlyReport,
  cleanTeachers,
  teachersFor,
  subjectOfApp,
  monthRange,
  shiftMonth,
  monthLabel,
  reportCsv,
} from "../public/shared/monthly-report.js";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";

test("months: range, shift and label", () => {
  assert.deepEqual(monthRange("2026-11"), ["2026-11-01", "2026-11-30"]);
  assert.deepEqual(monthRange("2028-02"), ["2028-02-01", "2028-02-29"]);
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(monthLabel("2026-11"), "November 2026");
});

test("teachers list: cleaned, walls checked, ids kept or made", () => {
  const list = cleanTeachers(
    [
      {
        id: "tabc12",
        name: "  Mrs. <b>Khan</b> ",
        teaches: [
          { wall: 2, subject: "science" },
          { wall: 2, subject: "science" },
        ],
      },
      { name: "Mr. Rao", teaches: [] },
    ],
    [2, 3],
  );
  assert.equal(list.length, 2);
  assert.equal(list[0].id, "tabc12");
  assert.equal(list[0].name, "Mrs. bKhan/b");
  assert.equal(list[0].teaches.length, 1, "the same wall and subject once");
  assert.match(list[1].id, /^t[a-z0-9]+$/);
  assert.equal(cleanTeachers([{ name: "", teaches: [] }], [2]), null, "a name is needed");
  assert.equal(cleanTeachers([{ name: "X", teaches: [{ wall: 9, subject: "maths" }] }], [2]), null, "unknown wall");
  assert.equal(cleanTeachers([{ name: "X", teaches: [{ wall: 2, subject: "art" }] }], [2]), null, "unknown subject");
  assert.equal(cleanTeachers("x", [2]), null);
});

test("who teaches: the subject teacher first, else the class teacher", () => {
  const T = [
    { id: "ta", name: "A", teaches: [{ wall: 2, subject: "science" }] },
    { id: "tb", name: "B", teaches: [{ wall: 2, subject: "all" }] },
  ];
  assert.deepEqual(teachersFor(T, 2, "science"), ["ta"]);
  assert.deepEqual(teachersFor(T, 2, "maths"), ["tb"]);
  assert.deepEqual(teachersFor(T, 3, "maths"), []);
  assert.equal(subjectOfApp("lesson:cbse.class-10-maths.2.1"), "maths");
  assert.equal(subjectOfApp("lesson:bse-tg.class-10-biology.1.1.2"), "biology");
  assert.equal(
    subjectOfApp("alphabets", () => "letters"),
    "early",
  );
  assert.equal(
    subjectOfApp("x", () => null),
    "other",
  );
});

const H = 3600;
const SNAP = {
  month: "2026-11",
  from: "2026-11-01",
  to: "2026-11-30",
  final: true,
  madeAt: "2026-12-01T03:00:00.000Z",
  school: "Maqsusi Kids",
  walls: [
    { id: 1, username: "office", role: "school" },
    { id: 2, username: "room-10a", label: "Class 10 A", role: "wall" },
    { id: 3, username: "room-9b", label: "Class 9 B", role: "wall" },
    { id: 4, username: "room-8c", label: "Class 8 C", role: "wall" },
  ],
  teachers: [
    {
      id: "tsci",
      name: "Mrs. Khan",
      teaches: [
        { wall: 2, subject: "science" },
        { wall: 3, subject: "science" },
      ],
    },
    { id: "tct", name: "Ms. Rao", teaches: [{ wall: 2, subject: "all" }] },
    { id: "tmath", name: "Mr. Kumar", teaches: [{ wall: 3, subject: "maths" }] },
    { id: "tmath2", name: "Mr. Ali", teaches: [{ wall: 3, subject: "maths" }] },
    { id: "tidle", name: "Ms. Idle", teaches: [] },
  ],
  usage: [
    { day: "2026-11-02", wall: 2, app: "lesson:cbse.class-10-science.1.1", sessions: 1, seconds: H },
    { day: "2026-11-03", wall: 2, app: "lesson:cbse.class-10-science.1.2.2", sessions: 1, seconds: H / 2 },
    { day: "2026-11-03", wall: 2, app: "lesson:cbse.class-10-maths.1.1", sessions: 1, seconds: H },
    { day: "2026-11-03", wall: 2, app: "ohms-law", sessions: 2, seconds: H / 2 },
    { day: "2026-11-10", wall: 3, app: "lesson:cbse.class-9-maths.1.1", sessions: 2, seconds: 2 * H },
    { day: "2026-11-10", wall: 3, app: "alphabets", sessions: 1, seconds: H / 4 },
    { day: "2026-11-10", wall: 1, app: "alphabets", sessions: 1, seconds: H },
  ],
  quizzes: [
    { wall: 2, lesson: "cbse.class-10-science.1.1", day: "2026-11-02" },
    { wall: 3, lesson: "cbse.class-9-maths.1.1", day: "2026-11-10" },
  ],
  practice: [
    { wall: 2, pack: "cbse.class-10-science", day: "2026-11-04", where: "home" },
    { wall: 2, pack: "cbse.class-10-science", day: "2026-11-04", where: "wall" },
    { wall: 3, pack: "cbse.class-9-maths", day: "2026-11-11", where: "app" },
  ],
  homework: [{ wall: 2, pack: "cbse.class-10-maths", day: "2026-11-05" }],
  tests: [{ wall: 2, day: "2026-11-20", marked: 30 }],
  papers: [{ wall: 3, pack: "cbse.class-9-science", day: "2026-11-06" }],
  planned: [
    { wall: 2, day: "2026-11-02", ref: "cbse.class-10-science.1.1" },
    { wall: 2, day: "2026-11-02", ref: "cbse.class-10-science.1.2" },
    { wall: 2, day: "2026-11-03", ref: "cbse.class-10-science.1.2" },
  ],
  mastery: { 2: { "cbse.class-10-science.1.1": 4, "cbse.class-10-maths.1.1": 1 }, 3: { "cbse.class-9-maths.1.1": 3 } },
  prev: { month: "2026-10", seconds: 4 * H, lessonSeconds: 3 * H, schoolDays: 3 },
};
const catalog = (app) => ({ "ohms-law": "science", alphabets: "letters" })[app];

test("teacher hours: subject teachers, the class teacher, shared walls and unlinked time", () => {
  const r = buildMonthlyReport(SNAP, catalog);
  const by = Object.fromEntries(r.teachers.map((t) => [t.name, t]));
  // Mrs. Khan: Class 10 A science lessons (1.5 h) + the Ohm's law activity (0.5 h)
  assert.equal(by["Mrs. Khan"].seconds, 2 * H);
  assert.equal(by["Mrs. Khan"].lessonSeconds, 1.5 * H);
  assert.equal(by["Mrs. Khan"].activitySeconds, 0.5 * H);
  assert.equal(by["Mrs. Khan"].periodsTaught, 2);
  assert.equal(by["Mrs. Khan"].chaptersTaught, 1);
  assert.equal(by["Mrs. Khan"].days, 2);
  assert.deepEqual(by["Mrs. Khan"].classes, ["Class 10 A"]);
  assert.equal(by["Mrs. Khan"].practice, 2);
  // My week: 3 periods planned, 1.1 on the 2nd and 1.2 on the 3rd were opened that day
  assert.equal(by["Mrs. Khan"].planned, 3);
  assert.equal(by["Mrs. Khan"].plannedTaught, 2);
  assert.equal(by["Mrs. Khan"].plannedPct, 67);
  assert.equal(by["Mrs. Khan"].mastery.strong, 1);
  // Ms. Rao is the class teacher of 10 A: she gets its maths (no maths teacher listed there)
  assert.equal(by["Ms. Rao"].seconds, H);
  assert.equal(by["Ms. Rao"].homework, 1);
  // two maths teachers listed for 9 B share its maths time
  assert.equal(by["Mr. Kumar"].seconds, H);
  assert.equal(by["Mr. Ali"].seconds, H);
  assert.equal(by["Mr. Kumar"].quizzes, 0.5);
  assert.equal(by["Ms. Idle"].seconds, 0);
  // 9 B's science paper is Mrs. Khan's; its early-years time has no teacher; the school login is not a class
  assert.equal(by["Mrs. Khan"].papers, 1);
  assert.equal(r.unlinked.seconds, H / 4);
  assert.equal(r.unlinked.papers, 0);
  // every second of class-wall time is somewhere
  const sum = r.teachers.reduce((a, t) => a + t.seconds, 0) + r.unlinked.seconds;
  assert.equal(sum, r.totals.seconds);
  assert.equal(r.totals.seconds, 5.25 * H);
  assert.equal(r.teachers[0].name, "Mrs. Khan", "most hours first");
});

test("totals, classes, weeks and attention", () => {
  const r = buildMonthlyReport(SNAP, catalog);
  assert.equal(r.label, "November 2026");
  assert.equal(r.totals.walls, 3);
  assert.equal(r.totals.wallsUsed, 2);
  assert.equal(r.totals.schoolDays, 3);
  assert.equal(r.totals.lessons, 5);
  assert.equal(r.totals.chaptersTaught, 3);
  assert.deepEqual(r.totals.practiceWhere, { wall: 1, app: 1, home: 1 });
  assert.equal(r.totals.tests, 1);
  assert.equal(r.totals.teachers, 5);
  assert.equal(r.totals.teachersActive, 4);
  const c10 = r.classes.find((c) => c.name === "Class 10 A");
  assert.equal(c10.seconds, 3 * H);
  assert.deepEqual(c10.teachers.sort(), ["Mrs. Khan", "Ms. Rao"]);
  assert.equal(c10.mastery.checked, 2);
  // November 2026 starts on a Sunday: week 1 is the 1st alone
  assert.equal(r.weeks[0].label, "Week 1 (1 Nov)");
  assert.equal(r.weeks[1].label, "Week 2 (2–8 Nov)");
  assert.equal(r.weeks[1].seconds, 3 * H);
  assert.equal(
    r.weeks.reduce((a, w) => a + w.seconds, 0),
    r.totals.seconds,
  );
  const text = r.attention.map((a) => a.text).join("\n");
  assert.match(text, /Class 8 C: the wall was not used/);
  assert.match(text, /Ms\. Idle: no teaching time/);
  const csv = reportCsv(r);
  assert.match(csv, /^MagicTouch monthly report,November 2026,Maqsusi Kids/);
  assert.match(csv, /Mrs\. Khan,2\.00,1\.50,0\.50,2,Class 10 A/);
  assert.match(csv, /Not linked to a teacher,0\.25/);
});

test("no teachers listed: everything is unlinked and the report says so", () => {
  const r = buildMonthlyReport({ ...SNAP, teachers: [] }, catalog);
  assert.equal(r.teachers.length, 0);
  assert.equal(r.unlinked.seconds, r.totals.seconds);
  assert.match(r.attention[0].text, /No teachers are listed yet/);
  const empty = buildMonthlyReport({ month: "2026-11" });
  assert.equal(empty.totals.seconds, 0);
  assert.equal(empty.weeks.length, 6, "Sunday the 1st, then five Mondays");
});

// ── server ──
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-month-"));
  let t = Date.parse("2026-11-10T04:00:00Z"); // 9:30 am in India
  const clock = { now: () => t, set: (iso) => (t = Date.parse(iso)), advance: (ms) => (t += ms) };
  const store = createFileStore(path.join(dir, "store.json"));
  const api = createApi({ store, now: clock.now, log: { error() {} } });
  const call = (method, p, body, token) => {
    const [pathname, qs] = p.split("?");
    return api.handle({
      method,
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs || "")),
      body,
      ip: "1.1.1.1",
      headers: {
        ...(token ? { authorization: "Bearer " + token } : {}),
        "x-mt-client": "wall",
      },
    });
  };
  return { store, call, clock };
}

test("server: teachers list, this month so far, and last month frozen on the first look", async () => {
  const { call, clock, store } = setup();
  const admin = (await call("POST", "/api/auth/signup", { username: "office", password: "principal1" })).body.token;
  await call(
    "POST",
    "/api/school/accounts",
    { username: "room-10a", label: "Class 10 A", password: "classroom1" },
    admin,
  );
  const wall = (await call("POST", "/api/auth/login", { username: "room-10a", password: "classroom1" })).body.token;
  const wallId = (await call("GET", "/api/school/teachers", null, admin)).body.walls.find(
    (w) => w.username === "room-10a",
  ).id;

  assert.equal((await call("GET", "/api/school/teachers", null, wall)).status, 403);
  assert.equal((await call("POST", "/api/school/teachers", { teachers: [] }, wall)).status, 403);
  const bad = await call(
    "POST",
    "/api/school/teachers",
    { teachers: [{ name: "X", teaches: [{ wall: 99, subject: "maths" }] }] },
    admin,
  );
  assert.equal(bad.status, 400);
  const saved = await call(
    "POST",
    "/api/school/teachers",
    { teachers: [{ name: "Mrs. Khan", teaches: [{ wall: wallId, subject: "science" }] }] },
    admin,
  );
  assert.equal(saved.status, 200);
  assert.equal(saved.body.teachers[0].name, "Mrs. Khan");

  // a 40-minute science lesson and a class quiz in November
  await call("POST", "/api/state", { app: "lesson:cbse.class-10-science.1.1" }, wall);
  for (let i = 0; i < 40; i++) {
    clock.advance(60_000);
    await call("GET", "/api/state", {}, wall);
  }
  await call("POST", "/api/state", { app: "menu" }, wall);
  await call(
    "POST",
    "/api/mastery",
    { lesson: "cbse.class-10-science.1.1", score: 5, total: 6, hard: 1, hardTotal: 1 },
    wall,
  );

  let list = (await call("GET", "/api/school/reports", null, admin)).body;
  assert.equal(list.current, "2026-11");
  assert.deepEqual(list.months, [], "nothing is frozen while the month runs");
  const live = (await call("GET", "/api/school/report?month=2026-11", null, admin)).body.report;
  assert.equal(live.final, false);
  assert.equal(live.usage.length, 1);
  assert.equal(live.quizzes.length, 1);
  assert.equal(buildMonthlyReport(live).teachers[0].seconds, 40 * 60);
  assert.equal((await call("GET", "/api/school/report?month=2026-12", null, admin)).status, 400, "not a future month");
  assert.equal((await call("GET", "/api/school/report?month=nov", null, admin)).status, 400);
  assert.equal((await call("GET", "/api/school/report?month=2026-11", null, wall)).status, 403);

  // December: the first look freezes November; a later change of teachers does not alter it
  clock.set("2026-12-02T04:00:00Z");
  list = (await call("GET", "/api/school/reports", null, admin)).body;
  assert.equal(list.current, "2026-12");
  assert.deepEqual(
    list.months.map((m) => m.month),
    ["2026-11"],
  );
  await call("POST", "/api/school/teachers", { teachers: [] }, admin);
  const frozen = (await call("GET", "/api/school/report?month=2026-11", null, admin)).body.report;
  assert.equal(frozen.final, true);
  assert.equal(frozen.teachers[0].name, "Mrs. Khan");
  assert.equal(frozen.prev.month, "2026-10");
  assert.deepEqual(await store.listMonthlyReports().then((l) => l.map((x) => x.month)), ["2026-11"]);
});
