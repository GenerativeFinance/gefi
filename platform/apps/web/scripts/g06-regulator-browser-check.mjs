// G06 · Regulator and reviewer workflow (platform/docs/design/g01-g10/g06-regulator.md).
// Run against a demo build: WEB_TEST_URL=http://127.0.0.1:3606 CHROMIUM_EXECUTABLE_PATH=... node scripts/g06-regulator-browser-check.mjs
// Checks at 1440, 390 and 320 px: the reviewer journey, every design state of the 14 screens (one h1, no horizontal
// overflow, no page errors), search and keyboard behaviour, held write actions inert, local exports, and no non-GET request.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3606";
const data = JSON.parse(readFileSync(new URL("../src/lib/m8/g06-regulator.json", import.meta.url), "utf8"));
const ROUTES = {
  entry: "/governance", queue: "/governance/audits", scope: "/governance/audits/new", modelaudit: "/governance/audits/AUD-0061",
  dataaudit: "/governance/audits/AUD-0062", evidence: "/governance/audits/AUD-0062/evidence", triage: "/governance/issues",
  resolution: "/governance/issues/ISS-0032", standards: "/governance/standards", comms: "/governance/communications",
  permissions: "/governance/roles", activity: "/admin/activity", analytics: "/governance/analytics", external: "/governance/external",
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    const errors = [], writes = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => { if (r.method() !== "GET" && r.method() !== "HEAD") writes.push(`${r.method()} ${r.url()}`); });
    const noOverflow = async (where) => {
      const d = await page.evaluate(() => ({ w: window.innerWidth, s: document.documentElement.scrollWidth }));
      assert.ok(d.s <= d.w, `${where} @${width}: scrollWidth ${d.s} > ${d.w}`);
    };
    const oneH1 = async (where) => assert.equal(await page.locator("h1").count(), 1, `${where} @${width}: h1 count`);
    const focusedText = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");

    // 1. Every screen and every design state.
    let states = 0;
    for (const [key, screen] of Object.entries(data.screens)) {
      for (const st of screen.states) {
        await page.goto(`${base}${ROUTES[key]}?state=${st.key}`);
        const scope = page.locator(`[data-g06-screen="${screen.id}"]`);
        await scope.getByRole("heading", { name: st.title, exact: true }).waitFor();
        await oneH1(`${key}.${st.key}`);
        await noOverflow(`${key}.${st.key}`);
        if (st.key !== screen.states[0].key) await scope.getByText("Demo state · design example, no service answered").waitFor();
        states++;
      }
    }

    // 2. Journey: governance entry → audit queue.
    await page.goto(base + "/governance");
    const entry = page.locator("#g06-review");
    await entry.getByRole("heading", { name: "You are reviewing as an internal reviewer" }).waitFor();
    await entry.getByRole("link", { name: "Open the audit queue", exact: true }).first().click();
    await page.getByRole("heading", { level: 1, name: "Audit queue" }).waitFor();

    // Search: count announced, Escape clears, no-match offers Clear filter which returns focus to the field.
    const search = page.getByLabel("Find an audit by ID, subject or person");
    await search.fill("bank");
    await page.getByRole("status").filter({ hasText: "1 of 6 audits match “bank”" }).waitFor();
    assert.equal(await page.locator("table.tbl tbody tr").count(), 1);
    await search.press("Escape");
    await page.getByRole("status").filter({ hasText: /^6 of 6 audits$/ }).waitFor();
    // Tab order: search → table region → first row action.
    await search.focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "region");
    await page.keyboard.press("Tab");
    assert.equal(await focusedText(), "Open AUD-0060");
    await search.fill("zzz");
    await page.getByText("No audits match “zzz”.").waitFor();
    await page.getByRole("button", { name: "Clear filter" }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "search");
    assert.equal(await page.locator("table.tbl tbody tr").count(), 6);
    // A row on the same screen opens its state and moves focus to the state heading.
    await page.getByRole("button", { name: "Open AUD-0060" }).click();
    await page.getByRole("heading", { name: "AUD-0060 is 6 days past its due date" }).waitFor();
    assert.match(await focusedText(), /AUD-0060 is 6 days past/);
    assert.match(page.url(), /state=overdue/);

    // 3. Model audit: chart → exact table moves focus to the caption.
    await page.goto(base + "/governance/audits");
    await page.getByRole("link", { name: "Open AUD-0061" }).click();
    await page.getByRole("heading", { level: 1, name: /Model audit AUD-0061/ }).waitFor();
    await page.getByRole("button", { name: "Exact values table" }).click();
    assert.match(await focusedText(), /exact values/);
    const exact = await page.getByRole("region", { name: /exact values, scrollable/ }).innerText();
    assert.ok(exact.includes("−258,662") && exact.includes("+35,778"), "signed exact values");
    await noOverflow("modelaudit table");

    // 4. Start an audit: the author cannot be the reviewer; a valid draft goes to review, recording is held.
    await page.goto(base + "/governance/audits/new");
    await page.getByLabel("Reviewer", { exact: true }).selectOption("Ana Ribeiro (author of RUN-2292)");
    await page.getByRole("button", { name: "Review this audit" }).click();
    await page.locator("form").getByRole("alert").waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent?.includes("Nothing was saved")); // Focus moves just after the alert appears.
    assert.match(await focusedText(), /Nothing was saved: Reviewer/);
    await page.getByLabel("Reviewer", { exact: true }).selectOption("Tomás Weber");
    await page.getByRole("button", { name: "Review this audit" }).click();
    await page.getByRole("heading", { name: "Check what will be recorded" }).waitFor();
    await page.getByText("Checked in this browser. Nothing has been recorded or sent").waitFor();
    const record = page.getByRole("button", { name: "Record the audit" });
    assert.equal(await record.getAttribute("aria-disabled"), "true");
    await record.focus();
    await page.keyboard.press("Enter");
    assert.match(await focusedText(), /Nothing is recorded/);
    await page.getByRole("heading", { name: "Check what will be recorded" }).waitFor();

    // 5. Sending is held on evidence requests and communications; in-flight states offer no working "check" that
    // would lead to "Action recorded" or "Delivered".
    for (const [route, cta, why] of [["/governance/audits/new?state=pending", "Check the outcome", /Nothing was recorded/], ["/governance/issues/ISS-0032?state=recording", "Check the outcome", /Nothing was recorded/], ["/governance/communications?state=queued", "Check for a receipt", /Nothing was sent or delivered/]]) {
      await page.goto(base + route);
      const b = page.getByRole("button", { name: cta, exact: true });
      assert.equal(await b.getAttribute("aria-disabled"), "true", route);
      const before = await page.locator("[data-g06-screen] h2").first().textContent();
      await b.focus(); await page.keyboard.press("Enter");
      assert.equal(await page.locator("[data-g06-screen] h2").first().textContent(), before, route);
      assert.match(await focusedText(), why, route);
    }
    for (const [route, cta] of [["/governance/audits/AUD-0062/evidence?state=review", "Send the request"], ["/governance/communications?state=review", "Send the message"], ["/governance/communications?state=failed", "Try again (attempt 2 of 3)"]]) {
      await page.goto(base + route);
      const b = page.getByRole("button", { name: cta, exact: true });
      assert.equal(await b.getAttribute("aria-disabled"), "true", cta);
      await b.focus(); await page.keyboard.press("Enter");
      assert.match(await focusedText(), /Nothing is sent/, cta);
    }

    // 6. Issues: triage form stays a local check; nothing is recorded.
    await page.goto(base + "/governance/issues");
    await page.getByLabel("Find an issue by ID, audit, owner or word").fill("leakage");
    await page.getByRole("status").filter({ hasText: "1 of 7 issues match “leakage”" }).waitFor();
    await page.getByRole("button", { name: "Check triage for ISS-0034" }).click();
    await page.getByText("Checked in this browser. Nothing was recorded").waitFor();
    const triageRecord = page.getByRole("button", { name: "Record triage for ISS-0034" });
    assert.equal(await triageRecord.getAttribute("aria-disabled"), "true");
    await triageRecord.focus(); await page.keyboard.press("Enter");
    assert.match(await focusedText(), /Nothing is recorded/);
    await page.getByRole("heading", { name: "ISS-0034 has no severity, owner or due date" }).waitFor();

    // A record button that leads to the state already shown moves to its heading at once, and never while typing later.
    await page.goto(base + "/governance/issues");
    const triage = page.getByRole("button", { name: /^Triage ISS-0034/ });
    await triage.click();
    const shownState = await focusedText();
    await triage.click();
    assert.equal(await focusedText(), shownState, "pressed again, focus is on the state's heading");
    const issueSearch = page.getByLabel("Find an issue by ID, audit, owner or word");
    await issueSearch.pressSequentially("ISS");
    assert.equal(await issueSearch.inputValue(), "ISS", "typing keeps the focus");

    // 7. External access is a held decision panel; only a local draft pack can be downloaded.
    await page.goto(base + "/governance/external");
    const grant = page.getByRole("button", { name: "Grant external access" });
    assert.equal(await grant.getAttribute("aria-disabled"), "true");
    assert.match(await page.locator(`#${await grant.getAttribute("aria-describedby")}`).innerText(), /Nothing is granted, sent or filed/);
    const [pack] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download a local audit pack/ }).click()]);
    assert.equal(pack.suggestedFilename(), "audit-pack-AUD-0061-draft.json");
    await page.getByRole("heading", { name: "Audit pack saved to this device" }).waitFor();

    // 8. Analytics export: local CSV, and nothing to export for an empty window.
    await page.goto(base + "/governance/analytics");
    const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export these figures" }).click()]);
    assert.equal(csv.suggestedFilename(), "review-figures-2026-09-01-to-2026-12-10-draft.csv");
    await page.getByRole("heading", { name: "Figures saved to this device" }).waitFor();
    // Unavailable figures: export is held, no file is created and the state does not change.
    await page.goto(base + "/governance/analytics?state=unavailable");
    const heldExport = page.getByRole("button", { name: "Export these figures" });
    assert.equal(await heldExport.getAttribute("aria-disabled"), "true");
    let unexpected = null;
    page.once("download", (d) => { unexpected = d.suggestedFilename(); });
    await heldExport.focus(); await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    assert.equal(unexpected, null, "no file while figures are unavailable");
    assert.match(await focusedText(), /nothing to export/);
    await page.getByRole("heading", { name: "Figures unavailable" }).waitFor();
    await page.goto(base + "/governance/analytics?state=nodata");
    await page.getByRole("button", { name: "Export these figures" }).click();
    await page.getByRole("heading", { name: "No figures to export for 1 Jun – 31 Aug 2026" }).waitFor();

    // 9. Existing pages keep one h1 and link into the board.
    await page.goto(base + "/admin");
    await page.getByRole("link", { name: "Review roles and what each can do" }).click();
    await page.getByRole("heading", { level: 1, name: "Review roles and what each can do" }).waitFor();
    await page.goto(base + "/admin/activity?state=confirmed");
    await page.locator("#g06-review").getByRole("heading", { name: /14 events you can view/ }).waitFor();
    await oneH1("admin/activity");

    assert.deepEqual(writes, [], `non-GET requests @${width}`);
    assert.deepEqual(errors, [], `page errors @${width}`);
    results.push({ width, states, journey: true, search: true, heldInert: true, exports: true, writes: writes.length, errors: errors.length });
    await context.close();
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
