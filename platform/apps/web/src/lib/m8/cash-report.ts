import { digest } from "@gefi/schemas/domain/common";
import { verifyManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import type { checkCashReceipt } from "./cash-receipt";

export type MatchedCashReceipt = Extract<
  Awaited<ReturnType<typeof checkCashReceipt>>,
  { kind: "match" }
>;

export const cashReportSettings = z.object({
  purpose: z.enum(["Cash planning", "Threshold review"]),
  audience: z.enum(["Finance team", "Board review"]),
  classification: z.enum(["unconfirmed", "synthetic"]),
});

const manifestSource = z.object({ manifest: z.unknown() });
const artifactSource = z.object({
  input: z.record(z.string(), z.json()),
  result: z.record(z.string(), z.json()),
});

export async function prepareCashReport(
  record: File,
  receipt: MatchedCashReceipt,
  settings: z.infer<typeof cashReportSettings>,
) {
  const { run, artifact } = receipt;
  const { manifest: rawManifest } = manifestSource.parse(
    JSON.parse(await record.text()),
  );
  const manifest = await verifyManifest(rawManifest);
  const source = artifactSource.parse(
    JSON.parse(new TextDecoder().decode(receipt.bytes)),
  );
  const inputDigest = await digest("cash-input-v1", source.input);
  if (
    !run.receipt ||
    manifest.manifestId !== artifact.manifestId ||
    inputDigest !== manifest.body.parameters.inputDigest ||
    inputDigest !==
      (await digest("cash-input-v1", manifest.body.parameters.input))
  ) {
    throw new Error(
      "Report assumptions do not match the supplied manifest and artifact.",
    );
  }

  return {
    reportKind: "local cash report",
    state: "private local draft",
    review: "unreviewed",
    sharingAuthorization: "unavailable",
    ...settings,
    source: {
      scope: artifact.scope,
      modelDefinitionId: manifest.body.modelDefinitionId,
      modelVersionId: manifest.body.modelVersionId,
      scenarioId: run.input.scenarioId,
      runId: artifact.runId,
      attemptId: artifact.attemptId,
      receiptId: run.receipt.id,
      artifact: run.receipt.artifact,
      manifestId: manifest.manifestId,
      sourceRevision: artifact.sourceRevision,
      engineDigest: artifact.engineDigest,
      environmentDigest: artifact.environmentDigest,
      inputDigest,
    },
    methodology: {
      calculation: artifact.result.numericsVersion,
      periodBasis: "UTC, end date exclusive",
      amountBasis: "signed integer strings in the stated currency minor unit",
      basis: "exact values from the supplied cash artifact",
    },
    assumptions: source.input,
    result: { ...artifact.result, ...source.result },
  } as const;
}

export type CashReport = Awaited<ReturnType<typeof prepareCashReport>>;
