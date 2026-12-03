import { bodyLimit } from "hono/body-limit";
import { checkContribution, signedContextDigest, freezePolicy, RoundCreateSchema } from "./contributions.js";
import { AccessError, verifiedSubject, currentPrincipal, authorizeRoute, type ApiSecurity, type Principal } from "./authorization.js";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { randomUUID, createHash } from "node:crypto";
import { CalculationRequestSchema, PUBLIC_PRIVACY_CLAIM, ClientVerifyRequestSchema, CONTRACT_VERSION } from "@gefi/schemas";
import { z } from "zod";
import { runRunwayCalculation, validateModelAssumptions } from "@gefi/calc";
import { invokeTool, ToolNameSchema } from "@gefi/ai-tools";
import { memoryRepository, type Repository, type MemoryStore } from "@gefi/db";
import {
  canSpend,
  spendEpsilon,
  createBudget,
} from "./privacy-budget.js";
import { verifyClientUpdateProof, verifyAggregationProof } from "./zk-verify-client.js";
import type { Readiness } from "./readiness.js";

class RequestRollback extends Error {}

export type AppEnv = {
  Variables: {
    store: MemoryStore;
    tenantId: string | null;
    principal: Principal | null;
  };
};

export function createApp(source: Repository | MemoryStore, tenantId: string | null = null, security?: ApiSecurity, checkReadiness?: () => Promise<Readiness>) {
  const repository = "transaction" in source ? source : memoryRepository(source);
  tenantId = tenantId?.toLowerCase() ?? null;
  if (repository.kind === "postgres" && !tenantId) throw new Error("tenant_required");
  const demo = security?.mode === "demo" || (!security && repository.kind === "memory");
  if (demo && process.env.NODE_ENV === "production" && (process.env.GEFI_MODE !== "demo" || repository.kind !== "memory")) {
    throw new Error("demo_mode_forbidden_in_production");
  }
  const verificationPolicy = { allowSimulation: demo && (security?.mode === "demo" || process.env.GEFI_MODE === "demo") };
  const app = new Hono<AppEnv>();

  app.use("*", cors({ origin: ["http://localhost:3000", "https://gefi.io", "https://app.gefi.io"] }));
  app.use("/v1/federation/*",bodyLimit({maxSize:16*1024,onError:c=>c.json({error:"federation_payload_too_large"},413)}));
  app.use("/v1/*", async (c, next) => {
    try {
      let subject: string | null = null;
      const participantRequest = !demo && c.req.method === "POST" && /^\/v1\/federation\/rounds\/[^/]+\/updates$/.test(c.req.path) && (c.req.header("authorization") ?? "").startsWith("Participant ");
      if (!demo && !participantRequest) {
        if (!security || security.mode !== "authenticated") throw new AccessError(503,"identity_verifier_required");
        subject = await verifiedSubject(c.req.raw, security);
      }
      await repository.transaction(tenantId, async (store) => {
        const principal = subject && tenantId ? currentPrincipal(store, subject, tenantId) : null;
        if (!demo && !principal && !participantRequest) throw new AccessError(403,"membership_required");
        if (principal) authorizeRoute(principal, c.req.method, c.req.path);
        c.set("principal", principal);
        c.set("store", store);
        c.set("tenantId", tenantId);
        await next();
        // Hono converts thrown handler errors to responses. Propagate them to roll back.
        if (c.error) throw c.error;
        if (c.res.status >= 400) throw new RequestRollback();
      });
    } catch (error) {
      if (error instanceof RequestRollback) return;
      if (error instanceof AccessError) { c.res = c.json({ error: error.message }, error.status); return; }
      const code = (error as { code?: string }).code;
      if (code === "23505") { c.res = c.json({ error: "conflict" }, 409); return; }
      if (code === "23503" || code === "23514") { c.res = c.json({ error: "ownership_or_constraint_violation" }, 409); return; }
      throw error;
    }
  });

  app.get("/live", (c) => c.json({ ok: true, service: "gefi-api" }));
  app.get("/health", async (c) => {
    if (!checkReadiness) return c.json({ ok: true, service: "gefi-api", privacyClaim: PUBLIC_PRIVACY_CLAIM });
    const result = await checkReadiness();
    return c.json({ ...result, privacyClaim: PUBLIC_PRIVACY_CLAIM }, result.ok ? 200 : 503);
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
    store.auditEvents.push({
      id: randomUUID(),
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
    const body = await c.req.json<{ organizationId: string; name: string }>();
    if (!store.organizations.some(o => o.id === body.organizationId)) return c.json({ error: "not_found" }, 404);
    const model = {
      id: randomUUID(),
      organizationId: body.organizationId,
      name: body.name,
      version: 1,
      status: "draft",
      contentHash: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    store.models.push(model);
    store.privacyBudgets.push({ id: randomUUID(), ...createBudget(model.id, 4.0, 1e-5), updatedAt: new Date() });
    return c.json(model, 201);
  });

  app.get("/v1/models", (c) => c.json({ items: c.get("store").models }));

  app.post("/v1/models/:modelId/scenarios", async (c) => {
    const store = c.get("store");
    const modelId = c.req.param("modelId");
    if (!store.models.some(m => m.id === modelId)) return c.json({ error: "not_found" }, 404);
    const body = await c.req.json<{ name: string; description?: string }>();
    const scenario = {
      id: randomUUID(),
      modelId,
      name: body.name,
      description: body.description ?? null,
      createdAt: new Date(),
    };
    store.scenarios.push(scenario);
    return c.json(scenario, 201);
  });

  // --- Calculations (Track A) ---
  app.post("/v1/models/:modelId/calculations", async (c) => {
    const store = c.get("store");
    const modelId = c.req.param("modelId");
    const raw = await c.req.json();
    const parsed = CalculationRequestSchema.safeParse({ ...raw, modelId });
    if (!parsed.success) {
      return c.json({ error: "validation_failed", details: parsed.error.flatten() }, 400);
    }
    if (!store.models.some(m => m.id === modelId)) return c.json({ error: "not_found" }, 404);
    if (!store.scenarios.some(s => s.id === parsed.data.scenarioId && s.modelId === modelId)) return c.json({ error: "not_found" }, 404);
    const warnings = validateModelAssumptions(parsed.data);
    const result = runRunwayCalculation(parsed.data);
    result.warnings = [...warnings, ...result.warnings];
    store.calculations.push({
      id: result.calculationId,
      modelId: result.modelId,
      scenarioId: result.scenarioId,
      version: result.version,
      engine: result.engine,
      metrics: result.metrics,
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
    if (!hit) return c.json({ error: "not_found" }, 404);
    return c.json(hit);
  });

  app.post("/v1/models/:modelId/validations", async (c) => {
    const store = c.get("store");
    const modelId = c.req.param("modelId");
    if (!store.models.some(m => m.id === modelId)) return c.json({ error: "not_found" }, 404);
    const raw = await c.req.json();
    const parsed = CalculationRequestSchema.safeParse({ ...raw, modelId });
    if (!parsed.success) {
      return c.json({ error: "validation_failed", details: parsed.error.flatten() }, 400);
    }
    return c.json({ warnings: validateModelAssumptions(parsed.data) });
  });

  // --- AI tools ---
  app.post("/v1/ai/tools/:tool", async (c) => {
    const store = c.get("store");
    const toolParse = ToolNameSchema.safeParse(c.req.param("tool"));
    if (!toolParse.success) return c.json({ error: "unknown_tool" }, 404);
    const argsParse = z.record(z.string(), z.unknown()).safeParse(await c.req.json().catch(() => null));
    if (!argsParse.success) return c.json({ error: "invalid_tool_arguments" }, 400);
    const args = argsParse.data;
    if (!demo) {
      if (args.organizationId !== undefined && args.organizationId !== tenantId) return c.json({ error: "not_found" }, 404);
      if (typeof args.modelId !== "string" && toolParse.data !== "create_model") return c.json({ error: "model_required" }, 400);
      if (typeof args.modelId === "string" && !store.models.some(m => m.id === args.modelId)) return c.json({ error: "not_found" }, 404);
      if (args.scenarioId !== undefined && !store.scenarios.some(s => s.id === args.scenarioId && s.modelId === args.modelId)) return c.json({ error: "not_found" }, 404);
      if (toolParse.data === "create_model") args.organizationId = tenantId;
    }
    const result = invokeTool(toolParse.data, args);
    store.auditEvents.push({
      id: randomUUID(),
      organizationId: tenantId,
      actorId: "ai-orchestrator",
      kind: `ai.tool.${toolParse.data}`,
      subjectType: "tool_call",
      subjectId: result.audit.toolCallId,
      payload: { ok: result.ok, error: result.error ?? null },
      createdAt: new Date(),
    });
    return c.json(result, result.ok ? 200 : 400);
  });

  // --- Federated learning control plane ---
  app.post("/v1/federation/rounds", async (c) => {
    const store = c.get("store");
    const raw=await c.req.json().catch(()=>null);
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
    if (!store.models.some(m => m.id === body.modelId)) return c.json({ error: "not_found" }, 404);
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
    return c.json({ ...round, ...(frozen?{policyHash:frozen.policyHash,approvedParticipantIds:frozen.members.map(m=>m.participantId)}:{}) }, 201);
  });

  app.get("/v1/federation/rounds/:roundId", (c) => {
    const store = c.get("store");
    const round = store.trainingRounds.find((r) => r.id === c.req.param("roundId"));
    if (!round) return c.json({ error: "not_found" }, 404);
    const updates = store.clientUpdates.filter((u) => u.roundId === round.id);
    const proofs = store.proofArtifacts.filter((p) => p.roundId === round.id);
    return c.json({ round, updates, proofs, privacyClaim: PUBLIC_PRIVACY_CLAIM });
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
        if(checked.existing.signedContextDigest===contextDigest && checked.existing.signature===checked.input.signature) return c.json(checked.existing,200);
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
    if(!demo) store.auditEvents.push({id:randomUUID(),organizationId:tenantId,actorId:body.participantId,kind:"federation.contribution.accepted",subjectType:"client_update",subjectId:update.id,payload:{roundId,signedContextDigest:contextDigest!,contributionDigest:payloadDigest!},createdAt:new Date()});
    store.updateCommitments.push({ id: randomUUID(), roundId, participantId: update.participantId,
      modelVersionHash: round.modelVersionHash, updateCommitment: update.updateCommitment,
      datasetSnapshotCommitment: update.datasetSnapshotCommitment,
      protocolVersion: round.protocolVersion, createdAt: new Date() });
    return c.json(update, 201);
  });

  app.post("/v1/federation/rounds/:roundId/aggregate", async (c) => {
    const store = c.get("store");
    const roundId = c.req.param("roundId");
    const round = store.trainingRounds.find((r) => r.id === roundId);
    if (!round) return c.json({ error: "not_found" }, 404);
    if (round.status !== "enrolling") return c.json({ error: "round_closed" }, 409);
    const updates = store.clientUpdates.filter((u) => u.roundId === roundId);
    if(!demo) {
      const roster=store.roundRoster.filter(r=>r.roundId===roundId);
      if(roster.length!==round.minCohortSize || roster.some(r=>!store.participants.some(p=>p.id===r.participantId&&p.publicKey===r.publicKey&&["active","enrolled"].includes(p.status))) || updates.some(u=>!roster.some(r=>r.participantId===u.participantId))) return c.json({error:"frozen_roster_requires_review"},409);
    }
    if (updates.length < round.minCohortSize) {
      return c.json(
        {
          error: "cohort_too_small",
          cohortSize: updates.length,
          minCohortSize: round.minCohortSize,
        },
        409,
      );
    }

    const budget = store.privacyBudgets.find(b => b.modelId === round.modelId);
    if (!budget) return c.json({ error: "budget_missing" }, 500);
    const reservation = store.budgetReservations.find(r => r.roundId === roundId && r.status === "reserved");
    if (!reservation) return c.json({ error: "reservation_missing" }, 409);
    const eps = reservation.epsilon;
    if (!canSpend(budget, eps)) {
      return c.json({ error: "privacy_budget_exhausted" }, 403);
    }
    const participantSetHash = createHash("sha256")
      .update(updates.map((u) => u.participantId).sort().join("|"))
      .digest("hex");
    const aggregateCommitment = createHash("sha256")
      .update(updates.map((u) => u.updateCommitment).sort().join("|"))
      .digest("hex");

    const aggProof = await verifyAggregationProof({
      roundId,
      aggregateCommitment,
      cohortSize: updates.length,
      minCohortSize: round.minCohortSize,
      modelVersionHash: round.modelVersionHash,
    }, verificationPolicy);
    if (!aggProof.verified) {
      if (aggProof.detail.startsWith("verifier_")) {
        return c.json({ error: "verification_unavailable" }, 503);
      }
      return c.json({ error: "proof_not_verified" }, 422);
    }
    if (round.status !== "enrolling") return c.json({ error: "round_closed" }, 409);
    if (!canSpend(budget, eps)) return c.json({ error: "privacy_budget_exhausted" }, 403);
    spendEpsilon(budget, eps);

    reservation.status = "spent";
    store.aggregationCommitments.push({ id: randomUUID(), roundId,
      modelVersionHash: round.modelVersionHash, participantSetHash, aggregateCommitment,
      cohortSize: updates.length, minCohortSize: round.minCohortSize, createdAt: new Date() });
    const proof = {
      id: randomUUID(),
      roundId,
      kind: "aggregation",
      prover: aggProof.prover,
      proofUri: aggProof.proofUri,
      publicInputsHash: aggregateCommitment,
      verified: aggProof.verified,
      verifiedAt: new Date(),
      createdAt: new Date(),
    };
    store.proofArtifacts.push(proof);

    round.status = "completed";
    round.completedAt = new Date();
    round.privacy = {
      ...round.privacy,
      epsilonSpent: budget.epsilonSpent,
    };

    store.auditEvents.push({
      id: randomUUID(),
      organizationId: store.models.find(m => m.id === round.modelId)!.organizationId,
      actorId: "coordinator",
      kind: "federation.round.aggregated",
      subjectType: "training_round",
      subjectId: roundId,
      payload: {
        cohortSize: updates.length,
        aggregateCommitment,
        participantSetHash,
        epsilonSpent: budget.epsilonSpent,
      },
      createdAt: new Date(),
    });

    return c.json({
      round,
      aggregateCommitment,
      participantSetHash,
      proof,
      privacyClaim: PUBLIC_PRIVACY_CLAIM,
    });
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
    if (!round) return c.json({ error: "not_found" }, 404);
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
    if (!budget) return c.json({ error: "not_found" }, 404);
    return c.json({ ...budget, epsilonReserved: store.budgetReservations.filter(r => r.modelId === budget.modelId && r.status === "reserved").reduce((sum, r) => sum + r.epsilon, 0) });
  });

  app.get("/v1/audit", (c) => c.json({ items: c.get("store").auditEvents.slice(-100) }));

  return app;
}

export default createApp;
