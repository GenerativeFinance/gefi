// Which accepted files a cash model may calculate with (#1536, #1537). One person asks, a second person who may review results decides, and
// either kind of person can end it at once. The permission is the project's cash policy, so calculation, review, reports and funding keep the
// checks they already have. Results made with files that were only replaced stay readable while those files are still permitted.
import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { appendAuditEvent } from "@gefi/audit-events";
import type { CashDataChangeRow, MemoryStore, Repository } from "@gefi/db";
import { bytesDigest, digest, Digest, Id, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { LEDGER_FORMAT } from "@gefi/schemas/domain/ledger-upload";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import { assumptionInputs } from "./cash-explanations.js";
import { currentDatasetUse, uploadSnapshotId } from "./dataset-rights.js";
import { createDomainAccess, scopedDomainId, type VerifiedDomainPrincipal } from "./domain-access.js";
import { cashFiguresPermitted, resolveProjectGrants } from "./project-admission.js";

const DAY = 86_400_000;
/** An undecided request lapses, so nobody approves a reason that no longer holds. */
export const CASH_DATA_REQUEST_DAYS = 7;
const DIGITS = { USD: 2, CAD: 2, EUR: 2, JPY: 0 } as const;
const Uuid = z.uuid().transform(value => value.toLowerCase()), Reason = z.string().trim().min(1).max(500);
const distinct = (list: string[]) => new Set(list).size === list.length;
const RequestInput = z.strictObject({
  modelId: Uuid, modelVersion: z.number().int().positive(), scenarioIds: z.array(Uuid).min(1).max(10).refine(distinct, "duplicate scenario"),
  currency: z.enum(["USD", "CAD", "EUR", "JPY"]), snapshotIds: z.array(Id).min(1).max(64).refine(distinct, "duplicate file"), reason: Reason,
});
/** `subjectDigest` names what the page showed: a file, a policy or a right that changed since refuses the decision. */
const DecisionInput = z.strictObject({ decision: z.enum(["approve", "decline"]), subjectDigest: Digest, reason: Reason });
const EndInput = z.strictObject({ reason: Reason });

type Asked = z.infer<typeof RequestInput>;
type Policy = MemoryStore["cashPolicies"][number];
type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date; scope: Scope };

const READ = ["datasets:read", "models:read"] as const, ASK = [...READ, "models:write"] as const, DECIDE = [...READ, "results:review"] as const;
const no = (code: string): never => { throw new Error(code); };
const termsOf = ({ currency, minorDigits, snapshotIds }: Policy) => ({ currency, minorDigits, snapshotIds: [...snapshotIds] });

