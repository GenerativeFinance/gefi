import {ArtifactIntegrityError,CONTRIBUTION_LIMITS,limitedContributionJson,encodeContribution,storeImmutableContribution,readVerifiedContribution} from './contribution-artifacts.js';
import {REFERENCE_ASSURANCE,requireReferenceAssurance,SecurityCapabilityUnavailable} from '@gefi/federation';
/**
 * Federation round lifecycle handlers.
 *
 *   POST  /v1/federation/rounds                       (admin) create
 *   POST  /v1/federation/rounds/:id/invite            (admin) invite participant
 *   POST  /v1/federation/rounds/:id/updates           (node)  submit masked/plaintext update
 *   POST  /v1/federation/rounds/:id/aggregate         (admin) finalise aggregate + on-chain commit
 *   GET   /v1/federation/rounds/:id                   (auth)  read round + participants
 *
 * Update submission auth: presented as `Authorization: Bearer <FEDERATION_INTERNAL_TOKEN>`.
 * The internal token is distinct from the edge JWT so a leaked node-agent
 * credential can't impersonate the edge router.
 */

import {
  FederationStore,
  fedAvg,
  aggregateAndAverage,
  aggregateFingerprint,
  tmcShapley,
  type PlaintextUpdate,
  type MaskedUpdate,
} from "@gefi/federation";
import {
  StubModelRegistry,
  StubContributionLedger,
  RealModelRegistry,
  RealContributionLedger,
  type ModelRegistryClient,
  type ContributionLedgerClient,
} from "@gefi/onchain-federation";
import type { ApiEnv, Region } from "@gefi/shared-types";
import { requireAuth, sameSecret } from "../../middleware/auth.js";
import type { Handler, RouteContext } from "../../router.js";
import { legacyScoreEvidence } from "./score-evidence.js";

function adminOnly(claims: { roles: string[] }): Response | null {
  if (!claims.roles.includes("admin")) {
    return Response.json({ ok: false, error: "admin_required" }, { status: 403 });
  }
  return null;
}

/** Model ownership is the round's coordinating organization; admin is tenant-local. */
async function ownsModel(rc: RouteContext, modelId: string, tenantId: string): Promise<boolean> {
  const model = await rc.env.DB.prepare("SELECT developer_tenant_id, jurisdiction FROM models WHERE id = ?")
    .bind(modelId).first<{ developer_tenant_id: string; jurisdiction: Region }>();
  return model?.developer_tenant_id === tenantId && model.jurisdiction === rc.env.WORKER_REGION;
}

function modelRegistry(env: ApiEnv): ModelRegistryClient {
  if (env.BASE_RPC_URL && env.BASE_FEDERATION_REGISTRY_ADDRESS && env.BASE_REWARD_PRIVATE_KEY) {
    return new RealModelRegistry({
      BASE_RPC_URL: env.BASE_RPC_URL,
      BASE_FEDERATION_REGISTRY_ADDRESS: env.BASE_FEDERATION_REGISTRY_ADDRESS,
      BASE_REWARD_PRIVATE_KEY: env.BASE_REWARD_PRIVATE_KEY,
      BASE_CHAIN_ID: env.BASE_CHAIN_ID,
    });
  }
  return new StubModelRegistry();
}

function contributionLedger(env: ApiEnv): ContributionLedgerClient {
  if (env.BASE_RPC_URL && env.BASE_FEDERATION_LEDGER_ADDRESS && env.BASE_REWARD_PRIVATE_KEY) {
    return new RealContributionLedger({
      BASE_RPC_URL: env.BASE_RPC_URL,
      BASE_FEDERATION_LEDGER_ADDRESS: env.BASE_FEDERATION_LEDGER_ADDRESS,
      BASE_REWARD_PRIVATE_KEY: env.BASE_REWARD_PRIVATE_KEY,
      BASE_CHAIN_ID: env.BASE_CHAIN_ID,
    });
  }
  return new StubContributionLedger();
}

