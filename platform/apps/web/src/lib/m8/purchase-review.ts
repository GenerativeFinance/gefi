import { z } from "zod";
import { Digest, Id, Revision } from "@gefi/schemas/domain/common";

export const purchaseReviewHref = "/evaluation/owner-reference?profile=purchase-price-allocation";
export const purchaseSources = {
  allocation: { label: "Allocation", profile: "purchase-allocation-2026-12-04", version: "purchase-allocation-1.0.0", sha: "780e9af1c659ee77c94f5243a76b9af6d956e92c1495bcc1cdeffa70e9643ed6" },
  stepup: { label: "Book-to-fair-value step-up", profile: "purchase-allocation-stepup-2026-12-04", version: "purchase-allocation-stepup-1.0.0", sha: "913838460e35eaff21cd6ecbc784286d31198b253f7975f40cff63294abdc34f" },
  journals: { label: "Proposed journals", profile: "purchase-journals-2026-12-04", version: "purchase-policy-journals-1.0.0", sha: "fde0a6559c06847e709dc123f2929f006cb4273d888ec3b2b947fc6287874a29" },
} as const;
export type PurchaseStudy = keyof typeof purchaseSources;

const minor = z.string().regex(/^(0|-?[1-9]\d*)$/);
const amount = minor.nullable();
const context = {
  currency: z.string().regex(/^[A-Z]{3}$/),
  minorDigits: z.number().int().min(0).max(6),
};
const day = z.iso.date();
const status = z.object({ ...context, model: z.literal("GF-M28"), computationStatus: Id, experimentStatus: Id });
const namedAsset = z.object({ id: Id, fairValueMinor: amount });
const allocationInput = z.object({
  ...context, valuationDate: day, amortizationStartDate: day,
  cashConsiderationMinor: minor, stockFairValueMinor: minor, contingentFairValueMinor: minor,
  noncontrollingFairValueMinor: minor, previousInterestFairValueMinor: minor,
  transactionExpenseMinor: minor, deferredTaxLiabilityMinor: minor,
  assets: z.array(namedAsset.extend({ taxBaseMinor: minor, usefulLifeMonths: z.number().int().positive().nullable() })),
  liabilities: z.array(namedAsset),
});
const charge = z.object({ date: day, chargeMinor: minor, closingBookMinor: minor });
const allocation = status.extend({
  modelVersion: z.literal(purchaseSources.allocation.version),
  considerationMinor: minor, measurementTotalMinor: minor, netIdentifiableAssetsMinor: amount,
  signedResidualMinor: amount, goodwillMinor: amount, bargainAmountRequiringReviewMinor: amount,
  allocationResidualMinor: amount, transactionExpenseExcludedFromConsiderationMinor: minor,
  assets: z.array(namedAsset.extend({ schedule: z.array(charge), amortizationResidualMinor: minor })),
  unresolvedValuationIds: z.array(Id), journalStatus: Id,
});
const stepupInput = z.object({
  allocation: allocationInput, bookDeferredTaxLiabilityMinor: minor, bookEquityMinor: minor,
  bookAssets: z.array(z.object({ id: Id, bookValueMinor: amount, remainingLifeMonths: z.number().int().positive().nullable() })),
  bookLiabilities: z.array(z.object({ id: Id, bookValueMinor: amount })),
});
const period = z.object({
  date: day, fairValueChargeMinor: minor, standaloneBookChargeMinor: minor,
  incrementalChargeMinor: minor, cumulativeIncrementalChargeMinor: minor,
});
const stepup = status.extend({
  modelVersion: z.literal(purchaseSources.stepup.version),
  purchaseAllocation: allocation, unresolvedBookIds: z.array(Id), taxTreatment: Id,
  bookNetIdentifiableMinor: minor.optional(), fairValueNetAdjustmentMinor: minor.optional(),
  goodwillBridgeResidualMinor: amount, chargeBridgeResidualMinor: minor.optional(),
  assetBookSchedules: z.array(z.object({ id: Id, schedule: z.array(charge) })).optional(),
  months: z.array(period).nullable(),
});
const journal = z.object({
  id: Id, date: day, journalStatus: z.enum(["proposed_requires_authorized_review", "no_adjustment_zero"]),
  debitTotalMinor: minor, creditTotalMinor: minor, residualMinor: minor,
  lines: z.array(z.object({ account: z.string().min(1), debitMinor: minor, creditMinor: minor })),
});
const journals = status.extend({
  modelVersion: z.literal(purchaseSources.journals.version),
  purchaseAccountingStepup: stepup, reviewStatus: Id, taxJournalPolicy: Id,
  detail: z.union([z.string(), z.array(z.string())]).optional(),
  openingAdjustmentJournal: journal.nullable(), closingExpenseJournals: z.array(journal).nullable(),
  incrementalAmortizationJournals: z.array(journal).nullable(),
});
const refusal = z.object({ errorCode: Id, field: z.string() });
const archive = z.object({
  profile: Id, status: z.literal("passed"), scope: z.string(), sourceRevision: Revision,
  inputSha256: Digest, moduleSha256: Digest,
  cases: z.array(z.object({ id: Id, input: z.unknown(), observed: z.unknown() })).min(1),
});
type ArchiveCase = z.infer<typeof archive>["cases"][number];
type Allocation = z.infer<typeof allocation>;
type AllocationInput = z.infer<typeof allocationInput>;
type Stepup = z.infer<typeof stepup>;
type BookInput = z.infer<typeof stepupInput>;
export type PurchaseJournal = z.infer<typeof journal>;
export type ReviewCheck = { label: string; state: "Reconciles" | "Mismatch" | "Unavailable" };

