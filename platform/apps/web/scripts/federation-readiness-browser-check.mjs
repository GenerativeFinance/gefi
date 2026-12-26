// #102: /federations leads with why FR-118 cannot start, keeps each participant's exact version, failing checks and
// recovery owner, and exercises the readiness preview and separate dropout → restore → retry story.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/federation-readiness-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-federation";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
const requests = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("request", (request) => { if (request.method() !== "GET") requests.push(`${request.method()} ${request.url()}`); });
const report = [];

async function tabTo(target, name) {
  for (let i = 0; i < 24; i += 1) {
    if (await target.evaluate((node) => node === document.activeElement)) {
      assert.notEqual(await target.evaluate((node) => getComputedStyle(node).outlineStyle), "none", `${name}: visible focus`);
      return;
    }
    await page.keyboard.press("Tab");
  }
  assert.fail(`Tab did not reach ${name}`);
}

async function checkRecovery(width) {
  const example = page.getByRole("region", { name: "Explore a simulated federation run" });
  // This is the modeled run story, separate from the FR-118 readiness preview.
  await example.getByRole("button", { name: "Review simulated setup" }).press("Enter");
  const result = example.locator("section[aria-labelledby='fed-example-result']");
  const facts = () => result.locator("dl").first().locator("dt").evaluateAll((labels) =>
    Object.fromEntries(labels.map((label) => [label.textContent, label.nextElementSibling.textContent])));
  const lanes = async () => {
    const table = result.getByRole("table");
    const value = (name) => table.getByRole("row", { name: new RegExp(`^${name} `) }).getByRole("cell").textContent();
    return Promise.all(["Aggregation", "Verification", "Evaluation"].map(value));
  };
  const status = async (name) => {
    const heading = result.getByRole("heading", { name, exact: true });
    await heading.waitFor();
    assert.ok(await heading.evaluate((node) => node === document.activeElement), `${width}: focus moves to ${name}`);
  };
  const original = "SIM-FED-03-DROPOUT";
  const validate = async (attempt, count, aggregated) => {
    const values = await facts();
    assert.equal(values["Run identity"], "SIM-FED-03");
    assert.equal(values["Input model version"], "MDL-0012 v0.5");
    assert.equal(values["Attempt identity"], attempt);
    assert.match(values["Resulting model version"], /^Not created/);
    assert.equal(values["Current readiness"], `${count} of 4 available in the story`);
    assert.match(values["Progress"], new RegExp(`^${aggregated} / 10`));
  };

  await result.getByRole("heading", { name: "Participant dropout", exact: true }).waitFor();
  await validate(original, 3, 7);
  const stageRegion = result.getByRole("region", { name: "Simulation stages and participant contributions" });
  await tabTo(stageRegion, "the stage table");
  if (width === 390) {
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction((node) => node.scrollLeft > 0, await stageRegion.elementHandle());
    assert.ok(await stageRegion.evaluate((element) => element.scrollLeft > 0), "the narrow table scrolls from the keyboard");
  }
  assert.deepEqual(await lanes(), ["Round 8 not aggregated", "Not integrated for this classifier workload", "Not run"]);

  const restore = result.getByRole("button", { name: "Preview Meridian restore" });
  await tabTo(restore, "restore");
  await page.keyboard.press("Enter");
  await status("Meridian restored (fixture)");
  await validate(original, 4, 7);
  assert.deepEqual(await lanes(), ["Round 8 not aggregated", "Not integrated for this classifier workload", "Not run"]);

  const retry = result.getByRole("button", { name: "Preview retry after restore" });
  await tabTo(retry, "retry");
  await page.keyboard.press("Enter");
  await status("New-attempt retry preview");
  await validate("SIM-FED-03-RETRY-2", 4, 4);
  assert.equal((await facts())["Source attempt"], original);
  assert.deepEqual(await lanes(), ["Round 5 not aggregated", "Not integrated for this classifier workload", "Not run"]);

  const history = example.getByText("Retained source snapshots · 2", { exact: true });
  await tabTo(history, "retained history");
  await page.keyboard.press("Enter");
  const first = example.getByRole("button", { name: `Inspect source snapshot 1: ${original}` });
  await tabTo(first, "original attempt");
  await page.keyboard.press("Enter");
  await status("Participant dropout");
  await validate(original, 3, 7);
  const back = result.getByRole("button", { name: "Return to current example" });
  await tabTo(back, "return to retry");
  await page.keyboard.press("Enter");
  await status("New-attempt retry preview");
  await validate("SIM-FED-03-RETRY-2", 4, 4);

  const quorum = example.getByLabel("Example quorum");
  await quorum.selectOption("4");
  await first.press("Enter");
  await status("Participant dropout");
  assert.match((await facts())["Setup binding"], /quorum 3/);
  assert.equal(await quorum.inputValue(), "4", "inspecting history preserves the unreviewed draft");
  await back.press("Enter");
  assert.ok(await example.getByRole("button", { name: "Review simulated setup" }).evaluate((node) => node === document.activeElement));
  assert.equal(await result.count(), 0, "reading history cannot approve the current setup");

  // A rejected configuration explains itself and moves focus to the field, and the retained attempts
  // stay listed and readable. Nothing from them is applied to the rejected draft.
  const aggregation = example.getByLabel("Example aggregation");
  await aggregation.selectOption("secure");
  await example.getByRole("button", { name: "Review simulated setup" }).press("Enter");
  assert.match(await example.getByRole("alert").innerText(), /Secure aggregation is not implemented by this example/);
  assert.ok(await aggregation.evaluate((node) => node === document.activeElement), `${width}: focus moves to the rejected field`);
  assert.equal(await aggregation.getAttribute("aria-invalid"), "true");
  assert.equal(await result.count(), 0, "a rejected setup opens no example");
  await history.waitFor();
  await first.press("Enter");
  await status("Participant dropout");
  await validate(original, 3, 7);
  assert.equal(await aggregation.inputValue(), "secure", "reading history keeps the rejected draft as entered");
  await back.press("Enter");
  assert.equal(await result.count(), 0, "returning from history does not approve the rejected setup");
  await aggregation.selectOption("fedavg");
  await quorum.selectOption("3");

  await example.getByRole("button", { name: "Review simulated setup" }).press("Enter");
  await example.getByLabel("Run-state example").selectOption("verification_failed");
  assert.deepEqual(await lanes(), [
    "Historical illustration only; not an accepted output", "Not integrated for this classifier workload", "Withheld: verification requirement unresolved",
  ]);
  assert.ok(await result.getByRole("button", { name: "Preview new-attempt retry" }).isDisabled());
}

