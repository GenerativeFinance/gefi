import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOMAIN_VERSION, bytesDigest, canonical, digest, type Admission } from "../packages/schemas/src/domain/common.ts";
import type { EvidenceRepository, ExperimentPlan } from "../packages/schemas/src/domain/evidence.ts";
import { buildManifest, type ManifestRepository, type RunManifest } from "../packages/schemas/src/domain/manifests.ts";
import {
  NUMERICAL_CONFORMANCE_SCOPE, numericalConformanceId, numericalUnits, requireMatchingNumericalUnits, type NumericalContextPath,
} from "../packages/schemas/src/domain/numerical-evidence.ts";
import { CONTRACT_VERSION } from "../packages/schemas/src/service-contracts.ts";
import plans from "./financial-owner-reference-plans.json";
import { validateQuoteReference } from "./quote-iv-reference-admission.mts";
import { validateVarianceCurveReference, withoutCurveExecutionTiming } from "./variance-curve-reference-admission.mts";

const role = "owner-reference-report";
type Plan = typeof plans[number];
type Profile = {
  profile: string; producer: string; fixture_sha256: string; status: string; scope: string;
  archived_observations_sha256?: string; experiment_id?: string;
  experiment_status: string; proof_status: string; privacy_status: string;
  protocol: { protocol_digest: string; splits: { train: string[]; validation: string[]; test: string[] }; excluded: unknown[] };
  observations: { id: string; input?: unknown; observed?: Record<string, unknown> }[];
  metrics: Record<string, { unit: string; matched: number; denominator: number }>;
} & Pick<Parameters<typeof validateQuoteReference>[0], "archived_differences_sha256" | "replay_runtime">
  & Partial<ReturnType<typeof validateQuoteReference>>;

// Where a frozen study input carries its money context; every result reports it at its root.
const FROZEN_INPUT_UNIT_PATHS = new Set<string | null>(["", "/market", "/quoteArtifact", "/transaction", "/forecast/transaction", "/performance", "/operating",
  "/allocation", "/stepup/allocation", "/separation", "/project", "/debt",
  "/baseForecast/transaction", "/sensitivity/baseForecast/transaction"]);

function validateFrozenStudyUnits(plan: Plan, profile: Profile) {
  const binding = plan.unitBinding;
  if (!binding) return;
  const { inputPath, resultPath, experimentId, algorithmVersion, unitlessOutcomes } = binding;
  // A null input path binds the model identity only: these producers report token base units,
  // peg-relative basis points or tagged dimensions, or (GF-M23/24) carry their money context inside
  // a nested debt schedule rather than at a declared numerical context path. GF-M54..M60 report bar
  // indices, fractional returns, per-100 prices or a quote currency nested in the pair, so bind identity only.
  if (profile.archived_observations_sha256 !== plan.archivedObservationsSha256 || profile.experiment_id !== experimentId
      || (inputPath !== null && !FROZEN_INPUT_UNIT_PATHS.has(inputPath)) || resultPath !== "") {
    throw new Error("owner_reference_model_binding_mismatch");
  }
  for (const { id, input, observed } of profile.observations) {
    const inputUnits = inputPath === null ? null : numericalUnits(input, inputPath as NumericalContextPath);
    if (!observed || typeof observed !== "object" || Array.isArray(observed)) throw new Error("owner_reference_model_binding_mismatch");
    const unitless = Object.entries(unitlessOutcomes).find(([caseId]) => caseId === id)?.[1];
    if (unitless) {
      const fields = Object.entries(unitless);
      const outcome = plan.comparisonPolicy?.kind === "timed_variance_curve" ? withoutCurveExecutionTiming(observed) : observed;
      if (Object.keys(outcome).length !== fields.length || fields.some(([key, expected]) => outcome[key] !== expected)) {
        throw new Error("owner_reference_unitless_outcome_mismatch");
      }
      continue;
    }
    if (observed.model !== experimentId || observed.modelVersion !== algorithmVersion || observed.experimentStatus !== "not_run") {
      throw new Error("owner_reference_model_binding_mismatch");
    }
    if (inputUnits) requireMatchingNumericalUnits(inputUnits, observed, resultPath);
  }
}

export function validateOwnerReferenceReport(raw: unknown, sourceRevision: string): Profile[] {
  const report = raw as { source_revision?: string; profiles?: Profile[] } | null;
  if (report?.source_revision !== sourceRevision || !Array.isArray(report.profiles) || report.profiles.length !== plans.length) {
    throw new Error("owner_reference_source_or_study_coverage");
  }
  return plans.map(plan => {
    let profile = report.profiles!.find(row => row?.profile === plan.id);
    if (!profile || profile.producer !== plan.producer || profile.fixture_sha256 !== plan.fixtureSha256
        || profile.scope !== "public_synthetic_reference" || profile.experiment_status !== "not_run"
        || profile.proof_status !== "not_run" || profile.privacy_status !== "not_run" || profile.status !== "passed"
        || profile.protocol?.protocol_digest !== plan.protocolDigest
        || JSON.stringify(profile.protocol.splits.test) !== JSON.stringify(plan.population)
        || profile.protocol.splits.train.length || profile.protocol.splits.validation.length || profile.protocol.excluded.length) {
      throw new Error("owner_reference_protocol_or_outcome_mismatch");
    }
    if (!Array.isArray(profile.observations) || JSON.stringify(profile.observations.map(row => row.id).sort()) !== JSON.stringify([...plan.population].sort())) {
      throw new Error("owner_reference_case_coverage");
    }
    validateFrozenStudyUnits(plan, profile);
    if (plan.archivedDifferencesSha256 && profile.archived_differences_sha256 !== plan.archivedDifferencesSha256) {
      throw new Error("owner_reference_difference_receipt_mismatch");
    }
    if (plan.comparisonPolicy) {
      const validate = plan.comparisonPolicy.kind === "timed_variance_curve" ? validateVarianceCurveReference : validateQuoteReference;
      profile = { ...profile, ...validate(profile, plan) };
    }
    const checks = Object.entries(plan.metrics);
    if (!profile.metrics || Object.keys(profile.metrics).length !== checks.length || checks.some(([name, criterion]) => {
      const observed = profile.metrics[name];
      return observed?.unit !== criterion.unit || observed.denominator !== criterion.denominator || observed.matched !== criterion.denominator;
    })) throw new Error("owner_reference_metric_mismatch");
    if (plan.completeObservationsSha256 &&
        createHash("sha256").update(canonical(profile.observations)).digest("hex") !== plan.completeObservationsSha256) {
      throw new Error("owner_reference_complete_observations_mismatch");
    }
    return profile;
  });
}

