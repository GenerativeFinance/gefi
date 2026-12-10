# GF-M07 liquidity early-warning experiment (#120)

**Question.** The experiment uses a declared synthetic population of corporate treasuries, each hit by a stress event
of hidden severity. It compares two ways of flagging the firms that actually run out of cash within 30 days:
- `liquidity_stress`'s dated ladder under a registered stress scenario;
- a survival-ratio baseline: cash plus stressed usable collateral, divided by stressed average daily net outflow.

Each method chooses its own scenario on training firms. The measure is balanced accuracy on held-out firms.

Alongside the primary question, the registered invariants check that every ladder:
- reconciles;
- agrees with an independent replay of its declared rules;
- uses each collateral source at most once;
- keeps its scenario lineage;
- responds monotonically to more severe scenarios;
- refuses the declared invalid inputs.

**Short answer: not shown. Final attempt 1 is `inconclusive`. The development attempt had passed.**

| Holdout (600 firms, 152 realised failures within 30 days) | Ladder (scenario S4-severe) | Baseline (scenario S4-severe) |
|---|---|---|
| Balanced accuracy | 0.699 | 0.687 |
| Failures flagged (of 152) | 109 | 89 |
| Survivors flagged (of 448) | 143 | 95 |

The registered difference is **+0.012**. Its 95% firm-bootstrap interval is **−0.017 to +0.044**. The interval contains
0, so the primary criterion is inconclusive. In plain terms:
- the ladder catches 20 more of the 152 failures than the baseline;
- it also raises 48 more false alarms among the 448 firms that survived;
- on balance this attempt cannot separate the two methods.

The development attempt (seed 7001) **passed**: +0.053, interval +0.016 to +0.092. There, the ladder's training choice
was S3-elevated and the baseline's was S4-severe. Both attempts are retained as produced. The final result stands:
the experiment does not establish that the ladder beats the survival ratio. The difference between the two seeds is
itself evidence that the gap, if any, is small next to sampling variation at this size.

All nine invariant criteria passed:

| Criterion | Value | Checked over |
|---|---|---|
| Daily reconciliation mismatches (both pools, chained) | 0 | 3,000 ladders (600 firms × 5 scenarios) |
| Disagreements with an independent replay (days covered, first unmet obligation, closing balances) | 0 | 9,000 items |
| Collateral settled twice, or settled while pledged or uninstructed | 0 | 3,000 ladders |
| Returned scenario differs from the supplied one | 0 | 3,000 ladders |
| A more severe scenario covering more days | 0 | 2,400 consecutive pairs |
| Planted refusals not raised (three duplicate-collateral shapes, a future policy date) | 0 | 200 plants |
| Exceptions other than declared `NumericalError` refusals | 0 | every holdout call |
| `proof_required` not blocked / `UNSUPPORTED_CAPABILITY` | 0 | 1 entry point |
| Firm or flow-source ids shared between training and holdout | 0 | both partitions |

This describes **this synthetic population only**.

## Descriptive results (final attempt)

**Training grid** (balanced accuracy; 300 firms, 65 realised failures):

| Scenario | Inflow × / outflow × / delay / haircut | Ladder | Baseline |
|---|---|---|---|
| S1-mild | 0.95 / 1.05 / 0 d / 5% | 0.600 | 0.500 |
| S2-moderate | 0.85 / 1.15 / 2 d / 10% | 0.621 | 0.527 |
| S3-elevated | 0.70 / 1.30 / 5 d / 20% | 0.663 | 0.650 |
| S4-severe | 0.55 / 1.50 / 10 d / 30% | **0.681** | **0.674** |
| S5-extreme | 0.40 / 1.80 / 15 d / 45% | 0.605 | 0.672 |

Under mild scenarios the ladder is clearly ahead. Once both methods are tuned to a severe scenario, the gap closes.

**Run-off sensitivity** (held-out firms, ladder):

