// #1513 Claude Design issues: one annotated screen per issue, from each issue's design prompt.
//
// The records are fictional (Northwind Analytics (demo), PRJ-014, MDL-0007 v1.3, RUN-2291 / RUN-2292).
// Every action is labelled recorded, simulated, proposed or held. A held action is never a working
// control: the pilot does not authorize trading, custody, payments, billing, sending, publishing,
// granting access or releasing deployments. These screens are design references for each issue's
// implementation; a screen here does not show that any action succeeded.
import data from "./issue-designs.json";

export type ActionKind = "proposed" | "simulated" | "recorded" | "held";
export type PanelTag = "RECORDED" | "SIMULATED" | "PROPOSED" | "HELD" | "UNAVAILABLE" | "NOTE";
export type DesignMode = "public" | "workspace";

export interface IssueState { head: string; body: string; action: string }
export interface IssueDesign {
  n: number;
  title: string;
  route: string;
  mode: DesignMode;
  user: string;
  question: string;
  start: string;
  deps: string[];
  pilot: string[];
  heading: string;
  lede: string;
  kpis: { label: string; value: string; note: string }[];
  table: { caption: string; cols: string[]; widths: number[]; rows: string[][]; textEquivalent: string };
  panels: { title: string; body: string; tag: PanelTag }[];
  actions: { label: string; kind: ActionKind; note: string }[];
  states: Record<Exclude<StateKey, "primary">, IssueState>;
  held: { name: string; reason: string }[];
  keyboard: string[];
  responsive: { w1024: string; w390: string; w320: string; zoom200: string };
  a11y: string[];
  evidence: string[];
}
export interface IssueSection { key: string; name: string; issues: number[]; designs: IssueDesign[] }

export const ROADMAP_ISSUE = 1513;
export const ISSUE_SECTIONS = data as unknown as readonly IssueSection[];

export const STATE_KEYS = ["primary", "next", "empty", "loading", "denied", "stale", "recovery"] as const;
export type StateKey = (typeof STATE_KEYS)[number];
export const STATE_LABELS: Record<StateKey, string> = {
  primary: "Primary decision", next: "Next step", empty: "Empty", loading: "Loading",
  denied: "Denied", stale: "Stale", recovery: "Recovery",
};

/** Text first, colour second: each label carries its own word and shape. */
export const KIND_LABEL: Record<ActionKind, { label: string; tone: string }> = {
  recorded: { label: "■ Recorded", tone: "ok" },
  simulated: { label: "◇ Simulated", tone: "sim" },
  proposed: { label: "○ Proposed", tone: "pri" },
  held: { label: "⊘ Held", tone: "bad" },
};
export const TAG_LABEL: Record<PanelTag, { label: string; tone: string }> = {
  RECORDED: KIND_LABEL.recorded, SIMULATED: KIND_LABEL.simulated, PROPOSED: KIND_LABEL.proposed,
  HELD: KIND_LABEL.held, UNAVAILABLE: { label: "⊘ Unavailable", tone: "ol" }, NOTE: { label: "Note", tone: "ol" },
};

/** The suggested design order from #1513: a working order, not a change to GitHub priorities. */
export const DESIGN_ORDER: readonly { step: string; name: string; scope: string }[] = [
  { step: "01", name: "Core workspace", scope: "Navigation, onboarding and institutional projects" },
  { step: "02", name: "Model environment", scope: "Catalogue, builder, data providers and developers" },
  { step: "03", name: "Backtesting", scope: "Evaluation, scenarios, forecasting and comparisons" },
  { step: "04", name: "Reporting and compliance", scope: "Reports, approvals, governance and audit" },
  { step: "05", name: "Funding Hub", scope: "Discovery, applications, sponsorships and awards" },
  { step: "06", name: "Institutional data", scope: "Imports, integrations, licensing and historical datasets" },
  { step: "07", name: "Administration", scope: "Cloudflare deployments, cybersecurity and billing" },
  { step: "08", name: "Financial AI and education", scope: "AI assistance, learning, documentation and publications" },
];

export function allDesigns(): IssueDesign[] {
  return ISSUE_SECTIONS.flatMap((s) => s.designs);
}

export function issueHref(n: number): string {
  return `/issue-designs/${n}`;
}

/** The design for an issue number, with its section and neighbours in reading order. */
export function designFor(n: number): { design: IssueDesign; section: IssueSection; sectionIndex: number; previous: IssueDesign | null; next: IssueDesign | null } | null {
  const all = allDesigns();
  const at = all.findIndex((d) => d.n === n);
  if (at < 0) return null;
  const sectionIndex = ISSUE_SECTIONS.findIndex((s) => s.designs.some((d) => d.n === n));
  return { design: all[at], section: ISSUE_SECTIONS[sectionIndex], sectionIndex, previous: all[at - 1] ?? null, next: all[at + 1] ?? null };
}

/** Parses a route segment strictly: digits only, no leading zero. */
export function parseIssueParam(value: string): number | null {
  return /^[1-9]\d{0,5}$/.test(value) ? Number(value) : null;
}

/** The first action that is not held; it opens the "next step" state. -1 when every action is held. */
export function primaryActionIndex(design: IssueDesign): number {
  return design.actions.findIndex((a) => a.kind !== "held");
}

const FORBIDDEN = /GeneratedArt|https?:\/\/|www\.|\{\{|\}\}/i;

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

/** Structural and content checks a design must pass before it is shown. Empty means it passes. */
export function designProblems(design: IssueDesign): string[] {
  const problems: string[] = [];
  const { cols, widths, rows } = design.table;
  if (widths.length !== cols.length) problems.push(`#${design.n}: ${widths.length} widths for ${cols.length} columns`);
  if (widths.reduce((a, b) => a + b, 0) !== 100) problems.push(`#${design.n}: column widths do not sum to 100`);
  if (rows.length < 1) problems.push(`#${design.n}: the table has no rows`);
  rows.forEach((r, i) => { if (r.length !== cols.length) problems.push(`#${design.n}: row ${i + 1} has ${r.length} cells for ${cols.length} columns`); });
  if (primaryActionIndex(design) < 0) problems.push(`#${design.n}: every action is held, so no action leads to the next step`);
  if (design.mode !== "public" && design.mode !== "workspace") problems.push(`#${design.n}: unknown mode ${String(design.mode)}`);
  for (const key of STATE_KEYS.slice(1)) {
    const s = design.states[key as Exclude<StateKey, "primary">];
    if (!s || !s.head || !s.body) problems.push(`#${design.n}: state ${key} is missing`);
  }
  for (const text of strings(design)) if (FORBIDDEN.test(text)) problems.push(`#${design.n}: forbidden text "${text.slice(0, 60)}"`);
  return problems;
}
