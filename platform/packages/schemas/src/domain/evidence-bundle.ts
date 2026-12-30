import { z } from "zod";
import { Digest, Id, Scope, Status, Timestamp, bytesDigest, canonical, digest, immutable } from "./common";
import { GFM_SCOPE } from "./admission-bundle";
import { ExperimentPlan, ExperimentResult, evaluate } from "./evidence";
import { Attempt, OutputReceipt, verifyManifest } from "./manifests";
import type { ReplayReceipt } from "./replay";
import { ResearchProtocol } from "./research-protocol";

/**
 * The evidence bundle (#1262 PR 2): one object that gathers a run's records under a digest and says which of the twelve
 * definition-of-done items it lacks. Pure: the caller passes records it has already read and authorized. Nothing here
 * stores, serves, reviews or replays anything.
 *
 * A bundle holds references only, never record contents. Unless the record already carries its own digest (an engine, a
 * snapshot, an output artifact), a reference's `sha256` is the SHA-256 of the record's canonical JSON in UTF-8, so a
 * reader holding the record can recompute it.
 *
 * `complete` means every item is recorded. It does not mean the run passed or that a reviewer approved it: a failed run
 * and a rejecting review are recorded items too. No run kind keeps redacted logs yet, so no bundle is complete today.
 */
export const EVIDENCE_BUNDLE_VERSION = "gefi.evidence-bundle.v1" as const;

export const SubjectKind = z.enum(["cash_run", "valuation_run", "gfm_experiment"]);
export type SubjectKind = z.infer<typeof SubjectKind>;

/** What a review covers (#1258 row 3). There is no live scope: a review of live use is refused. */
export const ReviewScope = z.enum(["numerical_validation", "scientific_evaluation", "research_use", "paper_use"]);
export type ReviewScope = z.infer<typeof ReviewScope>;

const RecordKind = z.enum(["model_version", "engine", "dataset_snapshot", "dataset_policy", "protocol", "cutoff", "split",
  "configuration", "input", "source", "environment", "dependencies", "randomness", "runtime_profile", "manifest", "plan",
  "attempt", "result", "receipt", "artifact", "baseline", "outcome", "reproduction", "replay",
  "review.numerical_validation", "review.scientific_evaluation", "review.research_use", "review.paper_use"]);
const RecordRef = z.object({ kind: RecordKind, id: Id, sha256: Digest }).strict();
export type RecordRef = z.infer<typeof RecordRef>;

export const AbsentReason = z.enum(["no_dataset_input", "cutoff_or_split_not_recorded", "randomness_not_declared",
  "logs_not_recorded", "baseline_not_recorded", "not_reviewed", "review_scope_not_recorded", "review_stale",
  "reproduction_not_available"]);
export type AbsentReason = z.infer<typeof AbsentReason>;

const Item = z.union([
  z.object({ bound: z.array(RecordRef).min(1) }).strict(),
  z.object({ absent: z.object({ reason: AbsentReason }).strict() }).strict(),
]);
export type EvidenceItem = z.infer<typeof Item>;

/** The twelve definition-of-done items, in their numbered order. */
const Items = z.object({
  modelVersion: Item, datasets: Item, cutoffAndSplit: Item, configuration: Item, runtime: Item, randomness: Item,
  validation: Item, logs: Item, baseline: Item, outcome: Item, review: Item, reproduction: Item,
}).strict();
export const EVIDENCE_ITEMS = Object.keys(Items.shape) as (keyof z.infer<typeof Items>)[];

const Subject = z.object({
  kind: SubjectKind, scope: Scope, modelDefinitionId: Id, modelVersionId: Id, manifestId: Digest, runId: Id, attemptId: Id,
  resultId: Id, status: Status,
}).strict();

