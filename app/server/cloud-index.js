#!/usr/bin/env node
// The MagicTouch cloud copy's web server (student side, phase 6). Run by Maqsusi EduTech, not by
// schools. Serves MagicTutor and the parent page for every school that turned online features on,
// and the sync address their school servers call. See server/cloud.js.
//
//   node server/cloud-index.js                     → http://localhost:8095/
//   node server/cloud-index.js add-school "Name" [short]  → prints the school id and key (shown once)
//   node server/cloud-index.js short-name <id> <short>    → gives a school its own address (short.<domain>)
//   node server/cloud-index.js schools                    → lists the schools and when each last synced
//   node server/cloud-index.js set-owner <name>           → makes the owner console's login (/owner/)
//
// Settings: PORT=8095, HOST=0.0.0.0, MT_CLOUD_DIR=./cloud-data, MT_CLOUD_DOMAIN (such as
// magictouch.maqsusi.education: each school with a short name is then served at
// https://<short>.magictouch.maqsusi.education/tutor/ and /parent/ too; needs wildcard DNS and a
// wildcard certificate, or Caddy's on-demand certificates asking GET /tls-check?domain=…). Put it behind https (a reverse proxy with a certificate) before schools use it.
// MT_CLOUD_HOSTED=demo also lets demo.<domain> (served by the online demo school) get a certificate.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCloud } from "./cloud.js";
import { MIME, SECURITY_HEADERS } from "./index.js";
import { ONLINE, RESERVED_SLUGS } from "../public/shared/online.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(HERE, "..", "public");
// only what MagicTutor and the parent page load
// (and the owner console, /owner/, for Maqsusi EduTech)
const SERVED = /^\/(tutor|parent|owner|shared|curriculum|question-bank|vendor|assets\/sfx|assets\/voice)\//;

