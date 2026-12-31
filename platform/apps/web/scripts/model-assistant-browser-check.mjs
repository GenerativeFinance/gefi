// #1574, #57: the assistant panel on the built model pages. Start the built app, then run this file with node.
// It checks that the panel is this model's own, that it is off, and that opening it asks no service for anything.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-model-assistant";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const REGISTER = JSON.parse(readFileSync(new URL("../../../docs/financial/model-evidence-register.json", import.meta.url), "utf8")).models;
// slug, versions that must be declared at least, then text that only this model's panel has. The exact number comes from the
// committed register: other pull requests declare new versions.
const MODELS = [["vc-method-valuation", 1, "exitMultiplePpm"], ["startup-runway-tracker", 1, "fundingScenarioId"], ["carve-out-model", 3, "carve-out-1.1.0"], [REGISTER.find((model) => model.declaredVersions.length === 0).slug, 0, "No version of this model is declared"]];
try {
  const page = await browser.newPage(), errors = [], calls = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("request", (request) => { if (/\/api\/|generative/.test(new URL(request.url()).pathname)) calls.push(`${request.method()} ${request.url()}`); });
  for (const [slug, least, own] of MODELS) {
    const row = REGISTER.find((model) => model.slug === slug), versions = row ? row.declaredVersions.length : 0;
    assert.ok(least === 0 ? versions === 0 : versions >= least, `${slug}: ${versions} declared`);
    const answer = await page.goto(`${base}/models/${slug}`), panel = page.locator('[data-state="model-assistant.off"]');
    assert.equal(answer.status(), 200, slug);
    await panel.getByText("The AI assistant is off.").waitFor();
    assert.equal(await panel.locator("input, textarea, button, form").count(), 0, `${slug}: nothing to ask with while it is off`);
    assert.equal(await panel.locator('details:has(a[href*="/declarations/"])').count(), versions, slug);
    assert.ok((await panel.textContent()).includes(own), `${slug}: ${own}`);
    for (const [other, , text] of MODELS) if (other !== slug) assert.ok(!(await panel.textContent()).includes(text), `${slug} shows ${other}'s ${text}`);
    // By keyboard: every closed part opens.
    const closed = panel.locator("details:not([open]) > summary");
    for (let left = await closed.count(); left > 0; left--) {
      await closed.first().focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((count) => document.querySelectorAll('[data-state="model-assistant.off"] details:not([open])').length === count, left - 1);
    }
    for (const width of [1440, 1024, 720, 390, 320]) { // 720 is a 1440 px window at 200% zoom
      await page.setViewportSize({ width, height: 900 });
      const outside = await panel.evaluate((node) => [...node.querySelectorAll("*")].filter((child) => child.getBoundingClientRect().right > node.getBoundingClientRect().right + 1).map((child) => child.outerHTML.slice(0, 90)));
      assert.deepEqual(outside, [], `${slug} at ${width}`);
      if (width === 1440 || width === 320) await panel.screenshot({ path: `${output}/${slug}-${width}.png` });
    }
  }
  assert.deepEqual([errors, calls], [[], []]);
  console.log(JSON.stringify({ check: "model-assistant", result: "passed", models: MODELS.map(([slug]) => slug) }));
} finally { await browser.close(); }
