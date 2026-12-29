// A link that names something a page does not have. The page keeps its usual content, and says so beside it: which value it
// does not know and what it shows instead. Values that the page has say nothing. Demo mode, invented records only.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const PAGES = [
  ["/funding?bounty=", "BNT-0007", "bounty BNT-0009"],
  ["/funding?instrument=", "rd_sponsorship", "task bounties"],
  ["/data/provider-proposals?proposal=", "DS-0131", "DS-0102"],
  ["/data/statements?provider=", "PRV-0007", "PRV-0007"],
  ["/data/statements?dataset=", "DS-0131@1", "DS-0131@1"],
  ["/data/statements?to=2026-12-10&from=", "2026-12-04", "2 Dec to 10 Dec 2026"],
  ["/data/adoption?dataset=", "DS-0129@1", "DS-0131@1"],
  ["/data/adoption?to=2026-12-10&from=", "2026-12-04", "2 Dec to 10 Dec 2026"],
  ["/data/usage?provider=", "PRV-0007", "PRV-0007"],
  ["/data/usage?to=2026-12-10&from=", "2026-12-02", "2 Dec to 10 Dec 2026"],
  ["/marketplace/entitlements/request?model=", "MDL-0012", "MDL-0007"],
  ["/marketplace/entitlements/request?model=MDL-0007&version=", "1.3", "version 1.3"],
  ["/marketplace/compare?model=", "MDL-0012", "MDL-0012"],
  ["/reports/saved/RPT-0021?version=", "1", "version 2"],
  ["/explore/models?job=", "valuations", "all jobs"],
  ["/explore/models?availability=", "run", "every availability"],
  ["/explore/models?evidence=", "experiment_failed", "all evidence"],
];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage({ viewport: { width: 320, height: 800 } }), errors = [];
page.on("pageerror", (error) => errors.push(`${page.url()}: ${error}`));
const note = page.getByRole("note", { name: "About this address" });
try {
  for (const [address, known, shown] of PAGES) {
    await page.goto(base + address + "zz-not-real", { waitUntil: "networkidle" });
    const text = await note.innerText();
    assert.match(text, /zz-not-real/, address);
    assert.ok(text.includes(shown), `${address}: ${text}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${address} fits 320 px`);
    await page.goto(base + address + encodeURIComponent(known), { waitUntil: "networkidle" });
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    assert.equal(await note.count(), 0, `${address}${known} is known`);
  }
  assert.deepEqual(errors, []);
  console.log(`address values: ${PAGES.length} addresses with an unknown and a known value passed`);
} finally {
  await browser.close();
}
