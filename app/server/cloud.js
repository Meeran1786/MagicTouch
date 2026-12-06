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
import { SCHOOL_ID_RE, homeItems, snapshotIndex } from "../public/shared/online.js";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
// what a phone may call on the cloud copy
const PHONE_API = /^\/api\/(student|parent)\//;

export function createCloud({ dir, now = () => Date.now(), log = console, timeZone = "Asia/Kolkata" }) {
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
    return ok({ items, at: reg.schools[id].lastSync });
  }

  return {
    /** Adds a school: → { id, key } (the key is shown once; only its hash is kept). */
    addSchool(name) {
      const id = crypto.randomBytes(8).toString("hex");
      const key = crypto.randomBytes(24).toString("base64url");
      reg.schools[id] = {
        name: String(name || "").slice(0, 80),
        keyHash: sha256(key),
        created: new Date(now()).toISOString(),
      };
      writeReg();
      return { id, key };
    },
    schools: () => Object.entries(reg.schools).map(([id, s]) => ({ id, name: s.name, lastSync: s.lastSync || null })),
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
