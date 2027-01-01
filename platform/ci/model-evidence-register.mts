import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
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
 * when evidence changes. Totals are computed from the rows.
 *
 * Ownership (#2324) is read from the #1278 records, per exact version: see `versionOwnership` and `modelOwner`. It names who
 * answers for a version. It is not a review, a permitted use or an authority to release.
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
  /** Every accountability record found for a declaration file, inline and companion alike; none for a pending file. */
  ownerRecords: Readonly<Record<string, readonly OwnerRecord[]>>;
  /** API-routed model version ids and the definition each serves (apps/api/src/valuation-producer.ts). */
  routedVersions: readonly { versionId: string; definitionId: string }[];
  /** ci/earlier-experiment-results.json: what an earlier protocol version recorded, before a plan named a corrected producer. */
  earlierResults?: readonly EarlierResult[];
};
export type EarlierResult = { experimentId: string; protocolVersion: string; protocolSha256: string; registeredAt: string; modelVersion: string; status: string };

/** One accountability record (#1278), with the declaration bytes it speaks for. */
export type OwnerRecord = { path: string; version: string; declarationSha256: string; owner: unknown };
export type Ownership = "assigned" | "unassigned" | "conflicting" | "stale";

/** An owner that names nobody: "unassigned: ...", "Unassigned, pending #1255", an empty text or another placeholder. */
const NOBODY = /^\W*(?:(?:unassigned|pending|placeholder|tbd|tbc|to be|unknown|none|nobody|n\/a)(?![a-z0-9])|$)/i;

/**
 * Who answers for one exact version. A record counts only for its own version and its own declaration bytes, so an owner
 * never carries over to another version or to changed bytes.
 * - `stale`: a record names other bytes or another version;
 * - `conflicting`: the version's records disagree, also when one names an owner and another says nobody does;
 * - `unassigned`: no record, or every record names nobody;
 * - `assigned`: every record names this one owner.
 * Only `assigned` gives an owner.
 */
export function versionOwnership(declared: { version: string; sha256: string }, records: readonly OwnerRecord[] = []) {
  const ownerRecords = records.map(record => record.path).sort(order);
  const none = (ownership: Exclude<Ownership, "assigned">) => ({ ownership, owner: null, ownerRecords });
  if (records.some(record => record.version !== declared.version || record.declarationSha256 !== declared.sha256)) return none("stale");
  const names = new Set(records.map(({ owner }) => typeof owner !== "string" || NOBODY.test(owner) ? null : owner.trim()));
  if (names.size > 1) return none("conflicting");
  const [owner] = names;
  return owner ? { ownership: "assigned" as const, owner, ownerRecords } : none("unassigned");
}

