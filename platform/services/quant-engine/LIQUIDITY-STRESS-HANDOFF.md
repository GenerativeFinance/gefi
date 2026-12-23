# GF-M07 dated liquidity stress — bounded numerical slice

`gefi_quant.liquidity_stress.liquidity_stress`, liquidity-stress-1.0.0, studyliquidity-2026-12-03. Uses accepted strict calendar dates, signed64 integer minor units and half-even cash posting. Single currency,1–3660calendar days, at most1000flows/100collateral assets. Caller-supplied scenario identity/owner/source/effective date and coefficients stay visible; no regulatory approval is inferred.

Free and restricted pools reconcile separately on every processed date: opening + available inflows − paid outflows = closing. Explicit restricted-release events debit one pool and credit the other. Inflow-before-outflow or outflow-before-inflow policy is mandatory; releases sit between those groups, ties use lexicographic event identity. Stop before the first indivisible unfunded payment/release: no partial settlement, negative real cash or fabricated borrowing. The completed prefix, first unmet amount/date/account/gap and every unprocessed contract event remain visible. Later receipts do not erase an earlier default.

Adverse coefficients: inflow multiplier0..1, outflow multiplier1..10, inflow delay0..3660days, collateral haircut0..1. Stressed contractual flows use half-even minor-unit posting; collateral proceeds floor after haircut and inflow shock. Unpledged noncash collateral converts only on an explicit instruction at/after contractual maturity, with any inflow delay. Pledged or late collateral provides no processed cash. IDs and collateral funding-source IDs are unique; a contractual inflow cannot also reference the same collateral capacity. Each asset generates at most one funding event. Face/proceeds fields are the original asset and hypothetical proceeds; state identifies actual monetization, unavailability or post-horizon instructions. They are not additive cash balances or a regulatory eligible-asset measure.

Independent references include leap-day100+50−80=70 followed by70−60=10; clustered80/40 obligations against100 stop with20cash and20gap; delayed50 cannot meet120 from100; haircut100*.8−50=30; explicit restricted40→10/free0→30→10; adverse100+25−120=5.7meaningful model methods and10complete references pass. Full quant suite193methods passes. Tests cover identities, chronology, pledged/late/duplicate collateral, settlement ordering, zero/negative/missing/invalid values, half-even/floor rounding, signed64 overflow, proof blocking and input immutability.

Reproduce with `PYTHONPATH=platform/services/quant-engine python3 platform/services/quant-engine/tests/record_reference_study.py liquidity-2026-12-03 --pattern test_liquidity_stress.py`. Actual sourceb7b8385, commands/runtime/source tree/input/module/log digests and all expected/observed outputs are under tests/reference_studies. Both154/39 and194/44 studies and historical workbooks remain unchanged. New study receipts cannot silently overwrite an earlier execution.

Session02 contract requirements: root currency/minorDigits; every ledger flow and balance is a minor-unit string, coverage is an exact ratio or unavailable zero-denominator state, dates are calendar days, survival is elapsed calendar days before first unmet obligation. Preserve truncated prefixes and unprocessed events as outcomes. The supported model is cash survival, with LCR/NSFR explicitly unavailable until an approved jurisdiction-specific rule pack exists. Data-driven behavioural estimates, shared API/registry/evidence adoption and complete GF-M07 experiment remain gated/not_run; complete-workload proof unsupported.


Final full-suite regression: 193 collected methods, zero failures/skips, tested source `7d25a382ae5ffb15cc6faaee328f13f11320f5cb`; actual command/runtime/log digest in tests/reference_studies/liquidity-2026-12-03-regression.json. The shared reference harness rejects optimized Python before assertions can be disabled. All existing numerical files relative to #311 remain byte-unchanged.

## liquidity-stress-1.1.0: shocks by declared exposure (#120)

`gefi_quant.liquidity_shock_scope.scoped_liquidity_stress`. 1.0.0 applies one set of coefficients to every flow, so it cannot express an idiosyncratic, a market-wide and a combined shock on the same positions.

- Every flow and collateral asset states its `exposure`: `none`, `idiosyncratic`, `market_wide` or `both`. Nothing is assumed.
- `shocks` holds two owned, dated shocks with 1.0.0's coefficient domains. `scope` picks the ladder returned; `scopeComparison` gives the outcome of all four scopes.
- `combinationRule` is the caller's choice where both shocks hit one item. `compound` multiplies multipliers and retained collateral value and adds delays. `worst_of` takes the more adverse of each. Neither is approved by a model owner.
- Restricted releases must be `none`: 1.0.0 never stresses them.
- Amounts are stressed and rounded once, then settled by the unchanged 1.0.0 ladder. On 150 seeded ladders, exposing everything to one shock reproduces 1.0.0 exactly.

1.0.0, its reference study and the retained GF-M07 studies are unchanged. LCR and NSFR stay unavailable without an approved rule pack.
