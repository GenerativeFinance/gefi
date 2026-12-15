import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateRegistry } from "../packages/schemas/src/domain/models.ts";
import type { experimentCoverage } from "./experiment-coverage.mts";
import type { discoverRegisteredStudies } from "./registered-studies.mts";

/**
 * The committed model evidence register (#1277): one row per catalogue model, in catalogue order, stating what evidence
 * exists on main. It is a pure function of the coverage view, registered-study discovery, the catalogue, the owner
 * reference plans, the declarations' issue fields and the API's routed versions, all computed in the financial lane.
 *
 * Kept apart, as the coverage view keeps them: the GF-M experiment (with its own outcome and replay state), frozen
 * reference studies (fixture conformance, never an experiment), declared versions, and registered research studies.
 * A registered study whose retained results were not read is `results_unread`, never "not run".
 *
 * Per-run identifiers (source revision, manifest, attempt and result ids, times) are left out, so the file changes only
 * when evidence changes. Totals are computed from the rows. `owner` stays "unassigned" until #1278 records one.
 */
export const REGISTER_VIEW = "model-evidence-register-v1";
export const REGISTER_PATH = "docs/financial/model-evidence-register.json";

type Coverage = ReturnType<typeof experimentCoverage>;
type Discovery = ReturnType<typeof discoverRegisteredStudies>;

export type RegisterInput = {
  catalogue: unknown;
  coverage: Coverage;
  discovery: Discovery;
  /** ci/financial-owner-reference-plans.json */
  referencePlans: readonly { id: string; modelDefinitionId: string }[];
  /** Declaration file -> its `issue` field (absent or not a number: null). */
  declarationIssues: Readonly<Record<string, number | null>>;
  /** API-routed model version ids and the definition each serves (apps/api/src/valuation-producer.ts). */
  routedVersions: readonly { versionId: string; definitionId: string }[];
};

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function modelEvidenceRegister(input: RegisterInput) {
  const catalogue = validateRegistry(input.catalogue);
  const coverage = new Map(input.coverage.models.map(model => [model.definitionId, model]));
  if (coverage.size !== catalogue.length || catalogue.some(model => !coverage.has(model.id))) throw new Error("register_coverage_catalogue_mismatch");
  const without = new Map(input.discovery.studiesWithoutAttempts.map(study => [study.protocolFile, study]));
  const protocolFile = new Map(input.discovery.studies.map(study => [`${study.studyId}\u0000${study.protocolSha256}`, study.protocolFile]));
  const disagreements = new Map(input.coverage.studyOutcomeDisagreements.map(row => [row.definitionId, row]));

  const models = catalogue.map(entry => {
    const model = coverage.get(entry.id)!;
    const experiment = model.experiment;
    const declaredVersions = model.declaredVersions.map(d => ({ version: d.version, file: d.file, sha256: d.sha256, relation: d.relation,
      importClosure: d.importClosure })).sort((a, b) => order(a.version, b.version));
    const registeredStudies = model.registeredStudies.map(study => {
      const file = protocolFile.get(`${study.studyId}\u0000${study.protocolSha256}`);
      if (file === undefined) throw new Error(`register_study_undiscovered:${study.studyId}`);
      return { studyId: study.studyId, experimentId: study.experimentId, protocolFile: file, protocolSha256: study.protocolSha256,
        discovery: without.get(file)?.state ?? "attempts_read",
        outcome: study.outcome ? { attempt: study.outcome.attempt, kind: study.outcome.kind, recordedStatus: study.outcome.recordedStatus } : null };
    }).sort((a, b) => order(a.studyId, b.studyId) || order(a.protocolFile, b.protocolFile));
    const disagreement = disagreements.get(entry.id);
    const issues = model.declaredVersions.map(d => input.declarationIssues[d.file]).filter((n): n is number => typeof n === "number");
    return {
      definitionId: entry.id, sourceId: entry.sourceId, slug: entry.slug, experimentId: entry.experimentId, name: entry.name, family: entry.family,
      availability: { catalogue: model.availability.catalogue, catalogueExperimentStatus: model.availability.catalogueExperimentStatus },
      evidenceState: model.evidenceState,
      experiment: experiment ? {
        protocolVersion: experiment.protocol.version, protocolSha256: experiment.protocol.sha256,
        registeredAt: experiment.protocol.registeredAt ?? null, status: experiment.status, replay: experiment.current.replay.state,
        attemptStatuses: experiment.attempts.map(a => a.status),
      } : null,
      // Frozen reference checks replayed for the producer: arithmetic conformance, listed apart and never an experiment.
      referenceStudies: model.referenceStudies.map(s => ({ studyId: (s as { studyId: string }).studyId, status: (s as { status: string }).status }))
        .sort((a, b) => order(a.studyId, b.studyId)),
      referencePlans: input.referencePlans.filter(plan => plan.modelDefinitionId === entry.id).map(plan => plan.id).sort(order),
      declaredVersions,
      registeredStudies,
      // Experiment-versus-study outcome differences, with their direction; neither outcome is changed or ranked.
      disagreements: disagreement ? disagreement.studies.map(study => ({ studyId: study.studyId, studyExperimentId: study.experimentId,
        studyProtocolSha256: study.protocolSha256, studyStatus: study.status, experimentStatus: disagreement.experiment.status,
        experimentProtocolSha256: disagreement.experiment.protocolSha256, direction: study.direction })) : [],
      routedApiVersions: input.routedVersions.filter(v => v.definitionId === entry.id).map(v => v.versionId).sort(order),
      issue: experiment?.protocol.issue ?? (issues.length ? Math.min(...issues) : null),
      owner: "unassigned" as const,
    };
  });
  const count = (state: string) => models.filter(m => m.evidenceState === state).length;
  const studies = models.flatMap(m => m.registeredStudies);
  const totals = {
    models: models.length,
    withExperiment: models.filter(m => m.experiment).length,
    experimentPassed: count("experiment_passed"), experimentFailed: count("experiment_failed"),
    experimentInconclusive: count("experiment_inconclusive"), experimentNotRun: count("experiment_not_run"),
    experimentBlocked: count("experiment_blocked"),
    referenceStudiesOnly: count("reference_studies_only"), noAdmittedEvidence: count("no_admitted_evidence"),
    declaredVersions: models.reduce((n, m) => n + m.declaredVersions.length, 0),
    registeredStudiesOfCatalogueModels: studies.length,
    studiesResultsUnread: studies.filter(s => s.discovery === "results_unread").length,
    studiesNoResults: studies.filter(s => s.discovery === "no_results").length,
    studyOutcomeDisagreementModels: models.filter(m => m.disagreements.length).length,
    studyOutcomeDisagreementPairs: models.reduce((n, m) => n + m.disagreements.length, 0),
    modelsWithRoutedApiVersion: models.filter(m => m.routedApiVersions.length).length,
    ownersAssigned: 0,
  };
  // The register's totals are computed from its rows; every one the coverage view also computes must agree with it.
  const shared = input.coverage.totals as Record<string, unknown>;
  for (const [field, value] of Object.entries(totals)) {
    if (field in shared && shared[field] !== value) throw new Error(`register_totals_mismatch:${field}:${value}!=${String(shared[field])}`);
  }
  return {
    view: REGISTER_VIEW,
    sources: ["ci/experiment-coverage.mts", "ci/registered-studies.mts", "packages/schemas/src/domain/catalogue.v1.json",
      "ci/financial-owner-reference-plans.json", "services/quant-engine/declarations/", "apps/api/src/valuation-producer.ts"],
    regenerate: "python ci/run.py financial (from platform/), then copy ci-results/financial-conformance/model-evidence-register.json here",
    totals,
    models,
  };
}

