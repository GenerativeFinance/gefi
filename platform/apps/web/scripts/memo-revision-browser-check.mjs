// Browser readback of the synthetic owner-service captures from the #833 fixture.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/gfm77-memo-revision-readback.json", import.meta.url), "utf8"));
const scope = { organizationId: fixture.tenant, userId: "e1890000-0000-4000-8000-000000000002", roles: ["reviewer"], projectIds: [fixture.project] };
const records = Object.fromEntries([fixture.before, fixture.after, fixture.missing].map(row => [row.id, row]));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 920 } });
    const errors = [];
    const generativeMethods = [];
    let superseded = false;
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/api/workspace/access", route => route.fulfill({ json: scope }));
    await page.route("**/api/control/v1/generative/**", async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      generativeMethods.push(request.method());
      if (path.endsWith("/attempts")) return route.fulfill({ json: fixture.history });
      const id = path.split("/").at(-1);
      if (superseded && id === fixture.before.id) return route.fulfill({ status: 409, json: { error: fixture.stale } });
      if (records[id]) return route.fulfill({ json: records[id] });
      return route.fulfill({ status: 404, json: { error: "grounded_record_not_found" } });
    });

    const reader = id => `${base}/reports/documents?project=${fixture.project}&draft=${id}`;
    if (width === 1440) {
      await page.goto(base + "/reports");
      await page.getByRole("link", { name: "Read source-bound documents" }).press("Enter");
      await page.getByRole("heading", { name: "Source-bound documents", exact: true }).waitFor();
    }
    // Without a reference the page says where documents come from. The two fields open on request and find the document.
    await page.goto(base + "/reports/documents");
    const main = page.locator("#workspace-main");
    await main.getByRole("heading", { name: "Open a saved document", exact: true }).waitFor();
    await main.getByRole("status").getByText("Choose a project under “I have a document reference”.", { exact: true }).waitFor();
    const reference = main.getByLabel("Document reference");
    assert.equal(await reference.isVisible(), false);
    await main.getByText("I have a document reference", { exact: true }).press("Enter");
    await main.getByRole("combobox", { name: /^Project/ }).selectOption(fixture.project);
    await reference.and(page.locator(":enabled")).fill(fixture.after.id.slice(0, 8));
    await reference.press("Enter");
    await main.getByRole("status").getByText("Enter the complete document reference: 36 characters, with its hyphens.", { exact: true }).waitFor();
    assert.equal(await reference.evaluate(field => field === document.activeElement), true);
    await reference.fill(fixture.after.id);
    await reference.press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "document-heading");
    assert.equal(new URL(page.url()).searchParams.get("draft"), fixture.after.id);
    assert.equal(await reference.isVisible(), false, "the fields close once the document is open");
    await main.getByText("Change saved document selection", { exact: true }).waitFor();

    await page.goto(reader(fixture.after.id));
    const compare = page.getByRole("region", { name: "Compare memo revisions" });
    await compare.getByLabel("Earlier memo revision ID").fill(fixture.before.id);
    await compare.getByRole("button", { name: "Compare revisions" }).press("Enter");
    await compare.getByText(fixture.before.id + " · Review approved", { exact: true }).waitFor();
    await compare.getByText(fixture.after.id + " · Review approved", { exact: true }).waitFor();
    const leverage = compare.getByRole("row", { name: /^covenant-max-leverage / });
    await leverage.getByText("4 ratio", { exact: true }).waitFor();
    await leverage.getByText("3 ratio", { exact: true }).waitFor();
    const citations = leverage.getByText("Source citation · risk / covenant-max-leverage", { exact: true });
    await citations.first().press("Enter");
    await citations.last().press("Enter");
    await leverage.getByText("financial-v1", { exact: true }).waitFor();
    await leverage.getByText("financial-v2", { exact: true }).waitFor();
    const sourceDigests = [fixture.before, fixture.after].map(row =>
      row.sources.find(source => source.sourceId === "risk").receipt.artifact.sha256);
    for (const digest of sourceDigests) await leverage.getByText(digest, { exact: true }).waitFor();
    await page.getByRole("checkbox", { name: "Require an approved revision" }).waitFor();
    assert.equal(await page.getByRole("checkbox", { name: "Require an approved revision" }).isChecked(), true);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `${width}px viewport overflowed by ${overflow}px`);
    superseded = true;
    await compare.getByRole("button", { name: "Compare revisions" }).press("Enter");
    await compare.getByRole("alert").getByText(/Earlier revision unavailable.*superseded or changed source/).waitFor();
    assert.equal(await compare.getByRole("region", { name: "Changed memo claims" }).count(), 0);
    assert.equal(await compare.getByText(sourceDigests[0], { exact: true }).count(), 0);

    await page.goto(reader(fixture.missing.id));
    await page.getByText("Unavailable · missing source page", { exact: true }).first().waitFor();
    assert.equal(await page.getByRole("button", { name: "Record approval" }).isDisabled(), true);
    assert.deepEqual([...new Set(generativeMethods)], ["GET"]);
    assert.deepEqual(errors, []);
    results.push({ width, earlier: fixture.before.id, selected: fixture.after.id, sourceDigests,
      missingPage: true, superseded: 409, comparisonMethods: ["GET"], overflow });
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(results));
