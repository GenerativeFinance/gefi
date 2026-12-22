import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { bytesDigest, canonical } from "@gefi/schemas/domain/common";
import { valuationOptionsFromEnvironment } from "../src/valuation-producer.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const target = process.argv[2] ? resolve(process.argv[2]) : join(root, "evaluation/results/gfm39-fund-lifecycle/bounds");
mkdirSync(target, { recursive: true });
const producer = (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_FUND_PYTHON }))?.get("fund-cash-model-1_0_0");
if (!producer) throw new Error("TEST_FUND_PYTHON_required");
const results = [];
for (const [periods, lps, draws] of [[120, 16, 12], [46, 43, 32], [20, 100, 32]]) {
  const c = JSON.parse(readFileSync(join(root, "services/quant-engine/declarations/fund-cash-model-1.0.0-example.json"), "utf8")).input;
  const date = (i: number) => new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10);
  c.plan.periods = Array.from({ length: periods }, (_, i) => ({ startDate: date(i), endExclusive: date(i + 1), ordinaryCallMinor: "1000",
    recallCallMinor: "0", expensesMinor: "1", portfolioDistributionsMinor: "0", lpDistributionsMinor: "0", recallableLpDistributionsMinor: "0", retainedForRecyclingMinor: "0" }));
  c.plan.investmentPeriodEndExclusive = c.plan.recyclingEndExclusive = c.valuation.date = date(periods);
  c.plan.lps = Array.from({ length: lps }, (_, i) => ({ id: `LP-${String(i).padStart(3, "0")}`, commitmentMinor: "1000000", callFulfillmentPpm: 1000000 }));
  c.investmentDetails = Array.from({ length: periods }, (_, i) => ({ id: `purchase-${i}`, companyId: `company-${i}`, kind: "initial", periodIndex: i, amountMinor: "500", recycledMinor: "0" }));
  c.feeTerms.amountsMinor = Array(periods).fill("1"); c.postingDates = Array.from({ length: periods }, (_, i) => date(i));
  c.minimumLiquidityMinor = Array(periods).fill("0"); c.valuation.portfolioNavMinor = "100000";
  c.mode = "seeded_timing"; c.timing = { seed: "9223372036854775807", scenarioCount: draws, investmentDelays: [{ delayPeriods: 0, weight: "1" }], distributionDelays: [{ delayPeriods: 0, weight: "1" }], quantiles: ["0.5", "1"] };
  const startedAt = new Date().toISOString(), before = performance.now();
  const outcome = await producer.produce(c);
  const wallMilliseconds = performance.now() - before;
  if (!("output" in outcome)) throw new Error(JSON.stringify({ periods, lps, draws, wallMilliseconds, outcome }));
  const output = outcome.output as { cashFlowTable: unknown[]; scenarios: unknown[]; liquidity: { endingCashMinor: string } };
  if (output.cashFlowTable.length !== periods || output.scenarios.length !== draws || output.liquidity.endingCashMinor !== String(498 * periods)) throw new Error("fund_bound_reference_mismatch");
  const input = Buffer.from(canonical(c)), bytes = Buffer.from(canonical(output));
  writeFileSync(join(target, `${periods}-${lps}-${draws}-input.json`), input, { flag: "wx" });
  results.push({ periods, lps, draws, startedAt, completedAt: new Date().toISOString(), wallMilliseconds,
    inputBytes: input.length, inputSha256: await bytesDigest(input), outputBytes: bytes.length, outputSha256: await bytesDigest(bytes), endingCashMinor: output.liquidity.endingCashMinor,
    underFiveSecondProxyDeadline: wallMilliseconds < 5000, underDeclaredOutputLimit: bytes.length <= 3500000 });
}
writeFileSync(join(target, "measurements.json"), JSON.stringify({ sourceRevision: producer.sourceRevision,
  command: process.argv, node: process.version, platform: process.platform, arch: process.arch,
  adapterSources: Object.fromEntries(await Promise.all(["src/valuation-producer.ts", "src/fund-cash-contract.ts"].map(async path => [path, await bytesDigest(readFileSync(new URL("../" + path, import.meta.url)))]))),
  runtimeEnvironmentDigest: producer.environmentDigest, enforcement: "Existing10s_subprocess_deadline_4MiB_stdout_and3.5MB_model_output_no_OS_CPU_RSS_isolation", results }, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify(results));
