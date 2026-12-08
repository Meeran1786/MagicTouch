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
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createApi, hashPassword, verifyPassword, dayKey } from "./api.js";
import { createFileStore } from "./store-file.js";
import { applyItems } from "./sync.js";
import { SCHOOL_ID_RE, homeItems, snapshotIndex, slugProblem, slugOfHost } from "../public/shared/online.js";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
// what a phone may call on the cloud copy
const PHONE_API = /^\/api\/((student|parent)\/|branding$)/;

// domain: with "magictouch.maqsusi.education", a school with the short name "ms" is also served at
// https://ms.magictouch.maqsusi.education/tutor/ and /parent/ (wildcard DNS and certificate).
export function createCloud({ dir, domain = "", now = () => Date.now(), log = console, timeZone = "Asia/Kolkata" }) {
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
  const ownerSessions = new Map(); // token hash → expiry
  const ownerFails = new Map(); // ip → { n, until }
  const LANGS = ["hi-IN", "te-IN", "ur-IN"];
  const ownerOk = (headers) => {
    const m = /^Bearer\s+([A-Za-z0-9_-]+)$/.exec(headers.authorization || "");
    if (!m) return false;
    const h = sha256(m[1]);
    const exp = ownerSessions.get(h);
    if (!exp || exp < now()) {
      ownerSessions.delete(h);
      return false;
    }
    return true;
  };
  async function schoolFacts(id) {
    const s = school(id);
    if (!s) return { students: 0, sections: 0, minutes7: 0, activeDays7: 0 };
    const roster = await s.store.getRoster();
    const to = dayKey(now(), timeZone);
    const from = dayKey(now() - 6 * 24 * 60 * 60 * 1000, timeZone);
    const use = await s.store.getUsage(from, to);
    const days = new Set(use.filter((u) => u.seconds > 0).map((u) => u.day));
    return {
      students: roster.students.length,
      sections: roster.sections.length,
      minutes7: Math.round(use.reduce((a, u) => a + (u.seconds || 0), 0) / 60),
      activeDays7: days.size,
    };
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
        validUntil: s.validUntil || "",
        note: s.note || "",
        ...(s.off ? { students: 0, sections: 0, minutes7: 0, activeDays7: 0 } : await schoolFacts(id)),
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  async function ownerHandle({ method, p, headers, body, ip }) {
    if (p === "/api/owner/login" && method === "POST") {
      const o = readOwner();
      if (!o) return err(503, "No owner login yet. On the server run: node server/cloud-index.js set-owner <name>");
      const f = ownerFails.get(ip);
      if (f && f.until > now()) return err(429, "Too many wrong tries. Wait 15 minutes.");
      const good =
        String(body.username || "").toLowerCase() === o.username &&
        verifyPassword(String(body.password || ""), o.salt, o.hash);
      if (!good) {
        const n = ((f && f.n) || 0) + 1;
        ownerFails.set(ip, { n, until: n >= 8 ? now() + 15 * 60 * 1000 : 0 });
        return err(401, "Wrong owner name or password.");
      }
      ownerFails.delete(ip);
      const token = crypto.randomBytes(32).toString("base64url");
      ownerSessions.set(sha256(token), now() + OWNER_SESSION_MS);
      return ok({ token, username: o.username });
    }
    if (!ownerOk(headers)) return err(401, "Sign in as the owner.");
    if (p === "/api/owner/logout" && method === "POST") {
      const m = /^Bearer\s+(\S+)$/.exec(headers.authorization || "");
      if (m) ownerSessions.delete(sha256(m[1]));
      return ok({ ok: true });
    }
    if (p === "/api/owner/password" && method === "POST") {
      const o = readOwner();
      if (!o || !verifyPassword(String(body.old || ""), o.salt, o.hash))
        return err(403, "The present password is wrong.");
      try {
        cloudApi.setOwner(o.username, String(body.password || ""));
      } catch (e) {
        return err(400, e.message);
      }
      // every other session ends; this one is signed in again
      const token = crypto.randomBytes(32).toString("base64url");
      ownerSessions.set(sha256(token), now() + OWNER_SESSION_MS);
      return ok({ token });
    }
    if (p === "/api/owner/me") return ok({ username: (readOwner() || {}).username || "owner" });
    if (p === "/api/owner/schools" && method === "GET") return ok({ schools: await ownerList(), domain });
    if (p === "/api/owner/schools" && method === "POST") {
      const name = String(body.name || "").trim();
      if (!name) return err(400, "Give the school's name.");
      try {
        const r = cloudApi.addSchool(name, String(body.slug || "").trim() || undefined);
        return ok(r);
      } catch (e) {
        return err(400, e.message);
      }
    }
    if (p === "/api/owner/school" && method === "POST") {
      const id = String(body.id || "");
      const s = reg.schools[id];
      if (!s) return err(404, "No such school.");
      try {
        if (body.slug !== undefined) cloudApi.setSlug(id, String(body.slug || "").trim());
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
        if (!Array.isArray(body.languages)) return err(400, "Unknown languages.");
        s.languages = LANGS.filter((l) => body.languages.includes(l));
      }
      for (const k of ["plan", "note"])
        if (body[k] !== undefined) s[k] = String(body[k] || "").slice(0, k === "note" ? 300 : 40);
      if (body.validUntil !== undefined) {
        const v = String(body.validUntil || "");
        if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return err(400, "Give the date as YYYY-MM-DD.");
        s.validUntil = v;
      }
      writeReg();
      return ok({ school: (await ownerList()).find((x) => x.id === id) });
    }
    if (p === "/api/owner/school/key" && method === "POST") {
      const id = String(body.id || "");
      if (!reg.schools[id]) return err(404, "No such school.");
      const key = crypto.randomBytes(24).toString("base64url");
      reg.schools[id].keyHash = sha256(key);
      writeReg();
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
    /** Adds a school: → { id, key } (the key is shown once; only its hash is kept). */
    addSchool(name, slug) {
      if (slug) checkSlug(slug);
      const id = crypto.randomBytes(8).toString("hex");
      const key = crypto.randomBytes(24).toString("base64url");
      reg.schools[id] = {
        name: String(name || "").slice(0, 80),
        keyHash: sha256(key),
        created: new Date(now()).toISOString(),
        ...(slug ? { slug } : {}),
      };
      writeReg();
      return { id, key, home: homeOf(id) };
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
        if (p.startsWith("/api/owner/")) return await ownerHandle({ method, p, headers, body, ip });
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
