// #1575: the stored side of `assisted-review.ts` (migration 0089). A suggestion changes nothing until a signed-in person
// accepts it, and that makes a revision which stays. The actor and the reviewer come from the verified principal, never
// from the request, so a model cannot accept or approve anything, its own suggestion least of all.
import type { TenantClient } from "@gefi/db";
import { bytesDigest, canonical, Id } from "@gefi/schemas/domain/common";
import type { VerifiedDomainPrincipal } from "../domain-access.js";
import { projectTransactions, type ProjectWork } from "../project-transactions.js";
import { approveParagraph, decideField, type DocumentAccess, type Draft, exportParagraph, type InputRevision, Origin, type RecordReview, ReviewRefused, type ReviewEvent, saveParagraph } from "./assisted-review.js";
import type { EvidenceSource } from "./assistance-claims.js";
import { hash } from "./grounding.js";

type Row = { revision: number; kind: "inputs" | "paragraph"; content: string; contentSha256: string; originKind: "person" | "model"; modelId: string | null; promptSha256: string | null; actorId: string; createdAt: Date; reviewerId: string | null };
const refuse = (reason: string): never => { throw new ReviewRefused(reason); };
const digest = (text: string) => bytesDigest(new TextEncoder().encode(text));
/** Current evidence, read inside the step's own transaction, so that it cannot change before the step is stored. */
type StepSources = (work: ProjectWork) => Promise<EvidenceSource[]>;
/** Everything each cited figure states: value, unit, currency, basis, qualifiers and period. Null when a source is gone. */
const figuresOf = (raw: Draft["raw"], sources: EvidenceSource[]) => {
  const found = raw.cites.map(({ sourceId, factId }) => { const source = sources.find(row => row.sourceId === sourceId); return { sourceId, period: source?.payload.period, fact: source?.payload.facts.find(row => row.id === factId) }; });
  return found.every(row => row.fact) ? hash(found) : null;
};

