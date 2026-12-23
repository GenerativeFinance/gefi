// #1542: saved model definitions (migration 0042). Versions are never edited: a save names the version it replaces and
// the one it started from, and a save from an out-of-date screen is refused with what changed meanwhile.
// An approval here says the definition was reviewed. It is not permission to run a model or to use its numbers.
import type { TenantClient } from "@gefi/db";
import { canonical, Id } from "@gefi/schemas/domain/common";
import { bodyDigest, calculationInputDigest, definitionChanges, materialDigest, ModelDefinitionBody } from "@gefi/schemas/domain/model-definition-body";
import { z } from "zod";
import type { VerifiedDomainPrincipal } from "./domain-access.js";
import { projectTransactions, type ProjectWork } from "./project-transactions.js";

export class DefinitionError extends Error {
  constructor(readonly code: string, readonly detail?: unknown) { super(code); }
}
const refuse = (code: string, detail?: unknown): never => { throw new DefinitionError(code, detail); };
const Reason = z.string().trim().min(1).max(1000), Version = z.number().int().positive();
const Save = z.strictObject({ body: z.unknown(), changeReason: Reason, headVersion: Version.nullable(), derivedFrom: Version.nullable() })
  .refine(save => (save.headVersion === null) === (save.derivedFrom === null) && (save.derivedFrom ?? 0) <= (save.headVersion ?? 0));
const Calculation = z.strictObject({ dependencyId: Id, modelVersion: z.string().min(1).max(64), input: z.record(z.string(), z.json()) });
const Review = z.strictObject({ decision: z.enum(["approved", "rejected", "withdrawn"]), reason: Reason });

type Row = { version: number; parentVersion: number | null; derivedFrom: number | null; body: string; bodySha256: string; materialSha256: string;
  changeReason: string; editorId: string; createdAt: Date };
type ReviewRow = { version: number; decision: "approved" | "rejected" | "withdrawn"; reason: string; reviewerId: string; createdAt: Date };

const versionsOf = async ({ sql, organizationId, projectId }: ProjectWork, id: string) => [...await sql<Row[]>`select version, parent_version, derived_from, body, body_sha256,
  material_sha256, change_reason, editor_id, created_at from domain_model_definition_versions
  where organization_id = ${organizationId} and project_id = ${projectId} and definition_id = ${id} order by version`];
const reviewsOf = async ({ sql, organizationId, projectId }: ProjectWork, id: string) => [...await sql<ReviewRow[]>`select version, decision, reason, reviewer_id, created_at
  from domain_model_definition_reviews where organization_id = ${organizationId} and project_id = ${projectId} and definition_id = ${id} order by seq`];

/** The stored text, checked against its digests before anyone relies on it. */
async function open(row: Row) {
  const body = ModelDefinitionBody.parse(JSON.parse(row.body));
  if (await bodyDigest(body) !== row.bodySha256 || await materialDigest(body) !== row.materialSha256) return refuse("definition_altered");
  return body;
}
/** The latest decision on this content, whichever version number it was made on. */
function approval(row: Row, rows: Row[], reviews: ReviewRow[]) {
  const last = reviews.filter(review => rows.find(other => other.version === review.version)!.materialSha256 === row.materialSha256).at(-1);
  return last ? { status: last.decision, onVersion: last.version, reviewerId: last.reviewerId, reason: last.reason } : { status: "draft" as const };
}
const at = (rows: Row[], version: number) => rows.find(row => row.version === version) ?? refuse("not_found");

/**
 * The request a pinned calculation may run on, inside the caller's transaction: the version must be approved now, and must
 * name this exact input as a dependency. A changed input is a changed dependency, so it needs a new version and approval first.
 */
export async function approvedRequest(context: ProjectWork, definitionId: string, version: number, raw: unknown) {
  const request = Calculation.safeParse(raw);
  if (!request.success) return refuse("request_invalid");
  const { dependencyId, modelVersion, input } = request.data, inputSha256 = await calculationInputDigest(input);
  const rows = await versionsOf(context, definitionId), row = at(rows, version), body = await open(row);
  const decided = approval(row, rows, await reviewsOf(context, definitionId));
  if (decided.status !== "approved") return refuse("definition_not_approved", { status: decided.status });
  const pinned = body.dependencies.find(dependency => dependency.id === dependencyId);
  if (!pinned) return refuse("input_not_pinned");
  if (pinned.version !== modelVersion) return refuse("model_version_not_approved", { approved: pinned.version });
  if (pinned.sha256 !== inputSha256) return refuse("input_not_approved");
  return { schemaVersion: "gefi.approved-calculation-input.v1" as const, projectId: context.projectId, definitionId, version, materialSha256: row.materialSha256,
    approvedOnVersion: decided.onVersion, reviewerId: decided.reviewerId, dependencyId, modelVersion, inputSha256, input };
}
export type ApprovedRequest = Awaited<ReturnType<typeof approvedRequest>>;