// #102: at every width each roster column can be scrolled fully clear of the pinned Participant column, the table's
// sideways scroll is described, and the keyboard can scroll it. Main at 7ea8ec55 left 58 px of "Recovery · next owner"
// under the pin at 390 px (and 128 px at 320 px).
async function checkRosterGeometry(width) {
  const roster = page.getByTestId("federation-roster");
  assert.equal(await roster.getAttribute("aria-describedby"), "fed-participants-scroll-hint");
  assert.match(await page.locator("#fed-participants-scroll-hint").innerText(), /scrolls sideways[\s\S]*arrow keys/);
  const columns = await roster.evaluate((region) => {
    const pin = () => region.querySelector("thead th:first-child").getBoundingClientRect();
    return [...region.querySelectorAll("thead th:not(:first-child)")].map((th) => {
      region.scrollLeft = 0;
      region.scrollLeft = Math.max(0, th.getBoundingClientRect().left - pin().right);
      const cell = th.getBoundingClientRect();
      const box = region.getBoundingClientRect();
      const result = { name: th.textContent, occluded: Math.max(0, pin().right - cell.left), clipped: Math.max(0, cell.right - (box.left + region.clientLeft + region.clientWidth)) };
      region.scrollLeft = 0;
      return result;
    });
  });
  for (const column of columns) {
    assert.ok(column.occluded < 1 && column.clipped < 1, `${width}: "${column.name}" can be read clear of the pinned column (${JSON.stringify(column)})`);
  }
  const pinned = await roster.locator("tbody th").first().evaluate((th) => th.getBoundingClientRect().width);
  assert.ok(pinned >= 90, `${width}: participant identity stays visible (${pinned}px)`);
  if (await roster.evaluate((region) => region.scrollWidth > region.clientWidth)) {
    await roster.focus();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction((node) => node.scrollLeft > 0, await roster.elementHandle());
    await roster.evaluate((region) => { region.scrollLeft = 0; });
  }
  return columns;
}

