// The MagicTouch office: the business side of the owner console on the cloud (/owner/).
// Maqsusi EduTech's team signs in here, each with a login and a role, and keeps one price list
// that quotes, invoices and reports will take their lines from (Meeran's owner console mock-up,
// approved 2026-12-09).
//
// Kept in cloud dir/office.json (mode 600):
//   team      username → { name, role, email, phone, salt, hash, off, created, lastLogin, invite }
//   products  [{ id, name, desc, type, per, price, gst, code, maxDiscount, retired, history }]
//   log       the newest 500 things people did ({ at, by, text })
//   settings  { company: what goes on every invoice, smtp: the mailbox invoices are sent from }
//   invoices  GST invoices and credit notes; counters: the next number per kind and financial year
//   leads     schools Sales is talking to: stage (lead → demo → proposal → quote → won/lost), the
//             salesperson who owns it, the next follow-up and a log of calls, visits and messages
//   quotes    priced from the price list (Q-0001 once sent); a won quote becomes a draft invoice
//
// An invoice is a draft until it is issued: then it gets the next number of its financial year
// (MT/26-27/0001, no gaps) and is never changed again. A mistake is put right with a credit note
// (MT-CN/26-27/0001) that cancels it, and a new invoice.
//
// The owner login stays in owner.json (made with `cloud-index.js set-owner`); team members get a
// one-time link (/owner/?invite=…) to make their own password, the same way a school gets its
// setup link. Roles and what each may do are ROLES and PERMS below; the server checks them on
// every call, the page only hides what a role cannot use.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { hashPassword, verifyPassword } from "./api.js";
import {
  STATES,
  GSTIN_RE,
  PAN_RE,
  fyOf,
  invoiceTotals,
  invoiceStatus,
  addDaysYmd,
  daysBetween,
} from "../public/shared/billing.js";
import { isEmail, emailList } from "./mailer.js";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export const ROLES = ["owner", "sales", "accounts", "support"];
export const ROLE_NAMES = { owner: "Owner", sales: "Sales", accounts: "Accounts", support: "Support" };
// the areas of the console and how far each role reaches into them: full, view, own (only the
// person's own leads and quotes) or nothing. Owner is full everywhere.
export const AREAS = [
  ["dashboard", "Dashboard & revenue totals"],
  ["leads", "Leads, follow-ups, pipeline"],
  ["quotes", "Quotes"],
  ["products", "Products & prices"],
  ["schools", "Schools & licences"],
  ["invoices", "Invoices, payments, credit notes"],
  ["renewals", "Renewals & payment reminders"],
  ["money", "GST & money reports"],
  ["support", "Wall health & school support"],
  ["team", "Team & roles"],
];
export const PERMS = {
  owner: Object.fromEntries(AREAS.map(([a]) => [a, "full"])),
  sales: { leads: "own", quotes: "own", products: "view", schools: "view" },
  accounts: {
    dashboard: "view",
    leads: "view",
    quotes: "view",
    products: "view",
    schools: "full",
    invoices: "full",
    renewals: "full",
    money: "full",
  },
  support: { products: "view", schools: "view", support: "full" },
};
const RANK = { view: 1, own: 1, full: 2 };
/** May this role do this ("view" reads, "full" changes) in this area? */
export const can = (role, area, need = "view") => (RANK[(PERMS[role] || {})[area]] || 0) >= RANK[need];

export const PRODUCT_TYPES = [
  ["kit", "Hardware kit"],
  ["software", "Software"],
  ["addon", "Add-on"],
  ["service", "Service"],
];
export const SOLD_PER = [
  "classroom",
  "classroom / year",
  "school / year",
  "student / year",
  "unit",
  "book set",
  "school",
];
export const GST_RATES = [18, 12, 5, 0];
export const REMINDER_DAYS = [-7, 0, 3, 14];
export const LEAD_STAGES = ["lead", "demo", "proposal", "quote", "won", "lost"];
const OPEN_STAGES = ["lead", "demo", "proposal", "quote"];
export const STAGE_NAMES = {
  lead: "Lead",
  demo: "Demo booked",
  proposal: "Proposal sent",
  quote: "Quote sent",
  won: "Won",
  lost: "Lost",
};

// the first price list, from the sales deck v5 (2026-12-04). A price of 0 is "not set yet".
// GST, HSN and SAC are to be confirmed with the CA: codes start empty.
const SEED = [
  ["kit", "Budget kit", "Projector, MagicIR camera and MagicPen for one classroom", "classroom", 39999],
  ["kit", "Mid-Tier kit", "Budget kit plus MagicTorch, floor and table", "classroom", 52999],
  ["kit", "Premium kit", "Mid-Tier kit plus Magic3D and the hologram", "classroom", 79999],
  [
    "software",
    "MagicTouch licence · Budget",
    "Wall activities, Nursery to Class 12, 4 languages",
    "classroom / year",
    15000,
  ],
  [
    "software",
    "MagicTouch licence · Mid-Tier",
    "Budget licence plus floor and table activities",
    "classroom / year",
    30000,
  ],
  [
    "software",
    "MagicTouch licence · Premium",
    "Mid-Tier licence plus 3D and hologram content",
    "classroom / year",
    40000,
  ],
  ["software", "IFP Edition · Budget", "For schools that already have a touch panel", "classroom / year", 24000],
  ["software", "IFP Edition · Mid-Tier", "For schools that already have a touch panel", "classroom / year", 30000],
  ["software", "IFP Edition · Premium", "For schools that already have a touch panel", "classroom / year", 36000],
  ["software", "Online school hosting", "The school's own address on MagicTouch, cloud backup", "school / year", 0],
  ["addon", "Student ecosystem · Budget", "Home practice and the parent page, paid by parents", "student / year", 748],
  [
    "addon",
    "Student ecosystem · Mid-Tier",
    "Home practice and the parent page, paid by parents",
    "student / year",
    1048,
  ],
  [
    "addon",
    "Student ecosystem · Premium",
    "Home practice and the parent page, paid by parents",
    "student / year",
    1448,
  ],
  ["addon", "Write with AI", "Teachers write questions with AI", "school / year", 0],
  ["addon", "MagicBook AR", "Picture book that comes alive on the wall", "book set", 0],
  ["service", "Installation & teacher training", "On site, one day per school", "school", 0],
  ["service", "Priority SLA", "Same-day response, spare parts held", "classroom / year", 4000],
];

