import { z } from "zod";

export const transactionModels = {
  merger: {
    label: "Merger Model",
    definitionId: "model-merger-model",
    versionId: "merger-1_0_0",
    tag: "merger-1.0.0",
    experiment: "GF-M21",
  },
  accretion: {
    label: "Accretion / Dilution",
    definitionId: "model-accretion-dilution",
    versionId: "accretion-dilution-1_0_0",
    tag: "accretion-dilution-1.0.0",
    experiment: "GF-M22",
  },
} as const;

const integer = z.string().regex(/^-?\d{1,128}$/);
const ratio = z.object({ numerator: integer, denominator: z.string().regex(/^[1-9]\d{0,127}$/) });
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const uuid = z.uuid();
const status = z.enum(["passed", "failed", "blocked"]);

export const transactionVersion = z.object({
  version: z.object({
    id: z.string(), version: z.string(), definitionId: z.string(),
    acceptedEvidenceIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)),
  }),
  execution: z.discriminatedUnion("status", [
    z.object({ status: z.literal("available"), activationId: uuid }),
    z.object({ status: z.literal("blocked"), reason: z.string() }),
  ]).optional(),
});

export const transactionRun = z.object({
  runId: sha256,
  attempt: z.object({ id: uuid, manifestId: sha256 }),
  result: z.object({ wire: z.object({ status, reason: z.string() }) }),
  receipt: z.object({ id: uuid, artifact: z.object({ sha256, bytes: z.number().int().max(4_194_304).positive() }) }).nullable(),
});

const merger = z.object({
  computationStatus: z.enum(["computed_provisional", "blocked_purchase_accounting_review", "blocked_insufficient_funding"]),
  cashUsesMinor: integer.optional(),
  sourcesMinor: integer.optional(),
  fundingGapMinor: integer.optional(),
  newUnitsExact: ratio.optional(),
  weightedAverageUnitsExact: ratio.optional(),
  periodFinancingExpenseExactMinor: ratio.optional(),
  proFormaNetIncomeExactMinor: ratio.optional(),
  ownedPeriodFraction: ratio,
  closingBalanceSheet: z.object({
    cashMinor: integer, debtMinor: integer, equityMinor: integer, residualMinor: integer,
  }).nullable().optional(),
  purchaseAllocation: z.object({ considerationMinor: integer }).passthrough(),
});
export const transactionInputs = z.object({
  newDebtMinor: integer,
  existingCashUseMinor: integer,
  financingFeesMinor: integer,
  allocation: z.object({ cashConsiderationMinor: integer, stockFairValueMinor: integer }),
});
const eps = z.object({
  standalone: ratio,
  proForma: ratio,
  absoluteChange: ratio,
  relativeChange: ratio.nullable(),
  relativeChangeStatus: z.enum(["defined", "undefined_zero_baseline", "undefined_negative_baseline"]),
});

export const transactionArtifact = z.object({
  runId: sha256, attemptId: uuid, manifestId: sha256, modelVersionId: z.string(),
  output: merger.partial().extend({
    modelVersion: z.string(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    minorDigits: z.number().int().min(0).max(6),
    merger: merger.optional(),
    eps: eps.nullable().optional(),
  }),
});

type Ratio = z.infer<typeof ratio>;
export function formatRatio(value: Ratio | undefined) {
  if (!value) return "Unavailable";
  return value.denominator === "1" ? value.numerator : `${value.numerator} / ${value.denominator}`;
}

export function mergerEps(income: Ratio | undefined, shares: Ratio | undefined) {
  if (!income || !shares || BigInt(shares.numerator) <= 0n) return undefined;
  const numerator = BigInt(income.numerator) * BigInt(shares.denominator);
  const denominator = BigInt(income.denominator) * BigInt(shares.numerator);
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b) [a, b] = [b, a % b];
  return { numerator: (numerator / a).toString(), denominator: (denominator / a).toString() };
}
