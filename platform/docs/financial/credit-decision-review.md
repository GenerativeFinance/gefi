# Credit Oracle: supported reasons and missing-evidence review

Refs [#119](https://github.com/GenerativeFinance/gefi/issues/119). `gefi_quant.credit_decision_review.build_credit_review(expected_input, score)` validates a supplied `credit-oracle-1.0.0` score and builds an evidence-bound research review. It never calls borrower scoring or coefficient fitting. Its independent check uses exact rational contributions and a 70-digit Decimal logistic/half-even calculation. It binds the complete input, score artifact, scorecard and policy with separate SHA-256 digests, and checks applicant/lender, decision date, horizon, default definition, producer and scorecard versions.

This is a model-local review record, not an authorized runtime, shared result-envelope replacement or recorded reviewer decision. The expected input must come from an independently authorized caller; matching hashes establish identity, not permission or independent truth of observations.

## What the reviewer receives

Each feature has one evidence state:

| State | Displayed observation | Computation and review meaning |
| --- | --- | --- |
| `supplied_observation` | Supplied value, source ID and date | Source/date are caller assertions, checked against the decision date. Actual zero remains an observation. |
| `declared_reference_imputed` | Observation, source and date are all null | Message: “No observation was supplied. The declared reference was used for computation.” Reference/used value stay separately labelled. |
| `missing_required` | Observation, source and date are all null | Score, PD and expected loss unavailable; manual escalation required. No numeric zero is invented. |

The review carries all feature terms, including favorable and undisplayed contributions, as exact fractions plus 12-place display strings. An omitted optional feature can affect the score through its reference without becoming an observed adverse reason. Required-missing results may retain supported contributions from other supplied observations, but their explanations explicitly say **the complete score is unavailable**.

Supported reasons are the accepted model's positive `coefficient × (supplied value − declared reference)` contributions, ordered descending then by feature name and capped at four. They are labelled **Relative log-odds contribution**. The record reports how many positive terms were undisplayed; four displayed reasons are not claimed to sum to the full score. The reference-score baseline and all favorable/other terms are retained for reconciliation. These are not SHAP values, causal effects, probability-point changes or legally sufficient adverse-action notices.

## Worked synthetic result

The existing authored example has intercept −4, supplied DTI 0.5 with coefficient 3/reference 0.3, supplied delinquencies 2 with coefficient 0.5/reference 0, and **no tradelines observation**. Its optional tradelines reference 5, coefficient −0.1, is used explicitly:

`z = −4 + 3×0.5 + 0.5×2 − 0.1×5 = −2`.

PD is `0.119202922022`, over the supplied 12-month `dpd90-12m` horizon. Separately supplied LGD is 0.45 (`assumed`), EAD is 1,000,000 USD minor units (`estimated` by its supplied source label), and expected loss is 53,641 USD minor units. This operation does not estimate LGD/EAD from a cohort.

The supported explanations include: “Supplied delinquencies=2 is compared with declared reference 0.000000000000; its relative contribution is +1.000000000000 log-odds.” DTI contributes +0.6 relative log-odds. The declared-reference baseline is −3.6; adding 1 and 0.6 gives −2. There is **no observed tradelines claim or adverse reason**. Thin-file and grey-band conditions trigger `manual_escalation`.

If tradelines is supplied as actual zero, it remains `supplied_observation`: its score term is zero and relative contribution is +0.5 against reference 5. This changes z to −1.5 and PD to `0.182425523806`; it is not equivalent to missing/imputed. If required DTI is absent, PD/loss/log-odds are null and any remaining delinquency contribution is explicitly partial. Empty adverse reasons with favorable inputs mean no positive contribution against these references, not zero default risk or absence of all evidence.

## Thresholds and manual escalation

The seven frozen boundary cases check below/at/above both policy cutoffs and an equal-cutoff, zero-width grey band. With z=0, PD is exactly 0.5:

- Approval candidate requires PD **strictly below** `approveBelowPd`.
- Grey band includes `approveBelowPd` and excludes `declineAtOrAbovePd`; it triggers manual escalation.
- Decline candidate includes `declineAtOrAbovePd`. Equal cutoffs leave no grey interval; equality is a decline candidate.

Comparisons use the unrounded probability, not its displayed string. Missing required features and thin files retain their existing escalation rules; no new policy or automatic decision is introduced. Even an approve/decline candidate with no escalation has `reviewerDecision: {status: required_not_recorded, approved: null}`. Individual PD uncertainty is explicitly **unavailable**, not a zero-width interval; historical cohort intervals do not supply an applicant-specific interval.

## Population, execution and retained attempts

The [plan](../../services/quant-engine/tests/reference_studies/credit-decision-review-v1-plan.json) and [16 synthetic cases](../../services/quant-engine/tests/reference_studies/credit-decision-review-v1-inputs.json) were committed at `c01395c5` before scoring these cases or implementing the reader. No statistical model was fit or tuned; no new cohort/holdout was evaluated. Existing historical final loans were not rescored.

The [current receipt](../../evaluation/results/credit-decision-review/v1-attempt-2.json) was recorded from clean committed source **`8015bbff2ec6136c7cd3a41da22253666c120875`**. It retains complete synthetic inputs, scores, review records, checks, corrupted-score refusals, command logs and source/environment identities.

| Frozen criterion | Actual | Threshold |
| --- | ---: | ---: |
| Supported reviews accepted | 16 cases / 368 checks | 16 cases |
| Hand-reference mismatches | 0 fields | 0 |
| Accepted score/reason/provenance substitutions | 0 of 21 controls | 0 |
| False observation claims | 0 among 7 missing rows (35 total feature rows) | 0 |
| Changed pinned producer/declaration/historical artifacts | 0 files | 0 |

The negative controls change PD, loss, log-odds, version, input/applicant/lender/date/horizon identity, reasons, provenance, missingness, escalation or reviewer status. Invalid results produce **no review**. Future observations and declared post-outcome features are rejected. The reader does not mutate input/result or invoke scoring/fitting.

Actual focused checks: **35 passed, 0 skipped**: 14 new reader methods + 7 existing scorer methods + 6 existing cohort methods + 8 read-only retained-audit methods. The existing canonical collector also collected/passed all 14 new methods, with 0 skipped; no CI change. The cohort suite reruns its already authored 12-month synthetic fixture; it creates no new cohort study. The retained audit explicitly forbids fitting, prediction and final execution. Hosted PR status is reported separately.

The [first committed-source conformance receipt](../../evaluation/results/credit-decision-review/v1-attempt-1.json) also passed and is preserved. Attempt 2 adds deterministic reviewer wording; all 16 score artifacts are identical between attempts, with the same frozen inputs/thresholds. The [uncommitted development check](../../evaluation/results/credit-decision-review/development-check-1.json) retains an earlier test-setup failure from an omitted date-validator field argument; it is explicitly not qualifying source-bound evidence. That call was corrected without changing the population, baselines or thresholds.

Attempt 2 used Python 3.12.14 on macOS arm64, observed 5.962545 seconds wall time and peak **parent** RSS 31,457,280 bytes. Child RSS and monetary cost are unavailable; these are not enforced OS resource bounds.

| Artifact | SHA-256 |
| --- | --- |
| Plan | `eaa789bac385e08a25f678e26bf3d0ea0dee56192a03d7aed15f3dfe6a9c3ed5` |
| Inputs | `b3caf06468ba570dcdc5192bb6f3dc4a15056c043b2393e9516dc0455877e908` |
| Current receipt | `33986d3cd77bf01ae0f4e7e1eed2c503fedb2e5a3e479a880cb39ad2b058b598` |
| Original inconclusive final | `ceab0b7fb1afd20da939054944e6eb0287ba44d39cf5bd957106c82a138dad59` |

From `platform/services/quant-engine`, Python 3.12 (actual interpreter `/private/tmp/gefi-s04-model-validation/bin/python`):

```sh
PYTHONPATH=.:tests python -m unittest -v test_credit_decision_review test_credit_oracle
PYTHONPATH=.:tests python tests/record_credit_decision_review.py --output /tmp/credit-review-new.json
```

The recorder requires a clean committed checkout and a new path, and refuses to replace a receipt. From `platform`, the other focused commands are:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_gfm06_credit_cohorts.py -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_credit_mortgage_retained_acceptance.py -v
```

## Owner boundaries and original acceptance gates

Inspected [#759](https://github.com/GenerativeFinance/gefi/pull/759) at exact head `42264f487ba8900722e025ce67f534c7f7d826c5`: its strict retained projection is still an open candidate. Current shared strict operators and separate cohort contracts already exist. Historical adoption is not blocked by missing operators; current rights/snapshot/atomic attempt/receipt binding and an explicit policy for unknown historical start times remain owner gates. This reader neither edits nor claims to execute/admit #759. The historical final remains **inconclusive**, byte-for-byte unchanged. See [retained study scope](../../evaluation/GFM06-CREDIT-CALIBRATION.md).

Inspected [#758](https://github.com/GenerativeFinance/gefi/pull/758) at `e20bbfe2c155fde822f5c7e3b0dfd6c97c15baa7`: optional whole-null normalization has its own producer/version, declaration and owner. This review supports the accepted omission-only profile and rejects whole-null observations rather than silently changing scores or duplicating that work.

The separate reason-fidelity/manual-escalation checks in #119 now have this bounded synthetic evidence. This does not complete all six acceptance criteria: approved model/source/runtime activation and current authorized input/output/receipt bindings, shared application attempts/admission/retries, reviewed escalation/decision authority and shared result UI consumption remain unverified here. The existing version declaration covers the scorer; this review has not been promoted into a shared runtime contract. Permitted mature institutional lender-separated/out-of-time data, empirical calibration/subgroup assessment and independent credit review remain outstanding. No new final predictive, fairness, legal-notice or automatic underwriting claim follows from these tests. **#119 stays open.**
