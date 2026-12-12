import { readFileSync } from "node:fs";
import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";
import { ArtifactIdentity } from "@gefi/schemas/domain/models";

// GF-M83 (#195) has two declared versions with different targets. Grouped
// retention counts accounts; the behaviour model forecasts balances in money.
// This reader returns one retained result only as the version the caller
// selected, and binds the stored bytes to that version and the manifest input.
const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const load = (file: string) => {
  const bytes = readFileSync(new URL(`declarations/${file}`, quant));
  return { bytes, declaration: JSON.parse(bytes.toString("utf8")) };
};
const versions = {
  "deposit-retention-grouped-1_0_0": { ...load("deposit-retention-grouped-1.0.0.json"),
    target: "account_count_retention_not_balance_runoff" },
  "deposit-behavior-1_0_0": { ...load("deposit-behavior-1.0.0.json"), target: "balance_and_rate_forecast" },
} as const;
export type DepositModelVersionId = keyof typeof versions;
export const DEPOSIT_ARTIFACT_ROLE = "deposit-model-output";
const maxBytes = 8 * 1024 * 1024;

const selectionSchema = z.object({
  scope: Scope, resultId: z.string().min(1),
  modelVersionId: z.enum(Object.keys(versions) as [DepositModelVersionId, ...DepositModelVersionId[]]),
  // Optional: the retention cohort the caller selected. A balance forecast has none.
  cohortId: z.string().min(1).optional(),
}).strict();
export type DepositSelection = z.infer<typeof selectionSchema>;
const retentionOutput = z.object({
  model: z.literal("GF-M83"), modelVersion: z.literal("deposit-retention-grouped-1.0.0"), configurationSha256: z.string(),
  cohortId: z.string(), sourceId: z.string(), informationCutoff: z.string(),
  target: z.literal("account_count_retention_not_balance_runoff"), experimentStatus: z.literal("not_run"),
  // #195: unestimated behavioural assumptions stay explicit statuses in a historical read, never null or absent.
  censoringAssumption: z.string().min(1), confidenceIntervals: z.string().min(1), forecastAccuracy: z.string().min(1),
  segments: z.array(z.object({ segment: z.string() }).passthrough()),
}).passthrough();
const behaviourOutput = z.object({
  model: z.literal("GF-M83"), modelVersion: z.literal("deposit-behavior-1.0.0"), configurationSha256: z.string(),
  currency: z.string(), minorDigits: z.number().int(), informationCutoff: z.string(), experimentStatus: z.literal("not_run"),
  segments: z.array(z.object({ segment: z.string() }).passthrough()),
}).passthrough();

/** Server-composed read ports bound to the existing authorized evidence.get,
 * runs.run and receipt retrieval. They must enforce CURRENT access on every
 * call and never come from HTTP input. This reader grants, admits and
 * activates nothing.
 */
