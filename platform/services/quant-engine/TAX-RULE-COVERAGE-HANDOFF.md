# GF-M16 slice 3: rule coverage and a declared day-count boundary case generator (issue #129)

`gefi_quant.tax_rule_coverage` provides `rule_coverage`, `generate_boundary_cases` and `evaluate_boundary_cases`, version `tax-rule-coverage-1.0.0`. This is a deterministic, model-local layer for the Tax Residency Classifier catalogue item:
- it reports rule coverage across a case set: which day-count tests, domestic tests and tie-breaker steps were evaluated and which were decisive, with never-exercised rules listed;
- it builds a declared boundary case generator around the day-count threshold, leap days and year boundaries;
- it evaluates the generated cases for agreement with labels and for abstention frequency.

The output is research reference only and not tax advice (`notTaxAdvice: true`, `reportability: not_assessed`). Rule sets stay synthetic configuration. GF-M16 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`tax-residency-1.0.0`) and slice 2 (`tax-residency-tests-1.0.0`) are unchanged. Every classification uses the slice-2 `_classify` and `_rule_sets` as-is. From slice 1 the module reuses `_rule_sets`, `_select`, `_period`, `_classify` and `_baseline`, the last two for the declared baseline. It also reuses `fields`, `identity`, `ratio`, `metadata`, `blocked`, `integer` and `day`.

## Scope and inputs
- `rule_coverage`:
  - `ruleSets` in slice-2 format;
  - `cases` (1–500) `{caseId, asOfDate, period, ruleSetRef, facts}`, with slice-2 facts including `connectingFactors`.
- `generate_boundary_cases`: `ruleSets` and `generator` `{generatorId, ruleSetRef, jurisdiction, asOfDate, year, leapYear, thresholdOffsets, gapDays, crossingDays, families}`:
  - `leapYear` must be a leap year;
  - `thresholdOffsets` holds 1–11 unique integers in -5..5;
  - `gapDays` is 0..30 and `crossingDays` is 1..30;
  - `families` is a subset of `day_count_threshold`, `leap_day` and `year_boundary`.
- `evaluate_boundary_cases`:
  - the same rule sets and generator;
  - `informationCutoff`;
  - `labels` (0–1000) `{caseId, outcome, residentJurisdiction, reviewerId, reviewedDate}` naming generated case ids.

## Decision rules (also returned in `rules`)
- Rule universe per rule set, in trace order:
  - for each jurisdiction (sorted): `day_count:<J>`, then its weighted or ties tests (`<kind>:<J>:<id>`) in declared order;
  - then `split_year:<J>:<id>`;
  - then the five `tie_breaker:<step>` steps when treatyTieBreaker is true. Without a treaty tie-breaker those steps are listed as not applicable, never as unexercised.
- Evaluated means the step id appears in the case trace, with any result including `missing_fact`. Decisive means it equals the case `decisiveRule`.
- Stage decisions (`domestic_tests`, `split_year`) and abstentions (`none_abstained`) are counted separately.
- Per rule: evaluated and decisive counts, the result distribution, and the case ids.
- Per rule set:
  - evaluated and decisive shares of the declared rules;
  - `neverExercisedRules` and `evaluatedNeverDecisiveRules`;
  - outcome counts and abstentions.

  Rule sets used by no case are listed with 0 cases.
- Generator:
  - Periods are calendar years. The tested jurisdiction J is given n = thresholdDays(J) + offset counted days. The other declared jurisdiction K covers the rest of the period, sharing at most one boundary travel day.
  - With partialDaysCount false, the J stay is extended by one travel day on each side, so the counted days are unchanged.
  - Facts are recorded on asOfDate. Tie-breaker facts are null and there are no connecting factors.
  - Every case is checked to count exactly n days for J (`GENERATOR_CONSISTENCY`).
- Generator families:
  - `day_count_threshold`: the block starts on 1 January. Variants are `complete` and, when gapDays > 0, `gap`, where the last gapDays period days are unaccounted.
  - `leap_day`: in leap year L, 1 January..1 January + n - 1 with 60 <= n <= 366, so 29 February is inside. It is paired with `following_non_leap`: the same end month/day in L+1 (29 February -> 28 February), counting n - 1.
  - `year_boundary`: `enters_from_prior_year` has the J stay starting crossingDays before 1 January; `continues_into_next_year` has it ending crossingDays after 31 December. Only in-period days count, and `naiveWholeStayDays` = n + crossingDays is reported.
  - Out-of-range targets, or gaps with no room, are listed in `skipped`.
