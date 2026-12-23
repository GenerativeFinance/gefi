import { z } from "zod";
import { recordedMoney, recordedMultiple } from "./owner-evaluation-values";

export const growthReferencePin = {
  pr: 825,
  head: "f5d37c71b86051d3e88bd628cb90dc1afba2a066",
  sourceRevision: "7cb87dcf1973ba1efb004b94fd639111218b8111",
  sha256: "b8e4376b9b493ebf65e3ae6fdbe4a738d772df87b6b3be2c36d39816afa7e31c",
  path: "platform/evaluation/results/growth-equity-result-validation/observed-7cb87dcf.json",
};
export const growthReferenceUrl = `https://github.com/GenerativeFinance/gefi/blob/${growthReferencePin.head}/${growthReferencePin.path}`;
const amount = z.string().regex(/^(0|-?[1-9]\d*)$/);
const ratio = z.object({ numerator: amount, denominator: z.string().regex(/^[1-9]\d*$/) });
const input = z.object({ currency: z.literal("USD"), minorDigits: z.literal(2), entryDate: z.iso.date(), exitDate: z.iso.date(),
  primaryUnits: amount, secondaryUnits: amount, priceMinorPerUnit: amount,
  issuerOpeningCashMinor: amount, issuerFeesMinor: amount, investorFeesMinor: amount, exitEquityProceedsMinor: amount,
  primaryPreference: z.object({ kind: z.enum(["none", "non_participating", "participating"]),
    preferenceMultiplePpm: z.number().int().nonnegative().safe(), participationCapMultiplePpm: z.number().int().nonnegative().safe().nullable(),
    conversionRight: z.enum(["elect_common", "not_applicable"]) }),
});
const output = z.object({ model: z.literal("GF-M29"), modelVersion: z.literal("growth-equity-1.0.0"),
  currency: z.literal("USD"), minorDigits: z.literal(2), experimentStatus: z.literal("not_run"),
  computationStatus: z.enum(["computed", "blocked_issuer_funding"]), issuerGrossPrimaryMinor: amount,
  secondarySellerProceedsMinor: amount, issuerClosingCashMinor: amount, issuerFundingGapMinor: amount,
  investorExitProceedsMinor: amount.nullable(), investorMoic: ratio.nullable(),
  investorAsConvertedOwnership: ratio, postRoundUnits: amount,
  exitWaterfall: z.object({ proceedsMinor: amount, unresolvedClauseCount: z.literal(0), classes: z.array(z.object({
    classId: z.enum(["investorPrimary", "investorSecondary", "remainingCommon"]),
    payoutExactMinor: ratio, payoutMinor: amount, preferenceClaimMinor: amount,
    election: z.enum(["preference", "converted_common", "common"]),
  })).min(1) }).nullable(),
});
const entry = z.object({ input, validation: z.object({ accountingChecks: z.literal("passed"),
  acceptedProducerReplay: z.literal("passed"), artifactSha256: z.string().regex(/^[a-f0-9]{64}$/),
  configurationSha256: z.string().regex(/^[a-f0-9]{64}$/), output }) });
const reportSchema = z.object({ sourceRevision: z.literal(growthReferencePin.sourceRevision),
  scope: z.literal("public_authored_synthetic_numerical_conformance"), admissionStatus: z.literal("not_admitted"),
  cases: z.array(z.object({ id: z.string() }).passthrough()), bridgeTransactions: z.array(z.object({ case: z.string() }).passthrough()) });
const labels: Record<string, string> = {
  "primary-only": "All primary", "secondary-only": "All secondary", mixed: "Mixed primary and secondary",
  "primary-below-breakpoint": "Primary below conversion breakpoint", "mixed-preference-shortfall": "Mixed: preference shortfall",
  "primary-converts": "Primary converts at higher exit", "separate-fees": "Mixed: separate issuer and investor fees",
  "zero-exit": "Mixed: zero exit recovery", "secondary-cannot-fund-issuer-gap": "Secondary: issuer funding gap",
  "wide-secondary": "Secondary: wide monetary amounts",
};
export function growthReferenceChoices(raw: unknown) {
  const parsed = reportSchema.safeParse(raw);
  if (!parsed.success) return [];
  return [
    ...parsed.data.cases.map(c => ({ id: c.id, label: labels[c.id] ?? c.id, group: "Financing references" })),
    ...parsed.data.bridgeTransactions.map(c => ({ id: `bridge-${c.case}`, label: `Exit bridge · ${c.case}`, group: "Exit bridge references" })),
    { id: "unresolved-terms", label: "Unresolved preference terms · UI failure fixture", group: "Unavailable states" },
  ];
}
export const growthMoney = (value: string) => recordedMoney(value, "USD minor units")!;
type Ratio = z.infer<typeof ratio>;
/** Displayed payout minus exact payout, over the exact payout's denominator. */
const adjustmentNumerator = (c: { payoutMinor: string; payoutExactMinor: Ratio }) =>
  BigInt(c.payoutMinor) * BigInt(c.payoutExactMinor.denominator) - BigInt(c.payoutExactMinor.numerator);
const magnitude = (value: bigint) => value < 0n ? -value : value;
const exactMinor = (numerator: bigint, denominator: string, signed = false) => {
  const sign = numerator < 0n ? "−" : signed && numerator > 0n ? "+" : "";
  return `${sign}${magnitude(numerator)}${denominator === "1" ? "" : `/${denominator}`} minor units`;
};
const unavailable = (reason: string) => ({ status: "unavailable" as const, reason });
const classLabels = { investorPrimary: "New investor · primary preferred", investorSecondary: "New investor · purchased secondary common", remainingCommon: "Remaining existing common holders (aggregate)" };
const electionLabels = { preference: "Preference retained", converted_common: "Converted to common", common: "Common rights" };

