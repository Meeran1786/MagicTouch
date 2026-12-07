// Online features (student side, phase 6): the school server works offline and, when the school turns
// online features on, keeps a MagicTouch cloud copy (run by Maqsusi EduTech) in step with it, so
// students practise at home and parents open their page from anywhere. Pure functions, shared by the
// school server (server/sync.js), the cloud copy (server/cloud.js), the School view and the tests.
//
// How the sync works: every few minutes the school sends a snapshot of the student side (only when
// it changed). The cloud copy takes it as it is, and answers with what happened at home since: new
// practice results (each has its own id) and parents' answers given on the parent page. The school
// adds those, so its next snapshot has them, and the cloud stops sending them. Nothing is lost when
// either side is offline for a while; both just catch up.

export const ONLINE = {
  everyMs: 2 * 60 * 1000,
  firstAfterMs: 10 * 1000,
  timeoutMs: 30 * 1000,
  seenKeep: 5000, // ids of home results the school has taken, so a trimmed one never comes back
  snapshotMax: 24 * 1024 * 1024,
};
export const SCHOOL_ID_RE = /^[a-z0-9]{8,32}$/;
export const SCHOOL_KEY_RE = /^[A-Za-z0-9_-]{24,80}$/;

/** Problems with the online settings a school login types (empty = fine). */
export function onlineProblems(o) {
  if (!o || typeof o !== "object") return ["send the settings"];
  const p = [];
  let u = null;
  try {
    u = new URL(String(o.url || ""));
  } catch {
    u = null;
  }
  const local = u && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
  if (!u || !(u.protocol === "https:" || (local && u.protocol === "http:")) || u.pathname.length > 1 || u.search)
    p.push("type the cloud address, such as https://cloud.example.in");
  if (!SCHOOL_ID_RE.test(String(o.school || ""))) p.push("type the school id from MagicTouch");
  if (o.key !== undefined && !SCHOOL_KEY_RE.test(String(o.key))) p.push("type the school key from MagicTouch");
  return p;
}
export const cleanUrl = (u) => String(u || "").replace(/\/+$/, "");

// A school's own web address on the cloud copy: <slug>.<cloud domain>, such as
// ms.magictouch.maqsusi.education. Lower-case letters, digits and dashes; a few names are kept back.
export const SLUG_RE = /^[a-z][a-z0-9-]{0,28}[a-z0-9]$/;
export const RESERVED_SLUGS = ["www", "api", "app", "admin", "cloud", "mail", "static", "status", "help", "demo"];
export const slugProblem = (s) =>
  !SLUG_RE.test(String(s || ""))
    ? "use 2 to 30 lower-case letters, digits or dashes, starting with a letter"
    : RESERVED_SLUGS.includes(s)
      ? `"${s}" is kept for MagicTouch itself`
      : "";
/** The school id that a request's Host header names on the cloud copy, or null. */
export function slugOfHost(host, domain) {
  const h = String(host || "")
    .toLowerCase()
    .replace(/:\d+$/, "");
  const d = String(domain || "").toLowerCase();
  if (!d || !h.endsWith("." + d)) return null;
  const slug = h.slice(0, -d.length - 1);
  return SLUG_RE.test(slug) ? slug : null;
}

/** The home addresses students and parents use: { tutor, parent } (null when online is off). */
export function homeAddress(o) {
  if (!o || !o.on || !o.url || !SCHOOL_ID_RE.test(String(o.school || ""))) return null;
  // the cloud copy tells the school its own address (https://ms.magictouch.maqsusi.education) once it has one
  const own = /^https:\/\/[a-z0-9.-]+$/.test(String(o.home || "")) ? o.home : "";
  const base = own || `${cleanUrl(o.url)}/s/${o.school}`;
  return { tutor: base + "/tutor/", parent: base + "/parent/" };
}

/** What the cloud copy needs to remember of a snapshot: result ids and when each consent was given. */
export function snapshotIndex(snap) {
  const work = [];
  for (const list of Object.values(snap.studentWork || {}))
    for (const results of Object.values(list)) for (const r of results) if (r.id) work.push(r.id);
  const consent = {};
  for (const [id, st] of Object.entries((snap.roster && snap.roster.students) || {}))
    consent[id] = (st.consent && st.consent.at) || "";
  return { work, consent };
}

/**
 * What happened on the cloud copy that the school's last snapshot does not have yet:
 * [{ kind: "practice", student, key, rec }] and [{ kind: "consent", student, consent }].
 * parts: { students, studentWork } of the cloud copy; index: snapshotIndex() of the last snapshot.
 */
export function homeItems(parts, index) {
  const known = new Set(index.work || []);
  const out = [];
  for (const [student, all] of Object.entries(parts.studentWork || {}))
    for (const [key, list] of Object.entries(all))
      for (const rec of list)
        if (rec.where === "home" && rec.id && !known.has(rec.id)) out.push({ kind: "practice", student, key, rec });
  for (const [student, st] of Object.entries(parts.students || {})) {
    const c = st.consent;
    if (c && c.method === "parent-link" && c.at && c.at > ((index.consent || {})[student] || ""))
      out.push({ kind: "consent", student, consent: c });
  }
  return out;
}
