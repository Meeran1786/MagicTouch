import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import { makePin, pinOk, packFits, sameAnswer, upNext, practiceProblems, TUTOR } from "../public/shared/tutor.js";

test("PINs are 4 digits and never an easy one", () => {
  for (let i = 0; i < 500; i++) {
    const p = makePin(crypto.randomInt);
    assert.ok(pinOk(p), p);
    assert.doesNotMatch(p, /^(\d)\1+$/);
    assert.ok(!"0123456789".includes(p) && !"9876543210".includes(p), p);
  }
  assert.equal(pinOk("12a4"), false);
});

test("packs fit a section by board and class, never a neighbouring class", () => {
  const s = { board: "cbse", level: "class-1" };
  assert.equal(packFits("cbse.class-1-maths", s), true);
  assert.equal(packFits("cbse.class-10-maths", s), false);
  assert.equal(packFits("bse-tg.class-1-maths", s), false);
});

test("typed answers are compared leniently", () => {
  assert.ok(sameAnswer(" Photo-synthesis ", "photosynthesis"));
  assert.ok(sameAnswer("mitochondria", "Mitochondria (the powerhouse)"));
  assert.ok(sameAnswer("ohm", "ohm / Ω"));
  assert.ok(!sameAnswer("", "anything"));
  assert.ok(!sameAnswer("volt", "ampere"));
});

test("up next: this week's planned chapter first, else the first one not Proficient", () => {
  const ch = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.equal(upNext(ch, {}, ["c"]), "c");
  assert.equal(upNext(ch, { c: 4 }, ["c"]), "a");
  assert.equal(upNext(ch, { a: 3, b: 1 }), "b");
  assert.equal(upNext(ch, { a: 3, b: 4, c: 3 }), null);
});

test("practice results are checked", () => {
  assert.deepEqual(practiceProblems({ score: 4, total: 5, hard: 1, hardTotal: 1, hints: 0, seconds: 120 }), []);
  assert.equal(practiceProblems({ score: 6, total: 5, hard: 0, hardTotal: 0, hints: 0, seconds: 1 }).length, 1);
  assert.equal(practiceProblems({ score: 1, total: 5, hard: 0, hardTotal: 0, hints: -1, seconds: 99999 }).length, 2);
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-tutor-"));
  const file = path.join(dir, "store.json");
  const store = createFileStore(file);
  let t = Date.parse("2026-12-07T05:00:00Z");
  const clock = { now: () => t, advance: (ms) => (t += ms) };
  const api = createApi({ store, now: clock.now, log: { error() {} } });
  const call = (method, p, body, auth) => {
    const [pathname, qs] = p.split("?");
    return api.handle({
      method,
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs || "")),
      body,
      ip: "10.0.0.5",
      headers: auth ? { authorization: auth } : {},
    });
  };
  return { file, store, call, clock };
}

