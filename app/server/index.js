#!/usr/bin/env node
// MagicTouch wall server. Runs on the classroom PC, no internet needed.
//
//   node server/index.js            → http://localhost:8090/
//
// Serves the wall app (public/: launcher, engine, activities) and the small API
// in api.js. Phones on the same Wi-Fi open the LAN address
// it prints to use the remote.
//
// Settings (environment variables):
//   PORT=8090            port to listen on
//   HOST=0.0.0.0         0.0.0.0 lets phones on the Wi-Fi reach it; 127.0.0.1 = this PC only
//   MT_DATA_DIR=./data   where the wall logins are kept (store.json)
//   MT_SIGNUP=first      first = only the first wall account can be created from the
//                        login screen; always = anyone can; never = nobody can
//   MT_LICENCE=...       the school's licence file (default: data/licence.json)
//   HTTPS_PORT=8443      a second, secure (https) address for phones: a phone browser opens the
//                        camera only on https, which MagicBook AR (/magicbook/) needs. The wall makes
//                        its own certificate in data/https/ with openssl the first time (the phone
//                        warns once, "Advanced → Proceed"). HTTPS_PORT=0 turns it off.
//   ANTHROPIC_API_KEY=…  turns on the AI question writer (a paid add-on, server/ai-writer.js) for a
//                        school whose licence has "addons": ["ai-writer"]. Best kept in a .env file in the
//                        data folder (MT_DATA_DIR/.env, which upgrades keep), or app/.env.
import http from "node:http";
import https from "node:https";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApi, DEMO_LICENCE, LIMITS, USAGE, dayKey } from "./api.js";
import { createFileStore } from "./store-file.js";
import { createSync } from "./sync.js";
import { createAiWriter, readEnvFiles } from "./ai-writer.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(HERE, "..");

export const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".wasm": "application/wasm",
  ".data": "application/octet-stream",
  ".task": "application/octet-stream",
  ".tflite": "application/octet-stream",
  ".binarypb": "application/octet-stream",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
  "Cross-Origin-Resource-Policy": "same-origin",
};

// The school's licence: data/licence.json (or MT_LICENCE). Read on each request, so a new
// licence file takes effect without a restart. No file = demo licence with every class.
export function licenceLoader(file) {
  return () => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") console.error("[licence] could not read", file, e.message);
      return DEMO_LICENCE;
    }
  };
}

