import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const viewer = page.getByRole("region", { name: "GF-M64 options research" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const route = new URL("/evaluation/evidence?run=RUN-2291", base);
    async function enter(kind, attempt) {
      const url = new URL(route);
      url.searchParams.set("optionsStudy", kind);
      if (attempt) url.searchParams.set("optionsAttempt", attempt);
      await page.goto(url.href);
    }
    async function resultSource(revision, hash) {
      const source = viewer.getByRole("link", { name: "Final attempt 1 artifact", exact: true });
      assert.match(await source.getAttribute("href"), new RegExp("/blob/" + revision + "/"));
      await viewer.getByText(hash, { exact: true }).waitFor();
    }

    await page.goto(route.href);
    await viewer.getByRole("link", { name: "Surface calibration", exact: true }).press("Enter");
    await viewer.getByRole("heading", { name: "Surface calibration · recorded result" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("run"), "RUN-2291");
    await viewer.getByText("0.017534109922226697 USD per underlying unit", { exact: true }).waitFor();
    assert.equal(await viewer.getByText("gap-wide · hedged", { exact: true }).count(), 0);
    await viewer.getByText("Configuration and assumptions", { exact: true }).press("Enter");
    await viewer.getByText("2026-12-08T12:00:00Z", { exact: true }).waitFor();
    await viewer.getByText("85, 95, 105, 115, 135", { exact: true }).waitFor();
    await resultSource("7157b6512cd4d92386e05b7f19c70afb8957f13d", "e12250ba7a9137a2225f8ba806c25b642f82e18cce2faf637186bff08073119f");

    await viewer.getByRole("link", { name: "Paper-hedge P&L", exact: true }).press("Enter");
    await viewer.getByRole("heading", { name: "Paper-hedge P&L · recorded result" }).waitFor();
    await viewer.getByText("-478.5139908732157126943714261115105715747 USD", { exact: true }).waitFor();
    assert.equal(await viewer.getByText("Noisy holdout price RMSE", { exact: true }).count(), 0);
    const settings = viewer.getByText("Configuration and assumptions", { exact: true });
    if (await settings.locator("..").getAttribute("open") === null) await settings.press("Enter");
    await viewer.getByText(/Credit 0\.02, debit 0\.05 per year/).waitFor();
    await viewer.getByText(/0\.50 USD per option contract and 0\.004 USD per underlying unit/).waitFor();
    await resultSource("d48f714ca1071078390d6e0353816966259b62e3", "d850aad15bb8f242d9e19aff823aa0505c01bcfc6fd9bc3450ad18a3f5fba026");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `${width}px viewport overflowed by ${overflow}px`);

    await enter("combined");
    await viewer.getByRole("status").getByText("Combined claim unsupported.").waitFor();
    assert.equal(await viewer.getByRole("link", { name: "Final attempt 1 artifact" }).count(), 0);
    await enter("paper-hedge", "2");
    await viewer.getByRole("status").getByText("Research result unavailable.").waitFor();
    assert.equal(await viewer.getByRole("link", { name: "Final attempt 1 artifact" }).count(), 0);
    assert.deepEqual(errors, []);
    results.push({ width, studies: 2, unsupported: true, absent: true, overflow });
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(results));
