// WEB_TEST_URL=http://127.0.0.1:3217 node scripts/review-remediation-drafts-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const route = `${base}/reviews?model=MDL-0007&source=demo&run=RUN-2292&compare=RUN-2291`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observations = [];
const press = async (locator) => {
  await locator.focus();
  await locator.press("Enter");
};

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const governanceWrites = [];
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/governance/")) governanceWrites.push(request.url());
    });

    await page.goto(route);
    const finding = page.locator("#finding-F-A-03");
    const draft = finding.getByRole("region", { name: "Reviewer remediation draft" });
    const edit = draft.getByRole("button", { name: "Edit remediation draft" });
    const input = draft.getByRole("textbox", { name: "Proposed remediation" });
    const save = draft.getByRole("button", { name: "Save remediation draft" });
    const saved = draft.getByTestId("saved-remediation-draft");
    const source = draft.getByRole("link", { name: "Frozen RUN-2292/A-03 assumption" });
    await source.waitFor();
    // The server sends the button before React answers it. On a slow machine an earlier press would be lost.
    await edit.evaluate((element) => new Promise((done) => { const look = () => Object.keys(element).some((key) => key.startsWith("__reactProps$")) ? done() : setTimeout(look, 20); look(); }));
    assert.match(await draft.innerText(), /RUN-2292 · MDL-0007 v1.3 · ASM-0007 v4 \+ A-03 override/);
    await press(source);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "snapshot-A-03");
    assert.match(await page.locator("#snapshot-A-03").innerText(), /2% per month[\s\S]*Downside fixture override/);

    await press(edit);
    assert.equal(await input.evaluate((element) => element === document.activeElement), true);
    await input.fill("Attach the source for the 2% downside growth assumption.");
    await press(save);
    await saved.getByText(/revision 1/).waitFor();
    await press(edit);
    await input.fill("Attach the dated 2% source and ask the assumption owner to confirm it.");
    await press(save);
    await saved.getByText(/revision 2/).waitFor();
    await page.reload();
    await saved.getByText(/revision 2/).waitFor();
    assert.match(await saved.innerText(), /dated 2% source/);
    assert.equal(await page.getByLabel("Reason and remaining conditions").inputValue(), "");
    assert.match(await page.getByTestId("review-summary-decision").innerText(), /Unresolved/);

    await press(edit);
    await input.fill("Cancelled change should never appear in a decision.");
    await press(draft.getByRole("button", { name: "Cancel editing" }));
    await draft.getByRole("status").getByText(/Editing cancelled/).waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent === "Edit remediation draft");
    assert.match(await saved.innerText(), /revision 2.*dated 2% source/);
    assert.match(await finding.innerText(), /Open · needs human review/);

    // #82/#98: an unsuccessful view change. Leave with unsaved text, have a calculation refused, and return:
    // the text comes back in the editor, unsaved, without taking focus, and is never shown as a saved revision.
    const nav = page.getByRole("navigation", { name: "Financial journey" });
    const unsaved = "Unsaved: ask the assumption owner for the dated source.";
    await press(edit);
    await input.fill(unsaved);
    await nav.getByRole("link", { name: "Assumptions & graph" }).click();
    await page.getByLabel(/· A-03/).fill("abc");
    await page.getByRole("button", { name: "Calculate local snapshot" }).click();
    await page.getByText(/Enter a percentage such as 3 or 2\.5/).first().waitFor();
    assert.equal(new URL(page.url()).searchParams.get("run"), "RUN-2292", "a refused calculation keeps the run");
    await nav.getByRole("link", { name: "Review packet" }).click();
    await input.waitFor();
    assert.equal(await input.inputValue(), unsaved);
    assert.equal(await input.evaluate((element) => element === document.activeElement), false, "restoring takes no focus");
    await draft.getByRole("status").getByText(/restored\. It has not been saved/).waitFor();
    assert.match(await saved.innerText(), /revision 2.*dated 2% source/);
    assert.doesNotMatch(await saved.innerText(), /Unsaved: ask/);
    // Cancelling discards it: the next return opens no editor.
    await press(draft.getByRole("button", { name: "Cancel editing" }));
    await nav.getByRole("link", { name: "Assumptions & graph" }).click();
    await nav.getByRole("link", { name: "Review packet" }).click();
    await saved.getByText(/revision 2/).waitFor();
    assert.equal(await input.count(), 0, "cancelled text is not restored");

    // Create a revised result while the old draft is still present. The new A-03 finding has its own source.
    const journey = page.getByRole("navigation", { name: "Financial journey" });
    await journey.getByRole("link", { name: "Assumptions & graph" }).click();
    await page.getByLabel(/· A-03/).fill("3");
    await page.getByRole("button", { name: "Calculate local snapshot" }).click();
    await page.waitForURL((url) => /^LOCAL-RUN-/.test(url.searchParams.get("run") ?? ""));
    const revisedRun = new URL(page.url()).searchParams.get("run");
    await journey.getByRole("link", { name: "Review packet" }).click();
    await page.waitForURL((url) => url.pathname === "/reviews" && url.searchParams.get("run") === revisedRun);
    const revisedSource = draft.getByRole("link", { name: "Frozen Custom 3% growth/A-03 assumption" });
    await revisedSource.waitFor();
    assert.match(await draft.innerText(), /ASM-0007 session revision 1/);
    assert.equal(await saved.count(), 0);
    await press(revisedSource);
    assert.match(await page.locator("#snapshot-A-03").innerText(), /3% per month[\s\S]*User-defined demo override/i);
    await press(edit);
    await input.fill("Confirm the revised 3% assumption with its own source.");
    await press(save);
    await saved.getByText(/revision 1/).waitFor();
    assert.match(await saved.innerText(), /revised 3%/);

    await page.goBack();
    await page.goBack();
    await page.goBack();
    await page.waitForURL((url) => url.pathname === "/reviews" && url.searchParams.get("run") === "RUN-2292");
    await saved.getByText(/revision 2/).waitFor();
    assert.match(await saved.innerText(), /dated 2% source/);
    assert.doesNotMatch(await draft.innerText(), /revised 3%|Cancelled change/);
    assert.match(await page.getByTestId("review-summary-decision").innerText(), /Unresolved/);
    assert.deepEqual(governanceWrites, []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    observations.push({ width, originalRun: "RUN-2292", revisedRun, originalDraft: 2, revisedDraft: 1, governanceWrites: 0 });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ observations, pageErrors: errors.length }));
} finally {
  await browser.close();
}
