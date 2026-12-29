// Reads the two recorded registry corrections (GF-M15) for the KYB Graph model page. The records come from
// platform/evaluation/kyb_correction_view.py, which takes them unchanged from a retained result. Nothing is calculated
// here beyond checking that the recorded figures agree with each other. A share that was not calculated is null and is
// shown in words, never as 0 or a blank.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./kyb-correction-observed.json" with { type: "json" };

export const KYB_RESULT = {
  path: "evaluation/results/kyb-registry-corrections-v1/attempt-1/result.json",
  sha256: "12960486cb44808d5201ce7353d71fd0675668e971f1e54ac82f3304c74f85e1",
} as const;

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/);
const recordId = z.string().regex(/^[A-Z]$/);
const members = z.array(recordId).min(1);
const share = z.object({ numerator: z.string().regex(/^[1-9]\d{0,5}$/), denominator: z.string().regex(/^[1-9]\d{0,5}$/) }).strict();
type Share = z.infer<typeof share>;

const version = z.object({
  source: z.object({ id: z.string(), revision: z.enum(["1", "2"]), effectiveFrom: day, availableOn: day }).strict(),
  asOfDate: day,
  groups: z.array(members).min(2),
  claims: z.array(z.object({
    entityId: recordId, members, status: z.enum(["consistent", "conflicting_evidence"]), share: share.nullable(),
    declaredShares: z.array(share).min(2).nullable(), noOwnerNamed: z.boolean(),
  }).strict()).min(1),
  unattributedShare: share.nullable(),
  numericCoverageStatus: z.enum(["incomplete_unattributed", "conflicting_evidence"]),
  reviewCoverageStatus: z.literal("incomplete"), reviewStatus: z.literal("unreviewed"), overallKYBAssessment: z.literal("not_assessed"),
}).strict();
type Version = z.infer<typeof version>;

const caseSchema = z.object({
  before: version, after: version,
  correction: z.object({ id: z.string(), kind: z.enum(["link", "split"]), recordIds: z.tuple([z.literal("A"), z.literal("B")]), sourceVersionId: z.string(), effectiveFrom: day, availableOn: day }).strict(),
  membershipChanges: z.array(z.object({ recordId, beforeMembers: members, afterMembers: members }).strict()).length(2),
  note: z.object({
    recordedOn: day, scope: z.literal("synthetic_fixture_annotation_not_human_review"),
    finding: z.literal("unresolved_ownership_requires_follow_up"), sourceVersionId: z.string(),
  }).strict(),
  earlierVersionReadBack: z.literal("unchanged"), earlierReferenceApplicability: z.literal("historical_only"),
  newVersionReviewStatus: z.literal("unreviewed"), requiresIndependentNewReview: z.literal(true),
  refusals: z.tuple([
    z.object({ stage: z.literal("historical_reference_binding"), reason: z.literal("investigation_reference_source_mismatch") }).strict(),
    z.object({ stage: z.literal("source_availability_before_trace"), reason: z.literal("source_revision_not_available_at_cutoff") }).strict(),
  ]),
}).strict();

const stored = <K extends string>(id: K) => z.object({ id: z.literal(id), record: z.object({ json: z.string(), sha256: digest }).strict() }).strict();
const reportSchema = z.object({
  schema: z.literal("gefi.kyb-correction-view.v1"),
  scope: z.literal("fixed_synthetic_temporal_conformance_not_matching_evaluation_or_actual_review"),
  modelVersion: z.literal("kyb-registry-correction-1.0.0"),
  source: z.object({ path: z.literal(KYB_RESULT.path), sha256: z.literal(KYB_RESULT.sha256) }).strict(),
  cases: z.tuple([stored("link"), stored("split")]),
}).strict();

