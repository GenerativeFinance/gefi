// WEB_TEST_URL=http://127.0.0.1:3217 node scripts/data-draft-version-change-check.mjs
// #100: unsaved metadata-draft fields on /data survive a change of the inspected version in the same tab,
// are announced without taking focus, and are discarded by Keep, Clear or a refresh. Synthetic values only.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const NAME = "Synthetic provider draft";
const SCHEMA = "borrower_id:string:id,amount:number:USD";
const RESTORED = /Unsaved draft fields from earlier in this tab were restored\. They are not kept as a draft until you choose Keep\./;

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(15000);
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await page.goto(`${base}/data?dataset=DS-0102%403`);
    const form = page.locator("form", { has: page.getByRole("heading", { name: "Prepare metadata draft" }) });
    const name = form.getByLabel("Dataset name");
    const schema = form.getByLabel(/Typed schema/);
    const picker = form.getByRole("combobox", { name: "Category for borrower_id" });
    const status = form.getByRole("status").filter({ hasText: RESTORED });
    const selector = page.getByRole("combobox", { name: "Exact dataset version" });
    const changeVersion = async (key) => {
      await selector.selectOption(key);
      await selector.locator("xpath=ancestor::form").getByRole("button").first().click();
      await page.waitForURL((url) => url.searchParams.get("dataset") === key);
    };

    await name.fill(NAME);
    await schema.fill(SCHEMA);
    await form.getByRole("group", { name: "Sensitive fields" }).getByRole("checkbox").first().check();
    await picker.selectOption("personal_identifier");
    await form.getByLabel("Requested purpose").selectOption({ index: 1 });
    const purpose = await form.getByLabel("Requested purpose").inputValue();

    // A different inspected version remounts the workbench; the unrelated draft carries over.
    await changeVersion("DS-0102@1");
    await status.waitFor();
    assert.equal(await name.inputValue(), NAME);
    assert.equal(await schema.inputValue(), SCHEMA);
    assert.equal(await picker.inputValue(), "personal_identifier");
    assert.equal(await form.getByLabel("Requested purpose").inputValue(), purpose);
    assert.equal(await form.getByRole("alert").count(), 0, "restoring is not an error");
    assert.notEqual(await page.evaluate(() => document.activeElement?.closest("form")?.querySelector("h2")?.textContent), "Prepare metadata draft",
      "restoring does not move focus into the draft form");
    assert.match(await form.locator("li").first().innerText(), /including while you inspect another version/);
    // The inspected version did change: the page reports DS-0102 v1, not the draft.
    assert.equal(new URL(page.url()).searchParams.get("dataset"), "DS-0102@1");

    // Back in history restores too; then Clear discards it.
    await page.goBack();
    await page.waitForURL((url) => url.searchParams.get("dataset") === "DS-0102@3");
    await status.waitFor();
    assert.equal(await name.inputValue(), NAME);
    await form.getByRole("button", { name: "Clear draft form" }).click();
    assert.equal(await name.inputValue(), "");
    await form.getByText("The form is clear.", { exact: true }).waitFor();
    await changeVersion("DS-0102@2");
    await page.waitForTimeout(300);
    assert.equal(await name.inputValue(), "", "cleared fields do not come back");
    assert.equal(await status.count(), 0);

    // A refresh discards unsaved fields, as the copy says.
    await name.fill(NAME);
    await page.reload();
    await name.waitFor();
    assert.equal(await name.inputValue(), "");

    // Keeping the draft ends the unsaved state: a later version change restores nothing.
    await name.fill(NAME);
    await schema.fill("amount:number:USD");
    for (const [label, value] of [["Metadata owner", "Synthetic custodian"], ["Proposed publication time (ISO UTC)", "2026-12-02T00:00:00Z"],
      ["Artifact origin reference", "syn-batch-1"], ["Location description", "Synthetic region"], ["Rights / license reference", "SYN-LICENCE-1"]]) {
      await form.getByLabel(label).fill(value);
    }
    await form.getByLabel("Proposed storage boundary").selectOption({ index: 1 });
    await form.getByLabel("Requested purpose").selectOption({ index: 1 });
    await form.getByRole("button", { name: "Keep unregistered metadata draft" }).click();
    await form.getByRole("status").filter({ hasText: /retained as an unregistered metadata draft|already holds/ }).waitFor();
    await changeVersion("DS-0102@1");
    await page.waitForTimeout(300);
    assert.equal(await status.count(), 0, "a kept draft is not announced as unsaved");
    assert.equal(await name.inputValue(), "");
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ widths: [1440, 1024, 390], pageErrors: 0 }));
} finally {
  await browser.close();
}
