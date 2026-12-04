# GF-M33 slice 3: TVPI attribution, realised/estimated split and concentration

`gefi_quant.vc_portfolio_attribution.vc_portfolio_attribution`, version `vc-portfolio-attribution-1.0.0`.
Session 04 slice 3 for #146. It calls `vc-portfolio-net-1.0.0` (VC-PORTFOLIO-NET-HANDOFF.md), which calls
Session 03's `vc-portfolio-1.0.0` (VC-PORTFOLIO-HANDOFF.md), and embeds the complete net output under
`netReport`. Neither base module, its tests, specs or receipts is changed. Full GF-M33 remains `not_run`;
this is synthetic numerical conformance only.

## Input

`{portfolio, feeLedger, benchmark, attributionPolicy, requestedAssurance}`. The first three and
`requestedAssurance` are passed unchanged to slice 2, so their validation and errors (stale mark,
look-ahead fee, missing FX, ...) propagate as raised. `attributionPolicy` must be
`position_value_gain_over_lp_paid_in_v1`, otherwise `ATTRIBUTION_POLICY`.

## Decision rules

- Per position, from slice-1 base-currency amounts: invested cost I_i, realised proceeds R_i (sells and
  dividends), current mark H_i (an estimate, always reported separately from R_i), gain R_i + H_i - I_i.
- Position MOIC (R_i + H_i)/I_i = realised R_i/I_i + unrealised H_i/I_i; its residual against slice 1's
  position TVPI is reported. I_i = 0 gives `unavailable_zero_invested`; the row is retained.
- Portfolio MOIC (R + H)/I with realised, unrealised and stale-mark unrealised multiples, a split residual
  and a per-position contribution residual. I = 0 gives `unavailable_zero_invested`.
- Portfolio-to-fund link (LP paid-in P, distributions D as slice 1 defines them): gross TVPI
  (D + fund NAV)/P = 1 + sum_i gain_i/P = 1 + (I/P)(MOIC - 1). Each identity is evaluated and its
  residual reported, with the cash identity cash - (P - D + R - I) and the holding-NAV residual in minor
  units. I/P above 1 (recycled proceeds) is reported, not capped. P = 0 gives `unavailable_zero_paid_in`.
- Net chain: net TVPI = 1 + sum_i gain_i/P + the slice-2 recorded fee/carry bridge components. When
  the slice-2 bridge is not computed (infeasible carry, zero paid-in) the chain is `not_computed` with
  that status as `reason`, and the gross attribution is still returned.
- Concentration on two bases (`holding_nav`, `invested_cost`) by position, sector and vintage: amounts,
  exact shares, HHI (sum of squared shares), effective count 1/HHI, largest share with all tied keys.
  Zero-valued groups keep share 0. A zero total gives `unavailable_zero_<basis>` with amounts kept.
- Lineage: per position its mark id, mark age and event ids; overall the base versions, slice-2
  configuration digest, FX quote ids, fee-ledger ids and mark ids.

Units are declared in the output `units` field. All amounts are integer minor units and all multiples,
shares and residuals are exact ratios.

## Evidence

15 test methods in `tests/test_vc_portfolio_attribution.py`, all passing. Full quant-engine suite: 961
tests before this change, 976 after, all passing (pytest and unittest discovery, Linux, Python 3). Hand
reference: P = 1500, D = 300, positions A (I 350, R 120, H 480), B (written off, I 100), C (EUR, I 600,
H 720, stale) give MOIC 44/35, gross TVPI 59/50 = 1 + 9/50 = 1 + (7/10)(9/35), position gains 1/6,
-1/15, 2/25 and net TVPI 116/105 after fee/carry components summing to -79/1050.
Reference-study input spec (no receipt recorded; the integrator records it):
`tests/reference_studies/vc-portfolio-attribution-2026-12-04-inputs.json` (8 cases).

## Not claimed

Mark ids are caller-declared; there is no mark-version registry or approval workflow. Net IRR, per-date
carry schedules, gain attribution between realised and unrealised cost (no cost-basis lot policy),
currency-effect attribution and preferred/security rights are not implemented. No peer statistic, no
predictive or investment utility. Complete-workload proof is unsupported; `proof_required` returns
`blocked`/`UNSUPPORTED_CAPABILITY`. Shared contracts (#81), result envelope/evidence (#73) and CI tiers
(#67) remain integration gates.
