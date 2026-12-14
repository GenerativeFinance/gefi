# Current strict readback for retained GF-M06/GF-M08 results

Refs #119, #121, #73, #81. This opt-in `credit-mortgage-strict-projection-2` consumes S02's existing shared contracts; it does not replace historic contracts or create an ExperimentResult/admission. FZKML excluded.

Current main already has strict `lt/gt` (`f04708ec`) and separate time/entity/entity-and-time test cohorts (`a021fa7a`). Historical handoffs describing those primitives as missing are superseded. The old #633 readback intentionally retains inclusive projections and its zero-boundary counterexample. Its code/tests/artifacts remain unchanged. This new model-owner adapter supplies the strict projection separately.

## Exact mapping and actual checks

Registered interval_below_zero -> shared lt0; interval_above_zero -> gt0; inclusive interval_within -> gte lower plus lte upper. Registered point-equality metrics keep eq. Because a registered interval test requires an interval, an observed point without required uncertainty is projected unavailable with its original point retained separately, never passed through the shared point fallback. Nonzero thresholds for the registered zero-only operators and equality metrics with intervals refuse rather than change the registered rule. No epsilon/adjacent-double threshold or new shared operator is introduced.

Actual current shared Criterion/Metric parsing and evaluate passed198 assertions over all4 retained attempts and17 boundary/missing-interval cases. [-0.2,0] is inconclusive under lt0 and passes under legacy lte0, demonstrating the historical distinction. Subnormal zero-touching intervals, sign reversal, crossing, exact zero and missing uncertainty are checked. Nine existing shared research-admission methods passed, including positive separate-cohort admission and leakage/partition/overlap refusals. This verifies available shared primitives on synthetic fixtures, not admission of the historical studies.

Four new Python methods plus8 existing retained acceptance and2 population readback methods passed (14 total). Fit, prediction and final study execution are patched to fail in the new complete-readback test. Original report/protocol/legacy-contract hashes, source identities, all cohort membership hashes and recorded null start times are preserved. No coefficients are fitted, forecasts generated or holdouts scored. The accepted audit reconstructs synthetic cohort labels only to verify population membership digests and re-derives decisions from retained metrics; this is distinct from archived prediction identity and never replaces registered outcomes.

| Study | Registered development | Full-final-plan development projection | Retained final/shared projection |
|---|---|---|---|
| Credit GF-M06 | development_passed | inconclusive: final-only measurements absent | inconclusive |
| Mortgage GF-M08 | development_inconclusive | inconclusive: final-only measurements absent | failed |

Actual reports and the current shared consumer retain every measured metric, unit and uncertainty interval. The v2 projection's criteria digest is distinct from the original inclusive contract and is explicitly a readback identity, never a retroactive registered result. No historical start timestamp, attempt transaction or acceptance receipt is fabricated.

## Reproduce

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover -s platform/evaluation/tests -p 'test_credit_mortgage*py' -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine python platform/evaluation/credit_mortgage_strict_projection.py /new/path/readback.json
node --import /absolute/path/to/tsx/loader.mjs platform/evaluation/results/credit-mortgage-strict-2026-12-07/verify-consumer.mts
node --import /absolute/path/to/tsx/loader.mjs --test platform/ci/tests/gfm-research-admission.test.mts
```

The CLI refuses to overwrite an existing artifact. Inputs are the pinned existing synthetic reports/protocols, not a newly executed holdout. Full readback, actual shared outputs/digests, raw logs, environment, commands and source pins are retained in `results/credit-mortgage-strict-2026-12-07/`.

## Precise remaining owner gates

- S02's strict operators and cohort admission now exist. The current adapter consumes strict criteria. The actual historical dataset/snapshot/rights and population bindings are still not admitted; do not edit frozen registrations or force temporal/entity/joint populations into a different original split.
- Historical startedAt remains unknown/null, while an actual shared ExperimentResult requires real start/completion times. An explicit archival-adoption policy or genuinely new authorized attempt is required; no backdating or final-holdout reuse to repair metadata.
- Mortgage future-time conditioning also needs exact per-origin information cutoffs. Current shared cohort admission rejects combining cohorts with rolling origins; its time/entity labels alone do not establish mortgage information availability. S01/S02 must choose an actual supported binding before admission.
- S01 still owns current project/source rights, version activation, durable snapshot, bounded execution, atomic attempt/holdout use and artifact/receipt. The inspected catalogue execution allowlist covers liquidation/real options; these retained banking results are not newly executable product capabilities.
- Credit final remains inconclusive on29400 synthetic loans. Mortgage final remains failed on10800 synthetic loans/401389 loan-months, with original unmet future-default/cash criteria. These results cannot satisfy unmeasured institutional predictive requirements. New lender/servicer data needs documented permission, point-in-time maturity, disjoint cohorts and a registered new study.

Issues #119/#121 remain open; this PR uses Refs. It supersedes stale missing-shared-primitive descriptions in earlier handoffs while preserving all historical scientific evidence.

Broad local evaluation initially collected432/passed428, with one missing Pillow import and three unrelated failures. Installed repository-pinned Pillow13.0.0 only in the disposable environment; its12 methods pass. The remaining secondary Diebold-Mariano replay, portable-reference replay and ENG28 report equality failures reproduce unchanged in a clean archive of main9b9d66dc (3 cases,1 failure/2 errors). No broad pass or tolerance change is claimed; raw original and clean-baseline logs are retained. Final14-method banking readback rerun passes, including exact complete artifact identity.
