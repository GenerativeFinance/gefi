import { immutable, type Admission } from "../packages/schemas/src/domain/common.ts";
import type { EvidenceRepository, ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";
import type { ManifestRepository } from "../packages/schemas/src/domain/manifests.ts";
import { validateRegistry } from "../packages/schemas/src/domain/models.ts";
import { NUMERICAL_CONFORMANCE_SCOPE } from "../packages/schemas/src/domain/numerical-evidence.ts";
import { GFM_SCOPE } from "./gfm-experiment-admission.mts";
import type { GfmReplay } from "./gfm-replay.mts";
import type { DeclarationCheck } from "./model-declarations.mts";
import type { RegisteredStudy } from "./registered-studies.mts";

/**
 * Coverage view for #73/#81: model -> producer version -> protocol -> attempt -> result -> artifacts, built only from
 * results admitted in this run and read back through the evidence and manifest repositories.
 *
 * Five things are kept apart because none implies another:
 * - referenceStudies: frozen hand-derived reference checks replayed for the producer (arithmetic conformance);
 * - experiment: the pre-registered catalogue experiment and every admitted attempt, with its own outcome;
 * - admittedVersion: a registry model version accepted by Session 01; never inferred here;
 * - availability: the published catalogue state and the effective state, which only activation can change;
 * - proof: the proof capability, which these deterministic experiments do not provide.
 * A model is never shown as passed because a Python module exists: `evidenceState` comes from admitted results only.
 */
export const COVERAGE_VIEW = "experiment-coverage-v1";

export type CoverageInput = {
  catalogue: unknown; context: Admission; runs: ManifestRepository; evidence: EvidenceRepository; sourceRevision: string;
  /** Results of frozen reference studies (numerical conformance scope). */
  referenceResultIds: readonly string[];
  /** Results of registered GF-M catalogue experiments, every attempt included. */
  experimentResultIds: readonly string[];
  /** Registration facts read from each experiment's protocol file. */
  protocols: Record<string, { registeredBy: string; registeredAt: string; issue: number }>;
  /** Replay of each experiment result's report in this run (#91), by result id. Absent means not replayed. */
  replays?: Record<string, GfmReplay>;
  /** Model-version declarations checked in this run (model-declarations.mts). Absent means not checked. */
  declarations?: readonly DeclarationCheck[];
  /** Registered research studies discovered in this run (registered-studies.mts). Absent means not discovered. */
  studies?: readonly RegisteredStudy[];
};

type Status = ExperimentResult["wire"]["status"];

function artifacts(input: CoverageInput, result: ExperimentResult) {
  return result.artifacts.map(({ role, receiptId }) => {
    const receipt = input.runs.receipt(input.context, receiptId);
    if (receipt.attemptId !== result.attemptId || receipt.manifestId !== result.manifestId) throw new Error(`coverage_receipt_mismatch:${result.id}`);
    return { role, receiptId, sha256: receipt.artifact.sha256, bytes: receipt.artifact.bytes, mediaType: receipt.artifact.mediaType };
  });
}

function read(input: CoverageInput, id: string, scope: string) {
  const result = input.evidence.get(input.context, id);
  const manifest = input.runs.get(input.context, result.manifestId);
  if (manifest.body.sourceRevision !== input.sourceRevision || result.wire.sourceRevision !== input.sourceRevision) {
    throw new Error(`coverage_source_mismatch:${id}`);
  }
  if (manifest.body.parameters.scope !== scope) throw new Error(`coverage_scope_mismatch:${id}`);
  if (result.environmentDigest !== manifest.body.environmentDigest) throw new Error(`coverage_environment_mismatch:${id}`);
  return { result, manifest };
}

export function experimentCoverage(input: CoverageInput) {
  const catalogue = validateRegistry(input.catalogue);
  const byDefinition = new Map(catalogue.map(model => [model.id, model]));
  for (const ids of [input.referenceResultIds, input.experimentResultIds]) {
    if (new Set(ids).size !== ids.length) throw new Error("coverage_duplicate_result");
  }

  const references = new Map<string, object[]>();
  // Reference studies of shared components (for example the cash kernel) are not catalogue models: list them apart.
  const sharedComponents: object[] = [];
  for (const id of input.referenceResultIds) {
    const { result, manifest } = read(input, id, NUMERICAL_CONFORMANCE_SCOPE);
    const study = { studyId: String(manifest.body.parameters.profile ?? manifest.body.modelVersionId), resultId: result.id,
      status: result.wire.status, attemptId: result.attemptId, manifestId: result.manifestId, artifacts: artifacts(input, result) };
    if (!byDefinition.has(manifest.body.modelDefinitionId)) {
      sharedComponents.push({ componentId: manifest.body.modelDefinitionId, ...study });
      continue;
    }
    references.set(manifest.body.modelDefinitionId, [...(references.get(manifest.body.modelDefinitionId) ?? []), study]);
  }

  const experiments = new Map<string, ReturnType<typeof attemptOf>[]>();
  function attemptOf(id: string) {
    const { result, manifest } = read(input, id, GFM_SCOPE);
    const definition = byDefinition.get(manifest.body.modelDefinitionId);
    // An experiment result can only describe the model whose catalogue entry names that experiment.
    if (!definition || definition.experimentId !== result.experimentId || manifest.body.parameters.experimentId !== result.experimentId) {
      throw new Error(`coverage_model_mismatch:${id}`);
    }
    const parameters = manifest.body.parameters as Record<string, unknown>;
    return {
      definitionId: definition.id,
      producer: { ...(parameters.producer as object), engineId: manifest.body.engine.id, sha256: manifest.body.engine.sha256,
        modelVersionId: manifest.body.modelVersionId },
      protocol: { version: result.experimentVersion, sha256: String(parameters.protocolSha256), ...input.protocols[result.experimentId] },
      measurement: parameters.measurement ?? null,
      attempt: { id: result.attemptId, parentAttemptId: result.parentAttemptId, manifestId: result.manifestId },
      result: {
        id: result.id, status: result.wire.status as Status, computation: result.states.computation, criteriaDigest: result.criteriaDigest,
        metrics: result.metrics, limitations: result.limitations,
        unmeasuredMetricIds: result.metrics.filter(metric => metric.value === null).map(metric => metric.id),
      },
      artifacts: artifacts(input, result),
      environment: { digest: result.environmentDigest, source: manifest.body.sourceRevision, sourceDigest: manifest.body.sourceDigest },
      replay: replayOf(result),
    };
  }
  // Retrieval and replay of the report are facts about the evidence, separate from the experiment outcome.
  function replayOf(result: ExperimentResult) {
    const replay = input.replays?.[result.id];
    if (!replay) return { state: "not_replayed" as const };
    // The replay must be of this attempt's own receipt, and its classification must be what its receipt supports.
    const consistent = replay.classification === "exact_reproduction"
      ? replay.receipt.mode === "exact_replay" && replay.receipt.status === "passed" && replay.receipt.outputMatch === true
      : replay.receipt.mode === "approximate_rerun" && replay.receipt.status === "inconclusive" && replay.wallClockMetrics.length > 0;
    if (replay.resultId !== result.id || replay.receipt.originalAttemptId !== result.attemptId || replay.receipt.originalReceiptId !== replay.receiptId
        || !result.artifacts.some(a => a.receiptId === replay.receiptId) || !consistent) {
      throw new Error(`coverage_replay_mismatch:${result.id}`);
    }
    return { state: replay.classification, mode: replay.receipt.mode, status: replay.receipt.status, reason: replay.receipt.reason,
      outputMatch: replay.receipt.outputMatch, newAttemptId: replay.receipt.newAttemptId, wallClockMetrics: replay.wallClockMetrics,
      retrieval: replay.retrieval };
  }
  for (const id of input.experimentResultIds) {
    const attempt = attemptOf(id);
    if (!input.protocols[input.evidence.get(input.context, id).experimentId]) throw new Error(`coverage_protocol_missing:${id}`);
    experiments.set(attempt.definitionId, [...(experiments.get(attempt.definitionId) ?? []), attempt]);
  }

  // A declaration names a version; only one of the admitted version may cite the admitted experiment result.
  for (const declaration of input.declarations ?? []) {
    if (!byDefinition.has(declaration.modelDefinitionId)) throw new Error(`coverage_declaration_unknown_model:${declaration.file}`);
  }
  const models = catalogue.map(model => {
    const attempts = experiments.get(model.id) ?? [];
    // The current attempt is the one no retry supersedes; earlier attempts stay listed with their own outcomes.
    const superseded = new Set(attempts.map(a => a.attempt.parentAttemptId).filter(Boolean));
    const current = attempts.filter(a => !superseded.has(a.attempt.id));
    if (current.length > 1) throw new Error(`coverage_ambiguous_attempt:${model.experimentId}`);
    const latest = current[0];
    const studies = references.get(model.id) ?? [];
    const declaredVersions = (input.declarations ?? []).filter(d => d.modelDefinitionId === model.id).map(d => {
      if (d.relation !== "no_registered_experiment" && (d.experimentId !== model.experimentId || d.admittedModelVersionId !== (latest?.producer.modelVersionId ?? null))) {
        throw new Error(`coverage_declaration_mismatch:${d.file}`);
      }
      return { file: d.file, sha256: d.sha256, version: d.version, modelVersionId: d.modelVersionId, relation: d.relation,
        citesAdmittedResult: d.relation === "admitted_version", revision: d.revision, producerPin: d.producer.pin,
        importClosure: d.closure === null ? "not_pinned" as const : d.closure.complete ? "complete" as const : "incomplete" as const,
        missingImports: d.closure?.missing ?? [] };
    });
    // A registered study's recorded outcome is shown beside the admitted experiment, never merged into it.
    const registeredStudies = (input.studies ?? []).filter(study => study.catalogueExperimentId === model.experimentId).map(study => ({
      studyId: study.studyId, experimentId: study.experimentId, protocolSha256: study.protocolSha256, registeredAt: study.registeredAt,
      outcome: study.outcome, attempts: study.attempts.map(a => ({ file: a.file, stage: a.stage, recordedStatus: a.recordedStatus,
        sha256: a.sha256, protocolBinding: a.protocolBinding, protocolDigest: a.protocolDigest, contractVerified: a.contract !== null })),
      admission: study.admission,
    }));
    const evidenceState = latest ? `experiment_${latest.result.status}` as const
      : studies.length ? "reference_studies_only" as const : "no_admitted_evidence" as const;
    return {
      definitionId: model.id, experimentId: model.experimentId, name: model.name, family: model.family,
      evidenceState,
      producer: latest?.producer ?? null,
      referenceStudies: studies,
      declaredVersions,
      registeredStudies,
      experiment: latest ? {
        protocol: latest.protocol, measurement: latest.measurement, status: latest.result.status,
        current: { attempt: latest.attempt, result: latest.result, artifacts: latest.artifacts, environment: latest.environment, replay: latest.replay },
        attempts: attempts.map(a => ({ attempt: a.attempt, resultId: a.result.id, status: a.result.status, replay: a.replay.state })),
      } : null,
      admittedVersion: { status: "not_admitted" as const, reason: "requires_registry_model_version_activation" as const },
      availability: {
        catalogue: model.availability, catalogueExperimentStatus: model.initialExperimentStatus,
        effective: model.availability === "implemented" ? "requires_project_activation" as const : "unavailable" as const,
        reason: model.availability === "implemented" ? "requires_project_activation" as const : "model_not_activated" as const,
      },
      proof: { capability: "unsupported_complete_workload" as const, state: "not_run" as const },
    };
  });
  const count = (state: string) => models.filter(model => model.evidenceState === state).length;
  // An admitted experiment and a registered study of the same model answer separate questions, so their recorded
  // outcomes can differ either way (experiment passed / study failed, or experiment failed / study passed). Every
  // differing pair is named here with both outcomes; neither outcome is changed, merged or ranked. Only outcomes both
  // sides recorded are compared: a study with no outcome, or whose attempt recorded no status, is not a disagreement.
  // Models keep catalogue order and studies are sorted by id, so the list does not depend on discovery order.
  const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  const studyOutcomeDisagreements = models.flatMap(model => {
    const experiment = model.experiment;
    if (!experiment) return [];
    const studies = model.registeredStudies.flatMap(study => {
      const status = study.outcome?.recordedStatus;
      if (typeof status !== "string" || status === experiment.status) return [];
      return [{ studyId: study.studyId, experimentId: study.experimentId, protocolSha256: study.protocolSha256, attempt: study.outcome!.attempt,
        kind: study.outcome!.kind, status, direction: `experiment_${experiment.status}_study_${status}` }];
    }).sort((a, b) => order(a.studyId, b.studyId) || order(a.experimentId, b.experimentId) || order(a.protocolSha256, b.protocolSha256));
    return studies.length ? [{ definitionId: model.definitionId, experimentId: model.experimentId,
      experiment: { status: experiment.status, resultId: experiment.current.result.id, protocolSha256: experiment.protocol.sha256,
        replay: experiment.current.replay.state },
      studies }] : [];
  });
  return immutable({
    view: COVERAGE_VIEW, sourceRevision: input.sourceRevision,
    totals: {
      models: models.length,
      withExperiment: models.filter(model => model.experiment).length,
      experimentPassed: count("experiment_passed"), experimentFailed: count("experiment_failed"),
      experimentInconclusive: count("experiment_inconclusive"), experimentNotRun: count("experiment_not_run"),
      experimentBlocked: count("experiment_blocked"),
      referenceStudiesOnly: count("reference_studies_only"), noAdmittedEvidence: count("no_admitted_evidence"),
      /** Fixed at 0: this view never infers an admitted version; Session 01 activation records them. */
      admittedVersions: 0,
      sharedComponents: sharedComponents.length,
      replayExact: models.filter(model => model.experiment?.current.replay.state === "exact_reproduction").length,
      replayExceptWallClock: models.filter(model => model.experiment?.current.replay.state === "reproduced_except_wall_clock").length,
      notReplayed: models.filter(model => model.experiment?.current.replay.state === "not_replayed").length,
      declaredVersions: models.reduce((n, model) => n + model.declaredVersions.length, 0),
      declaredCitingAdmittedResult: models.reduce((n, model) => n + model.declaredVersions.filter(d => d.citesAdmittedResult).length, 0),
      registeredStudies: (input.studies ?? []).length,
      /** Models whose admitted experiment passed while a registered study of the same model recorded another final outcome. */
      studyOutcomeDiffersFromExperiment: models.filter(model => model.experiment?.status === "passed"
        && model.registeredStudies.some(study => study.outcome !== null && study.outcome.recordedStatus !== "passed")).length,
      /** The reverse direction: models whose registered study recorded `passed` while the admitted experiment did not pass. */
      experimentOutcomeDiffersFromStudy: studyOutcomeDisagreements.filter(row => row.studies.some(study => study.status === "passed")).length,
      /** Models, and (experiment, study) pairs, listed in `studyOutcomeDisagreements`: both directions and any other differing pair. */
      studyOutcomeDisagreementModels: studyOutcomeDisagreements.length,
      studyOutcomeDisagreementPairs: studyOutcomeDisagreements.reduce((n, row) => n + row.studies.length, 0),
    },
    /** Every model whose admitted experiment and a registered study recorded different outcomes, in either direction. */
    studyOutcomeDisagreements,
    models,
    sharedComponents,
    /** Registered studies of no catalogue model (for example ENG-28), listed apart like shared components. */
    studiesOutsideCatalogue: (input.studies ?? []).filter(study => study.catalogueExperimentId === null
      || !catalogue.some(model => model.experimentId === study.catalogueExperimentId)).map(study => ({
      studyId: study.studyId, experimentId: study.experimentId, protocolSha256: study.protocolSha256, outcome: study.outcome, admission: study.admission })),
  });
}
