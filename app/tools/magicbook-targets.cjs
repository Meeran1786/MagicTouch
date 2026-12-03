#!/usr/bin/env node
// MagicBook AR: draws the printable pages of a book and builds its AR tracking file.
// Needs the wall server running on http://localhost:8090 and Playwright with Chromium.
//
//   node tools/magicbook-targets.cjs           the Space book (book.json)
//   node tools/magicbook-targets.cjs animals   the Wild Animals book (animals.json)
//
// Space:   /magicbook/art.html?p=N          → pages/page-N.png,    targets.mind
// Animals: /magicbook/animal-still.html?a=x → art/x.png (each animal drawn from its 3D model),
//          /magicbook/animals-art.html?p=N  → pages/animals-N.png, animals-targets.mind
// The printed page and the tracking image are the same picture.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const BASE = process.env.MT_URL || "http://localhost:8090";
const DIR = path.join(__dirname, "../public/magicbook");
const which = process.argv[2] || "space";
const BOOKS = {
  space: { file: "book.json", art: "art.html", page: "page-", mind: "targets.mind" },
  animals: { file: "animals.json", art: "animals-art.html", page: "animals-", mind: "animals-targets.mind" },
};

(async () => {
  const B = BOOKS[which];
  if (!B) throw new Error("unknown book: " + which);
  const book = JSON.parse(fs.readFileSync(path.join(DIR, B.file), "utf8"));
  const browser = await chromium.launch();
  fs.mkdirSync(path.join(DIR, "pages"), { recursive: true });
  if (which === "animals") {
    const still = await browser.newPage({ viewport: { width: 800, height: 800 } });
    for (const s of book.pages.flatMap((p) => p.spots)) {
      await still.goto(`${BASE}/magicbook/animal-still.html?a=${s.id}`);
      await still.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
      await still.screenshot({ path: path.join(DIR, "art", `${s.id}.png`), omitBackground: true });
    }
  }
  const page = await browser.newPage({ viewport: { width: 1600, height: 1131 } });
  for (let i = 0; i < book.pages.length; i++) {
    await page.goto(`${BASE}/magicbook/${B.art}?p=${i}`);
    await page.waitForSelector('body[data-ready="1"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(DIR, "pages", `${B.page}${i + 1}.png`) });
  }
  const bytes = await page.evaluate(
    async ({ n, prefix }) => {
      const { Compiler } = await import("/vendor/mindar/mindar-image.prod.js");
      const load = (src) =>
        new Promise((ok, fail) => {
          const im = new Image();
          im.onload = () => ok(im);
          im.onerror = fail;
          im.src = src;
        });
      const imgs = [];
      for (let i = 1; i <= n; i++) imgs.push(await load(`/magicbook/pages/${prefix}${i}.png`));
      const c = new Compiler();
      await c.compileImageTargets(imgs, () => {});
      return Array.from(new Uint8Array(await c.exportData()));
    },
    { n: book.pages.length, prefix: B.page },
  );
  fs.writeFileSync(path.join(DIR, B.mind), Buffer.from(bytes));
  console.log(`MagicBook ${which}: ${book.pages.length} pages, ${B.mind} ${bytes.length} bytes`);
  await browser.close();
})();