export const EvidenceBundle = z.object({
  version: z.literal(EVIDENCE_BUNDLE_VERSION), subject: Subject, items: Items,
  /** Outcomes of replays of this run. Outside `subjectDigest`, so a new replay does not make a review stale. */
  replays: z.array(RecordRef.extend({ kind: z.literal("replay") })),
  complete: z.boolean(),
  /** Every item but the review. A review binds this digest. */
  subjectDigest: Digest,
  /** Everything above, including the review and the replays. */
  bundleDigest: Digest,
}).strict().superRefine((bundle, ctx) => {
  if (bundle.complete !== isComplete(bundle.items)) ctx.addIssue({ code: "custom", path: ["complete"], message: "evidence_bundle_complete" });
});
export type EvidenceBundle = z.infer<typeof EvidenceBundle>;

const isComplete = (items: z.infer<typeof Items>) => EVIDENCE_ITEMS.every((name) => "bound" in items[name]);

/** One reviewer's decision, bound to the `subjectDigest` they reviewed. */
export const ReviewRecord = z.object({
  id: Id, scope: ReviewScope, decision: z.enum(["approve", "reject"]), reason: z.string().min(1),
  reviewerId: Id, requestedBy: Id, subjectDigest: Digest, decidedAt: Timestamp,
}).strict();
export type ReviewRecord = z.infer<typeof ReviewRecord>;

/** How the run can be repeated: the replay class it supports and the command or route that repeats it. */
export const Reproduction = z.object({ replayClass: z.enum(["exact_replay", "approximate_rerun"]), command: z.string().min(1) }).strict();

export type EvidenceRecords = {
  kind: SubjectKind;
  /** The user or pipeline that created the run. An independent reviewer is someone else. */
  createdBy: string;
  manifest: unknown; plan: unknown; attempt: unknown; result: unknown;
  /** Null when the run produced no output. */
  receipt: unknown;
  /** The output bytes, checked against the receipt when given. Omit them when the caller may not read them. */
  artifact?: Uint8Array;
  /** The registered protocol file of a GF-M experiment; null for a run. */
  protocol: Uint8Array | null;
  reproduction: z.infer<typeof Reproduction> | null;
  /** Decisions by reviewers who are currently authorized; the caller checks that. Independence is checked here. */
  reviews: readonly unknown[];
  /** True when the run has a review recorded before review scopes existed (a cash review). It cannot bind the item. */
  hasUnscopedReview?: boolean;
  replays: readonly ReplayReceipt[];
};

const fail = (reason: string): never => { throw new Error(`evidence_bundle_${reason}`); };
const recordSha256 = (record: unknown) => bytesDigest(new TextEncoder().encode(canonical(record)));
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const unique = (records: readonly { id: string }[]) => new Set(records.map((r) => r.id)).size === records.length;
const absent = (reason: AbsentReason): EvidenceItem => ({ absent: { reason } });

const digests = async (body: Pick<EvidenceBundle, "version" | "subject" | "items" | "replays" | "complete">) => {
  const { review, ...reviewed } = body.items;
  const subjectDigest = await digest("evidence-subject.v1", { version: body.version, subject: body.subject, items: reviewed });
  return { subjectDigest, bundleDigest: await digest("evidence-bundle.v1", { subjectDigest, review, replays: body.replays, complete: body.complete }) };
};

