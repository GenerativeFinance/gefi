import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { adoptionInput as adoptionBytes, verifyAdmissionBundle } from "../packages/schemas/src/domain/admission-bundle.ts";

/**
 * #1262 PR 1: the admission bundle's builder, verifier, types and constants live in
 * `@gefi/schemas/domain/admission-bundle` (packages/schemas/src/domain/admission-bundle.ts). This module re-exports
 * them unchanged for its existing importers, the workflow step and docs, and keeps the CLI below.
 */
export { BUNDLE_MEANING, BUNDLE_VIEW, admissionBundle, verifyAdmissionBundle, type AdmissionBundle } from "../packages/schemas/src/domain/admission-bundle.ts";

/** As before the move: the verified bundle plus the report and producer bytes as Node Buffers. */
export async function adoptionInput(input: unknown, producer: Uint8Array) {
  const inspected = await adoptionBytes(input, producer);
  return { ...inspected, report: Buffer.from(inspected.report), producer: Buffer.from(inspected.producer) };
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
