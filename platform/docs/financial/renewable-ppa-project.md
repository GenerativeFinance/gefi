# Renewable PPA settlements in project finance

GF-M44 can use `gefi_quant.renewable_ppa_project.renewable_ppa_project` (`renewable-ppa-project-1.0.0`) to carry supplied PPA and reference-price blocks into the existing GF-M42 covenant and cash calculation. [GF-M44 implementation issue](https://github.com/GenerativeFinance/gefi/issues/156)

## Input and cash mapping

- Supply the existing `project_finance` input as `project`, with its authored construction and operating phases. Set all input `revenueMinor` fields to `"0"`. The adapter fills the electricity income line. Operating costs, tax, changes in working capital, capex, and financing actions remain explicit project inputs.
- Supply the existing `ppa_settlement` input as `settlement`, with the outer `requestedAssurance` carrying the assurance request. Both inputs use the same currency and minor-unit exponent. Each operating period must have exactly one settlement with its ISO start date as the period ID, in project order. Blocks must cover the full period at 24 hours per calendar day. Construction phases have no settlement. The caller must represent a partial operating period on a project grid with the correct phase boundary.
- Apply the existing PPA formula to each declared block and round the period total once using half-even. A positive total increases project receipts by the posted amount. A negative total increases cash operating expenses by its absolute amount. Cash available for debt service equals the signed posted settlement minus prior project operating expenses, cash tax, working-capital increases and maintenance capex.
- Use `cashBridge[].includedInProjectFinance` to identify rows beyond an early financing stop. Their potential electricity settlement remains visible for review. A remaining terminal principal balance is `blocked_terminal_debt`. A proof-required request is blocked before either model executes.

## Synthetic worked transaction

The one-day operation has 5 MWh at 50 and 8 MWh at −50 USD minor units per MWh, a 40 minor-unit strike, a full pay-as-produced hedge, 20 minor units of operating expenses, and 100 minor units of due principal. Cash opens at 500, with 40 paid during construction. All amounts in the table except DSCR are USD minor units.

| Contract treatment | Market cash | Contract cash | Cash available for debt service | DSCR | Closing cash |
| --- | ---: | ---: | ---: | ---: | ---: |
| Settle both blocks | −150 | 670 | 500 | 5 | 860 |
| Suspend the hedge at negative prices | −150 | −50 | −220 | −11/5 | 140 |

Both cases have zero period cash reconciliation differences. The negative-price case breaches its declared coverage covenant even though it has enough opening cash to pay the scheduled principal. Tests also cover the half-even tie, missing or duplicate economic inputs, 24-hour bound, physical envelope, early default and terminal debt. [Inputs, independent arithmetic and complete observed outputs](../../services/quant-engine/tests/reference_studies/renewable-ppa-project-2026-12-07-observed.json)

Generation and prices are supplied synthetic blocks. This entry has no calibrated yield probability, operating credits, tax-eligibility assessment, dispatch optimization or project activation. The original renewable and PPA settlement reports retain their producer and study identities.