/** Builds the bundle. Throws `evidence_bundle_<reason>` when the records do not belong together. */
export async function buildEvidenceBundle(records: EvidenceRecords): Promise<EvidenceBundle> {
  const { kind } = records;
  const manifest = await verifyManifest(records.manifest);
  const { body, manifestId } = manifest;
  const plan = ExperimentPlan.parse(records.plan);
  const attempt = Attempt.parse(records.attempt);
  const result = ExperimentResult.parse(records.result);
  const receipt = records.receipt === null ? null : OutputReceipt.parse(records.receipt);
  const v2 = "manifestVersion" in body ? body : null;

  if ((kind === "gfm_experiment") !== (body.parameters.scope === GFM_SCOPE) || (kind === "gfm_experiment") !== (records.protocol !== null)) fail("subject_kind");
  if ([plan, result, ...(receipt ? [receipt] : [])].some((r) => r.manifestId !== manifestId || canonical(r.scope) !== canonical(body.scope))
    || attempt.manifestId !== manifestId || result.attemptId !== attempt.id || result.parentAttemptId !== attempt.parentAttemptId
    || result.wire.runId !== attempt.runId || result.experimentId !== plan.id || result.experimentVersion !== plan.version) fail("lineage");
  if (result.wire.sourceRevision !== body.sourceRevision || result.environmentDigest !== body.environmentDigest
    || canonical(result.dataVersions) !== canonical(body.datasets.map((d) => d.snapshotId))
    || result.configurationDigest !== await digest("configuration", body.parameters)
    || result.criteriaDigest !== await digest("criteria", plan.criteria)) fail("result_identity");
  if (receipt ? receipt.attemptId !== attempt.id || receipt.runId !== attempt.runId || receipt.modelVersionId !== body.modelVersionId
    || result.artifacts.length !== 1 || result.artifacts[0]!.receiptId !== receipt.id : result.artifacts.length !== 0) fail("receipt");
  if (records.artifact && (!receipt || records.artifact.byteLength !== receipt.artifact.bytes
    || await bytesDigest(records.artifact) !== receipt.artifact.sha256)) fail("artifact_bytes");
  if (result.wire.status === "passed" && evaluate(plan, result.metrics) !== "passed") fail("outcome");

  const ref = async (recordKind: RecordRef["kind"], id: string, record: unknown): Promise<RecordRef> => ({ kind: recordKind, id, sha256: await recordSha256(record) });
  const protocol = records.protocol ? await readProtocol(records.protocol, body.parameters) : null;

  let cutoffAndSplit = absent("cutoff_or_split_not_recorded");
  // A GF-M protocol states its information cutoff and data split; the manifest binds the protocol's bytes.
  if (protocol) cutoffAndSplit = { bound: [protocol.ref] };
  else if (v2 && v2.cutoff !== null && v2.split !== null) {
    cutoffAndSplit = { bound: [
      ...(v2.protocol ? [{ kind: "protocol" as const, id: v2.protocol.id, sha256: v2.protocol.sha256 }] : []),
      await ref("cutoff", manifestId, v2.cutoff), { kind: "split", id: manifestId, sha256: v2.split.sha256 },
    ] };
  }
  const reproduction = records.reproduction === null ? null : Reproduction.parse(records.reproduction);

  const items = {
    modelVersion: { bound: [
      await ref("model_version", body.modelVersionId, { modelDefinitionId: body.modelDefinitionId, modelVersionId: body.modelVersionId }),
      { kind: "engine", id: body.engine.id, sha256: body.engine.sha256 },
    ] },
    datasets: body.datasets.length ? { bound: body.datasets.flatMap((d) => [
      { kind: "dataset_snapshot" as const, id: d.snapshotId, sha256: d.snapshotDigest },
      { kind: "dataset_policy" as const, id: d.datasetId, sha256: d.policyDigest },
    ]) } : absent("no_dataset_input"),
    cutoffAndSplit,
    configuration: { bound: [
      { kind: "configuration", id: manifestId, sha256: result.configurationDigest },
      ...(v2?.inputs ?? []).map((input) => ({ kind: "input" as const, id: input.name, sha256: input.sha256 })),
    ] },
    runtime: { bound: [
      { kind: "source", id: body.sourceRevision, sha256: body.sourceDigest },
      { kind: "environment", id: manifestId, sha256: body.environmentDigest },
      ...(v2 ? [await ref("dependencies", manifestId, v2.dependencies)] : []),
    ] },
    randomness: v2 ? { bound: [await ref("randomness", manifestId, v2.randomness), await ref("runtime_profile", manifestId, v2.runtimeProfile)] }
      : absent("randomness_not_declared"),
    // Each of these records passed its closed schema above.
    validation: { bound: [
      await ref("manifest", manifestId, manifest), await ref("plan", plan.id, plan), await ref("attempt", attempt.id, attempt),
      await ref("result", result.id, result),
      ...(receipt ? [await ref("receipt", receipt.id, receipt), { kind: "artifact" as const, id: receipt.artifact.id, sha256: receipt.artifact.sha256 }] : []),
    ] },
    logs: absent("logs_not_recorded"),
    baseline: protocol ? { bound: [await ref("baseline", protocol.ref.id, protocol.baseline)] } : absent("baseline_not_recorded"),
    outcome: { bound: [await ref("outcome", result.id, { status: result.wire.status, reason: result.wire.reason ?? null,
      states: result.states, limitations: result.limitations })] },
    review: absent("not_reviewed"),
    reproduction: reproduction ? { bound: [await ref("reproduction", reproduction.replayClass, reproduction)] } : absent("reproduction_not_available"),
  } satisfies z.input<typeof Items> as z.infer<typeof Items>;

  const subject = { kind, scope: body.scope, modelDefinitionId: body.modelDefinitionId, modelVersionId: body.modelVersionId, manifestId,
    runId: attempt.runId, attemptId: attempt.id, resultId: result.id, status: result.wire.status };
  const base = { version: EVIDENCE_BUNDLE_VERSION, subject, items, replays: [], complete: false };
  const { subjectDigest } = await digests(base);

  items.review = await reviewItem(records, subjectDigest);
  if (records.replays.some((r) => r.originalReceiptId !== receipt?.id || r.originalAttemptId !== attempt.id)) fail("replay_lineage");
  const replays = await Promise.all(records.replays.map((r) => ref("replay", r.requestAttemptId, r)));
  if (!unique(replays)) fail("duplicate_replay");
  const complete = { ...base, replays: replays.sort(byId), complete: isComplete(items) };
  return immutable(EvidenceBundle.parse({ ...complete, ...await digests(complete as EvidenceBundle) }));
}

