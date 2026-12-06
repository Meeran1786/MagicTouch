#!/usr/bin/env node
// MagicTeacher curriculum packs (public/curriculum/<board>/<level>-<subject>.json).
//
//   node tools/curriculum.js           checks every pack and writes public/curriculum/index.json
//   node tools/curriculum.js --check   checks every pack and that index.json is up to date (npm run check)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LEVEL_KEYS } from "../public/shared/levels.js";
import { packProblems, indexEntry } from "../public/shared/curriculum-schema.js";
import { bankProblems, bankCounts } from "../public/shared/question-bank.js";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const DIR = path.join(PUB, "curriculum");
const BANKS = path.join(PUB, "question-bank");
const INDEX = path.join(DIR, "index.json");
const check = process.argv.includes("--check");

function activities() {
  const out = {};
  const dir = path.join(PUB, "activities");
  for (const id of fs.readdirSync(dir)) {
    const f = path.join(dir, id, "activity.json");
    if (fs.existsSync(f)) out[id] = JSON.parse(fs.readFileSync(f, "utf8"));
  }
  return out;
}

export function buildIndex() {
  const acts = activities();
  const problems = [];
  const packs = [];
  const boards = fs.existsSync(DIR) ? fs.readdirSync(DIR, { withFileTypes: true }).filter((d) => d.isDirectory()) : [];
  for (const b of boards) {
    for (const name of fs
      .readdirSync(path.join(DIR, b.name))
      .filter((n) => n.endsWith(".json"))
      .sort()) {
      const rel = `${b.name}/${name}`;
      let pack;
      try {
        pack = JSON.parse(fs.readFileSync(path.join(DIR, rel), "utf8"));
      } catch (e) {
        problems.push(`${rel}: not valid JSON (${e.message})`);
        continue;
      }
      if (pack.board !== b.name) problems.push(`${rel}: board "${pack.board}" does not match its folder`);
      if (name !== `${pack.level}-${pack.subject}.json`)
        problems.push(`${rel}: file name must be ${pack.level}-${pack.subject}.json`);
      packProblems(pack, { levels: LEVEL_KEYS, activities: acts }).forEach((m) => problems.push(`${rel}: ${m}`));
      const entry = indexEntry(pack, `/curriculum/${rel}`);
      // the pack's question bank for the paper maker, when one is written
      const bankFile = path.join(BANKS, rel);
      if (fs.existsSync(bankFile)) {
        try {
          const bank = JSON.parse(fs.readFileSync(bankFile, "utf8"));
          bankProblems(bank, pack).forEach((m) => problems.push(`question-bank/${rel}: ${m}`));
          entry.bank = `/question-bank/${rel}`;
          entry.bankQuestions = bankCounts(bank).total;
        } catch (e) {
          problems.push(`question-bank/${rel}: not valid JSON (${e.message})`);
        }
      }
      packs.push(entry);
    }
  }
  return { problems, index: { packs } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { problems, index } = buildIndex();
  const text = JSON.stringify(index, null, 2) + "\n";
  if (check) {
    const now = fs.existsSync(INDEX) ? fs.readFileSync(INDEX, "utf8") : "";
    if (now !== text) problems.push("public/curriculum/index.json is out of date: run node tools/curriculum.js");
  } else if (!problems.length) fs.writeFileSync(INDEX, text);
  if (problems.length) {
    console.error(`Curriculum packs: ${problems.length} problem(s)\n  ` + problems.join("\n  "));
    process.exit(1);
  }
  const topics = index.packs.reduce((n, p) => n + p.chapters.reduce((m, c) => m + c.topics.length, 0), 0);
  const banked = index.packs.filter((p) => p.bank);
  const qs = banked.reduce((n, p) => n + p.bankQuestions, 0);
  console.log(
    `Curriculum packs: ${index.packs.length} pack(s), ${topics} period plan(s), ${banked.length} question bank(s) with ${qs} questions, all fine.`,
  );
}
