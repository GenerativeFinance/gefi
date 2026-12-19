/**
 * gefi-api — public REST surface + jurisdiction router.
 *
 * Three deployment shapes, each with distinct behaviour:
 *
 *   1. **Public edge** — `api.gefi.io`, deployed via `--env prod`. Picks
 *      a region from the explicit region selector or `cf.country`.
 *      Mints a short-lived HS256 internal JWT for cross-region
 *      forwarding. Credentialed traffic fails closed when the chosen
 *      region cannot be reached.
 *
 *   2. **Regional sibling** — `eu.api.gefi.io` / `us.api.gefi.io`,
 *      deployed via `--env eu` / `--env us`. These are reachable
 *      *publicly* (the routes are public so the edge can `fetch` them
 *      via Service binding without needing a private network hop), but:
 *        - every non-`/health` request MUST present a valid edge-signed
 *          JWT bound to this region — direct browser/CLI calls 401.
 *        - if the verified member's jurisdiction doesn't match
 *          `WORKER_REGION`, return 403. (Cross-region rejection.)
 *
 *   3. **Dev / staging** — handled like the edge but with no regional
 *      bindings, so requests stay local. Useful for `wrangler dev`.
 *
 * The regional sibling verifies credentials after the edge gate and
 * rejects mismatched membership jurisdictions before running a handler.
 */

import { applyHeaders } from "@gefi/shared-headers";
import { pickRegion, signInternalJwt, verifyInternalJwt } from "@gefi/shared-router";
import type { ApiEnv, Region } from "@gefi/shared-types";
import { enforceCrossRegion, tryAuthenticate } from "./middleware/auth.js";
import { healthHandler } from "./handlers/health.js";
import { READINESS_PATH, readinessHandler } from "./handlers/readiness.js";
import { formsPreflightHandler, formsSubmitHandler } from "./handlers/forms.js";
import { meHandler } from "./handlers/auth/me.js";
import { onboardHandler } from "./handlers/auth/onboard.js";
import {
  createApiKeyHandler,
  listApiKeysHandler,
  revokeApiKeyHandler,
} from "./handlers/auth/api-keys.js";
import { kycStartHandler } from "./handlers/kyc/start.js";
import { kycStatusHandler } from "./handlers/kyc/status.js";
import { kycWebhookHandler } from "./handlers/kyc/webhook.js";
import { dsarHandler } from "./handlers/legal/dsar.js";
import { subpoenaHandler } from "./handlers/legal/subpoena.js";
import { residencyHandler as complianceResidencyHandler } from "./handlers/compliance/residency.js";
import {
  approveModelHandler,
  createModelHandler,
  getModelHandler,
  listModelsHandler,
  publishVersionHandler,
  searchModelsHandler,
  seedReferenceModelsHandler,
  updateMetadataHandler,
} from "./handlers/marketplace/models.js";
import {
  paperTradeHandler,
  replayRunHandler,
  getRunEvidenceHandler,
  runModelHandler,
} from "./handlers/marketplace/runs.js";
import {
  billingPortalHandler,
  connectOnboardingHandler,
  createSubscriptionHandler,
  listEntitlementsHandler,
  stripeWebhookHandler,
} from "./handlers/billing/subscriptions.js";
import {
  aggregateRoundHandler,
  createRoundHandler,
  getRoundHandler,
  inviteParticipantHandler,
  submitUpdateHandler,
} from "./handlers/federation/rounds.js";
import {
  createFeatureDefinitionHandler,
  lookupFeatureHandler,
} from "./handlers/federation/features.js";
import {
  addKycWhitelistHandler,
  distributeRewardsHandler,
  listContributionsHandler,
} from "./handlers/federation/rewards.js";
import { Router, type RouteContext } from "./router.js";

const REGIONAL_HOST_RE = /^https:\/\/(eu|us)\.api\./;

function isRegionalSibling(env: ApiEnv): boolean {
  return REGIONAL_HOST_RE.test(env.API_PUBLIC_URL);
}

function isOpenPath(pathname: string): boolean {
  // Paths that bypass the edge-JWT check on regional siblings:
  // monitoring + the KYC provider webhook (provider can't carry an
  // edge JWT — it's authenticated by the provider's HMAC signature).
  return (
    pathname === "/health" ||
    pathname === "/_health" ||
    pathname.startsWith("/v1/kyc/webhook") ||
    pathname === "/v1/billing/webhook"
  );
}

