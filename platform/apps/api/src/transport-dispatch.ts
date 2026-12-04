import { createHash, randomUUID } from "node:crypto";
import type { MemoryStore, Repository, TransportDispatchAttemptRow, TransportDispatchGrantRow, TransportDispatchOutcomeRow } from "@gefi/db";
import { canonical } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import type { privacyExposureLedger } from "./privacy-ledger.js";

/**
 * Durable dispatch grants for Session 04's public mTLS transport component (#79/#76).
 *
 * A grant binds one charged privacy release to one pinned recipient and one transport worker. Each send is
 * a fenced, leased, immutable attempt with at most one immutable outcome. None of these rows confirms, cancels
 * or refunds the release, and none grants acceptance, completion or release authority.
 */
export const TRANSPORT_ACCOUNTING_EFFECT = "none_exposure_already_charged";
const hex64 = z.string().regex(/^[a-f0-9]{64}$/);
const subject = z.string().regex(/^github\|[1-9][0-9]*$/);
export const TransportBinding = z.object({
  profile: z.literal("public-artifact-transport-component-v1"),
  transportRoundId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  contextDigest: hex64, rosterDigest: hex64, policyDigest: hex64, coordinatorFingerprint: hex64,
  recipientRole: z.enum(["recipient-1", "recipient-2", "recipient-3"]),
  recipientFingerprint: hex64,
  relation: z.literal("transported_bytes_only_unverified_relation"),
  transportReleaseId: z.literal("public-transport-delivery-v1"),
}).strict().refine(value => value.coordinatorFingerprint !== value.recipientFingerprint, "coordinator_is_not_a_recipient");
export const TransportGrantRequest = z.object({
  grantKey: z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/),
  binding: TransportBinding,
  workerSubject: subject,
  maxAttempts: z.number().int().min(1).max(5),
  ttlSeconds: z.number().int().min(1).max(86_400),
}).strict();
export const OpenAttempt = z.object({
  command: z.literal("open_attempt"), bindingHash: hex64, contextDigest: hex64, recipientFingerprint: hex64,
  transportEpoch: z.string().regex(/^[a-f0-9]{32}$/), attemptNonce: hex64,
}).strict();
export const RecordOutcome = z.object({
  command: z.literal("record_outcome"), attemptNumber: z.number().int().min(1).max(5), attemptNonce: hex64,
  outcome: z.enum(["not_sent", "handed_off", "send_error"]), detailCode: z.string().regex(/^[a-z_]{1,64}$/),
}).strict();

