// #2325, #2326: what the venture round pack shows while the selected result or model changes. Two saved models, real owner API and
// PostgreSQL. Run it as run-record-browser-check.mjs describes. Every fault is collected, so one run lists all of them.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { cashForm, roundForm } from "../src/lib/m8/round-pack-inputs.ts";
import { base, checkLayout, openBrowser, output } from "./pack-browser.mjs";
import { ids, northwind, startFromEnvironment } from "./round-pack-fixture.mjs";

const api = await startFromEnvironment();
const { person, close } = await openBrowser();
const second = "c1000000-0000-4000-8000-000000000022", home = `${base}/venture-round-pack?project=${ids.project}`;
const valuationInput = northwind.results.valuation.base.input, round = roundForm(valuationInput), cash = cashForm(northwind.results.runway.base.input);
const faults = [], recorded = [];
const check = (name, actual, expected) => { try { assert.deepEqual(actual, expected); recorded.push(name); } catch { faults.push({ name, actual, expected }); } };
const hash = (text) => createHash("sha256").update(text).digest("hex");
/** One more version of a saved model, as the owner API stores it. */
async function saveModel(model, version, name) {
  const content = JSON.stringify({ fixture: name, version }), artifact = randomUUID();
  if (version === 1) await api.sql`insert into models(id,organization_id,project_id,name,version,status,content_hash) values (${model},${ids.org},${ids.project},${name},1,'draft',${hash(content)})`;
  await api.sql`insert into artifacts(id,organization_id,model_id,model_version,kind,content,sha256,media_type,created_by) values (${artifact},${ids.org},${model},${version},'version_snapshot',${content},${hash(content)},'application/json',${ids.analyst})`;
  await api.sql`insert into model_versions(id,model_id,version,content_hash,artifact_uri) values (${randomUUID()},${model},${version},${hash(content)},${`/v1/artifacts/${artifact}`})`;
  if (version > 1) await api.sql`update models set version=${version}, content_hash=${hash(content)} where id=${model}`;
}
const at = (page, state) => page.locator(`[data-state="${state}"]`).first();
const button = (page, name) => page.getByRole("button", { name, exact: true });
const fill = async (page, values) => { for (const [id, value] of Object.entries(values)) await page.locator(`[id="${id}"]`).fill(value); };
const send = (page) => page.getByTestId("send");
const address = (page) => Object.fromEntries(new URL(page.url()).searchParams);
const runId = (page, part) => page.getByTestId(`${part}-results`).locator("[data-run]").getAttribute("data-run");
const enter = async (page) => {
  await fill(page, { investment: round.investment, exitMetric: round.exitMetric, exitMultiple: round.exitMultiple, exitNetDebt: round.exitNetDebt, valuationDate: round.valuationDate, exitDate: round.exitDate, target: round.target });
  for (const [index, entry] of round.rounds.entries()) { await page.locator("#add-round").click(); await fill(page, { [`round-${index + 1}-date`]: entry.date, [`round-${index + 1}-dilution`]: entry.dilution }); }
};
const enterCash = async (page) => {
  await fill(page, Object.fromEntries(Object.entries(cash).filter(([name]) => !["hires", "stalePolicy"].includes(name))));
  for (const [index, hire] of cash.hires.entries()) { await page.locator("#add-hire").click(); await fill(page, { [`hire-${index + 1}-date`]: hire.date, [`hire-${index + 1}-cost`]: hire.cost }); }
};
/** Everything in the review section that could act on a result, and the run ids it names. */
const offered = async (page) => ({ request: await page.getByTestId("request-review").count(), exports: await page.getByTestId("export-panel").count(),
  links: await send(page).locator('a[href*="/reviews/"]').evaluateAll((nodes) => nodes.map((node) => new URL(node.href).searchParams.get("id") ?? node.href)) });
const none = { request: 0, exports: 0, links: [] };
/** Holds the first matching request until `release(answer)`: an answer replaces it, none lets it through. */
function hold(who, matches) {
  let release, arrived;
  const wait = new Promise((resolve) => { release = resolve; }), here = new Promise((resolve) => { arrived = resolve; });
  let used = false;
  who.intercept = async (route, request) => {
    if (used || !matches(request)) return false;
    used = true; arrived(request);
    const answer = await wait;
    if (!answer) return false;
    await route.fulfill(answer).catch(() => {});
    return true;
  };
  return { release, here };
}
const reads = (request) => request.method() === "GET" && request.url().includes("/evidence-reviews?");
const makesRun = (request) => request.method() === "POST" && /\/model-registry\/[^/]+\/runs$/.test(new URL(request.url()).pathname);

