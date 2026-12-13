import { Digest, Id, Timestamp, digest, immutable, type Admission } from "../packages/schemas/src/domain/common.ts";
import type { DatasetRepository } from "../packages/schemas/src/domain/datasets.ts";
import type { RunManifest } from "../packages/schemas/src/domain/manifests.ts";

/**
 * Research split admission for #87 (proposal; not yet wired into the financial tier).
 *
 * The deterministic GF-M experiments keep their rule unchanged: `dataSplit.train` and `dataSplit.validation` must be
 * empty (`loadProtocols`). A research protocol instead names one admitted dataset snapshot and assigns each of its
 * records to exactly one of train, validation, test or excluded, under a declared holdout policy. This module checks
 * that declaration against the snapshot metadata the dataset repository already holds, and adds no result system:
 * the run still produces one `ExperimentResult` whose `dataVersions` are the manifest's snapshot ids.
 *
 * What it can check: the manifest binds that exact snapshot; the current rights policy permits training and evaluation
 * use; the split is a partition of the snapshot's record ids; no train/validation record became available after the
 * cutoff and no test record's event precedes it; declared entities do not cross the holdout; and every earlier
 * evaluation of the same test set is declared. What it cannot check: that entity membership or the records themselves
 * are true. Those stay provider declarations and are returned as limitations.
 *
 * Rolling forecast origins (#87). A held-out forecast reads its entity's own history before its origin, and with
 * rolling origins a month that was a target of one origin is legitimate history for a later one. Such records stay in
 * `test`; holdout history that is never a target is `context`. Each origin is declared explicitly with its own
 * information cutoff (`originAt`), the exact history record ids it reads and its target record ids. Every history read
 * must have been available by that origin (`availableAt` carries the reporting lag) and every target must fall after it.
 * Context and test entities never contribute train or validation records, so held-out entities never enter fitting or
 * selection.
 *
 * Test cohorts (#633). A study can score several held-out populations, each answering its own question, as the GF-M06
 * credit study (later origination by training lenders; held-out lenders in the training period; held-out lenders
 * later) and the GF-M08 mortgage study (later vintages; held-out servicers; future months of training loans) do. With
 * `holdout.kind: "cohorts"` every test record belongs to exactly one declared cohort, and each cohort is held to its
 * own rule: `time` (every event after the cutoff; may share entities with fitting), `entity` (no entity with a train or
 * validation record; may fall in the training period) or `entity_and_time` (both). The admission reports each cohort
 * with what it shares with fitting, so an out-of-time cohort of training entities is never presented as new entities
 * and an in-period cohort of new entities is never presented as out-of-time.
 */
export type ResearchOrigin = {
  unitId: string; entity: string; stage: "development" | "final";
  /** The information cutoff of this forecast: nothing available after it may be read. */
  originAt: string;
  history: string[]; targets: string[];
};
export type ResearchCohort = { id: string; rule: "time" | "entity" | "entity_and_time"; records: string[] };
const COHORT_ORIGINS = "cohort-origins-v1";
export type ResearchSplit = {
  datasetId: string; snapshotId: string; snapshotDigest: string;
  /** Opt in to applying each final origin's target cohort rule. Omitted profiles retain their original rules. */
  profile?: typeof COHORT_ORIGINS;
  holdout: {
    kind: "time" | "entity_and_time" | "cohorts";
    /** Train and validation records must be available by the cutoff; test events must fall after it. */
    cutoff: string;
    /** Required for `entity_and_time` and `cohorts`: entity -> its record ids, declared before execution. */
    entities?: Record<string, string[]>;
    /** Required for `cohorts`: the test cohorts, which partition `test`. */
    cohorts?: ResearchCohort[];
  };
  train: string[]; validation: string[]; test: string[];
  /** Holdout history read only as conditioning by final origins; never fitted, selected on or scored. */
  context?: string[];
  /** Required with `context`: every forecast origin, development and final, with its own cutoff, history and targets. */
  origins?: ResearchOrigin[];
  excluded: { recordId: string; reason: string }[];
  /** Earlier protocol versions of this experiment whose test records overlap this test set, in any snapshot of the dataset. */
  priorTestEvaluations: string[];
};

