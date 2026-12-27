import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BacktestInput, call, comparedKeys, describe, money, openStudy, Preview, range, reasonText, sampleInput, samplePath, stateText } from "./project-backtests.ts";

const fixture = JSON.parse(readFileSync(new URL("../../../../../packages/db/tests/fixtures/backtest-inputs.json", import.meta.url), "utf8"));
const signal = new AbortController().signal;
const answering = (status, body) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

test("money is exact and rounds half away from zero", () => {
  for (const [given, shown] of [["569.529019333333", "569.53 USD"], ["-210.454445", "−210.45 USD"], ["1.005", "1.01 USD"], ["-1.005", "−1.01 USD"], ["1/3", "0.33 USD"], ["-7201547/375000", "−19.20 USD"],
    ["-0.001", "0.00 USD"], ["100569.5", "100,569.50 USD"], ["123456789012345678901.235", "123,456,789,012,345,678,901.24 USD"], ["0", "0.00 USD"]]) assert.equal(money(given, "USD"), shown);
  assert.equal(range({ lower: -5.19, upper: -1.945, level: 0.95 }, "USD"), "−5.19 to −1.95 USD (95%)");
  assert.equal(range(null, "USD"), "Not enough data for an interval");
});

test("the sample feeds are the ones the API is tested with, and are marked synthetic", () => {
  for (const kind of ["steady", "delayed"]) {
    const input = sampleInput(kind), saved = fixture[`${kind}-momentum`];
    assert.deepEqual(input, { ...saved, feed: { ...saved.feed, vintage: "2027-05-05" } });
    assert.ok(BacktestInput.safeParse(input).success);
  }
  assert.equal(samplePath("steady").at(-1).date, "2027-05-04");
  assert.equal(BacktestInput.safeParse({ ...sampleInput("steady"), code: "import os" }).success, false);
});

test("refusals keep their reason, and other failures say nothing about what exists", async () => {
  const asked = (status, body) => call("p1", "", Preview, signal, undefined, answering(status, body));
  assert.deepEqual(await asked(400, { error: "input_refused", detail: { code: "COSTS_REQUIRED" } }), { kind: "refused", code: "COSTS_REQUIRED", text: reasonText("COSTS_REQUIRED") });
  assert.equal((await asked(409, { error: "version_conflict", detail: { headVersion: 3 } })).code, "version_conflict");
  assert.match((await asked(400, { error: "input_refused", detail: { code: "FIELD_INVALID", field: "plan.costs.feeBps" } })).text, /Check “Fee”/);
  assert.match(reasonText("FIELD_INVALID", "bars.AAA.3.mid"), /bars\.AAA\.3\.mid/);
  assert.match((await asked(429, { error: "backtest_busy" })).text, /Try again/);
  assert.match((await asked(429, { error: "too_many_requests" })).text, /Wait a minute/);
  assert.match(reasonText("SOMETHING_NEW"), /SOMETHING_NEW/);
  for (const [status, body, kind] of [[401, {}, "signed_out"], [403, {}, "denied"], [404, { error: "not_found" }, "not_found"], [503, { error: "backtests_unavailable" }, "unavailable"], [502, "<html>", "unavailable"], [200, { decisions: 1 }, "malformed"], [200, "text", "malformed"]])
    assert.deepEqual(await asked(status, body), { kind });
  assert.deepEqual(await call("p1", "", Preview, signal, undefined, async () => { throw new TypeError("offline"); }), { kind: "unavailable" });
});

test("a run sends its key and nothing else, and names are escaped in the address", async () => {
  let seen;
  await call("a/b", "/studies/s/versions/1/runs", Preview, signal, { body: {}, key: "bt-1" }, async (url, init) => { seen = { url, init }; return new Response("{}"); });
  assert.equal(seen.url, "/api/control/v1/projects/a%2Fb/backtests/studies/s/versions/1/runs");
  assert.deepEqual([seen.init.method, seen.init.body, seen.init.headers["Idempotency-Key"]], ["POST", "{}", "bt-1"]);
});

test("two strategies that differ only in short selling read differently", () => {
  const { strategy } = sampleInput("steady");
  assert.notEqual(describe(strategy), describe({ ...strategy, shortAllowed: false }));
});

test("compared runs come from the address once each, at most eight", () => {
  assert.deepEqual(comparedKeys("a,b,a,../c,,d"), ["a", "b", "d"]);
  assert.equal(comparedKeys("a,b,c,d,e,f,g,h,i").length, 8);
  assert.deepEqual(comparedKeys(null), []);
  assert.equal(stateText("no_eligible_price"), "Excluded: no later price to fill at");
  assert.equal(typeof openStudy, "function");
});
