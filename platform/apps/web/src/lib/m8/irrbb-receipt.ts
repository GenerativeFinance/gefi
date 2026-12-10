import { Digest, Id, immutable } from "@gefi/schemas/domain/common";
import { z } from "zod";
import type { ExperimentReceipt } from "./experiment-receipt";

// A model-local read projection within existing manifest.parameters, not an
// execution/admission contract. Historical records are never backfilled.
const contextSchema = z.object({
  schemaVersion: z.literal("gefi.irrbb-receipt-context.v1"),
  valuationDate: z.iso.date(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  curveSnapshotId: Id,
  curveDigest: Digest,
  behavioralPolicyRevision: Id,
  behavioralPolicyDigest: Digest,
  behavioralPolicyProfile: z.string().min(1),
}).strict();
const inputSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  periodsPerYear: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(12)]),
  baseCurvePpm: z.array(z.number().int().min(-50_000).max(500_000)).min(1).max(120),
  niiHorizonPeriods: z.number().int().positive().nullable().optional(),
  balanceSheetTreatment: z.string(),
});

export function irrbbReceiptView(receipt: ExperimentReceipt) {
  const body = receipt.manifest.body;
  if (body.modelDefinitionId !== "model-irrbb-alm-modeler") return null;
  const context = contextSchema.safeParse(body.parameters.irrbbReceiptContext);
  const input = inputSchema.safeParse(body.parameters.input);
  if (!context.success || !input.success) return {
    status: "unavailable" as const,
    reason: "This retained record lacks a complete versioned ALM input binding. Current curve or policy selections cannot supply historical facts.",
  };
  const c = context.data;
  const i = input.data;
  if (body.modelVersionId !== "irrbb-1_0_0" || i.currency !== c.currency ||
      !body.datasets.some((d) => d.snapshotId === c.curveSnapshotId && d.snapshotDigest === c.curveDigest) ||
      !body.policies.includes(c.behavioralPolicyDigest)) return {
    status: "unavailable" as const,
    reason: "ALM version, currency, curve snapshot or policy digest disagrees with the retained manifest.",
  };
  const supported = c.behavioralPolicyProfile === "supplied-periodic-runoff-beta-1.0.0" &&
    ["run_off", "constant_balance_sheet"].includes(i.balanceSheetTreatment);
  const horizon = i.niiHorizonPeriods;
  const horizonAvailable = horizon != null && horizon <= i.baseCurvePpm.length;
  return immutable({
    status: "bound" as const,
    manifestId: receipt.manifest.manifestId,
    ...c,
    periodsPerYear: i.periodsPerYear,
    niiHorizonPeriods: horizon ?? null,
    balanceSheetTreatment: i.balanceSheetTreatment,
    supportsComparison: supported && horizonAvailable,
    eve: supported ? `Full runoff on a ${i.baseCurvePpm.length}-period curve grid` : "Unavailable: unsupported behavioral policy",
    nii: !supported ? "Unavailable: unsupported behavioral policy" :
      !horizonAvailable ? "Unavailable: NII horizon not recorded or outside the supplied curve" :
        `${horizon} periods · ${i.balanceSheetTreatment.replaceAll("_", " ")}`,
    policy: supported ? "Supported supplied-assumption profile; approval not assessed" : "Unsupported behavioral policy",
  });
}
