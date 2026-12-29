/** Offline reference for #1515 and #1537: what a provider's terms allow, and one decision every consumer shares.
 * It reads synthetic records only. No route, job or export calls it yet, and a permitted result is not legal advice. */
import { z } from "zod";
import { Id, Timestamp, digest } from "./common";

/** Each use is a separate right. Holding one never implies another. */
export const sourceOperations = ["ingest", "cache", "store", "compute", "historical_replay", "ai_inference",
  "ai_training", "derived_statistics", "external_reporting", "redistribution"] as const;
export type SourceOperation = (typeof sourceOperations)[number];
/** Operations whose result leaves the organization. */
const outbound: readonly SourceOperation[] = ["external_reporting", "redistribution"];
/** The only bases that can carry a grant. Any other basis refuses every operation, whatever its grants say. */
const permittingBases = ["signed_agreement", "synthetic_fixture"] as const;
/** Transformations that can turn a restricted record into a disclosable statistic. Masking and renaming cannot. */
export const disclosingTransformations = ["period_total", "group_mean", "group_count"] as const;
const cosmetic = ["identity", "mask", "rename"] as const;
const Transformation = z.enum([...disclosingTransformations, ...cosmetic]);

const PrivateRef = z.string().regex(/^private:[A-Za-z0-9._-]{1,120}$/);
const Grant = z.strictObject({
  state: z.enum(["permitted", "denied", "unknown"]),
  roles: z.array(Id), purposes: z.array(Id),
  /** Recipients the terms name. Only read for outbound operations. */
  recipients: z.array(Id),
  /** Disclosing transformations the terms cover for this operation. */
  transformations: z.array(z.enum(disclosingTransformations)),
});
const Gap = z.strictObject({ component: z.enum(["proprietary", "upstream"]), concern: z.enum(["ownership", "maintenance"]), note: z.string().min(1) });

export const ProviderTerms = z.strictObject({
  sourceId: Id, sourceVersion: Id, organizationId: Id,
  revision: z.number().int().positive(), recordedAt: Timestamp,
  effectiveFrom: Timestamp, effectiveUntil: Timestamp,
  seller: PrivateRef, rightsOwner: PrivateRef.nullable(), signedTerms: PrivateRef.nullable(),
  /** A public URL or a file already in the repository says where bytes came from, not that they are licensed. A code
   * licence covers the code beside the bytes, not the data, weights or generated content. */
  basis: z.enum(["signed_agreement", "synthetic_fixture", "public_url", "committed_file", "code_licence"]),
  territories: z.array(Id).min(1), requiredNotices: z.array(z.string().min(1)),
  gaps: z.array(Gap),
  /** Left out means unknown, and unknown is refused. */
  grants: z.partialRecord(z.enum(sourceOperations), Grant),
  reviewOwner: Id,
  onLapse: z.enum(["hold", "delete"]), retainEvidenceDigest: z.boolean(),
}).refine(t => Date.parse(t.effectiveFrom) < Date.parse(t.effectiveUntil), "terms interval is empty")
  .refine(t => t.basis !== "signed_agreement" || (t.signedTerms !== null && t.rightsOwner !== null), "a signed agreement names its terms and rights owner");
export type ProviderTerms = z.infer<typeof ProviderTerms>;

/** A field is a source column or is derived from other fields by one named transformation. */
const Field = z.union([
  z.strictObject({ name: Id, sourceId: Id, sourceVersion: Id }),
  z.strictObject({ name: Id, from: z.array(Id).min(1), transformation: Transformation }),
]);
export type LineageField = z.infer<typeof Field>;

export const PermissionRequest = z.strictObject({
  organizationId: Id, projectId: Id, subjectId: Id, role: Id, purpose: Id,
  operation: z.enum(sourceOperations), territory: Id, evaluatedAt: Timestamp,
  /** Null for work that stays inside the organization. */
  recipientId: Id.nullable(),
  outputs: z.array(Id).min(1), fields: z.array(Field).min(1),
});
export type PermissionRequest = z.infer<typeof PermissionRequest>;

export type SourceFinding = { sourceId: string; sourceVersion: string; revision: number | null; reasons: string[]; reviewOwner: string | null };
export type PermissionDecision = {
  outcome: "permitted" | "denied"; operation: string | null; evaluatedAt: string | null;
  reasons: string[]; sources: SourceFinding[]; notices: string[];
};

type Path = { sourceId: string; sourceVersion: string; steps: string[] };

