// #1522: /workspace/jobs in a real browser: reopen after a lost answer, stop, stopped, finished first, revoked access.
// The owner API's answers are synthetic. WEB_TEST_URL=http://127.0.0.1:3000 node scripts/project-jobs-browser-check.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const at = "2026-12-25T10:00:00.000Z";
const history = (...stages) => stages.map((stage, n) => ({ stage, at: `2026-12-25T10:0${n}:00.000Z`, reason: null, attempt: n ? 1 : 0 }));
const job = (change = {}) => ({ jobId: "northwind-gf-m38", projectId: "northwind", runId: "northwind-run-1", manifestId: "a".repeat(64), status: "running", stage: "evaluating",
  revision: 2, capacityHeld: true, attempt: 1, maxAttempts: 2, submittedAt: at, updatedAt: at, result: { status: "none" }, canCancel: true,
  history: history("queued", "preparing", "evaluating"), ...change });
const stopping = job({ status: "stopping", stage: "cancel_requested", canCancel: false, history: history("queued", "preparing", "evaluating", "cancel_requested") });
const stopped = job({ status: "canceled", stage: "canceled", canCancel: false, capacityHeld: false, history: history("queued", "preparing", "evaluating", "cancel_requested", "canceled") });
const completed = job({ status: "completed", stage: "completed", canCancel: false, capacityHeld: false, result: { status: "accepted", receiptId: "receipt-1" }, history: history("queued", "preparing", "evaluating", "publishing", "completed") });

// #2312: what was measured, by attempt. Synthetic, with attempts and events out of order.
const measured = (attempt, sequence, change = {}) => ({ execution: { project_id: "northwind", job_id: "northwind-gf-m38", attempt_id: `try-${attempt}`, worker_subject: `secret-worker-${attempt}`, fence: attempt },
  observationSequence: sequence, event: "worker_ready", earlyRejection: null, nativeOperationWallSeconds: null, observedProcessPeakRssBytes: null, wait4ResidentLifetimePeakRssBytes: null, recordedAt: at, ...change });
const attempt = (n, observations = [], peak = null, processes = {}) => ({ attemptId: `try-${n}`, attempt: n, workerSubject: `secret-worker-${n}`, fence: n, reservedAt: at, observations,
  summary: { processes, peakObservedRssBytes: peak, perAttemptCpuSeconds: null, costMicros: null, gpuUsage: null } });
const measurements = (...attempts) => ({ jobId: "northwind-gf-m38", authority: "evidence_only_no_acceptance_or_executionStopped_authority", attempts });
const retried = measurements(attempt(2), attempt(1, [measured(1, 5, { event: "supervisor_shutdown" }), measured(1, 0), measured(1, 2, { event: "native_operation_observed", nativeOperationWallSeconds: 1.25, observedProcessPeakRssBytes: 13_107_200 })],
  13_107_200, { "7788:key": { residentLifetimeUserCpuSeconds: 2.5, residentLifetimeSystemCpuSeconds: null } }));

