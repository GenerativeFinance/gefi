import { canonical } from "@gefi/schemas/domain/common";
import type { ExperimentReceipt } from "./experiment-receipt";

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
  return null;
}
