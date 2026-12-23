// WEB_TEST_URL=http://127.0.0.1:3217 node scripts/scenario-draft-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const url = new URL("/scenarios", process.env.WEB_TEST_URL || "http://127.0.0.1:3217");
const output = process.env.WEB_TEST_EVIDENCE;
if (output) mkdirSync(output, { recursive: true });
const storageKey = "gefi:scenario-configurations";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const press = async locator => { await locator.focus(); await locator.press("Enter"); };

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const writes = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (request.url().includes("/api/control/") && !["GET", "HEAD"].includes(request.method())) writes.push(request.url());
    });
    page.on("dialog", dialog => dialog.accept());
    await page.goto(url.href);
    const editor = page.getByRole("region", { name: "Conditional generation · configuration request" });
    const task = editor.getByLabel("Task", { exact: true });
    const horizon = editor.getByLabel("Horizon (monthly periods)");
    const paths = editor.getByLabel("Sample paths");
    const seed = editor.getByLabel("Exact decimal seed");
    const condition = editor.getByLabel("Illustrative condition preset");
    const review = editor.getByRole("button", { name: "Review configuration request" });
    const save = editor.getByRole("button", { name: "Keep configuration request · this tab" });
    const cancel = editor.getByRole("button", { name: "Cancel unsaved edits" });
    const cannotRun = editor.getByRole("button", { name: "Run new generation · unavailable" });
    const list = editor.getByText(/^Saved configuration variants · this tab/);
    const read = () => Promise.all([horizon.inputValue(), paths.inputValue(), seed.inputValue(), condition.inputValue()]);
    const draftState = () => editor.getByText(/^(Unsaved edits|Saved variant LOCAL-DRAFT-|Reference settings)/);
    const expectDraft = async (text, values) => {
      await draftState().filter({ hasText: text }).waitFor();
      assert.deepEqual(await read(), values);
    };
    const first = ["8", "12", "9223372036854775807", "stress"];
    const second = ["6", "24", "7", "no_stress"];

    await expectDraft("Reference settings", ["6", "3", "447553635756223879", "stress"]);
    assert.ok(await cannotRun.isDisabled());
    await horizon.fill("0");
    await paths.fill("12");
    await press(review);
    assert.equal(await horizon.getAttribute("aria-invalid"), "true");
    assert.ok(await horizon.evaluate(element => element === document.activeElement));
    assert.equal(await save.count(), 0);
    assert.match(await list.innerText(), /\(0\)$/);
    await press(cancel);
    await expectDraft("Reference settings", ["6", "3", "447553635756223879", "stress"]);
    assert.equal(await horizon.getAttribute("aria-invalid"), "false");

    await horizon.fill(first[0]);
    await paths.fill(first[1]);
    await seed.fill(first[2]);
    await press(review);
    const reviewed = editor.getByRole("region", { name: "Review request · no execution" });
    assert.match(await reviewed.innerText(), /ENG-28 public synthetic history summary · USD, two minor digits/);
    assert.match(await reviewed.innerText(), /8 monthly periods from July 2025/);
    await press(save);
    await expectDraft("Saved variant LOCAL-DRAFT-1", first);
    assert.ok(await task.evaluate(element => element === document.activeElement));
    await paths.fill("15");
    await condition.selectOption("no_stress");
    await expectDraft("Unsaved edits · based on LOCAL-DRAFT-1", ["8", "15", first[2], "no_stress"]);
    await press(cancel);
    await expectDraft("Saved variant LOCAL-DRAFT-1", first);
    assert.ok(await task.evaluate(element => element === document.activeElement));

    await horizon.fill(second[0]);
    await paths.fill(second[1]);
    await seed.fill(second[2]);
    await condition.selectOption(second[3]);
    await press(review);
    await press(save);
    await expectDraft("Saved variant LOCAL-DRAFT-2", second);
    await press(list);
    await editor.getByText("Source for these variants: ENG-28 public synthetic history summary · USD, two minor digits.").waitFor();
    assert.match(await editor.getByText(/8 monthly periods · 12 paths · seed/).innerText(), /9223372036854775807/);
    assert.match(await editor.getByText(/6 monthly periods · 24 paths · seed/).innerText(), /seed 7 · No stress/);
    await press(editor.getByRole("button", { name: "Restore LOCAL-DRAFT-1" }));
    await expectDraft("Saved variant LOCAL-DRAFT-1", first);
    assert.ok(await task.evaluate(element => element === document.activeElement));
    await press(review);
    await press(save);
    assert.match(await list.innerText(), /\(2\)$/);

    await press(page.getByRole("link", { name: "Compare recorded cash scenarios", exact: true }));
    await page.waitForURL("**/scenarios/observed");
    // This journey covers draft recovery after a completed comparison navigation.
    // The pending route transition is covered separately by #1583.
    await page.getByRole("heading", { level: 1, name: "Compare recorded cash scenarios" }).waitFor();
    await page.goBack();
    await page.waitForURL("**/scenarios");
    const restoreSecond = editor.getByRole("button", { name: "Restore LOCAL-DRAFT-2" });
    if (!await restoreSecond.isVisible()) await press(list);
    await press(restoreSecond);
    await expectDraft("Saved variant LOCAL-DRAFT-2", second);
    assert.ok(await cannotRun.isDisabled());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    await page.reload();
    await expectDraft("Saved variant LOCAL-DRAFT-2", second);
    assert.match(await list.innerText(), /\(2\)$/);
    await press(list);
    await press(editor.getByRole("button", { name: "Restore LOCAL-DRAFT-1" }));
    await expectDraft("Saved variant LOCAL-DRAFT-1", first);
    if (output && width === 390) {
      await list.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(output, "restored-390.jpg"), type: "jpeg", quality: 75 });
    }
    await press(editor.getByRole("button", { name: "Remove LOCAL-DRAFT-2" }));
    assert.ok(await list.evaluate(element => document.activeElement === element));
    assert.match(await list.innerText(), /\(1\)$/);
    await page.reload();
    await expectDraft("Saved variant LOCAL-DRAFT-1", first);
    assert.match(await list.innerText(), /\(1\)$/);

    await page.evaluate(key => {
      const stored = JSON.parse(sessionStorage.getItem(key));
      sessionStorage.setItem(key, JSON.stringify({ ...stored, source: "replaced synthetic source" }));
    }, storageKey);
    await page.reload();
    await editor.getByText("Kept variants belong to an earlier producer or source. They were withheld.").waitFor();
    await expectDraft("Reference settings", ["6", "3", "447553635756223879", "stress"]);
    assert.match(await list.innerText(), /\(0\)$/);
    await press(editor.getByRole("button", { name: "Clear unavailable variants" }));
    assert.ok(await task.evaluate(element => element === document.activeElement));
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    console.log(`${width}px: edit, cancel, validated keep, Back, reload, earlier variant, remove, stale source refusal, keyboard recovery and no writes`);
    await page.close();
  }

  const denied = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await denied.addInitScript(key => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Storage denied", "QuotaExceededError");
      return write.call(this, name, value);
    };
  }, storageKey);
  await denied.goto(url.href);
  const editor = denied.getByRole("region", { name: "Conditional generation · configuration request" });
  const horizon = editor.getByLabel("Horizon (monthly periods)");
  await horizon.fill("8");
  await press(editor.getByRole("button", { name: "Review configuration request" }));
  await press(editor.getByRole("button", { name: "Keep configuration request · this tab" }));
  await editor.getByText("This browser could not keep the configuration. The editor and previously kept variants are unchanged.").waitFor();
  assert.equal(await horizon.inputValue(), "8");
  assert.equal(await denied.evaluate(key => sessionStorage.getItem(key), storageKey), null);
  console.log("390px: a refused storage write preserves the unsaved configuration");
  await denied.close();
} finally {
  await browser.close();
}
