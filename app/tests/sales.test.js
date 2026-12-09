// Owner console sales side (server/office.js through /api/owner/lead…, /quote…): leads and
// follow-ups, quotes with the salesperson's discount limit, the quote PDF, and a won quote
// turning into a draft invoice for Accounts. Each salesperson sees only their own.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createCloud } from "../server/cloud.js";

const codeOf = (link) => new URL(link).searchParams.get("invite");

test("sales: leads, follow-ups, quotes, discount limit, won quote makes a draft invoice, roles", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-sales-"));
  const t = Date.parse("2026-12-09T06:00:00Z");
  const cloud = createCloud({ dir, domain: "magictouch.maqsusi.education", log: {}, now: () => t });
  cloud.setOwner("meeran", "a-long-owner-pass");
  const call = (method, p, body, token, query = {}) =>
    cloud.handle({
      method,
      path: p,
      body: body || {},
      query,
      headers: token ? { authorization: "Bearer " + token } : {},
      ip: "2.2.2.2",
    });
  const T = (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body.token;
  const member = async (username, role) => {
    const r = await call("POST", "/api/owner/team", { username, name: username, role }, T);
    await call("POST", "/api/owner/invite", { code: codeOf(r.body.link), password: username + "-long-password" });
    return (await call("POST", "/api/owner/login", { username, password: username + "-long-password" })).body.token;
  };
  const R = await member("ravi", "sales");
  const S = await member("sana", "sales");
  const A = await member("anil", "accounts");
  const P = await member("priya", "support");

  // a salesperson adds a lead; it is theirs
  assert.equal((await call("POST", "/api/owner/leads", { school: "" }, R)).status, 400);
  assert.equal((await call("POST", "/api/owner/leads", { school: "X", nextOn: "9 Dec" }, R)).status, 400);
  const l1 = await call(
    "POST",
    "/api/owner/leads",
    {
      school: "Green Valley School",
      city: "Kukatpally",
      contact: "Mrs Rao, Principal",
      phone: "98480 12345",
      email: "principal@greenvalley.test",
      classrooms: 6,
      value: 400000,
      nextOn: "2026-12-10",
      nextNote: "Book the demo",
    },
    R,
  );
  assert.equal(l1.status, 200, JSON.stringify(l1.body));
  assert.equal(l1.body.lead.owner, "ravi");
  assert.equal(l1.body.lead.stage, "lead");
  const L = l1.body.lead.id;
  // a salesperson cannot hand it to someone else; the owner can
  assert.equal((await call("POST", "/api/owner/leads", { id: L, owner: "sana" }, R)).status, 400);
  const l2 = (await call("POST", "/api/owner/leads", { school: "Sunrise High", value: 250000 }, S)).body.lead;

  // each salesperson sees only their own; the owner and accounts see all; support sees none
  const mine = (await call("GET", "/api/owner/leads", null, R)).body;
  assert.deepEqual(
    mine.leads.map((x) => x.school),
    ["Green Valley School"],
  );
  assert.equal(mine.canWrite, true);
  assert.equal(mine.capDiscount, true);
  assert.equal((await call("GET", "/api/owner/leads", null, T)).body.leads.length, 2);
  const acc = (await call("GET", "/api/owner/leads", null, A)).body;
  assert.equal(acc.leads.length, 2);
  assert.equal(acc.canWrite, false);
  assert.equal((await call("POST", "/api/owner/leads", { school: "Y" }, A)).status, 403, "accounts reads only");
  assert.equal((await call("GET", "/api/owner/leads", null, P)).status, 403, "support has no sales");
  assert.equal((await call("POST", "/api/owner/lead/log", { id: l2.id, text: "hi" }, R)).status, 400, "not his");

  // log a call, move to demo, set the next follow-up; lost needs a reason
  const lg = await call(
    "POST",
    "/api/owner/lead/log",
    { id: L, kind: "call", text: "Demo on Friday", stage: "demo", nextOn: "2026-12-12", nextNote: "Demo 11 am" },
    R,
  );
  assert.equal(lg.status, 200, JSON.stringify(lg.body));
  assert.equal(lg.body.lead.stage, "demo");
  assert.equal(lg.body.lead.nextOn, "2026-12-12");
  assert.equal(lg.body.lead.log[0].from, "lead");
  assert.equal((await call("POST", "/api/owner/lead/log", { id: l2.id, stage: "lost" }, S)).status, 400);
  assert.equal(
    (await call("POST", "/api/owner/lead/log", { id: l2.id, stage: "lost", lostReason: "Budget" }, S)).status,
    200,
  );

  // a quote: the salesperson keeps to the price list and the product's discount limit
  const prods = mine.products;
  const kit = prods.find((p) => p.type === "kit" && p.price > 0);
  assert.ok(kit, "a priced kit in the seeded price list");
  const line = { productId: kit.id, qty: 6, rate: kit.price, discount: 0 };
  let r = await call(
    "POST",
    "/api/owner/quotes",
    { leadId: L, lines: [{ ...line, discount: kit.maxDiscount + 5 }] },
    R,
  );
  assert.equal(r.status, 400);
  assert.match(r.body.error, /up to/);
  r = await call("POST", "/api/owner/quotes", { leadId: L, lines: [{ ...line, rate: 1 }] }, R);
  assert.match(r.body.error, /price list/);
  r = await call("POST", "/api/owner/quotes", { leadId: L, lines: [{ name: "Custom", qty: 1, rate: 100 }] }, R);
  assert.match(r.body.error, /price list only/);
  r = await call("POST", "/api/owner/quotes", { leadId: l2.id, lines: [line] }, R);
  assert.equal(r.status, 400, "not his lead");
  r = await call("POST", "/api/owner/quotes", { leadId: L, lines: [{ ...line, discount: kit.maxDiscount }] }, R);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const Q = r.body.quote.id;
  assert.equal(r.body.quote.status, "draft");
  assert.equal(r.body.quote.validUntil, "2027-01-08", "30 days by default");
  const expect = Math.round(6 * kit.price * (1 - kit.maxDiscount / 100) * 1.18);
  assert.ok(Math.abs(r.body.quote.totals.total - expect) <= 1, `${r.body.quote.totals.total} vs ${expect}`);
  // the owner may go past the limit
  const ownQ = await call("POST", "/api/owner/quotes", { leadId: L, lines: [{ ...line, discount: 30 }] }, T);
  assert.equal(ownQ.status, 200);
  assert.equal((await call("POST", "/api/owner/quote/delete", { id: ownQ.body.quote.id }, T)).status, 200);
  assert.equal((await call("GET", "/api/owner/quote/pdf", null, R, { id: Q })).status, 400, "send it first");

  // send: it gets its number, the lead moves to "Quote sent", it can no longer be changed
  r = await call("POST", "/api/owner/quote/send", { id: Q }, R);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.quote.no, "Q-0001");
  assert.equal(r.body.quote.date, "2026-12-09");
  assert.equal((await call("GET", "/api/owner/leads", null, R)).body.leads[0].stage, "quote");
  assert.equal((await call("POST", "/api/owner/quotes", { id: Q, leadId: L, lines: [line] }, R)).status, 400);
  assert.equal((await call("POST", "/api/owner/quote/delete", { id: Q }, R)).status, 400);

  // the quotation PDF
  const pdf = await call("GET", "/api/owner/quote/pdf", null, R, { id: Q });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.file, "Q-0001.pdf");
  const buf = Buffer.from(pdf.body.pdf, "base64");
  assert.equal(buf.subarray(0, 5).toString(), "%PDF-");
  const text = [...buf.toString("latin1").matchAll(/stream\r?\n([\s\S]*?)endstream/g)]
    .map((m) => {
      try {
        return zlib.inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
      } catch {
        return m[1];
      }
    })
    .join("\n");
  assert.match(text, /QUOTATION/);
  assert.match(text, /Valid until/);
  assert.match(text, /Green Valley School/);
  assert.doesNotMatch(text, /TAX INVOICE/);
  // email needs a mailbox
  assert.equal((await call("POST", "/api/owner/quote/email", { id: Q }, R)).status, 502);

  // won: the lead is won, a draft invoice with the same lines waits for Accounts
  r = await call("POST", "/api/owner/quote/won", { id: Q }, R);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.quote.status, "won");
  const lead = (await call("GET", "/api/owner/leads", null, R)).body.leads[0];
  assert.equal(lead.stage, "won");
  assert.equal(lead.value, r.body.quote.totals.total);
  assert.equal(lead.nextOn, "");
  const inv = (await call("GET", "/api/owner/invoice", null, A, { id: r.body.invoiceId })).body.invoice;
  assert.equal(inv.status, "draft");
  assert.equal(inv.fromQuote, "Q-0001");
  assert.equal(inv.lines[0].productId, kit.id);
  assert.equal(inv.lines[0].discount, kit.maxDiscount);
  assert.equal(inv.total, r.body.quote.totals.total);
  assert.equal((await call("GET", "/api/owner/invoices", null, R)).status, 403, "sales does not see invoices");
  assert.equal((await call("POST", "/api/owner/quote/won", { id: Q }, R)).status, 400, "only once");
});