const disagree = (): never => { throw new Error("The recorded figures do not agree with each other."); };
const must = (ok: boolean) => { if (!ok) disagree(); };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-01-31" → "31 January 2026". */
export const dayText = (value: string) => { const [y, m, d] = value.split("-"); return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`; };
const percent = (value: Share) => {
  const scaled = BigInt(value.numerator) * 100n, d = BigInt(value.denominator);
  must(scaled % d === 0n && scaled <= 100n * d);
  return `${scaled / d}%`;
};
/** An exact share, or the reason there is none: 2/5 → "40% (2/5)". */
export const shareText = (value: Share | null) => value === null ? "Not calculated: the ownership claims conflict" : `${percent(value)} (${value.numerator}/${value.denominator})`;
const listed = (items: readonly string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
const recordsText = (ids: readonly string[]) => `${ids.length === 1 ? "Record" : "Records"} ${listed(ids)}`;
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item, i) => item === b[i]);
const groupOf = (side: Version, id: string) => side.groups.find((group) => group.includes(id)) ?? disagree();
const together = (side: Version) => groupOf(side, "A").includes("B");

/** The recorded share of S with no attributed owner must be the sum of the claims whose holder names no owner of its own. */
function checkVersion(side: Version) {
  const ids = side.groups.flat();
  must(new Set(ids).size === ids.length && side.asOfDate === side.source.availableOn);
  for (const claim of side.claims) {
    must(same(claim.members, groupOf(side, claim.entityId)));
    const conflicting = claim.status === "conflicting_evidence";
    must(conflicting === (claim.share === null) && conflicting === (claim.declaredShares !== null));
  }
  const conflict = side.claims.some((claim) => claim.share === null);
  must(conflict === (side.unattributedShare === null) && conflict === (side.numericCoverageStatus === "conflicting_evidence"));
  if (!side.unattributedShare) return;
  let n = 0n, d = 1n;
  for (const claim of side.claims) if (claim.share && claim.noOwnerNamed) {
    const [a, b] = [BigInt(claim.share.numerator), BigInt(claim.share.denominator)];
    n = n * b + a * d; d *= b;
  }
  must(n * BigInt(side.unattributedShare.denominator) === BigInt(side.unattributedShare.numerator) * d);
}

function claimsText(side: Version) {
  return side.claims.map((claim) => {
    const who = `${recordsText(claim.members)}${claim.members.length > 1 ? ", as one entity" : ""}`;
    if (claim.declaredShares) return `${who}: claims of ${listed(claim.declaredShares.map(percent))} compete, so no holding is stated`;
    return `${who}: ${claim.share ? percent(claim.share) : disagree()}${claim.noOwnerNamed ? ", but names no owner of its own" : ""}`;
  });
}

/** Where the share of S with no attributed owner comes from, in one sentence. */
function shareReason(side: Version) {
  const competing = side.claims.find((claim) => claim.declaredShares);
  if (competing?.declaredShares)
    return `The earlier claims of ${listed(competing.declaredShares.map(percent))} now compete for the same holding, so no share is calculated.`;
  const open = side.claims.filter((claim) => claim.noOwnerNamed);
  const parts = open.map((claim) => `the ${claim.share ? percent(claim.share) : disagree()} held by ${listed(claim.members)}`);
  return `This is ${parts.join(" plus ")}, because ${listed(open.flatMap((claim) => claim.members))} ${open.length === 1 ? "names" : "name"} no owner.`;
}

const TITLES = { link: "Two records become one entity", split: "One entity becomes two" } as const;

function decodeCase(id: "link" | "split", record: { json: string; sha256: string }) {
  if (createHash("sha256").update(record.json).digest("hex") !== record.sha256) throw new Error("A recorded case does not match its digest.");
  const value = caseSchema.parse(JSON.parse(record.json));
  const { before, after, correction, note } = value;
  must(correction.kind === id && correction.sourceVersionId === after.source.id && note.sourceVersionId === before.source.id);
  must(before.source.revision === "1" && after.source.revision === "2");
  must(correction.effectiveFrom === after.source.effectiveFrom && correction.availableOn === after.source.availableOn);
  // ISO dates sort as text. The note came after the first version and before the correction could be known.
  must(before.source.availableOn <= note.recordedOn && note.recordedOn < after.source.availableOn);
  must(together(before) === (id === "split") && together(after) === (id === "link"));
  checkVersion(before); checkVersion(after);
  value.membershipChanges.forEach((change, i) => must(change.recordId === correction.recordIds[i]
    && same(change.beforeMembers, groupOf(before, change.recordId)) && same(change.afterMembers, groupOf(after, change.recordId))));
  const side = (item: Version) => ({
    available: dayText(item.source.availableOn), effective: dayText(item.source.effectiveFrom), revision: item.source.revision,
    members: recordsText(groupOf(item, "A")), grouping: together(item) ? "One entity" : "Two separate entities",
    claims: claimsText(item), unattributed: shareText(item.unattributedShare), reason: shareReason(item),
  });
  return { id, title: TITLES[id], before: side(before), after: side(after), noteRecorded: dayText(note.recordedOn), sourceIds: [before.source.id, after.source.id] };
}

export function decodeKybCorrections(raw: unknown) {
  const report = reportSchema.parse(raw);
  const [link, split] = report.cases;
  const cases = [decodeCase("link", link.record), decodeCase("split", split.record)];
  // The page states the dates once, so both cases must share them.
  for (const pick of [(c: (typeof cases)[number]) => c.before.available, (c: (typeof cases)[number]) => c.after.available, (c: (typeof cases)[number]) => c.after.effective,
    (c: (typeof cases)[number]) => c.noteRecorded]) must(pick(cases[0]) === pick(cases[1]));
  const { before, after, noteRecorded } = cases[0];
  return { cases, dates: { first: before.available, note: noteRecorded, correction: after.available, effective: after.effective }, source: report.source, modelVersion: report.modelVersion };
}
export type KybCorrections = ReturnType<typeof decodeKybCorrections>;

export function readKybCorrections(raw: unknown = observed) {
  try { return { kind: "ready" as const, value: decodeKybCorrections(raw) }; }
  catch (error) {
    // Schema failures get one plain sentence; the page never shows part of a record.
    const message = error instanceof z.ZodError || error instanceof SyntaxError || !(error instanceof Error) ? "The recorded corrections could not be read." : error.message;
    return { kind: "unavailable" as const, message };
  }
}
