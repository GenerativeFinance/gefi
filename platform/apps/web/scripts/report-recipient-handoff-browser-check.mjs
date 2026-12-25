// Run against next start with WEB_TEST_URL pointing to the local GeFi build.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE;
if (output) mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observed = [];
const errors = [];

try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", error => errors.push(`${width}: ${error.message}`));
    const submissions = [];
    page.on("request", request => {
      if (request.method() === "POST") submissions.push(request.url());
    });
    await page.goto(base + "/reports");
    const builder = page.getByTestId("report-builder");
    const handoff = builder.getByRole("region", { name: "Named-recipient handoff" });
    const generate = builder.getByRole("button", { name: /^Generate (?:historical )?preview(?: again)?$/ });
    const download = builder.getByRole("button", { name: "Download preview (JSON)" });
    const openPreview = async () => {
      await generate.press("Enter");
      await page.waitForFunction(() => document.activeElement?.id === "rb-preview-h");
    };
    const file = async () => {
      const reading = page.waitForEvent("download");
      await download.press("Enter");
      return JSON.parse(readFileSync(await (await reading).path(), "utf8"));
    };
    const status = async () => (await handoff.innerText()).replace(/\s+/g, " ");

    await builder.getByRole("radio", { name: /Model evidence report/ }).check();
    await builder.getByRole("radio", { name: /^Named recipients/ }).check();
    assert.match(await status(), /Intended recipients None selected/);
    assert.match(await status(), /Authorized report version Unavailable.*Delivery Unavailable/);
    await builder.getByLabel("Purpose (required)").fill("Review the model evidence");
    await generate.press("Enter");
    assert.match(await builder.getByTestId("rb-issues").innerText(), /Choose at least one named recipient/);
    await page.waitForFunction(() => document.activeElement?.dataset.testid === "rb-issues");
    assert.equal(await download.count(), 0);

    await builder.getByRole("checkbox", { name: "Tomás Weber" }).press("Space");
    await openPreview();
    assert.match(await status(), /Intended recipients Tomás Weber.*Preview source versions MDL-0012 · v0\.5/);
    const first = await file();
    assert.deepEqual(first.audience, { visibility: "named", recipients: ["Tomás Weber"], delivered: false });
    assert.match(first.sources.find(source => source.id === "MDL-0012").version, /^v0\.5/);

    await builder.getByRole("checkbox", { name: "Tomás Weber" }).press("Space");
    await builder.getByRole("checkbox", { name: "Leila Haddad" }).press("Space");
    assert.match(await status(), /Intended recipients Leila Haddad Preview source versions No preview for the current draft/);
    assert.doesNotMatch(await status(), /Tomás Weber|v0\.5/);
    assert.equal(await download.count(), 0);
    await openPreview();
    await openPreview();
    assert.equal(await builder.getByTestId("rb-preview").count(), 1);
    assert.deepEqual((await file()).audience, { visibility: "named", recipients: ["Leila Haddad"], delivered: false });
    assert.match(await status(), /Authorized report version Unavailable.*Delivery Unavailable/);

    await builder.getByRole("button", { name: "Simulate a source change" }).press("Enter");
    assert.match(await status(), /Superseded preview MDL-0012 · v0\.5/);
    assert.match(await status(), /Authorized report version Unavailable.*Delivery Unavailable/);
    assert.equal(await download.count(), 0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    // scrollbar-gutter: stable makes scrollWidth smaller than clientWidth on tall pages.
    assert.ok(overflow <= 0, `report handoff overflows by ${overflow}px at ${width}px`);
    if (output) await handoff.screenshot({ path: join(output, `handoff-${width}.png`) });

    await builder.getByRole("radio", { name: /^Private/ }).check();
    assert.equal(await handoff.count(), 0);
    await openPreview();
    assert.deepEqual((await file()).audience, { visibility: "private", recipients: [], delivered: false });
    assert.deepEqual(submissions, []);
    observed.push({ width, height, selected: first.audience.recipients, replacement: ["Leila Haddad"],
      sourceVersion: first.sources.find(source => source.id === "MDL-0012").version,
      authorizedVersion: null, delivery: "unavailable", submissions: submissions.length, overflow });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(observed));
} finally {
  await browser.close();
}