try {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/federations?dataset=DS-0102%403", { waitUntil: "networkidle" });
    await checkRosterGeometry(width);
    await checkServiceAndRoutes(width);
    await page.screenshot({ path: `${output}/federations-roster-${width}.png` });
    report.push(`${width}px roster: every column readable clear of the pinned Participant column; scroll hint described; keyboard scroll`);
  }
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/federations?dataset=DS-0102%403", { waitUntil: "networkidle" });
    await checkServiceAndRoutes(width);
    const view = page.getByTestId("federation-readiness");
    const blockers = page.getByTestId("federation-blockers").locator("li");
    const kinds = await blockers.evaluateAll((items) => items.map((item) => item.dataset.kind));
    assert.deepEqual(kinds, ["insufficient_quorum", "missing_authorization", "incompatible_metadata", "service_not_integrated"], `${width}: blockers`);
    assert.match(await blockers.first().innerText(), /1 of 4 participants eligible, 3 required/);
    assert.match(await blockers.last().innerText(), /not an outage/);

    // The blockers precede the existing inspector in reading order.
    const order = await page.evaluate(() => {
      const readiness = document.querySelector('[data-testid="federation-readiness"]');
      const inspector = [...document.querySelectorAll("h2")].find((h) => /readiness preflight/.test(h.textContent ?? ""));
      return readiness && inspector ? Boolean(readiness.compareDocumentPosition(inspector) & Node.DOCUMENT_POSITION_FOLLOWING) : null;
    });
    assert.equal(order, true, "blockers come before the dataset inspector");

    const harbor = page.getByTestId("participant-DS-0102");
    const fjord = page.getByTestId("participant-DS-0108");
    assert.match(await harbor.innerText(), /DS-0102 v3[\s\S]*Metadata passes \(fixture\)/);
    assert.match(await fjord.innerText(), /DS-0108 v5[\s\S]*Awaiting authorization[\s\S]*Fjord Savings Bank custodian/);

    // Step 1: dropout. Step 2: restore. The restored state never claims live connectivity or a startable run.
    const consequence = page.getByTestId("federation-consequence");
    await view.getByRole("button", { name: "1 · Preview Harbor dropout" }).press("Enter");
    await consequence.filter({ hasText: "0 of 4 participants eligible" }).waitFor();
    assert.match(await harbor.innerText(), /Not connected[\s\S]*A fixture toggle cannot do this/);
    assert.match(await blockers.first().innerText(), /0 of 4/);
    await view.getByRole("button", { name: "2 · Restore Harbor (fixture)" }).press("Enter");
    await consequence.filter({ hasText: "Live connectivity is not claimed" }).waitFor();
    assert.match(await blockers.first().innerText(), /1 of 4/);
    assert.ok(await view.getByRole("button", { name: "Start run" }).isDisabled(), "the live start stays unavailable");

    // Requiring proof adds a distinct unsupported-verification blocker.
    await view.getByLabel("Require proof for classifier training").check();
    await page.getByTestId("federation-blockers").locator('li[data-kind="unsupported_verification"]').waitFor();
    await view.getByLabel("Require proof for classifier training").uncheck();

    // Policy coverage separates participant-local inputs from what the coordinator receives.
    const policy = page.getByTestId("federation-policy");
    await policy.locator("summary").click();
    assert.match(await policy.innerText(), /Stays with each participant[\s\S]*Raw repayment-ledger rows[\s\S]*Sent to the coordinator[\s\S]*One model update per round/);

    await checkRecovery(width);
    await checkRosterGeometry(width);

    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(scroll <= client + 1, `${width}: no page-level horizontal scroll (${scroll}/${client})`);
    await page.screenshot({ path: `${output}/federations-${width}.png`, fullPage: width === 390 });
    report.push(`${width}px: blockers first; dropout 0/4 → restore 1/4 without live claim; proof blocker separate; keyboard walkthrough keeps original 7/10, restores 4/4 and retries at 4/10; stage outcomes and retained history verified`);
  }

  // Keyboard: the two recovery steps and the participant table are reachable and operable without a pointer.
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(base + "/federations", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Why FR-118 cannot start" }).click();
  const focusTo = async (name) => {
    for (let i = 0; i < 30; i += 1) {
      await page.keyboard.press("Tab");
      if ((await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "")) === name) return true;
    }
    return false;
  };
  assert.ok(await focusTo("1 · Preview Harbor dropout"), "Tab reaches step 1");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  await page.keyboard.press("Enter");
  await page.getByTestId("federation-consequence").filter({ hasText: "0 of 4" }).waitFor();
  assert.ok(await focusTo("2 · Restore Harbor (fixture)"), "Tab reaches step 2");
  await page.keyboard.press("Enter");
  await page.getByTestId("federation-consequence").filter({ hasText: "Live connectivity is not claimed" }).waitFor();
  const table = page.getByRole("region", { name: /Participants for MDL-0012 v0.5/ });
  await table.focus();
  assert.equal(await table.evaluate((el) => el === document.activeElement), true);
  report.push(`keyboard: Tab+Enter ran both steps (focus outline ${outline}); participant table region focusable`);

  // Return navigation: back to the originating dataset version and to the model.
  await page.goto(base + "/federations?dataset=DS-0102%403", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Back to dataset DS-0102 v3" }).click();
  await page.waitForURL(/\/data\?dataset=DS-0102%403$/);
  await page.goBack();
  await page.getByRole("link", { name: "Back to MDL-0012 v0.5 in the model registry" }).click();
  await page.waitForURL(/\/models\?source=demo&q=MDL-0012$/);
  report.push("return links: dataset DS-0102 v3 and MDL-0012 v0.5 registry");

  for (const width of [1440, 1024, 390]) await checkPreRun(width);

  assert.deepEqual(requests, [], "the readiness view sends no writes");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ report }, null, 2));
} finally {
  await browser.close();
}

