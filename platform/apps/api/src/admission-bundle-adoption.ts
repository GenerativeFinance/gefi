import { appendAuditEvent } from "@gefi/audit-events";
import type { Repository } from "@gefi/db";
import { GFM_ROLE } from "@gefi/schemas/domain/admission-bundle";
import { authorize, bytesDigest, canonical, digest, type Scope } from "@gefi/schemas/domain/common";
import type { ExperimentPlan, ExperimentResult } from "@gefi/schemas/domain/evidence";
import { buildManifest, type Attempt, type OutputReceipt, type RunManifest } from "@gefi/schemas/domain/manifests";
import { createDomainAccess, scopedDomainId, type VerifiedDomainPrincipal } from "./domain-access.js";
import { resolveProjectGrants } from "./project-admission.js";
import { createExperimentEvidenceRepository } from "./experiment-evidence.js";
import { createRunManifestRepository } from "./run-manifests.js";

/** The artifact role every GF-M catalogue admission reports under (`GFM_ROLE`, @gefi/schemas/domain/admission-bundle). */
export const GFM_REPORT_ROLE = GFM_ROLE;

/**
 * A bundle as the financial tier's verifier returns it (`verifyAdmissionBundle`, @gefi/schemas/domain/admission-bundle): only the
 * fields adoption reads. The records are in the tier's own scope.
 */
export type VerifiedAdmissionBundle = {
  view: string; experimentId: string; experimentVersion: string; status: string;
  producer: { modelDefinitionId: string; modelVersionId: string; version: string; path: string; engine: RunManifest["body"]["engine"] };
  source: { revision: string; digest: string };
  environment: { digest: string; runtime: unknown };
  manifest: RunManifest; plan: ExperimentPlan; criteriaDigest: string; attempt: Attempt; receipt: OutputReceipt; result: ExperimentResult;
  report: { sha256: string; bytes: number; content: string };
};

export type AdmissionBundleOptions = {
  /** Re-derive every identity a retrieved bundle carries; throws `gfm_bundle_<reason>`. Owned by the financial tier. */
  verify(bundle: unknown): Promise<VerifiedAdmissionBundle>;
  /** The producer module bytes at `path` in the checkout this API serves, or undefined if it holds none there. */
  readProducer(path: string): Promise<Uint8Array | undefined>;
  /** The version of an experiment's registered protocol with this digest in that checkout; a review of its result (#1264) binds these bytes. */
  readProtocol?(experimentId: string, sha256: string): Promise<Uint8Array | undefined>;
  /** One model's row of that checkout's model evidence register; an export (#1267) prints the label it gives. */
  readRegisterRow?(modelDefinitionId: string): Promise<unknown>;
};

/**
 * Re-record a verified bundle in one project's scope. Only the scope changes, and with it the manifest id that every
 * record cites; attempt, receipt and result ids, digests and outcomes are the tier's own.
 */
export async function projectAdmissionBundle(bundle: VerifiedAdmissionBundle, scope: Scope) {
  const manifest = await buildManifest({ ...bundle.manifest.body, scope });
  const { manifestId } = manifest;
  return {
    bundle, manifest,
    plan: { ...bundle.plan, scope, manifestId } as ExperimentPlan,
    attempt: { ...bundle.attempt, manifestId } as Attempt,
    receipt: { ...bundle.receipt, scope, manifestId } as OutputReceipt,
    result: { ...bundle.result, scope, manifestId } as ExperimentResult,
    report: new TextEncoder().encode(bundle.report.content),
  };
}

export class BundleRejected extends Error {
  constructor(readonly reason: string) { super("admission_bundle_rejected"); }
}

const reject = (reason: string): never => { throw new BundleRejected(reason); };

