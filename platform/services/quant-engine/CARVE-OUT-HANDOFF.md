# GF-M26 ledger perimeter and reconstruction slice

`carve_out` version `carve-out-1.0.0` strictly accepts separation inputs,1–10000 identified ledger lines, up to1000 dependencies and an explicit block-unmapped policy. It reuses GF-M25 period, currency, canonical int64 minor money and exact allocation policies. Ledger entries use positive revenue/cost amounts and explicit parent/spin/shared/unmapped classification; expense signs are not guessed. Shared entries must identify a known pool; direct lines cannot also reference shared pools. Duplicate IDs and incomplete/overstated totals fail.

After validating supplied separation assumptions, unmapped lines block reconstruction and return their IDs with null financial columns. Fully mapped direct revenue/cost totals and each shared pool must independently reconcile to reported history. Unresolved system/staff/contract dependencies are preserved and counted, with a computed-with-diligence-gaps status. Historical reported direct contribution, allocated historical contribution and dated standalone forecast cash are separate output objects. No missing cost base is fabricated. Forecast and TSA amounts retain the reused kernel's explicit assumptions, full-period fee timing, half-even posting, conservation identities and funding gaps.

Independent segment: revenue400, direct costs200 gives reported direct contribution200; revenue allocation40 gives allocated160; standalone pool20 + new30 + one-time15 + TSA20 gives cash115. Usage allocation75 instead gives allocated125, while removing TSA gives standalone135; reported200 remains unchanged. An unmapped5 cost blocks all columns and adds a diligence item. Duplicate, missing shared cost and negative expense cases fail. Combined suite116 methods; exact monetary/residual tolerance0.

Remaining: accrual P&L/working-capital composition, complete ledger/diligence source provenance, TSA actual-versus-budget/variance audit and registered GF-M26 experiments; shared #81/#73/#67/API/UI integration. GF-M26 not_run; full-workload proof unsupported. Reconciliation does not establish completeness or truthfulness of supplied source accounts.

## `carve-out-1.2.0`: settlement joined to the cash paths (#139)

`gefi_quant.carve_out_settlement.carve_out_settlement_path` takes the 1.1.0 input plus `intercompany` (or null). It returns the 1.1.0 and `carve-out-intercompany-1.0.0` outputs verbatim, then starts every cash path from the balance after settlement and tests the separation date and each close. In the declared example a 50 settlement leaves SpinCo at -50, -51, -34 and 24 on the cash basis; the two components read alone show a gap of 1 in February and none in March.

`computationStatus` is `computed` only when nothing is open. The first of these that applies is reported:

1. `blocked_unmapped_ledger`: a ledger line has no perimeter.
2. `blocked_separation_funding`: cash is negative on the separation date.
3. `blocked_funding`: cash is negative at a tested close.
4. `blocked_missing_balance`: a missing working-capital balance left later months of the cash basis untested.
5. `computed_with_diligence_gaps`: a dependency is unresolved.
6. `computed_with_unresolved_intercompany`: an intercompany balance has no treatment and moved no cash.

`settlementStatus` and `cashBasisStatus` still report their own parts when an earlier status applies.

The version is declared, not dispatched. The routed version stays `carve-out-1.0.0`.
