/**
 * What a reader should know before using a result (#1542): something was left out, is too old, or was not decided.
 * Each note names one field that the model itself fills. The page repeats what the saved result says and judges nothing.
 * A result that the service itself calls inconclusive already says why; see `run-reasons.ts`.
 */
import type { Json } from "./model-run-form.ts";
import { isFraction, plotOf } from "./model-run.ts";

/** The field of the result, and the sentence. The value goes in place of "{n}". */
export type CautionRule = readonly [path: string, text: string];

const OLD_SOURCES: CautionRule = ["warnings", "Some of the source data is older than the limit in the inputs."];

export const CAUTIONS: Readonly<Record<string, readonly CautionRule[]>> = {
  "GF-M09": [
    ["excludedNotApprovedVendors", "Vendors that are not approved, and so not assessed: {n}."],
    ["withheld.evidenceReceivedAfterAsOf", "Reports that arrived after the day of the assessment, and so were not used: {n}."],
    ["withheld.incidentsReportedAfterAsOf", "Incidents that were reported after the day of the assessment, and so were not used: {n}."],
  ],
  "GF-M13": [
    ["missingDocuments", "Kinds of documents that are missing: {n}."],
    ["withheldAfterCutoff.count", "Documents that arrived after the last day that counts, and so were not used: {n}."],
  ],
  "GF-M14": [["withheldQuotes.count", "Exchange rates that were quoted after the request, and so were not used: {n}."]],
  "GF-M92": [
    ["cohortsBehindValuationDate", "Accident years whose newest claims are missing, so that their result rests on older ones: {n}."],
    ["factorsFromOneYear", "Steps that rest on the claims of one accident year only: {n}."],
  ],
  "GF-M17": [
    ["documentFindings", "The document changed, but its version name did not. Check which text is the right one."],
    ["dateFindings", "Dates of the document that do not fit together: {n}."],
    ["passagesWithoutObligation", "Passages of the newer version that no policy is linked to: {n}."],
    ["obligationsWithoutPassage", "Policies that are linked to a passage in neither version: {n}."],
  ],
  "GF-M18": [
    ["excludedEvidence", "Records of evidence that were not used, such as those from outside the period: {n}."],
    ["flags", "Statements or numbers that contradict each other, or cannot be checked: {n}. This does not say which one is right."],
    ["compositeScore.excludedTopics", "Topics without a place, because a score is missing: {n}."],
  ],
  "GF-M19": [["unresolvedPriorityCount", "Claims without a rank: {n}. Nothing is paid out before each claim has one."]],
  "GF-M26": [["unresolvedDiligenceCount", "Open points of the separation, such as lines without a place or undecided dependencies: {n}."]],
  "GF-M28": [["unresolvedValuationIds", "Assets or debts without a value: {n}. Goodwill cannot be calculated before each has one."]],
  "GF-M31": [OLD_SOURCES],
  "GF-M33": [["staleHoldingNavShare", "Part of the portfolio value that rests on old valuations: {n}."]],
  "GF-M34": [["unresolvedInstrumentCount", "Contracts that are not converted yet, and so are not in the fully diluted total: {n}."]],
  "GF-M38": [OLD_SOURCES],
  "GF-M53": [OLD_SOURCES],
  "GF-M61": [
    ["eventsAfterCutoffExcluded", "Events that were published after the last day that counts, and so were not used: {n}."],
    ["futureTermsExcluded", "Deal terms that were published after the last day that counts, and so were not used: {n}."],
  ],
  "GF-M63": [OLD_SOURCES],
  "GF-M67": [
    ["excluded", "Securities without a place in the ranking: {n}."],
    ["coverage.staleObservationsExcluded", "Figures that are too old, and so were not used: {n}."],
  ],
  "GF-M69": [["staleSecurities", "Companies whose last price is older than the limit: {n}."]],
  "GF-M77": [["contradictions", "Figures that two documents give differently: {n}."]],
  "GF-M83": [
    ["excludedAfterCutoff.accountsOpenedAfterCutoff", "Accounts that were opened after the last day that counts, and so were not used: {n}."],
    ["excludedAfterCutoff.balanceSnapshots", "Balances from after the last day that counts, which were not used: {n}."],
  ],
  "GF-M89": [["excludedCount", "Option prices that were not accepted, and so have no volatility: {n}."]],
};

const isRecord = (value: unknown): value is Record<string, Json> => typeof value === "object" && value !== null && !Array.isArray(value);
const at = (output: Record<string, Json>, path: string) =>
  path.split(".").reduce<Json | undefined>((value, step) => isRecord(value) && Object.hasOwn(value, step) ? value[step] : undefined, output);

/** The number to print, or null when there is nothing to say: no field, no value, zero or an empty list. */
function amountOf(value: Json | undefined): string | null {
  if (Array.isArray(value)) return value.length > 0 ? String(value.length) : null;
  if (typeof value === "number") return value > 0 ? String(value) : null;
  if (!isFraction(value)) return null;
  const share = plotOf(value);
  return share !== null && share > 0 ? `about ${Number((share * 100).toPrecision(3))}%` : null;
}

export const runCautions = (experimentId: string, output: Record<string, Json>): string[] =>
  (Object.hasOwn(CAUTIONS, experimentId) ? CAUTIONS[experimentId]! : []).flatMap(([path, text]) => {
    const amount = amountOf(at(output, path));
    return amount === null ? [] : [text.replace("{n}", amount)];
  });
