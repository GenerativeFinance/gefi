import { z } from "zod";

/**
 * GF-M47 lease-versus-buy dispatch candidate (#159). Not wired into the valuation dispatcher yet.
 *
 * `valuation-producer.ts` and `valuation-runs.ts` are changed by four open PRs (#704, #736, #775, #777) with no
 * agreed base. This module holds the catalogue entry and output-identity rule as tested data, so wiring is one
 * catalogue line, three module hashes and one `checkedOutput` branch once those files converge.
 *
 * Difference from the stacked adapter #713 (merged into `codex/s02/139-authorized-carve-out`, which is not in an
 * open PR): `lease_buy.py` imports `.debt` as well as `.discounting`. The producer copies only `__init__`, `cash`,
 * the module and its declared dependencies, so #713's `["discounting"]` fails with ModuleNotFoundError.
 */
export const leaseBuyCandidate = {
  versionId: "lease-buy-1_0_0",
  definitionId: "model-lease-vs-buy-analyzer",
  module: "lease_buy",
  entry: "lease_vs_buy",
  tag: "lease-buy-1.0.0",
  // The declaration was last changed at this revision, and `lease_buy.py` has the pinned bytes there (unchanged since).
  sourceRevision: "a9482fc09bc444782bba7d306d7196a834530dd2",
  declarationDigest: "a3a45407448b5b6938d6bee27200213a5b60827944284944633d8e81f556d57b",
  dependencies: ["debt", "discounting"],
  moduleHashes: {
    lease_buy: "694a37cf6744b59239b2a46269e8b858a2ac6f6edb7733622974572b59982209",
    debt: "18276846e0c79251db3592852e7f48a186d57b2ea0c1b8979fa636510a4d353e",
    discounting: "0eab1f18be249193f5f89490cb1cccc44ab2e630fdc719fa14cab9d7381ba05f",
  },
} as const;

const minor = z.string().regex(/^(?:0|-?[1-9][0-9]*)$/);
const leaseBuyIdentity = z.object({
  model: z.literal("GF-M47"),
  modelVersion: z.string(),
  experimentStatus: z.literal("not_run"),
  assurance: z.literal("unsupported_complete_workload"),
  currency: z.string(),
  minorDigits: z.number().int(),
  leasePresentCostMinor: minor,
  buyPresentCostMinor: minor,
  leaseMinusBuyExactMinor: z.object({ numerator: z.string().regex(/^(?:0|-?[1-9][0-9]*)$/), denominator: z.string().regex(/^[1-9][0-9]*$/) }),
  lowerPresentCost: z.enum(["buy", "lease", "equal"]),
});

/**
 * Same contract as `checkedOutput` in valuation-runs.ts: return the computation status or throw
 * `valuation_output_identity_mismatch`. The output must name GF-M47 and this exact tag, echo the request's money
 * context, and its ranking must agree with the sign of the exact lease-minus-buy difference it reports (the
 * producer ranks on the exact difference, so two rounded costs can be equal while one option is lower).
 */
export function checkLeaseBuyOutput(tag: string, input: Record<string, unknown>, output: unknown): "computed" {
  const parsed = leaseBuyIdentity.safeParse(output);
  const expected = z.object({ currency: z.string(), minorDigits: z.number().int() }).safeParse(input);
  if (!parsed.success || !expected.success) throw new Error("valuation_output_identity_mismatch");
  const summary = parsed.data;
  const difference = BigInt(summary.leaseMinusBuyExactMinor.numerator);
  const lower = difference > 0n ? "buy" : difference < 0n ? "lease" : "equal";
  if (summary.modelVersion !== tag || summary.currency !== expected.data.currency ||
      summary.minorDigits !== expected.data.minorDigits || summary.lowerPresentCost !== lower) {
    throw new Error("valuation_output_identity_mismatch");
  }
  return "computed";
}
