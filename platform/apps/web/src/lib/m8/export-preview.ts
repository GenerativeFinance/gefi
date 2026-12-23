// G02-S14: the export dialog shows the file field for field before it is made. The rows are read from the exact
// object the download writes (comparisonReportExport), so the preview cannot say something the file does not.
import { usd } from "./fixtures.ts";
import type { comparisonReportExport } from "./report-comparison.ts";

export type ExportFile = ReturnType<typeof comparisonReportExport>;
export type ExportScope = "single" | "comparison";
export type PreviewRow = Readonly<{ field: string; value: string }>;

const money = (n: number) => `USD ${usd(n)}`;

/** Flattens an export file into [field path, value] rows, in file order. Money is shown in whole dollars. */
export function exportPreviewRows(file: ExportFile): PreviewRow[] {
  const rows: PreviewRow[] = [];
  const add = (field: string, value: string) => rows.push({ field, value });
  add("format", file.format);
  add("classification", file.classification);
  add("source", file.source);
  add("modelId · modelVersion", `${file.modelId} · ${file.modelVersion}`);
  add("runId", file.runId);
  add("assumptionVersion", file.assumptionVersion);
  add("unit · period", `${file.unit} · ${file.period}`);
  add("engine", file.engine);
  add("verification", file.verification);
  add("review", file.review);
  for (const a of file.assumptions) add(`assumptions.${a.id}`, `${a.name}: ${a.display} · ${a.source} · ${a.owner}`);
  const first = file.periods[0];
  const last = file.periods.at(-1);
  add(
    "periods",
    first && last
      ? `${file.periods.length} monthly rows, ${first.label}–${last.label}: revenue, gross profit, opex, net cash flow, month-end cash`
      : "No periods",
  );
  add("summary.closing", money(file.summary.closing));
  add("summary.runway", `${file.summary.runway} months`);
  add(
    "summary.firstNegative",
    file.summary.firstNegative ? `${file.summary.firstNegative.label} (${money(file.summary.firstNegative.cash)})` : "null (none through Dec 2028)",
  );
  add("summary.reconciled", file.summary.reconciled ? "true (C-01 passes)" : "false (C-01 does not reconcile)");
  add("explanation.citations", file.explanation.citations.join(" · "));
  if (!file.comparison) {
    add("comparison", "null · No comparison run is included.");
  } else {
    const c = file.comparison;
    add("comparison.baseRunId", c.baseRunId);
    add("comparison.comparisonRunId", c.comparisonRunId);
    add("comparison.baseClosing", money(c.baseClosing));
    add("comparison.comparisonClosing", money(c.comparisonClosing));
    add("comparison.closingDifference", `${c.baseRunId} minus ${c.comparisonRunId} closing cash = ${money(c.closingDifference)}`);
  }
  const report = file.comparisonReport;
  if (!report) add("comparisonReport", "null");
  else if (report.state === "same_run") add("comparisonReport", report.message);
  else {
    add("comparisonReport.runs", report.runs.map((r) => `${r.role} ${r.runId} (${r.scenario}, ${r.assumptionVersion})`).join(" · "));
    if (report.state === "comparable") {
      add("comparisonReport.headline", report.headline);
      add(
        "comparisonReport.changedInputs",
        report.changedInputs.length ? report.changedInputs.map((c) => `${c.id} ${c.name}: ${c.base} → ${c.comparison} (base → comparison)`).join("; ") : "None",
      );
    } else add("comparisonReport.message", report.message);
    add(
      "comparisonReport.checks",
      report.checks.map((c) => `${c.label}: ${c.same ? "matches" : c.required ? "differs, blocks comparison" : "differs, recorded"}`).join("; "),
    );
  }
  if (file.unsubmittedDecisionDraft) {
    const d = file.unsubmittedDecisionDraft;
    add("unsubmittedDecisionDraft.choice", d.choice.replaceAll("_", " "));
    add("unsubmittedDecisionDraft.reason", d.reason);
    add("unsubmittedDecisionDraft.status", d.status);
  } else add("unsubmittedDecisionDraft", "null (no review draft text in the file)");
  add("unsubmittedDecisionDraftInclusion", file.unsubmittedDecisionDraftInclusion);
  return rows;
}