const clean = (v, n) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, n);
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const INVITE_MS = 7 * 24 * 60 * 60 * 1000;

export function createOffice({ dir, now = () => Date.now() }) {
  const file = path.join(dir, "office.json");
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  };
  let db = read();
  const write = () => {
    fs.writeFileSync(file + ".tmp", JSON.stringify(db, null, 1), { mode: 0o600 });
    fs.renameSync(file + ".tmp", file);
  };
  if (!db) {
    const at = new Date(now()).toISOString();
    db = {
      team: {},
      products: SEED.map(([type, name, desc, per, price], i) => ({
        id: "p" + String(i + 1).padStart(3, "0"),
        name,
        desc,
        type,
        per,
        price,
        gst: 18,
        code: "",
        maxDiscount: type === "kit" ? 8 : 10,
        retired: false,
        created: at,
        history: [],
      })),
      log: [],
    };
    write();
  }
  db.team ||= {};
  db.products ||= [];
  db.log ||= [];
  db.settings ||= {};
  db.settings.company ||= { name: "Maqsusi EduTech", state: "36", terms: 15, prefix: "MT" };
  db.settings.smtp ||= {};
  // payment reminders: days from the due date (−7 = a week before, 0 = on the day, 3 = three days late)
  db.settings.reminders ||= { on: true, days: REMINDER_DAYS };
  db.invoices ||= [];
  db.counters ||= {};
  db.leads ||= [];
  db.quotes ||= [];

  const log = (by, text) => {
    db.log.unshift({ at: new Date(now()).toISOString(), by, text: clean(text, 240) });
    db.log.length = Math.min(db.log.length, 500);
  };
  const pubMember = (username, m) => ({
    username,
    name: m.name,
    role: m.role,
    email: m.email || "",
    phone: m.phone || "",
    off: !!m.off,
    created: m.created || null,
    lastLogin: m.lastLogin || null,
    // a member who has not made a password yet (or got a new link) is "waiting"
    waiting: !m.hash,
    inviteEnds: m.invite ? m.invite.until : null,
  });
  function invite(username) {
    const code = crypto.randomBytes(24).toString("base64url");
    db.team[username].invite = { hash: sha256(code), until: new Date(now() + INVITE_MS).toISOString() };
    return code;
  }
  const memberOfInvite = (code) => {
    const h = sha256(String(code || ""));
    for (const [u, m] of Object.entries(db.team))
      if (m.invite && m.invite.hash === h && Date.parse(m.invite.until) > now() && !m.off) return u;
    return null;
  };
  function checkProduct(b, old = {}) {
    const p = { ...old };
    if (b.name !== undefined) p.name = clean(b.name, 80);
    if (!p.name) throw new Error("Give the product a name.");
    if (b.desc !== undefined) p.desc = clean(b.desc, 160);
    if (b.type !== undefined) {
      if (!PRODUCT_TYPES.some(([t]) => t === b.type)) throw new Error("Pick the product's type.");
      p.type = b.type;
    }
    if (b.per !== undefined) {
      if (!SOLD_PER.includes(b.per)) throw new Error("Pick what the product is sold per.");
      p.per = b.per;
    }
    if (b.price !== undefined) {
      const v = Number(b.price);
      if (!Number.isFinite(v) || v < 0 || v > 1e8) throw new Error("Give the price in rupees, before GST.");
      p.price = Math.round(v * 100) / 100;
    }
    if (b.gst !== undefined) {
      const g = Number(b.gst);
      if (!GST_RATES.includes(g)) throw new Error("GST is 18, 12, 5 or 0 %.");
      p.gst = g;
    }
    if (b.code !== undefined) {
      const c = clean(b.code, 10);
      if (c && !/^\d{4,8}$/.test(c)) throw new Error("HSN or SAC is 4 to 8 digits.");
      p.code = c;
    }
    if (b.maxDiscount !== undefined) {
      const d = Number(b.maxDiscount);
      if (!Number.isFinite(d) || d < 0 || d > 100) throw new Error("The most discount is 0 to 100 %.");
      p.maxDiscount = Math.round(d * 10) / 10;
    }
    if (b.retired !== undefined) p.retired = !!b.retired;
    p.type ||= "software";
    p.per ||= "classroom / year";
    p.price ??= 0;
    p.gst ??= 18;
    p.maxDiscount ??= 0;
    return p;
  }
  const inr = (v) => "₹" + Number(v || 0).toLocaleString("en-IN");
  const todayOf = (timeZone) =>
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now());
  const YMD = /^\d{4}-\d{2}-\d{2}$/;
  const STATE_CODES = new Set(STATES.map((x) => x[0]));
  function checkBillTo(b = {}) {
    const out = {
      name: clean(b.name, 120),
      address: String(b.address ?? "")
        .replace(/[ \t]+/g, " ")
        .trim()
        .slice(0, 300),
      state: clean(b.state, 2),
      gstin: clean(b.gstin, 15).toUpperCase(),
      pan: clean(b.pan, 10).toUpperCase(),
      emails: emailList(b.emails).slice(0, 5).join(", "),
    };
    if (out.state && !STATE_CODES.has(out.state)) throw new Error("Pick the school's state.");
    if (out.pan && !PAN_RE.test(out.pan)) throw new Error("The school's PAN does not look right (10 characters).");
    if (out.gstin && !GSTIN_RE.test(out.gstin))
      throw new Error("The school's GSTIN does not look right (15 characters).");
    if (out.gstin && out.state && out.gstin.slice(0, 2) !== out.state)
      throw new Error("The GSTIN's first two digits must be the state code.");
    return out;
  }
  function checkLines(lines) {
    if (!Array.isArray(lines)) throw new Error("No invoice lines.");
    if (lines.length > 30) throw new Error("At most 30 lines on one invoice.");
    return lines.map((l, i) => {
      const p = l.productId ? db.products.find((x) => x.id === l.productId) : null;
      if (l.productId && !p) throw new Error(`Line ${i + 1}: no such product.`);
      const name = clean(l.name ?? (p && p.name), 120);
      if (!name) throw new Error(`Line ${i + 1} needs a name.`);
      const qty = Number(l.qty);
      if (!Number.isFinite(qty) || qty <= 0 || qty > 100000) throw new Error(`Line ${i + 1}: give how many.`);
      const rate = Number(l.rate ?? (p && p.price));
      if (!Number.isFinite(rate) || rate < 0 || rate > 1e8) throw new Error(`Line ${i + 1}: give the rate before GST.`);
      const gst = Number(l.gst ?? (p && p.gst) ?? 18);
      if (![18, 12, 5, 0].includes(gst)) throw new Error(`Line ${i + 1}: GST is 18, 12, 5 or 0 %.`);
      const discount = Number(l.discount || 0);
      if (!Number.isFinite(discount) || discount < 0 || discount > 100)
        throw new Error(`Line ${i + 1}: discount 0 to 100 %.`);
      const code = clean(l.code ?? (p && p.code), 8);
      if (code && !/^\d{4,8}$/.test(code)) throw new Error(`Line ${i + 1}: HSN or SAC is 4 to 8 digits.`);
      return {
        productId: p ? p.id : null,
        name,
        desc: clean(l.desc ?? (p && p.desc), 200),
        code,
        qty: Math.round(qty * 100) / 100,
        unit: clean(l.unit ?? (p && /classroom/.test(p.per) ? "walls" : ""), 12),
        rate: Math.round(rate * 100) / 100,
        discount: Math.round(discount * 10) / 10,
        gst,
      };
    });
  }
  const findInv = (id) => {
    const inv = db.invoices.find((x) => x.id === id);
    if (!inv) throw new Error("No such invoice.");
    return inv;
  };
  const intraOf = (inv) => inv.placeOfSupply === (db.settings.company.state || "36");
  const withMoney = (inv, today) => {
    const totals = inv.totals || invoiceTotals(inv.lines, intraOf(inv));
    const x = { ...inv, totals, total: totals.total };
    return { ...x, state: invoiceStatus(x, today) };
  };
  function nextNumber(kind, date) {
    const fy = fyOf(date);
    const key = `${kind}:${fy}`;
    db.counters[key] = (db.counters[key] || 0) + 1;
    const pre = (db.settings.company.prefix || "MT") + (kind === "credit" ? "-CN" : "");
    return { fy, seq: db.counters[key], no: `${pre}/${fy}/${String(db.counters[key]).padStart(4, "0")}` };
  }

  return {
    file,
    // ── sign-in ──
    /** A team member's login, or null. Lower-case username. */
    login(username, password) {
      const m = db.team[username];
      if (!m || m.off || !m.hash || !verifyPassword(String(password || ""), m.salt, m.hash)) return null;
      m.lastLogin = new Date(now()).toISOString();
      write();
      return { username, name: m.name, role: m.role };
    },
    member(username) {
      const m = db.team[username];
      return m && !m.off
        ? { username, name: m.name, role: m.role, email: m.email || "", lastLogin: m.lastLogin || null }
        : null;
    },
    hasMember: (username) => !!db.team[username],
    ownerSignedIn(username) {
      db.ownerLastLogin = { username, at: new Date(now()).toISOString() };
      write();
    },
    ownerLastLogin: () => (db.ownerLastLogin && db.ownerLastLogin.at) || null,
    /** A team member changes their own password. */
    setPassword(username, old, password) {
      const m = db.team[username];
      if (!m || !verifyPassword(String(old || ""), m.salt, m.hash)) throw new Error("The present password is wrong.");
      if (String(password || "").length < 10) throw new Error("The new password needs at least 10 characters.");
      Object.assign(m, hashPassword(String(password)));
      log(username, "changed their password");
      write();
    },
    /** What the invite link shows before the password is made. */
    inviteInfo(code) {
      const u = memberOfInvite(code);
      return u ? { username: u, name: db.team[u].name, role: db.team[u].role } : null;
    },
    /** The member makes their password with the one-time link. */
    acceptInvite(code, password) {
      const u = memberOfInvite(code);
      if (!u) throw new Error("This link is used, out of date or wrong. Ask the owner for a new one.");
      if (String(password || "").length < 10) throw new Error("The password needs at least 10 characters.");
      const m = db.team[u];
      Object.assign(m, hashPassword(String(password)));
      delete m.invite;
      m.lastLogin = new Date(now()).toISOString();
      log(u, "made their password and signed in");
      write();
      return { username: u, name: m.name, role: m.role };
    },

    // ── team (owner only) ──
    team: () => Object.entries(db.team).map(([u, m]) => pubMember(u, m)),
    log: (n = 50) => db.log.slice(0, n),
    /** Adds a line to the activity log (school changes from cloud.js). */
    note(by, text) {
      log(by, text);
      write();
    },
    addMember(by, b, ownerName) {
      const username = clean(b.username, 32).toLowerCase();
      if (!USERNAME_RE.test(username)) throw new Error("Login name: 3 to 32 letters, digits, dots or dashes.");
      if (db.team[username] || username === ownerName) throw new Error(`The login "${username}" is already taken.`);
      const name = clean(b.name, 60);
      if (!name) throw new Error("Give the person's name.");
      if (!ROLES.includes(b.role) || b.role === "owner") throw new Error("Pick Sales, Accounts or Support.");
      const email = clean(b.email, 120);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("That email does not look right.");
      db.team[username] = {
        name,
        role: b.role,
        email,
        phone: clean(b.phone, 20),
        created: new Date(now()).toISOString(),
      };
      const code = invite(username);
      log(by, `added ${name} (${username}) as ${ROLE_NAMES[b.role]}`);
      write();
      return { member: pubMember(username, db.team[username]), code };
    },
    /** Changes a member; returns true when their sessions must end (turned off or new role). */
    updateMember(by, b) {
      const username = String(b.username || "");
      const m = db.team[username];
      if (!m) throw new Error("No such team member.");
      let end = false;
      if (b.name !== undefined && clean(b.name, 60)) m.name = clean(b.name, 60);
      if (b.role !== undefined && b.role !== m.role) {
        if (!ROLES.includes(b.role) || b.role === "owner") throw new Error("Pick Sales, Accounts or Support.");
        log(by, `made ${m.name} ${ROLE_NAMES[b.role]} (was ${ROLE_NAMES[m.role]})`);
        m.role = b.role;
        end = true;
      }
      if (b.email !== undefined) {
        const email = clean(b.email, 120);
        if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("That email does not look right.");
        m.email = email;
      }
      if (b.phone !== undefined) m.phone = clean(b.phone, 20);
      if (b.off !== undefined && !!b.off !== !!m.off) {
        if (b.off) {
          m.off = true;
          delete m.invite;
          end = true;
          log(by, `turned off the login of ${m.name}`);
        } else {
          delete m.off;
          log(by, `turned on the login of ${m.name}`);
        }
      }
      write();
      return { member: pubMember(username, m), end };
    },
    /** A new one-time link: for a lost first link or a forgotten password. The old password stops. */
    newInvite(by, username) {
      const m = db.team[username];
      if (!m) throw new Error("No such team member.");
      if (m.off) throw new Error("Turn the login on first.");
      delete m.hash;
      delete m.salt;
      const code = invite(username);
      log(by, `made a new sign-in link for ${m.name}`);
      write();
      return code;
    },

    checkBillTo,
    // ── settings (owner) ──
    settings(withSecret = false) {
      const { pass, ...smtp } = db.settings.smtp;
      return {
        company: { ...db.settings.company },
        reminders: { ...db.settings.reminders },
        smtp: withSecret ? { ...db.settings.smtp } : { ...smtp, passSet: !!pass },
      };
    },
    saveSettings(by, b) {
      if (b.company) {
        const c = { ...db.settings.company };
        for (const k of ["name", "accountName", "bankName", "branch", "upi", "phone"])
          if (b.company[k] !== undefined) c[k] = clean(b.company[k], 120);
        if (b.company.address !== undefined)
          c.address = String(b.company.address || "")
            .replace(/[ \t]+/g, " ")
            .trim()
            .slice(0, 300);
        if (b.company.state !== undefined) {
          if (!STATE_CODES.has(String(b.company.state))) throw new Error("Pick the company's state.");
          c.state = String(b.company.state);
        }
        if (b.company.gstin !== undefined) {
          const g = clean(b.company.gstin, 15).toUpperCase();
          if (g && !GSTIN_RE.test(g)) throw new Error("The GSTIN does not look right (15 characters).");
          c.gstin = g;
        }
        if (b.company.pan !== undefined) {
          const p = clean(b.company.pan, 10).toUpperCase();
          if (p && !PAN_RE.test(p)) throw new Error("The PAN does not look right (10 characters).");
          c.pan = p;
        }
        if (c.gstin && c.state && c.gstin.slice(0, 2) !== c.state)
          throw new Error("The GSTIN's first two digits must be the state code.");
        if (b.company.email !== undefined) {
          const e = clean(b.company.email, 120);
          if (e && !isEmail(e)) throw new Error("The company email does not look right.");
          c.email = e;
        }
        if (b.company.account !== undefined) c.account = clean(b.company.account, 20).replace(/\s/g, "");
        if (b.company.ifsc !== undefined) {
          const i = clean(b.company.ifsc, 11).toUpperCase();
          if (i && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(i)) throw new Error("The IFSC does not look right (11 characters).");
          c.ifsc = i;
        }
        if (b.company.terms !== undefined) {
          const t = Number(b.company.terms);
          if (!Number.isInteger(t) || t < 0 || t > 120) throw new Error("Payment terms: 0 to 120 days.");
          c.terms = t;
        }
        if (b.company.prefix !== undefined) {
          const p = clean(b.company.prefix, 6).toUpperCase();
          if (!/^[A-Z]{1,6}$/.test(p)) throw new Error("Invoice prefix: 1 to 6 letters.");
          c.prefix = p;
        }
        db.settings.company = c;
        log(by, "changed the company details for invoices");
      }
      if (b.reminders && typeof b.reminders.on === "boolean") {
        db.settings.reminders.on = b.reminders.on;
        log(by, `turned automatic payment reminders ${b.reminders.on ? "on" : "off"}`);
      }
      if (b.smtp) {
        const m = { ...db.settings.smtp };
        if (b.smtp.host !== undefined) m.host = clean(b.smtp.host, 120);
        if (b.smtp.port !== undefined && b.smtp.port !== "") {
          const p = Number(b.smtp.port);
          if (![25, 465, 587, 2525].includes(p)) throw new Error("The mail port is usually 587 or 465.");
          m.port = p;
        }
        if (b.smtp.user !== undefined) m.user = clean(b.smtp.user, 120);
        if (b.smtp.pass) m.pass = String(b.smtp.pass).slice(0, 200);
        for (const k of ["from", "replyTo"])
          if (b.smtp[k] !== undefined) {
            const e = clean(b.smtp[k], 120);
            if (e && !isEmail(e))
              throw new Error(`The ${k === "from" ? "sender" : "reply-to"} address does not look right.`);
            m[k] = e;
          }
        if (b.smtp.cc !== undefined) m.cc = emailList(b.smtp.cc).slice(0, 3).join(", ");
        if (b.smtp.fromName !== undefined) m.fromName = clean(b.smtp.fromName, 60);
        db.settings.smtp = m;
        log(by, "changed the email settings");
      }
      write();
      return this.settings();
    },

    // ── invoices ──
    invoices(timeZone) {
      const t = todayOf(timeZone);
      return db.invoices
        .map((i) => withMoney(i, t))
        .sort((a, b) => (b.created.at || "").localeCompare(a.created.at || ""));
    },
    invoice(id, timeZone) {
      return withMoney(findInv(id), todayOf(timeZone));
    },
    /** Makes or changes a draft. school: { id, name, billing } from the registry. */
    saveDraft(by, b, school, timeZone) {
      let inv = b.id ? findInv(b.id) : null;
      if (inv && inv.status !== "draft")
        throw new Error("A sent invoice is never changed. Issue a credit note instead.");
      const billTo = checkBillTo(b.billTo || (school && school.billing) || { name: school && school.name });
      if (!billTo.name) billTo.name = school ? school.name : "";
      const pos = clean(b.placeOfSupply || billTo.state || db.settings.company.state || "36", 2);
      if (!STATE_CODES.has(pos)) throw new Error("Pick the place of supply.");
      const terms = b.terms !== undefined ? Number(b.terms) : (db.settings.company.terms ?? 15);
      if (!Number.isInteger(terms) || terms < 0 || terms > 120) throw new Error("Payment terms: 0 to 120 days.");
      const date = b.date ? String(b.date) : "";
      if (date && !YMD.test(date)) throw new Error("Give the date as YYYY-MM-DD.");
      const fields = {
        schoolId: school ? school.id : null,
        schoolName: school ? school.name : billTo.name,
        billTo,
        placeOfSupply: pos,
        terms,
        date,
        period: clean(b.period, 80),
        notes: clean(b.notes, 300),
        lines: checkLines(b.lines || []),
      };
      if (inv) Object.assign(inv, fields);
      else {
        const n = db.invoices.reduce((a, x) => Math.max(a, Number(x.id.slice(1)) || 0), 0) + 1;
        inv = {
          id: "i" + String(n).padStart(5, "0"),
          kind: "invoice",
          status: "draft",
          created: { at: new Date(now()).toISOString(), by },
          payments: [],
          emails: [],
          ...fields,
        };
        db.invoices.push(inv);
        log(by, `started a draft invoice for ${fields.schoolName}`);
      }
      write();
      return withMoney(inv, todayOf(timeZone));
    },
    deleteDraft(by, id) {
      const inv = findInv(id);
      if (inv.status !== "draft") throw new Error("Only a draft can be deleted.");
      db.invoices = db.invoices.filter((x) => x !== inv);
      log(by, `deleted a draft invoice for ${inv.schoolName}`);
      write();
    },
    issue(by, id, timeZone) {
      const inv = findInv(id);
      if (inv.status !== "draft") throw new Error("This invoice is already issued.");
      if (!inv.billTo.name) throw new Error("Give the name the invoice is made out to.");
      if (!inv.lines.length) throw new Error("Add at least one line.");
      const date = inv.date || todayOf(timeZone);
      const totals = invoiceTotals(inv.lines, intraOf(inv));
      if (totals.total <= 0) throw new Error("The invoice total is zero. Set the prices first.");
      Object.assign(inv, nextNumber("invoice", date), {
        status: "issued",
        date,
        due: addDaysYmd(date, inv.terms),
        totals,
        company: { ...db.settings.company }, // as it was on the day: the PDF stays the same later
        issued: { at: new Date(now()).toISOString(), by },
      });
      log(by, `issued invoice ${inv.no} to ${inv.schoolName} for ${inr(totals.total)}`);
      write();
      return withMoney(inv, todayOf(timeZone));
    },
    recordPayment(by, id, b, timeZone) {
      const inv = withMoney(findInv(id), todayOf(timeZone));
      if (inv.status === "draft" || inv.kind === "credit") throw new Error("Payments are recorded on issued invoices.");
      if (inv.cancelled) throw new Error("This invoice is cancelled.");
      const amount = Math.round(Number(b.amount) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Give the amount received.");
      if (amount > inv.state.balance + 0.001)
        throw new Error(`That is more than the balance (${inr(inv.state.balance)}).`);
      const mode = ["UPI", "NEFT", "RTGS", "IMPS", "Cheque", "Cash"].includes(b.mode) ? b.mode : null;
      if (!mode) throw new Error("Pick how it was paid.");
      const on = b.on ? String(b.on) : todayOf(timeZone);
      if (!YMD.test(on)) throw new Error("Give the date as YYYY-MM-DD.");
      const raw = findInv(id);
      raw.payments.unshift({ on, amount, mode, ref: clean(b.ref, 60), by, at: new Date(now()).toISOString() });
      log(by, `recorded ${inr(amount)} from ${raw.schoolName} (${mode}) against ${raw.no}`);
      write();
      return withMoney(raw, todayOf(timeZone));
    },
    /** Cancels an issued invoice with a credit note for its full value. */
    creditNote(by, id, reason, timeZone) {
      const inv = findInv(id);
      if (inv.status !== "issued" || inv.kind !== "invoice")
        throw new Error("Only an issued invoice gets a credit note.");
      if (inv.cancelled) throw new Error("This invoice is already cancelled.");
      const why = clean(reason, 200);
      if (!why) throw new Error("Say why it is cancelled.");
      const date = todayOf(timeZone);
      const n = db.invoices.reduce((a, x) => Math.max(a, Number(x.id.slice(1)) || 0), 0) + 1;
      const cn = {
        id: "i" + String(n).padStart(5, "0"),
        kind: "credit",
        status: "issued",
        ...nextNumber("credit", date),
        against: inv.no,
        againstId: inv.id,
        reason: why,
        schoolId: inv.schoolId,
        schoolName: inv.schoolName,
        billTo: { ...inv.billTo },
        placeOfSupply: inv.placeOfSupply,
        terms: 0,
        date,
        due: date,
        period: inv.period,
        notes: "",
        lines: inv.lines.map((l) => ({ ...l })),
        totals: inv.totals,
        company: { ...db.settings.company },
        created: { at: new Date(now()).toISOString(), by },
        issued: { at: new Date(now()).toISOString(), by },
        payments: [],
        emails: [],
      };
      db.invoices.push(cn);
      inv.cancelled = { no: cn.no, id: cn.id, by, at: cn.created.at };
      log(by, `cancelled ${inv.no} with credit note ${cn.no}: ${why}`);
      write();
      return withMoney(cn, date);
    },
    logEmail(id, entry) {
      const inv = findInv(id);
      inv.emails.unshift({ at: new Date(now()).toISOString(), ...entry });
      inv.emails.length = Math.min(inv.emails.length, 30);
      if (entry.ok) log(entry.by, `emailed ${inv.no} to ${entry.to.join(", ")}`);
      write();
    },

    /**
     * The payment reminders due today: for each open invoice, the latest reminder point it has
     * reached (−7, 0, 3, 14 days from the due date), if that one is not sent yet and the point
     * was at most 2 days ago (so a server that was down catches up, but an old invoice is not
     * flooded with every reminder at once).
     */
    remindersDue(timeZone) {
      const today = todayOf(timeZone);
      const out = [];
      for (const raw of db.invoices) {
        if (raw.kind !== "invoice" || raw.status !== "issued" || raw.cancelled) continue;
        const inv = withMoney(raw, today);
        if (!(inv.state.balance > 0) || !emailList(inv.billTo.emails).length) continue;
        const late = daysBetween(inv.due, today);
        const point = Math.max(...db.settings.reminders.days.filter((d) => d <= late));
        if (!Number.isFinite(point) || late - point > 2) continue;
        if ((raw.reminders || []).some((r) => r.point === point && r.ok)) continue;
        out.push({ inv, point, late });
      }
      return out;
    },
    logReminder(id, entry) {
      const inv = findInv(id);
      inv.reminders ||= [];
      inv.reminders.unshift({ at: new Date(now()).toISOString(), ...entry });
      inv.reminders.length = Math.min(inv.reminders.length, 30);
      if (entry.ok) log(entry.by, `sent a payment reminder for ${inv.no} to ${entry.to.join(", ")}`);
      write();
    },

    // ── sales: leads, follow-ups, quotes ──
    leads: (who) =>
      db.leads
        .filter((l) => !who || l.owner === who)
        .map((l) => ({ ...l, quotes: db.quotes.filter((q) => q.leadId === l.id).map((q) => q.id) })),
    saveLead(by, b, { canAssign }) {
      let l = b.id ? db.leads.find((x) => x.id === b.id) : null;
      if (b.id && !l) throw new Error("No such lead.");
      const school = b.school !== undefined ? clean(b.school, 120) : l && l.school;
      if (!school) throw new Error("Give the school's name.");
      const classrooms = b.classrooms !== undefined ? Number(b.classrooms || 0) : (l && l.classrooms) || 0;
      if (!Number.isInteger(classrooms) || classrooms < 0 || classrooms > 1000)
        throw new Error("Classrooms: a whole number.");
      const value = b.value !== undefined ? Number(b.value || 0) : (l && l.value) || 0;
      if (!Number.isFinite(value) || value < 0 || value > 1e9) throw new Error("Give the deal's value in rupees.");
      const email = b.email !== undefined ? clean(b.email, 120) : (l && l.email) || "";
      if (email && !isEmail(email)) throw new Error("That email does not look right.");
      const nextOn = b.nextOn !== undefined ? String(b.nextOn || "") : (l && l.nextOn) || "";
      if (nextOn && !YMD.test(nextOn)) throw new Error("Give the follow-up date as YYYY-MM-DD.");
      let owner = (l && l.owner) || by;
      if (b.owner !== undefined && b.owner !== owner) {
        if (!canAssign) throw new Error("Only the owner can hand a lead to someone else.");
        if (b.owner && !db.team[b.owner] && b.owner !== by) throw new Error("No such salesperson.");
        owner = b.owner || by;
      }
      const fields = {
        school,
        city: b.city !== undefined ? clean(b.city, 60) : (l && l.city) || "",
        contact: b.contact !== undefined ? clean(b.contact, 80) : (l && l.contact) || "",
        phone: b.phone !== undefined ? clean(b.phone, 20) : (l && l.phone) || "",
        email,
        classrooms,
        value: Math.round(value),
        source: b.source !== undefined ? clean(b.source, 60) : (l && l.source) || "",
        interest: b.interest !== undefined ? clean(b.interest, 120) : (l && l.interest) || "",
        nextOn,
        nextNote: b.nextNote !== undefined ? clean(b.nextNote, 200) : (l && l.nextNote) || "",
        owner,
      };
      if (l) Object.assign(l, fields);
      else {
        const n = db.leads.reduce((a, x) => Math.max(a, Number(x.id.slice(1)) || 0), 0) + 1;
        l = {
          id: "l" + String(n).padStart(5, "0"),
          stage: "lead",
          created: new Date(now()).toISOString(),
          log: [],
          ...fields,
        };
        db.leads.push(l);
        log(by, `added the lead ${school}`);
      }
      write();
      return l;
    },
    lead: (id) => db.leads.find((x) => x.id === id) || null,
    /** A call, visit, message or note; may move the stage and set the next follow-up. */
    logLead(by, id, b) {
      const l = db.leads.find((x) => x.id === id);
      if (!l) throw new Error("No such lead.");
      const kind = ["call", "visit", "whatsapp", "email", "demo", "note"].includes(b.kind) ? b.kind : "note";
      const text = clean(b.text, 400);
      const stage = b.stage && b.stage !== l.stage ? b.stage : null;
      if (stage && !LEAD_STAGES.includes(stage)) throw new Error("Unknown stage.");
      if (!text && !stage && b.nextOn === undefined) throw new Error("Say what happened.");
      if (stage === "lost" && !clean(b.lostReason, 120))
        throw new Error("Say why it was lost (budget, timing, competitor …).");
      if (b.nextOn !== undefined) {
        const d = String(b.nextOn || "");
        if (d && !YMD.test(d)) throw new Error("Give the follow-up date as YYYY-MM-DD.");
        l.nextOn = d;
        l.nextNote = clean(b.nextNote, 200);
      }
      const entry = { at: new Date(now()).toISOString(), by, kind, text };
      if (stage) {
        entry.from = l.stage;
        entry.to = stage;
        l.stage = stage;
        if (stage === "lost") l.lostReason = clean(b.lostReason, 120);
        if (stage === "won" || stage === "lost") {
          l.closed = entry.at;
          l.nextOn = "";
        }
        log(by, `moved ${l.school} to ${STAGE_NAMES[stage]}`);
      }
      l.log.unshift(entry);
      l.log.length = Math.min(l.log.length, 200);
      write();
      return l;
    },
    quotes: (who) =>
      db.quotes
        .filter((q) => !who || q.owner === who)
        .map((q) => ({
          ...q,
          totals: invoiceTotals(q.lines, q.placeOfSupply === (db.settings.company.state || "36")),
        })),
    quote(id) {
      const q = db.quotes.find((x) => x.id === id);
      if (!q) throw new Error("No such quote.");
      return { ...q, totals: invoiceTotals(q.lines, q.placeOfSupply === (db.settings.company.state || "36")) };
    },
    /** Makes or changes a quote that is not sent yet. capDiscount: a salesperson stays within each product's limit. */
    saveQuote(by, b, { capDiscount, timeZone }) {
      let q = b.id ? db.quotes.find((x) => x.id === b.id) : null;
      if (b.id && !q) throw new Error("No such quote.");
      if (q && q.status !== "draft") throw new Error("A sent quote is not changed. Make a new one.");
      const l = db.leads.find((x) => x.id === (b.leadId || (q && q.leadId)));
      if (!l) throw new Error("Pick the lead this quote is for.");
      const lines = checkLines(b.lines || []);
      if (capDiscount)
        for (const ln of lines) {
          const p = ln.productId && db.products.find((x) => x.id === ln.productId);
          const max = p ? p.maxDiscount : 0;
          if (ln.discount > max)
            throw new Error(`${ln.name}: you may give up to ${max}% discount. Ask the owner for more.`);
          if (p && ln.rate !== p.price)
            throw new Error(`${ln.name}: the price comes from the price list (₹${p.price}).`);
          if (!p) throw new Error("A salesperson quotes products from the price list only.");
        }
      const validUntil = b.validUntil ? String(b.validUntil) : addDaysYmd(todayOf(timeZone), 30);
      if (!YMD.test(validUntil)) throw new Error("Give the date as YYYY-MM-DD.");
      const pos = clean(b.placeOfSupply || (q && q.placeOfSupply) || db.settings.company.state || "36", 2);
      if (!STATE_CODES.has(pos)) throw new Error("Pick the place of supply.");
      const fields = {
        leadId: l.id,
        school: l.school,
        billTo: {
          name: clean(b.billToName || l.school, 120),
          address: clean(b.address ?? l.city, 300),
          email: l.email || "",
        },
        placeOfSupply: pos,
        validUntil,
        notes: clean(b.notes, 300),
        lines,
      };
      if (q) Object.assign(q, fields);
      else {
        const n = db.quotes.reduce((a, x) => Math.max(a, Number(x.id.slice(1)) || 0), 0) + 1;
        q = {
          id: "q" + String(n).padStart(5, "0"),
          no: null,
          status: "draft",
          owner: l.owner,
          created: { at: new Date(now()).toISOString(), by },
          emails: [],
          ...fields,
        };
        db.quotes.push(q);
      }
      write();
      return this.quote(q.id);
    },
    deleteQuote(by, id) {
      const i = db.quotes.findIndex((x) => x.id === id);
      if (i < 0) throw new Error("No such quote.");
      if (db.quotes[i].status !== "draft") throw new Error("Only a quote that is not sent yet can be deleted.");
      db.quotes.splice(i, 1);
      write();
    },
    /** Sends a quote: it gets its number and the lead moves to "Quote sent". */
    sendQuote(by, id, timeZone) {
      const q = db.quotes.find((x) => x.id === id);
      if (!q) throw new Error("No such quote.");
      if (q.status === "won" || q.status === "lost") throw new Error("This quote is closed.");
      if (!q.lines.length) throw new Error("Add at least one line.");
      if (invoiceTotals(q.lines, true).total <= 0) throw new Error("The quote total is zero. Set the prices first.");
      if (!q.no) {
        db.counters.quote = (db.counters.quote || 0) + 1;
        q.no = "Q-" + String(db.counters.quote).padStart(4, "0");
        q.date = todayOf(timeZone);
        q.company = { ...db.settings.company };
      }
      q.status = "sent";
      q.sent = { at: new Date(now()).toISOString(), by };
      const l = db.leads.find((x) => x.id === q.leadId);
      if (l && OPEN_STAGES.includes(l.stage)) l.value = invoiceTotals(q.lines, true).total;
      if (l && ["lead", "demo", "proposal"].includes(l.stage)) {
        l.log.unshift({ at: q.sent.at, by, kind: "note", text: `Quote ${q.no} sent`, from: l.stage, to: "quote" });
        l.stage = "quote";
      }
      log(by, `sent quote ${q.no} to ${q.school}`);
      write();
      return this.quote(q.id);
    },
    logQuoteEmail(id, entry) {
      const q = db.quotes.find((x) => x.id === id);
      q.emails.unshift({ at: new Date(now()).toISOString(), ...entry });
      q.emails.length = Math.min(q.emails.length, 30);
      write();
    },
    /** Won: the lead is won, and a draft invoice with the quote's lines waits for Accounts. */
    winQuote(by, id, timeZone) {
      const q = db.quotes.find((x) => x.id === id);
      if (!q) throw new Error("No such quote.");
      if (q.status !== "sent") throw new Error("Send the quote first.");
      q.status = "won";
      q.won = { at: new Date(now()).toISOString(), by };
      for (const o of db.quotes) if (o !== q && o.leadId === q.leadId && o.status === "sent") o.status = "lost";
      const l = db.leads.find((x) => x.id === q.leadId);
      if (l) {
        l.log.unshift({ at: q.won.at, by, kind: "note", text: `Quote ${q.no} won`, from: l.stage, to: "won" });
        l.stage = "won";
        l.closed = q.won.at;
        l.nextOn = "";
        l.value = invoiceTotals(q.lines, true).total;
      }
      const n = db.invoices.reduce((a, x) => Math.max(a, Number(x.id.slice(1)) || 0), 0) + 1;
      const inv = {
        id: "i" + String(n).padStart(5, "0"),
        kind: "invoice",
        status: "draft",
        created: { at: q.won.at, by },
        payments: [],
        emails: [],
        schoolId: (l && l.schoolId) || null,
        schoolName: q.school,
        billTo: {
          name: q.billTo.name,
          address: q.billTo.address,
          state: q.placeOfSupply,
          gstin: "",
          pan: "",
          emails: q.billTo.email || "",
        },
        placeOfSupply: q.placeOfSupply,
        terms: db.settings.company.terms ?? 15,
        date: "",
        period: "",
        notes: `As per quote ${q.no}`,
        lines: q.lines.map((x) => ({ ...x })),
        fromQuote: q.no,
      };
      db.invoices.push(inv);
      q.invoiceId = inv.id;
      log(by, `won ${q.school} with quote ${q.no}; a draft invoice waits for Accounts`);
      write();
      return { quote: this.quote(q.id), invoiceId: inv.id };
    },
    /** For the dashboard and the sales page: what each salesperson is called. */
    people: () => Object.fromEntries(Object.entries(db.team).map(([u, m]) => [u, { name: m.name, role: m.role }])),

    // ── products & prices ──
    products: () => db.products.map((p) => ({ ...p, history: (p.history || []).slice(0, 10) })),
    product: (id) => db.products.find((p) => p.id === id) || null,
    saveProduct(by, b) {
      if (b.id) {
        const i = db.products.findIndex((p) => p.id === b.id);
        if (i < 0) throw new Error("No such product.");
        const old = db.products[i];
        const p = checkProduct(b, old);
        if (p.price !== old.price || p.gst !== old.gst) {
          // sent quotes and invoices keep their own copy of the line; this is for the record
          p.history = [
            { at: new Date(now()).toISOString(), by, price: old.price, gst: old.gst },
            ...(old.history || []),
          ].slice(0, 50);
          log(by, `changed the price of ${p.name}: ${inr(old.price)} → ${inr(p.price)}, GST ${p.gst}%`);
        } else if (p.retired !== old.retired) {
          log(by, `${p.retired ? "retired" : "brought back"} ${p.name}`);
        } else log(by, `edited ${p.name}`);
        db.products[i] = p;
        write();
        return p;
      }
      const p = checkProduct(b);
      const n = db.products.reduce((a, x) => Math.max(a, Number(x.id.slice(1)) || 0), 0) + 1;
      p.id = "p" + String(n).padStart(3, "0");
      p.created = new Date(now()).toISOString();
      p.retired = !!p.retired;
      p.history = [];
      p.desc ||= "";
      p.code ||= "";
      db.products.push(p);
      log(by, `added the product ${p.name} at ${inr(p.price)}`);
      write();
      return p;
    },
  };
}
