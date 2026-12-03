import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const example = JSON.parse(
  readFileSync(
    new URL("../src/lib/m8/dataset-rights-example.json", import.meta.url),
    "utf8",
  ),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 768, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const apiRequests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/control"))
        apiRequests.push(request.url());
    });
    await page.goto(base + "/data");
    await page.getByRole("link", { name: "Check dataset rights" }).click();
    const preview = page.getByRole("region", {
      name: "Dataset rights preview",
    });
    const table = page.getByRole("region", {
      name: "Use and disclosure preview",
    });
    const demo = page.getByRole("button", { name: "Open synthetic example" });
    const input = page.getByLabel("Dataset metadata bundle");
    const inspect = page.getByRole("button", {
      name: "Inspect selected metadata",
    });
    async function upload(record) {
      await input.setInputFiles({
        name: "metadata.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(record)),
      });
      await inspect.click();
    }
    await inspect.focus();
    await page.keyboard.press("Tab");
    assert.ok(
      await demo.evaluate((element) => element === document.activeElement),
    );
    await page.keyboard.press("Enter");
    await preview
      .getByRole("heading", { name: example.dataset.name })
      .waitFor();
    await preview.getByText(/Supplied parent identity matched/).waitFor();
    await preview
      .getByText(example.snapshot.snapshotDigest, { exact: true })
      .waitFor();
    await table
      .getByRole("row", { name: /Evaluate/ })
      .getByText("Compatible with supplied terms")
      .waitFor();
    await table
      .getByRole("row", { name: /Train/ })
      .getByText(/outside the supplied terms/)
      .waitFor();
    await table
      .getByRole("row", { name: /Export raw records/ })
      .getByText(/stay with the provider/)
      .waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const date = page.getByLabel("Check supplied terms on UTC date");
    await date.focus();
    // Chrome tabs through the native date segments before it leaves the control.
    for (let step = 0; step < 5; step++) {
      await page.keyboard.press("Tab");
      if (await table.evaluate((element) => element === document.activeElement))
        break;
    }
    assert.ok(
      await table.evaluate((element) => element === document.activeElement),
    );
    if (process.env.WEB_SCREENSHOT_DIR && width !== 768)
      await page.screenshot({
        path:
          process.env.WEB_SCREENSHOT_DIR + "/dataset-rights-" + width + ".png",
      });
    if (width === 390) {
      await date.fill("2026-11-30");
      await table
        .getByRole("row", { name: /Evaluate/ })
        .getByText(/snapshot was unavailable/)
        .waitFor();
      await date.fill("2026-12-20");
      await table
        .getByRole("row", { name: /Evaluate/ })
        .getByText("Retention ended")
        .waitFor();
      await preview
        .getByRole("status")
        .getByText(/Quarantine under the supplied terms/)
        .waitFor();
      const expired = structuredClone(example);
      expired.suppliedPolicy.retentionUntil = "2027-02-01T00:00:00Z";
      await upload(expired);
      await date.fill("2027-01-01");
      await table
        .getByRole("row", { name: /Evaluate/ })
        .getByText("Policy expired")
        .waitFor();
      const revoked = structuredClone(example);
      revoked.suppliedPolicy.revoked = true;
      await upload(revoked);
      await table
        .getByRole("row", { name: /Evaluate/ })
        .getByText("Policy revoked")
        .waitFor();
      const wrong = structuredClone(example);
      wrong.snapshot.body.scope.projectId = "different-project";
      await upload(wrong);
      await page
        .getByRole("alert")
        .getByText(/identities disagree/)
        .waitFor();
      assert.equal(await preview.count(), 0);
      const stale = structuredClone(example);
      stale.suppliedPolicy.version = 1;
      await upload(stale);
      await page
        .getByRole("alert")
        .getByText(/older version or changed identity/)
        .waitFor();
      await demo.click();
      await table
        .getByRole("row", { name: /Evaluate/ })
        .getByText("Compatible with supplied terms")
        .waitFor();
    }
    assert.deepEqual(apiRequests, []);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Dataset rights verified at " + width + "px");
  }
} finally {
  await browser.close();
}
