import { PF_01, portfolioValue } from "./fixtures.ts";
export type LocalDraftKind =
  "license" | "rebalance" | "invitation" | "task" | "funding" | "learning" | "scenario";
export type LocalDraft = Readonly<{
  id: string;
  kind: LocalDraftKind;
  scope: string;
  payload: Readonly<Record<string, string>>;
}>;
export function draftSignature(
  draft: Pick<LocalDraft, "kind" | "scope" | "payload">,
) {
  return JSON.stringify([
    draft.kind,
    draft.scope,
    Object.entries(draft.payload).toSorted(([a], [b]) => a.localeCompare(b)),
  ]);
}
export function invitationErrors(email: string, role: string, expiry: string) {
  const errors: Record<string, string> = {};
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    errors.email = "Enter an email address for the local invitation preview.";
  if (!["report_observer", "reviewer"].includes(role))
    errors.role = "Choose a supported demo role.";
  const date = Date.parse(expiry);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(expiry) ||
    !Number.isFinite(date) ||
    new Date(date).toISOString().replace(".000Z", "Z") !== expiry ||
    date <= Date.parse("2026-12-01T00:00:00Z")
  )
    errors.expiry =
      "Use an ISO UTC expiry after the explicit fixture clock, 1 Dec 2026.";
  return errors;
}
export function rebalanceProposal(feeBps: number) {
  if (!Number.isFinite(feeBps) || feeBps < 0 || feeBps > 100)
    return {
      ok: false as const,
      reason: "Use a fee assumption from 0 to 100 basis points.",
    };
  const { total } = portfolioValue();
  const rows = PF_01.holdings.map((holding) => {
    const current = holding.qty * holding.price;
    const target = total * holding.target;
    const shares = Math.trunc((target - current) / holding.price);
    const notional = shares * holding.price;
    const fee = (Math.abs(notional) * feeBps) / 10000;
    return {
      ...holding,
      current,
      target,
      shares,
      notional,
      fee,
      proposedQty: holding.qty + shares,
    };
  });
  const fees = rows.reduce((sum, row) => sum + row.fee, 0);
  const cash =
    PF_01.cash - rows.reduce((sum, row) => sum + row.notional + row.fee, 0);
  if (cash < 0)
    return {
      ok: false as const,
      reason:
        "The proposal exceeds available demo cash after the declared fees.",
    };
  return {
    ok: true as const,
    total,
    rows,
    fees,
    cash,
    postValue:
      rows.reduce((sum, row) => sum + row.proposedQty * row.price, 0) + cash,
  };
}
export function fundingErrors(input: Record<string, string>) {
  const errors: Record<string, string> = {};
  for (const key of [
    "deliverable",
    "rights",
    "reviewer",
    "milestone",
    "dispute",
  ])
    if (!input[key]?.trim() || input[key].length > 1000)
      errors[key] =
        "Provide this scope before preparing a funding brief (maximum 1,000 characters).";
  const amount = Number(input.amount);
  if (
    !input.amount?.trim() ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > 1e9
  )
    errors.amount =
      "Use a positive finite USD amount, at most 1 billion for this draft form.";
  if (!["task_bounty", "rd_sponsorship"].includes(input.instrument))
    errors.instrument =
      "Choose an R&D sponsorship or task bounty; investment instruments are unavailable.";
  return errors;
}
export const GUIDES = [
  {
    id: "runway",
    title: "Calculate and inspect a runway demo",
    task: "Model builder",
    version: "MDL-0007 v1.3 / local fixture graph",
    compatibleWith: { modelId: "MDL-0007", modelVersion: "1.3" },
    prerequisites: [
      "None. It uses the labelled MDL-0007 v1.3 demo model and fixture inputs, not production accounts or protected data.",
    ],
    next: "evidence",
    steps: [
      "Open the baseline demo and inspect six assumptions with their source, owner, USD units and monthly rate fractions.",
      "Enter 3 for revenue growth: it is read as 3% per month and calculated as 0.03. Blank or invalid fields block calculation and keep the old snapshot marked stale.",
      "Calculate a local snapshot. Compare all 24 periods; inspect closing cash, full months before shortfall and reconciliation.",
      "Follow the same run through the deterministic explanation, review draft and JSON report. Nothing is saved to a server; refresh clears local runs.",
    ],
    href: "/models/builder?model=MDL-0007&run=RUN-2291",
  },
  {
    id: "metadata",
    title: "Prepare dataset metadata and inspect readiness",
    task: "Data custodian / federation operator",
    version: "DS-0102 v3 / MDL-0012 v0.5 prototype expectations",
    compatibleWith: { modelId: "MDL-0012", modelVersion: "0.5" },
    prerequisites: [
      "Know which dataset version you are describing (DS-0102 v3 in the demo) and its purpose and rights references.",
    ],
    next: "evidence",
    steps: [
      "Keep event time separate from availability time. Enter schema names and purpose/rights references, never raw protected rows or credentials.",
      "Metadata drafts remain unregistered and unreviewed; they do not create a connector or grant.",
      "Inspect schema, currency, purpose, consent and freshness. Only one of four fixtures passes this profile, so quorum three is blocked.",
      "Request backend integration before any real federation. A dropout preview does not reconnect a participant.",
    ],
    href: "/data?dataset=DS-0102%403",
  },
  {
    id: "evidence",
    title: "Read proof scope without trusting a badge",
    task: "Reviewer",
    version: "FR-118 / MDL-0012 v0.5 metadata inspection",
    compatibleWith: { modelId: "MDL-0012", modelVersion: "0.5" },
    prerequisites: [
      "A run or dataset reference to inspect. The demo uses DS-0102 v3 and the MDL-0012 v0.5 metadata envelope.",
    ],
    next: "runway",
    steps: [
      "An envelope can be syntactically valid while its run, model or version is wrong.",
      "A matching context still needs authenticated artifacts and a supported verifier. Pasting verified:true cannot establish validity.",
      "Keep statistical evaluation, data location, transport protection, aggregation, DP and ZK claims separate.",
      "FZKML-EX-01 is standalone; no arbitrary classifier, cash-flow or DCF proof is established by this UI.",
    ],
    href: "/evidence?dataset=DS-0102%403",
  },
] as const;
/** Guides whose title or task contains the whole query (case-insensitive); an empty query matches all. */
export function filterGuides(query: string) {
  const q = query.toLowerCase();
  return GUIDES.filter((record) =>
    `${record.title} ${record.task}`.toLowerCase().includes(q),
  );
}
/**
 * Where a selected item stands relative to the current filtered results.
 * "result": it is one of the results, so its actions belong to a result.
 * "outside": the filter excludes it; its actions must not be offered until it is restored.
 * "missing": no item is selected.
 */
export function selectionPlacement(
  results: readonly { id: string }[],
  selectedId: string | undefined,
): "result" | "outside" | "missing" {
  if (!selectedId) return "missing";
  return results.some((record) => record.id === selectedId) ? "result" : "outside";
}