/**
 * Adopt one financial-tier admission bundle (`gfm-admission-bundle-v1`) into a project, so that an owner or admin can
 * later activate the registry version it names. It authorizes nothing by itself.
 *
 * The exact retrieved bytes are hashed and, when the caller states an expected digest, must match it. The financial
 * tier's verifier re-derives every identity the bundle carries, and this operation re-records it in the target scope
 * (`projectAdmissionBundle`). It then checks what only the platform can: the projected records name the target project and nothing else changed; the
 * environment digest is the digest of the recorded runtime; the producer engine is the exact module this checkout
 * holds at the recorded path; the model version id is the producer version; the receipt names the report bytes; and
 * the bundle reads no datasets. The records are then written through the project's run and evidence repositories,
 * which apply the caller's project grants (`runs:write`, `evidence:write`) and every binding check of an ordinary
 * admission. Attempt, receipt and result ids are the tier's own. Adopting the same bundle again returns the same
 * records; a different bundle for the same experiment in the same project is refused.
 */
export async function adoptAdmissionBundle(
  repository: Repository, principal: VerifiedDomainPrincipal, options: AdmissionBundleOptions, scope: Scope,
  bytes: Uint8Array, expectedSha256?: string,
) {
  const bundleSha256 = await bytesDigest(bytes);
  if (expectedSha256 !== undefined && expectedSha256 !== bundleSha256) reject("bundle_sha256_mismatch");
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return reject("bundle_not_json");
  }
  let verified: VerifiedAdmissionBundle;
  try {
    verified = await options.verify(parsed);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return reject(message.startsWith("gfm_bundle_") ? message.slice("gfm_bundle_".length) : "bundle_unverified");
  }
  const { bundle, manifest, plan, attempt, receipt, result, report } = await projectAdmissionBundle(verified, scope);
  const { body } = manifest;
  const same = (left: unknown, right: unknown) => canonical(left) === canonical(right);

  // Project identity: only the scope, and with it the manifest id, differs from the exported records.
  if (!same(body.scope, scope) || !same(plan.scope, scope) || !same(receipt.scope, scope) || !same(result.scope, scope)
    || !same({ ...body, scope: bundle.manifest.body.scope }, bundle.manifest.body)
    || plan.manifestId !== manifest.manifestId || attempt.manifestId !== manifest.manifestId
    || receipt.manifestId !== manifest.manifestId || result.manifestId !== manifest.manifestId) reject("project_identity");
  // Environment: the digest is the recorded runtime's.
  if (body.environmentDigest !== bundle.environment.digest || await digest("environment", bundle.environment.runtime) !== body.environmentDigest
    || result.environmentDigest !== body.environmentDigest) reject("environment_digest");
  // Model version and producer: the engine is this checkout's module at the recorded path, under the producer version id.
  const producer = await options.readProducer(bundle.producer.path);
  if (!producer) reject("producer_unavailable");
  if (!same(bundle.producer.engine, body.engine) || body.engine.sha256 !== await bytesDigest(producer!)
    || body.engine.bytes !== producer!.length) reject("producer_digest");
  if (body.modelVersionId !== bundle.producer.modelVersionId || bundle.producer.modelVersionId !== bundle.producer.version.replace(/\./g, "_")
    || (body.parameters as { producer?: { version?: unknown } }).producer?.version !== bundle.producer.version
    || receipt.modelVersionId !== body.modelVersionId) reject("model_version");
  // Receipt: the report bytes the result cites.
  const reportSha256 = await bytesDigest(report);
  if (reportSha256 !== bundle.report.sha256 || receipt.artifact.sha256 !== reportSha256 || receipt.artifact.bytes !== report.length
    || !result.artifacts.some(artifact => artifact.role === GFM_REPORT_ROLE && artifact.receiptId === receipt.id)) reject("receipt");
  if (body.datasets.length !== 0 || result.dataVersions.length !== 0) reject("datasets_not_supported");

  const services = {
    resolveGrants: resolveProjectGrants,
    // The bundle reads no datasets (checked above), so there is no dataset right to bind.
    checkBindings: (_state: unknown, _actor: unknown, candidate: RunManifest) => candidate.body.datasets.length === 0,
    async readPermittedArtifact(_scope: Scope, reference: { sha256: string; bytes: number }, limitBytes: number) {
      if (reference.sha256 !== reportSha256 || reference.bytes !== report.length || reference.bytes > limitBytes) {
        throw new Error("artifact_digest_or_size_mismatch");
      }
      return report;
    },
  };
  const runs = createRunManifestRepository(repository, principal, services);
  const evidence = createExperimentEvidenceRepository(repository, principal, services);

  // Each step is its own transaction. A repeated or resumed adoption accepts a step that already holds the same record.
  const existing = async <T>(write: () => Promise<T>, exists: string, read: () => Promise<unknown>, expected: unknown) => {
    try {
      await write();
      return false;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== exists) throw error;
      if (!same(await read(), expected)) reject("conflicting_adoption");
      return true;
    }
  };
  await runs.admit(manifest);
  try {
    await evidence.registerPlan(plan);
  } catch (error) {
    // A stored plan with other criteria makes the ingest below fail its criteria digest.
    if (!(error instanceof Error) || error.message !== "plan_version_exists") throw error;
  }
  await existing(() => runs.attempt(attempt), "attempt_exists", () => runs.attemptRecord(scope, attempt.id).then(row => row.attempt), attempt);
  await existing(() => runs.recordOutput(receipt), "receipt_exists", () => runs.receipt(scope, receipt.id), receipt);
  const writeReport = createDomainAccess(repository, principal, resolveProjectGrants);
  await writeReport(async (state, access, actor) => {
    authorize(access, scope, "runs:write");
    authorize(access, scope, "evidence:write");
    const id = scopedDomainId(scope.projectId, receipt.id);
    const accepted = state.runOutputs.find(row => row.id === id && row.projectId === scope.projectId);
    if (!accepted || !same(accepted.receipt, receipt)) reject("conflicting_adoption");
    const stored = state.runOutputArtifacts.find(row => row.id === id);
    if (stored) {
      if (stored.projectId !== scope.projectId || stored.artifactId !== receipt.artifact.id ||
        stored.content !== bundle.report.content) reject("conflicting_adoption");
      return;
    }
    state.runOutputArtifacts.push({ id, organizationId: scope.tenantId, projectId: scope.projectId,
      artifactId: receipt.artifact.id, content: bundle.report.content, createdAt: new Date() });
    // The records name no person. Whoever adopted the bundle put this result in the project, so they cannot review it (#1264).
    appendAuditEvent(state, { organizationId: scope.tenantId, actorId: actor.userId, kind: "evidence.admission_bundle.adopted",
      subjectType: "experiment_result", subjectId: scopedDomainId(scope.projectId, result.id),
      payload: { projectId: scope.projectId, manifestId: manifest.manifestId, receiptId: receipt.id, bundleSha256 }, createdAt: new Date() });
  }, scope.projectId);
  let repeated: boolean;
  try {
    repeated = await existing(() => evidence.ingest(result), "attempt_result_exists", () => evidence.get(scope, result.id), result);
  } catch (error) {
    if (error instanceof Error && error.message === "stale_result_identity") reject("conflicting_adoption");
    throw error;
  }

  return {
    status: repeated ? "already_adopted" : "adopted",
    meaning: "experiment_result_in_project_not_activation",
    bundle: { view: bundle.view, sha256: bundleSha256, bytes: bytes.length, tierManifestId: bundle.manifest.manifestId },
    experiment: { id: bundle.experimentId, version: bundle.experimentVersion, status: result.wire.status, criteriaDigest: bundle.criteriaDigest },
    producer: { modelDefinitionId: bundle.producer.modelDefinitionId, path: bundle.producer.path, engine: body.engine },
    source: { revision: body.sourceRevision, digest: body.sourceDigest },
    environment: { digest: body.environmentDigest, runtime: bundle.environment.runtime },
    scope, manifestId: manifest.manifestId, attemptId: attempt.id,
    receipt: { id: receipt.id, artifact: receipt.artifact },
    resultId: result.id,
    /** The only registry version that can accept this result: id and tag both name the producer version. */
    version: { id: body.modelVersionId, tag: bundle.producer.version, engine: body.engine, environmentDigest: body.environmentDigest },
  };
}
