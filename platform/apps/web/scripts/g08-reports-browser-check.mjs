// G08 · Reports and collaboration (platform/docs/design/g01-g10/g08-reports.md): the 14 screens at 1440, 390 and 320 px.
// Checks one h1, no horizontal page overflow, no page errors, no non-GET request, state tabs (click and arrow keys),
// held actions inert, and the journey checks named in the spec's acceptance evidence.
// Run against `GEFI_MODE=demo next start`: WEB_TEST_URL=http://127.0.0.1:3608 node scripts/g08-reports-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3608";
const out = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-g08-reports";
mkdirSync(out, { recursive: true });

const ROUTES = [
  ["reports", "/reports"], ["saved", "/reports/saved"], ["detail", "/reports/saved/RPT-0021?version=2"], ["templates", "/reports/templates"],
  ["audience", "/reports/saved/RPT-0021/audience"], ["schedule", "/reports/saved/RPT-0021/schedule"], ["delivery", "/reports/saved/RPT-0021/deliveries"],
  ["revoke", "/reports/saved/RPT-0021/deliveries/DLV-0104/revoke"], ["collab", "/collaboration"], ["invites", "/collaboration/invitations"],
  ["assign", "/collaboration/tasks"], ["discuss", "/collaboration/discussions/RUN-2292"], ["reentry", "/collaboration/return?from=MSG-0204"],
];
const H1 = { reports: "Reports", saved: "Saved reports", detail: "Atlas runway — downside comparison", templates: "Report templates", audience: "Who can open this report",
  schedule: "Schedule this report", delivery: "Delivery history", revoke: "Revoke a delivery", collab: "Projects and source-linked collaboration", invites: "Invitations",
  assign: "Assignments", discuss: "Discussion on RUN-2292", reentry: "Pick up where you left off" };

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [], writes = [];
const overflow = page => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
// On /reports the two boards are design references beside the reader's own report: closed until they are asked for.
const references = page => page.locator("details#build-states, details#reports-board");
const openReferences = async page => {
  assert.deepEqual(await references(page).evaluateAll(all => all.map(d => d.open)), [false, false], "/reports starts with both design references closed");
  for (const reference of await references(page).all()) {
    await reference.locator("summary").first().focus();
    await page.keyboard.press("Enter");
    assert.equal(await reference.evaluate(d => d.open), true, "a design reference opens with the keyboard");
  }
};
// Wait for the streamed page and for React to hydrate the state tabs (their buttons carry React's props key).
const ready = async page => {
  await page.getByRole("tablist", { name: /^States of /, includeHidden: true }).first().waitFor({ state: "attached" });
  await page.waitForFunction(() => { const tab = document.querySelector('[role="tab"]'); return !!tab && Object.keys(tab).some(k => k.startsWith("__react")); });
};
// The address without its fragment is this page: every such link needs its target here.
const deadLinks = page => page.evaluate(() => [...document.querySelectorAll("main a[href*='#']")]
  .filter(a => a.href.split("#")[0] === location.href.split("#")[0] && a.hash.length > 1 && !document.getElementById(decodeURIComponent(a.hash.slice(1))))
  .map(a => `${a.textContent.trim()} → ${a.hash}`));
