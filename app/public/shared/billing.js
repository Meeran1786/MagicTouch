// GST invoice arithmetic for the owner console (pure functions: the cloud server, the console page
// and the tests all use this one file).
//
// Indian GST: within the supplier's own state (place of supply = our state) a line's tax is split
// half CGST, half SGST; to a school in another state it is one IGST line. Amounts are in rupees
// with paise, rounded per line; the grand total is rounded to the rupee with a "Round off" line,
// as most Indian invoices do. The financial year runs April to March ("26-27").
// Rates, HSN and SAC codes are to be confirmed with Maqsusi EduTech's CA.

// GST state codes (first two digits of a GSTIN), for the place of supply
export const STATES = [
  ["01", "Jammu and Kashmir"],
  ["02", "Himachal Pradesh"],
  ["03", "Punjab"],
  ["04", "Chandigarh"],
  ["05", "Uttarakhand"],
  ["06", "Haryana"],
  ["07", "Delhi"],
  ["08", "Rajasthan"],
  ["09", "Uttar Pradesh"],
  ["10", "Bihar"],
  ["11", "Sikkim"],
  ["12", "Arunachal Pradesh"],
  ["13", "Nagaland"],
  ["14", "Manipur"],
  ["15", "Mizoram"],
  ["16", "Tripura"],
  ["17", "Meghalaya"],
  ["18", "Assam"],
  ["19", "West Bengal"],
  ["20", "Jharkhand"],
  ["21", "Odisha"],
  ["22", "Chhattisgarh"],
  ["23", "Madhya Pradesh"],
  ["24", "Gujarat"],
  ["26", "Dadra and Nagar Haveli and Daman and Diu"],
  ["27", "Maharashtra"],
  ["29", "Karnataka"],
  ["30", "Goa"],
  ["31", "Lakshadweep"],
  ["32", "Kerala"],
  ["33", "Tamil Nadu"],
  ["34", "Puducherry"],
  ["35", "Andaman and Nicobar Islands"],
  ["36", "Telangana"],
  ["37", "Andhra Pradesh"],
  ["38", "Ladakh"],
];
export const stateName = (code) => (STATES.find((s) => s[0] === code) || [code, ""])[1];
// a GSTIN: 2-digit state, PAN (5 letters, 4 digits, 1 letter), entity number, Z, check character
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** "26-27" for any date from 1 Apr 2026 to 31 Mar 2027 (YYYY-MM-DD). */
export function fyOf(ymd) {
  const [y, m] = ymd.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * The money of an invoice. lines: [{ qty, rate, discount (%), gst (%) }]; intra: our state = place
 * of supply. → { lines: [{ ...line, gross, discountAmt, taxable, tax }], taxable, cgst, sgst, igst,
 *   byRate: [{ gst, taxable, tax }], beforeRound, roundOff, total }
 */
export function invoiceTotals(lines, intra) {
  const out = (lines || []).map((l) => {
    const qty = Number(l.qty) || 0;
    const rate = Number(l.rate) || 0;
    const gross = r2(qty * rate);
    const discountAmt = r2((gross * (Number(l.discount) || 0)) / 100);
    const taxable = r2(gross - discountAmt);
    const tax = r2((taxable * (Number(l.gst) || 0)) / 100);
    return { ...l, gross, discountAmt, taxable, tax };
  });
  const rates = new Map();
  for (const l of out) {
    const g = Number(l.gst) || 0;
    const x = rates.get(g) || { gst: g, taxable: 0, tax: 0 };
    x.taxable = r2(x.taxable + l.taxable);
    x.tax = r2(x.tax + l.tax);
    rates.set(g, x);
  }
  const byRate = [...rates.values()].sort((a, b) => b.gst - a.gst);
  const taxable = r2(out.reduce((a, l) => a + l.taxable, 0));
  let cgst = 0,
    sgst = 0,
    igst = 0;
  for (const x of byRate) {
    if (intra) {
      // each half rounded on its own, so CGST and SGST are always equal
      const half = r2(x.tax / 2);
      cgst = r2(cgst + half);
      sgst = r2(sgst + half);
    } else igst = r2(igst + x.tax);
  }
  const beforeRound = r2(taxable + cgst + sgst + igst);
  const total = Math.round(beforeRound);
  return { lines: out, taxable, cgst, sgst, igst, byRate, beforeRound, roundOff: r2(total - beforeRound), total };
}

/** ₹ amounts the Indian way: 1,23,45,678.00 */
export const inr2 = (n) =>
  Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ONES = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function below100(n) {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? "-" + ONES[n % 10] : "");
}
function below1000(n) {
  const h = Math.floor(n / 100),
    r = n % 100;
  return [h ? ONES[h] + " hundred" : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}
/** 37500 → "Rupees thirty-seven thousand five hundred only" (lakh and crore, Indian style). */
export function rupeesInWords(amount) {
  const paise = Math.round((Number(amount) || 0) * 100) % 100;
  let n = Math.floor(Math.round((Number(amount) || 0) * 100) / 100);
  if (n === 0 && !paise) return "Rupees zero only";
  const parts = [];
  const crore = Math.floor(n / 1e7);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5);
  n %= 1e5;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore)
    parts.push((crore >= 1000 ? rupeesInWords(crore).replace(/^Rupees | only$/g, "") : below1000(crore)) + " crore");
  if (lakh) parts.push(below100(lakh) + " lakh");
  if (thousand) parts.push(below100(thousand) + " thousand");
  if (n) parts.push(below1000(n));
  let words = "Rupees " + (parts.join(" ") || "zero");
  if (paise) words += " and " + below100(paise) + " paise";
  return words + " only";
}

const DAY = 24 * 60 * 60 * 1000;
export const addDaysYmd = (ymd, n) => new Date(Date.parse(ymd + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);

/** What an invoice is now: draft, due, overdue, part (part paid), paid, cancelled. */
export function invoiceStatus(inv, today) {
  if (inv.status === "draft") return { k: "draft", label: "Draft" };
  if (inv.cancelled) return { k: "cancelled", label: "Cancelled" };
  const paid = r2((inv.payments || []).reduce((a, p) => a + p.amount, 0));
  const balance = r2(inv.total - paid);
  if (balance <= 0) {
    const last = (inv.payments || [])[0];
    return { k: "paid", label: "Paid", paid, balance: 0, paidOn: last ? last.on : null };
  }
  const late = daysBetween(inv.due, today);
  if (late > 0) return { k: "overdue", label: `${late} day${late === 1 ? "" : "s"} late`, late, paid, balance };
  return { k: paid > 0 ? "part" : "due", label: paid > 0 ? "Part paid" : "Due", paid, balance, inDays: -late };
}
