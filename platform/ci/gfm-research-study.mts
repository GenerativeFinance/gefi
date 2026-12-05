import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DOMAIN_VERSION, bytesDigest, canonical, digest, type Admission } from "../packages/schemas/src/domain/common.ts";
import { DatasetRepository, type DataPolicy, type Dataset, type Snapshot } from "../packages/schemas/src/domain/datasets.ts";
import { generatedSnapshotBinding } from "../packages/schemas/src/domain/generated-snapshots.ts";
import { EvidenceRepository, evaluate, type ExperimentPlan, type ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";
import { ManifestRepository, buildManifest } from "../packages/schemas/src/domain/manifests.ts";
import { CONTRACT_VERSION } from "../packages/schemas/src/service-contracts.ts";
import { producerVersionId } from "./gfm-experiment-admission.mts";
import { admitResearchSplit, parseResearchSplit, type PriorEvaluation, type ResearchDatasets } from "./gfm-research-admission.mts";

/**
 * Research study admission (#87). One call admits a registered research experiment end to end through the shared
 * records: the generated population as a versioned dataset snapshot with its rights policy, the research split
 * (`admitResearchSplit`), a manifest binding the snapshot, protocol, exclusions, model version and every retained
 * attempt, the frozen plan, and one `ExperimentResult` whose outcome is re-evaluated from the measured metrics.
 *
 * A valid study may report a failed or inconclusive criterion: it is admitted with that status. Invalid or
 * incomplete evidence is refused with the reason it fails (`research_*`). The deterministic GF-M route
 * (`admitGfmExperiments`) and the reference-study path are not touched.
 */
export const RESEARCH_SCOPE = "registered_research_experiment";
export const RESEARCH_ROLE = "research-report";
export const retainedRole = (attemptId: string) => `retained-${attemptId}`;

export type RetainedAttempt = {
  id: string; stage: "development" | "final";
  /** The status the study registered for this attempt, verbatim (for example `incomplete`). */
  registeredStatus: string; modelVersion: string; report: Buffer;
};
export type ResearchStudy = {
  experimentId: string; experimentVersion: string; registeredAt: string; protocolSha256: string;
  criteria: ExperimentPlan["criteria"]; baseline: { id: string; description: string };
  dataset: Pick<Dataset, "id" | "providerId" | "name" | "storageBoundary" | "fields">;
  rights: Pick<DataPolicy, "id" | "version" | "validFrom" | "expiresAt" | "retentionUntil" | "revoked" | "permittedUses" | "permittedOutputs"
    | "existingArtifactAction">;
  snapshot: { id: string; asOf: string; interval: { start: string; end: string }; quality: { checkId: string; status: "passed"; limitation: string }[];
    /** The generated rows, one JSON object per line, and the digest the provider declared for them. */
    rows: Buffer; declaredRowsSha256: string };
  split: unknown;
  model: { definitionId: string; module: string; version: string; entry: string; engine: { id: string; sha256: string; bytes: number; mediaType: string } };
  attempts: RetainedAttempt[];
  final: { attemptId: string; metrics: ExperimentResult["metrics"]; registeredStatus: string; startedAt: string; completedAt: string;
    limitations: string[] };
  evaluationStartedAt: string; now: string; prior: PriorEvaluation[];
  source: { revision: string; digest: string }; environmentDigest: string;
  /** Further identities the study's producer declared (for example a handoff's own digests), bound in the manifest. */
  bindings?: Record<string, unknown>;
};

/**
 * Admit the generated population as a versioned snapshot: the rows' digest must be the one declared for them, and it
 * becomes the snapshot's content digest. Also used on a throwaway repository to learn the snapshot digest a split
 * must declare (`--snapshot-digest`).
 */
export async function registerStudySnapshot(context: Admission, study: ResearchStudy, datasets: DatasetRepository) {
  const fail = (code: string, detail?: string) => new Error(`${code}:${study.experimentId}${detail ? `:${detail}` : ""}`);
  const scope = { tenantId: context.tenantId, projectId: context.projectIds[0] };
  const rowsSha256 = await bytesDigest(study.snapshot.rows);
  if (rowsSha256 !== study.snapshot.declaredRowsSha256) throw fail("research_dataset_digest_mismatch", rowsSha256);
  const rows = study.snapshot.rows.toString("utf8").split("\n").filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>);
  const records = rows.map(({ id, eventTime, availableAt, vintageId }) => ({ id, eventTime, availableAt, vintageId }));
  const dataset = datasets.register(context, { schemaVersion: DOMAIN_VERSION, scope, ...study.dataset });
  const policyDigest = await datasets.policy(context, { schemaVersion: DOMAIN_VERSION, scope, datasetId: dataset.id,
    providerId: dataset.providerId, ...study.rights });
  const { rows: _rows, declaredRowsSha256: _declared, ...declared } = study.snapshot;
  const snapshot = await datasets.snapshot(context, { schemaVersion: DOMAIN_VERSION, ...declared, datasetId: dataset.id, scope,
    providerId: dataset.providerId, contentDigest: rowsSha256, schemaDigest: await digest("data-schema", dataset.fields), policyDigest,
    records, parentSnapshotId: null, correctionReason: null });
  return { snapshot, policyDigest, rowsSha256, records };
}

