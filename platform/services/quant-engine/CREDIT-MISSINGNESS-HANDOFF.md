# GF-M06 scorecard missingness consistency

Refs #119, #81. New ordinary-numeric `credit-oracle-missing-1.0.0` / `gefi_quant.credit_oracle_missing.score_borrower_consistent_missing` reuses the accepted `credit_oracle.score_borrower`. The original producer, declaration, coefficients, retained attempts and source files remain unchanged. S02's merged #751 cohort validator is a different path and is not duplicated. FZKML excluded.

## Concrete correction and contract

The legacy typed declaration permits optional observations to be omitted. Its runtime also accepts whole-observation null but labels it `missing_reference_imputed` without applying coefficient*reference. In the existing authored fixture, absent tradelines adds -0.1*5, yielding log-odds-2, PD0.119202922022 and expected loss53641 minor units. Null yields log-odds-1.5, PD0.182425523806 and loss82091 despite the same imputation label. The new profile explicitly extends the input contract to whole-observation null and makes optional null equivalent to absence at the declared reference. It does not alter the old accepted input schema or claim the old schema allowed null.

Null/absent required features remain unavailable, with missing-required/manual escalation and null PD/expected loss. Explicit observed zero remains zero. A nonnull observation with null value is invalid, not imputed. Future/post-default/undeclared features, invalid policy, monetary overflow/negative EAD and malformed shapes still refuse through accepted validation. No reference, policy or coefficient is fitted or inferred.

The new `configurationSha256` binds ORIGINAL input. `normalization.optionalNullToAbsent` lists transformed optional names; `normalization.computationInputSha256` separately binds the normalized input consumed by the old scorer. Financial output, reason codes, provenance, manual escalation, policy candidates and supplied/estimated LGD/EAD attribution retain accepted semantics. An exact no-change supplied observation produces identical accepted financial fields. No automatic underwriting decision is enabled.

## Actual evidence

- 7 new/7 old producer methods:14 passed;4 new closed-contract methods passed.
- Independent70-digit Decimal logistic/expected-loss oracle over36 authored cases:108 exact displayed decimal/whole-minor comparisons. Accepted scorer uses40-digit logistic then12-place presentation; expected answers never use its produced values or helpers. Zero/one/three-minor half-even boundaries tested separately.
- 8 read-only retained credit/mortgage acceptance methods pass, including fit/prediction/final-run prohibitions. Credit remains inconclusive, mortgage failed. Historical credit final report SHAceab0b7fb1afd20da939054944e6eb0287ba44d39cf5bd957106c82a138dad59 is pinned, not reused to validate this new profile.
- Existing shared declaration checker4 methods passed. Complete9-file pin verification/import closure reports `separate_producer`, not accepted new result. Actual TypeScript consumer432 assertions pass for original/normalized digest identities, expected outputs and review-required state.
- Full quant1454 collected,1449 passed, with the same5 known macOS archived float-comparison failures. Raw failures retained, no old tolerance/archive changed.

Initial schema probe wrongly suspected an escaped-regex defect based on rendered text. A direct character/regex probe confirmed the original decimal patterns are already correct; the erroneous new assertion failed and was replaced with the actual contract distinction (old omission-only, new explicit whole-null domain). Original regex definitions remain equal. The initial failed probe log is retained; no legacy defect is claimed for those patterns.

Complete synthetic inputs/independent expected/observed outputs, legacy reproduction, source/evidence hashes, environment, commands and raw results are in `evaluation/results/credit-missingness-2026-12-07/`. New supplement experiment `not_run`; these are numerical consistency checks, not calibration/discrimination or improved empirical performance.

## Reproduce and remaining gates

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation python -m unittest discover -s platform/services/quant-engine/tests -p 'test_credit_oracle*.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation python -m unittest discover -s platform/evaluation/tests -p 'test_credit_missing_declaration.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation python -m unittest discover -s platform/evaluation/tests -p 'test_credit_mortgage_retained_acceptance.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python platform/services/quant-engine/tests/record_credit_missing_reference.py --verify
```

S01/S02 receive the closed separate version and ordinary-numeric example with both digest meanings. No new registry, grant, API dispatcher or evidence system is created. Actual authorized current source/snapshot/rights/version/job/attempt/receipt and UI exposure remain owners' integration gates. The inspected supported catalogue execution allowlist covers liquidation/real options, not this banking profile.

Credit's inconclusive final cannot be upgraded from this correction or S02's newer synthetic fixture. Remaining #119 criteria include appropriately permitted mature lender-separated/out-of-time borrower panels, calibration/discrimination/subgroup/reason-code assessment and actual authorized result admission. #121 retains its failed final and unmet thresholds. The strict-zero comparator boundary and separate temporal/entity/joint cohort admission still require S02's explicit reviewed policy; no epsilon, archive replacement, final holdout reuse or invented historical start time is introduced. #119 remains open.
