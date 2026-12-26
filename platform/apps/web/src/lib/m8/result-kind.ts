/**
 * G02-S06: the one shared vocabulary that says what kind of result a page shows. Every result carries
 * exactly one of these five labels, in words, beside its title and in the context bar. Pure data and
 * rules; no React, so the public site, workspace and tests read the same table.
 */
import type { Axis } from "@/components/m8/shell";
import type { RunSnapshot } from "./model-workspace.ts";

export type ResultKind = "historical_study" | "research_specification" | "demo_fixture" | "browser_local" | "authorized_run";

export type ResultKindInfo = Readonly<{
  kind: ResultKind;
  /** The label name, as used in the behaviour table and card headings. */
  label: string;
  /** The exact text of the label chip beside a result title and in the context bar. */
  chipText: string;
  /** Short qualifier shown on the explanatory card. */
  tag: string;
  privacyScope: string;
  survivesReload: string;
  reviewAllowed: string;
  export: string;
  /** Explanatory card rows: [term, value]. */
  rows: readonly (readonly [string, string])[];
  /** True only when a page that uses these labels can show such a result today. */
  available: boolean;
}>;

export const RESULT_KIND_ORDER: readonly ResultKind[] = [
  "historical_study", "research_specification", "demo_fixture", "browser_local", "authorized_run",
];

export const RESULT_KINDS: Readonly<Record<ResultKind, ResultKindInfo>> = Object.freeze({
  historical_study: {
    kind: "historical_study", label: "Historical study", chipText: "Historical study · read only", tag: "Read only",
    privacyScope: "Public document", survivesReload: "Yes, it is a document", reviewAllowed: "No", export: "No result export",
    rows: [["What it is", "A dated study preserved for reading"], ["Numbers", "As published in the study; not recalculated"],
      ["Is it a GeFi result?", "No. It is not a product requirement or a claim"], ["Survives reload", "Yes, it is a document"],
      ["Next action", "Read it; open the specification it belongs to"]],
    available: true,
  },
  research_specification: {
    kind: "research_specification", label: "Research specification", chipText: "Research specification · no result", tag: "No result",
    privacyScope: "Public document", survivesReload: "Yes, it is a document", reviewAllowed: "No", export: "None",
    rows: [["What it is", "A description of intended behaviour"], ["Numbers", "None. There is no run"],
      ["Identifier", "Reference such as GF-M44"], ["Survives reload", "Yes, it is a document"],
      ["Next action", "Try the runway model; tell us what you need"]],
    available: true,
  },
  demo_fixture: {
    kind: "demo_fixture", label: "Demo fixture", chipText: "Demo fixture", tag: "Fictional sample",
    privacyScope: "Fictional sample, same for everyone", survivesReload: "Yes",
    reviewAllowed: "Draft only, labelled demo", export: "Local JSON, classified “local demo”",
    rows: [["What it is", "A recorded example on fictional or synthetic data"], ["Numbers", "Fixed; the same for everyone"],
      ["Identifier", "RUN-2291, RUN-2292, EVAL-0440"], ["Survives reload", "Yes"],
      ["Next action", "Compare your own result against it"]],
    available: true,
  },
  browser_local: {
    kind: "browser_local", label: "Browser-local", chipText: "Calculated in this tab · not saved", tag: "Yours · this tab",
    privacyScope: "Stays in this browser", survivesReload: "Only if you keep or download it",
    reviewAllowed: "Draft only, kept in this session", export: "Local JSON, classified “local demo”",
    rows: [["What it is", "Calculated in this browser from numbers you typed"], ["Numbers", "Yours; not sent anywhere"],
      ["Identifier", "LOCAL-RUN- followed by an ID made in this browser"], ["Survives reload", "Only if you keep or download it"],
      ["Next action", "Keep, compare, review as a draft, export"]],
    available: true,
  },
  authorized_run: {
    kind: "authorized_run", label: "Authorized run", chipText: "Authorized run · saved", tag: "Not on these pages",
    privacyScope: "People with access to the project", survivesReload: "Yes, for people who still have access",
    reviewAllowed: "With a recorded decision and receipt; the demo pages are not connected to the review service",
    export: "Authorized report version; the demo pages are not connected to the report service",
    rows: [["What it is", "A run recorded by the workspace service for people with access"],
      ["Numbers", "Stored with the run; reloaded exactly"],
      ["Identifier", "A durable run ID with model, assumptions and dataset versions"],
      ["Survives reload", "Yes, for people who still have access"],
      ["Today", "The demo and results pages cannot open a saved run, so none of their results carries this label yet. Stored cash runs open on the authorized cash page, for people with access to the project"]],
    available: false,
  },
});

/** Exact label of a calculator run: fixtures are demo fixtures, runs made in this tab are browser-local. */
export function runResultKind(run: Pick<RunSnapshot, "origin">): "demo_fixture" | "browser_local" {
  return run.origin === "local_session" ? "browser_local" : "demo_fixture";
}

export type ComparableKind = "demo_fixture" | "authorized_run" | "browser_local";
const PRIVACY_RANK: Readonly<Record<ComparableKind, number>> = { demo_fixture: 0, authorized_run: 1, browser_local: 2 };

/** A comparison carries the more private of its two sides' labels: demo fixture < authorized run < browser-local. */
export function comparisonResultKind(a: ComparableKind, b: ComparableKind): ComparableKind {
  return PRIVACY_RANK[a] >= PRIVACY_RANK[b] ? a : b;
}

/** The four header labels of a page about runway runs, in the words of the results pages. */
export const resultAxes = (data: string, compute: string): Axis[] => [
  { icon: "db", label: "Data", value: data },
  { icon: "cpu", label: "Compute", value: compute },
  { icon: "shield", label: "Verification", value: "Not integrated" },
  { icon: "flag", label: "Environment", value: "Research" },
];

/** Header labels for the runs a page shows, the more private label of the two; a page that cannot open its run shows no result. */
export const runAxes = (run?: Pick<RunSnapshot, "origin">, compare = run): Axis[] => run && compare
  ? resultAxes(RESULT_KINDS[comparisonResultKind(runResultKind(run), runResultKind(compare))].chipText, "Local calculation")
  : resultAxes("Run not resolved", "None");

/** Rows for “How an authorized run differs from a browser-local run”: behaviour, browser-local, authorized. */
export const AUTHORIZED_VS_LOCAL: readonly (readonly [string, string, string])[] = [
  ["Reload", "Lost unless kept or exported", "Same run, same values, read back from the service"],
  ["Identifier", "LOCAL-RUN-… made in the browser", "Durable run ID with model, assumptions and dataset versions"],
  ["Who sees it", "Only this browser", "People with access to the project"],
  ["Same request sent twice", "Two local runs", "One run; a repeat with different input is refused as a conflict"],
  ["Warnings", "Shown if the calculator returns them", "Stored with the run and returned identically on readback"],
  ["Review", "Unsubmitted draft", "Recorded decision with a receipt"],
  ["Export", "Local JSON, “local demo”", "Authorized report version with an export receipt"],
];
