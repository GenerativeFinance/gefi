// #1230 step 2, input-contract case (register T08): what the model builder does with locale-shaped number input.
//
// An observation, not a gate: it records what /models/builder shows and calculates for each input below, in each
// browser locale, and writes the table as JSON. It asserts only what the issue makes absolute: a decimal is never
// read as a value 10x or more larger (2,5 → 25). Every other row is evidence for the owning page/model session;
// a defect it exposes is filed against that page, not fixed here.
//
//   WEB_TEST_URL=http://127.0.0.1:3217 node platform/ci/browser/locale-input-observations.mjs <out.json>
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const out = process.argv[2] || "locale-input-observations.json";
const LOCALES = ["en-US", "en-GB", "de-DE", "fr-FR"];
// [assumption id, what it is, typed text, the value a careful reader means (null: should be refused or asked)]
const CASES = [
  ["A-03", "growth %/month", "2.5", 0.025],
  ["A-03", "growth %/month", "2,5", 0.025],
  ["A-03", "growth %/month", "", null],
  ["A-03", "growth %/month", "-0", 0],
  ["A-03", "growth %/month", "1,000", null],
  ["A-01", "opening cash USD", "1,000,000", 1_000_000],
  ["A-01", "opening cash USD", "1.000.000", 1_000_000],
  ["A-01", "opening cash USD", "1 000 000", 1_000_000],
  ["A-01", "opening cash USD", "1 000 000", 1_000_000],
  ["A-01", "opening cash USD", "", null],
  ["A-01", "opening cash USD", "-0", 0],
  ["A-01", "opening cash USD", "0", 0],
  ["A-05", "operating expenses (burn) USD/month", "0", 0],
  ["A-05", "operating expenses (burn) USD/month", "-0", 0],
  ["A-05", "operating expenses (burn) USD/month", "400000.50", 400000.5],
];

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined });
const rows = [];
try {
  for (const locale of LOCALES) {
    const context = await browser.newContext({ locale, viewport: { width: 1280, height: 1000 } });
    const page = await context.newPage();
    const requests = [];
    page.on("request", (request) => { if (request.method() !== "GET") requests.push(`${request.method()} ${new URL(request.url()).pathname}`); });
    for (const [id, field, typed, intended] of CASES) {
      requests.length = 0;
      await page.goto(`${base}/models/builder`, { waitUntil: "load" });
      const input = page.locator(`#draft-${id}`);
      await input.waitFor({ timeout: 15_000 });
      await input.fill(typed);
      // Only percentage fields show a "Read as …" line; USD fields have none, so do not wait for one.
      const readingLocator = page.getByTestId(`reading-${id}`);
      const reading = (await readingLocator.count()) ? await readingLocator.innerText({ timeout: 2_000 }) : null;
      const before = page.url();
      await page.getByRole("button", { name: "Calculate local snapshot" }).click();
      await page.waitForTimeout(400);
      const error = (await page.locator(`#help-${id}`).innerText()).trim();
      const invalid = await input.getAttribute("aria-invalid");
      const after = page.url();
      const created = after !== before && /run=/.test(after);
      const calculatedAs = reading ? Number(/calculated as (-?[\d.e+-]+)/.exec(reading)?.[1]) : null;
      const row = { locale, id, field, typed, intended, reading, calculatedAs, accepted: created, refused: invalid === "true",
        error: invalid === "true" ? error : null, url: after.replace(base, ""), nonGetRequests: [...requests] };
      // Percentage fields show a "Read as … calculated as x" line; an accepted percentage without a parseable one is a
      // failure, not a skipped check. USD fields have no reading line, so the bound below cannot judge them: their
      // outcome is recorded (accepted/refused) and the README says so.
      if (created && id === "A-03") {
        assert.ok(calculatedAs !== null && Number.isFinite(calculatedAs), `${locale} ${id} ${JSON.stringify(typed)} was accepted without a parseable reading: ${JSON.stringify(reading)}`);
      }
      // The one absolute rule: a decimal is never read 10x (or more) too large.
      if (intended && calculatedAs !== null && Number.isFinite(calculatedAs)) {
        assert.ok(Math.abs(calculatedAs) < Math.abs(intended) * 10, `${locale} ${id} ${JSON.stringify(typed)} read as ${calculatedAs}`);
      }
      rows.push(row);
      console.error(`${locale} ${id} ${JSON.stringify(typed)}: ${created ? "accepted" : row.refused ? "refused" : "neither"}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
writeFileSync(out, JSON.stringify({ base, locales: LOCALES, rows }, null, 2));
const summary = rows.map((r) => `${r.locale}\t${r.id}\t${JSON.stringify(r.typed)}\t${r.accepted ? "accepted" : r.refused ? "refused" : "neither"}\t${r.calculatedAs ?? ""}\t${r.error ?? ""}`);
console.log(summary.join("\n"));
