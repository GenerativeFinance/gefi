// #82: reproduce an opened authorized cash run against the real owner API on PostgreSQL.
// Identity: fixture bearer tokens injected per request (no provisioned login). This check grants the owner
// replay:read and replay:run in its own database; the shared fixture is unchanged.
// 1. Create an empty database; 2. start the web app (GEFI_MODE=demo reaches the API at 127.0.0.1:8787);
// 3. GEFI_CASH_API_PORT=8787 pnpm --dir platform/apps/api exec tsx platform/apps/web/scripts/cash-replay-browser-check.mjs
//    with GEFI_CASH_DATABASE_URL, GEFI_CASH_PYTHON (absolute) and WEB_TEST_URL.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { cashInput, ids, startAuthorizedCashApi, tokens } from "./authorized-cash-fixture.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-cash-replay";
mkdirSync(output, { recursive: true });
const platform = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const fromDb = createRequire(resolve(platform, "packages/db/package.json"));
const { default: postgres } = await import(pathToFileURL(fromDb.resolve("postgres")).href);

const api = await startAuthorizedCashApi({ databaseUrl: process.env.GEFI_CASH_DATABASE_URL, python: process.env.GEFI_CASH_PYTHON });
const sql = postgres(process.env.GEFI_CASH_DATABASE_URL, { onnotice: () => {} });
await sql`update domain_project_grants set permissions = permissions || ARRAY['replay:read','replay:run']
  where project_id = ${ids.project} and user_id = ${ids.owner}`;
const call = async (who, path, init = {}) => api.app.request(path, { ...init,
  headers: { authorization: tokens[who][0], "content-type": "application/json", ...(init.headers ?? {}) } });