// #1578: what the service states, and the three routes, are text only. Nothing can be chosen or started from them.
async function checkServiceAndRoutes(width) {
  const service = page.getByTestId("federation-service-statement");
  assert.match(await service.getByRole("heading", { level: 2 }).innerText(), /^What the service states today$/);
  assert.match(await page.getByTestId("federation-privacy-claim").innerText(), /^Ordinary private aggregation, .* are unavailable\. .* do not establish those guarantees\.$/);
  const stated = await service.innerText();
  assert.match(stated, /fewer than three approved participants/);
  assert.match(stated, /does not accept a round between institutions/);
  assert.match(stated, /at least three institutions\. Legal counsel has not reviewed this, and the product does not enforce it\./);
  assert.match(stated, /This page reads no round\./);
  assert.doesNotMatch(stated, /zero-knowledge|FZKML/i);
  assert.equal(await service.locator("button, form, input, select, textarea, a").count(), 0, `${width}: no control in the service statement`);

  const pointer = page.getByTestId("federation-routes-pointer").getByRole("link", { name: "Compare the three routes" });
  assert.equal(await pointer.getAttribute("href"), "#sharing-routes");
  if (width <= 390) assert.ok((await pointer.boundingBox()).height >= 44, `${width}: the pointer link is a 44px target`);

  const routes = page.getByTestId("sharing-routes");
  assert.equal(await routes.getAttribute("id"), "sharing-routes");
  assert.match(await routes.getByTestId("sharing-routes-status").innerText(), /a comparison for a decision, not a decision\. .*the hold stands.*No costs were measured\./);
  // The recorded status line, with its issue numbers, stays readable in the closed details.
  assert.match(await routes.getByTestId("sharing-source").textContent(), /not a decision \(#1578\)\..*the hold in #1250 stands.*no product flow; compared in #1577/);
  const comparison = routes.getByRole("region", { name: "Comparison of the three routes" });
  assert.deepEqual(await comparison.locator("thead th").allTextContents(), ["Question", "Minimal aggregate", "Customer-controlled", "Federated round"]);
  assert.deepEqual(await comparison.locator("tbody th[scope=row]").allTextContents(),
    ["What happens", "What leaves an institution", "What the coordinator sees", "Smallest group", "Withdrawal before sending", "Withdrawal after release", "Privacy guarantee", "Ready in GeFi"]);
  assert.match(await routes.getByTestId("sharing-row-privacy-guarantee").innerText(), /none can be claimed today/);
  assert.match(await routes.getByTestId("sharing-row-ready-in-gefi").innerText(), /no product flow[\s\S]*admission, quorum and accounting code only, with synthetic tests/);
  assert.match(await routes.getByTestId("sharing-smallest-group").innerText(), /25 Dec 2026[\s\S]*does not enforce it[\s\S]*enforces no smallest group for a minimal aggregate/);
  assert.match(await routes.getByTestId("sharing-payment").innerText(), /^Payment for contributions is a separate decision\./);
  const unavailable = routes.getByTestId("sharing-not-available").locator("dt");
  assert.equal(await unavailable.count(), 5);
  assert.match(await unavailable.last().innerText(), /zero-knowledge machine learning/, "a proof method is the last line, not the headline");
  assert.doesNotMatch(await routes.getByRole("heading", { level: 2 }).innerText(), /zero-knowledge|proof/i);
  assert.equal(await routes.locator("button, form, input, select, textarea, a").count(), 0, `${width}: no control in the route comparison`);
  const enforced = routes.getByTestId("sharing-enforced");
  if (width <= 390) assert.ok((await enforced.locator("summary").boundingBox()).height >= 44, `${width}: the enforced cases open from a 44px target`);
  report.push(`${width}px: service statement and three-route comparison are text only (8 rows, 5 unavailable items, no control)`);
}

async function checkPreRun(width) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(base + "/federations?dataset=DS-0108%405", { waitUntil: "networkidle" });
  const selection = page.getByTestId("federation-selected-participant");
  assert.match(await selection.innerText(), /Fjord Savings Bank.*DS-0108 v5.*Awaiting authorization/);
  const current = page.getByTestId("federation-readiness").locator('a[aria-current="true"]');
  assert.match(await current.innerText(), /Fjord Savings Bank/);
  const start = page.getByRole("button", { name: "Start run", exact: true });
  const expected = /Start unavailable.*1 of 4 participants eligible.*3 required.*No live start service/;
  assert.match(await start.getAttribute("aria-describedby"), /^fed-start-reason$/);
  const reason = page.locator("#fed-start-reason");
  assert.match(await reason.innerText(), expected);
  await page.getByRole("heading", { name: "Why FR-118 cannot start" }).click();
  await page.keyboard.press("Tab");
  assert.ok(await start.evaluate((node) => node === document.activeElement && getComputedStyle(node).outlineStyle !== "none"));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  assert.match(await reason.innerText(), expected);

  const proof = page.getByTestId("federation-readiness").getByLabel("Require proof for classifier training");
  await proof.press("Space");
  assert.match(await reason.innerText(), /Required classifier verification is unsupported/);
  await proof.press("Space");
  assert.doesNotMatch(await reason.innerText(), /Required classifier verification is unsupported/);

  await page.getByTestId("participant-DS-0111").getByRole("rowheader").getByRole("link").press("Enter");
  await page.waitForURL(/dataset=DS-0111%402#fed-selected-participant$/);
  assert.match(await selection.innerText(), /DS-0111 v2[\s\S]*Currency mismatch/);
  await page.reload({ waitUntil: "networkidle" });
  assert.match(await selection.innerText(), /DS-0111 v2[\s\S]*Currency mismatch/);
  assert.match(await page.getByRole("link", { name: "Back to dataset DS-0111 v2" }).getAttribute("href"), /DS-0111%402$/);
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(scroll <= client + 1, `${width}: selected-participant view fits (${scroll}/${client})`);

  await page.goto(base + "/federations?dataset=DS-0108%4099", { waitUntil: "networkidle" });
  assert.match(await selection.innerText(), /outside the fixture roster/);
  assert.equal(await current.count(), 0);
  assert.equal(await page.getByRole("link", { name: /Back to dataset/ }).count(), 0);
  report.push(`${width}px: exact selection, authorization, incompatible metadata and verification, blocked Start by keyboard, reload and unknown version`);
}
