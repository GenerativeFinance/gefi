# GF-M19 partial numerical slice — liquidation-1.0.0

Refs #132. `gefi_quant.liquidation.liquidation` validates all required keys shown
in its domain fixtures. Supplied assets have book value, explicit recovery PPM
(0–200%), sale cost and realization date within valuation/distribution boundaries.
Gross recovery rounds half-even per asset; opening cash and upfront estate costs
remain separate. Money is canonical int64 minor-unit strings, explicit currency
and precision. No benchmark haircut or timing is inferred; this is nominal cash,
not discounted present value. At most 500 assets/claims each bound the workload.

Claims supply allowed amount, numeric rank and contested flag. Lower ranks fill
first; equal rank allocates by allowed claim using exact fractions and the reused
largest-remainder/ID-tie rule. A contested entitlement is **reserved**, not paid,
at its supplied rank. Unknown rank (explicit null) blocks all claim allocation and
retains available cash. This policy is an analyst-supplied scenario, not a generic
legal template or authoritative insolvency ruling. No claim receives more than
allowed. Residual, reserves, payments and terminal funding gap reconcile to net
estate cash; earlier funding deficits remain in the dated cash points.

Three hand cases/three methods cover partial recovery, priority, contested reserve,
unknown ranks, equal-rank rounding, exhausted assets and invalid dates/terms.
`liquidation-observed.json` retains actual output, tested source/environment and
runtime; tolerance zero minor units. The stack collects 86 Python methods.
GF-M19 remains `not_run`, real recovery accuracy/legal correctness and complete
proof unsupported. Analyst override authorization, approved claim/asset registers,
scenario evidence/result ingestion #73, registry #81, #67 tiers and UI remain
integration gates with Sessions 01/02/05.
