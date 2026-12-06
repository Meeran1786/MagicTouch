import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi, dayKey } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import { createSync } from "../server/sync.js";
import { createCloud } from "../server/cloud.js";
import { onlineProblems, homeAddress, homeItems, snapshotIndex } from "../public/shared/online.js";

test("online settings, home addresses and what the cloud sends back", () => {
  const good = { url: "https://cloud.example.in", school: "ab12cd34ef56ab78", key: "k".repeat(32) };
  assert.deepEqual(onlineProblems(good), []);
  assert.deepEqual(onlineProblems({ ...good, url: "http://localhost:8095" }), []);
  assert.equal(onlineProblems({ ...good, url: "http://cloud.example.in" }).length, 1, "https only, except this PC");
  assert.equal(onlineProblems({ url: "x", school: "A!", key: "short" }).length, 3);
  assert.equal(homeAddress({ ...good, on: false }), null);
  assert.deepEqual(homeAddress({ ...good, url: good.url + "/", on: true }), {
    tutor: "https://cloud.example.in/s/ab12cd34ef56ab78/tutor/",
    parent: "https://cloud.example.in/s/ab12cd34ef56ab78/parent/",
  });
  const snap = {
    roster: { students: { s1: { consent: { status: "pending" } } } },
    studentWork: { s1: { "cbse.class-10-science.electricity": [{ id: "a", where: "wall" }] } },
  };
  const index = snapshotIndex(snap);
  assert.deepEqual(index, { work: ["a"], consent: { s1: "" } });
  const parts = {
    students: { s1: { consent: { status: "given", method: "parent-link", at: "2026-12-07T01:00:00Z" } } },
    studentWork: {
      s1: {
        "cbse.class-10-science.electricity": [
          { id: "a", where: "wall" },
          { id: "b", where: "home" },
        ],
      },
    },
  };
  assert.deepEqual(
    homeItems(parts, index).map((x) => [x.kind, x.rec ? x.rec.id : x.consent.status]),
    [
      ["practice", "b"],
      ["consent", "given"],
    ],
  );
});

