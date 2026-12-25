// #1294, #1295 and #1276: the venture round pack from nothing to an offline reproduction, with no step written to the database.
// Create a project, propose and approve its saved model, add and approve three model versions, calculate them, compare a
// range, ask for a review, approve and refuse, export, then verify and reproduce the export without a network. Run it as
// run-record-browser-check.mjs describes. It needs the routes of #1903 and #2038. Identity path: fixture bearer tokens, not a
// login; the reviewer is a fixture person, so this is not an independent review.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { base, checkLayout, openBrowser, output, pressKey, WIDTHS } from "./pack-browser.mjs";
import { cashForm, roundForm } from "../src/lib/m8/round-pack-inputs.ts";
import { ids, northwind, people, PILOT_REVIEWER, startFromEnvironment } from "./round-pack-fixture.mjs";

const platform = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const evidence = (experiment) => join(process.env.GEFI_PACK_ADMISSIONS, `${experiment}.json`);
const api = await startFromEnvironment(), { person, close } = await openBrowser();
const button = (page, name) => page.getByRole("button", { name, exact: true }), state = (page, id) => page.locator(`[data-state="${id}"]`).first();
const fill = async (page, values) => { for (const [id, value] of Object.entries(values)) await page.locator(`[id="${id}"]`).fill(value); };
const VERSIONS = [["GF-M32", "vc-valuation-1_0_0", "VC Method Valuation"], ["GF-M38", "runway-1_0_0", "Startup Runway Tracker"], ["GF-M31", "startup-1_0_0", "Startup Financial Model"]];
try {
  // 1. A project, from the start page.
  const owner = await person("analyst"), { page } = owner;
  await page.goto(`${base}/venture-round-pack`);
  await page.getByLabel("Project name").fill("Northwind trial");
  await pressKey(page, button(page, "Create project"));
  await pressKey(page, page.getByRole("link", { name: "Set up Northwind trial" }));
  await page.waitForURL(/setup=1/);
  const project = new URL(page.url()).searchParams.get("project"), card = (id) => page.locator(`[data-version="${id}"]`);
  const count = async (table) => Number((await api.sql.unsafe(`select count(*) from ${table} where project_id=$1`, [project]))[0].count);
  await state(page, "pack-setup.open").waitFor();
  assert.deepEqual(await page.locator("[data-version]").evaluateAll((nodes) => nodes.map((node) => node.dataset.step)), Array(3).fill("needs_evidence"));

  // 2. The saved model: proposed by one person, refused to the same person, approved by another.
  await pressKey(page, button(page, "Propose the model"));
  await page.getByText("Enter a name of 1 to 200 characters.").waitFor();
  await page.getByLabel("Model name").fill("Northwind seed");
  await pressKey(page, button(page, "Propose the model"));
  await page.getByText("You cannot approve your own proposal.").waitFor();
  const proposal = page.url();
  await page.reload();
  await page.getByLabel("Reason for your decision").fill("My own");
  await pressKey(page, button(page, "Approve and save the model"));
  await page.getByText("You proposed this model").waitFor();
  assert.equal(await count("models"), 0);
  const admin = await person("admin", 390);
  await admin.page.goto(proposal);
  await state(admin.page, "G11-S10.noaccess").waitFor();
  // Access is given on the project's own page, as an administrator would.
  const give = async (who, level) => {
    const { page: access, context } = await person("analyst");
    await access.goto(`${base}/workspace/access/project?${new URLSearchParams({ project })}`);
    const card = access.locator(`[data-person="${ids[who]}"]`);
    await pressKey(access, card.getByRole("button", { name: `Give access for Synthetic ${who}`, exact: true }));
    await card.getByRole("radio", { name: new RegExp(`^${level}`) }).check();
    await pressKey(access, card.getByRole("button", { name: "Save access", exact: true }));
    await access.locator(`[data-person="${ids[who]}"][data-standing="current"]`).waitFor();
    await context.close();
  };
  await give("admin", "Set up and calculate");
  await admin.page.reload();
  await admin.page.getByLabel("Reason for your decision").fill("Invented company, agreed name");
  await checkLayout(admin.page, "proposal 390");
  await button(admin.page, "Approve and save the model").click();
  await admin.page.getByText("Northwind seed is saved.").waitFor();
  assert.equal(await count("models"), 1);

  // 3. Each version: a wrong file never leaves the browser, then evidence, then a separate approval with a reason.
  await page.reload();
  const adoptions = () => owner.seen.filter((request) => request.path.endsWith("/admission-bundles")).length;
  await card("vc-valuation-1_0_0").getByLabel("Evidence file for GF-M32").setInputFiles(evidence("GF-M38"));
  await pressKey(page, button(page, "Add VC Method Valuation"));
  await page.getByText("This file is for a different model.").waitFor();
  assert.equal(adoptions(), 0);
  let lose = true;
  // The first add and the first approval lose their answer after the service did the work. The repeat adds nothing twice.
  owner.intercept = async (route, request) => {
    const path = new URL(request.url()).pathname;
    if (!lose || request.method() !== "POST" || !path.endsWith(lose)) return false;
    lose = null;
    await route.fetch({ headers: { ...request.headers(), authorization: people.analyst.authorization } });
    await route.abort("connectionreset");
    return true;
  };
  for (const [index, [experiment, version, name]] of VERSIONS.entries()) {
    lose = index === 0 ? `/model-registry/${version}` : null;
    await card(version).getByLabel(`Evidence file for ${experiment}`).setInputFiles(evidence(experiment));
    await pressKey(page, button(page, `Add ${name}`));
    if (index === 0) { await page.getByText("No answer came back").waitFor(); await pressKey(page, button(page, `Add ${name}`)); }
    await page.locator(`[data-version="${version}"][data-step="needs_approval"]`).waitFor();
    await page.getByText(`${name} was added. It still needs approval.`).waitFor();
    if (index === 0) {
      await pressKey(page, button(page, `Approve ${name}`));
      await card(version).getByText("Enter a reason first.").waitFor();
      lose = "/activations";
    }
    await card(version).getByLabel("Reason for approving").fill("Recorded reference cases passed");
    await pressKey(page, button(page, `Approve ${name}`));
    if (index === 0) { await page.getByText("No answer came back").waitFor(); await pressKey(page, button(page, `Approve ${name}`)); }
    await page.locator(`[data-version="${version}"][data-step="ready"]`).waitFor();
  }
  owner.intercept = null;
  assert.deepEqual([await count("domain_model_versions"), await count("domain_model_activations")], [3, 3]);
  await state(page, "pack-setup.ready").waitFor();
  for (const width of WIDTHS) { await page.setViewportSize({ width, height: 900 }); await checkLayout(page, `setup ${width}`); await page.screenshot({ path: `${output}/pack-setup-${width}.png`, fullPage: true }); }
  // 200% zoom of a 1440 px window: half the width in CSS pixels, at twice the scale.
  await page.setViewportSize({ width: 720, height: 450 });
  await checkLayout(page, "setup 200%");
  await page.setViewportSize({ width: 1440, height: 900 });

  // 4. Three models on the board's fictional case, and two cells of the range.
  await pressKey(page, page.getByRole("link", { name: "Open the pack" }));
  await page.locator("#investment").waitFor();
  const round = roundForm(northwind.results.valuation.base.input), cash = cashForm(northwind.results.runway.base.input);
  const { investment, exitMetric, exitMultiple, exitNetDebt, valuationDate, exitDate, target } = round;
  await fill(page, { investment, exitMetric, exitMultiple, exitNetDebt, valuationDate, exitDate, target });
  for (const [index, entry] of round.rounds.entries()) { await page.locator("#add-round").click(); await fill(page, { [`round-${index + 1}-date`]: entry.date, [`round-${index + 1}-dilution`]: entry.dilution }); }
  await button(page, "Calculate the valuation").click();
  await page.getByTestId("valuation-results").getByText("USD 5,098,000.00").first().waitFor();
  for (const [index, hire] of cash.hires.entries()) { await page.locator("#add-hire").click(); await fill(page, { [`hire-${index + 1}-date`]: hire.date, [`hire-${index + 1}-cost`]: hire.cost }); }
  await fill(page, Object.fromEntries(Object.entries(cash).filter(([name]) => !["hires", "stalePolicy"].includes(name))));
  await button(page, "Calculate the runway").click();
  await state(page, "G11-S24.reaches").waitFor();
  await fill(page, { customers: "100", price: "2500", churn: "2", leads: "40", conversion: "10", margin: "70", expense: "380000" });
  await button(page, "Calculate the customer plan").click();
  await page.getByTestId("methods").waitFor();
  const { grid } = northwind.results.valuation, extra = grid.roundSchedule[2];
  await fill(page, { "range-1": "4", "range-2": "8", "range-date": extra.date, "range-dilution": "10" });
  for (const multiple of [4, 8]) {
    await button(page, `Run this cell: ${multiple} times, 1 future rounds`).or(button(page, `Run this cell: ${multiple} times, 1 future round`)).click();
    await page.locator(`[data-cell="${multiple}x1"] a`).waitFor();
    const { output: known } = grid.cells.find((cell) => cell.exitMultiplePpm === multiple * 1e6 && cell.roundCount === 1);
    assert.match(await page.locator(`[data-cell="${multiple}x1"]`).innerText(), new RegExp(`^USD ${(Number(known.impliedPreMoneyMinor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`));
  }

  // 5. Another person decides. They replay a result first, without becoming its maker. Two results are approved and one is
  // refused; the owner of the runs cannot decide.
  await give("partner", "Review");
  assert.deepEqual([...(await api.sql`select permissions from domain_project_grants where project_id=${project} and user_id=${ids.partner}`)[0].permissions].sort(), [...PILOT_REVIEWER].sort());
  await page.reload();
  await page.getByTestId("request-review").getByLabel("Synthetic partner").check();
  await page.getByLabel("What should they check?").fill("Check the units, the exit multiple and the cash floor");
  await button(page, "Ask for a review").click();
  await page.locator('[data-review-of="Runway"][data-state="review-pending"]').waitFor();
  const shared = page.url(), reviewer = await person("partner");
  /** Replays the first run the analyst calculated. The reference runs that admitted a version have short ids. */
  const replayed = async (versionId) => {
    const [{ run_id: runId }] = await api.sql`select r.run_id from domain_run_attempts r join domain_run_manifests m on m.id=r.manifest_id
      where r.project_id=${project} and r.parent_attempt_id is null and r.run_id ~ '^[0-9a-f]{64}$' and m.manifest->'body'->>'modelVersionId'=${versionId} order by r.created_at limit 1`;
    await reviewer.page.goto(`${base}/workspace/runs?project=${project}&run=${runId}`);
    await button(reviewer.page, "Replay exactly").click();
    await reviewer.page.getByText("The replay produced exactly the same output bytes.").waitFor();
    return runId;
  };
  const valuationRun = await replayed("vc-valuation-1_0_0");
  for (const [name, press, decided] of [["valuation", "Approve for numbers", "approved"], ["runway", "Approve for numbers", "approved"], ["customer plan", "Reject", "rejected"]]) {
    await reviewer.page.goto(shared);
    await reviewer.page.getByRole("link", { name: `Open the review of the ${name}` }).click();
    if (name === "valuation") { await page.goto(reviewer.page.url()); await page.getByRole("heading", { level: 1 }).waitFor(); assert.equal(await button(page, press).count(), 0, "the person who made the run cannot decide"); }
    await reviewer.page.getByLabel("Your reason").fill(`Decision on the ${name}`);
    await button(reviewer.page, press).click();
    await reviewer.page.locator(`[data-scope="numerical_validation"][data-state="review-${decided}"]`).waitFor();
  }

  // A replay after the decision leaves the approval standing. The reviewer cannot start a run of their own.
  const runwayRun = await replayed("runway-1_0_0"), reviews = `/v1/projects/${project}/evidence-reviews`;
  const states = async (runId) => (await (await api.call("analyst", `${reviews}?kind=valuation_run&id=${runId}`)).json()).states;
  for (const runId of [valuationRun, runwayRun]) assert.equal((await states(runId)).numerical_validation, "approved", runId);
  await reviewer.page.getByText("Reviewers can replay a run, but they cannot start a new one.").waitFor();
  assert.equal(await button(reviewer.page, "Ask the owner to run again").isDisabled(), true);
  const started = await api.call("partner", `/v1/projects/${project}/model-registry/vc-valuation-1_0_0/runs`, { method: "POST", headers: { "Idempotency-Key": "own-run" }, body: "{}" });
  assert.deepEqual([started.status, await started.json()], [403, { error: "permission_denied" }]);

  // 6. Export both approved results, then verify and reproduce each file with the network blocked.
  await page.goto(shared);
  await page.locator('[data-review-of="Customer plan"][data-state="review-rejected"]').waitFor();
  const panels = page.getByTestId("export-panel"), folder = mkdtempSync(join(tmpdir(), "gefi-journey-")), reproduced = [];
  assert.equal(await panels.count(), 2);
  for (const index of [0, 1]) {
    const panel = panels.nth(index);
    await panel.getByRole("button", { name: "Download and check the pack" }).click();
    const saving = page.waitForEvent("download");
    await panel.getByRole("link", { name: /^Save evidence-/ }).click();
    const file = await saving, path = join(folder, file.suggestedFilename());
    await file.saveAs(path);
    const commands = (await panel.getByTestId("offline-commands").innerText()).split("\n").map((line) => line.replace(file.suggestedFilename(), path).split(" ").slice(1));
    const [verified, again] = await Promise.all(commands.map((args) => promisify(execFile)("pnpm", ["--silent", ...args], { cwd: platform, maxBuffer: 1 << 26,
      env: { ...process.env, PATH: `${resolve(process.env.GEFI_PACK_PYTHON, "..")}:${process.env.PATH}`, http_proxy: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9" } })
      .then(({ stdout }) => stdout.trim(), (error) => { throw new Error(`${args.join(" ")}\n${error.stdout}\n${error.stderr}`); })));
    assert.match(verified, /"ok":\s*true|verified/i);
    const { outcome, expectedOutput, observedOutput } = JSON.parse(again);
    assert.deepEqual([outcome, observedOutput], ["identical", expectedOutput]);
    reproduced.push(observedOutput);
  }
  await page.screenshot({ path: `${output}/pack-journey-end.png`, fullPage: true });

  // 7. Who did what is on record, and a person without the role cannot set a project up.
  const audit = Object.fromEntries((await api.sql`select kind, count(*)::int as n from audit_events where subject_id=${project} or subject_id like ${`${project}:%`} or payload->>'projectId'=${project} group by kind`).map((row) => [row.kind, row.n]));
  assert.deepEqual([audit["project.created"], audit["project_grant.granted"], audit["models.version.added"], audit["evidence.admission_bundle.adopted"]], [1, 2, 3, 3]);
  await reviewer.page.goto(`${base}/venture-round-pack?project=${project}&setup=1`);
  await state(reviewer.page, "pack-setup.refused").waitFor();
  const nobody = await person("outsider");
  await nobody.page.goto(proposal);
  await state(nobody.page, "G11-S10.noaccess").waitFor();
  // The shell prints its own "Northwind Analytics (demo)", so only this project's names are looked for.
  for (const name of ["Northwind trial", "Northwind seed"]) assert.equal(await nobody.page.getByText(name).count(), 0);
  console.log(JSON.stringify({ check: "pack-journey", result: "passed", widths: WIDTHS, project, reproduced, audit }));
} finally { await close().catch((error) => { console.error(error); process.exitCode = 1; }); await api.close(); }