export function createAssistedRecords(client: TenantClient, principal: VerifiedDomainPrincipal) {
  const transaction = projectTransactions(client, principal, refuse);
  const rowsOf = async ({ sql, organizationId, projectId }: ProjectWork, recordId: string) => {
    const rows = [...await sql<Row[]>`select r.revision, r.kind, r.content, r.content_sha256, r.origin_kind, r.model_id, r.prompt_sha256, r.actor_id, r.created_at, a.reviewer_id
      from domain_assisted_revisions r left join domain_assisted_approvals a on (a.organization_id, a.project_id, a.record_id, a.revision) = (r.organization_id, r.project_id, r.record_id, r.revision)
      where r.organization_id = ${organizationId} and r.project_id = ${projectId} and r.record_id = ${recordId} order by r.revision`];
    for (const row of rows) if (await digest(row.content) !== row.contentSha256) return refuse("record_altered");
    return rows;
  };
  /** The record at the revision the person was looking at. Anything newer is a conflict, never an overwrite. */
  async function head(context: ProjectWork, recordId: string, seen: number, kind: Row["kind"]) {
    if (!Id.safeParse(recordId).success) return refuse("record_invalid");
    const rows = await rowsOf(context, recordId);
    if ((rows.at(-1)?.revision ?? 0) !== seen) return refuse("revision_changed");
    if (rows.length && rows[0]!.kind !== kind) return refuse("record_of_another_kind");
    return rows;
  }
  const originOf = (row: Row): Origin => row.originKind === "model" ? { kind: "model", modelId: row.modelId!, promptDigest: row.promptSha256! } : { kind: "person" };
  const draftOf = (rows: Row[]): Draft => {
    const last = rows.at(-1)!, { raw, fingerprints } = JSON.parse(last.content) as Pick<Draft, "raw" | "fingerprints">;
    return { revision: last.revision, raw, fingerprints, origin: originOf(last), editors: [...new Set(rows.map(row => row.actorId))], approval: last.reviewerId ? { reviewerId: last.reviewerId, revision: last.revision } : null };
  };
  /** Current evidence, stopped when a cited figure is no longer the stored one, even under an unchanged fingerprint. */
  const unchanged = (rows: Row[], context: ProjectWork, approved: StepSources) => async () => {
    const { raw, figures } = JSON.parse(rows.at(-1)!.content) as { raw: Draft["raw"]; figures: string }, sources = await approved(context), now = figuresOf(raw, sources);
    return now === null || now === figures ? sources : refuse("source_changed");
  };
  const insertRevision = async ({ sql, organizationId, projectId, actorId }: ProjectWork, recordId: string, revision: number, kind: Row["kind"], value: unknown, origin: Origin) => {
    const content = canonical(value);
    await sql`insert into domain_assisted_revisions ${sql({ organization_id: organizationId, project_id: projectId, record_id: recordId, revision, kind, content, content_sha256: await digest(content),
      origin_kind: origin.kind, model_id: origin.kind === "model" ? origin.modelId : null, prompt_sha256: origin.kind === "model" ? origin.promptDigest : null, actor_id: actorId })}`;
  };
  /** Runs one review step and writes its events in the same transaction, so there is no revision without a record of it. */
  async function step<T>(context: ProjectWork, recordId: string, work: (record: RecordReview) => Promise<{ revision: number; result: T }>) {
    const events: ReviewEvent[] = [], { revision, result } = await work(event => { events.push(event); });
    const { sql, organizationId, projectId, actorId } = context;
    for (const event of events) await sql`insert into domain_assisted_events(organization_id, project_id, record_id, step, outcome, revision, actor_id, origin, evidence, content_sha256)
      values (${organizationId}, ${projectId}, ${recordId}, ${event.step}, ${event.outcome}, ${revision}, ${actorId}, ${canonical(event.origin)}::text::jsonb, ${canonical(event.references)}::text::jsonb, ${event.contentSha256})`;
    return result;
  }
  const origin = (raw: unknown) => { const parsed = Origin.safeParse(raw); return parsed.success ? parsed.data : refuse("origin_invalid"); };

  return {
    /** One proposed field, accepted or rejected. Accepting makes the next revision of the inputs. */
    decide(projectId: string, recordId: string, seen: number, proposal: unknown, from: unknown, decision: { accept: boolean; confirmed: boolean }, access: DocumentAccess) {
      return transaction(projectId, "evidence:write", async context => {
        const rows = await head(context, recordId, seen, "inputs"), last = rows.at(-1), source = origin(from);
        const current: InputRevision = { revision: seen, parent: seen > 1 ? seen - 1 : null, actorId: last?.actorId ?? null, fields: last ? (JSON.parse(last.content) as Pick<InputRevision, "fields">).fields : {} };
        return step(context, recordId, async record => {
          const next = await decideField(current, proposal, source, decision, context.actorId, access, record);
          if (next.revision !== current.revision) await insertRevision(context, recordId, next.revision, "inputs", { fields: next.fields }, source);
          return { revision: next.revision, result: next };
        });
      });
    },
    save(projectId: string, recordId: string, seen: number, input: unknown, from: unknown, approved: StepSources) {
      return transaction(projectId, "evidence:write", async context => {
        const rows = await head(context, recordId, seen, "paragraph"), source = origin(from);
        return step(context, recordId, async record => {
          let read: EvidenceSource[] = [];
          const draft = await saveParagraph(rows.length ? draftOf(rows) : null, input, source, context.actorId, async () => read = await approved(context), record);
          await insertRevision(context, recordId, draft.revision, "paragraph", { raw: draft.raw, fingerprints: draft.fingerprints, figures: figuresOf(draft.raw, read) }, source);
          return { revision: draft.revision, result: draft };
        });
      });
    },
    /**
     * The reviewer is whoever is signed in, and names the digest of the content they read. Someone who edited any revision
     * of the paragraph, or saved the same content in another record, is refused.
     */
    approve(projectId: string, recordId: string, { revision, contentSha256 }: { revision: number; contentSha256: string }, approved: StepSources) {
      return transaction(projectId, "results:review", async context => {
        const rows = await head(context, recordId, revision, "paragraph");
        if (!rows.length) return refuse("not_found");
        if (rows.at(-1)!.contentSha256 !== contentSha256) return refuse("revision_changed");
        const draft = draftOf(rows);
        if (draft.approval) return refuse("already_approved");
        const own = await context.sql<{ revision: number }[]>`select revision from domain_assisted_revisions where organization_id = ${context.organizationId} and project_id = ${projectId} and content_sha256 = ${contentSha256} and actor_id = ${context.actorId} limit 1`;
        if (own.length) return refuse("second_reviewer_required");
        return step(context, recordId, async record => {
          const result = await approveParagraph(draft, revision, context.actorId, unchanged(rows, context, approved), record);
          await context.sql`insert into domain_assisted_approvals(organization_id, project_id, record_id, revision, content_sha256, reviewer_id) values (${context.organizationId}, ${projectId}, ${recordId}, ${revision}, ${contentSha256}, ${context.actorId})`;
          return { revision, result };
        });
      });
    },
    /** Returns the digest a reviewer names when approving what this shows. */
    export(projectId: string, recordId: string, revision: number, purpose: "draft" | "release", approved: StepSources) {
      return transaction(projectId, purpose === "release" ? "evidence:write" : "evidence:read", async context => {
        const rows = await head(context, recordId, revision, "paragraph");
        if (!rows.length) return refuse("not_found");
        return step(context, recordId, async record => ({ revision, result: { ...await exportParagraph(draftOf(rows), purpose, context.actorId, unchanged(rows, context, approved), record), contentSha256: rows.at(-1)!.contentSha256 } }));
      });
    },
    /** Every revision and every decision, rejected suggestions included. */
    history(projectId: string, recordId: string) {
      return transaction(projectId, "evidence:read", async context => {
        const rows = await rowsOf(context, recordId), { sql, organizationId } = context;
        const events = [...await sql<{ outcome: string; revision: number; actorId: string; origin: Origin; evidence: string[]; contentSha256: string | null }[]>`select outcome, revision, actor_id, origin, evidence, content_sha256 from domain_assisted_events
          where organization_id = ${organizationId} and project_id = ${projectId} and record_id = ${recordId} order by seq`];
        if (!rows.length && !events.length) return refuse("not_found");
        return { revisions: rows.map(row => ({ revision: row.revision, kind: row.kind, actorId: row.actorId, origin: originOf(row), contentSha256: row.contentSha256, reviewerId: row.reviewerId })), events: events.map(event => ({ ...event })) };
      });
    },
  };
}
