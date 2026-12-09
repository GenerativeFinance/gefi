import { readFileSync } from "node:fs";
import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest } from "@gefi/schemas/domain/manifests";
import { ArtifactIdentity } from "@gefi/schemas/domain/models";
import type { EclReadPorts } from "./ecl-readback.js";

// Reuse the existing authorized result/run/artifact read ports and valuation envelope.
// This model-local consumer neither admits nor activates nor executes a model.
export type PortfolioReadPorts = EclReadPorts;
const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const declarationBytes = readFileSync(new URL("declarations/portfolio-optimiser-1.0.0.json", quant));
const declaration = JSON.parse(declarationBytes.toString("utf8"));
const fail = (code: string): never => { throw new Error(`portfolio_${code}`); };
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const ratio = z.object({ numerator: z.string().regex(/^(?:0|-?[1-9]\d*)$/).max(4096),
  denominator: z.string().regex(/^[1-9]\d*$/).max(4096) }).strict();
type Q = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b);
const q = (n: bigint, d = 1n): Q => { const g = gcd(n, d); return { n: n/g, d: d/g }; };
const add = (a: Q, b: Q) => q(a.n*b.d+b.n*a.d, a.d*b.d);
const neg = (a: Q) => q(-a.n, a.d);
const mul = (a: Q, b: Q) => q(a.n*b.n, a.d*b.d);
const sum = (xs: Q[]) => xs.reduce(add, q(0n));
const eq = (a: Q, b: Q) => a.n*b.d === b.n*a.d;
const less = (a: Q, b: Q) => a.n*b.d < b.n*a.d;
const abs = (a: Q) => q(a.n < 0n ? -a.n : a.n, a.d);
const dec = (s: string): Q => { const [a, b = ""] = s.split("."); return q(BigInt(a+b), 10n**BigInt(b.length)); };
const rat = (v: unknown): Q => { const r = ratio.parse(v); return q(BigInt(r.numerator), BigInt(r.denominator)); };
const asRatio = (a: Q) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const determinant = (a: Q[][]): Q => a.length === 1 ? a[0][0]
  : sum(a[0].map((v, j) => mul(q(j % 2 ? -1n : 1n), mul(v, determinant(a.slice(1).map(row => row.filter((_, k) => j !== k)))))));

// Private, equivalent importer adaptation: partial object constraints require
// type:object; `not(anyOf(required(single field)))` forbids those properties.
// Zod cannot import that spelling of `not`, but supports false property schemas.
// Unknown negation forms refuse conversion; accepted declaration bytes stay fixed.
function typedObjects(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(typedObjects);
  if (!value || typeof value !== "object") return value;
  const raw = value as Record<string, unknown>;
  const node = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== "not").map(([k, v]) => [k, typedObjects(v)]));
  if (raw.not) {
    const forbidden = z.object({ anyOf: z.array(z.object({ required: z.tuple([z.string()]) }).strict()).min(1) }).strict().parse(raw.not);
    node.properties = { ...(node.properties as Record<string, unknown> ?? {}),
      ...Object.fromEntries(forbidden.anyOf.map(item => [item.required[0], false])) };
  }
  return !node.type && (node.properties || node.required) ? { ...node, type: "object" } : node;
}
const declaredInput = z.fromJSONSchema(typedObjects(declaration.inputSchema) as z.core.JSONSchema.JSONSchema);
const declaredOutput = z.fromJSONSchema(typedObjects(declaration.outputSchema) as z.core.JSONSchema.JSONSchema);
const inputProjection = z.object({
  market: z.object({ currency: z.string(), minorDigits: z.number(), period: z.unknown(),
    assetIds: z.array(z.string()).min(1).max(4), covarianceAssetIds: z.array(z.string()),
    expectedReturns: z.array(z.string()), covariance: z.array(z.array(z.string())), ridge: z.string() }).passthrough(),
  capitalMinor: z.string(), objective: z.enum(["minimum_variance", "mean_variance"]), riskAversion: z.string(),
  limits: z.object({ lower: z.array(z.string()), upper: z.array(z.string()),
    groups: z.array(z.object({ id: z.string(), assetIds: z.array(z.string()), maxWeight: z.string() })),
    currentWeights: z.array(z.string()).nullable(), maxTurnover: z.string().nullable() }),
}).passthrough();
const outputProjection = z.object({ computationStatus: z.enum(["optimal", "infeasible"]),
  modelVersion: z.literal("portfolio-optimiser-1.0.0"), configurationSha256: z.string(),
  currency: z.string(), minorDigits: z.number(), period: z.unknown(), regularization: z.string(),
  psdTolerance: z.literal("0"), symmetryTolerance: z.literal("0"),
  objectiveKind: z.enum(["minimum_variance", "mean_variance"]),
  weights: z.array(z.object({ assetId: z.string(), weight: ratio, exposureMinor: ratio })).nullable(),
  objective: ratio.nullable(), variance: ratio.optional(), effectiveVariance: ratio.optional(), expectedReturn: ratio.optional(),
  budgetResidual: ratio.optional(), volatility: z.number().optional(), oneWayTurnover: ratio.nullable().optional(),
  constraintReport: z.array(z.object({ id: z.string(), lhs: ratio, upper: ratio, slack: ratio, binding: z.boolean() })).nullable(),
}).passthrough();

