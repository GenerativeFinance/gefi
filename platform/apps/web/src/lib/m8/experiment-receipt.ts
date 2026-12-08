import { canonical, digest } from "@gefi/schemas/domain/common";
import {
  ExperimentPlan,
  ExperimentResult,
  evaluate,
} from "@gefi/schemas/domain/evidence";
import {
  Attempt,
  OutputReceipt,
  RunManifest,
  verifyManifest,
} from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import { irrbbReceiptView } from "./irrbb-receipt";
import { hftPerformanceComparison } from "./hft-performance-receipt";

const bundle = z
  .object({
    manifest: RunManifest,
    plan: ExperimentPlan,
    result: ExperimentResult,
    attempt: Attempt.nullable(),
    receipts: z.array(OutputReceipt),
  })
  .strict();

export const experimentFileLimit = 1024 * 1024;

export async function checkExperimentReceipt(raw: unknown) {
  const record = bundle.parse(raw);
  const { plan, result, attempt, receipts } = record;
  const { manifestId, body } = await verifyManifest(record.manifest);
  const scope = canonical(body.scope);
  if (
    plan.manifestId !== manifestId ||
    result.manifestId !== manifestId ||
    result.experimentId !== plan.id ||
    result.experimentVersion !== plan.version ||
    canonical(plan.scope) !== scope ||
    canonical(result.scope) !== scope ||
    result.wire.sourceRevision !== body.sourceRevision ||
    result.environmentDigest !== body.environmentDigest ||
    result.configurationDigest !==
      (await digest("configuration", body.parameters)) ||
    result.criteriaDigest !== (await digest("criteria", plan.criteria)) ||
    canonical(result.dataVersions) !==
      canonical(body.datasets.map((dataset) => dataset.snapshotId))
  )
    throw new Error("The result, plan and manifest identities do not match.");

  if (
    attempt
      ? attempt.id !== result.attemptId ||
        attempt.runId !== result.wire.runId ||
        attempt.manifestId !== manifestId ||
        attempt.parentAttemptId !== result.parentAttemptId
      : result.attemptId !== null
  ) {
    throw new Error("The result does not match the supplied attempt history.");
  }

  const referenced = new Set(
    result.artifacts.map((artifact) => artifact.receiptId),
  );
  if (
    receipts.length !== referenced.size ||
    new Set(receipts.map((receipt) => receipt.id)).size !== receipts.length ||
    receipts.some(
      (receipt) =>
        !referenced.has(receipt.id) ||
        receipt.manifestId !== manifestId ||
        receipt.attemptId !== result.attemptId ||
        receipt.runId !== result.wire.runId ||
        receipt.modelVersionId !== body.modelVersionId ||
        canonical(receipt.scope) !== scope,
    )
  ) {
    throw new Error(
      "The supplied artifact receipts do not match the run, attempt and manifest.",
    );
  }

  const status = result.wire.status;
  if (
    result.processExitCode === 0 &&
    ["passed", "failed", "inconclusive"].includes(status) &&
    evaluate(plan, result.metrics) !== status
  )
    throw new Error("The recorded outcome disagrees with the plan criteria.");
  if (
    status === "passed" &&
    (plan.requiredArtifactRoles.some(
      (role) => !result.artifacts.some((artifact) => artifact.role === role),
    ) ||
      (plan.requiredSuite &&
        (!result.suite?.passed ||
          result.suite.failed > 0 ||
          result.suite.skipped > 0)))
  ) {
    throw new Error(
      "The reported pass is missing required output or test evidence.",
    );
  }
  return record;
}

export type ExperimentReceipt = Awaited<
  ReturnType<typeof checkExperimentReceipt>
>;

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
