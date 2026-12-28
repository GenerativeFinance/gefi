// #1255: /admin/ai-tokens in a real browser, through the real web relay and API handler (token-usage-fixture-server.mts). The check only
// sets the request credential. States: this month, last month, a wrong month, a role without access, signed out, an outage and recovery.
//   API_INTERNAL_URL=http://127.0.0.1:4403 next start --port 3361; then
//   WEB_TEST_URL=http://127.0.0.1:3361 FIXTURE_URL=http://127.0.0.1:4403 node scripts/token-usage-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3361", fixture = process.env.FIXTURE_URL ?? "http://127.0.0.1:4403";
const service = state => fetch(`${fixture}/__fixture/${state}`, { method: "POST" });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
try {
  await service("up");
  await Promise.all([1440, 1024, 390, 320].map(async width => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 }), page = await context.newPage();
    page.on("pageerror", error => errors.push(`${width}: ${error.message}`));
    let token = "Bearer gho_FixtureOwner";
    await context.route("**/api/control/v1/**", route => route.continue({ headers: { ...route.request().headers(), ...(token && { authorization: token }) } }));
    const figure = async label => (await page.getByTestId("token-summary").locator("div", { has: page.getByText(label, { exact: true }) }).locator("b").first().innerText());
    const row = name => page.getByRole("row", { name });

    // From Administration, by keyboard.
    await page.goto(`${base}/admin`);
    await page.getByRole("link", { name: "Read AI token usage" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { level: 1, name: "AI token usage" }).waitFor();
    await page.getByTestId("token-summary").waitFor();
    assert.deepEqual([await figure("Monthly allowance"), await figure("Used"), await figure("Left this month"), await figure("Held, use unknown")], ["100,000", "83,571", "14,429", "2,000"]);
    assert.match(await row(/Synthetic owner/).innerText(), /74,321/);
    assert.match(await row(/Synthetic analyst/).innerText(), /9,250/);
    assert.match(await row(/memo-lost/).innerText(), /2,000/);
    assert.match(await row(/pack-refunded/).innerText(), /Nothing left, 10,000 taken back/);
    assert.equal(await page.getByRole("main").locator("form, input, select").count(), 0, "nothing here changes a value");
    const [content, view] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(content <= view + 1, `${width}: ${content} > ${view}`);
    // The total of the longest name is on the screen without scrolling the table.
    const cell = await row(/large-model-with-a-long-name/).getByRole("cell").first().boundingBox();
    assert.ok(cell.x + cell.width <= width, `${width}: the total ends at ${cell.x + cell.width}`);
    if (process.env.WEB_TEST_EVIDENCE) await page.screenshot({ path: `${process.env.WEB_TEST_EVIDENCE}/token-usage-${width}.png`, fullPage: true });

    // Last month has ended; there is no month after this one.
    const months = page.getByRole("navigation", { name: "Month" });
    assert.equal(await months.getByRole("link").count(), 1);
    await months.getByRole("link").click();
    await page.getByText("Unused at the end").waitFor();
    assert.deepEqual([await figure("Used"), await figure("Unused at the end")], ["3,500", "96,500"]);
    assert.equal(await months.getByRole("link").count(), 2);
    await page.goto(`${base}/admin/ai-tokens?month=2099-01`);
    await page.getByRole("heading", { name: "This month cannot be shown" }).waitFor();

    // A role without access and a missing sign-in show no figure.
    for (const [credential, title] of [["Bearer gho_FixtureAnalyst", "Only an owner or admin can see token usage"], ["", "Sign in to see token usage"]]) {
      token = credential;
      await page.goto(`${base}/admin/ai-tokens`);
      await page.getByRole("heading", { name: title }).waitFor();
      assert.equal(await page.getByTestId("token-summary").count(), 0);
    }
    await context.close();
  }));

  // An outage says so, and trying again recovers with the figures.
  await service("down");
  const context = await browser.newContext(), page = await context.newPage();
  await context.route("**/api/control/v1/**", route => route.continue({ headers: { ...route.request().headers(), authorization: "Bearer gho_FixtureOwner" } }));
  await page.goto(`${base}/admin/ai-tokens`);
  const failed = page.getByRole("heading", { name: "Token usage could not be loaded" });
  await failed.waitFor();
  await page.getByRole("button", { name: "Try again" }).click();
  await page.waitForFunction(() => document.activeElement?.textContent === "Token usage could not be loaded");
  await service("up");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByTestId("token-summary").waitFor();
  assert.equal(await failed.count(), 0);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ widths: [1440, 1024, 390, 320], errors: errors.length }));
} finally { await service("up"); await browser.close(); }
