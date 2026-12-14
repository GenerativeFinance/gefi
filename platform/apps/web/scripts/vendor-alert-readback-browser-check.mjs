// #122: WEB_TEST_URL=http://127.0.0.1:3288 node scripts/vendor-alert-readback-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL || "http://127.0.0.1:3288";
const path = "/models/vendor-risk-aiops";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const writes = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    await page.goto(origin + path, { waitUntil: "networkidle" });
    const history = page.getByRole("region", { name: "Vendor alert history · synthetic example" });
    const original = history.getByRole("article", { name: "Original alert · VR-c20feb2d2d52eeec" });
    const later = history.getByRole("article", { name: "Later alert · VR-d6a98c1e162dd084" });
    async function inspect() {
      assert.match(await history.innerText(), /fixture[\s\S]*disposition is unrecorded[\s\S]*0\.4 \(review-rule-3\) to 0\.5 \(review-rule-4-example\)/);
      assert.match(await original.innerText(), /2026-11-20[\s\S]*Open · review required[\s\S]*review-rule-3 · risk-review threshold 0\.4[\s\S]*9\/20[\s\S]*3\/20 · held/);
      assert.match(await later.innerText(), /2026-11-21[\s\S]*Open · review required[\s\S]*review-rule-4-example · risk-review threshold 0\.5[\s\S]*13\/20[\s\S]*3\/20 · held/);
      assert.match(await later.innerText(), /rule version changed/);
      for (const alert of [original, later]) {
        const summary = alert.locator("summary");
        await summary.press("Enter");
        assert.ok(await summary.evaluate((node) => document.activeElement === node && node.parentElement.open));
        assert.match(await alert.innerText(), /main-material[\s\S]*2026-11-06-r1/);
        assert.match(await alert.innerText(), /cyber-expired · cyber evidence expired and excluded/);
        assert.match(await alert.innerText(), /fin-current[\s\S]*2026-10-16-r2/);
      }
      assert.doesNotMatch(await original.innerText(), /late-reported/);
      assert.match(await later.innerText(), /late-reported[\s\S]*2026-11-21-r1[\s\S]*available 2026-11-21/);
      const digests = await history.locator("dd code").allTextContents();
      const sha = digests.filter((value) => /^[a-f0-9]{64}$/.test(value));
      assert.equal(new Set(sha).size, 4);
      const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(scroll <= client + 1, `Horizontal overflow at ${width}px: ${scroll}/${client}`);
      return sha;
    }
    const before = await inspect();
    await page.reload({ waitUntil: "networkidle" });
    assert.deepEqual(await inspect(), before);
    const originalLink = history.getByRole("link", { name: "Read the original reviewer attempt" });
    assert.match(await originalLink.getAttribute("href"), /e48df393146410b74c2c88ef9d692d7fa728ef09\/platform\/evaluation\/results\/gfm09-reviewer-case\/attempt-1\.json$/);
    assert.match(await history.innerText(), /study remains failed[\s\S]*replay remains inconclusive/);
    assert.match(await page.locator("body").innerText(), /Executable version unavailable/);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    results.push({ width, original: "review-rule-3 / 0.4 / open", later: "review-rule-4-example / 0.5 / open",
      lateIncident: "withheld from original; cited by later", digests: before, reload: "identical", writes: 0 });
    await page.close();
  }
  console.log(JSON.stringify({ results }, null, 2));
} finally {
  await browser.close();
}
