import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOMAIN_VERSION, bytesDigest, canonical, digest, type Admission } from "../packages/schemas/src/domain/common.ts";
import { evaluate, type EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";
import { buildManifest, type ManifestRepository, type RunManifest } from "../packages/schemas/src/domain/manifests.ts";
import { protocolViolation, type ResearchProtocol } from "../packages/schemas/src/domain/research-protocol.ts";
import { CONTRACT_VERSION } from "../packages/schemas/src/service-contracts.ts";

/** Registered GF-M catalogue experiments, admitted through the shared #73
 * ExperimentPlan/ExperimentResult contracts. Plans are frozen from the protocols committed
 * before execution; the outcome is re-evaluated here from the measured metrics.
 */
// Declared with the admission bundle in @gefi/schemas (#1262 PR 1); re-exported here for this module's importers.
import { GFM_ROLE, GFM_SCOPE } from "../packages/schemas/src/domain/admission-bundle.ts";
export { GFM_ROLE, GFM_SCOPE };
/** Session 02 reference-study experiments (#132..#137). */
export const SESSION02_EXPERIMENTS = ["GF-M19", "GF-M20", "GF-M21", "GF-M22", "GF-M23", "GF-M24"];
/** Session 02 synthetic-population experiments (#197..#204); unmeasurable metrics are registered unavailable. */
export const SESSION02_SYNTHETIC_EXPERIMENTS = ["GF-M85", "GF-M86", "GF-M87", "GF-M88", "GF-M89", "GF-M90", "GF-M91", "GF-M92"];
/** Session 03 (s03) experiments, admitted through the same contracts from their own protocols. */
export const SESSION03_EXPERIMENTS = ["GF-M17", "GF-M18", "GF-M25", "GF-M26", "GF-M27", "GF-M28", "GF-M29", "GF-M30", "GF-M31", "GF-M32",
  "GF-M38", "GF-M42", "GF-M43", "GF-M44", "GF-M45", "GF-M46", "GF-M47", "GF-M48", "GF-M49", "GF-M77", "GF-M78", "GF-M79", "GF-M80",
  "GF-M81", "GF-M82", "GF-M83", "GF-M84"];
/** Session 04 experiments over frozen, admitted reference studies (#174). */
export const SESSION04_EXPERIMENTS = ["GF-M61", "GF-M62", "GF-M63", "GF-M64", "GF-M65", "GF-M66"];
/** The required set. The protocol folder must equal it exactly: an omitted protocol and an unregistered one
 * both fail admission, so discovery can neither drop an experiment nor admit one nobody registered. */
export const REGISTERED_EXPERIMENTS = [...SESSION02_EXPERIMENTS, ...SESSION02_SYNTHETIC_EXPERIMENTS, ...SESSION03_EXPERIMENTS,
  ...SESSION04_EXPERIMENTS].sort();
if (new Set(REGISTERED_EXPERIMENTS).size !== REGISTERED_EXPERIMENTS.length) throw new Error("gfm_registry_duplicate");
/** Whether an inconsistent report detail (reportDetailInconsistencies) refuses admission. false: it is only reported, in
 * summary.json gfmReportDetail, until hosted runs show no inconsistency on real reports; true makes it fail the stage. */
export const GFM_REPORT_DETAIL_ENFORCED = false;
/** A protocol may register a descriptive metric as unavailable for its population; the reason is mandatory. */
const UNAVAILABLE = /^unavailable: \S/;

// Expected counts per registered experiment, versioned beside the protocols and derived from each protocol's registered
// grid and frozen study (#1229), never from a report. `basis` says whether the text alone fixed the count.
const expectedInventory = JSON.parse(readFileSync(
  new URL("../evaluation/gfm-expected-inventory.v1.json", import.meta.url), "utf8",
)).experiments as Record<string, { protocolSha256: string; referenceChecks: number; modelExecutions: number }>;

type Protocol = {
  /** Set only by a registered later version (loadProtocols); a v1 protocol has no typed declaration. */
  randomness?: ResearchProtocol["environment"]["randomness"]; registeredAt: string; registeredBy: string; issue: number;
  experimentId: string; version: string; modelDefinitionId: string; declaredBeforeExecution: boolean; engine: string;
  population: { study: string; inputSha256: string; caseIds: string[];
    /** Further frozen studies the measure executes. One with `module` runs a second producer, which is bound too. */
    additionalStudies?: { study: string; module?: string; entry?: string }[] };
  criteria: ExperimentPlan["criteria"]; descriptiveMetrics: { metricId: string; unit: string; availability?: string }[];
  computeBounds: { wallSeconds: number; cpuSeconds: number; memoryBytes: number; gpuCount: number };
  dataSplit: { train: unknown[]; validation: unknown[] };
};
type Report = {
  experimentId: string; experimentVersion: string; modelDefinitionId: string; protocolSha256: string; status: string;
  criteria: ExperimentPlan["criteria"]; criterionOutcomes: Record<string, string>; metrics: ExperimentResult["metrics"];
  population: { study?: string; referenceCases?: number; inputSha256: string; modelExecutions: number };
  computation?: string; proof: string; privacy: string; limitations: string[];
  /** Why each null metric has no value: registered unavailable by the protocol, or unmeasurable in this execution. */
  unavailableMetrics?: Record<string, { source: "protocol" | "execution"; reason: string }>;
  environment?: { python?: string; implementation?: string };
  measurement?: Identity;
};
type Identity = { module: string; sha256: string; dependencies: { module: string; sha256: string }[] };

const MODULE = /^[a-z0-9_]+(\/[a-z0-9_]+)*\.py$/;
/** Re-hash the declared measurement module and every evaluation/ file it imports, before execution. */
export async function measurementIdentity(declared: Identity | undefined, evaluationRoot: string, experimentId: string): Promise<Identity> {
  const unbound = () => new Error(`gfm_measurement_unbound:${experimentId}`);
  if (!declared || !MODULE.test(declared.module) || !Array.isArray(declared.dependencies)) throw unbound();
  const files = [declared.module, ...declared.dependencies.map(d => d.module)];
  if (!files.every(f => MODULE.test(f)) || new Set(files).size !== files.length
      || JSON.stringify(declared.dependencies.map(d => d.module)) !== JSON.stringify(declared.dependencies.map(d => d.module).sort())) throw unbound();
  const hash = async (module: string) => bytesDigest(readFileSync(join(evaluationRoot, module)));
  const identity = { module: declared.module, sha256: await hash(declared.module),
    dependencies: await Promise.all(declared.dependencies.map(async d => ({ module: d.module, sha256: await hash(d.module) }))) };
  if (canonical(identity) !== canonical({ module: declared.module, sha256: declared.sha256, dependencies: declared.dependencies.map(d => ({ module: d.module, sha256: d.sha256 })) })) throw unbound();
  return identity;
}
/** The producer version admitted for a frozen reference study (ci/financial-owner-reference-plans.json). */
export type ReferencePlan = { id: string; modelDefinitionId: string; producer: string; unitBinding: { algorithmVersion: string } };

/** `GF-M65-v2` -> GF-M65, 2. A later version of a protocol sits beside its v1 file, which is never edited. */
const LATER_VERSION = /^(GF-M\d+)-v([2-9]|[1-9]\d+)$/;

/**
 * The v1 protocol as the later version `bytes` registers it (#1835). The later version is a closed research protocol
 * (#1268) that pins the v1 file by digest. It may state how the experiment uses randomness, and nothing the experiment
 * executes or is judged by may differ: the population, grid, bounds and descriptive metrics are read from the v1 file,
 * and its criteria and metrics must equal that file's.
 */
function laterVersion(id: string, name: string, base: Protocol, baseSha256: string, bytes: Buffer): Protocol {
  const invalid = (reason: string) => new Error(`gfm_protocol_version_invalid:${name}:${reason}`);
  const value = JSON.parse(bytes.toString("utf8")) as unknown;
  const field = protocolViolation(value);
  if (field !== null) throw invalid(field);
  const later = value as ResearchProtocol;
  if (later.experimentId !== id || `${id}-${later.version}` !== name) throw invalid("identity");
  if (later.extends?.version !== base.version || later.extends.sha256 !== baseSha256) throw invalid("extends");
  const criteria = later.criteria.map(({ basis: _basis, rationale: _rationale, ...criterion }) => criterion);
  if (canonical(criteria) !== canonical(base.criteria)) throw invalid("criteria");
  const units = (rows: [string, string][]) => canonical(Object.fromEntries(rows));
  if (units(later.metrics.map(m => [m.id, m.unit])) !== units([...base.criteria.map(c => [c.metricId, c.unit] as [string, string]),
    ...base.descriptiveMetrics.map(d => [d.metricId, d.unit] as [string, string])])) throw invalid("metrics");
  return { ...base, version: later.version, registeredAt: later.registeredAt.slice(0, 10), registeredBy: later.registeredBy,
    randomness: later.environment.randomness };
}

/** Each registered experiment at its latest version. `bytes` and `file` are that version's own file. */
export function loadProtocols(folder: string) {
  const files = readdirSync(folder).filter(name => name.endsWith(".json")).map(name => name.slice(0, -5)).sort();
  const later = new Map<string, { name: string; version: number }>();
  for (const name of files) {
    const [, id, version] = LATER_VERSION.exec(name) ?? [];
    if (id && REGISTERED_EXPERIMENTS.includes(id) && Number(version) > (later.get(id)?.version ?? 1)) later.set(id, { name, version: Number(version) });
  }
  const names = files.filter(name => !later.has(LATER_VERSION.exec(name)?.[1] ?? ""));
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
    const next = later.get(id);
    if (!next) return { protocol, bytes, file: `${id}.json` };
    const nextBytes = readFileSync(join(folder, `${next.name}.json`));
    const baseSha256 = createHash("sha256").update(bytes).digest("hex");
    return { protocol: laterVersion(id, next.name, protocol, baseSha256, nextBytes), bytes: nextBytes, file: `${next.name}.json` };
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

/**
 * The producer's detailed claims beside its overall status, which validateReport does not read: each criterion's own
 * outcome, the study and reference case count, the computation label, and the two count metrics whose denominators the
 * runner defines (reference-check-agreement over every registered reference check, which its `eq` threshold states;
 * reexecution-mismatch-count over every model execution). Other metrics may legitimately carry no denominator.
 * Informational: admission records the result whatever this returns, and a correctly recorded failure has none.
 * Returns one `<kind>[:<criterion or metric>]` code per inconsistency, [] when every detail agrees.
 */
export function reportDetailInconsistencies(report: Report, protocol: Protocol, plan: ExperimentPlan, status: string) {
  const found: string[] = [];
  if (report.computation !== status) found.push("computation");
  const { study, referenceCases, modelExecutions } = report.population;
  if (study !== protocol.population.study) found.push("population_study");
  if (referenceCases !== protocol.population.caseIds.length) found.push("population_reference_cases");
  if (!Number.isSafeInteger(modelExecutions)) found.push("population_model_executions");
  const outcomes = report.criterionOutcomes;
  const listed = outcomes !== null && typeof outcomes === "object" && !Array.isArray(outcomes);
  const registered = new Set(plan.criteria.map(c => c.id));
  if (!listed) found.push("criterion_inventory");
  else found.push(...Object.keys(outcomes).filter(id => !registered.has(id)).map(id => `criterion_unregistered:${id}`));
  for (const criterion of plan.criteria) {
    // The criterion's own outcome under the same shared rule that recomputed the overall status.
    if (listed && !Object.hasOwn(outcomes, criterion.id)) found.push(`criterion_missing:${criterion.id}`);
    else if (listed && outcomes[criterion.id] !== evaluate({ ...plan, criteria: [criterion] }, report.metrics)) {
      found.push(`criterion_outcome:${criterion.id}`);
    }
    let count: number;
    if (criterion.metricId === "reference-check-agreement" && criterion.operator === "eq" && criterion.unit === "checks") {
      count = criterion.threshold;
    } else if (criterion.metricId === "reexecution-mismatch-count" && criterion.unit === "executions") {
      count = modelExecutions;
    } else continue;
    const metric = report.metrics.find(m => m.id === criterion.metricId);
    // A null measurement was already required to carry a reason and a null denominator: it claims no count.
    if (!metric || metric.value === null) continue;
    if (metric.denominator !== count || !Number.isSafeInteger(metric.value) || metric.value < 0 || metric.value > count) {
      found.push(`count_evidence:${criterion.metricId}`);
    }
  }
  return found;
}

/** The report's counts against the expected inventory, which the producer does not write. Only this comparison sees an
 * undercount that lowers modelExecutions and its denominator together. Informational like reportDetailInconsistencies. */
export function inventoryInconsistencies(report: Report, protocolSha256: string) {
  if (!Object.hasOwn(expectedInventory, report.experimentId)) return ["expected_inventory_missing"];
  const inventory = expectedInventory[report.experimentId];
  // A changed protocol needs its counts derived again, so stale counts are not compared.
  if (inventory.protocolSha256 !== protocolSha256) return ["expected_inventory_protocol"];
  const found: string[] = [];
  const denominator = (id: string) => report.metrics.find(metric => metric.id === id)?.denominator;
  if (denominator("reference-check-agreement") !== inventory.referenceChecks) found.push("expected_reference_inventory");
  if (report.population.modelExecutions !== inventory.modelExecutions
      || denominator("reexecution-mismatch-count") !== inventory.modelExecutions) found.push("expected_execution_inventory");
  return found;
}

/** The financial job's step summary of summary.json gfmReportDetail, so a reviewer need not open the artifact. */
export function reportDetailSummary({ enforced, checked, inconsistent }:
  { enforced: boolean; checked: number; inconsistent: Record<string, string[]> }) {
  const rows = Object.entries(inconsistent);
  return ["### GF-M report detail", "",
    `${checked} reports checked, ${rows.length} inconsistent. ${enforced ? "An inconsistency fails this job." : "Informational: an inconsistency does not fail this job."}`,
    ...(rows.length ? ["", "| Experiment | Inconsistencies |", "| --- | --- |",
      ...rows.map(([id, codes]) => `| ${id} | ${codes.map(code => `\`${code}\``).join(", ")} |`)] : []), ""].join("\n");
}

/** The admitted result keeps each unavailable metric's reason beside its null value. */
export function unavailableLimitations(report: Pick<Report, "unavailableMetrics">) {
  return Object.entries(report.unavailableMetrics ?? {}).map(([id, { source, reason }]) => `metric ${id} has no value (${source}): ${reason}`);
}

/** The producer an experiment measures: its module bytes as the manifest engine, and the version string that the
 * study's admitted reference plan binds. A registry version activated from this evidence must carry the same engine. */
export async function producerIdentity(protocol: Protocol, plans: ReferencePlan[], producerRoot: string) {
  const plan = plans.find(p => p.id === protocol.population.study);
  if (!plan || plan.modelDefinitionId !== protocol.modelDefinitionId || !plan.producer.startsWith(`${protocol.engine}.`)) {
    throw new Error(`gfm_producer_unbound:${protocol.experimentId}`);
  }
  if (!/^gefi_quant\.[a-z0-9_]+$/.test(protocol.engine)) throw new Error(`gfm_producer_unbound:${protocol.experimentId}`);
  const path = `${protocol.engine.replace(".", "/")}.py`;
  const bytes = readFileSync(join(producerRoot, path));
  const version = plan.unitBinding.algorithmVersion;
  // Domain ids allow only [A-Za-z0-9_-]; the exact module and version strings are kept in `producer`.
  const engine = { id: producerEngineId(protocol.engine), sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "text/x-python" };
  // A second producer the measure executes (GF-M89's curve fitter) is bound like the primary one: its own admitted
  // reference plan for the same definition, its version and its module bytes. Otherwise a criterion measured from its
  // outputs would be attributed to the primary producer alone, and a change to it would leave the manifest unchanged.
  const additional = [];
  for (const extra of protocol.population.additionalStudies ?? []) {
    if (extra.module === undefined) continue; // executed through the primary engine
    const module = `gefi_quant.${extra.module}`;
    const extraPlan = plans.find(p => p.id === extra.study);
    if (!/^[a-z0-9_]+$/.test(extra.module) || module === protocol.engine || !extraPlan
        || extraPlan.modelDefinitionId !== protocol.modelDefinitionId || extraPlan.producer !== `${module}.${extra.entry}`) {
      throw new Error(`gfm_producer_unbound:${protocol.experimentId}:${extra.study}`);
    }
    const extraPath = `gefi_quant/${extra.module}.py`;
    const extraBytes = readFileSync(join(producerRoot, extraPath));
    additional.push({ study: extra.study, referencePlanId: extraPlan.id, module, path: `services/quant-engine/${extraPath}`,
      version: extraPlan.unitBinding.algorithmVersion, entry: extraPlan.producer, sha256: await bytesDigest(extraBytes), bytes: extraBytes.length });
  }
  await checkDeclarations(protocol, version, `services/quant-engine/${path}`, engine.sha256, producerRoot);
  return { engine, modelVersionId: producerVersionId(version), referencePlanId: plan.id,
    producer: { module: protocol.engine, path: `services/quant-engine/${path}`, version, entry: plan.producer, additional } };
}

const MODEL_VERSION = /^[a-z0-9-]+-\d+\.\d+\.\d+$/;
type Pin = string | { path?: string; sha256?: string };
type Declaration = {
  declaration?: string; modelDefinitionId?: string; experimentId?: string;
  producer?: { version?: string; module?: string; path?: string; sha256?: string; dependencies?: { path: string; sha256: string }[] };
  evidence?: Record<string, unknown>;
};

/**
 * A pinned model-version declaration (services/quant-engine/declarations) is the owner's statement of which producer
 * version a registered protocol's evidence belongs to, and of the exact engine and import-closure bytes of that version.
 * Admission refuses evidence the declaration contradicts, so a receipt is never recorded under another version:
 * - a role pinning this protocol (`registered`, `primary`, or the flat form) admits the declaration's own version;
 *   `historical` admits only the older version it names; `originalRegistered` admits only its `replayVersionMapping`.
 *   The pinned protocol file must still have its pinned digest and be the protocol being admitted.
 * - a declaration for the admitted version pins the engine and every dependency it lists; each must match today's bytes.
 * Modules without a declaration are unchanged. Throws `gfm_declaration_<reason>:<experimentId>:<declaration file>`.
 */
export async function checkDeclarations(protocol: Protocol, version: string, enginePath: string, engineSha256: string, producerRoot: string) {
  const platformRoot = join(producerRoot, "..", "..");
  const folder = join(producerRoot, "declarations");
  let files: string[];
  try { files = readdirSync(folder).filter(f => f.endsWith(".json")).sort(); } catch { return; }
  const protocolPath = `evaluation/gfm_protocols/${protocol.experimentId}.json`;
  const sha = async (relative: string) => bytesDigest(readFileSync(join(platformRoot, relative)));
  // A declaration pins the v1 file. A later version (loadProtocols) runs that file's fields unchanged, so it is held to
  // the same pin; only its own registration and randomness declaration differ.
  const executable = ({ version, registeredAt, registeredBy, randomness, ...rest }: Protocol) =>
    canonical((protocol.randomness ? rest : { version, registeredAt, registeredBy, ...(randomness && { randomness }), ...rest }) as never);
  for (const file of files) {
    const declared = JSON.parse(readFileSync(join(folder, file), "utf8")) as Declaration;
    const producer = declared.producer;
    if (declared.declaration !== "model-version-declaration" || !producer || producer.path !== enginePath) continue;
    const fail = (reason: string) => { throw new Error(`gfm_declaration_${reason}:${protocol.experimentId}:${file}`); };
    const evidence = declared.evidence ?? {};
    const roles: { role: string; pin: Pin; sha256?: unknown; versions: string[] }[] = [];
    if (evidence.protocol !== undefined) {
      roles.push({ role: "declared", pin: evidence.protocol as Pin, sha256: evidence.protocolSha256, versions: [producer.version ?? ""] });
    }
    for (const [role, value] of Object.entries(evidence)) {
      const entry = value as { protocol?: Pin; protocolSha256?: unknown; version?: unknown; replayVersionMapping?: unknown };
      if (entry === null || typeof entry !== "object" || entry.protocol === undefined) continue;
      const versions = Array.isArray(entry.replayVersionMapping) ? entry.replayVersionMapping.map(String)
        : typeof entry.version === "string" && MODEL_VERSION.test(entry.version) ? [entry.version] : [producer.version ?? ""];
      roles.push({ role, pin: entry.protocol, sha256: entry.protocolSha256, versions });
    }
    for (const { pin, sha256, versions } of roles) {
      const path = typeof pin === "string" ? pin : pin.path;
      if (path !== protocolPath) continue;
      if (declared.experimentId !== protocol.experimentId || declared.modelDefinitionId !== protocol.modelDefinitionId) fail("identity");
      const pinned = typeof pin === "string" ? sha256 : pin.sha256;
      if (pinned !== undefined) {
        let bytes: Buffer;
        try { bytes = readFileSync(join(platformRoot, path)); } catch { return fail("protocol"); }
        if (await bytesDigest(bytes) !== pinned || executable(JSON.parse(bytes.toString("utf8"))) !== executable(protocol)) fail("protocol");
      }
      if (!versions.includes(version)) fail("version");
    }
    if (producer.version !== version) continue;
    if (producer.sha256 !== undefined && producer.sha256 !== engineSha256) fail("engine");
    for (const dependency of producer.dependencies ?? []) {
      let actual: string;
      try { actual = await sha(dependency.path); } catch { return fail("dependency"); }
      if (actual !== dependency.sha256) fail("dependency");
    }
  }
}

/** `gefi_quant.runway` -> `gefi_quant-runway`. */
export const producerEngineId = (module: string) => module.replace(/\./g, "-");
/** `runway-1.0.0` -> `runway-1_0_0`: the manifest modelVersionId for a producer version string. */
export const producerVersionId = (version: string) => {
  if (!/^[a-z0-9-]+-\d+\.\d+\.\d+$/.test(version)) throw new Error(`gfm_producer_version_invalid:${version}`);
  return version.replace(/\./g, "_");
};

export async function admitGfmExperiments(opts: {
  runs: ManifestRepository; evidence: EvidenceRepository; context: Admission;
  scope: { tenantId: string; projectId: string }; sourceRevision: string; sourceDigest: string; environmentDigest: string; policy: string;
  /** The experiment runner (evaluation/gfm_experiments.py); recorded in the manifest parameters. */
  runner: RunManifest["body"]["engine"]; protocols: string; output: string; observe: () => string; pythonVersion: string;
  referencePlans: ReferencePlan[]; producerRoot: string; evaluationRoot: string;
  /** Before execution: each experiment's measurement module, relative to evaluationRoot (the runner's --measures). */
  measures: () => Record<string, Identity>;
}) {
  const { runs, evidence, context, scope, sourceRevision, sourceDigest, environmentDigest, output } = opts;
  const declaredMeasures = opts.measures();
  const frozen = [];
  for (const { protocol, bytes } of loadProtocols(opts.protocols)) {
    const protocolSha256 = await bytesDigest(bytes);
    const producer = await producerIdentity(protocol, opts.referencePlans, opts.producerRoot);
    const measurement = await measurementIdentity(declaredMeasures[protocol.experimentId], opts.evaluationRoot, protocol.experimentId);
    const parameters = { scope: GFM_SCOPE, experimentId: protocol.experimentId, experimentVersion: protocol.version, protocolSha256,
      populationInputSha256: protocol.population.inputSha256, population: protocol.population.caseIds,
      referencePlanId: producer.referencePlanId, producer: producer.producer, experimentRunner: { sha256: opts.runner.sha256, bytes: opts.runner.bytes }, measurement };
    const bounds = protocol.computeBounds;
    const manifest = await runs.admit(context, await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
      modelDefinitionId: protocol.modelDefinitionId, modelVersionId: producer.modelVersionId,
      numericalSemanticsId: protocol.experimentId, sourceRevision, sourceDigest, environmentDigest, engine: producer.engine,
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
    frozen.push({ protocol, protocolSha256, parameters, manifest, plan, criteriaDigest, startedAt, attempt, measurement });
  }
  const reports = opts.observe();
  return Promise.all(frozen.map(async ({ protocol, protocolSha256, parameters, manifest, plan, criteriaDigest, startedAt, attempt, measurement }) => {
    const bytes = readFileSync(join(reports, `${protocol.experimentId}.json`));
    const report = JSON.parse(bytes.toString("utf8")) as Report;
    const status = validateReport(report, protocol, protocolSha256, plan, opts.pythonVersion);
    // Reported beside the decision (summary.json gfmReportDetail); refused only once GFM_REPORT_DETAIL_ENFORCED is set.
    const detailInconsistencies = [...reportDetailInconsistencies(report, protocol, plan, status),
      ...inventoryInconsistencies(report, protocolSha256)];
    if (GFM_REPORT_DETAIL_ENFORCED && detailInconsistencies.length) {
      throw new Error(`gfm_report_detail:${protocol.experimentId}:${detailInconsistencies.join(",")}`);
    }
    // The report must have been measured by the code identified before execution.
    if (canonical(report.measurement ?? null) !== canonical(measurement)) {
      throw new Error(`gfm_measurement_mismatch:${protocol.experimentId}`);
    }
    const completedAt = new Date().toISOString();
    const artifact = { id: `gfm-experiment-${protocol.experimentId}`, bytes: bytes.length, sha256: await bytesDigest(bytes), mediaType: "application/json" };
    const receipt = await runs.recordOutput(context, { id: `${protocol.experimentId}-receipt-1`, scope, manifestId: manifest.manifestId,
      runId: protocol.experimentId, attemptId: attempt.id, modelVersionId: manifest.body.modelVersionId, artifact, createdAt: completedAt }, bytes);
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
    return { id, experimentId: protocol.experimentId, status, detailInconsistencies, manifest, receipt, evidence: evidence.export(context, id, () => true) };
  }));
}