/** Whether the content of one version is approved at this moment. */
export async function approvalNow(context: ProjectWork, definitionId: string, version: number) {
  const rows = await versionsOf(context, definitionId);
  return approval(at(rows, version), rows, await reviewsOf(context, definitionId)).status;
}

export function createModelDefinitions(client: TenantClient, principal: VerifiedDomainPrincipal) {
  const transaction = projectTransactions(client, principal, refuse);
  return {
    /** `headVersion` is the newest version the editor had seen; `derivedFrom` is the one they started editing. */
    async save(projectId: string, definitionId: string, raw: unknown) {
      const input = Save.safeParse(raw), id = Id.safeParse(definitionId);
      if (!input.success || !id.success) return refuse("request_invalid");
      const parsed = ModelDefinitionBody.safeParse(input.data.body);
      if (!parsed.success) return refuse("definition_invalid", parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`));
      const body = parsed.data, { headVersion, derivedFrom, changeReason } = input.data;
      const bodySha256 = await bodyDigest(body), materialSha256 = await materialDigest(body);
      return transaction(projectId, "models:write", async context => {
        const rows = await versionsOf(context, id.data), head = rows.at(-1);
        const answer = (row: Row, delivery: "first" | "repeated") => ({ version: row.version, bodySha256: row.bodySha256, delivery });
        const next = rows.find(row => row.parentVersion === headVersion);
        if (next && next.bodySha256 === bodySha256 && next.derivedFrom === derivedFrom && next.changeReason === changeReason && next.editorId === context.actorId) return answer(next, "repeated");
        if ((head?.version ?? null) !== headVersion) {
          if (!head) return refuse("not_found");
          const seen = headVersion === null ? undefined : rows.find(row => row.version === headVersion);
          return refuse("version_conflict", { headVersion: head.version, editorId: head.editorId, changeReason: head.changeReason,
            changedMeanwhile: seen ? definitionChanges(await open(seen), await open(head)) : [] });
        }
        if (derivedFrom !== null && at(rows, derivedFrom).bodySha256 === bodySha256 && derivedFrom === headVersion) refuse("nothing_changed");
        const row = { version: (headVersion ?? 0) + 1, parentVersion: headVersion, derivedFrom, bodySha256, materialSha256 };
        const { sql, organizationId, actorId } = context;
        await sql`insert into domain_model_definition_versions ${sql({ organization_id: organizationId, project_id: projectId, definition_id: id.data, version: row.version,
          parent_version: headVersion, derived_from: derivedFrom, body: canonical(body), body_sha256: bodySha256, material_sha256: materialSha256, change_reason: changeReason, editor_id: actorId })}`;
        return answer(row as Row, "first");
      });
    },

    async review(projectId: string, definitionId: string, version: number, raw: unknown) {
      const input = Review.safeParse(raw);
      if (!input.success) return refuse("request_invalid");
      return transaction(projectId, "results:review", async context => {
        const rows = await versionsOf(context, definitionId), row = at(rows, version), { decision, reason } = input.data;
        const current = approval(row, rows, await reviewsOf(context, definitionId));
        if (current.status === decision) refuse("already_decided");
        if (decision === "withdrawn" && current.status !== "approved") refuse("nothing_to_withdraw");
        if (decision === "approved" && rows.some(other => other.materialSha256 === row.materialSha256 && other.editorId === context.actorId)) refuse("independent_reviewer_required");
        const { sql, organizationId, actorId } = context;
        await sql`insert into domain_model_definition_reviews ${sql({ organization_id: organizationId, project_id: projectId, definition_id: definitionId, version, decision, reason, reviewer_id: actorId })}`;
      });
    },

    /** One version with its approval, and what differs from the version it was started from. */
    read(projectId: string, definitionId: string, version: number) {
      return transaction(projectId, "models:read", async context => {
        const rows = await versionsOf(context, definitionId), row = at(rows, version), body = await open(row);
        return { ...row, body, approval: approval(row, rows, await reviewsOf(context, definitionId)), isHead: row === rows.at(-1),
          changes: row.derivedFrom === null ? [] : definitionChanges(await open(at(rows, row.derivedFrom)), body) };
      });
    },

    /** The approved request on its own. Nothing is recorded and nothing runs; a saved run (`approved-runs.ts`) checks again as it starts. */
    approvedInput(projectId: string, definitionId: string, version: number, raw: unknown) {
      return transaction(projectId, "models:read", context => approvedRequest(context, definitionId, version, raw));
    },

    history(projectId: string, definitionId: string) {
      return transaction(projectId, "models:read", async context => {
        const rows = await versionsOf(context, definitionId), reviews = await reviewsOf(context, definitionId);
        if (!rows.length) refuse("not_found");
        return { versions: rows.map(({ body: _, ...row }) => ({ ...row, approval: approval(row as Row, rows, reviews).status })), reviews };
      });
    },
  };
}