const isId = (value: unknown) => Id.safeParse(value).success;
const ids = (value: unknown) => Array.isArray(value) && value.every(isId);
const keys = (value: object, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
const isOrigin = (value: unknown) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const o = value as Record<string, unknown>;
  return keys(o, ["unitId", "entity", "stage", "originAt", "history", "targets"]) && isId(o.unitId) && isId(o.entity)
    && (o.stage === "development" || o.stage === "final") && Timestamp.safeParse(o.originAt).success
    && ids(o.history) && ids(o.targets) && (o.targets as unknown[]).length > 0;
};
const COHORT_RULES = ["time", "entity", "entity_and_time"];
const isCohort = (value: unknown) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const c = value as Record<string, unknown>;
  return keys(c, ["id", "rule", "records"]) && isId(c.id) && COHORT_RULES.includes(c.rule as string)
    && ids(c.records) && (c.records as unknown[]).length > 0;
};
/** Strict shape check: unknown fields are rejected, as in the domain schemas. */
export function parseResearchSplit(value: unknown): ResearchSplit | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const s = value as Record<string, unknown>;
  const h = s.holdout as Record<string, unknown> | undefined;
  const entities = h?.entities as Record<string, unknown> | undefined;
  const excluded = s.excluded;
  const valid = keys(s, ["datasetId", "snapshotId", "snapshotDigest", "profile", "holdout", "train", "validation", "test", "context", "origins", "excluded",
    "priorTestEvaluations"])
    && (s.context === undefined || ids(s.context)) && (s.origins === undefined || (Array.isArray(s.origins) && s.origins.every(isOrigin)))
    && isId(s.datasetId) && isId(s.snapshotId) && typeof s.snapshotDigest === "string" && Digest.safeParse(s.snapshotDigest).success
    && typeof h === "object" && h !== null && keys(h, ["kind", "cutoff", "entities", "cohorts"])
    && (h.kind === "time" || h.kind === "entity_and_time" || h.kind === "cohorts")
    && (s.profile === undefined || (s.profile === COHORT_ORIGINS && h.kind === "cohorts" && Array.isArray(s.origins) && s.origins.length > 0))
    && (h.kind === "cohorts" ? Array.isArray(h.cohorts) && h.cohorts.length > 0 && h.cohorts.every(isCohort)
      && new Set((h.cohorts as { id: string }[]).map(c => c.id)).size === h.cohorts.length : h.cohorts === undefined)
    && Timestamp.safeParse(h.cutoff).success
    && (entities === undefined || (typeof entities === "object" && entities !== null && !Array.isArray(entities)
      && Object.entries(entities).every(([entity, members]) => isId(entity) && ids(members) && (members as unknown[]).length > 0)))
    && ids(s.train) && ids(s.validation) && ids(s.test) && (s.test as unknown[]).length > 0 && ids(s.priorTestEvaluations)
    && Array.isArray(excluded) && excluded.every(e => typeof e === "object" && e !== null && keys(e, ["recordId", "reason"])
      && isId((e as Record<string, unknown>).recordId) && typeof (e as Record<string, unknown>).reason === "string"
      && ((e as Record<string, unknown>).reason as string).length > 0);
  return valid ? value as ResearchSplit : null;
}

export type ResearchProtocol = { experimentId: string; version: string; registeredAt: string; dataSplit: unknown };
/** Every earlier admitted evaluation of this experiment, read from the evidence store by the caller. */
export type PriorEvaluation = { experimentVersion: string; snapshotId: string; test: readonly string[] };

/** A registration date (`YYYY-MM-DD`) counts from the end of that day, so a same-day evaluation cannot pass for later. */
function registrationTime(value: unknown) {
  if (typeof value !== "string") return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const start = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(start) && new Date(start).toISOString().startsWith(value) ? start + 86_400_000 : NaN;
  }
  return Timestamp.safeParse(value).success ? Date.parse(value) : NaN;
}


