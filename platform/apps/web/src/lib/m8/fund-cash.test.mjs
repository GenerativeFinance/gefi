import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { canonical, bytesDigest } from "@gefi/schemas/domain/common";
import { checkFundRun, checkFundBytes, fundMoney, fundOutput } from "./fund-cash.ts";

const root = new URL("../../../../../", import.meta.url);
const json = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const directory = "evaluation/results/gfm39-fund-lifecycle/verification/api-financial-observations/";
const request = json(directory + "GF-M39-request.json"), response = json(directory + "GF-M39-response.json");
const example = json("services/quant-engine/declarations/fund-cash-model-1.0.0-example.json");
const artifact = new TextEncoder().encode(canonical({ runId: response.runId, attemptId: response.attempt.id,
  manifestId: response.manifest.manifestId, modelVersionId: response.receipt.modelVersionId, output: example.output }));
const parse = (value = response, input = request.input, model = request.modelId) => checkFundRun(value, "fund151-fixture", input, model, request.modelVersion);

test("actual PostgreSQL receipt binds the complete authored output and all five observations", async () => {
  const run = await parse();
  assert.equal(await bytesDigest(artifact), run.receipt.artifact.sha256);
  assert.equal(run.result.metrics.length, 5);
  const output = await checkFundBytes(artifact, run);
  assert.equal(output.liquidity.maxFundingGapMinor, "0");
  assert.equal(output.returns.gross.tvpi.numerator, "6");
  assert.equal(output.returns.net.tvpi.numerator, "23");
  assert.equal(output.cashFlowTable[0].grossPortfolioNetCashMinor, "-10000");
  assert.equal(output.cashFlowTable[0].lpNetCashMinor, "-10500");
});
test("wrong project, selected plan, input or manifest digest cannot attach a result", async () => {
  await assert.rejects(checkFundRun(response, "another-project", request.input, request.modelId, request.modelVersion));
  await assert.rejects(parse(response, request.input, "e1510000-0000-4000-8000-000000000099"));
  const changed = structuredClone(request.input); changed.minimumLiquidityMinor[0] = "1";
  await assert.rejects(parse(response, changed));
  const forged = structuredClone(response); forged.manifest.body.parameters.modelVersion = 2;
  await assert.rejects(parse(forged));
});
test("changed bytes and another genuine browser run are refused for the selected receipt", async () => {
  const run = await parse(), changed = artifact.slice(); changed[changed.length - 5] ^= 1;
  await assert.rejects(checkFundBytes(changed, run));
  const other = readFileSync(new URL("evaluation/results/gfm39-fund-lifecycle/browser/downloaded-result.json", root));
  await assert.rejects(checkFundBytes(other, run));
  const mismatched = structuredClone(run); mismatched.receipt.artifact.sha256 = await bytesDigest(other); mismatched.receipt.artifact.bytes = other.length;
  await assert.rejects(checkFundBytes(other, mismatched), /different run/);
});
test("a receipt-sized artifact with changed financial assumptions is refused", async () => {
  const run = await parse(), value = JSON.parse(new TextDecoder().decode(artifact));
  value.output.configurationSha256 = "0".repeat(64);
  const bytes = new TextEncoder().encode(canonical(value));
  run.receipt.artifact.sha256 = await bytesDigest(bytes); run.receipt.artifact.bytes = bytes.length;
  await assert.rejects(checkFundBytes(bytes, run), /different financial assumptions/);
});
test("currency presentation keeps signed64 minor units exact", () => {
  assert.equal(fundMoney("-9223372036854775808", "USD", 2), "USD −92233720368547758.08");
  assert.equal(fundMoney("1", "KWD", 3), "KWD 0.001");
  assert.equal(fundMoney("0", "JPY", 0), "JPY 0");
  assert.equal(fundMoney("9223372036854775807", "USD", 6), "USD 9223372036854.775807");
});
test("LP allocation and sampled-call views preserve original commitments and lossless seed scope", () => {
  const report = json("evaluation/results/gfm39-fund-lifecycle/attempt-1/report.json");
  const output = fundOutput.parse(report.seeded.observed);
  assert.equal(output.lpPlan.periods[0].lps[0].lpId, "LP-A");
  assert.equal(output.lpPlan.periods[0].lps[0].unfundedOriginalCommitmentMinor, "89500");
  assert.equal(output.timing.generator.seed, "9007199254740993");
  assert.equal(output.timing.scenarioCount, 4);
  assert.equal(output.timing.feasibleScenarioCount, 4);
  assert.equal(output.timing.callDateDistributions[0].outcomes[0].frequency.numerator, "1");
  assert.equal(output.timing.liquidityDispersion.maxFundingGapMinor.max, "500");
});

test("fund result projection retains the recycling and NAV components and period-end gap dates", () => {
  const report = json("evaluation/results/gfm39-fund-lifecycle/attempt-1/report.json");
  const output = fundOutput.parse(report.seeded.observed);
  const bridge = output.navBridge;
  assert.equal(bridge.date, "2027-01-01");
  assert.equal(
    BigInt(bridge.portfolioNavMinor) + BigInt(bridge.closingFundCashMinor) + BigInt(bridge.otherAssetsMinor)
      - BigInt(bridge.accruedLiabilitiesMinor) - BigInt(bridge.accruedCarryMinor),
    BigInt(bridge.netAssetValueMinor),
  );
  assert.equal(output.liquidity.firstFundingGapDate, null);
  assert.deepEqual(output.cashFlowTable.map(row => row.recyclingReserveMinor), ["0", "0"]);
  assert.deepEqual(output.cashFlowTable.map(row => row.recycledInvestmentMinor), ["0", "0"]);
  assert.deepEqual(output.scenarios.map(scenario => scenario.liquidity.firstFundingGapDate), Array(4).fill("2027-01-01"));
});
