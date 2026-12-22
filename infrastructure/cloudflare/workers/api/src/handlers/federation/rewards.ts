/**
 * Federation rewards + KYC + contributions handlers.
 *
 *   POST /v1/federation/rewards/distribute      (admin) refused until independent reward approval exists
 *   GET  /v1/federation/contributions/:tenant_id (auth) list per-tenant scores
 *   POST /v1/federation/kyc-whitelist            (admin) add to KYC allow-list
 */

import { FederationStore } from "@gefi/federation";
import {
  StubKycRegistry,
  RealKycRegistry,
  type KycRegistryClient,
} from "@gefi/onchain-federation";
import type { ApiEnv } from "@gefi/shared-types";
import { requireAuth } from "../../middleware/auth.js";
import type { Handler } from "../../router.js";
import { legacyScoreEvidence } from "./score-evidence.js";

function kycClient(env: ApiEnv): KycRegistryClient {
  if (env.BASE_RPC_URL && env.BASE_FEDERATION_KYC_ADDRESS && env.BASE_REWARD_PRIVATE_KEY) {
    return new RealKycRegistry({
      BASE_RPC_URL: env.BASE_RPC_URL,
      BASE_FEDERATION_KYC_ADDRESS: env.BASE_FEDERATION_KYC_ADDRESS,
      BASE_REWARD_PRIVATE_KEY: env.BASE_REWARD_PRIVATE_KEY,
      BASE_CHAIN_ID: env.BASE_CHAIN_ID,
    });
  }
  return new StubKycRegistry();
}

interface DistributeBody {
  round_id?: string;
  total_pool_wei?: string; // bigint as string
  recipients?: Array<{ tenant_id: string; recipient_address: string }>;
}

export const distributeRewardsHandler: Handler = async (rc) => {
  const auth = requireAuth(rc);
  if (auth.response) return auth.response;
  if (!auth.claims.roles.includes("admin")) {
    return Response.json({ ok: false, error: "admin_required" }, { status: 403 });
  }
  let body: DistributeBody;
  try { body = (await rc.request.json()) as DistributeBody; } catch { return Response.json({ ok: false, error: "invalid_body" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }
  if (!body.round_id || !body.total_pool_wei || !Array.isArray(body.recipients) || body.recipients.length === 0) {
    return Response.json({ ok: false, error: "missing_required" }, { status: 400 });
  }
  let pool: bigint;
  try { pool = BigInt(body.total_pool_wei); } catch { return Response.json({ ok: false, error: "invalid_total_pool_wei" }, { status: 400 }); }
  if (pool <= 0n) return Response.json({ ok: false, error: "invalid_total_pool_wei" }, { status: 400 });

  const store = new FederationStore(rc.env.DB);
  const round = await store.getRound(body.round_id);
  if (!round) return Response.json({ ok: false, error: "round_not_found" }, { status: 404 });
  if (round.status !== "distribute" && round.status !== "aggregate") {
    return Response.json({ ok: false, error: "round_not_ready_for_distribution", status: round.status }, { status: 409 });
  }
  if (!rc.env.BASE_RPC_URL || !rc.env.BASE_FEDERATION_REWARDS_ADDRESS || !rc.env.BASE_REWARD_PRIVATE_KEY) {
    return Response.json({ ok: false, error: "payment_rail_unavailable", payments: "not_executed" }, { status: 503 });
  }
  // Legacy contribution_scores contain no versioned evaluation/method evidence
  // or independent, durable reward approval. Admin/KYC/rail configuration cannot
  // supply that missing authority. S01 must bind an approved result, policy,
  // round, recipients and amount before any financial effect can be enabled.
  return Response.json({
    ok: false,
    error: "reward_approval_unavailable",
    payments: "not_executed",
    approval: "independent_authorization_required",
    scoreEvidence: { method: "unidentified_legacy_method", version: null,
      measures: "unreviewed_proxy", payoutEligible: false },
  }, { status: 503 });
};

export const listContributionsHandler: Handler = async (rc) => {
  const auth = requireAuth(rc);
  if (auth.response) return auth.response;
  const tenantId = rc.params["tenant_id"];
  if (!tenantId) return Response.json({ ok: false, error: "tenant_id_required" }, { status: 400 });
  // Ownership: only the tenant itself or an admin can read.
  if (tenantId !== auth.claims.tenant_id && !auth.claims.roles.includes("admin")) {
    return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const store = new FederationStore(rc.env.DB);
  const scores = await store.listContributionsByTenant(tenantId);
  // Each row names the legacy path that produced it; neither path is a reviewed
  // held-out evaluation, and no row is eligible for payout.
  return Response.json({ ok: true, tenant_id: tenantId,
    contributions: scores.map((s) => ({ ...s, scoreEvidence: legacyScoreEvidence(s.permutations) })),
    scoreEvidence: { method: "per_row", heldOutEvaluation: "not_run",
      causalModelValue: "not_established", payoutEligible: false } });
};

interface KycAddBody {
  recipient_address?: string;
  tenant_id?: string;
  expires_at?: number | null;
}

export const addKycWhitelistHandler: Handler = async (rc) => {
  const auth = requireAuth(rc);
  if (auth.response) return auth.response;
  if (!auth.claims.roles.includes("admin")) {
    return Response.json({ ok: false, error: "admin_required" }, { status: 403 });
  }
  let body: KycAddBody;
  try { body = (await rc.request.json()) as KycAddBody; } catch { return Response.json({ ok: false, error: "invalid_body" }, { status: 400 }); }
  if (!body.recipient_address || !body.tenant_id) {
    return Response.json({ ok: false, error: "missing_required" }, { status: 400 });
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(body.recipient_address)) {
    return Response.json({ ok: false, error: "invalid_address" }, { status: 400 });
  }
  const kyc = kycClient(rc.env);
  const tx = await kyc.add(body.recipient_address, body.expires_at ?? null);
  const now = Math.floor(Date.now() / 1000);
  await rc.env.DB.prepare(
    `INSERT INTO kyc_whitelist (
       tenant_id, recipient_address, jurisdiction, expires_at,
       chain_tx_hash, added_by, created_at, updated_at
     ) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(tenant_id) DO UPDATE SET
       recipient_address = excluded.recipient_address,
       jurisdiction      = excluded.jurisdiction,
       expires_at        = excluded.expires_at,
       chain_tx_hash     = excluded.chain_tx_hash,
       added_by          = excluded.added_by,
       updated_at        = excluded.updated_at`,
  )
    .bind(
      body.tenant_id,
      body.recipient_address.toLowerCase(),
      auth.claims.jurisdiction,
      body.expires_at ?? null,
      tx.onChain ? tx.txHash : null,
      auth.claims.sub,
      now,
      now,
    )
    .run();
  return Response.json({ ok: true, tx_hash: tx.onChain ? tx.txHash : null, on_chain: tx.onChain }, { status: 201 });
};
