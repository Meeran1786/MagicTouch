// The owner console's business side (server/office.js through /api/owner/…): team logins with
// roles, one-time sign-in links, what each role may do, the price list and the activity log.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCloud } from "../server/cloud.js";
import { can, PERMS, AREAS } from "../server/office.js";

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-office-"));
  const cloud = createCloud({ dir: path.join(dir, "cloud"), domain: "magictouch.maqsusi.education", log: {} });
  cloud.setOwner("meeran", "a-long-owner-pass");
  const call = (method, p, body, token, query = {}, ip = "7.7.7.7") =>
    cloud.handle({
      method,
      path: p,
      body: body || {},
      query,
      headers: token ? { authorization: "Bearer " + token } : {},
      ip,
    });
  return { dir, cloud, call };
}
const codeOf = (link) => new URL(link).searchParams.get("invite");

test("roles: the permission table matches the approved mock-up", () => {
  for (const [a] of AREAS) assert.ok(can("owner", a, "full"), a);
  assert.ok(can("sales", "leads", "view") && !can("sales", "leads", "full"), "sales: own leads only");
  assert.ok(can("sales", "products") && !can("sales", "products", "full"));
  assert.ok(!can("sales", "invoices") && !can("sales", "dashboard") && !can("sales", "money"));
  assert.ok(can("accounts", "invoices", "full") && can("accounts", "schools", "full"));
  assert.ok(!can("accounts", "team") && !can("accounts", "products", "full"));
  assert.ok(can("support", "support", "full") && can("support", "schools") && !can("support", "schools", "full"));
  assert.ok(!can("support", "invoices") && !can("support", "leads"));
  assert.deepEqual(Object.keys(PERMS), ["owner", "sales", "accounts", "support"]);
});

