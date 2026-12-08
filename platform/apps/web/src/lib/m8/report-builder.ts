/**
 * Report builder (#108). A report starts from who it is for and what it may cite, not from a
 * chart. Every source is pinned to a version; a source that no longer exists blocks generation;
 * a source that changes after generation makes the preview stale; and only a generated, current
 * preview can be downloaded. Risk figures with different horizons or confidence levels are kept
 * apart, and no VaR total is ever produced (VaR is not additive).
 *
 * Everything is local to this tab. Nothing is sent, scheduled or published.
 */
import { PF_01, usd } from "./fixtures.ts";

export const REPORT_DRAFT_FORMAT = "gefi.local-report-draft.v1";

export type SourceId = "MDL-0012" | "EVAL-0440" | "REV-0058" | "PF-01" | "RB-0012";
export type Source = Readonly<{
  id: SourceId;
  kind: string;
  version: string;
  label: string;
  /** False when the object no longer exists (discarded, deleted). */
  exists: boolean;
  note: string;
}>;

export const SOURCES: Readonly<Record<SourceId, Source>> = {
  "MDL-0012": { id: "MDL-0012", kind: "Model", version: "v0.5 · sha256:7d1a…3c", label: "SME 12-month default classifier", exists: true, note: "Registered model version." },
  "EVAL-0440": { id: "EVAL-0440", kind: "Evaluation", version: "run 1 · evaluates MDL-0012 v0.5", label: "Out-of-time evaluation, Jan–Jun 2025 test set", exists: true, note: "Demo evaluation record; AUC 0.781 on a fixture split. Not a validated result." },
  "REV-0058": { id: "REV-0058", kind: "Review", version: "round 2 · open", label: "Independent review of MDL-0012 v0.5", exists: true, note: "Round 2 still open; one condition (DS-0115 consent) under case GOV-0019." },
  "PF-01": { id: "PF-01", kind: "Portfolio snapshot", version: "@ Nov 30, 2026 · frozen fixture prices", label: "PF-01 demo paper account", exists: true, note: `Fixture holdings and USD ${usd(PF_01.cash, 2)} cash; prices are not live quotes.` },
  "RB-0012": { id: "RB-0012", kind: "Rebalance proposal", version: "draft of Nov 30, 2026", label: "Rebalance proposal for PF-01", exists: false, note: "Discarded with the demo session reset; it cannot be cited." },
};

export type TemplateId = "model_evidence" | "portfolio_scenario";
export type Template = Readonly<{
  id: TemplateId;
  label: string;
  sources: readonly SourceId[];
  period: string;
  methodology: string;
  defaultTitle: string;
}>;

export const TEMPLATES: Readonly<Record<TemplateId, Template>> = {
  model_evidence: {
    id: "model_evidence",
    label: "Model evidence report",
    sources: ["MDL-0012", "EVAL-0440", "REV-0058"],
    period: "Jan–Jun 2025 test period (fixed by EVAL-0440)",
    methodology: "Out-of-time holdout evaluation of one model version, with its open review conditions.",
    defaultTitle: "MDL-0012 v0.5 evidence summary",
  },
  portfolio_scenario: {
    id: "portfolio_scenario",
    label: "Portfolio scenario report",
    sources: ["PF-01", "RB-0012"],
    period: "Jun 2 – Nov 30, 2026 (250 trading days of fixture history)",
    methodology: "Historical-simulation risk figures for the frozen PF-01 snapshot.",
    defaultTitle: "PF-01 scenario note",
  },
};

export type Visibility = "private" | "named" | "workspace" | "public";
export const VISIBILITY: ReadonlyArray<{ id: Visibility; label: string; detail: string; supported: boolean }> = [
  { id: "private", label: "Private", detail: "Local preview for your own use. The downloaded file has no access controls.", supported: true },
  { id: "named", label: "Named recipients", detail: "Records the intended recipients. They receive no access or delivery.", supported: true },
  { id: "workspace", label: "Workspace", detail: "Records Northwind Analytics as the intended audience. No workspace access is granted.", supported: true },
  { id: "public", label: "Public link", detail: "Public links are unavailable for this local preview.", supported: false },
];

