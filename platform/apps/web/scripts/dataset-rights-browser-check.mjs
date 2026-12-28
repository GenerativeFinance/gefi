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
const register = JSON.parse(
  readFileSync(
    new URL("../src/lib/m8/data-source-register-observed.json", import.meta.url),
    "utf8",
  ),
);
const CURRENT_DECISION = /^Read the current decision for a stored snapshot \(signed-in, service-backed/;
const noOverflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

// The repository's committed source-terms register on /data/rights (#1252): its own headed section, six rows read
// from the committed record, words for every state and no control. The table names no repository file and no issue; the
// closed file list below it holds both, word for word.
const TERMS_IN_WORDS = {
  "eng28-synthetic-cashflow-generator": "Repository-authored generator; GeFi proprietary licence.",
  "operator-cash-fixture": "Repository-authored fictional figures; GeFi proprietary licence.",
};
async function checkRegister(page) {
  const section = page.getByTestId("source-register");
  await section
    .getByRole("heading", { name: "Registered sources and what their terms permit" })
    .waitFor();
  await section
    .getByText("Repository\u2019s committed register \u00b7 not a licence or a current permission")
    .waitFor();
  await section.getByText("No legal review has taken place for any source.").waitFor();
  const rows = section.locator('[data-testid^="source-register-row-"]');
  assert.equal(register.entries.length, 6);
  assert.equal(await rows.count(), 6, "one row for each register entry");
  for (const entry of register.entries) {
    const row = section.getByTestId("source-register-row-" + entry.id);
    assert.equal(await row.getAttribute("id"), "source-" + entry.id);
    // One recorded name ends with a file name. The row leaves it out; the closed file list still names the file.
    const [, name, file] = /^(.*?)(?: \((\S+\.mjs)\))?$/.exec(entry.name);
    await row.getByText(name, { exact: true }).waitFor();
    if (file) assert.ok((await section.getByTestId("source-register-file-" + entry.id).textContent()).includes(file), entry.id + ": file");
    await row.getByText("Not reviewed", { exact: true }).waitFor();
    await row.getByText("Owner decision: recorded as answered", { exact: true }).waitFor();
    assert.match(
      await section.getByTestId("source-register-file-" + entry.id).textContent(),
      /Recorded note on owner decision #1257: /,
    );
    await row.getByText("Not withdrawn", { exact: true }).waitFor();
    assert.equal(
      await row.getByText("Permits nothing", { exact: true }).count(),
      entry.kind === "public" ? 1 : 0,
      entry.id + ": only a public source reads Permits nothing",
    );
    if (entry.terms.url) {
      const link = section.getByTestId("source-register-terms-" + entry.id);
      assert.equal(await link.getAttribute("href"), entry.terms.url);
      const box = await link.boundingBox();
      assert.ok(box && box.height >= 44, entry.id + ": terms link is a 44px target");
    } else {
      await row.getByText(TERMS_IN_WORDS[entry.id] ?? entry.terms.reference, { exact: true }).waitFor();
      const recorded = await section.getByTestId("source-register-file-" + entry.id).textContent();
      assert.ok(recorded.includes("Recorded reference for the terms: " + entry.terms.reference), entry.id + ": recorded reference");
    }
  }
  await section
    .getByTestId("source-register-row-operator-cash-fixture")
    .getByText("Written by this repository, synthetic; not a legal review.")
    .waitFor();
  await section
    .getByTestId("source-register-row-tenant-supplied")
    .getByText("Upper limit; each dataset's own policy grants within it; not a customer agreement.")
    .waitFor();
  assert.equal(await section.getByRole("button").count(), 0, "the register offers no control");
  assert.equal(await section.locator("form, input, select, textarea").count(), 0);
  await section.getByTestId("source-register-unavailable-actions").getByText("Buy, request or grant a licence.").waitFor();
  assert.equal(await page.getByTestId("source-register-unavailable").count(), 0);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 768, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const apiRequests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/"))
        apiRequests.push(request.url());
    });
    await page.goto(base + "/data");
    // The demo catalogue links to the signed-in page that reads a current decision, and keeps its demo label.
    const fromData = page.getByRole("link", { name: CURRENT_DECISION });
    assert.equal(await fromData.getAttribute("href"), "/workspace/datasets");
    assert.match(
      await fromData.innerText(),
      /needs project access, may be unavailable, and does not cover these demo rows/,
    );
    await page.getByText(/Synthetic catalogue; labelled local demo\./).first().waitFor();
    assert.ok(await noOverflow(page), "/data has no horizontal overflow with the added link");
    await page.getByRole("link", { name: "Check dataset rights" }).click();
    await page.getByRole("heading", { level: 1, name: "Dataset rights preview" }).waitFor();
    await page.getByText(/it is\s+not a current permission from the service/).waitFor();
    await page.getByText("Browser preview \u00b7 not current authorization", { exact: true }).waitFor();
    const onward = page.getByRole("link", { name: CURRENT_DECISION });
    assert.equal(await onward.getAttribute("href"), "/workspace/datasets");
    const onwardBox = await onward.boundingBox();
    assert.ok(onwardBox && onwardBox.height >= 44, "the onward link is a 44px target");
    await page
      .getByText(/It covers only snapshots stored in a project, not the file previewed here, and the service may be\s+unavailable\./)
      .waitFor();
    await checkRegister(page);
    assert.ok(await noOverflow(page), "/data/rights has no horizontal overflow with the register");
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
        .getByText(/another provider or project/)
        .waitFor();
      assert.equal(await preview.count(), 0);
      const tampered = structuredClone(example);
      tampered.snapshot.snapshotDigest = "0".repeat(64);
      await upload(tampered);
      await page
        .getByRole("alert")
        .getByText("The file could not be checked")
        .waitFor();
      assert.equal(await preview.count(), 0);
      assert.ok(
        await inspect.evaluate((element) => element === document.activeElement),
        "focus stays on the control that caused the error",
      );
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
    // G03-S06: the bundled provider example, terms not active, and a snapshot with no recorded terms.
    const bundled = page.getByRole("button", { name: "Load the bundled example" });
    await demo.focus();
    await page.keyboard.press("Tab");
    assert.ok(await bundled.evaluate((element) => element === document.activeElement));
    await page.keyboard.press("Enter");
    await preview
      .getByRole("heading", { name: "The recorded terms permit internal analysis on 10 Dec 2026" })
      .waitFor();
    await preview.getByText("Not evaluated", { exact: false }).first().waitFor();
    await table
      .getByRole("row", { name: /Evaluate/ })
      .getByText("Aggregate metrics", { exact: true })
      .waitFor();
    await preview.getByRole("link", { name: "Choose a sharing method" }).waitFor();
    await date.fill("2027-07-15");
    await preview
      .getByRole("heading", { name: "The terms are not active on the date you chose" })
      .waitFor();
    assert.equal(
      await table.getByText(/^Permitted/).count(),
      0,
      "every use is Not permitted while the terms are not active",
    );
    await preview.getByRole("button", { name: "Return to 10 Dec 2026" }).click();
    await preview
      .getByRole("heading", { name: "The recorded terms permit internal analysis on 10 Dec 2026" })
      .waitFor();
    assert.equal(await date.inputValue(), "2026-12-10");
    await page
      .getByRole("button", { name: "Open SNP-0029 Bank statement (no recorded terms)" })
      .click();
    await page
      .getByRole("heading", { name: "SNP-0029 Bank statement has no recorded terms" })
      .waitFor();
    // The committed register below the preview is a table of its own and stays; the preview shows no uses table.
    assert.equal(
      await page.locator("table:not([data-source-register])").count(),
      0,
      "rights unknown shows no uses table",
    );
    assert.equal(await table.count(), 0);
    assert.equal(await page.locator("table[data-source-register]").count(), 1);
    assert.equal(await preview.count(), 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(apiRequests, []);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Dataset rights verified at " + width + "px");
  }
  // 200% zoom equivalent: 720 CSS px wide at deviceScaleFactor 2 is the 1440 viewport at 200%.
  const zoom = await browser.newPage({
    viewport: { width: 720, height: 450 },
    deviceScaleFactor: 2,
  });
  await zoom.goto(base + "/data/rights");
  await checkRegister(zoom);
  assert.ok(await noOverflow(zoom), "/data/rights has no horizontal overflow at 200% zoom");
  await zoom.getByRole("link", { name: CURRENT_DECISION }).waitFor();
  await zoom.close();
  console.log("Source-terms register verified at 200% zoom");
} finally {
  await browser.close();
}