const router = new Router()
  .get("/health", healthHandler)
  .get("/_health", healthHandler)
  .get("/", ({ env, region }) =>
    Response.json({
      service: "gefi-api",
      environment: env.ENVIRONMENT,
      region,
      docs: "https://docs.gefi.io",
    }),
  )
  .post("/v1/forms/:kind", formsSubmitHandler)
  .add("OPTIONS", "/v1/forms/:kind", formsPreflightHandler)
  // Auth surface
  .get("/v1/auth/me", meHandler)
  .post("/v1/auth/onboard", onboardHandler)
  .post("/v1/api-keys", createApiKeyHandler)
  .get("/v1/api-keys", listApiKeysHandler)
  .delete("/v1/api-keys/:id", revokeApiKeyHandler)
  // KYC
  .post("/v1/kyc/start", kycStartHandler)
  .get("/v1/kyc/status", kycStatusHandler)
  .post("/v1/kyc/webhook/:provider", kycWebhookHandler)
  .post("/v1/kyc/webhook", kycWebhookHandler)
  // Legal events that fan out to the compliance Worker
  .post("/v1/legal/dsar", dsarHandler)
  .post("/v1/legal/subpoena", subpoenaHandler)
  // Customer-facing data residency
  .get("/v1/compliance/residency", complianceResidencyHandler)
  // Marketplace — model registry
  .post("/v1/models", createModelHandler)
  .get("/v1/models", listModelsHandler)
  .get("/v1/models/search", searchModelsHandler)
  .get("/v1/models/:id", getModelHandler)
  .put("/v1/models/:id/metadata", updateMetadataHandler)
  .post("/v1/models/:id/versions", publishVersionHandler)
  .post("/v1/models/:id/approve", approveModelHandler)
  // Platform-admin: idempotent reference-model bootstrap. Required so
  // the flagship `sentiment-from-filings` + `portfolio-optimiser`
  // models are runnable through the live REST surface, not just
  // discoverable as package exports.
  .post("/v1/admin/reference-models/seed", seedReferenceModelsHandler)
  // Marketplace — gateway
  .post("/v1/models/:id/run", runModelHandler)
  .get("/v1/runs/:runId", getRunEvidenceHandler)
  .post("/v1/runs/:runId/replay", replayRunHandler)
  .post("/v1/models/:id/paper-trade", paperTradeHandler)
  // Billing
  .post("/v1/billing/subscriptions", createSubscriptionHandler)
  .get("/v1/billing/portal", billingPortalHandler)
  .post("/v1/billing/connect/onboarding", connectOnboardingHandler)
  .get("/v1/entitlements", listEntitlementsHandler)
  .post("/v1/billing/webhook", stripeWebhookHandler)
  // Federation — round lifecycle
  .post("/v1/federation/rounds", createRoundHandler)
  .get("/v1/federation/rounds/:id", getRoundHandler)
  .post("/v1/federation/rounds/:id/invite", inviteParticipantHandler)
  .post("/v1/federation/rounds/:id/updates", submitUpdateHandler)
  .post("/v1/federation/rounds/:id/aggregate", aggregateRoundHandler)
  // Federation — features
  .post("/v1/features/lookup", lookupFeatureHandler)
  .post("/v1/features/definitions", createFeatureDefinitionHandler)
  // Federation — rewards + KYC
  .post("/v1/federation/rewards/distribute", distributeRewardsHandler)
  .get("/v1/federation/contributions/:tenant_id", listContributionsHandler)
  .post("/v1/federation/kyc-whitelist", addKycWhitelistHandler);

async function forwardToRegion(
  request: Request,
  env: ApiEnv,
  targetRegion: Region,
): Promise<Response | null> {
  const binding = targetRegion === "eu" ? env.REGIONAL_EU : env.REGIONAL_US;
  if (!binding) return null;
  if (!env.INTERNAL_SIGNING_KEY) {
    console.error("[gefi-api] missing INTERNAL_SIGNING_KEY — cannot forward");
    return null;
  }
  const token = await signInternalJwt(targetRegion, env.INTERNAL_SIGNING_KEY);
  const forwarded = new Request(request, { headers: new Headers(request.headers) });
  forwarded.headers.set("X-Gefi-Edge-JWT", token);
  forwarded.headers.set("X-Gefi-Edge-Region", targetRegion);
  return binding.fetch(forwarded);
}