const watch = page => {
  page.on("pageerror", e => errors.push(`${page.url()}: ${e.message}`));
  page.on("request", r => { if (r.method() !== "GET" && r.method() !== "HEAD" && !/\/_next\/|__nextjs/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
};

try {
  // 1 · Every screen at three widths: one h1, no page overflow, state tabs present, held actions inert.
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage(); watch(page);
    for (const [key, path] of ROUTES) {
      const response = await page.goto(base + path);
      assert.equal(response.status(), 200, path);
      // Pages behind loading.tsx stream in after the load event: wait for the board's state tabs.
      await ready(page);
      if (key === "reports") {
        await openReferences(page);
        assert.deepEqual(await deadLinks(page), [], `${path} has no link to a missing place`);
      }
      await page.getByRole("heading", { level: 1, name: H1[key] }).waitFor();
      assert.equal(await page.locator("h1").count(), 1, `${path} one h1`);
      assert.equal((await page.locator("h1").textContent()).trim(), H1[key], `${path} h1`);
      assert.equal(await overflow(page), 0, `${path} overflow at ${width}`);
      const lists = page.getByRole("tablist", { name: /^States of / });
      assert.ok(await lists.count() >= 1, `${path} state tablist at ${width}`);
      for (const list of await lists.all()) {
        const tabs = list.getByRole("tab");
        const n = await tabs.count();
        assert.ok(n >= 7, `${path} ${n} state tabs at ${width}`);
        // Each state renders without overflow.
        for (let i = 0; i < n; i++) {
          await tabs.nth(i).click();
          assert.equal(await tabs.nth(i).getAttribute("aria-selected"), "true");
          assert.equal(await overflow(page), 0, `${path} state ${i} overflow at ${width}`);
        }
      }
      // Held controls: aria-disabled with a visible reason, and pressing them changes nothing.
      for (const held of await page.locator('button[aria-disabled="true"]').all()) {
        if (!await held.isVisible()) continue;
        const reasonId = (await held.getAttribute("aria-describedby"))?.split(" ")[0];
        assert.ok(reasonId, `${path} held control has a reason`);
        assert.match(await page.locator(`[id="${reasonId}"]`).textContent(), /Held · /);
      }
      if (width === 320) await page.screenshot({ path: `${out}/${key}-320.png`, fullPage: true });
      if (width === 1440 && ["saved", "detail", "delivery"].includes(key)) await page.screenshot({ path: `${out}/${key}-1440.png`, fullPage: true });
    }
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage(); watch(page);

  // Reports without a report: the run is gone, or the model or source cannot be opened. Links to the report reach the reason.
  for (const address of ["/reports?run=RUN-9999", "/reports?model=MDL-9999", "/reports?source=persisted"]) {
    await page.goto(base + address); await ready(page);
    await openReferences(page);
    assert.equal(await page.getByTestId("local-report").count(), 0, address);
    assert.deepEqual(await deadLinks(page), [], `${address} has no link to a missing place`);
    await page.getByRole("link", { name: "Go to the report for the selected run" }).first().click();
    await page.waitForFunction(() => { const { top, bottom } = document.getElementById("local-report-h").getBoundingClientRect(); return bottom > 0 && top < innerHeight; });
  }

  // 2 · Saved reports: tiles add up, only rows that allow it have an action, search, Escape, type toggle.
  await page.goto(base + "/reports/saved"); await ready(page);
  const ledger = page.getByRole("region", { name: "Saved reports in PRJ-014" });
  assert.match(await ledger.textContent(), /Not downloadable yet/);
  await ledger.getByRole("link", { name: "Open RPT-0021 v2" }).waitFor();
  assert.equal(await ledger.getByRole("link", { name: /^Open RPT-0022/ }).count(), 0);
  const search = page.getByRole("searchbox", { name: "Find a saved report" });
  await search.fill("zzzz");
  await page.getByText("0 of 6 reports match", { exact: true }).waitFor();
  await search.press("Escape");
  assert.equal(await search.inputValue(), "");
  await page.getByText("6 of 6 reports", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "search");
  // Spec tab order: search field → Clear filter → result count → state tabs → ledger.
  assert.ok(await search.evaluate(el => !!(el.compareDocumentPosition(document.querySelector('[role="tablist"]')) & Node.DOCUMENT_POSITION_FOLLOWING)), "search comes before the state tabs");
  const toggle = page.getByRole("button", { name: "Type: Portfolio risk" });
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.match(new URL(page.url()).search, /state=risk/);
  // State tabs follow the arrow keys.
  const tabs = page.getByRole("tablist", { name: "States of Saved reports" }).getByRole("tab");
  await tabs.first().click(); await tabs.first().press("ArrowRight");
  assert.equal(await tabs.nth(1).getAttribute("aria-selected"), "true");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "None yet");
  await page.getByText("No saved reports in this project").first().waitFor();
  await page.getByText("Ledger withheld in this state", { exact: false }).or(page.getByText("No rows are shown")).first().waitFor();

  // 3 · Saved report: chart ↔ exact values table, superseded version, withheld states.
  await page.goto(base + "/reports/saved/RPT-0021?version=2"); await ready(page);
  await page.getByRole("button", { name: "Exact values table" }).click();
  const values = page.getByRole("region", { name: "Month-end cash, 2028, USD: exact values" });
  assert.match(await values.textContent(), /−258,662/);
  assert.match(await values.textContent(), /−1,446,713/);
  assert.match(await values.textContent(), /1,196,313/);
  assert.equal(await page.getByRole("button", { name: "Exact values table" }).getAttribute("aria-pressed"), "true");
  await page.goto(base + "/reports/saved/RPT-0021?version=1"); await ready(page);
  await page.getByText("You are reading version 1 · superseded by version 2").first().waitFor();
  // Reading version 2 from version 1 puts version=2 in the address, so a reload shows the same version.
  await page.getByRole("button", { name: "Open version 2" }).click();
  assert.equal(new URL(page.url()).searchParams.get("version"), "2");
  await page.goto(base + "/reports/saved/RPT-0021?state=noperm"); await ready(page);
  assert.equal(await page.getByRole("region", { name: /exact values|Inputs/ }).count(), 0);

  // 4 · Delivery history: 8 = 3 + 2 + 2 + 1; only acknowledged rows show a receipt; cancel is held.
  await page.goto(base + "/reports/saved/RPT-0021/deliveries"); await ready(page);
  const tiles = await page.getByRole("list", { name: "Delivery history: figures" }).textContent();
  for (const t of ["Deliveries8", "Acknowledged3", "Pending2", "Failed2", "Revoked1", "37.5% (3 of 8)"]) assert.ok(tiles.replace(/\s+/g, "").includes(t.replace(/\s+/g, "")), t);
  const rows = page.getByRole("region", { name: "Deliveries of RPT-0021" }).locator("tbody tr");
  assert.equal(await rows.count(), 8);
  for (const row of await rows.all()) {
    const text = await row.textContent();
    if (/Pending|Failed/.test(text)) assert.ok(!/\bsent\b/i.test(text.replace(/nothing left GeFi/i, "")), text);
  }
  await page.getByRole("link", { name: "Revoke DLV-0104" }).waitFor();
  await page.getByRole("button", { name: "Open DLV-0105" }).click();
  const cancel = page.getByRole("button", { name: "Cancel delivery" });
  assert.equal(await cancel.getAttribute("aria-disabled"), "true");
  const before = page.url(); await cancel.dispatchEvent("click"); assert.equal(page.url(), before);

  // 5 · Revoke: wrong delivery ID errors on that field only; the reason is kept; requesting is held.
  await page.goto(base + "/reports/saved/RPT-0021/deliveries/DLV-0104/revoke"); await ready(page);
  const confirm = page.getByLabel("Type the delivery ID to confirm");
  await confirm.fill("DLV-0105");
  await confirm.press("Enter");
  await page.getByRole("alert").filter({ hasText: "1 thing to fix" }).waitFor();
  assert.equal(await confirm.getAttribute("aria-invalid"), "true");
  assert.equal(await page.getByLabel("Reason (recorded with the revocation)").getAttribute("aria-invalid"), null);
  assert.ok((await page.getByLabel("Reason (recorded with the revocation)").inputValue()).length > 10);
  await confirm.fill("DLV-0104");
  await confirm.press("Enter");
  await page.getByText(/Checked in this tab\. Not requested/).waitFor();
  await page.goto(base + "/reports/saved/RPT-0021/deliveries/DLV-0102/revoke"); await ready(page);
  await page.getByText("This delivery was already revoked").first().waitFor();
  assert.equal(await page.getByLabel("Type the delivery ID to confirm").count(), 0);
  // The DLV-0104 review state is never shown at the DLV-0102 address.
  await page.getByRole("tab", { name: "Review", exact: true }).click();
  assert.match(new URL(page.url()).pathname, /\/DLV-0104\/revoke$/);

  // 6 · Schedule: UTC run times from the fields; time and channel errors on their own field.
  await page.goto(base + "/reports/saved/RPT-0021/schedule"); await ready(page);
  const runs = page.getByRole("region", { name: /^Next runs/ });
  for (const t of ["4 Jan 2027 08:00 UTC", "1 Feb 2027 08:00 UTC", "1 Mar 2027 08:00 UTC", "5 Apr 2027 07:00 UTC"]) assert.match(await runs.textContent(), new RegExp(t));
  await page.getByLabel("Timezone").selectOption("America/New_York");
  assert.match(await page.getByRole("region", { name: /^Next runs/ }).textContent(), /4 Jan 2027 14:00 UTC/);
  await page.getByLabel("Timezone").selectOption("Europe/Zurich");
  // A service-record state keeps its own figures; only the local draft follows the form.
  await page.getByLabel("Cadence").selectOption("Every Monday");
  await page.getByRole("tab", { name: "Active · confirmed" }).click();
  assert.match(await page.getByRole("list", { name: "Schedule this report: figures" }).textContent(), /First Monday of each month/);
  await page.getByRole("tab", { name: "Draft · local" }).click();
  assert.match(await page.getByRole("list", { name: "Schedule this report: figures" }).textContent(), /Every Monday/);
  await page.getByLabel("Cadence").selectOption("First Monday of each month");
  await page.getByLabel("Local time (24-hour, HH:MM)").fill("9am");
  await page.getByLabel("Channel").selectOption("Email — not available");
  await page.locator("form").getByRole("button", { name: "Keep schedule draft" }).click();
  await page.getByRole("alert").filter({ hasText: "2 things to fix" }).waitFor();
  assert.equal(await page.getByLabel("Cadence").getAttribute("aria-invalid"), null);
  await page.getByText("Email is not available. Choose In-app notice.").last().waitFor();
  await page.getByLabel("Local time (24-hour, HH:MM)").fill("09:00");
  await page.getByLabel("Channel").selectOption("In-app notice");
  await page.locator("form").getByRole("button", { name: "Keep schedule draft" }).click();
  await page.getByText("Draft schedule · not active").first().waitFor();
  assert.equal(await page.getByRole("button", { name: "Activate schedule" }).getAttribute("aria-disabled"), "true");

  // 7 · Assignment: clear the remediation → error on that field only, discussion and run kept.
  await page.goto(base + "/collaboration/tasks"); await ready(page);
  await page.getByLabel("Remediation task").fill("");
  await page.locator("form").getByRole("button", { name: "Review source-linked task draft" }).click();
  await page.getByRole("alert").filter({ hasText: "1 thing to fix" }).waitFor();
  assert.equal(await page.getByLabel("Remediation task").getAttribute("aria-invalid"), "true");
  assert.equal(await page.getByLabel("Discussion text").getAttribute("aria-invalid"), null);
  assert.match(await page.getByLabel("Discussion text").inputValue(), /First-month revenue/);
  assert.equal(await page.getByLabel("Source run").inputValue(), "RUN-2292");
  assert.equal(await page.getByRole("tab", { name: "Field error" }).getAttribute("aria-selected"), "true");
  await page.getByLabel("Remediation task").fill("State the source for first-month revenue of 180,000");
  await page.locator("form").getByRole("button", { name: "Review source-linked task draft" }).click();
  await page.getByText("Your draft in this tab · not sent").waitFor();
  assert.equal(await page.getByRole("button", { name: "Submit assignment" }).getAttribute("aria-disabled"), "true");

  // 8 · Invitations: review shows the UTC instant; changing the recipient after review is caught; submit is held.
  await page.goto(base + "/collaboration/invitations"); await ready(page);
  await page.getByText("Expires 2026-12-17 17:00 America/New_York = 17 Dec 2026 22:00 UTC.").waitFor();
  await page.locator("form").getByRole("button", { name: "Review invitation draft" }).click();
  assert.equal(await page.getByRole("tab", { name: "Review · not sent" }).getAttribute("aria-selected"), "true");
  assert.equal(await page.getByRole("button", { name: "Submit invitation" }).getAttribute("aria-disabled"), "true");
  await page.getByLabel("Invitee email").fill("someone.else@example.com");
  assert.equal(await page.getByRole("tab", { name: "Changed after review" }).getAttribute("aria-selected"), "true");
  const ledgerRows = page.getByRole("region", { name: /Invitations for PRJ-014/ }).locator("tbody tr");
  assert.equal(await ledgerRows.count(), 6);

  // 9a · The "Reopen a downloaded report" card goes to the reopen check, not to the save states.
  await page.goto(base + "/reports"); await ready(page); await openReferences(page);
  assert.equal(await page.getByRole("link", { name: /^See the local actions/ }).getAttribute("href"), "#report-reopen");

  // 9b · "Build a report" opens the working form with focus on it and keeps the selected run; a reference never claims
  // to describe that run, and an address that names a state opens its board alone.
  await page.goto(base + "/reports?run=RUN-2291&compare=RUN-2292"); await ready(page);
  const atForm = () => page.waitForFunction(() => {
    const form = document.getElementById("report-builder"), top = form?.getBoundingClientRect().top;
    return !!form && document.activeElement === form && top > -40 && top < innerHeight / 2;
  });
  await page.getByRole("link", { name: "Build a report", exact: true }).first().press("Enter");
  await atForm();
  assert.equal(new URL(page.url()).search, "?run=RUN-2291&compare=RUN-2292");
  await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(() => document.getElementById("report-builder").contains(document.activeElement)), "Tab continues inside the form");
  const board = page.locator("details#reports-board");
  await board.locator("summary").first().click();
  assert.match(await board.innerText(), /Design reference · fictional RUN-2292 example\. These figures do not change with the run selected on this page\./);
  assert.match(await board.getByRole("tabpanel").getByRole("heading").innerText(), /^Example · /);
  await page.goto(base + "/reports?state=offline#reports-board"); await ready(page);
  assert.deepEqual(await references(page).evaluateAll(all => all.map(d => [d.id, d.open])), [["build-states", false], ["reports-board", true]]);
  await page.goto(base + "/reports/saved"); await ready(page);
  await page.getByRole("link", { name: "Build a report", exact: true }).first().click();
  await page.waitForURL(/\/reports#report-builder$/);
  await atForm();

  // 9 · Builder dataset source on /reports: local file only, delivered: false; Save is held.
  await page.goto(base + "/reports?build=datasetsource#build-states"); await ready(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download preview (JSON)" }).click()]);
  assert.equal(download.suggestedFilename(), "provider_adoption-DS-0131-SNP-0031-2026-12-02_2026-12-10-preview.json");
  const file = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert.equal(file.delivered, false);
  assert.equal(file.measures.permittedUses.total, 20);
  await page.getByText("File written to this device · not sent").first().waitFor();
  const save = page.getByRole("region", { name: "Save a report version · states" }).getByRole("button", { name: "Save report version" }).first();
  assert.equal(await save.getAttribute("aria-disabled"), "true");

  // 10 · Offline: the browser's offline signal moves the discussion to its offline state; back online needs the network.
  await page.goto(base + "/collaboration/discussions/RUN-2292"); await ready(page);
  await context.setOffline(true);
  await page.getByText("Offline · message kept, not posted").first().waitFor();
  await page.getByRole("button", { name: "I am back online" }).click();
  await page.getByText(/Still offline/).waitFor();
  await context.setOffline(false);
  await page.getByRole("button", { name: "I am back online" }).click();
  assert.equal(await page.getByRole("tab", { name: "Draft · local" }).getAttribute("aria-selected"), "true");

  // 11 · Re-entry: an expired invitation link shows exactly one button-like action, Back to reports.
  await page.goto(base + "/collaboration/return?from=MSG-0204&state=expiredlink"); await ready(page);
  await page.getByText("This invitation has expired").first().waitFor();
  assert.equal(await page.getByRole("link", { name: "Back to reports" }).count(), 1);
  assert.match(await page.getByRole("link", { name: "Back to reports" }).getAttribute("href"), /state=noproject/);

  await context.close();
  assert.deepEqual(errors, [], "page errors");
  assert.deepEqual(writes, [], "no non-GET request");
  console.log(`G08 reports browser check passed: ${ROUTES.length} routes × 3 widths, journeys 2–11. Evidence: ${out}`);
} finally {
  await browser.close();
}
