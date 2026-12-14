import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";
import { ArtifactIdentity } from "@gefi/schemas/domain/models";

// Reconciles one exact historical scenario input with one selected, already
// authorized valuation result (the existing executeValuation manifest, receipt
// and artifact envelope). Model-agnostic: the reviewed declaration is found by
// the selected version id. Missing terms, absent output and zero stay distinct.
const platformRoot = new URL("../../../../", import.meta.url);
const quant = new URL("services/quant-engine/", platformRoot);
const VALUATION_RESULT_ROLE = "valuation_result";
const VALUATION_DIAGNOSTIC_ROLE = "valuation_diagnostic";
const envelopeSchema = z.object({ runId: z.string(), attemptId: z.string(), manifestId: z.string(),
  modelVersionId: z.string(), output: z.unknown() }).strict();
const selectionSchema = z.object({
  scope: Scope, resultId: z.string().min(1), modelVersionId: z.string().regex(/^[a-z0-9-]+-[0-9]+_[0-9]+_[0-9]+$/),
  historicalInput: z.record(z.string(), z.unknown()),
}).strict();
export type ValuationScenarioSelection = z.infer<typeof selectionSchema>;

/** Server-composed read ports bound to the existing authorized evidence.get,
 * runs.run and evidence.retrieveArtifact. They enforce CURRENT access on every
 * call; this reader grants no permission and runs no model.
 */
