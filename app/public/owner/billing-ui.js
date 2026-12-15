// Owner console: Billing & invoices, and Settings (company details, email). Loaded by owner.js,
// which hands over its helpers. The GST arithmetic is the server's own (/shared/billing.js), so
// the totals shown while a draft is typed are the ones the invoice will carry.
import { invoiceTotals, inr2, fyOf, stateName } from "/shared/billing.js";

const MODES = ["UPI", "NEFT", "RTGS", "IMPS", "Cheque", "Cash"];
const CHIP = { draft: "", due: "", part: "warn", overdue: "bad", paid: "ok", cancelled: "off" };
const rs = (n) => "₹" + inr2(n);
const rs0 = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");

export function initBilling(ctx) {
  const { api, $, esc, may, when } = ctx;
  const day = (ymd) =>
    ymd
      ? new Date(ymd + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
      : "";
  const today = () => new Date().toLocaleDateString("en-CA");
  let invoices = [];
  let company = {};
  let states = [];
  let products = [];
  let schools = [];
  let reminders = { on: false, days: [] };
  let tab = "all";
  let sel = null; // invoice id, or "new"
  let draft = null; // the draft being edited (a copy)

  const TABS = [
    ["all", "All", () => true],
    ["open", "Due", (i) => ["due", "part"].includes(i.state.k)],
    ["overdue", "Overdue", (i) => i.state.k === "overdue"],
    ["paid", "Paid", (i) => i.state.k === "paid"],
    ["draft", "Drafts", (i) => i.state.k === "draft"],
    ["credit", "Credit notes", (i) => i.kind === "credit"],
  ];
  const isInvoice = (i) => i.kind === "invoice";

  async function load() {
    const [d, p, s] = await Promise.all([
      api("/api/owner/invoices"),
      api("/api/owner/products").catch(() => ({ products: [] })),
      api("/api/owner/schools").catch(() => ({ schools: [] })),
    ]);
    invoices = d.invoices;
    company = d.company;
    reminders = d.reminders || reminders;
    states = d.states;
    products = p.products.filter((x) => !x.retired);
    schools = s.schools;
    draw();
    if (sel && sel !== "new" && invoices.some((x) => x.id === sel)) open(sel);
  }

  function draw() {
    const fy = fyOf(today());
    const live = invoices.filter((i) => isInvoice(i) && i.status === "issued" && !i.cancelled);
    const inFy = live.filter((i) => i.fy === fy);
    const invoiced = inFy.reduce((a, i) => a + i.total, 0);
    const collected = inFy.reduce((a, i) => a + (i.state.paid || 0), 0);
    const open = live.filter((i) => i.state.balance > 0);
    const owed = open.reduce((a, i) => a + i.state.balance, 0);
    const late = open.filter((i) => i.state.k === "overdue");
    $("biLine").textContent = `FY ${fy.replace("-", "–")} · amounts include GST`;
    $("biKpis").innerHTML = [
      ["Invoiced this FY", rs0(invoiced), `${inFy.length} invoice${inFy.length === 1 ? "" : "s"}`],
      ["Collected", rs0(collected), `${inFy.filter((i) => i.state.k === "paid").length} paid in full`],
      ["Outstanding", rs0(owed), `${open.length} open · ${late.length} overdue`],
      ["Overdue", rs0(late.reduce((a, i) => a + i.state.balance, 0)), late.length ? "send reminders" : "nothing late"],
    ]
      .map(
        ([k, v, s], n) =>
          `<div class="ow-kpi${n === 3 && late.length ? " ow-kpi-warn" : ""}"><span>${k}</span><b>${v}</b><span>${s}</span></div>`,
      )
      .join("");
    // money owed, by age
    const buckets = [
      ["Not yet due", (i) => i.state.k !== "overdue", "#2FA86A"],
      ["1–30 days late", (i) => i.state.late >= 1 && i.state.late <= 30, "#F3A328"],
      ["31–60 days late", (i) => i.state.late > 30 && i.state.late <= 60, "#E96E24"],
      ["Over 60 days", (i) => i.state.late > 60, "#CC3054"],
    ].map(([k, fn, c]) => [k, open.filter(fn).reduce((a, i) => a + i.state.balance, 0), c]);
    $("biAge").innerHTML = `<div class="ow-age-head"><h2>Money owed, by age</h2><b>${rs0(owed)} outstanding</b></div>
      <div class="ow-age-bar" role="img" aria-label="Money owed by age">${
        owed
          ? buckets
              .filter((b) => b[1] > 0)
              .map(([, v, c]) => `<i style="flex:${v};background:${c}"></i>`)
              .join("")
          : '<i style="flex:1;background:#EFE6EC"></i>'
      }</div>
      <div class="ow-age-keys">${buckets.map(([k, v, c]) => `<span><i style="background:${c}"></i><b>${rs0(v)}</b> ${k}</span>`).join("")}</div>`;
    $("biSetup").hidden = !!(company.gstin && (company.account || company.upi));
    $("biSetup").innerHTML =
      'The company GSTIN and bank or UPI details are not filled in yet, so invoices show placeholders. <a href="#settings">Open Settings</a>.';

    $("biTabs").innerHTML = TABS.map(
      ([k, n, fn]) =>
        `<button type="button" data-t="${k}" aria-pressed="${k === tab}">${n} <small>${invoices.filter(fn).length}</small></button>`,
    ).join("");
    const fn = TABS.find((x) => x[0] === tab)[2];
    const shown = invoices.filter(fn);
    $("biTable").querySelector("tbody").innerHTML = shown
      .map(
        (i) => `<tr data-id="${i.id}" tabindex="0" class="${i.id === sel ? "sel" : ""}">
        <td><b>${i.no ? esc(i.no) : "Draft"}</b>${i.kind === "credit" ? `<span class="ow-sub">cancels ${esc(i.against)}</span>` : ""}</td>
        <td>${esc(i.schoolName || i.billTo.name)}</td>
        <td>${esc(i.period || (i.lines[0] && i.lines[0].name) || "")}${i.lines.length > 1 ? ` <span class="ow-hint">+${i.lines.length - 1}</span>` : ""}</td>
        <td class="num"><b>${i.kind === "credit" ? "−" : ""}${rs(i.total)}</b></td>
        <td>${i.due && i.kind === "invoice" ? day(i.due) : "—"}</td>
        <td><span class="ow-chip ${CHIP[i.state.k] ?? ""}">${i.kind === "credit" ? "Credit note" : esc(i.state.k === "paid" && i.state.paidOn ? "Paid " + day(i.state.paidOn) : i.state.label)}</span></td>
      </tr>`,
      )
      .join("");
    $("biEmpty").hidden = shown.length > 0;
  }

  // ── the panel ──
  function open(id) {
    sel = id;
    const inv = id === "new" ? null : invoices.find((x) => x.id === id);
    if (id !== "new" && !inv) return;
    $("biHint").hidden = true;
    $("biBody").hidden = false;
    if (!inv || inv.status === "draft") {
      draft = inv
        ? JSON.parse(JSON.stringify(inv))
        : {
            schoolId: "",
            billTo: { name: "", address: "", state: "", gstin: "", emails: "" },
            placeOfSupply: company.state || "36",
            terms: company.terms ?? 15,
            date: "",
            period: "",
            notes: "",
            lines: [],
          };
      $("biKind").textContent = "Draft invoice";
      $("biTitle").textContent = inv ? inv.schoolName || "New invoice" : "New invoice";
      drawDraft();
    } else {
      draft = null;
      $("biKind").textContent = inv.kind === "credit" ? "Credit note" : "Tax invoice";
      $("biTitle").textContent = inv.no;
      $("biBody").innerHTML = issuedHtml(inv);
    }
    $("biEdit").classList.add("open");
    draw();
  }
  /** Starts a new invoice for a school (from the Schools page). */
  function startFor(schoolId) {
    open("new");
    pickSchool(schoolId);
  }
  function pickSchool(id) {
    const s = schools.find((x) => x.id === id);
    draft.schoolId = id || "";
    if (s) {
      const b = s.billing || {};
      draft.billTo = {
        name: b.name || s.name,
        address: b.address || "",
        state: b.state || "",
        gstin: b.gstin || "",
        emails: b.emails || "",
      };
      draft.placeOfSupply = b.state || company.state || "36";
      if (!draft.lines.length && s.walls)
        draft.lines.push({
          productId: "",
          name: "",
          desc: "",
          code: "",
          qty: s.walls,
          unit: "walls",
          rate: 0,
          discount: 0,
          gst: 18,
        });
    }
    drawDraft();
  }
  const stateOpts = (v) =>
    `<option value="">Pick the state</option>` +
    states.map(([c, n]) => `<option value="${c}"${c === v ? " selected" : ""}>${esc(n)} (${c})</option>`).join("");
  function drawDraft() {
    const d = draft;
    const intra = d.placeOfSupply === (company.state || "36");
    const t = invoiceTotals(d.lines, intra);
    const ro = !may("invoices", "full");
    $("biBody").innerHTML = `
      <${ro ? "fieldset disabled" : "div"} class="ow-form">
      <label>School <select data-d="schoolId"><option value="">Not a school on MagicTouch</option>${schools
        .map((s) => `<option value="${s.id}"${s.id === d.schoolId ? " selected" : ""}>${esc(s.name)}</option>`)
        .join("")}</select></label>
      <label>Bill to (legal name) <input data-b="name" value="${esc(d.billTo.name)}" maxlength="120" /></label>
      <label>Address <textarea data-b="address" rows="2" maxlength="300">${esc(d.billTo.address)}</textarea></label>
      <div class="ow-two">
        <label>State <select data-b="state">${stateOpts(d.billTo.state)}</select></label>
        <label>School GSTIN <input data-b="gstin" value="${esc(d.billTo.gstin)}" maxlength="15" placeholder="if registered" /></label>
      </div>
      <label>School PAN <input data-b="pan" value="${esc(d.billTo.pan || "")}" maxlength="10" /></label>
      <label>Email the invoice to <input data-b="emails" value="${esc(d.billTo.emails)}" maxlength="300" placeholder="principal@school.in, accounts@school.in" /></label>
      <div class="ow-two">
        <label>Place of supply <select data-d="placeOfSupply">${stateOpts(d.placeOfSupply)}</select></label>
        <label>Payment terms (days) <input data-d="terms" type="number" min="0" max="120" value="${d.terms}" /></label>
      </div>
      <div class="ow-two">
        <label>Invoice date <input data-d="date" type="date" value="${esc(d.date)}" /><span class="ow-hint">empty: the day it is issued</span></label>
        <label>Period <input data-d="period" value="${esc(d.period)}" maxlength="80" placeholder="e.g. Jan–Dec 2027" /></label>
      </div>
      <span class="ow-label">Lines</span>
      <div class="ow-lines">${d.lines.map((l, i) => lineHtml(l, i, t.lines[i])).join("")}</div>
      <button class="ow-btn" type="button" data-act="add">Add a line</button>
      <label>Note on the invoice <input data-d="notes" value="${esc(d.notes)}" maxlength="300" /></label>
      ${totalsHtml(t, intra)}
      ${
        ro
          ? ""
          : `<div class="ow-row">
        <button class="ow-btn ow-primary" type="button" data-act="issue">Issue invoice</button>
        <button class="ow-btn" type="button" data-act="save">Save draft</button>
        ${d.id ? '<button class="ow-btn ow-danger" type="button" data-act="del">Delete draft</button>' : ""}
      </div>`
      }
      <p class="ow-msg" id="biMsg" role="status"></p>
      </${ro ? "fieldset" : "div"}>`;
  }
  function lineHtml(l, i, calc) {
    return `<div class="ow-line" data-i="${i}">
      <label class="ow-line-prod">Product <select data-l="productId"><option value="">Other (type below)</option>${products
        .map((p) => `<option value="${p.id}"${p.id === l.productId ? " selected" : ""}>${esc(p.name)}</option>`)
        .join("")}</select></label>
      <label class="ow-line-name">Name on the invoice <input data-l="name" value="${esc(l.name)}" maxlength="120" /></label>
      <label>Qty <input data-l="qty" type="number" min="0" step="1" value="${l.qty}" /></label>
      <label>Rate ₹ <input data-l="rate" type="number" min="0" step="0.01" value="${l.rate}" /></label>
      <label>Disc. % <input data-l="discount" type="number" min="0" max="100" step="0.5" value="${l.discount || 0}" /></label>
      <label>GST <select data-l="gst">${[18, 12, 5, 0].map((g) => `<option value="${g}"${g === Number(l.gst) ? " selected" : ""}>${g}%</option>`).join("")}</select></label>
      <span class="ow-line-amt">${rs(calc ? calc.taxable : 0)}</span>
      <button class="ow-btn ow-small ow-danger" type="button" data-act="rm" aria-label="Remove line ${i + 1}">Remove</button>
    </div>`;
  }
  function totalsHtml(t, intra) {
    const rows = [["Taxable value", rs(t.taxable)]];
    for (const x of t.byRate)
      if (x.tax)
        intra
          ? rows.push([`CGST ${x.gst / 2}%`, rs(x.tax / 2)], [`SGST ${x.gst / 2}%`, rs(x.tax / 2)])
          : rows.push([`IGST ${x.gst}%`, rs(x.tax)]);
    if (t.roundOff) rows.push(["Round off", (t.roundOff > 0 ? "+" : "") + inr2(t.roundOff)]);
    return `<dl class="ow-totals">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}<div class="ow-total"><dt>Total</dt><dd>${rs(t.total)}</dd></div></dl>`;
  }
  function issuedHtml(inv) {
    const credit = inv.kind === "credit";
    const ro = !may("invoices", "full");
    const s = inv.state;
    return `
      <div class="ow-chips"><span class="ow-chip ${CHIP[s.k] ?? ""}">${credit ? "Credit note" : esc(s.label)}</span>${inv.cancelled ? `<span class="ow-chip off">Cancelled by ${esc(inv.cancelled.no)}</span>` : ""}</div>
      <dl class="ow-facts">
        <div><dt>Bill to</dt><dd>${esc(inv.billTo.name)}</dd></div>
        <div><dt>GSTIN</dt><dd>${esc(inv.billTo.gstin || "Not registered")}</dd></div>
        <div><dt>Date</dt><dd>${day(inv.date)}</dd></div>
        <div><dt>${credit ? "Cancels" : "Due"}</dt><dd>${credit ? esc(inv.against) : day(inv.due)}</dd></div>
        <div><dt>Place of supply</dt><dd>${esc(stateName(inv.placeOfSupply))}</dd></div>
        <div><dt>${credit ? "Reason" : "Balance"}</dt><dd>${credit ? esc(inv.reason) : rs(s.balance ?? 0)}</dd></div>
      </dl>
      <ul class="ow-mini">${inv.totals.lines
        .map(
          (l) =>
            `<li><span>${esc(l.name)} <span class="ow-hint">${l.qty} × ${rs(l.rate)}${l.discount ? ` − ${l.discount}%` : ""}</span></span><b>${rs(l.taxable)}</b></li>`,
        )
        .join("")}</ul>
      ${totalsHtml(inv.totals, !inv.totals.igst)}
      <div class="ow-acts ow-acts-2">
        <button class="ow-btn" type="button" data-act="pdf">Download PDF</button>
        <button class="ow-btn" type="button" data-act="wa">Copy WhatsApp text</button>
      </div>
      ${
        ro
          ? ""
          : `<div class="ow-box">
        <span class="ow-label">Email with the PDF attached</span>
        <div class="ow-row"><input class="ow-grow" id="biTo" value="${esc(inv.billTo.emails)}" placeholder="principal@school.in" /><button class="ow-btn ow-primary" type="button" data-act="email">Send</button></div>
      </div>
      ${
        !credit && !inv.cancelled && s.balance > 0
          ? `<div class="ow-box"><span class="ow-label">Payment reminder</span><p class="ow-hint">${esc(nextReminder(inv))}</p>
        <button class="ow-btn" type="button" data-act="remind">Send a reminder now</button></div>`
          : ""
      }
      ${
        !credit && !inv.cancelled && s.balance > 0
          ? `<div class="ow-box">
        <span class="ow-label">Record a payment</span>
        <div class="ow-two"><label>Amount ₹ <input id="biAmt" type="number" min="0" step="0.01" value="${s.balance}" /></label><label>Received on <input id="biOn" type="date" value="${today()}" /></label></div>
        <div class="ow-seg" id="biMode" role="radiogroup" aria-label="Paid by">${MODES.slice(0, 4)
          .concat(["Cheque"])
          .map((m, n) => `<button type="button" role="radio" aria-checked="${n === 0}" data-mode="${m}">${m}</button>`)
          .join("")}</div>
        <label>Reference (UTR, cheque no.) <input id="biRef" maxlength="60" /></label>
        <button class="ow-btn ow-primary" type="button" data-act="pay">Mark paid</button>
      </div>`
          : ""
      }
      ${
        !credit && !inv.cancelled
          ? `<details class="ow-more"><summary>Fix a mistake</summary><p class="ow-hint">A sent invoice is never edited. Cancel it with a credit note (it keeps its own number), then make a new invoice.</p>
        <label>Why is it cancelled? <input id="biReason" maxlength="200" /></label>
        <button class="ow-btn ow-danger" type="button" data-act="credit">Issue credit note</button></details>`
          : ""
      }`
      }
      <p class="ow-msg" id="biMsg" role="status"></p>
      ${
        inv.payments.length
          ? `<div class="ow-hist"><span class="ow-label">Payments</span><ul>${inv.payments
              .map(
                (p) =>
                  `<li>${rs(p.amount)} · ${esc(p.mode)}${p.ref ? " · " + esc(p.ref) : ""} <span class="ow-hint">${day(p.on)} · ${esc(p.by)}</span></li>`,
              )
              .join("")}</ul></div>`
          : ""
      }
      ${
        (inv.reminders || []).length
          ? `<div class="ow-hist"><span class="ow-label">Reminders</span><ul>${inv.reminders
              .map(
                (e) =>
                  `<li>${e.ok ? "Sent" : "Failed"} to ${esc(e.to.join(", "))} <span class="ow-hint">${when(e.at)} · ${e.by === "auto" ? "automatic" : esc(e.by)}${e.error ? " · " + esc(e.error) : ""}</span></li>`,
              )
              .join("")}</ul></div>`
          : ""
      }
      ${
        inv.emails.length
          ? `<div class="ow-hist"><span class="ow-label">Email log</span><ul>${inv.emails
              .map(
                (e) =>
                  `<li>${e.ok ? "Sent" : "Failed"} to ${esc(e.to.join(", "))} <span class="ow-hint">${when(e.at)} · ${esc(e.by)}${e.error ? " · " + esc(e.error) : ""}</span></li>`,
              )
              .join("")}</ul></div>`
          : ""
      }
      <p class="ow-hint">Issued ${when(inv.issued.at)} by ${esc(inv.issued.by)}</p>`;
  }
  // when the next automatic reminder goes (the same points as the server: −7, 0, 3, 14 days)
  function nextReminder(inv) {
    if (!reminders.on) return "Automatic reminders are off (Settings).";
    if (!inv.billTo.emails) return "No email address on this invoice, so no automatic reminders.";
    const late = -Math.round((new Date(inv.due + "T00:00:00") - new Date(today() + "T00:00:00")) / 864e5);
    const next = reminders.days.find((x) => x > late);
    return next === undefined
      ? "The last automatic reminder has gone. Call the school, or send one more now."
      : `Next automatic reminder: ${day(addDays(inv.due, next))} (${next < 0 ? -next + " days before the due date" : next === 0 ? "on the due date" : next + " days late"}).`;
  }
  const addDays = (ymd, n) => {
    const x = new Date(ymd + "T00:00:00Z");
    x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
  };
  const msg = (t, good) => {
    const m = $("biMsg");
    if (!m) return;
    m.className = "ow-msg" + (good ? " ok" : "");
    m.textContent = t;
  };

  // typing in the draft: keep the copy in step, refresh the totals
  $("biBody").addEventListener("input", (e) => {
    if (!draft) return;
    const el = e.target;
    if (el.dataset.b) draft.billTo[el.dataset.b] = el.value;
    else if (el.dataset.d && el.dataset.d !== "schoolId")
      draft[el.dataset.d] = el.dataset.d === "terms" ? Number(el.value) : el.value;
    else if (el.dataset.l) {
      const i = Number(el.closest(".ow-line").dataset.i);
      const l = draft.lines[i];
      if (el.dataset.l === "productId") {
        const p = products.find((x) => x.id === el.value);
        Object.assign(
          l,
          p
            ? { productId: p.id, name: p.name, desc: p.desc, code: p.code, rate: p.price, gst: p.gst }
            : { productId: "" },
        );
        drawDraft();
        return;
      }
      l[el.dataset.l] = el.dataset.l === "name" ? el.value : Number(el.value);
    } else return;
    if (el.dataset.b === "state" && !draft.placeOfSupplyTouched) draft.placeOfSupply = el.value || draft.placeOfSupply;
    if (el.dataset.d === "placeOfSupply") draft.placeOfSupplyTouched = true;
    // refresh only the numbers, so the field being typed in keeps its place
    const intra = draft.placeOfSupply === (company.state || "36");
    const t = invoiceTotals(draft.lines, intra);
    document.querySelectorAll("#biBody .ow-line").forEach((row, i) => {
      row.querySelector(".ow-line-amt").textContent = rs(t.lines[i].taxable);
    });
    $("biBody").querySelector(".ow-totals").outerHTML = totalsHtml(t, intra);
  });
  $("biBody").addEventListener("change", (e) => {
    if (draft && e.target.dataset.d === "schoolId") pickSchool(e.target.value);
    else if (draft && e.target.dataset.b === "state") drawDraft();
    else if (draft && e.target.dataset.d === "placeOfSupply") drawDraft();
  });
  $("biBody").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act],[data-mode]");
    if (!b) return;
    if (b.dataset.mode) {
      b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      return;
    }
    const act = b.dataset.act;
    try {
      if (act === "add") {
        draft.lines.push({
          productId: "",
          name: "",
          desc: "",
          code: "",
          qty: 1,
          unit: "",
          rate: 0,
          discount: 0,
          gst: 18,
        });
        drawDraft();
        return;
      }
      if (act === "rm") {
        draft.lines.splice(Number(b.closest(".ow-line").dataset.i), 1);
        drawDraft();
        return;
      }
      if (act === "save" || act === "issue") {
        const body = {
          ...(draft.id ? { id: draft.id } : {}),
          schoolId: draft.schoolId || undefined,
          billTo: draft.billTo,
          placeOfSupply: draft.placeOfSupply,
          terms: draft.terms,
          date: draft.date,
          period: draft.period,
          notes: draft.notes,
          lines: draft.lines.map((l) => ({ ...l, productId: l.productId || undefined, rate: Number(l.rate) || 0 })),
        };
        let r = await api("/api/owner/invoices", body);
        if (act === "issue") {
          if (
            !confirm(
              `Issue this invoice for ${rs(r.invoice.total)}? It gets the next number and cannot be changed afterwards.`,
            )
          ) {
            sel = r.invoice.id;
            await load();
            return;
          }
          r = await api("/api/owner/invoice/issue", { id: r.invoice.id });
        }
        sel = r.invoice.id;
        await load();
        msg(act === "issue" ? `Issued ${r.invoice.no}. Now email it or download the PDF.` : "Draft saved.", true);
        return;
      }
      if (act === "del") {
        if (!confirm("Delete this draft?")) return;
        await api("/api/owner/invoice/delete", { id: draft.id });
        sel = null;
        $("biEdit").classList.remove("open");
        $("biBody").hidden = true;
        $("biHint").hidden = false;
        $("biTitle").textContent = "Pick an invoice";
        await load();
        return;
      }
      const inv = invoices.find((x) => x.id === sel);
      if (act === "pdf") {
        const r = await api("/api/owner/invoice/pdf?id=" + encodeURIComponent(inv.id));
        const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0));
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        a.download = r.file;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        return;
      }
      if (act === "wa") {
        const text =
          inv.kind === "credit"
            ? `Dear ${inv.billTo.name}, MagicTouch credit note ${inv.no} for ${rs(inv.total)} cancels invoice ${inv.against}. Thank you!`
            : `Dear ${inv.billTo.name}, a gentle reminder that MagicTouch invoice ${inv.no} for ${rs(inv.state.balance || inv.total)} ${inv.state.k === "overdue" ? "was" : "is"} due on ${day(inv.due)}. You can pay by UPI${company.upi ? " (" + company.upi + ")" : ""} or bank transfer; details are on the invoice. Thank you!`;
        await navigator.clipboard?.writeText(text);
        msg("Copied. Paste it into WhatsApp.", true);
        return;
      }
      if (act === "email") {
        msg("Sending …", true);
        await api("/api/owner/invoice/email", { id: inv.id, to: $("biTo").value });
        await load();
        msg("Sent.", true);
        return;
      }
      if (act === "remind") {
        msg("Sending …", true);
        await api("/api/owner/invoice/remind", { id: inv.id });
        await load();
        msg("Reminder sent.", true);
        return;
      }
      if (act === "pay") {
        const mode = $("biBody").querySelector("#biMode [aria-checked=true]").dataset.mode;
        await api("/api/owner/invoice/payment", {
          id: inv.id,
          amount: $("biAmt").value,
          on: $("biOn").value,
          mode,
          ref: $("biRef").value,
        });
        await load();
        msg("Payment recorded.", true);
        return;
      }
      if (act === "credit") {
        if (!confirm(`Cancel ${inv.no} with a credit note for ${rs(inv.total)}?`)) return;
        const r = await api("/api/owner/invoice/credit", { id: inv.id, reason: $("biReason").value });
        sel = r.invoice.id;
        await load();
        msg(`Credit note ${r.invoice.no} issued. Make the right invoice with New invoice.`, true);
      }
    } catch (err) {
      msg(err.message);
    }
  });
  $("biTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-t]");
    if (!b) return;
    tab = b.dataset.t;
    draw();
  });
  $("biTable").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) open(tr.dataset.id);
  });
  $("biTable").addEventListener("keydown", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      open(tr.dataset.id);
    }
  });
  $("biNew").addEventListener("click", () => open("new"));
  $("biClose").addEventListener("click", () => {
    $("biEdit").classList.remove("open");
    sel = null;
    draw();
  });
  return { load, startFor };
}