test("online features: the school and the cloud copy keep in step", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-online-"));
  let t = Date.parse("2026-12-08T05:00:00Z");
  const now = () => t;
  const cloud = createCloud({ dir: path.join(dir, "cloud"), now, log: {} });
  const { id: schoolId, key } = cloud.addSchool("Demo School");
  let cloudUp = true;
  const fetchImpl = async (url, init) => {
    if (!cloudUp) throw new Error("fetch failed");
    const u = new URL(url);
    const out = await cloud.handle({
      method: init.method,
      path: u.pathname,
      headers: { authorization: init.headers.Authorization },
      body: JSON.parse(init.body),
    });
    return { ok: out.status < 300, status: out.status, json: async () => out.body };
  };
  const store = createFileStore(path.join(dir, "school", "store.json"));
  const sync = createSync({ store, now, dayKey: (ms) => dayKey(ms, "Asia/Kolkata"), fetchImpl, log: {} });
  const api = createApi({ store, now, log: { error() {} }, sync });
  const call = (h, method, p, body, auth) => {
    const [pathname, qs] = p.split("?");
    return h({
      method,
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs || "")),
      body: body || {},
      headers: auth ? { authorization: auth } : {},
      ip: "5.5.5.5",
    });
  };
  const school = (...a) => call((x) => api.handle(x), ...a);
  const home = (m, p, ...a) => call((x) => cloud.handle(x), m, `/s/${schoolId}${p}`, ...a);

  const T =
    "Bearer " + (await school("POST", "/api/auth/signup", { username: "office", password: "classroom1" })).body.token;
  const wall = (await school("GET", "/api/roster", null, T)).body.me;
  const sec = (
    await school(
      "POST",
      "/api/roster/sections",
      { section: { name: "10-A", board: "cbse", level: "class-10", wall } },
      T,
    )
  ).body.section;
  const [a, b] = (
    await school(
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
  await school(
    "POST",
    "/api/roster/consent",
    { student: a.id, consent: { status: "given", by: "P", relation: "mother", method: "paper" } },
    T,
  );
  const pins = (await school("POST", "/api/roster/pins", { students: [a.id] }, T)).body.pins;
  const codes = (await school("POST", "/api/roster/parent-codes", { students: [a.id, b.id] }, T)).body.codes;
  const pack = "cbse.class-10-science";
  const res = (score) => ({
    pack,
    chapter: "electricity",
    score,
    total: 5,
    hard: 1,
    hardTotal: 1,
    hints: 0,
    seconds: 60,
  });
  await school("POST", "/api/wall/student-practice", { student: a.id, ...res(3) }, T);

  // before online features: the cloud knows nothing, and nothing is sent
  assert.equal((await sync.run()).skipped, true);
  assert.equal((await home("POST", "/api/student/class", { code: sec.code })).status, 404);

  // a wrong key is refused; the right one syncs at once
  const bad = await school(
    "POST",
    "/api/school/online",
    { on: true, url: "http://localhost:8095", school: schoolId, key: "x".repeat(32) },
    T,
  );
  assert.equal(bad.status, 200);
  assert.match(bad.body.status.error, /wrong school key/);
  const on = await school(
    "POST",
    "/api/school/online",
    { on: true, url: "http://localhost:8095", school: schoolId, key },
    T,
  );
  assert.equal(on.body.status.error, "", JSON.stringify(on.body));
  assert.equal(on.body.keySet, true);
  assert.ok(!JSON.stringify(on.body).includes(key), "the key is never shown again");
  assert.equal(on.body.home.tutor, `http://localhost:8095/s/${schoolId}/tutor/`);
  assert.equal(
    (await school("GET", "/api/roster", null, T)).body.home.parent,
    `http://localhost:8095/s/${schoolId}/parent/`,
  );

  // at home: Aarav signs in on the cloud copy and practises
  const login = await home("POST", "/api/student/login", { code: sec.code, student: a.id, pin: pins[a.id] });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const S = "Student " + login.body.token;
  const p1 = await home("POST", "/api/student/practice", res(5), S);
  assert.equal(p1.status, 200, JSON.stringify(p1.body));
  assert.equal(p1.body.results.length, 2, "the school's result came with the snapshot");
  assert.equal(p1.body.results[1].where, "home");
  // the wall routes are not on the cloud copy
  assert.equal((await home("GET", "/api/wall/students?pack=" + pack, null, T)).status, 404);
  assert.equal((await home("GET", "/api/roster", null, T)).status, 404);

  // Fatima's parent agrees on the parent page at home
  const P = "Parent " + (await home("POST", "/api/parent/login", { code: codes[b.id] })).body.token;
  assert.equal(
    (await home("POST", "/api/parent/consent", { status: "given", by: "Rukhsar", relation: "mother" }, P)).status,
    200,
  );

  // the school takes both in, once
  t += 60_000;
  const r1 = await sync.run();
  assert.equal(r1.applied, 2, JSON.stringify(r1));
  const work = async (id) => (await store.getStudentWork(id, pack + "."))["electricity"] || [];
  assert.deepEqual(
    (await work(a.id)).map((x) => [x.score, x.where]),
    [
      [3, "wall"],
      [5, "home"],
    ],
  );
  assert.equal((await store.getStudent(b.id)).consent.method, "parent-link");
  t += 60_000;
  assert.equal((await sync.run()).applied, 0, "nothing comes twice");
  assert.equal(
    (await home("GET", "/api/student/progress?pack=" + pack, null, S)).body.chapters.electricity.results.length,
    2,
  );

  // the cloud is down for a while: home results wait there, the school keeps working
  await home("POST", "/api/student/practice", res(4), S);
  cloudUp = false;
  assert.equal((await sync.run()).ok, false);
  assert.ok(sync.status().error);
  cloudUp = true;
  t += 60_000;
  assert.equal((await sync.run()).applied, 1);
  assert.equal((await work(a.id)).length, 3);

  // a new sign-in card at school ends the home sign-in after the next sync
  await school("POST", "/api/roster/pins", { students: [a.id] }, T);
  t += 60_000;
  await sync.run();
  assert.equal((await home("GET", "/api/student/me", null, S)).status, 401);

  // Aarav's parent changes their mind at home: the school erases his practice too
  const PA = "Parent " + (await home("POST", "/api/parent/login", { code: codes[a.id] })).body.token;
  t += 60_000;
  assert.equal(
    (await home("POST", "/api/parent/consent", { status: "withdrawn", by: "P", relation: "mother" }, PA)).status,
    200,
  );
  t += 60_000;
  await sync.run();
  assert.equal((await store.getStudent(a.id)).consent.status, "withdrawn");
  assert.deepEqual(await work(a.id), []);
  assert.equal((await home("GET", "/api/parent/child", null, PA)).body.progress, undefined);

  // turning online features off stops the sync
  await school("POST", "/api/school/online", { on: false }, T);
  assert.equal((await sync.run()).skipped, true);
  // the cloud copy has what sign-in needs, and no wall logins
  await store.flush();
  const cloudFile = fs.readFileSync(path.join(dir, "cloud", "schools", schoolId, "store.json"), "utf8");
  assert.equal(JSON.parse(cloudFile).users.length, 0, "no wall logins on the cloud copy");
});