export type ValuationScenarioPorts = {
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, runId: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveArtifact(scope: ProjectScope, resultId: string, role: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};

/** A term present in one input and not the other, a declared-missing (null) term against a value, or two different values.
 * `null` against `"0"` or `0` is `missing_term`, never equal: a missing term is not zero. */
export type ScenarioDifference = {
  path: string;
  kind: "absent_in_result" | "absent_in_history" | "missing_term" | "value";
  historical: unknown;
  recorded: unknown;
};

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const fail = (code: string): never => { throw new Error(`valuation_scenario_${code}`); };
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const inputDigest = (input: unknown) => bytesDigest(new TextEncoder().encode(canonical(input)));

function declarationFor(modelVersionId: string) {
  const directory = new URL("declarations/", quant);
  const matches = readdirSync(directory).filter(name => name.endsWith(".json") && !name.endsWith("-example.json")).flatMap(name => {
    const bytes = readFileSync(new URL(name, directory));
    const parsed = JSON.parse(bytes.toString("utf8"));
    return parsed?.producer?.modelVersionId === modelVersionId ? [{ bytes, declaration: parsed }] : [];
  });
  if (matches.length !== 1) fail("declaration_unavailable");
  const { bytes, declaration } = matches[0]!;
  // Older declarations name only the producer path; the reviewed bytes at that path are the identity either way.
  const path = declaration.producer.path;
  if (typeof path !== "string" || !/^services\/quant-engine\/gefi_quant\/[a-z0-9_]+\.py$/.test(path)) fail("declaration_unavailable");
  const producerSha256 = createHash("sha256").update(readFileSync(new URL(path, platformRoot))).digest("hex");
  if (declaration.producer.sha256 !== undefined && declaration.producer.sha256 !== producerSha256) fail("declaration_unavailable");
  return { bytes, declaration, producerSha256 };
}

export function scenarioDifferences(historical: unknown, recorded: unknown, path = "$"): ScenarioDifference[] {
  if (same(historical, recorded)) return [];
  if (historical === null || recorded === null) return [{ path, kind: "missing_term", historical, recorded }];
  if (isObject(historical) && isObject(recorded)) {
    const keys = [...new Set([...Object.keys(historical), ...Object.keys(recorded)])].sort();
    return keys.flatMap(key => {
      const child = `${path}.${key}`;
      if (!Object.hasOwn(recorded, key)) return [{ path: child, kind: "absent_in_result" as const, historical: historical[key], recorded: undefined }];
      if (!Object.hasOwn(historical, key)) return [{ path: child, kind: "absent_in_history" as const, historical: undefined, recorded: recorded[key] }];
      return scenarioDifferences(historical[key], recorded[key], child);
    });
  }
  if (Array.isArray(historical) && Array.isArray(recorded)) {
    return Array.from({ length: Math.max(historical.length, recorded.length) }, (_, index) => {
      const child = `${path}[${index}]`;
      if (index >= recorded.length) return [{ path: child, kind: "absent_in_result" as const, historical: historical[index], recorded: undefined }];
      if (index >= historical.length) return [{ path: child, kind: "absent_in_history" as const, historical: undefined, recorded: recorded[index] }];
      return scenarioDifferences(historical[index], recorded[index], child);
    }).flat();
  }
  return [{ path, kind: "value", historical, recorded }];
}

export async function reconcileValuationScenario(ports: ValuationScenarioPorts, rawSelection: ValuationScenarioSelection) {
  const selected = selectionSchema.parse(rawSelection);
  const { bytes: declarationBytes, declaration, producerSha256 } = declarationFor(selected.modelVersionId);
  const result = ExperimentResult.parse(await ports.getResult(selected.scope, selected.resultId));
  if (result.id !== selected.resultId || !same(result.scope, selected.scope)) fail("result_identity");
  const run = await ports.getRun(selected.scope, result.wire.runId);
  const manifest = await verifyManifest(run.manifest);
  const { body } = manifest;
  const attempt = run.attempts.map(a => Attempt.parse(a)).find(a => a.id === result.attemptId);
  if (!attempt || attempt.manifestId !== manifest.manifestId || attempt.runId !== result.wire.runId
    || attempt.parentAttemptId !== result.parentAttemptId || result.manifestId !== manifest.manifestId
    || !same(body.scope, selected.scope)) fail("lineage");
  if (body.modelDefinitionId !== declaration.modelDefinitionId || body.modelVersionId !== selected.modelVersionId
    || body.engine.sha256 !== producerSha256 || body.engine.mediaType !== "text/x-python") fail("model_identity");
  if (result.environmentDigest !== body.environmentDigest || result.wire.sourceRevision !== body.sourceRevision
    || result.configurationDigest !== await digest("configuration", body.parameters)) fail("provenance");
  const configuration = ArtifactIdentity.parse(body.parameters.configuration);
  if (configuration.sha256 !== await bytesDigest(declarationBytes) || configuration.bytes !== declarationBytes.length
    || configuration.mediaType !== "application/json") fail("declaration_identity");
  const recorded = body.parameters.input;
  if (!isObject(recorded)) fail("recorded_input");
  const differences = scenarioDifferences(selected.historicalInput, recorded);

  // Output availability comes from the result and its receipt, never from a default value.
  const reference = result.artifacts.find(a => a.role === VALUATION_RESULT_ROLE)
    ?? result.artifacts.find(a => a.role === VALUATION_DIAGNOSTIC_ROLE);
  let output: { availability: "available" | "diagnostic"; receiptId: string; artifactSha256: string; value: unknown }
    | { availability: "unavailable"; receiptId: null; artifactSha256: null; value: null };
  if (!reference) {
    if (result.wire.status === "passed") fail("receipt_missing");
    output = { availability: "unavailable", receiptId: null, artifactSha256: null, value: null };
  } else {
    if ((reference.role === VALUATION_RESULT_ROLE) !== (result.wire.status === "passed")) fail("receipt_role");
    const { receipt: rawReceipt, bytes } = await ports.retrieveArtifact(selected.scope, result.id, reference.role);
    const receipt = OutputReceipt.parse(rawReceipt);
    if (receipt.id !== reference.receiptId || !same(receipt.scope, selected.scope) || receipt.manifestId !== manifest.manifestId
      || receipt.modelVersionId !== selected.modelVersionId || receipt.attemptId !== result.attemptId
      || receipt.runId !== result.wire.runId) fail("receipt_identity");
    if (bytes.byteLength > Math.min(body.ceilings.artifactBytes, 4 * 1024 * 1024) || receipt.artifact.bytes !== bytes.byteLength
      || receipt.artifact.sha256 !== await bytesDigest(bytes) || receipt.artifact.mediaType !== "application/json") fail("artifact_identity");
    const envelope = envelopeSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (envelope.runId !== receipt.runId || envelope.attemptId !== receipt.attemptId || envelope.manifestId !== manifest.manifestId
      || envelope.modelVersionId !== selected.modelVersionId) fail("artifact_binding");
    output = { availability: reference.role === VALUATION_RESULT_ROLE ? "available" : "diagnostic",
      receiptId: receipt.id, artifactSha256: receipt.artifact.sha256, value: envelope.output };
  }
  // Recheck current evidence permission after a possibly delayed byte read.
  if (!same(await ports.getResult(selected.scope, selected.resultId), result)) fail("result_changed");
  return immutable({
    resultId: result.id, runId: result.wire.runId, attemptId: result.attemptId, manifestId: manifest.manifestId,
    modelVersionId: selected.modelVersionId, sourceRevision: body.sourceRevision, engineSha256: body.engine.sha256,
    declarationSha256: configuration.sha256,
    status: result.wire.status, reason: result.wire.reason,
    input: { match: differences.length === 0 ? "exact" as const : "differs" as const,
      historicalSha256: await inputDigest(selected.historicalInput), recordedSha256: await inputDigest(recorded), differences },
    output,
  });
}
