// #1294 with #1276: the venture round pack from nothing. A person creates a project in the browser, the fixture adds the
// model versions, and the same person calculates a first value there. Run it as run-record-browser-check.mjs
// describes. It needs `POST /v1/projects` (#1903). Identity path: fixture bearer tokens, not a login.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { base, checkLayout, openBrowser, output, pressKey, WIDTHS } from "./pack-browser.mjs";
import { roundForm } from "../src/lib/m8/round-pack-inputs.ts";
import { ids, northwind, startFromEnvironment } from "./round-pack-fixture.mjs";

const api = await startFromEnvironment(), { errors, person, close } = await openBrowser();
const start = `${base}/venture-round-pack`, state = (page, id) => page.locator(`[data-state="${id}"]`);
const projects = async () => Number((await api.sql`select count(*) from domain_projects`)[0].count);
try {
  const analyst = await person("analyst"), { page } = analyst;
  await page.goto(start);
  await page.getByRole("link", { name: ids.project }).waitFor();
  await checkLayout(page, "start 1440");
  const field = page.getByLabel("Project name"), create = page.getByRole("button", { name: "Create project" });

  // A bad name is explained and nothing is sent.
  await pressKey(page, create);
  await page.getByText("Enter a name.").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "INPUT");
  assert.equal(analyst.seen.filter((request) => request.method === "POST").length, 0);

  // The answer is lost after the project was made. The repeat uses the same key and name, and makes no second project.
  let lose = true;
  analyst.intercept = async (route, request) => {
    if (request.method() !== "POST" || !lose) return false;
    lose = false;
    const made = await api.call("analyst", "/v1/projects", { method: "POST", headers: { "Idempotency-Key": request.headers()["idempotency-key"] }, body: request.postData() });
    assert.equal(made.status, 201, await made.clone().text());
    await route.abort();
    return true;
  };
  const before = await projects();
  await field.fill("Harbour Robotics seed");
  await page.keyboard.press("Enter");
  await page.getByText("No answer came back").waitFor();
  assert.equal(await field.getAttribute("readonly") !== null, true, "the name is locked while its request is open");
  await pressKey(page, create);
  await state(page, "pack-start.created").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), "made");
  assert.equal(await projects(), before + 1);
  const posts = analyst.seen.filter((request) => request.method === "POST");
  assert.deepEqual([posts.length, new Set(posts.map((request) => request.key)).size], [2, 1]);
  await page.locator("section", { has: page.locator("#open-project") }).getByRole("link", { name: "Harbour Robotics seed" }).waitFor();
  await page.screenshot({ path: `${output}/pack-start-1440.png`, fullPage: true });

  // The new project leads to its set-up page (pack-journey-browser-check.mjs goes on from there), and its empty pack says why it
  // cannot calculate.
  await pressKey(page, page.getByRole("link", { name: "Set up Harbour Robotics seed" }));
  await page.waitForURL(/setup=1/);
  const project = new URL(page.url()).searchParams.get("project");
  await state(page, "pack-setup.open").waitFor();
  await page.goto(`${start}?project=${project}`);
  await page.getByText("Calculating needs a model in this project that you may use.", { exact: false }).first().waitFor();
  const [audit] = await api.sql`select actor_id from audit_events where kind='project.created' and subject_id=${project}`;
  assert.equal(audit.actor_id, ids.analyst);

  // The fixture adds the versions; the person who made the project calculates its first value.
  const model = randomUUID();
  await api.equip(project, model);
  await page.goto(`${start}?project=${project}&model=${model}`);
  await page.locator("#investment").waitFor();
  const { rounds, investment, exitMetric, exitMultiple, exitNetDebt, valuationDate, exitDate, target } = roundForm(northwind.results.valuation.base.input), round = { rounds };
  for (const [id, value] of Object.entries({ investment, exitMetric, exitMultiple, exitNetDebt, valuationDate, exitDate, target })) await page.locator(`#${id}`).fill(value);
  for (const [index, entry] of round.rounds.entries()) {
    await pressKey(page, page.locator("#add-round"));
    await page.locator(`#round-${index + 1}-date`).fill(entry.date);
    await page.locator(`#round-${index + 1}-dilution`).fill(entry.dilution);
  }
  await pressKey(page, page.getByRole("button", { name: "Calculate the valuation", exact: true }));
  await page.getByTestId("valuation-results").getByText("USD 5,098,000.00").first().waitFor();
  const [stored] = await api.sql`select count(*)::int as n from domain_run_attempts where project_id=${project}`;
  assert.ok(stored.n > 3, "the three admissions and this run");
  await page.reload();
  await page.getByTestId("valuation-results").getByText("USD 5,098,000.00").first().waitFor();

  // Another person cannot create one, does not see this one, and a role that cannot list says so.
  const reader = await person("reader", 390);
  await reader.page.goto(start);
  await reader.page.getByRole("heading", { name: "Open a project" }).waitFor();
  assert.equal(await reader.page.getByText("Harbour Robotics seed").count(), 0);
  await reader.page.getByLabel("Project name").fill("Not allowed");
  await reader.page.getByRole("button", { name: "Create project" }).click();
  await reader.page.getByText("You cannot create a project here.").waitFor();
  assert.equal(await projects(), before + 1);
  await reader.page.screenshot({ path: `${output}/pack-start-390.png`, fullPage: true });
  for (const width of WIDTHS) { await reader.page.setViewportSize({ width, height: 900 }); await checkLayout(reader.page, `start ${width}`); }
  // A malformed link is not turned into a fresh start.
  await reader.page.goto(`${start}?project=%20bad`);
  await state(reader.page, "G11-S10.invalid").waitFor();
  const nobody = await person(null);
  await nobody.page.goto(start);
  await state(nobody.page, "G11-S10.signin").waitFor();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ check: "pack-start", result: "passed", widths: WIDTHS, project }));
} finally { await close(); await api.close(); }
