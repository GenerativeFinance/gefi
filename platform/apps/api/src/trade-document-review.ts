/** Private GF-M13 source-consumption adapter. No HTTP route, new ledger or approval authority. */
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { authorize, bytesDigest, canonical, digest, Id, Scope, type Admission } from "@gefi/schemas/domain/common";
import { ArtifactIdentity } from "@gefi/schemas/domain/models";
import { OutputReceipt } from "@gefi/schemas/domain/manifests";
import type { createDatasetRepository } from "./dataset-rights.js";
import type { RunManifestServices } from "./run-manifests.js";
import { runProducerCommand } from "./cash-producer.js";

export const tradeReviewVersion = "trade-document-review-1.0.0";
const inputLimit = 2 * 1024 * 1024;
const outputLimit = 4 * 1024 * 1024;
const quant = new URL("../../../services/quant-engine/", import.meta.url);
const declarationSha256 = "ffc226714e045cd335a5d7cf2565849aada436516c0f5edafa1859656c23ce0d";
const Request = z.object({ scope: Scope, snapshotId: Id, sourceReceiptId: Id }).strict();
const Items = z.array(z.json()).max(1000);
/** The declared closed output schema of trade-document-review-1.0.0: every declared field required and no other field,
 * so a worker cannot add an automation, screening or approval claim, or drop the declared source identity and limits. */