/** A model has an owner only when every declared version has the same one. Otherwise it is "unassigned" and the versions say why. */
export function modelOwner(versions: readonly { owner: string | null }[]) {
  const names = new Set(versions.map(version => version.owner));
  const [owner] = names;
  return names.size === 1 && owner ? owner : "unassigned";
}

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
      importClosure: d.importClosure, ...versionOwnership(d, input.ownerRecords[d.file]) })).sort((a, b) => order(a.version, b.version));
    const registeredStudies = model.registeredStudies.map(study => {
      const file = protocolFile.get(`${study.studyId}\u0000${study.protocolSha256}`);
      if (file === undefined) throw new Error(`register_study_undiscovered:${study.studyId}`);
      return { studyId: study.studyId, experimentId: study.experimentId, protocolFile: file, protocolSha256: study.protocolSha256,
        discovery: without.get(file)?.state ?? "attempts_read",
        outcome: study.outcome ? { attempt: study.outcome.attempt, kind: study.outcome.kind, recordedStatus: study.outcome.recordedStatus } : null };
    }).sort((a, b) => order(a.studyId, b.studyId) || order(a.protocolFile, b.protocolFile));
    const disagreement = disagreements.get(entry.id);
    const issues = model.declaredVersions.map(d => input.declarationIssues[d.file]).filter((n): n is number => typeof n === "number");
    const earlierVersions = (input.earlierResults ?? []).filter(r => r.experimentId === entry.experimentId).map(({ experimentId: _, ...result }) => result);
    if (earlierVersions.some(r => r.protocolVersion === experiment?.protocol.version)) throw new Error(`register_earlier_result_current:${entry.experimentId}`);
    return {
      definitionId: entry.id, sourceId: entry.sourceId, slug: entry.slug, experimentId: entry.experimentId, name: entry.name, family: entry.family,
      availability: { catalogue: model.availability.catalogue, catalogueExperimentStatus: model.availability.catalogueExperimentStatus },
      evidenceState: model.evidenceState,
      experiment: experiment ? {
        protocolVersion: experiment.protocol.version, protocolSha256: experiment.protocol.sha256,
        registeredAt: experiment.protocol.registeredAt ?? null, status: experiment.status, replay: experiment.current.replay.state,
        attemptStatuses: experiment.attempts.map(a => a.status),
        ...(earlierVersions.length ? { earlierVersions } : {}),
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
      owner: modelOwner(declaredVersions),
    };
  });
  const count = (state: string) => models.filter(m => m.evidenceState === state).length;
  const studies = models.flatMap(m => m.registeredStudies);
  const versions = models.flatMap(m => m.declaredVersions);
  const owned = (state: Ownership) => versions.filter(v => v.ownership === state).length;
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
    versionsOwnerAssigned: owned("assigned"), versionsOwnerUnassigned: owned("unassigned"),
    versionsOwnerConflicting: owned("conflicting"), versionsOwnerStale: owned("stale"),
    modelsWithOwner: models.filter(m => m.owner !== "unassigned").length,
    modelsWithSomeVersionsOwned: models.filter(m => m.owner === "unassigned" && m.declaredVersions.some(v => v.ownership === "assigned")).length,
  };
  // The register's totals are computed from its rows; every one the coverage view also computes must agree with it.
  const shared = input.coverage.totals as Record<string, unknown>;
  for (const [field, value] of Object.entries(totals)) {
    if (field in shared && shared[field] !== value) throw new Error(`register_totals_mismatch:${field}:${value}!=${String(shared[field])}`);
  }
  return {
    view: REGISTER_VIEW,
    sources: ["ci/experiment-coverage.mts", "ci/registered-studies.mts", "packages/schemas/src/domain/catalogue.v1.json",
      "ci/financial-owner-reference-plans.json", "services/quant-engine/declarations/", "services/quant-engine/declarations/accountability/", "apps/api/src/valuation-producer.ts"],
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

/** The #1278 records of the declarations: the fields in the file itself, and the companion records beside it, by declaration file. */
export function ownerRecordsFrom(declarationsDir: string, files: readonly string[]) {
  const records: Record<string, OwnerRecord[]> = Object.fromEntries(files.map(file => [file, []]));
  for (const file of files) {
    const bytes = readFileSync(join(declarationsDir, file));
    const { owner, producer, modelVersion } = JSON.parse(bytes.toString("utf8")) as { owner?: unknown; producer?: { version?: string }; modelVersion?: string };
    if (owner !== undefined) records[file].push({ path: file, version: producer?.version ?? modelVersion ?? "", owner,
      declarationSha256: createHash("sha256").update(bytes).digest("hex") });
  }
  const folder = join(declarationsDir, "accountability");
  for (const name of existsSync(folder) ? readdirSync(folder).filter(n => n.endsWith(".json") && n !== "pending.json").sort() : []) {
    const { version, declarationSha256, owner } = JSON.parse(readFileSync(join(folder, name), "utf8")) as OwnerRecord;
    // A companion without its declaration fails in the declaration check (`declaration_accountability_stale`).
    records[name]?.push({ path: `accountability/${name}`, version, declarationSha256, owner });
  }
  return records;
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
    ownerRecords: ownerRecordsFrom(opts.declarationsDir, opts.declarationFiles),
    routedVersions: routedVersionsFrom(read(join(opts.root, "apps/api/src/valuation-producer.ts"))),
    earlierResults: JSON.parse(read(join(opts.root, "ci/earlier-experiment-results.json"))).results,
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
