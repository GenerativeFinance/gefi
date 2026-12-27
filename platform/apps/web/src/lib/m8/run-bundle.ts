/**
 * What the run record page (#1292) and the bundle review page (#1295) print about one evidence bundle (#1262): the twelve
 * items in order, the reason for each missing one, the stages a run has passed, and a comparison of two bundles. It renders
 * nothing and infers nothing: an item is either bound to records or absent with the contract's own reason.
 */
import { EVIDENCE_ITEMS, type AbsentReason, type EvidenceBundle, type EvidenceItem, type RecordRef } from "@gefi/schemas/domain/evidence-bundle";
import { NOT_RECORDED, RUN_RECORD_ITEMS, type AttemptRead } from "./run-record.ts";

export type ItemName = keyof EvidenceBundle["items"];

/** Printed for each contract reason (board #1260, table "reasons"). */
export const ABSENT_TEXT: Record<AbsentReason, string> = {
  no_dataset_input: "No dataset: inputs entered by the analyst.",
  cutoff_or_split_not_recorded: "The run manifest does not record both a cutoff and a data split.",
  randomness_not_declared: "This manifest version does not declare a seed or a runtime profile.",
  logs_not_recorded: "No run kind records redacted logs yet.",
  baseline_not_recorded: "Only a registered study names a baseline.",
  not_reviewed: "No review decision is recorded.",
  review_scope_not_recorded: "A review exists, but it was recorded without a scope, so it cannot fill this item.",
  review_stale: "The evidence changed after the review. A new review is needed.",
  reproduction_not_available: "No way to repeat this kind of run is recorded.",
};

/** The contract keeps the items in the definition-of-done order, which is also the order of the printed labels. */
export const BUNDLE_ITEMS = EVIDENCE_ITEMS.map((name, index) => ({ name, number: index + 1, label: RUN_RECORD_ITEMS[index]!.label }));

/** Four headings; each item keeps its number, so a reviewer can cite "item 9". */
export const ITEM_GROUPS: readonly { title: string; items: readonly ItemName[] }[] = [
  { title: "What ran", items: ["modelVersion", "configuration", "runtime", "randomness"] },
  { title: "What it read", items: ["datasets", "cutoffAndSplit"] },
  { title: "What was checked", items: ["validation", "logs", "baseline", "outcome"] },
  { title: "Who decided and how to repeat it", items: ["review", "reproduction"] },
];

export type PrintedItem = { name: ItemName; number: number; label: string; records: readonly RecordRef[]; missing: string | null };

export function printedItem(name: ItemName, item: EvidenceItem): PrintedItem {
  const { number, label } = BUNDLE_ITEMS.find((entry) => entry.name === name)!;
  return "bound" in item ? { name, number, label, records: item.bound, missing: null }
    : { name, number, label, records: [], missing: `${NOT_RECORDED}. ${ABSENT_TEXT[item.absent.reason]}` };
}

export const printedItems = (bundle: EvidenceBundle) => BUNDLE_ITEMS.map(({ name }) => printedItem(name, bundle.items[name]));

/** "dataset_policy" → "dataset policy"; "review.research_use" → "review: research use". */
export const kindText = (kind: string) => kind.replace(".", ": ").replaceAll("_", " ");

export type Stage = { name: string; done: boolean; text: string };

/** The stages of a run in words (board G11-S11). A failed check still completes "Checked": the outcome says that it failed. */
export function runStages(first: AttemptRead, reviewState: string | null, evidenceText: string): Stage[] {
  const receipt = first.receipts[0];
  const asked = reviewState !== null && reviewState !== "none";
  const reviewed = reviewState === "approved" || reviewState === "rejected";
  return [
    { name: "Inputs recorded", done: true, text: "The run manifest is stored." },
    { name: "Calculated", done: !!receipt, text: receipt ? "Output stored with a receipt." : "No output stored." },
    { name: "Checked", done: !!first.evidence && first.evidence.status !== "not_run", text: evidenceText },
    { name: "Awaiting review", done: asked, text: reviewState === null ? "The review state could not be read."
      : !asked ? "No review requested." : reviewed ? "A review was requested." : reviewState === "stale" ? "The evidence changed. A new review is needed." : "An assigned reviewer acts next." },
    { name: "Reviewed", done: reviewed, text: reviewState === "approved" ? "Approved for at least one use." : reviewState === "rejected" ? "Rejected." : "No current decision." },
  ];
}

/** One state for the header when a result has reviews for several uses. A rejection outweighs any other state. */
export function strongestReview(states: Record<string, string>): string {
  const found = new Set(Object.values(states));
  return ["rejected", "stale", "pending", "approved"].find((state) => found.has(state)) ?? "none";
}

export type ItemDifference = { name: ItemName; number: number; label: string; result: "same" | "changed" | "one_run_only" | "neither"; text: string };

/** Compares two bundles item by item (board G11-S16). Runs of different models are refused; an item missing in both is never "same". */
export function compareBundles(left: EvidenceBundle, right: EvidenceBundle): ItemDifference[] | null {
  if (left.subject.modelDefinitionId !== right.subject.modelDefinitionId) return null;
  const keys = (records: readonly RecordRef[]) => records.map((record) => `${record.kind} ${record.id} ${record.sha256}`).sort();
  return BUNDLE_ITEMS.map(({ name, number, label }) => {
    const a = left.items[name], b = right.items[name];
    const row = (result: ItemDifference["result"], text: string) => ({ name, number, label, result, text });
    if ("absent" in a && "absent" in b) return row("neither", "Not recorded in either");
    if ("absent" in a) return row("one_run_only", `Recorded in the other run only. This run: ${ABSENT_TEXT[a.absent.reason]}`);
    if ("absent" in b) return row("one_run_only", `Recorded in this run only. The other run: ${ABSENT_TEXT[b.absent.reason]}`);
    const [first, second] = [keys(a.bound), keys(b.bound)];
    if (first.join("\n") === second.join("\n")) return row("same", "Same");
    const changed = new Set([...first.filter((key) => !second.includes(key)), ...second.filter((key) => !first.includes(key))].map((key) => kindText(key.split(" ")[0]!)));
    return row("changed", `Changed: ${[...changed].sort().join(", ")}`);
  });
}
