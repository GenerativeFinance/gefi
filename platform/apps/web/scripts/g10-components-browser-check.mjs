// G10 (#96, #112): shared components and accessible states. Every part and every named state at 1440, 390 and
// 320 px (one h1, no sideways page scroll, the state the URL names, no page errors, no non-GET request), then the
// board's acceptance journeys: component search, chart ↔ exact values table, error summary, retry with the note
// kept, named row actions with 44 px targets, the held decision, reduced motion and the checks ledger.
// WEB_TEST_URL=http://127.0.0.1:3610 CHROMIUM_EXECUTABLE_PATH=... node scripts/g10-components-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { G10_SCREENS } from "../src/lib/m8/g10-reference-data.ts";
import { G10_ROUTES } from "../src/lib/m8/g10-components.ts";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3610";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const MINUS = "\u2212";
const results = [];

async function open(page, path) {
  await page.goto(base + path);
  await page.waitForSelector("[data-g10-screen]");
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const active = (page) => page.evaluate(() => ({ id: document.activeElement?.id ?? "", tag: document.activeElement?.tagName ?? "", text: document.activeElement?.textContent?.trim().slice(0, 80) ?? "", label: document.activeElement?.getAttribute("aria-label") ?? "" }));

function watch(page) {
  const problems = [];
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  page.on("request", (request) => { if (request.method() !== "GET") problems.push(`${request.method()} ${request.url()}`); });
  return problems;
}

try {
  // 1. Sweep: every part, every state, three widths.
  for (const [width, height] of [[1440, 900], [390, 844], [320, 640]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const problems = watch(page);
    let count = 0;
    for (const [key, screen] of Object.entries(G10_SCREENS)) {
      for (const state of screen.states) {
        const path = `${G10_ROUTES[key]}?state=${state.key}`;
        await open(page, path);
        assert.equal(await page.locator("h1").count(), 1, `${path}@${width}: one h1`);
        assert.equal(await page.locator("h1").innerText(), screen.h1, `${path}: heading`);
        assert.equal(await page.locator("[data-g10-screen]").getAttribute("data-g10-state"), state.key, `${path}: state`);
        const panelTitle = key === "retry" && ["unavailable", "denied", "signin", "conflict", "limited", "unknown", "offline"].includes(state.key)
          ? await page.locator("[data-service-recovery] h2").innerText()
          : await page.locator("#g10-state-title").innerText();
        if (key !== "retry" || !page.url().includes("unknown")) assert.ok(panelTitle.length > 0, `${path}: state title`);
        if (key !== "retry") assert.equal(panelTitle, state.title, `${path}: state title is the spec's`);
        const sideways = await overflow(page);
        assert.ok(sideways <= 0, `${path}@${width}: page overflows by ${sideways}px`);
        assert.equal(await page.evaluate(() => document.activeElement === document.body || document.activeElement === null), true, `${path}: no focus move on load`);
        count++;
      }
    }
    assert.deepEqual(problems, [], `sweep at ${width}`);
    results.push({ width, states: count, overflow: 0 });
    await page.close();
  }

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const problems = watch(page);

  // 2. G10-S01: search the parts; each Open button names its part; Escape clears and keeps focus.
  await open(page, "/design-system");
  const search = page.getByLabel("Find a component");
  assert.equal(await page.locator("[data-g10-table] tbody tr").count(), 13);
  assert.equal(await page.getByRole("link", { name: "Open Outcome summary" }).count(), 1);
  await search.fill("retry");
  assert.equal(await page.locator("[data-g10-table] tbody tr").count(), 1);
  assert.match(await page.locator("[data-g10-search-status]").innerText(), /^1 component match “retry”$/);
  await search.press("Escape");
  assert.equal(await search.inputValue(), "");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "search");
  await search.fill("payroll robot");
  assert.match(await page.locator("[data-g10-search-status]").innerText(), /No components match your search\. 13 components exist outside this search/);
  assert.equal(await page.getByLabel("Preview state").count(), 1, "the DESIGN-02 state gallery is still on the page");
  // Choosing a state moves focus to the heading.
  await page.getByRole("navigation", { name: "States of Components and states" }).getByRole("link", { name: "Not fully checked" }).click();
  await page.waitForFunction(() => document.querySelector("[data-g10-screen]")?.getAttribute("data-g10-state") === "unchecked");
  await page.waitForFunction(() => document.activeElement?.id === "g10-heading");
  // Open moves to the part with focus on its heading; Back returns to the list with focus on its heading.
  await open(page, "/design-system");
  await page.getByRole("link", { name: "Open Outcome summary" }).click();
  await page.waitForFunction(() => document.querySelector("[data-g10-screen]")?.getAttribute("data-g10-screen") === "G10-S02");
  await page.waitForFunction(() => document.activeElement?.id === "g10-heading" && document.activeElement.textContent === "Cash-flow runway result");
  await page.goBack();
  await page.waitForFunction(() => document.querySelector("[data-g10-screen]")?.getAttribute("data-g10-screen") === "G10-S01");
  await page.waitForFunction(() => document.activeElement?.id === "g10-heading" && document.activeElement.textContent === "Components and states");
  results.push({ step: "S01 search, Escape, state focus, Open and Back focus" });

  // 3. G10-S03: the exact values table is one key press away and carries the same numbers.
  await open(page, "/design-system/exact-values");
  assert.equal(await page.locator("[data-g10-chart] rect").count(), 36);
  assert.equal(await page.locator("[data-mark='Sep 2028']").count(), 1);
  const tableButton = page.getByRole("button", { name: "Exact values table" });
  await tableButton.focus();
  await page.keyboard.press("Enter");
  assert.equal(await tableButton.getAttribute("aria-pressed"), "true");
  assert.equal((await active(page)).text, "Exact values table", "focus stays on the switch");
  assert.equal(await page.locator("[data-g10-view-status]").innerText(), "Showing exact values table, 12 months, 3 runs.");
  assert.equal(await page.locator("[data-g10-values] tbody tr").count(), 12);
  assert.equal(await page.locator("[data-g10-values] thead th[scope=col]").count(), 4);
  assert.equal(await page.locator("[data-g10-values] tbody th[scope=row]").count(), 12);
  const sep = page.locator("[data-g10-values] tbody tr").nth(8);
  assert.match(await sep.locator("th").innerText(), /^Sep 2028/);
  assert.equal(await sep.locator("td").first().innerText(), `${MINUS}179,205`);
  assert.equal(await page.locator("[data-g10-values] tbody tr").nth(11).locator("td").nth(1).innerText(), "+1,196,313");
  await open(page, "/design-system/exact-values?state=missing");
  await page.getByRole("button", { name: "Exact values table" }).click();
  assert.equal(await page.locator("[data-g10-values] [data-value='missing']").innerText(), "— missing");
  await open(page, "/design-system/exact-values?state=nodata");
  assert.equal(await page.locator("[data-g10-exact]").count(), 0, "no data draws no chart and no table");
  results.push({ step: "S03 chart ↔ table", sep2028: `${MINUS}179,205` });

  // 4. G10-S07: error summary, kept entries, polite result.
  await open(page, "/design-system/error-summary");
  assert.equal(await page.locator("[data-g10-summary]").count(), 0, "opens with valid sample values");
  const margin = page.getByLabel("Gross margin (%)");
  assert.equal(await margin.inputValue(), "72");
  await margin.fill("110");
  await page.getByLabel("Opening cash (USD)").fill("5,000,000");
  await page.getByRole("button", { name: "Calculate" }).click();
  await page.waitForFunction(() => document.activeElement?.hasAttribute("data-g10-summary"));
  assert.equal(await page.locator("#g10-summary-title").innerText(), "1 field needs attention");
  assert.equal(await page.locator("[data-g10-summary]").getAttribute("role"), "alert");
  assert.equal(await margin.getAttribute("aria-invalid"), "true");
  assert.match(await page.locator("[data-g10-field-error=margin]").innerText(), /Enter a percentage from 0 to 100/);
  assert.equal(await page.getByLabel("Opening cash (USD)").inputValue(), "5,000,000", "other entries are kept");
  assert.equal(await margin.inputValue(), "110", "the typed value is kept");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.equal((await active(page)).id, "g10-field-margin", "the summary link moves focus into the field");
  await margin.fill("72");
  await page.getByLabel("Opening cash (USD)").fill("5,400,000");
  await page.getByRole("button", { name: "Calculate" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("[data-g10-form-status]")?.textContent?.includes("runway"));
  assert.equal(await page.locator("[data-g10-form-status]").innerText(), `Calculated in this tab: runway 20 months; the first month below zero is September 2028 at ${MINUS}179,205. Not saved.`);
  assert.equal((await active(page)).text, "Calculate", "focus stays on Calculate");
  assert.equal(await page.locator("[data-g10-summary]").count(), 0);
  await open(page, "/design-system/error-summary?state=several");
  assert.equal(await page.locator("#g10-summary-title").innerText(), "3 fields need attention");
  assert.deepEqual(await page.locator("[data-g10-summary] li a").evaluateAll((a) => a.map((x) => x.getAttribute("href"))), ["#g10-field-open", "#g10-field-growth", "#g10-field-margin"]);
  results.push({ step: "S07 error summary and recalculation" });

  // 5. G10-S08: 503 with a 10 second wait; the note is kept; the answer after the wait is labelled an example.
  await open(page, "/design-system/retry?state=unavailable");
  assert.equal(await page.locator("[data-service-recovery] h2").innerText(), "The service is unavailable");
  const submit = page.getByRole("button", { name: "Submit again" });
  assert.equal(await submit.getAttribute("aria-disabled"), "true");
  assert.match(await page.locator("[data-wait]").innerText(), /^You can retry in \d+ seconds?\.$/);
  const note = page.locator("[data-g10-note]");
  await note.fill("Shortfall in Sep 2028 needs a funding plan before approval. Edited.");
  await submit.click({ force: true }); // aria-disabled: Playwright would otherwise wait for it to become enabled
  await submit.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("[data-g10-retry]").getAttribute("data-g10-retry"), "unavailable", "pressing during the wait does nothing");
  await page.waitForFunction(() => document.querySelector("[data-wait]")?.textContent === "You can retry now.", null, { timeout: 15000 });
  await submit.click();
  await page.waitForSelector("[data-g10-retry='recovered']");
  assert.equal(await page.locator("#g10-state-title").innerText(), "Saved as version 4.");
  assert.equal((await active(page)).id, "g10-state-title", "focus moves to the answer after the user's action");
  assert.equal(await page.locator("[data-g10-example]").count(), 1, "the saved answer is marked as an example");
  assert.equal(await note.inputValue(), "Shortfall in Sep 2028 needs a funding plan before approval. Edited.");
  await open(page, "/design-system/retry?state=denied");
  assert.equal(await page.locator("[data-service-recovery] h2").innerText(), "Access to this was refused");
  assert.equal(await page.locator("[data-service-recovery] button").count(), 0, "403 offers no retry");
  assert.match(await page.locator("[data-outcome]").innerText(), /this is a refusal, not an empty result/);
  assert.equal(await page.getByRole("link", { name: "Check current project access" }).getAttribute("href"), "/workspace/access");
  await open(page, "/design-system/retry?state=conflict");
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await page.waitForSelector("[data-g10-retry='latest']");
  assert.equal(await page.locator("#g10-state-title").innerText(), "Loaded version 4. Your entries are unchanged");
  await page.waitForFunction(() => document.activeElement?.hasAttribute("data-g10-note"));
  assert.equal(await note.inputValue(), "Shortfall in Sep 2028 needs a funding plan before approval.", "focus returns to the kept note");
  await open(page, "/design-system/retry?state=pageerror");
  await page.getByRole("button", { name: "Retry loading" }).click();
  await page.waitForSelector("[data-g10-retry='reloaded']");
  await page.waitForFunction(() => document.activeElement?.id === "g10-heading");
  assert.equal(await note.inputValue(), "Shortfall in Sep 2028 needs a funding plan before approval.", "the draft is still in the field");
  results.push({ step: "S08 wait, kept note, example answer, 403, 409 focus to note, page reload focus to heading" });

  // 6. G10-S05 at 390 and 320: named row actions in row order, 44 px tall.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, "/design-system/row-actions");
    const actions = page.locator("[data-g10-row-action]");
    assert.deepEqual(await actions.evaluateAll((a) => a.map((x) => x.getAttribute("aria-label"))), ["Open Custom 3% growth", "Open Baseline 6% growth", "Open Downside 2% growth"]);
    const heights = await actions.evaluateAll((a) => a.map((x) => x.getBoundingClientRect().height));
    assert.ok(heights.every((h) => h >= 44), `row actions at ${width}: ${heights}`);
    await page.getByLabel("Find a run").focus();
    const order = [];
    for (let i = 0; i < 8 && order.length < 3; i++) {
      await page.keyboard.press("Tab");
      const label = (await active(page)).label;
      if (label.startsWith("Open ")) order.push(label);
    }
    assert.deepEqual(order, ["Open Custom 3% growth", "Open Baseline 6% growth", "Open Downside 2% growth"]);
    await page.getByLabel("Find a run").fill("baseline");
    assert.equal(await page.locator("[data-g10-search-status]").innerText(), "1 run match “baseline”");
    results.push({ step: `S05 row actions at ${width}`, heights });
  }
  await open(page, "/design-system/row-actions?state=working");
  const busy = page.locator("[data-g10-row-action='Custom 3% growth']");
  assert.equal(await busy.innerText(), "Working…");
  await busy.click({ force: true });
  await page.waitForTimeout(500);
  assert.match(page.url(), /row-actions\?state=working$/, "a working action ignores another press");

  // 7. G10-S10: the held action explains itself and changes nothing.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/design-system/held-decision");
  for (const part of ["data-held-owner", "data-held-needs", "data-held-until", "data-held-options"]) assert.equal(await page.locator(`[${part}]`).count(), 1, part);
  const held = page.locator("[data-held-action]");
  assert.equal(await held.getAttribute("aria-disabled"), "true");
  const before = page.url();
  await held.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("[data-held-status]").innerText(), "Request payout is not available: needs an owner decision. Nothing was sent.");
  assert.equal(page.url(), before);
  assert.equal((await active(page)).text, "Request payout", "focus stays on the held action");
  const money = await page.locator("[data-g10-tiles] dd").allInnerTexts();
  assert.deepEqual(money.slice(0, 2), ["Unavailable — no payment service", "Unavailable — no rate agreed"], "unavailable amounts are words, never 0.00");
  await open(page, "/design-system/sharing-method?state=draft");
  assert.equal(await page.getByRole("button", { name: "Submit this request" }).getAttribute("aria-disabled"), "true");
  await open(page, "/design-system/sharing-method");
  await page.getByRole("link", { name: "Start a draft with aggregate outputs" }).click();
  await page.waitForFunction(() => document.querySelector("[data-g10-screen]")?.getAttribute("data-g10-state") === "draft");
  await page.waitForFunction(() => document.activeElement?.id === "g10-heading");
  assert.equal(await page.locator("#g10-state-title").innerText(), "Your choice is a draft in this browser");
  results.push({ step: "S09/S10 held actions and draft" });

  // 8. G10-S06 at 390: the shell menu is in-flow; Escape closes it and returns focus to its button.
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/design-system/navigation");
  const toggle = page.getByRole("button", { name: "Workspace navigation" });
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await page.locator("nav[aria-label='Workspace navigation'] a").first().focus();
  await page.keyboard.press("Escape");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal((await active(page)).text.startsWith("Workspace navigation"), true);
  assert.equal(await page.getByLabel("Find a workspace page", { exact: true }).count(), 1, "one control has the header search name");
  await page.getByLabel("Find a workspace page in this list").fill("provider");
  assert.ok(await page.locator("[data-g10-table] tbody tr").count() >= 1, "provider finds a destination in the list");
  results.push({ step: "S06 menu and destinations search at 390" });

  // 9. G10-S12: with reduced motion nothing animates and the countdown still updates as text.
  const reduced = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const reducedProblems = watch(reduced);
  await open(reduced, "/design-system/motion?state=countdown");
  await reduced.waitForFunction(() => document.querySelector("[data-g10-reduced]")?.getAttribute("data-g10-reduced") !== "unknown");
  assert.equal(await reduced.locator("[data-g10-reduced]").getAttribute("data-g10-reduced"), "true");
  const moving = await reduced.evaluate(() => [...document.querySelectorAll(".app *")].filter((el) => {
    const style = getComputedStyle(el);
    return style.animationName !== "none" || parseFloat(style.transitionDuration) > 0;
  }).length);
  assert.equal(moving, 0, "no animation or transition");
  const first = await reduced.locator("[data-g10-countdown-text]").innerText();
  await reduced.waitForTimeout(2200);
  const later = await reduced.locator("[data-g10-countdown-text]").innerText();
  assert.notEqual(first, later, "the countdown updates as text");
  assert.deepEqual(reducedProblems, []);
  await reduced.close();
  results.push({ step: "S12 reduced motion", first, later });

  // 10. G10-S14: 1 checked, 6 partly checked, 8 not validated.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/design-system/checks");
  const statuses = await page.locator("[data-g10-table] tbody tr td:first-of-type").allInnerTexts();
  assert.equal(statuses.length, 15);
  assert.equal(statuses.filter((s) => s === "Checked").length, 1);
  assert.equal(statuses.filter((s) => s === "Partly checked").length, 6);
  assert.equal(statuses.filter((s) => /not validated/i.test(s)).length, 8);
  results.push({ step: "S14 ledger 1 + 6 + 8 = 15" });

  assert.deepEqual(problems, []);
  console.log(JSON.stringify(results, null, 1));
} finally {
  await browser.close();
}
