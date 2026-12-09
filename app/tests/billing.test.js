// GST invoices in the owner console: the arithmetic (server/billing.js), the PDF
// (server/invoice-pdf.js), the mail sender (server/mailer.js, against a tiny local SMTP server)
// and the invoice flow through /api/owner/… (draft → issue → email → payment → credit note).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import zlib from "node:zlib";
import { fyOf, invoiceTotals, rupeesInWords, invoiceStatus, inr2 } from "../public/shared/billing.js";
import { invoicePdf } from "../server/invoice-pdf.js";
import { sendMail, buildMessage, emailList } from "../server/mailer.js";
import { createCloud } from "../server/cloud.js";

test("financial year, GST split, round off, words", () => {
  assert.equal(fyOf("2026-04-01"), "26-27");
  assert.equal(fyOf("2027-03-31"), "26-27");
  assert.equal(fyOf("2026-03-31"), "25-26");
  assert.equal(fyOf("2099-12-01"), "99-00");

  // 8 walls × ₹3,972.50 at 18% within Telangana
  const t = invoiceTotals([{ qty: 8, rate: 3972.5, gst: 18 }], true);
  assert.equal(t.taxable, 31780);
  assert.equal(t.cgst, 2860.2);
  assert.equal(t.sgst, 2860.2);
  assert.equal(t.igst, 0);
  assert.equal(t.beforeRound, 37500.4);
  assert.equal(t.roundOff, -0.4);
  assert.equal(t.total, 37500);
  // to another state: one IGST line
  const o = invoiceTotals([{ qty: 8, rate: 3972.5, gst: 18 }], false);
  assert.equal(o.igst, 5720.4);
  assert.equal(o.cgst + o.sgst, 0);
  // discount and mixed rates
  const m = invoiceTotals(
    [
      { qty: 2, rate: 39999, gst: 18, discount: 8 },
      { qty: 1, rate: 1000, gst: 5 },
      { qty: 1, rate: 500, gst: 0 },
    ],
    true,
  );
  assert.equal(m.lines[0].discountAmt, 6399.84);
  assert.equal(m.lines[0].taxable, 73598.16);
  assert.deepEqual(
    m.byRate.map((x) => x.gst),
    [18, 5, 0],
  );
  assert.equal(m.cgst, m.sgst, "CGST and SGST are always equal");

  assert.equal(rupeesInWords(37500), "Rupees thirty-seven thousand five hundred only");
  assert.equal(
    rupeesInWords(1234567.5),
    "Rupees twelve lakh thirty-four thousand five hundred sixty-seven and fifty paise only",
  );
  assert.equal(rupeesInWords(10000000), "Rupees one crore only");
  assert.equal(rupeesInWords(0), "Rupees zero only");
  assert.equal(inr2(123456.5), "1,23,456.50");
});

test("invoice status: due, part paid, overdue, paid, cancelled, draft", () => {
  const inv = { status: "issued", total: 1000, due: "2026-12-20", payments: [] };
  assert.equal(invoiceStatus(inv, "2026-12-10").k, "due");
  assert.equal(invoiceStatus(inv, "2026-12-23").label, "3 days late");
  assert.equal(invoiceStatus({ ...inv, payments: [{ amount: 400, on: "2026-12-11" }] }, "2026-12-12").k, "part");
  assert.equal(invoiceStatus({ ...inv, payments: [{ amount: 1000, on: "2026-12-11" }] }, "2027-01-30").k, "paid");
  assert.equal(invoiceStatus({ ...inv, cancelled: { no: "X" } }, "2027-01-30").k, "cancelled");
  assert.equal(invoiceStatus({ status: "draft" }, "2027-01-30").k, "draft");
});

const sample = {
  kind: "invoice",
  no: "MT/26-27/0001",
  date: "2026-12-09",
  due: "2026-12-24",
  terms: 15,
  placeOfSupply: "36",
  period: "1 Jan 2027 – 31 Dec 2027",
  billTo: { name: "Little Stars Nursery", address: "Road 3, Secunderabad", gstin: "" },
  lines: [
    {
      name: "MagicTouch licence · Mid-Tier",
      desc: "8 classrooms × 12 months",
      code: "998431",
      qty: 8,
      unit: "walls",
      rate: 30000,
      gst: 18,
      discount: 5,
    },
  ],
};