export const PEOPLE = ["Tomás Weber", "Leila Haddad", "Ana Ribeiro"] as const;

/** Demo risk records for PF-01 @ Nov 30, 2026. Fixture values, not computed in this browser. */
export type RiskFigure = Readonly<{ id: string; label: string; value: number; horizonDays: number; confidence: number; method: string; scope: string }>;
export const RISK_FIGURES: readonly RiskFigure[] = [
  { id: "VAR-1D-95", label: "1-day VaR, 95%, historical", value: 1742, horizonDays: 1, confidence: 0.95, method: "Historical, 250 days", scope: "Whole portfolio" },
  { id: "VAR-10D-99", label: "10-day VaR, 99%, historical", value: 7615, horizonDays: 10, confidence: 0.99, method: "Historical, 250 days", scope: "Whole portfolio" },
  { id: "VAR-1D-95-NVDA", label: "1-day VaR, 95%, historical · NVDA alone", value: 905, horizonDays: 1, confidence: 0.95, method: "Historical, 250 days", scope: "NVDA position" },
  { id: "VAR-1D-95-VTI", label: "1-day VaR, 95%, historical · VTI alone", value: 611, horizonDays: 1, confidence: 0.95, method: "Historical, 250 days", scope: "VTI position" },
];

/** Groups figures that share horizon and confidence. Groups are shown apart; nothing is ever summed. */
export function riskGroups(ids: readonly string[]) {
  const chosen = RISK_FIGURES.filter((f) => ids.includes(f.id));
  const groups = new Map<string, RiskFigure[]>();
  for (const figure of chosen) {
    const key = `${figure.horizonDays}:${figure.confidence}`;
    groups.set(key, [...(groups.get(key) ?? []), figure]);
  }
  return [...groups.values()].map((figures) => {
    const { horizonDays, confidence } = figures[0];
    const percent = confidence.toLocaleString("en-US", { style: "percent", maximumFractionDigits: 8 });
    return { basis: `${horizonDays}-day, ${percent}`, horizonDays, confidence, figures };
  });
}

/** A total is refused every time, with the specific reason for this selection. */
export function totalRefusal(ids: readonly string[]): string {
  const groups = riskGroups(ids);
  if (groups.reduce((count, group) => count + group.figures.length, 0) < 2)
    return "Choose at least two figures to see why they are not added.";
  if (groups.length > 1)
    return `Not added: these figures use different horizons or confidence levels (${groups.map((g) => g.basis).join(" and ")}). They are shown in separate groups.`;
  if (groups[0].figures.some((figure) => figure.scope === "Whole portfolio"))
    return "Not added: VaR is not additive. The portfolio figure already covers its positions, so adding them again would double count exposure.";
  return "Not added: VaR is not additive. Position VaRs cannot establish portfolio VaR without the joint loss distribution.";
}

export type Draft = Readonly<{
  template: TemplateId;
  title: string;
  purpose: string;
  visibility: Visibility;
  recipients: readonly string[];
  sources: readonly SourceId[];
  risk: readonly string[];
}>;

export function startDraft(template: TemplateId): Draft {
  const t = TEMPLATES[template];
  return {
    template,
    title: t.defaultTitle,
    purpose: "",
    visibility: "private",
    recipients: [],
    sources: [...t.sources],
    risk: template === "portfolio_scenario" ? ["VAR-1D-95"] : [],
  };
}

export type Issue = Readonly<{ field: "title" | "purpose" | "visibility" | "recipients" | "sources"; message: string }>;

