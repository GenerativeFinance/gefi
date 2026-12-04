import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOMAIN_VERSION, bytesDigest, digest, type Admission } from "../packages/schemas/src/domain/common.ts";
import { evaluate, type EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";
import { buildManifest, type ManifestRepository, type RunManifest } from "../packages/schemas/src/domain/manifests.ts";
import { CONTRACT_VERSION } from "../packages/schemas/src/service-contracts.ts";

/** Session 02 GF-M19..GF-M24 and Session 03 catalogue experiments, admitted through the shared #73
 * ExperimentPlan/ExperimentResult contracts. Plans are frozen from the protocols committed
 * before execution; the outcome is re-evaluated here from the measured metrics.
 */
export const GFM_SCOPE = "registered_catalogue_experiment";
export const GFM_ROLE = "gfm-experiment-report";
const SESSION02 = ["GF-M19", "GF-M20", "GF-M21", "GF-M22", "GF-M23", "GF-M24"];
/** Session 03 (s03) experiments, admitted through the same contracts from their own protocols. */
export const SESSION03_EXPERIMENTS = ["GF-M17", "GF-M18", "GF-M25", "GF-M26", "GF-M27", "GF-M28", "GF-M29", "GF-M30", "GF-M31", "GF-M32",
  "GF-M38", "GF-M42", "GF-M43", "GF-M44", "GF-M45", "GF-M46", "GF-M47", "GF-M48", "GF-M49", "GF-M77", "GF-M78", "GF-M79", "GF-M80",
  "GF-M81", "GF-M82", "GF-M83", "GF-M84"];
const EXPERIMENTS = [...SESSION02, ...SESSION03_EXPERIMENTS].sort();

type Protocol = {
  experimentId: string; version: string; modelDefinitionId: string; declaredBeforeExecution: boolean;
  population: { study: string; inputSha256: string; caseIds: string[] };
  criteria: ExperimentPlan["criteria"]; descriptiveMetrics: { metricId: string; unit: string }[];
  computeBounds: { wallSeconds: number; cpuSeconds: number; memoryBytes: number; gpuCount: number };
  dataSplit: { train: unknown[]; validation: unknown[] };
};
type Report = {
  experimentId: string; experimentVersion: string; modelDefinitionId: string; protocolSha256: string; status: string;
  criteria: ExperimentPlan["criteria"]; criterionOutcomes: Record<string, string>; metrics: ExperimentResult["metrics"];
  population: { inputSha256: string; modelExecutions: number }; proof: string; privacy: string; limitations: string[];
};

export function loadProtocols(folder: string) {
  const names = readdirSync(folder).filter(name => name.endsWith(".json")).sort();
  if (JSON.stringify(names) !== JSON.stringify(EXPERIMENTS.map(id => `${id}.json`))) throw new Error("gfm_protocol_coverage");
  return EXPERIMENTS.map(id => {
    const bytes = readFileSync(join(folder, `${id}.json`));
    const protocol = JSON.parse(bytes.toString("utf8")) as Protocol;
    if (protocol.experimentId !== id || protocol.declaredBeforeExecution !== true || protocol.dataSplit.train.length
        || protocol.dataSplit.validation.length || !protocol.criteria.length) throw new Error(`gfm_protocol_invalid:${id}`);
    return { protocol, bytes };
  });
}

export function validateReport(report: Report, protocol: Protocol, protocolSha256: string, plan: ExperimentPlan) {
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
  // The outcome is recomputed from the shared domain rule, never copied from the producer.
  const status = evaluate(plan, report.metrics);
  if (status !== report.status) throw new Error(`gfm_outcome_mismatch:${protocol.experimentId}`);
  return status;
}

export async function admitGfmExperiments(opts: {
  runs: ManifestRepository; evidence: EvidenceRepository; context: Admission;
  scope: { tenantId: string; projectId: string }; sourceRevision: string; sourceDigest: string; environmentDigest: string; policy: string;
  engine: RunManifest["body"]["engine"]; protocols: string; output: string; observe: () => string;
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
    const status = validateReport(report, protocol, protocolSha256, plan);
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
      states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: report.limitations });
    writeFileSync(join(output, `${artifact.id}.json`), bytes, { flag: "wx" });
    return { id, experimentId: protocol.experimentId, status, manifest, receipt, evidence: evidence.export(context, id, () => true) };
  }));
}
