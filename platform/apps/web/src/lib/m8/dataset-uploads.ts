import { DATED_FIELDS, DATED_FORMAT } from "@gefi/schemas/domain/dated-upload";
import { LEDGER_FIELDS, LEDGER_FORMAT, readCsv, UPLOAD_LIMITS } from "@gefi/schemas/domain/ledger-upload";
import { z } from "zod";
import { sha256Hex } from "./authorized-cash.ts";

// Read projections of the owner's upload routes (#1536, #1538). The owner checks the bytes, the rights and the totals; the browser displays them.
const minorTotals = z.record(z.string(), z.record(z.string(), z.string()));
export const uploadResponse = z.object({
  id: z.string(), state: z.enum(["receiving", "queued", "reconciled", "exceptions", "refused", "admitted", "rejected", "withdrawn", "expired"]),
  datasetId: z.string(), format: z.string(), purpose: z.object({ use: z.string(), output: z.string() }), source: z.object({ sourceId: z.string(), termsVersion: z.string() }),
  bytes: z.number().int(), sha256: z.string(), uploaderId: z.string(), expiresAt: z.string(), corrects: z.object({ uploadId: z.string(), reason: z.string() }).nullable(),
  receivedParts: z.array(z.object({ number: z.number().int(), sha256: z.string(), bytes: z.number().int() })), completedAt: z.string().nullable(),
  check: z.object({ rows: z.number().int(), refused: z.object({ code: z.string(), where: z.string() }).nullable(), totals: minorTotals.nullable(), exceptions: z.array(z.string()) }).nullable(),
  review: z.object({ reviewerId: z.string(), sha256: z.string(), reason: z.string() }).nullable(),
  snapshot: z.object({ id: z.string(), snapshotDigest: z.string().nullable(), use: z.string() }).nullable(),
});
export type Upload = z.infer<typeof uploadResponse>;
export const uploadsResponse = z.object({ uploads: z.array(uploadResponse) });
export const expiredResponse = z.object({ expired: z.array(z.string()) });
const ledgerRow = z.object({ entryId: z.string(), type: z.string(), date: z.string(), party: z.string(), invoice: z.string(), currency: z.string(), minor: z.string(), reverses: z.string(),
  source: z.object({ row: z.number().int(), cell: z.string(), amountText: z.string() }) });
const datedRow = z.object({ entityId: z.string(), period: z.string(), revisionId: z.string(), correctionOf: z.string().nullable(), kind: z.string(), value: z.string().nullable(), unit: z.string(), publishedAt: z.string(), source: z.object({ row: z.number().int() }) });
export const rowsResponse = z.object({ uploadId: z.string(), sha256: z.string(), rowsSha256: z.string(), timeZone: z.string().nullable(), rows: z.array(z.union([ledgerRow, datedRow])) });
export type Rows = z.infer<typeof rowsResponse>;
const dataset = z.object({ id: z.string(), name: z.string(), storageBoundary: z.string(), fields: z.array(z.object({ name: z.string() })) });
export type Dataset = z.infer<typeof dataset>;
export const datasetsResponse = z.object({ datasets: z.array(dataset), next: z.string().nullable() });
export const datasetResponse = z.object({ dataset, policy: z.object({ permittedUses: z.array(z.string()), permittedOutputs: z.array(z.string()), revoked: z.boolean(), expiresAt: z.string() }).nullable() });
export type Policy = NonNullable<z.infer<typeof datasetResponse>["policy"]>;

const viewHead = { id: z.string(), viewSha256: z.string(), recordSha256: z.string(), recordedBy: z.string(), recordedAt: z.string() };
export const viewsResponse = z.object({ views: z.array(z.object({ ...viewHead, datasetId: z.string(), purpose: z.string(), cutoff: z.string() })) });
export const viewResponse = z.object({ ...viewHead, request: z.object({ datasetId: z.string(), purpose: z.string(), cutoff: z.string() }), withdrawnUploadIds: z.array(z.string()),
  files: z.array(z.object({ uploadId: z.string(), availableAt: z.string(), role: z.enum(["read", "replaced", "correction_after_cutoff"]) })),
  view: z.object({ selected: z.array(z.object({ entityId: z.string(), period: z.string(), revisionId: z.string(), value: z.string(), unit: z.string() })),
    excluded: z.array(z.object({ deliveryId: z.string(), reason: z.string() })), missing: z.array(z.object({ entityId: z.string(), period: z.string(), reason: z.string() })), stale: z.array(z.object({ entityId: z.string(), latestPeriod: z.string().nullable() })) }) });
export type DatedView = z.infer<typeof viewResponse>;