/** The API's routed valuation versions, read from the producer table's source: `"<id>": { ... definitionId: "<model>"`. */
export function routedVersionsFrom(source: string) {
  const found: { versionId: string; definitionId: string }[] = [];
  const entry = /^ {2}"([a-z0-9-]+-\d+_\d+_\d+)": \{([\s\S]*?)^ {2}\},?$/gm;
  for (const match of source.matchAll(entry)) {
    const definitionId = match[2].match(/definitionId: "([a-z0-9-]+)"/)?.[1];
    if (!definitionId) throw new Error(`register_routed_version_unreadable:${match[1]}`);
    found.push({ versionId: match[1], definitionId });
  }
  if (!found.length) throw new Error("register_routed_versions_none");
  return found;
}

/** The first difference between the committed register and the one built now, as `<model or totals>:<field>`, else null. */
export function registerDrift(committed: unknown, built: ReturnType<typeof modelEvidenceRegister>) {
  const text = (value: unknown) => JSON.stringify(value);
  const old = (committed ?? {}) as { view?: unknown; totals?: Record<string, unknown>; models?: { definitionId?: string }[] };
  if (old.view !== built.view) return "register:view";
  const before = new Map((old.models ?? []).map(model => [model.definitionId, model as Record<string, unknown>]));
  for (const model of built.models) {
    const previous = before.get(model.definitionId);
    if (!previous) return `${model.definitionId}:added`;
    for (const [field, value] of Object.entries(model)) if (text(previous[field]) !== text(value)) return `${model.definitionId}:${field}`;
    for (const field of Object.keys(previous)) if (!(field in model)) return `${model.definitionId}:${field}`;
    before.delete(model.definitionId);
  }
  for (const id of before.keys()) return `${id}:removed`;
  if (text((old.models ?? []).map(m => m.definitionId)) !== text(built.models.map(m => m.definitionId))) return "register:order";
  for (const [field, value] of Object.entries(built.totals)) if (text(old.totals?.[field]) !== text(value)) return `totals:${field}`;
  if (text(old) !== text(built)) return "register:header";
  return null;
}

/**
 * The financial lane's one call (#1277): build the register from this run, write it beside the other evidence, and fail
 * if the committed file differs. The message names the first stale model and field, the regenerated file and the command.
 */
export function checkModelEvidenceRegister(opts: { root: string; output: string; catalogue: unknown; coverage: Coverage;
  discovery: Discovery; declarationFiles: readonly string[]; declarationsDir: string }) {
  const read = (path: string) => readFileSync(path, "utf8");
  const register = modelEvidenceRegister({
    catalogue: opts.catalogue, coverage: opts.coverage, discovery: opts.discovery,
    referencePlans: JSON.parse(read(join(opts.root, "ci/financial-owner-reference-plans.json"))),
    declarationIssues: Object.fromEntries(opts.declarationFiles.map(file => {
      const issue = (JSON.parse(read(join(opts.declarationsDir, file))) as { issue?: unknown }).issue;
      return [file, typeof issue === "number" ? issue : null];
    })),
    routedVersions: routedVersionsFrom(read(join(opts.root, "apps/api/src/valuation-producer.ts"))),
  });
  const bytes = JSON.stringify(register, null, 2) + "\n";
  writeFileSync(join(opts.output, "model-evidence-register.json"), bytes);
  const committedPath = join(opts.root, REGISTER_PATH);
  const committed = existsSync(committedPath) ? JSON.parse(read(committedPath)) : null;
  const drift = registerDrift(committed, register);
  if (drift !== null) {
    throw new Error(`model_evidence_register_stale:${drift}: ${REGISTER_PATH} differs from ci-results/financial-conformance/model-evidence-register.json; `
      + "regenerate with python ci/run.py financial (from platform/) and commit that file");
  }
  return { register, bytes };
}
