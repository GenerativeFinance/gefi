import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { DOMAIN_VERSION, bytesDigest, canonical, digest, type Admission } from "../packages/schemas/src/domain/common.ts";
import { evaluate, type EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";
import { verifyManifest, type Attempt, type ManifestRepository, type OutputReceipt, type RunManifest } from "../packages/schemas/src/domain/manifests.ts";
import { GFM_ROLE, GFM_SCOPE } from "./gfm-experiment-admission.mts";

/**
 * One admitted GF-M catalogue experiment, exported whole from the financial tier: the manifest,
 * frozen plan, attempt, output receipt, result, the exact report bytes, and the producer, source and
 * environment identities they bind.
 *
 * The bundle records an experiment result in the financial tier's own scope. It is not a project's
 * authorization to use the model. It also carries the tier's publication of the result
 * (`EvidenceRepository.export`). `adoptionInput` previews the verified report and producer bytes locally.
 * The authorized API path, `adoptAdmissionBundle` in apps/api/src/admission-bundle-adoption.ts, takes the
 * original bundle bytes and independently re-admits them in a project. Only an owner or admin's
 * activation (#416) makes the model available there.
 */
export const BUNDLE_VIEW = "gfm-admission-bundle-v1";
export const BUNDLE_MEANING = "registered_catalogue_experiment_result_not_project_authorization";

export type AdmissionBundle = {
  view: typeof BUNDLE_VIEW; meaning: typeof BUNDLE_MEANING;
  experimentId: string; experimentVersion: string; status: string;
  producer: { modelDefinitionId: string; modelVersionId: string; version: string; module: string; path: string; entry: string;
    engine: RunManifest["body"]["engine"] };
  source: { revision: string; digest: string };
  environment: { digest: string; runtime: unknown };
  manifest: RunManifest; plan: ExperimentPlan; criteriaDigest: string; attempt: Attempt; receipt: OutputReceipt; result: ExperimentResult;
  /** The tier's publication of the result (`EvidenceRepository.export`), as `summary.json` lists it. */
  publication: Publication;
  report: { file: string; sha256: string; bytes: number; mediaType: "application/json"; content: string };
  coverage: { evidenceState: string; availability: unknown; admittedVersion: unknown } | null;
};

type Publication = { experimentId: string; experimentVersion: string; attemptId: string; status: string; sourceRevision: string;
  manifestId: string; parentAttemptId: string | null; environmentDigest: string; dataVersions: string[]; configurationDigest: string;
  criteria: ExperimentPlan["criteria"]; metrics: ExperimentResult["metrics"]; limitations: string[]; states: ExperimentResult["states"];
  artifacts: { role: string; sha256: string }[] } & Record<string, unknown>;

type Parameters = { scope: string; experimentId: string; experimentVersion: string; protocolSha256: string;
  producer: { module: string; path: string; version: string; entry: string } };

export async function admissionBundle(opts: {
  runs: ManifestRepository; evidence: EvidenceRepository; context: Admission; resultId: string; report: Buffer; runtime: unknown;
  coverage?: { evidenceState: string; availability: unknown; admittedVersion: unknown };
}): Promise<AdmissionBundle> {
  const { runs, evidence, context } = opts;
  const result = evidence.get(context, opts.resultId);
  const manifest = runs.get(context, result.manifestId);
  const attempt = runs.lineage(context, result.manifestId).find(candidate => candidate.id === result.attemptId);
  const reference = result.artifacts.find(artifact => artifact.role === GFM_ROLE);
  if (!attempt || !reference) throw new Error(`gfm_bundle_lineage:${result.experimentId}`);
  const receipt = runs.receipt(context, reference.receiptId);
  const exported = evidence.export(context, result.id, () => true) as unknown as Publication;
  const plan = { schemaVersion: DOMAIN_VERSION, id: result.experimentId, version: result.experimentVersion, scope: result.scope,
    manifestId: manifest.manifestId, criteria: exported.criteria, requiredArtifactRoles: [GFM_ROLE], requiredSuite: false } as ExperimentPlan;
  const parameters = manifest.body.parameters as Parameters;
  const bundle: AdmissionBundle = {
    view: BUNDLE_VIEW, meaning: BUNDLE_MEANING,
    experimentId: result.experimentId, experimentVersion: result.experimentVersion, status: result.wire.status,
    producer: { modelDefinitionId: manifest.body.modelDefinitionId, modelVersionId: manifest.body.modelVersionId,
      ...parameters.producer, engine: manifest.body.engine },
    source: { revision: manifest.body.sourceRevision, digest: manifest.body.sourceDigest },
    environment: { digest: manifest.body.environmentDigest, runtime: opts.runtime },
    manifest, plan, criteriaDigest: await digest("criteria", plan.criteria), attempt, receipt, result, publication: exported,
    report: { file: `gfm-experiment-${result.experimentId}.json`, sha256: await bytesDigest(opts.report), bytes: opts.report.length,
      mediaType: "application/json", content: opts.report.toString("utf8") },
    coverage: opts.coverage ?? null,
  };
  await verifyAdmissionBundle(bundle);
  return bundle;
}

/** Recompute every identity the bundle carries. Throws `gfm_bundle_<reason>` on the first inconsistency. */
export async function verifyAdmissionBundle(input: unknown): Promise<AdmissionBundle> {
  const bundle = input as AdmissionBundle;
  const fail = (reason: string) => { throw new Error(`gfm_bundle_${reason}`); };
  if (bundle?.view !== BUNDLE_VIEW || bundle.meaning !== BUNDLE_MEANING) fail("view");
  let manifest: RunManifest;
  try { manifest = await verifyManifest(bundle.manifest); } catch { return fail("manifest_digest"); }
  const { body } = manifest;
  const parameters = body.parameters as Parameters;
  const { plan, attempt, receipt, result, report } = bundle;
  const bytes = Buffer.from(report.content, "utf8");
  if (bytes.length !== report.bytes || await bytesDigest(bytes) !== report.sha256
      || receipt.artifact.sha256 !== report.sha256 || receipt.artifact.bytes !== report.bytes) fail("report_digest");
  const parsed = JSON.parse(report.content) as { experimentId?: string; experimentVersion?: string; protocolSha256?: string; modelDefinitionId?: string };
  if (parsed.experimentId !== bundle.experimentId || parsed.experimentVersion !== bundle.experimentVersion
      || parsed.protocolSha256 !== parameters.protocolSha256 || parsed.modelDefinitionId !== body.modelDefinitionId) fail("report_identity");
  if (parameters.scope !== GFM_SCOPE || parameters.experimentId !== bundle.experimentId || body.numericalSemanticsId !== bundle.experimentId
      || parameters.experimentVersion !== bundle.experimentVersion) fail("experiment_identity");
  const producer = bundle.producer;
  if (producer.modelDefinitionId !== body.modelDefinitionId || producer.modelVersionId !== body.modelVersionId
      || canonical(producer.engine) !== canonical(body.engine) || producer.module !== parameters.producer.module
      || producer.path !== parameters.producer.path || producer.version !== parameters.producer.version
      || producer.entry !== parameters.producer.entry
      || producer.modelVersionId !== producer.version.replace(/\./g, "_")) fail("producer_identity");
  if (bundle.source.revision !== body.sourceRevision || bundle.source.digest !== body.sourceDigest
      || bundle.environment.digest !== body.environmentDigest) fail("source_environment");
  if (plan.id !== result.experimentId || plan.version !== result.experimentVersion || plan.manifestId !== manifest.manifestId
      || canonical(plan.scope) !== canonical(body.scope) || canonical(result.scope) !== canonical(body.scope)
      || canonical(receipt.scope) !== canonical(body.scope)) fail("scope_or_plan");
  const criteriaDigest = await digest("criteria", plan.criteria);
  if (bundle.criteriaDigest !== criteriaDigest || result.criteriaDigest !== criteriaDigest) fail("criteria_digest");
  if (result.configurationDigest !== await digest("configuration", body.parameters)) fail("configuration_digest");
  if (attempt.manifestId !== manifest.manifestId || receipt.manifestId !== manifest.manifestId || result.manifestId !== manifest.manifestId
      || attempt.id !== result.attemptId || receipt.attemptId !== attempt.id || attempt.runId !== result.wire.runId
      || receipt.runId !== attempt.runId || attempt.parentAttemptId !== result.parentAttemptId
      || receipt.modelVersionId !== body.modelVersionId
      || !result.artifacts.some(artifact => artifact.role === GFM_ROLE && artifact.receiptId === receipt.id)) fail("lineage");
  if (result.wire.sourceRevision !== body.sourceRevision || result.environmentDigest !== body.environmentDigest) fail("source_environment");
  if (result.wire.status !== bundle.status || evaluate(plan, result.metrics) !== result.wire.status) fail("outcome");
  // The publication is the same result: identities, criteria, metrics, states and the one report digest.
  const published = bundle.publication;
  if (!published || published.experimentId !== result.experimentId || published.experimentVersion !== result.experimentVersion
      || published.attemptId !== result.attemptId || published.status !== result.wire.status
      || published.sourceRevision !== result.wire.sourceRevision || published.manifestId !== manifest.manifestId
      || published.parentAttemptId !== result.parentAttemptId || published.environmentDigest !== result.environmentDigest
      || canonical(published.dataVersions) !== canonical(result.dataVersions) || published.configurationDigest !== result.configurationDigest
      || canonical(published.criteria) !== canonical(plan.criteria) || canonical(published.metrics) !== canonical(result.metrics)
      || canonical(published.states) !== canonical(result.states) || canonical(published.limitations) !== canonical(result.limitations)
      || canonical(published.artifacts) !== canonical([{ role: GFM_ROLE, sha256: report.sha256 }])) fail("publication");
  return bundle;
}

/**
 * Local inspection of the tier's manifest, publication, report bytes and producer bytes read from the
 * checkout being bound, which must be the engine the manifest names. This is not the HTTP request body;
 * `adoptAdmissionBundle` (#425) accepts the original bundle bytes and verifies them independently.
 */
export async function adoptionInput(input: unknown, producer: Uint8Array) {
  const bundle = await verifyAdmissionBundle(input);
  if (await bytesDigest(producer) !== bundle.producer.engine.sha256 || producer.length !== bundle.producer.engine.bytes) {
    throw new Error("gfm_bundle_producer_bytes");
  }
  return { bundle, manifest: bundle.manifest, result: bundle.publication, report: Buffer.from(bundle.report.content, "utf8"),
    producer: Buffer.from(producer) };
}

// `tsx ci/gfm-admission-bundle.mts <bundle.json>...` verifies retrieved bundles and prints their identities.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  for (const path of process.argv.slice(2)) {
    const bundle = await verifyAdmissionBundle(JSON.parse(readFileSync(path, "utf8")));
    console.log(JSON.stringify({ file: path, verified: true, experimentId: bundle.experimentId, status: bundle.status,
      modelVersionId: bundle.producer.modelVersionId, producerVersion: bundle.producer.version, engine: bundle.producer.engine,
      sourceRevision: bundle.source.revision, sourceDigest: bundle.source.digest, environmentDigest: bundle.environment.digest,
      manifestId: bundle.manifest.manifestId, attemptId: bundle.attempt.id, receiptId: bundle.receipt.id, resultId: bundle.result.id,
      reportSha256: bundle.report.sha256, coverage: bundle.coverage }));
  }
}
