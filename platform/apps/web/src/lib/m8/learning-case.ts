/**
 * The cash-timing lesson (#1532): a prediction, a worked cash shortfall and an unseen case marked in four separate parts.
 * It runs no model, starts no job and saves nothing outside this browser session. A result is not a grade or a certificate.
 */
import data from "./learning-case.json" with { type: "json" };

export type CashEvent = { id: string; date: string; kind: string; amountMinor: string; label: string };
export type CashCase = { id: string; openingDate: string; openingMinor: string; events: CashEvent[]; distractors: { id: string; label: string }[]; expected: { lowestMinor: string; lowestDate: string; closingMinor: string; neededMinor: string } };
export const LESSON: { id: string; version: string; currency: string; reviewer: string | null; limits: { id: string; text: string; right?: boolean }[]; cases: CashCase[] } = data;
export const WORKED = LESSON.cases[0]!, UNSEEN = LESSON.cases[1]!;
export const LESSON_SCOPE = `case:${LESSON.id}`;

export const money = (minor: string) => {
  const value = BigInt(minor), size = value < 0n ? -value : value;
  return `${value < 0n ? "−" : ""}$${(size / 100n).toLocaleString("en-US")}.${String(size % 100n).padStart(2, "0")}`;
};

/** The balance after each dated amount, and the first lowest one. Exact cents. */
export function balances(item: CashCase) {
  let cash = BigInt(item.openingMinor);
  const rows = [{ date: item.openingDate, label: "Opening cash", amountMinor: "0", balanceMinor: item.openingMinor }];
  for (const event of item.events) {
    const change = BigInt(event.amountMinor) * (event.kind === "payment" ? -1n : 1n);
    cash += change;
    rows.push({ date: event.date, label: event.label, amountMinor: String(change), balanceMinor: String(cash) });
  }
  const lowest = rows.reduce((low, row) => (BigInt(row.balanceMinor) < BigInt(low.balanceMinor) ? row : low));
  const needed = BigInt(lowest.balanceMinor) < 0n ? -BigInt(lowest.balanceMinor) : 0n;
  return { rows, lowest, closingMinor: String(cash), neededMinor: String(needed) };
}

/** Cents from what a person types, or null. "$1,234.50" and "1234.5" are read; a third decimal is not rounded away. */
export function centsOf(text: string): string | null {
  const match = /^\$?(\d{1,3}(?:,\d{3})+|\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.trim());
  return match ? String(BigInt(match[1]!.replaceAll(",", "")) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"))) : null;
}

export type Answer = { inputs: string[]; amount: string; unit: string; decision: string; limit: string };
export const PARTS = { inputs: "Which amounts count", amount: "Amount and unit", decision: "Decision", limit: "Limit" } as const;
export type Part = keyof typeof PARTS;

/** The parts still to fill in. An unfinished answer is not an attempt. */
export const missingParts = (answer: Answer): Part[] => (Object.keys(PARTS) as Part[]).filter((part) =>
  part === "inputs" ? answer.inputs.length === 0 : part === "amount" ? centsOf(answer.amount) === null || !answer.unit : !answer[part]);

export function mark(item: CashCase, answer: Answer) {
  const solved = balances(item), cents = centsOf(answer.amount), used = ["opening", ...item.events.map(({ id }) => id)].sort();
  const parts: Record<Part, boolean> = {
    inputs: JSON.stringify([...new Set(answer.inputs)].sort()) === JSON.stringify(used),
    amount: answer.unit === "dollars" && cents === solved.neededMinor,
    decision: answer.decision === (solved.neededMinor === "0" ? "none" : "act"),
    limit: LESSON.limits.find(({ id }) => id === answer.limit)?.right === true,
  };
  // Mistakes that would leave a real shortfall unnoticed, or misstate it a hundredfold or more.
  const critical = [
    ...(!parts.decision && solved.neededMinor !== "0" ? ["A later receipt does not undo an earlier shortfall."] : []),
    ...(!parts.amount && answer.unit !== "dollars" ? ["The amount is right only with its unit. These figures are in dollars."] : []),
  ];
  return { parts, right: Object.values(parts).filter(Boolean).length, critical };
}

export type Outcome = "viewed" | "not_yet" | "assisted" | "independent";
export const OUTCOME_TEXT: Readonly<Record<Outcome, string>> = {
  viewed: "Viewed. No answer to the unseen case yet.", not_yet: "Tried. Not all four parts are right yet.",
  assisted: "All four parts right, with a hint or after feedback.", independent: "All four parts right on the first try, without a hint.",
};
/** One outcome from every try at the unseen case. A later success never turns earlier help into an independent one. */
export function outcomeOf(tries: readonly ReturnType<typeof mark>[], hintUsed: boolean): Outcome {
  const passed = (result: ReturnType<typeof mark>) => result.right === 4 && result.critical.length === 0;
  if (tries.length === 0) return "viewed";
  if (!tries.some(passed)) return "not_yet";
  return passed(tries[0]!) && !hintUsed ? "independent" : "assisted";
}

/** What this session remembers. A result from another version is reported as such and never carried over. */
export function remembered(drafts: readonly { kind: string; scope: string; payload: unknown }[]) {
  const last = drafts.filter((draft) => draft.kind === "learning" && draft.scope === LESSON_SCOPE).at(-1)?.payload as { version?: string; outcome?: string } | undefined;
  if (!last || !last.outcome || !Object.hasOwn(OUTCOME_TEXT, last.outcome)) return null;
  return last.version === LESSON.version ? { outcome: last.outcome as Outcome } : { changedFrom: String(last.version) };
}