/**
 * A generated snapshot already admitted in a durable, project-scoped repository (`admitGeneratedSnapshot`, #433),
 * with the producer's handoff manifest. Admission recomputes their relationship (`generatedSnapshotBinding`): the
 * platform digest is the stored body's, and the body holds the handoff's records, content digest and provenance.
 * It then requires the study's rows to be the handoff's records file and the same records, in order.
 */
export type GeneratedStudySnapshot = { snapshot: Snapshot; manifest: unknown };

async function bindGeneratedSnapshot(study: ResearchStudy, generated: GeneratedStudySnapshot) {
  const fail = (code: string, detail?: string) => new Error(`${code}:${study.experimentId}${detail ? `:${detail}` : ""}`);
  let binding: Awaited<ReturnType<typeof generatedSnapshotBinding>>;
  try { binding = await generatedSnapshotBinding(generated.snapshot, generated.manifest); }
  catch (error) { throw fail("research_snapshot_unbound", error instanceof Error ? error.message : String(error)); }
  const rowsSha256 = await bytesDigest(study.snapshot.rows);
  if (rowsSha256 !== study.snapshot.declaredRowsSha256) throw fail("research_dataset_digest_mismatch", rowsSha256);
  const records = study.snapshot.rows.toString("utf8").split("\n").filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>)
    .map(({ id, eventTime, availableAt, vintageId }) => ({ id, eventTime, availableAt, vintageId }));
  if (rowsSha256 !== binding.handoff.recordsSha256 || binding.platform.snapshotId !== study.snapshot.id
      || canonical(generated.snapshot.body.records) !== canonical(records)) throw fail("research_snapshot_unbound", "generated_rows");
  return { snapshot: generated.snapshot, policyDigest: binding.platform.policyDigest, rowsSha256, records,
    generated: { view: binding.view, bindingDigest: binding.bindingDigest, handoff: binding.handoff, platform: binding.platform } };
}

/**
 * Repositories to admit into. Without `generated`, the study's snapshot is registered in `datasets`, which must then
 * be a `DatasetRepository`; with it, `datasets` only resolves that snapshot and decides uses
 * (`postgresResearchDatasets` for the durable repository).
 */
type Repositories = { runs: ManifestRepository; evidence: EvidenceRepository; datasets: ResearchDatasets; generated?: GeneratedStudySnapshot };

