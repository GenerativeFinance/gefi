# GF-M05 missing reported cargo

The public synthetic terminal roster supplies eight confirmed voyage IDs per lane-week. Three to five quantities are observable on the decision date. The unchanged observed-flow interface resolves duplicate feeds and excludes later revisions. A second, explicitly hypothetical layer adds missing cargo by drawing the unreported part of a complete historic week in the same declared vessel-size class. This maintains its common weekly loading shock. Comparators are observed-only, roster-count scaling and pooled missing-quantity sampling. Training ports and weeks differ from the final ports and weeks.

On 48 final lane-weeks, conditional mean CRPS was 655.71 barrels, versus 7,751.13 observed-only, 1,111.27 count-scaled and 3,116.45 pooled. The registered paired 95% interval versus observed-only was [−7,861.39, −6,323.58] barrels, resampling 24 whole weeks. The 80% interval covered 75%, with mean width 2,853.63 barrels. Zero physical and as-of violations were observed. No comparison with count scaling was preregistered as a superiority test. [Protocol](protocols/gfm05-missing-quantity-v1.json) · [Final attempt](results/gfm05-missing-quantity/final-attempt-1.json)

From `platform/`, run `PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_gfm05_missing_quantity.py -v` and `timeout 60 python evaluation/gfm05_missing_quantity.py final /fresh/path/attempt.json`. The results depend on the known synthetic manifest count, class comparability and the simulated reporting process. Real missing coverage or unavailable counts preserve an unavailable prediction. Price impact and field calibration remain unmeasured.

## Research admission handoff

[`gfm05_research_handoff.py`](gfm05_research_handoff.py) wrote [`results/gfm05-research-handoff/handoff-1.json`](results/gfm05-research-handoff/handoff-1.json) (#1134). It regenerates the registered synthetic rows from the public generator and the as-of interface inputs only. Nothing is estimated, scored, admitted or rewritten. The readback binds the two retained attempts to protocol SHA-256 `4fa98b75…e94a` and records the following.

- Report digests and per-partition row digests. The 60 training rows (`train-large`, `train-small`) have SHA-256 `9b34ad80…18bc`. The 24 development rows (`dev-*`) have `1d658d19…90dd` and the 48 final rows (`final-*`) have `5bc4d7fe…0ce2`. Training ports and held-out ports are disjoint.
- A training cutoff: the latest training row is available on 2024-08-01, before the first development week (2024-09-02) and the first final week (2025-01-06).
- Per-origin timing digests (development `d2496cc4…f210`, final `32c29f76…e0d9`). The offsets from each week start are the same on every row: cargo event +2 days, original reports received +3, decision origin +6, late revisions +9 and realised total available +10.
- Both statuses, re-derived with a model-local mirror of the canonical `packages/schemas/src/domain/evidence.ts` rule. Development and final are both `passed`. Final paired CRPS is [−7,861.39, −6,323.58] barrels, `lt 0`.

`tests/test_gfm05_research_handoff.py` regenerates the file byte for byte. It refuses substituted rows, digests or statuses, and it checks the mirror against the canonical rule, including the exact-threshold boundary (a point at the threshold, or an interval touching it, is `inconclusive` under `lt`/`gt`).

### Blocked: `research_target_before_origin`

The shared research route (`ci/gfm-research-admission.mts`) refuses a target whose `eventTime` is at or before its origin. GF-M05-MQ is a nowcast of cargo that has already arrived. All 24 development and 48 final origins have the event (+2) before the decision origin (+6). The realised total only becomes available at +10, after the origin, so the target is unknown at the cutoff. The route nevertheless refuses these origins. No adapter, relaxed check or restated retained file is added here. One of two owner decisions is needed:

1. Restate the target `eventTime` as a publication or week-close time. This needs a new protocol version; the registered v1 attempts are not rewritten. Decision owner: the GF-M05 study owner.
2. Add an opt-in nowcast profile to `ci/gfm-research-admission.mts` that requires `availableAt > originAt` in place of `eventTime > originAt`. Decision owner: the evaluation/admission owner, with S02 owning the CI file. The policy sits under DEC-05 (#1258), which the repository owner answers.

Until one of them is decided and implemented, both retained attempts stay `not_admitted`. Empirical error on permitted point-in-time voyage, discharge and receiver data stays `not_measured` (repository owner, DEC-04 #1257, with S07 for dataset rights). Price-impact error stays `not_measured`, because there is no price model and a price model needs a separately versioned target.

### S08 handoff: shared strict-comparison mirror

This is a shared helper, so it is handed off, not edited here. The owner is S08 (shared validation fixtures), with the evaluation owner.

- `evaluation/cashflow_generator_experiment.py` `criterion_outcome` handles `gte` and `lte`, then sends every other operator to the `eq` branch. Under that branch `lt` and `gt` pass only on an exact point at the threshold, and fail whenever the threshold lies outside the interval.
- `evaluation/working_capital_forecast_experiment.py` `criterion_outcome` raises `ValueError: unknown operator lt` for `lt` and `gt`.

Reproduction with the retained GF-M05 final attempt, read only. Run it from `platform/evaluation`:

```sh
PYTHONPATH=.:../services/quant-engine python3 -c '
import json, cashflow_generator_experiment as shared, gfm05_research_handoff as local
c = json.load(open("results/gfm05-missing-quantity/final-attempt-1.json"))["contract"]
cr = next(x for x in c["criteria"] if x["id"] == "paired-crps-difference")
m = next(x for x in c["metrics"] if x["id"] == cr["metricId"])
print(local.criterion_outcome(cr, m), shared.criterion_outcome(cr, m),
      local.contract_status(c["criteria"], c["metrics"]), shared.contract_status(c["criteria"], c["metrics"]))'
# passed failed passed failed
```

| Rule | `paired-crps-difference` (`lt 0`, interval [−7,861.39, −6,323.58]) | Contract status |
| --- | --- | --- |
| Canonical `evidence.ts` `evaluate` and the model-local mirror in `gfm05_research_handoff.py` | `passed` | `passed` (as recorded) |
| `cashflow_generator_experiment.criterion_outcome` / `contract_status` | `failed` (threshold 0 is above the interval's upper bound) | `failed` |
| `working_capital_forecast_experiment.criterion_outcome` | `ValueError` | none |

The registered protocols that use `lt` or `gt` are `gfm02-regime-distribution-v1`, `gfm04-joint-scenarios-v1`, `gfm05-missing-quantity-v1`, `gfm38-receipt-timing-v1` and `gfm64-dated-paper-hedge-v1`. Their producers apply their own rules, so their retained statuses are not affected. Any admission or readback that routes them through the shared Python mirror would misread them.

Patch for S08 to apply: add the two strict branches from `evidence.ts` to the shared mirror before its `eq` fallback.

```python
if op == "lt": return "passed" if high < t else "failed" if low > t else "inconclusive"
if op == "gt": return "passed" if low > t else "failed" if high < t else "inconclusive"
```

Add regression vectors with the shared fixtures (#1241): the GF-M05 final interval under `lt 0` is `passed`; a point at the threshold under `lt` or `gt` is `inconclusive`; `[-1, 0]` under `lt 0` and `[0, 1]` under `gt 0` are `inconclusive`. The `gte`, `lte` and `eq` outcomes and the criteria digests must stay unchanged. The working-capital mirror uses its own operator vocabulary (`interval_below_zero`, `le`). Whether it should accept `lt`/`gt` is for S08 and the evaluation owner to decide. Once the shared mirror is fixed, `gfm05_research_handoff.py` can drop its local copy only through a new handoff version; `handoff-1.json` stays as retained.
