// The owner console on the cloud (/api/owner/…): sign in, list and add schools, turn languages on
// for a school (they reach it at its next sync), rotate a key, turn a school off.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi, dayKey } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import { createSync } from "../server/sync.js";
import { createCloud } from "../server/cloud.js";

test("owner console: sign in, schools, languages reach the school, keys, off", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-owner-"));
  const cloud = createCloud({ dir: path.join(dir, "cloud"), domain: "magictouch.maqsusi.education", log: {} });
  const call = (method, p, body, token, ip = "7.7.7.7") =>
    cloud.handle({ method, path: p, body: body || {}, headers: token ? { authorization: "Bearer " + token } : {}, ip });

  // no owner login yet, then one
  assert.equal((await call("POST", "/api/owner/login", { username: "a", password: "b" })).status, 503);
  assert.throws(() => cloud.setOwner("me", "longenough1"), /3 to 32/);
  assert.throws(() => cloud.setOwner("meeran", "short"), /10 characters/);
  assert.equal(cloud.setOwner("Meeran", "a-long-owner-pass"), "meeran");
  assert.equal(fs.statSync(path.join(dir, "cloud", "owner.json")).mode & 0o777, 0o600);
  assert.equal((await call("GET", "/api/owner/schools")).status, 401, "nothing without signing in");
  assert.equal((await call("POST", "/api/owner/login", { username: "meeran", password: "wrong-pass!" })).status, 401);
  const login = await call("POST", "/api/owner/login", { username: "MEERAN", password: "a-long-owner-pass" });
  assert.equal(login.status, 200);
  const T = login.body.token;
  assert.equal((await call("GET", "/api/owner/me", null, T)).body.username, "meeran");

  // add a school that runs on its own computer: the key is given once
  const add = await call("POST", "/api/owner/schools", { name: "Model School", slug: "ms", hosting: "school" }, T);
  assert.equal(add.status, 200, JSON.stringify(add.body));
  assert.equal(add.body.home, "https://ms.magictouch.maqsusi.education");
  assert.equal((await call("POST", "/api/owner/schools", { name: "Other", slug: "ms" }, T)).status, 400);
  const list = (await call("GET", "/api/owner/schools", null, T)).body;
  assert.equal(list.domain, "magictouch.maqsusi.education");
  assert.equal(list.schools.length, 1);
  assert.equal(list.schools[0].students, 0);
  assert.ok(!("keyHash" in list.schools[0]), "the key's fingerprint never leaves the cloud");

  // the school syncs; the owner turns Telugu on; at the next sync the school offers it
  const { id } = add.body;
  let key = add.body.key;
  const fetchImpl = async (url, init) => {
    const out = await cloud.handle({
      method: init.method,
      path: new URL(url).pathname,
      headers: { authorization: init.headers.Authorization },
      body: JSON.parse(init.body),
    });
    return { ok: out.status < 300, status: out.status, json: async () => out.body };
  };
  const store = createFileStore(path.join(dir, "school", "store.json"));
  await store.setSettings({ online: { on: true, url: "https://magictouch.maqsusi.education", school: id, key } });
  const sync = createSync({ store, dayKey: (ms) => dayKey(ms, "Asia/Kolkata"), fetchImpl, log: {} });
  const api = createApi({ store, log: { error() {} }, sync });
  assert.equal((await sync.run()).ok, true);
  const branding = async () =>
    (await api.handle({ method: "GET", path: "/api/branding", headers: {}, body: {}, query: {} })).body;
  assert.deepEqual((await branding()).languages, ["en-IN"]);

  const set = await call(
    "POST",
    "/api/owner/school",
    { id, languages: ["te-IN", "fr-FR"], plan: "Lite", validUntil: "2027-06-30", note: "Principal: Mrs R" },
    T,
  );
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.deepEqual(set.body.school.languages, ["te-IN"]);
  assert.equal(set.body.school.plan, "Lite");
  assert.equal((await call("POST", "/api/owner/school", { id, validUntil: "30/06/2027" }, T)).status, 400);
  assert.deepEqual(
    (await cloud.handle({ method: "GET", path: `/s/${id}/api/branding` })).body.languages,
    ["en-IN", "te-IN"],
    "the cloud copy offers it at once",
  );
  assert.equal((await sync.run()).ok, true);
  assert.deepEqual((await store.getSettings()).ownerLanguages, ["te-IN"]);
  assert.deepEqual((await branding()).languages, ["en-IN", "te-IN"], "the school offers it after the sync");
  await call("POST", "/api/owner/school", { id, languages: [] }, T);
  await sync.run();
  assert.deepEqual((await branding()).languages, ["en-IN"], "and takes it away again");

  // a new key: the old one stops working
  const k2 = await call("POST", "/api/owner/school/key", { id }, T);
  assert.equal(k2.status, 200);
  assert.equal((await sync.run()).ok, false);
  key = k2.body.key;
  await store.setSettings({ ...(await store.getSettings()), online: { ...(await store.getSettings()).online, key } });
  assert.equal((await sync.run()).ok, true);

  // turned off: no sync, no address, no phones; on again: all back
  await call("POST", "/api/owner/school", { id, off: true }, T);
  assert.equal((await sync.run()).ok, false);
  assert.equal(cloud.schoolOfHost("ms.magictouch.maqsusi.education"), null);
  await call("POST", "/api/owner/school", { id, off: false }, T);
  assert.equal((await sync.run()).ok, true);
  assert.equal(cloud.schoolOfHost("ms.magictouch.maqsusi.education"), id);

  // the owner changes the password: the old one and other sessions stop working
  const T2 = (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body.token;
  assert.equal(
    (await call("POST", "/api/owner/password", { old: "wrong", password: "new-owner-pass-2" }, T)).status,
    403,
  );
  assert.equal(
    (await call("POST", "/api/owner/password", { old: "a-long-owner-pass", password: "short" }, T)).status,
    400,
  );
  const ch = await call("POST", "/api/owner/password", { old: "a-long-owner-pass", password: "new-owner-pass-2" }, T);
  assert.equal(ch.status, 200);
  assert.equal((await call("GET", "/api/owner/me", null, T2)).status, 401);
  assert.equal(
    (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).status,
    401,
  );
  const T3 = ch.body.token;
  assert.equal((await call("GET", "/api/owner/me", null, T3)).status, 200);

  // signing out ends the session; eight wrong tries lock the address for 15 minutes
  assert.equal((await call("POST", "/api/owner/logout", {}, T3)).status, 200);
  assert.equal((await call("GET", "/api/owner/schools", null, T3)).status, 401);
  for (let i = 0; i < 8; i++)
    await call("POST", "/api/owner/login", { username: "meeran", password: "nope-nope-1" }, null, "9.9.9.9");
  assert.equal(
    (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" }, null, "9.9.9.9"))
      .status,
    429,
  );
});

test("owner console: the main address opens it, a school's own address never does", async () => {
  const { createCloudServer } = await import("../server/cloud-index.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-owner-web-"));
  const cloud = createCloud({ dir, domain: "magictouch.maqsusi.education", log: {} });
  cloud.addSchool("Model School", "ms");
  const srv = createCloudServer({ cloud }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const http = await import("node:http");
  const get = (p, host) =>
    new Promise((resolve) =>
      http
        .get({ host: "127.0.0.1", port: srv.address().port, path: p, headers: { host }, agent: false }, (res) => {
          res.resume();
          resolve([res.statusCode, res.headers.location]);
        })
        .end(),
    );
  assert.deepEqual(await get("/", "magictouch.maqsusi.education"), [302, "/owner/"]);
  assert.equal((await get("/owner/", "magictouch.maqsusi.education"))[0], 200);
  assert.equal((await get("/owner/", "ms.magictouch.maqsusi.education"))[0], 404);
  assert.equal((await get("/api/owner/me", "ms.magictouch.maqsusi.education"))[0], 404);
  assert.deepEqual(await get("/", "ms.magictouch.maqsusi.education"), [302, "/tutor/"]);
  srv.close();
});

test("certificates for MagicTouch's own hosted addresses (MT_CLOUD_HOSTED)", async () => {
  const { createCloudServer } = await import("../server/cloud-index.js");
  const cloud = createCloud({
    dir: fs.mkdtempSync(path.join(os.tmpdir(), "mt-hosted-")),
    domain: "magictouch.maqsusi.education",
    log: {},
  });
  process.env.MT_CLOUD_HOSTED = "demo, ms";
  const srv = createCloudServer({ cloud }).listen(0, "127.0.0.1");
  delete process.env.MT_CLOUD_HOSTED;
  await new Promise((r) => srv.once("listening", r));
  const code = async (d) => (await fetch(`http://127.0.0.1:${srv.address().port}/tls-check?domain=${d}`)).status;
  assert.equal(await code("demo.magictouch.maqsusi.education"), 200);
  assert.equal(await code("ms.magictouch.maqsusi.education"), 404, "only reserved names can be hosted");
  srv.close();
});

test("online school: the owner gets a setup link; the address is the full school home for every role", async () => {
  const { createCloudServer } = await import("../server/cloud-index.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-online-school-"));
  const cloud = createCloud({ dir, domain: "magictouch.maqsusi.education", log: {} });
  cloud.setOwner("meeran", "a-long-owner-pass");
  const call = (method, p, body, token, ip = "7.7.7.7") =>
    cloud.handle({ method, path: p, body: body || {}, headers: token ? { authorization: "Bearer " + token } : {}, ip });
  const T = (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body.token;

  // online is the default; it needs a short name; it gives a link, not an id and key
  assert.equal((await call("POST", "/api/owner/schools", { name: "No address" }, T)).status, 400);
  const add = await call("POST", "/api/owner/schools", { name: "Maqsusi Kids", slug: "mk" }, T);
  assert.equal(add.status, 200, JSON.stringify(add.body));
  assert.equal(add.body.hosting, "online");
  assert.ok(!("key" in add.body), "no school key to hand over");
  assert.match(add.body.link, /^https:\/\/mk\.magictouch\.maqsusi\.education\/activate\/\?code=[A-Za-z0-9_-]{20,}$/);
  const code = new URL(add.body.link).searchParams.get("code");
  let row = (await call("GET", "/api/owner/schools", null, T)).body.schools[0];
  assert.equal(row.hosting, "online");
  assert.equal(row.activated, null);
  assert.equal(row.setupWaiting, true);

  const srv = createCloudServer({ cloud }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const http = await import("node:http");
  // (fetch cannot set the Host header, so plain http)
  const req = (p, { host = "mk.magictouch.maqsusi.education", body, token } = {}) =>
    new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const r = http.request(
        {
          host: "127.0.0.1",
          port: srv.address().port,
          path: p,
          method: body ? "POST" : "GET",
          agent: false,
          headers: {
            host,
            "content-type": "application/json",
            "x-forwarded-for": "5.5.5.5",
            ...(token ? { authorization: "Bearer " + token } : {}),
          },
        },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (c) => (text += c));
          res.on("end", () => {
            let json = null;
            try {
              json = JSON.parse(text);
            } catch {
              /* a page */
            }
            resolve({ status: res.statusCode, text, json });
          });
        },
      );
      r.on("error", reject);
      r.end(data);
    });
  try {
    // the school's address opens the school home, not MagicTutor
    const home = await req("/");
    assert.equal(home.status, 200);
    assert.match(home.text, /Sign in as/);
    for (const p of ["/school/", "/teacher/", "/wall/", "/tutor/", "/parent/", "/activate/"])
      assert.equal((await req(p)).status, 200, p);
    assert.equal((await req("/owner/")).status, 404, "never the owner console");
    assert.equal((await req("/api/branding")).json.name, "Maqsusi Kids", "the name from the owner console");

    // nobody makes the first login without the link; the open sign-up is closed
    const cfg = (await req("/api/auth/config")).json;
    assert.equal(cfg.signup, false);
    assert.equal(cfg.activate, true);
    assert.equal((await req("/api/auth/signup", { body: { username: "grab", password: "password123" } })).status, 403);
    assert.equal(
      (await req("/api/auth/activate", { body: { code: "x".repeat(24), username: "office", password: "password123" } }))
        .status,
      403,
    );
    // a new link replaces the old one
    const again = await call("POST", "/api/owner/school/setup", { id: add.body.id }, T);
    assert.equal(again.status, 200);
    assert.equal(
      (await req("/api/auth/activate", { body: { code, username: "office", password: "password123" } })).status,
      403,
      "the first link stopped working",
    );
    const code2 = new URL(again.body.link).searchParams.get("code");
    const act = await req("/api/auth/activate", { body: { code: code2, username: "office", password: "password123" } });
    assert.equal(act.status, 200, act.text);
    assert.equal(act.json.role, "school");
    // used once; the admin is signed in and reaches the School view's data
    assert.equal(
      (await req("/api/auth/activate", { body: { code: code2, username: "other", password: "password123" } })).status,
      409,
    );
    assert.equal((await req("/api/auth/config")).json.activate, false);
    assert.equal((await req("/api/auth/me", { token: act.json.token })).json.username, "office");
    row = (await call("GET", "/api/owner/schools", null, T)).body.schools[0];
    assert.ok(row.activated);
    assert.equal(row.setupWaiting, false);
    assert.equal((await call("POST", "/api/owner/school/setup", { id: add.body.id }, T)).status, 400);

    // the licence follows the owner console
    await call("POST", "/api/owner/school", { id: add.body.id, validUntil: "2026-12-31", languages: ["te-IN"] }, T);
    assert.deepEqual((await req("/api/branding")).json.languages, ["en-IN", "te-IN"]);

    // an address that is not a school here is never the owner console
    assert.equal((await req("/", { host: "zz.magictouch.maqsusi.education" })).status, 404);
    // turned off: the address stops
    await call("POST", "/api/owner/school", { id: add.body.id, off: true }, T);
    assert.equal((await req("/")).status, 404);
  } finally {
    srv.close();
  }
});
