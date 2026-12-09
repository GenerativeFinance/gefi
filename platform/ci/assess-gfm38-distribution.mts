// Inspection-only reproduction of the retained GF-M38 bundle with its provenance notice.
// Requires Git history for the pinned revisions and GNU tar. No publishing or granting.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assessDistribution, type ComponentInventory, type PackageScan } from "../packages/schemas/src/domain/components.ts";
import { bytesDigest, DOMAIN_VERSION } from "../packages/schemas/src/domain/common.ts";
import { adoptionInput } from "./gfm-admission-bundle.mts";

const platform = fileURLToPath(new URL("../", import.meta.url));
const sourceRepository = "https://github.com/GenerativeFinance/gefi";
const retainedAt = "6625746095e8f4ce96f0085d9c2d002ed41f4d4f";
const sourcePath = "platform/ci/fixtures/gfm-admission-GF-M38.json";
const evidenceName = "GF-M38.json";
const noticeName = "NOTICE.txt";
const gitBytes = (revision: string, path: string) =>
  execFileSync("git", ["show", `${revision}:${path}`], { cwd: platform });

const retained = gitBytes(retainedAt, sourcePath);
const input = JSON.parse(retained.toString("utf8"));
const evidenceRevision = "eba7d6e4d614d648ef9e279d142485987cde373e";
const producerPath = "platform/services/quant-engine/gefi_quant/runway.py";
const producer = gitBytes(evidenceRevision, producerPath);
const { bundle } = await adoptionInput(input, producer);
if (bundle.experimentId !== "GF-M38" || bundle.source.revision !== evidenceRevision ||
    `platform/${bundle.producer.path}` !== producerPath || bundle.manifest.body.datasets.length ||
    bundle.result.dataVersions.length) throw new Error("unexpected_gfm38_source_or_dataset_binding");

const notice = readFileSync(new URL("../compliance/evidence/gfm38-package/NOTICE.txt", import.meta.url));
if (!notice.length) throw new Error("gfm38_provenance_notice_empty");
const scope = bundle.manifest.body.scope;
const componentId = "gfm38-synthetic-admission-evidence";
const admission = { subjectId: "local-inspection-fixture", tenantId: scope.tenantId,
  projectIds: [scope.projectId], permissions: ["artifacts:publish"] };
const rights = { decision: () => undefined, datasetPolicy: () => undefined };
const directory = mkdtempSync(join(tmpdir(), "gefi-gfm38-package-"));

async function archive(name: string, paths: string[]): Promise<PackageScan> {
  const path = join(directory, name);
  execFileSync("tar", ["--format=ustar", "--mtime=@0", "--owner=0", "--group=0", "--numeric-owner",
    "--mode=0644", "-cf", path, "-C", directory, "--", ...paths]);
  const files = execFileSync("tar", ["-tf", path], { encoding: "utf8" }).trim().split("\n");
  const bytes = readFileSync(path);
  return {
    artifactDigest: await bytesDigest(bytes),
    artifactBytes: bytes.length,
    files: await Promise.all(files.map(async (name) => {
      const member = execFileSync("tar", ["-xOf", path, "--", name]);
      return { path: name, sha256: await bytesDigest(member), bytes: member.length };
    })),
  };
}

try {
  writeFileSync(join(directory, evidenceName), retained);
  writeFileSync(join(directory, noticeName), notice);
  // Declare expected members from verified source bytes, independently of the tar scan.
  const evidenceDigest = await bytesDigest(retained);
  const noticeDigest = await bytesDigest(notice);
  const candidate = await archive("gfm38.tar", [evidenceName, noticeName]);
  const inventory: ComponentInventory = {
    schemaVersion: DOMAIN_VERSION,
    id: "gfm38-admission-inspection-v1",
    sourceRevision: retainedAt,
    candidate: { id: "gfm38-admission-evidence-tar", sha256: candidate.artifactDigest,
      bytes: candidate.artifactBytes, mediaType: "application/x-tar" },
    components: [{
      id: componentId, name: "GF-M38 synthetic experiment admission", kind: "public_evidence",
      version: bundle.experimentVersion, scope,
      source: { repository: sourceRepository, revision: retainedAt, artifactDigest: evidenceDigest, path: sourcePath },
      payloadPaths: [evidenceName], embeddedIn: null, softwareLicenseExpression: null,
      requiredTexts: [{ path: noticeName, sha256: noticeDigest, role: "notice" }],
      intendedUses: ["publish_evidence"], rightsDecisionId: null, datasetPolicyDigest: null,
      limitations: ["Contains a synthetic result envelope. Publication requires a separate candidate-bound content decision."],
    }],
    files: [
      { path: evidenceName, sha256: evidenceDigest, bytes: retained.length, componentIds: [componentId] },
      { path: noticeName, sha256: noticeDigest, bytes: notice.length, componentIds: [componentId] },
    ],
  };
  const now = new Date().toISOString();
  // Bind each negative fixture to its own tar identity so the test isolates member validation.
  const assessVariant = (scan: PackageScan) => assessDistribution({
    ...inventory,
    candidate: { ...inventory.candidate, sha256: scan.artifactDigest, bytes: scan.artifactBytes },
  }, { scan: async () => scan }, rights, now, admission);

  const result = await assessDistribution(inventory, { scan: async () => candidate }, rights, now, admission);
  const withoutNotice = await assessVariant(await archive("without-notice.tar", [evidenceName]));

  // Simulate an assembly step rewriting the admission envelope while keeping both paths and member lengths.
  const changed = Buffer.from(retained);
  const last = changed.length - 1;
  if (changed[last] !== 0x0a) throw new Error("expected_retained_json_trailing_newline");
  changed[last] = 0x20;
  writeFileSync(join(directory, evidenceName), changed);
  const changedPayload = await assessVariant(await archive("changed-payload.tar", [evidenceName, noticeName]));

  if (result.status !== "blocked" || result.failures.length !== 1 ||
      result.failures[0].reason !== "exact_component_rights_unresolved_or_prohibited" ||
      !withoutNotice.failures.some((failure) => failure.componentId === componentId &&
        failure.reason === "required_license_notice_or_attribution_missing") ||
      !withoutNotice.failures.some((failure) => failure.reason === "declared_file_absent_from_artifact")) {
    throw new Error("unexpected_gfm38_assessment");
  }
  if (!changedPayload.failures.some((failure) => failure.reason === "uninventoried_or_changed_packaged_file")) {
    throw new Error("gfm38_changed_payload_not_detected");
  }
  console.log(JSON.stringify({
    inventory,
    retainedReport: { sourceRevision: evidenceRevision, producerPath, producerVersion: bundle.producer.version,
      producerSha256: bundle.producer.engine.sha256, reportSha256: bundle.report.sha256,
      reportBytes: bundle.report.bytes, receiptId: bundle.receipt.id },
    result,
    withoutNotice,
    changedPayload,
  }, null, 2));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
