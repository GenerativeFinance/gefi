// Session 05 (#100): dataset metadata acceptance on a demo build, complementing
// dataset-versions-browser-check (journeys, Back) and data-browser-check (draft,
// evidence). This check covers what those do not:
//   - every control on /data and in the /federations preflight has an accessible name;
//   - Tab reaches the preflight disclosure, selector, open and inspect buttons with a visible focus indicator;
//   - switching versions in the separate preflight gives each version's own result,
//     including superseded (stale) versions, which /data already refuses as inputs;
//   - reload keeps the exact URL-selected version and result;
//   - absent or unreadable versions show absence, never fixture metadata or a pass.
// Offline: synthetic fixtures only, no writes.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/data-metadata-acceptance-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3217").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-data-acceptance";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];
const PASS = "Fixture metadata compatible; execution unavailable";
const BLOCKED = "Compatibility blocked";
// Expected preflight per version (without the proof requirement).
const EXPECT = [
  ["DS-0102@3", PASS, []],
  ["DS-0102@2", BLOCKED, ["Stale version: superseded by DS-0102 v3; it is kept only to reproduce earlier results."]],
  ["DS-0102@1", BLOCKED, ["Stale version: superseded by DS-0102 v3"]],
  ["DS-0108@5", BLOCKED, ["Training purpose is not approved in this metadata.", "Connection is fixture stale; readiness is not established."]],
  ["DS-0111@2", BLOCKED, ["Currency mismatch", "Schema mismatch: loan_status_12m is missing."]],
  ["DS-0111@1", BLOCKED, ["Stale version: superseded by DS-0111 v2"]],
];

function unnamedControls(page, scope) {
  return page.evaluate((scope) => {
    const root = document.querySelector(scope);
    const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const name = (el) => {
      const by = el.getAttribute("aria-labelledby");
      if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
      if (el.getAttribute("aria-label")) return el.getAttribute("aria-label").trim();
      if (el.labels?.length) return [...el.labels].map((l) => l.textContent).join(" ").trim();
      if (el.tagName === "BUTTON" || el.tagName === "A" || el.tagName === "SUMMARY") return el.textContent.trim();
      return (el.getAttribute("title") ?? "").trim();
    };
    const controls = [...root.querySelectorAll("input:not([type=hidden]),select,textarea,button,a[href],summary")].filter(visible);
    return { count: controls.length, unnamed: controls.filter((el) => !name(el)).map((el) => el.outerHTML.slice(0, 120)) };
  }, scope);
}
async function focusVisible(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    const s = getComputedStyle(el);
    return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
  });
}
async function tabTo(page, predicate, label, max = 120) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(predicate)) {
      assert.ok(await focusVisible(page), `${label} shows a focus indicator`);
      return;
    }
  }
  assert.fail(`${label} is reachable by Tab`);
}
const summaryText = "Inspect the selected dataset version and its separate preflight";
async function preflightResult(page) {
  const region = page.getByRole("region", { name: "Connected dataset and evidence demo" });
  const status = region.getByRole("status").filter({ hasText: /Fixture metadata compatible|Compatibility blocked/ });
  await status.waitFor();
  return (await status.innerText()).replace(/\s+/g, " ").trim();
}

