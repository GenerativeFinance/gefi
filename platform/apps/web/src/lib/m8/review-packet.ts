// #98: findings for the local financial review packet and the rule that keeps a decision draft honest. Every finding
// says where it came from; nothing here is a model-provider response, and nothing here records an approval.
import { formatAssumptionValue, summarizeRun, type RunSnapshot } from "./model-workspace.ts";
import { ASM_0007_V4 } from "./fixtures.ts";

export type FindingOrigin = "Deterministic template" | "Recorded test" | "Model suggestion" | "Identified human";
export type Finding = Readonly<{
  id: string;
  severity: "critical" | "major" | "note";
  category: string;
  statement: string;
  implication: string;
  /** View-relative target: the journey view plus an anchor on it. */
  citation: { label: string; view: "builder" | "reviews"; anchor: string };
  origin: FindingOrigin;
  remediation: string;
  uncertainty: string;
}>;

const usd = (value: number) => Math.round(value).toLocaleString("en-US");

export function reviewFindings(run: RunSnapshot): Finding[] {
  const summary = summarizeRun(run);
  const findings: Finding[] = [];
  if (summary.firstNegative) {
    const p = summary.firstNegative;
    findings.push({
      id: "F-1",
      severity: "critical",
      category: "Liquidity",
      statement: `Closing cash first goes below zero in ${p.label} (USD ${usd(p.cash)}).`,
      implication: `Runway is ${summary.runway} months; the plan needs funding or lower burn before ${p.label}.`,
      citation: { label: `${run.id}/D-05/${p.month}`, view: "builder", anchor: `period-${p.month}` },
      origin: "Deterministic template",
      remediation: `Add a dated financing or cost assumption and recalculate; a new run is reviewed separately.`,
      uncertainty: "Single deterministic path from fixture inputs; no distribution or probability of the shortfall.",
    });
  }
  findings.push(
    summary.reconciled
      ? {
          id: "F-2",
          severity: "note",
          category: "Reconciliation",
          statement: "Each month’s closing cash equals prior cash plus net cash flow for all 24 periods.",
          implication: "The cash series is arithmetically consistent; this says nothing about whether the inputs are right.",
          citation: { label: `${run.id}/C-01`, view: "builder", anchor: "period-24" },
          origin: "Deterministic template",
          remediation: "None required for arithmetic.",
          uncertainty: "Checked in this browser on the frozen periods; no recorded test receipt.",
        }
      : {
          id: "F-2",
          severity: "critical",
          category: "Reconciliation",
          statement: "Closing cash does not equal prior cash plus net cash flow in at least one period.",
          implication: "The cash series cannot be relied on.",
          citation: { label: `${run.id}/C-01`, view: "builder", anchor: "period-24" },
          origin: "Deterministic template",
          remediation: "Recalculate from the frozen inputs and report the defect.",
          uncertainty: "None about the mismatch; its cause is unknown.",
        },
  );
  const baseline = new Map(ASM_0007_V4.map((a) => [a.id, a]));
  const overrides = run.assumptions.filter((a) => {
    const original = baseline.get(a.id);
    return original && (original.value !== a.value || original.source !== a.source);
  });
  for (const a of overrides) {
    const original = baseline.get(a.id)!;
    findings.push({
      id: `F-${a.id}`,
      severity: "major",
      category: "Source diligence",
      statement: `${a.id} ${a.name} is ${formatAssumptionValue(a)} from “${a.source}”, not ${formatAssumptionValue(original)} from “${original.source}”.`,
      implication: "The result rests on an override whose basis is not documented in this packet.",
      citation: { label: `${run.id}/${a.id}`, view: "builder", anchor: `draft-${a.id}` },
      origin: "Deterministic template",
      remediation: `Attach the source and owner rationale for ${a.id}, or revert it and recalculate.`,
      uncertainty: "The override may be reasonable; the packet cannot tell.",
    });
  }
  findings.push({
    id: "F-3",
    severity: "major",
    category: "Model scope",
    statement: "No financing, working-capital lag, tax or FX is modelled; the horizon ends Dec 2028.",
    implication: "Cash timing and anything after Dec 2028 are outside this result.",
    citation: { label: `${run.id} · MDL-0007 v1.3`, view: "reviews", anchor: "snapshot-inputs" },
    origin: "Deterministic template",
    remediation: "State the intended use and confirm these omissions are acceptable for it.",
    uncertainty: "Effect of the omitted items is not estimated.",
  });
  return findings;
}

export type DecisionCheck =
  | { ok: true }
  | { ok: false; field: "reason"; message: string; findingIds: string[] };

// A reason is always required. A conditional approval must name every open critical finding it is conditioned on;
// otherwise the draft is blocked and the reviewer is pointed back to the rationale. "Approve" is not offered at all.
export function checkDecision(choice: string, reason: string, findings: readonly Finding[]): DecisionCheck {
  const text = reason.trim();
  if (!text) return { ok: false, field: "reason", message: "Add a reason and any remaining conditions.", findingIds: [] };
  if (choice !== "approved_with_conditions") return { ok: true };
  const missing = findings
    .filter((f) => f.severity === "critical" && !new RegExp(`\\b${f.id}\\b`).test(text))
    .map((f) => f.id);
  if (!missing.length) return { ok: true };
  return {
    ok: false,
    field: "reason",
    message:
      `Conditional approval blocked: ${missing.join(", ")} ${missing.length > 1 ? "are" : "is"} critical and open. ` +
      `Name the condition that resolves ${missing.length > 1 ? "each" : "it"} in the reason, or request changes.`,
    findingIds: missing,
  };
}

// Decisions stay attached to the run they were made on. Another run of the same model needs its own review.
export function earlierDecisions(
  runId: string,
  decisions: Readonly<Record<string, { choice: string; reason: string }>>,
  runs: readonly RunSnapshot[],
) {
  const current = runs.find((r) => r.id === runId);
  return Object.entries(decisions)
    .filter(([id]) => id !== runId)
    .map(([id, decision]) => ({ id, decision, run: runs.find((r) => r.id === id) }))
    .filter((item) => item.run && current && item.run.modelId === current.modelId && item.run.signature !== current.signature)
    .map((item) => ({ runId: item.id, choice: item.decision.choice, reason: item.decision.reason }));
}