test("MagicTutor end to end: cards, consent gate, sign-in, practice, levels, withdrawal and erasure", async () => {
  const { call, clock, store, file } = setup();
  const office = (await call("POST", "/api/auth/signup", { username: "office", password: "classroom1" })).body.token;
  const T = "Bearer " + office;
  const sec = (
    await call("POST", "/api/roster/sections", { section: { name: "10-A", board: "cbse", level: "class-10" } }, T)
  ).body.section;
  const [aarav, fatima] = (
    await call(
      "POST",
      "/api/roster/students",
      {
        section: sec.id,
        students: [
          { roll: "1", name: "Aarav Sharma" },
          { roll: "2", name: "Fatima Begum" },
        ],
      },
      T,
    )
  ).body.students;
  await call(
    "POST",
    "/api/roster/consent",
    { student: aarav.id, consent: { status: "given", by: "Sunita", relation: "mother", method: "paper" } },
    T,
  );
  const { pins } = (await call("POST", "/api/roster/pins", { students: [aarav.id, fatima.id] }, T)).body;
  assert.ok(pinOk(pins[aarav.id]));
  await store.flush();
  assert.ok(!fs.readFileSync(file, "utf8").includes(`"${pins[aarav.id]}"`), "PINs are kept only hashed");

  // the class list for the sign-in step: only Aarav is ready (Fatima has no consent)
  assert.equal((await call("POST", "/api/student/class", { code: "ZZZZZZ" })).status, 404);
  const cls = (await call("POST", "/api/student/class", { code: sec.code.toLowerCase() })).body;
  assert.deepEqual(
    cls.students.map((s) => [s.name, s.ready]),
    [
      ["Aarav Sharma", true],
      ["Fatima Begum", false],
    ],
  );
  assert.equal(
    (await call("POST", "/api/student/login", { code: sec.code, student: fatima.id, pin: pins[fatima.id] })).status,
    403,
  );

  // wrong PINs lock the student for a while
  const wrong = pins[aarav.id] === "1357" ? "2468" : "1357";
  for (let i = 0; i < TUTOR.pinFails; i++)
    assert.equal(
      (await call("POST", "/api/student/login", { code: sec.code, student: aarav.id, pin: wrong })).status,
      401,
    );
  assert.equal(
    (await call("POST", "/api/student/login", { code: sec.code, student: aarav.id, pin: pins[aarav.id] })).status,
    429,
  );
  clock.advance(TUTOR.pinWindowMs + 1000);
  const login = await call("POST", "/api/student/login", { code: sec.code, student: aarav.id, pin: pins[aarav.id] });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const S = "Student " + login.body.token;
  assert.equal((await call("GET", "/api/student/me", null, T)).status, 401, "a wall login is not a student");
  const me = (await call("GET", "/api/student/me", null, S)).body;
  assert.equal(me.student.name, "Aarav Sharma");
  assert.deepEqual(me.planned, []);

  // practice: other classes' subjects are refused; levels follow the Class mastery rule
  const pack = "cbse.class-10-science";
  const r = { score: 5, total: 5, hard: 1, hardTotal: 1, hints: 0, seconds: 140 };
  assert.equal(
    (await call("POST", "/api/student/practice", { ...r, pack: "cbse.class-9-science", chapter: "x" }, S)).status,
    400,
  );
  let p = (await call("POST", "/api/student/practice", { ...r, pack, chapter: "electricity" }, S)).body;
  assert.equal(p.before, 0);
  assert.equal(p.level, 3, "Proficient after a strong set");
  p = (await call("POST", "/api/student/practice", { ...r, pack, chapter: "electricity" }, S)).body;
  assert.equal(p.level, 3, "the same day does not make Mastered");
  clock.advance(24 * 60 * 60 * 1000);
  p = (await call("POST", "/api/student/practice", { ...r, pack, chapter: "electricity" }, S)).body;
  assert.equal(p.level, 4, "a strong set on a later day makes Mastered");
  const prog = (await call("GET", `/api/student/progress?pack=${pack}`, null, S)).body;
  assert.equal(prog.chapters.electricity.level, 4);
  const week = (await call("GET", "/api/student/week", null, S)).body;
  assert.equal(week.sets, 3);
  assert.equal(week.seconds, 420);

  // a parent withdraws: the practice goes and the student is signed out
  await call("POST", "/api/roster/consent", { student: aarav.id, consent: { status: "withdrawn" } }, T);
  assert.equal((await call("GET", "/api/student/me", null, S)).status, 401);
  await store.flush();
  const raw0 = fs.readFileSync(file, "utf8");
  const at = raw0.indexOf("cbse.class-10-science.electricity");
  assert.ok(at < 0, "practice removed on withdrawal: " + raw0.slice(Math.max(0, at - 300), at + 60));

  // consent again, practise, then remove the student: everything goes
  await call(
    "POST",
    "/api/roster/consent",
    { student: aarav.id, consent: { status: "given", by: "Sunita", relation: "mother", method: "paper" } },
    T,
  );
  const S2 =
    "Student " +
    (await call("POST", "/api/student/login", { code: sec.code, student: aarav.id, pin: pins[aarav.id] })).body.token;
  await call("POST", "/api/student/practice", { ...r, pack, chapter: "acids-bases-and-salts" }, S2);
  await call("POST", "/api/roster/students/delete", { id: aarav.id }, T);
  assert.equal((await call("GET", "/api/student/me", null, S2)).status, 401);
  await store.flush();
  const raw = fs.readFileSync(file, "utf8");
  assert.ok(!raw.includes("acids-bases") && !raw.includes("Aarav"), "a removed student leaves nothing behind");
});

test("student turns on the wall: only the wall's own sections and only with consent", async () => {
  const { call } = setup();
  const office = (await call("POST", "/api/auth/signup", { username: "office", password: "classroom1" })).body.token;
  const T = "Bearer " + office;
  await call("POST", "/api/school/accounts", { username: "room-10a", password: "classroom1" }, T);
  await call("POST", "/api/school/accounts", { username: "room-9b", password: "classroom1" }, T);
  const W =
    "Bearer " + (await call("POST", "/api/auth/login", { username: "room-10a", password: "classroom1" })).body.token;
  const W2 =
    "Bearer " + (await call("POST", "/api/auth/login", { username: "room-9b", password: "classroom1" })).body.token;
  const sec = (
    await call("POST", "/api/roster/sections", { section: { name: "10-A", board: "cbse", level: "class-10" } }, W)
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
      W,
    )
  ).body.students;
  await call(
    "POST",
    "/api/roster/consent",
    { student: a.id, consent: { status: "given", by: "Sunita", relation: "mother", method: "paper" } },
    W,
  );
  const pack = "cbse.class-10-science";
  const list = (await call("GET", `/api/wall/students?pack=${pack}`, null, W)).body.students;
  assert.deepEqual(
    list.map((s) => s.name),
    ["Aarav"],
  );
  assert.equal((await call("GET", `/api/wall/students?pack=cbse.class-9-science`, null, W)).body.students.length, 0);
  assert.equal((await call("GET", `/api/wall/students?pack=${pack}`, null, W2)).body.students.length, 0);
  const r = { pack, chapter: "electricity", score: 4, total: 5, hard: 1, hardTotal: 1, hints: 1, seconds: 90 };
  const ok = await call("POST", "/api/wall/student-practice", { ...r, student: a.id }, W);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.level, 3);
  assert.equal(ok.body.results[0].where, "wall");
  assert.equal((await call("POST", "/api/wall/student-practice", { ...r, student: b.id }, W)).status, 403);
  assert.equal((await call("POST", "/api/wall/student-practice", { ...r, student: a.id }, W2)).status, 404);
  assert.equal((await call("GET", `/api/wall/students?pack=${pack}`, null, W)).body.students[0].levels.electricity, 3);
});
