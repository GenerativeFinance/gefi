import { createHash, randomUUID } from "node:crypto";
import type postgres from "postgres";
import { canonical } from "../../../schemas/src/domain/common.js";
import { ACCOUNTANT_VERSION, privacyExposureLedger, type PureAccountant } from "../../../../apps/api/src/privacy-ledger.js";
import type { Principal } from "../../../../apps/api/src/authorization.js";
import type { Repository } from "../../src/repository.js";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

/** Disposable test provisioning for the worker gate. All sample bytes are public synthetic input. */
export async function seedSupervisedLedger(
  sql: ReturnType<typeof postgres>, repository: Repository, principal: Principal, account: PureAccountant,
  jobId: string, runId: string,
) {
  const org = principal.organizationId;
  const scopeId = randomUUID(), modelId = randomUUID(), roundId = randomUUID();
  const operationKey = "fixture:" + randomUUID();
  const artifact = '{"sample":"public-conditional-ledger-fixture"}';
  const artifactDigest = sha(artifact);
  const policy = { clip_norm: 1, noise_multiplier: 2, dimensions: 2, roster_size: 3, query: "mean",
    profile: "gefi.central-gaussian.zero-out.v1", adjacency: "zero_out_one_participant_slot", sampling_rate: 1 };
  await sql`insert into protected_privacy_scopes(id,organization_id,unit_identity_hash,delta,max_epsilon,accountant_version,revision)
    values (${scopeId},${org},${sha(randomUUID())},0.00001,100,${ACCOUNTANT_VERSION},1)`;
  await sql`insert into models(id,organization_id,name,version) values (${modelId},${org},'Supervised ledger fixture',1)`;
  await sql`insert into model_versions(model_id,version,content_hash) values (${modelId},1,${artifactDigest})`;
  await sql`insert into training_rounds(id,model_id,model_version_hash,protocol_version,status,privacy)
    values (${roundId},${modelId},${artifactDigest},'fixture','enrolling','{}')`;
  await sql`insert into artifacts(organization_id,model_id,kind,model_version,content,sha256,media_type,created_by)
    values (${org},${modelId},'version_snapshot',1,${artifact},${artifactDigest},'application/json',${principal.userId})`;
  await sql`insert into model_privacy_policies(organization_id,scope_id,model_id,version,policy,policy_hash)
    values (${org},${scopeId},${modelId},1,${JSON.stringify(policy)}::jsonb,${sha(canonical(policy))})`;
  const ledger = privacyExposureLedger(repository, org, { account, verifyStagedArtifact: (state, requestedModel, digest) =>
    state.artifacts.some(candidate => candidate.organizationId === org && candidate.modelId === requestedModel &&
      candidate.sha256 === digest && sha(candidate.content) === digest) });
  const reserved = await ledger.reserve(principal, { roundId, operationKey, artifactDigest });
  return {
    parameters: { jobExposure: { jobId, runId, scopeId, modelId, roundId, operationKey, artifactDigest } },
    releaseId: reserved.id,
    markPossible: () => ledger.markPossible(principal, reserved.id),
    history: () => ledger.readCompleteProtectedScope(principal, scopeId),
  };
}
