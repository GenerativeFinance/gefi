// #98 criterion 1: /reviews lists the seven packet items for the selected run, each marked present, missing or not
// established, and each "Show" link moves keyboard focus to where the item is shown. Changing the run rebinds the list.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/packet-contents-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const route = (run, compare) => `${base}/reviews?model=MDL-0007&source=demo&run=${run}&compare=${compare}`;
const expected = [
  ["assumptions", "Financial assumptions", "Present", "snapshot-inputs"],
  ["formulas", "Formulas", "Present", null],
  ["sources", "Sources", "Present", "snapshot-inputs"],
  ["data_rights", "Data rights", "Not established", "packet-scope"],
  ["evaluation", "Evaluation", "Present", "c01-reconciliation"],
  ["code", "Code and configuration", "Missing", null],
  ["proof_scope", "Proof scope", "Not established", "packet-scope"],
];

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await page.goto(route("RUN-2292", "RUN-2291"), { waitUntil: "networkidle" });
    const packet = page.getByTestId("packet-contents");
    await packet
      .getByRole("heading", { name: "Packet contents for RUN-2292 · 4 present · 1 missing · 2 not established" })
      .waitFor();
    const items = packet.getByRole("listitem");
    assert.equal(await items.count(), 7);
    for (const [key, label, status, anchor] of expected) {
      const item = packet.getByTestId(`packet-item-${key}`);
      assert.match(await item.innerText(), new RegExp(`^${label} · ${status} `));
      if (!anchor) continue;
      // Keyboard: focus the link, press Enter, and focus lands on the element that shows the item.
      const link = item.getByRole("link", { name: `Show ${label.toLowerCase()} on this page` });
      await link.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((id) => document.activeElement?.id === id, anchor);
      assert.ok(await page.locator(`#${anchor}`).isVisible());
    }
    assert.equal(await packet.getByTestId("packet-item-code").getByRole("link").count(), 0);
    // The assumptions the packet points to are the selected run's frozen values (#98, 03-033).
    const inputs = page.getByRole("region", { name: "Exact input and review packet" });
    const inputsFor = async () => [
      await inputs.locator("caption").innerText(),
      (await inputs.locator("#snapshot-A-03").innerText()).replace(/\s+/g, " "),
    ];
    let [caption, growth] = await inputsFor();
    assert.match(caption, /^RUN-2292 · ASM-0007 v4 \+ A-03 override · MDL-0007 v1\.3$/);
    assert.match(growth, /^A-03 · Revenue growth 2% per month Downside fixture override/);
    assert.match(await packet.getByTestId("packet-item-evaluation").innerText(), /C-01 reconciliation (passes|fails) for this run/);
    const guide = packet.getByTestId("packet-item-formulas").getByRole("link", { name: "Open the formulas for RUN-2292" });
    const guideHref = await guide.getAttribute("href");
    assert.match(guideHref, /run=RUN-2292/);
    assert.match(guideHref, /metric=closing/);
    const doc = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(doc[0] <= doc[1] + 1, `${width}: no horizontal page scroll (${doc})`);

    // Selecting another run rebinds the list to that run.
    await page.getByLabel("Selected immutable demo run").selectOption("RUN-2291");
    await packet.getByRole("heading", { name: /^Packet contents for RUN-2291 · / }).waitFor();
    assert.match(await packet.getByTestId("packet-item-formulas").innerText(), /for RUN-2291 on the calculation guide/);
    [caption, growth] = await inputsFor();
    assert.match(caption, /^RUN-2291 · ASM-0007 v4 · MDL-0007 v1\.3$/);
    assert.match(growth, /^A-03 · Revenue growth 6% per month Board plan Nov 2026/);

    // The guide link opens the calculation guide for that run.
    await packet.getByRole("link", { name: "Open the formulas for RUN-2291" }).click();
    await page.waitForURL(/metric=closing/);
    assert.match(page.url(), /run=RUN-2291/);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ widths: [1440, 1024, 390], items: expected.map(([k, , s]) => `${k}:${s}`), errors }));
} finally {
  await browser.close();
}
