import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOMAIN_VERSION, bytesDigest, digest, type Admission } from "../packages/schemas/src/domain/common.ts";
import { evaluate, type EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";
import { buildManifest, type ManifestRepository, type RunManifest } from "../packages/schemas/src/domain/manifests.ts";
import { CONTRACT_VERSION } from "../packages/schemas/src/service-contracts.ts";

/** Registered GF-M catalogue experiments, admitted through the shared #73
 * ExperimentPlan/ExperimentResult contracts. Plans are frozen from the protocols committed
 * before execution; the outcome is re-evaluated here from the measured metrics.
 */
export const GFM_SCOPE = "registered_catalogue_experiment";
export const GFM_ROLE = "gfm-experiment-report";
/** Session 02 reference-study experiments (#132..#137). */
export const SESSION02_EXPERIMENTS = ["GF-M19", "GF-M20", "GF-M21", "GF-M22", "GF-M23", "GF-M24"];
/** Session 02 synthetic-population experiments (#197..#204); unmeasurable metrics are registered unavailable. */
export const SESSION02_SYNTHETIC_EXPERIMENTS = ["GF-M85", "GF-M86", "GF-M87", "GF-M88", "GF-M89", "GF-M90", "GF-M91", "GF-M92"];
/** Session 03 (s03) experiments, admitted through the same contracts from their own protocols. */
export const SESSION03_EXPERIMENTS = ["GF-M17", "GF-M18", "GF-M25", "GF-M26", "GF-M27", "GF-M28", "GF-M29", "GF-M30", "GF-M31", "GF-M32",
  "GF-M38", "GF-M42", "GF-M43", "GF-M44", "GF-M45", "GF-M46", "GF-M47", "GF-M48", "GF-M49", "GF-M77", "GF-M78", "GF-M79", "GF-M80",
  "GF-M81", "GF-M82", "GF-M83", "GF-M84"];
/** The required set. The protocol folder must equal it exactly: an omitted protocol and an unregistered one
 * both fail admission, so discovery can neither drop an experiment nor admit one nobody registered. */
export const REGISTERED_EXPERIMENTS = [...SESSION02_EXPERIMENTS, ...SESSION02_SYNTHETIC_EXPERIMENTS, ...SESSION03_EXPERIMENTS].sort();
if (new Set(REGISTERED_EXPERIMENTS).size !== REGISTERED_EXPERIMENTS.length) throw new Error("gfm_registry_duplicate");
/** A protocol may register a descriptive metric as unavailable for its population; the reason is mandatory. */
const UNAVAILABLE = /^unavailable: \S/;

type Protocol = {
  experimentId: string; version: string; modelDefinitionId: string; declaredBeforeExecution: boolean;
  population: { study: string; inputSha256: string; caseIds: string[] };
  criteria: ExperimentPlan["criteria"]; descriptiveMetrics: { metricId: string; unit: string; availability?: string }[];
  computeBounds: { wallSeconds: number; cpuSeconds: number; memoryBytes: number; gpuCount: number };
  dataSplit: { train: unknown[]; validation: unknown[] };
};
type Report = {
  experimentId: string; experimentVersion: string; modelDefinitionId: string; protocolSha256: string; status: string;
  criteria: ExperimentPlan["criteria"]; criterionOutcomes: Record<string, string>; metrics: ExperimentResult["metrics"];
  population: { inputSha256: string; modelExecutions: number }; proof: string; privacy: string; limitations: string[];
  /** Why each null metric has no value: registered unavailable by the protocol, or unmeasurable in this execution. */
  unavailableMetrics?: Record<string, { source: "protocol" | "execution"; reason: string }>;
  environment?: { python?: string; implementation?: string };
};

export function loadProtocols(folder: string) {
  const names = readdirSync(folder).filter(name => name.endsWith(".json")).map(name => name.slice(0, -5)).sort();
  const missing = REGISTERED_EXPERIMENTS.filter(id => !names.includes(id));
  if (missing.length) throw new Error(`gfm_protocol_missing:${missing.join(",")}`);
  const unregistered = names.filter(id => !REGISTERED_EXPERIMENTS.includes(id));
  if (unregistered.length) throw new Error(`gfm_protocol_unregistered:${unregistered.join(",")}`);
  return REGISTERED_EXPERIMENTS.map(id => {
    const bytes = readFileSync(join(folder, `${id}.json`));
    const protocol = JSON.parse(bytes.toString("utf8")) as Protocol;
    if (protocol.experimentId !== id || protocol.declaredBeforeExecution !== true || protocol.dataSplit.train.length
        || protocol.dataSplit.validation.length || !protocol.criteria.length
        || protocol.descriptiveMetrics.some(d => d.availability !== undefined && !UNAVAILABLE.test(d.availability))) {
      throw new Error(`gfm_protocol_invalid:${id}`);
    }
    return { protocol, bytes };
  });
}

/** `pythonVersion` is the admitting run's own `python --version` output, which its environment digest records. */
export function validateReport(report: Report, protocol: Protocol, protocolSha256: string, plan: ExperimentPlan, pythonVersion?: string) {
  // The report must come from the interpreter whose identity the admitted result records.
  if (pythonVersion !== undefined && `Python ${report.environment?.python}` !== pythonVersion.trim()) {
    throw new Error(`gfm_environment_mismatch:${protocol.experimentId}`);
  }
  const registered = [...protocol.criteria.map(c => c.metricId), ...protocol.descriptiveMetrics.map(d => d.metricId)].sort();
  if (report.experimentId !== protocol.experimentId || report.experimentVersion !== protocol.version
      || report.modelDefinitionId !== protocol.modelDefinitionId || report.protocolSha256 !== protocolSha256
      || report.population.inputSha256 !== protocol.population.inputSha256 || report.population.modelExecutions < protocol.population.caseIds.length
      || JSON.stringify(report.criteria) !== JSON.stringify(protocol.criteria) || report.proof !== "not_run" || report.privacy !== "not_run"
      || JSON.stringify(report.metrics.map(m => m.id).sort()) !== JSON.stringify(registered)) {
    throw new Error(`gfm_report_mismatch:${protocol.experimentId}`);
  }
  const units = new Map([...protocol.criteria.map(c => [c.metricId, c.unit] as const), ...protocol.descriptiveMetrics.map(d => [d.metricId, d.unit] as const)]);
  if (report.metrics.some(m => units.get(m.id) !== m.unit)) throw new Error(`gfm_metric_unit:${protocol.experimentId}`);
  // Every null metric must be explained, and nothing else may be: by the protocol's registered unavailability (the
  // reason is the protocol's own text), or by this execution for a metric the protocol expected to measure (a criterion
  // then evaluates as inconclusive, which is preserved). A null with no reason was never measured: invalid evidence.
  const declared = new Map(protocol.descriptiveMetrics.filter(d => d.availability !== undefined).map(d => [d.metricId, d.availability!] as const));
  const reasons = report.unavailableMetrics ?? {};
  const nulls = report.metrics.filter(m => m.value === null).map(m => m.id).sort();
  for (const m of report.metrics) {
    const reason = reasons[m.id];
    if (m.value !== null) {
      if (declared.has(m.id) || reason) throw new Error(`gfm_metric_unavailable_measured:${protocol.experimentId}:${m.id}`);
      continue;
    }
    const explained = declared.has(m.id)
      ? reason?.source === "protocol" && reason.reason === declared.get(m.id)
      : reason?.source === "execution" && typeof reason.reason === "string" && reason.reason.trim().length > 0;
    if (!explained || m.denominator !== null || m.interval !== null) throw new Error(`gfm_metric_unmeasured:${protocol.experimentId}:${m.id}`);
  }
  if (JSON.stringify(Object.keys(reasons).sort()) !== JSON.stringify(nulls)) throw new Error(`gfm_report_mismatch:${protocol.experimentId}`);
  // The outcome is recomputed from the shared domain rule, never copied from the producer.
  const status = evaluate(plan, report.metrics);
  if (status !== report.status) throw new Error(`gfm_outcome_mismatch:${protocol.experimentId}`);
  return status;
}

/** The admitted result keeps each unavailable metric's reason beside its null value. */
export function unavailableLimitations(report: Pick<Report, "unavailableMetrics">) {
  return Object.entries(report.unavailableMetrics ?? {}).map(([id, { source, reason }]) => `metric ${id} has no value (${source}): ${reason}`);
}

export async function admitGfmExperiments(opts: {
  runs: ManifestRepository; evidence: EvidenceRepository; context: Admission;
  scope: { tenantId: string; projectId: string }; sourceRevision: string; sourceDigest: string; environmentDigest: string; policy: string;
  engine: RunManifest["body"]["engine"]; protocols: string; output: string; observe: () => string; pythonVersion: string;
}) {
  const { runs, evidence, context, scope, sourceRevision, sourceDigest, environmentDigest, output } = opts;
  const frozen = [];
  for (const { protocol, bytes } of loadProtocols(opts.protocols)) {
    const protocolSha256 = await bytesDigest(bytes);
    const parameters = { scope: GFM_SCOPE, experimentId: protocol.experimentId, protocolSha256,
      populationInputSha256: protocol.population.inputSha256, population: protocol.population.caseIds };
    const bounds = protocol.computeBounds;
    const manifest = await runs.admit(context, await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
      modelDefinitionId: protocol.modelDefinitionId, modelVersionId: `${protocol.experimentId}-${protocol.version}`,
      numericalSemanticsId: protocol.experimentId, sourceRevision, sourceDigest, environmentDigest, engine: opts.engine,
      datasets: [], transforms: [], parameters, policies: [opts.policy], requestedAssurance: "none",
      ceilings: { cpuSeconds: bounds.cpuSeconds, memoryBytes: bounds.memoryBytes, wallSeconds: bounds.wallSeconds,
        artifactBytes: 2 ** 20, gpuCount: bounds.gpuCount, spendingMicros: "0" },
    }));
    const plan = { schemaVersion: DOMAIN_VERSION, id: protocol.experimentId, version: protocol.version, scope,
      manifestId: manifest.manifestId, criteria: protocol.criteria, requiredArtifactRoles: [GFM_ROLE], requiredSuite: false } as ExperimentPlan;
    const criteriaDigest = await evidence.registerPlan(context, plan);
    const startedAt = new Date().toISOString();
    const attempt = runs.attempt(context, { id: `${protocol.experimentId}-attempt-1`, runId: protocol.experimentId,
      manifestId: manifest.manifestId, parentAttemptId: null, createdAt: startedAt });
    frozen.push({ protocol, protocolSha256, parameters, manifest, plan, criteriaDigest, startedAt, attempt });
  }
  const reports = opts.observe();
  return Promise.all(frozen.map(async ({ protocol, protocolSha256, parameters, manifest, plan, criteriaDigest, startedAt, attempt }) => {
    const bytes = readFileSync(join(reports, `${protocol.experimentId}.json`));
    const report = JSON.parse(bytes.toString("utf8")) as Report;
    const status = validateReport(report, protocol, protocolSha256, plan, opts.pythonVersion);
    const completedAt = new Date().toISOString();
    const artifact = { id: `gfm-experiment-${protocol.experimentId}`, bytes: bytes.length, sha256: await bytesDigest(bytes), mediaType: "application/json" };
    const receipt = await runs.recordOutput(context, { id: `${protocol.experimentId}-receipt-1`, scope, manifestId: manifest.manifestId,
      runId: protocol.experimentId, attemptId: attempt.id, modelVersionId: `${protocol.experimentId}-${protocol.version}`, artifact, createdAt: completedAt }, bytes);
    const id = `${protocol.experimentId}-result-1`;
    await evidence.ingest(context, { schemaVersion: DOMAIN_VERSION, id, experimentId: protocol.experimentId, experimentVersion: protocol.version, scope,
      wire: { schemaVersion: CONTRACT_VERSION, runId: protocol.experimentId, sourceRevision, status },
      attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest,
      dataVersions: [], configurationDigest: await digest("configuration", parameters), criteriaDigest,
      processExitCode: 0, startedAt, completedAt, suite: null, metrics: report.metrics,
      artifacts: [{ role: GFM_ROLE, receiptId: receipt.id }],
      states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: [...report.limitations, ...unavailableLimitations(report)] });
    writeFileSync(join(output, `${artifact.id}.json`), bytes, { flag: "wx" });
    return { id, experimentId: protocol.experimentId, status, manifest, receipt, evidence: evidence.export(context, id, () => true) };
  }));
}
