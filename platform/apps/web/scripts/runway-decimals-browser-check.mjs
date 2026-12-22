// Run against an isolated built preview in demo mode. The inputs here are synthetic.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL;
if (!origin) throw new Error("Set WEB_TEST_URL to the local preview origin.");
const output = process.env.WEB_TEST_EVIDENCE;
if (output) mkdirSync(output, { recursive: true });
const path = "/explore/models/cash-flow-runway#try";
const options = { headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH };
const cases = [
  { locale: "en-US", width: 1440 },
  { locale: "en-GB", width: 1024 },
  { locale: "de-DE", width: 390 },
  { locale: "fr-FR", width: 320 },
];
const browser = await chromium.launch(options);
const observations = [];

async function paste(page, field, text) {
  await page.evaluate(value => navigator.clipboard.writeText(value), text);
  await field.press("Control+a");
  await field.press("Control+v");
  await page.waitForFunction(({ id, text }) => document.getElementById(id)?.value === text, {
    id: await field.getAttribute("id"), text,
  });
}

async function verifyFocus(field, id) {
  assert.deepEqual(await field.evaluate(element => ({
    id: document.activeElement?.id,
    visible: element.matches(":focus-visible"),
    indicator: parseFloat(getComputedStyle(element).outlineWidth) > 0 ||
      getComputedStyle(element).boxShadow !== "none",
    unobscured: (() => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return document.elementFromPoint(left + width / 2, top + height / 2) === element;
    })(),
    describedError: [...element.getAttribute("aria-describedby").split(" ")].some(
      key => document.getElementById(key)?.textContent.includes("period for decimals"),
    ),
  })), { id, visible: true, indicator: true, unobscured: true, describedError: true });
}

async function publicForm(context, { locale, width, zoom = 100 }) {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(origin).origin });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  assert.equal((await page.goto(new URL(path, origin).href)).status(), 200);
  assert.equal(await page.evaluate(() => navigator.language), locale);
  const size = await page.evaluate(() => ({
    width: innerWidth, dpr: devicePixelRatio, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  assert.equal(size.width, width);
  assert.equal(size.dpr, zoom / 100);
  assert.ok(size.overflow <= 0, JSON.stringify({ locale, width, zoom, size }));

  const growth = page.locator("#try-A-03");
  const cash = page.locator("#try-A-01");
  const revenue = page.locator("#try-A-02");
  const calculate = page.getByRole("button", { name: "Calculate", exact: true });
  const download = page.getByRole("button", { name: "Download result (JSON)" });
  const snapshot = page.getByTestId("try-result-id");
  const outcome = page.getByTestId("try-outcome");

  await paste(page, cash, "5,400,000");
  await paste(page, revenue, " 180000 ");
  await growth.fill("");
  await growth.pressSequentially("3");
  await calculate.press("Enter");
  await outcome.filter({ hasText: /Sep 2028/ }).waitFor();
  assert.match(await page.getByTestId("try-result").innerText(), /20 months/);
  const previous = await snapshot.textContent();
  assert.ok(previous, "initial result identity");

  await growth.fill("");
  await growth.pressSequentially("2,5");
  await calculate.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "try-A-03");
  await verifyFocus(growth, "try-A-03");
  await page.getByRole("alert", { name: "Nothing was calculated." }).waitFor();
  assert.equal(await growth.inputValue(), "2,5");
  assert.equal(await cash.inputValue(), "5,400,000");
  assert.equal(await revenue.inputValue(), " 180000 ");
  assert.equal(await snapshot.textContent(), previous);
  assert.equal(await page.getByTestId("try-stale").isVisible(), true);
  assert.equal(await download.isDisabled(), true);
  if (output && locale === "de-DE" && zoom === 100) {
    await growth.evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: join(output, "runway-invalid-390.jpg"), type: "jpeg", quality: 76 });
  }

  await paste(page, growth, "2,50");
  await calculate.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "try-A-03");
  await verifyFocus(growth, "try-A-03");
  assert.equal(await growth.inputValue(), "2,50");
  assert.equal(await download.isDisabled(), true);

  await paste(page, growth, "2.5");
  await page.getByText("Read as 2.5% per month (0.025 in the calculation).", { exact: true }).waitFor();
  assert.equal(await download.isDisabled(), true);
  if (output && locale === "en-US") {
    await growth.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(output, "runway-interpretation-1440.jpg"), type: "jpeg", quality: 76 });
  }
  await calculate.press("Enter");
  await outcome.filter({ hasText: /With revenue growth at 2\.5%/ }).waitFor();
  assert.notEqual(await snapshot.textContent(), previous);
  const [file] = await Promise.all([page.waitForEvent("download"), download.press("Enter")]);
  const bytes = readFileSync(await file.path());
  const result = JSON.parse(bytes);
  assert.equal(result.assumptions.find(assumption => assumption.id === "A-03")?.value, 0.025);
  assert.equal(result.assumptions.find(assumption => assumption.id === "A-03")?.display, "2.5% per month");
  assert.equal(result.explanation.growth, 0.025);
  assert.equal(result.assumptions.find(assumption => assumption.id === "A-01")?.value, 5_400_000);
  assert.equal(result.assumptions.find(assumption => assumption.id === "A-02")?.value, 180_000);
  const overflowAfter = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflowAfter <= 0, JSON.stringify({ locale, width, zoom, overflowAfter }));
  assert.deepEqual(errors, []);
  observations.push({
    route: path, locale, cssWidth: width, zoom, pageErrors: errors.length, overflow: size.overflow,
    overflowAfter, typedAndPastedCommaRefused: true, focusVisibleWithDescribedError: true,
    staleDownloadBlocked: true, inputPreserved: true, rate: 0.025, runwayAtThreePercentMonths: 20,
    firstNegativeAtThreePercent: "Sep 2028", syntheticDownloadBytes: bytes.length,
    syntheticDownloadSha256: createHash("sha256").update(bytes).digest("hex"),
  });
  await page.close();
}

