import worked from "../../../../../docs/financial/examples/lease-buy-worked-example.json" with { type: "json" };
import owner from "../../../../../services/quant-engine/tests/reference_studies/lease-buy-2026-12-04-observed.json" with { type: "json" };
import examples from "../../../../../services/quant-engine/tests/lease-buy-observed.json" with { type: "json" };
import { leaseBuyResultView } from "./lease-buy-result.ts";

const ownerCase = (id: string) => owner.cases.find(item => item.id === id);
const early = ownerCase("early-termination-with-replacement");
const positiveResidual = ownerCase("reference-three-period-residual");
const reversed = ownerCase("no-purchase-residual");
const equal = examples.cases.find(item => item.id === "equivalent-pv");

export const leaseBuyCases = [
  { id: "worked", label: "Worked purchase comparison", view: leaseBuyResultView(worked.expected, worked.input) },
  { id: "equivalent", label: "Equivalent present costs", view: leaseBuyResultView(equal?.observed, equal?.input) },
  { id: "termination", label: "Early termination and replacement", view: leaseBuyResultView(early?.observed, early?.input) },
  { id: "positive-residual", label: "Three-period comparison with a positive residual", view: leaseBuyResultView(positiveResidual?.observed, positiveResidual?.input) },
  { id: "reversed", label: "Ranking reverses at an explicit zero residual", view: leaseBuyResultView(reversed?.observed, reversed?.input) },
  { id: "missing", label: "Missing terminal residual assumption", view: leaseBuyResultView(undefined, { ...worked.input, purchaseResidualMinor: undefined }) },
] as const;

export type LeaseBuyCase = {
  id: string; label: string; view: ReturnType<typeof leaseBuyResultView>;
  context?: import('./lease-buy-receipt').LeaseComparisonContext;
};
