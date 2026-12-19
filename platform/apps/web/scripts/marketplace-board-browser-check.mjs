// G07 (marketplace and provider value): WEB_TEST_URL=http://127.0.0.1:3607 node scripts/marketplace-board-browser-check.mjs
// Walks the board's journey at 1440, 390 and 320 px: catalogue → developers → profile →
// preferences → suggestions → entitlement request → entitlements → adoption → statement →
// held decisions. Opens every demo state of every screen at 1440 px. Checks one h1, focus on the
// heading, no horizontal overflow, no page errors, inert held controls and that no request other
// than GET is ever made.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import board from "../src/lib/m8/g07-board.json" with { type: "json" };

const origin = process.env.WEB_TEST_URL || "http://127.0.0.1:3607";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

const ROUTES = {
  market: "/marketplace",
  foryou: "/marketplace?view=for-you",
  compare: "/marketplace/compare?model=MDL-0012&first=0.5&second=0.6",
  developers: "/marketplace/developers",
  profile: "/marketplace/developers/kenji-mori",
  prefs: "/marketplace/preferences",
  request: "/marketplace/entitlements/request?model=MDL-0007&version=1.3",
  entitlements: "/marketplace/entitlements",
  adoption: "/data/adoption?dataset=DS-0131@1&from=2026-12-02&to=2026-12-10",
  statement: "/data/statements?provider=PRV-0007&dataset=DS-0131@1&from=2026-12-02&to=2026-12-10",
  licensing: "/marketplace/licences",
  feeds: "/data/feeds",
  billing: "/marketplace/billing",
};
/** States each page produces itself; every other state opens as a labelled demo state. */
const LIVE = {
  market: ["results", "zero", "filtered", "outside", "withdrawn"],
  foryou: ["suggested", "needs", "nomatch", "off"],
  compare: ["pair", "same", "expiredgrant", "withdrawn", "oneversion"],
  developers: ["list", "nomatch"],
  profile: ["published", "notfound", "draft"],
  prefs: ["none", "local", "cleared"],
  request: ["start", "refused", "draft", "withdrawn"],
  entitlements: ["active", "none", "paused", "cancelling", "expired"],
  adoption: ["recorded", "zero", "notshared", "record", "report"],
  statement: ["unavailable", "nostatement", "zero", "accrued", "paid"],
};
const join = (path, key) => `${path}${path.includes("?") ? "&" : "?"}state=${key}`;

async function settle(page) {
  await page.waitForLoadState("networkidle");
}

async function common(page, label, width) {
  assert.equal(await page.locator("h1").count(), 1, `${label} @${width}: one h1`);
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(scroll <= client + 1, `${label} @${width}: horizontal overflow ${scroll} > ${client}`);
}

