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
 */
export type ResearchSplit = {
  datasetId: string; snapshotId: string; snapshotDigest: string;
  holdout: {
    kind: "time" | "entity_and_time";
    /** Train and validation records must be available by the cutoff; test events must fall after it. */
    cutoff: string;
    /** Required for `entity_and_time`: entity -> its record ids, declared before execution. */
    entities?: Record<string, string[]>;
  };
  train: string[]; validation: string[]; test: string[];
  excluded: { recordId: string; reason: string }[];
  /** Earlier protocol versions of this experiment whose test records overlap this test set, in the same snapshot lineage. */
  priorTestEvaluations: string[];
};

const isId = (value: unknown) => Id.safeParse(value).success;
const ids = (value: unknown) => Array.isArray(value) && value.every(isId);
const keys = (value: object, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
/** Strict shape check: unknown fields are rejected, as in the domain schemas. */
export function parseResearchSplit(value: unknown): ResearchSplit | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const s = value as Record<string, unknown>;
  const h = s.holdout as Record<string, unknown> | undefined;
  const entities = h?.entities as Record<string, unknown> | undefined;
  const excluded = s.excluded;
  const valid = keys(s, ["datasetId", "snapshotId", "snapshotDigest", "holdout", "train", "validation", "test", "excluded", "priorTestEvaluations"])
    && isId(s.datasetId) && isId(s.snapshotId) && typeof s.snapshotDigest === "string" && Digest.safeParse(s.snapshotDigest).success
    && typeof h === "object" && h !== null && keys(h, ["kind", "cutoff", "entities"]) && (h.kind === "time" || h.kind === "entity_and_time")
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

/** The first snapshot of a correction lineage: a corrected snapshot keeps the record ids of the one it corrects. */
function lineageRoot(context: Admission, datasets: DatasetRepository, snapshotId: string) {
  let snapshot = datasets.resolve(context, snapshotId);
  while (snapshot.body.parentSnapshotId) snapshot = datasets.resolve(context, snapshot.body.parentSnapshotId);
  return snapshot.body.id;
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
  const assigned = [...split.train, ...split.validation, ...split.test, ...split.excluded.map(e => e.recordId)];
  if (new Set(assigned).size !== assigned.length || assigned.length !== records.size || assigned.some(id => !records.has(id))) {
    throw fail("research_split_not_partition");
  }

  // Time holdout: nothing used for fitting or selection was available after the cutoff; every test event is after it.
  const cutoff = Date.parse(split.holdout.cutoff);
  for (const id of [...split.train, ...split.validation]) {
    if (Date.parse(records.get(id)!.availableAt) > cutoff) throw fail("research_holdout_leak", id);
  }
  for (const id of split.test) {
    if (Date.parse(records.get(id)!.eventTime) <= cutoff) throw fail("research_holdout_leak", id);
  }

  // Entity holdout: declared entities partition the used records, and none appears on both sides.
  const limitations: string[] = [];
  if (split.holdout.kind === "entity_and_time") {
    const entities = split.holdout.entities;
    if (!entities) throw fail("research_split_invalid", "entities");
    const used = new Set([...split.train, ...split.validation, ...split.test]);
    const owner = new Map<string, string>();
    for (const [entity, ids] of Object.entries(entities)) {
      for (const id of ids) {
        if (owner.has(id) || !used.has(id)) throw fail("research_split_invalid", `entity:${entity}`);
        owner.set(id, entity);
      }
    }
    if (owner.size !== used.size) throw fail("research_split_invalid", "entity_cover");
    const fitting = new Set([...split.train, ...split.validation].map(id => owner.get(id)));
    const leaked = [...new Set(split.test.map(id => owner.get(id)!))].filter(entity => fitting.has(entity)).sort();
    if (leaked.length) throw fail("research_entity_leak", leaked.join(","));
    limitations.push("Entity membership is declared by the protocol; snapshot metadata does not prove it.");
  } else if (split.holdout.entities) {
    throw fail("research_split_invalid", "entities");
  }

  // Holdout reuse: every earlier protocol version whose test records overlap these, in this snapshot or any correction
  // of the same lineage, must be declared, and is reported. Overlap counts, not only an identical test set.
  const testSetDigest = await digest("gfm-research-test-set", { snapshotDigest: split.snapshotDigest, test: [...split.test].sort() });
  const root = lineageRoot(context, datasets, split.snapshotId);
  const test = new Set(split.test);
  const reused = [...new Set(input.prior.filter(p => p.experimentVersion !== protocol.version
      && lineageRoot(context, datasets, p.snapshotId) === root && p.test.some(id => test.has(id)))
    .map(p => p.experimentVersion))].sort();
  if (JSON.stringify(reused) !== JSON.stringify([...split.priorTestEvaluations].sort())) throw fail("research_test_reuse_undeclared");
  if (reused.length) limitations.push(`Test records were already evaluated by ${reused.join(", ")}; this is not a fresh holdout.`);
  limitations.push("Provider record metadata and quality declarations are not evidence of truthful records.");

  return immutable({
    dataVersions: [split.snapshotId],
    splitDigest: await digest("gfm-research-split", split),
    testSetDigest,
    counts: { train: split.train.length, validation: split.validation.length, test: split.test.length, excluded: split.excluded.length },
    limitations,
  });
}
