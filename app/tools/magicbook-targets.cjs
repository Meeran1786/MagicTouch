#!/usr/bin/env node
// MagicBook AR: draws the printable pages and builds the AR tracking file from them.
// Needs the wall server running on http://localhost:8090 and Playwright with Chromium.
//
//   node tools/magicbook-targets.cjs
//
// 1. opens /magicbook/art.html?p=N for every page in public/magicbook/book.json and saves
//    public/magicbook/pages/page-N.png (the printed page and the tracking image are the same picture)
// 2. compiles those pictures with MindAR's own compiler into public/magicbook/targets.mind
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const BASE = process.env.MT_URL || "http://localhost:8090";
const DIR = path.join(__dirname, "../public/magicbook");

(async () => {
  const book = JSON.parse(fs.readFileSync(path.join(DIR, "book.json"), "utf8"));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1131 } });
  fs.mkdirSync(path.join(DIR, "pages"), { recursive: true });
  for (let i = 0; i < book.pages.length; i++) {
    await page.goto(`${BASE}/magicbook/art.html?p=${i}`);
    await page.waitForSelector('body[data-ready="1"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(DIR, "pages", `page-${i + 1}.png`) });
  }
  const bytes = await page.evaluate(async (n) => {
    const { Compiler } = await import("/vendor/mindar/mindar-image.prod.js");
    const load = (src) =>
      new Promise((ok, fail) => {
        const im = new Image();
        im.onload = () => ok(im);
        im.onerror = fail;
        im.src = src;
      });
    const imgs = [];
    for (let i = 1; i <= n; i++) imgs.push(await load(`/magicbook/pages/page-${i}.png`));
    const c = new Compiler();
    await c.compileImageTargets(imgs, () => {});
    return Array.from(new Uint8Array(await c.exportData()));
  }, book.pages.length);
  fs.writeFileSync(path.join(DIR, "targets.mind"), Buffer.from(bytes));
  console.log(`MagicBook: ${book.pages.length} pages, targets.mind ${bytes.length} bytes`);
  await browser.close();
})();
