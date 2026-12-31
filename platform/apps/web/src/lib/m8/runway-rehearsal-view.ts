// #2267: what the recorded runway page may show of a rehearsed explanation (#2266). The checks run in the application; this
// module only decides what a reader sees. An answer that is not supported has no text here, only a reason and a next step.
import { formatMinor } from "./minor-units.ts";
import example from "./runway-rehearsal-example.json" with { type: "json" };

export type Figure = (typeof example)["figures"][number];
const LABELS: Readonly<Record<string, string>> = { opening_cash: "Opening cash", monthly_receipts: "Receipts per month", monthly_payments: "Payments per month",
  net_burn: "Net burn per month", static_runway: "Runway at that net burn", closing_cash: "Closing cash" };
export function figureText({ name, value, scale, unit, currency, basis, period }: Figure) {
  const [start, end] = period.split("/"), [top, bottom] = value.split("/");
  return { label: LABELS[name] ?? name.replaceAll("_", " "),
    value: unit === "months" ? `${BigInt(top!) / BigInt(bottom!)} complete months (exactly ${top} / ${bottom})` : formatMinor(value, scale, currency!),
    basis: basis === "forecast" ? "Forecast" : "Assumption", when: end ? `${start} to ${end} (end excluded)` : `On ${start}` };
}

const STEPS = {
  rules: ["The answer was prepared under other rules than the ones in force.", "Prepare the rehearsal again with the current rules."],
  scope: ["The request or the answer has a form that is not allowed.", "Ask only for an explanation of one stored GF-M38 result."],
  access: ["This result may not be used for an explanation under the current access.", "Ask a project owner which results you may use."],
  source: ["The source of the result cannot be used as it stands.", "Check the source in the record of the run, then calculate a new run if it changed."],
  run: ["The stored result itself cannot be used.", "Open the record of the run to see its state."],
  request: ["A figure in the request differs from the stored result.", "Start again from the stored figures."],
  answer: ["A figure or a comparison in the answer does not match the stored result.", "Use the stored figures instead of the answer."],
  cite: ["The answer uses a figure without a valid source.", "Use the stored figures, which each have a source."],
  none: ["The answer says that the evidence does not cover the question.", "Read the stored figures, or add the missing evidence first."],
} as const;
const REASONS: Readonly<Record<string, keyof typeof STEPS>> = {
  operation_mismatch: "rules", prompt_mismatch: "rules", tool_mismatch: "rules", mapping_mismatch: "rules",
  json_not_exact: "scope", model_version_unsupported: "scope", operation_unsupported: "scope", trace_not_permitted: "scope", answer_shape_not_permitted: "scope",
  not_found: "access", record_not_available: "access", purpose_not_permitted: "access", project_not_synthetic: "access",
  evidence_mismatch: "source", dataset_mismatch: "source", evidence_stale: "source", source_withdrawn: "source", source_corrected: "source", source_not_recorded: "source", source_ambiguous: "source",
  result_withheld: "run", record_damaged: "run", model_activation_revoked: "run",
  argument_mismatch: "request", argument_missing: "request", period_not_available: "request",
  value_altered: "answer", unit_mismatch: "answer", period_mismatch: "answer", basis_mismatch: "answer", comparison_false: "answer", not_comparable: "answer",
  uncited_figure: "cite", citation_not_found: "cite", evidence_missing: "none",
};
/** A reason such as `argument_mismatch:net_burn:unit` names the field after the first colon. An unknown reason still withholds. */
export function reasonText(reason: string) {
  const step = REASONS[reason.split(":")[0]!];
  const [why, next] = step ? STEPS[step] : ["The answer was withheld.", "Use the stored figures."];
  return { known: step !== undefined, why, next };
}

export const SUPPORTED = "supported";
export const REHEARSAL_CASES = [{ id: SUPPORTED, name: "an answer that matches the stored result" }, ...example.cases.map(({ id, name }) => ({ id, name }))];
export type RehearsalView =
  | { status: "supported"; statements: readonly { text: string; cites: readonly Figure[] }[] }
  | { status: "abstained" | "refused"; reason: string; why: string; next: string };

/** One case, or null for an address that names none. */
export function rehearsalView(id: string): RehearsalView | null {
  if (id === SUPPORTED) return { status: SUPPORTED, statements: example.statements.map(({ text, cites }) => ({ text: text.replaceAll("_", " "),
    cites: cites.map((cite) => example.figures.find((figure) => figure.id === cite)!) })) };
  const found = example.cases.find((row) => row.id === id);
  if (!found) return null;
  const { why, next } = reasonText(found.reason);
  return { status: found.status === "abstained" ? "abstained" : "refused", reason: found.reason, why, next };
}
export const rehearsal = example;
