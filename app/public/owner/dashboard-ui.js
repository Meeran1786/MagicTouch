// Owner console: the Dashboard (money, schools, sales and what needs doing today) and Reports
// (GST by month, sales register, collections, money owed by school, sales by product, each
// downloadable as a CSV for the CA). Everything is worked out here from the same lists the other
// pages read, so the numbers always agree with Billing, Schools and the pipeline.
import { fyOf, inr2, daysBetween } from "/shared/billing.js";

const rs0 = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
// validated for colour blindness against white (dataviz validator, 2026-12-09)
const C_INV = "#8E2A78";
const C_COL = "#2FA86A";
const OPEN = ["lead", "demo", "proposal", "quote"];

const today = () => new Date().toLocaleDateString("en-CA");
const day = (ymd) =>
  ymd ? new Date(ymd + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
/** 0 = April … 11 = March */
const fyMonth = (ymd) => (Number(ymd.slice(5, 7)) + 8) % 12;
const sign = (i) => (i.kind === "credit" ? -1 : 1);
const live = (i) => i.status === "issued";

function csv(rows) {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const s = String(v ?? "");
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\r\n");
}
function download(name, rows) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv(rows)], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function initDashboard(ctx) {
  const { api, $, esc, may, me } = ctx;

  async function load() {
    const [inv, sch, sales] = await Promise.all([
      may("invoices") ? api("/api/owner/invoices") : null,
      may("schools") ? api("/api/owner/schools") : null,
      may("leads") ? api("/api/owner/leads").catch(() => null) : null,
    ]);
    const invoices = inv ? inv.invoices : [];
    const schools = sch ? sch.schools : [];
    const fy = fyOf(today());
    const hour = new Date().getHours();
    $("dbHello").textContent = `Good ${hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, ${me().name}`;
    $("dbLine").textContent =
      new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) +
      ` · FY ${fy.replace("-", "–")}`;

    // money this financial year
    const fyInv = invoices.filter((i) => live(i) && i.fy === fy);
    const invoiced = fyInv.reduce((a, i) => a + sign(i) * i.total, 0);
    const pays = invoices.flatMap((i) => (i.payments || []).map((p) => ({ ...p, inv: i })));
    const collected = pays.filter((p) => fyOf(p.on) === fy).reduce((a, p) => a + p.amount, 0);
    const open = invoices.filter((i) => live(i) && i.kind === "invoice" && i.state.balance > 0);
    const owed = open.reduce((a, i) => a + i.state.balance, 0);
    const late = open.filter((i) => i.state.k === "overdue");
    const activeSchools = schools.filter((s) => !s.off);
    const walls = activeSchools.reduce((a, s) => a + (s.walls || 0), 0);
    const used = activeSchools.reduce((a, s) => a + (s.wallsUsed || 0), 0);
    const leads = sales ? sales.leads : [];
    const pipe = leads.filter((l) => OPEN.includes(l.stage));
    const kpis = [];
    if (inv)
      kpis.push(
        ["Invoiced this FY", rs0(invoiced), `${fyInv.filter((i) => i.kind === "invoice").length} invoices, with GST`],
        [
          "Collected this FY",
          rs0(collected),
          invoiced ? `${Math.round((100 * collected) / invoiced)}% of invoiced` : "—",
        ],
        [
          "Outstanding",
          rs0(owed),
          late.length
            ? `${late.length} overdue · ${rs0(late.reduce((a, i) => a + i.state.balance, 0))}`
            : "nothing overdue",
          late.length > 0,
        ],
      );
    if (sch) kpis.push(["Schools", String(activeSchools.length), `${used} of ${walls} walls in use`]);
    if (sales) kpis.push(["Open pipeline", rs0(pipe.reduce((a, l) => a + (l.value || 0), 0)), `${pipe.length} deals`]);
    $("dbKpis").innerHTML = kpis
      .map(
        ([k, v, s, warn]) =>
          `<div class="ow-kpi${warn ? " ow-kpi-warn" : ""}"><span>${k}</span><b>${v}</b><span>${esc(s)}</span></div>`,
      )
      .join("");

    // invoiced and collected, by month of this FY
    $("dbChartCard").hidden = !inv;
    if (inv) {
      const a = Array(12).fill(0),
        b = Array(12).fill(0);
      for (const i of fyInv) a[fyMonth(i.date)] += sign(i) * i.total;
      for (const p of pays) if (fyOf(p.on) === fy) b[fyMonth(p.on)] += p.amount;
      $("dbChart").innerHTML = barChart(a, b);
    }

    // what needs doing
    const todo = [];
    for (const i of late.sort((x, y) => y.state.late - x.state.late).slice(0, 6))
      todo.push([
        "bad",
        `${esc(i.schoolName || i.billTo.name)}: ${esc(i.no)} is ${i.state.late} day${i.state.late === 1 ? "" : "s"} late`,
        `${rs0(i.state.balance)} to collect`,
        "#billing",
      ]);
    const drafts = invoices.filter((i) => i.status === "draft");
    if (drafts.length)
      todo.push([
        "warn",
        `${drafts.length} draft invoice${drafts.length === 1 ? "" : "s"} waiting to be issued`,
        drafts.some((i) => i.fromQuote) ? "including won quotes" : "",
        "#billing",
      ]);
    for (const s of schools
      .filter((x) => x.status.k === "ended" || x.status.k === "renew")
      .sort((x, y) => x.status.days - y.status.days)
      .slice(0, 6))
      todo.push([
        s.status.k === "ended" ? "bad" : "warn",
        `${esc(s.name)}: licence ${s.status.k === "ended" ? "ended" : "ends"} ${day(s.validUntil)}`,
        esc(s.status.label),
        "#schools",
      ]);
    for (const s of schools.filter((x) => x.status.k === "over"))
      todo.push(["warn", `${esc(s.name)} uses more walls than licensed`, `${s.wallsUsed} of ${s.walls}`, "#schools"]);
    const fups = pipe.filter((l) => l.nextOn && l.nextOn <= today());
    if (fups.length)
      todo.push([
        fups.some((l) => l.nextOn < today()) ? "warn" : "",
        `${fups.length} sales follow-up${fups.length === 1 ? "" : "s"} due today`,
        fups
          .slice(0, 3)
          .map((l) => esc(l.school))
          .join(", "),
        "#leads",
      ]);
    $("dbTodo").innerHTML = todo.length
      ? todo
          .map(
            ([k, t, s, href]) =>
              `<li><a href="${href}"><i class="ow-dotk k-${k || "plain"}" aria-hidden="true"></i><span><b>${t}</b>${s ? `<span class="ow-sub">${s}</span>` : ""}</span><span class="ow-go" aria-hidden="true">›</span></a></li>`,
          )
          .join("")
      : '<li class="ow-empty">Nothing needs you today.</li>';

    // renewals in the next 90 days (money coming)
    const soon = schools
      .filter((s) => !s.off && s.validUntil && daysBetween(today(), s.validUntil) <= 90)
      .sort((x, y) => x.validUntil.localeCompare(y.validUntil));
    $("dbRenew").innerHTML = soon.length
      ? soon
          .slice(0, 8)
          .map(
            (s) =>
              `<li><span><b>${esc(s.name)}</b><span class="ow-sub">${esc(s.plan || "No plan")} · ${s.walls || 0} walls</span></span><span>${day(s.validUntil)}</span></li>`,
          )
          .join("")
      : '<li class="ow-empty">No licence ends in the next 90 days.</li>';
    $("dbRenewCard").hidden = !sch;
  }

  /** Grouped bars, one axis, hover tooltips, legend; numbers stay in text colours. */
  function barChart(a, b) {
    const W = 760,
      H = 280,
      L = 64,
      R = 12,
      T = 16,
      B = 34;
    const max = Math.max(1, ...a, ...b);
    const step = niceStep(max / 4);
    const top = Math.ceil(max / step) * step;
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const slot = (W - L - R) / 12;
    const bw = Math.min(22, (slot - 10) / 2);
    const ticks = [];
    for (let v = 0; v <= top + 1e-6; v += step)
      ticks.push(
        `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? "#EFE6EC" : "#C9B8C4"}" stroke-width="1"/><text x="${L - 8}" y="${y(v) + 5}" text-anchor="end" class="ow-ax">${short(v)}</text>`,
      );
    const bar = (x, v, c) => {
      const h = Math.max(0, y(0) - y(Math.max(0, v)));
      if (h < 0.5) return "";
      const r = Math.min(4, h, bw / 2);
      return `<path d="M${x},${y(0)} v${-(h - r)} q0,${-r} ${r},${-r} h${bw - 2 * r} q${r},0 ${r},${r} v${h - r} z" fill="${c}"/>`;
    };
    const bars = MONTHS.map((m, i) => {
      const x0 = L + slot * i + (slot - 2 * bw - 2) / 2;
      return `<g class="ow-hit" tabindex="0" aria-label="${m}: invoiced ${rs0(a[i])}, collected ${rs0(b[i])}">
        <rect x="${L + slot * i}" y="${T}" width="${slot}" height="${H - T - B}" fill="transparent"/>
        ${bar(x0, a[i], C_INV)}${bar(x0 + bw + 2, b[i], C_COL)}
        <text x="${L + slot * i + slot / 2}" y="${H - 10}" text-anchor="middle" class="ow-ax">${m}</text>
        <title>${m}: invoiced ${rs0(a[i])} · collected ${rs0(b[i])}</title></g>`;
    }).join("");
    return `<div class="ow-legend"><span><i style="background:${C_INV}"></i>Invoiced (with GST, less credit notes)</span><span><i style="background:${C_COL}"></i>Collected</span></div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Invoiced and collected by month">${ticks.join("")}${bars}</svg>
      <div class="ow-tip" id="dbTip" hidden></div>`;
  }
  const niceStep = (raw) => {
    const p = 10 ** Math.floor(Math.log10(raw || 1));
    return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || p * 10;
  };
  const short = (v) =>
    v >= 1e7
      ? `₹${+(v / 1e7).toFixed(1)}Cr`
      : v >= 1e5
        ? `₹${+(v / 1e5).toFixed(1)}L`
        : v >= 1e3
          ? `₹${+(v / 1e3).toFixed(0)}k`
          : `₹${v}`;

  // hover tooltip (the <title> stays for keyboard and screen readers)
  $("dbChart").addEventListener("pointermove", (e) => {
    const g = e.target.closest(".ow-hit");
    const tip = $("dbTip");
    if (!tip) return;
    if (!g) return void (tip.hidden = true);
    const box = $("dbChart").getBoundingClientRect();
    tip.textContent = g.getAttribute("aria-label");
    tip.hidden = false;
    tip.style.transform = `translate(${Math.min(e.clientX - box.left + 14, box.width - 260)}px, ${e.clientY - box.top - 40}px)`;
  });
  $("dbChart").addEventListener("pointerleave", () => $("dbTip") && ($("dbTip").hidden = true));
  return { load };
}

