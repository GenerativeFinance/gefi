// What the selected run's local review packet holds, item by item, for #98 criterion 1. Each item says whether it
// is present on this page, missing, or not established, and points to where that is shown. Nothing here is
// fetched: the statuses describe the browser-only packet, not a hosted review scope.
import type { RunSnapshot } from "./model-workspace.ts";

export type PacketItemStatus = "present" | "missing" | "not_established";

export const PACKET_ITEM_KEYS = [
  "assumptions",
  "formulas",
  "sources",
  "data_rights",
  "evaluation",
  "code",
  "proof_scope",
] as const;

export type PacketItem = Readonly<{
  key: (typeof PACKET_ITEM_KEYS)[number];
  label: string;
  status: PacketItemStatus;
  detail: string;
  // An element id on the review page, or a metric on the calculation guide. Absent when nothing is shown.
  shownAt?: { anchor: string } | { guide: "closing" | "reconciliation" };
}>;

export const PACKET_STATUS_LABEL: Record<PacketItemStatus, string> = {
  present: "Present",
  missing: "Missing",
  not_established: "Not established",
};

export function packetContents(run: RunSnapshot, reconciled: boolean): readonly PacketItem[] {
  const sources = new Set(run.assumptions.map((a) => a.source));
  return [
    {
      key: "assumptions",
      label: "Financial assumptions",
      status: "present",
      detail: `${run.assumptions.length} frozen values with units in ${run.assumptionVersion}.`,
      shownAt: { anchor: "snapshot-inputs" },
    },
    {
      key: "formulas",
      label: "Formulas",
      status: "present",
      detail: `Closing cash, runway and C-01 are explained for ${run.id} on the calculation guide. There is no versioned formula artifact, and formula editing is unavailable.`,
      shownAt: { guide: "closing" },
    },
    {
      key: "sources",
      label: "Sources",
      status: "present",
      detail: `Each assumption names a fixture source and owner (${sources.size} distinct). These are fixture labels, not source documents.`,
      shownAt: { anchor: "snapshot-inputs" },
    },
    {
      key: "data_rights",
      label: "Data rights",
      status: "not_established",
      detail: "No dataset licence or use policy is bound to this run.",
      shownAt: { anchor: "packet-scope" },
    },
    {
      key: "evaluation",
      label: "Evaluation",
      status: "present",
      detail: `C-01 reconciliation ${reconciled ? "passes" : "fails"} for this run. That is an arithmetic check only; no forecast-quality evaluation exists.`,
      shownAt: { anchor: "c01-reconciliation" },
    },
    {
      key: "code",
      label: "Code and configuration",
      status: "missing",
      detail: `Only the model name ${run.modelId} v${run.modelVersion} is recorded; no code or configuration reference is bound to this run. The code references in the static prototype below belong to a separate fixture.`,
    },
    {
      key: "proof_scope",
      label: "Proof scope",
      status: "not_established",
      detail: "No proof or verified computation covers this run.",
      shownAt: { anchor: "packet-scope" },
    },
  ];
}

export function packetCounts(items: readonly PacketItem[]): Record<PacketItemStatus, number> {
  const counts: Record<PacketItemStatus, number> = { present: 0, missing: 0, not_established: 0 };
  for (const item of items) counts[item.status] += 1;
  return counts;
}
