// #328 trust path: privacy, legal and pricing at 1440/390/320 px, plus contact delivery states.
// CONTACT_MODE=unavailable: the app runs without CONTACT_WEBHOOK_URL.
// CONTACT_MODE=failing: the app's CONTACT_WEBHOOK_URL points at FAILING_WEBHOOK_PORT, which this
// script serves with HTTP 500 first, and with an accepted answer for "Try again". Only fictional details are typed; nothing is delivered anywhere.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-trust-path";
const mode = process.env.CONTACT_MODE || "unavailable";
mkdirSync(output, { recursive: true });

let webhookHits = 0, accept = false;
const received = [];
const webhook = mode === "failing"
  ? createServer(async (req, res) => {
      webhookHits += 1;
      let body = "";
      for await (const chunk of req) body += chunk;
      if (!accept) return res.writeHead(500).end();
      received.push(JSON.parse(body));
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ reference: "TEST-0001" }));
    })
      .listen(Number(process.env.FAILING_WEBHOOK_PORT || 3399), "127.0.0.1")
  : null;

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
const results = [];
const placeholder = /\[[^\]]*(confirm|period|date|policy text|legal entity)[^\]]*\]|Design review note|text to migrate/i;
try {
  if (mode === "unavailable") {
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["/privacy", "/legal", "/pricing"]) {
        await page.goto(base + path);
        const text = await page.locator("main").innerText();
        assert.doesNotMatch(text, placeholder, `${path} at ${width}`);
        const pending = await page.locator("[data-pending]").count();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(overflow <= 0, `${path} overflows by ${overflow}px at ${width}`);
        results.push({ width, path, pending, overflow });
        await page.screenshot({ path: `${output}${path.replace("/", "-")}-${width}.png`, fullPage: true });
      }
      const pricing = page.getByRole("main");
      assert.doesNotMatch(await pricing.innerText(), /\$499|\$0\.0008|5,000 API calls|billed monthly|annual agreement/);
      await pricing.getByText("No paid model licences are on sale today.", { exact: true }).waitFor();
      assert.equal(await pricing.locator("button[aria-pressed]").count(), 0);

      const faq = pricing.getByText("Is there a free trial of Pro?", { exact: true });
      await faq.press("Enter");
      await pricing.getByText("A public Pro trial is unavailable.", { exact: true }).waitFor();
      await pricing.locator('[data-pending="pro-trial"]').getByRole("link", { name: "Not confirmed yet" }).press("Enter");
      await page.waitForURL("**/legal#open-pro-trial");
      await page.locator("#open-pro-trial").getByText("Commercial owner", { exact: false }).waitFor();
      await page.goBack();
      await page.waitForURL("**/pricing");

      for (const id of ["pro-price", "usage-terms", "enterprise-terms"]) {
        await pricing.locator(`[data-pending="${id}"]`).getByRole("link", { name: "Not confirmed yet" }).press("Enter");
        await page.waitForURL(`**/legal#open-${id}`);
        const item = page.locator(`#open-${id}`);
        await item.getByText("Commercial owner", { exact: false }).waitFor();
        assert.equal(await item.isVisible(), true);
        await page.goBack();
        await page.waitForURL("**/pricing");
      }

      await pricing.getByRole("link", { name: "Request access", exact: true }).press("Enter");
      await page.waitForURL("**/contact?topic=access");
      await page.getByRole("heading", { name: "Request access or a call", exact: true }).waitFor();
      const contactOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      assert.equal(contactOverflow, false);
      results.push({ width, path: "/pricing", commercialTerms: "unconfirmed", publicTrial: "unavailable", requestPath: "/contact?topic=access" });
      // Legal: one row per open item; the caption states the count and date.
      await page.goto(base + "/legal");
      const count = await page.locator("#oi-count").innerText();
      const rows = await page.locator(".open-items > li").count();
      assert.match(count, new RegExp(`^${rows} open items as of \\d{1,2} [A-Z][a-z]{2} \\d{4}$`));
      // Privacy → the chip opens its open item on /legal.
      await page.goto(base + "/privacy");
      // The panels (below 960 px) and the comparison table (above) each hold one copy.
      await page.locator('[data-pending="contact-processor"] a:visible').first().click();
      await page.waitForURL("**/legal#open-contact-processor");
      const row = page.locator("#open-contact-processor");
      assert.match(await row.innerText(), /Privacy policy owner/);
      assert.ok(await row.isVisible());
    }
  }

  // Contact: edited-input validation, then the delivery state for this mode.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(base + "/contact?topic=privacy");
  await page.locator("#c-name").fill("Test Visitor");
  await page.locator("#c-email").fill("not-an-email");
  await page.getByRole("button", { name: /send request/i }).click();
  await page.getByText("Enter an email like name@company.com.").waitFor();
  await page.locator("#c-email").fill("visitor@example.com");
  const message = page.locator("#c-msg");
  await message.fill("Fictional test message; please ignore.");
  await page.getByRole("button", { name: /send request|try again/i }).click();
  const status = page.locator('[role="status"]').filter({ hasText: /accepted|connected/ });
  if (mode === "failing") {
    await status.getByText("Your request wasn’t accepted.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Try again" }).count(), 1);
    assert.ok(webhookHits >= 1, "the failing endpoint was called");
  } else {
    await status.getByText("The contact form isn’t connected yet, so your request wasn’t forwarded.").waitFor();
    assert.equal(await status.locator('[data-pending="direct-contact"]').count(), 1);
  }
  assert.equal(await message.inputValue(), "Fictional test message; please ignore.");
  await page.screenshot({ path: `${output}/contact-${mode}-390.png`, fullPage: true });
  if (mode === "failing") {
    // The same text goes out once more. Only an accepted answer is called accepted, and the form then closes.
    accept = true;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("Request accepted by the contact service.").waitFor();
    await page.getByText(/Reference TEST-0001\. This does not book a meeting/).waitFor();
    assert.deepEqual(received, [{ topic: "privacy", name: "Test Visitor", email: "visitor@example.com", organisation: "", message: "Fictional test message; please ignore.", source: "gefi-web/contact" }]);
    assert.equal(await page.getByRole("button", { name: /send request|try again/i }).count(), 0);
    assert.equal(await message.isDisabled(), true);
  }
  results.push({ contact: mode, webhookHits, textKept: true });

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results-${mode}.json`, JSON.stringify({ base, mode, results }, null, 2));
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
  webhook?.close();
}
