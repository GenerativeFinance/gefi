// #108 / #951: what the generated report preview prints in its ready, stale and blocked states. Uses #951's narrow
// 148 x 132 mm sheet so the report breaks across pages in Chromium's print engine. Each printed page of a stale preview
// must say it is superseded, not only the first; blocked drafts print no report body. 1440, 1024 and 390 px.
// pdftotext may drop the hyphen of an identifier wrapped at a line end, so identifiers allow an optional hyphen.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3372";
const out = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-report-stale-print";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const tidy = (v) => v.replace(/\s+/g, " ").trim();
const pdfPages = async (page, name, width = "148mm", height = "132mm") => {
  const path = `${out}/${name}.pdf`;
  await page.pdf({ path, width, height, margin: { top: "10mm", right: "10mm", bottom: "10mm", left: "10mm" } });
  return execFileSync("pdftotext", [path, "-"], { encoding: "utf8" }).split("\f").map(tidy).filter(Boolean);
};
const results = [];
try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript(() => { window.printCalls = 0; window.print = () => { window.printCalls += 1; }; });
    const rb = page.getByTestId("report-builder");
    const print = rb.getByRole("button", { name: "Print local preview" });
    const r = { width };

    // Ready.
    await page.goto(base + "/reports?run=RUN-2291&compare=RUN-2292");
    await rb.getByRole("radio", { name: /Scenario comparison report/ }).check();
    await rb.getByLabel("Purpose (required)").fill("Downside runway brief");
    await rb.getByRole("button", { name: "Generate preview" }).click();
    await rb.getByTestId("rb-preview").waitFor();
    assert.equal(await print.count(), 1);
    await print.focus(); await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => window.printCalls), 1);
    let pages = await pdfPages(page, `ready-${width}`);
    const all = pages.join(" ");
    assert.match(all, /Base RUN-2291 closes Dec 2028 USD 2,643,025 higher than comparison RUN-?2292/);
    assert.match(all, /RUN-?2291 · Cash-flow run · MDL-0007 v1\.3 · ASM-0007 v4 · demo fixture/);
    assert.match(all, /RUN-?2292 · Cash-flow run · MDL-0007 v1\.3 · ASM-0007 v4 \+ A-03 override · demo fixture/);
    for (const p of pages) assert.doesNotMatch(p, /Print local preview|Generate preview|Download preview|superseded|Superseded|Stale\./);
    r.readyPages = pages.length;

    // Selection moves: stale. No print or download control; a browser print still carries the stale warning on every page.
    await page.getByLabel("Selected immutable demo run").selectOption("DEMO-UPSIDE-08");
    await rb.getByTestId("rb-stale").waitFor();
    assert.equal(await print.count(), 0, "stale: no print action");
    assert.equal(await rb.getByRole("button", { name: "Download preview (JSON)" }).count(), 0);
    pages = await pdfPages(page, `stale-${width}`);
    assert.ok(pages.length >= 2, "the stale preview breaks across pages");
    for (const [i, p] of pages.entries()) {
      assert.match(p, /Runway scenario comparison · superseded/, `stale page ${i + 1} keeps the superseded title`);
      assert.doesNotMatch(p, /Start a comparison of|Print local preview/);
    }
    // Shorter sheets: Chromium no longer repeats the identity header (ready previews too), so every page carries the
    // margin label instead.
    const sheets = [pages];
    for (const [w, h] of [["148mm", "100mm"], ["120mm", "90mm"]]) sheets.push(await pdfPages(page, `stale-${width}-${w}x${h}`, w, h));
    for (const sheet of sheets)
      sheet.forEach((p, i) => assert.match(p, /Superseded report preview · not current/, `stale page ${i + 1} margin label`));
    assert.match(pages.join(" "), /Stale\. .*now selects DEMO-?UPSIDE-?08 against RUN-?2292\. This preview still cites RUN-?2291 against RUN-?2292\./);
    r.stalePages = pages.length;

    // The same for the model-evidence template's simulated source change (#951's stale path).
    await page.goto(base + "/reports");
    await rb.getByRole("radio", { name: /Model evidence report/ }).check();
    await rb.getByLabel("Purpose (required)").fill("Committee readiness");
    await rb.getByRole("button", { name: "Generate preview" }).click();
    await rb.getByTestId("rb-preview").waitFor();
    await rb.getByRole("button", { name: "Simulate a source change" }).click();
    await rb.getByTestId("rb-stale").waitFor();
    assert.equal(await print.count(), 0);
    pages = await pdfPages(page, `source-stale-${width}`);
    assert.ok(pages.length >= 2);
    for (const [i, p] of pages.entries()) assert.match(p, /· superseded/, `source-change stale page ${i + 1} keeps the superseded title`);
    assert.match(pages.join(" "), /Stale\./);
    r.sourceStalePages = pages.length;

    // Blocked: missing run and same-run pair. No preview, no print action; a browser print claims no report.
    for (const [compare, reason] of [["RUN-9999", /RUN-9999 \(cash-flow run\) no longer exists/], ["RUN-2291", /Base and comparison are both RUN-2291/]]) {
      await page.goto(`${base}/reports?run=RUN-2291&compare=${compare}`);
      await rb.getByRole("radio", { name: /Scenario comparison report/ }).check();
      await rb.getByLabel("Purpose (required)").fill("Blocked");
      await rb.getByRole("button", { name: "Generate preview" }).click();
      await rb.getByTestId("rb-issues").filter({ hasText: reason }).waitFor();
      assert.equal(await rb.getByTestId("rb-preview").count(), 0);
      assert.equal(await print.count(), 0);
      assert.equal(await rb.getByTestId("rb-export").getAttribute("data-state"), "blocked");
      const text = (await pdfPages(page, `blocked-${compare}-${width}`)).join(" ");
      assert.doesNotMatch(text, /Closing-cash difference|Authorized report version/, "no report body printed when blocked");
      assert.match(text, reason, "the printed page keeps the blocking reason");
    }
    r.blocked = 2;
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    assert.deepEqual(errors, []);
    results.push(r);
    await page.close();
  }
  console.log(JSON.stringify({ ok: true, results }));
} finally {
  await browser.close();
}