export async function admitResearchStudy(context: Admission, study: ResearchStudy, repositories?: Repositories) {
  const { runs, evidence, datasets } = repositories ?? (() => {
    const runs = new ManifestRepository();
    return { runs, evidence: new EvidenceRepository(runs), datasets: new DatasetRepository() };
  })();
  const fail = (code: string, detail?: string) => new Error(`${code}:${study.experimentId}${detail ? `:${detail}` : ""}`);
  const scope = { tenantId: context.tenantId, projectId: context.projectIds[0] };

  const generatedInput = repositories?.generated;
  if (!generatedInput && !(datasets instanceof DatasetRepository)) throw fail("research_snapshot_unbound", "generated");
  const { snapshot, policyDigest, rowsSha256, records, generated } = generatedInput ? await bindGeneratedSnapshot(study, generatedInput)
    : { ...await registerStudySnapshot(context, study, datasets as DatasetRepository), generated: undefined };
  const dataset = { id: study.dataset.id };

  // Every retained attempt is bound, and exactly one of them is the final attempt being admitted.
  const ids = study.attempts.map(a => a.id);
  if (new Set(ids).size !== ids.length || study.attempts.filter(a => a.stage === "final").length < 1) throw fail("research_attempts_invalid");
  const final = study.attempts.find(a => a.id === study.final.attemptId);
  if (!final || final.stage !== "final" || final.modelVersion !== study.model.version || final.registeredStatus !== study.final.registeredStatus) {
    throw fail("research_attempts_invalid", "final");
  }
  const retained = await Promise.all(study.attempts.map(async a => ({ id: a.id, stage: a.stage, registeredStatus: a.registeredStatus,
    modelVersion: a.modelVersion, reportSha256: await bytesDigest(a.report), reportBytes: a.report.length })));

  const split = parseResearchSplit(study.split);
  if (!split) throw fail("research_split_invalid");
  const exclusions = { count: split.excluded.length, digest: await digest("gfm-research-exclusions", split.excluded),
    byReason: Object.fromEntries([...new Set(split.excluded.map(e => e.reason))].sort()
      .map(reason => [reason, split.excluded.filter(e => e.reason === reason).length])) };
  const parameters = { scope: RESEARCH_SCOPE, experimentId: study.experimentId, experimentVersion: study.experimentVersion,
    protocolSha256: study.protocolSha256, registeredAt: study.registeredAt, baseline: study.baseline,
    splitDigest: await digest("gfm-research-split", split), exclusions,
    model: { module: study.model.module, version: study.model.version, entry: study.model.entry }, retainedAttempts: retained,
    dataset: { snapshotId: snapshot.body.id, rowsSha256, records: records.length },
    ...(study.bindings || generated ? { bindings: { ...study.bindings, ...(generated ? { generatedSnapshot: generated } : {}) } } : {}) };
  const manifest = await runs.admit(context, await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
    modelDefinitionId: study.model.definitionId, modelVersionId: producerVersionId(study.model.version),
    numericalSemanticsId: study.experimentId, sourceRevision: study.source.revision, sourceDigest: study.source.digest,
    environmentDigest: study.environmentDigest, engine: study.model.engine,
    datasets: [{ datasetId: dataset.id, snapshotId: snapshot.body.id, snapshotDigest: snapshot.snapshotDigest,
      schemaDigest: snapshot.body.schemaDigest, policyDigest }],
    transforms: [], parameters, policies: [policyDigest], requestedAssurance: "none",
    ceilings: { cpuSeconds: 3600, memoryBytes: 2 ** 32, wallSeconds: 3600, artifactBytes: 2 ** 28, gpuCount: 0, spendingMicros: "0" } }));

  const admittedSplit = await admitResearchSplit(context, { datasets, manifest,
    protocol: { experimentId: study.experimentId, version: study.experimentVersion, registeredAt: study.registeredAt, dataSplit: split },
    prior: study.prior, evaluationStartedAt: study.evaluationStartedAt, now: study.now });

  // Each registered criterion needs its measured metric: a missing one is incomplete evidence, not an outcome.
  for (const criterion of study.criteria) {
    const metric = study.final.metrics.find(m => m.id === criterion.metricId);
    if (!metric || metric.value === null || metric.unit !== criterion.unit) throw fail("research_metric_missing", criterion.metricId);
  }
  const roles = [RESEARCH_ROLE, ...study.attempts.filter(a => a.id !== final.id).map(a => retainedRole(a.id))];
  const plan = { schemaVersion: DOMAIN_VERSION, id: study.experimentId, version: study.experimentVersion, scope, manifestId: manifest.manifestId,
    criteria: study.criteria, requiredArtifactRoles: roles, requiredSuite: false } as ExperimentPlan;
  const criteriaDigest = await evidence.registerPlan(context, plan);
  const status = evaluate(plan, study.final.metrics);
  // The study's own registered outcome must be what its criteria give on its metrics.
  if (status !== study.final.registeredStatus) throw fail("research_outcome_contradiction", `${study.final.registeredStatus}!=${status}`);

  const attempt = runs.attempt(context, { id: final.id, runId: study.experimentId, manifestId: manifest.manifestId, parentAttemptId: null,
    createdAt: study.final.startedAt });
  const artifacts = [];
  for (const a of [final, ...study.attempts.filter(a => a !== final)]) {
    const role = a.id === final.id ? RESEARCH_ROLE : retainedRole(a.id);
    const receipt = await runs.recordOutput(context, { id: `${study.experimentId}-${a.id}-receipt`, scope, manifestId: manifest.manifestId,
      runId: study.experimentId, attemptId: attempt.id, modelVersionId: manifest.body.modelVersionId, createdAt: study.final.completedAt,
      artifact: { id: `${study.experimentId}-${a.id}`, sha256: await bytesDigest(a.report), bytes: a.report.length, mediaType: "application/json" } },
      a.report);
    artifacts.push({ role, receiptId: receipt.id });
  }
  const id = `${study.experimentId}-${final.id}-result`;
  const result = await evidence.ingest(context, { schemaVersion: DOMAIN_VERSION, id, experimentId: study.experimentId,
    experimentVersion: study.experimentVersion, scope,
    wire: { schemaVersion: CONTRACT_VERSION, runId: study.experimentId, sourceRevision: study.source.revision, status },
    attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: study.environmentDigest,
    dataVersions: admittedSplit.dataVersions, configurationDigest: await digest("configuration", parameters), criteriaDigest,
    processExitCode: 0, startedAt: study.final.startedAt, completedAt: study.final.completedAt, suite: null, metrics: study.final.metrics,
    artifacts, states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: [...study.final.limitations, ...admittedSplit.limitations,
      `Retained attempts bound with this result: ${retained.map(a => `${a.id} (${a.registeredStatus})`).join(", ")}.`] });
  return { manifest, plan, criteriaDigest, result, snapshot, rowsSha256, generated, split: admittedSplit, retained };
}

