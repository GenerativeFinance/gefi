// Dated funding gaps calculated from stored, approved cash results (#1568), served by funding-routes.ts. The caller chooses the results and
// states what the results cannot say: which cash is restricted and what each one-off receipt is. The amounts and dates come only from storage.
import { createHash, randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { FundingGapRow, MemoryStore, Repository } from "@gefi/db";
import { canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { verifyManifest } from "@gefi/schemas/domain/manifests";
import { gapConfig, GapRefusal, GapRequest, projectFundingGap, type ProjectFundingGap } from "@gefi/schemas/domain/project-funding-gap";
import { CashFlowArtifactV1 } from "@gefi/schemas/financial-cash-v1";
import { z } from "zod";
import { AccessError, type Principal } from "./authorization.js";
import { matchesCurrentDatasetBindings, snapshotAsOf } from "./dataset-rights.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { approvedCashDigests } from "./funding-records.js";
import { resolveProjectGrants } from "./project-admission.js";

const Key = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/);
type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date };
const READ = ["runs:read", "evidence:read"] as const, WRITE = [...READ, "evidence:write"] as const;

export function createFundingGaps(repository: Repository, principal: VerifiedDomainPrincipal, clock: () => Date = () => new Date()) {
  const { organizationId } = principal;
  const access = createDomainAccess(repository, principal, resolveProjectGrants);
  const run = <T>(projectId: string, needed: readonly string[], work: (tx: Tx) => Promise<T>) => access(async (state, admission, actor) => {
    if (!admission.projectIds.includes(projectId) || !needed.every(permission => admission.permissions.includes(permission as never))) throw new AccessError(404, "not_found");
    return work({ state, access: admission, actor, now: clock() });
  }, projectId);

  /** One approved cash result of this project whose data may still be used, with the bytes that were reviewed. */
  async function source({ state, now }: Tx, projectId: string, runId: string, cutoff: string) {
    const row = state.cashRuns.find(r => r.id === runId && r.organizationId === organizationId && r.projectId === projectId);
    if (!row) throw new AccessError(404, "not_found");
    const scope = { tenantId: organizationId, projectId };
    const manifest = await verifyManifest(state.runManifests.find(entry => entry.organizationId === organizationId && entry.id === row.manifestId)?.manifest);
    if (!matchesCurrentDatasetBindings(state, scope, manifest.body.datasets, "derived_artifact", "derived_artifact", now)) throw new AccessError(403, "funding_gap_data_not_permitted");
    const approved = await approvedCashDigests(state, organizationId, projectId);
    const review = state.cashReviews.find(r => r.runId === runId && r.organizationId === organizationId && r.projectId === projectId && approved.includes(r.artifactSha256));
    if (!review) throw new Error("funding_gap_run_not_approved");
    // Data from after the cutoff would make the gap look better informed than anyone was.
    if (manifest.body.datasets.some(binding => snapshotAsOf(state, scope, binding.snapshotId).slice(0, 10) > cutoff)) throw new Error("funding_gap_data_after_cutoff");
    const stored = state.artifacts.find(a => a.organizationId === organizationId && a.kind === "cash_flow_v1" && a.sha256 === review.artifactSha256);
    if (!stored || createHash("sha256").update(stored.content).digest("hex") !== review.artifactSha256) throw new Error("funding_gap_source_changed");
    const artifact = CashFlowArtifactV1.parse(JSON.parse(stored.content));
    if (artifact.runId !== runId || canonical(artifact.scope) !== canonical(scope)) throw new Error("funding_gap_source_changed");
    return { artifact, sha256: review.artifactSha256, scenarioId: row.scenarioId };
  }
  async function calculate(tx: Tx, projectId: string, request: GapRequest) {
    const dated = await source(tx, projectId, request.datedRunId, request.cutoff), plan = request.planRunId === request.datedRunId ? dated : await source(tx, projectId, request.planRunId, request.cutoff);
    try { return await projectFundingGap(gapConfig(request, dated, plan)); }
    catch (error) { if (error instanceof GapRefusal) throw new Error(`funding_gap_${error.code.toLowerCase()}`); throw error; }
  }
  const own = (state: MemoryStore, projectId: string) => state.fundingGaps.filter(row => row.organizationId === organizationId && row.projectId === projectId);
  function view(row: FundingGapRow) {
    if (row.result === null) throw new Error("funding_content_deleted");
    return { id: row.id, calculationSha256: row.calculationSha256, request: row.request as GapRequest, gap: row.result as ProjectFundingGap, calculatedBy: row.actorId, calculatedAt: row.createdAt.toISOString(),
      /** With one result as both schedules, the monthly comparison only shows that the result agrees with itself. */
      planIsIndependent: row.datedRunId !== row.planRunId };
  }
  /** The stored answer, if it is what storage gives now. */
  function matching(row: FundingGapRow, result: ProjectFundingGap) {
    const stored = view(row);
    if (canonical(result) !== canonical(stored.gap)) throw new Error("funding_gap_source_changed");
    return stored;
  }
  /** Calculate again from storage: both results must still be approved and permitted. */
  const current = async (tx: Tx, projectId: string, row: FundingGapRow) => matching(row, await calculate(tx, projectId, view(row).request));

  return {
    calculate(projectId: string, key: string, raw: unknown) {
      const request = GapRequest.parse(raw);
      Key.parse(key);
      return run(projectId, WRITE, async tx => {
        const inputHash = await digest("funding-gap-request-v1", { projectId, request }), rows = own(tx.state, projectId);
        const prior = tx.state.fundingGaps.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
        if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
        if (prior) return current(tx, projectId, prior);
        const result = await calculate(tx, projectId, request), same = rows.find(row => row.calculationSha256 === result.calculationSha256);
        if (same) return matching(same, result);
        const row: FundingGapRow = { id: randomUUID(), organizationId, projectId, calculationSha256: result.calculationSha256, datedRunId: request.datedRunId, planRunId: request.planRunId, request, result, actorId: tx.actor.userId, idempotencyKey: key, inputHash, createdAt: tx.now };
        tx.state.fundingGaps.push(row);
        appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: "funding.gap.calculated", subjectType: "funding_gap", subjectId: row.id, payload: { projectId, calculationSha256: row.calculationSha256, datedRunId: row.datedRunId, planRunId: row.planRunId }, createdAt: tx.now });
        return view(row);
      });
    },
    inspect: (projectId: string, gapId: string) => run(projectId, READ, async tx => {
      const row = own(tx.state, projectId).find(r => r.id === z.uuid().parse(gapId));
      if (!row) throw new AccessError(404, "not_found");
      return current(tx, projectId, row);
    }),
    /** Digests and people only, so a list never shows amounts whose data may no longer be used. */
    list: (projectId: string) => run(projectId, READ, async tx => ({ gaps: own(tx.state, projectId).map(({ id, calculationSha256, datedRunId, planRunId, actorId, createdAt }) => ({ id, calculationSha256, datedRunId, planRunId, calculatedBy: actorId, calculatedAt: createdAt.toISOString() })) })),
  };
}