export function createCashData(repository: Repository, principal: VerifiedDomainPrincipal, services: { now?: () => Date } = {}) {
  const { organizationId } = principal, clock = services.now ?? (() => new Date());
  if (!repository.administerCashData) throw new Error("cash_data_unavailable");
  const writable: Repository = { ...repository, transaction: repository.administerCashData };
  const holds = (permissions: readonly string[], needed: readonly string[]) => needed.every(permission => permissions.includes(permission));
  /** Someone who may not read the project's data and models learns nothing, not even that the project exists. */
  function run<T>(projectId: string, work: (tx: Tx) => Promise<T>) {
    return createDomainAccess(writable, principal, resolveProjectGrants)(async (state, access, actor) => {
      if (!Id.safeParse(projectId).success || !access.projectIds.includes(projectId) || !holds(access.permissions, READ)) throw new AccessError(404, "not_found");
      return work({ state, access, actor, now: clock(), scope: { tenantId: organizationId, projectId } });
    }, projectId);
  }
  const changesOf = ({ state, scope }: Tx) => state.cashDataChanges.filter(row => row.organizationId === organizationId && row.projectId === scope.projectId);
  const policiesOf = ({ state, scope }: Tx) => state.cashPolicies.filter(row => row.organizationId === organizationId && row.projectId === scope.projectId);
  const policyFor = (tx: Tx, modelId: string, modelVersion: number, scenarioId: string) => policiesOf(tx).find(row => row.modelId === modelId && row.modelVersion === modelVersion && row.scenarioId === scenarioId);

  /** Models of this project whose current version has a calculation admitted for it. No other model can produce a cash result. */
  const modelsOf = ({ state, scope }: Tx) => state.models.filter(model => model.organizationId === organizationId && (!model.projectId || model.projectId === scope.projectId) &&
    state.registryModelVersions.some(row => row.organizationId === organizationId && row.id === scopedDomainId(scope.projectId, `${model.id}-v${model.version}`)));

  /** The recorded assumptions of one scenario. A calculation accepts only these values for the inputs they set. */
  function assumptionsOf(state: MemoryStore, model: MemoryStore["models"][number], scenarioId: string) {
    const snapshot = state.artifacts.find(row => row.modelId === model.id && row.modelVersion === model.version && row.kind === "version_snapshot" && row.sha256 === model.contentHash);
    if (!snapshot) return null;
    try { return Object.fromEntries(assumptionInputs(snapshot.content, scenarioId).bound.map(row => [row.field, row.value])); } catch { return null; }
  }

  const senderOf = ({ state, scope }: Tx, snapshotId: string) => {
    const rows = state.datasetUploadRecords.filter(row => row.organizationId === organizationId && row.projectId === scope.projectId && uploadSnapshotId(row.uploadId) === snapshotId);
    const grant = rows.find(row => row.kind === "grant"), checked = rows.filter(row => row.kind === "checked").at(-1);
    if (!grant) return null;
    const ledger = (grant.record as { format?: string } | null)?.format === LEDGER_FORMAT;
    return { userId: grant.actorId, currencies: ledger ? Object.keys((checked?.record as { control?: { currencies?: object } } | null)?.control?.currencies ?? {}).sort() : null };
  };
  function fileOf(tx: Tx, row: MemoryStore["datasetSnapshots"][number]) {
    const body = row.body as { id: string; datasetId: string; asOf: string }, sender = senderOf(tx, body.id);
    const use = currentDatasetUse(tx.state, tx.scope, body.id, "derived_artifact", "derived_artifact", tx.now);
    const dataset = tx.state.datasets.find(entry => entry.organizationId === organizationId && entry.id === row.datasetId)?.dataset as { name?: string } | undefined;
    return { snapshotId: body.id, snapshotDigest: row.snapshotDigest, datasetId: body.datasetId, datasetName: dataset?.name ?? body.datasetId, asOf: body.asOf,
      sentBy: sender?.userId ?? null, currencies: sender?.currencies ?? null, usable: use.status === "permitted", refusal: use.status === "permitted" ? null : use.reason };
  }
  const filesOf = (tx: Tx) => tx.state.datasetSnapshots.filter(row => row.organizationId === organizationId && row.projectId === tx.scope.projectId).map(row => fileOf(tx, row));

  /** Everything a request needs to be true, now. The page, the request and the decision all ask here. */
  function check(tx: Tx, asked: Asked) {
    const model = modelsOf(tx).find(row => row.id === asked.modelId);
    if (!model) return no("cash_data_model_unavailable");
    if (model.version !== asked.modelVersion) return no("cash_data_model_changed");
    if (!asked.scenarioIds.every(id => tx.state.scenarios.some(row => row.id === id && row.modelId === model.id))) return no("cash_data_scenario_unknown");
    const files = filesOf(tx);
    for (const id of asked.snapshotIds) {
      const file = files.find(row => row.snapshotId === id) ?? no("cash_data_file_unknown");
      if (!file.usable) return no("cash_data_file_not_permitted");
      if (file.currencies && !file.currencies.includes(asked.currency)) return no("cash_data_currency_not_in_file");
    }
    if (asked.scenarioIds.every(id => { const now = policyFor(tx, asked.modelId, asked.modelVersion, id); return now && !now.revokedAt && now.currency === asked.currency && [...now.snapshotIds].sort().join() === [...asked.snapshotIds].sort().join(); }))
      return no("cash_data_already_allowed");
    return files.filter(file => asked.snapshotIds.includes(file.snapshotId));
  }

  /** What the decision is about: the request, the exact files and what each scenario may use today. */
  const subject = (tx: Tx, changeId: string, asked: Asked) => digest("cash-data-request-v1", { changeId, asked: { ...asked },
    files: filesOf(tx).filter(file => asked.snapshotIds.includes(file.snapshotId)).map(({ snapshotId, snapshotDigest, usable }) => ({ snapshotId, snapshotDigest, usable })),
    today: asked.scenarioIds.map(id => { const policy = policyFor(tx, asked.modelId, asked.modelVersion, id); return policy ? { ...termsOf(policy), ended: policy.revokedAt !== null } : null; }) });

  /** Whether somebody still belongs here with what a step needed. */
  function stillHolds({ state, scope }: Tx, userId: string, needed: readonly string[]) {
    const identity = state.users.find(user => user.id === userId)?.identitySubject;
    if (!identity) return false;
    try {
      const held = resolveProjectGrants(state, currentPrincipal(state, identity, organizationId), scope.projectId);
      return held.projectIds.includes(scope.projectId) && holds(held.permissions, needed);
    } catch { return false; }
  }

  async function requestView(tx: Tx, request: CashDataChangeRow) {
    const asked = request.record as Asked, decision = changesOf(tx).find(row => row.changeId === request.changeId && row.kind !== "requested");
    const lapsesAt = new Date(request.createdAt.getTime() + CASH_DATA_REQUEST_DAYS * DAY);
    const status = decision ? decision.kind as "approved" | "declined" : lapsesAt <= tx.now ? "lapsed" as const : "waiting" as const;
    const own = request.actorId === tx.actor.userId, sent = asked.snapshotIds.some(id => senderOf(tx, id)?.userId === tx.actor.userId);
    return { id: request.changeId, status, requestedBy: request.actorId, requestedAt: request.createdAt.toISOString(), lapsesAt: lapsesAt.toISOString(), ...asked,
      subjectDigest: status === "waiting" ? await subject(tx, request.changeId, asked) : null,
      refusal: status !== "waiting" ? null : !holds(tx.access.permissions, DECIDE) ? "cash_data_review_permission_required" : own ? "cash_data_own_request" : sent ? "cash_data_own_file" : null,
      decision: decision ? { by: decision.actorId, at: decision.createdAt.toISOString(), reason: (decision.record as { reason: string }).reason } : null };
  }

  async function policyView(tx: Tx, policy: Policy) {
    const runs = tx.state.cashRuns.filter(row => row.organizationId === organizationId && row.projectId === tx.scope.projectId && row.modelId === policy.modelId && row.scenarioId === policy.scenarioId);
    const readable = (await Promise.all(runs.map(row => cashFiguresPermitted(tx.state, organizationId, tx.scope.projectId, row.id)))).filter(Boolean).length;
    const blocked = policy.snapshotIds.some(id => { try { return currentDatasetUse(tx.state, tx.scope, id, "derived_artifact", "derived_artifact", tx.now).status !== "permitted"; } catch { return true; } });
    return { id: policy.id, ...termsOf(policy), status: policy.revokedAt ? "ended" as const : blocked ? "data_not_permitted" as const : "in_force" as const, results: runs.length, readableResults: readable };
  }

  async function overview(tx: Tx) {
    const { state, access } = tx, changes = changesOf(tx);
    const models = await Promise.all(modelsOf(tx).map(async model => ({ id: model.id, name: model.name, version: model.version,
      scenarios: await Promise.all(state.scenarios.filter(row => row.modelId === model.id).map(async scenario => {
        const policy = policyFor(tx, model.id, model.version, scenario.id);
        return { id: scenario.id, name: scenario.name, assumptions: assumptionsOf(state, model, scenario.id), policy: policy ? await policyView(tx, policy) : null };
      })) })));
    return { projectId: tx.scope.projectId, readerId: tx.actor.userId, models, files: filesOf(tx),
      requests: await Promise.all(changes.filter(row => row.kind === "requested").sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map(row => requestView(tx, row))),
      ended: changes.filter(row => row.kind === "ended").map(row => ({ ...row.record as { policyId: string; scenarioId: string; reason: string }, by: row.actorId, at: row.createdAt.toISOString() })),
      may: { ask: holds(access.permissions, ASK), decide: holds(access.permissions, DECIDE), end: holds(access.permissions, ASK) || holds(access.permissions, DECIDE),
        calculate: holds(access.permissions, ["runs:write", "runs:read", "evidence:write", "evidence:read"]) } };
  }

  /** One keyed step. The same key and input returns the current view and changes nothing. */
  async function step(tx: Tx, key: string, action: string, input: unknown, work: () => Promise<Pick<CashDataChangeRow, "changeId" | "kind" | "record">>) {
    const { state, actor, scope, now } = tx, inputHash = await digest("cash-data-step-v1", { projectId: scope.projectId, action, input });
    const prior = state.cashDataChanges.find(row => row.organizationId === organizationId && row.actorId === actor.userId && row.idempotencyKey === key);
    if (prior) { if (prior.inputHash !== inputHash) no("idempotency_conflict"); return overview(tx); }
    const change = await work();
    state.cashDataChanges.push({ id: randomUUID(), organizationId, projectId: scope.projectId, ...change, actorId: actor.userId, idempotencyKey: key, inputHash, createdAt: now });
    // The event holds a digest of the reason, not its words, because an audit export can pass it on.
    const { reason, ...facts } = change.record as { reason: string };
    appendAuditEvent(state, { organizationId, actorId: actor.userId, kind: `cash_data.${change.kind}`, subjectType: "cash_data", subjectId: scope.projectId,
      payload: { changeId: change.changeId, ...facts, reasonSha256: await bytesDigest(new TextEncoder().encode(reason)) }, createdAt: now });
    return overview(tx);
  }

  return {
    read: (projectId: string) => run(projectId, overview),
    request: (projectId: string, key: string, raw: unknown) => run(projectId, async tx => {
      if (!holds(tx.access.permissions, ASK)) throw new AccessError(403, "cash_data_ask_permission_required");
      const asked = RequestInput.parse(raw);
      return step(tx, key, "request", asked, async () => {
        check(tx, asked);
        const waiting = (await Promise.all(changesOf(tx).filter(row => row.kind === "requested").map(row => requestView(tx, row)))).some(row => row.status === "waiting" && row.modelId === asked.modelId && row.scenarioIds.some(id => asked.scenarioIds.includes(id)));
        if (waiting) no("cash_data_request_waiting");
        return { changeId: randomUUID(), kind: "requested", record: asked };
      });
    }),
    decide: (projectId: string, changeId: string, key: string, raw: unknown) => run(projectId, async tx => {
      const id = Uuid.safeParse(changeId), request = changesOf(tx).find(row => row.kind === "requested" && id.success && row.changeId === id.data);
      if (!request) throw new AccessError(404, "not_found");
      const input = DecisionInput.parse(raw), asked = request.record as Asked;
      return step(tx, key, `decide:${request.changeId}`, input, async () => {
        const view = await requestView(tx, request);
        if (view.status !== "waiting") no(view.status === "lapsed" ? "cash_data_request_lapsed" : "cash_data_request_decided");
        if (view.refusal) throw new AccessError(403, view.refusal);
        if (input.decision === "decline") return { changeId: request.changeId, kind: "declined", record: { reason: input.reason, requestedBy: request.actorId } };
        if (input.subjectDigest !== view.subjectDigest) no("cash_data_changed");
        if (!stillHolds(tx, request.actorId, ASK)) no("cash_data_requester_not_permitted");
        check(tx, asked);
        const policies = asked.scenarioIds.map(scenarioId => {
          const terms = { currency: asked.currency, minorDigits: DIGITS[asked.currency], snapshotIds: [...asked.snapshotIds] };
          let policy = policyFor(tx, asked.modelId, asked.modelVersion, scenarioId);
          const previous = policy && !policy.revokedAt ? termsOf(policy) : null;
          if (policy) Object.assign(policy, terms, { revokedAt: null });
          else tx.state.cashPolicies.push(policy = { id: randomUUID(), organizationId, projectId, createdAt: tx.now, revokedAt: null, modelId: asked.modelId, modelVersion: asked.modelVersion, scenarioId, ...terms });
          return { policyId: policy.id, scenarioId, previous };
        });
        return { changeId: request.changeId, kind: "approved", record: { reason: input.reason, requestedBy: request.actorId, modelId: asked.modelId, modelVersion: asked.modelVersion, currency: asked.currency, snapshotIds: asked.snapshotIds, policies } };
      });
    }),
    end: (projectId: string, policyId: string, key: string, raw: unknown) => run(projectId, async tx => {
      if (!holds(tx.access.permissions, ASK) && !holds(tx.access.permissions, DECIDE)) throw new AccessError(403, "cash_data_end_permission_required");
      const id = Uuid.safeParse(policyId), policy = policiesOf(tx).find(row => id.success && row.id === id.data);
      if (!policy) throw new AccessError(404, "not_found");
      const input = EndInput.parse(raw);
      return step(tx, key, `end:${policy.id}`, input, async () => {
        if (policy.revokedAt) no("cash_data_already_ended");
        policy.revokedAt = tx.now;
        return { changeId: randomUUID(), kind: "ended", record: { reason: input.reason, policyId: policy.id, scenarioId: policy.scenarioId } };
      });
    }),
  };
}