async function requireEdgeJwt(request: Request, env: ApiEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!isRegionalSibling(env)) return null;
  if (isOpenPath(url.pathname)) return null;

  const token = request.headers.get("X-Gefi-Edge-JWT");
  if (!token) {
    return Response.json({ ok: false, error: "edge_jwt_required" }, { status: 401 });
  }
  if (!env.INTERNAL_SIGNING_KEY) {
    console.error("[gefi-api] regional sibling missing INTERNAL_SIGNING_KEY");
    return Response.json({ ok: false, error: "regional_misconfigured" }, { status: 500 });
  }
  try {
    await verifyInternalJwt(token, env.INTERNAL_SIGNING_KEY, env.WORKER_REGION);
    return null;
  } catch (err) {
    console.warn("[gefi-api] edge JWT verification failed", err);
    return Response.json({ ok: false, error: "edge_jwt_invalid" }, { status: 401 });
  }
}

function regionUnavailable(env: ApiEnv): Response {
  return applyHeaders(Response.json({ ok: false, error: "region_unavailable" }, {
    status: 503, headers: { "Cache-Control": "no-store" },
  }), "api", env);
}

export default {
  async fetch(request: Request, env: ApiEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const country = (request.cf?.country as string | undefined) ?? null;
    const regional = isRegionalSibling(env);
    const region = regional ? env.WORKER_REGION : pickRegion(country, env.WORKER_REGION, url.searchParams.get("region"));

    // Private readiness (#1219) answers only its own credential, before the
    // edge gate and region forwarding, so each Worker reports on itself.
    if (url.pathname === READINESS_PATH) {
      return applyHeaders(await readinessHandler(request, env), "api", env);
    }

    // Regional siblings: gate on edge-JWT before doing anything else.
    const gate = await requireEdgeJwt(request, env);
    if (gate) return applyHeaders(gate, "api", env);

    if (!regional && region !== env.WORKER_REGION) {
      let forwarded: Response | null;
      try {
        forwarded = await forwardToRegion(request, env, region);
      } catch {
        return regionUnavailable(env);
      }
      if (forwarded) {
        return applyHeaders(forwarded, "api", env, {
          extra: {
            "X-Gefi-Region": region,
            "X-Gefi-Environment": env.ENVIRONMENT,
            "X-Gefi-Forwarded": "true",
          },
        });
      }
      if (env.ENVIRONMENT === "prod" && request.headers.has("Authorization")) {
        return regionUnavailable(env);
      }
    }

    // Verify credentials (if present). Skip for the KYC webhook, which is
    // authenticated by the provider's HMAC signature.
    let auth: RouteContext["auth"] = null;
    if (!url.pathname.startsWith("/v1/kyc/webhook")) {
      const result = await tryAuthenticate(request, env);
      if (result.response) return applyHeaders(result.response, "api", env);
      auth = result.auth ?? null;
    }

    // Cross-region rejection runs before any handler — applies on
    // regional siblings only.
    const crossRegion = enforceCrossRegion({ env, auth });
    if (crossRegion) return applyHeaders(crossRegion, "api", env);

    const match = router.match(request.method, url);
    if (!match) {
      return applyHeaders(
        Response.json({ ok: false, error: "not_found", path: url.pathname }, { status: 404 }),
        "api",
        env,
      );
    }
    const [handler, params] = match;
    const rc: RouteContext = { request, env, ctx, region, country, params, auth };
    try {
      const response = await handler(rc);
      return applyHeaders(response, "api", env, {
        extra: {
          "X-Gefi-Region": region,
          "X-Gefi-Environment": env.ENVIRONMENT,
        },
      });
    } catch (err) {
      console.error("[gefi-api] handler threw", err);
      return applyHeaders(
        Response.json({ ok: false, error: "internal_error" }, { status: 500 }),
        "api",
        env,
      );
    }
  },
} satisfies ExportedHandler<ApiEnv>;