/** The kind of file a dataset takes, from its registered fields. The owner compares them again. */
export function formatFor(fields: readonly { name: string }[]) {
  const names = fields.map(f => f.name).sort().join();
  return names === [...LEDGER_FIELDS].sort().join() ? LEDGER_FORMAT : names === [...DATED_FIELDS].sort().join() ? DATED_FORMAT : null;
}
export const FIELD_LABEL: Record<(typeof LEDGER_FIELDS)[number], string> = { entry_id: "Entry number", type: "Type", date: "Date", party: "Customer or supplier", invoice: "Invoice", currency: "Currency", amount: "Amount", reverses: "Entry it reverses" };
export const STATE: Record<Upload["state"], string> = { receiving: "Not completely sent", queued: "Sent, not checked", reconciled: "Agrees with your totals. Waiting for a second person", exceptions: "Does not agree with your totals", refused: "Could not be read",
  admitted: "Accepted", rejected: "Rejected", withdrawn: "Withdrawn and deleted", expired: "Not finished in time and deleted" };

export const words = (code: string) => code.replaceAll("_", " ");
/** What stops a file before anything is sent. */
export const fileProblem = (size: number) => size === 0 ? "This file is empty." : size > UPLOAD_LIMITS.bytes ? `This file is too large. The limit is ${UPLOAD_LIMITS.bytes / 1_000_000} MB.` : null;
/** The parts that still have to be sent. A received part with other bytes means that this is another file. */
export async function missingParts(bytes: Uint8Array<ArrayBuffer>, received: Upload["receivedParts"]) {
  const missing: { number: number; bytes: Uint8Array<ArrayBuffer> }[] = [];
  for (let number = 1; (number - 1) * UPLOAD_LIMITS.part < bytes.length; number++) {
    const part = bytes.slice((number - 1) * UPLOAD_LIMITS.part, number * UPLOAD_LIMITS.part), before = received.find(p => p.number === number);
    if (!before) missing.push({ number, bytes: part });
    else if (before.sha256 !== await sha256Hex(part.buffer)) throw new Error("upload_part_conflict");
  }
  return missing;
}
export function base64(bytes: Uint8Array) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
}
/** The separator and column names on the first line, for the person to confirm. Null when no separator gives the expected number of columns. */
export function readHeader(bytes: Uint8Array, columns: number) {
  const end = bytes.findIndex(b => b === 10 || b === 13), line = end < 0 ? bytes : bytes.subarray(0, end);
  for (const delimiter of [",", ";", "\t"] as const) {
    try { const header = readCsv(line, delimiter)[0] ?? []; if (header.length === columns) return { delimiter, header }; } catch { /* another separator may fit */ }
  }
  return null;
}
/** A column whose name says which field it is. Anything else is left for the person to choose. */
export const guessColumn = (field: string, header: readonly string[]) => {
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z]/g, ""), match = header.filter(name => plain(name) === plain(field));
  return match.length === 1 ? match[0]! : "";
};
const DIGITS: Record<string, number> = { USD: 2, CAD: 2, EUR: 2, JPY: 0 };
export const CURRENCIES = Object.keys(DIGITS);
export const minorDigits = (currency: string) => DIGITS[currency] ?? 2;
/** "-1,250.5" in USD is "-125050". Null when it is not an exact amount of that currency. */
export function toMinor(text: string, currency: string) {
  const match = /^(-?)(\d{1,15}|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(text.trim()), digits = minorDigits(currency);
  if (!match || (match[3] ?? "").length > digits) return null;
  const minor = BigInt(match[2]!.replaceAll(",", "") + (match[3] ?? "").padEnd(digits, "0"));
  return (match[1] && minor ? "-" : "") + minor.toString();
}

const REFUSED: Record<string, string> = {
  AMOUNT_INVALID: "An amount is not written the way you chose.", AMOUNT_PRECISION: "An amount has more decimals than its currency.", CELL_INVALID: "A cell is too long or holds characters that cannot be shown.", CSV_MALFORMED: "The quotation marks do not match.",
  CURRENCY_UNKNOWN: "A currency is not one of USD, CAD, EUR and JPY.", DATE_INVALID: "A date is not written the way you chose, or does not exist.", ENCODING_INVALID: "The file is not UTF-8 text.", ENTRY_DUPLICATE: "Two rows have the same entry number.",
  FIELD_INVALID: "A row has a missing or unexpected value.", FILE_EMPTY: "The file has no rows.", FORMULA_REFUSED: "A cell holds a formula. Save the file with values only.", MAPPING_AMBIGUOUS: "The column names are not the ones you chose.",
  ROW_WIDTH: "A row has too many or too few columns.", TOO_MANY_ROWS: "The file has more than 5,000 rows.", REVISION_DUPLICATE: "Two rows have the same revision.", REVISION_CONFLICT: "Two rows give one revision different values.",
  CORRECTION_CYCLE: "Corrections in the file point at each other.", CORRECTION_KEY_MISMATCH: "A correction is for another entity or day than the row it corrects.", CORRECTION_NOT_LATER: "A correction was not published after the row it corrects.", CORRECTION_OF_RETRACTION: "A row corrects one that was taken back.",
  AMBIGUOUS_REVISION_ORDER: "Two rows for the same day were published at the same time, so neither is the later one.", INVALID_DATE: "A date is not valid.", INVALID_INSTANT: "A time is not valid. It needs a time zone.", INVALID_TIME_ZONE: "A time zone is not known.", OFFSET_ZONE_MISMATCH: "A time does not fit its time zone.",
  INVALID_VALUE: "A value is not a plain decimal number.", INVALID_KIND: "A row has an unknown kind.", INVALID_IDENTITY: "A name or number is missing or not valid.", RETRACTION_TARGET_REQUIRED: "A row takes something back without naming it.", DATE_RANGE: "A date is out of range.", DUPLICATE_OR_EMPTY: "A list is empty or repeats an entry.",
};
export const explainRefusal = ({ code, where }: { code: string; where: string }) => `${REFUSED[code] ?? `The check answered “${code}”.`}${where ? ` See ${where === "header" ? "the first line" : where}.` : ""}`;
/** One sentence per difference that the check found. An unknown one is shown as it is. */
export function explainException(text: string, amount: (minor: string, currency: string) => string) {
  const [code, a = "", b = ""] = text.split(":");
  switch (code) {
    case "row_count": return `The file has ${a} rows. You entered ${b}.`;
    case "closing_cash_difference": return `Closing cash in ${a} differs from your books by ${amount(b, a)}.`;
    case "closing_receivable_difference": return `Money owed to you in ${a} differs from your books by ${amount(b, a)}.`;
    case "currency_without_control": return `The file has amounts in ${a}, and you entered no totals for it.`;
    case "unit_without_control": return `The file has values in ${a}, and you entered no sum for it.`;
    case "unit_sum_difference": return `The sum of the values in ${a} differs from yours by ${b}.`;
    case "reversal_unmatched": return `Entry ${a} reverses an entry that does not fit it.`;
    case "invoice_duplicate": return `Entry ${a} repeats an invoice.`;
    case "invoice_overpaid": return `The payments for entry ${a} are higher than its invoice.`;
    case "receipt_unmatched": return `Payment ${a} has no invoice in this file.`;
    case "receipt_currency": return `Payment ${a} is in another currency than its invoice.`;
    case "date_after_upload": return `Entry ${a} has a date after the file was sent.`;
    default: return `The check found “${text}”.`;
  }
}

const REASONS: Record<string, string> = {
  control_api_unavailable: "The service cannot be reached. Nothing is lost: try again.", dataset_uploads_unavailable: "File uploads are not available on this service.", verified_identity_required: "Sign in first.", unauthorized: "Sign in first.",
  not_found: "It does not exist, or you may not see it.", permission_denied: "You do not have permission for this.", invalid_upload_request: "Something in the form is missing or not valid. Nothing was recorded.", idempotency_conflict: "This was already sent with other entries. Read the page again.",
  upload_request_too_large: "That is too large to send.", upload_uploader_not_permitted: "The person who sent this file may not provide data for this dataset now.", upload_data_stays_with_participant: "This dataset stays at its provider, so it takes no files.", upload_dataset_schema_mismatch: "This dataset does not take this kind of file.",
  upload_source_right_missing: "The provider's permission does not cover this use now.", dataset_policy_exceeds_source: "The dataset's permission is wider than its source allows.", upload_correction_invalid: "A correction needs different content, for the same dataset, and an earlier file that can be corrected.",
  upload_grant_expired: "The time to send this file has run out. Start again.", upload_part_conflict: "This is not the file you started with.", upload_part_invalid: "A part of the file could not be used.", upload_size_exceeded: "The file is larger than you announced.", upload_incomplete: "The file has not arrived completely. Choose it again to send the rest.",
  upload_content_mismatch: "The content is not the one that was announced or reviewed.", upload_duplicate_content: "This dataset already has a file with exactly this content.", upload_check_for_another_format: "That check is for another kind of file.", upload_belongs_to_another_person: "Another person started this upload.",
  upload_independence_required: "You sent this file, so someone else has to decide.", upload_content_deleted: "This file was deleted.", upload_history_changed: "The stored history of this file does not match its own record. Tell your administrator.",
  dated_view_right_missing: "The provider's permission does not cover this use now.", dated_view_file_withdrawn: "A file behind this view was withdrawn, so the view can no longer be read.", dated_view_cutoff_in_future: "The moment has to be in the past.", dated_view_too_many_files: "This dataset has too many files for one view.", dated_view_too_many_rows: "The files hold too many rows for one view.",
  dated_view_changed: "The stored view does not match its own record. Tell your administrator.", dated_view_content_deleted: "This view was deleted.", };
export const explain = (code: string): string => REASONS[code] ?? (code.startsWith("dated_view_") ? REFUSED[code.slice(11).toUpperCase()] : undefined) ?? (code.startsWith("upload_not_allowed_from_") ? "Someone changed this file after you opened it. Read it again." : `The service answered “${code}”.`);
/** Refusals of one action, after which the person may still read the page. */
const ACTION = new Set(["upload_independence_required", "upload_belongs_to_another_person", "permission_denied"]);
export const endsReading = (status: number, code: string, reading: boolean) => status === 401 || (reading && [403, 404, 410, 503].includes(status)) || (!reading && status === 403 && !ACTION.has(code));
export { DATED_FIELDS, DATED_FORMAT, LEDGER_FIELDS, LEDGER_FORMAT, UPLOAD_LIMITS };
