import {registerGroundedRoutes,type GroundedOptions} from "./generative/routes.js";
import { registerModelUseRoutes } from "./model-use-routes.js";
import { type BacktestOptions, registerBacktestRoutes } from "./backtest-routes.js";
import { registerProjectModelRoutes } from "./project-model-routes.js";
import { registerProjectEvidenceRoutes } from "./project-evidence-routes.js";
import { registerEvidenceReviewRoutes } from "./evidence-review-routes.js";
import { registerProjectNameRoutes } from "./project-names.js";
import { registerProjectRoutes } from "./project-routes.js";
import { registerModelVersionRoutes } from "./model-version-routes.js";
import { registerProjectGrantRoutes } from "./project-grant-routes.js";
import { registerAccessChangeRoutes } from "./access-changes.js";
import { registerAccessElevationRoutes } from "./access-elevations.js";
import { registerAccessReviewRoutes } from "./access-review.js";
import { registerMemberRoutes } from "./member-routes.js";
import { isPersonalRoute, registerPersonalRoutes } from "./personal/routes.js";
import { registerJobObservationRoutes } from "./job-observation-routes.js";
import { registerJobRoutes } from "./job-routes.js";
import { AGENT_PATH, RECEIPT_KIND, registerAgentRoutes, usageOf } from "./agent-routes.js";
import { checkBrowserSession, registerBrowserSessionRoutes } from "./browser-sessions.js";
import type { RuntimeMode } from "./runtime-config.js";
import { registerPilotNoticeRoutes, requirePilotNotice } from "./pilot-notice.js";
import { registerCashRoutes } from "./cash-routes.js";
import { registerReportRoutes } from "./report-routes.js";
import { registerControlRoutes } from "./control-routes.js";
import { registerFundingRoutes } from "./funding-routes.js";
import { registerQuestionRoutes } from "./question-routes.js";
import { registerScenarioComparisonRoutes } from "./scenario-comparison-routes.js";
import { registerAuditExportRoutes } from "./audit-export-routes.js";
import { registerDatasetUploadRoutes } from "./dataset-upload-routes.js";
import { registerCashDataRoutes } from "./cash-data.js";
import { registerDatasetSetupRoutes } from "./dataset-setup.js";
import type { CashRunOptions } from "./cash-runs.js";
import type { AdmissionBundleOptions } from "./admission-bundle-adoption.js";
import type { ValuationProducers } from "./valuation-producer.js";
import {registerBillingRoutes,type BillingOptions} from "./billing.js";
import {registerGovernanceRoutes,type GovernanceAdapter} from "./governance.js";
import { acceptanceCoordinator, type AcceptanceOptions } from "./acceptance.js";
import { registerSpendRoutes, type SpendingOptions } from "./spend-routes.js";
import { registerToolRoutes } from "./tool-routes.js";
import { bodyLimit } from "hono/body-limit";
import { receiveBody } from "./request-body.js";
import { checkContribution, signedContextDigest, freezePolicy, RoundCreateSchema } from "./contributions.js";
import { AccessError, verifiedIdentity, currentPrincipal, authorizeRoute, isValuationHistoryRoute, isCashRoute, isCashReviewRoute, isModelActivationRoute, isBacktestRoute, isModelUseRoute, isModelVersionRoute, isEvidenceAdoptionRoute, isEvidenceReviewRoute, isInvitationAcceptanceRoute, isJobObservationRoute, isMemberAdministrationRoute, isProjectAdministrationRoute, isProjectEvidenceRoute, isValuationReplayRoute, isValuationRunRoute, isAuditExportRoute, isControlRoute, isDatasetUploadRoute, isCashDataRoute, isDatasetSetupRoute, isFundingRoute, isQuestionRoute, isScenarioComparisonRoute, isReportRoute, type ApiSecurity, type Principal, type VerifiedIdentity, isJobRoute, spendRouteRoles } from "./authorization.js";
import { isQuotaRoute } from "./request-quota.js";
import { Hono, type Context } from "hono";
import { Id, canonical } from "@gefi/schemas/domain/common";
import { financialProjectAllowed, financialProjectOf, type FinancialPermission } from "./project-admission.js";
import { cors } from "hono/cors";
import { createHash, randomUUID } from "node:crypto";
import { CalculationRequestSchema, ClientVerifyRequestSchema, CONTRACT_VERSION } from "@gefi/schemas";
import { z } from "zod";
import { CalculationInputError, runRunwayCalculation, validateModelAssumptions } from "@gefi/calc";
import { appendAuditEvent } from "@gefi/audit-events";
import { databaseBusy, memoryRepository, type Admission, type ProvisionInvitedUser, type Repository, type MemoryStore } from "@gefi/db";
import {
  canSpend,
  createBudget,
} from "./privacy-budget.js";
import { verifyClientUpdateProof, verifyAggregationProof } from "./zk-verify-client.js";
import { tokenReport } from "./token-allowance.js";
import type { Readiness } from "./readiness.js";
import { visibleAuditEvents } from "./audit-visibility.js";

class RequestRollback extends Error {}