async function readProtocol(bytes: Uint8Array, parameters: Record<string, unknown>) {
  const sha256 = await bytesDigest(bytes);
  if (sha256 !== parameters.protocolSha256) fail("protocol_digest");
  const document: unknown = JSON.parse(new TextDecoder().decode(bytes));
  // Protocols registered since #1268, and later versions of earlier ones, are closed research protocols.
  const closed = ResearchProtocol.safeParse(document).data;
  const parsed = closed ? { experimentId: closed.experimentId, baseline: closed.baselines }
    : z.object({ experimentId: Id, informationCutoff: z.string().min(1), dataSplit: z.json(), baseline: z.json() }).parse(document);
  return { ref: { kind: "protocol" as const, id: parsed.experimentId, sha256 }, baseline: parsed.baseline };
}

/** Item 11 (#1258 rows 3 and 4): scoped decisions on this exact subject, each by someone who neither created the run nor asked for the review. */
async function reviewItem(records: EvidenceRecords, subjectDigest: string): Promise<EvidenceItem> {
  const reviews = records.reviews.map((review) => ReviewRecord.parse(review));
  if (!unique(reviews)) fail("duplicate_review");
  if (reviews.some((r) => r.reviewerId === r.requestedBy || r.reviewerId === records.createdBy)) fail("review_not_independent");
  const current = reviews.filter((r) => r.subjectDigest === subjectDigest).sort(byId);
  if (current.length) {
    return { bound: await Promise.all(current.map(async (r) => ({ kind: `review.${r.scope}` as const, id: r.id, sha256: await recordSha256(r) }))) };
  }
  return absent(reviews.length ? "review_stale" : records.hasUnscopedReview ? "review_scope_not_recorded" : "not_reviewed");
}

/** Reads a stored bundle and recomputes both digests. The referenced records are the reader's to check. */
export async function verifyEvidenceBundle(input: unknown): Promise<EvidenceBundle> {
  const bundle = EvidenceBundle.parse(input);
  const expected = await digests(bundle);
  if (bundle.subjectDigest !== expected.subjectDigest) fail("subject_digest");
  if (bundle.bundleDigest !== expected.bundleDigest) fail("bundle_digest");
  return immutable(bundle);
}
