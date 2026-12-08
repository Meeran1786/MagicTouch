// The school server's side of online features (student side, phase 6). Rules are in
// public/shared/online.js. When a school login turns online features on (School view → Online), this
// keeps the MagicTouch cloud copy in step every 2 minutes: it sends the student side's snapshot when
// it changed, and adds what happened at home (practice results, parents' answers). With online
// features off, or no internet, nothing leaves the school and everything works as before.
import crypto from "node:crypto";
import { ONLINE, onlineProblems, cleanUrl, homeAddress } from "../public/shared/online.js";
import { TUTOR } from "../public/shared/tutor.js";
import { mayKeepData, ROSTER } from "../public/shared/roster.js";
import { mondayOf, shiftWeek } from "../public/shared/schedule.js";
import { chapterExists } from "./curriculum-index.js";
import { eraseChildData, CONSENT_LOG_KEEP, NO_NOTE } from "./roster-api.js";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const DAY = 24 * 60 * 60 * 1000;

/**
 * Adds what happened on the other side. home = true on the school (results are taken once, by id);
 * false on the cloud copy, which puts its own home results back over a new snapshot.
 * → the number of items that changed something.
 */
export async function applyItems(store, items, { at, home }) {
  let n = 0;
  for (const it of Array.isArray(items) ? items : []) {
    const st = it && (await store.getStudent(String(it.student || "")));
    if (!st) continue;
    if (it.kind === "practice") {
      const [pack, chapter] = splitKey(String(it.key || ""));
      const r = it.rec;
      if (!mayKeepData(st) || !pack || !chapterExists(pack, chapter) || !r || !r.id || r.where !== "home") continue;
      const rec = {
        id: String(r.id).slice(0, 24),
        day: String(r.day).slice(0, 10),
        score: +r.score || 0,
        total: +r.total || 0,
        hard: +r.hard || 0,
        hardTotal: +r.hardTotal || 0,
        hints: +r.hints || 0,
        seconds: +r.seconds || 0,
        where: "home",
      };
      if (home) {
        if (await store.addHomeWork(st.id, it.key, rec, TUTOR.keep, ONLINE.seenKeep)) n++;
      } else {
        const list = (await store.getStudentWork(st.id, it.key))[""] || [];
        if (!list.some((x) => x.id === rec.id)) {
          await store.addStudentWork(st.id, it.key, rec, TUTOR.keep);
          n++;
        }
      }
    } else if (it.kind === "consent") {
      const c = it.consent || {};
      if (!["given", "refused", "withdrawn"].includes(c.status) || c.method !== "parent-link") continue;
      if (!c.at || c.at <= ((st.consent && st.consent.at) || "")) continue;
      const rec = {
        status: c.status,
        by: String(c.by || "").slice(0, ROSTER.parentNameMax),
        relation: String(c.relation || ""),
        method: "parent-link",
        note: "",
        at: String(c.at),
        recordedBy: "parent page",
      };
      const consentLog = [...(st.consentLog || []), rec].slice(-CONSENT_LOG_KEEP);
      await store.putRoster(
        "student",
        { ...st, consent: rec, consentLog, updated: at, ...(rec.status === "given" ? {} : NO_NOTE) },
        ROSTER.logKeep,
      );
      if (rec.status !== "given") await eraseChildData(store, st, at);
      n++;
    }
  }
  return n;
}
function splitKey(k) {
  const i = k.lastIndexOf(".");
  return i > 0 ? [k.slice(0, i), k.slice(i + 1)] : [null, null];
}

/** The student side's snapshot for the cloud copy, and its hash. */
export async function makeSnapshot(store, today) {
  const week = mondayOf(today);
  const from = new Date(Date.parse(today + "T00:00:00Z") - 6 * DAY).toISOString().slice(0, 10);
  const snapshot = await store.exportSnapshot([week, shiftWeek(week, 1)], from);
  return { snapshot, hash: sha256(JSON.stringify(snapshot)) };
}

