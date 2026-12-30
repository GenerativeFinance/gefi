// Research sponsorships and task bounties (#1570): terms, claims, deliverables, decisions, disputes and documented amounts, served by
// funding-routes.ts. It pays nobody, and accepted work qualifies no model and starts no service. The rules are in funding-workflow.ts.
// Only the people an offer names can see that it exists. Everything is one append-only table, worked out again on every read.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository, SponsoredRecordRow } from "@gefi/db";
import { Digest, digest, Id, type Admission } from "@gefi/schemas/domain/common";
import { BoundName, claimants, FundingOffer, fundingTotals, recordWork, reviewerNow, saveOffer, startWork, submissionState, withdrawn, type WorkEvent, type WorkLog } from "@gefi/schemas/domain/funding-workflow";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import { REVIEW_ROLES } from "./cash-reviews.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { resolveProjectGrants } from "./project-admission.js";

type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date };
type Kind = SponsoredRecordRow["kind"];
const READ = ["runs:read", "evidence:read"] as const, WRITE = [...READ, "evidence:write"] as const, REVIEW = [...READ, "results:review"] as const, MAX = 2000;
const Text = z.string().trim().min(1).max(4000), Version = z.number().int().min(0);
/** The page sends the whole offer that it previewed. The digest shows that nothing changed on the way to the button. */
const SaveOffer = z.strictObject({ after: Version, previewDigest: Digest, offer: z.record(z.string(), z.unknown()) });
const about = { offerId: Id, termsVersion: z.number().int().positive() };
const Step = z.discriminatedUnion("kind", [
  z.strictObject({ ...about, kind: z.literal("claim") }), z.strictObject({ ...about, kind: z.literal("release") }),
  z.strictObject({ ...about, kind: z.literal("submit"), artifactDigest: Digest, testEvidenceDigest: Digest, ownershipTerms: Text, bound: z.strictObject({ kind: z.enum(["model_version", "dataset_version"]), id: BoundName, version: BoundName }) }),
  z.strictObject({ ...about, kind: z.literal("decide"), submissionId: Id, decision: z.enum(["accept", "reject", "request_changes"]), rationale: Text }),
  z.strictObject({ ...about, kind: z.literal("declare_conflict"), reason: Text }),
  z.strictObject({ ...about, kind: z.literal("dispute"), submissionId: Id, ground: z.enum(["decision", "rights"]), rationale: Text }),
  z.strictObject({ ...about, kind: z.literal("hand_over"), successorId: Id, reason: Text }),
  z.strictObject({ ...about, kind: z.literal("name_reviewer"), reviewerId: Id, reason: Text }),
  z.strictObject({ ...about, kind: z.literal("free_claim"), holderId: Id, reason: Text }),
  z.strictObject({ ...about, kind: z.literal("withdraw"), reason: Text }),
]);
const SaveAmount = z.strictObject({ id: Id, after: Version, offerId: Id, kind: z.enum(["commitment", "receipt"]), currency: z.string().regex(/^[A-Z]{3}$/), minor: z.string().regex(/^[1-9][0-9]{0,29}$/), minorDigits: z.number().int().min(0).max(6), evidenceSha256: Digest, voided: z.boolean() });
type Amount = Omit<z.infer<typeof SaveAmount>, "after">;
type Work = { termsVersion: number; event: WorkEvent };

