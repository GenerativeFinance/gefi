import { initialRuns, summarizeRun } from "../m8/model-workspace";

/** The public badge describes one calculation check on this named sample only. */
export function publishedRunwayExample() {
  const run = initialRuns().find((item) => item.id === "RUN-2291")!;
  const summary = summarizeRun(run);
  return {
    runId: run.id,
    model: `${run.modelId} v${run.modelVersion}`,
    assumptions: run.assumptionVersion,
    label: `${run.id} · cash reconciliation ${summary.reconciled ? "passed" : "failed"}`,
    detail: `One check on the fictional Atlas baseline, ${run.assumptionVersion}, USD, January 2027–December 2028: the absolute difference between opening cash plus all monthly net cash flows and final cash is less than 0.50 USD. It does not measure forecast accuracy or validate edited inputs, other runs or the model as a whole.`,
  };
}