/**
 * `tsx ci/gfm-research-study.mts <study.json>`: admit a research study described by a JSON file whose `files` are
 * paths relative to it. Prints the admitted identities; any `research_*` refusal exits non-zero with its reason.
 */
export async function loadStudy(path: string): Promise<ResearchStudy> {
  const root = dirname(resolve(path));
  const config = JSON.parse(readFileSync(path, "utf8"));
  const read = (file: string) => readFileSync(resolve(root, file));
  const json = (file: string) => JSON.parse(read(file).toString("utf8"));
  const contract = json(config.final.contract);
  const protocolBytes = read(config.protocol.path);
  const protocolSha256 = await bytesDigest(protocolBytes);
  if (protocolSha256 !== config.protocol.sha256) throw new Error(`research_protocol_digest_mismatch:${config.experimentId}:${protocolSha256}`);
  const engine = read(config.model.path);
  const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const inputs = [protocolBytes, read(config.snapshot.rows), read(config.split), engine, ...config.attempts.map((a: { report: string }) => read(a.report))];
  return {
    experimentId: config.experimentId, experimentVersion: config.experimentVersion, registeredAt: config.registeredAt, protocolSha256,
    criteria: contract.criteria, baseline: config.baseline, dataset: config.dataset, rights: config.rights,
    snapshot: { id: config.snapshot.id, asOf: config.snapshot.asOf, interval: config.snapshot.interval, quality: config.snapshot.quality,
      rows: read(config.snapshot.rows), declaredRowsSha256: config.snapshot.rowsSha256 },
    split: json(config.split),
    model: { definitionId: config.model.definitionId, module: config.model.module, version: config.model.version, entry: config.model.entry,
      engine: { id: config.model.module.replace(/\./g, "-"), sha256: await bytesDigest(engine), bytes: engine.length, mediaType: "text/x-python" } },
    attempts: config.attempts.map((a: { id: string; stage: "development" | "final"; registeredStatus: string; modelVersion: string; report: string }) =>
      ({ id: a.id, stage: a.stage, registeredStatus: a.registeredStatus, modelVersion: a.modelVersion, report: read(a.report) })),
    final: { attemptId: config.final.attemptId, metrics: contract.metrics, registeredStatus: contract.registeredStatus,
      startedAt: config.final.startedAt, completedAt: config.final.completedAt, limitations: contract.limitations },
    evaluationStartedAt: config.evaluationStartedAt, now: config.now ?? new Date().toISOString(), prior: config.prior ?? [],
    source: { revision, digest: await bytesDigest(Buffer.concat(await Promise.all(inputs.map(async b => Buffer.from(await bytesDigest(b)))))) },
    environmentDigest: await digest("research-environment", { node: process.version, platform: process.platform, arch: process.arch }),
  };
}

