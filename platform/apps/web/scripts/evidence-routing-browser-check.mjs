// G01-S11 (#101, #95): /evidence opened three ways, tested separately, at 1440, 390 and 320 px.
// Direct open and reload are full document requests that must answer 200 with the page's h1 and the sidebar entry
// marked current; in-app navigation from /home must change the page without a document request and move focus into
// main; a selected-run context links back to the run; an unknown evidence address is a 404 inside the shell.
//   GEFI_MODE=demo npx next start -p 3432
//   WEB_TEST_URL=http://127.0.0.1:3432 CHROMIUM_EXECUTABLE_PATH=... node scripts/evidence-routing-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3432";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const PAGES = [
  { path: "/evidence", h1: "Scoped evidence inspection", menu: true },
  { path: "/evidence/proof-profile", h1: "Proof capability", menu: true },
  { path: "/evidence/experiment", h1: "Experiment evidence inspection", menu: true },
  { path: "/evidence/execution", h1: "Paper execution evidence", menu: true },
  // No inbound link in the navigation: direct open and reload only.
  { path: "/evidence/operation", h1: "Selected operation evidence", menu: false },
];
const results = [];

async function noOverflow(page, label) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  assert.ok(scroll <= client, `${label}: page overflows (${scroll} > ${client})`);
}
const h1 = (page) => page.locator("main h1").first();
const sidebarEvidence = (page) => page.locator('nav[aria-label="Workspace navigation"] a[href^="/evidence"]').first();

async function openAndCheck(page, path, heading, label) {
  const response = await page.goto(`${base}${path}`);
  assert.equal(response?.status(), 200, `${label}: status`);
  await h1(page).waitFor();
  assert.equal((await h1(page).textContent())?.trim(), heading, `${label}: h1`);
  assert.equal(await sidebarEvidence(page).getAttribute("aria-current"), "page", `${label}: Evidence & privacy is current`);
}

