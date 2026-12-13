// #123: WEB_TEST_URL=http://127.0.0.1:3288 node scripts/fraud-alert-review-browser-check.mjs
// Investigator flow on the retained GF-M10 delayed-label trace: evidence, refusal without
// evidence, inconclusive finding, delayed adjudication kept apart, and the unchanged ledger.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL || "http://127.0.0.1:3288";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const writes = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    await page.goto(origin + "/models/fraud-graph", { waitUntil: "networkidle" });
    const review = page.getByRole("region", { name: "Investigator alert review" });
    const ledger = review.getByRole("region", { name: "Evaluation ledger" });
    const ledgerText = /Reviewed alerts\s*3[\s\S]*True positives\s*1[\s\S]*False-positive reviews\s*1[\s\S]*Unlabelled reviews\s*1/;
    assert.match(await ledger.innerText(), ledgerText);
    assert.match(await review.getByRole("link", { name: "Read the pinned GF-M10 development trace and limitations" }).getAttribute("href"),
      /d1820673c207b4b050499e1a0a456c20ce104f07\/platform\/evaluation\/GFM10-DEVELOPMENT-TRACE\.md$/);

    const h = review.getByRole("region", { name: "Alert 1: T_H" });
    assert.match(await h.getByRole("list", { name: "Evidence for T_H" }).innerText(), /rule:sharedDevice: H2_D, H3_D, H_D[\s\S]*rule:sharedAccount: H_H2/);
    const b = review.getByRole("region", { name: "Alert 3: T_B" });
    assert.match(await b.innerText(), /No admitted adjudication[\s\S]*Awaiting review[\s\S]*No admitted evidence edges/);

    // No evidence: confirming and clearing are refused, the alert stays unresolved.
    await b.getByRole("button", { name: "Confirm fraud citing evidence" }).click();
    assert.match(await b.getByRole("alert").innerText(), /no admitted evidence edges\. A rule score of 0 is not evidence; the alert stays awaiting review/);
    await b.getByRole("button", { name: "Record not fraud citing evidence" }).click();
    assert.equal(await b.locator("[data-finding]").getAttribute("data-finding"), "awaiting_review");
    // Insufficient evidence is recorded as inconclusive and stays inconclusive.
    await b.getByRole("button", { name: "Insufficient evidence" }).click();
    assert.equal(await b.getByRole("alert").count(), 0);
    assert.equal(await b.locator("[data-finding]").getAttribute("data-finding"), "inconclusive");
    await b.getByRole("button", { name: "Confirm fraud citing evidence" }).click();
    assert.match(await b.getByRole("alert").innerText(), /stays inconclusive/);
    assert.equal(await b.locator("[data-finding]").getAttribute("data-finding"), "inconclusive");

    // Delayed adjudication at evaluation end: shown, not counted, finding unchanged.
    await b.getByRole("button", { name: "Receive delayed adjudication" }).click();
    assert.match(await b.innerText(), /Delayed adjudication received: fraud at 2026-11-02 09:30:00 UTC\. It arrived at or after evaluation end, so it is not counted/);
    assert.equal(await b.getByRole("button", { name: "Receive delayed adjudication" }).count(), 0);
    assert.equal(await b.locator("[data-finding]").getAttribute("data-finding"), "inconclusive");

    // Evidence-backed findings on the other alerts; ledger is unchanged throughout.
    await review.getByRole("region", { name: "Alert 2: T_M" }).getByRole("button", { name: "Confirm fraud citing evidence" }).click();
    await h.getByRole("button", { name: "Record not fraud citing evidence" }).click();
    assert.equal(await h.locator("[data-finding]").getAttribute("data-finding"), "not_fraud");
    assert.match(await ledger.innerText(), ledgerText);
    assert.match(await ledger.innerText(), /1 confirmed fraud · 1 not fraud · 1 inconclusive · 0 awaiting review/);

    // Reload discards page-local findings; nothing was persisted or sent.
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await b.locator("[data-finding]").getAttribute("data-finding"), "awaiting_review");
    const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(dimensions[0] <= dimensions[1] + 1, `Horizontal page overflow at ${width}px: ${dimensions}`);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    observations.push({ width, refusedWithoutEvidence: 3, inconclusive: "T_B", delayedLabelCounted: false, ledger: "3/1/1/1 unchanged", writes: 0 });
    await page.close();
  }
  console.log(JSON.stringify({ observations }, null, 2));
} finally {
  await browser.close();
}
