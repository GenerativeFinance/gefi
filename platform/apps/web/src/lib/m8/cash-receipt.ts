import { EvidenceSchema, Int64Schema } from "@gefi/schemas";
import { CashResultV1 } from "@gefi/schemas/financial-cash-v1";
import { z } from "zod";

export const CASH_FILE_LIMIT = 4 * 1024 * 1024;
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const scope = z.object({ tenantId: id, projectId: id });
const artifactRef = z.object({
  id,
  sha256: digest,
  bytes: z.number().int().min(1).max(CASH_FILE_LIMIT),
});
const context = z.object({
  modelId: z.uuid(),
  modelVersion: z.number().int().positive().safe(),
  projectId: id,
  scenarioId: z.uuid(),
});
const currency = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  minorDigits: z.number().int().min(0).max(6),
});
const minor = Int64Schema;
const crossing = z.discriminatedUnion("status", [
  z.object({ status: z.literal("observed"), date: z.iso.date() }),
  z.object({ status: z.literal("not_reached"), date: z.null() }),
]);
const period = z.object({
  startDate: z.iso.date(),
  endExclusive: z.iso.date(),
  openingMinor: minor,
  inflowsMinor: minor,
  outflowsMinor: minor,
  closingMinor: minor,
});

// Read projections of the owner response. Admission and the full wire schema stay with their owners.
const runRecord = z.object({
  runId: z.uuid(),
  input: context.extend({ input: currency }),
  manifest: z.object({
    manifestId: digest,
    body: z.object({
      scope,
      modelDefinitionId: id,
      modelVersionId: id,
      parameters: context,
      sourceRevision: z.string().regex(/^[a-f0-9]{40}$/),
      sourceDigest: digest,
      environmentDigest: digest,
    }),
  }),
  attempt: z.object({ id, runId: id, manifestId: digest }),
  receipt: z
    .object({
      id,
      scope,
      runId: id,
      attemptId: id,
      manifestId: digest,
      modelVersionId: id,
      artifact: artifactRef.extend({
        mediaType: z.literal("application/json"),
      }),
    })
    .nullable(),
  artifact: artifactRef.extend({ uri: z.string() }).nullable(),
  wire: EvidenceSchema,
  assurance: z.object({
    computation: z.enum(["passed", "failed", "blocked"]),
    proof: z.enum(["not_run", "blocked"]),
    privacy: z.literal("not_run"),
    review: z.literal("unreviewed"),
  }),
});

const cashArtifact = z.object({
  schemaVersion: z.literal("gefi.financial-result.v1"),
  scope,
  runId: id,
  attemptId: id,
  manifestId: digest,
  sourceRevision: z.string().regex(/^[a-f0-9]{40}$/),
  engineDigest: digest,
  environmentDigest: digest,
  result: currency.extend({
    numericsVersion: z.literal("cashflow-1.0.0"),
    startDate: z.iso.date(),
    endExclusive: z.iso.date(),
    periods: z.array(period).min(1).max(600),
    staticRunway: CashResultV1.shape.staticRunway.optional(),
    thresholdCrossing: crossing,
    zeroCashCrossing: crossing,
    reconciliationResidualMinor: minor,
  }),
});

type CashArtifact = z.infer<typeof cashArtifact>;
type RunRecord = z.infer<typeof runRecord>;
type ReceiptCheck =
  | {
      kind: "match";
      run: RunRecord;
      artifact: CashArtifact;
      bytes: ArrayBuffer;
    }
  | { kind: "unavailable"; status: "failed" | "blocked"; reason: string }
  | { kind: "error"; message: string };