const CURRENT_PRIVACY_CLAIM = "Ordinary private aggregation, enforced differential privacy and full-workload proof assurance are unavailable. Explicit reference/demo outputs do not establish those guarantees.";
/** What a per-model budget's epsilon is on the ordinary round path (#64). The stored label predates this and is kept. */
const LEGACY_ACCOUNTING = {
  status: "legacy_reservation_counter",
  differentialPrivacy: "not_established",
  detail: "epsilon is a per-model reservation counter summed by addition; no executed mechanism or accountant derives it, and it does not compose across models. The supported accountant and durable exposure ledger are the protected-scope path.",
} as const;
/** What a stored contribution's flags mean (#64). `clipped` is a constant the server writes, not a check; `dpApplied` is the participant's own claim. */
const CONTRIBUTION_ASSURANCE = {
  clipping: "not_verified",
  dpApplied: "participant_declared",
  detail: "clipped is set by the server on every stored update and is not checked against the update; dpApplied is copied from the participant's request. Neither is privacy evidence.",
} as const;

export type AppEnv = {
  Variables: {
    store: MemoryStore;
    tenantId: string | null;
    principal: Principal | null;
    /** Set for `POST /v1/invitations/acceptances` only, whose caller has no membership yet. */
    identity?: VerifiedIdentity;
    provisionInvitedUser?: ProvisionInvitedUser;
  };
};

/** Request bodies for the model registry: rejected with 400 before they reach storage. */
const ModelCreateSchema = z.object({ organizationId: z.string(), name: z.string().max(200).refine((value) => value.trim().length > 0, "name is required") });
const ScenarioCreateSchema = z.object({
  name: z.string().max(200).refine((value) => value.trim().length > 0, "name is required"),
  description: z.string().max(2000).optional(),
});

// Exactly-once creation (#82): an optional Idempotency-Key binds one creator's request to one row.
// Absent: unchanged behaviour. Same key and body: the original row (200). Same key, other body: 409.
const IdempotencyKey = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/);
const creationHash = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");

