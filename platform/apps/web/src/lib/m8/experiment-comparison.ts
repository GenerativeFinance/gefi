import { canonical } from "@gefi/schemas/domain/common";
import type { ExperimentReceipt } from "./experiment-receipt";
import { irrbbReceiptView } from "./irrbb-receipt";
import { hftPerformanceComparison } from "./hft-performance-receipt";

export function comparisonIssue(
  left: ExperimentReceipt,
  right: ExperimentReceipt,
) {
  if (canonical(left.result.scope) !== canonical(right.result.scope))
    return "The receipts belong to different recorded projects.";
  if (
    left.result.id === right.result.id ||
    (left.result.attemptId && left.result.attemptId === right.result.attemptId)
  ) {
    return "Select two distinct result records and attempts.";
  }
  if (left.result.experimentVersion !== right.result.experimentVersion)
    return "The recorded experiment versions differ.";
  if (
    left.manifest.body.modelDefinitionId !==
      right.manifest.body.modelDefinitionId ||
    left.result.experimentId !== right.result.experimentId ||
    left.manifest.body.numericalSemanticsId !==
      right.manifest.body.numericalSemanticsId ||
    left.result.criteriaDigest !== right.result.criteriaDigest
  ) {
    return "Model, experiment, measurement method or acceptance criteria differ.";
  }
  if (
    left.result.metrics.some((metric) =>
      right.result.metrics.some(
        (candidate) =>
          candidate.id === metric.id && candidate.unit !== metric.unit,
      ),
    )
  ) {
    return "A shared metric uses different units.";
  }
  const almLeft = irrbbReceiptView(left);
  const almRight = irrbbReceiptView(right);
  if (almLeft || almRight) {
    if (almLeft?.status !== "bound" || almRight?.status !== "bound" ||
        !almLeft.supportsComparison || !almRight.supportsComparison)
      return "ALM comparison requires recorded input bindings, a supported policy and an available NII horizon in both records.";
    if (almLeft.currency !== almRight.currency || almLeft.periodsPerYear !== almRight.periodsPerYear ||
        almLeft.niiHorizonPeriods !== almRight.niiHorizonPeriods || almLeft.balanceSheetTreatment !== almRight.balanceSheetTreatment)
      return "ALM currencies, period frequencies or NII horizon/treatment differ. These measurements cannot be compared directly.";
  }
  return hftPerformanceComparison(left, right);
}
