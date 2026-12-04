# GF-M16 slice 2: additional declared domestic tests and trace completeness (issue #129)

`gefi_quant.tax_residency_tests` provides `classify_with_domestic_tests` and `evaluate_trace_completeness`, version `tax-residency-tests-1.0.0`. This is the second deterministic, model-local decision-rule slice for the Tax Residency Classifier catalogue item. It covers:
- additional caller-declared domestic tests, evaluated before the tie-breakers: a weighted multi-year day-count test, a 'ties' test with counted connecting factors, and split-year windows;
- trace-completeness metrics against expert-reviewed decision traces: missing, extra and out-of-order steps, and result mismatches.

Rule sets remain synthetic configuration and state no jurisdiction's law or treaty. Every result carries `notTaxAdvice: true`, the slice-1 `limitation` text plus a note on the new test patterns, and `reportability: not_assessed`.

Slice 1 (`tax-residency-1.0.0`, `gefi_quant/tax_residency.py`) is unchanged. This slice reuses its rule-set validation (`_rule_sets`, applied after stripping `domesticTests`), `_select`, `_period`, `_facts` (stays, overlap checks, tie-breaker facts and withholding), `_day_counts`, `_dates`, `_ranges` and `_rule_set_out`, and the `TIE_BREAKERS` / `FACT_FOR` constants. The slice-1 `_classify` is also reused, unmodified, as the trace baseline. The tie-breaker chain is re-expressed in this module, with identical steps, values and order, because slice 1 keeps it inside its private `_classify`. A test checks that, with no additional tests, outcome and trace equal slice 1. GF-M16 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- `classify_with_domestic_tests`: the slice-1 inputs, with two changes.
  - Each rule set adds `domesticTests` (0–20, test ids unique, each bound to one declared jurisdiction, at most one `split_year` per jurisdiction):
    - `weighted_day_count {id, jurisdiction, kind, weights [{yearOffset 0..4 (0 required, unique), numerator 1..1000, denominator 1..1000}] (weight <= 10), thresholdDays 1..1830, minimumCurrentYearDays 0..366 | null}`;
    - `ties {id, jurisdiction, kind, factors [1–20 unique ids], requiredCount 1..len(factors), minimumDays 0..366 | null}`;
    - `split_year {id, jurisdiction, kind, minimumWindowDays 1..366}`.
  - `facts` adds `connectingFactors` (0–200): `{id, jurisdiction, factor, present (bool), sourceId, recordedDate}`. Each (jurisdiction, factor) is declared by a ties test, appears at most once, and its id is unique among all fact ids.
- `evaluate_trace_completeness`: `informationCutoff`, `ruleSets`, and 1–500 cases `{id, asOfDate, period, ruleSetRef, facts, expertTrace {reviewerId, reviewedDate, steps [1–64 unique {step, result}]}}`.

## Decision rules (also returned in `rules`)
- **Unchanged from slice 1.** Rule-set selection, effective dates, point in time, stays, day counting, unaccounted days and the slice-1 day-count test.
- **Trace order.** For each jurisdiction (sorted): `day_count:<J>`, then that jurisdiction's residence tests in declared order (`<kind>:<J>:<id>`). Then `split_year:<J>:<id>` steps, then tie-breakers. Every residence test is evaluated, with no short-circuit.
- **Prior windows.** Window k is the assessment period shifted back k calendar years, with 29 February mapping to 28 February.
- **Weighted day count.**
  - lower = sum of w_k * counted_k, and upper = sum of w_k * (counted_k + unaccounted_k). Both are exact, under the rule set's `partialDaysCount` rule.
  - met: lower >= threshold and counted_0 >= minimum.
  - indeterminate: not met, but upper >= threshold and counted_0 + unaccounted_0 >= minimum.
  - Otherwise not_met.
- **Ties.**
  - present = declared factors with a current fact `present: true`. unknown = declared factors with no current fact, either missing or recorded after `asOfDate`.
  - met: present >= requiredCount and countedDays >= minimumDays.
  - indeterminate: not met, but present + unknown >= requiredCount and countedDays + unaccountedDays >= minimumDays.
  - Otherwise not_met.
- **Domestic combination.** A jurisdiction is resident if any residence test (day_count, weighted, ties) is met. Otherwise it is indeterminate if any test is indeterminate, and otherwise not_met. The decisive test is the first met test in trace order.
- **Split year.** Applies only to a met jurisdiction.
  - Presence days are the inclusive arrival..departure days of its stays in the period, and the window is [first, last] presence day.
  - A non-presence day inside the window that another stay covers gives `not_split` (`presence_not_continuous`). If the only such days are unaccounted, the result is `indeterminate`.
  - A window equal to the whole period gives `not_split` (`full_period_presence`).
  - Unaccounted days outside the window give `indeterminate`.
  - A window shorter than `minimumWindowDays` gives `not_split` (`window_too_short`). No presence days gives `not_split` (`no_presence_in_period`).
  - Otherwise the result is `split` (arrival, departure, or both). A non-split resident has the whole period as its window.
