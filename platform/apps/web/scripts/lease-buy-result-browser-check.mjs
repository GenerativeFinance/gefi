import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3019";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 960 } });
    const response = await page.goto(origin + "/models/lease-vs-buy-analyzer", { waitUntil: "networkidle" });
    assert.equal(response?.status(), 200);
    assert.match(await page.getByRole("region", { name: "Registry requirements" }).innerText(), /Definition availability\s+planned/);
    await page.getByRole("heading", { name: "Executable version unavailable" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Check authorized model versions" }).getAttribute("href"), "/workspace/models");
    const panel = page.getByRole("region", { name: "Lease vs. Buy results" });
    const input = panel.getByLabel("Reference case");
    const status = panel.locator("[aria-live]");
    assert.match(await panel.innerText(), /Read-only fixture replay/);
    assert.match(await status.innerText(), /Lease present cost\s+USD 1.00\s+Buy present cost\s+USD 0.80/);
    await input.focus();
    await page.keyboard.press("ArrowDown");
    await panel.getByText("Both alternatives have the same exact present cost.").waitFor();
    assert.equal(await input.inputValue(), "equivalent");

    await input.selectOption("termination");
    await panel.getByText(/3153139\/1000 USD minor units/).waitFor();
    assert.match(await status.innerText(), /2026-01-01 to 2028-12-31/);
    assert.match(await status.innerText(), /Replacement service on 2028-12-31 · USD 26.62/);
    assert.match(await status.innerText(), /Termination fee USD 1.21 · deposit refund USD 13.31/);
    await input.selectOption("positive-residual");
    await panel.getByText("USD 6.31", { exact: true }).waitFor();
    assert.match(await status.innerText(), /Buy has the lower present cost/);
    await input.selectOption("reversed");
    await panel.getByText("USD −13.69", { exact: true }).waitFor();
    assert.match(await status.innerText(), /Lease has the lower present cost/);

    await input.selectOption("missing");
    await panel.getByRole("heading", { name: "Comparison unavailable" }).waitFor();
    assert.match(await status.innerText(), /terminal purchase residual/);
    assert.doesNotMatch(await status.innerText(), /present cost|USD 0.00/i);
    await input.selectOption("worked");
    await panel.getByText("Buy has the lower present cost.").waitFor();
    assert.match(await panel.innerText(), /Accounting schedules\s+Unavailable/);
    assert.match(await panel.innerText(), /Flexibility and optionality\s+Unpriced/);
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${width}px result does not overflow`);
    await page.close();
    console.log(`Lease vs. Buy workspace cases verified at ${width}px`);
  }
} finally {
  await browser.close();
}