function capabilityPreflight(env:{ENVIRONMENT:string;FEDERATION_PUBLIC_REFERENCE_MODE?:string},requirements:{privateAggregation:boolean;differentialPrivacy:boolean;hardwareAttestation?:boolean}):Response|null {
 try{requireReferenceAssurance(requirements);}catch(error){if(error instanceof SecurityCapabilityUnavailable)return Response.json({ok:false,error:error.code,assurance:REFERENCE_ASSURANCE},{status:503});return Response.json({ok:false,error:'invalid_security_requirements'},{status:400});}
 if(env.ENVIRONMENT!=='dev'||env.FEDERATION_PUBLIC_REFERENCE_MODE!=='true')return Response.json({ok:false,error:'public_reference_mode_required',assurance:REFERENCE_ASSURANCE},{status:503});
 return null;
}

interface CreateRoundBody {
  model_id?: string;
  jurisdiction?: Region;
  round_number?: number;
  algorithm?: "fedavg" | "fedprox";
  dp_noise_multiplier?: number;
  dp_l2_clip?: number;
  secure_aggregation?: boolean;
  min_participants?: number;
  max_participants?: number;
  baseline_version_id?: string;
}

export const createRoundHandler: Handler = async (rc) => {
  const auth = requireAuth(rc);
  if (auth.response) return auth.response;
  const denied = adminOnly(auth.claims);
  if (denied) return denied;

  let body: CreateRoundBody;
  try { body = (await rc.request.json()) as CreateRoundBody; } catch { return Response.json({ ok: false, error: "invalid_body" }, { status: 400 }); }
  if (!body.model_id || !body.jurisdiction || body.round_number === undefined) {
    return Response.json({ ok: false, error: "missing_required" }, { status: 400 });
  }
  if(body.secure_aggregation!==undefined&&typeof body.secure_aggregation!=='boolean'||body.dp_noise_multiplier!==undefined&&(typeof body.dp_noise_multiplier!=='number'||!Number.isFinite(body.dp_noise_multiplier)||body.dp_noise_multiplier<0)||body.dp_l2_clip!==undefined&&(typeof body.dp_l2_clip!=='number'||!Number.isFinite(body.dp_l2_clip)||body.dp_l2_clip<=0))return Response.json({ok:false,error:'invalid_security_parameters'},{status:400});
  // Per-jurisdiction enforcement: the round's jurisdiction MUST match the
  // worker region — federation rounds never leave the data plane that
  // hosts the participants.
  if (body.jurisdiction !== rc.env.WORKER_REGION) {
    return Response.json({ ok: false, error: "jurisdiction_must_match_region" }, { status: 400 });
  }
  if (auth.claims.jurisdiction !== body.jurisdiction || !await ownsModel(rc, body.model_id, auth.claims.tenant_id)) {
    return Response.json({ ok: false, error: "round_access_denied" }, { status: 403 });
  }
  const store = new FederationStore(rc.env.DB);
  const unavailable=capabilityPreflight(rc.env,{privateAggregation:body.secure_aggregation??true,differentialPrivacy:(body.dp_noise_multiplier??1)>0});
  if(unavailable)return unavailable;
  const round = await store.createRound({
    modelId: body.model_id,
    jurisdiction: body.jurisdiction,
    roundNumber: body.round_number,
    algorithm: body.algorithm,
    dpNoiseMultiplier: body.dp_noise_multiplier,
    dpL2Clip: body.dp_l2_clip,
    secureAggregation: body.secure_aggregation,
    minParticipants: body.min_participants,
    maxParticipants: body.max_participants,
    baselineVersionId: body.baseline_version_id,
  });
  return Response.json({ ok: true, round, assurance: REFERENCE_ASSURANCE }, { status: 201 });
};

interface InviteBody {
  tenant_id?: string;
  jurisdiction?: Region;
}

