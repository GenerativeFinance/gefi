"use client";

import Link from "next/link";
import { formatUsd, latestLocalRun, summarizeRun } from "@/lib/m8/report-continuity";
import { useWorkspace } from "./workspace-provider";
import { requestReportFocus } from "./financial-journey";

/**
 * Shown on /reports when the address names no run (#108). The page below reports the demo
 * baseline; if this tab holds a calculated run, say so and offer that run's report.
 */
export function ReportContinuity() {
  const { runs } = useWorkspace();
  const latest = latestLocalRun(runs);
  if (!latest) return null;
  const run = summarizeRun(latest);
  return (
    <section className="call wa col" aria-labelledby="report-continuity" data-testid="report-continuity">
      <h2 id="report-continuity" className="b sm">This report shows the demo baseline RUN-2291, not your latest run</h2>
      <p className="sm">
        Your latest run in this browser tab is <b className="mono">{run.id}</b> ({run.scenario}, {run.assumptionVersion}):
        closing cash <b>{formatUsd(run.closingCash)}</b>,{" "}
        {run.runway === null ? "cash stays positive over the horizon" : `${run.runway} months of runway`}.
        It is lost on refresh unless you keep or download it.
      </p>
      <p><Link className="btn narrow-full" href={run.href} onClick={requestReportFocus}>Open the report for {run.id}</Link></p>
    </section>
  );
}