try {
  await saveModel(second, 1, "Southwind Series A");
  const analyst = await person("analyst"), { page } = analyst;
  await page.goto(home);
  await page.locator("#model").selectOption(ids.model);
  await enter(page);
  await button(page, "Calculate the valuation").click();
  await page.getByTestId("valuation-results").locator('[data-figure="Implied pre-money"]').waitFor();
  await enterCash(page);
  await button(page, "Calculate the runway").click();
  await page.getByTestId("request-review").waitFor();
  const first = { valuation: await runId(page, "valuation"), runway: await runId(page, "runway") }, original = page.url();

  // The first valuation is approved, so its export is offered.
  const reviews = `/v1/projects/${ids.project}/evidence-reviews`, subject = { kind: "valuation_run", id: first.valuation };
  const asked = await (await api.call("analyst", reviews, { method: "POST", headers: { "Idempotency-Key": randomUUID() },
    body: JSON.stringify({ subject, scope: "numerical_validation", reviewerIds: [ids.partner], reason: "Check the multiple" }) })).json();
  const decided = await api.call("partner", `${reviews}/${asked.reviewId}/decisions`, { method: "POST", headers: { "Idempotency-Key": randomUUID() },
    body: JSON.stringify({ decision: "approve", reason: "Checked", subjectDigest: asked.subjectDigest }) });
  assert.ok(decided.ok, await decided.clone().text());
  await page.goto(original);
  await page.getByTestId("export-panel").waitFor();

  // #2325: a new valuation, with its review lookup held. Nothing of the earlier one may stay on offer.
  await page.getByTestId("valuation-form").getByRole("button", { name: "Copy these inputs to a new round" }).click();
  await page.locator("#investment").fill("4000000");
  let newest = null;
  const held = hold(analyst, (request) => { const id = reads(request) && new URL(request.url()).searchParams.get("id"); if (!id || Object.values(first).includes(id)) return false; newest = id; return true; });
  await button(page, "Calculate the valuation").click();
  await held.here;
  check("B1 pending read offers nothing", await offered(page), none);
  check("B1 pending read says so", await send(page).locator('[data-state="reviews-loading"]').count(), 1);
  held.release({ status: 503, json: { error: "control_api_unavailable" } });
  await send(page).getByRole("button", { name: "Try again" }).waitFor();
  check("B1 failed read offers no earlier result", (await offered(page)).links.includes(first.valuation), false);
  check("B1 failed read offers no request or export", [(await offered(page)).request, (await offered(page)).exports], [0, 0]);
  const denied = hold(analyst, (request) => reads(request) && request.url().includes(newest));
  await send(page).getByRole("button", { name: "Try again" }).focus();
  await page.keyboard.press("Enter");
  await denied.here;
  check("B1 focus waits on the status", await page.evaluate(() => document.activeElement?.getAttribute("data-state")), "reviews-loading");
  denied.release({ status: 403, json: { error: "permission_denied" } });
  await send(page).getByRole("alert").waitFor();
  check("B1 lost rights are named", await send(page).locator('[data-state="review-denied"]').count(), 1);
  check("B1 focus returns to a control", await page.evaluate(() => !!document.activeElement?.closest('[data-testid="send"]') && ["A", "BUTTON"].includes(document.activeElement.tagName)), true);
  analyst.intercept = null;
  await send(page).getByRole("button", { name: "Try again" }).click();
  await page.getByTestId("request-review").waitFor();
  check("B1 the new result is on offer", (await offered(page)).links, [newest, first.runway]);

  // Two requests, one per result: the inputs change after the first was sent, so the second must not leave.
  await page.getByTestId("request-review").getByLabel("Synthetic partner").check();
  await page.getByLabel("What should they check?").fill("Both parts");
  const posts = () => analyst.seen.filter((entry) => entry.method === "POST" && entry.path.endsWith("/evidence-reviews")).length;
  const sending = hold(analyst, (request) => request.method() === "POST" && request.url().endsWith("/evidence-reviews"));
  await button(page, "Ask for a review").click();
  await sending.here;
  await page.locator("#investment").fill("4500000");
  await at(page, "G11-S20.changed").waitFor();
  sending.release(null);
  await page.waitForTimeout(1500);
  check("B1 no request for a result that was replaced", posts(), 1);
  analyst.intercept = null;

  // #2326: the same project, another model. The results stay with the model they were stored on.
  await page.goto(original);
  await page.getByTestId("range").waitFor();
  await page.locator("#range-1").fill("4");
  await page.locator('[data-cell="4x0"] button').click();
  await page.locator('[data-cell="4x0"] a').waitFor();
  const historical = page.url();
  assert.ok(address(page).range);
  await page.locator("#model").selectOption(second);
  check("B2 asks before it drops results", await page.locator('[data-state="pack-switch"]').count(), 1);
  check("B2 the address keeps its model until then", address(page).model, ids.model);
  if (await page.locator('[data-state="pack-switch"]').count()) {
    await button(page, "Keep this pack").click();
    check("B2 keeping changes nothing", [await page.locator("#model").inputValue(), await runId(page, "valuation")], [ids.model, first.valuation]);
    await page.locator("#model").selectOption(second);
    await checkLayout(page, "switching models");
    await page.screenshot({ path: `${output}/round-pack-switch.png` });
    await button(page, "Switch model").click();
  }
  check("B2 no result of the first model stays", await page.locator("[data-figure]").count(), 0);
  check("B2 the address names no run of the first model", address(page), { project: ids.project, model: second });
  check("B2 typed inputs are kept", [await page.locator("#investment").inputValue(), await page.locator("#investment").isDisabled()], ["5000000", false]);
  check("B2 nothing to review", await offered(page), none);

  // The same inputs on the second model: its own run, and no range cell of the first.
  if (await button(page, "Calculate the valuation").count()) {
    await button(page, "Calculate the valuation").click();
    await page.getByTestId("valuation-results").locator("[data-figure]").first().waitFor();
    const own = await runId(page, "valuation");
    check("B2 equal inputs make the second model's own run", own !== first.valuation, true);
    check("B2 no range of the first model", address(page).range, undefined);

    // An answer for the first model that arrives after the switch is not shown on the second.
    await page.locator("#investment").fill("4100000");
    const late = hold(analyst, makesRun);
    await button(page, "Calculate the valuation again").click();
    await late.here;
    await page.locator("#model").selectOption(ids.model);
    if (await button(page, "Switch model").count()) await button(page, "Switch model").click();
    late.release(null);
    await page.waitForTimeout(1500);
    check("B2 a late answer is ignored", [await page.locator("[data-figure]").count(), address(page).valuation], [0, undefined]);
    analyst.intercept = null;
    const other = await (await api.call("analyst", `/v1/projects/${ids.project}/runs/${own}`)).json();
    assert.ok(other, "the second model's run is stored");

    // Links that contradict themselves.
    for (const [name, link] of [["model", `${home}&model=${second}&valuation=${first.valuation}`], ["parts", `${home}&valuation=${own}&runway=${first.runway}`]]) {
      await page.goto(link);
      await page.locator('[data-state="pack-mixed"], [data-figure]').first().waitFor();
      check(`B2 a link with a contradicting ${name} is refused`, [await page.locator('[data-state="pack-mixed"]').count(), await page.locator("[data-figure]").count()], [1, 0]);
    }
    await page.screenshot({ path: `${output}/round-pack-mixed.png` });
    // A range cell of another model is left out and named.
    await page.goto(`${home}&model=${ids.model}&valuation=${first.valuation}&range=${own}`);
    await page.getByTestId("range").waitFor();
    await page.waitForTimeout(800);
    check("B2 a range cell of another model is named", /another model/.test(await page.getByTestId("range-status").innerText()), true);
  }

  // An approval that ends while the page stays open: the reviewer who approved loses access. The button is still there, the file is not.
  await page.goto(original);
  await page.getByTestId("export-panel").waitFor();
  const reviewer = (disabled) => api.sql`update users set disabled_at=case when ${disabled} then now() end where id=${ids.partner}`;
  await reviewer(true);
  await button(page, "Download and check the pack").click();
  await page.locator('[data-testid="export-result"][data-state="export-unavailable"], [data-testid="export-result"][data-state="export-ready"], [data-testid="export-result"][data-state="export-refused"]').waitFor();
  check("B1 an ended approval gives no file", await page.getByTestId("export-result").evaluate((node) => [node.dataset.state, node.querySelectorAll("a").length]), ["export-unavailable", 0]);
  check("B1 the refusal is explained", /nothing was downloaded/.test(await page.getByTestId("export-result").innerText()), true);
  await page.reload();
  await send(page).locator('[data-state="reviews-read"]').waitFor();
  check("B1 an ended approval offers no export", (await offered(page)).exports, 0);
  await reviewer(false);
  await page.reload();
  await button(page, "Download and check the pack").click();
  await page.locator('[data-testid="export-result"][data-state="export-ready"]').waitFor(); // With the reviewer back, the same button gives the file.

  // One result, another and the first again, with the browser's Back button. The other one's reviews answer too late.
  const back = hold(analyst, (request) => reads(request) && request.url().includes(newest));
  await page.getByText("Open an earlier valuation").click();
  await page.getByTestId("saved-rounds").locator(`a[href*="${newest}"]`).click();
  await back.here;
  check("B1 the other result offers nothing of the first", await offered(page), none);
  const returned = analyst.seen.length;
  await page.goBack();
  await page.getByTestId("export-panel").waitFor();
  back.release(null);
  await page.waitForTimeout(800);
  check("B1 back on the first result, only its own reviews", (await offered(page)).links, [first.valuation, first.runway]);
  check("B1 back on the first result, its own figures and address", [await runId(page, "valuation"), address(page).valuation], [first.valuation, first.valuation]);
  check("B1 going back sends nothing", analyst.seen.slice(returned).filter((entry) => entry.method === "POST").length, 0);
  analyst.intercept = null;

  // Two tabs of one browser on two models. Work in one changes nothing in the other, also after a reload.
  const tab = await analyst.context.newPage();
  await tab.goto(`${home}&model=${second}`);
  await enter(tab);
  await button(tab, "Calculate the valuation").click();
  await tab.getByTestId("valuation-results").locator("[data-figure]").first().waitFor();
  const theirs = await runId(tab, "valuation");
  const state = async (view) => [await view.locator("#model").inputValue(), await runId(view, "valuation"), address(view).model, address(view).valuation];
  check("B2 the first tab keeps its model and run", await state(page), [ids.model, first.valuation, ids.model, first.valuation]);
  check("B2 the second tab has its own", await state(tab), [second, theirs, second, theirs]);
  check("B2 the first tab offers only its own results", (await offered(page)).links, [first.valuation, first.runway]);
  await page.reload();
  await page.getByTestId("export-panel").waitFor();
  check("B2 a reload keeps the first tab", await state(page), [ids.model, first.valuation, ids.model, first.valuation]);

  // Back and Forward between packs on two models.
  await tab.goto(original);
  await tab.getByTestId("export-panel").waitFor();
  const walked = analyst.seen.length;
  await tab.goBack();
  await tab.locator(`[data-testid="valuation-results"] [data-run="${theirs}"]`).waitFor();
  await send(tab).locator('[data-state="reviews-read"]').waitFor();
  check("B2 Back shows the second model and its run", [await state(tab), await offered(tab)], [[second, theirs, second, theirs], { ...none, links: [theirs] }]);
  await tab.goForward();
  await tab.getByTestId("export-panel").waitFor();
  check("B2 Forward shows the first model and its runs", [await state(tab), (await offered(tab)).links], [[ids.model, first.valuation, ids.model, first.valuation], [first.valuation, first.runway]]);
  check("B2 Back and Forward calculate nothing", analyst.seen.slice(walked).filter((entry) => entry.method === "POST").length, 0);
  await tab.close();

  // A new version of the first model. The old link still shows its own figures and version; new work does not join it.
  await saveModel(ids.model, 2, "Northwind Series A");
  const before = analyst.seen.length;
  await page.goto(historical);
  await page.locator('[data-cell="4x0"] a').waitFor();
  check("B2 the historical figure is unchanged", await page.getByTestId("valuation-results").locator('[data-figure="Implied pre-money"]').innerText(), "USD 5,098,000.00");
  check("B2 the historical version is named", /version 1/.test(await page.getByTestId("pack-model").innerText().catch(() => "")), true);
  check("B2 opening calculates nothing", analyst.seen.slice(before).filter((entry) => entry.method === "POST").length, 0);
  await page.getByTestId("valuation-form").getByRole("button", { name: "Copy these inputs to a new round" }).click();
  await button(page, "Calculate the valuation").click();
  await page.waitForFunction((old) => { const node = document.querySelector('[data-testid="valuation-results"] [data-run]'); return node && node.getAttribute("data-run") !== old; }, first.valuation);
  check("B2 the runway of the old version is set apart", await page.getByTestId("runway-results").locator('[data-state="pack-apart"]').count(), 1);
  check("B2 the two versions are not compared", await page.locator('[data-state^="G11-S24."]').count(), 0);
  check("B2 the two versions are not sent together", await page.getByTestId("request-review").count(), 0);
  check("B2 the address holds one version", address(page).runway, undefined);
  await checkLayout(page, "two versions");
  await page.screenshot({ path: `${output}/round-pack-versions.png`, fullPage: true });

  console.log(JSON.stringify({ check: "round-pack-selection", result: faults.length ? "failed" : "passed", identity: "fixture bearer tokens", passed: recorded.length, faults }, null, 1));
  assert.equal(faults.length, 0, `${faults.length} faults`);
} finally {
  await api.close();
  await close();
}