export const inviteParticipantHandler: Handler = async (rc) => {
  const auth = requireAuth(rc);
  if (auth.response) return auth.response;
  const denied = adminOnly(auth.claims);
  if (denied) return denied;
  const id = rc.params["id"];
  if (!id) return Response.json({ ok: false, error: "id_required" }, { status: 400 });

  let body: InviteBody;
  try { body = (await rc.request.json()) as InviteBody; } catch { return Response.json({ ok: false, error: "invalid_body" }, { status: 400 }); }
  if (!body.tenant_id || !body.jurisdiction) {
    return Response.json({ ok: false, error: "missing_required" }, { status: 400 });
  }
  const store = new FederationStore(rc.env.DB);
  const round = await store.getRound(id);
  if (!round) return Response.json({ ok: false, error: "round_not_found" }, { status: 404 });
  if (round.jurisdiction !== auth.claims.jurisdiction || round.jurisdiction !== rc.env.WORKER_REGION ||
      !await ownsModel(rc, round.modelId, auth.claims.tenant_id)) {
    return Response.json({ ok: false, error: "round_access_denied" }, { status: 403 });
  }
  if (body.jurisdiction !== round.jurisdiction) {
    return Response.json({ ok: false, error: "jurisdiction_mismatch" }, { status: 400 });
  }
  const existing = await store.findParticipantByTenant(id, body.tenant_id);
  if (existing) {
    // Re-invite is idempotent at the participant level — the original
    // node token was already returned at first-invite time and is the
    // only copy. We do not re-mint here so a leak of the orchestrator
    // role can't rotate-and-impersonate.
    return Response.json({ ok: true, participant: existing }, { status: 200 });
  }
  const { participant, nodeToken } = await store.invite({ roundId: id, tenantId: body.tenant_id, jurisdiction: body.jurisdiction });
  // Promote round to "invite" once the first participant is invited.
  if (round.status === "init") await store.setRoundStatus(id, "invite");
  // node_token is returned EXACTLY ONCE — the orchestrator forwards it
  // to the node-agent over its OOB channel and we never store the raw
  // value in D1 (only sha256). Subsequent reads of this participant
  // will not include `node_token`.
  return Response.json({ ok: true, participant, node_token: nodeToken }, { status: 201 });
};

interface SubmitUpdateBody {
  participant_id?: string;
  tenant_id?: string;
  vector?: number[];           // plaintext OR masked depending on round.secureAggregation
  mask_sum_sha256?: string;    // required when secure_aggregation = true
  dp_noise_applied?: number;
  sample_count?: number;
  attestation_kind?: "stub" | "sgx" | "nitro";
  attestation_quote?: string;
  attestation_mrenclave?: string | null;
}

/**
 * Node-signed update submission. Auth: bearer = `FEDERATION_INTERNAL_TOKEN`.
 *
 * The vector is uploaded to R2 (`federation/rounds/<id>/updates/<participant>.f64`)
 * and the row + sha land in D1. We never keep the raw float buffer in the
 * worker after the upload — it'd push the worker over the 128 MB heap cap
 * for any round larger than ~3M params.
 */
