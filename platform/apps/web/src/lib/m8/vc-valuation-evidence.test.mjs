import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import evidence from "./vc-valuation-evidence.json" with { type: "json" };

const PLATFORM = new URL("../../../../../", import.meta.url);
const read = path => readFileSync(new URL(path, PLATFORM));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

test("the workspace projection preserves the exact GF-M32 evidence and each frozen valuation state", () => {
  const declaration = read("services/quant-engine/declarations/vc-valuation-1.0.0.json");
  const archived = read("services/quant-engine/tests/reference_studies/vc-valuation-2026-12-04-observed.json");
  const protocol = read("evaluation/gfm_protocols/GF-M32.json");
  const producer = JSON.parse(declaration).producer;
  assert.deepEqual(evidence.sources, {
    declarationSha256: hash(declaration), observedSha256: hash(archived), protocolSha256: hash(protocol),
  });
  assert.equal(evidence.version, producer.version);
  assert.equal(evidence.registryVersion, producer.modelVersionId);
  const cases = JSON.parse(archived).cases;
  assert.deepEqual(Object.keys(evidence.cases), cases.map(item => item.id));
  for (const { id, input, observed } of cases) {
    const displayed = evidence.cases[id];
    assert.deepEqual([evidence.currency, evidence.minorDigits], [input.currency, input.minorDigits]);
    assert.deepEqual(displayed.target, input.target);
    for (const field of ["investmentMinor", "exitMetricMinor", "exitNetDebtMinor", "valuationDate", "exitDate"]) {
      assert.equal(displayed[field], input[field], id);
    }
    assert.deepEqual(displayed.rounds.map(({ date, dilutionPpm }) => ({ date, dilutionPpm })), input.dilutionRounds);
    assert.deepEqual(displayed.rounds.map(round => round.retention),
      observed.dilutionPath?.map(round => round.retention) ?? input.dilutionRounds.map(() => null), id);
    assert.equal(displayed.status, observed.computationStatus ?? "rejected");
    assert.equal(displayed.feasibility, observed.feasibility ?? null);
    assert.equal(displayed.reason, observed.reason ?? observed.errorCode ?? null);
    assert.equal(displayed.preMoneyMinor, observed.impliedPreMoneyMinor ?? null);
    assert.equal(displayed.postMoneyMinor, observed.impliedPostMoneyMinor ?? null);
    assert.deepEqual(displayed.currentOwnership, observed.requiredCurrentOwnership ?? null);
    assert.deepEqual(displayed.exitOwnership, observed.requiredExitOwnership ?? null);
  }
});

test("the registered replay retains exact signed minor units, distinct holding targets and feasible range endpoints", () => {
  assert.equal(evidence.experimentStatus, "passed");
  assert.equal(evidence.executions, 15);
  assert.equal(evidence.checks, 24);
  assert.equal(evidence.cases["annual-rate-target"].holdingDays, 1825);
  assert.deepEqual(evidence.cases["annual-rate-target"].targetMoic, { numerator: "7776", denominator: "3125" });
  assert.deepEqual(evidence.ranges, {
    exitMultiple: { impliedPreMoneyMinor: ["380", "620"], impliedPostMoneyMinor: ["480", "720"] },
    roundCount: { impliedPreMoneyMinor: ["440", "900"], impliedPostMoneyMinor: ["540", "1000"] },
    moicHoldingPeriod: { impliedPreMoneyMinor: ["500"], impliedPostMoneyMinor: ["600"] },
    annualHoldingPeriod: { impliedPreMoneyMinor: ["1574", "3372"], impliedPostMoneyMinor: ["1674", "3472"] },
  });
});
