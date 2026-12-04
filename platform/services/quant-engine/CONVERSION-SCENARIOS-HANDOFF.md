# GF-M36 numerical handoff — conversion-scenarios-1.0.0

Refs #149 (slice 3; `conversion-1.0.0` and `conversion-settlement-1.0.0` are unchanged).
Entry point: `gefi_quant.conversion_scenarios.compare_conversion_scenarios`. It implements
the issue's rule that alternative interpretations appear "only as explicit scenarios
requiring review, never as equivalent versions of one result". Input is the exact
slice-1 configuration (the declared, primary reading) plus `scenarios` and
`requestedAssurance`. Each run calls `convert_instruments` unchanged; prices and share
counts are never re-derived here.

Scenario: `{id, rationale, overrides: [{target, field, value}]}`, 1–8 scenarios, 1–10
overrides each, id `declared` reserved for the primary. `target` is `financing`
(fields `baseCapitalizationShares`, `conversionDate`) or an instrument id (fields
`kind`, `capMinor`, `discountPpm`, `issuedOn`, `annualInterestPpm`, `dayCount`,
`maturityDate`, `interestTreatment`, `capitalizationPolicy`, `conversionRule`,
`qualifiedFinancingMinimumMinor`). Financing facts (currency, round price, new money,
principal, ids, share policy) cannot be varied. `financing` is a reserved target name,
so an instrument with that id cannot be targeted. A no-op override, a repeated field,
or a scenario with the same override set as another is rejected, so one interpretation
never appears twice.

Per run: `computationStatus` (`computed_provisional` or `blocked_<slice-1 code>` with
`blockingCode`/`blockingField`, using slice 2's pass-through code set), the full
slice-1 output under `conversion`, ownership of each block (`baseCapitalization`,
`newMoney`, `instrument:<id>`), `reconciliationErrorExactMinor` = Σ|amount − shares ×
price| recomputed here, and `shareResidual`. Per alternative: `overridesApplied`
(primary and scenario values), `reviewStatus`
`requires_review_not_equivalent_to_primary`, exact `ownershipDeltas` (scenario −
primary per block), `ownershipDeltaResidual`, `maxAbsOwnershipDelta`,
`instrumentChanges` (binding rule, interest, amount, price, shares) and `divergence`
(`divergent`, `numerically_identical`, or `not_comparable` with `deltaStatus`
`unavailable_primary_blocked`/`unavailable_scenario_blocked`).

Decision rules: `finalisationStatus` is `blocked_primary_terms` if the primary is
blocked; else `blocked_interpretation_review_required` if any alternative is blocked or
divergent; else `review_required_alternatives_numerically_identical`. The model never
selects (`selectedScenarioId: null`, `scenarioSelection: not_selected_by_model`) and
never averages. `unresolvedClauseCount` counts distinct (code, field) pairs across
blocked runs; slice 1 stops at its first blocking clause, so this is a lower bound
(`unresolvedClauseCountBasis`). Ownership is each run's own post-financing fraction,
so a changed base capitalization changes what the base block contains. Units are
declared in `units`. Malformed input raises `NumericalError` (`SCENARIO_LIMIT`,
`SCENARIO_OVERRIDE_LIMIT`, `SCENARIO_OVERRIDE_FIELD`, `SCENARIO_OVERRIDE_VALUE`,
`SCENARIO_TARGET`, `SCENARIO_NO_CHANGE`, `SCENARIO_RATIONALE`, `DUPLICATE_OVERRIDE`,
`DUPLICATE_SCENARIO`, `INPUT_FIELDS`); a slice-1 input error raised inside a scenario
has its field prefixed with the scenario id.

Not claimed: GF-M36 stays `not_run`; complete-workload assurance unsupported and
`proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`. Scenarios are caller
declared; no clause is read from documents, no interpretation is ranked or judged
legally correct, and scenarios are not settled into whole shares (combine with
`conversion-settlement-1.0.0` per scenario if needed). No predictive or investment
utility.

Evidence: `tests/test_conversion_scenarios.py` collects 10 methods with hand references
(cap 1000 -> 2000 switches cap to discount with deltas −11/372, +10/372, +1/372;
post-money read as pre-money moves the unchanged simultaneous SAFE by +2/1547; note
interest 200/203/199 under ACT/365F, ACT/360, ACT/ACT_ISDA over the 2024 leap day;
blocked kind-only reading; identical discount reading; blocked primary; invalid input;
immutability). Input spec `conversion-scenarios-2026-12-04` (7 cases) executes in
tests; observed receipts are left to the integrator. Full quant suite (`pytest -q`):
961 passed before, 971 after. Gates #81 (contracts), #73 (result schema/evidence),
#67 (CI tiers) remain.