const RULE = /^(cash_data_[a-z_]+|idempotency_conflict)$/;

export function registerCashDataRoutes(app: Hono<AppEnv>, repository: Repository, tenant: string | null) {
  const base = "/v1/projects/:projectId/cash-data", limit = bodyLimit({ maxSize: 32 * 1024, onError: c => c.json({ error: "cash_data_request_too_large" }, 413) });
  const serve = async (c: Context<AppEnv>, work: (service: ReturnType<typeof createCashData>, projectId: string) => Promise<unknown>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!tenant || repository.kind !== "postgres") return c.json({ error: "cash_data_unavailable" }, 503);
    if (principal.organizationId !== tenant) return c.json({ error: "not_found" }, 404);
    try {
      return c.json(await work(createCashData(repository, { organizationId: tenant, subject: principal.subject }), c.req.param("projectId")!), status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_cash_data_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "organization_frozen") return c.json({ error: reason }, 409); // #1518: raised by the database
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      return RULE.test(reason) && reason !== "cash_data_unavailable" ? c.json({ error: reason }, 409) : c.json({ error: "cash_data_unavailable" }, 503);
    }
  };
  const key = (c: Context<AppEnv>) => { const given = c.req.header("idempotency-key") ?? ""; if (!/^[A-Za-z0-9:_-]{1,128}$/.test(given)) throw new Error("idempotency_key_required"); return given; };
  app.get(base, c => serve(c, (service, project) => service.read(project)));
  app.post(`${base}/requests`, limit, c => serve(c, async (service, project) => service.request(project, key(c), await c.req.json()), 201));
  app.post(`${base}/requests/:changeId/decisions`, limit, c => serve(c, async (service, project) => service.decide(project, c.req.param("changeId"), key(c), await c.req.json()), 201));
  app.post(`${base}/policies/:policyId/end`, limit, c => serve(c, async (service, project) => service.end(project, c.req.param("policyId"), key(c), await c.req.json()), 201));
}