export class TransportDispatchError extends Error {
  constructor(readonly status: 404 | 409, readonly code: string, readonly retryAfterSeconds?: number) { super(code); }
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const digestOf = (value: unknown) => sha256(canonical(value));
/** An expired lease is settled only once the database clock has certainly passed it too. */
const CLOCK_MARGIN_MS = 1_000;

function memberSubject(state: MemoryStore, tenant: string, workerSubject: string) {
  try { currentPrincipal(state, workerSubject, tenant); return true; } catch { return false; }
}

/** Trusted server-side issuance. The caller must be an owner, admin or developer of the tenant. */
export function createTransportGrantIssuer(repository: Repository, tenant: string,
  ledger: Pick<ReturnType<typeof privacyExposureLedger>, "markPossible">, now: () => Date = () => new Date()) {
  return {
    async issue(principal: Principal, releaseId: string, raw: unknown) {
      const request = TransportGrantRequest.parse(raw);
      /** Every refusal that does not depend on the charge is decided before markPossible, so it charges nothing. */
      const admit = (state: MemoryStore) => {
        const actor = currentPrincipal(state, principal.subject, tenant);
        if (actor.userId !== principal.userId || !["owner", "admin", "developer"].includes(actor.role)) {
          throw new AccessError(403, "transport_grant_permission_required");
        }
        const release = state.privacyReleases.find(row => row.id === releaseId && row.organizationId === tenant);
        if (!release) throw new Error("release_not_found");
        const binding = { ...request.binding, artifactDigest: release.artifactDigest, ledgerReleaseId: release.id };
        const inputHash = digestOf({ releaseId, ...request, binding });
        const previous = state.transportDispatchGrants.find(row => row.releaseId === releaseId && row.grantKey === request.grantKey);
        if (previous && previous.inputHash !== inputHash) throw new Error("transport_grant_idempotency_conflict");
        if (!previous && !memberSubject(state, tenant, request.workerSubject)) throw new AccessError(403, "transport_worker_not_member");
        return { actor, release, binding, inputHash, previous };
      };
      const checked = await repository.transaction(tenant, async state => admit(state));
      if (checked.previous) return grantView(checked.previous);
      // Charging the exposure comes next; an already possible or disclosed release is not charged again.
      await ledger.markPossible(principal, releaseId);
      return repository.transaction(tenant, async state => {
        const { actor, release, binding, inputHash, previous } = admit(state);
        if (previous) return grantView(previous);
        if (!["possible", "disclosed"].includes(release.state)) throw new Error("transport_release_not_charged");
        const createdAt = now();
        const row: TransportDispatchGrantRow = {
          id: randomUUID(), organizationId: tenant, scopeId: release.scopeId, releaseId, grantKey: request.grantKey, inputHash,
          binding, bindingHash: digestOf(binding), artifactDigest: release.artifactDigest,
          recipientFingerprint: request.binding.recipientFingerprint, workerSubject: request.workerSubject,
          maxAttempts: request.maxAttempts, issuedBy: actor.userId, expiresAt: new Date(createdAt.getTime() + request.ttlSeconds * 1000),
          createdAt,
        };
        state.transportDispatchGrants.push(row);
        state.privacyReleaseEvents.push({ id: randomUUID(), organizationId: tenant, scopeId: release.scopeId, releaseId,
          kind: "transport.grant_issued", actorId: actor.userId, createdAt });
        return grantView(row);
      });
    },
  };
}

function grantView(row: TransportDispatchGrantRow) {
  return { grantId: row.id, releaseId: row.releaseId, grantKey: row.grantKey, binding: row.binding, bindingHash: row.bindingHash,
    artifactDigest: row.artifactDigest, recipientFingerprint: row.recipientFingerprint, workerSubject: row.workerSubject,
    maxAttempts: row.maxAttempts, expiresAt: new Date(row.expiresAt).toISOString(), createdAt: new Date(row.createdAt).toISOString(),
    accountingEffect: TRANSPORT_ACCOUNTING_EFFECT };
}

export type TransportDispatchOptions = { leaseMs?: number; now?: () => Date };

/** The transport worker's view: one grant, its attempts and outcomes. No ledger mutation is reachable. */
export function createTransportDispatch(repository: Repository, tenant: string, options: TransportDispatchOptions = {}) {
  const leaseMs = z.number().int().min(1_000).max(30_000).parse(options.leaseMs ?? 15_000);
  const now = options.now ?? (() => new Date());

  function load(state: MemoryStore, workerSubject: string, grantId: string) {
    // A removed or disabled worker loses the grant immediately.
    try { currentPrincipal(state, workerSubject, tenant); }
    catch { throw new AccessError(403, "transport_worker_revoked"); }
    const grant = state.transportDispatchGrants.find(row => row.id === grantId && row.organizationId === tenant);
    if (!grant || grant.workerSubject !== workerSubject) throw new TransportDispatchError(404, "grant_unavailable");
    const release = state.privacyReleases.find(row => row.id === grant.releaseId && row.organizationId === tenant);
    if (!release || !["possible", "disclosed"].includes(release.state)) throw new Error("transport_release_not_charged");
    const attempts = state.transportDispatchAttempts.filter(row => row.grantId === grant.id)
      .sort((left, right) => left.attemptNumber - right.attemptNumber);
    const outcomes = new Map(state.transportDispatchOutcomes.filter(row => row.grantId === grant.id).map(row => [row.attemptId, row]));
    return { grant, release, attempts, outcomes };
  }

  function attemptView(attempt: TransportDispatchAttemptRow, outcome: TransportDispatchOutcomeRow | undefined) {
    return { attemptNumber: attempt.attemptNumber, transportEpoch: attempt.transportEpoch,
      openedAt: new Date(attempt.createdAt).toISOString(), leaseUntil: new Date(attempt.leaseUntil).toISOString(),
      outcome: outcome ? { outcome: outcome.outcome, detailCode: outcome.detailCode, recordedBy: outcome.recordedBy,
        recordedAt: new Date(outcome.createdAt).toISOString() } : null };
  }

  function settle(state: MemoryStore, attempt: TransportDispatchAttemptRow, at: Date) {
    const row: TransportDispatchOutcomeRow = { id: randomUUID(), organizationId: tenant, grantId: attempt.grantId, attemptId: attempt.id,
      outcome: "lease_expired_unknown", detailCode: "lease_expired_without_outcome", recordedBy: "system:lease_expiry", createdAt: at };
    state.transportDispatchOutcomes.push(row);
    return row;
  }

  return {
    read(workerSubject: string, grantId: string) {
      return repository.transaction(tenant, async state => {
        const { grant, release, attempts, outcomes } = load(state, workerSubject, grantId);
        // An attempt whose lease has expired without an outcome is settled by the next open_attempt.
        const at = now().getTime();
        const settleable = attempts.every(attempt => outcomes.has(attempt.id) || at >= new Date(attempt.leaseUntil).getTime() + CLOCK_MARGIN_MS);
        const next = settleable && attempts.length < grant.maxAttempts && at < new Date(grant.expiresAt).getTime() ? attempts.length + 1 : null;
        return { grant: grantView(grant), releaseState: release.state, attempts: attempts.map(row => attemptView(row, outcomes.get(row.id))),
          nextAttemptNumber: next, accountingEffect: TRANSPORT_ACCOUNTING_EFFECT };
      });
    },

    /**
     * Opens the next fenced attempt. Writes made before a refusal (settling an expired lease) are kept,
     * so this returns a status rather than throwing after them.
     */
    openAttempt(workerSubject: string, grantId: string, raw: unknown) {
      const input = OpenAttempt.parse(raw);
      return repository.transaction(tenant, async state => {
        const { grant, release, attempts, outcomes } = load(state, workerSubject, grantId);
        const binding = TransportBinding.parse(Object.fromEntries(Object.entries(grant.binding as Record<string, unknown>)
          .filter(([key]) => key !== "artifactDigest" && key !== "ledgerReleaseId")));
        if (input.bindingHash !== grant.bindingHash || input.contextDigest !== binding.contextDigest ||
          input.recipientFingerprint !== grant.recipientFingerprint) throw new TransportDispatchError(409, "grant_binding_mismatch");
        const at = now();
        const nonceHash = sha256(input.attemptNonce);
        const reused = state.transportDispatchAttempts.find(row => row.nonceHash === nonceHash);
        if (reused) {
          // Only a lost open_attempt response replays the same attempt identity.
          if (reused.grantId === grant.id && !outcomes.has(reused.id) && at < new Date(reused.leaseUntil) &&
            reused.transportEpoch === input.transportEpoch) {
            return { status: 200 as const, body: opened(grant, release.state, reused, true) };
          }
          throw new TransportDispatchError(409, "attempt_superseded");
        }
        const latest = attempts.at(-1);
        if (latest && !outcomes.has(latest.id)) {
          const lease = new Date(latest.leaseUntil).getTime();
          if (at.getTime() < lease + CLOCK_MARGIN_MS) {
            throw new TransportDispatchError(409, "attempt_in_flight", Math.max(1, Math.ceil((lease + CLOCK_MARGIN_MS - at.getTime()) / 1000)));
          }
          // A crash or lost acknowledgement after open: the bytes may have been sent. Never treated as not sent.
          settle(state, latest, at);
        }
        if (at >= new Date(grant.expiresAt)) return { status: 409 as const, body: { error: "grant_expired" } };
        if (attempts.length >= grant.maxAttempts) return { status: 409 as const, body: { error: "grant_attempts_exhausted" } };
        const attempt: TransportDispatchAttemptRow = {
          id: randomUUID(), organizationId: tenant, grantId: grant.id, releaseId: grant.releaseId, attemptNumber: attempts.length + 1,
          nonceHash, transportEpoch: input.transportEpoch, openedBy: workerSubject,
          leaseUntil: new Date(at.getTime() + leaseMs), createdAt: at,
        };
        state.transportDispatchAttempts.push(attempt);
        return { status: 201 as const, body: opened(grant, release.state, attempt, false) };
      });
    },

    recordOutcome(workerSubject: string, grantId: string, raw: unknown) {
      const input = RecordOutcome.parse(raw);
      return repository.transaction(tenant, async state => {
        const { grant, release, attempts, outcomes } = load(state, workerSubject, grantId);
        const attempt = attempts.find(row => row.attemptNumber === input.attemptNumber);
        if (!attempt || attempt.nonceHash !== sha256(input.attemptNonce)) throw new TransportDispatchError(409, "attempt_nonce_mismatch");
        const existing = outcomes.get(attempt.id);
        if (existing) {
          if (existing.outcome !== input.outcome || existing.detailCode !== input.detailCode) {
            throw new TransportDispatchError(409, "attempt_outcome_conflict");
          }
          return { status: 200 as const, body: recorded(grant, release.state, attempt, existing, true) };
        }
        const row: TransportDispatchOutcomeRow = { id: randomUUID(), organizationId: tenant, grantId: grant.id, attemptId: attempt.id,
          outcome: input.outcome, detailCode: input.detailCode, recordedBy: workerSubject, createdAt: now() };
        state.transportDispatchOutcomes.push(row);
        return { status: 201 as const, body: recorded(grant, release.state, attempt, row, false) };
      });
    },
  };

  function opened(grant: TransportDispatchGrantRow, releaseState: string, attempt: TransportDispatchAttemptRow, replay: boolean) {
    return { grantId: grant.id, attemptNumber: attempt.attemptNumber, bindingHash: grant.bindingHash, artifactDigest: grant.artifactDigest,
      recipientFingerprint: grant.recipientFingerprint, transportEpoch: attempt.transportEpoch,
      leaseUntil: new Date(attempt.leaseUntil).toISOString(), releaseState, replay, accountingEffect: TRANSPORT_ACCOUNTING_EFFECT };
  }

  function recorded(grant: TransportDispatchGrantRow, releaseState: string, attempt: TransportDispatchAttemptRow,
    outcome: TransportDispatchOutcomeRow, replay: boolean) {
    return { grantId: grant.id, attemptNumber: attempt.attemptNumber, outcome: outcome.outcome, detailCode: outcome.detailCode,
      releaseState, replay, accountingEffect: TRANSPORT_ACCOUNTING_EFFECT };
  }
}