export async function admitResearchSplit(context: Admission, input: {
  datasets: DatasetRepository; manifest: RunManifest; protocol: ResearchProtocol; prior: readonly PriorEvaluation[];
  /** When the evaluation (the first holdout access) started. */
  evaluationStartedAt: string;
  /** When rights are evaluated: admission time, not earlier than the evaluation start. */
  now: string;
}) {
  const { protocol, manifest, datasets, now } = input;
  const fail = (code: string, detail?: string) => new Error(`${code}:${protocol.experimentId}${detail ? `:${detail}` : ""}`);
  const split = parseResearchSplit(protocol.dataSplit);
  if (!split) throw fail("research_split_invalid");
  if (!Id.safeParse(protocol.experimentId).success || !Id.safeParse(protocol.version).success) throw fail("research_protocol_invalid");
  const registered = registrationTime(protocol.registeredAt);
  if (!Number.isFinite(registered)) throw fail("research_protocol_invalid", "registeredAt");
  if (!Timestamp.safeParse(input.evaluationStartedAt).success || !Timestamp.safeParse(now).success
      || Date.parse(input.evaluationStartedAt) > Date.parse(now)) throw fail("research_protocol_invalid", "evaluationStartedAt");
  // Thresholds and baseline are fixed in the protocol before any holdout access.
  if (registered > Date.parse(input.evaluationStartedAt)) throw fail("research_registration_after_access");

  // The manifest binds exactly the declared snapshot, and the snapshot is the one the repository admitted.
  const snapshot = datasets.resolve(context, split.snapshotId);
  const binding = manifest.body.datasets;
  if (binding.length !== 1 || binding[0].datasetId !== split.datasetId || binding[0].snapshotId !== split.snapshotId
      || binding[0].snapshotDigest !== split.snapshotDigest || snapshot.snapshotDigest !== split.snapshotDigest
      || binding[0].schemaDigest !== snapshot.body.schemaDigest
      || snapshot.body.datasetId !== split.datasetId) {
    throw fail("research_snapshot_unbound");
  }

  // Rights are re-evaluated now, against the current policy version, for each use the split makes.
  const uses = [...(split.train.length || split.validation.length ? ["training" as const] : []), "evaluation" as const];
  for (const use of uses) {
    const decision = await datasets.admitUse(context, split.snapshotId, use, "aggregate_metrics", now);
    if (decision.status !== "permitted") throw fail("research_rights_blocked", `${use}:${decision.reason}`);
    if (decision.currentPolicyDigest !== binding[0].policyDigest) throw fail("research_policy_stale", use);
  }

  // The split is a partition of the snapshot's records: each record in exactly one part.
  const records = new Map(snapshot.body.records.map(record => [record.id, record]));
  const contextIds = split.context ?? [];
  const cohortOrigins = split.profile === COHORT_ORIGINS;
  if (contextIds.length && ((!cohortOrigins && split.holdout.kind !== "entity_and_time") || !split.origins)) throw fail("research_split_invalid", "context");
  const assigned = [...split.train, ...split.validation, ...split.test, ...contextIds, ...split.excluded.map(e => e.recordId)];
  if (new Set(assigned).size !== assigned.length || assigned.length !== records.size || assigned.some(id => !records.has(id))) {
    throw fail("research_split_not_partition");
  }

  // Time holdout: nothing used for fitting or selection was available after the cutoff; every test event is after it.
  const cutoff = Date.parse(split.holdout.cutoff);
  for (const id of [...split.train, ...split.validation]) {
    if (Date.parse(records.get(id)!.availableAt) > cutoff) throw fail("research_holdout_leak", id);
  }
  // With cohorts, only `time` and `entity_and_time` cohorts must fall after the cutoff; an `entity` cohort may not.
  const timed = split.holdout.kind === "cohorts"
    ? split.holdout.cohorts!.filter(c => c.rule !== "entity").flatMap(c => c.records) : split.test;
  for (const id of timed) {
    if (Date.parse(records.get(id)!.eventTime) <= cutoff) throw fail("research_holdout_leak", id);
  }

  // Entity holdout: declared entities partition the used records, and none appears on both sides.
  const limitations: string[] = [];
  let cohorts: { id: string; rule: ResearchCohort["rule"]; records: number; sharesFittingEntities: boolean; inFittingPeriod: boolean }[] | undefined;
  let originCutoffs: Map<string, string[]> | undefined;
  if (split.holdout.kind === "entity_and_time" || split.holdout.kind === "cohorts") {
    const entities = split.holdout.entities;
    if (!entities) throw fail("research_split_invalid", "entities");
    const used = new Set([...split.train, ...split.validation, ...split.test, ...contextIds]);
    const owner = new Map<string, string>();
    for (const [entity, ids] of Object.entries(entities)) {
      for (const id of ids) {
        if (owner.has(id) || !used.has(id)) throw fail("research_split_invalid", `entity:${entity}`);
        owner.set(id, entity);
      }
    }
    if (owner.size !== used.size) throw fail("research_split_invalid", "entity_cover");
    if (split.holdout.kind === "cohorts") {
      if (!cohortOrigins && (split.origins || contextIds.length)) throw fail("research_split_invalid", "cohorts_with_origins");
      // The cohorts partition the test set: each test record is scored in exactly one population.
      const members = split.holdout.cohorts!.flatMap(c => c.records);
      const test = new Set(split.test);
      if (new Set(members).size !== members.length || members.length !== test.size || members.some(id => !test.has(id))) {
        throw fail("research_split_invalid", "cohort_partition");
      }
    }
    // A held-out entity (any test or context record) never contributes a record to fitting or selection.
    const fitting = new Set([...split.train, ...split.validation].map(id => owner.get(id)));
    const entityHeld = split.holdout.kind === "cohorts"
      ? [...(cohortOrigins ? [] : contextIds), ...split.holdout.cohorts!.filter(c => c.rule !== "time").flatMap(c => c.records)]
      : [...split.test, ...contextIds];
    const leaked = [...new Set(entityHeld.map(id => owner.get(id)!))].filter(entity => fitting.has(entity)).sort();
    if (leaked.length) throw fail("research_entity_leak", leaked.join(","));
    limitations.push("Entity membership is declared by the protocol; snapshot metadata does not prove it.");
    if (split.holdout.kind === "cohorts") {
      cohorts = split.holdout.cohorts!.map(c => {
        const sharesFittingEntities = c.records.some(id => fitting.has(owner.get(id)));
        const inFittingPeriod = c.records.some(id => Date.parse(records.get(id)!.eventTime) <= cutoff);
        if (sharesFittingEntities) limitations.push(`Cohort ${c.id} shares entities with fitting: it measures later periods of in-sample entities, not new entities.`);
        if (inFittingPeriod) limitations.push(`Cohort ${c.id} falls in the fitting period: it measures new entities, not out-of-time performance.`);
        return { id: c.id, rule: c.rule, records: c.records.length, sharesFittingEntities, inFittingPeriod };
      });
      if (cohortOrigins) {
        const byTarget = new Map(split.holdout.cohorts!.flatMap(c => c.records.map(id => [id, c] as const)));
        originCutoffs = checkOrigins(split, records, owner, fail, byTarget);
      }
    } else if (split.origins) checkOrigins(split, records, owner, fail);
  } else if (split.holdout.entities || split.origins) {
    throw fail("research_split_invalid", "entities");
  }

  // Holdout reuse: every earlier protocol version whose test records overlap these, in any snapshot of the same dataset
  // (a correction, a later cumulative snapshot or a re-registration keeps provider record ids), must be declared, and is
  // reported. Overlap counts, not only an identical test set.
  const testSetDigest = await digest("gfm-research-test-set", { snapshotDigest: split.snapshotDigest, test: [...split.test].sort() });
  const test = new Set(split.test);
  const reused = [...new Set(input.prior.filter(p => p.experimentVersion !== protocol.version
      && datasets.resolve(context, p.snapshotId).body.datasetId === split.datasetId && p.test.some(id => test.has(id)))
    .map(p => p.experimentVersion))].sort();
  if (JSON.stringify(reused) !== JSON.stringify([...split.priorTestEvaluations].sort())) throw fail("research_test_reuse_undeclared");
  if (reused.length) limitations.push(`Test records were already evaluated by ${reused.join(", ")}; this is not a fresh holdout.`);
  limitations.push("Provider record metadata and quality declarations are not evidence of truthful records.");

  return immutable({
    dataVersions: [split.snapshotId],
    splitDigest: await digest("gfm-research-split", split),
    testSetDigest,
    ...(cohorts ? { cohorts } : {}),
    counts: { train: split.train.length, validation: split.validation.length, test: split.test.length,
      ...(split.context ? { context: contextIds.length } : {}), excluded: split.excluded.length,
      ...(split.origins ? { origins: originCounts(split.origins) } : {}) },
    ...(split.origins ? { originsDigest: await digest("gfm-research-origins", split.origins) } : {}),
    ...(originCutoffs && { originScope: {
      profile: COHORT_ORIGINS,
      snapshotAsOf: snapshot.body.asOf,
      holdoutCutoff: split.holdout.cutoff,
      cohorts: split.holdout.cohorts!.map(({ id }) => {
        const cutoffs = originCutoffs.get(id)!;
        return { id, finalOrigins: cutoffs.length, earliestOriginAt: cutoffs[0], latestOriginAt: cutoffs[cutoffs.length - 1] };
      }),
    } }),
    limitations,
  });
}

