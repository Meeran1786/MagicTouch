// The MagicTouch cloud copy (student side, phase 6), run by Maqsusi EduTech for schools that turn
// online features on. It holds one copy per school of what home practice and the parent page need,
// sent by the school server (server/sync.js), and serves only the student and parent sign-ins:
//
//   https://<cloud>/s/<school id>/tutor/    MagicTutor at home
//   https://<cloud>/s/<school id>/parent/   the parent page from anywhere
//   POST /api/cloud/sync                    the school server ("Authorization: School <id>:<key>")
//
// Wall logins, the School view, papers and everything else stay on the school server only.
//
// The owner console (Maqsusi EduTech) lives here too, on the main address only: /owner/ and
// /api/owner/… (sign in with the owner login made by `cloud-index.js set-owner`). It lists every
// school with what its last sync showed, adds schools, gives short names, turns a school off and
// turns languages on for a school (they reach the school server with its next sync).
// Each school's copy is a file store of its own (cloud dir/schools/<id>/store.json).
// The team (Sales, Accounts, Support logins), the price list and the activity log are in
// server/office.js; every /api/owner/ call is checked against the person's role.
//
// Two ways a school runs (Meeran, 8 Dec 2026: an online version of everything, offline on request):
//   "online"  MagicTouch hosts the whole school here: https://<short>.<domain>/ is its school home
//             (School admin, Teacher, Student, Parent, Wall), with its own store in
//             cloud dir/hosted/<id>/store.json. The owner console gives a one-time setup link
//             (/activate/?code=…) that lets the school make its admin login; no id or key to type.
//   "school"  the school runs MagicTouch on its own computer (offline) and turns online features on
//             with the school id and key; its address here serves only MagicTutor and the parent page.
// A school added before this (no "hosting" in schools.json) is a "school" one.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createApi, hashPassword, verifyPassword, dayKey } from "./api.js";
import { createFileStore } from "./store-file.js";
import {
  createOffice,
  can,
  PERMS,
  AREAS,
  ROLE_NAMES,
  PRODUCT_TYPES,
  SOLD_PER,
  GST_RATES,
  LEAD_STAGES,
  STAGE_NAMES,
} from "./office.js";
import { STATES, inr2 } from "../public/shared/billing.js";
import { invoicePdf } from "./invoice-pdf.js";
import { sendMail as realSendMail, emailList } from "./mailer.js";
import { applyItems } from "./sync.js";
import { SCHOOL_ID_RE, homeItems, snapshotIndex, slugProblem, slugOfHost } from "../public/shared/online.js";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
// what a phone may call on the cloud copy
const PHONE_API = /^\/api\/((student|parent)\/|branding$)/;