const metricId = (name: string) => name.replaceAll(".", "-");
const criteriaFor = (plan: Plan): ExperimentPlan["criteria"] => Object.entries(plan.metrics).map(([name, item]) => ({
  id: metricId(name), metricId: metricId(name), unit: "comparisons", operator: "eq", threshold: item.denominator,
  description: `Match every registered ${name} reference observation with declared unit ${item.unit}`,
}));

export async function admitOwnerReferenceStudies(opts: {
  runs: ManifestRepository; evidence: EvidenceRepository; context: Admission;
  scope: { tenantId: string; projectId: string }; sourceRevision: string; sourceDigest: string; environmentDigest: string; policy: string;
  engine: RunManifest["body"]["engine"]; output: string; observe: () => string;
}) {
  const { runs, evidence, context, scope, sourceRevision, sourceDigest, environmentDigest, output } = opts;
  const admissions = [];
  for (const plan of plans) {
    const parameters = { scope: NUMERICAL_CONFORMANCE_SCOPE, producer: plan.producer,
      ...(plan.comparisonPolicy ? { comparisonPolicy: plan.comparisonPolicy } : {}),
      profile: plan.id, fixtureSha256: plan.fixtureSha256, protocolDigest: plan.protocolDigest, population: plan.population,
      ...(plan.unitBinding ? { archivedObservationsSha256: plan.archivedObservationsSha256, unitBinding: plan.unitBinding } : {}),
      ...(plan.archivedDifferencesSha256 ? { archivedDifferencesSha256: plan.archivedDifferencesSha256 } : {}),
      ...(plan.completeObservationsSha256 ? { completeObservationsSha256: plan.completeObservationsSha256 } : {}),
      observationUnits: Object.fromEntries(Object.entries(plan.metrics).map(([name, metric]) => [name, metric.unit])) };
    const manifest = await runs.admit(context, await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
      modelDefinitionId: plan.modelDefinitionId, modelVersionId: plan.id, numericalSemanticsId: plan.id,
      sourceRevision, sourceDigest, environmentDigest, engine: opts.engine, datasets: [], transforms: [], parameters,
      policies: [opts.policy], requestedAssurance: "none",
      ceilings: { cpuSeconds: 120, memoryBytes: 2 ** 30, wallSeconds: 120, artifactBytes: 2 ** 20, gpuCount: 0, spendingMicros: "0" },
    }));
    const studyId = numericalConformanceId(plan.id);
    const criteriaDigest = await evidence.registerPlan(context, { schemaVersion: DOMAIN_VERSION, id: studyId, version: "v1",
      scope, manifestId: manifest.manifestId, criteria: criteriaFor(plan), requiredArtifactRoles: [role], requiredSuite: false });
    const configurationDigest = await digest("configuration", parameters);
    const startedAt = new Date().toISOString();
    const attempt = runs.attempt(context, { id: `${studyId}-attempt`, runId: studyId, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: startedAt });
    admissions.push({ manifest, studyId, criteriaDigest, configurationDigest, startedAt, attempt });
  }
  const report = validateOwnerReferenceReport(JSON.parse(readFileSync(opts.observe(), "utf8")), sourceRevision);
  return Promise.all(admissions.map(async ({ manifest, studyId, criteriaDigest, configurationDigest, startedAt, attempt }, index) => {
    const profile = report[index];
    const bytes = Buffer.from(JSON.stringify(profile, null, 2) + "\n");
    const completedAt = new Date().toISOString();
    const artifact = { id: `owner-model-study-${profile.profile}`, bytes: bytes.length, sha256: await bytesDigest(bytes), mediaType: "application/json" };
    const receipt = await runs.recordOutput(context, { id: `${studyId}-receipt`, scope, manifestId: manifest.manifestId,
      runId: studyId, attemptId: attempt.id, modelVersionId: profile.profile, artifact, createdAt: completedAt }, bytes);
    const id = `${studyId}-result`;
    await evidence.ingest(context, { schemaVersion: DOMAIN_VERSION, id, experimentId: studyId, experimentVersion: "v1", scope,
      wire: { schemaVersion: CONTRACT_VERSION, runId: studyId, sourceRevision, status: "passed" },
      attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest,
      dataVersions: [], configurationDigest, criteriaDigest, processExitCode: 0, startedAt, completedAt, suite: null,
      metrics: Object.entries(profile.metrics).map(([name, value]) => ({
        id: metricId(name), value: value.matched, unit: "comparisons", denominator: value.denominator, interval: null,
      })), artifacts: [{ role, receiptId: receipt.id }], states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Public synthetic model references. No full catalogue experiment, proof, privacy or financial-use decision."],
    });
    writeFileSync(join(output, `${artifact.id}.json`), bytes, { flag: "wx" });
    return { id, profile: profile.profile, manifest, receipt, evidence: evidence.export(context, id, () => true) };
  }));
}