export type DepositReadPorts = {
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, runId: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveReceipt(scope: ProjectScope, receiptId: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const fail = (code: string): never => { throw new Error(`deposit_${code}`); };

export async function readDepositResult(ports: DepositReadPorts, rawSelection: DepositSelection) {
  const selected = selectionSchema.parse(rawSelection);
  const version = versions[selected.modelVersionId];
  if (selected.cohortId !== undefined && selected.modelVersionId !== "deposit-retention-grouped-1_0_0") fail("cohort_selection");
  const { declaration } = version;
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
  if (configuration.sha256 !== await bytesDigest(version.bytes) || configuration.bytes !== version.bytes.length
    || configuration.mediaType !== "application/json") fail("declaration_identity");
  const input = z.record(z.string(), z.unknown()).parse(body.parameters.input);

  const cited = result.artifacts.filter(a => a.role === DEPOSIT_ARTIFACT_ROLE);
  if (cited.length !== 1) fail("receipt_identity");
  const { receipt: rawReceipt, bytes } = await ports.retrieveReceipt(selected.scope, cited[0].receiptId);
  const receipt = OutputReceipt.parse(rawReceipt);
  if (receipt.id !== cited[0].receiptId || !same(receipt.scope, selected.scope) || receipt.manifestId !== manifest.manifestId
    || receipt.modelVersionId !== selected.modelVersionId || receipt.attemptId !== result.attemptId
    || receipt.runId !== result.wire.runId) fail("receipt_identity");
  if (bytes.byteLength > Math.min(body.ceilings.artifactBytes, maxBytes) || receipt.artifact.bytes !== bytes.byteLength
    || receipt.artifact.sha256 !== await bytesDigest(bytes) || receipt.artifact.mediaType !== "application/json") fail("artifact_identity");
  const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));

  // The bytes must be THIS version's output for THIS manifest's input. A
  // digest-valid artifact of the other version or another cohort is refused.
  const parsed = (selected.modelVersionId === "deposit-retention-grouped-1_0_0" ? retentionOutput : behaviourOutput).safeParse(payload);
  if (!parsed.success || payload.modelVersion !== declaration.producer.version) fail("output_version");
  const output = parsed.data!;
  if (output.configurationSha256 !== await bytesDigest(new TextEncoder().encode(canonical(input)))
    || output.informationCutoff !== input.informationCutoff
    || !same(output.segments.map(s => s.segment), input.segments)) fail("configuration_mismatch");
  if (selected.modelVersionId === "deposit-retention-grouped-1_0_0" && ("currency" in payload || "minorDigits" in payload)) fail("retention_carries_money");
  if ("cohortId" in output && (output.cohortId !== input.cohortId || output.sourceId !== input.sourceId)) fail("cohort_identity");
  if (selected.cohortId !== undefined && (!("cohortId" in output) || output.cohortId !== selected.cohortId)) fail("cohort_selection");
  if ("currency" in output && (output.currency !== input.currency || output.minorDigits !== input.minorDigits)) fail("currency_identity");
  // Horizon and date labels are part of the result's meaning: every per-segment horizon table must list exactly the
  // manifest's retentionHorizonsDays, and balance dates must be the manifest's reference date and cutoff. The
  // configuration digest alone binds the input, not these labels (#195). A table is empty exactly when its segment has
  // no accounts (retention `cohortStatus: "no_cohort"`, behaviour `accounts.inCohort: 0`), so an emptied table on an
  // observed segment, or a table invented for an empty one, is refused rather than read as "no history".
  const horizons = canonical(input.retentionHorizonsDays);
  for (const segment of output.segments as Record<string, any>[]) {
    const tables = [segment.customerRetention?.atHorizons, segment.migrationAsExitSensitivity?.atHorizons,
      segment.retention?.atHorizons, segment.retentionMigrationAsExit].filter(t => t !== undefined);
    const empty = segment.cohortStatus === "no_cohort" || segment.accounts?.inCohort === 0;
    for (const table of tables) {
      if (!Array.isArray(table) || (table.length === 0) !== empty
        || (table.length > 0 && canonical(table.map((h: { day?: unknown }) => h?.day)) !== horizons)) fail("horizon_identity");
    }
    if (segment.balances !== undefined && (segment.balances?.referenceDate !== input.balanceReferenceDate
      || segment.balances?.cutoffDate !== input.informationCutoff)) fail("horizon_identity");
  }

  // Recheck current evidence permission after a possibly delayed byte read.
  if (!same(await ports.getResult(selected.scope, selected.resultId), result)) fail("result_changed");
  return immutable({ resultId: result.id, runId: receipt.runId, attemptId: receipt.attemptId, manifestId: manifest.manifestId,
    receiptId: receipt.id, artifactSha256: receipt.artifact.sha256, modelVersionId: selected.modelVersionId,
    modelVersion: declaration.producer.version as string, target: version.target,
    cohortId: "cohortId" in output ? output.cohortId as string : null, output: payload as unknown,
    scope: "retained_research_output_not_forecast_validation" as const });
}
