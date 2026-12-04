# GF-M16 tax-residency classifier: versioned dated rule sets (issue #129)

`gefi_quant.tax_residency.classify_tax_residency` and `evaluate_residency_cases`, version `tax-residency-1.0.0`. This is a deterministic, model-local decision-rule reference for the Tax Residency Classifier catalogue item. It applies a caller-declared, versioned and dated rule set to caller-supplied facts and their sources. Rule sets are configuration: they are synthetic in the tests and make no claim about any real jurisdiction's law or treaty. Every result carries `notTaxAdvice: true`, a `limitation` text and `reportability: not_assessed`, because residency reasoning is kept separate from reportability. No NLP extraction is included. GF-M16 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- `asOfDate`: selects the effective rule set and is the cutoff for facts. `period {start, end}`: inclusive, at most 366 days.
- `ruleSets` (1–100), each with:
  - `id` and `version`;
  - `effectiveFrom` and `effectiveTo` (null means open-ended);
  - exactly two `jurisdictions`;
  - one `dayCountTests` entry per jurisdiction (`thresholdDays` 1..366);
  - `partialDaysCount` and `treatyTieBreaker` (booleans);
  - `tieBreakerOrder`, which must equal `permanent_home, centre_of_vital_interests, habitual_abode, nationality, mutual_agreement`.
- `ruleSetRef {id, version}`.
- `facts`:
  - `presence`: stays `{id, jurisdiction (any, including third states), arrival, departure, sourceId, recordedDate}`;
  - `permanentHome` and `nationality`: lists of the declared jurisdictions, or null;
  - `centreOfVitalInterests`: J | `undeterminable`, or null;
  - `habitualAbode`: J | `both` | `neither`, or null.

  Each tie-breaker fact is `{id, value, sourceId, recordedDate}`.
- `evaluate_residency_cases`: `ruleSets` plus 1–500 cases `{id, asOfDate, period, ruleSetRef, facts, expected {outcome, residentJurisdiction}}`.

## Decision rules (also returned in `rules`)
- **Selection.** An unknown `(id, version)` gives `UNKNOWN_RULE_SET`. If `asOfDate` is outside `[effectiveFrom, effectiveTo]` (both ends inclusive), the result is `RULE_SET_NOT_EFFECTIVE`.
- **Point in time.** Facts recorded after `asOfDate` are withheld, listed and treated as missing.
- **Stays.** A stay needs `arrival <= departure`. Stays in any jurisdictions may share only a boundary travel day; otherwise the result is `OVERLAPPING_STAYS`.
- **Day count.** With `partialDaysCount` true, arrival through departure inclusive. With it false, only the days strictly between arrival and departure. Each jurisdiction's days are counted as a set, clipped to the period. Leap days are ordinary calendar days.
- **Unaccounted days.** Period days that no stay covers.
- **Day-count test.** `counted >= threshold` -> met. `counted + unaccounted >= threshold` -> indeterminate. Otherwise not_met. Unknown days block a conclusion only when they could change a test.
- **Domestic stage.**
  - any indeterminate -> `insufficient_information`, with missing fact `presence` listing the unaccounted ranges;
  - none met -> `not_resident_in_declared_jurisdictions`;
  - one met -> `resident`, with decisive rule `day_count:<J>`;
  - both met -> tie-breakers if `treatyTieBreaker` is set, otherwise `dual_resident`.
- **Tie-breakers, in fixed order.**
  - `permanent_home` and `nationality` decide when exactly one jurisdiction is listed.
  - `centre_of_vital_interests` and `habitual_abode` decide when they name one jurisdiction.
  - Otherwise the step is `not_decisive`, and the next step applies.
  - A missing or withheld fact stops the chain with `insufficient_information`; that fact goes in `missingFacts`, and later steps are never consulted.
  - Reaching `mutual_agreement` gives `unresolved_mutual_agreement_required`.
- **Output.** `outcome`, `residentJurisdiction`, `domesticResidence`, `decisiveRule`, and a full `trace` (each step with its counts or value, result and `factsUsed`). Also `factsUsed` (every fact cited), `staysInPeriod`, `missingFacts`, `withheldFactIds`, and the selected `ruleSet` with its declaration.
- **Evaluation.**
  - `agreementRate`: exact match of `(outcome, residentJurisdiction)` against the label.
  - `insufficientInformationRate`: the predicted abstention share.
  - `labelledInsufficientInformationRate` and `abstentionRecallOnLabelledInsufficient`.
  - `decisiveRuleCounts`, as a rule-coverage view.
  - The declared baseline uses day-count tests only: unaccounted days are treated as absent, it never abstains and it applies no tie-breaker. Its agreement and insufficient-information rate (0) are reported.
  - No thresholds are declared, and no pass/fail is inferred.

## Units and exactness
Days are integers. Dates are ISO (proleptic Gregorian). Rates are exact `{numerator, denominator}` ratios. A top-level `units` dict declares each unit. Inputs are never mutated, and results do not depend on input order.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_DATE`, `INVALID_INTEGER`, `INVALID_BOOLEAN`, `RULE_SET_COUNT`, `DUPLICATE_RULE_SET`, `RULE_SET_DATES`, `JURISDICTION_COUNT`, `DUPLICATE_JURISDICTION`, `DAY_COUNT_TESTS`, `TIE_BREAKER_ORDER`, `UNKNOWN_RULE_SET`, `RULE_SET_NOT_EFFECTIVE`, `PERIOD_RANGE`, `STAY_COUNT`, `STAY_DATES`, `OVERLAPPING_STAYS`, `DUPLICATE_FACT_ID`, `INVALID_FACT_VALUE`, `CASE_COUNT`, `DUPLICATE_CASE_ID`, `INVALID_OUTCOME`, `EXPECTED_JURISDICTION`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.

## Tests
`tests/test_tax_residency.py` has 12 methods:
- the 183/182 day-count boundary, both directions;
- leap-year arithmetic (2028 gives 183 counted days and a 366-day period, where 2026 gives 182) and rejection of 2026-02-29;
- the full-days-only rule (181/180);
- tie-breaker order and decisive rule: permanent home not decisive then centre of vital interests decides, permanent home decides first, the chain falls through to mutual agreement, and a no-treaty rule set gives dual;
- a missing tie-breaker fact blocking the conclusion;
- unaccounted days that block (24-day gap) versus ones that cannot change the result (61-day gap);
- rule-set effective-date boundaries and unknown versions;
- withholding of facts recorded after the as-of date;
- 17 specific error codes;
- an evaluation run: agreement 3/4, insufficient-information rate 1/4, baseline agreement 1/4, decisive-rule counts;
- `proof_required` blocked;
- immutability and order independence.

Observed results: 12/12 for the module. Full-suite results are given in the session report.

## Not claimed
This is not tax advice and not a legal conclusion. The rule sets are synthetic configuration and are not a statement of any jurisdiction's domestic law or of any treaty. Only day-count domestic tests and the declared tie-breaker order are modelled. There are no domicile, ordinary-residence, split-year or other domestic tests, no treaty-applicability analysis and no reportability determination. Facts are taken as supplied, with no extraction or verification. The agreement figures are against caller labels on synthetic cases; no benchmark substitutes for professional assessment. Trace completeness against expert review is not measured. No data split, expert-reviewed case set or acceptance thresholds are registered; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
