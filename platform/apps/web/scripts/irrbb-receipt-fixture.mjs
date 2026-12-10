import { readFileSync } from "node:fs";
import { buildManifest } from "@gefi/schemas/domain/manifests";
import { bytesDigest, digest } from "@gefi/schemas/domain/common";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const domain = json("../../../domain/examples/experiment-evidence.v1.json");
const run = json("../../../domain/examples/run-manifest.v1.json");
const archived = json("../../../services/quant-engine/tests/reference_studies/irrbb-2026-12-04-observed.json").cases[0];
export const curveHash = (values) => bytesDigest(new TextEncoder().encode(JSON.stringify(values)));
const curveDigest = await curveHash(archived.input.baseCurvePpm);
const policyDigest = await bytesDigest(new TextEncoder().encode(JSON.stringify({
  revision: "behavior-r1", profile: "supplied-periodic-runoff-beta-1.0.0",
  instruments: archived.input.instruments,
})));

// Consumer conformance, not an authorized run or a new quantitative study.
// Metadata dates/revisions are synthetic. Numeric observations are copied from
// the unchanged admitted reference, never represented as a refreshed valuation.
export async function bundle(edit = () => {}) {
  const body = structuredClone(run.manifest.body);
  body.ceilings.artifactBytes = 1024 * 1024;
  body.modelDefinitionId = "model-irrbb-alm-modeler";
  body.modelVersionId = "irrbb-1_0_0";
  body.policies = [policyDigest];
  body.datasets = [{ datasetId: "synthetic-curve", snapshotId: "curve-r1", snapshotDigest: curveDigest,
    schemaDigest: "e".repeat(64), policyDigest }];
  body.parameters = {
    input: structuredClone(archived.input),
    irrbbReceiptContext: {
      schemaVersion: "gefi.irrbb-receipt-context.v1", valuationDate: "2026-12-01", currency: "USD",
      curveSnapshotId: "curve-r1", curveDigest, behavioralPolicyRevision: "behavior-r1",
      behavioralPolicyDigest: policyDigest, behavioralPolicyProfile: "supplied-periodic-runoff-beta-1.0.0",
    },
  };
  edit(body);
  const manifest = structuredClone(await buildManifest(body));
  const plan = structuredClone(domain.plan);
  plan.manifestId = manifest.manifestId;
  const result = structuredClone(domain.result);
  result.manifestId = manifest.manifestId;
  result.configurationDigest = await digest("configuration", body.parameters);
  result.dataVersions = body.datasets.map((d) => d.snapshotId);
  const receipt = { manifest, plan, result, attempt: null, receipts: [] };
  return receipt;
}

export { archived, run };

export async function archivedBundle() {
  const oldBundle = await bundle();
  // Bind the archived observations to the shared attempt and output receipt.
  const bytes = new TextEncoder().encode(JSON.stringify(archived.observed));
  const old = oldBundle.result;
  old.wire.status = "inconclusive";
  old.processExitCode = 0;
  old.startedAt = "2026-12-01T00:00:00Z";
  old.completedAt = "2026-12-01T00:00:01Z";
  old.states.computation = "passed";
  old.attemptId = "attempt-1";
  old.metrics = [
    { id: "eve", value: 777750, unit: "USD minor", denominator: null, interval: null },
    { id: "nii", value: 77000, unit: "USD minor", denominator: null, interval: null },
  ];
  old.artifacts = [{ role: "metrics", receiptId: "receipt-1" }];
  oldBundle.attempt = { ...run.attempt, manifestId: old.manifestId };
  oldBundle.receipts = [{ ...run.receipt, manifestId: old.manifestId, modelVersionId: "irrbb-1_0_0",
    artifact: { id: "archived-reference", mediaType: "application/json", bytes: bytes.length, sha256: await bytesDigest(bytes) } }];
  old.id = "archived-synthetic-consumer-fixture";
  return oldBundle;
}
