import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import {
  assignmentProblems,
  assignmentStatus,
  testProblems,
  needsHelpFirst,
  toCsv,
  markPercent,
} from "../public/shared/classwork.js";

const SEC = { board: "cbse", level: "class-10" };

test("homework checks and status", () => {
  const a = {
    pack: "cbse.class-10-science",
    chapter: "electricity",
    sets: 2,
    due: "2026-12-10",
    created: "2026-12-07T05:00:00Z",
  };
  assert.deepEqual(assignmentProblems(a, SEC), []);
  assert.equal(assignmentProblems({ ...a, pack: "cbse.class-9-science" }, SEC).length, 1);
  assert.equal(assignmentProblems({ ...a, sets: 9, due: "soon" }, SEC).length, 2);
  const r = (day) => ({ day });
  assert.deepEqual(assignmentStatus(a, [r("2026-12-06"), r("2026-12-08")], "2026-12-09"), {
    sets: 1,
    need: 2,
    done: false,
    late: false,
    overdue: false,
  });
  assert.equal(assignmentStatus(a, [r("2026-12-08")], "2026-12-11").overdue, true);
  assert.deepEqual(assignmentStatus(a, [r("2026-12-08"), r("2026-12-12")], "2026-12-12"), {
    sets: 2,
    need: 2,
    done: true,
    late: true,
    overdue: false,
  });
});

test("test marks checks, percentages, help order and CSV", () => {
  assert.deepEqual(testProblems({ name: "Unit Test 1", date: "2026-12-05", max: 25, marks: { a: 20.5, b: "AB" } }), []);
  assert.equal(testProblems({ name: "", date: "x", max: 0 }).length, 3);
  assert.equal(testProblems({ name: "T", date: "2026-12-05", max: 25, marks: { a: 26 } }).length, 1);
  assert.equal(testProblems({ name: "T", date: "2026-12-05", max: 25, marks: { a: 20.3 } }).length, 1);
  assert.equal(markPercent(20, 25), 80);
  assert.equal(markPercent("AB", 25), null);
  const order = needsHelpFirst(
    [
      { name: "A", levels: { x: 3, y: 3 }, week: 2 },
      { name: "B", levels: { x: 1 }, week: 0 },
      { name: "C", levels: { x: 1 }, week: 3 },
    ],
    ["x", "y"],
  ).map((r) => r.name);
  assert.deepEqual(order, ["B", "C", "A"]);
  assert.equal(
    toCsv([
      ["Name", "Note"],
      ["Aarav, S", 'says "hi"'],
    ]),
    '﻿Name,Note\r\n"Aarav, S","says ""hi"""',
  );
});

test("classwork API: homework, report, marks, rights and erasure", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-cw-"));
  const file = path.join(dir, "store.json");
  const store = createFileStore(file);
  let t = Date.parse("2026-12-07T05:00:00Z");
  const api = createApi({ store, now: () => t, log: { error() {} } });
  const call = (method, p, body, auth) => {
    const [pathname, qs] = p.split("?");
    return api.handle({
      method,
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs || "")),
      body,
      headers: auth ? { authorization: auth } : {},
    });
  };
  const T =
    "Bearer " + (await call("POST", "/api/auth/signup", { username: "office", password: "classroom1" })).body.token;
  await call("POST", "/api/school/accounts", { username: "room-9b", password: "classroom1" }, T);
  const W2 =
    "Bearer " + (await call("POST", "/api/auth/login", { username: "room-9b", password: "classroom1" })).body.token;
  const officeId = (await call("GET", "/api/roster", null, T)).body.me;
  const sec = (
    await call(
      "POST",
      "/api/roster/sections",
      { section: { name: "10-A", board: "cbse", level: "class-10", wall: officeId } },
      T,
    )
  ).body.section;
  const [a, b, c] = (
    await call(
      "POST",
      "/api/roster/students",
      {
        section: sec.id,
        students: [
          { roll: "1", name: "Aarav" },
          { roll: "2", name: "Fatima" },
          { roll: "3", name: "Sai" },
        ],
      },
      T,
    )
  ).body.students;
  for (const s of [a, b])
    await call(
      "POST",
      "/api/roster/consent",
      { student: s.id, consent: { status: "given", by: "P", relation: "mother", method: "paper" } },
      T,
    );
  const pack = "cbse.class-10-science";
  const hw = await call(
    "POST",
    "/api/class/homework",
    {
      section: sec.id,
      homework: { pack, chapter: "electricity", sets: 1, due: "2026-12-09", note: "Before Wednesday" },
    },
    T,
  );
  assert.equal(hw.status, 200, JSON.stringify(hw.body));
  assert.equal(
    (
      await call(
        "POST",
        "/api/class/homework",
        { section: sec.id, homework: { pack, chapter: "electricity", sets: 1, due: "2026-12-09" } },
        W2,
      )
    ).status,
    403,
  );

  // Aarav does it on the wall
  const wp = await call(
    "POST",
    "/api/wall/student-practice",
    { student: a.id, pack, chapter: "electricity", score: 4, total: 5, hard: 1, hardTotal: 1, hints: 0, seconds: 100 },
    T,
  );
  assert.equal(wp.status, 200, JSON.stringify(wp.body));
  const list = (await call("GET", `/api/class/homework?section=${sec.id}`, null, T)).body.homework;
  assert.equal(list[0].done, 1);
  assert.equal(list[0].of, 2, "only students with consent count");

  const rep = (await call("GET", `/api/class/report?section=${sec.id}&pack=${pack}`, null, T)).body;
  assert.deepEqual(
    rep.students.map((s) => [s.name, s.levels.electricity || 0, s.homework[hw.body.homework.id].done]),
    [
      ["Aarav", 3, true],
      ["Fatima", 0, false],
    ],
  );
  assert.equal(rep.waiting, 1);
  assert.equal(rep.students[0].week.sets, 1);
  assert.equal((await call("GET", `/api/class/report?section=${sec.id}&pack=cbse.class-9-maths`, null, T)).status, 400);

  // marks: kept only for students with consent
  const tst = await call(
    "POST",
    "/api/class/tests",
    {
      section: sec.id,
      test: { name: "Unit Test 1", date: "2026-12-05", max: 25, marks: { [a.id]: 21, [b.id]: "AB", [c.id]: 10 } },
    },
    T,
  );
  assert.equal(tst.status, 200, JSON.stringify(tst.body));
  assert.deepEqual(tst.body.test.marks, { [a.id]: 21, [b.id]: "AB" });

  // the student sees the homework as done
  const pins = (await call("POST", "/api/roster/pins", { students: [a.id] }, T)).body.pins;
  const S =
    "Student " +
    (await call("POST", "/api/student/login", { code: sec.code, student: a.id, pin: pins[a.id] })).body.token;
  const mine = (await call("GET", "/api/student/homework", null, S)).body.homework;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].status.done, true);
  assert.equal(mine[0].note, "Before Wednesday");

  // removing Aarav takes his marks out of the test too
  await call("POST", "/api/roster/students/delete", { id: a.id }, T);
  const tests = (await call("GET", `/api/class/tests?section=${sec.id}`, null, T)).body.tests;
  assert.deepEqual(tests[0].marks, { [b.id]: "AB" });
  await store.flush();
  assert.ok(!fs.readFileSync(file, "utf8").includes(a.id + '":21'));
  t += 1000;
});