- **Domestic stage.**
  - any jurisdiction indeterminate -> `insufficient_information`. The missing fact is `presence_or_connecting_factors`, with the unaccounted ranges and the indeterminate tests.
  - none met -> `not_resident_in_declared_jurisdictions`.
  - one met -> `resident` with its `residenceWindow`. If its split-year test is indeterminate, the window is null and `presence` is listed as missing.
  - both met -> split-year stage.
- **Split-year stage.**
  - any split-year test indeterminate -> `insufficient_information`.
  - both windows determined and overlapping by at most one shared travel day -> `split_year_sequential_residence`, with no tie-breaker consulted.
  - otherwise the slice-1 tie-breaker stage applies (`dual_resident` when `treatyTieBreaker` is false).
- **Trace completeness.**
  - Steps are compared by step id. missing = expert steps absent from the model trace; extra = model steps absent from the expert trace.
  - out-of-order = common steps outside a longest common subsequence of the two orders. The DP is deterministic, and ties keep the earlier expert step.
  - result mismatch = a common step whose result differs.
  - Aggregates: step recall (common/expert), step precision (common/model) and the complete-trace rate.
  - Expert traces reviewed after `informationCutoff` are withheld and listed.
- **Trace baseline.** The `tax-residency-1.0.0` trace for the same case, with `domesticTests` and `connectingFactors` removed. Model minus baseline is reported. No thresholds are declared, and no pass/fail is inferred.

## Units and exactness
Days and factor counts are integers. Weights and weighted days are exact `{numerator, denominator}` ratios, as are step recall, precision and rates. Dates are ISO (proleptic Gregorian). A top-level `units` dict declares each unit. Inputs are never mutated, and results do not depend on the order of stays or connecting factors.

## Failure states
The slice-1 codes come from the reused validation (for example `UNKNOWN_RULE_SET`, `RULE_SET_NOT_EFFECTIVE`, `OVERLAPPING_STAYS`, `INVALID_DATE`, `INVALID_INTEGER`, `DUPLICATE_FACT_ID`). This slice adds `INPUT_FIELDS` (a missing `domesticTests` or `connectingFactors`), `RULE_SET_COUNT`, `DOMESTIC_TEST_COUNT`, `INVALID_TEST_KIND`, `TEST_JURISDICTION`, `DUPLICATE_TEST_ID`, `SPLIT_YEAR_TEST_COUNT`, `WEIGHTS`, `DUPLICATE_YEAR_OFFSET`, `WEIGHT_RANGE`, `FACTOR_COUNT`, `DUPLICATE_FACTOR`, `CONNECTING_FACT_COUNT`, `UNKNOWN_CONNECTING_FACTOR`, `DUPLICATE_CONNECTING_FACTOR`, `INVALID_BOOLEAN`, `CASE_COUNT`, `DUPLICATE_CASE_ID`, `TRACE_STEP_COUNT`, `DUPLICATE_TRACE_STEP`, `EVALUATION_TOO_SMALL`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.

## Tests
`tests/test_tax_residency_tests.py` has 10 methods:
- hand-computed weighted test: 120 + 120/3 + 182/6 = 571/3, met while the single-year count of 120 fails; a current-year minimum of 121 fails it; an indeterminate case at lower 170 and upper 272;
- prior-window date arithmetic: a period starting 29 February shifts back to 28 February, and full-days-only counting applies in prior windows (118/118/180);
- ties test: met; indeterminate with unknown factors; a withheld factor; not met; the 45 < 46 day minimum; ties-met against a day-count-met jurisdiction going to the tie-breakers;
- split-year windows: a shared travel day gives sequential residence with no tie-breaker; a one-sided split overlaps and goes to the tie-breakers; an undetermined window; non-continuous presence; a window that is too short;
- an undetermined split window blocking the dual outcome, plus the rule-set echo of exact weights;
- equality with slice 1 when no additional tests are declared;
- hand-computed trace completeness: recall 12/13, precision 12/13, complete rate 1/3, one each of missing, extra, out-of-order and mismatch. The baseline is 7/13, 1 and 0, and the differences are 5/13, -1/13 and 1/3;
- specific error codes for both functions;
- `proof_required` blocked;
- immutability, order independence and declared step order.

Observed results: 10/10 for the module, and the full quant suite ran 712 tests, all OK. Concurrent agents' new tests are included in that total.

## Not claimed
This is not tax advice and not a legal conclusion. The weighted, ties and split-year tests are synthetic configuration patterns, not any jurisdiction's statutory tests, and the rule sets are not a statement of any domestic law or treaty. Domicile, ordinary residence, treaty applicability and reportability are still not modelled. Facts are taken as supplied, with no extraction or verification. The expert traces in the tests are synthetic stand-ins, not expert-reviewed cases. Trace-completeness figures describe agreement with caller-supplied traces only, and no benchmark substitutes for professional assessment. No data split, expert-reviewed case set or acceptance thresholds are registered; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