| Scenario | Mean days covered (of 90) | Flagged < 30 days | Survived 90 days |
|---|---|---|---|
| S1-mild | 84.0 | 25 | 529 |
| S2-moderate | 75.9 | 68 | 415 |
| S3-elevated | 56.8 | 154 | 146 |
| S4-severe | 35.9 | 252 | 0 |
| S5-extreme | 24.7 | 400 | 0 |

**Flags by hidden severity** (the ladder never sees severity):

| Severity | Firms | Realised failures | Ladder flagged | Baseline flagged |
|---|---|---|---|---|
| Mild | 307 | 18 | 138 | 97 |
| Moderate | 202 | 60 | 79 | 62 |
| Severe | 91 | 74 | 35 | 25 |

Both methods flag firms whose declared schedules are fragile, not firms that the hidden severity hits hardest. Most
severe-severity failures go unflagged. This attempt did not measure what drives a failure in those cases. The
generator's severe regime adds receipt defaults, long delays and unscheduled draws that no scenario in the grid
reproduces flow by flow.

**Timing.**
- Of the 152 realised failures, 43 were projected by the ladder to survive past 30 days.
- On failures, the median projected days covered exceeded the realised days by 6.
- Over all 600 firms, 125 failed within the 90-day horizon earlier than the ladder projected.

**Realised events across the held-out paths:**

| Event | Count |
|---|---|
| Late receipts | 7,647 |
| Unscheduled draws | 4,990 |
| Receipt defaults | 2,695 |
| Collateral sales | 747 |
| Restricted-release slips | 85 |

## Design

- **Firms** (`synthetic_liquidity_firms_dgp.py`, `synthetic-liquidity-firms-dgp-1.0.0`):
  - The declared ladder has fortnightly payroll, weekly supplier runs, other payments, three debt-service payments,
    lumpy customer receipts, an optional escrow release and up to four collateral holdings (30% pledged).
  - The hidden severity mix is mild 55%, moderate 30% and severe 15%. Severity drives receipt defaults and lateness,
    unscheduled draws, collateral fire-sale haircuts and lags, and release slips.
  - The realised path stops before the first unpayable obligation, the same rule the ladder declares.
- **Partitions:** 300 training and 600 holdout firms, each in its own id namespace.
- **Selection:** each method takes its best training scenario from S1–S5. Each scenario is at least as severe as
  the previous one in every coefficient.
- **Bootstrap:** 1,000 replications that resample firms; the nearest-rank percentile; seed 7001.

## Limitations

- **Synthetic treasuries only.** The flow calendar, collateral book and frictions are declared parameters.
- **The frictions decide what any scenario can anticipate.** A different severity mix could change the comparison.
- **Cash survival only.** LCR and NSFR need an approved jurisdiction rule pack; the producer returns `null` for them.
- **What is not modelled:** intraday timing, other currencies, new borrowing and management action after the event.
- **One warning horizon.** The 30-day horizon is a registered choice; other horizons are not evaluated.
- **Proof is unsupported.** `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`, and the contract's proof
  state stays `not_run`.

## Reproduce

From `platform/`:

```
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm07_liquidity_experiment.py --stage development
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm07_liquidity_experiment.py --stage final
```

Each stage takes about 10 seconds. A rerun appends a new attempt file. The final stage refuses to run on a dirty
tree, an unregistered or uncommitted protocol, or versions that differ from the registered ones.

The protocol was registered in commit 5a454f98 at 2026-12-07T17:14:52Z. The development and final attempts were
committed at 17:15:10Z and 17:15:28Z.

Before registration, a smoke run of the whole runner on seed 999 (30 + 30 firms) checked that it executes. Only its
invariant counts, error lists and plant outcomes were displayed. The protocol's `declaredStructure` records this.
Seed 999 is used by neither stage.

Files:
- protocol: `protocols/gfm07-liquidity-early-warning-v1.json`;
- attempts: `results/gfm07-liquidity-early-warning/`;
- tests: `tests/test_gfm07_liquidity_experiment.py`.
