import { readFileSync } from "node:fs";
import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";
import { ArtifactIdentity } from "@gefi/schemas/domain/models";

const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const declarationBytes = readFileSync(new URL("declarations/ecl-1.0.0.json", quant));
const declaration = JSON.parse(declarationBytes.toString("utf8"));
// Existing executeValuation artifact role and envelope, not another wire format.
export const ECL_ARTIFACT_ROLE = "valuation_result";
const artifactEnvelope = z.object({ runId: z.string(), attemptId: z.string(), manifestId: z.string(),
  modelVersionId: z.string(), output: z.unknown() }).strict();

// Zod 4's importer treats schemas containing only `properties` as unconstrained.
// These three partial object constraints already apply to the parent's required
// object. Add the implied type on a PRIVATE copy; do not change the declaration.
const outputJsonSchema = structuredClone(declaration.outputSchema);
for (const branch of outputJsonSchema.$defs.ifrs9Exposure.oneOf) branch.type = "object";
const outputSchema = z.fromJSONSchema(outputJsonSchema);
const minor = z.string().regex(/^(?:0|-?[1-9][0-9]*)$/).max(24);
const stage = z.number().int().min(1).max(3).nullable();
const inputProjection = z.object({
  framework: z.enum(["cecl", "ifrs9"]), currency: z.string(), minorDigits: z.number().int(), reportingDate: z.string(),
  periodsPerYear: z.union([z.literal(1), z.literal(4), z.literal(12)]), requestedAssurance: z.literal("none"),
  exposures: z.array(z.object({ id: z.string(), eadMinor: z.array(minor).min(1).max(1200) }).passthrough()).min(1).max(2000),
  priorAllowances: z.array(z.object({ id: z.string(), allowanceMinor: minor, stage }).strict()).max(2000),
}).passthrough();
const outputProjection = z.object({
  framework: z.enum(["cecl", "ifrs9"]), modelVersion: z.literal("ecl-1.0.0"), configurationSha256: z.string(),
  currency: z.string(), minorDigits: z.number().int(), reportingDate: z.string(), computationStatus: z.literal("computed"),
  allowanceMinor: minor,
  exposures: z.array(z.object({ id: z.string(), allowanceMinor: minor, stage, horizonPeriods: z.number().int() }).passthrough()),
  stageAllowancesMinor: z.record(z.string(), minor).nullable(),
  bridge: z.object({ openingMinor: minor, movements: z.record(z.string(), minor), closingMinor: minor, residualMinor: minor }),
}).passthrough();
const selectionSchema = z.object({
  scope: Scope, resultId: z.string().min(1), framework: z.enum(["cecl", "ifrs9"]), modelVersionId: z.literal("ecl-1_0_0"),
}).strict();
export type EclSelection = z.infer<typeof selectionSchema>;

/** Server-composed read ports, NOT records or callbacks accepted from HTTP input.
 * Bind these to the existing authorized evidence.get, runs.run and
 * evidence.retrieveArtifact. They must enforce CURRENT access on every call.
 * This consumer grants no permission, admits no result and activates no model.
 */