export const submitUpdateHandler: Handler = async (rc) => {
  const id = rc.params["id"];
  if (!id) return Response.json({ ok: false, error: "id_required" }, { status: 400 });
  // Two-factor node auth: the shared FEDERATION_INTERNAL_TOKEN gates the
  // *endpoint* (only the orchestrator's trust boundary should reach here)
  // AND the participant-bound `X-Participant-Token` proves the caller is
  // the actual node holding the bearer minted at invite time. A leak of
  // either factor alone cannot impersonate a participant: the shared
  // bearer can't synthesise a per-participant secret (32 random bytes
  // never persisted raw), and the per-participant bearer can't cross the
  // orchestrator gate without also stealing the shared bearer.
  const expected = rc.env.FEDERATION_INTERNAL_TOKEN;
  if (!expected) return Response.json({ ok: false, error: "federation_misconfigured" }, { status: 500 });
  const provided = rc.request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!provided || !await sameSecret(provided, expected)) {
    return Response.json({ ok: false, error: "node_token_required" }, { status: 401 });
  }
  const participantToken = rc.request.headers.get("X-Participant-Token");
  if (!participantToken) {
    return Response.json({ ok: false, error: "participant_token_required" }, { status: 401 });
  }
  let body: SubmitUpdateBody;
  try { body = await limitedContributionJson(rc.request) as SubmitUpdateBody; } catch(error) { return Response.json({ ok:false,error:error instanceof ArtifactIntegrityError?error.code:'invalid_body' },{status:error instanceof ArtifactIntegrityError?error.status:400}); }
  if (!body.participant_id || !body.tenant_id || !Array.isArray(body.vector) || body.sample_count === undefined) {
    return Response.json({ ok: false, error: "missing_required" }, { status: 400 });
  }
  if (body.vector.length === 0) return Response.json({ ok: false, error: "empty_vector" }, { status: 400 });

  const store = new FederationStore(rc.env.DB);
  const round = await store.getRound(id);
  if (!round) return Response.json({ ok: false, error: "round_not_found" }, { status: 404 });
  if (round.status !== "invite" && round.status !== "collect") {
    return Response.json({ ok: false, error: "round_not_collecting", status: round.status }, { status: 409 });
  }
  const participant = await store.getParticipant(body.participant_id);
  if (!participant || participant.roundId !== id) {
    return Response.json({ ok: false, error: "participant_not_found" }, { status: 404 });
  }
  // Participant-bound auth check. We deliberately compare AFTER loading
  // the row (constant memory cost regardless of whether the participant
  // exists) and use the constant-time-ish helper in the store.
  const tokenOk = await store.verifyParticipantToken(participant.id, participantToken);
  if (!tokenOk) {
    return Response.json({ ok: false, error: "participant_token_invalid" }, { status: 401 });
  }
  if (participant.tenantId !== body.tenant_id) {
    return Response.json({ ok: false, error: "tenant_mismatch" }, { status: 403 });
  }
  if (round.jurisdiction !== rc.env.WORKER_REGION || participant.jurisdiction !== round.jurisdiction ||
      !["invited", "accepted", "submitted"].includes(participant.status)) {
    return Response.json({ ok: false, error: "participant_access_denied" }, { status: 403 });
  }
  const tenant = await rc.env.DB.prepare("SELECT status, jurisdiction FROM tenants WHERE id = ?")
    .bind(participant.tenantId).first<{ status: string; jurisdiction: Region }>();
  if (!tenant || tenant.status !== "active" || tenant.jurisdiction !== round.jurisdiction) {
    return Response.json({ ok: false, error: "participant_access_denied" }, { status: 403 });
  }
  if (round.secureAggregation && !body.mask_sum_sha256) {
    return Response.json({ ok: false, error: "mask_sum_required" }, { status: 400 });
  }

  const unavailable=capabilityPreflight(rc.env,{privateAggregation:round.secureAggregation,differentialPrivacy:(round.dpNoiseMultiplier??0)>0||(body.dp_noise_applied??0)>0,hardwareAttestation:body.attestation_kind!==undefined&&body.attestation_kind!=='stub'});
  if(unavailable)return unavailable;
  if(body.mask_sum_sha256)return Response.json({ok:false,error:'unexpected_masked_payload'},{status:400});
  if(!Number.isSafeInteger(body.sample_count)||body.sample_count<1||body.sample_count>1e9)return Response.json({ok:false,error:'invalid_sample_count'},{status:400});
  try{
   const bytes=encodeContribution(body.vector);
   const result=await storeImmutableContribution(rc.env.DB,rc.env.ARTIFACTS,{roundId:id,participantId:participant.id,tenantId:participant.tenantId,nodeTokenHash:participant.nodeTokenHash!,bytes,sampleCount:body.sample_count,maskSumSha256:null,dpNoiseApplied:0});
   return Response.json({ok:result.status===200||result.status===201,...result,assurance:REFERENCE_ASSURANCE}, {status:result.status});
  }catch(error){if(error instanceof ArtifactIntegrityError)return Response.json({ok:false,error:error.code},{status:error.status});throw error;}

};

