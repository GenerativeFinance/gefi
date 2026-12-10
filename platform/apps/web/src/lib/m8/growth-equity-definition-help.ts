import evidence from "./growth-equity-definition-evidence.json" with { type: "json" };

/** Read-only help projection of three already retained public synthetic cases. */
export const growthEquityDefinitionEvidence = evidence;
export const growthEquityDefinitionAvailability = [
  { label: "Recorded examples", value: "Available · synthetic numerical evidence" },
  { label: "Authorized execution", value: "Unavailable on this definition page" },
  { label: "Predictive performance", value: "Not measured by these examples" },
] as const;

export function growthEquityDefinitionSourceHref(sourceLine?: number) {
  const href = `https://github.com/GenerativeFinance/gefi/blob/${evidence.source.revision}/${evidence.source.path}`;
  return sourceLine === undefined ? href : `${href}#L${sourceLine}`;
}