export type EclReadPorts = {
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, runId: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveArtifact(scope: ProjectScope, resultId: string, role: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const fail = (code: string): never => { throw new Error(`ecl_${code}`); };
const sum = (values: string[]) => values.reduce((total, value) => total + BigInt(value), 0n);

/** Read an ALREADY admitted, exact-version numerical result. Amounts stay
 * strings; only independent integer reconciliation uses BigInt, never Number.
 */
export async function readEclResult(ports: EclReadPorts, rawSelection: EclSelection) {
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
    || result.configurationDigest !== await digest("configuration", body.parameters)
    || !same(result.dataVersions, body.datasets.map(d => d.snapshotId))) fail("provenance");
  const configuration = ArtifactIdentity.parse(body.parameters.configuration);
  if (configuration.sha256 !== await bytesDigest(declarationBytes) || configuration.bytes !== declarationBytes.length
    || configuration.mediaType !== "application/json") fail("declaration_identity");
  const input = inputProjection.parse(body.parameters.input);
  if (input.framework !== selected.framework) fail("framework_mismatch");
  const { receipt: rawReceipt, bytes } = await ports.retrieveArtifact(selected.scope, result.id, ECL_ARTIFACT_ROLE);
  const receipt = OutputReceipt.parse(rawReceipt);
  if (!same(receipt.scope, selected.scope) || receipt.manifestId !== manifest.manifestId
    || receipt.modelVersionId !== selected.modelVersionId || receipt.attemptId !== result.attemptId
    || receipt.runId !== result.wire.runId
    || !result.artifacts.some(a => a.role === ECL_ARTIFACT_ROLE && a.receiptId === receipt.id)) fail("receipt_identity");
  if (bytes.byteLength > Math.min(body.ceilings.artifactBytes, 4 * 1024 * 1024)
    || receipt.artifact.bytes !== bytes.byteLength || receipt.artifact.sha256 !== await bytesDigest(bytes)
    || receipt.artifact.mediaType !== "application/json") fail("artifact_identity");
  const envelope = artifactEnvelope.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (envelope.runId !== receipt.runId || envelope.attemptId !== receipt.attemptId || envelope.manifestId !== manifest.manifestId
    || envelope.modelVersionId !== selected.modelVersionId) fail("artifact_binding");
  const payload = envelope.output;
  // Validate without replacing the raw payload with an importer's projection.
  outputSchema.parse(payload);
  const output = outputProjection.parse(payload);
  if (output.framework !== selected.framework || output.configurationSha256 !== await bytesDigest(new TextEncoder().encode(canonical(body.parameters.input)))
    || output.currency !== input.currency || output.minorDigits !== input.minorDigits
    || output.reportingDate !== input.reportingDate) fail("configuration_mismatch");
  const inputs = new Map(input.exposures.map(e => [e.id, e]));
  const rows = new Map(output.exposures.map(e => [e.id, e]));
  const prior = new Map(input.priorAllowances.map(e => [e.id, e]));
  if (inputs.size !== input.exposures.length || rows.size !== output.exposures.length
    || prior.size !== input.priorAllowances.length || rows.size !== inputs.size
    || [...rows.keys()].some(id => !inputs.has(id))) fail("exposure_identity");
  for (const row of rows.values()) {
    const life = inputs.get(row.id)!.eadMinor.length;
    const horizon = selected.framework === "cecl" ? life : row.stage === 3 ? 0 : row.stage === 1 ? Math.min(input.periodsPerYear, life) : life;
    if (row.horizonPeriods !== horizon) fail("horizon_mismatch");
  }
  if (input.priorAllowances.some(p => BigInt(p.allowanceMinor) < 0n || (selected.framework === "cecl" ? p.stage !== null : p.stage === null))) fail("prior_allowance");
  const closing = sum(output.exposures.map(r => r.allowanceMinor));
  const opening = sum(input.priorAllowances.map(r => r.allowanceMinor));
  const movements: Record<string, bigint> = {};
  const add = (key: string, value: bigint) => { movements[key] = (movements[key] ?? 0n) + value; };
  for (const row of rows.values()) {
    const old = prior.get(row.id);
    const key = !old ? "new_exposures" : selected.framework === "ifrs9" && old.stage !== row.stage
      ? `transfer_stage_${old.stage}_to_${row.stage}` : "remeasurement";
    add(key, BigInt(row.allowanceMinor) - BigInt(old?.allowanceMinor ?? "0"));
  }
  for (const old of prior.values()) if (!rows.has(old.id)) add("derecognised", -BigInt(old.allowanceMinor));
  const expectedMovements = Object.fromEntries(Object.entries(movements).map(([key, value]) => [key, value.toString()]));
  if (closing.toString() !== output.allowanceMinor || opening.toString() !== output.bridge.openingMinor
    || closing.toString() !== output.bridge.closingMinor || !same(expectedMovements, output.bridge.movements)
    || opening + sum(Object.values(output.bridge.movements)) !== closing || output.bridge.residualMinor !== "0") fail("allowance_reconciliation");
  if (selected.framework === "ifrs9") {
    const stageTotals = Object.fromEntries([1, 2, 3].map(s => [String(s), sum(output.exposures.filter(r => r.stage === s).map(r => r.allowanceMinor)).toString()]));
    if (!same(stageTotals, output.stageAllowancesMinor)) fail("stage_reconciliation");
  }
  // Also recheck current evidence permission after a possibly delayed byte read.
  if (!same(await ports.getResult(selected.scope, selected.resultId), result)) fail("result_changed");
  return immutable({ resultId: result.id, runId: receipt.runId, attemptId: receipt.attemptId,
    manifestId: manifest.manifestId, receiptId: receipt.id, artifactSha256: receipt.artifact.sha256,
    framework: selected.framework, modelVersionId: selected.modelVersionId, output: payload,
    scope: "synthetic_numerical_validation_not_policy_approval" as const });
}
