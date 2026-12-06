import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import {
  parseClassList,
  makeCode,
  makeId,
  ID_RE,
  classCodeOk,
  parentCodeOk,
  normalCode,
  showCode,
  sectionProblems,
  studentProblems,
  consentProblems,
  byRoll,
  mayKeepData,
  consentCounts,
  CLASS_CODE_LEN,
  PARENT_CODE_LEN,
} from "../public/shared/roster.js";

test("class list parser reads the usual ways a list is typed or pasted", () => {
  const { students, skipped } = parseClassList(
    [
      "Roll No, Name",
      "1, Aarav Sharma",
      "2 Fatima Begum",
      "3. Lakshmi Reddy",
      "Sai Kiran, 4",
      "5\tMohammed Arif",
      "",
      "Priya",
      "-----",
      "12345",
    ].join("\n"),
  );
  assert.deepEqual(students, [
    { roll: "1", name: "Aarav Sharma" },
    { roll: "2", name: "Fatima Begum" },
    { roll: "3", name: "Lakshmi Reddy" },
    { roll: "4", name: "Sai Kiran" },
    { roll: "5", name: "Mohammed Arif" },
    { roll: "", name: "Priya" },
  ]);
  assert.deepEqual(skipped, ["-----", "12345"]);
});

test("codes and ids: unambiguous letters, right lengths", () => {
  for (let i = 0; i < 200; i++) {
    const c = makeCode(CLASS_CODE_LEN, crypto.randomBytes);
    assert.ok(classCodeOk(c), c);
    assert.doesNotMatch(c, /[01IOL]/);
    assert.ok(parentCodeOk(makeCode(PARENT_CODE_LEN, crypto.randomBytes)));
    assert.match(makeId("stu_", crypto.randomBytes), ID_RE);
  }
  assert.equal(normalCode("abcde-fgh 23"), "ABCDEFGH23");
  assert.equal(showCode("ABCDEFGH23"), "ABCDE-FGH23");
  assert.ok(parentCodeOk("abcde-fgh23"));
});

test("checks for sections, students and consent", () => {
  assert.deepEqual(sectionProblems({ name: "10-A", board: "cbse", level: "class-10" }), []);
  assert.equal(sectionProblems({ name: "", board: "x", level: "class-3" }).length, 3);
  assert.deepEqual(studentProblems({ name: "Aarav", roll: "12" }), []);
  assert.equal(studentProblems({ name: "", roll: "1 2" }).length, 2);
  assert.deepEqual(consentProblems({ status: "given", by: "Sunita", relation: "mother", method: "paper" }), []);
  assert.equal(consentProblems({ status: "given" }).length, 3);
  assert.equal(consentProblems({ status: "pending" }).length, 1);
  assert.deepEqual(consentProblems({ status: "withdrawn" }), []);
});

test("roll order, consent counts and the keep-data rule", () => {
  const list = [
    { roll: "10", name: "B" },
    { roll: "2", name: "A" },
    { roll: "", name: "C" },
  ].sort(byRoll);
  assert.deepEqual(
    list.map((s) => s.roll),
    ["2", "10", ""],
  );
  assert.equal(mayKeepData({ consent: { status: "given" } }), true);
  assert.equal(mayKeepData({ consent: { status: "withdrawn" } }), false);
  assert.deepEqual(consentCounts([{ consent: { status: "given" } }, {}]), {
    total: 2,
    given: 1,
    pending: 1,
    refused: 0,
    withdrawn: 0,
  });
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-roster-"));
  const file = path.join(dir, "store.json");
  const store = createFileStore(file);
  const api = createApi({ store, allowSignup: "first", log: { error() {} } });
  const call = (method, p, body, token) => {
    const [pathname, qs] = p.split("?");
    return api.handle({
      method,
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs || "")),
      body,
      headers: token ? { authorization: "Bearer " + token } : {},
    });
  };
  return { file, store, call };
}

async function logins(call) {
  const office = (await call("POST", "/api/auth/signup", { username: "office", password: "classroom1" })).body.token;
  for (const u of ["room-10a", "room-9b"])
    await call("POST", "/api/school/accounts", { username: u, password: "classroom1" }, office);
  const a = (await call("POST", "/api/auth/login", { username: "room-10a", password: "classroom1" })).body.token;
  const b = (await call("POST", "/api/auth/login", { username: "room-9b", password: "classroom1" })).body.token;
  const walls = (await call("GET", "/api/roster", null, office)).body.walls;
  return { office, a, b, wallA: walls.find((w) => w.username === "room-10a").id };
}

