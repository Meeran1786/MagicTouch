#!/usr/bin/env node
// MagicTeacher: state-board curriculum packs that share chapters with another board.
//
// Many state boards teach some subjects from the NCERT books (Madhya Pradesh, Bihar, Andhra Pradesh,
// Karnataka …). Rather than write those chapters twice, a board map (tools/board-maps/<board>.json)
// lists each pack's chapters in the board's own order, and a chapter either comes from another pack
// ("from": "cbse/class-10-science/electricity") with its period plan and question-bank chapter, or is
// the board's own chapter ({ "id", "title" }), written for that board and kept as it is on disk.
//
// {
//   "board": "mpbse",
//   "packs": [{ "level": "class-10", "subject": "science", "subjectName": "Science", "note": "…",
//               "chapters": [ { "all": "cbse/class-10-science" },                 every chapter of a pack
//                             { "from": "cbse/class-10-science/electricity", "title"?, "id"?, "book"? },
//                             { "id": "sources-of-energy", "title": "Sources of Energy", "book"? } ] }]
// }
//
//   node tools/board-packs.js           writes the packs and banks (then run prettier and tools/curriculum.js)
//   node tools/board-packs.js --check   fails when a pack or bank on disk is not what its map makes (npm test)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOARDS } from "../public/shared/curriculum-schema.js";
import { objectivesOf } from "../public/shared/question-bank.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.resolve(HERE, "../public");
const MAPS = path.join(HERE, "board-maps");
const COPYRIGHT =
  "© 2026 Maqsusi EduTech. All rights reserved. Lesson plans, questions and pictures are original MagicTouch work.";
const BANK_COPYRIGHT = "© 2026 Maqsusi EduTech. All rights reserved. Questions are original MagicTouch work.";
// A question's objective when its source board tags questions differently (Telangana's academic
// standards → the thinking skills the other boards use).
const OBJECTIVE_MAP = { question: "analyse", experiment: "apply", info: "remember", draw: "apply" };

const readJson = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null);
const clone = (v) => JSON.parse(JSON.stringify(v));

function source(ref, cache) {
  if (!cache[ref]) {
    const pack = readJson(path.join(PUB, "curriculum", ref + ".json"));
    if (!pack) throw new Error(`no curriculum pack ${ref}`);
    cache[ref] = { pack, bank: readJson(path.join(PUB, "question-bank", ref + ".json")) };
  }
  return cache[ref];
}

function mapObjective(q, keys) {
  if (keys.includes(q.objective)) return q;
  const o = OBJECTIVE_MAP[q.objective];
  return { ...q, objective: keys.includes(o) ? o : keys[0] };
}

/** The pack and bank one map entry makes, given what is on disk now. */
export function buildPack(board, spec, cache = {}) {
  const rel = `${board}/${spec.level}-${spec.subject}`;
  const onDisk = readJson(path.join(PUB, "curriculum", rel + ".json"));
  const bankOnDisk = readJson(path.join(PUB, "question-bank", rel + ".json"));
  const keys = objectivesOf(board).map((o) => o.key);
  const chapters = [];
  const bankChapters = [];
  const add = (ch, bankCh) => {
    chapters.push(ch);
    if (bankCh) bankChapters.push(bankCh);
  };
  for (const c of spec.chapters) {
    if (c.all) {
      const src = source(c.all, cache);
      for (const ch of src.pack.chapters) {
        const b = src.bank && src.bank.chapters.find((x) => x.id === ch.id);
        add(
          { ...clone(ch), ...(c.book ? { book: c.book } : {}) },
          b && { ...clone(b), questions: b.questions.map((q) => mapObjective(q, keys)) },
        );
      }
    } else if (c.from) {
      const parts = c.from.split("/");
      const chId = parts.pop();
      const src = source(parts.join("/"), cache);
      const ch = src.pack.chapters.find((x) => x.id === chId);
      if (!ch) throw new Error(`${rel}: ${parts.join("/")} has no chapter "${chId}"`);
      const b = src.bank && src.bank.chapters.find((x) => x.id === chId);
      const id = c.id || ch.id;
      const out = { ...clone(ch), id, title: c.title || ch.title };
      if (c.book) out.book = c.book;
      add(out, b && { ...clone(b), id, questions: b.questions.map((q) => mapObjective(q, keys)) });
    } else {
      const ch = onDisk && onDisk.chapters.find((x) => x.id === c.id);
      const b = bankOnDisk && bankOnDisk.chapters.find((x) => x.id === c.id);
      const out = ch ? { ...clone(ch), title: c.title } : { id: c.id, title: c.title, topics: [] };
      if (c.book) out.book = c.book;
      add(out, b && clone(b));
    }
  }
  const pack = {
    board,
    level: spec.level,
    subject: spec.subject,
    subjectName: spec.subjectName,
    status: "draft",
    note: spec.note,
    copyright: COPYRIGHT,
    chapters,
  };
  const bank = bankChapters.length
    ? { board, level: spec.level, subject: spec.subject, copyright: BANK_COPYRIGHT, chapters: bankChapters }
    : null;
  return { rel, pack, bank };
}

export function allMaps() {
  if (!fs.existsSync(MAPS)) return [];
  return fs
    .readdirSync(MAPS)
    .filter((n) => n.endsWith(".json"))
    .sort()
    .map((n) => ({ file: n, map: JSON.parse(fs.readFileSync(path.join(MAPS, n), "utf8")) }));
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const problems = [];
  let n = 0;
  const cache = {};
  for (const { file, map } of allMaps()) {
    if (!BOARDS[map.board]) problems.push(`${file}: unknown board "${map.board}"`);
    if (file !== map.board + ".json") problems.push(`${file}: file name must be ${map.board}.json`);
    for (const spec of map.packs || []) {
      let built;
      try {
        built = buildPack(map.board, spec, cache);
      } catch (e) {
        problems.push(`${file}: ${e.message}`);
        continue;
      }
      n++;
      const pf = path.join(PUB, "curriculum", built.rel + ".json");
      const bf = path.join(PUB, "question-bank", built.rel + ".json");
      if (check) {
        if (!same(readJson(pf), built.pack))
          problems.push(`curriculum/${built.rel}.json is out of date with ${file}: run node tools/board-packs.js`);
        if (!same(readJson(bf), built.bank))
          problems.push(`question-bank/${built.rel}.json is out of date with ${file}: run node tools/board-packs.js`);
      } else {
        fs.mkdirSync(path.dirname(pf), { recursive: true });
        fs.writeFileSync(pf, JSON.stringify(built.pack, null, 2) + "\n");
        if (built.bank) {
          fs.mkdirSync(path.dirname(bf), { recursive: true });
          fs.writeFileSync(bf, JSON.stringify(built.bank, null, 2) + "\n");
        }
      }
    }
  }
  if (problems.length) {
    console.error(`Board packs: ${problems.length} problem(s)\n  ` + problems.join("\n  "));
    process.exit(1);
  }
  console.log(`Board packs: ${n} pack(s) ${check ? "match their maps" : "written"}.`);
}