// domain: with "magictouch.maqsusi.education", a school with the short name "ms" is also served at
// https://ms.magictouch.maqsusi.education/tutor/ and /parent/ (wildcard DNS and certificate).
export function createCloud({
  dir,
  domain = "",
  now = () => Date.now(),
  log = console,
  timeZone = "Asia/Kolkata",
  sendMail = realSendMail,
}) {
  fs.mkdirSync(path.join(dir, "schools"), { recursive: true });
  const regFile = path.join(dir, "schools.json");
  const readReg = () => {
    try {
      return JSON.parse(fs.readFileSync(regFile, "utf8"));
    } catch {
      return { schools: {} };
    }
  };
  let reg = readReg();
  const writeReg = () => {
    fs.writeFileSync(regFile + ".tmp", JSON.stringify(reg, null, 2));
    fs.renameSync(regFile + ".tmp", regFile);
  };
  const open = new Map(); // id → { store, api, indexFile }
  const hostedOpen = new Map(); // id → the hosted school's own store
  const HOSTINGS = ["online", "school"];
  const hostingOf = (id) => (reg.schools[id] && reg.schools[id].hosting === "online" ? "online" : "school");
  function hostedStore(id) {
    if (!hostedOpen.has(id)) hostedOpen.set(id, createFileStore(path.join(dir, "hosted", id, "store.json")));
    return hostedOpen.get(id);
  }
  const ok = (body) => ({ status: 200, body });
  const err = (status, error) => ({ status, body: { error } });

  function school(id) {
    if (!SCHOOL_ID_RE.test(id) || !reg.schools[id] || reg.schools[id].off) return null;
    if (!open.has(id)) {
      const base = path.join(dir, "schools", id);
      const store = createFileStore(path.join(base, "store.json"));
      const api = createApi({
        store,
        allowSignup: "never",
        licence: () => ({ school: reg.schools[id].name, languages: reg.schools[id].languages || [] }),
        now,
        timeZone,
        log,
        practiceWhere: "home",
      });
      open.set(id, { store, api, indexFile: path.join(base, "index.json") });
    }
    return open.get(id);
  }
  const readIndex = (f) => {
    try {
      return JSON.parse(fs.readFileSync(f, "utf8"));
    } catch {
      return { hash: null, work: [], consent: {} };
    }
  };

  async function syncSchool(id, body) {
    const s = school(id);
    const index = readIndex(s.indexFile);
    // what happened here since the school's last snapshot
    let items = homeItems(await s.store.getSnapshotParts(), index);
    if (body.snapshot && typeof body.snapshot === "object") {
      const snap = body.snapshot;
      if (!snap.roster || typeof snap.roster !== "object") return err(400, "That snapshot is not complete.");
      await s.store.importSnapshot(snap);
      const next = { hash: String(body.hash || ""), ...snapshotIndex(snap) };
      // the school has some of them now; put the rest back over its snapshot
      const have = new Set(next.work);
      items = items.filter(
        (it) =>
          (it.kind === "practice" && !have.has(it.rec.id)) ||
          (it.kind === "consent" && it.consent.at > (next.consent[it.student] || "")),
      );
      await applyItems(s.store, items, { at: new Date(now()).toISOString(), home: false });
      fs.writeFileSync(s.indexFile + ".tmp", JSON.stringify(next));
      fs.renameSync(s.indexFile + ".tmp", s.indexFile);
    } else if (!index.hash || index.hash !== body.hash) return ok({ need: true });
    reg.schools[id].lastSync = new Date(now()).toISOString();
    writeReg();
    // the languages the owner turned on for this school: the school server adds them to its own
    return ok({ items, at: reg.schools[id].lastSync, home: homeOf(id), languages: reg.schools[id].languages || [] });
  }

  // the school's own address, when it has a short name and the cloud copy has a domain
  const homeOf = (id) =>
    domain && reg.schools[id] && reg.schools[id].slug ? `https://${reg.schools[id].slug}.${domain}` : null;
  const idOfSlug = (slug) => Object.keys(reg.schools).find((id) => reg.schools[id].slug === slug) || null;
  // a one-time setup link: only its hash is kept; a new one replaces the old
  function makeSetup(id) {
    const code = crypto.randomBytes(18).toString("base64url");
    reg.schools[id].setupHash = sha256(code);
    writeReg();
    return `${homeOf(id)}/activate/?code=${code}`;
  }
  function checkSlug(slug, id) {
    const p = slugProblem(slug);
    if (p) throw new Error(`Short name: ${p}.`);
    const other = idOfSlug(slug);
    if (other && other !== id) throw new Error(`Short name "${slug}" is already used by ${reg.schools[other].name}.`);
  }

  // ── the owner console (Maqsusi EduTech) ──
  const ownerFile = path.join(dir, "owner.json");
  const readOwner = () => {
    try {
      return JSON.parse(fs.readFileSync(ownerFile, "utf8"));
    } catch {
      return null;
    }
  };
  const OWNER_SESSION_MS = 12 * 60 * 60 * 1000;
  const ownerSessions = new Map(); // token hash → { exp, username, role }
  const ownerFails = new Map(); // ip → { n, until }
  const LANGS = ["hi-IN", "te-IN", "ur-IN"];
  const PLANS = ["Lite", "Standard", "Premium", "Trial"];
  const DAY_MS = 24 * 60 * 60 * 1000;
  const RENEW_DAYS = 45; // "renews in N days" from 45 days before the end
  const YMD = /^\d{4}-\d{2}-\d{2}$/;
  // a date N months on from YYYY-MM-DD (31 Jan + 1 month → 28/29 Feb)
  const addMonths = (ymd, n) => {
    const [y, m, d] = ymd.split("-").map(Number);
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
  };
  const addDays = (ymd, n) => new Date(Date.parse(ymd + "T00:00:00Z") + n * DAY_MS).toISOString().slice(0, 10);
  // the business side: team logins with roles, the price list, the activity log (server/office.js)
  const office = createOffice({ dir, now });
  const tokenOf = (headers) => {
    const m = /^Bearer\s+([A-Za-z0-9_-]+)$/.exec(headers.authorization || "");
    return m ? m[1] : "";
  };
  /** The signed-in person ({ username, role }) or null. A member turned off or removed is signed out. */
  const ownerWho = (headers) => {
    const t = tokenOf(headers);
    if (!t) return null;
    const h = sha256(t);
    const s = ownerSessions.get(h);
    if (!s || s.exp < now()) {
      ownerSessions.delete(h);
      return null;
    }
    if (s.role !== "owner" && !office.member(s.username)) {
      ownerSessions.delete(h);
      return null;
    }
    return s;
  };
  const newSession = (username, role) => {
    const token = crypto.randomBytes(32).toString("base64url");
    ownerSessions.set(sha256(token), { exp: now() + OWNER_SESSION_MS, username, role });
    return token;
  };
  const endSessionsOf = (username) => {
    for (const [h, s] of ownerSessions) if (s.username === username) ownerSessions.delete(h);
  };
  async function schoolFacts(id) {
    const s = hostingOf(id) === "online" ? { store: hostedStore(id) } : school(id);
    if (!s) return { wallsUsed: null, students: 0, sections: 0, minutes7: 0, activeDays7: 0 };
    const roster = await s.store.getRoster();
    const to = dayKey(now(), timeZone);
    const from = dayKey(now() - 6 * 24 * 60 * 60 * 1000, timeZone);
    const use = await s.store.getUsage(from, to);
    const days = new Set(use.filter((u) => u.seconds > 0).map((u) => u.day));
    // an online school's wall logins are on this cloud; a school on its own computer keeps its own
    const wallsUsed =
      hostingOf(id) === "online"
        ? (await s.store.listUsers()).filter((u) => (u.role || "wall") === "wall").length
        : null;
    return {
      wallsUsed,
      students: roster.students.length,
      sections: roster.sections.length,
      minutes7: Math.round(use.reduce((a, u) => a + (u.seconds || 0), 0) / 60),
      activeDays7: days.size,
    };
  }
  // the one status a school's licence row shows, the most urgent first (the dashboard and the
  // payment reminders of later stages read the same)
  const today = () => dayKey(now(), timeZone);
  const daysTo = (ymd) => Math.round((Date.parse(ymd + "T00:00:00Z") - Date.parse(today() + "T00:00:00Z")) / DAY_MS);
  function licenceStatus(x) {
    if (x.off) return { k: "off", label: "Turned off" };
    if (x.hosting === "online" && !x.activated) return { k: "setup", label: "Waiting for setup" };
    if (x.validUntil) {
      const d = daysTo(x.validUntil);
      if (d < 0) return { k: "ended", label: `Ended ${-d} day${d === -1 ? "" : "s"} ago`, days: d };
      if (d <= RENEW_DAYS)
        return { k: "renew", label: d === 0 ? "Ends today" : `Renews in ${d} day${d === 1 ? "" : "s"}`, days: d };
    }
    if (x.walls && x.wallsUsed !== null && x.wallsUsed > x.walls) return { k: "over", label: "Over wall limit" };
    if (x.hosting !== "online" && (!x.lastSync || now() - Date.parse(x.lastSync) > 3 * DAY_MS))
      return { k: "quiet", label: x.lastSync ? "Not syncing" : "Not synced yet" };
    if (!x.validUntil) return { k: "noterm", label: "No end date" };
    return { k: "active", label: "Active" };
  }
  async function ownerList() {
    const out = [];
    for (const [id, s] of Object.entries(reg.schools)) {
      out.push({
        id,
        name: s.name,
        slug: s.slug || null,
        home: homeOf(id),
        created: s.created || null,
        lastSync: s.lastSync || null,
        off: !!s.off,
        languages: s.languages || [],
        plan: s.plan || "",
        ai: !!s.ai,
        validUntil: s.validUntil || "",
        note: s.note || "",
        hosting: hostingOf(id),
        // an online school: is its admin login made yet, and is a setup link waiting
        ...(hostingOf(id) === "online"
          ? { activated: s.activated || null, setupWaiting: !!s.setupHash && !s.activated }
          : {}),
        walls: Number(s.walls) || 0,
        startsOn: s.startsOn || "",
        billing: { name: "", address: "", state: "", gstin: "", pan: "", emails: "", ...(s.billing || {}) },
        renewals: (s.renewals || []).slice(0, 10),
        ...(s.off ? { wallsUsed: null, students: 0, sections: 0, minutes7: 0, activeDays7: 0 } : await schoolFacts(id)),
      });
      const x = out[out.length - 1];
      x.status = licenceStatus(x);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  // the email that carries an invoice or credit note (its PDF is attached)
  function invoiceMail(inv, company) {
    const credit = inv.kind === "credit";
    const day = (ymd) =>
      new Date(ymd + "T00:00:00Z").toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
    const amount = "₹" + inr2(inv.total);
    const subject = credit
      ? `MagicTouch credit note ${inv.no} · ${amount} (cancels ${inv.against})`
      : `MagicTouch invoice ${inv.no} · ${amount} due ${day(inv.due)}`;
    const pay = [
      company.bankName || company.account
        ? `Bank: ${company.bankName || ""} · A/c ${company.account || ""} · IFSC ${company.ifsc || ""}`
        : "",
      company.upi ? `UPI: ${company.upi}` : "",
    ].filter(Boolean);
    const esc = (t) =>
      String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const text = credit
      ? `Dear ${inv.billTo.name},\n\nPlease find attached credit note ${inv.no} for ${amount}. It cancels invoice ${inv.against}.\nReason: ${inv.reason}\n\nThank you,\n${company.name}`
      : `Dear ${inv.billTo.name},\n\nPlease find attached MagicTouch invoice ${inv.no} dated ${day(inv.date)} for ${amount}, due on ${day(inv.due)}.\n${pay.join("\n")}\nPlease quote ${inv.no} with your payment.\n\nThank you,\n${company.name}`;
    const html = `<div style="font-family:Calibri,Carlito,Arial,sans-serif;color:#242430;font-size:15px;line-height:1.5;max-width:560px">
<p style="font:700 20px Cambria,Georgia,serif;color:#631654;margin:0 0 12px">${esc(company.name)}</p>
<p>Dear ${esc(inv.billTo.name)},</p>
${
  credit
    ? `<p>Please find attached credit note <b>${esc(inv.no)}</b> for <b>${esc(amount)}</b>. It cancels invoice ${esc(inv.against)}.</p><p>Reason: ${esc(inv.reason)}</p>`
    : `<p>Please find attached MagicTouch invoice <b>${esc(inv.no)}</b> dated ${esc(day(inv.date))}.</p>
<table style="border-collapse:collapse;margin:12px 0;background:#F7F1F5;border-radius:10px"><tr><td style="padding:10px 16px">Amount</td><td style="padding:10px 16px;font-weight:700">${esc(amount)}</td></tr><tr><td style="padding:10px 16px">Due on</td><td style="padding:10px 16px;font-weight:700">${esc(day(inv.due))}</td></tr></table>
${pay.map((x) => `<p style="margin:4px 0">${esc(x)}</p>`).join("")}<p>Please quote <b>${esc(inv.no)}</b> with your payment.</p>`
}
<p>Thank you,<br>${esc(company.name)}</p></div>`;
    return { subject, text, html };
  }
  // a payment reminder: before the due date, on it, or after it (point = days from the due date)
  function reminderMail(inv, company, late) {
    const day = (ymd) =>
      new Date(ymd + "T00:00:00Z").toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
    const amount = "₹" + inr2(inv.state.balance);
    const when =
      late < 0
        ? `is due on ${day(inv.due)}`
        : late === 0
          ? "is due today"
          : `was due on ${day(inv.due)} (${late} day${late === 1 ? "" : "s"} ago)`;
    const subject =
      late > 0
        ? `Payment overdue: MagicTouch invoice ${inv.no} · ${amount}`
        : `Payment reminder: MagicTouch invoice ${inv.no} · ${amount} due ${day(inv.due)}`;
    const pay = [
      company.bankName || company.account
        ? `Bank: ${company.bankName || ""} · A/c ${company.account || ""} · IFSC ${company.ifsc || ""}`
        : "",
      company.upi ? `UPI: ${company.upi}` : "",
    ].filter(Boolean);
    const esc = (t) =>
      String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const lead = `A gentle reminder that ${amount} on MagicTouch invoice ${inv.no} ${when}.`;
    const text = `Dear ${inv.billTo.name},\n\n${lead}\n${pay.join("\n")}\nPlease quote ${inv.no} with your payment. If you have already paid, thank you, and please ignore this email.\n\nThank you,\n${company.name}`;
    const html = `<div style="font-family:Calibri,Carlito,Arial,sans-serif;color:#242430;font-size:15px;line-height:1.5;max-width:560px">
<p style="font:700 20px Cambria,Georgia,serif;color:#631654;margin:0 0 12px">${esc(company.name)}</p>
<p>Dear ${esc(inv.billTo.name)},</p><p>${esc(lead)}</p>
${pay.map((x) => `<p style="margin:4px 0">${esc(x)}</p>`).join("")}
<p>Please quote <b>${esc(inv.no)}</b> with your payment. If you have already paid, thank you, and please ignore this email.</p>
<p>Thank you,<br>${esc(company.name)}</p></div>`;
    return { subject, text, html };
  }
  /** Emails one reminder with the invoice PDF; logs it on the invoice either way. */
  async function sendReminder(inv, point, late, by) {
    const { smtp, company } = office.settings(true);
    const to = emailList(inv.billTo.emails);
    const mail = reminderMail(inv, inv.company || company, late);
    const entry = { by, point, to, subject: mail.subject };
    try {
      await sendMail(smtp, {
        from: smtp.from || smtp.user,
        fromName: smtp.fromName || company.name,
        to,
        cc: emailList(smtp.cc),
        replyTo: smtp.replyTo || undefined,
        ...mail,
        attachments: [
          {
            filename: inv.no.replace(/\//g, "-") + ".pdf",
            contentType: "application/pdf",
            content: invoicePdf(inv, inv.company),
          },
        ],
      });
      office.logReminder(inv.id, { ...entry, ok: true });
      return true;
    } catch (e) {
      office.logReminder(inv.id, { ...entry, ok: false, error: e.message });
      return false;
    }
  }
  // the email that carries a quote (its PDF is attached)
  function quoteMail(q, company) {
    const day = (ymd) =>
      new Date(ymd + "T00:00:00Z").toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
    const amount = "₹" + inr2(q.totals.total);
    const esc = (t) =>
      String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const subject = `MagicTouch quotation ${q.no} for ${q.billTo.name} · ${amount}`;
    const text = `Dear ${q.billTo.name},\n\nThank you for your interest in MagicTouch. Please find attached our quotation ${q.no} for ${amount} (GST included), valid until ${day(q.validUntil)}.\n\nWe will be glad to answer any questions or arrange a demo in your classroom.\n\nThank you,\n${company.name}`;
    const html = `<div style="font-family:Calibri,Carlito,Arial,sans-serif;color:#242430;font-size:15px;line-height:1.5;max-width:560px">
<p style="font:700 20px Cambria,Georgia,serif;color:#631654;margin:0 0 12px">${esc(company.name)}</p>
<p>Dear ${esc(q.billTo.name)},</p><p>Thank you for your interest in MagicTouch. Please find attached our quotation <b>${esc(q.no)}</b>.</p>
<table style="border-collapse:collapse;margin:12px 0;background:#F7F1F5;border-radius:10px"><tr><td style="padding:10px 16px">Amount (GST included)</td><td style="padding:10px 16px;font-weight:700">${esc(amount)}</td></tr><tr><td style="padding:10px 16px">Valid until</td><td style="padding:10px 16px;font-weight:700">${esc(day(q.validUntil))}</td></tr></table>
<p>We will be glad to answer any questions or arrange a demo in your classroom.</p><p>Thank you,<br>${esc(company.name)}</p></div>`;
    return { subject, text, html };
  }
  async function ownerHandle({ method, p, headers, body, query = {}, ip }) {
    if (p === "/api/owner/login" && method === "POST") {
      const o = readOwner();
      if (!o) return err(503, "No owner login yet. On the server run: node server/cloud-index.js set-owner <name>");
      const f = ownerFails.get(ip);
      if (f && f.until > now()) return err(429, "Too many wrong tries. Wait 15 minutes.");
      const username = String(body.username || "")
        .trim()
        .toLowerCase();
      const password = String(body.password || "");
      let who = null;
      if (username === o.username && verifyPassword(password, o.salt, o.hash)) {
        who = { username, role: "owner" };
        office.ownerSignedIn(username);
      } else if (username !== o.username) who = office.login(username, password);
      if (!who) {
        const n = ((f && f.n) || 0) + 1;
        ownerFails.set(ip, { n, until: n >= 8 ? now() + 15 * 60 * 1000 : 0 });
        return err(401, "Wrong login name or password.");
      }
      ownerFails.delete(ip);
      return ok({ token: newSession(who.username, who.role), username: who.username, role: who.role });
    }
    // a team member's one-time link: see who it is for, then make the password (and sign in)
    if (p === "/api/owner/invite" && method === "GET") {
      const i = office.inviteInfo(typeof query.get === "function" ? query.get("code") : query.code);
      return i ? ok({ ...i, roleName: ROLE_NAMES[i.role] }) : err(404, "This link is used, out of date or wrong.");
    }
    if (p === "/api/owner/invite" && method === "POST") {
      const f = ownerFails.get(ip);
      if (f && f.until > now()) return err(429, "Too many wrong tries. Wait 15 minutes.");
      try {
        const who = office.acceptInvite(body.code, body.password);
        return ok({ token: newSession(who.username, who.role), username: who.username, role: who.role });
      } catch (e) {
        const n = ((f && f.n) || 0) + 1;
        ownerFails.set(ip, { n, until: n >= 8 ? now() + 15 * 60 * 1000 : 0 });
        return err(400, e.message);
      }
    }
    const who = ownerWho(headers);
    if (!who) return err(401, "Sign in to the owner console.");
    const role = who.role;
    const deny = () => err(403, `A ${ROLE_NAMES[role]} login cannot do this. Ask the owner.`);
    if (p === "/api/owner/logout" && method === "POST") {
      ownerSessions.delete(sha256(tokenOf(headers)));
      return ok({ ok: true });
    }
    if (p === "/api/owner/password" && method === "POST") {
      if (role === "owner") {
        const o = readOwner();
        if (!o || !verifyPassword(String(body.old || ""), o.salt, o.hash))
          return err(403, "The present password is wrong.");
        try {
          cloudApi.setOwner(o.username, String(body.password || ""));
        } catch (e) {
          return err(400, e.message);
        }
      } else {
        try {
          office.setPassword(who.username, body.old, body.password);
        } catch (e) {
          return err(400, e.message);
        }
        endSessionsOf(who.username);
      }
      // every other session ends; this one is signed in again
      return ok({ token: newSession(who.username, role) });
    }
    if (p === "/api/owner/me") {
      const m = role === "owner" ? null : office.member(who.username);
      return ok({
        username: who.username,
        name: m ? m.name : (readOwner() || {}).name || who.username,
        role,
        roleName: ROLE_NAMES[role],
        perms: PERMS[role],
        lastLogin: m ? m.lastLogin : office.ownerLastLogin(),
      });
    }
    const need = (area, level = "view") => can(role, area, level);
    if (p.startsWith("/api/owner/school") && !need("schools", method === "GET" ? "view" : "full")) return deny();

    // ── products & prices ──
    if (p === "/api/owner/products" && method === "GET") {
      if (!need("products")) return deny();
      return ok({ products: office.products(), types: PRODUCT_TYPES, per: SOLD_PER, gst: GST_RATES });
    }
    if (p === "/api/owner/products" && method === "POST") {
      if (!need("products", "full")) return deny();
      try {
        return ok({ product: office.saveProduct(who.username, body) });
      } catch (e) {
        return err(400, e.message);
      }
    }

    // ── settings: company details on invoices, the mailbox they are sent from (owner only) ──
    if (p === "/api/owner/settings" && method === "GET") {
      if (!need("invoices")) return deny();
      const st = office.settings();
      return ok({
        company: st.company,
        reminders: st.reminders,
        mailReady: !!st.smtp.host,
        ...(need("team", "full") ? { smtp: st.smtp } : {}),
        states: STATES,
        canEdit: need("invoices", "full"),
        canMail: need("team", "full"),
      });
    }
    // company details: owner and accounts; the mailbox and its password: owner only
    if (p === "/api/owner/settings" && method === "POST") {
      if (!need("invoices", "full") || (body.smtp && !need("team", "full"))) return deny();
      try {
        return ok({ ...office.saveSettings(who.username, body), states: STATES, canEdit: true });
      } catch (e) {
        return err(400, e.message);
      }
    }
    if (p === "/api/owner/settings/test-email" && method === "POST") {
      if (!need("team", "full")) return deny();
      const to = emailList(body.to);
      if (!to.length) return err(400, "Give an address to send the test to.");
      const { smtp, company } = office.settings(true);
      try {
        await sendMail(smtp, {
          from: smtp.from || smtp.user,
          fromName: smtp.fromName || company.name,
          to,
          subject: "MagicTouch: test email",
          text: "This is a test from the MagicTouch owner console. Invoices will be sent like this.",
          html: "<p>This is a test from the <b>MagicTouch owner console</b>. Invoices will be sent like this.</p>",
        });
        office.note(who.username, `sent a test email to ${to.join(", ")}`);
        return ok({ ok: true });
      } catch (e) {
        return err(502, e.message);
      }
    }

    // ── billing & invoices (owner, accounts) ──
    if (p.startsWith("/api/owner/invoice")) {
      if (!need("invoices", method === "GET" ? "view" : "full")) return deny();
      const schoolOf = (id) =>
        id && reg.schools[id] ? { id, name: reg.schools[id].name, billing: reg.schools[id].billing } : null;
      try {
        if (p === "/api/owner/invoices" && method === "GET")
          return ok({
            invoices: office.invoices(timeZone),
            states: STATES,
            company: office.settings().company,
            reminders: office.settings().reminders,
          });
        if (p === "/api/owner/invoice" && method === "GET")
          return ok({ invoice: office.invoice(String(query.id || ""), timeZone) });
        if (p === "/api/owner/invoices" && method === "POST") {
          const sc = schoolOf(String(body.schoolId || ""));
          if (body.schoolId && !sc) return err(404, "No such school.");
          return ok({ invoice: office.saveDraft(who.username, body, sc, timeZone) });
        }
        if (p === "/api/owner/invoice/delete" && method === "POST") {
          office.deleteDraft(who.username, String(body.id || ""));
          return ok({ ok: true });
        }
        if (p === "/api/owner/invoice/issue" && method === "POST")
          return ok({ invoice: office.issue(who.username, String(body.id || ""), timeZone) });
        if (p === "/api/owner/invoice/payment" && method === "POST")
          return ok({ invoice: office.recordPayment(who.username, String(body.id || ""), body, timeZone) });
        if (p === "/api/owner/invoice/credit" && method === "POST")
          return ok({ invoice: office.creditNote(who.username, String(body.id || ""), body.reason, timeZone) });
        if (p === "/api/owner/invoice/remind" && method === "POST") {
          const inv = office.invoice(String(body.id || ""), timeZone);
          if (inv.status !== "issued" || inv.kind !== "invoice" || inv.cancelled || !(inv.state.balance > 0))
            return err(400, "Only an open invoice gets a reminder.");
          if (!emailList(inv.billTo.emails).length) return err(400, "The invoice has no email address.");
          const late = -(inv.state.inDays ?? -(inv.state.late || 0));
          if (!(await sendReminder(inv, "now", late, who.username)))
            return err(502, office.invoice(inv.id, timeZone).reminders[0].error);
          return ok({ invoice: office.invoice(inv.id, timeZone) });
        }
        if (p === "/api/owner/invoice/pdf" && method === "GET") {
          const inv = office.invoice(String(query.id || ""), timeZone);
          if (inv.status !== "issued") return err(400, "Issue the invoice first.");
          return ok({
            file: inv.no.replace(/\//g, "-") + ".pdf",
            pdf: invoicePdf(inv, inv.company).toString("base64"),
          });
        }
        if (p === "/api/owner/invoice/email" && method === "POST") {
          const inv = office.invoice(String(body.id || ""), timeZone);
          if (inv.status !== "issued") return err(400, "Issue the invoice first.");
          const to = emailList(body.to || inv.billTo.emails);
          if (!to.length) return err(400, "Add the school's email address to its billing details first.");
          const { smtp, company } = office.settings(true);
          const mail = invoiceMail(inv, inv.company || company);
          const entry = { by: who.username, to, subject: mail.subject };
          try {
            await sendMail(smtp, {
              from: smtp.from || smtp.user,
              fromName: smtp.fromName || company.name,
              to,
              cc: emailList(smtp.cc),
              replyTo: smtp.replyTo || undefined,
              ...mail,
              attachments: [
                {
                  filename: inv.no.replace(/\//g, "-") + ".pdf",
                  contentType: "application/pdf",
                  content: invoicePdf(inv, inv.company),
                },
              ],
            });
            office.logEmail(inv.id, { ...entry, ok: true });
          } catch (e) {
            office.logEmail(inv.id, { ...entry, ok: false, error: e.message });
            return err(502, e.message);
          }
          return ok({ invoice: office.invoice(inv.id, timeZone) });
        }
      } catch (e) {
        return err(400, e.message);
      }
      return err(404, "Not found.");
    }

    // ── sales: leads, follow-ups, quotes. Sales sees and changes only its own; Accounts reads. ──
    if (p.startsWith("/api/owner/lead") || p.startsWith("/api/owner/quote")) {
      const area = p.startsWith("/api/owner/lead") ? "leads" : "quotes";
      if (!need(area)) return deny();
      const level = (PERMS[role] || {})[area];
      const mine = level === "own" ? who.username : null;
      const write = level === "full" || level === "own";
      if (method !== "GET" && !write) return deny();
      const ownsLead = (id) => {
        const l = office.lead(String(id || ""));
        if (!l) throw new Error("No such lead.");
        if (mine && l.owner !== mine) throw new Error("This lead belongs to someone else.");
        return l;
      };
      const ownsQuote = (id) => {
        const q = office.quote(String(id || ""));
        if (mine && q.owner !== mine) throw new Error("This quote belongs to someone else.");
        return q;
      };
      try {
        if (p === "/api/owner/leads" && method === "GET")
          return ok({
            leads: office.leads(mine),
            quotes: office.quotes(mine),
            products: office.products().filter((x) => !x.retired),
            people: office.people(),
            owner: (readOwner() || {}).username,
            ownerName: (readOwner() || {}).name || "Owner",
            stages: LEAD_STAGES,
            stageNames: STAGE_NAMES,
            states: STATES,
            homeState: office.settings().company.state || "36",
            canWrite: write,
            canAssign: role === "owner",
            capDiscount: role !== "owner",
            canMail: !!office.settings(true).smtp.host,
            me: who.username,
          });
        if (p === "/api/owner/leads" && method === "POST") {
          if (body.id) ownsLead(body.id);
          return ok({ lead: office.saveLead(who.username, body, { canAssign: role === "owner" }) });
        }
        if (p === "/api/owner/lead/log" && method === "POST") {
          ownsLead(body.id);
          return ok({ lead: office.logLead(who.username, String(body.id), body) });
        }
        if (p === "/api/owner/quotes" && method === "POST") {
          if (body.id) ownsQuote(body.id);
          ownsLead(body.leadId || (body.id && office.quote(String(body.id)).leadId));
          return ok({ quote: office.saveQuote(who.username, body, { capDiscount: role !== "owner", timeZone }) });
        }
        if (p === "/api/owner/quote/delete" && method === "POST") {
          ownsQuote(body.id);
          office.deleteQuote(who.username, String(body.id));
          return ok({ ok: true });
        }
        if (p === "/api/owner/quote/send" && method === "POST") {
          ownsQuote(body.id);
          return ok({ quote: office.sendQuote(who.username, String(body.id), timeZone) });
        }
        if (p === "/api/owner/quote/won" && method === "POST") {
          ownsQuote(body.id);
          return ok(office.winQuote(who.username, String(body.id), timeZone));
        }
        if (p === "/api/owner/quote/pdf" && method === "GET") {
          const q = ownsQuote(query.id);
          if (!q.no) return err(400, "Send the quote first: it gets its number then.");
          return ok({ file: q.no + ".pdf", pdf: invoicePdf({ ...q, kind: "quote" }, q.company).toString("base64") });
        }
        if (p === "/api/owner/quote/email" && method === "POST") {
          const q = ownsQuote(body.id);
          if (!q.no) return err(400, "Send the quote first: it gets its number then.");
          const to = emailList(body.to || q.billTo.email);
          if (!to.length) return err(400, "Add the school's email address to the lead first.");
          const { smtp, company } = office.settings(true);
          const c = q.company || company;
          const mail = quoteMail(q, c);
          const entry = { by: who.username, to, subject: mail.subject };
          const m = office.member(who.username);
          try {
            await sendMail(smtp, {
              from: smtp.from || smtp.user,
              fromName: smtp.fromName || company.name,
              to,
              cc: emailList([smtp.cc, m && m.email].filter(Boolean).join(",")),
              replyTo: (m && m.email) || smtp.replyTo || undefined,
              ...mail,
              attachments: [
                {
                  filename: q.no + ".pdf",
                  contentType: "application/pdf",
                  content: invoicePdf({ ...q, kind: "quote" }, c),
                },
              ],
            });
            office.logQuoteEmail(q.id, { ...entry, ok: true });
          } catch (e) {
            office.logQuoteEmail(q.id, { ...entry, ok: false, error: e.message });
            return err(502, e.message);
          }
          return ok({ quote: office.quote(q.id) });
        }
      } catch (e) {
        return err(400, e.message);
      }
      return err(404, "Not found.");
    }

    // ── team & roles (owner only) ──
    if (p.startsWith("/api/owner/team")) {
      if (!need("team", "full")) return deny();
      const ownerName = (readOwner() || {}).username;
      const linkOf = (code) =>
        `${domain ? "https://" + domain : "http://" + (headers.host || "localhost")}/owner/?invite=${code}`;
      try {
        if (p === "/api/owner/team" && method === "GET")
          return ok({
            owner: { username: ownerName, lastLogin: office.ownerLastLogin() },
            team: office.team(),
            log: office.log(40),
            areas: AREAS,
            perms: PERMS,
            roles: ROLE_NAMES,
          });
        if (p === "/api/owner/team" && method === "POST") {
          const r = office.addMember(who.username, body, ownerName);
          return ok({ member: r.member, link: linkOf(r.code) });
        }
        if (p === "/api/owner/team/update" && method === "POST") {
          const r = office.updateMember(who.username, body);
          if (r.end) endSessionsOf(r.member.username);
          return ok({ member: r.member });
        }
        if (p === "/api/owner/team/link" && method === "POST") {
          const code = office.newInvite(who.username, String(body.username || ""));
          endSessionsOf(String(body.username || ""));
          return ok({ link: linkOf(code) });
        }
      } catch (e) {
        return err(400, e.message);
      }
      return err(404, "Not found.");
    }
    if (p === "/api/owner/schools" && method === "GET")
      return ok({ schools: await ownerList(), domain, plans: PLANS, renewDays: RENEW_DAYS });
    if (p === "/api/owner/schools" && method === "POST") {
      const name = String(body.name || "").trim();
      if (!name) return err(400, "Give the school's name.");
      try {
        const r = cloudApi.addSchool(
          name,
          String(body.slug || "").trim() || undefined,
          body.hosting === "school" ? "school" : "online",
        );
        office.note(who.username, `added the school ${name}`);
        return ok(r);
      } catch (e) {
        return err(400, e.message);
      }
    }
    if (p === "/api/owner/school" && method === "POST") {
      const id = String(body.id || "");
      const s = reg.schools[id];
      if (!s) return err(404, "No such school.");
      // check everything first, so a refused change leaves the school as it was
      const pl = body.plan !== undefined ? String(body.plan || "") : undefined;
      if (pl && !PLANS.includes(pl)) return err(400, "Pick Lite, Standard, Premium or Trial.");
      const w = body.walls !== undefined ? Number(body.walls) : undefined;
      if (w !== undefined && (!Number.isInteger(w) || w < 0 || w > 500))
        return err(400, "Walls: a whole number from 0 to 500.");
      const dates = {};
      for (const k of ["validUntil", "startsOn"])
        if (body[k] !== undefined) {
          const v = String(body[k] || "");
          if (v && !YMD.test(v)) return err(400, "Give the date as YYYY-MM-DD.");
          dates[k] = v;
        }
      const st = dates.startsOn ?? s.startsOn,
        en = dates.validUntil ?? s.validUntil;
      if (st && en && st > en) return err(400, "The licence cannot end before it starts.");
      if (body.languages !== undefined && !Array.isArray(body.languages)) return err(400, "Unknown languages.");
      let billing;
      try {
        if (body.billing !== undefined) billing = office.checkBillTo(body.billing);
      } catch (e) {
        return err(400, e.message);
      }
      try {
        if (body.slug !== undefined) cloudApi.setSlug(id, String(body.slug || "").trim());
        if (body.hosting !== undefined) {
          cloudApi.setHosting(id, body.hosting);
        }
      } catch (e) {
        return err(400, e.message);
      }
      if (body.name !== undefined && String(body.name).trim()) s.name = String(body.name).trim().slice(0, 80);
      if (body.off !== undefined) {
        if (body.off) s.off = true;
        else delete s.off;
        open.delete(id);
      }
      if (body.languages !== undefined) {
        s.languages = LANGS.filter((l) => body.languages.includes(l));
      }
      // the AI question writer add-on (server/ai-writer.js): works where the cloud has an Anthropic key
      if (body.ai !== undefined) {
        if (body.ai) s.ai = true;
        else delete s.ai;
      }
      if (pl !== undefined) s.plan = pl;
      if (body.note !== undefined) s.note = String(body.note || "").slice(0, 300);
      if (w !== undefined) s.walls = w;
      if (billing) s.billing = billing;
      Object.assign(s, dates);
      writeReg();
      office.note(
        who.username,
        body.off !== undefined ? `turned ${s.name} ${body.off ? "off" : "on"}` : `changed the details of ${s.name}`,
      );
      return ok({ school: (await ownerList()).find((x) => x.id === id) });
    }
    // renew: N months on from the present end (or from today when it has ended or has none)
    if (p === "/api/owner/school/renew" && method === "POST") {
      const id = String(body.id || "");
      const s = reg.schools[id];
      if (!s) return err(404, "No such school.");
      const months = Number(body.months || 12);
      if (![1, 3, 6, 12, 24, 36].includes(months)) return err(400, "Renew for 1, 3, 6, 12, 24 or 36 months.");
      const t = today();
      const from = s.validUntil && s.validUntil >= t ? addDays(s.validUntil, 1) : t;
      const to = addDays(addMonths(from, months), -1);
      s.renewals = [
        { at: new Date(now()).toISOString(), by: who.username, from, to, months, walls: Number(s.walls) || 0 },
        ...(s.renewals || []),
      ].slice(0, 50);
      if (!s.startsOn) s.startsOn = from;
      s.validUntil = to;
      writeReg();
      office.note(who.username, `renewed ${s.name} for ${months} months, to ${to}`);
      return ok({ school: (await ownerList()).find((x) => x.id === id) });
    }
    if (p === "/api/owner/school/walls" && method === "POST") {
      const id = String(body.id || "");
      const s = reg.schools[id];
      if (!s) return err(404, "No such school.");
      const add = Number(body.add);
      const w = (Number(s.walls) || 0) + add;
      if (!Number.isInteger(add) || add === 0 || w < 0 || w > 500)
        return err(400, "Add 1 to 100 walls (or take some away).");
      s.walls = w;
      writeReg();
      office.note(
        who.username,
        `${add > 0 ? "added" : "took away"} ${Math.abs(add)} wall${Math.abs(add) === 1 ? "" : "s"} for ${s.name}: now ${w}`,
      );
      return ok({ school: (await ownerList()).find((x) => x.id === id) });
    }
    if (p === "/api/owner/school/setup" && method === "POST") {
      const id = String(body.id || "");
      if (!reg.schools[id]) return err(404, "No such school.");
      try {
        const link = await cloudApi.newSetupLink(id);
        office.note(who.username, `made a setup link for ${reg.schools[id].name}`);
        return ok({ id, link });
      } catch (e) {
        return err(400, e.message);
      }
    }
    if (p === "/api/owner/school/key" && method === "POST") {
      const id = String(body.id || "");
      if (!reg.schools[id]) return err(404, "No such school.");
      const key = crypto.randomBytes(24).toString("base64url");
      reg.schools[id].keyHash = sha256(key);
      writeReg();
      office.note(who.username, `made a new school key for ${reg.schools[id].name}`);
      return ok({ id, key });
    }
    return err(404, "Not found.");
  }

  const cloudApi = {
    domain: String(domain || "").toLowerCase(),
    /** Makes (or changes) the owner login of the console. */
    setOwner(username, password) {
      const u = String(username || "")
        .trim()
        .toLowerCase();
      if (!/^[a-z0-9._-]{3,32}$/.test(u)) throw new Error("Owner name: 3 to 32 letters, digits, dots or dashes.");
      if (String(password || "").length < 10) throw new Error("The owner password needs at least 10 characters.");
      fs.writeFileSync(ownerFile + ".tmp", JSON.stringify({ username: u, ...hashPassword(String(password)) }), {
        mode: 0o600,
      });
      fs.renameSync(ownerFile + ".tmp", ownerFile);
      ownerSessions.clear();
      return u;
    },
    /**
     * Adds a school. hosting "school" (its own computer) → { id, key, home } (the key is shown once;
     * only its hash is kept). hosting "online" (MagicTouch hosts it; needs a short name and the
     * domain) → { id, home, link, hosting }: link is the one-time setup link for the school admin.
     */
    addSchool(name, slug, hosting = "school") {
      if (slug) checkSlug(slug);
      if (hosting === "online" && !slug) throw new Error("Give the school a short name: it becomes its web address.");
      if (hosting === "online" && !domain) throw new Error("Online schools need the cloud's domain (MT_CLOUD_DOMAIN).");
      const id = crypto.randomBytes(8).toString("hex");
      const key = crypto.randomBytes(24).toString("base64url");
      reg.schools[id] = {
        name: String(name || "").slice(0, 80),
        keyHash: sha256(key),
        created: new Date(now()).toISOString(),
        ...(slug ? { slug } : {}),
        ...(hosting === "online" ? { hosting } : {}),
      };
      writeReg();
      if (hosting === "online") {
        const link = makeSetup(id);
        return { id, home: homeOf(id), link, hosting };
      }
      return { id, key, home: homeOf(id) };
    },
    /** A new one-time setup link for an online school whose admin login is not made yet. */
    async newSetupLink(id) {
      const s = reg.schools[id];
      if (!s) throw new Error("No such school.");
      if (hostingOf(id) !== "online") throw new Error("Setup links are for schools MagicTouch hosts online.");
      if (!homeOf(id)) throw new Error("Give the school a short name first.");
      if ((await hostedStore(id).countUsers()) > 0)
        throw new Error("This school's admin login is made already. The admin adds the other logins in School view.");
      return makeSetup(id);
    },
    /** An online school MagicTouch hosts: what its full school server needs, or null. */
    hosted(id) {
      const s = reg.schools[id];
      if (!s || s.off || hostingOf(id) !== "online") return null;
      return {
        store: hostedStore(id),
        // where this school's AI writer counts its drafts
        aiUsageFile: path.join(dir, "hosted", id, "ai-usage.json"),
        // the licence comes from the owner console: name, valid until, languages turned on
        licence: () => {
          const x = reg.schools[id] || {};
          return {
            school: x.name || "School",
            levels: "all",
            ...(x.validUntil ? { validUntil: x.validUntil } : {}),
            languages: x.languages || [],
            ...(x.plan ? { plan: x.plan } : {}),
            ...(x.walls ? { walls: Number(x.walls) } : {}),
            ...(x.ai ? { addons: ["ai-writer"] } : {}),
          };
        },
        activation: {
          pending: () => !!(reg.schools[id] && reg.schools[id].setupHash),
          check: (code) => {
            const h = reg.schools[id] && reg.schools[id].setupHash;
            if (!h || !/^[A-Za-z0-9_-]{20,80}$/.test(code)) return false;
            return crypto.timingSafeEqual(Buffer.from(sha256(code), "hex"), Buffer.from(h, "hex"));
          },
          used: () => {
            const x = reg.schools[id];
            if (!x) return;
            delete x.setupHash;
            x.activated = new Date(now()).toISOString();
            writeReg();
          },
        },
      };
    },
    /**
     * The daily payment reminders (cloud-index calls this every hour; it works once a day, from
     * 9 am in the school's time zone, and only when reminders are on and the mailbox is set).
     */
    async runReminders({ force = false } = {}) {
      const st = office.settings(true);
      if (!st.reminders.on || !st.smtp.host) return { sent: 0, failed: 0, skipped: "off" };
      const hour = Number(
        new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(new Date(now())),
      );
      if (!force && hour < 9) return { sent: 0, failed: 0, skipped: "early" };
      let sent = 0,
        failed = 0;
      for (const { inv, point, late } of office.remindersDue(timeZone))
        (await sendReminder(inv, point, late, "auto")) ? sent++ : failed++;
      return { sent, failed };
    },
    hostingOf,
    /** online: MagicTouch hosts the school here; school: it runs on the school's own computer. */
    setHosting(id, hosting) {
      const s = reg.schools[id];
      if (!s) throw new Error("No such school.");
      if (!HOSTINGS.includes(hosting)) throw new Error("Choose online or the school's own computer.");
      if (hosting === "online" && !homeOf(id)) throw new Error("An online school needs a short name first.");
      if (hosting === "online") s.hosting = "online";
      else delete s.hosting;
      writeReg();
      return homeOf(id);
    },
    /** Gives a school its short name (ms → ms.<domain>); "" takes it away. */
    setSlug(id, slug) {
      if (!reg.schools[id]) throw new Error("No such school.");
      if (slug) checkSlug(slug, id);
      if (slug) reg.schools[id].slug = slug;
      else delete reg.schools[id].slug;
      writeReg();
      return homeOf(id);
    },
    /** The school id a request's Host names (ms.magictouch.maqsusi.education → its id), or null. */
    schoolOfHost(host) {
      const slug = slugOfHost(host, domain);
      const id = slug && idOfSlug(slug);
      return id && !reg.schools[id].off ? id : null;
    },
    schools: () =>
      Object.entries(reg.schools).map(([id, s]) => ({
        id,
        name: s.name,
        slug: s.slug || null,
        home: homeOf(id),
        lastSync: s.lastSync || null,
        hosting: hostingOf(id),
      })),
    async handle({ method, path: p, headers = {}, body = {}, query = {}, ip = "?" }) {
      try {
        if (p === "/api/cloud/sync") {
          if (method !== "POST") return err(405, "Method not allowed.");
          const m = /^School\s+([a-z0-9]+):([A-Za-z0-9_-]+)$/.exec(headers.authorization || "");
          const s = m && reg.schools[m[1]];
          const good =
            s && !s.off && crypto.timingSafeEqual(Buffer.from(sha256(m[2]), "hex"), Buffer.from(s.keyHash, "hex"));
          if (!good) return err(401, "Unknown school or wrong school key.");
          return await syncSchool(m[1], body || {});
        }
        if (p.startsWith("/api/owner/")) return await ownerHandle({ method, p, headers, body, query, ip });
        const m = /^\/s\/([a-z0-9]+)(\/api\/.*)$/.exec(p);
        if (!m) return err(404, "Not found.");
        const s = school(m[1]);
        if (!s) return err(404, "No such school on MagicTouch.");
        if (!PHONE_API.test(m[2])) return err(404, "Not found.");
        return await s.api.handle({ method, path: m[2], headers, body, query, ip });
      } catch (e) {
        log.error && log.error("[cloud]", method, p, e);
        return err(500, "Something went wrong on the MagicTouch cloud. Try again.");
      }
    },
    reload() {
      reg = readReg();
    },
  };
  return cloudApi;
}
