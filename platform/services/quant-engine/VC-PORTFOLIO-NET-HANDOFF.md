# GF-M33 gross-to-net bridge and experiment outputs (follow-up)

`gefi_quant.vc_portfolio_net.vc_portfolio_net`, version `vc-portfolio-net-1.0.0`. Session 04 follow-up to
Session 03's `vc-portfolio-1.0.0` (#253, see VC-PORTFOLIO-HANDOFF.md). The base module, its tests, fixtures
and receipts are unchanged; this layer calls it and embeds its complete output under `gross`. Refs #146.
Full GF-M33 remains `not_run`; this is synthetic numerical conformance only.

## Input

`{portfolio, feeLedger, benchmark, requestedAssurance}`. `portfolio` is an unchanged slice-1 configuration;
its own errors (stale mark, oversell, missing FX, ...) propagate as raised.

- `feeLedger`: up to 2,000 **recorded** entries `{id, date, kind, amountMinor, currency, sourceRef}`, kind one
  of `management_fee`, `fund_expense`, `carried_interest`, `carry_clawback`. Nothing is computed from an LPA,
  rate or hurdle. Dated after slice-1 `asOfDate` → `LOOK_AHEAD`; before `startDate` → `FEE_BEFORE_START`;
  currency must equal the fund currency (`FEE_CURRENCY_MISMATCH`, no implicit FX); unique ids; nonnegative
  integer minor-unit strings; `sourceRef` is a required id.
- `benchmark`: `{cohortId, vintage, valuationPolicy, dataPermission}`, each nullable; permission
  `approved`/`none`/`null`.

## Decision rules (`bridgePolicy: recorded_entries_lp_perspective_v1`)

- Gross P (opening cash + funding events), D (LP distributions) and NAV are exactly slice 1's fund figures.
- Net paid-in = P + management fees + fund expenses (paid by LPs in addition to the slice-1 investment
  ledger, whose cash excludes fees). Net distributions = D − carry + clawback. Net NAV = gross NAV.
- Net DPI/RVPI/TVPI are exact ratios over net paid-in; `unavailable_zero_paid_in` when it is zero.
- TVPI bridge, exact: fee −(D+NAV)·F/(P·P′), expense −(D+NAV)·E/(P·P′), carry −C/P′, clawback +K/P′
  (P′ = net paid-in); residual net − gross − Σ components is reported and is 0. No bridge when P = 0.
- Clawback above recorded carry → `infeasible_clawback_exceeds_recorded_carry`; carry − clawback above D →
  `infeasible_net_carry_exceeds_gross_distributions`. Totals and entries are retained, net values are null.
  Checks use cumulative totals at `asOfDate`, not a per-date carry/distribution schedule.
- An empty ledger is explicit: `computed_provisional_empty_fee_ledger` (net = gross); not proof of no fees.
- Net IRR is `not_computed_in_this_version`.
- Cash-flow coverage: a position is complete when it has an invest event and every invest/sell/dividend
  carries a positive base-currency amount (after slice-1 FX rounding); reasons per position.
- Stale marks: count share of stale positions plus slice 1's stale holding-NAV share. Under `block` a
  successful run always reports 0.
- Benchmark flags: `cohort_missing`, `vintage_missing`, `valuation_policy_missing`,
  `data_permission_missing`, `data_permission_not_approved`. Any flag → `unavailable_no_approved_cohort`;
  none → `comparable_flags_only_no_peer_statistics`. `peerStatistics` is always null.

Units are declared in the output `units` field: integer minor units, exact rational multiples and shares.

## Evidence

13 test methods in `tests/test_vc_portfolio_net.py`, all passing; full quant-engine suite 411 tests, all
passing (398 before this change; Linux, Python 3). Hand reference: P=1000, D=200, NAV=1050 with fees 50,
expenses 25, carry 40, clawback 10 gives net TVPI 244/215 and components −5/86, −5/172, −8/215, 2/215.
Reference-study input specs (no receipts recorded yet; the integrator records them):
`tests/reference_studies/vc-portfolio-s04-2026-12-04-inputs.json` (7 cases, slice-1 entry) and
`tests/reference_studies/vc-portfolio-net-2026-12-04-inputs.json` (8 cases).

## Not claimed

Fee entries are caller-declared, not reconciled to an approved GL or LPA. No peer cohort, federated
statistic or quartile is produced. No predictive or investment utility. Complete-workload proof is
unsupported; `proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`. Shared contracts (#81), result
envelope/evidence (#73) and CI tiers (#67) remain integration gates.
