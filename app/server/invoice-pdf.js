// A GST tax invoice (or credit note) as a PDF, made on the server with no outside library, so it
// can be attached to the email and downloaded from the owner console. A4, the PDF's own Helvetica
// fonts (every PDF reader has them), Studio plum for the headings. Helvetica has no ₹ sign, so
// amounts say "Rs." in the PDF; the console and the email show ₹.
import zlib from "node:zlib";
import { inr2, rupeesInWords, stateName } from "../public/shared/billing.js";

// Helvetica and Helvetica-Bold advance widths (1/1000 em) for ASCII 32–126 (Adobe's AFM files)
const W = {
  F1: [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
    556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
    722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
    556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
    260, 334, 584,
  ],
  F2: [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
    556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833,
    722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611,
    556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389,
    280, 389, 584,
  ],
};
// the few characters beyond ASCII that the invoice uses, in WinAnsi
const EXTRA = { "·": [0xb7, 278], "×": [0xd7, 584], "–": [0x96, 556], "—": [0x97, 1000], "’": [0x92, 222] };
const clean = (s) =>
  String(s ?? "")
    .replace(/₹\s?/g, "Rs. ")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E·×–—’]/g, "");
function widthOf(s, font, size) {
  let w = 0;
  for (const ch of clean(s)) {
    const c = ch.charCodeAt(0);
    w += EXTRA[ch] ? EXTRA[ch][1] : W[font][c - 32] || 556;
  }
  return (w * size) / 1000;
}
const pdfStr = (s) =>
  "(" +
  [...clean(s)]
    .map((ch) => {
      if (EXTRA[ch]) return "\\" + EXTRA[ch][0].toString(8);
      return ch === "(" || ch === ")" || ch === "\\" ? "\\" + ch : ch;
    })
    .join("") +
  ")";
/** Breaks text into lines no wider than width. */
function wrap(s, font, size, width) {
  const out = [];
  for (const para of clean(s).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const t = line ? line + " " + word : word;
      if (widthOf(t, font, size) <= width || !line) line = t;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}
const hex = (c) => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(" ");
};

class Page {
  constructor() {
    this.ops = [];
  }
  text(x, y, s, { size = 10, bold = false, color = "#242430", align = "left" } = {}) {
    const f = bold ? "F2" : "F1";
    const w = widthOf(s, f, size);
    const tx = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    this.ops.push(`BT ${hex(color)} rg /${f} ${size} Tf ${tx.toFixed(2)} ${y.toFixed(2)} Td ${pdfStr(s)} Tj ET`);
    return w;
  }
  rect(x, y, w, h, fill) {
    this.ops.push(`${hex(fill)} rg ${x} ${y} ${w} ${h} re f`);
  }
  line(x1, y1, x2, y2, color = "#E7DBE3", width = 0.8) {
    this.ops.push(`${hex(color)} RG ${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  }
}

function buildPdf(pages, title) {
  const objs = [];
  const add = (s) => objs.push(s) && objs.length;
  const catalog = add(null);
  const pagesObj = add(null);
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids = [];
  for (const p of pages) {
    const data = zlib.deflateSync(Buffer.from(p.ops.join("\n"), "latin1"));
    const content = add({ stream: data });
    kids.push(
      add(
        `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`,
      ),
    );
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${pdfStr(title)} /Producer (MagicTouch) >>`);
  const parts = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  let pos = parts[0].length;
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(pos);
    let b;
    if (o && o.stream)
      b = Buffer.concat([
        Buffer.from(`${i + 1} 0 obj\n<< /Length ${o.stream.length} /Filter /FlateDecode >>\nstream\n`, "latin1"),
        o.stream,
        Buffer.from("\nendstream\nendobj\n", "latin1"),
      ]);
    else b = Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, "latin1");
    parts.push(b);
    pos += b.length;
  });
  const xref =
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}

const PLUM = "#631654",
  INK = "#242430",
  MUTE = "#5D5464",
  TINT = "#F7F1F5";
const day = (ymd) =>
  ymd
    ? new Date(ymd + "T00:00:00Z").toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "";

/**
 * inv: an issued invoice or credit note (office.js), company: the settings' company details.
 * → Buffer (application/pdf)
 */
