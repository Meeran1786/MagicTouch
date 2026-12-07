// The MagicTouch cloud copy (student side, phase 6), run by Maqsusi EduTech for schools that turn
// online features on. It holds one copy per school of what home practice and the parent page need,
// sent by the school server (server/sync.js), and serves only the student and parent sign-ins:
//
//   https://<cloud>/s/<school id>/tutor/    MagicTutor at home
//   https://<cloud>/s/<school id>/parent/   the parent page from anywhere
//   POST /api/cloud/sync                    the school server ("Authorization: School <id>:<key>")
//
// Wall logins, the School view, papers and everything else stay on the school server only.
// Each school's copy is a file store of its own (cloud dir/schools/<id>/store.json).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createApi } from "./api.js";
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
        licence: () => ({ school: reg.schools[id].name }),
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
    return ok({ items, at: reg.schools[id].lastSync, home: homeOf(id) });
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

  return {
    domain: String(domain || "").toLowerCase(),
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
}