/** Model-local display projection of the pinned reference, not a result contract,
 * producer replay, permission check or admission path. No live run is substituted. */
export function growthReferenceView(raw: unknown, id: string) {
  if (id === "unresolved-terms") return unavailable("Preference and conversion terms are unresolved. This UI-only failure fixture has no computed result or result receipt. Distributions and returns are unavailable.");
  const report = reportSchema.safeParse(raw);
  if (!report.success) return unavailable("The pinned reference report is unavailable or has an unsupported identity.");
  const matches = id.startsWith("bridge-") ? report.data.bridgeTransactions.filter(c => `bridge-${c.case}` === id) : report.data.cases.filter(c => c.id === id);
  if (matches.length !== 1) return unavailable("Choose one recorded scenario. No result is substituted for an unknown or ambiguous selection.");
  const parsed = entry.safeParse(matches[0]);
  if (!parsed.success) return unavailable("Recorded terms or result fields are incomplete or unsupported. No financing, distribution or return has been inferred.");
  const { input: i, validation: v } = parsed.data, o = v.output;
  const primary = BigInt(i.primaryUnits) * BigInt(i.priceMinorPerUnit), secondary = BigInt(i.secondaryUnits) * BigInt(i.priceMinorPerUnit);
  if (primary.toString() !== o.issuerGrossPrimaryMinor || secondary.toString() !== o.secondarySellerProceedsMinor)
    return unavailable("The financing inputs disagree with the recorded result. Inspect the pinned reference.");
  const blocked = o.computationStatus === "blocked_issuer_funding";
  const classes = o.exitWaterfall?.classes ?? [];
  if ((blocked && (o.exitWaterfall !== null || o.investorExitProceedsMinor !== null || o.investorMoic !== null)) ||
      (!blocked && (!o.exitWaterfall || o.investorExitProceedsMinor === null || o.investorMoic === null ||
        o.exitWaterfall.proceedsMinor !== i.exitEquityProceedsMinor ||
        new Set(classes.map(c => c.classId)).size !== classes.length ||
        classes.reduce((sum, c) => sum + BigInt(c.payoutMinor), 0n).toString() !== i.exitEquityProceedsMinor ||
        // Rounding moves each displayed payout by less than one minor unit from its exact value.
        classes.some(c => magnitude(adjustmentNumerator(c)) >= BigInt(c.payoutExactMinor.denominator)))))
    return unavailable("The recorded distribution is incomplete or inconsistent. No return is inferred.");
  const pref = i.primaryPreference;
  return {
    status: "recorded" as const, id, label: growthReferenceChoices(raw).find(c => c.id === id)!.label,
    group: id.startsWith("bridge-") ? "Exit bridge references" : "Financing references",
    artifactSha256: v.artifactSha256, configurationSha256: v.configurationSha256,
    modelVersion: o.modelVersion, entryDate: i.entryDate, exitDate: i.exitDate, blocked,
    funding: [
      { label: "Primary equity · new company funding (gross)", value: growthMoney(o.issuerGrossPrimaryMinor) },
      { label: "Secondary purchase · cash to selling holders", value: growthMoney(o.secondarySellerProceedsMinor) },
      { label: "Investor fees · additional investor cost", value: growthMoney(i.investorFeesMinor) },
      { label: "Investor total outlay · primary + secondary + investor fees", value: growthMoney((primary + secondary + BigInt(i.investorFeesMinor)).toString()) },
      { label: "Company opening cash", value: growthMoney(i.issuerOpeningCashMinor) },
      { label: "Issuer fees · company cash deduction", value: growthMoney(i.issuerFeesMinor) },
      { label: "Company closing cash · opening + primary − issuer fees", value: growthMoney(o.issuerClosingCashMinor) },
    ],
    preference: pref.kind === "none" ? "No primary preferred class; secondary shares retain common rights" :
      `${pref.preferenceMultiplePpm / 1_000_000}× ${pref.kind.replaceAll("_", "-")} · primary preference before common`,
    conversion: pref.conversionRight === "elect_common" ? "Primary may elect common; recorded election shown below" : "No primary conversion election applies",
    participationCap: pref.kind !== "participating" ? "Participation cap: not applicable to this security" : pref.participationCapMultiplePpm === null ? "Uncapped participation" : `${pref.participationCapMultiplePpm / 1_000_000}× participation cap`,
    ownership: `${o.investorAsConvertedOwnership.numerator}/${o.investorAsConvertedOwnership.denominator} as-converted ownership · ${o.postRoundUnits} post-round units`,
    exitEquity: growthMoney(i.exitEquityProceedsMinor),
    investorExit: o.investorExitProceedsMinor === null ? "Unavailable: issuer funding gap" : growthMoney(o.investorExitProceedsMinor),
    moic: o.investorMoic === null ? "Unavailable: issuer funding gap" : recordedMultiple(o.investorMoic),
    fundingGap: growthMoney(o.issuerFundingGapMinor),
    payouts: blocked ? null : classes.map(c => ({ id: c.classId, stakeholder: classLabels[c.classId],
      tier: c.classId === "investorPrimary" ? "Primary preferred (subject to election)" : "Common",
      election: electionLabels[c.election], preferenceClaim: growthMoney(c.preferenceClaimMinor), payout: growthMoney(c.payoutMinor),
      exactPayout: exactMinor(BigInt(c.payoutExactMinor.numerator), c.payoutExactMinor.denominator),
      pennyAdjustment: exactMinor(adjustmentNumerator(c), c.payoutExactMinor.denominator, true) })),
  };
}