// The stored result of a finished job: one short file and one that is too long to show whole.
const small = '{"cost":"1200.10","note":"synthetic"}', large = JSON.stringify({ rows: Array.from({ length: 900 }, (_, n) => `row-${n}`) });
const file = (body, digest = createHash("sha256").update(body).digest("hex")) => ({ body, contentType: "application/json", headers: { "x-content-sha256": digest } });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const evidence = [];
try {
  for (const [width, zoom] of [[1440, 1], [1024, 1], [390, 1], [320, 1], [1280, 2]]) {
    // 200% zoom gives the page half the CSS width.
    const context = await browser.newContext({ viewport: { width: width / zoom, height: 900 }, deviceScaleFactor: zoom });
    const page = await context.newPage(), errors = [], posts = [];
    page.on("pageerror", error => errors.push(error.message));
    const state = { now: job(), cancel: route => route.fulfill({ json: stopping }), status: 200 };
    await context.route("**/api/control/v1/projects/northwind/jobs**", route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() === "POST") { posts.push(path); return state.cancel(route); }
      if (state.status !== 200) return route.fulfill({ status: state.status, json: { error: "not_found" } });
      return route.fulfill({ json: path.endsWith("/jobs") ? { total: 1, jobs: [state.now] } : state.now });
    });
    await context.route("**/api/control/v1/projects/northwind/name", route => route.fulfill({ json: { projectId: "northwind", name: "Northwind plan" } }));
    const fits = async step => {
      const [content, view] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(content <= view, `${step} at ${width}/${zoom}: ${content} > ${view}`);
    };
    const press = async name => { await page.getByRole("button", { name }).focus(); await page.keyboard.press("Enter"); };
    const focused = () => page.evaluate(() => document.activeElement?.textContent);

    await page.goto(`${base}/workspace/jobs?project=northwind`);
    await page.getByText("1 job in Northwind plan · northwind", { exact: true }).waitFor();
    await page.getByRole("link", { name: "northwind-gf-m38" }).focus();
    await page.keyboard.press("Enter");
    await page.getByText("A worker holds this job.").waitFor();
    await fits("running");

    // Asking first, and back out with the keyboard.
    await press("Stop this job");
    assert.equal(await focused(), "Yes, stop it");
    await press("Keep it running");
    await page.waitForFunction(() => document.activeElement?.textContent === "Stop this job");
    assert.equal(posts.length, 0);

    // The answer is lost, but the stop arrived. One request only, and the record decides what is shown.
    state.cancel = route => { state.now = stopping; return route.abort(); };
    await press("Stop this job");
    await press("Yes, stop it");
    await page.getByText("The answer to your request was lost, so the job was read again. The stop was requested.").waitFor();
    assert.match(await focused(), /stop was requested/);
    assert.equal(posts.length, 1);
    await page.getByText("The worker is not confirmed as stopped yet.").waitFor();
    await page.getByText("Reserved until the worker is confirmed as stopped").waitFor();
    assert.equal(await page.getByRole("button", { name: "Stop this job" }).count(), 0);
    await fits("stopping");
    state.now = stopped; // The page follows the record by itself.
    await page.getByText("The job was cancelled and no result was accepted.").waitFor({ timeout: 8_000 });

    // Another session finds the same job; it completed before the stop.
    const second = await context.newPage();
    second.on("pageerror", error => errors.push(error.message));
    state.now = job();
    state.cancel = route => { state.now = completed; return route.fulfill({ json: completed }); };
    await second.goto(`${base}/workspace/jobs?project=northwind&job=northwind-gf-m38`);
    await second.getByRole("link", { name: "All jobs in Northwind plan · northwind" }).waitFor();
    await second.getByRole("button", { name: "Stop this job" }).click();
    await second.getByRole("button", { name: "Yes, stop it" }).click();
    await second.getByText("The job had already completed, so nothing was cancelled.").waitFor();
    await second.getByText("Accepted, receipt receipt-1").waitFor();

    // Access ends: the next read shows nothing of the job.
    state.status = 404;
    await second.reload();
    await second.getByRole("alert").filter({ hasText: "no longer have access" }).waitFor();
    assert.equal(await second.getByText("receipt-1").count(), 0);
    await second.goto(`${base}/workspace/jobs?project=northwind&project=other`);
    await second.getByText("The project or job in this address is not valid.").waitFor();

    // The result: nothing is asked for before it is opened, it is shown and saved as stored, and closing it drops it.
    const fourth = await context.newPage(), reads = [];
    fourth.on("pageerror", error => errors.push(error.message));
    let stored = file(small);
    await context.route("**/api/control/v1/projects/northwind/jobs/*/result", route => { reads.push(route.request().method()); return route.fulfill(stored); });
    state.status = 200; state.now = job();
    await fourth.goto(`${base}/workspace/jobs?project=northwind&job=northwind-gf-m38`);
    await fourth.getByText("A worker holds this job.").waitFor();
    assert.equal(await fourth.getByRole("region", { name: "Result", exact: true }).count(), 0, "a running job has no result to open");
    state.now = completed;
    await fourth.reload();
    const result = fourth.getByRole("region", { name: "Result", exact: true }), shown = fourth.getByRole("region", { name: "Result as stored" });
    const press4 = async name => { await result.getByRole("button", { name }).focus(); await fourth.keyboard.press("Enter"); };
    await result.waitFor(); await fourth.waitForTimeout(300);
    assert.deepEqual(reads, []);
    await press4("Show the result");
    await shown.waitFor();
    assert.equal(await shown.textContent(), small);
    const [download] = await Promise.all([fourth.waitForEvent("download"), press4("Save the result file")]);
    assert.deepEqual([download.suggestedFilename(), readFileSync(await download.path(), "utf8")], ["northwind-gf-m38-result.json", small]);
    await press4("Hide the result");
    assert.equal(await fourth.getByText("1200.10").count(), 0);
    stored = file(large);
    await press4("Show the result");
    await fourth.getByText("only its start is shown").waitFor();
    assert.equal(await shown.textContent(), large.slice(0, 4_000));
    const [across, room] = await fourth.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(across <= room, `result at ${width}/${zoom}: ${across} > ${room}`);
    if (process.env.WEB_TEST_EVIDENCE) await fourth.screenshot({ path: `${process.env.WEB_TEST_EVIDENCE}/job-result-${width}-${zoom}.png`, fullPage: true });
    await press4("Hide the result");
    for (const [answer, says] of [[file(small, "0".repeat(64)), "does not match its checksum"], [{ status: 404, json: { error: "not_found" } }, "no longer have access"], [{ status: 503, json: { error: "x" } }, "did not answer"]]) {
      stored = answer;
      await press4("Show the result");
      await result.getByRole("alert").filter({ hasText: says }).waitFor();
      assert.equal(await shown.count(), 0);
      if (answer.status === 503) { stored = file(small); await press4("Try again"); await shown.waitFor(); }
      await press4("Hide the result");
    }
    assert.deepEqual([...new Set(reads)], ["GET"]);
    state.now = { ...completed, result: { status: "withheld" } }; // Without permission to read runs there is nothing to open.
    await fourth.reload();
    await fourth.getByText("You need permission to read runs to see it.").waitFor();
    assert.equal(await result.count(), 0);
    await fourth.close();

    // Measurements: nothing is asked for before the section is opened, and closing it drops them.
    const third = await context.newPage(), asked = [], sent = posts.length;
    third.on("pageerror", error => errors.push(error.message));
    let reply = route => route.fulfill({ json: retried });
    await context.route("**/api/control/v1/projects/*/jobs/*/observations", route => { asked.push(route.request().method()); return reply(route); });
    state.status = 200; state.now = completed;
    const region = third.getByRole("region", { name: "Measurements" }), press3 = async name => { await third.getByRole("button", { name }).focus(); await third.keyboard.press("Enter"); };
    const show = () => press3("Show measurements by attempt"), hide = () => press3("Hide measurements");
    await third.goto(`${base}/workspace/jobs?project=northwind&job=northwind-gf-m38`);
    await region.waitFor(); await third.waitForTimeout(300);
    assert.deepEqual(asked, []);
    await show();
    await region.getByRole("heading", { name: "Attempt 2" }).waitFor();
    assert.equal(await region.getByRole("button", { name: "Hide measurements" }).getAttribute("aria-expanded"), "true");
    const text = await region.innerText(), order = ["Attempt 1", "Worker ready", "Calculation observed, took 1.25 s", "Worker shutdown observed", "12.5 MiB (13,107,200 bytes)", "User 2.5 s, system Not available", "Attempt 2", "Nothing was recorded for this attempt."].map(part => text.indexOf(part));
    assert.ok(order.every((place, n) => place > (order[n - 1] ?? -1)), `${order}`);
    for (const name of ["CPU of this attempt", "GPU", "Cost"]) assert.match(text, new RegExp(`${name}\\s+Not available`));
    assert.doesNotMatch(text, /secret-worker|try-|7788|\$0|accepted, receipt/);
    await third.getByText("Accepted, receipt receipt-1").waitFor(); // The job's own status is unchanged.
    const [content, view] = await third.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(content <= view, `measurements at ${width}/${zoom}: ${content} > ${view}`);
    if (process.env.WEB_TEST_EVIDENCE) await third.screenshot({ path: `${process.env.WEB_TEST_EVIDENCE}/job-measurements-${width}-${zoom}.png`, fullPage: true });
    await hide();
    assert.equal(await region.getByText("Attempt 1").count(), 0);
    // Refusals, and an answer about another job, show no figures.
    const other = measurements(attempt(1, [{ ...measured(1, 0), execution: { ...measured(1, 0).execution, job_id: "another-job" } }]));
    for (const [answer, says] of [[{ status: 403 }, "This session may not do that."], [{ status: 404 }, "no longer have access"], [{ status: 503 }, "did not answer"], [{ json: other }, "could not be checked"]]) {
      reply = route => route.fulfill(answer.json ? answer : { ...answer, json: { error: "x" } });
      await show();
      await region.getByRole("alert").filter({ hasText: says }).waitFor();
      assert.equal(await region.getByText("Attempt 1").count(), 0);
      if (answer.status === 503) { reply = route => route.fulfill({ json: retried }); await press3("Try again"); await region.getByRole("heading", { name: "Attempt 1" }).waitFor(); }
      await hide();
    }
    // Access ends while the figures are shown.
    reply = route => route.fulfill({ json: retried });
    await show(); await region.getByRole("heading", { name: "Attempt 1" }).waitFor();
    reply = route => route.fulfill({ status: 404, json: { error: "not_found" } });
    await press3("Read measurements again"); await region.getByRole("alert").waitFor();
    assert.equal(await region.getByText("MiB").count(), 0);
    await hide();
    // An answer that is still on its way when the project changes never arrives on the page.
    let late; reply = route => { late = route; };
    await show(); while (!late) await third.waitForTimeout(20);
    await context.route("**/api/control/v1/projects/southwind/jobs", route => route.fulfill({ json: { total: 0, jobs: [] } }));
    const dropped = third.waitForEvent("requestfailed");
    await third.evaluate(() => { window.history.pushState(null, "", "/workspace/jobs?project=southwind"); });
    await third.getByText("This project has no jobs.").waitFor(); await dropped;
    await late.fulfill({ json: retried }).catch(() => {});
    await third.waitForTimeout(100);
    assert.equal(await third.getByText("Attempt 1").count(), 0);
    assert.deepEqual([new Set(asked), posts.length], [new Set(["GET"]), sent]);

    assert.deepEqual(errors, []);
    if (process.env.WEB_TEST_EVIDENCE) await page.screenshot({ path: `${process.env.WEB_TEST_EVIDENCE}/project-jobs-${width}-${zoom}.png`, fullPage: true });
    evidence.push({ width, zoom, posts: posts.length });
    await context.close();
  }
  console.log(JSON.stringify(evidence));
} finally { await browser.close(); }