export function createServer({
  store,
  publicDir = path.join(APP_DIR, "public"),
  signup = "first",
  licence = DEMO_LICENCE,
  log = console,
  sync = null,
  ai = null,
  about = null,
  activation = null, // a school MagicTouch hosts online: its setup link (server/cloud.js)
  behindProxy = false, // the client's address comes from X-Forwarded-For (the cloud's reverse proxy)
  // The classroom wall's pages (the activities, the IR pen set-up) open only for a signed-in login.
  // On by default for a school MagicTouch hosts online (behind the cloud's proxy); MT_LOCK_WALL=1
  // turns it on for a school's own computer too.
  lockWall = behindProxy,
} = {}) {
  const api = createApi({
    ai,
    about,
    activation,
    store,
    allowSignup: signup,
    licence,
    timeZone: process.env.MT_TZ || "Asia/Kolkata",
    log,
    sync,
  });
  const mounts = [["/", publicDir]];

  function resolveFile(urlPath) {
    let p;
    try {
      p = decodeURIComponent(urlPath);
    } catch {
      return null;
    }
    if (p.includes("\0")) return null;
    for (const [prefix, dir] of mounts) {
      if (!p.startsWith(prefix)) continue;
      const rel = p.slice(prefix.length);
      const full = path.resolve(dir, "." + path.posix.normalize("/" + rel));
      if (full !== dir && !full.startsWith(dir + path.sep)) return null; // path traversal
      let f = full;
      try {
        if (fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
      } catch {
        return null;
      }
      return fs.existsSync(f) ? f : null;
    }
    return null;
  }

  // The wall's pages are plain files that the browser opens itself, with no Authorization header,
  // so a login also gets an HttpOnly cookie with the same session token, and the server checks it
  // before it sends one of those pages.
  const COOKIE = "mt_session";
  const LOCKED = /^\/(engine|calibrate|vr)\//;
  const cookieOf = (req) => {
    const m = new RegExp("(?:^|;\\s*)" + COOKIE + "=([a-f0-9]{64})").exec(req.headers.cookie || "");
    return m ? m[1] : null;
  };
  const cookieFor = (req, token) => {
    const secure = behindProxy || req.socket.encrypted ? "; Secure" : "";
    return token
      ? `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${LIMITS.sessionDays * 86400}${secure}`
      : `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  };
  // the cookie to set after an API call: a new login, a sign-out, or a signed-in page that has no cookie yet
  async function sessionCookie(req, path, out) {
    if (path === "/api/auth/logout") return cookieFor(req, null);
    if (out.status !== 200) return null;
    const fresh = out.body && typeof out.body.token === "string" && /^[a-f0-9]{64}$/i.test(out.body.token);
    if (fresh) return cookieFor(req, out.body.token.toLowerCase());
    const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.authorization || "");
    if (!m || cookieOf(req) === m[1].toLowerCase()) return null;
    return (await api.userOfToken(m[1])) ? cookieFor(req, m[1].toLowerCase()) : null;
  }

  function send(res, status, headers, body) {
    res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
    res.end(body);
  }

  // Small JSON bodies only; the school's team settings may carry two or three small mascot pictures.
  const bodyLimit = (p) =>
    p === "/api/school/settings"
      ? 640 * 1024
      : p === "/api/my-questions" || p === "/api/roster/students"
        ? 96 * 1024
        : 16 * 1024;
  async function readJson(req, limit) {
    return new Promise((resolve) => {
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
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://wall.local");
    if (url.pathname.startsWith("/api/")) {
      const body = req.method === "POST" ? await readJson(req, bodyLimit(url.pathname)) : {};
      if (body === null)
        return send(res, 413, { "Content-Type": "application/json" }, JSON.stringify({ error: "Request too large." }));
      const out = await api.handle({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body,
        ip:
          (behindProxy &&
            String(req.headers["x-forwarded-for"] || "")
              .split(",")[0]
              .trim()) ||
          req.socket.remoteAddress ||
          "?",
      });
      const cookie = await sessionCookie(req, url.pathname, out);
      return send(
        res,
        out.status,
        {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          ...(cookie ? { "Set-Cookie": cookie } : {}),
        },
        JSON.stringify(out.body),
      );
    }
    if (req.method !== "GET" && req.method !== "HEAD")
      return send(res, 405, { "Content-Type": "text/plain" }, "Method not allowed");
    // Old engine address (before the engine moved into the wall app).
    if (url.pathname === "/engine/poc/" || url.pathname === "/engine/poc/index.html") {
      return send(res, 301, { Location: "/engine/" + url.search }, "");
    }
    // The theme sounds an activity can name ("sfx": "cat"): a list of the files in the folder,
    // so a sound dropped into public/assets/sfx/themes/ is used without any other step.
    if (url.pathname === "/assets/sfx/themes/index.json") {
      const sounds = {};
      try {
        const dir = path.join(publicDir, "assets", "sfx", "themes");
        const files = fs.readdirSync(dir).filter((f) => /^[a-z0-9-]{1,40}\.(ogg|mp3|wav)$/i.test(f));
        // .ogg first, then .mp3, then .wav, when a name has more than one
        for (const ext of [".ogg", ".mp3", ".wav"])
          for (const f of files)
            if (f.toLowerCase().endsWith(ext)) {
              const name = f.slice(0, -ext.length).toLowerCase();
              if (!sounds[name]) sounds[name] = f;
            }
        // other names for the same sound (aliases.json: { "aliases": { "ambulance": "siren" } })
        const extra = JSON.parse(fs.readFileSync(path.join(dir, "aliases.json"), "utf8")).aliases || {};
        for (const [alias, to] of Object.entries(extra))
          if (/^[a-z0-9-]{1,40}$/.test(alias) && !sounds[alias] && sounds[to]) sounds[alias] = sounds[to];
      } catch {
        /* no folder or no aliases: only the files themselves */
      }
      return send(
        res,
        200,
        { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" },
        JSON.stringify({ sounds }),
      );
    }
    // The painted backdrops (CLAUDE.md §9): a list of the files in public/assets/backdrops/, so a
    // <scene>.webp dropped there replaces that scene's code-drawn habitat without any other step.
    if (url.pathname === "/assets/backdrops/index.json") {
      const files = {};
      try {
        const dir = path.join(publicDir, "assets", "backdrops");
        for (const ext of [".webp", ".jpg", ".png"])
          for (const f of fs.readdirSync(dir))
            if (/^[a-z0-9-]{1,40}\.(webp|jpg|png)$/i.test(f) && f.toLowerCase().endsWith(ext)) {
              const name = f.slice(0, -ext.length).toLowerCase();
              if (!files[name]) files[name] = f;
            }
      } catch {
        /* no folder yet: every scene is drawn in code */
      }
      return send(
        res,
        200,
        { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" },
        JSON.stringify({ files }),
      );
    }
    const file = resolveFile(url.pathname);
    if (!file) return send(res, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
    const ext = path.extname(file).toLowerCase();
    // a wall page with no signed-in login goes to the wall's sign-in
    if (lockWall && ext === ".html" && LOCKED.test(url.pathname) && !(await api.userOfToken(cookieOf(req))))
      return send(res, 302, { Location: "/wall/", "Cache-Control": "no-store" }, "");
    const stat = fs.statSync(file);
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Accept-Ranges": "bytes",
      // Code and pages revalidate; media is cached hard (file names don't change between releases).
      "Cache-Control": [".html", ".js", ".mjs", ".css", ".json"].includes(ext) ? "no-cache" : "public, max-age=604800",
      "Last-Modified": stat.mtime.toUTCString(),
    };
    if (
      req.headers["if-modified-since"] &&
      new Date(req.headers["if-modified-since"]) >= new Date(stat.mtime.toUTCString())
    ) {
      return send(res, 304, headers);
    }
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range && (range[1] || range[2])) {
      const start = range[1] ? +range[1] : Math.max(0, stat.size - +range[2]);
      const end = range[1] && range[2] ? Math.min(+range[2], stat.size - 1) : stat.size - 1;
      if (start > end || start >= stat.size) return send(res, 416, { "Content-Range": `bytes */${stat.size}` });
      res.writeHead(206, {
        ...SECURITY_HEADERS,
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Content-Length": end - start + 1,
      });
      if (req.method === "HEAD") return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...SECURITY_HEADERS, ...headers, "Content-Length": stat.size });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// A self-made certificate for the https address, made once with openssl and kept in data/https/.
// Returns null (no https address) where openssl is missing.
function localCertificate(dir) {
  const key = path.join(dir, "key.pem"),
    cert = path.join(dir, "cert.pem");
  try {
    if (!fs.existsSync(key) || !fs.existsSync(cert)) {
      fs.mkdirSync(dir, { recursive: true });
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-keyout",
          key,
          "-out",
          cert,
          "-days",
          "3650",
          "-subj",
          "/CN=MagicTouch wall",
        ],
        { stdio: "ignore" },
      );
    }
    return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
  } catch {
    return null;
  }
}

// The wall's version (package.json), shown by /api/health and the first-day check page.
export function appVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(APP_DIR, "package.json"), "utf8")).version || "";
  } catch {
    return "";
  }
}

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal)
    .map((a) => a.address);
}

async function main() {
  const port = +(process.env.PORT || 8090);
  const host = process.env.HOST || "0.0.0.0";
  const dataDir = path.resolve(process.env.MT_DATA_DIR || path.join(APP_DIR, "data"));
  const store = createFileStore(path.join(dataDir, "store.json"));
  // online features (School view → Online): keeps the MagicTouch cloud copy in step when turned on
  const tz = process.env.MT_TZ || "Asia/Kolkata";
  const sync = createSync({ store, dayKey: (ms) => dayKey(ms, tz) });
  sync.start();
  // the AI question writer: only with a key (app/.env or the environment) and the licence add-on
  // (an installed wall keeps its .env in the school's data folder, which upgrades never replace)
  readEnvFiles([path.join(dataDir, ".env"), path.join(APP_DIR, ".env"), path.join(APP_DIR, "..", ".env")]);
  const ai = createAiWriter({ usageFile: path.join(dataDir, "ai-usage.json") });
  const httpsPort = +(process.env.HTTPS_PORT ?? 8443);
  const about = { version: appVersion(), port, httpsPort: 0, lan: host === "0.0.0.0" ? lanAddresses : () => [] };
  const server = createServer({
    store,
    sync,
    ai,
    about,
    signup: process.env.MT_SIGNUP || "first",
    lockWall: process.env.MT_LOCK_WALL === "1",
    licence: licenceLoader(process.env.MT_LICENCE || path.join(dataDir, "licence.json")),
  });
  server.on("error", (e) => {
    console.error(
      e.code === "EADDRINUSE"
        ? `Port ${port} is already in use: the MagicTouch wall is probably running already. Open http://localhost:${port}/`
        : `The wall could not start: ${e.message}`,
    );
    process.exit(1);
  });
  server.listen(port, host, () => {
    console.log(
      `MagicTouch is running.\n  School home:  http://localhost:${port}/\n  Wall:         http://localhost:${port}/wall/`,
    );
    if (host === "0.0.0.0")
      lanAddresses().forEach((a) => console.log(`  Phone remote: http://${a}:${port}/wall/  (same Wi-Fi)`));
    console.log(`  Logins kept in: ${dataDir}\n  Press Ctrl+C to stop.`);
  });
  // the same app on https, for phone pages that use the camera (MagicBook AR)
  const tls = httpsPort ? localCertificate(path.join(dataDir, "https")) : null;
  let secure = null;
  if (tls) {
    secure = https.createServer(tls, server.listeners("request")[0]);
    secure.on("error", (e) => console.log(`  (no https address: ${e.message})`));
    secure.listen(httpsPort, host, () => {
      about.httpsPort = httpsPort;
      if (host === "0.0.0.0")
        lanAddresses().forEach((a) =>
          console.log(`  MagicBook AR: https://${a}:${httpsPort}/magicbook/  (phone camera, same Wi-Fi)`),
        );
    });
  }
  // Tidy up once an hour: expired sign-ins, and usage totals older than USAGE.keepDays.
  const tidy = () =>
    store
      .purgeExpired(Date.now(), dayKey(Date.now() - USAGE.keepDays * 864e5))
      .catch((e) => console.error("[tidy]", e.message));
  tidy();
  setInterval(tidy, 60 * 60 * 1000).unref();
  const stop = async () => {
    server.close();
    if (secure) secure.close();
    await store.flush();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