const observations = [];
try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const writes = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(`${request.method()} ${request.url()}`); });
    const visit = async (path) => {
      const response = await page.goto(origin + path);
      assert.equal(response.status(), 200, `${path} @${width}`);
      await settle(page);
      await common(page, path, width);
    };

    // G07-S01: one catalogue; Trending is "Unavailable", never 0.
    await visit(ROUTES.market);
    assert.match(await page.getByTestId("catalogue-count").innerText(), /^6 of 6 demo descriptors/);
    assert.match(await page.getByRole("heading", { name: "Trending" }).locator("..").locator("..").innerText(), /Unavailable/);
    assert.match(await page.getByTestId("board-tiles").innerText(), /5 none · 1 expired/);

    // G07-S04: directory, search with aliases, polite count, clear the search.
    await page.getByRole("navigation", { name: "Marketplace and provider value" }).getByRole("link", { name: "Developers" }).click();
    await page.waitForURL(/\/marketplace\/developers$/);
    await page.getByRole("heading", { level: 1, name: "Developers" }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "H1", "focus lands on the heading");
    const table = page.getByTestId("developer-table");
    assert.deepEqual(await table.locator("tbody th").allInnerTexts(), ["Kenji Mori", "Priya Nair", "Ana Ribeiro"]);
    assert.doesNotMatch(await page.locator("main").innerText(), /★|subscribers: \d|verified/i);
    const search = page.getByLabel("Find a developer by name, task or model");
    await search.fill("classifier");
    await page.getByTestId("developer-count").filter({ hasText: "1 of 3 developers" }).waitFor();
    await search.fill("credit");
    await page.getByTestId("developer-count").filter({ hasText: "2 of 3 developers" }).waitFor();
    await search.fill("esg");
    await page.getByRole("heading", { name: "No developer matches “esg”" }).waitFor();
    await page.getByRole("button", { name: "Clear the search" }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "developer-search");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Developers in this workspace");

    assert.match(await page.getByTestId("board-state").innerText(), /Kenji Mori 1, Priya Nair 2, Ana Ribeiro 3\. The order is alphabetical by family name/);

    // G07-S05: Kenji Mori's profile, three versions with derived counts.
    await page.getByRole("link", { name: "Open profile for Kenji Mori" }).click();
    await page.getByRole("heading", { level: 1, name: "Developer profile" }).waitFor();
    assert.equal(await page.getByTestId("profile-versions").locator("tbody tr").count(), 3);
    assert.match(await page.getByTestId("board-tiles").innerText(), /2 of 3[\s\S]*2 of 3/);
    await page.getByRole("button", { name: "Demo: edit this profile as its owner" }).click();
    const publish = page.getByRole("button", { name: "Publish to the workspace" });
    assert.equal(await publish.getAttribute("aria-disabled"), "true");

    // G07-S06: invalid keep shows an error summary; a valid keep is browser-tab only.
    await page.getByRole("navigation", { name: "Marketplace and provider value" }).getByRole("link", { name: "Preferences" }).click();
    await page.getByRole("heading", { level: 1, name: "Suggestion preferences" }).waitFor();
    await page.getByRole("button", { name: "Keep these preferences" }).click();
    const summary = page.getByTestId("error-summary");
    await summary.waitFor();
    assert.match(await summary.innerText(), /Name for this set/);
    // Focus moves to the summary on the next frame.
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "error-summary", null, { timeout: 3000 });
    await page.getByLabel("Name for this set").fill("Runway planning");
    await page.getByLabel("Task I am working on").selectOption("Cash forecasting");
    await page.getByLabel("Business area").selectOption("Company finance");
    await page.getByLabel("Use my current project (PRJ-014) as a signal").selectOption("Yes");
    await page.getByRole("button", { name: "Keep these preferences" }).click();
    assert.match(await page.getByTestId("prefs-kept").innerText(), /Kept in this browser tab only\. Nothing was sent/);

    // G07-S07: 4 of 6 suggested, 3/2/2/1 matched rules, total 8, exact values table.
    await page.getByTestId("board-state").getByRole("link", { name: "See suggestions" }).click();
    await page.getByRole("heading", { level: 1, name: "Suggested for you" }).waitFor();
    assert.match(await page.getByTestId("board-state").innerText(), /4 of 6 models match at least one of your 3 rules[\s\S]*Order: 3, 2, 2, 1/);
    assert.deepEqual(await page.getByTestId("suggestions").locator("h3").allInnerTexts(), [
      "Atlas cash-flow & runway · MDL-0007 v1.3", "Atlas DCF valuation · MDL-0009 v0.2", "Runway narrative explainer · MDL-0018 v0.1",
      "Conditional revenue path generator · MDL-0015 v0.2", "Trending",
    ]);
    assert.match(await page.getByTestId("rule-table").locator("tbody tr").last().innerText(), /1 Yes\s+4 Yes\s+3 Yes\s+8/);
    const chart = page.getByTestId("rules-chart");
    await chart.getByRole("button", { name: "Exact values table" }).click();
    assert.equal(await chart.getByRole("button", { name: "Exact values table" }).getAttribute("aria-pressed"), "true");
    assert.deepEqual(await chart.locator("tbody td").allInnerTexts(), ["3", "2", "2", "1", "0", "0"]);

    // G07-S08: request validation, browser-tab keep, inert send, MDL-0012 refusal.
    await page.getByRole("link", { name: "Request an entitlement for MDL-0007 v1.3" }).click();
    await page.getByRole("heading", { level: 1, name: "Request an entitlement" }).waitFor();
    await page.getByRole("button", { name: "Keep this request" }).click();
    assert.equal(await page.getByTestId("error-summary").locator("li").count(), 4);
    assert.equal(await page.getByTestId("request-receipt").innerText(), "");
    await page.locator("#ruse").selectOption("Internal research");
    await page.locator("#rproj").selectOption("PRJ-014 Atlas Runway Plan");
    await page.locator("#rdays").fill("14");
    await page.locator("#rnote").fill("Runway planning for the December board pack.");
    await page.getByRole("button", { name: "Keep this request" }).click();
    assert.match(await page.getByTestId("request-receipt").innerText(), /kept in this browser tab only[\s\S]*no acknowledgement/i);
    const send = page.getByRole("button", { name: "Send to the publisher" });
    assert.equal(await send.getAttribute("aria-disabled"), "true");
    await send.click({ force: true });
    assert.equal(await page.getByTestId("board-state").getAttribute("data-state"), "draft");

    // Back to suggestions keeps the preferences in memory; turning them off is confirmed inline.
    await page.getByRole("navigation", { name: "Marketplace and provider value" }).getByRole("link", { name: "For you" }).click();
    await page.getByRole("button", { name: "Turn suggestions off" }).click();
    await page.getByRole("button", { name: "Yes, turn off" }).click();
    await page.getByRole("heading", { name: "Suggestions are off" }).waitFor();

    // G07-S09: start the demo trial in the catalogue, then follow it in the entitlements ledger.
    await page.getByRole("navigation", { name: "Marketplace and provider value" }).getByRole("link", { name: "Marketplace" }).click();
    await page.getByRole("heading", { level: 1, name: "Demo model discovery" }).waitFor();
    await page.getByRole("button", { name: "Start 14-day demo trial" }).click();
    await page.getByTestId("licence-result").filter({ hasText: "Done: Demo trial ENT-DEMO-0007-T1" }).waitFor();
    await page.getByRole("navigation", { name: "Marketplace and provider value" }).getByRole("link", { name: "Entitlements" }).click();
    await page.getByRole("heading", { level: 1, name: "Your entitlements" }).waitFor();
    assert.equal(await page.getByTestId("ent-state-MDL-0007").innerText(), "Demo trial · in force");
    assert.match(await page.getByTestId("board-tiles").innerText(), /In force\s+1 · ENT-DEMO-0007-T1[\s\S]*No entitlement\s+4 of 6 models[\s\S]*14 of 14/);
    assert.equal(await page.getByTestId("ent-state-MDL-0012").innerText(), "Expired");
    await page.getByRole("button", { name: "Pause ENT-DEMO-0007-T1" }).click();
    await page.getByTestId("ent-result").filter({ hasText: "Done: Paused" }).waitFor();
    assert.equal(await page.getByTestId("ent-state-MDL-0007").innerText(), "Paused");
    await page.getByRole("button", { name: "Resume ENT-DEMO-0007-T1" }).click();
    assert.equal(await page.getByTestId("ent-state-MDL-0007").innerText(), "Demo trial · in force");

    // A demo state shows the spec's record in the table too, so tiles and table agree; the tab's trial is not changed.
    await page.getByTestId("board-state-index").locator("summary").click();
    await page.getByRole("link", { name: "Show demo state “Revoked”" }).click();
    await page.waitForURL(/state=revoked/);
    await page.getByTestId("entitlement-table").filter({ hasText: "Revoked" }).waitFor();
    assert.match(await page.getByTestId("entitlement-table").innerText(), /Revoked · ENT-REV-0007-01/);
    assert.equal(await page.getByRole("button", { name: "Pause ENT-DEMO-0007-T1" }).getAttribute("aria-disabled"), "true");
    await page.getByRole("button", { name: "Pause ENT-DEMO-0007-T1" }).click({ force: true });
    assert.equal(await page.getByTestId("ent-result").innerText(), "");

    // G07-S10: 20 permitted uses; a real zero; refused period; usage record; exact values.
    await visit(ROUTES.adoption);
    assert.match(await page.getByTestId("board-state").innerText(), /20 permitted uses of SNP-0031/);
    assert.match(await page.getByTestId("board-tiles").innerText(), /2 of 3 \(66\.7%\)/);
    const adoptionChart = page.getByTestId("adoption-chart");
    await adoptionChart.getByRole("button", { name: "Exact values table" }).click();
    assert.deepEqual(await adoptionChart.locator("tbody td:last-child").allInnerTexts(), ["3", "4", "2", "0", "0", "3", "2", "3", "3"]);
    await page.getByLabel("Period from (UTC)").fill("2026-12-05");
    await page.getByLabel("Period to (UTC)").fill("2026-12-06");
    await page.getByRole("button", { name: "Apply" }).click();
    await page.getByRole("heading", { name: "No use was recorded from 5 Dec 2026 to 6 Dec 2026" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^Open record/ }).count(), 0, "the 10 Dec record is outside 5 to 6 Dec");
    await page.getByTestId("board-state").getByRole("button", { name: "Show 2 Dec to 10 Dec" }).click();
    await page.getByRole("heading", { name: /^20 permitted uses of SNP-0031/ }).waitFor();
    await page.getByRole("button", { name: /^Open record/ }).click();
    await page.getByRole("heading", { name: /Usage record USE-0131-0020/ }).first().waitFor();
    // A shorter period: last use, recent activity and the statement link all follow the period.
    await visit("/data/adoption?dataset=DS-0131@1&from=2026-12-02&to=2026-12-04");
    const grant44 = await page.getByRole("article").filter({ hasText: "GRT-0044" }).innerText();
    assert.match(grant44, /Last use \(UTC\)\s+4 Dec 2026 · time not in the demo fixture/);
    const activityText = await page.locator("div.tw[aria-label=\"Recent activity on your datasets (UTC)\"]").innerText();
    assert.doesNotMatch(activityText, /10 Dec 2026|8 Dec 2026|5 Dec 2026/, "activity outside the period is not listed");
    assert.match(activityText, /2 Dec 2026 09:10/);
    assert.equal(await page.getByTestId("board-state").getByRole("link", { name: "Open the statement" }).getAttribute("href"),
      "/data/statements?provider=PRV-0007&dataset=DS-0131@1&from=2026-12-02&to=2026-12-04");
    await page.getByRole("button", { name: "Generate report" }).click();
    await page.getByRole("heading", { name: "Report builder: this dataset version and period are not pinned yet" }).waitFor();
    // Ledger down: no usage count, no last use and no activity from the ledger.
    await visit(join(ROUTES.adoption, "unavailable"));
    assert.equal(await page.getByRole("heading", { name: "Recent activity on your datasets (UTC)" }).count(), 0);
    assert.doesNotMatch(await page.getByRole("article").filter({ hasText: "GRT-0044" }).innerText(), /13:40/);
    await visit(join(ROUTES.adoption, "missing"));
    assert.match(await page.getByTestId("board-tiles").innerText(), /At least 17/);
    await page.getByTestId("adoption-chart").getByRole("button", { name: "Exact values table" }).click();
    assert.match(await page.getByTestId("adoption-chart").locator("tbody").innerText(), /7 Dec\s+— missing/);

    // G07-S11: every amount unavailable; illustration adds up; reconciliation difference 0.
    await visit(ROUTES.statement);
    const lines = await page.getByTestId("statement-lines").innerText();
    assert.match(lines, /14 permitted uses[\s\S]*Unavailable · no approved price/);
    assert.doesNotMatch(lines, /(?<!not )\b0\.00\b/, "no amount reads 0.00 without a rate");
    const body = await page.locator("main").innerText();
    assert.match(body, /10\.00 gross − 2\.00 fee = 8\.00 net/);
    assert.match(body, /Ledger 20 · statement 14 \+ 6 \+ 0 = 20 · difference 0/);
    await page.getByLabel("Period from (UTC)").fill("2026-11-01");
    await page.getByLabel("Period to (UTC)").fill("2026-11-30");
    await page.getByRole("button", { name: "Apply" }).click();
    await page.getByRole("heading", { name: "No statement exists for 1 Nov 2026 to 30 Nov 2026" }).waitFor();
    assert.equal(await page.getByTestId("statement-export").getAttribute("aria-disabled"), "true");

    // G07-S12/13/14: held panels; the held action is inert.
    for (const key of ["licensing", "feeds", "billing"]) {
      await visit(ROUTES[key]);
      const held = page.getByTestId("held-action");
      assert.equal(await held.getAttribute("aria-disabled"), "true", key);
      const before = page.url();
      await held.click({ force: true });
      await held.press("Enter");
      assert.equal(page.url(), before, `${key}: held action does nothing`);
      assert.match(await page.getByTestId("held-panel").innerText(), /Decided by[\s\S]*Needs[\s\S]*Options for the owner/i);
    }

    // G07-S03: compare keeps working, with the Registered row and the all-versions ledger.
    await visit(ROUTES.compare);
    assert.match(await page.locator("main").innerText(), /Registered\s+2 Nov 2026[\s\S]*No evaluation of v0\.6\. EVAL-0440 covers v0\.5 only\./);
    await visit("/marketplace/compare?model=MDL-0007");
    assert.match(await page.getByTestId("board-state").innerText(), /This model has one version/);

    // G07-S05: a mistyped address is the "No such developer" state.
    await visit("/marketplace/developers/kenji-morris");
    assert.match(await page.getByTestId("board-state").innerText(), /No developer profile exists at this address[\s\S]*kenji-morris/);

    // G07-S08 refusal names ENT-DEMO-0012.
    await visit("/marketplace/entitlements/request?model=MDL-0012&version=0.5");
    assert.match(await page.getByTestId("board-state").innerText(), /ENT-DEMO-0012, ended 30 Nov 2026/);

    // Every demo state of every screen opens with the spec's title and a demo label (1440 only, and a sample at narrow widths).
    let demoStates = 0;
    for (const [key, path] of Object.entries(ROUTES)) {
      const screen = board.screens[key];
      const live = LIVE[key] ?? screen.states.map((s) => s.key);
      const demo = screen.states.filter((s) => !live.includes(s.key));
      for (const state of width === 1440 ? demo : demo.slice(0, 1)) {
        await visit(join(path, state.key));
        const banner = page.getByTestId("board-state").first();
        assert.equal(await banner.getAttribute("data-state"), state.key, `${key}.${state.key}`);
        assert.equal(await banner.getAttribute("data-demo"), "true", `${key}.${state.key}`);
        assert.match(await banner.innerText(), /Demo state ·[\s\S]*no service was contacted/);
        assert.ok((await banner.innerText()).includes(state.title), `${key}.${state.key} title`);
        demoStates += 1;
      }
      if (["licensing", "feeds", "billing"].includes(key)) {
        for (const state of screen.states) {
          await visit(join(path, state.key));
          assert.ok((await page.getByTestId("board-state").innerText()).includes(state.title), `${key}.${state.key}`);
        }
      }
    }
    // Detail (G07-S02) demo states live in the selected-model section of /marketplace.
    for (const key of width === 1440 ? ["requested", "unavailable", "offline", "stale"] : ["unavailable"]) {
      await visit(`/marketplace?model=MDL-0007&detail=${key}`);
      assert.equal(await page.locator("#detail-state").getAttribute("data-state"), key);
      if (key === "unavailable" || key === "offline") {
        assert.match(await page.getByTestId("licence-facts-unavailable").innerText(), /Unavailable[\s\S]*Unavailable[\s\S]*USD 0 allocated/);
      }
      demoStates += 1;
    }

    assert.deepEqual(writes, [], `@${width}: only GET requests`);
    assert.deepEqual(errors, [], `@${width}: no page errors`);
    observations.push({ width, demoStates, writes: writes.length, errors: errors.length });
    await page.close();
  }
  console.log(JSON.stringify({ ok: true, observations }, null, 2));
} finally {
  await browser.close();
}