try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    const writes = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("request", (r) => { if (r.method() !== "GET") writes.push(`${r.method()} ${r.url()}`); });

    // 1. Accessible names on /data.
    await page.goto(base + "/data");
    await page.getByRole("heading", { level: 2, name: "DS-0102 v3 · SME repayment ledger" }).waitFor();
    const dataNames = await unnamedControls(page, "main");
    assert.deepEqual(dataNames.unnamed, [], "every visible /data control has an accessible name");

    // 2. Keyboard path into the separate preflight on /federations.
    await page.goto(base + "/federations?dataset=DS-0102%403");
    await page.getByRole("heading", { level: 1, name: "Federation readiness" }).waitFor();
    await tabTo(page, () => document.activeElement?.tagName === "SUMMARY" &&
      document.activeElement.textContent.trim() === "Inspect the selected dataset version and its separate preflight", "preflight disclosure", 200);
    await page.keyboard.press("Enter");
    assert.equal(await page.getByText(summaryText, { exact: true }).evaluate((s) => s.parentElement.open), true);
    const fedNames = await unnamedControls(page, "main");
    assert.deepEqual(fedNames.unnamed, [], "every visible /federations control has an accessible name");
    await tabTo(page, () => document.activeElement?.getAttribute("name") === "dataset", "version selector");
    await tabTo(page, () => document.activeElement?.textContent?.trim() === "Open dataset version", "open button", 3);
    await tabTo(page, () => document.activeElement?.textContent?.trim() === "Inspect selected compatibility", "inspect button", 20);
    await page.keyboard.press("Enter");
    assert.match(await preflightResult(page), new RegExp(`^${PASS}`));

    // 3. Version switching in the preflight, then reload: each version keeps its own result.
    for (const [key, verdict, reasons] of EXPECT) {
      const select = page.locator('select[name="dataset"]');
      await select.selectOption(key);
      await page.getByRole("button", { name: "Open dataset version" }).press("Enter");
      await page.waitForURL((url) => url.pathname === "/federations" && url.searchParams.get("dataset") === key);
      for (const pass of ["switched", "reloaded"]) {
        if (pass === "reloaded") await page.reload();
        const summary = page.getByText(summaryText, { exact: true });
        if (!(await summary.evaluate((s) => s.parentElement.open))) await summary.click();
        assert.equal(await page.locator('select[name="dataset"]').inputValue(), key, `${key} ${pass}: selector keeps the version`);
        await page.getByRole("region", { name: "Connected dataset and evidence demo" })
          .getByText(new RegExp(`Metadata-only demo.*${key.replace("@", " v")}`)).first().waitFor();
        await page.getByRole("button", { name: "Inspect selected compatibility" }).click();
        const result = await preflightResult(page);
        assert.ok(result.startsWith(verdict), `${key} ${pass}: ${result}`);
        for (const reason of reasons) assert.ok(result.includes(reason), `${key} ${pass}: missing "${reason}" in ${result}`);
        if (verdict === PASS) assert.doesNotMatch(result, /Stale version/);
      }
      observations.push({ width, key, verdict, reasons, reload: "same version and result" });
    }
    // The superseded version is refused the same way on /data.
    await page.goto(base + "/data?dataset=DS-0102%402");
    // The answer is dated after hydration ("Checking today's date…" first).
    await page.locator('dd[data-question="next"]').filter({ hasText: /cannot use this version[\s\S]*Superseded by DS-0102 v3/ }).waitFor();

    // 4. Absent and unreadable versions: absence, no fixture substitution, recoverable by keyboard.
    for (const key of ["DS-0102@9", "not-a-version"]) {
      for (const route of ["/data", "/federations"]) {
        await page.goto(`${base}${route}?dataset=${encodeURIComponent(key)}`);
        if (route === "/federations") await page.getByText(summaryText, { exact: true }).click();
        const panel = page.getByRole("heading", { name: "Dataset version unavailable in this session" });
        await panel.waitFor();
        assert.equal(await page.getByText("Owner / source", { exact: true }).count(), 0, `${route} ${key}: no metadata substituted`);
        assert.equal(await page.getByText(PASS).count(), 0, `${route} ${key}: no preflight pass`);
        await page.reload();
        if (route === "/federations") await page.getByText(summaryText, { exact: true }).click();
        await panel.waitFor();
      }
    }
    await page.goto(base + "/data?dataset=DS-0102%409");
    const recover = page.getByRole("link", { name: "Open DS-0102 v3 explicitly" });
    await recover.focus();
    assert.ok(await focusVisible(page), "recovery link shows a focus indicator");
    await page.keyboard.press("Enter");
    await page.waitForURL((url) => url.searchParams.get("dataset") === "DS-0102@3");
    await page.getByRole("heading", { level: 2, name: "DS-0102 v3 · SME repayment ledger" }).waitFor();
    // Another project's version: named as not accessible, no terms, no preflight.
    await page.goto(base + "/data?dataset=DS-0120%401");
    assert.equal(await page.locator('select[name="dataset"] option:checked').innerText(), "DS-0120 v1 · not accessible to this project");
    assert.equal(await page.locator("dd").filter({ hasText: "LIC-D-0120-ATLAS" }).count(), 0, "no other-project terms");
    await page.goto(base + "/federations?dataset=DS-0120%401");
    await page.getByText(summaryText, { exact: true }).click();
    await page.getByRole("heading", { name: "Dataset version unavailable in this session" }).waitFor();
    assert.equal(await page.getByText(PASS).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Inspect selected compatibility" }).count(), 0);

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal overflow at ${width}`);
    await page.goto(base + "/federations?dataset=DS-0102%402");
    await page.getByText(summaryText, { exact: true }).click();
    await page.getByRole("button", { name: "Inspect selected compatibility" }).click();
    await preflightResult(page);
    await page.screenshot({ path: `${output}/federations-ds0102-v2-${width}.png`, fullPage: true });
    assert.deepEqual(writes, [], "no non-GET requests");
    assert.deepEqual(errors, [], "no page errors");
    observations.push({ width, accessibleNames: { data: dataNames.count, federations: fedNames.count }, absent: ["DS-0102@9", "not-a-version"], inaccessible: "DS-0120@1" });
    await context.close();
  }
} finally {
  await browser.close();
}
writeFileSync(`${output}/data-metadata-acceptance.json`, JSON.stringify({ base, observations }, null, 1) + "\n");
console.log(JSON.stringify({ widths: [1440, 1024, 390], versions: EXPECT.length, checks: observations.length, evidence: output }));
