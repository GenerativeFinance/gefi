# GF-M36 numerical handoff — conversion-settlement-1.0.0

Refs #149 (follow-up to `conversion-1.0.0`, which is unchanged). Entry point:
`gefi_quant.conversion_settlement.settle_conversions`. Input is the exact slice-1
configuration plus `settlementPolicy`, `holderMap` (instrument id -> holder id, ids
in the GF-M34 ledger format) and `requestedAssurance`. The module calls
`convert_instruments`, embeds its full output under `conversion`, and settles the
exact fractional shares into whole shares. Prices and share counts are never
re-derived here.

Policy: `{rounding, aggregation, cashInLieuPrice}`. `rounding` is
`round_down_cash_in_lieu` or `block_fractional`; `aggregation` is
`per_instrument` or `per_holder`; `cashInLieuPrice` must be `conversion_price`.
A null policy returns `blocked_settlement_policy_missing` with the exact conversion
shown and no settlement: missing terms block finalisation.

Per-holder rule (declared in output as `perHolderPriceRule`): fractions are summed
only within the same holder **and** the same exact conversion price. A holder whose
instruments convert at different prices gets one unit per price (`holder:1`,
`holder:2`, ascending price), so every unit has one cash-in-lieu price and an exact
reconciliation. This does not maximise whole shares across price groups.

Round down: whole = floor(exact shares) per unit; cash in lieu exact = fraction ×
unit conversion price (minor units); posted cash rounds half to even to an integer
minor unit, and `cashInLieuRoundingResidualMinor` = posted − exact is reported per
unit and in total. Reconciliation per unit: conversion amount = whole × price +
exact cash in lieu, with `reconciliationResidualExactMinor` = 0. A unit with zero
whole shares is retained as `cash_only_no_whole_share` and emits no issuance event.
Block fractional: any nonzero unit fraction returns `blocked_fractional_shares`
listing the units (after aggregation); otherwise it settles with zero cash.

Slice-1 outcomes of declared terms (qualified financing not met, unresolved
SAFE/note/conversion/capitalization clauses, post-maturity terms, unsupported
instrument rule, circular/no unique solution) pass through as
`computationStatus: blocked_<code lowercased>` with `blockingField` and no
settlement. Malformed input still raises `NumericalError` (slice-1 codes, plus
`SETTLEMENT_POLICY`, `HOLDER_MAP`, `HOLDER_MAP_COVERAGE`, `LEDGER_ID`,
`INPUT_FIELDS`). The pass-through reports slice-1's first raised error.

Issuance events: GF-M34 `cap_table` has no event type that issues a given number
of shares to a holder (`round` derives shares from pre-money/investment), so the
output is a neutral list `{holderId, classId: null, wholeShares, priceExact,
sourceInstrumentIds}` (`issuanceEventShape`
`neutral_conversion_issuance_v1_requires_gf_m34_mapping`). #147 must map it to a
ledger event (id, date = `conversionDate`, share class) before commit. Ownership
deltas use slice-1's pre-conversion denominator `baseCapitalizationShares` as one
block; post = base + settled whole conversion shares, excluding new money (its
exact shares remain in `conversion.newMoneyShares`, not settled here). Deltas sum
to zero (`ownershipDeltaResidual`). Units are declared in `units`.

Not claimed: GF-M36 stays `not_run`; complete-workload assurance unsupported and
`proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`; no legal reading of
cash-in-lieu or rounding clauses, fair-value cash pricing, per-investor base
holdings, share classes or ledger finalisation; no predictive or investment utility.

Evidence: `tests/test_conversion_settlement.py` collects 11 methods with hand
references (cap/discount switch, half-even 3/2 -> 2 and 5/2 -> 2, per-holder
aggregation 1+1 -> 3 shares, post-money 111 shares + 1/10 cash, blocks, invalid
input, immutability). Input specs `conversion-s04-2026-12-04` (7 cases) and
`conversion-settlement-2026-12-04` (8 cases) execute in tests; observed receipts
are left to the integrator. Full quant suite: 398 before, 409 after, all passing.
Gates #81 (contracts), #73 (result schema/evidence), #67 (CI tiers) remain.
