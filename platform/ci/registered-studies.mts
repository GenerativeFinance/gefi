import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { canonical, immutable } from "../packages/schemas/src/domain/common.ts";
import { evaluate, type ExperimentPlan, type ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";

/**
 * Discovery of registered research studies (`evaluation/protocols/*.json`) and the attempts they retain
 * (`evaluation/results/<study>/`), so that a study's recorded outcome is visible beside the model it measures even
 * when it has not been admitted as an `ExperimentResult`.
 *
 * Nothing here admits a result or changes an outcome. A study's outcome is the status its own attempt recorded; it is
 * reported with `admission: "not_admitted"`, because admission (`gfm-research-study.mts`) needs the population as a
 * dataset snapshot and a research split, which these studies do not all hand off.
 *
 * Fails the run, naming the file and the field at fault (paths are relative to `evaluation/`):
 * - a protocol with no derivable experiment id, or two protocols claiming one results folder;
 * - a results folder holding attempt files with no registered protocol;
 * - two attempt files of one stage reading as one ordinal, such as `final-attempt-01.json` beside
 *   `final-attempt-1.json` (`study_attempt_ordinal_duplicate`): the shown outcome would follow file order alone;
 * - an attempt that records another protocol digest (`protocolSha256`, of the protocol's bytes or of its canonical
 *   JSON) or another experiment id than its protocol;
 * - a #73 contract mapping (`<attempt>.contract.json`) whose protocol or report digest is not the registered one, whose
 *   `registeredStatus` differs from the attempt's own recorded status, or is not what the shared criteria rule gives
 *   on its metrics;
 * - a contract embedded in the attempt (`contract: {criteria, metrics, criterionOutcomes, states}`) whose
 *   `states.computation` or any per-criterion outcome is not what the shared criteria rule gives on its metrics;
 * - a contract criterion projecting a registered strict rule (`interval_below_zero`/`interval_above_zero`) with an
 *   inexact operator, such as `lte 0`, on an observation where the two disagree (`study_projection_boundary`, #633).
 *   The exact projection is the shared strict operator (`lt`/`gt`); inexact ones that agree on the recorded
 *   observation are reported per contract (`strictCriteria.inexact`), not failed, because they are historical records.
 *
 * Reported, not failed (the studies belong to their producers): an attempt that records no protocol digest
 * (`protocolBinding: "unrecorded"`), an attempt that records no status, and a study no attempt was read for
 * (`studiesWithoutAttempts`), which either has `no_results` or keeps `results_unread` by this reader.
 */

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const ATTEMPT = /^(?:(development|final)-)?attempt-(\d+)\.json$/;
const VERSIONED_ATTEMPT = /^v\d+-attempt-\d+\.json$/;
const CONTRACT = /^((?:(?:development|final)-)?attempt-\d+)\.contract\.json$/;
/** #1225: an input-only file kept beside a protocol (`<id>-v<N>-inputs.json`) is not a protocol. It is listed, not read. */
const INPUT_ONLY = /-inputs\.json$/;
/** The version suffix is optional (#1225): `study.json` is study `study`, never `study.json`. */
const studyIdOf = (protocolFile: string) => protocolFile.replace(/(?:-v\d+)?\.json$/, "");

export type StudyAttempt = {
  file: string; stage: "development" | "final" | "single"; ordinal: number; sha256: string;
  /** The status the attempt recorded (top-level `status`, else `decision.status`), verbatim; null if none. */
  recordedStatus: string | null;
  /** `bound`: the attempt records the protocol's digest, of its bytes or of its canonical JSON (`protocolDigest`). */
  protocolBinding: "bound" | "unrecorded";
  protocolDigest: "bytes" | "canonical_json" | null;
  /** A verified #73 contract: a separate `<attempt>.contract.json`, or one embedded in the attempt (`<attempt>#contract`). */
  contract: {
    file: string; registeredStatus: string; recomputedStatus: string;
    /** Registered strict criteria and how this contract projects them: exactly (`lt`/`gt`), inexactly, or not at all. */
    strictCriteria: { exact: string[]; inexact: string[]; unmapped: string[] };
  } | null;
};
export type RegisteredStudy = {
  protocolFile: string; protocolSha256: string; studyId: string; experimentId: string;
  /** The catalogue experiment the study measures (`GF-M49-FA` -> `GF-M49`), or null for a study outside the catalogue. */
  catalogueExperimentId: string | null;
  registeredAt: string | null; resultsFolder: string | null;
  attempts: StudyAttempt[];
  /** The latest final attempt, else the latest single attempt; development attempts never stand in for an outcome. */
  outcome: { attempt: string; recordedStatus: string | null; kind: "final" | "single" } | null;
  admission: "not_admitted";
};

/**
 * A registered study no attempt was read for. `no_results`: nothing in results/ is named for the study and no folder
 * records its protocol digest. `results_unread`: a folder or a single `.json` report named for the study (its id, or its
 * protocol file's name), or else a folder recording that digest, is retained, but none of it is a `<folder>/[development-|final-]attempt-<N>.json`. What is there (`attempt-1/`,
 * `v1-attempt-1.json`, `<id>-v1.json`, summaries) is listed, so retained evidence is not mistaken for a study not run.
 */
export type StudyWithoutAttempts = {
  protocolFile: string; studyId: string; experimentId: string;
  state: "no_results" | "results_unread";
  /** What results/ retains for the study, relative to results/; a directory ends in `/`. None was read. */
  unread: string[];
  /** Set when no entry carries the study's name and `unread` was found by the protocol digest a retained JSON records. */
  foundBy?: "protocol_digest";
};

type Contract = { criteria?: ExperimentPlan["criteria"]; metrics?: ExperimentResult["metrics"] };
const embeddedContract = (report: Record<string, unknown>) => {
  const contract = report.contract as (Contract & { criterionOutcomes?: unknown; states?: { computation?: unknown } }) | undefined;
  return typeof contract === "object" && contract !== null && !Array.isArray(contract) ? contract : null;
};

/** The status an attempt recorded: top-level `status`, else `decision.status`, else its embedded contract's computation state. */
function recordedStatus(report: Record<string, unknown>): string | null {
  const decision = report.decision as Record<string, unknown> | undefined;
  const computation = embeddedContract(report)?.states?.computation;
  // A synthetic paper study (GF-M58, #835) records its registered rule's outcome as `syntheticOutcome`.
  const synthetic = ["passed", "failed", "inconclusive"].includes(report.syntheticOutcome as string) ? report.syntheticOutcome as string : null;
  return typeof report.status === "string" ? report.status : typeof decision?.status === "string" ? decision.status
    : typeof computation === "string" ? computation : synthetic;
}

const STRICT: Record<string, "lt" | "gt"> = { interval_below_zero: "lt", interval_above_zero: "gt" };
type ProtocolCriterion = { id?: unknown; metricId?: unknown; operator?: unknown; threshold?: unknown };

/**
 * How a contract projects the protocol's registered strict criteria. The registered rule at threshold t: below passes
 * when the upper end is under t and fails when the lower end is over t; above is its mirror; touching t is inconclusive.
 * An inexact projection must still agree with that rule on the observation the contract records.
 */
function strictCriteria(protocolCriteria: unknown, contract: Contract, fail: (code: string, detail: string) => Error, where: string) {
  const result = { exact: [] as string[], inexact: [] as string[], unmapped: [] as string[] };
  for (const registered of (Array.isArray(protocolCriteria) ? protocolCriteria : []) as ProtocolCriterion[]) {
    const strict = typeof registered.operator === "string" ? STRICT[registered.operator] : undefined;
    if (!strict || typeof registered.id !== "string") continue;
    const threshold = typeof registered.threshold === "number" ? registered.threshold : 0;
    const projected = contract.criteria!.find(c => c.id === registered.id);
    if (!projected) { result.unmapped.push(registered.id); continue; }
    if (projected.operator === strict && projected.threshold === threshold) { result.exact.push(registered.id); continue; }
    result.inexact.push(registered.id);
    const metric = contract.metrics!.find(m => m.id === projected.metricId);
    if (!metric || metric.value === null) continue;
    const [low, high] = metric.interval ?? [metric.value, metric.value];
    const rule = strict === "lt" ? (high < threshold ? "passed" : low > threshold ? "failed" : "inconclusive")
      : (low > threshold ? "passed" : high < threshold ? "failed" : "inconclusive");
    const own = recompute({ criteria: [projected], metrics: contract.metrics });
    if (own !== rule) throw fail("study_projection_boundary", `${where}:${registered.id}:${projected.operator} ${projected.threshold} gives ${own}, registered ${registered.operator} gives ${rule}`);
  }
  return result;
}

const validContract = (contract: Contract) => Array.isArray(contract.criteria) && contract.criteria.length > 0 && Array.isArray(contract.metrics);
const recompute = (contract: Contract) => evaluate({ criteria: contract.criteria } as ExperimentPlan, contract.metrics!);

/** Whether a JSON file directly in `folder`, or in one of its attempt folders, holds one of `digests` as a string value. */
function records(folder: string, digests: string[]): boolean {
  const holds = (value: unknown): boolean => typeof value === "string" ? digests.includes(value)
    : typeof value === "object" && value !== null && Object.values(value).some(holds);
  const inFolder = (at: string, depth: number): boolean => readdirSync(at, { withFileTypes: true }).some(entry => {
    if (entry.isDirectory()) return depth > 0 && inFolder(join(at, entry.name), depth - 1);
    if (!entry.isFile() || !entry.name.endsWith(".json")) return false;
    const text = readFileSync(join(at, entry.name), "utf8");
    if (!digests.some(digest => text.includes(digest))) return false;
    // Unread evidence is never judged here: a file that is not JSON binds nothing.
    try { return holds(JSON.parse(text)); } catch { return false; }
  });
  return inFolder(folder, 1);
}

export function discoverRegisteredStudies(opts: { protocols: string; results: string }) {
  const json = readdirSync(opts.protocols).filter(name => name.endsWith(".json")).sort();
  const protocolFiles = json.filter(name => !INPUT_ONLY.test(name));
  const inputFiles = json.filter(name => INPUT_ONLY.test(name));
  const retained = existsSync(opts.results) ? readdirSync(opts.results).sort() : [];
  const directories = retained.filter(name => statSync(join(opts.results, name)).isDirectory());
  const folders = directories.filter(name => readdirSync(join(opts.results, name)).some(file => ATTEMPT.test(file)));
  // Failures name files as they sit under evaluation/ (`protocols/<file>`, `results/<folder>/<file>`).
  const [protocolsDir, resultsDir] = [basename(opts.protocols), basename(opts.results)];
  const claimed = new Map<string, string>();
  const studies: RegisteredStudy[] = [];
  const studiesWithoutAttempts: StudyWithoutAttempts[] = [];
  for (const name of protocolFiles) {
    const bytes = readFileSync(join(opts.protocols, name));
    const fail = (code: string, detail = "") => new Error(`${code}:${name}${detail ? `:${detail}` : ""}`);
    let protocol: Record<string, unknown>;
    try { protocol = JSON.parse(bytes.toString("utf8")); } catch { throw fail("study_protocol_invalid"); }
    const studyId = studyIdOf(name);
    // The experiment id is declared; a protocol that omits it is named after its catalogue experiment (`gfm13-...`).
    const declared = typeof protocol.experimentId === "string" ? protocol.experimentId : null;
    const derived = studyId.match(/^gfm(\d{2})-/)?.[1];
    const experimentId = declared ?? (derived ? `GF-M${derived}` : null);
    // Every other .json in protocols/ is read as a registered protocol.
    // These messages reach the job summary as Markdown, which drops `<...>`: placeholders are spelled without brackets.
    if (experimentId === null) {
      const what = protocol.experimentId === undefined ? "declares no experimentId" : "declares an experimentId that is not a string";
      throw fail("study_protocol_invalid", `experimentId:${protocolsDir}/${name} ${what} and is not named gfmNN-... (two digits) to derive one`);
    }
    if (!/^[A-Z][A-Z0-9]*-[A-Z0-9-]+$/.test(experimentId)) {
      throw fail("study_protocol_invalid", `experimentId:${protocolsDir}/${name} declares ${JSON.stringify(experimentId)}, not an id such as GF-M42 or GF-M42-XY`);
    }
    const protocolSha256 = sha256(bytes);
    // Producers bind a protocol by the digest of its bytes or of its canonical JSON (the platform's `canonical`).
    const protocolCanonicalSha256 = sha256(new TextEncoder().encode(canonical(protocol)));
    // The results folder is the study id, or the shortest prefix of it at a word boundary (`eng28` for `eng28-...`).
    const candidates = folders.filter(folder => studyId === folder || studyId.startsWith(`${folder}-`));
    if (candidates.length > 1) throw fail("study_results_ambiguous", candidates.join(","));
    const folder = candidates[0] ?? null;
    if (folder) {
      if (claimed.has(folder)) throw fail("study_results_ambiguous", `${folder}:${claimed.get(folder)}`);
      claimed.set(folder, name);
    }
    const attempts: StudyAttempt[] = [];
    if (folder) {
      const files = readdirSync(join(opts.results, folder)).sort();
      // One stage and ordinal is one attempt: two spellings of it would leave the shown outcome to file order. This is
      // decided on the names alone, before any attempt is read, so what the files record cannot change the failure.
      const ordinals = new Map<string, string>();
      for (const file of files.filter(f => ATTEMPT.test(f))) {
        const [, stage, ordinal] = file.match(ATTEMPT)!;
        const identity = `${stage ?? "single"} attempt ${Number(ordinal)}`;
        if (ordinals.has(identity)) throw fail("study_attempt_ordinal_duplicate", `${resultsDir}/${folder}:${identity}:${ordinals.get(identity)},${file}`);
        ordinals.set(identity, file);
      }
      for (const file of files.filter(f => ATTEMPT.test(f))) {
        const [, stage, ordinal] = file.match(ATTEMPT)!;
        const attemptBytes = readFileSync(join(opts.results, folder, file));
        let report: Record<string, unknown>;
        try { report = JSON.parse(attemptBytes.toString("utf8")); } catch { throw fail("study_attempt_invalid", file); }
        const recorded = typeof report.protocolSha256 === "string" ? report.protocolSha256 : null;
        const protocolDigest = recorded === null ? null : recorded === protocolSha256 ? "bytes" : recorded === protocolCanonicalSha256 ? "canonical_json" : undefined;
        if (protocolDigest === undefined) throw fail("study_protocol_changed", file);
        if (typeof report.experimentId === "string" && report.experimentId !== experimentId) {
          throw fail("study_identity_mismatch", `${file}:experimentId:${resultsDir}/${folder}/${file} records ${JSON.stringify(report.experimentId)}, ${protocolsDir}/${name} registers ${experimentId}`);
        }
        const status = recordedStatus(report);
        const attempt: StudyAttempt = { file, stage: (stage ?? "single") as StudyAttempt["stage"], ordinal: Number(ordinal), sha256: sha256(attemptBytes),
          recordedStatus: status, protocolBinding: recorded === null ? "unrecorded" : "bound", protocolDigest, contract: null };
        // An embedded contract states the attempt's outcome in the shared criteria form; the rule must give the same.
        const embedded = embeddedContract(report);
        if (embedded) {
          const where = `${file}#contract`;
          if (!validContract(embedded) || typeof embedded.states?.computation !== "string") throw fail("study_contract_invalid", where);
          const recomputed = recompute(embedded);
          if (recomputed !== embedded.states.computation) throw fail("study_outcome_contradiction", `${where}:${embedded.states.computation}!=${recomputed}`);
          if (embedded.criterionOutcomes !== undefined) {
            const outcomes = embedded.criterionOutcomes as Record<string, unknown>;
            if (typeof outcomes !== "object" || outcomes === null) throw fail("study_contract_invalid", where);
            for (const criterion of embedded.criteria!) {
              const own = recompute({ criteria: [criterion], metrics: embedded.metrics });
              if (outcomes[criterion.id] !== own) throw fail("study_outcome_contradiction", `${where}:${criterion.id}:${String(outcomes[criterion.id])}!=${own}`);
            }
          }
          attempt.contract = { file: where, registeredStatus: embedded.states.computation, recomputedStatus: recomputed,
            strictCriteria: strictCriteria(protocol.criteria, embedded, fail, where) };
        }
        attempts.push(attempt);
      }
      // A #73 contract mapping restates an attempt in the shared criteria form; it must agree with that attempt.
      for (const file of files.filter(f => CONTRACT.test(f))) {
        const attempt = attempts.find(a => a.file === `${file.match(CONTRACT)![1]}.json`);
        if (!attempt) throw fail("study_contract_orphaned", file);
        if (attempt.contract) throw fail("study_contract_invalid", `${file}:attempt embeds a contract`);
        const contract = JSON.parse(readFileSync(join(opts.results, folder, file), "utf8")) as {
          registeredStatus?: unknown; criteria?: ExperimentPlan["criteria"]; metrics?: ExperimentResult["metrics"];
          sourceProtocolSha256?: unknown; sourceReportSha256?: unknown };
        if (contract.sourceProtocolSha256 !== undefined && contract.sourceProtocolSha256 !== protocolSha256
          && contract.sourceProtocolSha256 !== protocolCanonicalSha256) throw fail("study_contract_mismatch", `${file}:protocol`);
        if (contract.sourceReportSha256 !== undefined && contract.sourceReportSha256 !== attempt.sha256) throw fail("study_contract_mismatch", `${file}:report`);
        if (typeof contract.registeredStatus !== "string" || !Array.isArray(contract.criteria) || !contract.criteria.length || !Array.isArray(contract.metrics)) {
          throw fail("study_contract_invalid", file);
        }
        if (attempt.recordedStatus !== null && attempt.recordedStatus !== contract.registeredStatus) throw fail("study_status_contradiction", `${file}:${attempt.recordedStatus}!=${contract.registeredStatus}`);
        const recomputed = recompute(contract);
        if (recomputed !== contract.registeredStatus) throw fail("study_outcome_contradiction", `${file}:${contract.registeredStatus}!=${recomputed}`);
        attempt.contract = { file, registeredStatus: contract.registeredStatus, recomputedStatus: recomputed,
          strictCriteria: strictCriteria(protocol.criteria, contract, fail, file) };
      }
    }
    if (!attempts.length) {
      // Entries named exactly for the study come first: its id or its protocol file's name (`<id>-v1`), as a folder or as
      // one `.json` report. Failing that, a folder counts only when a JSON file in it records this protocol's digest
      // (#1225, #1226): that is a recorded binding. A folder with any other name and no binding is not guessed at.
      // A folder of another registered study is that study's evidence: its receipt may name this protocol as a predecessor.
      const named = [studyId, name.replace(/\.json$/, "")].flatMap(stem => [stem, `${stem}.json`]);
      const contents = (entry: string) => !directories.includes(entry) ? [entry]
        : readdirSync(join(opts.results, entry), { withFileTypes: true }).map(file => `${entry}/${file.name}${file.isDirectory() ? "/" : ""}`).sort();
      const byName = retained.filter(entry => named.includes(entry)).flatMap(contents);
      const others = protocolFiles.filter(other => other !== name);
      const ofAnother = (entry: string) => others.some(other => entry === studyIdOf(other) || `${entry}.json` === other) ||
        (!studyId.startsWith(`${entry}-`) && others.some(other => studyIdOf(other).startsWith(`${entry}-`)));
      const byDigest = byName.length ? [] : directories.filter(entry => !folders.includes(entry) && !ofAnother(entry) &&
        records(join(opts.results, entry), [protocolSha256, protocolCanonicalSha256])).flatMap(contents);
      const unread = [...byName, ...byDigest];
      studiesWithoutAttempts.push({ protocolFile: name, studyId, experimentId, state: unread.length ? "results_unread" : "no_results", unread,
        ...(byDigest.length ? { foundBy: "protocol_digest" as const } : {}) });
    }
    const pick = (stage: StudyAttempt["stage"]) => attempts.filter(a => a.stage === stage).sort((a, b) => b.ordinal - a.ordinal)[0];
    const latest = pick("final") ?? pick("single");
    const base = experimentId.match(/^GF-M\d{2}/)?.[0] ?? null;
    studies.push({ protocolFile: name, protocolSha256, studyId, experimentId, catalogueExperimentId: base,
      registeredAt: typeof protocol.registeredAt === "string" ? protocol.registeredAt : null, resultsFolder: folder,
      attempts, outcome: latest ? { attempt: latest.file, recordedStatus: latest.recordedStatus, kind: latest.stage as "final" | "single" } : null,
      admission: "not_admitted" });
  }
  const orphaned = folders.filter(folder => !claimed.has(folder));
  if (orphaned.length) {
    // Name the first attempt left without a protocol, and the protocol that would claim it. When the folder is named
    // for a protocol file (`<id>-v1`) rather than for the study id that file registers, say which protocol that is.
    const [first] = orphaned;
    const attempt = readdirSync(join(opts.results, first)).filter(file => ATTEMPT.test(file)).sort()[0];
    const versioned = studies.find(study => study.protocolFile === `${first}.json`);
    throw new Error(`study_protocol_missing:${orphaned.join(",")}:${resultsDir}/${first}/${attempt} has no registered protocol; `
      + (versioned ? `${protocolsDir}/${versioned.protocolFile} registers study ${versioned.studyId}, read from ${resultsDir}/${versioned.studyId}/`
        : `expected a protocol such as ${protocolsDir}/${first}-v1.json`));
  }
  // Historical version-prefixed files are reported by name only. Their layout does not define an accepted outcome.
  const unmatchedVersionedAttempts = directories
    .filter(folder => !studies.some(study => study.studyId === folder || study.studyId.startsWith(`${folder}-`) ||
      study.protocolFile === `${folder}.json`))
    .flatMap(folder => readdirSync(join(opts.results, folder), { withFileTypes: true })
      .filter(entry => entry.isFile() && VERSIONED_ATTEMPT.test(entry.name))
      .map(entry => `${folder}/${entry.name}`).sort());
  const strict = (kind: "exact" | "inexact" | "unmapped") =>
    studies.reduce((n, s) => n + s.attempts.reduce((m, a) => m + (a.contract?.strictCriteria[kind].length ?? 0), 0), 0);
  const outcome = (status: string) => studies.filter(s => s.outcome?.recordedStatus === status).length;
  return immutable({
    studies,
    studiesWithoutAttempts,
    unmatchedVersionedAttempts,
    /** Input-only files in protocols/ (`*-inputs.json`), excluded from protocol discovery and listed here. */
    inputFiles,
    totals: {
      studies: studies.length, withAttempts: studies.filter(s => s.attempts.length).length,
      finalPassed: outcome("passed"), finalFailed: outcome("failed"), finalInconclusive: outcome("inconclusive"),
      outcomeOther: studies.filter(s => s.outcome && !["passed", "failed", "inconclusive"].includes(String(s.outcome.recordedStatus))).length,
      noAttempt: studiesWithoutAttempts.length,
      noResults: studiesWithoutAttempts.filter(s => s.state === "no_results").length,
      resultsUnread: studiesWithoutAttempts.filter(s => s.state === "results_unread").length,
      attemptsUnboundToProtocol: studies.reduce((n, s) => n + s.attempts.filter(a => a.protocolBinding === "unrecorded").length, 0),
      contractsVerified: studies.reduce((n, s) => n + s.attempts.filter(a => a.contract).length, 0),
      strictProjectionsExact: strict("exact"), strictProjectionsInexact: strict("inexact"), strictCriteriaUnmapped: strict("unmapped"),
      admitted: 0,
    },
  });
}
