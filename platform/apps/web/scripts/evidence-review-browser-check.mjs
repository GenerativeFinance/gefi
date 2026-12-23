// #1295: request, decide, export and reproduce one GF-M32 result on the built web app, against the real owner API and
// PostgreSQL. Run it as run-record-browser-check.mjs describes. Identity path: fixture bearer tokens, not a login.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { base, checkLayout, focusedText, openBrowser, output, pressKey, WIDTHS } from "./pack-browser.mjs";
import { ids, northwind, people, startFromEnvironment } from "./round-pack-fixture.mjs";

const platform = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const api = await startFromEnvironment();
const { person, close } = await openBrowser();
const href = (run) => `${base}/reviews/bundle?project=${ids.project}&kind=valuation_run&id=${run}`;
const scopeState = async (page, id) => page.locator(`[data-scope="numerical_validation"][data-state="review-${id}"]`).waitFor();
const exported = (page, id) => page.locator(`[data-testid="export-result"][data-state="${id}"]`).waitFor();
const reviews = async () => (await api.sql`select count(*)::int as n from domain_evidence_reviews`)[0].n;
async function ask(page, names, reason) {
  const form = page.getByTestId("request-review");
  await form.waitFor();
  for (const name of names) await form.getByLabel(`Synthetic ${name}`).check();
  await form.getByLabel("What should they check?").fill(reason);
  await pressKey(page, form.getByRole("button", { name: "Ask for a review" }));
}
async function decide(page, button, reason) {
  await page.getByLabel("Your reason").fill(reason);
  await pressKey(page, page.getByRole("button", { name: button }));
}
try {
  const input = northwind.results.valuation.base.input;
  const { runId } = await api.run("vc-valuation-1_0_0", input);
  const analyst = await person("analyst"), partner = await person("partner"), second = await person("second"), reader = await person("reader");

  // Nothing requested: export is blocked, and a member without evidence:write sees no form.
  await reader.page.goto(href(runId));
  await scopeState(reader.page, "none");
  assert.equal(await reader.page.getByTestId("request-review").count(), 0);
  assert.ok(await reader.page.getByRole("button", { name: "Download and check the pack" }).isDisabled());

  // The analyst asks. They are not in the list, because they made the run. A lost answer is sent again under the same key.
  await analyst.page.goto(href(runId));
  await analyst.page.getByTestId("request-review").waitFor();
  assert.match(await focusedText(analyst.page), new RegExp(runId));
  assert.equal(await analyst.page.getByTestId("request-review").getByLabel("Synthetic analyst").count(), 0);
  await analyst.page.getByRole("button", { name: "Ask for a review" }).click();
  await analyst.page.locator('[data-state="request-incomplete"]').waitFor();
  let lose = true;
  analyst.intercept = async (route, request) => {
    if (!lose || request.method() !== "POST") return false;
    lose = false;
    await route.fetch({ headers: { ...request.headers(), authorization: people.analyst.authorization } });
    await route.abort("connectionreset");
    return true;
  };
  await ask(analyst.page, ["partner", "second"], "Check the exit multiple and the dilution path");
  await analyst.page.locator('[data-state="request-unconfirmed"]').waitFor();
  await pressKey(analyst.page, analyst.page.getByRole("button", { name: "Ask for a review" }));
  await scopeState(analyst.page, "pending");
  assert.equal(await reviews(), 1);
  const keys = analyst.seen.filter((request) => request.method === "POST").map((request) => request.key);
  assert.equal(new Set(keys).size, 1);
  assert.equal(await analyst.page.getByLabel("Your reason").count(), 0);

  // Both must approve. The first approval leaves the export blocked; the second opens it.
  await partner.page.goto(href(runId));
  await partner.page.getByRole("button", { name: "Reject" }).click();
  await partner.page.locator('[data-state="decision-incomplete"]').waitFor();
  await decide(partner.page, "Approve for numbers", "The figures follow from the inputs");
  await partner.page.locator('[data-state="decision-recorded"]').waitFor();
  await scopeState(partner.page, "pending");
  assert.ok(await partner.page.getByRole("button", { name: "Download and check the pack" }).isDisabled());
  await second.page.goto(href(runId));
  await decide(second.page, "Approve for numbers", "Recalculated by hand");
  await scopeState(second.page, "approved");
  assert.equal(await second.page.getByLabel("Your reason").count(), 0);

  // Export: a changed byte offers nothing; the true archive is saved, verified and reproduced with no service.
  const { page } = analyst;
  await page.goto(href(runId));
  await scopeState(page, "approved");
  let headers;
  analyst.intercept = async (route, request) => {
    if (!request.url().includes("/evidence-exports/")) return false;
    const answer = await route.fetch({ headers: { ...request.headers(), authorization: people.analyst.authorization } });
    const bytes = Buffer.from(await answer.body());
    bytes[700] ^= 1;
    await route.fulfill({ response: answer, body: bytes });
    return true;
  };
  const download = page.getByRole("button", { name: "Download and check the pack" });
  await pressKey(page, download);
  await exported(page, "export-digest_mismatch");
  assert.equal(await page.getByRole("link", { name: /^Save evidence-/ }).count(), 0);
  analyst.intercept = null;
  page.on("response", (response) => { if (response.url().includes("/evidence-exports/")) headers = response.headers(); });
  await pressKey(page, download);
  await exported(page, "export-ready");
  const saving = page.waitForEvent("download");
  await page.getByRole("link", { name: /^Save evidence-/ }).click();
  const file = await saving, folder = mkdtempSync(join(tmpdir(), "gefi-pack-")), path = join(folder, file.suggestedFilename());
  await file.saveAs(path);
  assert.ok(readFileSync(path).length > 0);
  const commands = (await page.getByTestId("offline-commands").innerText()).split("\n").map((line) => line.replace(file.suggestedFilename(), path).split(" ").slice(1));
  const offline = await Promise.all(commands.map((args) => promisify(execFile)("pnpm", ["--silent", ...args], { cwd: platform, maxBuffer: 1 << 26,
    env: { ...process.env, PATH: `${resolve(process.env.GEFI_PACK_PYTHON, "..")}:${process.env.PATH}`, http_proxy: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9" } })
    .then(({ stdout }) => stdout.trim(), (error) => { throw new Error(`${args.join(" ")}\n${error.stdout}\n${error.stderr}`); })));
  assert.match(offline[0], /"ok":\s*true|verified/i);
  assert.match(offline[1], /identical/);

  for (const width of WIDTHS) {
    const narrow = await person("partner", width);
    await narrow.page.goto(href(runId));
    await scopeState(narrow.page, "approved");
    await pressKey(narrow.page, narrow.page.getByRole("button", { name: "Download and check the pack" }));
    await exported(narrow.page, "export-ready");
    await narrow.page.getByText("Show the contents list").click();
    await checkLayout(narrow.page, `review ${width}`);
    await narrow.page.screenshot({ path: `${output}/evidence-review-${width}.png`, fullPage: true });
    await narrow.context.close();
  }

  // A reviewer who loses the grant no longer counts: the state goes back and the export closes.
  await api.setRevoked("second", true);
  await page.reload();
  await scopeState(page, "pending");
  assert.ok(await page.getByText("This approval no longer counts").isVisible());
  await api.setRevoked("second", false);

  // A second run: the evidence changes while the reviewer is reading, so the decision is refused and nothing is approved.
  const other = (await api.run("vc-valuation-1_0_0", { ...input, exitMultiplePpm: 6_000_000 })).runId;
  await page.goto(href(other));
  await ask(page, ["partner"], "Check the lower multiple");
  await scopeState(page, "pending");
  await partner.page.goto(href(other));
  await partner.page.getByLabel("Your reason").waitFor();
  // As a fault would, behind the API: only a changed stored record moves the reviewed digest. A replay does not.
  const [{ id: resultId, result }] = await api.sql`select id, result::text as result from domain_experiment_results where run_id=${other}`;
  const write = (text) => api.sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update domain_experiment_results set result=${text}::text::jsonb where id=${resultId}`;
  });
  await write(JSON.stringify({ ...JSON.parse(result), limitations: ["Changed after the request."] }));
  await decide(partner.page, "Approve for numbers", "Looks right");
  await partner.page.locator('[data-testid="decision-result"][data-state="refused-stale"]').waitFor();
  await partner.page.reload();
  await scopeState(partner.page, "stale");
  assert.ok(await partner.page.getByRole("button", { name: "Download and check the pack" }).isDisabled());
  assert.equal((await api.sql`select count(*)::int as n from domain_evidence_review_decisions`)[0].n, 2);
  await write(result);

  // A rejection is final for that evidence.
  await partner.page.reload();
  await decide(partner.page, "Reject", "The multiple has no source");
  await scopeState(partner.page, "rejected");

  // No grant, unknown run, bad link and an ended session show no evidence.
  const outsider = await person("outsider");
  for (const [who, link, text] of [[outsider, href(runId), "no_current_access"], [reader, href("00000000-0000-4000-8000-000000000000"), "not_found"], [reader, `${base}/reviews/bundle?project=${ids.project}`, "invalid"]]) {
    await who.page.goto(link);
    await who.page.getByRole("heading", { level: 2 }).first().waitFor();
    assert.equal(await who.page.getByTestId("bundle-review").count(), 0, text);
  }
  console.log(JSON.stringify({ check: "evidence-review", result: "passed", runId, widths: WIDTHS, identity: "fixture bearer tokens", exportHeaders:
    Object.fromEntries(Object.entries(headers).filter(([name]) => name.startsWith("x-content") || name === "content-type" || name === "cache-control")),
    verify: offline[0].slice(0, 400), reproduce: offline[1].slice(0, 600) }, null, 1));
} finally {
  await api.close();
  await close();
}
