// #100 sensitive-field marking in the /data metadata draft. Needs a running
// production build: GEFI_MODE=demo next build && next start -p 3217.
//   WEB_TEST_URL=http://127.0.0.1:3217 CHROMIUM_EXECUTABLE_PATH=... node scripts/sensitive-fields-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const shots = process.env.WEB_TEST_EVIDENCE;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const checked = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const outbound = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (request.method() !== "GET" || url.pathname.startsWith("/api/")) outbound.push(`${request.method()} ${url.pathname}`);
    });
    await page.goto(base + "/data");
    const region = page.getByRole("region", { name: "Connected dataset and evidence demo" });
    const schema = page.locator("#meta-columns");
    await page.waitForFunction(() => {
      const input = document.querySelector("#meta-columns");
      return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
    });
    const fieldset = region.getByRole("group", { name: "Sensitive fields" });
    const help = page.locator("#meta-sensitive-help");
    const box = (name) => fieldset.getByRole("checkbox", { name: new RegExp(`^Sensitive: ${name} \\(`) });
    const category = (name) => fieldset.getByRole("combobox", { name: `Category for ${name}`, exact: true });
    const focused = (locator) => locator.evaluate((element) => element === document.activeElement);
    async function typeSchema(text) {
      await schema.focus();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("Delete");
      await page.keyboard.type(text);
    }
    async function tabTo(locator, limit = 8) {
      for (let i = 0; i < limit && !(await focused(locator)); i++) await page.keyboard.press("Tab");
      assert.ok(await focused(locator), `reachable by Tab at ${width}`);
    }
    const save = region.getByRole("button", { name: "Keep unregistered metadata draft" });
    async function keep() {
      await save.focus();
      await page.keyboard.press("Enter");
    }

    // 1. Before any schema, nothing can be marked.
    await fieldset.getByText("Enter the typed schema above to list its fields here.").waitFor();
    assert.equal(await fieldset.getByRole("checkbox").count(), 0);
    assert.equal(await fieldset.getByRole("combobox").count(), 0, "no unnamed or orphan category picker");

    // 2. Empty, duplicate and malformed entries are named on their rows and cannot be marked.
    await typeSchema("amount:number:USD,,borrower_id:string:id,email:string:text,email:string:text,bad");
    await fieldset.getByText("Entry 2 is empty. Remove the extra comma; an empty entry cannot be marked.").waitFor();
    await fieldset.getByText("Entry 5 repeats field email from entry 4. Remove the repeat; only the first entry can be marked.").waitFor();
    await fieldset.getByText(/Entry 6 \(.bad.\) is not name:type:unit, so it cannot be marked\./).waitFor();
    assert.equal(await fieldset.getByRole("checkbox").count(), 3, "one checkbox per unique valid field");
    assert.equal(await category("amount").isDisabled(), true, "a category needs a marked field");
    // A disabled picker keeps its name but leaves the Tab order: amount's checkbox → borrower_id's checkbox.
    await box("amount").focus();
    await page.keyboard.press("Tab");
    assert.ok(await focused(box("borrower_id")), "Tab skips the disabled category picker");
    await typeSchema(",,bad");
    assert.equal(await fieldset.getByRole("checkbox").count() + await fieldset.getByRole("combobox").count(), 0, "only invalid entries: no controls");
    await fieldset.getByRole("list", { name: "Fields in the typed schema" }).getByText(/Entry 3 \(.bad.\)/).waitFor();
    await typeSchema("amount:number:USD,,borrower_id:string:id,email:string:text,email:string:text,bad");

    // 3. Keyboard marking: Space checks, then the category select follows in Tab order.
    await tabTo(box("borrower_id"), 12);
    await page.keyboard.press("Space");
    assert.equal(await box("borrower_id").isChecked(), true);
    await page.keyboard.press("Tab");
    assert.ok(await focused(category("borrower_id")), "the category follows its checkbox");
    await page.keyboard.press("ArrowDown");
    assert.equal(await category("borrower_id").inputValue(), "personal_identifier");
    await tabTo(box("email"));
    await page.keyboard.press("Space");
    assert.equal(await category("email").inputValue(), "", "a new marking starts without a category");

    // 4. The rest of the draft (plain fields are filled directly; marking was keyboard-driven).
    for (const [label, value] of [
      ["Dataset name", "Borrower contact ledger"],
      ["Metadata owner", "Demo custodian"],
      ["Location description", "Illustrative local source"],
      ["Rights / license reference", "Pending custodian approval"],
      ["Artifact origin reference", "provider-batch-1209"],
      ["Proposed publication time (ISO UTC)", "2026-12-03T00:00:00Z"],
    ]) await region.getByLabel(label, { exact: true }).fill(value);
    await region.getByLabel("Proposed storage boundary", { exact: true }).selectOption("participant_local");
    await region.getByLabel("Requested purpose", { exact: true }).selectOption("evaluation");

    // 5. Invalid schema and an uncategorized marking are refused; nothing is kept.
    await keep();
    await region.getByRole("alert").filter({ hasText: "Correct the marked metadata fields." }).waitFor();
    assert.equal(await schema.getAttribute("aria-invalid"), "true");
    assert.equal(await region.getByRole("link", { name: /LOCAL-DATA-/ }).count(), 0);

    // 6. Editing the schema keeps markings of fields that remain.
    await typeSchema("amount:number:USD,borrower_id:string:id,email:string:text");
    assert.equal(await fieldset.getByRole("checkbox").count(), 3);
    assert.equal(await box("borrower_id").isChecked(), true);
    assert.equal(await category("borrower_id").inputValue(), "personal_identifier");
    assert.equal(await box("email").isChecked(), true);
    const rowOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(rowOverflow <= 0, `marking rows fit at ${width} (${rowOverflow}px)`);
    if (shots) await fieldset.screenshot({ path: `${shots}/sensitive-rows-${width}.png` });

    // 7. The uncategorized marking alone blocks the draft and receives focus.
    await keep();
    await help.getByText("Each sensitive marking must name a field in this schema and a listed category.").waitFor();
    assert.ok(await focused(category("email")), "focus moves to the marking that needs a category");
    assert.equal(await category("email").getAttribute("aria-invalid"), "true");
    const description = (locator) => locator.evaluate((el) =>
      (el.getAttribute("aria-describedby") ?? "").split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim()).join(" "));
    assert.equal(await description(category("email")), "Each sensitive marking must name a field in this schema and a listed category.",
      "the invalid picker is described by the error");
    assert.equal(await category("borrower_id").getAttribute("aria-invalid"), null, "only the uncategorised picker is invalid");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    assert.equal(await category("email").inputValue(), "contact_detail");
    // Choosing a category answers the error: no stale error stays in the shared description.
    assert.equal(await category("email").getAttribute("aria-invalid"), null);
    assert.match(await description(category("email")), /^Mark fields whose values are sensitive\./);
    assert.ok(await focused(category("email")), "focus stays on the picker after correcting it");

    // 8. Kept as a local draft; no request leaves the page.
    await keep();
    await region.getByRole("status").filter({ hasText: /LOCAL-DATA-[a-f0-9-]+@1 retained/ }).waitFor();
    await keep();
    await region.getByRole("status").filter({ hasText: "no duplicate was created" }).waitFor();

    // 8b. G03-S05: tiles count from the live schema; the comparison table is a named region, its recorded
    // classification is text only and reads "None recorded" for a local draft.
    const tileValue = (label) => region.locator(".kpi").filter({ has: page.locator(".kl", { hasText: new RegExp(`^${label}$`) }) }).locator(".ks").innerText();
    assert.deepEqual([await tileValue("Fields"), await tileValue("Marked sensitive \\(local\\)"), await tileValue("Not marked")], ["3", "2", "1"]);
    assert.equal(await tileValue("Approved classification"), "Not available · no approved state exists");
    const comparison = region.getByRole("region", { name: "Local marking and recorded classification" });
    await comparison.waitFor();
    assert.equal(await comparison.getByRole("row").count(), 4, "header and one row per field");
    assert.equal(await comparison.locator("td[data-label='Recorded classification']").filter({ hasText: "None recorded · a local draft has no service record" }).count(), 3);
    assert.equal(await comparison.locator("td[data-label='Recorded classification'] :is(input, select, button, a)").count(), 0, "recorded classification is text only");
    await comparison.getByRole("cell", { name: "Sensitive · Contact detail" }).waitFor();
    await region.getByLabel("Classification read (demo fixture)").focus();
    await page.keyboard.press("Tab");
    assert.ok(await focused(comparison), "the comparison region follows the preview select in Tab order");
    await region.getByLabel("Classification read (demo fixture)").selectOption("pending_review");
    await region.getByRole("status").filter({ hasText: "Classification proposed · pending review" }).waitFor();
    await region.getByText("Demo fixture · no classification service").waitFor();
    await region.getByLabel("Classification read (demo fixture)").selectOption("none_recorded");

    // 9. Renaming a marked field sets its marking aside and says so; restoring the name restores it.
    await typeSchema("amount:number:USD,borrower_id:string:id,email_address:string:text");
    await fieldset.getByRole("status").filter({ hasText: "Sensitive marking not applied for email: the field is not in the typed schema" }).waitFor();
    assert.deepEqual([await tileValue("Fields"), await tileValue("Marked sensitive \\(local\\)"), await tileValue("Not marked")], ["3", "1", "2"]);
    assert.equal(await tileValue("Marking set aside"), "email · not in the typed schema");
    assert.equal(await box("email_address").isChecked(), false);
    assert.equal(await box("borrower_id").isChecked(), true);
    await typeSchema("amount:number:USD,borrower_id:string:id,email:string:text");
    assert.equal(await box("email").isChecked(), true);
    assert.equal(await category("email").inputValue(), "contact_detail");
    assert.equal((await fieldset.getByRole("status").textContent()).trim(), "");

    // 10. Clearing the form clears every marking.
    await tabTo(region.getByRole("button", { name: "Clear draft form" }), 20);
    await page.keyboard.press("Enter");
    await fieldset.getByText("Enter the typed schema above to list its fields here.").waitFor();
    assert.equal(await schema.inputValue(), "");
    assert.equal((await fieldset.getByRole("status").textContent()).trim(), "");
    await typeSchema("borrower_id:string:id");
    assert.equal(await box("borrower_id").isChecked(), false, "a reset leaves no marking behind");

    // 11. The kept draft lists its markings in schema order.
    await region.getByRole("link", { name: /LOCAL-DATA-[a-f0-9-]+ v1 · Borrower contact ledger/ }).click();
    await page.waitForURL(/LOCAL-DATA-/);
    const pending = region.getByRole("region", { name: "This draft is not a usable dataset version" });
    await pending.waitFor();
    assert.match(await pending.innerText(), /Sensitive fields \(local marking only\)\s+borrower_id · personal identifier, email · contact detail/);

    assert.deepEqual(outbound, [], "the draft makes no write and no API call");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    if (shots) await page.screenshot({ path: `${shots}/sensitive-fields-${width}.png`, fullPage: true });
    assert.deepEqual(errors, []);
    checked.push(width);
    await page.close();
  }
  console.log(`sensitive-field marking verified at ${checked.join(", ")} px`);
} finally {
  await browser.close();
}