export function readPurchaseArchive(study: PurchaseStudy, source: unknown) {
  const parsed = archive.safeParse(source);
  return parsed.success && parsed.data.profile === purchaseSources[study].profile ? parsed.data : null;
}

function sum(values: string[]) {
  return values.reduce((total, value) => total + BigInt(value), 0n);
}
function netAssets(assets: (string | null)[], liabilities: (string | null)[], tax: string) {
  return assets.every((value) => value !== null) && liabilities.every((value) => value !== null)
    ? sum(assets) - sum(liabilities) - BigInt(tax) : null;
}
function check(label: string, result: boolean | null): ReviewCheck {
  return { label, state: result === null ? "Unavailable" : result ? "Reconciles" : "Mismatch" };
}

function scheduleReconciles(opening: string, schedule: z.infer<typeof charge>[]) {
  let balance = BigInt(opening);
  return schedule.every((row) => {
    const chargeMinor = BigInt(row.chargeMinor);
    balance -= chargeMinor;
    return chargeMinor >= 0n && balance >= 0n && balance === BigInt(row.closingBookMinor);
  });
}

export function journalReconciles(entry: PurchaseJournal) {
  const debit = sum(entry.lines.map((line) => line.debitMinor));
  const credit = sum(entry.lines.map((line) => line.creditMinor));
  const validLines = entry.lines.every(({ debitMinor, creditMinor }) =>
    (BigInt(debitMinor) > 0n && creditMinor === "0") || (debitMinor === "0" && BigInt(creditMinor) > 0n));
  const validStatus = entry.journalStatus === "no_adjustment_zero" ? entry.lines.length === 0 : entry.lines.length > 0;
  return validLines && validStatus && debit === BigInt(entry.debitTotalMinor) &&
    credit === BigInt(entry.creditTotalMinor) && debit === credit && entry.residualMinor === "0";
}