export function createSponsoredWork(repository: Repository, principal: VerifiedDomainPrincipal, clock: () => Date = () => new Date()) {
  const { organizationId } = principal, access = createDomainAccess(repository, principal, resolveProjectGrants);
  const run = <T>(projectId: string, needed: readonly string[], work: (tx: Tx) => Promise<T>) => access(async (state, admission, actor) => {
    if (!admission.projectIds.includes(projectId) || !needed.every(permission => admission.permissions.includes(permission as never))) throw new AccessError(404, "not_found");
    return work({ state, access: admission, actor, now: clock() });
  }, projectId);
  const digestOf = (row: Pick<SponsoredRecordRow, "projectId" | "kind" | "subjectId" | "sequence" | "record" | "actorId">) =>
    digest("sponsored-record-v1", { projectId: row.projectId, kind: row.kind, subjectId: row.subjectId, sequence: row.sequence, record: row.record, actorId: row.actorId });
  function allowed(state: MemoryStore, projectId: string, userId: string, needed: readonly string[], reviewer = false) {
    const identity = state.users.find(user => user.id === userId)?.identitySubject;
    if (!identity) return false;
    try { const person = currentPrincipal(state, identity, organizationId), held = resolveProjectGrants(state, person, projectId); return (!reviewer || REVIEW_ROLES.includes(person.role)) && held.projectIds.includes(projectId) && needed.every(permission => held.permissions.includes(permission as never)); } catch { return false; }
  }

  async function read(tx: Tx, projectId: string) {
    const rows = tx.state.sponsoredRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId).sort((a, b) => a.sequence - b.sequence);
    for (const row of rows) if (await digestOf(row) !== row.recordDigest) throw new Error("sponsored_history_changed");
    const of = (kind: Kind, subjectId: string) => rows.filter(row => row.kind === kind && row.subjectId === subjectId);
    return { rows, of };
  }
  type Rows = Awaited<ReturnType<typeof read>>;

  /** One offer with the steps under its current terms. Null when the reader is not one of its people. */
  function offerNow({ of }: Rows, offerId: string, readerId: string) {
    const versions = of("offer", offerId), offer = versions.at(-1)?.record as FundingOffer | undefined;
    if (!offer) return null;
    const work = of("work", offerId), log: WorkLog = { ...startWork(offer), events: [] };
    for (const row of work) {
      const { termsVersion, event } = row.record as Work;
      if (termsVersion !== offer.revision) continue;
      log.events.push(event);
      if (event.kind === "hand_over") log.maintenanceOwnerId = event.successorId;
    }
    // Everyone a version or a step ever named keeps seeing the offer, or a reviewer could not account for a decision.
    const steps = work.map(row => (row.record as Work).event), people = new Set(versions.flatMap(row => { const terms = row.record as FundingOffer; return [terms.sponsorId, terms.reviewerId, terms.maintenanceOwnerId, ...terms.invitedContributorIds]; }));
    for (const step of steps) { people.add(step.actorId); if (step.kind === "hand_over") people.add(step.successorId); if (step.kind === "name_reviewer") people.add(step.reviewerId); }
    if (!people.has(readerId)) return null;
    const contributorOnly = offer.invitedContributorIds.includes(readerId) && log.maintenanceOwnerId !== readerId, rivals = contributorOnly && offer.type === "task_bounty" && offer.claimRule === "competition";
    /** A contributor sees a rival's deliverable only once it was accepted, because only then can it be challenged for its rights. */
    const sees = (id: string, by: string) => !contributorOnly || by === readerId || steps.some(step => step.kind === "decide" && step.submissionId === id && step.decision === "accept");
    /** In a competition a contributor learns how many others work on it, not who. */
    const seesClaim = (by: string) => !rivals || by === readerId, authors = new Map(steps.flatMap(step => step.kind === "submit" ? [[step.id, step.actorId] as const] : []));
    const seesStep = (step: WorkEvent) => step.kind === "claim" || step.kind === "release" ? seesClaim(step.actorId) : step.kind === "free_claim" ? seesClaim(step.holderId) : step.kind === "submit" ? sees(step.id, step.actorId) : step.kind === "decide" || step.kind === "dispute" ? sees(step.submissionId, authors.get(step.submissionId)!) : true;
    return { offer, versions, work, log, people, sees, seesClaim, seesStep };
  }
  type Offer = NonNullable<ReturnType<typeof offerNow>>;
  const lost = (tx: Tx, projectId: string, { offer, log }: Offer) => new Set([...offer.invitedContributorIds, log.maintenanceOwnerId].filter(id => !allowed(tx.state, projectId, id, WRITE)).concat(allowed(tx.state, projectId, reviewerNow(log), REVIEW, true) ? [] : [reviewerNow(log)]));
  /** The stored version as it is in this project now, or null. */
  function versionOf(state: MemoryStore, projectId: string, bound: { kind: "model_version" | "dataset_version"; id: string; version: string }) {
    if (bound.kind === "dataset_version") return state.datasetSnapshots.find(row => row.organizationId === organizationId && row.projectId === projectId && row.datasetId === bound.id && row.id === bound.version)?.snapshotDigest ?? null;
    const model = state.models.find(row => row.organizationId === organizationId && row.projectId === projectId && row.id === bound.id);
    return model ? state.modelVersions.find(row => row.modelId === model.id && String(row.version) === bound.version)?.contentHash ?? null : null;
  }
  const amountsOf = ({ rows }: Rows, offerId: string) => [...new Map(rows.filter(row => row.kind === "amount" && (row.record as Amount).offerId === offerId).map(row => [row.subjectId, row])).values()];

  async function overview(tx: Tx, projectId: string) {
    const { state, actor } = tx, all = await read(tx, projectId), write = tx.access.permissions.includes("evidence:write"), named = new Set<string>();
    const offers = [...new Set(all.rows.filter(row => row.kind === "offer").map(row => row.subjectId))].flatMap(offerId => {
      const found = offerNow(all, offerId, actor.userId);
      if (!found) return [];
      const { offer, versions, work, log, people, sees, seesClaim, seesStep } = found, gone = lost(tx, projectId, found), holders = [...claimants(log)], submissions = log.events.filter(event => event.kind === "submit");
      for (const person of people) named.add(person);
      /** The page offers a step only if the same rules would take it. */
      const may = (kind: WorkEvent["kind"], rest: object = {}) => allowed(state, projectId, actor.userId, kind === "decide" || kind === "declare_conflict" ? REVIEW : WRITE, kind === "decide" || kind === "declare_conflict")
        && recordWork(log, { id: "trial", kind, actorId: actor.userId, ...rest }, gone).result === "recorded";
      const blank = { artifactDigest: "0".repeat(64), testEvidenceDigest: "0".repeat(64), ownershipTerms: "-", bound: { kind: "model_version", id: "-", version: "-", digest: "0".repeat(64) } };
      const amounts = amountsOf(all, offerId).map(row => ({ ...(row.record as Amount), version: row.sequence, by: row.actorId, at: row.createdAt.toISOString() })), open = withdrawn(log) ? [] : [{ kind: "requested", id: `${offerId}-requested`, ...offer.amount }];
      const visible = submissions.filter(event => sees(event.id, event.actorId)), hidden = submissions.length - visible.length;
      return [{ offer, terms: versions.map(row => ({ version: row.sequence, at: row.createdAt.toISOString(), offer: row.record as FundingOffer })), reviewerId: reviewerNow(log), reviewerCannot: gone.has(reviewerNow(log)) || log.events.some(event => event.kind === "declare_conflict" && event.actorId === reviewerNow(log)), maintenanceOwnerId: log.maintenanceOwnerId, maintainerCannot: gone.has(log.maintenanceOwnerId), sponsorCannot: !allowed(state, projectId, offer.sponsorId, WRITE), withdrawn: withdrawn(log),
        holders: holders.filter(seesClaim).map(userId => ({ userId, lostAccess: gone.has(userId) })), holderCount: holders.length, hiddenSubmissions: hidden,
        submissions: visible.map(event => ({ id: event.id, by: event.actorId, at: work.find(row => (row.record as Work).event.id === event.id)!.createdAt.toISOString(), state: submissionState(log, event.id), artifactDigest: event.artifactDigest, testEvidenceDigest: event.testEvidenceDigest, ownershipTerms: event.ownershipTerms, bound: event.bound,
          /** Named again on every read: a version that is gone or different is not the one that was accepted. */ boundStands: versionOf(state, projectId, event.bound) === event.bound.digest,
          mayDecide: may("decide", { submissionId: event.id, decision: "reject", rationale: "-", conflict: null }), mayDispute: { decision: may("dispute", { submissionId: event.id, ground: "decision", rationale: "-" }), rights: may("dispute", { submissionId: event.id, ground: "rights", rationale: "-" }) } })),
        steps: work.filter(row => seesStep((row.record as Work).event))
          .map(row => ({ ...(row.record as Work), at: row.createdAt.toISOString() })),
        amounts, totals: open.length + amounts.length ? fundingTotals([...open, ...amounts.filter(row => !row.voided).map(row => ({ id: row.id, kind: row.kind, currency: row.currency, minor: row.minor, ...(row.kind === "commitment" ? { documentDigest: row.evidenceSha256 } : { bankEvidenceDigest: row.evidenceSha256 }) }))]) : [],
        may: { changeTerms: actor.userId === offer.sponsorId && write && !work.some(row => (row.record as Work).termsVersion === offer.revision && ["submit", "withdraw"].includes((row.record as Work).event.kind)) && !holders.length, claim: may("claim") && allowed(state, projectId, offer.sponsorId, WRITE), release: may("release"), submit: may("submit", blank), declareConflict: may("declare_conflict", { reason: "-" }), handOver: may("hand_over", { successorId: "someone", reason: "-" }),
          nameReviewer: may("name_reviewer", { reviewerId: "someone", reason: "-" }), withdraw: may("withdraw", { reason: "-" }), commitment: actor.userId === offer.sponsorId && write, receipt: write } }];
    });
    // Someone who may write needs the project's people to choose from. Anyone else gets only the names in the offers they see.
    const members = write ? state.memberships.filter(row => row.organizationId === organizationId && allowed(state, projectId, row.userId, READ)).map(row => row.userId) : [];
    const people = [...new Set([...named, ...members])].map(userId => ({ userId, name: state.users.find(user => user.id === userId)?.displayName ?? "", works: allowed(state, projectId, userId, WRITE), reviews: allowed(state, projectId, userId, REVIEW, true) }));
    return { readerId: actor.userId, projectId, offers, people, versions: write ? versions(tx, projectId) : [], may: { write },
      /** Accepted work is a reviewed deliverable, and a promise is not a payment. */ paidByGefiMinor: "0" as const, qualifiesModel: false as const };
  }
  /** What a deliverable can belong to, as far as this person may read it. */
  function versions({ state, access }: Tx, projectId: string) {
    const models = access.permissions.includes("models:read") ? state.models.filter(row => row.organizationId === organizationId && row.projectId === projectId) : [];
    return [...models.flatMap(model => state.modelVersions.filter(row => row.modelId === model.id).map(row => ({ kind: "model_version" as const, id: model.id, version: String(row.version), name: `${model.name}, version ${row.version}` }))),
      ...(access.permissions.includes("datasets:read") ? state.datasetSnapshots.filter(row => row.organizationId === organizationId && row.projectId === projectId).map(row => ({ kind: "dataset_version" as const, id: row.datasetId, version: row.id, name: `${row.datasetId}, stored ${row.createdAt.toISOString().slice(0, 10)}` })) : [])].slice(0, 500);
  }

  function change(projectId: string, key: string, needed: readonly string[], input: { kind: Kind; subjectId: string; body: unknown }, work: (tx: Tx, all: Rows) => Promise<object> | object) {
    return run(projectId, needed, async tx => {
      const inputHash = await digest("sponsored-request-v1", { projectId, kind: input.kind, subjectId: input.subjectId, body: input.body });
      const prior = tx.state.sponsoredRecords.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
      if (prior) { if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict"); return overview(tx, projectId); }
      const all = await read(tx, projectId), record = await work(tx, all);
      if (all.rows.length >= MAX) throw new Error("sponsored_too_many_records");
      const row = { id: randomUUID(), organizationId, projectId, kind: input.kind, subjectId: input.subjectId, sequence: all.of(input.kind, input.subjectId).length + 1, record, actorId: tx.actor.userId, idempotencyKey: key, inputHash, createdAt: tx.now }, recordDigest = await digestOf(row);
      tx.state.sponsoredRecords.push({ ...row, recordDigest });
      // The whole project can read this event, so it does not name an offer that only its people may know about.
      appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: `sponsored_work.${input.kind}_recorded`, subjectType: "sponsored_work", subjectId: projectId, payload: { recordDigest }, createdAt: tx.now });
      return overview(tx, projectId);
    });
  }
  const mine = (all: Rows, offerId: string, tx: Tx) => { const found = offerNow(all, offerId, tx.actor.userId); if (!found) throw new AccessError(404, "not_found"); return found; };

  return {
    read: (projectId: string) => run(projectId, READ, tx => overview(tx, projectId)),
    saveTerms(projectId: string, key: string, raw: unknown) {
      const input = SaveOffer.parse(raw), offerId = Id.parse(input.offer.id);
      return change(projectId, key, WRITE, { kind: "offer", subjectId: offerId, body: input }, async (tx, all) => {
        const before = all.of("offer", offerId), parsed = FundingOffer.safeParse(input.offer);
        if (!parsed.success) { if (parsed.error.issues.every(issue => issue.code === "custom")) throw new Error("sponsored_roles_not_separate"); throw parsed.error; }
        const offer = parsed.data;
        if (offer.projectId !== projectId) throw new Error("sponsored_project_mismatch");
        if (offer.sponsorId !== tx.actor.userId) throw new AccessError(403, "sponsored_sponsor_only");
        // An id that another sponsor uses gives the same answer whether or not this person may know the offer.
        if (before.length && (before[0]!.record as FundingOffer).sponsorId !== tx.actor.userId) throw new Error("sponsored_name_taken");
        const current = before.length ? mine(all, offerId, tx) : null;
        if (new Set(offer.invitedContributorIds).size !== offer.invitedContributorIds.length || new Set(offer.milestones.map(row => row.id)).size !== offer.milestones.length) throw new Error("sponsored_listed_twice");
        if (!allowed(tx.state, projectId, offer.reviewerId, REVIEW, true) || ![...offer.invitedContributorIds, offer.maintenanceOwnerId].every(id => allowed(tx.state, projectId, id, WRITE))) throw new Error("sponsored_person_cannot");
        if (current && (claimants(current.log).size || withdrawn(current.log) || current.log.events.some(event => event.kind === "submit"))) throw new Error("sponsored_terms_in_use");
        if (amountsOf(all, offerId).some(row => { const amount = row.record as Amount; return !amount.voided && amount.currency === offer.amount.currency && amount.minorDigits !== offer.minorDigits; })) throw new Error("sponsored_currency_digits");
        const saved = await saveOffer(current && { offer: current.offer, history: [] }, offer, { previewDigest: input.previewDigest, projectId, expectedRevision: input.after, editableProjectIds: [projectId] }).catch((error: Error) => { throw new Error(`sponsored_${error.message}`); });
        return saved.offer;
      });
    },
    record(projectId: string, key: string, raw: unknown) {
      const input = Step.parse(raw), { offerId, termsVersion, ...step } = input, reviewing = step.kind === "decide" || step.kind === "declare_conflict";
      return change(projectId, key, reviewing ? REVIEW : WRITE, { kind: "work", subjectId: offerId, body: input }, (tx, all) => {
        const found = mine(all, offerId, tx), { offer, log, work, sees } = found, actorId = tx.actor.userId;
        if (offer.revision !== termsVersion) throw new Error("sponsored_terms_changed");
        if (reviewing && !allowed(tx.state, projectId, actorId, REVIEW, true)) throw new AccessError(403, "reviewer_role_required");
        if ("submissionId" in step) { const submission = log.events.find(event => event.kind === "submit" && event.id === step.submissionId); if (!submission || !sees(submission.id, submission.actorId)) throw new Error("sponsored_submission_unknown"); }
        if (step.kind === "hand_over" && !allowed(tx.state, projectId, step.successorId, WRITE) || step.kind === "name_reviewer" && !allowed(tx.state, projectId, step.reviewerId, REVIEW, true)) throw new Error("sponsored_person_cannot");
        const more: Record<string, unknown> = {};
        if (step.kind === "submit") {
          const known = versions(tx, projectId).some(row => row.kind === step.bound.kind && row.id === step.bound.id && row.version === step.bound.version), sha = known ? versionOf(tx.state, projectId, step.bound) : null;
          if (!sha) throw new Error("sponsored_version_unknown");
          more.bound = { ...step.bound, digest: sha };
        }
        if (step.kind === "decide") {
          more.conflict = null;
          // Accepting binds the decision to a version, so that version has to be there still.
          const submission = log.events.find(event => event.kind === "submit" && event.id === step.submissionId);
          if (step.decision === "accept" && submission?.kind === "submit" && versionOf(tx.state, projectId, submission.bound) !== submission.bound.digest) throw new Error("sponsored_version_unknown");
        }
        if (step.kind === "claim" && !allowed(tx.state, projectId, offer.sponsorId, WRITE)) throw new Error("sponsored_sponsor_left");
        const next = recordWork(log, { ...step, ...more, id: `step-${work.length + 1}`, actorId }, lost(tx, projectId, found));
        if (next.result !== "recorded") throw new Error(`sponsored_${next.result}`);
        return { termsVersion, event: next.log.events.at(-1)! } satisfies Work;
      });
    },
    saveAmount(projectId: string, key: string, raw: unknown) {
      const input = SaveAmount.parse(raw), { after, ...amount } = input;
      return change(projectId, key, WRITE, { kind: "amount", subjectId: `${amount.offerId}.${amount.id}`, body: input }, (tx, all) => {
        const { offer } = mine(all, amount.offerId, tx), rows = all.of("amount", `${amount.offerId}.${amount.id}`), before = rows.at(-1);
        if (amount.kind === "commitment" && tx.actor.userId !== offer.sponsorId) throw new AccessError(403, "sponsored_sponsor_only");
        if (before && (before.record as Amount).kind !== amount.kind) throw new Error("sponsored_name_taken");
        if (before && before.actorId !== tx.actor.userId) throw new Error("sponsored_not_permitted");
        if (rows.length !== after) throw new Error("sponsored_revision_conflict");
        const others = [...new Map(all.rows.filter(row => row.kind === "amount").map(row => [row.subjectId, row.record as Amount])).values()].filter(row => (row.id !== amount.id || row.offerId !== amount.offerId) && !row.voided);
        if (!amount.voided && others.some(row => row.kind === amount.kind && row.evidenceSha256 === amount.evidenceSha256)) throw new Error("sponsored_duplicate_evidence");
        if (!amount.voided && [{ currency: offer.amount.currency, minorDigits: offer.minorDigits }, ...others.filter(row => row.offerId === amount.offerId)].some(row => row.currency === amount.currency && row.minorDigits !== amount.minorDigits)) throw new Error("sponsored_currency_digits");
        return amount satisfies Amount;
      });
    },
  };
}
