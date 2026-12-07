import { z } from "zod";
import { bytesDigest, canonical } from "@gefi/schemas/domain/common";
import type { ExperimentResult } from "@gefi/schemas/domain/evidence";

/** Independent BigInt readback of the accepted forecast. Counts are bounded
 * violations, never lossy Number conversions of monetary magnitudes. In
 * particular original unfunded commitment excludes unpaid recall calls. */
export function fundCashObservations(input: Record<string, unknown>, output: unknown): ExperimentResult["metrics"] {
  type Row = Record<string, string>;
  const c = input as unknown as { plan: { lps: { id: string; commitmentMinor: string; callFulfillmentPpm: number }[];
    periods: Row[] }; valuation: Row; minimumLiquidityMinor: string[] };
  const o = output as { cashFlowTable: Row[]; lpPlan: { periods: { lps: Row[] }[] }; navBridge: Row };
  const totals = { fund_cash_bridge_violations: 0, fund_lp_bridge_violations: 0, fund_recycling_bridge_violations: 0, fund_nav_bridge_violations: 0 };
  const b = (r: Row, k: string) => BigInt(r[k]);
  const paid = (amount: bigint, ppm: number) => {
    const numerator = amount * BigInt(ppm), quotient = numerator / 1000000n, remainder = numerator % 1000000n;
    return quotient + (remainder > 500000n || remainder === 500000n && quotient % 2n === 1n ? 1n : 0n);
  };
  const accounts = new Map(c.plan.lps.map(lp => [lp.id, { ...lp, called: 0n, paid: 0n, recalled: 0n, recallPaid: 0n }]));
  let cash = 0n, recycling = 0n;
  if (o.cashFlowTable.length !== c.plan.periods.length || o.lpPlan.periods.length !== c.plan.periods.length) throw new Error("fund_period_alignment");
  o.cashFlowTable.forEach((r, i) => {
    const p = c.plan.periods[i], lps = o.lpPlan.periods[i].lps;
    const next = cash + b(r, "paidCallsMinor") + b(r, "portfolioDistributionsMinor") - b(r, "investmentsMinor") - b(r, "feesMinor") - b(r, "expensesMinor") - b(r, "lpDistributionsMinor");
    if (b(r, "openingCashMinor") !== cash || b(r, "closingCashMinor") !== next) totals.fund_cash_bridge_violations++;
    cash = next;
    recycling += b(p, "retainedForRecyclingMinor") - b(r, "recycledInvestmentMinor");
    const required = recycling + BigInt(c.minimumLiquidityMinor[i]);
    if (b(r, "recyclingReserveMinor") !== recycling || b(r, "requiredCashMinor") !== required ||
      b(r, "fundingGapMinor") !== (required > cash ? required - cash : 0n)) totals.fund_recycling_bridge_violations++;
    if (lps.length !== accounts.size || new Set(lps.map(lp => lp.lpId)).size !== lps.length) throw new Error("fund_lp_population");
    let contributions = 0n, distributions = 0n, ordinary = 0n, recall = 0n, unfunded = 0n;
    for (const lp of lps) {
      const a = accounts.get(lp.lpId); if (!a) throw new Error("fund_unknown_lp");
      const ordinaryPaid = paid(b(lp, "ordinaryCallMinor"), a.callFulfillmentPpm), recallPaid = paid(b(lp, "recallCallMinor"), a.callFulfillmentPpm);
      a.called += b(lp, "ordinaryCallMinor"); a.paid += ordinaryPaid; a.recalled += b(lp, "recallCallMinor"); a.recallPaid += recallPaid;
      if (b(lp, "actualContributionMinor") !== ordinaryPaid + recallPaid || b(lp, "uncalledOriginalCommitmentMinor") !== BigInt(a.commitmentMinor) - a.called ||
        b(lp, "unfundedOriginalCommitmentMinor") !== BigInt(a.commitmentMinor) - a.paid || b(lp, "unpaidCallsMinor") !== a.called - a.paid + a.recalled - a.recallPaid) totals.fund_lp_bridge_violations++;
      contributions += b(lp, "actualContributionMinor"); distributions += b(lp, "distributionMinor"); ordinary += b(lp, "ordinaryCallMinor"); recall += b(lp, "recallCallMinor"); unfunded += b(lp, "unfundedOriginalCommitmentMinor");
    }
    if (contributions !== b(r, "paidCallsMinor") || distributions !== b(r, "lpDistributionsMinor") || ordinary !== b(r, "ordinaryCallMinor") ||
      recall !== b(r, "recallCallMinor") || unfunded !== b(r, "unfundedOriginalCommitmentMinor")) totals.fund_lp_bridge_violations++;
  });
  const v = c.valuation;
  if (b(o.navBridge, "netAssetValueMinor") !== b(v, "portfolioNavMinor") + b(v, "otherAssetsMinor") + cash - b(v, "accruedLiabilitiesMinor") - b(v, "accruedCarryMinor")) totals.fund_nav_bridge_violations++;
  return Object.entries(totals).map(([id, value]) => ({ id, value, unit: "violations", denominator: null, interval: null }));
}

// z.fromJSONSchema currently interprets an array-valued `const` as alternatives.
// Preserve its JSON Schema meaning as a fixed tuple before converting. All
// contract bytes remain independently pinned by valuation-producer.ts.
function constantArrays(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(constantArrays);
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    if (Array.isArray(object.const)) return { type: "array", prefixItems: object.const.map(item => ({ const: item })),
      items: false, minItems: object.const.length, maxItems: object.const.length };
    return Object.fromEntries(Object.entries(object).map(([key, item]) => [key, constantArrays(item)]));
  }
  return value;
}

export function fundCashContract(declaration: { inputSchema: object; outputSchema: object }) {
  const input = z.fromJSONSchema(constantArrays(declaration.inputSchema) as Parameters<typeof z.fromJSONSchema>[0]);
  const output = z.fromJSONSchema(constantArrays(declaration.outputSchema) as Parameters<typeof z.fromJSONSchema>[0]);
  return {
    input(value: unknown) { input.parse(value); },
    async output(value: unknown, submitted: Record<string, unknown>) {
      const parsed = output.parse(value) as Record<string, unknown>;
      if (canonical(parsed) !== canonical(value) || parsed.configurationSha256 !== await bytesDigest(Buffer.from(canonical(submitted)))) {
        throw new Error("fund_output_configuration_mismatch");
      }
      if (fundCashObservations(submitted, value).some(m => m.value !== 0)) throw new Error("fund_output_financial_invariant");
    },
  };
}