type Fail = (code: string, detail?: string) => Error;
type SnapshotRecord = { id: string; eventTime: string; availableAt: string };

/**
 * Per-origin information cutoffs. Each history read was available by its own origin (reporting lag included) and its
 * event is not after it; each target falls after it. Final origins read their own entity's test and context records.
 * A time cohort may also read its entity's fitting history. An entity-only cohort may start before the holdout cutoff.
 * Development origins read and score only train and validation records. Every test record is a final target and
 * every context record is read as final history.
 */
function checkOrigins(split: ResearchSplit, records: Map<string, SnapshotRecord>, owner: Map<string, string>, fail: Fail,
  byTarget?: ReadonlyMap<string, ResearchCohort>) {
  const origins = split.origins!;
  if (new Set(origins.map(o => o.unitId)).size !== origins.length) throw fail("research_origin_invalid", "duplicate_unit");
  const part = new Map<string, string>();
  for (const [name, members] of [["train", split.train], ["validation", split.validation], ["test", split.test], ["context", split.context ?? []]] as const) {
    for (const id of members) part.set(id, name);
  }
  const cutoff = Date.parse(split.holdout.cutoff);
  const scored = new Set<string>();
  const read = new Set<string>();
  const cutoffs = new Map<string, string[]>();
  for (const origin of origins) {
    const at = Date.parse(origin.originAt);
    const unit = origin.unitId;
    for (const id of [...origin.history, ...origin.targets]) {
      if (!records.has(id) || owner.get(id) !== origin.entity) throw fail("research_origin_invalid", `${unit}:${id}`);
    }
    if (new Set(origin.history).size !== origin.history.length || new Set(origin.targets).size !== origin.targets.length
        || origin.history.some(id => origin.targets.includes(id))) throw fail("research_origin_invalid", unit);
    for (const id of origin.history) {
      const record = records.get(id)!;
      if (Date.parse(record.availableAt) > at || Date.parse(record.eventTime) > at) throw fail("research_history_unavailable", `${unit}:${id}`);
    }
    for (const id of origin.targets) {
      if (Date.parse(records.get(id)!.eventTime) <= at) throw fail("research_target_before_origin", `${unit}:${id}`);
    }
    const final = origin.stage === "final";
    const cohort = final && byTarget ? byTarget.get(origin.targets[0]) : undefined;
    if (final && byTarget && (!cohort || origin.targets.some(id => byTarget.get(id) !== cohort))) {
      throw fail("research_origin_cohort", unit);
    }
    const readable = final ? ["test", "context"] : ["train", "validation"];
    if (cohort?.rule === "time") readable.push("train", "validation");
    const scorable = final ? ["test"] : ["train", "validation"];
    if ((final ? cohort?.rule !== "entity" && at < cutoff : at > cutoff) || origin.history.some(id => !readable.includes(part.get(id)!))
        || origin.targets.some(id => !scorable.includes(part.get(id)!))) throw fail("research_origin_partition", unit);
    if (cohort) {
      const group = cutoffs.get(cohort.id) ?? [];
      group.push(origin.originAt);
      cutoffs.set(cohort.id, group);
    }
    if (final) {
      origin.targets.forEach(id => scored.add(id));
      origin.history.forEach(id => read.add(id));
    }
  }
  const unscored = split.test.filter(id => !scored.has(id));
  if (unscored.length) throw fail("research_test_unscored", unscored[0]);
  const unread = (split.context ?? []).filter(id => !read.has(id) || scored.has(id));
  if (unread.length) throw fail("research_context_unread", unread[0]);
  for (const group of cutoffs.values()) group.sort((a, b) => Date.parse(a) - Date.parse(b));
  return cutoffs;
}

function originCounts(origins: ResearchOrigin[]) {
  const final = origins.filter(o => o.stage === "final");
  return { development: origins.length - final.length, final: final.length,
    historyReads: origins.reduce((sum, o) => sum + o.history.length, 0) };
}