export function initReports(ctx) {
  const { api, $, esc } = ctx;
  let invoices = [];
  let fy = fyOf(today());

  async function load() {
    invoices = (await api("/api/owner/invoices")).invoices;
    const fys = [...new Set([fyOf(today()), ...invoices.filter(live).map((i) => i.fy)])].sort().reverse();
    if (!fys.includes(fy)) fy = fys[0];
    $("rpFy").innerHTML = fys
      .map((f) => `<option value="${f}"${f === fy ? " selected" : ""}>FY ${f.replace("-", "–")}</option>`)
      .join("");
    draw();
  }
  const fyDocs = () =>
    invoices.filter((i) => live(i) && i.fy === fy).sort((a, b) => (a.date + a.no).localeCompare(b.date + b.no));

  function gstRows() {
    const m = MONTHS.map((name) => ({ name, n: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 }));
    for (const i of fyDocs()) {
      const r = m[fyMonth(i.date)],
        s = sign(i),
        t = i.totals;
      if (i.kind === "invoice") r.n++;
      r.taxable += s * t.taxable;
      r.cgst += s * t.cgst;
      r.sgst += s * t.sgst;
      r.igst += s * t.igst;
      r.total += s * t.total;
    }
    return m;
  }
  function draw() {
    const docs = fyDocs();
    // GST by month
    const g = gstRows();
    const sum = (k) => g.reduce((a, r) => a + r[k], 0);
    const money = (v) => inr2(Math.round(v * 100) / 100);
    $("rpGst").querySelector("tbody").innerHTML =
      g
        .map(
          (r) =>
            `<tr${r.n || r.total ? "" : ' class="is-off"'}><td>${r.name}</td><td class="num">${r.n}</td><td class="num">${money(r.taxable)}</td><td class="num">${money(r.cgst)}</td><td class="num">${money(r.sgst)}</td><td class="num">${money(r.igst)}</td><td class="num"><b>${money(r.total)}</b></td></tr>`,
        )
        .join("") +
      `<tr class="ow-sum"><td>Total</td><td class="num">${sum("n")}</td><td class="num">${money(sum("taxable"))}</td><td class="num">${money(sum("cgst"))}</td><td class="num">${money(sum("sgst"))}</td><td class="num">${money(sum("igst"))}</td><td class="num"><b>${money(sum("total"))}</b></td></tr>`;

    // money owed by school, by age
    const by = new Map();
    for (const i of invoices.filter((x) => live(x) && x.kind === "invoice" && x.state.balance > 0)) {
      const k = i.schoolName || i.billTo.name;
      const r = by.get(k) || { name: k, n: 0, cur: 0, d30: 0, d60: 0, old: 0, total: 0 };
      const late = i.state.late || 0;
      r[late <= 0 ? "cur" : late <= 30 ? "d30" : late <= 60 ? "d60" : "old"] += i.state.balance;
      r.total += i.state.balance;
      r.n++;
      by.set(k, r);
    }
    const owed = [...by.values()].sort((a, b) => b.total - a.total);
    $("rpOwed").querySelector("tbody").innerHTML = owed
      .map(
        (r) =>
          `<tr><td><b>${esc(r.name)}</b><span class="ow-sub">${r.n} invoice${r.n === 1 ? "" : "s"}</span></td><td class="num">${rs0(r.cur)}</td><td class="num">${rs0(r.d30)}</td><td class="num">${rs0(r.d60)}</td><td class="num">${rs0(r.old)}</td><td class="num"><b>${rs0(r.total)}</b></td></tr>`,
      )
      .join("");
    $("rpOwedEmpty").hidden = owed.length > 0;

    // sales by product (invoice lines, less credit notes)
    const prod = new Map();
    for (const i of docs)
      i.totals.lines.forEach((l) => {
        const r = prod.get(l.name) || { name: l.name, qty: 0, taxable: 0 };
        r.qty += sign(i) * l.qty;
        r.taxable += sign(i) * l.taxable;
        prod.set(l.name, r);
      });
    const prows = [...prod.values()].filter((r) => r.qty || r.taxable).sort((a, b) => b.taxable - a.taxable);
    $("rpProducts").querySelector("tbody").innerHTML = prows
      .map(
        (r) =>
          `<tr><td><b>${esc(r.name)}</b></td><td class="num">${r.qty}</td><td class="num"><b>${rs0(r.taxable)}</b></td></tr>`,
      )
      .join("");
    $("rpProductsEmpty").hidden = prows.length > 0;
    $("rpCount").textContent =
      `${docs.filter((i) => i.kind === "invoice").length} invoices and ${docs.filter((i) => i.kind === "credit").length} credit notes in FY ${fy.replace("-", "–")}`;
  }

  const files = {
    gst: () => [
      ["Month", "Invoices", "Taxable value", "CGST", "SGST", "IGST", "Total"],
      ...gstRows().map((r) => [
        r.name,
        r.n,
        r.taxable.toFixed(2),
        r.cgst.toFixed(2),
        r.sgst.toFixed(2),
        r.igst.toFixed(2),
        r.total.toFixed(2),
      ]),
    ],
    register: () => [
      [
        "Type",
        "Number",
        "Date",
        "Against",
        "Billed to",
        "GSTIN",
        "Place of supply",
        "Taxable value",
        "CGST",
        "SGST",
        "IGST",
        "Total",
        "Status",
      ],
      ...fyDocs().map((i) => {
        const s = sign(i),
          t = i.totals;
        return [
          i.kind === "credit" ? "Credit note" : "Invoice",
          i.no,
          i.date,
          i.against || "",
          i.billTo.name,
          i.billTo.gstin || "",
          i.placeOfSupply,
          (s * t.taxable).toFixed(2),
          (s * t.cgst).toFixed(2),
          (s * t.sgst).toFixed(2),
          (s * t.igst).toFixed(2),
          (s * t.total).toFixed(2),
          i.kind === "credit" ? "" : i.state.label,
        ];
      }),
    ],
    collections: () => [
      ["Received on", "Invoice", "School", "Mode", "Reference", "Amount", "Recorded by"],
      ...invoices
        .flatMap((i) => (i.payments || []).map((p) => ({ ...p, i })))
        .filter((p) => fyOf(p.on) === fy)
        .sort((a, b) => a.on.localeCompare(b.on))
        .map((p) => [p.on, p.i.no, p.i.schoolName || p.i.billTo.name, p.mode, p.ref || "", p.amount.toFixed(2), p.by]),
    ],
  };
  $("rpFy").addEventListener("change", (e) => {
    fy = e.target.value;
    draw();
  });
  document.querySelector('[data-page="reports"]').addEventListener("click", (e) => {
    const b = e.target.closest("[data-csv]");
    if (b) download(`MagicTouch-${b.dataset.csv}-FY${fy}.csv`, files[b.dataset.csv]());
  });
  return { load };
}
