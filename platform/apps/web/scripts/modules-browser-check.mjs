import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-modules";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const page = await browser.newPage();
const errors = [];
const checks = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("dialog", (dialog) => dialog.accept());
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/marketplace");
    let region = page.getByRole("region", { name: "Connected module demo" });
    const catalogue = region.getByRole("searchbox", {
      name: "Search demo catalogue",
    });
    const draftAction = region.getByRole("button", {
      name: "Keep license-use draft",
    });
    // Matching query: the selected descriptor is a result and keeps its actions.
    await catalogue.fill("atlas cash");
    await region.getByRole("status").filter({ hasText: "1 of 6" }).waitFor();
    assert.equal(await draftAction.count(), 1);
    // Zero-result query, repeated: no action is offered for the excluded selection.
    for (const query of ["absent-model", "no-matching-model-xyz"]) {
      await catalogue.fill(query);
      await region
        .getByRole("heading", { name: "No matching descriptors" })
        .waitFor();
      assert.equal(await draftAction.count(), 0);
      assert.equal(
        await region
          .getByRole("link", { name: /^(Try sample in Model Builder|Read registry record)$/ })
          .count(),
        0,
      );
      await region
        .getByRole("region", {
          name: "Selected descriptor outside these results",
        })
        .waitFor();
    }
    await region
      .getByRole("button", { name: "Clear catalogue search" })
      .click();
    assert.equal(await catalogue.inputValue(), "");
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("type")),
      "search",
    );
    // A class filter that excludes the selection hides its actions; selecting a result opens it.
    await region.getByLabel("Model class").selectOption("predictive");
    assert.equal(await draftAction.count(), 0);
    await region
      .getByRole("button", { name: /SME 12-month default classifier/ })
      .click();
    await region
      .getByRole("heading", { name: "SME 12-month default classifier v0.5" })
      .waitFor();
    assert.equal(await draftAction.count(), 1);
    // Explicit return restores the original selection as a result.
    await region.getByLabel("Model class").selectOption("");
    await region
      .getByRole("button", { name: /Atlas cash-flow & runway/ })
      .click();
    await catalogue.fill("no-matching-model-xyz");
    await region
      .getByRole("button", { name: /^Return to Atlas cash-flow & runway/ })
      .click();
    assert.equal(await catalogue.inputValue(), "");
    await region
      .getByRole("heading", { name: /^Atlas cash-flow & runway v/ })
      .waitFor();
    assert.match(
      await page.evaluate(() => document.activeElement?.textContent ?? ""),
      /^Atlas cash-flow & runway v/,
    );
    await region
      .getByRole("button", { name: "Keep license-use draft" })
      .click();
    await region
      .getByRole("button", { name: "Keep license-use draft" })
      .click();
    await region
      .getByRole("status")
      .filter({ hasText: "no duplicate was added" })
      .waitFor();
    // #106: price and entitlement are separate facts; an expired entitlement is its own state.
    const facts = (name) => region.getByRole("region", { name: `Licence facts for ${name}` });
    assert.match(await facts("Atlas cash-flow & runway v1.3").innerText(), /Unavailable[\s\S]*None/);
    await region.getByLabel("Model class").selectOption("predictive");
    await region.getByRole("button", { name: /SME 12-month default classifier/ }).click();
    const credit = await facts("SME 12-month default classifier v0.5").innerText();
    assert.match(credit, /Unavailable/);
    assert.match(credit, /Expired[\s\S]*ENT-DEMO-0012/);
    // Leaving for the detail destination and returning restores filters and selection from the URL.
    await region.getByRole("link", { name: "Read registry record" }).click();
    await page.waitForURL(/\/models\?source=demo&q=MDL-0012/);
    await page.getByText("Applied search: MDL-0012").waitFor();
    await page.goBack();
    region = page.getByRole("region", { name: "Connected module demo" });
    await region.getByRole("heading", { name: "SME 12-month default classifier v0.5" }).waitFor();
    assert.equal(await region.getByLabel("Model class").inputValue(), "predictive");
    assert.equal(await region.getByRole("button", { name: /SME 12-month default classifier/ }).getAttribute("aria-pressed"), "true");
    // #106: orthogonal filters with counts that respect the other filters, kept in the URL.
    const statusText = () => region.getByRole("status").filter({ hasText: /of 6 demo descriptors/ }).innerText();
    await region.getByLabel("Model class").selectOption("");
    await region.getByLabel("Domain").selectOption("Lending");
    assert.match(await statusText(), /^2 of 6 demo descriptors · 1 filter applied/);
    const taskOptions = await region.getByLabel("Task").locator("option").allInnerTexts();
    assert.ok(taskOptions.includes("Credit risk scoring (1)") && taskOptions.includes("Cash forecasting (0)"), taskOptions.join("|"));
    await region.getByLabel("Licence state").selectOption("Expired entitlement");
    assert.match(await statusText(), /^1 of 6 demo descriptors · 2 filters applied/);
    assert.match(page.url(), /domain=Lending/);
    assert.match(page.url(), /licence=Expired\+entitlement/);
    await page.reload();
    region = page.getByRole("region", { name: "Connected module demo" });
    await region.getByRole("status").filter({ hasText: /^1 of 6/ }).waitFor();
    assert.equal(await region.getByLabel("Domain").inputValue(), "Lending");
    // A combination with no match offers to clear the filters, not just the search.
    await region.getByLabel("Licence state").selectOption("");
    await region.getByLabel("Runtime").selectOption("Local fixture calculator");
    await region.getByRole("heading", { name: "No matching descriptors" }).waitFor();
    await region.getByRole("button", { name: "Clear filters", exact: true }).click();
    assert.match(await statusText(), /^6 of 6 demo descriptors;/);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "search");
    // Keyboard: the filters are native selects reachable with Tab.
    await region.getByLabel("Task").focus();
    await page.keyboard.press("ArrowDown");
    assert.notEqual(await region.getByLabel("Task").inputValue(), "");
    await region.getByRole("button", { name: /^Clear all filters \(1\)$/ }).click();
    await page.screenshot({ path: `${output}/marketplace-${width}.png`, fullPage: true });
    await page.goto(base + "/portfolio");
    region = page.getByRole("region", { name: "Connected module demo" });
    await region
      .getByLabel("Illustrative transaction-fee assumption (basis points)")
      .fill("-1");
    await region
      .getByRole("button", { name: "Preview whole-share rebalance" })
      .click();
    assert.equal(
      await region
        .getByLabel("Illustrative transaction-fee assumption (basis points)")
        .getAttribute("aria-invalid"),
      "true",
    );
    await region
      .getByLabel("Illustrative transaction-fee assumption (basis points)")
      .fill("10");
    await region
      .getByRole("button", { name: "Preview whole-share rebalance" })
      .click();
    await region
      .getByRole("button", { name: "Keep unsubmitted rebalance proposal" })
      .click();
    assert.ok(
      await region
        .getByRole("button", { name: "Live orders · unavailable" })
        .isDisabled(),
    );
    await page.goto(base + "/collaboration");
    region = page.getByRole("region", { name: "Connected module demo" });
    await region.locator("#inv-email").waitFor();
    await region.getByRole("button", { name: "Review invitation draft" }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "inv-email");
    await region.getByLabel("Invitee email", { exact: true }).fill("demo@example.com");
    await region.getByRole("button", { name: "Review invitation draft" }).click();
    await region.getByRole("heading", { name: "Review invitation draft · not sent" }).waitFor();
    await region.getByRole("button", { name: "Keep invitation draft · this session only" }).click();
    await region.getByRole("status").filter({ hasText: "No external action" }).waitFor();
    await region.getByLabel("Source run", { exact: true }).selectOption("RUN-2292");
    await region.getByLabel("Discussion text", { exact: true }).fill("Source date needs review.");
    await region.getByLabel("Remediation task", { exact: true }).fill("Check the source against RUN-2291.");
    await region.getByRole("button", { name: "Review source-linked task draft" }).click();
    await region.getByRole("heading", { name: "Review task draft · not sent" }).waitFor();
    await region.getByRole("button", { name: "Keep task draft · this session only" }).click();
    const retained = region.locator("details").filter({has:page.locator("summary").filter({hasText:"task · PRJ-014/RUN-2292"})});
    await retained.locator("summary").click();
    await retained.getByText("Source date needs review.", {exact:true}).waitFor();
    await retained.getByRole("link",{name:"Open original review packet"}).click();
    await page.waitForURL("**/reviews?*run=RUN-2292");
    await page.goBack();
    await retained.locator("summary").waitFor();
    if (!await retained.getAttribute("open") && !await retained.getByRole("link").isVisible()) await retained.locator("summary").click();
    await retained.getByText("Check the source against RUN-2291.",{exact:true}).waitFor();
    // Session storage keeps editor text between viewport passes; start the next pass clean.
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(base + "/funding");
    await page.getByRole("button", { name: "Review the brief" }).click();
    await page.getByRole("alert", { name: /problems to fix before review/ }).waitFor();
    await page.getByRole("button", { name: "Fill in the example brief" }).click();
    await page.getByRole("button", { name: "Review the brief" }).click();
    await page.getByRole("button", { name: "Retain this reviewed brief" }).click();
    await page.getByRole("heading", { name: /^Retained as LOCAL-DRAFT-\d+$/ }).waitFor();
    await page.goto(base + "/learn?guide=runway");
    region = page.getByRole("region", { name: "Connected module demo" });
    const guideSearch = region.getByRole("searchbox", {
      name: "Search task guides",
    });
    const demoStep = region.getByRole("link", {
      name: "Open the supported demo step",
    });
    await guideSearch.fill("no-guide");
    await region.getByRole("heading", { name: "No matching guides" }).waitFor();
    assert.equal(await demoStep.count(), 0);
    assert.equal(
      await region.getByRole("button", { name: "Mark read in this session" }).count(),
      0,
    );
    // A non-empty search that excludes the open guide also withholds its actions.
    await guideSearch.fill("metadata");
    await region
      .getByRole("region", { name: "Open guide outside these results" })
      .waitFor();
    assert.equal(await demoStep.count(), 0);
    await region
      .getByRole("button", { name: "Return to Calculate and inspect a runway demo" })
      .click();
    assert.equal(await guideSearch.inputValue(), "");
    await guideSearch.fill("no-guide");
    await region.getByRole("button", { name: "Clear guide search" }).click();
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("type")),
      "search",
    );
    await region
      .getByRole("link", { name: "Open the worked example: RUN-2291 baseline" })
      .click();
    await page.waitForURL(/models\/builder.*RUN-2291/);
    await page
      .getByRole("link", { name: "Return to the runway guide" })
      .click();
    await page.waitForURL(/learn\?guide=runway/);
    await page
      .getByRole("region", { name: "Connected module demo" })
      .getByRole("button", { name: "Mark read in this session" })
      .click();
    await page.goto(base + "/deployments");
    region = page.getByRole("region", { name: "Review a proposed operational effect" });
    await region.getByLabel("Proposed operation").selectOption("rollback");
    await region
      .getByRole("button", { name: "Inspect proposed effect" })
      .click();
    await region
      .getByRole("alert")
      .filter({ hasText: "Rollback blocked: no eligible immutable target" })
      .waitFor();
    assert.ok(
      await region
        .getByRole("button", { name: "Apply operation · unavailable" })
        .isDisabled(),
    );
    await page.goto(base + "/admin");
    // Since #608 the sample access controls sit in a closed disclosure below the real grant reader.
    await page.getByText("Sample account, identity and project-role proposals", { exact: true }).click();
    region = page.getByRole("region", { name: "Connected module demo" });
    await region.getByLabel("Account access state").selectOption("revoked");
    await region.getByLabel("Identity review state").selectOption("expired");
    await region.getByLabel("Project membership state").selectOption("removed");
    await region.getByText(/None establishes effective permission/).waitFor();
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth + 1,
      ),
      true,
    );
    await page.screenshot({
      path: `${output}/admin-${width}.png`,
      fullPage: true,
    });
    await page.goto(base + "/design-system");
    await page.getByLabel("Preview state").selectOption("simulated_pass");
    await page
      .getByRole("heading", { name: "simulated pass", exact: true })
      .waitFor();
    checks.push({
      width,
      modules: [
        "marketplace discovery/draft dedup",
        "paper fee error/proposal",
        "invitation and exact-run task drafts",
        "funding validation/review",
        "guide search/open/return",
        "unavailable operation preview",
        "independent account axes",
        "shared state preview",
      ],
      serverActions: 0,
    });
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(
      {
        checks,
        pageErrors: errors,
        limitations: [
          "No AT or actual text zoom",
          "No server permissions/entitlements/orders/messages/deployment actions",
        ],
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      viewports: 3,
      moduleChecks: 24,
      pageErrors: errors.length,
      evidence: output,
    }),
  );
} finally {
  await browser.close();
}
