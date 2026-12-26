// G04 · Investor paper portfolio (#107, #96): every board route and named state at 1440, 390 and 320 px, plus the
// journey: holdings → dated transactions, watchlist add/remove/undo, performance states, drift threshold, manual
// override, held decision panels and the allocation draft form. Demo fixtures only.
// Run against `GEFI_MODE=demo next start`:
//   WEB_TEST_URL=http://127.0.0.1:3604 CHROMIUM_EXECUTABLE_PATH=... node scripts/paper-portfolio-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { chartLabelFaults } from "./chart-labels.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3604";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-paper-portfolio-g04";
mkdirSync(output, { recursive: true });
const board = JSON.parse(readFileSync(new URL("../src/lib/m8/paper-portfolio-board.json", import.meta.url), "utf8"));
const ROUTES = {
  watchlist: "/portfolio/watchlist", journal: "/portfolio/transactions", orders: "/portfolio/orders", performance: "/portfolio/performance",
  attribution: "/portfolio/performance/attribution", risk: "/portfolio/risk", allocations: "/portfolio/allocations", insights: "/portfolio/insights",
  bots: "/portfolio/bots", execution: "/portfolio/live",
};
const PARAMS = { licence: ["/portfolio/allocations", "licence"], drift: ["/portfolio", "drift"], override: ["/portfolio", "override"], receipt: ["/portfolio", "receipt"] };

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [], writes = [], checks = [];
page.on("pageerror", error => errors.push(String(error)));
page.on("console", msg => { if (msg.type() === "error") errors.push(`console: ${msg.text()}`); });
page.on("request", request => { if (request.method() !== "GET" && request.method() !== "HEAD") writes.push(`${request.method()} ${request.url()}`); });
const ok = name => { checks.push(name); console.log(`ok - ${name}`); };
const active = () => page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.trim().slice(0, 100) ?? "",
  label: document.activeElement?.getAttribute("aria-label") ?? "", id: document.activeElement?.id ?? "" }));