test("the invoice PDF is a valid PDF with the numbers on it", () => {
  const t = invoiceTotals(sample.lines, true);
  // as stored: the lines as typed, the money in totals
  const inv = { ...sample, totals: t, total: t.total };
  const pdf = invoicePdf(inv, { name: "Maqsusi EduTech", state: "36", address: "Hyderabad", gstin: "36ABCDE1234F1Z5" });
  const s = pdf.toString("latin1");
  assert.ok(s.startsWith("%PDF-1.4"));
  assert.ok(s.trimEnd().endsWith("%%EOF"));
  // the xref offsets point at the objects
  const start = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.ok(s.slice(start).startsWith("xref"));
  const offs = [...s.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  offs.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`));
  // the page text
  const streams = [...s.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) =>
    zlib.inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"),
  );
  const text = streams.join("\n");
  for (const want of [
    "TAX INVOICE",
    "MT/26-27/0001",
    "Little Stars Nursery",
    "CGST 9%",
    "SGST 9%",
    "Rs. " + inr2(t.total),
    "Less discount 5%",
  ])
    assert.ok(text.includes(`(${want}`) || text.includes(want), want);
  assert.ok(![...text].some((c) => c.charCodeAt(0) > 127), "only WinAnsi escapes in the page text");
  // many lines → more than one page
  const many = { ...inv, totals: { ...t, lines: Array.from({ length: 30 }, () => t.lines[0]) } };
  const pdf2 = invoicePdf(many, {}).toString("latin1");
  assert.match(pdf2, /\/Count [2-9]/);
});

/** A tiny SMTP server: records what it is told, accepts AUTH PLAIN for one user. */
function fakeSmtp() {
  const got = [];
  const srv = net.createServer((c) => {
    c.setEncoding("utf8");
    let data = null;
    let buf = "";
    const mail = { rcpt: [] };
    c.write("220 fake ESMTP\r\n");
    c.on("data", (d) => {
      buf += d;
      for (;;) {
        if (data !== null) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          mail.data = buf.slice(0, end);
          buf = buf.slice(end + 5);
          data = null;
          got.push({ ...mail });
          c.write("250 queued\r\n");
          continue;
        }
        const i = buf.indexOf("\r\n");
        if (i < 0) return;
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (/^EHLO/.test(line)) c.write("250-fake\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 1000000\r\n");
        else if (/^AUTH PLAIN /.test(line)) {
          const [, u, p] = Buffer.from(line.slice(11), "base64").toString().split("\0");
          c.write(u === "billing@maqsusi.test" && p === "app-pass" ? "235 ok\r\n" : "535 bad credentials\r\n");
        } else if (/^MAIL FROM:/.test(line)) {
          mail.from = line;
          c.write("250 ok\r\n");
        } else if (/^RCPT TO:/.test(line)) {
          mail.rcpt.push(line.slice(9, -1));
          c.write("250 ok\r\n");
        } else if (line === "DATA") {
          data = "";
          c.write("354 go\r\n");
        } else if (line === "QUIT") {
          c.end("221 bye\r\n");
        } else c.write("500 what\r\n");
      }
    });
  });
  return { srv, got };
}

test("mailer: sends through SMTP with AUTH, attachments and UTF-8 subject; bad password is reported", async () => {
  const { srv, got } = fakeSmtp();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const smtp = {
    host: "127.0.0.1",
    port: srv.address().port,
    user: "billing@maqsusi.test",
    pass: "app-pass",
    starttls: false,
  };
  try {
    const r = await sendMail(smtp, {
      from: "billing@maqsusi.test",
      fromName: "Maqsusi EduTech",
      to: ["principal@school.test"],
      cc: ["accounts@maqsusi.test"],
      subject: "MagicTouch invoice · ₹37,500",
      text: "Hello\n.\nA dot line",
      html: "<p>Hello</p>",
      attachments: [
        { filename: "MT-26-27-0001.pdf", contentType: "application/pdf", content: Buffer.from("%PDF-1.4") },
      ],
    });
    assert.ok(r.ok);
    assert.equal(got.length, 1);
    assert.deepEqual(got[0].rcpt, ["principal@school.test", "accounts@maqsusi.test"]);
    assert.match(got[0].data, /Subject: =\?UTF-8\?B\?/);
    assert.match(got[0].data, /filename="MT-26-27-0001\.pdf"/);
    await assert.rejects(sendMail({ ...smtp, pass: "wrong" }, { to: ["a@b.test"], subject: "x" }), /sign-in/);
    await assert.rejects(sendMail({}, { to: ["a@b.test"] }), /not set up/);
  } finally {
    srv.close();
  }
  assert.deepEqual(emailList("a@b.in, bad; c@d.in"), ["a@b.in", "c@d.in"]);
  const m = buildMessage({ from: "x@y.in", to: ["a@b.in"], subject: "Hi", text: "t", html: "h" });
  assert.match(m.data, /\r\nMIME-Version: 1\.0\r\n/);
});

test("invoices through the owner console: draft, issue, number, email, payment, credit note, roles", async () => {
  const { srv, got } = fakeSmtp();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  let t = Date.parse("2026-12-09T06:00:00Z");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-bill-"));
  const cloud = createCloud({ dir, domain: "magictouch.maqsusi.education", log: {}, now: () => t });
  cloud.setOwner("meeran", "a-long-owner-pass");
  const call = (method, p, body, token, query = {}) =>
    cloud.handle({
      method,
      path: p,
      body: body || {},
      query,
      headers: token ? { authorization: "Bearer " + token } : {},
      ip: "1.1.1.1",
    });
  const T = (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body.token;
  try {
    // company and mail settings (owner only)
    assert.equal((await call("POST", "/api/owner/settings", { company: { gstin: "BAD" } }, T)).status, 400);
    assert.equal(
      (await call("POST", "/api/owner/settings", { company: { state: "36", gstin: "29ABCDE1234F1Z5" } }, T)).status,
      400,
      "GSTIN state must match",
    );
    const st = await call(
      "POST",
      "/api/owner/settings",
      {
        company: {
          name: "Maqsusi EduTech",
          state: "36",
          gstin: "36ABCDE1234F1Z5",
          ifsc: "HDFC0001234",
          account: "5010 0000 1234",
          upi: "maqsusi@upi",
        },
        smtp: {
          host: "127.0.0.1",
          port: 587,
          user: "billing@maqsusi.test",
          pass: "app-pass",
          from: "billing@maqsusi.test",
          cc: "accounts@maqsusi.test",
        },
      },
      T,
    );
    assert.equal(st.status, 200, JSON.stringify(st.body));
    assert.equal(st.body.smtp.passSet, true);
    assert.ok(!("pass" in st.body.smtp), "the mail password never leaves the server");
    assert.equal(st.body.company.account, "501000001234");
    // the test server is plain, on its own port (no STARTTLS); set it the way a local relay would be
    const officeFile = path.join(dir, "office.json");
    const raw = JSON.parse(fs.readFileSync(officeFile, "utf8"));
    raw.settings.smtp.port = srv.address().port;
    raw.settings.smtp.starttls = false;
    fs.writeFileSync(officeFile, JSON.stringify(raw));
    const cloud2 = createCloud({ dir, domain: "magictouch.maqsusi.education", log: {}, now: () => t });
    cloud2.setOwner("meeran", "a-long-owner-pass");
    const call2 = (method, p, body, token, query = {}) =>
      cloud2.handle({
        method,
        path: p,
        body: body || {},
        query,
        headers: token ? { authorization: "Bearer " + token } : {},
        ip: "1.1.1.1",
      });
    const T2 = (await call2("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body
      .token;

    // a school with billing details
    const { id: sid } = (await call2("POST", "/api/owner/schools", { name: "Little Stars", slug: "ls" }, T2)).body;
    assert.equal(
      (await call2("POST", "/api/owner/school", { id: sid, billing: { state: "36", gstin: "37ABCDE1234F1Z5" } }, T2))
        .status,
      400,
    );
    await call2(
      "POST",
      "/api/owner/school",
      {
        id: sid,
        billing: {
          name: "Little Stars Nursery Trust",
          address: "Secunderabad",
          state: "36",
          emails: "principal@school.test, nope",
        },
      },
      T2,
    );

    // a draft from a product: price, GST and code come from the price list
    const prod = (await call2("GET", "/api/owner/products", null, T2)).body.products.find(
      (p) => p.name === "MagicTouch licence · Mid-Tier",
    );
    const d = await call2(
      "POST",
      "/api/owner/invoices",
      { schoolId: sid, lines: [{ productId: prod.id, qty: 8, discount: 5 }], period: "2027" },
      T2,
    );
    assert.equal(d.status, 200, JSON.stringify(d.body));
    const inv0 = d.body.invoice;
    assert.equal(inv0.status, "draft");
    assert.equal(inv0.billTo.name, "Little Stars Nursery Trust");
    assert.equal(inv0.billTo.emails, "principal@school.test");
    assert.equal(inv0.lines[0].rate, 30000);
    assert.equal(inv0.totals.taxable, 228000);
    assert.equal(inv0.totals.cgst, 20520);
    assert.equal(inv0.totals.total, 269040);
    assert.equal(
      (await call2("GET", "/api/owner/invoice/pdf", null, T2, { id: inv0.id })).status,
      400,
      "no PDF of a draft",
    );

    // issue: numbered, fixed; a second invoice gets the next number
    const iss = (await call2("POST", "/api/owner/invoice/issue", { id: inv0.id }, T2)).body.invoice;
    assert.equal(iss.no, "MT/26-27/0001");
    assert.equal(iss.due, "2026-12-24");
    assert.equal(iss.state.k, "due");
    assert.equal(
      (await call2("POST", "/api/owner/invoices", { id: iss.id, lines: [] }, T2)).status,
      400,
      "never changed",
    );
    const d2 = (
      await call2(
        "POST",
        "/api/owner/invoices",
        { schoolId: sid, lines: [{ name: "Training", qty: 1, rate: 5000, gst: 18 }] },
        T2,
      )
    ).body.invoice;
    assert.equal((await call2("POST", "/api/owner/invoice/issue", { id: d2.id }, T2)).body.invoice.no, "MT/26-27/0002");
    const d3 = (
      await call2("POST", "/api/owner/invoices", { schoolId: sid, lines: [{ name: "X", qty: 1, rate: 0 }] }, T2)
    ).body.invoice;
    assert.equal(
      (await call2("POST", "/api/owner/invoice/issue", { id: d3.id }, T2)).status,
      400,
      "a zero invoice is not issued",
    );
    assert.equal((await call2("POST", "/api/owner/invoice/delete", { id: d3.id }, T2)).status, 200);

    // PDF and email
    const pdf = await call2("GET", "/api/owner/invoice/pdf", null, T2, { id: iss.id });
    assert.equal(pdf.body.file, "MT-26-27-0001.pdf");
    assert.ok(Buffer.from(pdf.body.pdf, "base64").toString("latin1").startsWith("%PDF"));
    const em = await call2("POST", "/api/owner/invoice/email", { id: iss.id }, T2);
    assert.equal(em.status, 200, JSON.stringify(em.body));
    assert.equal(got.length, 1);
    assert.deepEqual(got[0].rcpt, ["principal@school.test", "accounts@maqsusi.test"]);
    assert.match(got[0].data, /filename="MT-26-27-0001\.pdf"/);
    assert.equal(em.body.invoice.emails[0].ok, true);

    // payments: part, too much, the rest
    assert.equal(
      (await call2("POST", "/api/owner/invoice/payment", { id: iss.id, amount: 100000, mode: "Bitcoin" }, T2)).status,
      400,
    );
    let pay = await call2(
      "POST",
      "/api/owner/invoice/payment",
      { id: iss.id, amount: 100000, mode: "NEFT", ref: "UTR123" },
      T2,
    );
    assert.equal(pay.body.invoice.state.k, "part");
    assert.equal(pay.body.invoice.state.balance, 169040);
    assert.equal(
      (await call2("POST", "/api/owner/invoice/payment", { id: iss.id, amount: 200000, mode: "UPI" }, T2)).status,
      400,
    );
    // overdue after the due date
    t = Date.parse("2026-12-27T06:00:00Z");
    const T3 = (await call2("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body
      .token;
    const list = (await call2("GET", "/api/owner/invoices", null, T3)).body.invoices;
    assert.equal(list.find((x) => x.id === iss.id).state.label, "3 days late");
    pay = await call2("POST", "/api/owner/invoice/payment", { id: iss.id, amount: 169040, mode: "UPI" }, T3);
    assert.equal(pay.body.invoice.state.k, "paid");

    // a credit note cancels the second invoice
    assert.equal((await call2("POST", "/api/owner/invoice/credit", { id: d2.id }, T3)).status, 400, "needs a reason");
    const cn = (await call2("POST", "/api/owner/invoice/credit", { id: d2.id, reason: "Wrong school" }, T3)).body
      .invoice;
    assert.equal(cn.no, "MT-CN/26-27/0001");
    assert.equal(cn.against, "MT/26-27/0002");
    const after = (await call2("GET", "/api/owner/invoices", null, T3)).body.invoices;
    assert.equal(after.find((x) => x.id === d2.id).state.k, "cancelled");
    assert.equal((await call2("POST", "/api/owner/invoice/credit", { id: d2.id, reason: "again" }, T3)).status, 400);

    // roles: accounts can invoice, sales cannot even see invoices
    const mk = async (username, role) => {
      const r = await call2("POST", "/api/owner/team", { username, name: username, role }, T3);
      return (
        await call2("POST", "/api/owner/invite", {
          code: new URL(r.body.link).searchParams.get("invite"),
          password: "long-password-1",
        })
      ).body.token;
    };
    const A = await mk("farah.accounts", "accounts");
    const S = await mk("ravi.sales", "sales");
    assert.equal((await call2("GET", "/api/owner/invoices", null, A)).status, 200);
    assert.equal(
      (await call2("POST", "/api/owner/invoices", { schoolId: sid, lines: [{ name: "Y", qty: 1, rate: 10 }] }, A))
        .status,
      200,
    );
    // accounts keeps the company details up to date, but the mailbox and its password are the owner's
    assert.equal((await call2("POST", "/api/owner/settings", { company: { branch: "Banjara Hills" } }, A)).status, 200);
    assert.equal((await call2("POST", "/api/owner/settings", { smtp: { host: "evil.test" } }, A)).status, 403);
    assert.ok(
      !("smtp" in (await call2("GET", "/api/owner/settings", null, A)).body),
      "accounts does not see the mail setup",
    );
    assert.equal((await call2("GET", "/api/owner/invoices", null, S)).status, 403);
    assert.equal((await call2("GET", "/api/owner/settings", null, S)).status, 403);
  } finally {
    srv.close();
  }
});

test("payment reminders: 7 days before, on the day, 3 and 14 days late, once each, stop when paid", async () => {
  const { srv, got } = fakeSmtp();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  // 06:00 UTC = 11:30 in India, after the 9 am start
  let t = Date.parse("2026-12-01T06:00:00Z");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-remind-"));
  const mk = () => {
    const c = createCloud({ dir, domain: "magictouch.maqsusi.education", log: {}, now: () => t });
    c.setOwner("meeran", "a-long-owner-pass");
    return c;
  };
  let cloud = mk();
  const call = (method, p, body, token, query = {}) =>
    cloud.handle({
      method,
      path: p,
      body: body || {},
      query,
      headers: token ? { authorization: "Bearer " + token } : {},
      ip: "1.1.1.1",
    });
  const login = async () =>
    (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body.token;
  let T = await login();
  try {
    // no mailbox yet: nothing is sent
    assert.deepEqual(await cloud.runReminders(), { sent: 0, failed: 0, skipped: "off" });
    await call(
      "POST",
      "/api/owner/settings",
      {
        company: { state: "36", terms: 15 },
        smtp: { host: "127.0.0.1", port: 587, user: "billing@maqsusi.test", pass: "app-pass" },
      },
      T,
    );
    const officeFile = path.join(dir, "office.json");
    const raw = JSON.parse(fs.readFileSync(officeFile, "utf8"));
    raw.settings.smtp.port = srv.address().port;
    raw.settings.smtp.starttls = false;
    fs.writeFileSync(officeFile, JSON.stringify(raw));
    cloud = mk();
    T = await login();

    // an invoice dated 1 Dec, due 16 Dec
    const d = await call(
      "POST",
      "/api/owner/invoices",
      {
        billTo: { name: "Little Stars Trust", state: "36", emails: "principal@ls.test" },
        lines: [{ name: "Licence", qty: 2, rate: 1000 }],
      },
      T,
    );
    const id = (await call("POST", "/api/owner/invoice/issue", { id: d.body.invoice.id }, T)).body.invoice.id;
    const at = (ymd, hh = "06") => (t = Date.parse(`${ymd}T${hh}:00:00Z`));

    at("2026-12-05");
    assert.equal((await cloud.runReminders()).sent, 0, "nothing until 7 days before");
    at("2026-12-09", "02"); // 07:30 in India
    assert.equal((await cloud.runReminders()).skipped, "early");
    at("2026-12-09");
    assert.equal((await cloud.runReminders()).sent, 1, "7 days before");
    assert.equal((await cloud.runReminders()).sent, 0, "once");
    assert.match(got.at(-1).data, /Subject: =\?UTF-8\?B\?/);
    assert.match(got.at(-1).data, /application\/pdf/);
    assert.deepEqual(got.at(-1).rcpt, ["principal@ls.test"]);
    at("2026-12-16");
    assert.equal((await cloud.runReminders()).sent, 1, "on the due day");
    at("2026-12-20"); // 4 days late: the 3-days-late one is caught up
    assert.equal((await cloud.runReminders()).sent, 1);
    at("2026-12-26");
    assert.equal((await cloud.runReminders()).sent, 0, "nothing between 3 and 14 days late");
    // turned off: nothing; on again: the 14-days-late one
    T = await login();
    await call("POST", "/api/owner/settings", { reminders: { on: false } }, T);
    at("2026-12-30");
    assert.equal((await cloud.runReminders()).skipped, "off");
    T = await login();
    await call("POST", "/api/owner/settings", { reminders: { on: true } }, T);
    assert.equal((await cloud.runReminders()).sent, 1, "14 days late");
    let inv = (await call("GET", "/api/owner/invoice", null, T, { id })).body.invoice;
    assert.deepEqual(
      inv.reminders.map((r) => r.point),
      [14, 3, 0, -7],
    );
    assert.ok(inv.reminders.every((r) => r.ok && r.by === "auto"));
    // long after: no flood of old reminders
    at("2027-02-10");
    T = await login();
    assert.equal((await cloud.runReminders()).sent, 0);
    // by hand
    const n = got.length;
    const r = await call("POST", "/api/owner/invoice/remind", { id }, T);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(got.length, n + 1);
    assert.match(
      Buffer.from(got.at(-1).data.match(/Subject: =\?UTF-8\?B\?([^?]+)/)[1], "base64").toString(),
      /overdue/,
    );
    // paid: no more
    await call("POST", "/api/owner/invoice/payment", { id, amount: 2360, mode: "UPI" }, T);
    assert.equal((await call("POST", "/api/owner/invoice/remind", { id }, T)).status, 400);
    inv = (await call("GET", "/api/owner/invoice", null, T, { id })).body.invoice;
    assert.equal(inv.state.k, "paid");
  } finally {
    srv.close();
  }
});
