import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import {
  setPoints,
  weekStreak,
  weekPoints,
  splitHouses,
  houseTable,
  chapterTestProblems,
} from "../public/shared/rewards.js";

test("points, streaks, houses and chapter test checks", () => {
  assert.equal(setPoints({ score: 3, total: 5 }), 3);
  assert.equal(setPoints({ score: 5, total: 5 }), 7);
  assert.equal(setPoints({ score: 10, total: 10, test: true }), 24);
  const sets = (day, n) => Array.from({ length: n }, () => ({ day, score: 4, total: 5 }));
  // weeks of 2026-11-23, 11-30 and 12-07 (Mondays)
  const work = { k: [...sets("2026-11-24", 3), ...sets("2026-12-01", 4), ...sets("2026-12-08", 1)] };
  assert.deepEqual(
    weekStreak(work, "2026-12-09"),
    { weeks: 2, thisWeek: 1, need: 2 },
    "last week's streak still stands",
  );
  work.k.push(...sets("2026-12-09", 2));
  assert.deepEqual(weekStreak(work, "2026-12-09"), { weeks: 3, thisWeek: 3, need: 0 });
  assert.equal(weekStreak({ k: sets("2026-11-24", 5) }, "2026-12-09").weeks, 0, "a gap ends it");
  assert.equal(weekPoints(work, "2026-12-09"), 12);
  const split = splitHouses([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e" }]);
  assert.deepEqual(Object.values(split), [0, 1, 2, 3, 0]);
  const teams = [
    { name: "Peacocks", mascot: "🦚" },
    { name: "Tigers", mascot: "🐅" },
    { name: "Elephants", mascot: "🐘" },
    { name: "Parrots", mascot: "🦜" },
  ];
  assert.deepEqual(
    houseTable(
      [
        { house: 0, points: 5 },
        { house: 0, points: 7 },
        { house: 2, points: 3 },
        { house: null, points: 9 },
      ],
      teams,
    ).map((h) => [h.name, h.points, h.members]),
    [
      ["Peacocks", 12, 2],
      ["Tigers", 0, 0],
      ["Elephants", 3, 1],
      ["Parrots", 0, 0],
    ],
  );
  assert.deepEqual(chapterTestProblems({ test: true, total: 10, hints: 0 }), []);
  assert.equal(chapterTestProblems({ test: true, total: 5, hints: 1 }).length, 2);
});

test("houses API: split, points from practice and tests, report, wall and parent page", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-rw-"));
  const store = createFileStore(path.join(dir, "store.json"));
  const t = Date.parse("2026-12-08T05:00:00Z");
  const api = createApi({ store, now: () => t, log: { error() {} } });
  const call = (method, p, body, auth) => {
    const [pathname, qs] = p.split("?");
    return api.handle({
      method,
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs || "")),
      body: body || {},
      headers: auth ? { authorization: auth } : {},
    });
  };
  const T =
    "Bearer " + (await call("POST", "/api/auth/signup", { username: "office", password: "classroom1" })).body.token;
  const wall = (await call("GET", "/api/roster", null, T)).body.me;
  const sec = (
    await call("POST", "/api/roster/sections", { section: { name: "10-A", board: "cbse", level: "class-10", wall } }, T)
  ).body.section;
  const list = (
    await call(
      "POST",
      "/api/roster/students",
      {
        section: sec.id,
        students: ["Aarav", "Fatima", "Sai", "Priya", "Ravi"].map((name, i) => ({ roll: String(i + 1), name })),
      },
      T,
    )
  ).body.students;
  for (const s of list)
    await call(
      "POST",
      "/api/roster/consent",
      { student: s.id, consent: { status: "given", by: "P", relation: "father", method: "paper" } },
      T,
    );
  const split = (await call("POST", "/api/roster/houses", { section: sec.id }, T)).body.students;
  assert.deepEqual(
    split.map((s) => s.house),
    [0, 1, 2, 3, 0],
  );
  // a teacher moves Ravi to the Parrots, and a bad house is refused
  await call(
    "POST",
    "/api/roster/students",
    { section: sec.id, students: [{ id: list[4].id, name: "Ravi", roll: "5", house: 3 }] },
    T,
  );
  assert.equal(
    (
      await call(
        "POST",
        "/api/roster/students",
        { section: sec.id, students: [{ id: list[4].id, name: "Ravi", roll: "5", house: 7 }] },
        T,
      )
    ).status,
    400,
  );
  const pack = "cbse.class-10-science";
  const body = (score, total = 5, extra = {}) => ({
    pack,
    chapter: "electricity",
    score,
    total,
    hard: 1,
    hardTotal: 1,
    hints: 0,
    seconds: 60,
    ...extra,
  });
  const w1 = await call("POST", "/api/wall/student-practice", { student: list[0].id, ...body(5) }, T);
  assert.equal(w1.body.points, 7);
  assert.equal(w1.body.house.name, "Peacocks");
  // a chapter test from MagicTutor: double points, no hints, at least 8 questions
  const pins = (await call("POST", "/api/roster/pins", { students: [list[1].id] }, T)).body.pins;
  const S =
    "Student " +
    (await call("POST", "/api/student/login", { code: sec.code, student: list[1].id, pin: pins[list[1].id] })).body
      .token;
  assert.equal((await call("POST", "/api/student/practice", body(5, 5, { test: true }), S)).status, 400);
  const tst = await call("POST", "/api/student/practice", body(9, 10, { test: true }), S);
  assert.equal(tst.status, 200, JSON.stringify(tst.body));
  assert.equal(tst.body.points, 18);
  assert.equal(tst.body.results.at(-1).test, true);
  const wk = (await call("GET", "/api/student/week", null, S)).body;
  assert.equal(wk.points, 18);
  assert.equal(wk.house.name, "Tigers");
  assert.equal(wk.streak.need, 2);

  const houses = (await call("GET", `/api/class/houses?section=${sec.id}`, null, T)).body.houses;
  assert.deepEqual(
    houses.map((h) => [h.name, h.points, h.members]),
    [
      ["Peacocks", 7, 1],
      ["Tigers", 18, 1],
      ["Elephants", 0, 1],
      ["Parrots", 0, 2],
    ],
  );
  const rep = (await call("GET", `/api/class/report?section=${sec.id}&pack=${pack}`, null, T)).body;
  assert.equal(rep.houses[1].points, 18);
  assert.equal(rep.students[1].points, 18);
  const ws = (await call("GET", `/api/wall/students?pack=${pack}`, null, T)).body;
  assert.equal(ws.houses[0].points, 7);
  assert.equal(ws.students[0].house, 0);

  const codes = (await call("POST", "/api/roster/parent-codes", { students: [list[1].id] }, T)).body.codes;
  const P = "Parent " + (await call("POST", "/api/parent/login", { code: codes[list[1].id] })).body.token;
  const pr = (await call("GET", "/api/parent/child", null, P)).body.progress;
  assert.equal(pr.points, 18);
  assert.equal(pr.house.name, "Tigers");
});