export const TradeReviewResult = z.object({ model: z.literal("GF-M13"), modelVersion: z.literal(tradeReviewVersion),
  configurationSha256: z.string(), reviewState: z.literal("draft"), exportApproval: z.literal("not_recorded"),
  ocrExecution: z.literal("not_run"), experimentStatus: z.literal("not_run"),
  documentStatus: z.enum(["review_required", "no_discrepancy_detected"]),
  sourceIdentity: z.literal("caller_declared_ocr_and_page_metadata"), withheldAfterCutoff: Items,
  fieldEvidence: Items, unresolvedFields: Items, findings: Items, pageIntegrity: z.record(z.string(), z.json()),
  reconciliation: z.record(z.string(), z.json()), presentation: z.record(z.string(), z.json()),
  componentVersions: Items, limitations: Items,
}).strict();
export type TradeReviewWorker = {
  sourceDigest: string; environmentDigest: string; configuration: z.infer<typeof ArtifactIdentity>;
  run(bytes: Uint8Array): Promise<Uint8Array>;
};
/** Exact byte pins are loaded once and copied into a private stdlib-only Python package per process. */
export async function createTradeReviewWorker(python: string): Promise<TradeReviewWorker> {
  if (!isAbsolute(python)) throw new Error("trade_review_python_absolute_path_required");
  const runtime = await runProducerCommand(python, ["-I", "-S", "--version"], 4096);
  if (runtime.exitCode !== 0 || !/^Python 3\.(?:1[1-9]|[2-9][0-9])\./.test(runtime.stdout)) throw new Error("trade_review_runtime_unavailable");
  const executableDigest = await bytesDigest(await readFile(python));
  const declarationBytes = await readFile(new URL(`declarations/${tradeReviewVersion}.json`, quant));
  if (await bytesDigest(declarationBytes) !== declarationSha256) throw new Error("trade_review_declaration_changed");
  const declaration = JSON.parse(declarationBytes.toString());
  const pins = [declaration.producer, ...declaration.producer.dependencies] as { path: string; sha256: string }[];
  const modules: [string, Uint8Array][] = [];
  for (const pin of pins) {
    if (!/^services\/quant-engine\/gefi_quant\/[a-z_]+\.py$/.test(pin.path)) throw new Error("trade_review_source_path");
    const content = await readFile(new URL(`../../../${pin.path}`, import.meta.url));
    if (await bytesDigest(content) !== pin.sha256) throw new Error("trade_review_source_changed");
    modules.push([pin.path.split("/").at(-1)!, content]);
  }
  return {
    sourceDigest: await digest("trade-review-module-set-v1", pins),
    configuration: { id: "trade-document-review-1_0_0", sha256: declarationSha256, bytes: declarationBytes.length, mediaType: "application/json" },
    environmentDigest: await digest("trade-review-python-environment-v1", { python: runtime.stdout.trim(), executableDigest, platform: process.platform, arch: process.arch }),
    async run(bytes) {
      if (bytes.byteLength > inputLimit) throw new Error("trade_review_input_limit");
      if (await bytesDigest(await readFile(python)) !== executableDigest) throw new Error("trade_review_python_changed");
      const dir = await mkdtemp(join(tmpdir(), "gefi-trade-review-"));
      try {
        await mkdir(join(dir, "gefi_quant"), { mode: 0o700 });
        await Promise.all(modules.map(([name, content]) => writeFile(join(dir, "gefi_quant", name), content, { mode: 0o600 })));
        const code = "import sys,json;sys.path.insert(0,sys.argv[1]);from gefi_quant.trade_document_review import review_documents;json.dump(review_documents(json.load(sys.stdin)),sys.stdout,allow_nan=False,separators=(',',':'))";
        const execution = await runProducerCommand(python, ["-I", "-S", "-B", "-c", code, dir], outputLimit, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        // Never return stderr: tracebacks may contain private extracted text.
        if (execution.exitCode !== 0) throw new Error("trade_review_execution_failed");
        const output = TradeReviewResult.parse(JSON.parse(execution.stdout));
        return Buffer.from(canonical(output));
      } finally { await rm(dir, { recursive: true, force: true }); }
    },
  };
}

export type TradeReviewSources = {
  /** Current verified owner identity/grants; never an HTTP Admission supplied by a caller. */
  admission(): Promise<Admission>;
  datasets: Pick<ReturnType<typeof createDatasetRepository>, "resolve" | "admitUse">;
  /** Resolve an existing owner-admitted receipt by identity, not caller-declared bytes/digest. */
  receipt(scope: z.infer<typeof Scope>, id: string): Promise<OutputReceipt>;
  readPermittedArtifact: RunManifestServices["readPermittedArtifact"];
};

/** Prepare private draft bytes for S01's existing atomic manifest/attempt/receipt admission.
 * This does not record approval, a successful experiment, an output receipt or durable completion.
 */
export async function prepareTradeDocumentReview(sources: TradeReviewSources, worker: TradeReviewWorker, raw: unknown) {
  const request = Request.parse(raw);
  const preflight = async () => {
    const access = await sources.admission();
    authorize(access, request.scope, "datasets:read"); authorize(access, request.scope, "runs:read");
    const snapshot = await sources.datasets.resolve(request.scope, request.snapshotId);
    if (canonical(snapshot.body.scope) !== canonical(request.scope)) throw new Error("trade_review_source_scope");
    for (const output of ["raw_records", "derived_artifact"] as const) {
      const rights = await sources.datasets.admitUse(request.scope, request.snapshotId, "derived_artifact", output);
      if (rights.status !== "permitted" || rights.boundary !== "tenant" || rights.binding.policyDigest !== snapshot.body.policyDigest ||
          rights.binding.snapshotDigest !== snapshot.snapshotDigest || rights.binding.schemaDigest !== snapshot.body.schemaDigest) throw new Error("trade_review_source_use_denied");
    }
    const receipt = OutputReceipt.parse(await sources.receipt(request.scope, request.sourceReceiptId));
    if (receipt.id !== request.sourceReceiptId || canonical(receipt.scope) !== canonical(request.scope) ||
        receipt.artifact.sha256 !== snapshot.body.contentDigest || receipt.artifact.mediaType !== "application/json" ||
        receipt.artifact.bytes > inputLimit) throw new Error("trade_review_source_binding");
    return { receipt, snapshot };
  };
  const original = await preflight();
  const bytes = Uint8Array.from(await sources.readPermittedArtifact(request.scope, original.receipt.artifact, inputLimit, original.receipt.id));
  if (bytes.length !== original.receipt.artifact.bytes || await bytesDigest(bytes) !== original.snapshot.body.contentDigest) throw new Error("trade_review_source_bytes_changed");
  // A revocation while source bytes were retrieved must prevent native/Python execution.
  const beforeExecution = await preflight();
  if (canonical(beforeExecution) !== canonical(original)) throw new Error("trade_review_source_changed");
  const produced = await worker.run(bytes);
  if (produced.length > outputLimit) throw new Error("trade_review_output_limit");
  const value = TradeReviewResult.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(produced)));
  // Malformed/unexpected worker bytes never become a prepared artifact.
  const final = await preflight();
  if (canonical(final) !== canonical(original)) throw new Error("trade_review_source_changed");
  const resultBytes = Buffer.from(canonical(value));
  const resultDigest = await bytesDigest(resultBytes);
  const artifact = ArtifactIdentity.parse({ id: `trade-review-${resultDigest}`, mediaType: "application/json", bytes: resultBytes.length, sha256: resultDigest });
  return { state: "prepared_private_draft" as const, approval: "not_recorded" as const, artifact, bytes: resultBytes,
    sourceReceiptId: original.receipt.id, sourceSnapshotDigest: original.snapshot.snapshotDigest,
    sourcePolicyDigest: original.snapshot.body.policyDigest, sourceSchemaDigest: original.snapshot.body.schemaDigest,
    sourceArtifactDigest: original.receipt.artifact.sha256, modelVersion: tradeReviewVersion,
    producerDigest: worker.sourceDigest, configuration: worker.configuration, environmentDigest: worker.environmentDigest,
    limitation: "Owner must atomically recheck current grants/rights and bind manifest, attempt and output receipt before admission or release." };
}
