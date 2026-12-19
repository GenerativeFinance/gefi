/**
 * Funding brief edit → review → retain (#110).
 *
 * One list of plain-language fields drives the form, the error summary and the
 * review, so the owner reads the same names in all three. A retained brief is a
 * LocalDraft of kind "funding" scoped to its project: it lives in this tab's
 * memory only, and nothing here submits, awards or pays anything.
 */
export const FUNDING_PROJECT = "PRJ-014";

export const INSTRUMENTS = {
  task_bounty: "Task bounty",
  rd_sponsorship: "Research sponsorship",
} as const;
export type Instrument = keyof typeof INSTRUMENTS;

export type BriefField = Readonly<{
  name: string;
  label: string;
  hint: string;
  long?: boolean;
}>;

/** Form order is review order. `instrument` and `subject` are choices; the rest are text. */
export const BRIEF_FIELDS: readonly BriefField[] = [
  { name: "instrument", label: "Type of funding", hint: "A bounty pays for a defined task; a sponsorship funds research milestones. Neither is an investment." },
  { name: "subject", label: "What the work is about", hint: "A label on the brief, such as a model or a paper bot. It does not change the type of funding and is not a stake in what the work produces." },
  { name: "amount", label: "Requested amount (USD)", hint: "Whole dollars or cents, for example 4000 or 4,000.50. This is a request, not committed or available money." },
  { name: "deliverable", label: "What will be delivered", hint: "The concrete output the reviewer will receive.", long: true },
  { name: "evidence", label: "Evidence of delivery", hint: "What the reviewer checks to accept it, such as a passing test or a reproduced run.", long: true },
  { name: "milestone", label: "Milestone and deadline", hint: "For example: draft module by 15 Dec 2026." },
  { name: "rights", label: "Ownership and rights", hint: "Who owns the code, data and model results, and under which licence.", long: true },
  { name: "reviewer", label: "Who reviews the deliverable", hint: "The person or role that accepts or rejects the work." },
  { name: "dispute", label: "Changes and disputes", hint: "How change requests and disagreements are settled.", long: true },
];

/** G09-S02: what the work is about. A label only; a bot or model can be the subject of a development brief, never an investment. */
export const SUBJECT_LABELS = {
  model: "A model",
  bot: "A paper bot or strategy code",
  dataset: "A dataset mapping or test",
  other: "Something else",
} as const;
const CHOICE_FIELDS = new Set(["instrument", "subject", "amount"]);

export const TEXT_LIMIT = 1000;
export const AMOUNT_LIMIT = 1_000_000_000;

export const EXAMPLE_BRIEF: Readonly<Record<string, string>> = {
  instrument: "task_bounty",
  subject: "model",
  amount: "4000",
  deliverable: "Receivables-lag step for the cash-flow template, with unit tests",
  evidence: "Re-running RUN-2291 inputs reproduces lag-adjusted closing cash within USD 1",
  milestone: "Draft module by 15 Dec 2026",
  rights: "Contributor licenses the code under Apache-2.0; Northwind keeps its data",
  reviewer: "Model owner for MDL-0007",
  dispute: "One change request, then a second reviewer within 5 business days",
};

/** Parses "4000", "4,000" or "4,000.50" into cents; anything else is null. */
export function parseUsdCents(raw: string): number | null {
  const text = raw.trim();
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replaceAll(",", "").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatUsdCents(cents: number) {
  return `USD ${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Field name → message, in form order. Empty means the brief can be reviewed. */
export function briefErrors(input: Readonly<Record<string, string | undefined>>) {
  const errors: Record<string, string> = {};
  if (!(input.instrument && input.instrument in INSTRUMENTS))
    errors.instrument = "Choose a task bounty or a research sponsorship.";
  if (!(input.subject && input.subject in SUBJECT_LABELS))
    errors.subject = "Choose what the work is about.";
  const cents = parseUsdCents(input.amount ?? "");
  if (cents === null || cents <= 0 || cents > AMOUNT_LIMIT * 100)
    errors.amount = (input.amount ?? "").trim()
      ? "Enter an amount in US dollars above 0 and at most 1,000,000,000, for example 4000 or 4,000.50."
      : "Enter the requested amount in US dollars.";
  for (const field of BRIEF_FIELDS.filter((f) => !CHOICE_FIELDS.has(f.name))) {
    const value = (input[field.name] ?? "").trim();
    if (!value) errors[field.name] = `Describe ${field.label.toLowerCase()}.`;
    else if (value.length > TEXT_LIMIT)
      errors[field.name] = `Shorten ${field.label.toLowerCase()} to ${TEXT_LIMIT.toLocaleString("en-US")} characters.`;
  }
  return errors;
}

/** The exact payload a retained brief stores: trimmed text and the amount in cents. */
export function briefPayload(input: Readonly<Record<string, string | undefined>>) {
  const payload: Record<string, string> = {};
  for (const field of BRIEF_FIELDS) payload[field.name] = (input[field.name] ?? "").trim();
  payload.amount = String(parseUsdCents(payload.amount));
  return payload;
}

/** Review rows with display values, in form order. */
export function briefRows(payload: Readonly<Record<string, string>>) {
  return BRIEF_FIELDS.map((field) => ({
    name: field.name,
    label: field.label,
    value:
      field.name === "instrument"
        ? INSTRUMENTS[payload.instrument as Instrument] ?? payload.instrument
        : field.name === "subject"
          ? SUBJECT_LABELS[payload.subject as keyof typeof SUBJECT_LABELS] ?? payload.subject
        : field.name === "amount"
          ? formatUsdCents(Number(payload.amount))
          : payload[field.name],
  }));
}

/** One line naming the project, type and amount, used in receipts and the retained list. */
export function briefSummary(payload: Readonly<Record<string, string>>) {
  return `${FUNDING_PROJECT} · ${INSTRUMENTS[payload.instrument as Instrument] ?? payload.instrument} · ${formatUsdCents(Number(payload.amount))}`;
}
