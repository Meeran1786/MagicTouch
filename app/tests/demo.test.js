import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildDemo, DEMO } from "../tools/demo-school.js";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";

test("the demo school builds through the real API and fills every screen", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-demo-"));
  const today = Date.parse("2026-12-07T09:00:00Z");
  const { rooms } = await buildDemo(dir, { today });
  assert.equal(rooms.length, 2);
  const logins = fs.readFileSync(path.join(dir, "DEMO-LOGINS.txt"), "utf8");
  assert.match(logins, /office \/ demo-classroom/);
  assert.match(logins, /made-up names/);

  const store = createFileStore(path.join(dir, "store.json"));
  const api = createApi({ store, now: () => today, log: { error() {} } });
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
    "Bearer " + (await call("POST", "/api/auth/login", { username: DEMO.office, password: DEMO.password })).body.token;
  const roster = (await call("GET", "/api/roster", null, T)).body;
  assert.equal(roster.sections.length, 2);
  const sec = roster.sections.find((s) => s.level === "class-10");
  const rep = (await call("GET", `/api/class/report?section=${sec.id}&pack=cbse.class-10-science`, null, T)).body;
  assert.equal(rep.students.length, 22, "two families have not answered yet");
  assert.ok(
    rep.students.some((s) => Object.values(s.levels).some((l) => l >= 3)),
    "some chapters are Proficient",
  );
  const tests = (await call("GET", `/api/class/tests?section=${sec.id}`, null, T)).body.tests;
  assert.equal(tests.length, 1);
  const teaching = (await call("GET", "/api/school/teaching?days=30", null, T)).body;
  assert.ok(JSON.stringify(teaching).includes("class-10-science"));
  // a parent code from the letters opens the parent page
  const code = /Parent codes[^]*?\n\s+\S+ \S+\s+([A-Z0-9]{10})/.exec(logins)[1];
  const login = await call("POST", "/api/parent/login", { code });
  assert.equal(login.status, 200);
  const child = (await call("GET", "/api/parent/child", null, "Parent " + login.body.token)).body;
  assert.equal(child.consent.status, "given");
  assert.ok(child.progress);
  // the wall records chapters by number; the parent and student pages get chapter ids
  assert.ok(child.progress.inClass.length > 0);
  assert.ok(
    child.progress.inClass.every((x) => !/^\d+$/.test(x.chapter)),
    JSON.stringify(child.progress.inClass),
  );
  const [, name, pin] = /\n\s+1\. (.+?)\s+PIN (\d{4})/.exec(logins);
  const st = (await call("GET", `/api/roster/students?section=${sec.id}`, null, T)).body.students.find(
    (s) => s.name === name,
  );
  const S = await call("POST", "/api/student/login", { code: sec.code, student: st.id, pin });
  const me = (await call("GET", "/api/student/me", null, "Student " + S.body.token)).body;
  assert.ok(me.planned.length > 0);
  assert.ok(
    me.planned.every((x) => !/^\d+$/.test(x.chapter)),
    JSON.stringify(me.planned),
  );
});
