// #2267: the rehearsed explanation on the page of recorded runway cases. Run against the production Next build with
// WEB_TEST_URL set to its origin. A supported answer links each figure to its source; every other answer leaves no text.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3000").replace(/\/$/, ""), output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-runway-rehearsal";
mkdirSync(output, { recursive: true });
const { cases } = JSON.parse(readFileSync(new URL("../src/lib/m8/runway-rehearsal-example.json", import.meta.url), "utf8"));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const DRAFT = "Draft. A person must review it.", TEXT = "closing cash: -70.00 USD (forecast)";
try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [], outside = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => { const url = new URL(request.url()); if (url.origin !== base || url.pathname.startsWith("/api/")) outside.push(request.url()); });
    const part = page.getByTestId("runway-rehearsal"), answer = part.getByRole("group", { name: "Checked answer" });
    const choose = part.getByLabel("Answer to check"), send = part.getByRole("button", { name: "Check this answer" });
    const withheld = async (reason) => {
      await answer.getByText(reason, { exact: true }).waitFor();
      // What the page holds outside its scripts: after a change within the site they still carry the first answer, which is made-up data.
      const words = await page.evaluate(() => { const copy = document.documentElement.cloneNode(true); for (const script of copy.querySelectorAll("script")) script.remove(); return copy.outerHTML; });
      assert.ok(!words.includes(DRAFT) && !words.includes(TEXT), `${reason}: the answer is still on the page`);
      assert.match(await answer.innerText(), /Next: /);
    };
    await page.goto(`${base}/evaluation/runway-reference`);
    await answer.getByText(DRAFT).waitFor();
    await part.getByText("Made-up data, and no AI model.").waitFor();
    await answer.getByText(TEXT, { exact: false }).waitFor();
    // Each source link leads to a figure on the page.
    for (const link of await answer.getByRole("link").all()) assert.equal(await page.locator(await link.getAttribute("href")).count(), 1);
    await answer.getByRole("link", { name: "Closing cash" }).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/#rehearsal-/);
    assert.ok(await page.locator("#rehearsal-2026-03-01_2026-04-01-closing_cash").getByText("-70.00 USD", { exact: true }).isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}`);
    await part.screenshot({ path: join(output, `supported-${width}.png`) });

    // By keyboard to a withheld answer, then Back and Forward.
    await choose.selectOption("a-rounded-amount-in-the-answer");
    await send.focus();
    await page.keyboard.press("Enter");
    await withheld("value_altered");
    await part.screenshot({ path: join(output, `withheld-${width}.png`) });
    await page.goBack();
    await answer.getByText(DRAFT).waitFor();
    assert.equal(await choose.inputValue(), "supported");
    await page.goForward();
    await withheld("value_altered");
    if (width === 320) for (const row of cases) {
      await page.goto(`${base}/evaluation/runway-reference?rehearsal=${encodeURIComponent(row.id)}`);
      await withheld(row.reason);
      assert.ok(!(await page.content()).includes(TEXT), `${row.id}: the server sent the withheld answer`);
    }
    await page.goto(`${base}/evaluation/runway-reference?rehearsal=nothing`);
    await answer.getByText("No answer has this name. Choose one from the list.").waitFor();
    assert.ok(!(await page.content()).includes(TEXT));
    assert.deepEqual([errors, outside], [[], []]);
    await page.close();
  }
  console.log(JSON.stringify({ check: "runway-rehearsal", result: "passed", withheld: cases.length }));
} finally { await browser.close(); }
