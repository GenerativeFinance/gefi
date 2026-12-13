# GF-M44-V11: renewable-1.1.0 revision (Refs #156)

GF-M44 v1 (`gfm_protocols/GF-M44.json`, sha256 `7b450d12…`), its frozen study `renewable-2026-12-04` and its
admitted report keep measuring `renewable` (1.0.0). They are unchanged, and GF-M44 remains the model's only catalogue
experiment.

GF-M44-V11 is a separate registered study (`protocols/gfm44-renewable-v1-1-v1.json`) that measures
`renewable_v1_1` (1.1.0). Its attempt is `results/gfm44-renewable-v1-1/attempt-1.json` (sha256 `13be9e71…`). The
shared study reader lists it beside GF-M44 as `not_admitted`. Admitting or allowlisting `renewable-1_1_0` belongs to
the registry and runtime owners.

## Order of work

1. `3784b3cc` registered the following before `renewable_v1_1` was run on any of these cases:
   - the protocol, registered at `gfm_protocols/GF-M44-V11.json` (sha256 `dc36debf…`). It was later moved byte for
     byte to `protocols/gfm44-renewable-v1-1-v1.json`, because a second catalogue experiment for one model would make
     the coverage view's current attempt ambiguous;
   - the inputs `services/quant-engine/tests/reference_studies/renewable-v1-1-2026-12-09-inputs.json` (sha256
     `47b40251…`), with 16 cases and 77 hand-derived checks:
     - the six v1 cases with unchanged inputs and checks, plus a `modelVersion` check on the four that compute;
     - the #548 worked cases from `test_m44_renewable_acceptance.py`:
       - construction on time;
       - delayed COD;
       - unfunded construction interest;
       - refused interest capitalization;
       - negative-price curtailment at 0, 250000 and 1000000 ppm;
       - construction without credit;
     - one case for each 1.1.0 rule:
       - credit cash in a period with no operating hours is refused;
       - debt left after the last period blocks the result.
2. `76fe2182` recorded the observations once (`-observed.json`, sha256 `a3a10b8f…`). All 77 checks matched.
3. `gfm44_v11_reference.py` replays that archive byte for byte. The `renewable-v1-1-2026-12-09` owner-reference
   plan pins it with model GF-M44 and algorithm version `renewable-1.1.0`.
4. `renewable_v1_1_study.py --out` wrote the attempt. `--verify` reruns it and requires identical bytes.

## Outcome (`python3 evaluation/renewable_v1_1_study.py --verify results/gfm44-renewable-v1-1/attempt-1.json`)

**Status: passed.** The run covers 16 cases and 21 executions. The extra executions are the v1 perturbation grid,
unchanged.

### Criteria

| criterion | value | denominator |
|---|---|---|
| reference-check-agreement | 77 | 77 checks |
| dimensional-conversion-violation-count | 0 | 29 intervals |
| generation-recomputation-residual-max | 0 MWh | 29 intervals |
| envelope-exceedance-count | 0 | 29 intervals |
| settlement-cash-bridge-residual-max | 0 USD minor | 29 intervals |
| cash-waterfall-residual-max | 0 USD minor | 25 periods |
| policy-rule-mismatch-count | 0 | 21 executions |
| terminal-debt-completion-count | 0 | 21 executions |
| credit-without-operation-count | 0 | 29 intervals |
| reexecution-mismatch-count | 0 | 21 executions |

### Descriptive metrics

These have no thresholds.

| metric | value |
|---|---|
| minimum-operation-dscr | -1.10325… |
| capacity-factor-dscr-sensitivity | 0.35654… |
| funding-need-low-resource-low-price | 286120 |
| funding-need-max | 23135800 |
| negative-settlement-payment-total | 8526210 |
| blocked-terminal-debt-count | 2 |
| credit-refusal-count | 1 |

### Executions blocked by 1.1.0

Two executions end `blocked_terminal_debt`:

| execution | debt tail (minor units) | status under 1.0.0 |
|---|---|---|
| the `terminal-debt-blocked` case | 1200 | `computed` |
| the v1 grid's leap-year point | 4948644 | `computed` |

1.0.0 reports both as `computed` despite the unpaid debt. This includes a path that GF-M44 v1 itself measured, so
the 1.1.0 rule changes one v1 grid outcome. The v1 report is retained as recorded.

## Checks on the measure

`tests/test_gfm44_v11.py` checks the following:

- Both revisions pass:
  - GF-M44 still passes with 1.0.0;
  - GF-M44-V11 passes with 1.1.0.
- The v1 protocol bytes, inputs, checks and grid are reused unchanged.
- The inputs and the protocol exist at the recorded revision, with the same bytes, and the observations do not.
- The retained attempt replays byte for byte. Its embedded contract recomputes `passed` under the shared rule.
- The 1.0.0 entry fails the revision:
  - 2 terminal-debt completions;
  - 1 unearned credit interval;
  - check disagreement.
- Relabelling `blocked_terminal_debt` is caught by the policy rule.

## Not claimed

The study uses exact arithmetic and the two declared 1.1.0 rules on synthetic cases. It makes no claim about:

- resource calibration or P50/P90;
- tax or tax-credit eligibility;
- lender or tenant results.

It does not allowlist or activate `renewable-1_1_0` in any runtime, and it does not change UI or calibration. Those
stay with their owners.
