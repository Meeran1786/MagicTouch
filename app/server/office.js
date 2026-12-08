// The MagicTouch office: the business side of the owner console on the cloud (/owner/).
// Maqsusi EduTech's team signs in here, each with a login and a role, and keeps one price list
// that quotes, invoices and reports will take their lines from (Meeran's owner console mock-up,
// approved 2026-12-09).
//
// Kept in cloud dir/office.json (mode 600):
//   team      username → { name, role, email, phone, salt, hash, off, created, lastLogin, invite }
//   products  [{ id, name, desc, type, per, price, gst, code, maxDiscount, retired, history }]
//   log       the newest 500 things people did ({ at, by, text })
//
// The owner login stays in owner.json (made with `cloud-index.js set-owner`); team members get a
// one-time link (/owner/?invite=…) to make their own password, the same way a school gets its
// setup link. Roles and what each may do are ROLES and PERMS below; the server checks them on
// every call, the page only hides what a role cannot use.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { hashPassword, verifyPassword } from "./api.js";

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
      return m && !m.off ? { username, name: m.name, role: m.role, lastLogin: m.lastLogin || null } : null;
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