export function initSettings(ctx) {
  const { api, $, esc } = ctx;
  const fill = (form, data) => {
    for (const el of form.elements) if (el.name && data[el.name] !== undefined) el.value = data[el.name] ?? "";
  };
  async function load() {
    const d = await api("/api/owner/settings");
    $("stState").innerHTML = d.states.map(([c, n]) => `<option value="${c}">${esc(n)} (${c})</option>`).join("");
    fill($("stCompany"), d.company);
    $("stRemindOn").checked = !!(d.reminders && d.reminders.on);
    $("stRemindOn").disabled = !d.canEdit;
    $("stRemindMsg").className = "ow-msg" + (d.mailReady ? "" : " warn");
    $("stRemindMsg").textContent = d.mailReady ? "" : "Nothing is sent until the email settings are saved.";
    $("stMail").hidden = !d.canMail;
    if (d.smtp) fill($("stMail"), d.smtp);
    $("stPass").value = "";
    $("stPass").placeholder = d.smtp && d.smtp.passSet ? "saved · type a new one to change it" : "";
  }
  const read = (form) =>
    Object.fromEntries([...form.elements].filter((el) => el.name).map((el) => [el.name, el.value]));
  const save = (form, key, msgId) => async (e) => {
    e.preventDefault();
    const m = $(msgId);
    m.className = "ow-msg";
    try {
      const body = read(form);
      if (key === "smtp" && body.port) body.port = Number(body.port);
      await api("/api/owner/settings", { [key]: body });
      await load();
      m.className = "ow-msg ok";
      m.textContent = "Saved.";
    } catch (err) {
      m.textContent = err.message;
    }
  };
  $("stCompany").addEventListener("submit", save($("stCompany"), "company", "stCompanyMsg"));
  $("stRemindOn").addEventListener("change", async (e) => {
    const m = $("stRemindMsg");
    try {
      await api("/api/owner/settings", { reminders: { on: e.target.checked } });
      m.className = "ow-msg ok";
      m.textContent = e.target.checked ? "Reminders are on." : "Reminders are off.";
    } catch (err) {
      e.target.checked = !e.target.checked;
      m.className = "ow-msg";
      m.textContent = err.message;
    }
  });
  $("stMail").addEventListener("submit", save($("stMail"), "smtp", "stMailMsg"));
  $("stProvider").addEventListener("change", (e) => {
    const [host, port] = e.target.value.split("|");
    if (!host) return;
    $("stMail").elements.host.value = host;
    $("stMail").elements.port.value = port;
  });
  $("stTest").addEventListener("click", async () => {
    const m = $("stMailMsg");
    m.className = "ow-msg";
    m.textContent = "Sending …";
    try {
      await api("/api/owner/settings/test-email", { to: $("stTestTo").value });
      m.className = "ow-msg ok";
      m.textContent = "Sent. Check that inbox (and its spam folder).";
    } catch (err) {
      m.textContent = err.message;
    }
  });
  return { load };
}