/** Every route from an output back to a source column. Null when a field is missing, repeated or circular. */
function lineage(request: PermissionRequest): Path[] | null {
  const fields = new Map(request.fields.map(field => [field.name, field]));
  if (fields.size !== request.fields.length) return null;
  const paths: Path[] = [];
  const walk = (name: string, steps: string[], open: ReadonlySet<string>): boolean => {
    const field = fields.get(name);
    if (!field || open.has(name) || paths.length > 1000) return false;
    if ("sourceId" in field) { paths.push({ sourceId: field.sourceId, sourceVersion: field.sourceVersion, steps }); return true; }
    const next = new Set(open).add(name);
    return field.from.every(parent => walk(parent, [...steps, field.transformation], next));
  };
  return request.outputs.every(output => walk(output, [], new Set())) ? paths : null;
}

/** The terms in force: the highest revision recorded by then. Two different records with that revision conflict. */
function current(terms: readonly ProviderTerms[], request: PermissionRequest, sourceId: string, sourceVersion: string) {
  const at = Date.parse(request.evaluatedAt);
  const known = terms.filter(t => t.organizationId === request.organizationId && t.sourceId === sourceId
    && t.sourceVersion === sourceVersion && Date.parse(t.recordedAt) <= at);
  const revision = Math.max(...known.map(t => t.revision));
  return known.filter(t => t.revision === revision);
}

function assess(record: ProviderTerms, request: PermissionRequest, paths: readonly Path[]): string[] {
  const reasons: string[] = [];
  const at = Date.parse(request.evaluatedAt);
  if (!(permittingBases as readonly string[]).includes(record.basis)) reasons.push("basis_is_not_a_licence");
  if (at < Date.parse(record.effectiveFrom)) reasons.push("terms_not_yet_effective");
  if (at >= Date.parse(record.effectiveUntil)) reasons.push("terms_expired");
  if (!record.territories.includes(request.territory)) reasons.push("territory_not_covered");
  if (record.gaps.some(gap => gap.concern === "ownership")) reasons.push("ownership_unresolved");

  const isOutbound = outbound.includes(request.operation);
  const undisclosed = paths.some(path => !path.steps.some(step => (disclosingTransformations as readonly string[]).includes(step)));
  // A raw, masked or renamed column sent out is redistribution, whatever the caller calls it.
  const needed = new Set<SourceOperation>([request.operation]);
  if (isOutbound && undisclosed) needed.add("redistribution");
  if (isOutbound && !undisclosed) needed.add("derived_statistics");
  for (const operation of needed) {
    const grant = record.grants[operation];
    if (!grant || grant.state === "unknown") { reasons.push(`permission_unknown:${operation}`); continue; }
    if (grant.state === "denied") { reasons.push(`permission_denied:${operation}`); continue; }
    if (!grant.roles.includes(request.role)) reasons.push(`role_not_covered:${operation}`);
    if (!grant.purposes.includes(request.purpose)) reasons.push(`purpose_not_covered:${operation}`);
    if (isOutbound && operation === request.operation) {
      if (request.recipientId === null || !grant.recipients.includes(request.recipientId)) reasons.push(`recipient_not_covered:${operation}`);
      if (!undisclosed && !paths.every(path => path.steps.some(step => (grant.transformations as readonly string[]).includes(step)))) {
        reasons.push(`transformation_not_covered:${operation}`);
      }
    }
  }
  return [...new Set(reasons)].sort();
}

const sourceKey = (s: { sourceId: string; sourceVersion: string }) => `${s.sourceId}@${s.sourceVersion}`;
const revisionKey = (s: { sourceId: string; sourceVersion: string; revision: number | null }) => `${sourceKey(s)}#${s.revision}`;
const refused = (reason: string, request?: PermissionRequest): PermissionDecision => ({ outcome: "denied", reasons: [reason],
  operation: request?.operation ?? null, evaluatedAt: request?.evaluatedAt ?? null, sources: [], notices: [] });

/** The one decision for ingest, queue, read, inference, export, retention and publication. Every source behind the
 * requested outputs must permit the operation. It returns reasons and references, never a data value. */
export function decidePermission(input: unknown, records: unknown): PermissionDecision {
  const request = PermissionRequest.safeParse(input);
  if (!request.success) return refused("request_invalid");
  const terms = z.array(ProviderTerms).safeParse(records);
  if (!terms.success) return refused("terms_invalid", request.data);
  if (outbound.includes(request.data.operation) !== (request.data.recipientId !== null)) return refused("recipient_mismatch", request.data);
  const paths = lineage(request.data);
  if (!paths) return refused("lineage_unresolved", request.data);

  const bySource = new Map<string, Path[]>();
  for (const path of paths) { const key = `${path.sourceId}\0${path.sourceVersion}`; bySource.set(key, [...(bySource.get(key) ?? []), path]); }
  const notices = new Set<string>();
  const sources = [...bySource.values()].map((group): SourceFinding => {
    const { sourceId, sourceVersion } = group[0]!;
    const found = current(terms.data, request.data, sourceId, sourceVersion);
    if (found.length === 0) return { sourceId, sourceVersion, revision: null, reasons: ["terms_missing"], reviewOwner: null };
    const record = found[0]!;
    if (found.length > 1) return { sourceId, sourceVersion, revision: record.revision, reasons: ["terms_conflict"], reviewOwner: record.reviewOwner };
    record.requiredNotices.forEach(notice => notices.add(notice));
    return { sourceId, sourceVersion, revision: record.revision, reasons: assess(record, request.data, group), reviewOwner: record.reviewOwner };
  }).sort((a, b) => sourceKey(a) < sourceKey(b) ? -1 : 1);
  const reasons = [...new Set(sources.flatMap(source => source.reasons))].sort();
  return { outcome: reasons.length ? "denied" : "permitted", reasons, operation: request.data.operation,
    evaluatedAt: request.data.evaluatedAt, sources, notices: [...notices].sort() };
}

