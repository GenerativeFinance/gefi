// Session 05 (#100): keyboard and focus checks for the exact-version picker in the
// /federations preflight and on /data, and accessible names when the requested
// version is absent or belongs to another project. Offline synthetic fixtures.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/version-picker-a11y-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3217").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-version-picker-a11y";
mkdirSync(output, { recursive: true });
const SUMMARY = "Inspect the selected dataset version and its separate preflight";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];

const active = (page) => page.evaluate(() => {
  const el = document.activeElement;
  const s = getComputedStyle(el);
  return { tag: el.tagName, name: el.getAttribute("name"), value: el.value ?? null, text: el.textContent.trim().slice(0, 80),
    inDetails: !!el.closest("details"), visible: (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none" };
});
async function tabUntil(page, test, label, max = 200) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const a = await active(page);
    if (test(a)) {
      assert.ok(a.visible, `${label} shows a focus indicator`);
      return a;
    }
  }
  assert.fail(`${label} is reachable by Tab`);
}
const detailsOpen = (page) => page.getByText(SUMMARY, { exact: true }).evaluate((s) => s.parentElement.open);

try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    const writes = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("request", (r) => { if (r.method() !== "GET") writes.push(`${r.method()} ${r.url()}`); });

    // 1. Full load: nothing is opened or focused for the reader.
    await page.goto(base + "/federations?dataset=DS-0102%403");
    await page.getByRole("heading", { level: 1, name: "Federation readiness" }).waitFor();
    assert.equal((await active(page)).tag, "BODY", "no focus move on load");
    assert.equal(await detailsOpen(page), false);

    // 2. Keyboard: open the disclosure, pick an earlier version, open it; focus returns to the picker.
    await tabUntil(page, (a) => a.tag === "SUMMARY" && a.text === SUMMARY, "preflight disclosure");
    await page.keyboard.press("Enter");
    const picker = page.getByRole("combobox", { name: "Exact dataset version" });
    await picker.waitFor();
    for (const [from, to] of [["DS-0102@3", "DS-0102@2"], ["DS-0102@2", "DS-0102@1"]]) {
      assert.equal(await picker.inputValue(), from);
      if ((await active(page)).name !== "dataset") await tabUntil(page, (a) => a.name === "dataset", "version picker");
      await page.keyboard.press("ArrowUp"); // options run v1, v2, v3
      assert.equal(await picker.inputValue(), to, "ArrowUp chooses the earlier version");
      await tabUntil(page, (a) => a.text === "Open dataset version", "open button", 3);
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.searchParams.get("dataset") === to);
      await page.getByRole("region", { name: "Connected dataset and evidence demo" })
        .getByText(new RegExp(`Metadata-only demo.*${to.replace("@", " v")}`)).first().waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "dataset");
      const a = await active(page);
      assert.deepEqual([a.tag, a.value, a.inDetails], ["SELECT", to, true], `focus returns to the picker after opening ${to}`);
      assert.ok(a.visible, "restored focus is visible");
      assert.equal(await detailsOpen(page), true, "the disclosure stays open");
      // The next control in order is still reachable without starting from the top.
      await tabUntil(page, (x) => x.text === "Open dataset version", "open button after restore", 3);
      await tabUntil(page, (x) => x.text === "Inspect selected compatibility", "inspect button after restore", 20);
      await page.keyboard.press("Enter");
      await page.getByRole("region", { name: "Connected dataset and evidence demo" }).getByRole("status")
        .filter({ hasText: /Fixture metadata compatible|Compatibility blocked/ }).waitFor();
      await picker.focus();
    }
    observations.push({ width, check: "preflight picker", flow: "v3 → v2 → v1 by ArrowUp + Enter; focus back on picker each time" });

    // 2b. A participant link also changes the selected version. It must land on the participant details it
    // targets, never on the preflight picker, even straight after the picker was used or re-submitted unchanged.
    const roster = page.getByTestId("federation-readiness").locator("tbody th a");
    const selectedHeading = async (label) => {
      await page.waitForFunction(() => document.activeElement?.id === "fed-selected-participant", null, { timeout: 5000 })
        .catch(() => {});
      const a = await active(page);
      assert.deepEqual([a.tag, a.text, a.inDetails], ["H3", "Selected participant", false], `${label}: focus on Selected participant`);
    };
    // Re-submit the current version unchanged, so the picker's request is still pending.
    await tabUntil(page, (a) => a.text === "Open dataset version", "open button before roster", 3);
    await page.keyboard.press("Enter");
    for (const [index, key, how] of [[1, "DS-0108@5", "Enter"], [2, "DS-0111@2", "click"], [3, "DS-0115@1", "Enter"], [0, "DS-0102@3", "click"]]) {
      const link = roster.nth(index);
      if (how === "Enter") { await link.focus(); await page.keyboard.press("Enter"); } else await link.click();
      await page.waitForURL((url) => url.searchParams.get("dataset") === key);
      await page.getByRole("region", { name: "Connected dataset and evidence demo" })
        .getByText(new RegExp(`Metadata-only demo.*${key.replace("@", " v")}`)).first().waitFor({ state: "attached" });
      await selectedHeading(`participant ${key} by ${how}`);
    }
    // The picker still returns focus to itself after participant navigation.
    await picker.focus();
    await page.keyboard.press("ArrowUp");
    await tabUntil(page, (a) => a.text === "Open dataset version", "open button after roster", 3);
    await page.keyboard.press("Enter");
    await page.waitForURL((url) => url.searchParams.get("dataset") === "DS-0102@2");
    await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "dataset");
    assert.equal((await active(page)).value, "DS-0102@2", "picker focus still restored after roster navigation");
    observations.push({ width, check: "roster links", flow: "DS-0108@5, DS-0111@2, DS-0115@1, DS-0102@3 by Enter/click; focus on Selected participant; picker still restores" });

    // 3. Reload and arrival from /data do not move focus into the preflight.
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Federation readiness" }).waitFor();
    assert.equal((await active(page)).tag, "BODY", "no focus move after reload");
    await page.goto(base + "/data");
    const next = page.getByRole("link", { name: "Check MDL-0012 v0.5 readiness with DS-0102 v3" });
    await next.click();
    await page.waitForURL(/\/federations\?dataset=DS-0102%403$/);
    await page.getByRole("heading", { level: 1, name: "Federation readiness" }).waitFor();
    assert.equal((await active(page)).inDetails, false, "arrival from /data does not focus the preflight");

    // 4. /data picker: after a keyboard version change focus is on the new version heading.
    await page.goto(base + "/data");
    await page.getByRole("heading", { level: 2, name: "DS-0102 v3 · SME repayment ledger" }).waitFor();
    const dataPicker = page.getByRole("combobox", { name: "Exact dataset version" });
    await dataPicker.focus();
    await page.keyboard.press("ArrowUp");
    await tabUntil(page, (a) => a.text === "Open dataset version", "/data open button", 3);
    await page.keyboard.press("Enter");
    await page.waitForURL(/dataset=DS-0102%402/);
    await page.waitForFunction(() => document.activeElement?.id === "h-selected-version");
    assert.equal((await active(page)).text, "DS-0102 v2 · SME repayment ledger");

    // 5. Absent and other-project versions keep named controls and a named recovery.
    await page.goto(base + "/data?dataset=DS-0120%401");
    assert.equal(await page.getByRole("combobox", { name: "Exact dataset version" }).count(), 1, "picker keeps its name");
    await page.getByRole("option", { name: "DS-0120 v1 · not accessible to this project", selected: true }).waitFor({ state: "attached" });
    for (const route of ["/data", "/federations"]) {
      await page.goto(`${base}${route}?dataset=${encodeURIComponent("DS-0102@9")}`);
      if (route === "/federations") await page.getByText(SUMMARY, { exact: true }).click();
      await page.getByRole("heading", { name: "Dataset version unavailable in this session" }).waitFor();
      const recover = page.getByRole("link", { name: "Open DS-0102 v3 explicitly" });
      assert.equal(await recover.count(), 1, `${route}: the recovery link is named`);
      assert.equal(await page.getByRole("combobox", { name: "Exact dataset version" }).count(), 0, `${route}: no unnamed or orphan picker`);
      // Reach it by keyboard (a mouse click above suppresses :focus-visible for scripted focus).
      await tabUntil(page, (a) => a.text === "Open DS-0102 v3 explicitly", `${route}: recovery link`);
    }

    await page.screenshot({ path: `${output}/version-picker-${width}.png`, fullPage: false });
    assert.deepEqual(writes, [], "no non-GET requests");
    assert.deepEqual(errors, [], "no page errors");
    observations.push({ width, check: "names and absence", detail: "picker named for DS-0120@1; DS-0102@9 shows named recovery on /data and /federations" });
    await context.close();
  }
} finally {
  await browser.close();
}
writeFileSync(`${output}/version-picker-a11y.json`, JSON.stringify({ base, observations }, null, 1) + "\n");
console.log(JSON.stringify({ widths: [1440, 1024, 390], checks: observations.length, evidence: output }));