test("team: the owner invites, the member makes a password once, roles are checked on the server", async () => {
  const { dir, call } = setup();
  const T = (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body.token;
  const me = (await call("GET", "/api/owner/me", null, T)).body;
  assert.equal(me.role, "owner");
  assert.ok(me.lastLogin, "the owner's last sign-in is kept");

  // invite a salesperson and an accounts person
  assert.equal(
    (await call("POST", "/api/owner/team", { username: "meeran", name: "X", role: "sales" }, T)).status,
    400,
  );
  assert.equal((await call("POST", "/api/owner/team", { username: "ab", name: "X", role: "sales" }, T)).status, 400);
  assert.equal(
    (await call("POST", "/api/owner/team", { username: "x.owner", name: "X", role: "owner" }, T)).status,
    400,
    "only one owner",
  );
  const ravi = await call("POST", "/api/owner/team", { username: "Ravi.Sales", name: "Ravi", role: "sales" }, T);
  assert.equal(ravi.status, 200);
  assert.equal(ravi.body.member.username, "ravi.sales");
  assert.equal(ravi.body.member.waiting, true);
  assert.match(ravi.body.link, /^https:\/\/magictouch\.maqsusi\.education\/owner\/\?invite=/);
  const farah = await call(
    "POST",
    "/api/owner/team",
    { username: "farah.accounts", name: "Farah", role: "accounts", email: "farah@example.com" },
    T,
  );
  assert.equal(farah.status, 200);
  assert.equal(
    (await call("POST", "/api/owner/team", { username: "ravi.sales", name: "R2", role: "sales" }, T)).status,
    400,
  );

  // no sign-in before the password is made
  assert.equal((await call("POST", "/api/owner/login", { username: "ravi.sales", password: "" })).status, 401);
  const code = codeOf(ravi.body.link);
  const info = await call("GET", "/api/owner/invite", null, null, { code });
  assert.equal(info.body.name, "Ravi");
  assert.equal(info.body.roleName, "Sales");
  assert.equal((await call("POST", "/api/owner/invite", { code, password: "short" })).status, 400);
  const acc = await call("POST", "/api/owner/invite", { code, password: "ravi-long-password" });
  assert.equal(acc.status, 200);
  assert.equal(acc.body.role, "sales");
  assert.equal((await call("POST", "/api/owner/invite", { code, password: "again-long-pass" })).status, 400, "once");
  const R = (await call("POST", "/api/owner/login", { username: "ravi.sales", password: "ravi-long-password" })).body
    .token;
  assert.ok(R);
  assert.equal((await call("GET", "/api/owner/me", null, R)).body.roleName, "Sales");

  // sales: sees schools and products, cannot change them, cannot see the team
  assert.equal((await call("GET", "/api/owner/schools", null, R)).status, 200);
  assert.equal((await call("POST", "/api/owner/schools", { name: "X", slug: "xx" }, R)).status, 403);
  assert.equal((await call("GET", "/api/owner/products", null, R)).status, 200);
  assert.equal((await call("POST", "/api/owner/products", { name: "Free kit", price: 1 }, R)).status, 403);
  assert.equal((await call("GET", "/api/owner/team", null, R)).status, 403);

  // accounts can change schools, not prices or the team
  const F = (
    await call("POST", "/api/owner/invite", { code: codeOf(farah.body.link), password: "farah-long-password" })
  ).body.token;
  assert.equal((await call("POST", "/api/owner/schools", { name: "Hill School", slug: "hill" }, F)).status, 200);
  assert.equal((await call("POST", "/api/owner/products", { name: "X", price: 1 }, F)).status, 403);
  assert.equal((await call("GET", "/api/owner/team", null, F)).status, 403);

  // a member changes their own password; their other sessions end
  const pw = await call("POST", "/api/owner/password", { old: "ravi-long-password", password: "ravi-new-password" }, R);
  assert.equal(pw.status, 200);
  assert.equal((await call("GET", "/api/owner/me", null, R)).status, 401);
  const R2 = pw.body.token;
  assert.equal((await call("GET", "/api/owner/me", null, R2)).status, 200);

  // the owner moves Ravi to support: his sessions end; then turns him off
  const up = await call("POST", "/api/owner/team/update", { username: "ravi.sales", role: "support" }, T);
  assert.equal(up.body.member.role, "support");
  assert.equal((await call("GET", "/api/owner/me", null, R2)).status, 401, "a new role signs in again");
  const R3 = (await call("POST", "/api/owner/login", { username: "ravi.sales", password: "ravi-new-password" })).body
    .token;
  assert.equal((await call("GET", "/api/owner/schools", null, R3)).status, 200);
  await call("POST", "/api/owner/team/update", { username: "ravi.sales", off: true }, T);
  assert.equal((await call("GET", "/api/owner/me", null, R3)).status, 401);
  assert.equal(
    (await call("POST", "/api/owner/login", { username: "ravi.sales", password: "ravi-new-password" })).status,
    401,
  );
  await call("POST", "/api/owner/team/update", { username: "ravi.sales", off: false }, T);

  // a forgotten password: a new link; the old password stops
  const nl = await call("POST", "/api/owner/team/link", { username: "ravi.sales" }, T);
  assert.equal(nl.status, 200);
  assert.equal(
    (await call("POST", "/api/owner/login", { username: "ravi.sales", password: "ravi-new-password" })).status,
    401,
  );
  assert.equal(
    (await call("POST", "/api/owner/invite", { code: codeOf(nl.body.link), password: "ravi-third-pass" })).status,
    200,
  );

  // the team page: members, the permission table, the activity log
  const team = (await call("GET", "/api/owner/team", null, T)).body;
  assert.equal(team.owner.username, "meeran");
  assert.deepEqual(
    team.team.map((m) => m.username),
    ["ravi.sales", "farah.accounts"],
  );
  assert.ok(team.log.some((l) => l.by === "farah.accounts" && /added the school Hill School/.test(l.text)));
  assert.ok(team.log.some((l) => l.by === "meeran" && /made Ravi Support/.test(l.text)));
  assert.ok(!JSON.stringify(team).includes("hash"), "no password hashes leave the server");
  assert.equal(fs.statSync(path.join(dir, "cloud", "office.json")).mode & 0o777, 0o600);
});

test("products: one price list; a price change is kept in the history; checks", async () => {
  const { call, dir } = setup();
  const T = (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body.token;
  const d = (await call("GET", "/api/owner/products", null, T)).body;
  assert.ok(d.products.length >= 10, "the price list starts from the sales deck");
  const kit = d.products.find((p) => p.name === "Budget kit");
  assert.equal(kit.price, 39999);
  assert.equal(kit.gst, 18);
  assert.deepEqual(d.gst, [18, 12, 5, 0]);

  assert.equal((await call("POST", "/api/owner/products", { name: "" }, T)).status, 400);
  assert.equal((await call("POST", "/api/owner/products", { name: "X", gst: 7 }, T)).status, 400);
  assert.equal((await call("POST", "/api/owner/products", { name: "X", code: "12ab" }, T)).status, 400);
  assert.equal((await call("POST", "/api/owner/products", { name: "X", price: -1 }, T)).status, 400);
  assert.equal((await call("POST", "/api/owner/products", { name: "X", type: "car" }, T)).status, 400);

  const add = await call(
    "POST",
    "/api/owner/products",
    { name: "Spare MagicPen", type: "addon", per: "unit", price: 450, gst: 18, code: "8471", maxDiscount: 5 },
    T,
  );
  assert.equal(add.status, 200);
  const id = add.body.product.id;
  const ch = await call("POST", "/api/owner/products", { id, price: 499 }, T);
  assert.equal(ch.body.product.price, 499);
  assert.equal(ch.body.product.history[0].price, 450, "the old price is kept");
  await call("POST", "/api/owner/products", { id, retired: true }, T);
  const again = (await call("GET", "/api/owner/products", null, T)).body.products.find((p) => p.id === id);
  assert.equal(again.retired, true);
  const log = (await call("GET", "/api/owner/team", null, T)).body.log.map((l) => l.text);
  assert.ok(log.some((t) => /Spare MagicPen: ₹450 → ₹499/.test(t)));
  assert.ok(log.some((t) => /retired Spare MagicPen/.test(t)));

  // it survives a restart
  const cloud2 = createCloud({ dir: path.join(dir, "cloud"), domain: "magictouch.maqsusi.education", log: {} });
  const T2 = (
    await cloud2.handle({
      method: "POST",
      path: "/api/owner/login",
      body: { username: "meeran", password: "a-long-owner-pass" },
      headers: {},
      ip: "1.1.1.1",
    })
  ).body.token;
  const p2 = await cloud2.handle({
    method: "GET",
    path: "/api/owner/products",
    headers: { authorization: "Bearer " + T2 },
  });
  assert.equal(p2.body.products.find((p) => p.id === id).price, 499);
});