/**
 * Aggregate handler — runs FedAvg over the round's submitted updates
 * (plaintext or masked-and-summed), persists the aggregate to R2,
 * commits the canonical fingerprint to ContributionLedger.sol, and
 * advances the round to `aggregate` → `distribute`.
 */
export const aggregateRoundHandler: Handler = async (rc) => {
  const auth = requireAuth(rc);
  if (auth.response) return auth.response;
  const denied = adminOnly(auth.claims);
  if (denied) return denied;
  const id = rc.params["id"];
  if (!id) return Response.json({ ok: false, error: "id_required" }, { status: 400 });

  const store = new FederationStore(rc.env.DB);
  const round = await store.getRound(id);
  if (!round) return Response.json({ ok: false, error: "round_not_found" }, { status: 404 });
  if (round.jurisdiction !== auth.claims.jurisdiction || round.jurisdiction !== rc.env.WORKER_REGION ||
      !await ownsModel(rc, round.modelId, auth.claims.tenant_id)) {
    return Response.json({ ok: false, error: "round_access_denied" }, { status: 403 });
  }
  if (round.status !== "collect" && round.status !== "invite") {
    return Response.json({ ok: false, error: "round_not_collecting", status: round.status }, { status: 409 });
  }
  const unavailable=capabilityPreflight(rc.env,{privateAggregation:round.secureAggregation,differentialPrivacy:(round.dpNoiseMultiplier??0)>0});
  if(unavailable)return unavailable;
  const updates = await store.listUpdates(id);
  if (updates.length < round.minParticipants) {
    return Response.json({
      ok: false, error: "insufficient_participants",
      submitted: updates.length, required: round.minParticipants,
    }, { status: 409 });
  }
  // Cohort-consistency check for secure-aggregation rounds.
  // Bonawitz pairwise masks only cancel iff every accepted cohort
  // member submits. Dropouts leave residual masks that unbalance the
  // sum unless the orchestrator runs `unmaskWithRecovery` with the
  // survivors' shared-mask shares — a flow we don't yet expose
  // through this handler. Reject the aggregate so a partial cohort
  // can't silently produce a poisoned model.
  if (round.secureAggregation) {
    const participants = await store.listParticipants(id);
    const accepted = participants.filter((p) => p.status === "accepted" || p.status === "submitted");
    const submittedIds = new Set(updates.map((u) => u.participantId));
    const dropouts = accepted.filter((p) => !submittedIds.has(p.id)).map((p) => p.id);
    if (dropouts.length > 0) {
      return Response.json({
        ok: false,
        error: "secure_agg_cohort_incomplete",
        submitted: updates.length,
        accepted: accepted.length,
        dropouts,
      }, { status: 409 });
    }
  }

  if(updates.length>CONTRIBUTION_LIMITS.cohort||updates.some(u=>!Number.isSafeInteger(u.payloadSize)||u.payloadSize<8||u.payloadSize>CONTRIBUTION_LIMITS.dimensions*8)||updates.reduce((n,u)=>n+u.payloadSize,0)>CONTRIBUTION_LIMITS.totalBytes)return Response.json({ok:false,error:'aggregate_resources_exceeded'},{status:413});
  if(updates.some(u=>u.maskSumSha256!==null))return Response.json({ok:false,error:'unexpected_masked_payload'},{status:409});
  let dim:number|undefined;
  const plaintext:PlaintextUpdate[]=[],masked:MaskedUpdate[]=[];
  try{for(const u of updates){const vector=await readVerifiedContribution(rc.env.ARTIFACTS,u,dim);dim=vector.length;plaintext.push({participantId:u.participantId,tenantId:u.tenantId,vector,sampleCount:u.sampleCount});}}
  catch(error){if(error instanceof ArtifactIntegrityError)return Response.json({ok:false,error:error.code},{status:error.status});throw error;}

  let aggregate: Float64Array;
  if (round.secureAggregation) {
    aggregate = aggregateAndAverage(masked).aggregate;
  } else {
    aggregate = fedAvg(plaintext);
  }
  const sha = await aggregateFingerprint(aggregate);

  const aggKey = `federation/rounds/${id}/aggregate.f64`;
  const aggU8 = new Uint8Array(aggregate.buffer, aggregate.byteOffset, aggregate.byteLength);
  await rc.env.ARTIFACTS.put(aggKey, aggU8);

  // ----- 1. Compute contribution scores BEFORE the chain commit -----
  //
  // The on-chain `ContributionLedger.commit(...)` anchors a single
  // `contributionsRoot`. That root must be a deterministic hash over
  // the canonical contribution table for the round so any auditor can
  // re-derive it from `contribution_scores` and prove the chain
  // commitment matches the ledger row.
  //
  // Two legacy paths, labelled per row by score-evidence.ts (#90):
  // - Plaintext rounds: TMC-Shapley with each participant's vector as the
  //   model, scored against a target computed from those same vectors and
  //   their FedAvg aggregate. This measures agreement with the round
  //   consensus; it is NOT a held-out evaluation.
  // - Private rounds or rounds without plaintext vectors: share of the
  //   participants' self-reported, unverified sample counts (permutations=0).
  // Neither establishes model or economic value or authorizes payout.
  let scoreRows: Array<{ tenantId: string; score: number; permutations: number }>;
  if (round.secureAggregation || plaintext.length === 0) {
    const totalSamples = updates.reduce((s, u) => s + u.sampleCount, 0) || 1;
    scoreRows = updates.map((u) => ({
      tenantId: u.tenantId,
      score: u.sampleCount / totalSamples,
      permutations: 0,
    }));
  } else {
    // Evaluation rows = participant vectors, target = inner product with the
    // FedAvg aggregate. High scores mean alignment with the consensus; that
    // is not evidence of honesty or value (colluding updates shift the
    // consensus itself). Rows are capped at 32 for bounded Worker CPU.
    const X = plaintext.slice(0, 32).map((p) => p.vector);
    const y = new Float64Array(X.length);
    for (let i = 0; i < X.length; i++) {
      const v = X[i]!;
      let dot = 0;
      for (let k = 0; k < v.length; k++) dot += v[k]! * aggregate[k]!;
      y[i] = dot;
    }
    const shap = tmcShapley({ participants: plaintext, X, y, permutations: 6 });
    scoreRows = plaintext.map((p, i) => ({
      tenantId: p.tenantId,
      score: shap.scores[i] ?? 0,
      permutations: shap.permutationsSampled,
    }));
  }
  await store.writeContributions(round.id, scoreRows);

  // ----- 2. Derive the canonical contributions root -----
  //
  // Sort by tenantId (stable across re-derivation), serialise as
  // `<tenantId>:<score-as-fixed-binary64>:<permutations>` lines, hash.
  // An auditor running the same canonicalisation against
  // `contribution_scores` MUST get the same root.
  const sorted = [...scoreRows].sort((a, b) => (a.tenantId < b.tenantId ? -1 : a.tenantId > b.tenantId ? 1 : 0));
  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  const enc = new TextEncoder();
  const lines: Uint8Array[] = [];
  for (const r of sorted) {
    dv.setFloat64(0, r.score, true);
    let scoreHex = "";
    for (let i = 0; i < 8; i++) scoreHex += new Uint8Array(buf)[i]!.toString(16).padStart(2, "0");
    lines.push(enc.encode(`${r.tenantId}:${scoreHex}:${r.permutations}\n`));
  }
  const totalLen = lines.reduce((s, l) => s + l.length, 0);
  const canonical = new Uint8Array(totalLen);
  let off = 0;
  for (const l of lines) { canonical.set(l, off); off += l.length; }
  const rootBuf = await crypto.subtle.digest("SHA-256", canonical);
  const rootBytes = new Uint8Array(rootBuf);
  let contributionsRoot = "";
  for (let i = 0; i < rootBytes.length; i++) contributionsRoot += rootBytes[i]!.toString(16).padStart(2, "0");

  // ----- 3. On-chain commit with the real contributions root -----
  const registry = modelRegistry(rc.env);
  const ledger = contributionLedger(rc.env);
  const versionTag = `v${round.roundNumber}`;
  // Only a commit that reached a chain carries a transaction hash. The stub
  // ledger's 0xstub... value is not a transaction and is never recorded.
  let chainTxHash: string | null = null;
  let chainCommit: "committed" | "not_committed" | "failed" = "not_committed";
  try {
    await registry.register({ modelId: round.modelId, versionId: versionTag, artifactSha256: sha });
    const commit = await ledger.commit({
      roundId: round.id,
      modelId: round.modelId,
      aggregateSha256: sha,
      contributionsRoot,
    });
    if (commit.onChain) { chainTxHash = commit.txHash; chainCommit = "committed"; }
  } catch (err) {
    chainCommit = "failed";
    console.error("[gefi-api] federation on-chain commit failed", err);
    // Still record the off-chain aggregate so the operator can retry the
    // chain commit out of band; the round just doesn't carry a tx hash.
  }

  // ----- 4. Persist round-level state and advance status -----
  await store.setRoundAggregate(round.id, sha, chainTxHash);
  await store.setRoundStatus(round.id, "aggregate");
  await store.setRoundStatus(round.id, "distribute");

  return Response.json({
    ok: true,
    round_id: round.id,
    aggregate_sha256: sha,
    aggregate_dim: aggregate.length,
    contributions_root: contributionsRoot,
    chain_tx_hash: chainTxHash,
    chain_commit: chainCommit,
    participants: updates.length,
    contributions_persisted: scoreRows.length,
    contribution_score_evidence: legacyScoreEvidence(scoreRows[0]?.permutations ?? 0),
    assurance:REFERENCE_ASSURANCE,
    artifact_mode:"public_synthetic_only",
  });
};