const replayCount = async (runId) => Number((await sql`select count(*)::int as n from domain_cash_replays where original_run_id = ${runId}`)[0].n);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const evidence = [];
try {
  for (const width of [1440, 390]) {
    const created = await call("owner", "/v1/financial/cash-runs", { method: "POST", headers: { "Idempotency-Key": `replay-${width}` },
      body: JSON.stringify(cashInput) });
    assert.equal(created.status, 200, await created.clone().text());
    const run = await created.json();
    const receiptSha = run.receipt.artifact.sha256;
    const journey = [];

    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    let actor = "owner";
    let dropNextReplayResponse = false;
    await page.route(base + "/api/control/**", async (route) => {
      const headers = { ...route.request().headers(), authorization: tokens[actor][0] };
      if (dropNextReplayResponse && route.request().method() === "POST" && /\/replays$/.test(route.request().url())) {
        dropNextReplayResponse = false;
        await route.fetch({ headers }); // The owner receives and executes the request…
        return route.abort("connectionreset"); // …but the browser never sees the answer.
      }
      return route.continue({ headers });
    });
    const region = () => page.getByRole("region", { name: "Authorized cash result review" });
    await page.goto(base + "/reviews/cash");
    await region().getByLabel("Authorized project").selectOption(ids.project);
    await region().getByLabel("Returned model version").selectOption(ids.versionId);
    await region().getByRole("status").filter({ hasText: "Exact cash available" }).waitFor();
    const open = region().getByRole("button", { name: new RegExp(`^Open run ${run.runId}`) });
    await open.focus();
    await page.keyboard.press("Enter");
    await region().getByTestId("receipt-sha").filter({ hasText: receiptSha }).waitFor();
    const panel = page.getByTestId("replay-panel");
    await panel.waitFor();
    const press = async (name) => {
      const button = panel.getByRole("button", { name, exact: true });
      await button.focus();
      await page.keyboard.press("Enter");
    };
    const settled = async (testid) => {
      await page.waitForFunction((id) => document.activeElement?.getAttribute("data-testid") === id, testid, { timeout: 60_000 });
      return panel.getByTestId(testid);
    };

    // 1. Stored evidence: retrieval only, digest equals the receipt this page verified.
    await press("Read stored evidence");
    const historical = await settled("replay-historical");
    assert.match(await historical.innerText(), /Stored evidence matches this result · retrieval only, nothing executed/);
    assert.equal(await historical.getByTestId("historical-digest").textContent(), receiptSha);
    assert.equal(await replayCount(run.runId), 0);
    journey.push("read stored evidence: retrieval only, digest equals receipt, 0 replays recorded");

    // 2. Exact replay. The UI's verdict must agree with the owner's stored receipt.
    await press("Replay exactly");
    let result = await settled("replay-result");
    const exactOutcome = await result.getAttribute("data-outcome");
    const replays = await (await sql`select id, result from domain_cash_replays where original_run_id = ${run.runId}`);
    assert.equal(replays.length, 1);
    const stored = replays[0].result;
    const expected = stored.status === "passed" && stored.outputMatch && stored.outputDigest === receiptSha ? "reproduced"
      : stored.status === "blocked" ? "blocked" : stored.reason === "output_digest_mismatch" ? "not_reproduced" : "failed";
    assert.equal(exactOutcome, expected, `UI ${exactOutcome} vs owner ${stored.status}/${stored.reason}`);
    if (expected === "reproduced") assert.equal(await result.getByTestId("replay-output-digest").textContent(), receiptSha);
    journey.push(`exact replay: owner ${stored.status} (${stored.reason}) → UI "${exactOutcome}"`);

    // 3. Approximate re-run: a new attempt, explicitly not a reproduction claim.
    await press("Re-run with the current engine");
    await page.waitForFunction(() => document.querySelector('[data-testid="replay-result"]')?.getAttribute("data-outcome") !== null);
    result = await settled("replay-result");
    const rerunOutcome = await result.getAttribute("data-outcome");
    assert.ok(["rerun_recorded", "blocked", "failed"].includes(rerunOutcome), rerunOutcome);
    assert.doesNotMatch(await result.innerText(), /Reproduced/);
    assert.equal(await replayCount(run.runId), 2);
    journey.push(`approximate re-run: UI "${rerunOutcome}", no reproduction claim; 2 replays recorded`);

    // 4. Lost response: the owner executed, the browser saw a network error. Retrying reuses the key: no new replay.
    dropNextReplayResponse = true;
    await press("Replay exactly");
    result = await settled("replay-result");
    assert.equal(await result.getAttribute("data-outcome"), "error");
    assert.match(await result.innerText(), /No answer from the owner/);
    assert.equal(await replayCount(run.runId), 3);
    await press("Retry the same request");
    await page.waitForFunction(() => document.querySelector('[data-testid="replay-result"]')?.getAttribute("data-outcome") !== "error", null, { timeout: 60_000 });
    result = await settled("replay-result");
    assert.equal(await result.getAttribute("data-outcome"), exactOutcome);
    assert.equal(await replayCount(run.runId), 3, "retry with the same key must not create a second replay");
    journey.push("lost response → 'No answer from the owner'; retry with same key returned the existing replay; still 3 recorded");

    // 5. A member without replay permissions: refused, nothing executed, no retry offered.
    actor = "readOnly";
    await press("Replay exactly");
    result = await settled("replay-result");
    assert.equal(await result.getAttribute("data-outcome"), "error");
    assert.match(await result.innerText(), /not permitted[\s\S]*Nothing was executed/);
    assert.equal(await panel.getByRole("button", { name: "Retry the same request" }).count(), 0);
    await press("Read stored evidence");
    const refused = await settled("replay-historical");
    assert.match(await refused.innerText(), /not permitted/);
    assert.equal(await replayCount(run.runId), 3);
    journey.push("read-only member: replay and stored evidence refused (403); nothing executed; no retry offered");
    actor = "owner";

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `page scrolls sideways by ${overflow}px at ${width}`);
    await panel.screenshot({ path: `${output}/replay-panel-${width}.png` });
    evidence.push({ width, runId: run.runId, receiptSha, journey });
    await context.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ identity: "fixture bearer tokens (no provisioned login)", evidence }, null, 2));
  console.log(JSON.stringify({ ok: true, evidence: evidence.map((e) => ({ width: e.width, journey: e.journey })) }, null, 2));
} finally {
  await browser.close();
  await sql.end();
  await api.close();
}