/** Reconcile the accepted exact output without rerunning or normalizing a failed solve. */
export async function reconcilePortfolioOutput(rawInput: unknown, payload: unknown) {
  declaredInput.parse(rawInput); declaredOutput.parse(payload);
  const input = inputProjection.parse(rawInput), out = outputProjection.parse(payload);
  const n = input.market.assetIds.length, m = input.market;
  if (m.expectedReturns.length !== n || m.covariance.length !== n || m.covariance.some(row => row.length !== n)
    || input.limits.lower.length !== n || input.limits.upper.length !== n
    || !same(m.assetIds, m.covarianceAssetIds) || !same(m.assetCurrencies, Array(n).fill(m.currency))
    || !same(m.period, m.covariancePeriod) || typeof m.covarianceAsOfDate !== "string" || typeof m.asOfDate !== "string"
    || m.covarianceAsOfDate > m.asOfDate) fail("market_context");
  const covariance = m.covariance.map(row => row.map(dec));
  if (covariance.some((row, i) => row.some((v, j) => !eq(v, covariance[j][i])))) fail("covariance_asymmetric");
  for (let mask = 1; mask < 2**n; mask++) {
    const indices = Array.from({ length: n }, (_, i) => i).filter(i => (mask & (1 << i)) !== 0);
    if (less(determinant(indices.map(i => indices.map(j => covariance[i][j]))), q(0n))) fail("covariance_not_psd");
  }
  if (out.configurationSha256 !== await bytesDigest(new TextEncoder().encode(canonical(rawInput)))
    || out.currency !== input.market.currency || out.minorDigits !== input.market.minorDigits
    || !same(out.period, input.market.period) || out.regularization !== input.market.ridge
    || out.objectiveKind !== input.objective) fail("configuration_mismatch");
  if (out.computationStatus === "infeasible") {
    // Preserve the producer's exhaustive-solver conclusion; do not claim a new feasibility proof.
    if (out.weights !== null || out.objective !== null || out.constraintReport !== null) fail("infeasible_payload");
    return { output: payload, calculation: "infeasible" as const, weightsAvailable: false,
      explanation: "No feasible portfolio under the supplied constraints; no weights or objective available." };
  }
  const ids = input.market.assetIds;
  const rows = out.weights!;
  if (!same(rows.map(r => r.assetId), ids) || !same(input.market.covarianceAssetIds, ids)) fail("asset_identity");
  const w = rows.map(r => rat(r.weight));
  const budget = sum(w);
  if (!eq(budget, q(1n)) || !eq(rat(out.budgetResidual), q(0n))) fail("budget");
  if (rows.some((r, i) => !eq(rat(r.exposureMinor), mul(q(BigInt(input.capitalMinor)), w[i])))) fail("exposure");
  const original = sum(w.flatMap((wi, i) => w.map((wj, j) => mul(mul(wi, wj), dec(input.market.covariance[i][j])))));
  const effective = add(original, mul(dec(input.market.ridge), sum(w.map(wi => mul(wi, wi)))));
  const expectedReturn = sum(w.map((wi, i) => mul(wi, dec(input.market.expectedReturns[i]))));
  const objective = input.objective === "minimum_variance" ? effective
    : add(mul(mul(dec(input.riskAversion), q(1n, 2n)), effective), neg(expectedReturn));
  if (!eq(rat(out.variance), original) || !eq(rat(out.effectiveVariance), effective)
    || !eq(rat(out.expectedReturn), expectedReturn) || !eq(rat(out.objective), objective)) fail("objective_reconciliation");
  const expected: { id: string; lhs: Q; upper: Q }[] = [];
  for (const side of ["lower", "upper"] as const) w.forEach((wi, i) => expected.push({ id: `${side}:${ids[i]}`,
    lhs: side === "lower" ? neg(wi) : wi, upper: side === "lower" ? neg(dec(input.limits[side][i])) : dec(input.limits[side][i]) }));
  for (const g of input.limits.groups) expected.push({ id: `group:${g.id}`,
    lhs: sum(w.filter((_, i) => g.assetIds.includes(ids[i]))), upper: dec(g.maxWeight) });
  const current = input.limits.currentWeights?.map(dec);
  const turnover = current ? mul(q(1n, 2n), sum(w.map((wi, i) => abs(add(wi, neg(current[i])))))) : null;
  if (turnover === null ? out.oneWayTurnover !== null : !eq(turnover, rat(out.oneWayTurnover))) fail("turnover");
  if (input.limits.maxTurnover !== null) {
    const cap = dec(input.limits.maxTurnover);
    if (!current || less(cap, turnover!)) fail("turnover_bound");
    const currentWeights = current ?? fail("turnover_context");
    for (let mask = 0; mask < 2**ids.length; mask++) {
      const signs = ids.map((_, i) => ((mask >> (ids.length-1-i)) & 1) ? 1n : -1n);
      expected.push({ id: `turnover:${signs.map(s => s === 1n ? "+" : "-").join("")}`,
        lhs: sum(w.map((wi, i) => mul(q(signs[i]), wi))),
        upper: add(mul(q(2n), cap), sum(currentWeights.map((wi, i) => mul(q(signs[i]), wi)))) });
    }
  }
  if (out.constraintReport!.length !== expected.length) fail("constraint_report");
  expected.forEach((r, i) => {
    const actual = out.constraintReport![i], slack = add(r.upper, neg(r.lhs));
    if (actual.id !== r.id || !eq(rat(actual.lhs), r.lhs) || !eq(rat(actual.upper), r.upper)
      || !eq(rat(actual.slack), slack) || less(slack, q(0n)) || actual.binding !== eq(slack, q(0n))) fail("constraint_report");
  });
  const volatility = Math.sqrt(Number(original.n)/Number(original.d));
  if (out.volatility === undefined || Math.abs(out.volatility-volatility) > 1e-15) fail("volatility_tolerance");
  return { output: payload, calculation: "optimal" as const, weightsAvailable: true,
    reconciliation: { budget: asRatio(budget), objective: asRatio(objective), rationalAbsoluteTolerance: "0", volatilityAbsoluteTolerance: "1e-15" } };
}