export const getRoundHandler: Handler = async (rc) => {
  const auth = requireAuth(rc);
  if (auth.response) return auth.response;
  const id = rc.params["id"];
  if (!id) return Response.json({ ok: false, error: "id_required" }, { status: 400 });
  const store = new FederationStore(rc.env.DB);
  const round = await store.getRound(id);
  if (!round) return Response.json({ ok: false, error: "round_not_found" }, { status: 404 });
  if (round.jurisdiction !== auth.claims.jurisdiction || round.jurisdiction !== rc.env.WORKER_REGION) {
    return Response.json({ ok: false, error: "cross_jurisdiction" }, { status: 403 });
  }
  const owner = await ownsModel(rc, round.modelId, auth.claims.tenant_id);
  const member = await store.findParticipantByTenant(id, auth.claims.tenant_id);
  if (!owner && (!member || member.jurisdiction !== round.jurisdiction ||
      !["invited", "accepted", "submitted"].includes(member.status))) {
    return Response.json({ ok: false, error: "round_access_denied" }, { status: 403 });
  }
  const participants = owner ? await store.listParticipants(id) : [member!];
  const updates = await store.listUpdates(id);
  return Response.json({
    ok: true,
    round,
    assurance:REFERENCE_ASSURANCE,
    participants: participants.map(({ nodeTokenHash: _hash, attestationQuote: _quote, ...p }) => p),
    update_count: updates.length,
  });
};