try {
  for (const scenario of cases) {
    const context = await browser.newContext({ locale: scenario.locale, viewport: { width: scenario.width, height: 900 } });
    try {
      await publicForm(context, scenario);
    } finally {
      await context.close();
    }
  }
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  try {
    const page = await context.newPage();
    assert.equal((await page.goto(new URL("/models/builder?model=MDL-0007&source=demo&run=RUN-2291", origin).href)).status(), 200);
    const editor = page.getByRole("heading", { name: "Edit sourced assumptions" }).locator("..");
    const growth = editor.locator("#draft-A-03");
    const calculate = editor.getByRole("button", { name: /Calculate/ });
    await editor.locator("#draft-A-01").fill("5,400,000");
    await growth.fill("2,5");
    await calculate.press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "draft-A-03");
    await verifyFocus(growth, "draft-A-03");
    assert.equal(await growth.inputValue(), "2,5");
    await growth.fill("2.5");
    await editor.getByTestId("reading-A-03").getByText(/2\.5% per month.*0\.025/).waitFor();
    await calculate.press("Enter");
    await page.getByTestId("selected-outcome").getByText(/2\.5%/).first().waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, String(overflow));
    observations.push({ route: "/models/builder", cssWidth: 390, groupedUsdAccepted: true, focusVisibleWithDescribedError: true, rate: 0.025, overflow });
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}

const profile = mkdtempSync(join(tmpdir(), "gefi-runway-zoom-"));
try {
  mkdirSync(join(profile, "Default"));
  writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify({
    partition: { default_zoom_level: { x: Math.log(2) / Math.log(1.2) } },
  }));
  const context = await chromium.launchPersistentContext(profile, {
    ...options, locale: "en-GB", viewport: null, args: ["--window-size=780,900"],
  });
  try {
    await publicForm(context, { locale: "en-GB", width: 390, zoom: 200 });
  } finally {
    await context.close();
  }
} finally {
  rmSync(profile, { recursive: true, force: true });
}

const evidence = JSON.stringify({ browser: await chromium.executablePath(), observations }, null, 2) + "\n";
if (output) writeFileSync(join(output, "runway-browser.json"), evidence);
process.stdout.write(evidence);
