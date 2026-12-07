#!/usr/bin/env node
// Builds the MagicTouch Windows install package: one folder to copy to a USB stick (or zip and send).
//
//   node tools/make-installer.js --download-node            folder with Node.js inside (needs internet once)
//   node tools/make-installer.js --node C:\path\node.exe     use a node.exe you already have
//   node tools/make-installer.js --licence school.json       put the school's licence in the package
//   node tools/make-installer.js --out D:\                   where to write it (default: app/dist/)
//
// The package:
//   MagicTouch-Setup-<version>/
//     Install MagicTouch.cmd      double-click on the school PC (asks for permission once)
//     First-day guide.html        the guide for school staff (also on the wall at /setup-guide/)
//     licence.json                the school's licence, when given
//     node/node.exe               Node.js for Windows x64 (64-bit), with its LICENSE
//     app/                        the wall: server/, public/, install/windows/, package.json and its
//                                 runtime packages (node_modules, no development tools)
//     package-info.json           version, date, Node version, file count
// Tests, tools, voice scripts, secrets (.env) and the school data folder are never included.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Node.js line the package carries: the newest release of this major version
export const NODE_MAJOR = 22;
// what goes into app/ (relative to app/), and what never does
export const INCLUDE = [
  "server",
  "public",
  "install",
  "package.json",
  "package-lock.json",
  "README.md",
  "IR-PEN-SETUP.md",
  "licence.example.json",
];
// (the school data, demo data, tests and tools live outside INCLUDE, so they are never copied)
export const SKIP = /^(\.env(\..*)?|\.DS_Store|Thumbs\.db|node_modules)$/;

export function parseArgs(argv) {
  const o = { out: path.join(APP_DIR, "dist"), node: "", downloadNode: false, licence: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") o.out = argv[++i];
    else if (a === "--node") o.node = argv[++i];
    else if (a === "--download-node") o.downloadNode = true;
    else if (a === "--licence" || a === "--license") o.licence = argv[++i];
    else if (a === "--help" || a === "-h") o.help = true;
    else throw new Error(`Unknown option ${a}`);
  }
  return o;
}

/** A licence file must name the school and its classes (the same rule the installer checks). */
export function licenceProblems(l) {
  const p = [];
  if (!l || typeof l !== "object") return ["not a JSON object"];
  if (!l.school || typeof l.school !== "string") p.push("no school name");
  if (!(l.levels === "all" || (Array.isArray(l.levels) && l.levels.length))) p.push("no classes (levels)");
  if (l.validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(l.validUntil)) p.push("validUntil is not YYYY-MM-DD");
  return p;
}

function copyTree(from, to, stats) {
  const st = fs.statSync(from);
  if (st.isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from)) {
      if (SKIP.test(name)) continue;
      copyTree(path.join(from, name), path.join(to, name), stats);
    }
  } else {
    fs.copyFileSync(from, to);
    stats.files++;
    stats.bytes += st.size;
  }
}

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** Downloads node.exe (Windows x64) of the newest NODE_MAJOR release, checked against nodejs.org's SHA-256 list. */
async function downloadNode(dir) {
  const index = JSON.parse((await get("https://nodejs.org/dist/index.json")).toString("utf8"));
  const rel = index.find((r) => r.version.startsWith(`v${NODE_MAJOR}.`) && r.files.includes("win-x64-exe"));
  if (!rel) throw new Error(`No Node.js ${NODE_MAJOR} build for Windows found.`);
  const base = `https://nodejs.org/dist/${rel.version}`;
  const sums = (await get(`${base}/SHASUMS256.txt`)).toString("utf8");
  const want = (/^([a-f0-9]{64})\s+win-x64\/node\.exe$/m.exec(sums) || [])[1];
  const exe = await get(`${base}/win-x64/node.exe`);
  const got = crypto.createHash("sha256").update(exe).digest("hex");
  if (!want || got !== want) throw new Error("node.exe did not match the nodejs.org checksum; not used.");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "node.exe"), exe);
  try {
    fs.writeFileSync(
      path.join(dir, "LICENSE"),
      await get(`https://raw.githubusercontent.com/nodejs/node/${rel.version}/LICENSE`),
    );
  } catch {
    fs.writeFileSync(
      path.join(dir, "LICENSE"),
      `Node.js ${rel.version}: MIT licence, see https://github.com/nodejs/node/blob/main/LICENSE\n`,
    );
  }
  return rel.version;
}

export async function build(o, log = console.log) {
  const APP = o.app || APP_DIR; // another app folder only in the tests
  const REPO = path.resolve(APP, "..");
  const version = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8")).version;
  const out = path.join(path.resolve(o.out), `MagicTouch-Setup-${version}`);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  let licence = null;
  if (o.licence) {
    licence = JSON.parse(fs.readFileSync(o.licence, "utf8"));
    const p = licenceProblems(licence);
    if (p.length) throw new Error(`${o.licence}: ${p.join(", ")}`);
  }

  log(`Copying the wall into ${out} …`);
  const stats = { files: 0, bytes: 0 };
  for (const name of INCLUDE)
    if (fs.existsSync(path.join(APP, name))) copyTree(path.join(APP, name), path.join(out, "app", name), stats);
  for (const name of ["THIRD_PARTY_NOTICES.md"])
    if (fs.existsSync(path.join(REPO, name))) copyTree(path.join(REPO, name), path.join(out, "app", name), stats);

  // the wall's own packages (such as the AI question writer's SDK): pure JavaScript, the same on
  // Windows, so they are installed here once and the school PC needs no npm and no internet
  const pkg = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8"));
  if (Object.keys(pkg.dependencies || {}).length) {
    log("Adding the wall's packages (npm ci --omit=dev) …");
    execSync("npm ci --omit=dev --ignore-scripts --no-audit --no-fund", {
      cwd: path.join(out, "app"),
      stdio: "ignore",
    });
  }

  const win = path.join(APP, "install", "windows");
  fs.copyFileSync(path.join(win, "Install MagicTouch.cmd"), path.join(out, "Install MagicTouch.cmd"));
  fs.copyFileSync(path.join(APP, "public", "setup-guide", "index.html"), path.join(out, "First-day guide.html"));
  if (licence) fs.writeFileSync(path.join(out, "licence.json"), JSON.stringify(licence, null, 2) + "\n");

  let nodeVersion = "";
  const nodeDir = path.join(out, "node");
  if (o.node) {
    fs.mkdirSync(nodeDir, { recursive: true });
    fs.copyFileSync(o.node, path.join(nodeDir, "node.exe"));
    nodeVersion = "given";
  } else if (o.downloadNode) {
    log(`Downloading Node.js ${NODE_MAJOR} for Windows …`);
    nodeVersion = await downloadNode(nodeDir);
  } else {
    log("No Node.js in the package (--download-node adds it): the school PC must already have Node.js 18+.");
  }

  const info = {
    product: "MagicTouch wall",
    version,
    built: new Date().toISOString(),
    node: nodeVersion || "not included",
    licence: licence ? licence.school : "none (demo until one is added)",
    files: stats.files,
    megabytes: Math.round(stats.bytes / 1048576),
  };
  fs.writeFileSync(path.join(out, "package-info.json"), JSON.stringify(info, null, 2) + "\n");
  log(`Done: ${info.files} files, ${info.megabytes} MB. Copy the folder to a USB stick (8 GB or more).`);
  return { out, info };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const o = parseArgs(process.argv.slice(2));
    if (o.help) {
      console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\nimport ")[0]);
    } else await build(o);
  } catch (e) {
    console.error("Could not build the package:", e.message);
    process.exit(1);
  }
}
