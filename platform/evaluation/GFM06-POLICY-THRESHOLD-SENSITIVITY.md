# Credit Oracle fixed-score policy sensitivity

The [preregistered plan](fixtures/gfm06-policy-threshold-sensitivity-v1-plan.json) and [decision records](fixtures/gfm06-policy-threshold-sensitivity-v1.csv) were published in `c4b77ba0446e38fe98bf4a3f5a529739d2052cb4`, before the simulator and before measurement. The 136 records are independently authored synthetic decisions. Each row has a decision date, intake channel, fixed 12-month probability of default or unavailable value, and a thin-file flag. The fields exclude repayment outcomes and real borrower records. All five policy settings use these same values and the same denominators. The comparison varies one cutoff from baseline per setting.

The policy simulator applies the accepted `credit-oracle-1.0.0` routing inequalities. A score below the lower cutoff enters the approve-candidate queue. A score at or above the upper cutoff enters the decline-candidate queue. The interval between them goes to manual review, including a score exactly at the lower cutoff. A missing score or thin file always goes to review. Candidate counts describe the simulated queues. An actual decision remains with a reviewer.

## Measured queues

Rates are candidate counts divided by all 136 records, including seven missing scores and eight thin-file records. Counts under each rate are exact.

| Approve below PD | Decline at or above PD | Approve candidate | Manual review | Decline candidate |
| ---: | ---: | ---: | ---: | ---: |
| 5% | 15% | 28.68% (39) | 54.41% (74) | 16.91% (23) |
| 3% | 15% | 14.71% (20) | 68.38% (93) | 16.91% (23) |
| 8% | 15% | 44.85% (61) | 38.24% (52) | 16.91% (23) |
| 5% | 10% | 28.68% (39) | 42.65% (58) | 28.68% (39) |
| 5% | 20% | 28.68% (39) | 64.71% (88) | 6.62% (9) |

Lowering the approval cutoff moved 19 candidates into review. Raising it moved 22 out of review. Lowering the decline cutoff moved 16 from review to decline candidates. Raising it moved 14 from decline candidates into review. All 15 forced-review records stayed in review in every setting.

## Intake-channel changes

The 50-record reporting floor was fixed before the run. Direct and assisted each have 64 records. The partner group has eight and reports `insufficient_records`; the other group has zero and reports `no_records`. Their rates and changes are unavailable. The rates for supported synthetic channels are descriptive and have no sampling uncertainty estimate.

| Change from baseline | Direct approval | Direct review | Assisted approval | Assisted review |
| --- | ---: | ---: | ---: | ---: |
| Approval cutoff to 3% | −17.19 pp | +17.19 pp | −12.50 pp | +12.50 pp |
| Approval cutoff to 8% | +18.75 pp | −18.75 pp | +14.06 pp | −14.06 pp |
| Decline cutoff to 10% | 0 pp | −9.38 pp | 0 pp | −14.06 pp |
| Decline cutoff to 20% | 0 pp | +9.38 pp | 0 pp | +12.50 pp |

The higher approval cutoff moved more direct than assisted records out of review by share. The lower decline cutoff moved more assisted records from review to the decline-candidate queue. The comparison measures the effect of fixed routing rules on this authored distribution. It cannot establish repayment quality, calibration, fairness, review outcomes or a suitable live threshold.

## Reproduction and retained evidence

The [retained attempt](results/gfm06-policy-threshold-sensitivity/final-attempt-1.json) ran at `3ad67e6276188d7061278daa49b0979b919f68c1` with Python 3.12.16. All four registered integrity criteria passed with zero violations across 680 assignments. A second clean-source invocation returned byte-identical JSON. The report retains exact rate fractions, paired transitions, the decision-map digest and source, plan and population identities. Report SHA-256 is `1edfffd813154c27403f0a550aa89e8622cbaca267ccff4bea1ba7fdb0aa27e8`. The plan is also exposed, byte for byte, as the registered protocol [`protocols/gfm06-policy-threshold-sensitivity-v1.json`](protocols/gfm06-policy-threshold-sensitivity-v1.json) so the shared study reader finds this attempt bound to SHA-256 `92a8a2a1c8a65862f50efad02d0397f8e85a0caae82045d1a274fd0ac15b8290`; the runner still reads the plan in `fixtures/`, and a test keeps the two files identical.

From the recorded clean source revision in `platform/`, specify an unused output path:

```sh
python3 evaluation/gfm06_policy_threshold_sensitivity.py --output /tmp/gfm06-policy-attempt.json
PYTHONPATH=evaluation:services/quant-engine python3 -m unittest discover -s evaluation/tests -p 'test_gfm06_policy_threshold_sensitivity.py'
```

The earlier [credit calibration attempt](results/gfm06-credit-calibration/final-attempt-1.json) remains inconclusive and byte-identical. The [cohort work](GFM06-COHORT-VALIDATION.md) and [reason-code review](https://github.com/GenerativeFinance/gefi/pull/827) retain their separate ownership and scope. Model acceptance still needs permitted mature lender data for outcome and subgroup validation, authorized runtime and result admission with exact receipt readback, and actual reviewer and workspace integration.