const selectionSchema = z.object({ scope: Scope, resultId: z.string().min(1), modelVersionId: z.literal("portfolio-optimiser-1_0_0") }).strict();
export type PortfolioSelection = z.infer<typeof selectionSchema>;
export async function readPortfolioResult(ports: PortfolioReadPorts, selection: PortfolioSelection) {
  const selected = selectionSchema.parse(selection);
  const result = ExperimentResult.parse(await ports.getResult(selected.scope, selected.resultId));
  if (result.id !== selected.resultId || !same(result.scope, selected.scope)) fail("result_identity");
  if (!["passed", "blocked"].includes(result.wire.status) || result.states.computation !== result.wire.status) fail("result_state");
  const run = await ports.getRun(selected.scope, result.wire.runId), manifest = await verifyManifest(run.manifest), body = manifest.body;
  const attempt = run.attempts.map(a => Attempt.parse(a)).find(a => a.id === result.attemptId);
  if (!attempt || attempt.runId !== result.wire.runId || attempt.manifestId !== manifest.manifestId
    || attempt.parentAttemptId !== result.parentAttemptId || result.manifestId !== manifest.manifestId
    || !same(body.scope, selected.scope)) fail("lineage");
  if (body.modelDefinitionId !== declaration.modelDefinitionId || body.modelVersionId !== selected.modelVersionId
    || body.engine.sha256 !== declaration.producer.sha256) fail("model_identity");
  if (result.wire.sourceRevision !== body.sourceRevision || result.environmentDigest !== body.environmentDigest
    || result.configurationDigest !== await digest("configuration", body.parameters)
    || !same(result.dataVersions, body.datasets.map(d => d.snapshotId))) fail("provenance");
  const configuration = ArtifactIdentity.parse(body.parameters.configuration);
  if (configuration.sha256 !== await bytesDigest(declarationBytes) || configuration.bytes !== declarationBytes.length
    || configuration.mediaType !== "application/json") fail("declaration_identity");
  const role = result.wire.status === "passed" ? "valuation_result" : "valuation_diagnostic";
  const { receipt: raw, bytes } = await ports.retrieveArtifact(selected.scope, result.id, role), receipt = OutputReceipt.parse(raw);
  if (!same(receipt.scope, selected.scope) || receipt.manifestId !== manifest.manifestId || receipt.attemptId !== result.attemptId
    || receipt.runId !== result.wire.runId || receipt.modelVersionId !== selected.modelVersionId
    || !result.artifacts.some(a => a.role === role && a.receiptId === receipt.id)) fail("receipt_identity");
  if (bytes.length > Math.min(body.ceilings.artifactBytes, 1048576) || receipt.artifact.bytes !== bytes.length
    || receipt.artifact.sha256 !== await bytesDigest(bytes) || receipt.artifact.mediaType !== "application/json") fail("artifact_identity");
  const envelope = z.object({ runId: z.string(), attemptId: z.string(), manifestId: z.string(), modelVersionId: z.string(), output: z.unknown() }).strict()
    .parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (envelope.runId !== receipt.runId || envelope.attemptId !== receipt.attemptId || envelope.manifestId !== manifest.manifestId
    || envelope.modelVersionId !== selected.modelVersionId) fail("artifact_binding");
  const checked = await reconcilePortfolioOutput(body.parameters.input, envelope.output);
  if (!same(await ports.getResult(selected.scope, selected.resultId), result)) fail("result_changed");
  return immutable({ ...checked, resultId: result.id, runId: receipt.runId, attemptId: receipt.attemptId,
    receiptId: receipt.id, artifactSha256: receipt.artifact.sha256, modelVersionId: selected.modelVersionId,
    evidenceState: result.wire.status, availability: "retained_result_only_not_activation" as const });
}
