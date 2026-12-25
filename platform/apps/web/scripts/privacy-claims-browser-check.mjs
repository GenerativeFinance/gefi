// #1288 /privacy claims: disclosures, copyable wording, the unavailable request and the capability link,
// by keyboard at 1440/390/320 px. Nothing is sent; the clipboard is replaced by a stub in the page.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-privacy-claims";
mkdirSync(output, { recursive: true });

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const results = [];
const noOverflow = async (page, label) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `${label} overflows by ${overflow}px`);
};
try {
  for (const width of [1440, 390, 320]) {
    for (const clipboard of ["allowed", "blocked"]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.on("pageerror", (error) => errors.push(String(error)));
      await page.addInitScript((mode) => {
        window.copiedText = null;
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
          writeText: async (text) => {
            if (mode === "blocked") throw new DOMException("blocked", "NotAllowedError");
            window.copiedText = text;
          },
        } });
      }, clipboard);
      await page.goto(`${base}/privacy`, { waitUntil: "networkidle" });
      const section = page.locator("#security-status");
      const claims = section.locator("details[data-claim]");
      assert.equal(await claims.count(), 3);

      for (const claim of await claims.all()) {
        const summary = claim.locator("summary");
        assert.match(await summary.innerText(), /Not certified/, "the status shows while closed");
        assert.ok((await summary.boundingBox()).height >= 44, "44px target");
        await summary.press("Enter");
        assert.equal(await claim.evaluate((el) => el.open), true, "Enter opens the claim");
        const wording = await claim.locator("[data-wording]").innerText();
        assert.match(wording, /^GeFi is not certified to /);
        const copy = claim.getByRole("button", { name: /^Copy wording about / });
        assert.ok((await copy.boundingBox()).height >= 44, "44px target");
        await copy.press("Enter");
        const expected = clipboard === "allowed" ? "Copied" : "Copying is blocked here. Select the text instead.";
        await claim.getByRole("status").filter({ hasText: expected }).waitFor();
        assert.deepEqual((await section.getByRole("status").allTextContents()).filter(Boolean), [expected], "only the last copied claim shows a result");
        assert.equal(await page.evaluate(() => window.copiedText), clipboard === "allowed" ? wording : null);
        assert.equal(await copy.evaluate((el) => el === document.activeElement), true, "focus stays on the button");
      }
      await noOverflow(page, `/privacy with claims open at ${width}`);

      const request = section.getByRole("button", { name: "Request an assurance report" });
      assert.equal(await request.getAttribute("aria-disabled"), "true");
      await section.getByText("Unavailable. No assurance report exists, so there is nothing to request.", { exact: true }).waitFor();
      await page.screenshot({ path: `${output}/privacy-${clipboard}-${width}.png`, fullPage: true });

      const card = section.locator("[data-capability]");
      const status = await card.locator(".st").innerText();
      await section.getByRole("link", { name: "Open the capability table in the demo workspace" }).press("Enter");
      await page.waitForURL("**/programme#h-truth");
      const row = page.getByRole("region", { name: /^Capability truth/ }).locator("tr").filter({ hasText: "Sign-in and sessions" }).first();
      await row.waitFor();
      assert.ok((await row.innerText()).includes(status), "both pages show the same sign-in status");
      await page.goBack();
      await page.waitForURL("**/privacy");
      await claims.first().waitFor();
      results.push({ width, clipboard, claims: 3, status });
      await page.close();
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
