// #1292: the run record page on the built web app, against the real owner API and PostgreSQL (round-pack-fixture.mjs).
// 1. Create an empty database. 2. Start the built app with the API at 127.0.0.1:8787. 3. Run this file with tsx from apps/api
// and the GEFI_PACK_* variables of round-pack-fixture.mjs plus WEB_TEST_URL.
import assert from "node:assert/strict";
import { base, checkLayout, focusedText, openBrowser, output, pressKey, WIDTHS } from "./pack-browser.mjs";
import { ids, northwind, startFromEnvironment } from "./round-pack-fixture.mjs";

const api = await startFromEnvironment();
const { person, close } = await openBrowser();
const href = (run, extra = "") => `${base}/workspace/runs?project=${ids.project}&run=${run}${extra}`;
const state = (page, id) => page.locator(`[data-state="${id}"]`).first();
try {
  const input = northwind.results.valuation.base.input;
  const passed = await api.run("vc-valuation-1_0_0", input);
  const refusedInput = { ...input, dilutionRounds: [input.dilutionRounds[0], { ...input.dilutionRounds[1], date: "2033-06-01" }] };
  const failed = await api.run("vc-valuation-1_0_0", refusedInput);
  assert.deepEqual([passed.result.wire.status, failed.result.wire.status], ["passed", "failed"]);

  for (const width of WIDTHS) {
    const analyst = await person("analyst", width), { page } = analyst;
    // Success path: heading focus, twelve items, GET requests only, verified bytes.
    await page.goto(href(passed.runId));
    await state(page, "G11-S10.partial").waitFor();
    assert.match(await focusedText(page), new RegExp(passed.runId));
    assert.equal(await page.locator('[data-testid="evidence-items"] dt').count(), 12);
    assert.match(await page.locator("#item-8").innerText(), /Not recorded for this run\. No run kind records redacted logs yet\./);
    // The model's own warnings are shown before anyone relies on the figures; an unread list is never worded as "none".
    await page.getByRole("heading", { name: "Warnings kept with this run", level: 2 }).waitFor();
    await page.getByTestId("receipt-warnings").getByText(/^(The model reported no warnings\.|This model does not report warnings in its output\.)/).waitFor();
    if (width === WIDTHS[0]) {
      await page.route("**/warnings", (route) => route.fulfill({ status: 503, json: { error: "unavailable" } }));
      await page.reload();
      await page.getByText(/The stored warnings could not be read, so this run may have some\./).waitFor();
      await page.unroute("**/warnings");
      await pressKey(page, page.getByRole("button", { name: "Read warnings again" }));
      await page.getByTestId("receipt-warnings").getByText(/^(The model reported no warnings\.|This model does not report warnings in its output\.)/).waitFor();
    }
    await pressKey(page, page.getByRole("button", { name: "Read stored evidence", exact: true }));
    await state(page, "G11-S14.match").waitFor();
    assert.ok((await page.getByTestId("read-result").innerText()).includes(passed.receipt.artifact.sha256));
    assert.deepEqual([...new Set(analyst.seen.map((request) => request.method))], ["GET"]);
    await checkLayout(page, `record ${width}`);
    await page.screenshot({ path: `${output}/run-record-${width}.png`, fullPage: true });

    // Unavailable, then recovered by keyboard.
    analyst.intercept = async (route, request) => /\/runs\/[^/]+$/.test(new URL(request.url()).pathname) && (await route.fulfill({ status: 503, json: { error: "down" } }), true);
    await page.reload();
    await state(page, "G11-S10.unavailable").waitFor();
    assert.equal(await page.getByTestId("run-record").count(), 0);
    analyst.intercept = null;
    await pressKey(page, page.getByRole("button", { name: "Try again" }));
    await state(page, "G11-S10.partial").waitFor();

    // One changed byte: the output is withheld.
    analyst.intercept = async (route, request) => {
      if (!request.url().endsWith("/artifact")) return false;
      const answer = await route.fetch({ headers: { ...request.headers(), authorization: "Bearer gho_packanalyst" } });
      const bytes = Buffer.from(await answer.body());
      bytes[bytes.length - 3] ^= 1;
      await route.fulfill({ response: answer, body: bytes });
      return true;
    };
    await page.getByRole("button", { name: "Read stored evidence", exact: true }).click();
    await state(page, "G11-S14.mismatch").waitFor();
    assert.equal(await page.getByRole("link", { name: "Save the stored output" }).count(), 0);
    await page.context().close();
  }

  // The page shows the twelve items for both kinds of run, each with a value or the reason that it has none (#1292).
  const cash = await api.run("runway-1_0_0", northwind.results.runway.base.input), shown = [];
  for (const [model, version, run] of [["GF-M32", "vc-valuation-1_0_0", passed], ["GF-M38", "runway-1_0_0", cash]]) for (const width of [1440, 390]) {
    const { page } = await person("analyst", width);
    await page.goto(href(run.runId));
    await state(page, "G11-S10.partial").waitFor();
    const items = page.locator('[data-testid="evidence-items"]'), names = await items.locator("dt").allInnerTexts(), values = await items.locator("dd").allInnerTexts();
    assert.deepEqual([names.length, values.length], [12, 12], model);
    for (const [index, value] of values.entries()) {
      assert.ok(value.trim(), `${model} ${names[index]}: empty`);
      if (value.includes("Not recorded for this run")) assert.match(value, /Not recorded for this run\. \S/, `${model} ${names[index]}: no reason`);
    }
    const text = await page.getByTestId("run-record").textContent(); // The ids stand in closed "Show record ids" parts.
    for (const part of [version, run.receipt.manifestId, run.receipt.id]) assert.ok(text.includes(part), `${model}: ${part} is not shown`);
    await page.getByRole("button", { name: "Read stored evidence", exact: true }).click();
    await state(page, "G11-S14.match").waitFor();
    assert.ok((await page.getByTestId("read-result").innerText()).includes(run.receipt.artifact.sha256), model);
    if (width === 1440) shown.push({ model, run: run.runId, manifest: run.receipt.manifestId, receipt: run.receipt.id,
      bundle: /Bundle digest\s*([0-9a-f]{64})/.exec(text)?.[1], recorded: values.filter((value) => !value.includes("Not recorded for this run")).length });
    if (width === 1440) {
      await page.getByRole("button", { name: "Read stored evidence", exact: true }).click();
      await state(page, "G11-S14.match").waitFor();
      assert.ok((await page.getByTestId("read-result").innerText()).includes(run.receipt.artifact.sha256), `${model}: the stored bytes are not the receipt's`);
    }
    await page.context().close();
  }
  assert.ok(shown.every((run) => run.bundle), "a bundle digest is not shown");

  // A run that failed keeps its reason and says that no output exists.
  const analyst = await person("analyst"), { page } = analyst;
  await page.goto(href(failed.runId));
  await state(page, "G11-S10.failed").waitFor();
  assert.ok(await page.getByText("No output is stored for this run.").isVisible());

  // #2313: the attempt opens its experiment's stored results from the service, and nothing stays when access ends.
  await page.goto(href(passed.runId));
  await pressKey(page, page.getByRole("link", { name: "Experiment history of attempt" }));
  const history = page.getByTestId("experiment-history");
  await history.getByText("This is the only stored result of this experiment in this project.").waitFor();
  assert.ok((await page.getByTestId("opened-result").innerText()).includes(passed.receipt.manifestId));
  await api.setGrant("analyst", api.grants.analyst.filter((permission) => permission !== "evidence:read"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByText("Not found or not shared with you.").waitFor();
  assert.equal(await history.count(), 0);
  await api.setGrant("analyst", api.grants.analyst);

  // Run again: a lost answer is retried under the same key and creates one run; the next press is a new request.
  await page.goto(href(passed.runId));
  const again = page.getByRole("button", { name: "Ask the owner to run again", exact: true });
  await again.waitFor();
  const count = async () => (await api.sql`select count(*)::int as n from domain_run_attempts where project_id=${ids.project}`)[0].n;
  const before = await count();
  let lose = true;
  analyst.intercept = async (route, request) => {
    if (!lose || request.method() !== "POST") return false;
    lose = false;
    await route.fetch({ headers: { ...request.headers(), authorization: "Bearer gho_packanalyst" } });
    await route.abort("connectionreset");
    return true;
  };
  await again.click();
  await state(page, "G11-S14.unconfirmed").waitFor();
  await again.click();
  await state(page, "G11-S14.repeated").waitFor();
  assert.match(await page.getByTestId("again-result").innerText(), /Stored result for a repeated request/);
  assert.equal(await count(), before + 1);
  await again.click();
  await state(page, "G11-S14.rerun").waitFor();
  assert.equal(await count(), before + 2);
  const posts = analyst.seen.filter((request) => request.method === "POST");
  assert.equal(posts[0].key, posts[1].key);
  assert.notEqual(posts[1].key, posts[2].key);

  // Compare the two: neither has a baseline, and the attempt differs but the model does not.
  await page.getByRole("link", { name: "Compare the two runs" }).click();
  await state(page, "G11-S16.diff").waitFor();
  const cell = async (name) => page.locator("tr", { has: page.getByRole("rowheader", { name }) }).locator("td").innerText();
  assert.equal(await cell("9. Baseline and benchmark"), "Not recorded in either");
  assert.equal(await cell("1. Model and version"), "Same");
  await page.screenshot({ path: `${output}/run-compare-1440.png`, fullPage: true });

  // Exact replay: a new attempt of the same run whose bytes match.
  await page.goto(href(passed.runId));
  await page.getByRole("button", { name: "Replay exactly" }).click();
  await state(page, "G11-S14.replay").waitFor();
  assert.match(await page.getByTestId("again-result").innerText(), /exactly the same output bytes/);
  await page.getByRole("button", { name: "Reload the record" }).click();
  await page.getByText("output bytes equal the original").waitFor();

  // A reader may not run; nothing is sent. Losing access while the record is open clears it on the next read.
  const reader = await person("reader");
  await reader.page.goto(href(passed.runId));
  await reader.page.getByText("You need permission to run models in this project.").waitFor();
  assert.ok(await reader.page.getByRole("button", { name: "Ask the owner to run again", exact: true }).isDisabled());
  await api.setRevoked("reader", true);
  await reader.page.reload();
  await state(reader.page, "G11-S10.noaccess").waitFor();
  assert.ok(!(await reader.page.locator("main").innerText()).includes(passed.receipt.artifact.sha256));

  // Links that name nothing, another person's view, and an ended session.
  await page.goto(href("0".repeat(64)));
  await state(page, "G11-S10.notfound").waitFor();
  await page.goto(`${base}/workspace/runs?project=${ids.project}&run=..%2Fruns`);
  await state(page, "G11-S10.invalid").waitFor();
  await page.goto(`${base}/workspace/runs`);
  await state(page, "G11-S10.invalid").waitFor();
  const outsider = await person("outsider");
  await outsider.page.goto(href(passed.runId));
  await state(outsider.page, "G11-S10.noaccess").waitFor();
  const signedOut = await person(null);
  await signedOut.page.goto(href(passed.runId));
  await state(signedOut.page, "G11-S10.signin").waitFor();
  console.log(JSON.stringify({ check: "run-record", result: "passed", widths: WIDTHS, runs: shown }));
} finally {
  await api.close();
  await close();
}
