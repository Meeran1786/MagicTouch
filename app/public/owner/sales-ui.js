// Owner console: Sales pipeline, and Leads & follow-ups with quotes. Loaded by owner.js, which
// hands over its helpers. A salesperson sees only their own leads and quotes (the server filters);
// Accounts reads everything and changes nothing; the owner does all and hands leads around.
import { invoiceTotals, inr2, fyOf, stateName } from "/shared/billing.js";

const rs = (n) => "₹" + inr2(n);
const rs0 = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
const OPEN = ["lead", "demo", "proposal", "quote"];
const KINDS = [
  ["call", "Call"],
  ["visit", "Visit"],
  ["whatsapp", "WhatsApp"],
  ["email", "Email"],
  ["demo", "Demo"],
  ["note", "Note"],
];
const STAGE_CHIP = { lead: "", demo: "own", proposal: "warn", quote: "warn", won: "ok", lost: "off" };
const Q_CHIP = { draft: "", sent: "warn", won: "ok", lost: "off" };

export function initSales(ctx) {
  const { api, $, esc, when, go } = ctx;
  const today = () => new Date().toLocaleDateString("en-CA");
  const day = (ymd) =>
    ymd
      ? new Date(ymd + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
      : "";
  const addDays = (ymd, n) => {
    const d = new Date(ymd + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  let d = null; // the last answer from /api/owner/leads
  let who = ""; // salesperson filter on the pipeline ("" = everyone)
  let tab = "today";
  let sel = null; // lead id, or "new"
  let quoteSel = null; // quote id, or "new", while the quote editor is open
  let qd = null; // the quote being edited (a copy)

  const nameOf = (u) => (u === d.owner ? d.ownerName : (d.people[u] && d.people[u].name) || u);
  const late = (l) => OPEN.includes(l.stage) && l.nextOn && l.nextOn < today();
  const dueToday = (l) => OPEN.includes(l.stage) && l.nextOn && l.nextOn <= today();

  async function fetchAll() {
    d = await api("/api/owner/leads");
  }

  // ── Sales pipeline ──
  async function loadPipeline() {
    await fetchAll();
    drawPipeline();
  }
  function drawPipeline() {
    const leads = d.leads.filter((l) => !who || l.owner === who);
    const quotes = d.quotes.filter((q) => !who || q.owner === who);
    const fy = fyOf(today());
    const open = leads.filter((l) => OPEN.includes(l.stage));
    const won = leads.filter((l) => l.stage === "won" && l.closed && fyOf(l.closed.slice(0, 10)) === fy);
    const lost = leads.filter((l) => l.stage === "lost" && l.closed && fyOf(l.closed.slice(0, 10)) === fy);
    const qOut = quotes.filter((q) => q.status === "sent");
    const fups = open.filter(dueToday);
    const sales = Object.entries(d.people).filter(([, p]) => p.role === "sales");
    $("spLine").textContent = `FY ${fy.replace("-", "–")} · deal values include GST`;
    $("spWho").closest("label").hidden = !isAll();
    $("spWho").innerHTML =
      `<option value="">Everyone</option>` +
      [[d.owner, { name: d.ownerName }], ...sales]
        .filter(([u]) => u)
        .map(([u, p]) => `<option value="${esc(u)}"${u === who ? " selected" : ""}>${esc(p.name || u)}</option>`)
        .join("");
    $("spKpis").innerHTML = [
      [
        "Open pipeline",
        rs0(open.reduce((a, l) => a + (l.value || 0), 0)),
        `${open.length} open deal${open.length === 1 ? "" : "s"}`,
      ],
      [
        "Won this FY",
        rs0(won.reduce((a, l) => a + (l.value || 0), 0)),
        `${won.length} school${won.length === 1 ? "" : "s"}`,
      ],
      ["Quotes out", rs0(qOut.reduce((a, q) => a + q.totals.total, 0)), `${qOut.length} waiting for an answer`],
      [
        "Win rate",
        won.length + lost.length ? Math.round((100 * won.length) / (won.length + lost.length)) + "%" : "—",
        `${won.length} won · ${lost.length} lost this FY`,
      ],
      [
        "Follow-ups due",
        String(fups.length),
        fups.filter(late).length ? `${fups.filter(late).length} overdue` : "all on time",
      ],
    ]
      .map(
        ([k, v, s], n) =>
          `<div class="ow-kpi${n === 4 && fups.some(late) ? " ow-kpi-warn" : ""}"><span>${k}</span><b>${v}</b><span>${s}</span></div>`,
      )
      .join("");
    $("spBoard").innerHTML = OPEN.map((st) => {
      const col = open.filter((l) => l.stage === st).sort((a, b) => (a.nextOn || "9").localeCompare(b.nextOn || "9"));
      return `<section class="ow-col" aria-label="${esc(d.stageNames[st])}">
        <header><b>${esc(d.stageNames[st])}</b><span>${col.length} · ${rs0(col.reduce((a, l) => a + (l.value || 0), 0))}</span></header>
        ${
          col
            .map(
              (l) => `<button type="button" class="ow-deal${late(l) ? " late" : ""}" data-lead="${l.id}">
            <b>${esc(l.school)}</b>
            <span>${esc([l.city, l.classrooms ? l.classrooms + " classrooms" : ""].filter(Boolean).join(" · "))}</span>
            <span class="ow-deal-foot"><em>${l.value ? rs0(l.value) : "No value yet"}</em>${
              l.nextOn ? `<i>${late(l) ? "Overdue " : ""}${day(l.nextOn)}</i>` : ""
            }</span>
            ${d.canAssign || !d.capDiscount ? `<span class="ow-hint">${esc(nameOf(l.owner))}</span>` : ""}
          </button>`,
            )
            .join("") || '<p class="ow-empty">Nothing here.</p>'
        }
      </section>`;
    }).join("");
    // sales by product: the lines of quotes that were won this FY
    const by = new Map();
    for (const q of quotes)
      if (q.status === "won" && q.won && fyOf(q.won.at.slice(0, 10)) === fy)
        q.totals.lines.forEach((l, i) => {
          const k = q.lines[i].productId || "other:" + l.name;
          const x = by.get(k) || { name: l.name, qty: 0, value: 0, schools: new Set() };
          x.qty += l.qty;
          x.value += l.taxable;
          x.schools.add(q.leadId);
          by.set(k, x);
        });
    const rows = [...by.values()].sort((a, b) => b.value - a.value);
    const top = rows[0] ? rows[0].value : 1;
    $("spProducts").querySelector("tbody").innerHTML = rows
      .map(
        (r) => `<tr><td><b>${esc(r.name)}</b></td><td class="num">${r.qty}</td><td class="num">${r.schools.size}</td>
        <td class="num"><b>${rs0(r.value)}</b></td><td class="ow-barcell"><i style="transform:scaleX(${(r.value / top).toFixed(3)})"></i></td></tr>`,
      )
      .join("");
    $("spProductsEmpty").hidden = rows.length > 0;
    // quotes
    const qs = quotes
      .slice()
      .sort((a, b) => (b.sent ? b.sent.at : b.created.at).localeCompare(a.sent ? a.sent.at : a.created.at));
    $("spQuotes").querySelector("tbody").innerHTML = qs
      .slice(0, 30)
      .map(
        (q) => `<tr data-lead="${q.leadId}" data-quote="${q.id}" tabindex="0">
        <td><b>${q.no ? esc(q.no) : "Draft"}</b></td><td>${esc(q.school)}</td>
        <td class="num"><b>${rs(q.totals.total)}</b></td><td>${q.no ? day(q.validUntil) : "—"}</td>
        <td><span class="ow-chip ${Q_CHIP[q.status]}">${esc(qStatus(q))}</span></td>
        ${d.canAssign || !d.capDiscount ? `<td>${esc(nameOf(q.owner))}</td>` : ""}</tr>`,
      )
      .join("");
    $("spQuotes").querySelector("thead tr").innerHTML =
      `<th>Quote</th><th>School</th><th class="num">Total</th><th>Valid until</th><th>Status</th>` +
      (d.canAssign || !d.capDiscount ? "<th>By</th>" : "");
    $("spQuotesEmpty").hidden = qs.length > 0;
  }
  const isAll = () => d.canAssign || !d.capDiscount;
  const qStatus = (q) =>
    q.status === "sent" && q.validUntil < today()
      ? "Expired"
      : { draft: "Draft", sent: "Sent", won: "Won", lost: "Lost" }[q.status];

  $("spWho").addEventListener("change", (e) => {
    who = e.target.value;
    drawPipeline();
  });
  const toLead = async (leadId, quoteId) => {
    sel = leadId;
    quoteSel = quoteId || null;
    await go("leads");
  };
  $("spBoard").addEventListener("click", (e) => {
    const b = e.target.closest("[data-lead]");
    if (b) toLead(b.dataset.lead);
  });
  $("spQuotes").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-quote]");
    if (tr) toLead(tr.dataset.lead, tr.dataset.quote);
  });
  $("spQuotes").addEventListener("keydown", (e) => {
    const tr = e.target.closest("tr[data-quote]");
    if (tr && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      toLead(tr.dataset.lead, tr.dataset.quote);
    }
  });

  // ── Leads & follow-ups ──
  const TABS = [
    ["today", "Follow up today", (l) => dueToday(l)],
    ["open", "All open", (l) => OPEN.includes(l.stage)],
    ["won", "Won", (l) => l.stage === "won"],
    ["lost", "Lost", (l) => l.stage === "lost"],
    ["all", "All", () => true],
  ];
  async function loadLeads() {
    await fetchAll();
    $("ldNew").hidden = !d.canWrite;
    drawLeads();
    if (sel && (sel === "new" || d.leads.some((l) => l.id === sel))) openLead(sel, quoteSel);
  }
  function drawLeads() {
    $("ldTabs").innerHTML = TABS.map(
      ([k, n, fn]) =>
        `<button type="button" data-t="${k}" aria-pressed="${k === tab}">${n} <small>${d.leads.filter(fn).length}</small></button>`,
    ).join("");
    const fn = TABS.find((x) => x[0] === tab)[2];
    const shown = d.leads
      .filter(fn)
      .sort((a, b) =>
        tab === "today" || tab === "open"
          ? (a.nextOn || "9").localeCompare(b.nextOn || "9")
          : (b.closed || b.created).localeCompare(a.closed || a.created),
      );
    const all = isAll();
    $("ldTable").querySelector("thead tr").innerHTML =
      `<th>School</th><th>Contact</th><th>Stage</th><th class="num">Value</th><th>Next follow-up</th>` +
      (all ? "<th>Salesperson</th>" : "");
    $("ldTable").querySelector("tbody").innerHTML = shown
      .map(
        (l) => `<tr data-id="${l.id}" tabindex="0" class="${l.id === sel ? "sel" : ""}">
        <td><b>${esc(l.school)}</b><span class="ow-sub">${esc(l.city || "")}</span></td>
        <td>${esc(l.contact || "—")}<span class="ow-sub">${esc(l.phone || "")}</span></td>
        <td><span class="ow-chip ${STAGE_CHIP[l.stage]}">${esc(d.stageNames[l.stage])}</span></td>
        <td class="num"><b>${l.value ? rs0(l.value) : "—"}</b></td>
        <td>${l.nextOn ? `<span class="${late(l) ? "ow-late" : ""}">${late(l) ? "Overdue · " : ""}${day(l.nextOn)}</span><span class="ow-sub">${esc(l.nextNote || "")}</span>` : OPEN.includes(l.stage) ? '<span class="ow-late">Not set</span>' : "—"}</td>
        ${all ? `<td>${esc(nameOf(l.owner))}</td>` : ""}
      </tr>`,
      )
      .join("");
    $("ldEmpty").hidden = shown.length > 0;
    $("ldEmpty").textContent =
      tab === "today"
        ? "No follow-ups due today. Well done."
        : d.leads.length
          ? "Nothing here."
          : "No leads yet. Add the first one.";
  }
  $("ldTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-t]");
    if (!b) return;
    tab = b.dataset.t;
    drawLeads();
  });
  const pickRow = (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) openLead(tr.dataset.id);
  };
  $("ldTable").addEventListener("click", pickRow);
  $("ldTable").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pickRow(e);
    }
  });
  $("ldNew").addEventListener("click", () => openLead("new"));
  $("ldClose").addEventListener("click", () => {
    $("ldEdit").classList.remove("open");
    sel = null;
    quoteSel = null;
    drawLeads();
  });

  // the panel: a lead, its edit form, or one of its quotes
  function openLead(id, quoteId) {
    sel = id;
    quoteSel = null;
    qd = null;
    $("ldHint").hidden = true;
    $("ldBody").hidden = false;
    $("ldEdit").classList.add("open");
    if (id === "new") {
      $("ldKind").textContent = "New lead";
      $("ldTitle").textContent = "Add a school";
      $("ldBody").innerHTML = leadForm({ owner: d.me });
    } else {
      const l = d.leads.find((x) => x.id === id);
      if (!l) return;
      if (quoteId) return openQuote(quoteId);
      $("ldKind").textContent = d.stageNames[l.stage];
      $("ldTitle").textContent = l.school;
      $("ldBody").innerHTML = leadView(l);
    }
    drawLeads();
  }
  const people = () =>
    [[d.owner, { name: d.ownerName }], ...Object.entries(d.people).filter(([, p]) => p.role === "sales")].filter(
      ([u]) => u,
    );
  function leadForm(l) {
    const f = (k, label, extra = "") =>
      `<label>${label} <input data-f="${k}" value="${esc(l[k] ?? "")}" ${extra} /></label>`;
    return `<div class="ow-form">
      ${f("school", "School name", 'maxlength="120" required')}
      <div class="ow-two">${f("city", "City / area", 'maxlength="60"')}${f("source", "Came from", 'maxlength="60" placeholder="referral, expo, walk-in …"')}</div>
      <div class="ow-two">${f("contact", "Contact person", 'maxlength="80" placeholder="Principal, correspondent …"')}${f("phone", "Phone", 'maxlength="20" inputmode="tel"')}</div>
      ${f("email", "Email", 'maxlength="120" type="email"')}
      <div class="ow-two">${f("classrooms", "Classrooms", 'type="number" min="0" max="1000"')}${f("value", "Deal value ₹ (with GST)", 'type="number" min="0" step="1000"')}</div>
      ${f("interest", "Interested in", 'maxlength="120" placeholder="Mid-Tier kits, 6 rooms, Telugu"')}
      <div class="ow-two">${f("nextOn", "Next follow-up", `type="date" min="${today()}"`)}${f("nextNote", "What to do then", 'maxlength="200"')}</div>
      ${
        d.canAssign
          ? `<label>Salesperson <select data-f="owner">${people()
              .map(
                ([u, p]) => `<option value="${esc(u)}"${u === l.owner ? " selected" : ""}>${esc(p.name || u)}</option>`,
              )
              .join("")}</select></label>`
          : ""
      }
      <div class="ow-row"><button class="ow-btn ow-primary" type="button" data-act="saveLead">${l.id ? "Save" : "Add lead"}</button>
      ${l.id ? '<button class="ow-btn" type="button" data-act="back">Cancel</button>' : ""}</div>
      <p class="ow-msg" id="ldMsg" role="status"></p></div>`;
  }
  function leadView(l) {
    const digits = String(l.phone || "").replace(/\D/g, "");
    const wa = digits ? (digits.length === 10 ? "91" + digits : digits) : "";
    const qs = d.quotes.filter((q) => q.leadId === l.id);
    const open = OPEN.includes(l.stage);
    return `
      <div class="ow-chips"><span class="ow-chip ${STAGE_CHIP[l.stage]}">${esc(d.stageNames[l.stage])}</span>${
        l.nextOn && open ? `<span class="ow-chip ${late(l) ? "bad" : ""}">Follow up ${day(l.nextOn)}</span>` : ""
      }${l.stage === "lost" && l.lostReason ? `<span class="ow-chip off">${esc(l.lostReason)}</span>` : ""}</div>
      <dl class="ow-facts">
        <div><dt>Contact</dt><dd>${esc(l.contact || "—")}</dd></div>
        <div><dt>Phone</dt><dd>${esc(l.phone || "—")}</dd></div>
        <div><dt>Email</dt><dd>${esc(l.email || "—")}</dd></div>
        <div><dt>City</dt><dd>${esc(l.city || "—")}</dd></div>
        <div><dt>Classrooms</dt><dd>${l.classrooms || "—"}</dd></div>
        <div><dt>Deal value</dt><dd>${l.value ? rs0(l.value) : "—"}</dd></div>
        <div><dt>Interested in</dt><dd>${esc(l.interest || "—")}</dd></div>
        <div><dt>Salesperson</dt><dd>${esc(nameOf(l.owner))}</dd></div>
      </dl>
      ${l.nextNote && open ? `<p class="ow-note"><b>Next:</b> ${esc(l.nextNote)}</p>` : ""}
      <div class="ow-acts ow-acts-3">
        ${digits ? `<a class="ow-btn" href="tel:${esc(l.phone)}">Call</a>` : '<button class="ow-btn" type="button" disabled>Call</button>'}
        ${wa ? `<a class="ow-btn" href="whatsapp://send?phone=${wa}">WhatsApp</a>` : '<button class="ow-btn" type="button" disabled>WhatsApp</button>'}
        ${d.canWrite ? '<button class="ow-btn" type="button" data-act="edit">Edit details</button>' : ""}
      </div>
      ${
        d.canWrite && open
          ? `<div class="ow-box">
        <span class="ow-label">Log what happened</span>
        <div class="ow-seg ow-seg-wrap" id="ldKindSeg" role="radiogroup" aria-label="What was it">${KINDS.map(
          ([k, n], i) => `<button type="button" role="radio" aria-checked="${i === 0}" data-kind="${k}">${n}</button>`,
        ).join("")}</div>
        <label>What was said or agreed <textarea id="ldText" rows="2" maxlength="400"></textarea></label>
        <div class="ow-two">
          <label>Stage <select id="ldStage">${d.stages
            .map((s) => `<option value="${s}"${s === l.stage ? " selected" : ""}>${esc(d.stageNames[s])}</option>`)
            .join("")}</select></label>
          <label>Next follow-up <input id="ldNext" type="date" min="${today()}" value="${esc(l.nextOn && l.nextOn >= today() ? l.nextOn : addDays(today(), 3))}" /></label>
        </div>
        <label>What to do then <input id="ldNextNote" maxlength="200" value="${esc(l.nextNote || "")}" /></label>
        <label id="ldLostWrap" hidden>Why was it lost? <input id="ldLost" maxlength="120" placeholder="budget, timing, chose another product …" /></label>
        <button class="ow-btn ow-primary" type="button" data-act="log">Save</button>
      </div>`
          : ""
      }
      <p class="ow-msg" id="ldMsg" role="status"></p>
      <div class="ow-hist"><span class="ow-label">Quotes</span>
        ${
          qs.length
            ? `<ul class="ow-qlist">${qs
                .map(
                  (q) =>
                    `<li><button type="button" class="ow-link" data-quote="${q.id}">${q.no ? esc(q.no) : "Draft quote"}</button> <b>${rs(q.totals.total)}</b> <span class="ow-chip ${Q_CHIP[q.status]}">${esc(qStatus(q))}</span></li>`,
                )
                .join("")}</ul>`
            : '<p class="ow-hint">No quote yet.</p>'
        }
        ${d.canWrite && open ? '<button class="ow-btn" type="button" data-act="newQuote">New quote</button>' : ""}
      </div>
      ${
        l.log.length
          ? `<div class="ow-hist"><span class="ow-label">History</span><ul>${l.log
              .slice(0, 30)
              .map(
                (x) =>
                  `<li><b>${esc((KINDS.find((k) => k[0] === x.kind) || ["", "Note"])[1])}</b>${x.to ? ` · moved to ${esc(d.stageNames[x.to])}` : ""}${x.text ? ` · ${esc(x.text)}` : ""} <span class="ow-hint">${when(x.at)} · ${esc(nameOf(x.by))}</span></li>`,
              )
              .join("")}</ul></div>`
          : ""
      }
      <p class="ow-hint">Added ${when(l.created)}${l.source ? " · from " + esc(l.source) : ""}</p>`;
  }

  // ── quotes ──
  const stateOpts = (v) =>
    d.states.map(([c, n]) => `<option value="${c}"${c === v ? " selected" : ""}>${esc(n)} (${c})</option>`).join("");
  function openQuote(id) {
    const l = d.leads.find((x) => x.id === sel);
    quoteSel = id;
    const q = id === "new" ? null : d.quotes.find((x) => x.id === id);
    $("ldKind").textContent = q && q.no ? "Quotation " + q.no : "Draft quote";
    $("ldTitle").textContent = l.school;
    if (!q || q.status === "draft") {
      qd = q
        ? JSON.parse(JSON.stringify(q))
        : {
            leadId: l.id,
            billTo: { name: l.school, address: l.city || "" },
            placeOfSupply: d.homeState,
            validUntil: addDays(today(), 30),
            notes: "",
            lines: [],
          };
      drawQuote();
    } else {
      qd = null;
      $("ldBody").innerHTML = quoteView(q);
    }
  }
  function drawQuote() {
    const t = invoiceTotals(qd.lines, qd.placeOfSupply === d.homeState);
    const cap = d.capDiscount;
    $("ldBody").innerHTML = `<div class="ow-form">
      <button class="ow-btn ow-small" type="button" data-act="back">← Back to the lead</button>
      <label>Prepared for (school's name) <input data-q="name" value="${esc(qd.billTo.name)}" maxlength="120" /></label>
      <label>Address <textarea data-q="address" rows="2" maxlength="300">${esc(qd.billTo.address || "")}</textarea></label>
      <div class="ow-two">
        <label>Place of supply <select data-q="placeOfSupply">${stateOpts(qd.placeOfSupply)}</select></label>
        <label>Valid until <input data-q="validUntil" type="date" min="${today()}" value="${esc(qd.validUntil)}" /></label>
      </div>
      <span class="ow-label">Lines${cap ? ' <span class="ow-hint">prices come from the price list; each product shows the most discount you may give</span>' : ""}</span>
      <div class="ow-lines">${qd.lines.map((l, i) => qLine(l, i, t.lines[i])).join("")}</div>
      <button class="ow-btn" type="button" data-act="qAdd">Add a line</button>
      <label>Note on the quote <input data-q="notes" value="${esc(qd.notes || "")}" maxlength="300" /></label>
      ${totals(t, qd.placeOfSupply === d.homeState)}
      <div class="ow-row">
        <button class="ow-btn ow-primary" type="button" data-act="qSend">Send quote</button>
        <button class="ow-btn" type="button" data-act="qSave">Save draft</button>
        ${qd.id ? '<button class="ow-btn ow-danger" type="button" data-act="qDel">Delete draft</button>' : ""}
      </div>
      <p class="ow-msg" id="ldMsg" role="status"></p></div>`;
  }
  function qLine(l, i, calc) {
    const cap = d.capDiscount;
    const p = d.products.find((x) => x.id === l.productId);
    return `<div class="ow-line" data-i="${i}">
      <label class="ow-line-prod">Product <select data-l="productId">${cap ? '<option value="">Pick a product</option>' : '<option value="">Other (type below)</option>'}${d.products
        .map((x) => `<option value="${x.id}"${x.id === l.productId ? " selected" : ""}>${esc(x.name)}</option>`)
        .join("")}</select></label>
      <label class="ow-line-name">Name on the quote <input data-l="name" value="${esc(l.name)}" maxlength="120" ${cap ? "readonly" : ""} /></label>
      <label>Qty <input data-l="qty" type="number" min="1" step="1" value="${l.qty}" /></label>
      <label>Rate ₹ <input data-l="rate" type="number" min="0" step="0.01" value="${l.rate}" ${cap ? "readonly" : ""} /></label>
      <label>Disc. %${cap && p ? ` (max ${p.maxDiscount})` : ""} <input data-l="discount" type="number" min="0" max="${cap && p ? p.maxDiscount : 100}" step="0.5" value="${l.discount || 0}" /></label>
      <label>GST <select data-l="gst" ${cap ? "disabled" : ""}>${[18, 12, 5, 0].map((g) => `<option value="${g}"${g === Number(l.gst) ? " selected" : ""}>${g}%</option>`).join("")}</select></label>
      <span class="ow-line-amt">${rs(calc ? calc.taxable : 0)}</span>
      <button class="ow-btn ow-small ow-danger" type="button" data-act="qRm" aria-label="Remove line ${i + 1}">Remove</button>
    </div>`;
  }
  function totals(t, intra) {
    const rows = [["Value before GST", rs(t.taxable)]];
    for (const x of t.byRate)
      if (x.tax)
        intra
          ? rows.push([`CGST ${x.gst / 2}%`, rs(x.tax / 2)], [`SGST ${x.gst / 2}%`, rs(x.tax / 2)])
          : rows.push([`IGST ${x.gst}%`, rs(x.tax)]);
    if (t.roundOff) rows.push(["Round off", (t.roundOff > 0 ? "+" : "") + inr2(t.roundOff)]);
    return `<dl class="ow-totals">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}<div class="ow-total"><dt>Quote total</dt><dd>${rs(t.total)}</dd></div></dl>`;
  }
  function quoteView(q) {
    const w = d.canWrite;
    return `<button class="ow-btn ow-small" type="button" data-act="back">← Back to the lead</button>
      <div class="ow-chips"><span class="ow-chip ${Q_CHIP[q.status]}">${esc(qStatus(q))}</span>${q.invoiceId ? '<span class="ow-chip ok">Draft invoice made</span>' : ""}</div>
      <dl class="ow-facts">
        <div><dt>Prepared for</dt><dd>${esc(q.billTo.name)}</dd></div>
        <div><dt>Date</dt><dd>${day(q.date)}</dd></div>
        <div><dt>Valid until</dt><dd>${day(q.validUntil)}</dd></div>
        <div><dt>Place of supply</dt><dd>${esc(stateName(q.placeOfSupply))}</dd></div>
      </dl>
      <ul class="ow-mini">${q.totals.lines
        .map(
          (l) =>
            `<li><span>${esc(l.name)} <span class="ow-hint">${l.qty} × ${rs(l.rate)}${l.discount ? ` − ${l.discount}%` : ""}</span></span><b>${rs(l.taxable)}</b></li>`,
        )
        .join("")}</ul>
      ${totals(q.totals, !q.totals.igst)}
      <div class="ow-acts ow-acts-2">
        <button class="ow-btn" type="button" data-act="qPdf">Download PDF</button>
        <button class="ow-btn" type="button" data-act="qWa">Copy WhatsApp text</button>
      </div>
      ${
        w && q.status === "sent"
          ? `<div class="ow-box">
        <span class="ow-label">Email with the PDF attached${d.canMail ? "" : ' <span class="ow-hint">(the mailbox is not set up yet: Settings)</span>'}</span>
        <div class="ow-row"><input class="ow-grow" id="qTo" value="${esc(q.billTo.email || "")}" placeholder="principal@school.in" /><button class="ow-btn ow-primary" type="button" data-act="qEmail">Send</button></div>
      </div>
      <div class="ow-box">
        <span class="ow-label">The school said yes</span>
        <p class="ow-hint">Marks the lead won and makes a draft invoice with these lines for Accounts to check and issue.</p>
        <button class="ow-btn ow-primary" type="button" data-act="qWon">Mark won</button>
      </div>`
          : ""
      }
      <p class="ow-msg" id="ldMsg" role="status"></p>
      ${
        q.emails.length
          ? `<div class="ow-hist"><span class="ow-label">Email log</span><ul>${q.emails
              .map(
                (e) =>
                  `<li>${e.ok ? "Sent" : "Failed"} to ${esc(e.to.join(", "))} <span class="ow-hint">${when(e.at)} · ${esc(nameOf(e.by))}${e.error ? " · " + esc(e.error) : ""}</span></li>`,
              )
              .join("")}</ul></div>`
          : ""
      }
      <p class="ow-hint">Made ${when(q.created.at)} by ${esc(nameOf(q.created.by))}${q.sent ? ` · sent ${when(q.sent.at)}` : ""}</p>`;
  }
  const msg = (t, good) => {
    const m = $("ldMsg");
    if (!m) return;
    m.className = "ow-msg" + (good ? " ok" : "");
    m.textContent = t;
  };
  const reload = async (leadId, quoteId) => {
    await fetchAll();
    drawLeads();
    if (leadId) {
      openLead(leadId);
      if (quoteId) openQuote(quoteId);
    }
  };

  $("ldBody").addEventListener("input", (e) => {
    if (!qd) return;
    const el = e.target;
    if (el.dataset.q) {
      if (el.dataset.q === "name" || el.dataset.q === "address") qd.billTo[el.dataset.q] = el.value;
      else qd[el.dataset.q] = el.value;
      if (el.dataset.q !== "placeOfSupply") return;
    } else if (el.dataset.l) {
      const i = Number(el.closest(".ow-line").dataset.i);
      const l = qd.lines[i];
      if (el.dataset.l === "productId") {
        const p = d.products.find((x) => x.id === el.value);
        Object.assign(
          l,
          p
            ? { productId: p.id, name: p.name, desc: p.desc, code: p.code, rate: p.price, gst: p.gst }
            : { productId: "" },
        );
        drawQuote();
        return;
      }
      l[el.dataset.l] = el.dataset.l === "name" ? el.value : Number(el.value);
    } else return;
    const intra = qd.placeOfSupply === d.homeState;
    const t = invoiceTotals(qd.lines, intra);
    document.querySelectorAll("#ldBody .ow-line").forEach((row, i) => {
      row.querySelector(".ow-line-amt").textContent = rs(t.lines[i].taxable);
    });
    $("ldBody").querySelector(".ow-totals").outerHTML = totals(t, intra);
  });
  $("ldBody").addEventListener("change", (e) => {
    if (e.target.id === "ldStage") $("ldLostWrap").hidden = e.target.value !== "lost";
  });
  $("ldBody").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act],[data-kind],[data-quote]");
    if (!b) return;
    if (b.dataset.kind) {
      b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      return;
    }
    if (b.dataset.quote) return openQuote(b.dataset.quote);
    const act = b.dataset.act;
    const l = d.leads.find((x) => x.id === sel);
    try {
      if (act === "edit") {
        $("ldBody").innerHTML = leadForm(l);
        return;
      }
      if (act === "back") return openLead(sel);
      if (act === "saveLead") {
        const body = { ...(l ? { id: l.id } : {}) };
        $("ldBody")
          .querySelectorAll("[data-f]")
          .forEach((el) => (body[el.dataset.f] = el.value));
        const r = await api("/api/owner/leads", body);
        tab = r.lead.nextOn && r.lead.nextOn <= today() ? "today" : "open";
        await reload(r.lead.id);
        msg(l ? "Saved." : "Lead added.", true);
        return;
      }
      if (act === "log") {
        const r = await api("/api/owner/lead/log", {
          id: l.id,
          kind: $("ldBody").querySelector("#ldKindSeg [aria-checked=true]").dataset.kind,
          text: $("ldText").value,
          stage: $("ldStage").value,
          nextOn: ["won", "lost"].includes($("ldStage").value) ? "" : $("ldNext").value,
          nextNote: $("ldNextNote").value,
          lostReason: $("ldLost").value,
        });
        await reload(r.lead.id);
        msg("Saved.", true);
        return;
      }
      if (act === "newQuote") return openQuote("new");
      if (act === "qAdd") {
        qd.lines.push({
          productId: "",
          name: "",
          desc: "",
          code: "",
          qty: l.classrooms || 1,
          unit: "",
          rate: 0,
          discount: 0,
          gst: 18,
        });
        drawQuote();
        return;
      }
      if (act === "qRm") {
        qd.lines.splice(Number(b.closest(".ow-line").dataset.i), 1);
        drawQuote();
        return;
      }
      if (act === "qSave" || act === "qSend") {
        let r = await api("/api/owner/quotes", {
          ...(qd.id ? { id: qd.id } : {}),
          leadId: qd.leadId,
          billToName: qd.billTo.name,
          address: qd.billTo.address,
          placeOfSupply: qd.placeOfSupply,
          validUntil: qd.validUntil,
          notes: qd.notes,
          lines: qd.lines.map((x) => ({ ...x, productId: x.productId || undefined, rate: Number(x.rate) || 0 })),
        });
        if (act === "qSend") {
          if (
            !confirm(
              `Send this quote for ${rs(r.quote.totals.total)}? It gets its number and cannot be changed afterwards.`,
            )
          ) {
            await reload(sel, r.quote.id);
            return;
          }
          r = await api("/api/owner/quote/send", { id: r.quote.id });
        }
        await reload(sel, r.quote.id);
        msg(act === "qSend" ? `Quote ${r.quote.no} is ready. Email it or download the PDF.` : "Draft saved.", true);
        return;
      }
      if (act === "qDel") {
        if (!confirm("Delete this draft quote?")) return;
        await api("/api/owner/quote/delete", { id: qd.id });
        await reload(sel);
        return;
      }
      const q = d.quotes.find((x) => x.id === quoteSel);
      if (act === "qPdf") {
        const r = await api("/api/owner/quote/pdf?id=" + encodeURIComponent(q.id));
        const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0));
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        a.download = r.file;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        return;
      }
      if (act === "qWa") {
        await navigator.clipboard?.writeText(
          `Dear ${q.billTo.name}, thank you for your time. Our MagicTouch quotation ${q.no} comes to ${rs(q.totals.total)} with GST and is valid until ${day(q.validUntil)}. I am sending the PDF here. Happy to answer any questions or arrange a demo.`,
        );
        msg("Copied. Paste it into WhatsApp with the PDF.", true);
        return;
      }
      if (act === "qEmail") {
        msg("Sending …", true);
        await api("/api/owner/quote/email", { id: q.id, to: $("qTo").value });
        await reload(sel, q.id);
        msg("Sent.", true);
        return;
      }
      if (act === "qWon") {
        if (!confirm(`Mark ${q.school} won with ${q.no}? A draft invoice will be made for Accounts.`)) return;
        await api("/api/owner/quote/won", { id: q.id });
        await reload(sel, q.id);
        msg("Won. A draft invoice is waiting under Billing & invoices.", true);
      }
    } catch (err) {
      msg(err.message);
    }
  });

  return { loadPipeline, loadLeads };
}
