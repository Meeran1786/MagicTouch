import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import {
  parentConsentProblems,
  weekSummary,
  testSummary,
  taughtInClass,
  recentPractice,
} from "../public/shared/parent.js";
import { PARENT_TEXT } from "../public/parent/parent-text.js";

test("parent page rules: answers, week, marks, taught in class, recent", () => {
  assert.deepEqual(parentConsentProblems({ status: "given", by: "Salma", relation: "mother" }), []);
  assert.equal(parentConsentProblems({ status: "pending", by: "", relation: "aunt" }).length, 3);
  const work = {
    "cbse.class-10-science.electricity": [
      { day: "2026-11-30", seconds: 60, score: 3, total: 5 },
      { day: "2026-12-07", seconds: 120, score: 4, total: 5 },
    ],
    "cbse.class-10-maths.real-numbers": [{ day: "2026-12-08", seconds: 90, score: 5, total: 5, where: "wall" }],
  };
  assert.deepEqual(weekSummary(work, "2026-12-07", "2026-11-30"), {
    sets: 2,
    minutes: 4,
    days: ["2026-12-07", "2026-12-08"],
    lastSets: 1,
  });
  const tests = [
    { name: "UT1", date: "2026-11-20", max: 20, marks: { a: 15, b: 10, c: "AB" } },
    { name: "UT2", date: "2026-12-05", max: 25, marks: { a: "AB", b: 20 } },
    { name: "UT0", date: "2026-11-01", max: 25, marks: { b: 20 } },
  ];
  assert.deepEqual(
    testSummary(tests, "a").map((t) => [t.name, t.percent, t.classPercent]),
    [
      ["UT2", null, 80],
      ["UT1", 75, 63],
    ],
  );
  const sec = { board: "cbse", level: "class-10" };
  const rows = [
    { day: "2026-12-07", app: "lesson:cbse.class-10-science.electricity.1" },
    { day: "2026-12-07", app: "lesson:cbse.class-10-science.electricity.2" },
    { day: "2026-12-08", app: "lesson:cbse.class-9-science.motion.1" },
    { day: "2026-12-08", app: "drawing" },
    { day: "2026-11-01", app: "lesson:cbse.class-10-maths.real-numbers.1" },
  ];
  assert.deepEqual(taughtInClass(rows, sec, "2026-12-02"), [
    { day: "2026-12-07", pack: "cbse.class-10-science", chapter: "electricity" },
  ]);
  const recent = recentPractice(work, 2);
  assert.deepEqual(
    recent.map((r) => [r.chapter, r.day, r.where]),
    [
      ["real-numbers", "2026-12-08", "wall"],
      ["electricity", "2026-12-07", "app"],
    ],
  );
});

test("parent page words are translated in pure script", () => {
  const latin = /[A-Za-z]/;
  const script = { "hi-IN": /[ऀ-ॿ]/, "te-IN": /[ఀ-౿]/, "ur-IN": /[؀-ۿ]/ };
  const keys = Object.keys(PARENT_TEXT["hi-IN"]);
  assert.ok(keys.length > 40);
  for (const l of Object.keys(script)) {
    assert.deepEqual(Object.keys(PARENT_TEXT[l]).sort(), keys.slice().sort(), `${l} has every line`);
    for (const [en, v] of Object.entries(PARENT_TEXT[l])) {
      assert.ok(script[l].test(v), `${l}: ${en}`);
      const placeholders = (en.match(/\{\w+\}/g) || []).sort();
      assert.deepEqual((v.match(/\{\w+\}/g) || []).sort(), placeholders, `${l} keeps {…}: ${en}`);
      assert.ok(!latin.test(v.replace(/\{\w+\}/g, "")), `${l} has no Latin letters: ${v}`);
    }
  }
});

