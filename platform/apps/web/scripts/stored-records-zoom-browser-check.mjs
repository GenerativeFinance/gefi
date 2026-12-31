// #2332: Chromium's own page zoom and the keyboard focus on the round pack, run record and evidence review, with stored
// records from the real owner API and PostgreSQL. zoom-focus-browser-check.mjs opens these pages without any record.
// Each page is opened at 100, 200 and 400 %: reflow, long labels, every Tab stop and the skip link (zoom-focus.mjs), then a
// read that fails: "Try again" by keyboard must lead to the message while it still fails, and to the record once it works.
// Run it as run-record-browser-check.mjs describes. Identity path: fixture bearer tokens, not a login.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { base, output, pressKey } from "./pack-browser.mjs";
import { cashForm, planInput } from "../src/lib/m8/round-pack-inputs.ts";
import { ids, northwind, people, startFromEnvironment } from "./round-pack-fixture.mjs";
import { checkReflow, open, openZoomed, walkFocus, ZOOMS } from "./zoom-focus.mjs";

mkdirSync(output, { recursive: true });
const api = await startFromEnvironment(), failures = [], report = [];
const fail = (zoom, route, check, detail) => failures.push(`${zoom}% ${route} ${check}: ${detail}`);
const at = (path, query) => `${base}${path}?${new URLSearchParams({ project: ids.project, ...query })}`;
/** One review of a run, asked by the analyst; each person in `approvals` then approves it. */
async function review(runId, approvals) {
  const path = `/v1/projects/${ids.project}/evidence-reviews`, send = async (who, where, body) => {
    const answer = await api.call(who, where, { method: "POST", headers: { "Idempotency-Key": `${who}-${runId}` }, body: JSON.stringify(body) });
    assert.ok([200, 201].includes(answer.status), await answer.clone().text());
    return answer.json();
  };
  const made = await send("analyst", path, { subject: { kind: "valuation_run", id: runId }, scope: "numerical_validation", reviewerIds: [ids.partner], reason: "Check the units" });
  for (const who of approvals) await send(who, `${path}/${made.reviewId}/decisions`, { decision: "approve", reason: "The figures follow from the inputs", subjectDigest: made.subjectDigest });
}
try {
  const { input } = northwind.results.valuation.base, cash = northwind.results.runway.base.input;
  const plan = planInput(cashForm(cash), { customers: "100", price: "2500", churn: "2", leads: "40", conversion: "10", margin: "70", expense: "380000" });
  assert.ok(plan.input, JSON.stringify(plan));
  const [valuation, runway, startup] = [await api.run("vc-valuation-1_0_0", input), await api.run("runway-1_0_0", cash), await api.run("startup-1_0_0", plan.input)].map((run) => run.runId);
  const { runId: refused } = await api.run("vc-valuation-1_0_0", { ...input, dilutionRounds: [input.dilutionRounds[0], { ...input.dilutionRounds[1], date: "2033-06-01" }] });
  await review(valuation, ["partner"]);
  await review(runway, []);
  const bundle = (id) => at("/reviews/bundle", { kind: "valuation_run", id });
  const scope = (id) => `[data-scope="numerical_validation"][data-state="review-${id}"]`;
  // `shown` proves that the stored record is on the page before anything is measured.
  const pages = [
    { route: "round pack", who: "analyst", url: at("/venture-round-pack", { model: ids.model, valuation, runway, plan: startup }), shown: ["valuation-results", "runway-results", "methods"].map((id) => `[data-testid="${id}"]`) },
    { route: "run record", who: "analyst", url: at("/workspace/runs", { run: valuation }), shown: ['[data-testid="run-record"]', '[data-testid="evidence-items"]'] },
    { route: "run record, refused by the model", who: "analyst", url: at("/workspace/runs", { run: refused }), shown: ['[data-testid="run-record"]'] },
    { route: "evidence review, not asked", who: "analyst", url: bundle(startup), shown: ['[data-testid="request-review"]'] },
    { route: "evidence review, to decide", who: "partner", url: bundle(runway), shown: [scope("pending"), 'button:text-is("Reject")'] },
    { route: "evidence review, approved", who: "analyst", url: bundle(valuation), shown: [scope("approved")] },
  ];
  // One browser for each zoom, all at once. They only read.
  await Promise.all(ZOOMS.map(async (zoom) => {
    const { context, page, close } = await openZoomed(zoom), errors = [];
    context.setDefaultTimeout(15_000);
    page.on("pageerror", (error) => errors.push(error.message));
    let who = "analyst", down = false;
    await context.route((url) => url.origin === base && (url.pathname.startsWith("/api/control/") || url.pathname === "/api/workspace/access"), (route) =>
      down ? route.fulfill({ status: 503, json: { error: "down" } }) : route.continue({ headers: { ...route.request().headers(), authorization: people[who].authorization } }));
    try {
      for (const { route, url, shown, ...one } of pages) {
        who = one.who;
        const row = { zoom: `${zoom}%`, route };
        const ready = async () => { for (const place of shown) await page.locator(place).first().waitFor(); };
        const reopen = async () => { assert.equal((await open(page, url)).status(), 200); await ready(); };
        const shot = (name) => page.screenshot({ path: `${output}/stored-${name}-${zoom}-${route.replace(/\W+/g, "-")}.png`, fullPage: true });
        await reopen();
        row.cssWidth = await page.evaluate(() => window.innerWidth);
        assert.equal(row.cssWidth, Math.round(1280 * 100 / zoom), `${zoom}%: page zoom applied`);
        await shot("page");
        await walkFocus(page, { zoom, route, row, fail, reopen });
        await reopen();
        await checkReflow(page, { zoom, route, row, fail, shot });

        const again = page.getByRole("button", { name: "Try again", exact: true }).first();
        const focus = () => page.evaluate(() => { const el = document.activeElement, box = el.getBoundingClientRect();
          return { tag: el.tagName, main: !!el.closest("main"), alert: !!el.closest('[role="alert"]'), seen: box.bottom > 0 && box.top < window.innerHeight }; });
        down = true;
        await open(page, url);
        await pressKey(page, again);
        // The focus may stay on a button that never left, or move to the message. It must not be lost.
        const told = await page.waitForFunction(() => document.activeElement?.closest('main [role="alert"]'), null, { timeout: 5000 }).then(() => true, () => false);
        if (!told) fail(zoom, route, "retry-focus", `a second failure leaves the focus on ${JSON.stringify(await focus())}`);
        down = false;
        await pressKey(page, again);
        await ready();
        await page.waitForFunction(() => document.activeElement !== document.body, null, { timeout: 5000 }).catch(() => {});
        const back = await focus();
        if (!back.main || back.tag === "BODY" || !back.seen) fail(zoom, route, "recovery-focus", `after the record returned the focus is on ${JSON.stringify(back)}`);
        row.retry = told && back.main && back.seen;
        report.push(row);
      }
      if (errors.length) fail(zoom, "*", "page-errors", errors.slice(0, 3).join(" | "));
    } finally { await close(); }
  }));
  report.sort((a, b) => parseInt(a.zoom) - parseInt(b.zoom));
  console.table(report);
  console.log(JSON.stringify({ check: "stored-records-zoom", combinations: report.length, focusWalks: report.filter((row) => row.stops > 0).length, failures }, null, 2));
  assert.equal(report.length, pages.length * ZOOMS.length);
  if (failures.length) process.exitCode = 1;
} finally { await api.close(); }