export function createCloudServer({ cloud, publicDir = PUBLIC }) {
  // MagicTouch's own addresses served by other programs on this machine (MT_CLOUD_HOSTED=demo:
  // demo.<domain> is the online demo school); only reserved short names, so no school can take one
  const hosted = String(process.env.MT_CLOUD_HOSTED || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => RESERVED_SLUGS.includes(h));
  const send = (res, status, headers, body) => {
    res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
    res.end(body);
  };
  function fileFor(urlPath) {
    let p;
    try {
      p = decodeURIComponent(urlPath);
    } catch {
      return null;
    }
    if (p.includes("\0")) return null;
    // /s/<school>/tutor/… and /s/<school>/parent/… are the same pages for every school
    const m = /^\/s\/[a-z0-9]+(\/(?:tutor|parent)\/.*)$/.exec(p);
    if (m) p = m[1];
    else if (/^\/s\/[a-z0-9]+\/?$/.test(p)) return { redirect: p.replace(/\/?$/, "/tutor/") };
    if (!SERVED.test(p)) return null;
    const full = path.resolve(publicDir, "." + path.posix.normalize(p));
    if (!full.startsWith(publicDir + path.sep)) return null;
    let f = full;
    try {
      if (fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
    } catch {
      return null;
    }
    return fs.existsSync(f) ? { file: f } : null;
  }
  const readJson = (req, limit) =>
    new Promise((resolve) => {
      let size = 0;
      const chunks = [];
      req.on("data", (c) => {
        size += c.length;
        if (size > limit) {
          req.destroy();
          resolve(null);
        } else chunks.push(c);
      });
      req.on("end", () => {
        try {
          resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
        } catch {
          resolve({});
        }
      });
      req.on("error", () => resolve(null));
    });

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://cloud.local");
    // Caddy's on-demand certificates ask here before getting one for a school's address, so only the
    // main address and schools that exist get certificates (only asked from this machine)
    if (url.pathname === "/tls-check") {
      const local = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || "");
      const d = String(url.searchParams.get("domain") || "").toLowerCase();
      const okHost =
        local &&
        cloud.domain &&
        (d === cloud.domain || !!cloud.schoolOfHost(d) || hosted.some((h) => d === `${h}.${cloud.domain}`));
      return send(res, okHost ? 200 : 404, { "Content-Type": "text/plain" }, okHost ? "ok" : "no");
    }
    // ms.magictouch.maqsusi.education/… is the same as /s/<that school's id>/…
    const own = cloud.schoolOfHost && cloud.schoolOfHost(req.headers.host);
    if (own && url.pathname !== "/api/cloud/sync" && !url.pathname.startsWith("/s/")) {
      if (url.pathname === "/") return send(res, 302, { Location: "/tutor/" }, "");
      if (/^\/(tutor|parent|api)(\/|$)/.test(url.pathname)) url.pathname = `/s/${own}${url.pathname}`;
    }
    // the main address opens the owner console; a school's own address never serves it
    if (!own && url.pathname === "/") return send(res, 302, { Location: "/owner/" }, "");
    if (own && (url.pathname.startsWith("/owner/") || url.pathname.startsWith("/api/owner/")))
      return send(res, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
    if (url.pathname.startsWith("/api/") || /^\/s\/[a-z0-9]+\/api\//.test(url.pathname)) {
      const limit = url.pathname === "/api/cloud/sync" ? ONLINE.snapshotMax : 16 * 1024;
      const body = req.method === "POST" ? await readJson(req, limit) : {};
      if (body === null)
        return send(res, 413, { "Content-Type": "application/json" }, '{"error":"Request too large."}');
      const out = await cloud.handle({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body,
        ip: req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress || "?",
      });
      return send(
        res,
        out.status,
        { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        JSON.stringify(out.body),
      );
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { "Content-Type": "text/plain" }, "");
    const f = fileFor(url.pathname);
    if (f && f.redirect) return send(res, 302, { Location: f.redirect }, "");
    if (!f) return send(res, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
    const ext = path.extname(f.file).toLowerCase();
    const stat = fs.statSync(f.file);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": [".html", ".js", ".css", ".json"].includes(ext) ? "no-cache" : "public, max-age=604800",
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(f.file).pipe(res);
  });
}

async function main() {
  const dir = path.resolve(process.env.MT_CLOUD_DIR || path.join(HERE, "..", "cloud-data"));
  const cloud = createCloud({ dir, domain: process.env.MT_CLOUD_DOMAIN || "" });
  const [cmd, arg, arg2] = process.argv.slice(2);
  try {
    if (cmd === "add-school") {
      const { id, key, home } = cloud.addSchool(arg || "School", arg2);
      console.log(
        `School added: ${arg || "School"}\n  School id:  ${id}\n  School key: ${key}\n` +
          (home ? `  Address:    ${home}/tutor/ and ${home}/parent/\n` : "") +
          "Type both into the school's School view → Online. The key is shown only now.",
      );
      return;
    }
    if (cmd === "short-name") {
      const home = cloud.setSlug(arg, arg2 || "");
      console.log(home ? `Done: ${home}/tutor/ and ${home}/parent/` : "Done. Set MT_CLOUD_DOMAIN to use it.");
      return;
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
    return;
  }
  if (cmd === "set-owner") {
    // the owner console's login: the password from MT_OWNER_PASSWORD, or typed in
    const finish = (pw) => {
      try {
        console.log(`Owner login saved: ${cloud.setOwner(arg, pw)}. Sign in at /owner/.`);
      } catch (e) {
        console.error(e.message);
        process.exitCode = 1;
      }
    };
    if (process.env.MT_OWNER_PASSWORD) return finish(process.env.MT_OWNER_PASSWORD);
    // typed at a terminal: asked twice, nothing shown on screen; piped in: the first line
    const ask = async (q) => {
      if (!process.stdin.isTTY) {
        let all = "";
        for await (const c of process.stdin) all += c;
        return all.split(/\r?\n/)[0];
      }
      process.stdout.write(q);
      process.stdin.setRawMode(true);
      process.stdin.setEncoding("utf8");
      process.stdin.resume();
      let pw = "";
      return new Promise((resolve) => {
        const on = (c) => {
          for (const ch of c) {
            if (ch === "\r" || ch === "\n") {
              process.stdin.off("data", on);
              process.stdin.setRawMode(false);
              process.stdin.pause();
              process.stdout.write("\n");
              return resolve(pw);
            }
            if (ch === "\u0003") process.exit(130);
            if (ch === "\u007f" || ch === "\b") pw = pw.slice(0, -1);
            else pw += ch;
          }
        };
        process.stdin.on("data", on);
      });
    };
    const pw = await ask("Owner password (10 or more characters, not shown): ");
    if (process.stdin.isTTY && (await ask("Type it again: ")) !== pw) {
      console.error("The two passwords are not the same. Nothing was saved.");
      process.exitCode = 1;
      return;
    }
    return finish(pw);
  }
  if (cmd === "schools") {
    for (const s of cloud.schools())
      console.log(`${s.id}  ${s.name}  ${s.home || "(no short name)"}  last sync: ${s.lastSync || "never"}`);
    return;
  }
  const port = +(process.env.PORT || 8095);
  createCloudServer({ cloud }).listen(port, process.env.HOST || "0.0.0.0", () =>
    console.log(`MagicTouch cloud copy is running on port ${port}. Data in ${dir}`),
  );
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