test("parent API: sign in with the letter's code, consent online, progress, erasure", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-par-"));
  const file = path.join(dir, "store.json");
  const store = createFileStore(file);
  const t = Date.parse("2026-12-08T05:00:00Z");
  const api = createApi({ store, now: () => t, log: { error() {} } });
  const call = (method, p, body, auth, ip = "1.2.3.4") => {
    const [pathname, qs] = p.split("?");
    return api.handle({
      method,
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs || "")),
      body,
      headers: auth ? { authorization: auth } : {},
      ip,
    });
  };
  const T =
    "Bearer " + (await call("POST", "/api/auth/signup", { username: "office", password: "classroom1" })).body.token;
  const officeId = (await call("GET", "/api/roster", null, T)).body.me;
  const sec = (
    await call(
      "POST",
      "/api/roster/sections",
      { section: { name: "10-A", board: "cbse", level: "class-10", wall: officeId } },
      T,
    )
  ).body.section;
  const [a, b] = (
    await call(
      "POST",
      "/api/roster/students",
      {
        section: sec.id,
        students: [
          { roll: "1", name: "Aarav" },
          { roll: "2", name: "Fatima" },
        ],
      },
      T,
    )
  ).body.students;
  const codes = (await call("POST", "/api/roster/parent-codes", { students: [a.id, b.id] }, T)).body.codes;

  // a wrong code, then the right one typed with a dash and lower case
  assert.equal((await call("POST", "/api/parent/login", { code: "ABCDE-FGHJK" })).status, 404);
  const typed = (codes[a.id].slice(0, 5) + "-" + codes[a.id].slice(5)).toLowerCase();
  const login = await call("POST", "/api/parent/login", { code: typed });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal(login.body.child.name, "Aarav");
  const P = "Parent " + login.body.token;
  assert.equal((await call("GET", "/api/parent/child", null, T)).status, 401, "a wall login is not a parent");

  // before consent: only the question
  let child = (await call("GET", "/api/parent/child", null, P)).body;
  assert.equal(child.consent.status, "pending");
  assert.equal(child.progress, undefined);
  assert.equal(
    (await call("POST", "/api/parent/consent", { status: "withdrawn", by: "S", relation: "mother" }, P)).status,
    400,
  );
  const yes = await call("POST", "/api/parent/consent", { status: "given", by: "Salma", relation: "mother" }, P);
  assert.equal(yes.status, 200, JSON.stringify(yes.body));
  const hist = (await call("GET", `/api/roster/consent?student=${a.id}`, null, T)).body.history;
  assert.equal(hist.at(-1).method, "parent-link");
  assert.equal(hist.at(-1).by, "Salma");

  // practice, homework, a test, a lesson on the wall and the teacher's note
  const pack = "cbse.class-10-science";
  await call(
    "POST",
    "/api/class/homework",
    { section: sec.id, homework: { pack, chapter: "electricity", sets: 1, due: "2026-12-10" } },
    T,
  );
  await call(
    "POST",
    "/api/wall/student-practice",
    { student: a.id, pack, chapter: "electricity", score: 4, total: 5, hard: 1, hardTotal: 1, hints: 0, seconds: 120 },
    T,
  );
  await call(
    "POST",
    "/api/roster/consent",
    { student: b.id, consent: { status: "given", by: "R", relation: "father", method: "paper" } },
    T,
  );
  await call(
    "POST",
    "/api/class/tests",
    { section: sec.id, test: { name: "Unit Test 1", date: "2026-12-05", max: 20, marks: { [a.id]: 16, [b.id]: 12 } } },
    T,
  );
  await store.addUsage({
    day: "2026-12-08",
    userId: officeId,
    app: "lesson:cbse.class-10-science.electricity.2",
    sessions: 1,
    seconds: 600,
  });
  const note = await call(
    "POST",
    "/api/roster/students",
    { section: sec.id, students: [{ id: a.id, name: "Aarav", roll: "1", note: "Asks good questions in class." }] },
    T,
  );
  assert.equal(note.body.students[0].note, "Asks good questions in class.");

  child = (await call("GET", "/api/parent/child", null, P)).body;
  const pr = child.progress;
  assert.equal(pr.subjects[pack].electricity.sets, 1);
  assert.equal(pr.homework[0].status.done, true);
  assert.deepEqual(
    pr.tests.map((x) => [x.name, x.percent, x.classPercent]),
    [["Unit Test 1", 80, 70]],
  );
  assert.deepEqual(pr.inClass, [{ day: "2026-12-08", pack, chapter: "electricity" }]);
  assert.equal(pr.note.text, "Asks good questions in class.");
  assert.equal(pr.week.sets, 1);
  assert.ok(!JSON.stringify(child).includes("Fatima"), "nothing about other children");

  // the parent changes their mind: practice, marks and the note go
  const no = await call("POST", "/api/parent/consent", { status: "withdrawn", by: "Salma", relation: "mother" }, P);
  assert.equal(no.status, 200);
  child = (await call("GET", "/api/parent/child", null, P)).body;
  assert.equal(child.progress, undefined);
  assert.deepEqual((await call("GET", `/api/class/tests?section=${sec.id}`, null, T)).body.tests[0].marks, {
    [b.id]: 12,
  });
  const st = (await call("GET", `/api/roster/students?section=${sec.id}`, null, T)).body.students.find(
    (x) => x.id === a.id,
  );
  assert.equal(st.note, "");

  // a new letter ends the old sign-in
  await call("POST", "/api/roster/parent-codes", { students: [a.id] }, T);
  assert.equal((await call("GET", "/api/parent/child", null, P)).status, 401);

  // too many wrong codes from one network
  for (let i = 0; i < 10; i++) await call("POST", "/api/parent/login", { code: "ABCDEFGHJK" }, null, "9.9.9.9");
  assert.equal((await call("POST", "/api/parent/login", { code: codes[b.id] }, null, "9.9.9.9")).status, 429);

  // removing the child removes the parent's sign-in too
  const P2 = "Parent " + (await call("POST", "/api/parent/login", { code: codes[b.id] })).body.token;
  assert.equal((await call("GET", "/api/parent/child", null, P2)).status, 200);
  await call("POST", "/api/roster/students/delete", { id: b.id }, T);
  assert.equal((await call("GET", "/api/parent/child", null, P2)).status, 401);
  await store.flush();
  assert.ok(!fs.readFileSync(file, "utf8").includes("Fatima"));
});
