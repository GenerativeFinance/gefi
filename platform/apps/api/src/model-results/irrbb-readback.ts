import { readFileSync } from "node:fs";
import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";
import { ArtifactIdentity } from "@gefi/schemas/domain/models";

// GF-M82 (#194): reads one retained, authorized irrbb-1_0_0 valuation result
// (the executeValuation manifest, receipt and artifact envelope). It binds the
// bytes to the reviewed declaration and producer and to the manifest's curve,
// shocks and treatment. It reconciles EVE, NII and the repricing gap exactly and
// returns them as separate measures: none is added to or derived from another.
const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const declarationBytes = readFileSync(new URL("declarations/irrbb-1.0.0.json", quant));
const declaration = JSON.parse(declarationBytes.toString("utf8"));
export const IRRBB_ARTIFACT_ROLE = "valuation_result";
const envelopeSchema = z.object({ runId: z.string(), attemptId: z.string(), manifestId: z.string(),
  modelVersionId: z.string(), output: z.unknown() }).strict();
const outputSchema = z.fromJSONSchema(declaration.outputSchema);

const int = z.number().int();
const money = z.string().regex(/^(?:0|-?[1-9][0-9]{0,18})$/);
const ratio = z.object({ numerator: z.string().regex(/^(?:0|-?[1-9][0-9]*)$/), denominator: z.string().regex(/^[1-9][0-9]*$/) }).strict();
const inputProjection = z.object({
  requestedAssurance: z.literal("none"), currency: z.string(), minorDigits: int, niiHorizonPeriods: int,
  balanceSheetTreatment: z.enum(["run_off", "constant_balance_sheet"]), baseCurvePpm: z.array(int).min(1),
  floorPpm: int.nullable(), gapBucketsPeriods: z.array(int),
  shocks: z.array(z.object({ id: z.string(), kind: z.enum(["parallel", "tenor"]), bps: z.union([int, z.array(int)]) }).strict()),
  instruments: z.array(z.object({ id: z.string() }).passthrough()).min(1),
}).passthrough();
const shockResult = z.object({ shockId: z.string(), shockedCurvePpm: z.array(int), eveMinor: money, deltaEveMinor: money,
  niiMinor: money, deltaNiiMinor: money, eve: ratio, nii: ratio,
  instruments: z.array(z.object({ id: z.string(), presentValue: ratio, horizonInterest: ratio }).strict()),
  principalReconciliationResidualMinor: z.literal("0") }).strict();
const sensitivity = z.object({ shockId: z.string(), deltaEveBehaviouralMinor: money, deltaEveContractualMinor: money,
  deltaNiiBehaviouralMinor: money, deltaNiiContractualMinor: money }).strict();
const gapRow = z.object({ upToPeriod: int.nullable(), assetsMinor: money, liabilitiesMinor: money, gapMinor: money,
  cumulativeGapMinor: money }).strict();
const outputProjection = z.object({
  model: z.literal("GF-M82"), modelVersion: z.literal("irrbb-1.0.0"), configurationSha256: z.string(),
  computationStatus: z.literal("computed"), currency: z.string(), minorDigits: int,
  measures: z.object({ eve: z.string(), nii: z.string() }).strict(),
  balanceSheetTreatment: z.object({ eve: z.literal("run_off"), nii: z.enum(["run_off", "constant_balance_sheet"]) }).strict(),
  results: z.array(shockResult).min(1), behaviouralSensitivity: z.array(sensitivity).min(1), repricingGap: z.array(gapRow).min(2),
  supervisoryOutlierTest: z.literal("not_evaluated"), behaviouralAssumptions: z.literal("supplied_not_estimated"),
}).passthrough();
const selectionSchema = z.object({ scope: Scope, resultId: z.string().min(1), modelVersionId: z.literal("irrbb-1_0_0") }).strict();
export type IrrbbSelection = z.infer<typeof selectionSchema>;

/** Server-composed read ports bound to the existing authorized evidence.get,
 * runs.run and evidence.retrieveArtifact. They enforce CURRENT access on every
 * call and never come from HTTP input. This reader grants, admits and activates nothing.
 */
