// The school install: GET /api/health (the Windows start script and the Wall check page read it),
// the package builder (tools/make-installer.js) and the Windows scripts in install/windows/.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import { appVersion } from "../server/index.js";
import { build, licenceProblems, parseArgs } from "../tools/make-installer.js";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIN = path.join(APP, "install", "windows");

function api(opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-health-"));
  const store = createFileStore(path.join(dir, "store.json"));
  const a = createApi({ store, log: { error() {} }, ...opts });
  const call = (method, p, body = {}) => a.handle({ method, path: p, body, query: {}, headers: {}, ip: "1.1.1.1" });
  return { call };
}

test("health on the cloud copy says only ok", async () => {
  const { call } = api({});
  const r = await call("GET", "/api/health");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
});

test("health on the classroom server: version, first login, licence and phone address", async () => {
  const now = Date.parse("2027-06-01T06:00:00Z");
  const { call } = api({
    now: () => now,
    licence: { school: "Sunrise School", levels: ["lkg", "class-4"], validUntil: "2027-06-20" },
    about: { version: "9.9.9", port: 8090, httpsPort: 8443, lan: () => ["192.168.1.20"] },
  });
  let h = (await call("GET", "/api/health")).body;
  assert.equal(h.ok, true);
  assert.equal(h.version, "9.9.9");
  assert.equal(h.firstLogin, true);
  assert.deepEqual(h.lan, ["192.168.1.20"]);
  assert.equal(h.licence.school, "Sunrise School");
  assert.equal(h.licence.classes, 2);
  assert.equal(h.licence.daysLeft, 20);
  assert.equal(h.licence.expired, false);
  await call("POST", "/api/auth/signup", { username: "office", password: "classroom1" });
  h = (await call("GET", "/api/health")).body;
  assert.equal(h.firstLogin, false);
});

test("health: demo and expired licences", async () => {
  const now = Date.parse("2027-07-02T06:00:00Z");
  const demo = api({ about: { version: "1" } });
  const d = (await demo.call("GET", "/api/health")).body.licence;
  assert.equal(d.demo, true);
  assert.equal(d.classes, "all");
  assert.equal(d.daysLeft, null);
  const old = api({ now: () => now, licence: { school: "X", levels: ["lkg"], validUntil: "2027-06-30" }, about: {} });
  const l = (await old.call("GET", "/api/health")).body.licence;
  assert.equal(l.expired, true);
  assert.ok(l.daysLeft < 0);
});

test("the server knows its own version", () => {
  assert.equal(appVersion(), JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8")).version);
});

test("licence files are checked before they go into a package", () => {
  assert.deepEqual(licenceProblems({ school: "A", levels: ["lkg"], validUntil: "2027-06-30" }), []);
  assert.deepEqual(licenceProblems({ school: "A", levels: "all" }), []);
  assert.equal(licenceProblems({ levels: ["lkg"] }).length, 1);
  assert.equal(licenceProblems({ school: "A", levels: [] }).length, 1);
  assert.equal(licenceProblems({ school: "A", levels: ["lkg"], validUntil: "30/06/2027" }).length, 1);
  assert.equal(licenceProblems(null).length, 1);
  assert.deepEqual(parseArgs(["--download-node", "--out", "x"]).downloadNode, true);
  assert.throws(() => parseArgs(["--bogus"]));
});

test("the package holds the wall, the installer, the guide and the licence, and nothing private", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mt-pkg-"));
  const app = path.join(root, "app");
  const put = (rel, text = "x") => {
    fs.mkdirSync(path.dirname(path.join(app, rel)), { recursive: true });
    fs.writeFileSync(path.join(app, rel), text);
  };
  put("package.json", JSON.stringify({ version: "3.1.0" }));
  put("server/index.js");
  put("public/index.html");
  put("public/engine/data/fractions.json"); // a folder named data inside public is part of the wall
  put("public/setup-guide/index.html", "<h1>guide</h1>");
  put("public/.env", "SECRET=1");
  put("public/node_modules/x.js");
  put("install/windows/Install MagicTouch.cmd", "@echo off\r\n");
  put("install/windows/install.ps1");
  put("data/store.json", "{}"); // the school's own data never goes into a package
  put("tests/a.test.js");
  put(".env", "KEY=1");
  const lic = path.join(root, "lic.json");
  fs.writeFileSync(lic, JSON.stringify({ school: "Sunrise", levels: ["lkg"], validUntil: "2027-06-30" }));
  const { out, info } = await build({ app, out: path.join(root, "dist"), licence: lic }, () => {});
  const has = (rel) => fs.existsSync(path.join(out, rel));
  assert.equal(path.basename(out), "MagicTouch-Setup-3.1.0");
  for (const f of [
    "Install MagicTouch.cmd",
    "First-day guide.html",
    "licence.json",
    "package-info.json",
    "app/server/index.js",
    "app/public/engine/data/fractions.json",
    "app/install/windows/install.ps1",
  ])
    assert.ok(has(f), f);
  for (const f of ["app/data", "app/tests", "app/.env", "app/public/.env", "app/public/node_modules", "node"])
    assert.ok(!has(f), f);
  assert.equal(info.version, "3.1.0");
  assert.equal(info.licence, "Sunrise");
  await assert.rejects(
    build({ app, out: path.join(root, "dist"), licence: (fs.writeFileSync(lic, "{}"), lic) }, () => {}),
    /no school name/,
  );
});

test("Windows scripts: plain ASCII, CRLF batch file, every script they call is there", () => {
  const files = fs.readdirSync(WIN);
  for (const f of files.filter((f) => /\.(ps1|cmd)$/.test(f))) {
    const text = fs.readFileSync(path.join(WIN, f), "utf8");
    // Windows PowerShell 5.1 reads a script without a byte-order mark in the PC's code page
    assert.ok(![...text].some((c) => c.charCodeAt(0) > 127), `${f} has a non-ASCII character`);
    assert.ok(!/copilot/i.test(text), `${f} names a forbidden word`);
  }
  const cmd = fs.readFileSync(path.join(WIN, "Install MagicTouch.cmd"), "utf8");
  assert.ok(!/[^\r]\n/.test(cmd), "Install MagicTouch.cmd needs Windows (CRLF) line endings");
  assert.match(cmd, /app\\install\\windows\\install\.ps1/);
  const install = fs.readFileSync(path.join(WIN, "install.ps1"), "utf8");
  for (const s of install.match(/'[a-z-]+\.ps1'/g)) assert.ok(files.includes(s.slice(1, -1)), s);
  for (const page of ["setup-check", "school", "guide"]) assert.match(install, new RegExp(`-Page ${page}`));
  assert.ok(files.includes("magictouch.ico"));
  // the pages the start script opens are part of the wall
  for (const p of ["setup-check/index.html", "setup-guide/index.html", "school/index.html"])
    assert.ok(fs.existsSync(path.join(APP, "public", p)), p);
});
