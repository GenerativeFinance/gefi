// The private shortlist of one project (#1569): its own facts, the calls a person read, one decision per call and saved searches, served by
// funding-routes.ts. What a call means for the project is worked out on every read from the current versions, so an old answer never stands
// for a changed notice. It contacts no funder, ranks nothing, and accepts only a fictional or synthetic funder (#1566, #2064).
import { createHash, randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { GrantRecordRow, MemoryStore, Repository } from "@gefi/db";
import { canonical, digest, Id, type Admission } from "@gefi/schemas/domain/common";
import { assessCall, callOrder, changedFields, findCalls, gapFit, GrantCall, GrantProfile, GrantSearch, prepareProblem, ShortlistInput, type Assessment } from "@gefi/schemas/domain/grant-shortlist";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { createFundingGaps } from "./funding-gaps.js";
import { resolveProjectGrants } from "./project-admission.js";

type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date };
type Kind = GrantRecordRow["kind"];
type Entry = Omit<ShortlistInput, "callId" | "after"> & { assessment: Omit<Assessment, "conditions"> & { conditions: { id: string; outcome: string }[] } };
const READ = ["runs:read", "evidence:read"] as const, WRITE = [...READ, "evidence:write"] as const, PROJECT = "project";
const MAX = { call: 200, search: 20 };
const ProfileInput = z.strictObject({ after: z.number().int().min(0), facts: GrantProfile });
const SearchInput = z.strictObject({ search: GrantSearch, remove: z.boolean() });

