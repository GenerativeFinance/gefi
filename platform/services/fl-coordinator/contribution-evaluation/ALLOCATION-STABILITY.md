# Public synthetic allocation stability

The [registered protocol](allocation-stability-protocol.json) fixes the four cohorts, the two reference rows, expected observations and the checking tolerance. It was committed at `c0ac5908567104e426edaee39cdd81e565c2b941` before running the comparison. The [observed report](evidence/allocation-stability-observed.json) retains all scores, contrasts and checks. The experiment extends the method identities from [PR #619](https://github.com/GenerativeFinance/gefi/pull/619). The existing evaluation receipts remain intact.

The offline runner uses the pinned weighted averaging and TMC kernels. It reproduces the Worker's declared-count division and consensus target construction on one-coefficient updates. The Worker service itself is outside the experiment. The count proxy divides self-reported sample counts by the cohort total. Consensus TMC runs six permutations per call using each cohort's own aggregate to construct targets. The default permutation generator is seeded by the ordered participant identifiers. Cohort changes can change both the scoring game and its permutation schedule. The two injected schedules test sensitivity with the game held fixed.

## Observations

| Cohort | Alice's declared-count share | Alice's signed consensus score | Aggregate gain on fixed synthetic reference |
| --- | ---: | ---: | ---: |
| Baseline | 0.5000 | −0.5000 | 3 |
| Removed zero update | 1.0000 | 0 | 4 |
| Added opposing update | 0.3333 | 0 | 0 |
| Split Alice's same count and update across two identities | 0.5000 | −0.1975 | 3 |

Both methods had zero drift across three identical calls per cohort. Two injected baseline schedules gave Alice −1 and 2, a spread of 3. The split preserved the count share and aggregate coefficient, while the consensus game and Alice's raw score changed. Removing the zero update improved fixed-reference gain even as every consensus score became zero. Adding the opposing update produced equal count shares and zero consensus scores. The standalone fixed-reference gains for the helpful, zero and opposing predictors were 4, 0 and −12 respectively.

Fixed-reference gains are decreases in mean squared error relative to the zero predictor on two public invented rows. Consensus scores are signed differences in each cohort's own squared-error objective. They cannot establish a contributor's independent value to a financial or deployed model. Independent empirical model value, participant cost and private epsilon remain unmeasured. The experiment supplies no payout eligibility or authorization.

## Reproduce

From the repo root with the platform's locked dependencies installed, use Node 24.22.3 and check out tested implementation `6c4c6e63da9fd6ac067cd9bd2716fb1a9fa98e8e` to reproduce the recorded implementation identity. Each output path must be new.

```bash
runner=platform/services/fl-coordinator/contribution-evaluation/allocation-stability.mts
registration=c0ac5908567104e426edaee39cdd81e565c2b941
out=$(mktemp -d)
platform/apps/api/node_modules/.bin/tsx "$runner" "$registration" "$out/first.json"
platform/apps/api/node_modules/.bin/tsx "$runner" "$registration" "$out/second.json"
cmp "$out/first.json" "$out/second.json"
sha256sum "$out/first.json"
python -m unittest discover -s platform/services/fl-coordinator/contribution-evaluation/tests -v
```

Observed: 57 checks passed, 12 default calls and two injected-schedule calls sampled 84 permutations, and two fresh processes returned identical artifact bytes. SHA-256 `48efc849cae1299606d62def6d992434a4c35616dd2c57a01b6ee08adf4079db`. The existing Python suite passed all 12 tests.

## Issue #90 scope

| Requirement | Evidence or remaining gate |
| --- | --- |
| Declared methods, known contributors, composition sensitivity and reproducibility | Registered and exercised here on four public synthetic cohorts. |
| Incremental model value against an approved evaluation population | Fixed synthetic reference only. Requires permitted independent outcome data and a separately approved evaluation. |
| Participant measurement costs and privacy accounting | This experiment reads no private records. Requires an approved measurement mechanism and retained cost/privacy evidence for the actual release. |
| Payout approval, disputes and idempotent settlement | Outside this study. Requires independent durable authorization, dispute and settlement evidence. |
