// G03-S10, S11 and S12: draft grant, save and review, and submission answers (#100, #85). Needs a running app in demo
// mode, for example:
//   GEFI_MODE=demo next build && next start -p 3518
//   WEB_TEST_URL=http://127.0.0.1:3518 CHROMIUM_EXECUTABLE_PATH=... node scripts/provider-sharing-browser-check.mjs
// Checks at 1440, 390 and 320 px: invalid saves focus the error summary (training, an expiry after the terms, an end
// before the start), a conflict with GRT-0044, a valid save announcing the computed dates and length with focus on
// the button, a recipient who left, the review table with a disabled submit and its reason, the "changed since
// review" state after editing the expiry, every submission answer with focus on its heading, the offline states, no
// horizontal page scroll and no write or API request.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3518";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const GRANT = `${base}/data/sharing/grant?dataset=DS-0131%401&method=direct-read`;
const REVIEW = `${base}/data/sharing/review?dataset=DS-0131%401`;
const ANSWERS = `${base}/data/sharing/submission?dataset=DS-0131`;
const checked = [];

async function noSidewaysScroll(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: page scrolls sideways by ${overflow}px`);
}
const focusedId = (page) => page.evaluate(() => document.activeElement?.id ?? "");
async function pressSave(page) {
  const save = page.getByRole("button", { name: "Save draft grant" });
  await save.focus();
  await page.keyboard.press("Enter");
}
async function hydrated(page) {
  await page.waitForFunction(() => !!document.querySelector("#grant-start") && Object.keys(document.querySelector("#grant-start")).some((k) => k.startsWith("__react")));
}

try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    const outbound = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (request.method() !== "GET" || url.pathname.startsWith("/api/")) outbound.push(`${request.method()} ${url.pathname}`);
    });

    // G03-S10 · editing
    await page.goto(GRANT);
    await page.getByRole("heading", { level: 1, name: "Who may use it, for what, until when" }).waitFor();
    await hydrated(page);
    await page.getByRole("heading", { name: "Nothing is saved yet" }).waitFor();
    assert.deepEqual(await page.locator(".kpi .kv").allInnerTexts(), ["Direct read in workspace", "30 Jun 2027 (UTC)", "202 days", "6 of 8"]);
    assert.equal(await page.locator("#grant-start").getAttribute("inputmode"), "numeric");
    await noSidewaysScroll(page, `${width} grant editing`);

    // purposeno: the option can be chosen and read, then fails on save.
    await page.getByLabel("Purpose").selectOption("training");
    await page.getByText("The option is listed so you can see it was considered").waitFor();
    await pressSave(page);
    const summary = page.getByRole("alert").filter({ hasText: "before the draft can be kept" });
    await summary.waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-labelledby") === "h-grant-problems");
    await summary.getByText(/Training is not permitted by the recorded terms/).waitFor();
    await summary.getByRole("button", { name: "Choose evaluation" }).click();
    assert.equal(await page.getByLabel("Purpose").inputValue(), "evaluation");

    // toolong: the typed date stays in the field.
    await page.getByLabel(/Access ends/).fill("2027-07-15");
    await pressSave(page);
    await summary.getByText(/You entered 15 Jul 2027\. The terms end on 30 Jun 2027, which is 202 days from today\./).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-labelledby") === "h-grant-problems");
    assert.equal(await page.getByLabel(/Access ends/).inputValue(), "2027-07-15");
    assert.equal(await page.getByRole("status").filter({ hasText: "Draft grant saved" }).count(), 0, "nothing saved");

    // end on or before the start: the message is on Access ends.
    await page.getByLabel(/Access starts/).fill("2027-01-10");
    await page.getByLabel(/Access ends/).fill("2027-01-05");
    await pressSave(page);
    await summary.getByRole("link", { name: /Access ends: Access must end after it starts \(10 Jan 2027\)/ }).waitFor();
    assert.equal(await page.locator("#grant-expiry").getAttribute("aria-invalid"), "true");
    await summary.getByRole("link", { name: /Access ends:/ }).click();
    assert.equal(await focusedId(page), "grant-expiry");

    // conflict with the active GRT-0044 (same recipients, purpose and four fields).
    await page.getByLabel(/Access starts/).fill("2026-12-10");
    await page.getByLabel(/Access ends/).fill("2027-03-31");
    await page.getByLabel("Fields").selectOption("subset");
    await pressSave(page);
    const conflict = page.getByRole("alert").filter({ hasText: "An active grant already covers this" });
    await conflict.getByText(/GRT-0044 \(active since 2 Dec 2026\)/).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-labelledby") === "h-grant-conflict");
    assert.equal(await conflict.getByRole("link", { name: "Open existing grants" }).getAttribute("href"), "/data/sharing/grants?dataset=DS-0131%401");

    // saved: announced with the computed dates and length; focus stays on the button.
    await page.getByLabel("Fields").selectOption("all");
    await pressSave(page);
    await page.getByRole("status").filter({ hasText: "10 Dec 2026 to 31 Mar 2027, 111 days" }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Save draft grant");
    assert.equal(await page.getByText(/GRT-0047|grant ID: /).count(), 0, "no grant ID is shown");
    if (width === 320) {
      const box = await page.getByRole("button", { name: "Save draft grant" }).boundingBox();
      const form = await page.locator("form").filter({ has: page.getByRole("button", { name: "Save draft grant" }) }).evaluate((f) => f.clientWidth - parseFloat(getComputedStyle(f).paddingLeft) - parseFloat(getComputedStyle(f).paddingRight));
      assert.ok(box.height >= 44 && box.width >= form - 1, "save button is full width and 44 px tall at 320");
    }
    await noSidewaysScroll(page, `${width} grant saved`);

    // G03-S11 · local review of that draft.
    await page.getByRole("link", { name: "Go to save and review" }).click();
    await page.getByRole("heading", { level: 1, name: "Save and review" }).waitFor();
    await page.getByRole("heading", { name: "This is a local draft review. Nothing has been submitted" }).waitFor();
    const contents = page.getByRole("region", { name: "Contents of the submission" });
    assert.equal(await contents.locator("tbody tr").count(), 5);
    await contents.locator("tbody tr").nth(4).getByText(/10 Dec 2026 to 31 Mar 2027, 111 days/).waitFor();
    const submit = page.getByRole("button", { name: "Submit for provider review" });
    assert.equal(await submit.isDisabled(), true);
    const reasonId = await submit.getAttribute("aria-describedby");
    assert.equal(await page.locator(`#${reasonId}`).innerText(), "GeFi cannot receive provider submissions yet. Nothing has been sent.");
    const tick = page.getByLabel("I have read all five parts and they are what I mean to submit");
    await tick.check();
    assert.equal(await submit.isDisabled(), true, "the tick does not enable an unavailable action");
    assert.equal(await page.locator("main").locator("button, a, input").last().evaluate((el) => el.textContent), "Submit for provider review");
    await noSidewaysScroll(page, `${width} review local`);

    // changed since review: "Edit the grant" opens G03-S10 with focus on its h1; edit the expiry and come back.
    // The draft lives in page memory, so both moves are inside the app, never a reload.
    let grantRow = contents.locator("tbody tr").nth(4);
    await grantRow.getByRole("link", { name: "Edit the grant" }).click();
    await page.waitForFunction(() => document.activeElement?.id === "h-sharing-grant");
    await page.getByRole("status").filter({ hasText: "Draft grant kept for this visit" }).waitFor();
    await page.getByLabel(/Access ends/).fill("2027-02-28");
    await pressSave(page);
    await page.getByRole("status").filter({ hasText: "10 Dec 2026 to 28 Feb 2027, 80 days" }).waitFor();
    await page.getByRole("link", { name: "Go to save and review" }).click();
    await page.getByRole("heading", { name: "The draft changed after you last reviewed it" }).waitFor();
    await page.getByRole("status").filter({ hasText: "The confirmation tick was cleared" }).waitFor();
    assert.equal(await tick.isChecked(), false);
    grantRow = contents.locator("tbody tr").nth(4);
    await grantRow.getByText("Changed", { exact: true }).waitFor();
    await grantRow.getByText(/80 days/).waitFor();
    await page.getByRole("button", { name: "I have read the changes" }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("type") === "checkbox");
    assert.equal(await tick.isDisabled(), false);
    await noSidewaysScroll(page, `${width} review changed`);

    // Nothing is in browser storage, and a reload discards the draft.
    assert.equal(await page.evaluate(() => sessionStorage.length + localStorage.length), 0, "no browser storage is used");
    await page.reload();
    await page.getByRole("heading", { name: "No draft grant on this visit" }).waitFor();
    await page.goto(GRANT);
    await hydrated(page);
    await page.getByRole("heading", { name: "Nothing is saved yet" }).waitFor();

    // G03-S10 · a recipient who left PRJ-014.
    await page.goto(`${GRANT}&state=notmember`);
    await page.getByRole("alert").filter({ hasText: "A recipient is no longer a member of PRJ-014" }).getByText(/Tomás Vidal was in your draft/).waitFor();
    await page.getByRole("button", { name: "Continue with Ana Ribeiro" }).waitFor();

    // G03-S12 · every answer selects its panel and moves focus to its heading.
    await page.goto(ANSWERS);
    await page.getByRole("heading", { level: 1, name: "What the service answered" }).waitFor();
    await page.getByRole("heading", { name: "Nothing has been sent" }).waitFor();
    const table = page.getByRole("region", { name: "Write answers and recoveries" });
    assert.equal(await table.locator("tbody tr").count(), 12);
    const labels = await table.locator("tbody th").evaluateAll((cells) => cells.map((c) => c.firstChild.textContent));
    const which = width === 1440 ? labels : [labels[0], labels[1], labels[9]];
    for (const label of which) {
      await table.getByRole("link", { name: `Show “${label}”` }).click();
      await page.waitForURL((url) => url.searchParams.has("answer"));
      await page.waitForFunction(() => document.activeElement?.id === "answer");
      const role = await page.locator("#answer").evaluate((h) => h.closest("section").getAttribute("role"));
      assert.equal(role, label === "Acknowledged" ? "status" : "alert", `${label} panel role`);
      assert.equal(await page.locator("section:has(#answer)").getByRole("link").count(), 1, `${label}: one action`);
    }
    if (width === 320) {
      const code = table.getByText("dataset_provider_permission_required", { exact: true });
      const box = await code.boundingBox();
      assert.ok(box.x + box.width <= 320, "long code stays visible at 320");
    }
    await noSidewaysScroll(page, `${width} answers`);
    await page.goto(`${ANSWERS}&answer=granted`);
    await page.getByRole("alert").filter({ hasText: "Answer unavailable" }).waitFor();

    // Offline: the browser's own signal.
    await page.goto(REVIEW);
    await page.getByRole("region", { name: "Contents of the submission" }).waitFor();
    await page.waitForFunction(() => document.querySelector("#h-review-state") !== null);
    await context.setOffline(true);
    await page.getByRole("heading", { name: "You are offline" }).waitFor();
    await page.getByText("Nothing can be sent. The draft review stays complete and readable in this browser.").waitFor();
    await context.setOffline(false);

    assert.deepEqual(errors, [], `${width}: page errors`);
    assert.deepEqual(outbound, [], `${width}: no write or API request`);
    checked.push(width);
    await context.close();
  }
  console.log(`provider sharing browser check passed at ${checked.join(", ")} px`);
} finally {
  await browser.close();
}
