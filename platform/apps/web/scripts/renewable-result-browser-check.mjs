import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:33156";
const folder = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-renewable-browser";
mkdirSync(folder, { recursive: true });
const manifest = JSON.parse(readFileSync(new URL("../src/lib/m8/renewable-result-manifest.json", import.meta.url)));
const route = "/models/renewable-project-modeler/results";
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [], errors = [], screenshots = [];

async function selected(page, id) {
  const expected = manifest.cases.find(c => c.id === id);
  await page.locator(`[data-testid="renewable-result"][data-case="${id}"]`).waitFor();
  assert.equal(await page.getByTestId("renewable-result").getAttribute("data-version"), expected.version);
  assert.match(await page.getByTestId("renewable-energy").innerText(), new RegExp(id));
  assert.ok(await page.getByText("authorized execution unavailable", { exact: false }).count());
  const geometry = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
  assert.ok(geometry.content <= geometry.viewport, JSON.stringify(geometry));
  return geometry;
}
async function screenshot(page, name) {
  const path = `${folder}/${name}.jpg`;
  await page.screenshot({ path, fullPage: true, type: "jpeg", quality: 75 });
  screenshots.push({ file: `${name}.jpg`, sha256: createHash("sha256").update(readFileSync(path)).digest("hex") });
}

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", e => errors.push({ width, error: e.message }));
    await page.goto(base+"/models/renewable-project-modeler");
    await page.getByRole("link", { name: "Inspect recorded renewable results" }).click();
    await selected(page, "construction-paid");
    const select = page.getByLabel("Recorded case and model version");
    for (const c of manifest.cases) {
      await select.selectOption(c.id);
      const geometry = await selected(page, c.id);
      observations.push({ width, case: c.id, version: c.version, state: "passed", ...geometry });
    }
    await select.selectOption("negative-price-250000");
    await selected(page, "negative-price-250000");
    const energy = page.getByTestId("renewable-energy");
    assert.match(await energy.innerText(), /18 MWh/);
    assert.match(await energy.innerText(), /6 MWh.*supplied 25%/s);
    assert.match(await energy.innerText(), /−0\.90 USD/);
    assert.match(await page.getByTestId("renewable-min-dscr").innerText(), /Unavailable/);
    await page.reload();
    await selected(page, "negative-price-250000");
    await energy.focus();
    assert.ok(await energy.evaluate(e => e === document.activeElement));
    await screenshot(page, `negative-price-${width}`);
    await select.selectOption("construction-unpaid");
    await selected(page, "construction-unpaid");
    assert.match(await page.getByTestId("renewable-blocked").innerText(), /Default terms required/);
    assert.equal(await page.getByTestId("renewable-unpaid-interest").innerText(), "0.12 USD");
    assert.match(await page.getByTestId("renewable-energy").innerText(), /Physical scenario only · financing stopped/);
    await screenshot(page, `blocked-interest-${width}`);
    await page.goBack();
    await selected(page, "negative-price-250000");

    // The host also fails ArrowDown on a bare native select; that path remains
    // unverified. Real Enter activation traverses the equivalent case buttons.
    for (const id of ["negative-price-1000000", "ppa-full-hedge", "ppa-negative-price-suspension"]) {
      await page.getByRole("button", { name: "Next case", exact: true }).focus();
      await page.keyboard.press("Enter");
      await selected(page, id);
      assert.ok(await page.locator("#renewable-result-heading").evaluate(e => e === document.activeElement));
    }
    const cash = await page.getByTestId("renewable-ppa-components").innerText();
    assert.match(cash, /−1\.50 USD/); assert.match(cash, /−0\.50 USD/);
    assert.equal(await page.getByTestId("renewable-min-dscr").innerText(), "−2.2×");
    await page.getByText("Selected evidence identity and limits", { exact: true }).click();
    assert.ok((await page.getByTestId("renewable-result").innerText()).includes(manifest.cases.at(-1).sha256));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot(page, `ppa-cash-${width}`);
    observations.push({ width, paths: ["definition-to-result", "eight-cases", "same-case-reselection", "reload", "Back", "keyboard-Enter-case-buttons-and-result-focus", "focusable-energy-table", "source-identity"], state: "passed",
      nativeSelectPopupKeyboard: "not_verified_on_headless_host" });
    await page.close();
  }

  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } });
  page.on("pageerror", e => errors.push({ width: 1024, error: e.message }));
  const urlFor = id => { const c = manifest.cases.find(x => x.id === id); return `${base}${route}?${new URLSearchParams({ case: c.id, version: c.version })}`; };
  await page.goto(urlFor("construction-paid")); await selected(page, "construction-paid");

  // Failed network read -> no retained financial values -> explicit retry recovery.
  let fail = true;
  await page.route("**/evidence/renewable/negative-price-250000.json", r => fail ? (fail=false, r.fulfill({ status: 503, body: "unavailable" })) : r.continue());
  await page.getByLabel("Recorded case and model version").selectOption("negative-price-250000");
  await page.getByRole("heading", { name: "Recorded result unavailable", exact: true }).waitFor();
  assert.equal(await page.getByTestId("renewable-result").count(), 0);
  await page.getByRole("button", { name: "Retry recorded evidence" }).click();
  await selected(page, "negative-price-250000");
  await page.unroute("**/evidence/renewable/negative-price-250000.json");

  // A substituted artifact fails byte integrity, and a late old response cannot restore it.
  let substitute = true;
  await page.route("**/evidence/renewable/ppa-full-hedge.json", r => substitute ? (substitute=false, r.fulfill({ status: 200, contentType: "application/json", body: "{}" })) : r.continue());
  await page.getByLabel("Recorded case and model version").selectOption("ppa-full-hedge");
  await page.getByText("Recorded evidence integrity check failed. No result is displayed.", { exact: true }).waitFor();
  assert.equal(await page.getByTestId("renewable-result").count(), 0);
  await page.getByRole("button", { name: "Retry recorded evidence" }).click();
  await selected(page, "ppa-full-hedge");
  await page.unroute("**/evidence/renewable/ppa-full-hedge.json");
  let release, began;
  const delayed = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { began = resolve; });
  await page.route("**/evidence/renewable/negative-price-250000.json", async r => {
    began(); await delayed;
    await r.fulfill({ status: 200, contentType: "application/json", body: readFileSync(new URL("../public/evidence/renewable/negative-price-250000.json", import.meta.url)) }).catch(() => {});
  });
  await page.getByLabel("Recorded case and model version").selectOption("negative-price-250000");
  await started;
  assert.equal(await page.getByTestId("renewable-result").count(), 0);
  await page.getByLabel("Recorded case and model version").selectOption("construction-unpaid");
  await selected(page, "construction-unpaid");
  release(); await page.waitForTimeout(150);
  await selected(page, "construction-unpaid");
  await page.unroute("**/evidence/renewable/negative-price-250000.json");

  for (const query of ["case=unknown", "case=construction-paid&version=renewable-ppa-project-1.0.0", "case=construction-paid&case=ppa-full-hedge"]) {
    await page.goto(`${base}${route}?${query}`);
    await page.getByRole("heading", { name: "Selected evidence unavailable" }).waitFor();
    assert.equal(await page.getByTestId("renewable-result").count(), 0);
  }
  await page.goto(`${base}${route}?run=unresolved-run&case=construction-paid`);
  await page.getByRole("heading", { name: "Authorized renewable result unavailable", exact: true }).waitFor();
  assert.equal(await page.getByTestId("renewable-result").count(), 0);
  await page.getByRole("link", { name: "Open recorded public evidence instead" }).click();
  await selected(page, "construction-paid");
  observations.push({ width: 1024, paths: ["503-and-retry", "substituted-bytes-and-retry", "delayed-response-isolation", "unknown-case", "cross-version-refusal", "duplicate-query-refusal", "unresolved-run-no-fallback", "explicit-fixture-recovery"], state: "passed" });
  assert.deepEqual(errors, []);
  await page.close();
  writeFileSync(`${folder}/browser-results.json`, JSON.stringify({ revision, base, browser: `headless Chromium ${browser.version()}`, widths: [1440,1024,390], observations, errors, screenshots,
    scope: "Public accepted synthetic evidence; no authorized renewable execution/API activation exercised" }, null, 2)+"\n");
  console.log(JSON.stringify({ revision, observations: observations.length, screenshots: screenshots.length, errors, output: folder }));
} finally {
  await browser.close();
}