test("class lists: sections, students, consent, parent codes, rights and the sync log", async () => {
  const { call, store, file } = setup();
  const { office, a, b, wallA } = await logins(call);

  // the school adds 10-A for room-10a's wall; room-9b adds its own section
  const add = await call(
    "POST",
    "/api/roster/sections",
    { section: { name: "10-A", board: "cbse", level: "class-10", wall: wallA } },
    office,
  );
  assert.equal(add.status, 200, JSON.stringify(add.body));
  const sec = add.body.section;
  assert.ok(classCodeOk(sec.code));
  const own = await call(
    "POST",
    "/api/roster/sections",
    { section: { name: "9-B", board: "cbse", level: "class-9" } },
    b,
  );
  assert.equal(own.status, 200);
  assert.equal(
    (
      await call(
        "POST",
        "/api/roster/sections",
        { section: { name: "10-a", board: "cbse", level: "class-10" } },
        office,
      )
    ).status,
    409,
    "same name in the same class",
  );
  assert.equal(
    (await call("POST", "/api/roster/sections", { section: { name: "X", board: "cbse", level: "class-3" } }, office))
      .status,
    400,
  );

  // each wall sees only its own sections; the school sees all
  assert.deepEqual(
    (await call("GET", "/api/roster", null, a)).body.sections.map((s) => s.name),
    ["10-A"],
  );
  assert.deepEqual(
    (await call("GET", "/api/roster", null, b)).body.sections.map((s) => s.name),
    ["9-B"],
  );
  assert.equal((await call("GET", "/api/roster", null, office)).body.sections.length, 2);
  assert.equal((await call("GET", "/api/roster", null, a)).body.walls.length, 0, "walls list is for the school");

  // the teacher pastes a class list
  const { students: pasted } = parseClassList("1, Aarav Sharma\n2, Fatima Begum\n3, Sai Kiran");
  const put = await call("POST", "/api/roster/students", { section: sec.id, students: pasted }, a);
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.equal(put.body.students.length, 3);
  assert.equal(put.body.students[0].consent.status, "pending");
  assert.equal(
    (await call("POST", "/api/roster/students", { section: sec.id, students: [{ name: "Ravi", roll: "2" }] }, a))
      .status,
    409,
    "roll number twice",
  );
  assert.equal(
    (await call("GET", `/api/roster/students?section=${sec.id}`, null, b)).status,
    403,
    "another classroom's list",
  );
  const list = (await call("GET", `/api/roster/students?section=${sec.id}`, null, a)).body.students;
  assert.deepEqual(
    list.map((s) => s.roll),
    ["1", "2", "3"],
  );
  const aarav = list[0];

  // a parent agrees on a signed form; the history keeps every answer
  const bad = await call("POST", "/api/roster/consent", { student: aarav.id, consent: { status: "given" } }, a);
  assert.equal(bad.status, 400);
  const yes = await call(
    "POST",
    "/api/roster/consent",
    { student: aarav.id, consent: { status: "given", by: "Sunita Sharma", relation: "mother", method: "paper" } },
    a,
  );
  assert.equal(yes.status, 200, JSON.stringify(yes.body));
  assert.equal(yes.body.student.consent.status, "given");
  assert.equal(yes.body.student.consent.recordedBy, "room-10a");
  await call("POST", "/api/roster/consent", { student: aarav.id, consent: { status: "withdrawn" } }, a);
  const hist = (await call("GET", `/api/roster/consent?student=${aarav.id}`, null, a)).body.history;
  assert.deepEqual(
    hist.map((h) => h.status),
    ["given", "withdrawn"],
  );
  assert.equal(
    (await call("POST", "/api/roster/consent", { student: aarav.id, consent: { status: "withdrawn" } }, b)).status,
    403,
  );

  // parent codes are shown once and kept only as a hash
  const pc = await call("POST", "/api/roster/parent-codes", { students: [aarav.id] }, a);
  assert.equal(pc.status, 200);
  const code = pc.body.codes[aarav.id];
  assert.ok(parentCodeOk(code));
  await store.flush();
  const raw = fs.readFileSync(file, "utf8");
  assert.ok(!raw.includes(code), "the plain parent code is never stored");
  assert.ok(raw.includes(crypto.createHash("sha256").update(code).digest("hex")));
  assert.equal(
    (await call("GET", `/api/roster/students?section=${sec.id}`, null, a)).body.students[0].parentCode,
    true,
  );

  // a new class code replaces the old one
  const code2 = (await call("POST", "/api/roster/sections/code", { id: sec.id }, a)).body.section.code;
  assert.notEqual(code2, sec.code);

  // a non-empty section can't be removed; a wall can't remove sections at all
  assert.equal((await call("POST", "/api/roster/sections/delete", { id: sec.id }, office)).status, 409);
  assert.equal((await call("POST", "/api/roster/sections/delete", { id: sec.id }, a)).status, 403);

  // the sync log: every change, records without parent-code hashes, removals without names
  assert.equal((await call("GET", "/api/roster/changes", null, a)).status, 403);
  const ch = (await call("GET", "/api/roster/changes?after=0", null, office)).body;
  assert.ok(ch.seq >= 8);
  assert.ok(ch.changes.every((c) => !c.record || !("parentCodeHash" in c.record)));
  const before = ch.seq;
  for (const s of list) await call("POST", "/api/roster/students/delete", { id: s.id }, a);
  const later = (await call("GET", `/api/roster/changes?after=${before}`, null, office)).body.changes;
  assert.equal(later.length, 3);
  assert.ok(later.every((c) => c.op === "delete" && c.record === null));
  await store.flush();
  assert.ok(!fs.readFileSync(file, "utf8").includes("Aarav"), "a removed student leaves nothing behind");
  assert.equal((await call("POST", "/api/roster/sections/delete", { id: sec.id }, office)).status, 200);
});