export const RESEARCH_CONTEXT: Admission = { subjectId: "research-admission-cli", tenantId: "synthetic", projectIds: ["research-admission"],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish", "datasets:read", "datasets:write"] };

/** The admitted identities and outcome, as the command prints them (and as the product reads them). */
export function admissionReport(study: ResearchStudy, admitted: Awaited<ReturnType<typeof admitResearchStudy>>) {
  return { admitted: true, experimentId: study.experimentId, experimentVersion: study.experimentVersion,
      status: admitted.result.wire.status, resultId: admitted.result.id, manifestId: admitted.manifest.manifestId,
      modelVersionId: admitted.manifest.body.modelVersionId, source: study.source, environmentDigest: study.environmentDigest,
      population: { datasetId: study.dataset.id, name: study.dataset.name, providerId: study.dataset.providerId,
        rights: { policyId: study.rights.id, version: study.rights.version, permittedUses: study.rights.permittedUses,
          permittedOutputs: study.rights.permittedOutputs, expiresAt: study.rights.expiresAt } },
      snapshot: { id: admitted.snapshot.body.id, digest: admitted.snapshot.snapshotDigest,
        rowsSha256: admitted.rowsSha256, contentDigest: admitted.snapshot.body.contentDigest, records: admitted.snapshot.body.records.length },
      split: admitted.split, criteriaDigest: admitted.criteriaDigest, retainedAttempts: admitted.retained,
      baseline: study.baseline, criteria: admitted.plan.criteria, metrics: admitted.result.metrics,
      unavailableMetrics: admitted.result.metrics.filter(m => m.value === null).map(m => m.id),
      limitations: admitted.result.limitations,
      // An admitted experiment result: it does not make the model available to any project.
      meaning: "registered_research_experiment_result_not_project_authorization", projectAvailability: "not_activated" };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const study = await loadStudy(process.argv[process.argv.length - 1]);
    if (process.argv.includes("--snapshot-digest")) {
      const { snapshot } = await registerStudySnapshot(RESEARCH_CONTEXT, study, new DatasetRepository());
      console.log(JSON.stringify({ snapshotId: snapshot.body.id, snapshotDigest: snapshot.snapshotDigest, rowsSha256: snapshot.body.contentDigest }));
      process.exit(0);
    }
    console.log(JSON.stringify(admissionReport(study, await admitResearchStudy(RESEARCH_CONTEXT, study)), null, 2));
  } catch (error) {
    console.error(JSON.stringify({ admitted: false, reason: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  }
}