export function invoicePdf(inv, company) {
  const credit = inv.kind === "credit";
  const quote = inv.kind === "quote";
  const docName = credit ? "Credit note" : quote ? "Quotation" : "Invoice";
  const L = 40,
    R = 555.28,
    pages = [];
  let pg, y;
  const newPage = (first) => {
    pg = new Page();
    pages.push(pg);
    y = 800;
    if (!first) {
      pg.text(L, y, `${docName} ${inv.no} (continued)`, {
        size: 10,
        bold: true,
        color: PLUM,
      });
      y -= 26;
    }
  };
  newPage(true);
  // header: company left, title right
  pg.text(L, y, company.name || "Maqsusi EduTech", { size: 17, bold: true, color: PLUM });
  pg.text(R, y, credit ? "CREDIT NOTE" : quote ? "QUOTATION" : "TAX INVOICE", {
    size: 15,
    bold: true,
    color: PLUM,
    align: "right",
  });
  y -= 15;
  for (const ln of wrap(company.address || "", "F1", 9, 300)) {
    pg.text(L, y, ln, { size: 9, color: MUTE });
    y -= 11;
  }
  const idLine = [
    company.gstin ? `GSTIN ${company.gstin}` : "GSTIN to be added",
    company.pan ? `PAN ${company.pan}` : "",
    company.state ? `${stateName(company.state)} (${company.state})` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  pg.text(L, y, idLine, { size: 9, color: MUTE });
  if (!quote) pg.text(R, 785, "Original for recipient", { size: 9, color: MUTE, align: "right" });
  if (company.email || company.phone)
    pg.text(R, 773, [company.email, company.phone].filter(Boolean).join(" · "), {
      size: 9,
      color: MUTE,
      align: "right",
    });
  y -= 18;
  pg.line(L, y, R, y, PLUM, 1.4);
  y -= 22;

  // bill to | invoice facts
  const top = y;
  pg.text(L, y, quote ? "PREPARED FOR" : "BILL TO", { size: 8, bold: true, color: MUTE });
  y -= 14;
  const b = inv.billTo || {};
  pg.text(L, y, b.name || inv.schoolName || "", { size: 11, bold: true, color: INK });
  y -= 13;
  for (const ln of wrap(b.address || "", "F1", 9, 250)) {
    pg.text(L, y, ln, { size: 9, color: INK });
    y -= 11;
  }
  if (!quote || b.gstin)
    pg.text(
      L,
      y,
      [b.gstin ? `GSTIN ${b.gstin}` : "GSTIN: not registered", b.pan ? `PAN ${b.pan}` : ""].filter(Boolean).join(" · "),
      {
        size: 9,
        color: MUTE,
      },
    );
  y -= 11;
  const facts = [
    [`${docName} No.`, inv.no],
    ["Date", day(inv.date)],
    ...(credit
      ? [["Against invoice", inv.against || ""]]
      : quote
        ? [["Valid until", day(inv.validUntil)]]
        : [["Due", `${day(inv.due)} (${inv.terms} days)`]]),
    ["Place of supply", `${stateName(inv.placeOfSupply)} (${inv.placeOfSupply})`],
    ...(inv.period ? [["Period", inv.period]] : []),
  ];
  let fy = top;
  for (const [k, v] of facts) {
    pg.text(330, fy, k, { size: 9, color: MUTE });
    pg.text(R, fy, v, { size: 9, bold: true, color: INK, align: "right" });
    fy -= 14;
  }
  y = Math.min(y, fy) - 16;

  // lines
  const COL = { desc: L + 8, code: 300, qty: 372, rate: 455, amt: R - 8 };
  const head = () => {
    pg.rect(L, y - 6, R - L, 20, TINT);
    pg.text(COL.desc, y, "Description", { size: 8.5, bold: true, color: PLUM });
    pg.text(COL.code, y, "HSN/SAC", { size: 8.5, bold: true, color: PLUM });
    pg.text(COL.qty, y, "Qty", { size: 8.5, bold: true, color: PLUM, align: "right" });
    pg.text(COL.rate, y, "Rate", { size: 8.5, bold: true, color: PLUM, align: "right" });
    pg.text(COL.amt, y, "Taxable value", { size: 8.5, bold: true, color: PLUM, align: "right" });
    y -= 24;
  };
  head();
  for (const l of (inv.totals && inv.totals.lines) || inv.lines) {
    const desc = wrap(l.desc || "", "F1", 8.5, 240);
    const need = 14 + desc.length * 10 + (l.discount ? 10 : 0) + 8;
    if (y - need < 150) {
      newPage(false);
      head();
    }
    pg.text(COL.desc, y, l.name, { size: 9.5, bold: true, color: INK });
    pg.text(COL.code, y, l.code || "-", { size: 9, color: INK });
    pg.text(COL.qty, y, `${l.qty}${l.unit ? " " + l.unit : ""}`, { size: 9, color: INK, align: "right" });
    pg.text(COL.rate, y, inr2(l.rate), { size: 9, color: INK, align: "right" });
    pg.text(COL.amt, y, inr2(l.taxable), { size: 9.5, bold: true, color: INK, align: "right" });
    y -= 12;
    for (const ln of desc) {
      pg.text(COL.desc, y, ln, { size: 8.5, color: MUTE });
      y -= 10;
    }
    if (l.discount) {
      pg.text(COL.desc, y, `Less discount ${l.discount}% (Rs. ${inr2(l.discountAmt)})`, { size: 8.5, color: MUTE });
      y -= 10;
    }
    y -= 6;
    pg.line(L, y + 4, R, y + 4, "#F0E6EC", 0.6);
    y -= 6;
  }
  if (y < 230) newPage(false);

  // totals right, payment left
  const t = inv.totals;
  let ty = y - 4;
  const row = (k, v, bold) => {
    pg.text(390, ty, k, { size: bold ? 10.5 : 9.5, bold, color: bold ? PLUM : MUTE });
    pg.text(R, ty, v, { size: bold ? 11 : 9.5, bold, color: INK, align: "right" });
    ty -= bold ? 18 : 14;
  };
  row("Taxable value", "Rs. " + inr2(t.taxable));
  if (t.igst) for (const x of t.byRate) x.tax && row(`IGST ${x.gst}%`, "Rs. " + inr2(x.tax));
  else
    for (const x of t.byRate)
      if (x.tax) {
        row(`CGST ${x.gst / 2}%`, "Rs. " + inr2(x.tax / 2));
        row(`SGST ${x.gst / 2}%`, "Rs. " + inr2(x.tax / 2));
      }
  if (t.roundOff) row("Round off", (t.roundOff > 0 ? "+" : "") + inr2(t.roundOff));
  pg.line(390, ty + 8, R, ty + 8, PLUM, 1);
  ty -= 4;
  row(credit ? "Credit total" : quote ? "Quote total" : "Total", "Rs. " + inr2(t.total), true);
  for (const ln of wrap(rupeesInWords(t.total), "F1", 8.5, R - 300)) {
    pg.text(R, ty, ln, { size: 8.5, color: MUTE, align: "right" });
    ty -= 10;
  }

  let py = y - 4;
  if (quote) {
    pg.text(L, py, "TERMS", { size: 8, bold: true, color: MUTE });
    py -= 14;
    const terms = [
      `Prices are valid until ${day(inv.validUntil)}. GST is shown separately.`,
      "Delivery within one week of the purchase order. Payment: 100% advance (70/30 for 10 or more classrooms).",
      "Projector and computer are not included unless listed above.",
    ];
    for (const ln of terms)
      for (const w2 of wrap(ln, "F1", 9, 320)) {
        pg.text(L, py, w2, { size: 9, color: INK });
        py -= 12;
      }
  } else if (!credit) {
    pg.text(L, py, "PAY TO", { size: 8, bold: true, color: MUTE });
    py -= 14;
    const pay = [
      company.bankName || company.account
        ? `${company.bankName || "Bank"}${company.branch ? ", " + company.branch : ""} · A/c ${company.account || "-"} · IFSC ${company.ifsc || "-"}`
        : "Bank details to be added",
      company.accountName ? `Account name: ${company.accountName}` : "",
      company.upi ? `UPI: ${company.upi}` : "",
      `Please quote ${inv.no} with your payment.`,
    ].filter(Boolean);
    for (const ln of pay)
      for (const w2 of wrap(ln, "F1", 9, 320)) {
        pg.text(L, py, w2, { size: 9, color: INK });
        py -= 12;
      }
  } else if (inv.reason) {
    pg.text(L, py, "REASON", { size: 8, bold: true, color: MUTE });
    py -= 14;
    for (const ln of wrap(inv.reason, "F1", 9, 320)) {
      pg.text(L, py, ln, { size: 9, color: INK });
      py -= 12;
    }
  }
  if (inv.notes) {
    py -= 6;
    for (const ln of wrap(inv.notes, "F1", 8.5, 320)) {
      pg.text(L, py, ln, { size: 8.5, color: MUTE });
      py -= 11;
    }
  }

  // footer on every page
  pages.forEach((p, i) => {
    p.line(L, 60, R, 60, "#E7DBE3", 0.8);
    p.text(
      L,
      46,
      quote
        ? "This is a quotation, not a tax invoice."
        : "This is a computer-generated document and needs no signature.",
      { size: 8, color: MUTE },
    );
    p.text(R, 46, `${inv.no} · page ${i + 1} of ${pages.length}`, { size: 8, color: MUTE, align: "right" });
  });
  return buildPdf(pages, `${docName} ${inv.no}`);
}