export function createGrantShortlist(repository: Repository, principal: VerifiedDomainPrincipal, clock: () => Date = () => new Date()) {
  const { organizationId } = principal, access = createDomainAccess(repository, principal, resolveProjectGrants);
  /** Someone without the permission learns nothing, not even whether there is a shortlist. */
  const run = <T>(projectId: string, needed: readonly string[], work: (tx: Tx) => Promise<T>) => access(async (state, admission, actor) => {
    if (!admission.projectIds.includes(projectId) || !needed.every(permission => admission.permissions.includes(permission as never))) throw new AccessError(404, "not_found");
    return work({ state, access: admission, actor, now: clock() });
  }, projectId);

  const digestOf = (row: Pick<GrantRecordRow, "projectId" | "kind" | "subjectId" | "sequence" | "record" | "actorId">) =>
    digest("grant-record-v1", { projectId: row.projectId, kind: row.kind, subjectId: row.subjectId, sequence: row.sequence, record: row.record, actorId: row.actorId });
  /** Every version of this project's records, oldest first. A changed row stops the shortlist. */
  async function records(state: MemoryStore, projectId: string) {
    const rows = state.grantRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId).sort((a, b) => a.sequence - b.sequence);
    for (const row of rows) if (await digestOf(row) !== row.recordDigest) throw new Error("grant_history_changed");
    const of = (kind: Kind, subjectId: string) => rows.filter(row => row.kind === kind && row.subjectId === subjectId);
    return { of, last: (kind: Kind) => [...new Map(rows.filter(row => row.kind === kind).map(row => [row.subjectId, row])).values()],
      profile: (version?: number) => { const row = version === undefined ? of("profile", PROJECT).at(-1) : of("profile", PROJECT)[version - 1]; return row && { row, facts: row.record as GrantProfile }; },
      call: (id: string, version?: number) => { const history = of("call", id), row = version === undefined ? history.at(-1) : history[version - 1]; return row && { row, call: row.record as GrantCall }; } };
  }
  function writer(state: MemoryStore, projectId: string, userId: string) {
    const identity = state.users.find(user => user.id === userId)?.identitySubject;
    if (!identity) return false;
    try { const held = resolveProjectGrants(state, currentPrincipal(state, identity, organizationId), projectId); return held.projectIds.includes(projectId) && WRITE.every(permission => held.permissions.includes(permission)); } catch { return false; }
  }

  async function overview({ state, access, actor, now }: Tx, projectId: string) {
    const stored = await records(state, projectId), profile = stored.profile(), write = access.permissions.includes("evidence:write");
    const calls = stored.last("call").map(row => ({ call: row.record as GrantCall, version: row.sequence, checkedAt: row.createdAt.toISOString(), checkedBy: row.actorId,
      assessment: profile ? assessCall(row.record as GrantCall, row.createdAt, profile.facts, now) : null })).sort((a, b) => callOrder(a.call, b.call));
    const entries = stored.last("entry").map(row => {
      const entry = row.record as Entry, call = calls.find(item => item.call.id === row.subjectId)!, then = stored.call(row.subjectId, entry.callVersion)!, facts = stored.profile(entry.profileVersion)!;
      const changed = { call: changedFields(then.call, call.call), project: changedFields(facts.facts, profile!.facts) }, was = entry.assessment, is = call.assessment!;
      const outcome = (from: { conditions: { id: string; outcome: string }[] }, id: string) => from.conditions.find(item => item.id === id)?.outcome ?? null;
      return { callId: row.subjectId, version: row.sequence, ownerId: entry.ownerId, ownerActive: writer(state, projectId, entry.ownerId), decision: entry.decision, note: entry.note, question: entry.question, dueOn: entry.dueOn, gapId: entry.gapId,
        by: row.actorId, at: row.createdAt.toISOString(), assessedThen: { state: was.state, outcome: was.outcome, revision: then.call.revision }, changed,
        /** The decision rests on something that is no longer so. A person has to look again. */
        outdated: changed.call.length > 0 || changed.project.length > 0 || was.state !== is.state || was.outcome !== is.outcome,
        conditionsChanged: [...new Set([...was.conditions, ...is.conditions].map(item => item.id))].filter(id => outcome(was, id) !== outcome(is, id)).map(id => ({ id, then: outcome(was, id), now: outcome(is, id) })) };
    }).sort((a, b) => calls.findIndex(item => item.call.id === a.callId) - calls.findIndex(item => item.call.id === b.callId));
    const searches = stored.last("search").map(row => ({ id: row.subjectId, ...(row.record as { search: GrantSearch; removed: boolean }) })).filter(row => !row.removed)
      .map(({ id, search }) => ({ id, search, found: findCalls(calls, search).map(item => item.call.id) })).sort((a, b) => a.search.name < b.search.name ? -1 : 1);
    return { readerId: actor.userId, projectId, readAt: now.toISOString(), profile: profile ? { version: profile.row.sequence, facts: profile.facts, by: profile.row.actorId, at: profile.row.createdAt.toISOString() } : null, calls, entries, searches, may: { write },
      /** Who can be made responsible, for the people who choose. */
      people: write ? state.memberships.filter(row => row.organizationId === organizationId && writer(state, projectId, row.userId)).map(row => ({ userId: row.userId, name: state.users.find(user => user.id === row.userId)!.displayName })) : null };
  }

  const change = (projectId: string, key: string, input: { kind: Kind; subjectId: string; body: unknown }, work: (tx: Tx, stored: Awaited<ReturnType<typeof records>>) => Promise<object> | object) => run(projectId, WRITE, async tx => {
    const inputHash = await digest("grant-request-v1", { projectId, kind: input.kind, subjectId: input.subjectId, body: input.body });
    const prior = tx.state.grantRecords.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
    if (prior) { if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict"); return overview(tx, projectId); }
    const stored = await records(tx.state, projectId), record = await work(tx, stored);
    const row = { id: randomUUID(), organizationId, projectId, kind: input.kind, subjectId: input.subjectId, sequence: stored.of(input.kind, input.subjectId).length + 1, record, actorId: tx.actor.userId, idempotencyKey: key, inputHash, createdAt: tx.now };
    const recordDigest = await digestOf(row);
    tx.state.grantRecords.push({ ...row, recordDigest });
    appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: `grant_shortlist.${input.kind}_saved`, subjectType: "grant_shortlist", subjectId: projectId, payload: { id: input.subjectId, version: row.sequence, recordDigest }, createdAt: tx.now });
    return overview(tx, projectId);
  });

  return {
    read: (projectId: string) => run(projectId, READ, tx => overview(tx, projectId)),
    /** Every call beside one stored funding gap. The gap is calculated again first, so its amounts stay away once their data may not be used. */
    async compare(projectId: string, gapId: string) {
      const { gap } = await createFundingGaps(repository, principal, clock).inspect(projectId, gapId);
      return run(projectId, READ, async ({ state }) => ({ gapId, currency: gap.sources.dated.currency, minorDigits: gap.sources.dated.minorDigits,
        calls: (await records(state, projectId)).last("call").map(row => ({ callId: row.subjectId, version: row.sequence, fit: gapFit(row.record as GrantCall, gap) })) }));
    },
    saveProfile(projectId: string, key: string, raw: unknown) {
      const { after, facts } = ProfileInput.parse(raw);
      return change(projectId, key, { kind: "profile", subjectId: PROJECT, body: { after, facts } }, (_tx, stored) => {
        if (stored.of("profile", PROJECT).length !== after) throw new Error("grant_record_changed");
        return facts;
      });
    },
    /** The same terms again say that somebody looked at the notice once more. Other terms need the notice's new revision. */
    saveCall(projectId: string, key: string, raw: unknown) {
      const call = GrantCall.parse(raw);
      if (!/^(fictional|synthetic)-/.test(call.funderId)) throw new Error("funding_funder_not_synthetic");
      return change(projectId, key, { kind: "call", subjectId: call.id, body: call }, (_tx, stored) => {
        const history = stored.of("call", call.id).map(row => row.record as GrantCall), last = history.at(-1), known = history.find(row => row.revision === call.revision);
        if (known && canonical(known) !== canonical(call)) throw new Error("grant_revision_needed");
        if (known && last!.revision !== call.revision) throw new Error("grant_revision_replaced");
        if (!last && stored.last("call").length >= MAX.call) throw new Error("grant_too_many_calls");
        return call;
      });
    },
    decide(projectId: string, key: string, raw: unknown) {
      const { callId, after, ...input } = ShortlistInput.parse(raw);
      return change(projectId, key, { kind: "entry", subjectId: callId, body: { after, ...input } }, (tx, stored) => {
        const call = stored.call(callId), profile = stored.profile();
        if (!call) throw new AccessError(404, "not_found");
        if (!profile) throw new Error("grant_facts_missing");
        if (stored.of("entry", callId).length !== after || call.row.sequence !== input.callVersion || profile.row.sequence !== input.profileVersion) throw new Error("grant_record_changed");
        if (!writer(tx.state, projectId, input.ownerId)) throw new Error("grant_owner_not_in_project");
        if (input.gapId !== null && !tx.state.fundingGaps.some(row => row.id === input.gapId && row.organizationId === organizationId && row.projectId === projectId)) throw new Error("grant_gap_unknown");
        const assessment = assessCall(call.call, call.row.createdAt, profile.facts, tx.now), problem = input.decision === "prepare" ? prepareProblem(assessment, input.question) : null;
        if (problem) throw new Error(problem);
        const entry: Entry = { ...input, assessment: { ...assessment, conditions: assessment.conditions.map(({ id, outcome }) => ({ id, outcome })) } };
        return entry;
      });
    },
    saveSearch(projectId: string, key: string, raw: unknown) {
      const { search, remove } = SearchInput.parse(raw), subjectId = Id.parse(`search-${createHash("sha256").update(search.name.toLowerCase()).digest("hex").slice(0, 24)}`);
      return change(projectId, key, { kind: "search", subjectId, body: { search, remove } }, (_tx, stored) => {
        const own = stored.of("search", subjectId).at(-1);
        if (remove && (!own || (own.record as { removed: boolean }).removed)) throw new AccessError(404, "not_found");
        if (!own && stored.last("search").filter(row => !(row.record as { removed: boolean }).removed).length >= MAX.search) throw new Error("grant_too_many_searches");
        return { search, removed: remove };
      });
    },
  };
}
