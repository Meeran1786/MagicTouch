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

  // add a school: the key is given once
  const add = await call("POST", "/api/owner/schools", { name: "Model School", slug: "ms" }, T);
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
