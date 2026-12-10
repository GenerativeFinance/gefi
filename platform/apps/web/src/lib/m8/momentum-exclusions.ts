export const momentumRankingLabels = { priceOnly: "Price-only ranking", surpriseOnly: "Surprise-only ranking", combined: "Combined ranking" } as const;
export type MomentumRanking = keyof typeof momentumRankingLabels;
export type MomentumAbsenceRecord = {
  id: string; attempt: number; originId: string; asOfDate: string; cutoff: string; outcome: string;
  modelVersion: string; configurationSha256: string; pointer: string; windowStart: string;
  inputUniverse: { id: string; listedFrom: string; delistDate: string | null; pointer: string }[];
  rankings: Record<MomentumRanking, string[]>;
  components: { id: string; priceMomentumRecorded: boolean; earningsSurpriseRecorded: boolean;
    pricePercentileRecorded: boolean; surprisePercentileRecorded: boolean; combinedPercentileRecorded: boolean; pointer: string }[];
  excluded: { id: string; reason: string; pointer: string }[];
};
const reasons: Record<string, { channels: MomentumRanking[]; text: string }> = {
  delisted_by_as_of: { channels: ["priceOnly", "surpriseOnly", "combined"], text: "The saved screen explicitly excluded this instrument as delisted by its as-of date. This is a recorded eligibility reason, not a return or settlement outcome." },
  insufficient_listing_history: { channels: ["priceOnly", "surpriseOnly", "combined"], text: "The saved screen explicitly excluded this instrument for insufficient listing history for its configured lookback. This does not measure the strategy's performance on the instrument." },
  missing_boundary_price: { channels: ["priceOnly", "combined"], text: "The saved screen records a missing acceptable price at one or both lookback boundaries. It does not record a zero return or establish why that price was unavailable." },
  no_pre_announcement_expectation: { channels: ["surpriseOnly", "combined"], text: "The saved screen records no usable pre-announcement expectation snapshot for its earnings-surprise calculation. It is not a negative earnings surprise." },
  zero_dispersion: { channels: ["surpriseOnly", "combined"], text: "The saved expectation dispersion is zero, so the configured standardized surprise is unavailable. No zero surprise is substituted." },
  zero_consensus: { channels: ["surpriseOnly", "combined"], text: "The saved consensus denominator is zero under its configured percentage-surprise convention. The surprise cannot be calculated under that convention." },
};

const reasonSpec = (code: string) => Object.hasOwn(reasons, code) ? reasons[code] : undefined;

/** Explain recorded fields only. Does not determine eligibility, rank scores or evaluate a strategy. */
export function explainMomentumAbsence(records: readonly MomentumAbsenceRecord[], recordId: string, suppliedId: string, ranking: string) {
  const record = records.find(row => row.id === recordId);
  const instrumentId = suppliedId.trim();
  if (!record || !Object.hasOwn(momentumRankingLabels, ranking) || !instrumentId || instrumentId.length > 64)
    return { status: "unavailable" as const, reason: "Choose a retained result, ranking list and an exact instrument ID. No other result was substituted." };
  const channel = ranking as MomentumRanking;
  const configured = record.inputUniverse.find(row => row.id === instrumentId) ?? null;
  const components = record.components.find(row => row.id === instrumentId) ?? null;
  const nativeCodes = record.excluded.filter(row => row.id === instrumentId);
  const included = record.rankings[channel].includes(instrumentId);
  if (included && !configured) return { status: "unavailable" as const, reason: "Retained ranking membership has no matching input-universe identity. No explanation was substituted." };
  const matched = nativeCodes.filter(row => reasonSpec(row.reason)?.channels.includes(channel));
  const explanations = matched.map(row => ({ ...row, text: reasonSpec(row.reason)!.text }));
  const status = included ? "included" as const : configured && explanations.length ? "recorded_exclusion" as const : "reason_unavailable" as const;
  return { status, record, instrumentId, ranking: channel, configured, components, nativeCodes,
    explanations: included || !configured ? [] : explanations, unknownCodes: nativeCodes.filter(row => !reasonSpec(row.reason)),
    membership: Object.fromEntries(Object.keys(momentumRankingLabels).map(key => [key, record.rankings[key as MomentumRanking].includes(instrumentId)])) as Record<MomentumRanking, boolean>,
    summary: included ? "This instrument is present in the selected retained ranking. Exclusion codes for another component do not remove its recorded membership here."
      : !configured ? "This instrument ID is not in the retained input universe. The artifact does not state why it was not supplied; no delisting or strategy decision is inferred."
        : configured && explanations.length ? "An explicit exclusion reason for this ranking is recorded below."
          : "This instrument is absent from the selected ranking, but this screen supplies no recognized instrument-level reason for that absence. Missing component fields are observations, not an explanation of their cause.",
    strategyVerdict: "unassessed" as const };
}
