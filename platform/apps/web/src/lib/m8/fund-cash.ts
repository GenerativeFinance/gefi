import { z } from "zod";
import { bytesDigest, canonical, Scope, Digest, Id, Status, Revision } from "@gefi/schemas/domain/common";
import { RunManifest, Attempt, OutputReceipt, verifyManifest } from "@gefi/schemas/domain/manifests";

// A browser projection of the existing shared result, not a new admission
// contract. Avoid importing its server-side reference repository into the UI.
const wireView = z.object({ schemaVersion: z.literal("gefi.contracts.v1"), runId: Id, status: Status, sourceRevision: Revision, reason: z.string().optional() }).passthrough();
const resultView = z.object({ wire: wireView, scope: Scope, attemptId: Id.nullable(), manifestId: Digest, environmentDigest: Digest,
  metrics: z.array(z.object({ id: Id, value: z.number().finite().nullable(), unit: z.string() }).passthrough()),
  artifacts: z.array(z.object({ role: Id, receiptId: Id })) }).passthrough();

const money = z.string().regex(/^(0|-?[1-9][0-9]{0,18})$/);
const multiple = z.object({ status: z.enum(["finite", "undefined", "unavailable"]),
  numerator: z.string().nullable(), denominator: z.string().nullable(), reason: z.string().optional() });
const performance = z.object({ basis: z.string(), paidInMinor: money, distributedMinor: money, residualValueMinor: money,
  dpi: multiple, rvpi: multiple, tvpi: multiple, moic: multiple,
  irr: z.object({ status: z.string(), annualRate: z.number().finite().nullable(), reason: z.string().optional() }) });
const liquidity = z.object({ planStatus: z.enum(["funded_plan", "unfunded_plan"]), maxFundingGapMinor: money,
  minClosingCashMinor: money, endingCashMinor: money, firstFundingGapDate: z.string().nullable(), measurement: z.string() });
export const fundColumns = ["grossPortfolioNetCashMinor", "lpNetCashMinor", "paidCallsMinor", "investmentsMinor", "feesMinor", "expensesMinor", "portfolioDistributionsMinor", "lpDistributionsMinor",
  "closingCashMinor", "recycledInvestmentMinor", "recyclingReserveMinor", "requiredCashMinor", "fundingGapMinor", "unfundedOriginalCommitmentMinor"] as const;
const columns = Object.fromEntries(fundColumns.map(k => [k, money])) as Record<typeof fundColumns[number], typeof money>;
const row = z.object({ periodIndex: z.number().int(), startDate: z.string(), endExclusive: z.string(), postingDate: z.string(), ...columns });
export const fundOutput = z.object({ model: z.literal("GF-M39"), modelVersion: z.literal("fund-cash-model-1.0.0"), configurationSha256: z.string(),
  currency: z.string(), minorDigits: z.number().int().min(0).max(6), cashFlowTable: z.array(row).min(1), liquidity,
  returns: z.object({ gross: performance, net: performance }),
  lpPlan: z.object({ periods: z.array(z.object({ startDate: z.string(), lps: z.array(z.object({ lpId: z.string(),
    ordinaryCallMinor: money, recallCallMinor: money, actualContributionMinor: money, distributionMinor: money,
    unfundedOriginalCommitmentMinor: money, uncalledOriginalCommitmentMinor: money, unpaidCallsMinor: money, recallableUncalledMinor: money })) })) }),
  navBridge: z.object({ date: z.string(), portfolioNavMinor: money, closingFundCashMinor: money, otherAssetsMinor: money,
    accruedLiabilitiesMinor: money, accruedCarryMinor: money, netAssetValueMinor: money, status: z.string() }),
  timing: z.object({ generator: z.object({ seed: z.string() }), scenarioCount: z.number().int(), feasibleScenarioCount: z.number().int(), infeasibleScenarioCount: z.number().int(),
    callDateDistributions: z.array(z.object({ plannedCallDate: z.string(), outcomes: z.array(z.object({ callDate: z.string(), count: z.number().int(), feasibleCount: z.number().int(), frequency: z.object({ numerator: z.string(), denominator: z.string() }) })) })),
    liquidityDispersion: z.discriminatedUnion("status", [z.object({ status: z.literal("computed"), maxFundingGapMinor: z.object({ min: money, max: money }) }),
      z.object({ status: z.literal("unavailable_no_feasible_scenarios") })]) }).nullable(),
  scenarios: z.array(z.object({ scenarioIndex: z.number().int(), status: z.string(), errorCode: z.string().nullable(),
    liquidity: liquidity.nullable(), returns: z.object({ status: z.string(), reason: z.string() }) })),
  forecastError: z.object({ status: z.string(), reason: z.string() }), limitations: z.array(z.string()) });