export function createApp(
  source: Repository | MemoryStore,
  tenantId: string | null = null,
  security?: ApiSecurity,
  acceptance?: AcceptanceOptions,
  governance?: GovernanceAdapter,
  billing?: BillingOptions,
  checkReadiness?: () => Promise<Readiness>,
  cash?: CashRunOptions,
  bundles?: AdmissionBundleOptions,
  grounded?: GroundedOptions,
  valuations?: ValuationProducers,
  mode?: RuntimeMode,
  spending?: SpendingOptions,
  backtests?: BacktestOptions,
) {
  const repository = "transaction" in source ? source : memoryRepository(source);
  tenantId = tenantId?.toLowerCase() ?? null;
  if (repository.kind === "postgres" && !tenantId) throw new Error("tenant_required");
  const staging = mode === "staging" || process.env.GEFI_MODE === "staging";
  const demo = security?.mode === "demo" || (!security && repository.kind === "memory");
  if (demo && process.env.NODE_ENV === "production" && (process.env.GEFI_MODE !== "demo" || repository.kind !== "memory")) {
    throw new Error("demo_mode_forbidden_in_production");
  }
  if (demo && staging) throw new Error("demo_mode_forbidden_in_staging");
  const verificationPolicy = { allowSimulation: demo && (security?.mode === "demo" || process.env.GEFI_MODE === "demo") };
  const app = new Hono<AppEnv>();

  const allowedOrigins = ["http://localhost:3000", "https://gefi.io", "https://app.gefi.io"];
  app.use("*", cors({
    origin: allowedOrigins,
    exposeHeaders: ["ETag", "X-Content-SHA256"],
  }));
  app.use("/v1/federation/*",bodyLimit({maxSize:16*1024,onError:c=>c.json({error:"federation_payload_too_large"},413)}));
  app.use("/v1/governance/*",bodyLimit({maxSize:64*1024,onError:c=>c.json({error:"governance_payload_too_large"},413)}));
  app.use("/v1/billing/*",bodyLimit({maxSize:64*1024,onError:c=>c.json({error:"billing_payload_too_large"},413)}));
  // Rejection telemetry is committed AFTER the mutation transaction rolls back.
  // Never retain an invalid tool body's financial/credential/instruction payload.
  app.use("/v1/ai/*", async (c, next) => {
    await next();
    const principal=c.get("principal");
    if(c.res.status<400||!principal)return;
    const id=randomUUID(),status=c.res.status;
    try {
      await repository.transaction(tenantId,async store=>{
        appendAuditEvent(store,{id,organizationId:principal.organizationId,actorId:principal.userId,kind:"ai.request.rejected",subjectType:"tool_call",subjectId:id,payload:{method:c.req.method,path:c.req.path.slice(0,256),httpStatus:status,...(status===413?{requestBodyLimitBytes:256*1024,artifactLimitBytes:4*1024*1024}:{})}});
      });
      c.header("X-GeFi-Audit-ID",id);
    }catch{console.error("tool rejection audit unavailable");}
  });
  app.use("/v1/*", async (c, next) => {
    if (c.req.path === "/v1/auth/me" || c.req.path === "/v1/projects") {
      c.header("Cache-Control", "private, no-store");
    }
    try {
      if(c.req.method==='POST'&&c.req.path==='/v1/billing/webhook'){await next();return;}
      if (isPersonalRoute(c.req.path)) { await next(); return; }
      let delegated=false;
      // These own their transactions. Checking a proof waits for the verifier, up to ten seconds, and must not hold the institution's lock.
      const managedAcceptance=c.req.method==='POST'&&/^\/v1\/federation\/rounds\/[^/]+\/(?:aggregate|proofs\/verify)$/.test(c.req.path);
      let subject: string | null = null, identity: VerifiedIdentity | null = null;
      const participantRequest = !demo && c.req.method === "POST" && /^\/v1\/federation\/rounds\/[^/]+\/updates$/.test(c.req.path) && (c.req.header("authorization") ?? "").startsWith("Participant ");
      if (!demo && !participantRequest) {
        if (!security || security.mode !== "authenticated") throw new AccessError(503,"identity_verifier_required");
        identity = await verifiedIdentity(c.req.raw, security);
        subject = identity.subject;
      }
      if (!await receiveBody(c.req)) { c.res = c.json({ error: "request_too_large" }, 413); return; }
      const administers = isProjectAdministrationRoute(c.req.method, c.req.path);
      if (administers && !repository.administer) throw new AccessError(503, "project_access_unavailable");
      const joins = isInvitationAcceptanceRoute(c.req.method, c.req.path), membership = joins || isMemberAdministrationRoute(c.req.method, c.req.path);
      if (membership && !repository.administerMembers) throw new AccessError(503, "member_administration_unavailable");
      const { readAs } = repository, reader = subject;
      const unitOfWork: (tenantId: string | null, work: (store: MemoryStore, provision?: ProvisionInvitedUser) => Promise<void>, admission?: Admission) => Promise<void> =
        reader !== null && readAs && isValuationHistoryRoute(c.req.method, c.req.path) ? (id, work, admission) => readAs(id, reader, state => work(state), admission)
          : repository[membership ? "administerMembers" : administers ? "administer" : "transaction"]!;
      await unitOfWork(tenantId, async (store, provision) => {
        // The caller left while waiting for the lock and will never read an answer, so a retry must find nothing done.
        if (c.req.raw.signal.aborted) { c.res = c.json({ error: "client_closed_request" }, 499 as 408); throw new RequestRollback(); }
        if (joins && identity) {
          // Not a member yet, so nothing of the institution's: its own allowance must not depend on who tries a code.
          const wait = security?.mode === "authenticated" ? security.quota?.take({ userId: identity.subject, organizationId: `invitation ${identity.subject}` }) : null;
          if (wait) throw new AccessError(429, "too_many_requests", wait);
          c.set("store", store); c.set("tenantId", tenantId); c.set("principal", null);
          c.set("identity", identity); c.set("provisionInvitedUser", provision);
          await next();
          if (c.error) throw c.error;
          if (c.res.status >= 400) throw new RequestRollback();
          return;
        }
        if (subject && tenantId) checkBrowserSession(store, c.req, subject, tenantId);
        const principal = subject && tenantId ? currentPrincipal(store, subject, tenantId) : null;
        if (!demo && !principal && !participantRequest) throw new AccessError(403,"membership_required");
        // Before the principal is set: a refused AI request must not add a rejection record for each attempt.
        const wait = principal && security?.mode === "authenticated" && isQuotaRoute(c.req.method, c.req.path) ? security.quota?.take(principal) : null;
        if (wait) throw new AccessError(429, "too_many_requests", wait);
        c.set("principal", principal);
        if (principal) authorizeRoute(principal, c.req.method, c.req.path);
        if (staging) requirePilotNotice(store, c.req);
        if (c.req.path === AGENT_PATH) { delegated = true; return; } // It opens no transaction of its own: each tool call does.
        c.set("store", store);
        c.set("tenantId", tenantId);
        if(managedAcceptance||isBacktestRoute(c.req.method,c.req.path)||isCashRoute(c.req.method,c.req.path)||isCashReviewRoute(c.req.method,c.req.path)||isModelActivationRoute(c.req.method,c.req.path)||isModelUseRoute(c.req.method,c.req.path)||isModelVersionRoute(c.req.method,c.req.path)||isEvidenceAdoptionRoute(c.req.method,c.req.path)||isJobObservationRoute(c.req.method,c.req.path)||spendRouteRoles(c.req.method,c.req.path)||isProjectEvidenceRoute(c.req.method,c.req.path)||isValuationRunRoute(c.req.method,c.req.path)||isValuationReplayRoute(c.req.method,c.req.path)||isEvidenceReviewRoute(c.req.method,c.req.path)||isReportRoute(c.req.method,c.req.path)||isControlRoute(c.req.method,c.req.path)||isFundingRoute(c.req.method,c.req.path)||isQuestionRoute(c.req.method,c.req.path)||isScenarioComparisonRoute(c.req.method,c.req.path)||isDatasetUploadRoute(c.req.method,c.req.path)||isCashDataRoute(c.req.method,c.req.path)||isDatasetSetupRoute(c.req.method,c.req.path)||isAuditExportRoute(c.req.method,c.req.path)||isJobRoute(c.req.method,c.req.path)||c.req.path.startsWith("/v1/generative/")||c.req.path.startsWith("/v1/governance/")||c.req.path.startsWith("/v1/billing/")||c.req.path==="/v1/entitlements"){delegated=true;return;}
        await next();
        // Hono converts thrown handler errors to responses. Propagate them to roll back.
        if (c.error) throw c.error;
        if (c.res.status >= 400) throw new RequestRollback();
      }, { signal: c.req.raw.signal });
      // This route owns its phase transactions, including durable failure history.
      if(delegated)await next();
    } catch (error) {
      if (error instanceof RequestRollback) return;
      if (error instanceof AccessError) {
        c.res = c.json({ error: error.message }, error.status, error.retryAfterSeconds ? { "Retry-After": String(error.retryAfterSeconds) } : undefined);
        return;
      }
      const code = (error as { code?: string }).code;
      if (code === "GF001") { c.res = c.json({ error: "organization_frozen" }, 409); return; } // #1518: migration 0079
      if (code === "23505") { c.res = c.json({ error: "conflict" }, 409); return; }
      if (code === "23503" || code === "23514") { c.res = c.json({ error: "ownership_or_constraint_violation" }, 409); return; }
      throw error;
    }
  });

  // Every route ends here, whichever transaction it uses. All but a busy database is answered as Hono does by default.
  app.onError((error, c) => {
    if (databaseBusy(error)) return c.json({ error: "database_busy" }, 503, { "Retry-After": "5" });
    if ("getResponse" in error) return error.getResponse();
    console.error(error);
    return c.text("Internal Server Error", 500);
  });

  app.get("/live", (c) => c.json({ ok: true, service: "gefi-api" }));
  app.get("/health", async (c) => {
    if (!checkReadiness) return c.json({ ok: true, service: "gefi-api", privacyClaim: CURRENT_PRIVACY_CLAIM });
    const result = await checkReadiness();
    return c.json({ ...result, privacyClaim: CURRENT_PRIVACY_CLAIM }, result.ok ? 200 : 503);
  });
  app.get("/ready", async (c) => {
    if (!checkReadiness) return c.json({ ok: false, error: "runtime_not_configured" }, 503);
    const result = await checkReadiness();
    return c.json(result, result.ok ? 200 : 503);
  });

  // --- Auth stub (Phase 1: bearer demo token; gefi-auth Worker replaces this) ---
  app.get("/v1/auth/me", (c) => {
    const principal = c.get("principal");
    if (principal) return c.json({ userId: principal.userId, email: principal.email, organizationId: principal.organizationId, roles: [principal.role] });
    const auth = c.req.header("authorization");
    if (!auth?.startsWith("Bearer ")) {
      return c.json({ error: "unauthorized" }, 401);
    }
    return c.json({
      userId: "00000000-0000-4000-8000-000000000001",
      email: "demo@gefi.io",
      organizationId: tenantId ?? "00000000-0000-4000-8000-000000000010",
      roles: ["analyst", "developer"],
    });
  });

  registerBrowserSessionRoutes(app);
  registerPilotNoticeRoutes(app, staging);
  // Each agent tool call leaves one receipt, visible only to its caller (subject type tool_call), with digests and no content.
  registerAgentRoutes(app, { enabled: security?.mode === "authenticated" && security.agents === true, allowedOrigins,
    record: async (principal, receipt) => {
      const id = randomUUID();
      await repository.transaction(tenantId, async store => {
        appendAuditEvent(store, { id, organizationId: principal.organizationId, actorId: principal.userId, kind: RECEIPT_KIND, subjectType: "tool_call", subjectId: id, payload: receipt });
      });
      return id;
    },
    usage: (principal, since) => repository.transaction(tenantId, async store => usageOf(store.auditEvents, principal, since)),
    ...(security?.mode === "authenticated" && security.agentBudget && { budget: security.agentBudget }),
    ...(security?.mode === "authenticated" && security.agentClock && { now: security.agentClock }) });

  // --- Organizations / models ---
  app.post("/v1/organizations", async (c) => {
    const store = c.get("store");
    if (tenantId) return c.json({ error: "provision_organizations_out_of_band" }, 403);
    const body = await c.req.json<{ name: string; slug: string }>();
    const org = {
      id: randomUUID(),
      name: body.name,
      slug: body.slug,
      createdAt: new Date(),
    };
    store.organizations.push(org);
    appendAuditEvent(store, {
      organizationId: org.id,
      actorId: "system",
      kind: "organization.created",
      subjectType: "organization",
      subjectId: org.id,
      payload: { name: org.name },
      createdAt: new Date(),
    });
    return c.json(org, 201);
  });

  app.post("/v1/models", async (c) => {
    const store = c.get("store");
    const raw = await c.req.json().catch(() => null);
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return c.json({ error: "validation_failed" }, 400);
    const requested = raw as { organizationId?: unknown; projectId?: unknown };
    // Ownership is resolved before the remaining fields, so a foreign organization stays indistinguishable from a missing one.
    if (!store.organizations.some(o => o.id === requested.organizationId)) return c.json({ error: "not_found" }, 404);
    const projectId = requested.projectId === undefined ? null : Id.safeParse(requested.projectId).data;
    if (projectId === undefined) return c.json({ error: "invalid_project" }, 400);
    const principal = c.get("principal");
    if (principal && !financialProjectAllowed(store, principal, projectId, "models:write")) return c.json({ error: "not_found" }, 404);
    const parsed = ModelCreateSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "validation_failed", details: parsed.error.flatten() }, 400);
    const body = parsed.data;
    const rawKey = c.req.header("Idempotency-Key");
    const key = rawKey === undefined ? null : IdempotencyKey.safeParse(rawKey).data;
    if (key === undefined) return c.json({ error: "invalid_idempotency_key" }, 400);
    const createdBy = principal?.userId ?? null, inputHash = creationHash({ ...body, projectId });
    if (key !== null) {
      const prior = store.models.find(m => m.organizationId === body.organizationId && (m.createdBy ?? null) === createdBy && m.idempotencyKey === key);
      if (prior) return prior.inputHash === inputHash ? c.json(prior, 200) : c.json({ error: "idempotency_conflict" }, 409);
    }
    const model = {
      id: randomUUID(),
      organizationId: body.organizationId,
      projectId,
      name: body.name,
      version: 1,
      status: "draft",
      contentHash: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...(key === null ? {} : { idempotencyKey: key, inputHash, createdBy }),
    };
    store.models.push(model);
    store.privacyBudgets.push({ id: randomUUID(), ...createBudget(model.id, 4.0, 1e-5), updatedAt: new Date() });
    return c.json(model, 201);
  });

  // Project-owned models follow the same shared project check as the financial-tool routes.
  const modelAllowed = (c: Context<AppEnv>, modelId: string, permission: FinancialPermission) => {
    const store = c.get("store"), principal = c.get("principal");
    return !principal || financialProjectAllowed(store, principal, financialProjectOf(store, { modelId }), permission);
  };
  app.get("/v1/models", (c) => c.json({ items: c.get("store").models.filter(model => modelAllowed(c, model.id, "models:read")) }));

  app.post("/v1/models/:modelId/scenarios", async (c) => {
    const store = c.get("store");
    const modelId = c.req.param("modelId");
    if (!store.models.some(m => m.id === modelId) || !modelAllowed(c, modelId, "models:write")) return c.json({ error: "not_found" }, 404);
    const parsed = ScenarioCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", details: parsed.error.flatten() }, 400);
    const body = parsed.data;
    const rawKey = c.req.header("Idempotency-Key");
    const key = rawKey === undefined ? null : IdempotencyKey.safeParse(rawKey).data;
    if (key === undefined) return c.json({ error: "invalid_idempotency_key" }, 400);
    const createdBy = c.get("principal")?.userId ?? null, inputHash = creationHash({ ...body, modelId });
    if (key !== null) {
      const prior = store.scenarios.find(s => s.modelId === modelId && (s.createdBy ?? null) === createdBy && s.idempotencyKey === key);
      if (prior) return prior.inputHash === inputHash ? c.json(prior, 200) : c.json({ error: "idempotency_conflict" }, 409);
    }
    const scenario = {
      id: randomUUID(),
      modelId,
      name: body.name,
      description: body.description ?? null,
      createdAt: new Date(),
      ...(key === null ? {} : { idempotencyKey: key, inputHash, createdBy }),
    };
    store.scenarios.push(scenario);
    return c.json(scenario, 201);
  });

  // --- Calculations (Track A) ---
  app.post("/v1/models/:modelId/calculations", async (c) => {
    if (!demo || repository.kind !== "memory") return c.json({ error: "exact_cash_context_required" }, 409);
    const store = c.get("store");
    const modelId = c.req.param("modelId");
    const raw = await c.req.json().catch(() => null);
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return c.json({ error: "validation_failed" }, 400);
    const parsed = CalculationRequestSchema.safeParse({ ...raw, modelId });
    if (!parsed.success) {
      return c.json({ error: "validation_failed", details: parsed.error.flatten() }, 400);
    }
    if (!store.models.some(m => m.id === modelId)) return c.json({ error: "not_found" }, 404);
    if (!store.scenarios.some(s => s.id === parsed.data.scenarioId && s.modelId === modelId)) return c.json({ error: "not_found" }, 404);
    const warnings = validateModelAssumptions(parsed.data);
    let result;
    try {
      result = runRunwayCalculation(parsed.data);
    } catch (error) {
      if (!(error instanceof CalculationInputError)) throw error;
      return c.json({ error: "calculation_input_invalid", code: error.code, key: error.key }, 400);
    }
    result.warnings = [...warnings, ...result.warnings];
    store.calculations.push({
      id: result.calculationId,
      modelId: result.modelId,
      scenarioId: result.scenarioId,
      version: result.version,
      engine: result.engine,
      metrics: result.metrics,
      runway: result.runway,
      series: result.series ?? null,
      warnings: result.warnings,
      artifactUri: null,
      createdAt: new Date(result.createdAt),
    });
    return c.json(result, 201);
  });

  app.get("/v1/calculations/:calculationId", (c) => {
    const store = c.get("store");
    const hit = store.calculations.find((x) => x.id === c.req.param("calculationId"));
    if (!hit || !modelAllowed(c, hit.modelId, "models:read")) return c.json({ error: "not_found" }, 404);
    return c.json(hit);
  });

  app.post("/v1/models/:modelId/validations", async (c) => {
    if (!demo) return c.json({ error: "exact_cash_context_required" }, 409);
    const store = c.get("store");
    const modelId = c.req.param("modelId");
    if (!store.models.some(m => m.id === modelId)) return c.json({ error: "not_found" }, 404);
    const raw = await c.req.json().catch(() => null);
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return c.json({ error: "validation_failed" }, 400);
    const parsed = CalculationRequestSchema.safeParse({ ...raw, modelId });
    if (!parsed.success) {
      return c.json({ error: "validation_failed", details: parsed.error.flatten() }, 400);
    }
    return c.json({ warnings: validateModelAssumptions(parsed.data) });
  });

  // --- AI tools ---
  app.use("/v1/ai/*", bodyLimit({maxSize:256*1024,onError:(c)=>c.json({error:"tool_payload_too_large"},413)}));
  registerBillingRoutes(app,repository,tenantId,billing);
  registerGroundedRoutes(app,repository,tenantId,grounded);
  registerGovernanceRoutes(app,repository,tenantId,governance);
  registerCashRoutes(app, repository, tenantId, cash);
  registerReportRoutes(app, repository, tenantId, cash);
  registerControlRoutes(app, repository, tenantId);
  registerFundingRoutes(app, repository, tenantId);
  registerQuestionRoutes(app, repository, tenantId, cash);
  registerDatasetUploadRoutes(app, repository, tenantId);
  registerCashDataRoutes(app, repository, tenantId);
  registerDatasetSetupRoutes(app, repository, tenantId);
  registerAuditExportRoutes(app, repository, tenantId);
  registerProjectModelRoutes(app, repository, cash, bundles, valuations);
  registerScenarioComparisonRoutes(app, repository, valuations);
  registerModelVersionRoutes(app, repository, valuations);
  registerModelUseRoutes(app, repository);
  registerBacktestRoutes(app, repository, backtests);
  // Before the generic project evidence route, which would otherwise match this path.
  registerJobObservationRoutes(app, repository);
  registerJobRoutes(app, repository);
  registerSpendRoutes(app, repository, spending);
  // Before the project evidence routes: their GET pattern would also match a review id.
  registerEvidenceReviewRoutes(app, repository, bundles?.readProtocol);
  registerProjectEvidenceRoutes(app, repository, { readProtocol: bundles?.readProtocol, readRegisterRow: bundles?.readRegisterRow });
  registerProjectNameRoutes(app);
  registerProjectRoutes(app);
  registerProjectGrantRoutes(app);
  registerAccessElevationRoutes(app);
  registerAccessChangeRoutes(app);
  registerAccessReviewRoutes(app);
  registerMemberRoutes(app);
  registerPersonalRoutes(app, { repository, tenantId, security, demo });
  registerToolRoutes(app, demo, tenantId);

  // --- Federated learning control plane ---
  app.post("/v1/federation/rounds", async (c) => {
    const store = c.get("store");
    const raw=await c.req.json().catch(()=>null);
    if (demo && (!raw || typeof raw !== "object" || Array.isArray(raw))) return c.json({error:"invalid_round_configuration"},400);
    const parsedRound=demo?null:RoundCreateSchema.safeParse(raw);
    if(!demo && !parsedRound?.success) return c.json({error:"invalid_round_configuration"},400);
    const body = (parsedRound?.success?parsedRound.data:raw) as {
      modelId: string;
      modelVersionHash: string;
      minCohortSize?: number;
      epsilonPerRound?: number;
      approvedParticipantIds?: string[];
    };
    if (!/^[a-f0-9]{64}$/.test(body.modelVersionHash ?? "")) {
      return c.json({ error: "invalid_model_version_hash" }, 400);
    }
    // A round, its roster and its privacy reservation belong to the model's project (#63).
    if (!store.models.some(m => m.id === body.modelId) || !modelAllowed(c, body.modelId, "models:write")) return c.json({ error: "not_found" }, 404);
    const budget = store.privacyBudgets.find(b => b.modelId === body.modelId);
    if (!budget) return c.json({ error: "budget_missing" }, 409);
    const eps = body.epsilonPerRound ?? 0.5;
    if (!Number.isFinite(eps) || eps <= 0 || !Number.isInteger(body.minCohortSize ?? 3) || (body.minCohortSize ?? 3) < 1) {
      return c.json({ error: "invalid_round_parameters" }, 400);
    }
    const reserved = store.budgetReservations.filter(r => r.modelId === body.modelId && r.status === "reserved").reduce((sum, r) => sum + r.epsilon, 0);
    if (!canSpend(budget, eps + reserved)) {
      return c.json({ error: "privacy_budget_exhausted", budget }, 403);
    }
    const round = {
      id: randomUUID(),
      modelId: body.modelId,
      modelVersionHash: body.modelVersionHash,
      status: "enrolling",
      protocolVersion: "gefi-fl-v0.1",
      minCohortSize: body.minCohortSize ?? 3,
      privacy: {
        clipNorm: 1.0,
        noiseMultiplier: 1.1,
        samplingRate: 1.0,
        roundNumber: store.trainingRounds.filter((r) => r.modelId === body.modelId).length,
        delta: budget.delta,
        epsilonSpent: budget.epsilonSpent,
        epsilonTotal: budget.epsilonTotal,
        accountantVersion: budget.accountantVersion,
      },
      createdAt: new Date(),
      completedAt: null,
    };
    let frozen: ReturnType<typeof freezePolicy> | undefined;
    if (!demo) {
      const approved=z.array(z.string().uuid()).min(3).max(100).safeParse(body.approvedParticipantIds);
      if (!approved.success || (body.minCohortSize !== undefined && body.minCohortSize !== approved.data.length)) return c.json({error:"invalid_approved_roster"},400);
      frozen=freezePolicy(store, tenantId!, round.modelId, round.id, round.modelVersionHash, approved.data, eps);
      round.minCohortSize=approved.data.length;
      for(const member of frozen.members) store.roundRoster.push({id:randomUUID(),roundId:round.id,participantId:member.participantId,publicKey:member.publicKey,policyHash:frozen.policyHash,createdAt:new Date()});
    }
    store.trainingRounds.push(round);
    if (!store.modelVersions.some(v => v.modelId === body.modelId && v.contentHash === body.modelVersionHash)) {
      store.modelVersions.push({ id: randomUUID(), modelId: body.modelId,
        version: Math.max(0, ...store.modelVersions.filter(v => v.modelId === body.modelId).map(v => v.version)) + 1,
        contentHash: body.modelVersionHash, artifactUri: null, createdAt: new Date() });
    }
    store.roundManifests.push({ id: randomUUID(), roundId: round.id,
      manifest: { modelId: round.modelId, modelVersionHash: round.modelVersionHash,
        minCohortSize: round.minCohortSize, protocolVersion: round.protocolVersion,
        epsilonPerRound: eps, privacy: round.privacy, ...(frozen?{policy:frozen.policy,policyHash:frozen.policyHash}:{}) }, createdAt: new Date() });
    store.budgetReservations.push({ id: randomUUID(), modelId: body.modelId,
      roundId: round.id, epsilon: eps, status: "reserved", createdAt: new Date() });
    return c.json({ ...round, ...(frozen?{policyHash:frozen.policyHash,approvedParticipantIds:frozen.members.map(m=>m.participantId)}:{}),
      accounting: LEGACY_ACCOUNTING, privacyClaim: CURRENT_PRIVACY_CLAIM }, 201);
  });

  app.get("/v1/federation/rounds/:roundId", (c) => {
    const store = c.get("store");
    const round = store.trainingRounds.find((r) => r.id === c.req.param("roundId"));
    if (!round || !modelAllowed(c, round.modelId, "models:read")) return c.json({ error: "not_found" }, 404);
    const updates = store.clientUpdates.filter((u) => u.roundId === round.id);
    const proofs = store.proofArtifacts.filter((p) => p.roundId === round.id);
    const operation=store.roundOperations.find(o=>o.roundId===round.id);
    return c.json({ round, updates: updates.map(u => ({ ...u, assurance: CONTRIBUTION_ASSURANCE })), proofs, accounting: LEGACY_ACCOUNTING, ...(operation?{acceptance:{operationId:operation.id,stage:operation.stage,revision:operation.revision,failure:operation.failure},history:store.roundEvents.filter(e=>e.operationId===operation.id)}:{}), privacyClaim: CURRENT_PRIVACY_CLAIM });
  });

  app.post("/v1/federation/rounds/:roundId/updates", async (c) => {
    const store = c.get("store");
    const roundId = c.req.param("roundId");
    const round = store.trainingRounds.find((r) => r.id === roundId);
    if (demo && !round) return c.json({ error: "not_found" }, 404);
    let body = await c.req.json<{
      participantId: string;
      updateCommitment: string;
      datasetSnapshotCommitment: string;
      maskedUpdateUri?: string;
      signature: string;
      dpApplied: boolean;
    }>().catch(()=>null);
    if(!body || typeof body!=="object" || Array.isArray(body)) return c.json({error:"invalid_contribution"},400);

    let contextDigest: string | undefined;
    let payloadDigest: string | undefined;
    if (!demo) {
      const checked=checkContribution(store,tenantId!,roundId,c.req.header("authorization"),body);
      contextDigest=signedContextDigest(checked.input); payloadDigest=checked.input.contributionDigest;
      if(checked.existing) {
        if(checked.existing.signedContextDigest===contextDigest && checked.existing.signature===checked.input.signature) return c.json({...checked.existing,assurance:CONTRIBUTION_ASSURANCE},200);
        return c.json({error:"contribution_conflict"},409);
      }
      body=checked.input;
    }
    if (!round) return c.json({ error: "invalid_contribution" }, 403);
    if (round.status !== "enrolling") return c.json({ error: "round_closed" }, 409);
    if (store.clientUpdates.some(u => u.roundId === roundId && u.participantId === body.participantId)) return c.json({ error: "duplicate_contribution" }, 409);
    if (tenantId && !store.participants.some(p => (p as { id: string }).id === body.participantId)) return c.json({ error: "participant_not_enrolled" }, 403);
    // Invariant: never accept unmasked gradient payloads
    const rawBody = body as Record<string, unknown>;
    if ("gradients" in rawBody || "unmaskedUpdate" in rawBody) {
      return c.json({ error: "raw_update_forbidden" }, 400);
    }

    const update = {
      id: randomUUID(),
      roundId,
      participantId: body.participantId,
      maskedUpdateUri: body.maskedUpdateUri ?? null,
      updateCommitment: body.updateCommitment,
      datasetSnapshotCommitment: body.datasetSnapshotCommitment,
      clipped: true as const,
      dpApplied: body.dpApplied,
      signature: body.signature,
      ...(contextDigest?{signedContextDigest:contextDigest,contributionDigest:payloadDigest}:{}),
      createdAt: new Date(),
    };
    store.clientUpdates.push(update);
    if(!demo) appendAuditEvent(store,{organizationId:tenantId,actorId:body.participantId,kind:"federation.contribution.accepted",subjectType:"client_update",subjectId:update.id,payload:{roundId,signedContextDigest:contextDigest!,contributionDigest:payloadDigest!}});
    store.updateCommitments.push({ id: randomUUID(), roundId, participantId: update.participantId,
      modelVersionHash: round.modelVersionHash, updateCommitment: update.updateCommitment,
      datasetSnapshotCommitment: update.datasetSnapshotCommitment,
      protocolVersion: round.protocolVersion, createdAt: new Date() });
    return c.json({ ...update, assurance: CONTRIBUTION_ASSURANCE }, 201);
  });

  app.post("/v1/federation/rounds/:roundId/aggregate", async c=>{
    try{
      const result=await acceptanceCoordinator(repository,tenantId,demo,c.get('principal'),{
        ...acceptance,
        allowSimulation: verificationPolicy.allowSimulation,
      }).accept(c.req.param('roundId'),c.req.header('Idempotency-Key'));
      return c.json(result.body,result.status);
    }catch(error){if(error instanceof AccessError)return c.json({error:error.message},error.status);throw error;}
  });

  app.post("/v1/federation/rounds/:roundId/proofs/verify", async (c) => {
    const store = c.get("store");
    const roundId = c.req.param("roundId");
    const parsed = ClientVerifyRequestSchema.omit({ schemaVersion: true }).extend({
      kind: z.enum(["client_update", "aggregation"]),
    }).strict().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ schemaVersion: CONTRACT_VERSION, error: { code: "invalid_payload", message: "invalid proof verification request" } }, 422);
    const body = parsed.data;
    const round = store.trainingRounds.find((r) => r.id === roundId);
    if (!round || !modelAllowed(c, round.modelId, "models:write")) return c.json({ error: "not_found" }, 404);
    if (body.kind === "client_update") {
      const result = await verifyClientUpdateProof({
        publicInputsHash: body.publicInputsHash,
        proofUri: body.proofUri,
      }, verificationPolicy);
      if (!demo && result.detail.startsWith("verifier_")) return c.json({schemaVersion:CONTRACT_VERSION,error:{code:"verification_failed",message:"Approved verifier statement and key context unavailable"}},503);
      return c.json(result);
    }
    const cohortSize = store.clientUpdates.filter((u) => u.roundId === roundId).length;
    if (cohortSize < round.minCohortSize || cohortSize === 0) return c.json({ error: "cohort_too_small" }, 409);
    const result = await verifyAggregationProof({
      roundId,
      aggregateCommitment: body.publicInputsHash,
      cohortSize,
      minCohortSize: round.minCohortSize,
      modelVersionHash: round.modelVersionHash,
      proofUri: body.proofUri,
    }, verificationPolicy);
    if (!demo && result.detail.startsWith("verifier_")) return c.json({schemaVersion:CONTRACT_VERSION,error:{code:"verification_failed",message:"Approved verifier statement and key context unavailable"}},503);
    return c.json(result);
  });

  app.get("/v1/models/:modelId/privacy-budget", (c) => {
    const store = c.get("store");
    const budget = store.privacyBudgets.find(b => b.modelId === c.req.param("modelId"));
    if (!budget || !modelAllowed(c, budget.modelId, "models:read")) return c.json({ error: "not_found" }, 404);
    return c.json({ ...budget, epsilonReserved: store.budgetReservations.filter(r => r.modelId === budget.modelId && r.status === "reserved").reduce((sum, r) => sum + r.epsilon, 0),
      accounting: LEGACY_ACCOUNTING, privacyClaim: CURRENT_PRIVACY_CLAIM });
  });

  // Read only: the operator sets the allowance and the credits (token-allowance-cli.ts), so nobody raises their own.
  app.get("/v1/usage/tokens", (c) => {
    c.header("Cache-Control", "private, no-store");
    const month = c.req.query("month") ?? new Date().toISOString().slice(0, 7);
    if (!tenantId || !c.get("principal")) return c.json({ error: "not_found" }, 404);
    if (!/^2[0-9]{3}-(0[1-9]|1[0-2])$/.test(month)) return c.json({ error: "invalid_month" }, 422);
    return c.json(tokenReport(c.get("store"), tenantId, month));
  });

  app.get("/v1/audit", (c) => {
    // Each event's subject is checked against the caller's current read scope before the limit applies.
    const items = visibleAuditEvents(c.get("store"), c.get("principal"));
    return c.json({ items }, 200, { "Cache-Control": "private, no-store" });
  });

  return app;
}

export default createApp;