export function reconcilePurchase(input: AllocationInput, result: Allocation, step?: Stepup, book?: BookInput): ReviewCheck[] {
  const cash = sum([input.cashConsiderationMinor, input.stockFairValueMinor, input.contingentFairValueMinor]);
  const measurement = cash + sum([input.noncontrollingFairValueMinor, input.previousInterestFairValueMinor]);
  const net = netAssets(input.assets.map((asset) => asset.fairValueMinor),
    input.liabilities.map((liability) => liability.fairValueMinor), input.deferredTaxLiabilityMinor);
  const residual = result.signedResidualMinor === null ? null : BigInt(result.signedResidualMinor);
  const checks = [
    check("Consideration components", cash === BigInt(result.considerationMinor) &&
      input.transactionExpenseMinor === result.transactionExpenseExcludedFromConsiderationMinor),
    check("Measurement total", measurement === BigInt(result.measurementTotalMinor)),
    check("Identifiable net assets after deferred tax", net === null || result.netIdentifiableAssetsMinor === null
      ? null : net === BigInt(result.netIdentifiableAssetsMinor)),
    check("Measurement to residual", net === null || residual === null ? null
      : measurement - net === residual && result.allocationResidualMinor === "0"),
    check("Goodwill and bargain classification", residual === null || result.goodwillMinor === null || result.bargainAmountRequiringReviewMinor === null
      ? null : BigInt(result.goodwillMinor) === (residual > 0n ? residual : 0n) &&
        BigInt(result.bargainAmountRequiringReviewMinor) === (residual < 0n ? -residual : 0n) &&
        (residual >= 0n || result.computationStatus === "bargain_review_required")),
    check("Identifiable asset schedules", result.unresolvedValuationIds.length ? null : result.assets.every((asset) => {
      const recorded = input.assets.find((item) => item.id === asset.id);
      if (!recorded || asset.fairValueMinor === null || recorded.fairValueMinor !== asset.fairValueMinor) return false;
      return asset.amortizationResidualMinor === "0" && scheduleReconciles(asset.fairValueMinor, asset.schedule);
    }) && result.assets.length === input.assets.length),
  ];
  if (step) {
    const { bookNetIdentifiableMinor, fairValueNetAdjustmentMinor, months, assetBookSchedules } = step;
    const standalone = book ? netAssets(book.bookAssets.map((asset) => asset.bookValueMinor),
      book.bookLiabilities.map((liability) => liability.bookValueMinor), book.bookDeferredTaxLiabilityMinor) : null;
    checks.push(
      check("Standalone net assets after deferred tax", standalone === null || !book || bookNetIdentifiableMinor === undefined
        ? null : standalone === BigInt(book.bookEquityMinor) && standalone === BigInt(bookNetIdentifiableMinor)),
      check("Book to fair-value bridge", standalone === null || fairValueNetAdjustmentMinor === undefined || net === null ? null
        : standalone + BigInt(fairValueNetAdjustmentMinor) === net && step.goodwillBridgeResidualMinor === "0"),
      check("Standalone book schedules", !book || !assetBookSchedules ? null : assetBookSchedules.every((asset) => {
        const opening = book.bookAssets.find((item) => item.id === asset.id)?.bookValueMinor;
        return opening != null && scheduleReconciles(opening, asset.schedule);
      }) && assetBookSchedules.length === book.bookAssets.length),
      check("Incremental and cumulative amortization", months === null ? null : (() => {
        let cumulative = 0n;
        return step.chargeBridgeResidualMinor === "0" && months.every((row) => {
          const difference = BigInt(row.fairValueChargeMinor) - BigInt(row.standaloneBookChargeMinor);
          cumulative += difference;
          return difference === BigInt(row.incrementalChargeMinor) && cumulative === BigInt(row.cumulativeIncrementalChargeMinor);
        });
      })()),
    );
  }
  return checks;
}

export function readPurchaseCase(study: PurchaseStudy, row: ArchiveCase) {
  const rejected = refusal.safeParse(row.observed);
  if (rejected.success) return { kind: "refused" as const, error: rejected.data };
  const j = study === "journals" ? journals.safeParse(row.observed) : null;
  const s = study === "stepup" ? stepup.safeParse(row.observed) : null;
  if (j?.success === false || s?.success === false) return null;
  const journalResult = j?.data;
  const step = journalResult?.purchaseAccountingStepup ?? s?.data;
  const result = allocation.safeParse(step?.purchaseAllocation ?? row.observed);
  const wrapped = z.object({ stepup: z.unknown() }).safeParse(row.input);
  const book = stepupInput.safeParse(study === "journals" ? wrapped.data?.stepup : row.input);
  const input = allocationInput.safeParse(step ? book.data?.allocation : row.input);
  if (!result.success || !input.success || (step && !book.success)) return null;
  const top = journalResult ?? step ?? result.data;
  if (top.modelVersion !== purchaseSources[study].version ||
      [top, step, result.data].some((item) => item && (item.currency !== input.data.currency || item.minorDigits !== input.data.minorDigits))) return null;
  const entries = journalResult ? [
    ...(journalResult.openingAdjustmentJournal ? [journalResult.openingAdjustmentJournal] : []),
    ...(journalResult.closingExpenseJournals ?? []), ...(journalResult.incrementalAmortizationJournals ?? []),
  ] : [];
  return {
    kind: "result" as const, top, allocation: result.data, input: input.data, step, journalResult, entries,
    book: book.data,
    checks: reconcilePurchase(input.data, result.data, step, book.data),
  };
}
