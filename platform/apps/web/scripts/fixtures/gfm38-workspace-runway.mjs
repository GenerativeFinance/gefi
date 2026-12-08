import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const evidence = new URL("../../../../docs/financial/evidence/runway-execution-2026-12-07/", import.meta.url);
const read = (file) => readFileSync(new URL(file, evidence));
const write = JSON.parse(read("write.json"));
const reference = JSON.parse(read("api-artifact.json"));
const variants = JSON.parse(readFileSync(new URL("./gfm38-workspace-runway.json", import.meta.url)));
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const scope = write.receipt.scope;
export const versionId = write.receipt.modelVersionId;

const input = (payload) => ({ modelId: write.manifest.body.parameters.modelId, modelVersion: 1, input: payload });
export function fixture(name = "delayed", change = (envelope) => envelope) {
  const variant = variants[name];
  const envelope = name === "delayed" ? { ...reference } : { ...reference, runId: name + "-run", attemptId: name + "-attempt", output: structuredClone(variant?.output) };
  const bytes = Buffer.from(JSON.stringify(change(envelope)));
  const receipt = name === "staleBlocked" ? null : name === "delayed"
    ? { ...write.receipt, artifact: { ...write.receipt.artifact, bytes: bytes.length, sha256: sha(bytes) } }
    : { ...write.receipt, id: name + "-receipt", runId: envelope.runId, attemptId: envelope.attemptId,
      artifact: { ...write.receipt.artifact, bytes: bytes.length, sha256: sha(bytes) } };
  const attempt = { id: envelope.attemptId, runId: envelope.runId, manifestId: envelope.manifestId,
    parentAttemptId: null, createdAt: write.attempt.createdAt };
  const status = variant?.result ?? { status: "passed", reason: "valuation_output_recorded" };
  const response = { attempt, receipt, replayed: false, runId: envelope.runId,
    result: { wire: { ...status, runId: envelope.runId }, attemptId: envelope.attemptId, manifestId: envelope.manifestId } };
  return { request: input(variant?.input ?? write.manifest.body.parameters.input), response, receipt, bytes };
}
export const pinnedReceipt = write.receipt;
