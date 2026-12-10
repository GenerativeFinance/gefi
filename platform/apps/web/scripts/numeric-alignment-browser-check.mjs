// Numeric columns in the run-outcome and portfolio-weight tables are right-aligned with tabular figures (#96).
// WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/numeric-alignment-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const tables = [
  { route: "/scenarios", caption: "Closing cash, runway and first month below zero for the compared runs", numeric: [2, 3] },
  { route: "/portfolio", caption: /^Selected universe only · dimensionless weights/, numeric: [1, 2, 3] },
];

try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    for (const { route, caption, numeric } of tables) {
      await page.goto(base + route);
      const table = page.locator("table").filter({ has: page.locator("caption", { hasText: caption }) }).first();
      await table.waitFor();
      const cells = await table.evaluate((t, cols) => {
        const style = (el) => { const s = getComputedStyle(el); return { align: s.textAlign, numeric: s.fontVariantNumeric }; };
        const head = [...t.tHead.rows[0].cells];
        return {
          head: cols.map((i) => ({ text: head[i].textContent.trim(), ...style(head[i]) })),
          body: [...t.tBodies[0].rows].flatMap((row) => cols.map((i) => ({ text: row.cells[i].textContent.trim(), ...style(row.cells[i]) }))),
          other: [...t.tBodies[0].rows].map((row) => style(row.cells[0]).align),
        };
      }, numeric);
      assert.ok(cells.body.length >= numeric.length, `${route}@${width}: rows present`);
      for (const c of [...cells.head, ...cells.body]) assert.equal(c.align, "right", `${route}@${width}: "${c.text}" right-aligned`);
      for (const c of cells.body) assert.match(c.numeric, /tabular-nums/, `${route}@${width}: "${c.text}" uses tabular figures`);
      for (const a of cells.other) assert.notEqual(a, "right", `${route}@${width}: row labels stay start-aligned`);
      console.log(`${route} @ ${width}px: ${cells.body.length} numeric cells right-aligned with tabular figures`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
