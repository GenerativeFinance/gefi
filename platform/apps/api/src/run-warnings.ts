// #82: user-visible warnings for a retained run output, read from the producer's own stored bytes.
// The warnings are not recomputed or inferred: they are whatever the receipt-bound output declared.
export type RunWarningsStatus = "reported" | "none_reported" | "not_reported_by_producer" | "unreadable";
export type RunWarnings = { warningsStatus: RunWarningsStatus; warnings: string[] | null };

const MAX_WARNINGS = 256, MAX_WARNING_LENGTH = 2048;

/** Reads `output.warnings` (run envelope) or a top-level `warnings` from receipt-bound JSON bytes. */
export function runWarnings(bytes: Uint8Array, mediaType: string): RunWarnings {
  const unreadable: RunWarnings = { warningsStatus: "unreadable", warnings: null };
  if (!/^application\/json\b/i.test(mediaType)) return unreadable;
  let body: unknown;
  try { body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return unreadable; }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return unreadable;
  const record = body as Record<string, unknown>;
  const output = record.output;
  const fromOutput = output !== null && typeof output === "object" && !Array.isArray(output) &&
    Object.prototype.hasOwnProperty.call(output, "warnings");
  if (!fromOutput && !Object.prototype.hasOwnProperty.call(record, "warnings")) return { warningsStatus: "not_reported_by_producer", warnings: null };
  const value = fromOutput ? (output as Record<string, unknown>).warnings : record.warnings;
  if (!Array.isArray(value) || value.length > MAX_WARNINGS ||
    !value.every(item => typeof item === "string" && item.length > 0 && item.length <= MAX_WARNING_LENGTH)) return unreadable;
  return value.length === 0 ? { warningsStatus: "none_reported", warnings: [] } : { warningsStatus: "reported", warnings: [...value] };
}