export type IrrbbReadPorts = {
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, runId: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveArtifact(scope: ProjectScope, resultId: string, role: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const fail = (code: string): never => { throw new Error(`irrbb_${code}`); };

// Exact rational arithmetic on the retained ratios; amounts never pass through Number.
type Fraction = { n: bigint; d: bigint };
const fraction = (r: z.infer<typeof ratio>): Fraction => ({ n: BigInt(r.numerator), d: BigInt(r.denominator) });
const plus = (a: Fraction, b: Fraction): Fraction => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
const minus = (a: Fraction, b: Fraction): Fraction => plus(a, { n: -b.n, d: b.d });
const equal = (a: Fraction, b: Fraction) => a.n * b.d === b.n * a.d;
const decimalFraction = (value: string): Fraction => {
  const [whole, part = ""] = value.split(".");
  return { n: BigInt(`${whole}${part}`), d: 10n ** BigInt(part.length) };
};
const decimal = z.string().regex(/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$/);
const bookRow = z.object({ side: z.enum(["asset", "liability"]), kind: z.enum(["fixed", "floating", "nmd"]),
  notionalMinor: z.string().regex(/^[1-9][0-9]{0,18}$/), maturityPeriods: int.min(1),
  amortisation: z.enum(["bullet", "linear"]).nullable(), nmd: z.object({ runOffProfile: z.array(decimal).min(1) }).passthrough().nullable() }).passthrough();
/** Half-even rounding to an integer, as the producer posts minor units. */
function roundHalfEven({ n, d }: Fraction): string {
  let q = n / d, r = n - q * d;
  if (r < 0n) { q -= 1n; r += d; }
  if (2n * r > d || (2n * r === d && q % 2n !== 0n)) q += 1n;
  return q.toString();
}

export async function readIrrbbResult(ports: IrrbbReadPorts, rawSelection: IrrbbSelection) {
  const selected = selectionSchema.parse(rawSelection);
  const result = ExperimentResult.parse(await ports.getResult(selected.scope, selected.resultId));
  if (result.id !== selected.resultId || !same(result.scope, selected.scope)) fail("result_identity");
  if (result.wire.status !== "passed" || result.states.computation !== "passed") fail("computed_result_required");
  const run = await ports.getRun(selected.scope, result.wire.runId);
  const manifest = await verifyManifest(run.manifest);
  const { body } = manifest;
  const attempt = run.attempts.map(a => Attempt.parse(a)).find(a => a.id === result.attemptId);
  if (!attempt || attempt.manifestId !== manifest.manifestId || attempt.runId !== result.wire.runId
    || attempt.parentAttemptId !== result.parentAttemptId || result.manifestId !== manifest.manifestId
    || !same(body.scope, selected.scope)) fail("lineage");
  if (body.modelDefinitionId !== declaration.modelDefinitionId || body.modelVersionId !== selected.modelVersionId
    || body.engine.sha256 !== declaration.producer.sha256 || body.engine.mediaType !== "text/x-python") fail("model_identity");
  if (result.environmentDigest !== body.environmentDigest || result.wire.sourceRevision !== body.sourceRevision
    || result.configurationDigest !== await digest("configuration", body.parameters)) fail("provenance");
  const configuration = ArtifactIdentity.parse(body.parameters.configuration);
  if (configuration.sha256 !== await bytesDigest(declarationBytes) || configuration.bytes !== declarationBytes.length
    || configuration.mediaType !== "application/json") fail("declaration_identity");
  const input = inputProjection.parse(body.parameters.input);

  const { receipt: rawReceipt, bytes } = await ports.retrieveArtifact(selected.scope, result.id, IRRBB_ARTIFACT_ROLE);
  const receipt = OutputReceipt.parse(rawReceipt);
  if (!same(receipt.scope, selected.scope) || receipt.manifestId !== manifest.manifestId
    || receipt.modelVersionId !== selected.modelVersionId || receipt.attemptId !== result.attemptId || receipt.runId !== result.wire.runId
    || !result.artifacts.some(a => a.role === IRRBB_ARTIFACT_ROLE && a.receiptId === receipt.id)) fail("receipt_identity");
  if (bytes.byteLength > Math.min(body.ceilings.artifactBytes, 4 * 1024 * 1024) || receipt.artifact.bytes !== bytes.byteLength
    || receipt.artifact.sha256 !== await bytesDigest(bytes) || receipt.artifact.mediaType !== "application/json") fail("artifact_identity");
  const envelope = envelopeSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (envelope.runId !== receipt.runId || envelope.attemptId !== receipt.attemptId || envelope.manifestId !== manifest.manifestId
    || envelope.modelVersionId !== selected.modelVersionId) fail("artifact_binding");
  const payload = envelope.output;
  if (!outputSchema.safeParse(payload).success) fail("output_schema");
  const parsed = outputProjection.safeParse(payload);
  if (!parsed.success) fail("output_schema");
  const output = parsed.data!;

  // The output was computed from THIS manifest's input and treatment.
  if (output.configurationSha256 !== await bytesDigest(new TextEncoder().encode(canonical(body.parameters.input)))
    || output.currency !== input.currency || output.minorDigits !== input.minorDigits
    || output.balanceSheetTreatment.nii !== input.balanceSheetTreatment
    || output.measures.nii !== `interest_over_${input.niiHorizonPeriods}_periods_${input.balanceSheetTreatment}`) fail("configuration_mismatch");

  // Curve binding: base, then each declared shock in order, applied to the manifest's base curve.
  const n = input.baseCurvePpm.length;
  const expectedCurves = [{ id: "base", curve: input.baseCurvePpm }, ...input.shocks.map(shock => {
    const bps = shock.kind === "parallel" && typeof shock.bps === "number" ? Array<number>(n).fill(shock.bps)
      : Array.isArray(shock.bps) && shock.bps.length === n ? shock.bps : fail("curve_binding");
    return { id: shock.id, curve: input.baseCurvePpm.map((rate, i) => {
      const shocked = rate + 100 * bps[i]!;
      return input.floorPpm === null ? shocked : Math.max(shocked, input.floorPpm);
    }) };
  })];
  if (!same(output.results.map(r => [r.shockId, r.shockedCurvePpm]), expectedCurves.map(c => [c.id, c.curve]))
    || !same(output.behaviouralSensitivity.map(s => s.shockId), expectedCurves.map(c => c.id))) fail("curve_binding");

  // EVE and NII: each posted amount is the half-even rounding of its own exact ratio, deltas are against base,
  // and the measure equals the sum of the instrument rows. The two measures are reconciled independently.
  const instrumentIds = input.instruments.map(i => i.id);
  const base = output.results[0]!;
  for (const [key, row] of [["eve", "presentValue"], ["nii", "horizonInterest"]] as const) {
    for (const r of output.results) {
      const value = fraction(r[key]);
      const total = r.instruments.reduce<Fraction>((sum, i) => plus(sum, fraction(i[row])), { n: 0n, d: 1n });
      if (!same(r.instruments.map(i => i.id), instrumentIds) || !equal(total, value)
        || r[`${key}Minor`] !== roundHalfEven(value)
        || r[key === "eve" ? "deltaEveMinor" : "deltaNiiMinor"] !== roundHalfEven(minus(value, fraction(base[key])))) fail(`${key}_reconciliation`);
    }
  }
  for (const [i, s] of output.behaviouralSensitivity.entries()) {
    const r = output.results[i]!;
    if (s.deltaEveBehaviouralMinor !== r.deltaEveMinor || s.deltaNiiBehaviouralMinor !== r.deltaNiiMinor
      || (i === 0 && (s.deltaEveContractualMinor !== "0" || s.deltaNiiContractualMinor !== "0"))) fail("sensitivity_reconciliation");
  }
  // Repricing gap: the declared buckets plus an open bucket.
  if (!same(output.repricingGap.map(g => g.upToPeriod), [...input.gapBucketsPeriods, null])) fail("gap_reconciliation");
  // Each bucket's assets and liabilities are re-derived from the manifest book (#194): a floater reprices in full at
  // its next reset (period 1) whatever its maturity, fixed principal at its contractual repayments, and an NMD balance
  // per its supplied behavioural run-off profile. Moving principal between buckets with consistent arithmetic is refused.
  const allocated = output.repricingGap.map(() => ({ assets: { n: 0n, d: 1n } as Fraction, liabilities: { n: 0n, d: 1n } as Fraction }));
  const bucketOf = (t: number) => { const k = input.gapBucketsPeriods.findIndex(edge => t <= edge); return k < 0 ? allocated.length - 1 : k; };
  for (const raw of input.instruments) {
    const i = bookRow.safeParse(raw);
    if (!i.success) return fail("gap_reconciliation");
    const notional = { n: BigInt(i.data.notionalMinor), d: 1n };
    const T = i.data.maturityPeriods;
    let flows: [number, Fraction][];
    if (i.data.kind === "floating") flows = [[1, notional]];
    else if (i.data.kind === "fixed") flows = i.data.amortisation === "bullet" ? [[T, notional]]
      : Array.from({ length: T }, (_, t) => [t + 1, { n: notional.n, d: BigInt(T) }] as [number, Fraction]);
    else {
      const profile = (i.data.nmd?.runOffProfile ?? fail("gap_reconciliation")).map(decimalFraction);
      flows = profile.map((share, t) => [t + 1, { n: share.n * notional.n, d: share.d }] as [number, Fraction]);
      const residual = flows.reduce<Fraction>((rest, [, p]) => minus(rest, p), notional);
      flows[profile.length - 1] = [profile.length, plus(flows[profile.length - 1]![1], residual)];
    }
    for (const [t, p] of flows) {
      const cell = allocated[bucketOf(t)]!;
      if (i.data.side === "asset") cell.assets = plus(cell.assets, p); else cell.liabilities = plus(cell.liabilities, p);
    }
  }
  // irrbb-1.0.0 rounds every posted field once, half to even, from its own exact value (#194). The net gap and the
  // running cumulative gap are therefore compared with the rounding of their exact fractions, not with sums of
  // already-rounded rows, which can differ by a unit on ties. There is no tolerance: any other value is refused.
  let cumulative: Fraction = { n: 0n, d: 1n };
  const expectedGap = allocated.map(a => {
    const gap = minus(a.assets, a.liabilities);
    cumulative = plus(cumulative, gap);
    return [roundHalfEven(a.assets), roundHalfEven(a.liabilities), roundHalfEven(gap), roundHalfEven(cumulative)];
  });
  if (!same(output.repricingGap.map(g => [g.assetsMinor, g.liabilitiesMinor, g.gapMinor, g.cumulativeGapMinor]), expectedGap))
    fail("gap_reconciliation");

  // Recheck current evidence permission after a possibly delayed byte read.
  if (!same(await ports.getResult(selected.scope, selected.resultId), result)) fail("result_changed");
  return immutable({
    resultId: result.id, runId: receipt.runId, attemptId: receipt.attemptId, manifestId: manifest.manifestId,
    receiptId: receipt.id, artifactSha256: receipt.artifact.sha256, modelVersionId: selected.modelVersionId,
    sourceRevision: body.sourceRevision, engineSha256: body.engine.sha256, declarationSha256: configuration.sha256,
    currency: output.currency, minorDigits: output.minorDigits, baseCurvePpm: input.baseCurvePpm,
    eve: { measure: output.measures.eve, treatment: output.balanceSheetTreatment.eve,
      byShock: output.results.map(r => ({ shockId: r.shockId, shockedCurvePpm: r.shockedCurvePpm, eveMinor: r.eveMinor, deltaEveMinor: r.deltaEveMinor })) },
    nii: { measure: output.measures.nii, treatment: output.balanceSheetTreatment.nii, horizonPeriods: input.niiHorizonPeriods,
      byShock: output.results.map(r => ({ shockId: r.shockId, niiMinor: r.niiMinor, deltaNiiMinor: r.deltaNiiMinor })) },
    repricingGap: output.repricingGap,
    behaviouralSensitivity: output.behaviouralSensitivity,
    unevaluated: { supervisoryOutlierTest: output.supervisoryOutlierTest, behaviouralAssumptions: output.behaviouralAssumptions },
    output: payload,
    scope: "synthetic_numerical_readback_not_alm_policy_approval" as const,
  });
}