/** Everything that blocks generation, each with the field it belongs to and the way out. */
export function draftIssues(d: Draft): Issue[] {
  const issues: Issue[] = [];
  if (!d.title.trim()) issues.push({ field: "title", message: "Give the report a title." });
  if (!d.purpose.trim()) issues.push({ field: "purpose", message: "Say what decision or audience this report is for." });
  if (d.visibility === "public") issues.push({ field: "visibility", message: "A public link is not available. Choose private, named recipients or workspace." });
  if (d.visibility === "named" && d.recipients.length === 0) issues.push({ field: "recipients", message: "Choose at least one named recipient, or pick another visibility." });
  if (d.sources.length === 0) issues.push({ field: "sources", message: "Cite at least one source." });
  else if (d.template === "model_evidence" && (!d.sources.includes("MDL-0012") || !d.sources.includes("EVAL-0440")))
    issues.push({ field: "sources", message: "The model-evidence report requires both MDL-0012 and its evaluation EVAL-0440." });
  for (const id of d.sources) {
    const s = SOURCES[id];
    if (!s.exists) issues.push({ field: "sources", message: `${s.id} (${s.kind.toLowerCase()}) no longer exists: ${s.note} Remove it from the report to continue.` });
  }
  return issues;
}

export type Preview = Readonly<{
  draft: Draft;
  generatedAt: number;
  /** Source changes known at generation; a later change makes the preview stale. */
  changesSeen: number;
}>;

export type Change = Readonly<{ seq: number; template: TemplateId; source: SourceId; message: string }>;

/** The one simulated change per template: a source moves on after the preview was made. */
export const SOURCE_CHANGE: Readonly<Record<TemplateId, Omit<Change, "seq">>> = {
  model_evidence: { template: "model_evidence", source: "MDL-0012", message: "MDL-0012 v0.6-draft was registered. EVAL-0440 and REV-0058 still describe v0.5 only." },
  portfolio_scenario: { template: "portfolio_scenario", source: "PF-01", message: "PF-01 fixture prices were re-frozen at Dec 7, 2026. The Nov 30 risk figures no longer describe the account." },
};

export type ExportState = "blocked" | "not_generated" | "stale" | "ready";

export function exportState(d: Draft, preview: Preview | null, changes: readonly Change[]): ExportState {
  if (draftIssues(d).length) return "blocked";
  if (!preview || JSON.stringify(preview.draft) !== JSON.stringify(d)) return "not_generated";
  if (changes.some((c) => c.seq > preview.changesSeen && sourceChanged(d, c))) return "stale";
  return "ready";
}

export const EXPORT_LABEL: Record<ExportState, string> = {
  blocked: "Blocked · fix the items above",
  not_generated: "Not generated · no file exists yet",
  stale: "Stale · a source changed after this preview",
  ready: "Ready · local preview",
};

export function sourceChanged(draft: Draft, change: Change): boolean {
  return change.template === draft.template && draft.sources.includes(change.source);
}

export function reportingMethodology(draft: Draft): string {
  return draft.template === "model_evidence" && !draft.sources.includes("REV-0058")
    ? "Out-of-time holdout evaluation of one model version. Review record omitted."
    : TEMPLATES[draft.template].methodology;
}

/** The downloadable file: what was cited, at which versions, for whom, with its demo labels. */
export function draftFile(preview: Preview, changes: readonly Change[]) {
  const d = preview.draft;
  const t = TEMPLATES[d.template];
  const sourceChanges = changes.filter((c) => c.seq <= preview.changesSeen && sourceChanged(d, c));
  return {
    format: REPORT_DRAFT_FORMAT,
    title: d.title.trim(),
    purpose: d.purpose.trim(),
    template: t.label,
    audience: {
      visibility: d.visibility,
      recipients: d.visibility === "named" ? [...d.recipients] : [],
      delivered: false,
    },
    period: t.period,
    methodology: reportingMethodology(d),
    sources: d.sources.map((id) => ({ id, kind: SOURCES[id].kind, version: SOURCES[id].version })),
    sourceStatus: sourceChanges.length ? "historical" : "as_recorded",
    sourceWarnings: [...new Set(sourceChanges.map((change) => change.message))],
    riskFigures: riskGroups(d.risk).map((g) => ({
      basis: g.basis,
      horizonDays: g.horizonDays,
      confidence: g.confidence,
      figures: g.figures.map((f) => ({ id: f.id, label: f.label, valueUsd: f.value, scope: f.scope, method: f.method })),
      total: null,
    })),
    labels: ["demo fixture data", "simulated compute", "not reviewed", "no proof"],
    redaction: "No borrower-level or account-level personal data included.",
    generatedAt: new Date(preview.generatedAt).toISOString(),
  };
}
