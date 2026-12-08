// School logo and name (School view → Teams and looks) and per-school addresses on the cloud copy.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import { createCloud } from "../server/cloud.js";
import { slugProblem, slugOfHost, homeAddress } from "../public/shared/online.js";

const LOGO = "data:image/png;base64," + "A".repeat(400);

test("short names and hosts", () => {
  assert.equal(slugProblem("ms"), "");
  assert.equal(slugProblem("st-anns-hyd"), "");
  assert.ok(slugProblem("www"));
  assert.ok(slugProblem("M S"));
  assert.ok(slugProblem("-ms"));
  const d = "magictouch.maqsusi.education";
  assert.equal(slugOfHost("ms.magictouch.maqsusi.education", d), "ms");
  assert.equal(slugOfHost("MS.MagicTouch.Maqsusi.Education:443", d), "ms");
  assert.equal(slugOfHost("magictouch.maqsusi.education", d), null);
  assert.equal(slugOfHost("ms.evil.education", d), null);
  assert.equal(slugOfHost("a.b.magictouch.maqsusi.education", d), null);
  const o = { on: true, url: "https://magictouch.maqsusi.education", school: "ab12cd34ef56ab78" };
  assert.equal(
    homeAddress({ ...o, home: "https://ms.magictouch.maqsusi.education" }).tutor,
    "https://ms.magictouch.maqsusi.education/tutor/",
  );
  assert.equal(homeAddress({ ...o, home: "javascript:alert(1)" }).tutor, o.url + "/s/" + o.school + "/tutor/");
});

test("the school logo: set by a school login, read without one, sent to the cloud copy", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-brand-"));
  const store = createFileStore(path.join(dir, "store.json"));
  const api = createApi({ store, allowSignup: "always", log: { error() {} } });
  const call = (method, p, body, token) =>
    api.handle({ method, path: p, body, headers: token ? { authorization: "Bearer " + token } : {} });
  const su = await call("POST", "/api/auth/signup", { username: "office", password: "secret-pass-1" });
  const token = su.body.token;
  assert.deepEqual((await call("GET", "/api/branding")).body, { name: "", logo: null, languages: ["en-IN"] });
  let r = await call("POST", "/api/school/settings", { branding: { name: "Model School <b>", logo: LOGO } }, token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await call("GET", "/api/branding")).body, {
    name: "Model School b",
    logo: LOGO,
    languages: ["en-IN"],
  });
  r = await call(
    "POST",
    "/api/school/settings",
    { branding: { name: "x", logo: "data:image/svg+xml;base64,AAAA" } },
    token,
  );
  assert.equal(r.status, 400, "no SVG (it can carry script)");
  // languages: English only until the school turns one on; unknown ones are dropped
  r = await call("POST", "/api/school/settings", { languages: ["te-IN", "fr-FR", "en-IN"] }, token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.languages, ["en-IN", "te-IN"]);
  assert.deepEqual((await call("GET", "/api/branding")).body.languages, ["en-IN", "te-IN"]);
  assert.equal((await call("POST", "/api/school/settings", { languages: "hi-IN" }, token)).status, 400);
  const snap = await store.exportSnapshot([], "2026-01-01");
  assert.equal(snap.branding.logo, LOGO);
  assert.deepEqual(snap.languages, ["te-IN"]);

  // the cloud copy keeps it and serves it at /s/<id>/api/branding and at the school's own address
  const cloud = createCloud({ dir: path.join(dir, "cloud"), domain: "magictouch.maqsusi.education", log: {} });
  const { id, key, home } = cloud.addSchool("Model School", "ms");
  assert.equal(home, "https://ms.magictouch.maqsusi.education");
  assert.throws(() => cloud.addSchool("Other", "ms"), /already used/);
  const sync = await cloud.handle({
    method: "POST",
    path: "/api/cloud/sync",
    headers: { authorization: `School ${id}:${key}` },
    body: { hash: "h1", snapshot: snap },
  });
  assert.equal(sync.status, 200);
  assert.equal(sync.body.home, home);
  const b = await cloud.handle({ method: "GET", path: `/s/${id}/api/branding` });
  assert.equal(b.body.logo, LOGO);
  assert.deepEqual(b.body.languages, ["en-IN", "te-IN"]);
  assert.equal(cloud.schoolOfHost("ms.magictouch.maqsusi.education"), id);
  assert.equal(cloud.schoolOfHost("xx.magictouch.maqsusi.education"), null);
  assert.equal(cloud.setSlug(id, "model-school"), "https://model-school.magictouch.maqsusi.education");
  assert.equal(cloud.schoolOfHost("ms.magictouch.maqsusi.education"), null);
});

test("on-demand certificates: only the main address and known schools", async () => {
  const { createCloudServer } = await import("../server/cloud-index.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-tls-"));
  const cloud = createCloud({ dir, domain: "magictouch.maqsusi.education", log: {} });
  cloud.addSchool("Model School", "ms");
  const srv = createCloudServer({ cloud }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}/tls-check?domain=`;
  const code = async (d) => (await fetch(base + d)).status;
  assert.equal(await code("magictouch.maqsusi.education"), 200);
  assert.equal(await code("ms.magictouch.maqsusi.education"), 200);
  assert.equal(await code("xx.magictouch.maqsusi.education"), 404);
  assert.equal(await code("evil.example.com"), 404);
  // a school's own address serves its pages and API (fetch cannot set Host, so plain http)
  const http = await import("node:http");
  const status = await new Promise((resolve) =>
    http
      .get(
        {
          host: "127.0.0.1",
          port: srv.address().port,
          path: "/api/branding",
          headers: { host: "ms.magictouch.maqsusi.education" },
          agent: false,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      )
      .end(),
  );
  assert.equal(status, 200);
  srv.closeAllConnections();
  srv.close();
});
