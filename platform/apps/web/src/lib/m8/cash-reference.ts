// #1533: the published reference for the exact calculation version recorded in a stored cash result.
/** The reading page covers review, input changes and export for this version only. */
export const CASH_REFERENCE_VERSION = "cashflow-1.0.0";

/** Null for any other version: no nearby reference is offered in its place. The link names no run, project or amount. */
export function cashReferenceHref(numericsVersion: unknown): string | null {
  return numericsVersion === CASH_REFERENCE_VERSION ? "/learn?doc=cash-review#learning-reference-heading" : null;
}

/** The calculation version named in the verified result bytes, or null when the bytes do not name one. */
export function recordedNumericsVersion(document: unknown): string | null {
  const version = (document as { result?: { numericsVersion?: unknown } } | null)?.result?.numericsVersion;
  return typeof version === "string" && version ? version : null;
}

export const cashReferenceLabel = (numericsVersion: string) => `Review and export reference for ${numericsVersion} (opens in a new tab)`;