function sameScope(a: z.infer<typeof scope>, b: z.infer<typeof scope>) {
  return a.tenantId === b.tenantId && a.projectId === b.projectId;
}
function sameContext(a: z.infer<typeof context>, b: z.infer<typeof context>) {
  return (
    a.modelId === b.modelId &&
    a.modelVersion === b.modelVersion &&
    a.projectId === b.projectId &&
    a.scenarioId === b.scenarioId
  );
}
function parseBytes(bytes: ArrayBuffer) {
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
function invalid(message: string): ReceiptCheck {
  return { kind: "error", message };
}

export async function checkCashReceipt(
  runFile: File,
  artifactFile: File | null,
): Promise<ReceiptCheck> {
  if (
    runFile.size > CASH_FILE_LIMIT ||
    (artifactFile?.size ?? 0) > CASH_FILE_LIMIT
  )
    return invalid("Each file must be at most 4 MiB.");
  let raw: unknown;
  try {
    raw = parseBytes(await runFile.arrayBuffer());
  } catch {
    return invalid("The run record must be readable UTF-8 JSON.");
  }
  const parsed = runRecord.safeParse(raw);
  if (!parsed.success)
    return invalid("The run record is missing required cash receipt fields.");
  const run = parsed.data;
  const { body, manifestId } = run.manifest;
  if (
    run.wire.runId !== run.runId ||
    run.attempt.runId !== run.runId ||
    run.attempt.manifestId !== manifestId ||
    run.wire.sourceRevision !== body.sourceRevision ||
    run.wire.status !== run.assurance.computation ||
    !sameContext(run.input, body.parameters) ||
    run.input.projectId !== body.scope.projectId ||
    body.modelVersionId !== `${run.input.modelId}-v${run.input.modelVersion}`
  ) {
    return invalid(
      "Run, project, model version or manifest identities disagree.",
    );
  }
  const { artifact: ref, receipt } = run;
  if (run.assurance.computation !== "passed") {
    return ref || receipt
      ? invalid("A failed or blocked run cannot have an output receipt.")
      : {
          kind: "unavailable",
          status: run.assurance.computation,
          reason: run.wire.reason ?? "No output was recorded.",
        };
  }
  if (
    !ref ||
    !receipt ||
    !sameScope(receipt.scope, body.scope) ||
    receipt.runId !== run.runId ||
    receipt.attemptId !== run.attempt.id ||
    receipt.manifestId !== manifestId ||
    receipt.modelVersionId !== body.modelVersionId ||
    receipt.artifact.id !== ref.id ||
    receipt.artifact.sha256 !== ref.sha256 ||
    receipt.artifact.bytes !== ref.bytes ||
    ref.uri !== `/v1/financial/cash-runs/${run.runId}/artifact`
  ) {
    return invalid("The run record and output receipt disagree.");
  }
  if (!artifactFile)
    return invalid("Choose the output artifact named by the receipt.");
  if (artifactFile.size !== ref.bytes)
    return invalid("Artifact byte length differs from the receipt.");
  const bytes = await artifactFile.arrayBuffer();
  const buffer = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = Array.from(buffer, (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
  if (sha256 !== ref.sha256)
    return invalid("Artifact SHA-256 differs from the receipt.");
  let payload: unknown;
  try {
    payload = parseBytes(bytes);
  } catch {
    return invalid("The artifact must be readable UTF-8 JSON.");
  }
  const output = cashArtifact.safeParse(payload);
  if (!output.success)
    return invalid("The artifact is missing required exact financial values.");
  const artifact = output.data;
  if (
    !sameScope(artifact.scope, body.scope) ||
    artifact.runId !== run.runId ||
    artifact.attemptId !== run.attempt.id ||
    artifact.manifestId !== manifestId ||
    artifact.sourceRevision !== body.sourceRevision ||
    artifact.engineDigest !== body.sourceDigest ||
    artifact.environmentDigest !== body.environmentDigest ||
    artifact.result.currency !== run.input.input.currency ||
    artifact.result.minorDigits !== run.input.input.minorDigits
  ) {
    return invalid(
      "Artifact scope, source, currency or run identity differs from the record.",
    );
  }
  return { kind: "match", run, artifact, bytes };
}