async function basics(where) {
  assert.equal(await page.locator("h1").count(), 1, `${where}: one h1`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${where}: no page-level horizontal scroll`);
  assert.deepEqual(await page.evaluate(chartLabelFaults), [], `${where}: chart labels at 12 px or more, none on another`);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#workspace-main tbody th")].filter(cell => {
    const text = document.createRange();
    text.selectNodeContents(cell);
    return !cell.textContent.includes(" ") && new Set([...text.getClientRects()].map(box => Math.round(box.top))).size > 1;
  }).map(cell => cell.textContent)), [], `${where}: an ID that names a table row stays on one line`);
}
async function open(path) {
  await page.goto(base + path, { waitUntil: "load" });
  await page.locator("h1").first().waitFor();
}
const status = () => page.getByTestId("board-status").first();

try {
  // 1. Every route at 1440, 390 and 320: one h1, no page overflow, no errors.
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/portfolio", ...Object.values(ROUTES)]) {
      await open(path);
      await basics(`${width} ${path}`);
    }
    await page.screenshot({ path: `${output}/${width}-live.png`, fullPage: true });
    ok(`${width}: 11 portfolio routes load with one h1 and no page-level horizontal scroll`);
  }

  // 2. Every named state is reachable through its query parameter and shows its own title (1440 and 320).
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    let count = 0;
    for (const [key, screen] of Object.entries(board.screens)) {
      if (key === "overview") continue;
      const [path, param] = PARAMS[key] ?? [ROUTES[key], "state"];
      for (const st of screen.states) {
        await open(`${path}?${param}=${st.key}`);
        const panel = page.locator(`[data-board="${key}"][data-state="${st.key}"]`);
        await panel.waitFor();
        await panel.getByTestId("board-status").getByText(st.title, { exact: true }).waitFor();
        await basics(`${width} ${key}.${st.key}`);
        count++;
      }
    }
    ok(`${width}: ${count} named states of 14 screens open from their links with their own title and no overflow`);
  }

  // 3. G04-S01 states on /portfolio: drift column, failure examples hide figures rather than showing them empty.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open("/portfolio");
  const holdings = page.getByRole("region", { name: "PF-01 holdings and exposure" });
  await holdings.getByRole("columnheader", { name: "Drift (pp)" }).waitFor();
  const bnd = holdings.getByRole("row", { name: /BND/ });
  assert.match(await bnd.innerText(), /−9\.19/);
  assert.match(await holdings.getByRole("row", { name: /^Cash/ }).innerText(), /\+6\.78/);
  await page.getByRole("heading", { name: "More about PF-01" }).waitFor();
  ok("1440: /portfolio holdings show Drift (pp) (BND −9.19, cash +6.78) and the entry cards");
  await open("/portfolio?state=missingprice");
  assert.match(await page.getByRole("region", { name: "PF-01 holdings and exposure" }).getByRole("row", { name: /NVDA/ }).innerText(), /Unavailable[\s\S]*Not calculated/);
  await open("/portfolio?state=denied");
  await page.getByRole("heading", { name: "Permission denied" }).waitFor();
  assert.equal(await page.getByRole("region", { name: "PF-01 holdings and exposure" }).count(), 0, "denied shows no holdings");
  await page.getByRole("button", { name: "Return to the PF-01 demo portfolio" }).click();
  await page.getByRole("region", { name: "PF-01 holdings and exposure" }).waitFor();
  assert.equal((await active()).tag, "H1");
  await open("/portfolio?state=switched");
  await page.getByRole("heading", { name: "This link was saved for a different paper account" }).waitFor();
  await page.getByRole("button", { name: "Stay in PF-01" }).waitFor();
  ok("1440: price-missing withholds NVDA value and drift; denied hides holdings and recovery focuses the h1; switched account asks first");

  // 3b. G04-S01 price states show their own title and message; "Show the priced snapshot" restores the totals.
  for (const [key, title] of [["missingprice", "NVDA has no price in this snapshot"], ["loading", "NVDA price is loading"],
    ["stale", "NVDA quote is marked stale"], ["unsupported", "Imported BTC position is not supported"]]) {
    await open(`/portfolio?state=${key}`);
    const panel = page.getByTestId("pf-price-state");
    await panel.getByRole("heading", { name: title, exact: true }).waitFor();
    assert.doesNotMatch(await page.getByRole("region", { name: "PF-01 holdings and exposure" }).getByRole("row", { name: /^Total/ }).innerText(), /108,204/);
    await panel.getByRole("button", { name: "Show the priced snapshot" }).click();
    await page.getByRole("region", { name: "PF-01 holdings and exposure" }).getByRole("row", { name: /^Total/ }).getByText("108,204.00").waitFor();
    assert.equal(await page.getByTestId("pf-price-state").count(), 0);
  }
  await open("/portfolio?state=loading");
  assert.match(await page.getByRole("region", { name: "PF-01 holdings and exposure" }).getByRole("row", { name: /NVDA/ }).innerText(), /Loading/);
  await open("/portfolio?state=noaccount");
  await page.getByRole("link", { name: "Open watchlist" }).first().waitFor();
  ok("1440: S01 missing, loading, stale and unsupported states show their own message and recover with “Show the priced snapshot”");

  // 3c. Links between states on the same route change the state (client navigation keeps the page mounted).
  await open("/portfolio#pf-steps");
  await page.locator('[data-board="drift"] [data-testid="board-status"]').getByRole("link", { name: "Review simulated orders" }).click();
  await page.locator('[data-board="receipt"][data-state="review"]').waitFor();
  await page.locator('[data-board="receipt"] [data-testid="board-status"]').getByRole("button", { name: "Submit simulated orders" }).count();
  await open("/portfolio#pf-steps");
  await page.locator('[data-board="drift"]').getByRole("link", { name: "Adjust by hand" }).click();
  await page.locator('[data-board="override"]').waitFor();
  assert.equal(await page.getByRole("button", { name: "Manual override" }).getAttribute("aria-pressed"), "true");
  await page.getByRole("navigation", { name: "Paper portfolio sections" }).getByRole("link", { name: "Drift preview" }).click();
  await page.locator('[data-board="drift"][data-state="full"]').waitFor();
  await open("/portfolio/allocations?licence=held");
  await page.locator('[data-board="licence"] [data-testid="board-status"]').getByRole("link").first().click();
  await page.locator('[data-board="allocations"][data-state="draft"]').waitFor();
  ok("1440: state links on the same route open their state (drift → review, Adjust by hand → override, licence → allocation draft)");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open("/portfolio");
    await page.locator('#workspace-main a[href="/portfolio#pf-steps"]').first().press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "pf-steps");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest("#pf-steps")), true, "the next Tab stays in the steps");
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  ok("1440, 390: a link to the rebalance steps moves keyboard focus to them");

  // 4. Holding row → journal filtered to the symbol, focus on the h1, count announced; search and Escape.
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open("/portfolio");
    await page.getByRole("link", { name: "Transactions for BND" }).first().click();
    await page.waitForURL(/\/portfolio\/transactions\?q=BND/);
    await page.getByRole("status").filter({ hasText: "2 of 9 transactions match “BND”" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.tagName === "H1");
    const search = page.getByLabel("Find by ID, symbol or type");
    await search.fill("TSLA");
    await page.getByRole("status").filter({ hasText: "0 of 9 transactions" }).waitFor();
    await search.press("Escape");
    await page.getByRole("status").filter({ hasText: /^9 of 9 transactions$/ }).waitFor();
    const journal = page.getByRole("region", { name: "PF-01 transaction journal, oldest first, with running cash" });
    assert.match(await journal.getByRole("row").last().innerText(), /TXN-0009[\s\S]*12,750\.00/);
    await basics(`${width} journal`);
    ok(`${width}: holding row opens the journal filtered to BND (2 of 9) with focus on the h1; search and Escape update the count`);
  }

  // 5. Watchlist: invalid, not recognised, duplicate, add, remove and undo — keyboard and focus.
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await open("/portfolio/watchlist");
    const sym = page.getByLabel("Symbol to add");
    const add = page.getByRole("button", { name: "Add symbol to watchlist" });
    await sym.fill("V1");
    await add.click();
    assert.equal((await active()).id, "wl-sym");
    assert.equal(await sym.getAttribute("aria-invalid"), "true");
    assert.equal(await sym.inputValue(), "V1");
    await page.getByRole("status").filter({ hasText: "Fix the highlighted fields. Nothing was saved." }).waitFor();
    await sym.fill("VAE");
    await sym.press("Enter");
    await page.getByRole("alert").filter({ hasText: "“VAE” is not in the supported instrument list" }).waitFor();
    assert.equal((await active()).id, "wl-sym");
    await sym.fill("nvda");
    await add.click();
    await page.getByRole("alert").filter({ hasText: "NVDA is already on your watchlist" }).waitFor();
    assert.match((await active()).text, /^NVDA · NVIDIA/);
    await sym.fill("vea");
    await page.getByLabel("Why you are watching it (optional, kept with the entry)").fill("Candidate for an international sleeve");
    await add.click();
    await page.getByRole("status").filter({ hasText: "VEA kept in this browser tab. Nothing was sent" }).waitFor();
    assert.match((await active()).text, /^VEA · Vanguard FTSE Developed Markets ETF/);
    const table = page.getByRole("region", { name: "Your watchlist, prices at the frozen snapshot" });
    assert.match(await table.getByRole("row").nth(1).innerText(), /VEA[\s\S]*No price in this snapshot/);
    assert.doesNotMatch(await table.innerText(), /\b0\.00\b/, "no price reads 0.00");
    await page.getByRole("button", { name: "Remove SCHD from watchlist" }).click();
    await page.getByRole("status").filter({ hasText: "SCHD removed. Undo available." }).waitFor();
    assert.match((await active()).text, /^Undo/);
    await page.keyboard.press("Enter");
    await table.getByRole("rowheader", { name: /^SCHD/ }).waitFor();
    assert.match((await active()).text, /^SCHD/);
    await page.getByLabel("Find a symbol or name").fill("bond");
    await page.getByRole("status").filter({ hasText: "2 of 7 symbols" }).waitFor();
    await page.getByLabel("Find a symbol or name").focus();
    await page.keyboard.press("Tab");
    assert.equal((await active()).text, "Clear filter");
    await basics(`${width} watchlist`);
    ok(`${width}: watchlist refuses V1, VAE and a duplicate NVDA with focus and alerts, adds VEA at the top, removes and restores SCHD`);
  }

  // 6. State picker: polite announcement, URL kept, chart and exact-values table.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open("/portfolio/performance");
  const perfTable = page.getByRole("region", { name: "Month by month (USD; returns in %)" });
  assert.match(await perfTable.getByRole("row", { name: /^1 Jul – 30 Nov/ }).innerText(), /\+6,204\.00[\s\S]*\+7\.01[\s\S]*\+6\.34[\s\S]*\+0\.67/);
  const toggle = page.getByRole("button", { name: "Exact values table" });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await toggle.click();
  assert.equal(await page.getByRole("button", { name: "Show the chart" }).getAttribute("aria-expanded"), "true");
  await page.getByRole("region", { name: "Monthly return, PF-01 and benchmark BM-01, exact values" }).getByText("−1.40%").waitFor();
  const picker = page.getByLabel("Show a labelled example state");
  await picker.focus();
  await picker.selectOption("insufficient");
  await status().getByText("No historical performance series", { exact: true }).waitFor();
  assert.match(page.url(), /state=insufficient/);
  assert.equal(await picker.evaluate(el => el === document.activeElement), true, "focus stays on the picker");
  await picker.selectOption("denied");
  await page.getByRole("alert").filter({ hasText: "You cannot read this account’s performance" }).waitFor();
  await status().getByRole("button", { name: "Back to the portfolio" }).count();
  ok("1440: performance chart has an exact-values toggle; state picker keeps focus, updates the URL and alerts on permission denied");

  // 6b. At 320 the exact-values table replaces the chart by default; a button shows the chart.
  await page.setViewportSize({ width: 320, height: 900 });
  await open("/portfolio/performance");
  const showChart = page.getByRole("button", { name: "Show the chart" });
  await showChart.waitFor();
  assert.equal(await showChart.getAttribute("aria-expanded"), "true");
  await page.getByRole("region", { name: "Monthly return, PF-01 and benchmark BM-01, exact values" }).getByText("−1.40%").waitFor();
  await basics("320 performance table default");
  ok("320: performance opens on the exact-values table, with a button to show the chart");

  // 7. Drift threshold and manual override recalculate in the tab; invalid input focuses its field.
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open("/portfolio#pf-steps");
    const steps = page.locator("#pf-steps");
    await steps.getByLabel("Only trade holdings further from target than (percentage points)").fill("1");
    await steps.getByRole("button", { name: "Preview with a drift threshold" }).click();
    await steps.getByText("Your preview · 2 whole-share orders at 10 bps").waitFor();
    assert.match(await steps.innerText(), /12\.4832/);
    assert.match(await steps.innerText(), /VTI, MSFT, AAPL, GOOGL left alone/);
    const fee = steps.getByLabel("Illustrative transaction-fee assumption (basis points)");
    await fee.fill("101");
    await steps.getByRole("button", { name: "Preview with a drift threshold" }).click();
    await steps.getByText("101 basis points is above the 100 basis-point maximum", { exact: false }).first().waitFor();
    assert.equal(await fee.evaluate(el => el === document.activeElement), true);
    assert.equal(await fee.inputValue(), "101");
    await steps.getByRole("button", { name: "Manual override" }).click();
    await steps.getByLabel("Your whole-share change (negative sells, 0 keeps the holding unchanged)").fill("−120");
    await steps.getByRole("button", { name: "Recalculate with my change" }).click();
    await steps.getByText("You cannot sell more shares than are held (NVDA: 95).").first().waitFor();
    await steps.getByLabel("Your whole-share change (negative sells, 0 keeps the holding unchanged)").fill("0");
    await steps.getByRole("button", { name: "Recalculate with my change" }).click();
    await steps.getByText(/^NVDA: 95 shares after your change · proposal PF01-/).waitFor();
    assert.match(await steps.innerText(), /2,894\.9361/);
    assert.match(await steps.innerText(), /Manual override/);
    await steps.getByRole("button", { name: "Review and simulated receipt" }).click();
    await steps.getByText("Review simulated orders · PF01-4C8A0845", { exact: true }).waitFor();
    await basics(`${width} steps`);
    ok(`${width}: drift threshold 1.00 pp recalculates (fees 12.4832), 101 bps focuses the fee, override refuses −120 NVDA and keeps NVDA at 95 (cash 2,894.9361)`);
  }

  // 8. Held decision panels: aria-disabled with a visible reason; pressing does nothing and sends nothing.
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, cta] of [["/portfolio/bots", "Create a bot"], ["/portfolio/live", null], ["/portfolio/allocations#pf-licence", null]]) {
      await open(path);
      const panels = page.getByTestId("held-decision");
      await panels.first().waitFor();
      const button = panels.first().getByRole("button");
      assert.equal(await button.getAttribute("aria-disabled"), "true");
      if (cta) assert.equal((await button.innerText()).trim(), cta);
      const describedBy = await button.getAttribute("aria-describedby");
      assert.match(await page.locator(`[id="${describedBy}"]`).innerText(), /^Not available:/);
      // Playwright treats aria-disabled controls as not enabled, so activate by keyboard: nothing may happen.
      const before = page.url();
      await button.focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Space");
      await page.waitForTimeout(150);
      assert.equal(page.url(), before);
      await basics(`${width} ${path}`);
    }
    ok(`${width}: bots, live orders and subscriptions are decision panels; their buttons are aria-disabled with a visible reason and do nothing`);
  }

  // 9. Allocation draft form: invalid date focuses the field; a valid draft moves to the "Draft kept" state.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open("/portfolio/allocations");
  const from = page.getByLabel("Effective from (date)");
  await from.fill("30 Nov 2026");
  await page.getByRole("button", { name: "Save assignment draft" }).click();
  await page.getByText("Fix the highlighted fields. Nothing was saved.").waitFor();
  assert.equal(await from.evaluate(el => el === document.activeElement), true);
  await from.fill("1 Dec 2026");
  await page.getByRole("button", { name: "Save assignment draft" }).click();
  await page.locator('[data-board="allocations"][data-state="draft"]').waitFor();
  ok("1440: allocation draft refuses a date on the last valuation and moves to the draft state when valid");

  // 10. The overview shows the demo history of the performance page, and withholds it when a price cannot be used (#1545).
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await open("/portfolio/performance");
    const total = (await page.getByRole("region", { name: "Month by month (USD; returns in %)" }).getByRole("row", { name: /^1 Jul – 30 Nov/ }).getByRole("cell").allInnerTexts());
    const measures = await page.locator("dl[aria-label$=': summary']").innerText();
    await open("/portfolio");
    const history = page.getByTestId("pf-demo-history");
    const [linked, bench, money] = await history.locator("dd").allInnerTexts();
    assert.equal(linked, `${total[4]}%`);
    assert.equal(bench, `${total[5]}%`);
    assert.ok(measures.includes(money), `${money} is on the performance page`);
    await history.getByText("No recorded history exists.", { exact: false }).waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /TWR\/MWR|not a dated cash-flow history/);
    for (const state of ["missingprice", "loading", "stale", "unsupported"]) {
      await open(`/portfolio?state=${state}`);
      assert.deepEqual(await page.getByTestId("pf-demo-history").locator("dd").allInnerTexts(), ["Withheld", "Withheld", "Withheld"], state);
    }
    await basics(`${width} demo history`);
    ok(`${width}: overview and performance show the same time-weighted, benchmark and money-weighted returns; an unusable price withholds them`);
  }

  // 11. Allocation, selection and interaction: figures only where every input exists (#1545).
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const state of ["month", "offline"]) {
      await open(`/portfolio/performance/attribution?state=${state}`);
      const effects = page.getByRole("region", { name: "Allocation, selection and interaction, November 2026" });
      for (const [name, value] of [["Allocation", "−0.09"], ["Selection", "+0.25"], ["Interaction", "0.00"], ["Rounding", "−0.01"], ["Difference from BM-01", "+0.15"]])
        assert.equal(await effects.getByRole("row", { name: new RegExp(`^${name}`) }).getByRole("cell").first().innerText(), value, `${state} ${name}`);
      assert.equal(await page.getByText("Retained copy · not refreshed", { exact: true }).count(), state === "offline" ? 1 : 0);
      await basics(`${width} effects ${state}`);
    }
    const section = page.getByTestId("attribution-effects");
    for (const [state, label, reason] of [["missing", "Withheld", /NVDA has no 31 Oct 2026 close/], ["nobenchmark", "Withheld", /benchmark is not supplied/], ["insufficient", "Withheld", /Only one valuation/], ["traded", "Not calculated for this month", /November 2026 only/]]) {
      await open(`/portfolio/performance/attribution?state=${state}`);
      await section.getByRole("heading", { name: label, exact: true }).waitFor();
      assert.match(await section.innerText(), reason);
      assert.equal(await section.getByRole("table").count(), 0, `${state}: no figures`);
      await basics(`${width} effects ${state}`);
    }
    // The section follows the picker without a reload.
    await page.getByLabel("Show a labelled example state").selectOption("denied");
    await section.waitFor({ state: "detached" });
    ok(`${width}: attribution splits November into three effects and a Rounding row, names what is missing in other states, and shows nothing when denied`);
  }

  // 12. Risk: shortfall and limits are named as withheld and not checked; falls the reader types are calculated locally (#1545).
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await open("/portfolio/risk");
    const main = page.locator("main");
    await main.getByText("Withheld · no daily prices; confidence level and horizon not decided (decision)", { exact: true }).waitFor();
    await main.getByText("Not checked · no portfolio mandate has been accepted; this is not a pass (decision)", { exact: true }).waitFor();
    const stress = page.getByTestId("risk-stress");
    const shares = stress.getByLabel("Fall in shares: VTI and the four stocks (%)"), bond = stress.getByLabel("Fall in the bond fund: BND (%)");
    const button = stress.getByRole("button", { name: "Calculate the loss" });
    assert.deepEqual([await shares.inputValue(), await bond.inputValue()], ["", ""], "no fall is suggested");
    await button.click();
    assert.equal((await active()).id, "pf-fall-shares");
    await stress.getByRole("status").filter({ hasText: "Nothing was calculated. Correct the marked fields." }).waitFor();
    await shares.fill("20");
    await bond.fill("10,50");
    await button.click();
    assert.equal((await active()).id, "pf-fall-bond");
    assert.equal(await bond.getAttribute("aria-invalid"), "true");
    assert.equal(await bond.inputValue(), "10,50");
    assert.match(await stress.locator("#pf-fall-bond-help").innerText(), /Use a period for decimals/);
    await stress.getByRole("status").filter({ hasText: "Nothing was calculated. Correct the marked field." }).waitFor();
    await bond.fill("5");
    await button.click();
    await stress.getByRole("heading", { name: "Loss of USD 17,336.40, 16.02% of the portfolio" }).waitFor();
    assert.match((await active()).text, /^Loss of USD 17,336\.40/);
    await stress.getByRole("status").filter({ hasText: "Calculated loss: USD 17,336.40, 16.02% of the portfolio." }).waitFor();
    assert.doesNotMatch(await main.innerText(), /within (the |its )?limit|limit (is |was )?(met|breached)|no breach/i);
    for (const control of [shares, bond, button]) assert.ok((await control.boundingBox()).height >= 44, "44px target");
    await basics(`${width} stress result`);
    await page.screenshot({ path: `${output}/${width}-risk-stress.png`, fullPage: true });
    await shares.fill("21");
    assert.equal(await stress.getByRole("heading", { name: /^Loss of USD/ }).count(), 0, "an edit removes the old result");
    await shares.fill("22");
    await stress.getByRole("status").filter({ hasText: "Inputs changed, so the earlier result was removed." }).waitFor();
    for (const [state, reason] of [["missing", /NVDA has no price/], ["flat", /holds only cash/]]) {
      await page.getByLabel("Show a labelled example state").selectOption(state);
      await stress.getByText("Not available in this example.").waitFor();
      assert.match(await stress.innerText(), reason);
      assert.ok(await button.isDisabled() && await shares.isDisabled() && await bond.isDisabled(), state);
      await basics(`${width} stress ${state}`);
    }
    // No access: the reason alone, with no field label that would name what the account holds.
    await page.getByLabel("Show a labelled example state").selectOption("denied");
    await stress.getByText("cannot read PF-01 risk", { exact: false }).waitFor();
    assert.equal(await stress.locator("input, button").count(), 0, "denied: no form");
    assert.doesNotMatch(await stress.innerText(), /VTI|BND|stocks|bond|holdings/i, "denied: no holding is named");
    await basics(`${width} stress denied`);
    ok(`${width}: shortfall reads withheld and limits not checked; a decimal comma focuses its field; falls of 20% and 5% lose 17,336.40; missing and cash-only turn it off; denied names no holding`);
  }

  // 13. Paper replay reference (#1562): one recorded case at a time, chosen by a GET form that keeps the open step.
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await open("/portfolio");
    const replay = page.getByTestId("market-replay-reference");
    await replay.getByRole("heading", { name: "Linked return across 2 windows: −1.00%" }).waitFor();
    assert.match(await replay.innerText(), /It is not PF-01, a registered model, a market result or an order\./);
    assert.match(await replay.innerText(), /Spread, borrowing, turnover and roll costs have no merged calculation yet/);
    assert.equal(await replay.getByRole("table", { name: "Each planned window" }).getByRole("row").count(), 3);
    assert.equal(await replay.locator("button").count(), 1, "the only button shows a recorded case");
    // Open a step on the page first: it changes the address without a server render, and the form must still carry it.
    const steps = page.locator("#pf-steps");
    await steps.getByRole("button", { name: "Manual override" }).click();
    await page.waitForURL(/[?&]step=override/);
    const picker = replay.getByLabel("Recorded replay case");
    await picker.focus();
    await picker.selectOption("quote-stale");
    await page.keyboard.press("Tab");
    assert.equal((await active()).text, "Show this case");
    await page.keyboard.press("Enter");
    await page.waitForURL(url => url.searchParams.get("replay") === "quote-stale" && url.searchParams.get("step") === "override");
    await replay.getByRole("heading", { name: "Quote refused: quote gb-us is 501 ms old and the limit is 500 ms" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "pf-replay-result");
    assert.equal(await steps.getByRole("button", { name: "Manual override" }).getAttribute("aria-pressed"), "true", "the open step survives the form");
    assert.match(await replay.getByTestId("market-replay-reason").innerText(), /Refused.*never looked at.*PARENT_STALE_QUOTE/s);
    assert.doesNotMatch(await replay.getByRole("table", { name: "Figures for this case" }).innerText(), /1,016|16\.32/);
    await basics(`${width} replay stale quote`);
    await open("/portfolio?replay=quote-no-exit&step=override");
    await replay.getByRole("heading", { name: "Profit withheld: GBP 635.20 is held and has no price" }).waitFor();
    assert.match(await replay.getByRole("row", { name: /^Profit or loss/ }).innerText(), /Withheld/);
    await open("/portfolio?replay=quote-fresh");
    assert.match(await replay.getByTestId("market-replay-control").innerText(), /hand-made control.*not a result/);
    await open("/portfolio?replay=windows-plan-changed");
    await replay.getByRole("heading", { name: "Replay refused: the window plan changed after it was locked" }).waitFor();
    assert.equal(await replay.getByRole("table").count(), 0, "a refused replay shows no table");
    await open("/portfolio?replay=not-a-case");
    await replay.getByRole("heading", { name: "Replay case unavailable" }).waitFor();
    assert.match(await replay.innerText(), /not recorded\. No figures are shown\. Choose a recorded case above\./);
    assert.equal(await replay.getByRole("table").count(), 0);
    for (const name of ["Currency cash bridge study", "Quote refusals and fills study", "All evaluation studies"]) {
      const box = await replay.getByRole("link", { name, exact: true }).boundingBox();
      assert.ok(box.height >= 44, `${name}: 44 px target`);
    }
    await basics(`${width} replay unavailable`);
    ok(`${width}: replay reference picks a case by keyboard, focuses the result, keeps ?step=override, withholds refused figures and recovers from an unknown case`);
  }

  assert.deepEqual(writes, [], "no non-GET request was sent");
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/checks.json`, JSON.stringify({ base, checks }, null, 2) + "\n");
  console.log(`${checks.length} checks passed`);
} finally {
  await browser.close();
}
