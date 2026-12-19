// #110: funding brief edit → review → retain, at desktop and phone widths.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-funding-brief";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
const requests = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("request", (request) => {
  if (request.method() !== "GET") requests.push(`${request.method()} ${request.url()}`);
});
const focusedId = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.textContent?.slice(0, 60));
const checks = [];
try {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/funding");
    const field = (label) => page.getByLabel(label, { exact: true });
    const review = page.getByRole("button", { name: "Review the brief" });

    // Invalid brief: empty rights and a malformed budget, with the rest filled in.
    await page.getByRole("button", { name: "Fill in the example brief" }).click();
    await field("Requested amount (USD)").fill("4k");
    await field("Ownership and rights").fill("");
    await review.click();
    const alert = page.getByRole("alert", { name: /problems to fix before review/ });
    await alert.getByRole("heading", { name: "2 problems to fix before review" }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "alert");
    const links = alert.getByRole("link");
    assert.deepEqual(
      (await links.allTextContents()).map((text) => text.split(":")[0]),
      ["Requested amount (USD)", "Ownership and rights"],
    );
    await links.nth(1).click();
    assert.equal(await focusedId(), "brief-rights");
    assert.equal(await field("Ownership and rights").getAttribute("aria-invalid"), "true");
    // Completed work is preserved.
    assert.match(await field("What will be delivered").inputValue(), /Receivables-lag/);
    if (width === 390) await page.screenshot({ path: `${output}/errors-${width}.png`, fullPage: true });
    else await alert.screenshot({ path: `${output}/errors-${width}.png` });

    await field("Ownership and rights").fill("Contributor licenses the code under Apache-2.0");
    await field("Requested amount (USD)").fill("4,000.50");
    await review.click();
    const heading = page.getByRole("heading", { name: "Review the brief: PRJ-014 · Task bounty · USD 4,000.50" });
    await heading.waitFor();
    assert.equal(await focusedId(), "brief-review");
    const terms = await page.locator("section[aria-labelledby=brief-review] dt").allTextContents();
    assert.deepEqual(terms, [
      "Type of funding", "What the work is about", "Requested amount (USD)", "What will be delivered", "Evidence of delivery",
      "Milestone and deadline", "Ownership and rights", "Who reviews the deliverable", "Changes and disputes",
    ]);
    await page.getByText("Who can see this brief:").first().waitFor();
    assert.equal(await page.locator("section[aria-labelledby=brief-title]").getByText(/membership|federation/i).count(), 0, "no invitation text on a funding brief");
    await page.screenshot({ path: `${output}/review-${width}.png`, fullPage: true });

    // Change returns to the exact field with the value intact.
    await page.getByRole("button", { name: "Change who reviews the deliverable" }).click();
    assert.equal(await focusedId(), "brief-reviewer");
    assert.equal(await field("Who reviews the deliverable").inputValue(), "Model owner for MDL-0007");
    await review.click();

    await page.getByRole("button", { name: "Retain this reviewed brief" }).click();
    const retained = page.getByRole("heading", { name: /^Retained as LOCAL-DRAFT-\d+$/ });
    await retained.waitFor();
    const id = (await retained.textContent()).replace("Retained as ", "");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "status");

    // Retaining the same scope and content again names the existing draft.
    await page.getByRole("button", { name: "Edit this brief again" }).click();
    assert.equal(await focusedId(), "brief-instrument");
    await field("Requested amount (USD)").fill("4000.50");
    await review.click();
    await page.getByRole("button", { name: "Retain this reviewed brief" }).click();
    await page.getByRole("heading", { name: `Already retained as ${id}` }).waitFor();
    await page.getByText("No duplicate was added.").waitFor();
    const kept = page.locator("section[aria-labelledby=brief-kept] details");
    assert.equal(await kept.count(), 1);
    assert.equal(await kept.locator("summary").textContent(), `${id} · PRJ-014 · Task bounty · USD 4,000.50`);
    await page.screenshot({ path: `${output}/retained-${width}.png`, fullPage: true });

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `horizontal overflow ${overflow}px at ${width}`);
    checks.push({ width, invalid: ["amount", "rights"], reviewed: "USD 4,000.50", retained: id, duplicate: "named existing", overflow });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((request) => !/\/_next\//.test(request)), []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, checks, nonGetRequests: requests.length }, null, 2));
  console.log(JSON.stringify(checks));
} finally {
  await browser.close();
}