export type IssuedPermission = { request: PermissionRequest; decision: PermissionDecision; decisionDigest: string };
export async function issuePermission(input: unknown, records: unknown): Promise<IssuedPermission> {
  const request = PermissionRequest.parse(input);
  const decision = decidePermission(request, records);
  return { request, decision, decisionDigest: await digest("source-permission", { request, decision }) };
}

export type PermissionRecheck = { deliver: boolean; decision: PermissionDecision; amended: boolean;
  action: "none" | "hold" | "delete"; retainDecisionDigest: string | null };

/** Ask again before a queued delivery, a cached read or a restricted link is used. An earlier permission is never
 * reused, and a refusal is not revived. The strictest lapse action among the refusing sources applies. */
export function recheckPermission(issued: IssuedPermission, records: unknown, now: string): PermissionRecheck {
  const refusal = (reason: string): PermissionRecheck => ({ deliver: false, decision: refused(reason, issued.request),
    amended: false, action: "hold", retainDecisionDigest: issued.decisionDigest });
  if (!Timestamp.safeParse(now).success || Date.parse(now) < Date.parse(issued.request.evaluatedAt)) return refusal("recheck_time_invalid");
  const decision = decidePermission({ ...issued.request, evaluatedAt: now }, records);
  const revision = (d: PermissionDecision) => d.sources.map(revisionKey).join();
  const deliver = issued.decision.outcome === "permitted" && decision.outcome === "permitted";
  const refusing = new Set(decision.sources.filter(s => s.reasons.length).map(revisionKey));
  const parsed = z.array(ProviderTerms).safeParse(records);
  const lapsed = parsed.success ? parsed.data.filter(t => t.organizationId === issued.request.organizationId && refusing.has(revisionKey(t))) : [];
  return { deliver, decision, amended: revision(decision) !== revision(issued.decision),
    action: deliver ? "none" : lapsed.some(t => t.onLapse === "delete") ? "delete" : "hold",
    retainDecisionDigest: lapsed.every(t => t.retainEvidenceDigest) ? issued.decisionDigest : null };
}

/** Counts only, so the summary can be public while agreements stay private. */
export function rightsMatrix(records: readonly ProviderTerms[]): Record<SourceOperation, { permitted: number; denied: number; unknown: number }> {
  const parsed = z.array(ProviderTerms).parse(records);
  return Object.fromEntries(sourceOperations.map(operation => {
    const states = parsed.map(t => t.grants[operation]?.state ?? "unknown");
    const count = (state: string) => states.filter(s => s === state).length;
    return [operation, { permitted: count("permitted"), denied: count("denied"), unknown: count("unknown") }];
  })) as Record<SourceOperation, { permitted: number; denied: number; unknown: number }>;
}

const Commitment = z.strictObject({
  id: Id, reviewer: Id.nullable(), dataRole: z.enum(["controller", "processor", "none"]).nullable(),
  subprocessor: PrivateRef.nullable(), region: Id.nullable(), safeguard: Id.nullable(), recoveryEvidence: PrivateRef.nullable(),
  incidentContact: PrivateRef.nullable(), exitObligation: PrivateRef.nullable(), renewalOn: z.iso.date().nullable(),
  /** A reference to something observed in operation. A promise in a document does not count. */
  operationalProof: PrivateRef.nullable(), gateOwner: Id,
});
export type PilotCommitment = z.infer<typeof Commitment>;

/** Which pilot promises are incomplete, unproven or due, and who must resolve each one. */
export function assessCommitments(input: unknown, today: string) {
  z.iso.date().parse(today);
  const rows = z.array(Commitment).parse(input);
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("commitment_duplicate");
  return rows.map(row => {
    const { id, gateOwner, operationalProof, ...rest } = row;
    const open = Object.entries(rest).filter(([, value]) => value === null).map(([key]) => `missing:${key}`);
    if (operationalProof === null) open.push("operational_proof_missing");
    if (row.renewalOn !== null && row.renewalOn <= today) open.push("renewal_due");
    return { id, status: open.length ? "open" as const : "supported" as const, open: open.sort(), routeTo: open.length ? gateOwner : null };
  });
}