try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const row = { width };

    // 1. Direct open, then 2. reload, for every evidence page.
    for (const { path, h1: heading } of PAGES) {
      await openAndCheck(page, path, heading, `direct ${path} ${width}`);
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Skip to workspace content", `${path}: first Tab is the skip link`);
      const reloaded = await page.reload();
      assert.equal(reloaded?.status(), 200, `reload ${path} ${width}`);
      assert.equal((await h1(page).textContent())?.trim(), heading, `reload ${path} ${width}: h1`);
    }
    row.direct = row.reload = `${PAGES.length} pages: 200, h1, current`;

    // The dataset choice held in the address survives a reload.
    await openAndCheck(page, "/evidence?dataset=DS-0102%403", "Scoped evidence inspection", `dataset ${width}`);
    const again = await page.reload();
    assert.equal(again?.status(), 200);
    assert.equal(new URL(page.url()).searchParams.get("dataset"), "DS-0102@3", "?dataset= kept");

    // 3. In-app navigation from /home: no document request, h1 shown, focus in main.
    await page.goto(`${base}/home`);
    await h1(page).waitFor();
    await page.evaluate(() => { window.__evidenceMarker = "kept"; });
    if (width < 1100) {
      await page.getByRole("button", { name: "Workspace navigation" }).click();
      await page.getByRole("dialog", { name: "Workspace navigation" }).waitFor();
    }
    const link = page.getByRole("link", { name: "Evidence & privacy", exact: true }).first();
    await link.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/evidence$/);
    await page.waitForFunction(() => document.querySelector("main h1")?.textContent?.trim() === "Scoped evidence inspection");
    assert.equal(await page.evaluate(() => window.__evidenceMarker), "kept", "the page changed without a document request");
    assert.equal(await sidebarEvidence(page).getAttribute("aria-current"), "page");
    await page.waitForFunction(() => document.getElementById("workspace-main")?.contains(document.activeElement), null, { timeout: 4000 });
    row.menu = "no reload, h1 shown, focus in main";
    // The sub-pages are reached in-app from the evidence pages table.
    for (const { path, h1: heading } of PAGES.filter(item => item.menu && item.path !== "/evidence")) {
      await page.goto(`${base}/evidence`);
      await page.evaluate(() => { window.__evidenceMarker = "kept"; });
      await page.getByRole("region", { name: "Evidence pages" }).getByRole("link", { name: heading }).click();
      await page.waitForURL(new RegExp(`${path}$`));
      await page.waitForFunction((text) => document.querySelector("main h1")?.textContent?.trim() === text, heading);
      assert.equal(await page.evaluate(() => window.__evidenceMarker), "kept", `${path}: in-app`);
    }

    // 4. From a selected run: the return link is the first link after the h1.
    await openAndCheck(page, "/evidence?project=PRJ-014&version=MDL-0007&run=RUN-2291", "Scoped evidence inspection", `fromrun ${width}`);
    const firstLinkAfterH1 = await page.evaluate(() => {
      const heading = document.querySelector("main h1");
      const links = [...document.querySelectorAll("main a[href]")].filter(a => heading.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
      return { text: links[0]?.textContent?.trim(), href: links[0]?.getAttribute("href") };
    });
    assert.deepEqual(firstLinkAfterH1, { text: "Back to the selected run", href: "/workspace/models?project=PRJ-014&version=MDL-0007&run=RUN-2291" });
    const back = page.getByRole("link", { name: "Back to the selected run" });
    assert.ok((await back.boundingBox()).height >= 44, "return link is 44px tall");
    assert.match(await page.locator("main").innerText(), /Opened from run RUN-2291 · model version MDL-0007 · project PRJ-014\./);
    // The context bar keeps the run's project: a known fixture id maps to its label, any other id names no project.
    for (const [projectId, label, href] of [["PRJ-014", "Atlas Runway Plan", "/models?project=PRJ-014"], ["PRJ-016", "Synthetic Ledger Study", "/models?project=PRJ-016"], ["PRJ-011", "SME Credit Pilot", "/models?project=PRJ-011"], ["PRJ-999", "All demo projects", "/models"]]) {
      await openAndCheck(page, `/evidence?project=${projectId}&version=MDL-0007&run=RUN-2291`, "Scoped evidence inspection", `fromrun ${projectId} ${width}`);
      const ctx = page.locator("a.ctx").first();
      assert.equal(await ctx.getAttribute("aria-label"), `Browse demo project context: Northwind Analytics, ${label}`, `${projectId}: context bar project`);
      assert.equal(await ctx.getAttribute("href"), href, `${projectId}: context bar link`);
      assert.match(await page.locator("main").innerText(), new RegExp(`Opened from run RUN-2291 · model version MDL-0007 · project ${projectId}\\.`));
    }
    for (const query of ["project=PRJ-014&version=MDL-0007", "project=PRJ-014&project=PRJ-011&version=MDL-0007&run=RUN-2291", "project=PRJ%20014&version=MDL-0007&run=RUN-2291", "run=CASH-SYN-RECORDED"]) {
      await page.goto(`${base}/evidence?${query}`);
      await h1(page).waitFor();
      assert.equal(await page.getByRole("link", { name: "Back to the selected run" }).count(), 0, `no return link for ${query}`);
    }
    row.fromrun = "return link first; invalid contexts show none";

    // 5. An evidence address that does not exist: 404 inside the shell, focus on the explanation.
    const missing = await page.goto(`${base}/evidence/unknown`);
    assert.equal(missing?.status(), 404);
    const state = page.locator("[data-missing]");
    await state.waitFor();
    assert.equal(await state.getAttribute("data-missing"), "unknown_page");
    await page.waitForFunction(() => document.activeElement?.id === "missing-heading");
    assert.match(await state.innerText(), /No workspace page exists at this address \(\/evidence\/unknown\)\./);
    assert.equal(await page.locator('nav[aria-label="Workspace navigation"] a[aria-current="page"]').count(), 0, "no navigation entry marked current");
    for (const recovery of await page.locator('nav[aria-label="Recovery"] a').all()) {
      if (width <= 390) assert.ok((await recovery.boundingBox()).height >= 44, "recovery links are 44px tall");
    }
    await noOverflow(page, `missing ${width}`);
    row.missing = "404, unknown_page, focus on heading";

    // 6. Narrow widths: no page scroll; the table scrolls inside its focusable region.
    await page.goto(`${base}/evidence`);
    const region = page.getByRole("region", { name: "Evidence pages" });
    assert.equal(await region.getAttribute("tabindex"), "0");
    assert.equal(await region.locator("tbody tr").count(), 4);
    assert.deepEqual(await region.locator("thead th").allTextContents(), ["Evidence page", "Address", "What it shows", "Opened from"]);
    assert.match(await region.locator("tbody tr").nth(3).innerText(), /Its address or a shared link/);
    await region.focus();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Evidence pages");
    await noOverflow(page, `evidence ${width}`);

    // 7. #1577: the three kinds of evidence are text only. No upload, check, grade or other control.
    const levels = page.getByTestId("assurance-levels");
    assert.deepEqual(await levels.locator("tbody th[scope=row]").allTextContents(), ["Hosted execution", "Imported evidence", "Self-attestation"]);
    assert.equal(await levels.locator("button, form, input, select, textarea, a").count(), 0, "no control in the assurance section");
    assert.match(await levels.getByTestId("assurance-levels-scope").innerText(), /Nothing is checked on this page\./);
    assert.match(await levels.getByTestId("assurance-levels-status").innerText(), /draft; nothing here is enabled\. /);
    assert.match(await levels.getByTestId("assurance-source").textContent(), /computation-receipt\.ts.*draft; nothing here is enabled \(Refs #1577\)\./);
    assert.match(await levels.getByTestId("assurance-route-status").innerText(), /No route is supported\./);
    const refusals = levels.getByTestId("assurance-refusals");
    await refusals.locator("summary").click();
    assert.equal(await refusals.locator("li").count(), 16, "sixteen refusal codes");
    if (width <= 390) assert.ok((await refusals.locator("summary").boundingBox()).height >= 44, "the refusal list opens from a 44px target");
    await noOverflow(page, `assurance ${width}`);
    row.assurance = "3 kinds, 16 refusal codes, no control, no route supported";

    assert.deepEqual(pageErrors, [], `no page errors at ${width}`);
    results.push(row);
    await context.close();
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