export const fundRun = z.object({ runId: z.string(), manifest: RunManifest, attempt: Attempt, result: resultView,
  receipt: OutputReceipt.nullable(), artifact: z.object({ uri: z.string(), id: z.string(), sha256: z.string(), bytes: z.number() }).nullable() });
export type FundRun = z.infer<typeof fundRun>;
export type FundOutput = z.infer<typeof fundOutput>;

export async function checkFundRun(value: unknown, projectId: string, input: Record<string, unknown>, modelId: string, modelVersion: number): Promise<FundRun> {
  const r = fundRun.parse(value), m = r.manifest, receipt = r.receipt;
  await verifyManifest(m);
  if (m.body.scope.projectId !== projectId || m.body.modelVersionId !== "fund-cash-model-1_0_0" ||
    canonical(m.body.parameters.input) !== canonical(input) || m.body.parameters.modelId !== modelId || m.body.parameters.modelVersion !== modelVersion || r.runId !== r.attempt.runId ||
    r.attempt.manifestId !== m.manifestId || r.result.attemptId !== r.attempt.id || r.result.manifestId !== m.manifestId ||
    r.result.wire.runId !== r.runId || r.result.environmentDigest !== m.body.environmentDigest ||
    r.result.wire.sourceRevision !== m.body.sourceRevision || canonical(r.result.scope) !== canonical(m.body.scope)) throw new Error("Result identity could not be verified.");
  if (receipt && (receipt.runId !== r.runId || receipt.attemptId !== r.attempt.id || receipt.manifestId !== m.manifestId ||
    receipt.modelVersionId !== m.body.modelVersionId || canonical(receipt.scope) !== canonical(m.body.scope) ||
    !r.result.artifacts.some(a => a.receiptId === receipt.id) || !r.artifact || receipt.artifact.id !== r.artifact.id ||
    receipt.artifact.sha256 !== r.artifact.sha256 || receipt.artifact.bytes !== r.artifact.bytes ||
    r.artifact.uri !== `/v1/projects/${projectId}/receipts/${receipt.id}/artifact`)) throw new Error("Receipt identity could not be verified.");
  return r;
}
export async function checkFundBytes(bytes: Uint8Array, run: FundRun) {
  if (!run.receipt || bytes.length !== run.receipt.artifact.bytes || await bytesDigest(bytes) !== run.receipt.artifact.sha256)
    throw new Error("The downloaded bytes do not match this result's receipt.");
  const artifact = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (artifact.runId !== run.runId || artifact.attemptId !== run.attempt.id || artifact.manifestId !== run.manifest.manifestId ||
    artifact.modelVersionId !== run.manifest.body.modelVersionId) throw new Error("The artifact belongs to a different run.");
  const output = fundOutput.parse(artifact.output);
  const plan = run.manifest.body.parameters.input as { plan: { currency: string; minorDigits: number } };
  if (output.currency !== plan.plan.currency || output.minorDigits !== plan.plan.minorDigits ||
    output.configurationSha256 !== await bytesDigest(new TextEncoder().encode(canonical(run.manifest.body.parameters.input))))
    throw new Error("The result uses different financial assumptions.");
  return output;
}
export function fundMoney(value: string, currency: string, digits: number) {
  const n = BigInt(value), absolute = (n < 0n ? -n : n).toString().padStart(digits + 1, "0");
  return `${currency} ${n < 0n ? "−" : ""}${digits ? absolute.slice(0, -digits) + "." + absolute.slice(-digits) : absolute}`;
}
export function fundMultiple(m: FundOutput["returns"]["gross"]["tvpi"]) {
  return m.status === "finite" ? `${m.numerator}/${m.denominator}×` : `${m.status}: ${m.reason?.replaceAll("_", " ")}`;
}
