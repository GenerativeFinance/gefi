import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

async function activate(link) {
  await link.focus();
  await link.press("Enter");
}

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    const selected = page.getByRole("region", { name: "Selected descriptor", exact: true });
    const search = page.getByRole("searchbox", { name: "Search demo catalogue" });
    const first = page.getByLabel("First version");
    const second = page.getByLabel("Second version");
    const domain = page.getByRole("combobox", { name: /^Domain/ });
    const version = (id) => page.getByRole("article", { name: `Version ${id}`, exact: true });

    await page.goto(base + "/marketplace");
    await selected.getByRole("button", { name: "Start 14-day demo trial" }).click();
    const trial = selected.getByText(/Demo trial ENT-DEMO-0007-T1 · Dec 7, 2026 to Dec 21, 2026/);
    await trial.waitFor();
    await search.fill("SME");
    await domain.selectOption("Lending");
    await page.getByRole("button", { name: /^SME 12-month default classifier/ }).click();
    await page.waitForURL((url) => url.searchParams.get("model") === "MDL-0012");
    const listingUrl = page.url();
    assert.equal(new URL(listingUrl).searchParams.get("model"), "MDL-0012");

    const link = selected.getByRole("link", { name: "Compare versions" });
    await activate(link);
    await page.waitForURL(/\/marketplace\/compare\?/);
    await version("0.5").waitFor();
    assert.equal(await first.inputValue(), "0.5");
    assert.equal(await second.inputValue(), "0.6");
    assert.match(await version("0.5").innerText(), /EVAL-0440 · AUC 0\.781.*fixture split/);
    assert.match(await version("0.5").innerText(), /REV-0058/);
    assert.match(await version("0.6").innerText(), /No evaluation of v0\.6\. EVAL-0440 covers v0\.5 only/);
    assert.doesNotMatch(await version("0.6").innerText(), /AUC 0\.781|REV-0058/);
    for (const id of ["0.5", "0.6"]) {
      assert.match(await version(id).innerText(), /Paper use\s+Ineligible/);
      assert.match(await version(id).innerText(), /Inspect the demo specification and retained evidence/);
    }
    assert.match(await version("0.6").innerText(), /GPU runtime \(planned\)\. Unsupported/);
    assert.equal(await page.getByRole("link", { name: /Open in paper|Open in research/ }).count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}px`);

    await page.goBack();
    await page.waitForURL(listingUrl);
    await selected.getByRole("heading", { name: /SME.*v0\.5/ }).waitFor();
    assert.equal(await search.inputValue(), "SME");
    assert.equal(await domain.inputValue(), "Lending");

    await activate(link);
    await version("0.5").waitFor();
    await second.selectOption("0.5");
    await activate(page.getByRole("button", { name: "Compare selected versions" }));
    await page.getByRole("status").filter({ hasText: "Choose two different versions" }).waitFor();
    assert.equal(await page.getByRole("article", { name: /^Version / }).count(), 0);
    await first.selectOption("0.4");
    await second.selectOption("0.5");
    await activate(page.getByRole("button", { name: "Compare selected versions" }));
    await version("0.4").waitFor();
    assert.match(await version("0.4").innerText(), /EVAL-0431 · AUC 0\.764/);
    assert.match(await version("0.4").innerText(), /GR-0031 · expired 2026-11-30/);

    const returnLink = page.getByRole("link", { name: "Return to selected listing" });
    const target = listingUrl + "#marketplace-selection";
    assert.equal(new URL(await returnLink.getAttribute("href"), base).href, target);
    await activate(returnLink);
    await page.waitForURL(target);
    await page.waitForFunction(() => document.activeElement?.id === "marketplace-selection");
    assert.equal(await search.inputValue(), "SME");
    assert.equal(await domain.inputValue(), "Lending");

    await page.getByRole("button", { name: "Clear all filters (1)" }).click();
    await search.fill("");
    await page.getByRole("button", { name: /^Atlas cash-flow & runway/ }).click();
    await trial.waitFor();

    await page.goto(base + "/marketplace/compare?first=0.5&second=0.6");
    await page.reload();
    await version("0.6").waitFor();
    assert.equal(await first.inputValue(), "0.5");
    assert.equal(await second.inputValue(), "0.6");
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Marketplace comparison verified at ${width}px`);
  }
} finally {
  await browser.close();
}