- Evaluation:
  - A label reviewed after informationCutoff is withheld and counted. Unlabelled cases are counted, not scored.
  - Agreement is an exact (outcome, residentJurisdiction) match.
  - Abstention is `insufficient_information`. Its frequency is reported over all generated cases and over scored cases, alongside the labelled abstention rate.
  - Results are given by family and overall.
- Baseline: the slice-1 day-count-only rule. Unaccounted days are treated as absent; one met -> resident; both met -> dual_resident; none met -> not resident. It never abstains. `modelMinusBaselineAgreementRate` is reported.

## Units and exactness
Days are integer calendar days, and dates are ISO proleptic Gregorian with leap days counted. Coverage shares and rates are exact `{numerator, denominator}` ratios. A top-level `units` dict declares each unit. Inputs are never mutated, and the output does not depend on the order of cases, rule sets, labels or offsets. Generated case ids are deterministic: `<generatorId>:<family>:<variant>:<m1|0|p1…>`.

## Failure states
- Input structure and case sets: `INPUT_FIELDS`, `INVALID_ID`, `INVALID_DATE`, `INVALID_INTEGER`, `CASE_COUNT`, `DUPLICATE_CASE_ID`.
- Generator: `GENERATOR_JURISDICTION`, `NOT_LEAP_YEAR`, `OFFSET_COUNT`, `DUPLICATE_OFFSET`, `INVALID_FAMILY`, `DUPLICATE_FAMILY`, `GENERATOR_CONSISTENCY`.
- Labels: `LABEL_COUNT`, `UNKNOWN_CASE_LABEL`, `DUPLICATE_LABEL`, `INVALID_OUTCOME`, `EXPECTED_JURISDICTION`.
- Assurance and input encoding: `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.
- Every slice-1/2 code, for example `UNKNOWN_RULE_SET`, `RULE_SET_NOT_EFFECTIVE`, `OVERLAPPING_STAYS` and `PERIOD_RANGE`.

## Tests
`tests/test_tax_rule_coverage.py` has 11 methods:
- coverage:
  - 4 of 8 rules evaluated and 3 of 8 decisive (`ties:AA:t1`, `day_count:AA`, `tie_breaker:permanent_home`);
  - `day_count:BB` is evaluated but never decisive;
  - four tie-breaker steps are never exercised;
- an unused rule set is listed, and its tie-breakers are not applicable without a treaty;
- abstentions and the `domestic_tests` stage decision are counted;
- the threshold family, hand-computed:
  - 182 days gives BB 183, so BB is resident;
  - a 1-day gap at 182 abstains;
  - a gap at 183 is still AA;
- the leap pair: 2028 01-01..07-01 = 183 for both jurisdictions, which abstains for a missing permanentHome, while 2029 gives 182, so BB is resident. A 29 February end maps to 28 February (60 -> 59), and n = 59 is skipped;
- year boundary: an AA stay 2025-12-22..2026-07-01 is 192 days in total but 182 in period, so BB is resident;
- non-partial day rule: travel days are extended, and all 18 generated cases reproduce through the public slice-2 `classify_with_domestic_tests`;
- the evaluation, hand-computed:
  - 18 generated, with 2 abstentions (1/9);
  - 5 scored, 1 withheld and 12 unlabelled;
  - the model agrees 4/5 and the baseline 2/5;
  - per-family abstention is threshold 1/6;
- error codes;
- `proof_required` blocked for all three entry points;
- immutability and order independence.

Observed results: 11/11 for the module. The full quant suite ran 1206 tests, all OK; that count includes other concurrently added slices.

## Not claimed
- This is not tax advice and not a legal conclusion. Rule sets, thresholds and tests are synthetic configuration, not any jurisdiction's law or treaty.
- Generated cases are synthetic boundary probes, not real travel histories. Weighted multi-year tests see unaccounted prior-year windows in generated cases and may abstain by design.
- Coverage shows which declared rules the supplied cases exercised. It does not show that the rules are complete or correct.
- Agreement describes caller labels only; no benchmark substitutes for professional assessment.
- No acceptance threshold is invented.
- No data split, information-cutoff registration, baseline registration or acceptance thresholds exist yet; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