export function createSync({ store, now = () => Date.now(), dayKey, log = console, fetchImpl = globalThis.fetch }) {
  const status = { lastTry: null, lastOk: null, error: "", sent: 0, received: 0 };
  let lastHash = null;
  let running = null;
  let timer = null;

  async function settings() {
    return ((await store.getSettings()) || {}).online || { on: false };
  }

  async function post(o, body) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ONLINE.timeoutMs);
    try {
      const r = await fetchImpl(cleanUrl(o.url) + "/api/cloud/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `School ${o.school}:${o.key}` },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(out.error || `The cloud copy answered ${r.status}.`);
      return out;
    } finally {
      clearTimeout(t);
    }
  }

  async function once() {
    const o = await settings();
    if (!o.on || !o.key) return { skipped: true };
    status.lastTry = new Date(now()).toISOString();
    try {
      const { snapshot, hash } = await makeSnapshot(store, dayKey(now()));
      let out = await post(o, hash === lastHash ? { hash } : { hash, snapshot });
      if (out.need) out = await post(o, { hash, snapshot });
      if (hash !== lastHash) status.sent++;
      lastHash = hash;
      const n = await applyItems(store, out.items, { at: new Date(now()).toISOString(), home: true });
      // the school's own address on the cloud copy (https://ms.magictouch.maqsusi.education), when it has one
      const home = typeof out.home === "string" ? out.home : "";
      if (home !== (o.home || "")) {
        const st = (await store.getSettings()) || {};
        if (st.online) await store.setSettings({ ...st, online: { ...st.online, home } });
      }
      // the languages MagicTouch (the owner console) turned on for this school
      if (Array.isArray(out.languages)) {
        const st = (await store.getSettings()) || {};
        const next = out.languages.filter((l) => ["hi-IN", "te-IN", "ur-IN"].includes(l));
        if (JSON.stringify(next) !== JSON.stringify(st.ownerLanguages || []))
          await store.setSettings({ ...st, ownerLanguages: next });
      }
      status.received += n;
      status.lastOk = new Date(now()).toISOString();
      status.error = "";
      return { ok: true, applied: n };
    } catch (e) {
      status.error = e.name === "AbortError" ? "The cloud copy did not answer in time." : e.message;
      lastHash = null; // send the whole snapshot next time
      log.error && log.error("[sync]", status.error);
      return { ok: false, error: status.error };
    }
  }

  return {
    /** One sync now (several calls at once share one run). */
    run() {
      if (!running) running = once().finally(() => (running = null));
      return running;
    },
    start() {
      if (timer) return;
      setTimeout(() => this.run(), ONLINE.firstAfterMs).unref?.();
      timer = setInterval(() => this.run(), ONLINE.everyMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
    status: () => ({ ...status }),
    forget() {
      lastHash = null;
    },
  };
}

// School view → Online: GET shows the settings (never the key) and how the sync is going; POST changes
// them; POST /now syncs at once.
export function onlineRoutes({ store, ok, err, sync, isSchool }) {
  const view = async () => {
    const o = ((await store.getSettings()) || {}).online || { on: false };
    return {
      on: !!o.on,
      url: o.url || "",
      school: o.school || "",
      keySet: !!o.key,
      home: homeAddress(o),
      status: sync ? sync.status() : null,
      available: !!sync,
    };
  };
  return {
    "GET /api/school/online": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      if (!isSchool(user)) return err(403, "Online features need a school login.");
      return ok(await view());
    },
    // POST { on, url, school, key? }
    "POST /api/school/online": async ({ user, body }) => {
      if (!user) return err(401, "Not logged in.");
      if (!isSchool(user)) return err(403, "Only a school login can turn online features on or off.");
      const st = { ...((await store.getSettings()) || {}) };
      const old = st.online || {};
      if (body.on === false) st.online = { ...old, on: false };
      else {
        const next = { url: cleanUrl(body.url), school: String(body.school || "").trim(), key: body.key || undefined };
        const problems = onlineProblems(next);
        if (problems.length) return err(400, problems.join("; "));
        const key = next.key || old.key;
        if (!key) return err(400, "type the school key from MagicTouch");
        st.online = { on: !!body.on, url: next.url, school: next.school, key };
      }
      await store.setSettings(st);
      if (sync) {
        sync.forget();
        if (st.online.on) await sync.run();
      }
      return ok(await view());
    },
    "POST /api/school/online/now": async ({ user }) => {
      if (!user) return err(401, "Not logged in.");
      if (!isSchool(user)) return err(403, "Online features need a school login.");
      if (!sync) return err(400, "This server does not sync.");
      await sync.run();
      return ok(await view());
    },
  };
}
